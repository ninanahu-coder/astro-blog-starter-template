// 做饭界面第二版：按菜一趟买齐、买齐并做（两步要么都成要么都不改）、厨房概览（推荐菜、分组、看得见的原因）、协议与离线队列。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, parseAction, type GameAction } from '../../src/game/core/actions.ts';
import { actionCats } from '../../src/game/core/tally.ts';
import { createCharacter } from '../../src/game/core/character.ts';
import {
	buyForRecipe, buyListBlocked, cookWithShopping, dishViews, expiringSoon, getRecipe, groceryPrice, getIngredient, hostBatches, nextSkillUnlock, pantryCount, pantryTotal, shoppingList, suggestDish,
} from '../../src/game/core/cooking.ts';
import { buyFurniture, rentHome } from '../../src/game/core/engine.ts';
import { GROCER_MINUTES, PANTRY_MAX } from '../../src/game/data/cooking.ts';
import { WA } from '../../src/game/data/wa.ts';
import { queueable } from '../../src/game/ui/queue.ts';
import { groceryHtml, kitchenHtml } from '../../src/game/ui/kitchen.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const at = (hour: number, day = 0, min = 0) => day * 1440 + hour * 60 + min;
const make = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'cook-ui', name: '厨', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 7 }),
	...over,
});
/** 珀斯合租房间（有超市和亚洲超市），摆好炊具 */
const kitchen = (over: Partial<PlayerState> = {}, furn = 'cookset') => {
	const s = rentHome(make({ cash: 5000, clock: at(9), ...over }), WA, 'room').state;
	return buyFurniture(s, WA, furn).state;
};
const withPantry = (s: PlayerState, items: Record<string, number>, days = 5): PlayerState => ({
	...s,
	cooking: { ...s.cooking, pantry: Object.entries(items).map(([id, n]) => ({ id, n, exp: s.clock + days * 1440 })) },
});
const withRel = (s: PlayerState, npc: string, score: number): PlayerState => ({ ...s, relations: { ...s.relations, [npc]: { score, last: {}, seen: [], known: [] } } });
const hungry = (s: PlayerState): PlayerState => ({ ...s, needs: { ...s.needs, hunger: 10, fun: 10, social: 10, energy: 80 } });
const price = (s: PlayerState, id: string) => groceryPrice(s, getIngredient(id)!);

test('购物清单：只列缺的份数和这里的价钱；这里买不到的单独列出', () => {
	const s = withPantry(kitchen({ clock: at(18) }), { veg: 1 });
	const egg = getRecipe('tomato-egg')!; // 蔬菜 1、蛋奶 1、米面 1
	const l = shoppingList(s, WA, egg);
	assert.deepEqual(l.lines.map((x) => [x.item.id, x.n]).sort(), [['dairy', 1], ['staple', 1]]);
	assert.equal(l.cost, price(s, 'dairy') + price(s, 'staple'));
	assert.deepEqual(l.unavailable, []);
	assert.deepEqual(shoppingList(s, WA, egg, 3).lines.map((x) => [x.item.id, x.n]).sort(), [['dairy', 3], ['staple', 3], ['veg', 2]], '三锅按三倍算，扣掉家里有的');
	const fre = shoppingList({ ...s, loc: 'fremantle' }, WA, getRecipe('fried-rice')!);
	assert.deepEqual(fre.unavailable.map((i) => i.id), ['sauce'], '弗里曼特尔没有亚洲超市');
	assert.match(buyListBlocked({ ...s, loc: 'fremantle' }, WA, 'fried-rice') ?? '', /买不到中式调料（要去亚洲超市）/);
	assert.equal(buyListBlocked(withPantry(s, { veg: 1, dairy: 1, staple: 1 }), WA, 'tomato-egg'), '食材都有了');
});

test('按菜买齐：一次付钱、一趟时间，只买缺的；营业时间、柜子、钱不够都挡住且不改入参', () => {
	const s = withPantry(kitchen({ clock: at(10) }), { veg: 1 });
	const before = JSON.stringify(s);
	const r = buyForRecipe(s, WA, 'tomato-egg');
	assert.ok(r.ok, r.msg);
	assert.equal(JSON.stringify(s), before, '不改入参');
	assert.deepEqual(pantryCount(r.state), { veg: 1, dairy: 1, staple: 1 });
	assert.equal(r.state.cash, s.cash - price(s, 'dairy') - price(s, 'staple'));
	assert.equal(r.state.clock, s.clock + GROCER_MINUTES, '一趟 25 分钟，不是每样一趟');
	assert.match(r.msg, /为番茄炒蛋买齐了/);
	assert.match(buyListBlocked({ ...s, clock: at(23) }, WA, 'tomato-egg') ?? '', /营业/);
	assert.equal(buyListBlocked({ ...s, cash: 1 }, WA, 'tomato-egg'), `需要 $${price(s, 'dairy') + price(s, 'staple')}`);
	assert.match(buyListBlocked(withPantry(s, { veg: PANTRY_MAX - 1 }), WA, 'tomato-egg') ?? '', /放不下（还能放 1 份，要 2 份）/);
	assert.equal(buyListBlocked(s, WA, 'quick'), '没有这道菜。', '随手做一顿不用买');
	assert.equal(buyForRecipe({ ...s, cash: 1 }, WA, 'tomato-egg').ok, false);
	// 请客按一桌的量
	const h = hungry(withRel(kitchen({ clock: at(18) }), 'mia', 40));
	const egg = getRecipe('tomato-egg')!;
	assert.equal(hostBatches(h, egg), 2);
	assert.deepEqual(pantryCount(buyForRecipe(h, WA, 'tomato-egg', true).state), { veg: 2, dairy: 2, staple: 2 });
});

test('买齐并做：缺的先买再做，一次动作；做不了的原因（不在家、不会做）先挡住，不白跑超市', () => {
	const s = hungry(withPantry(kitchen({ clock: at(18) }), { veg: 1 }));
	const r = cookWithShopping(s, WA, 'tomato-egg');
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.cash, s.cash - price(s, 'dairy') - price(s, 'staple'));
	assert.equal(pantryTotal(r.state), 0, '买的和家里的都用掉了');
	assert.equal(r.state.cooking.made['tomato-egg'], 1);
	assert.ok(r.state.cooking.xp > s.cooking.xp);
	assert.ok(r.state.needs.hunger > s.needs.hunger);
	assert.match(r.msg, /买齐了.*做了番茄炒蛋/);
	// 食材都有：就是直接做，不去超市
	const full = withPantry(s, { veg: 1, dairy: 1, staple: 1 });
	const d = cookWithShopping(full, WA, 'tomato-egg');
	assert.ok(d.ok);
	assert.equal(d.state.cash, full.cash);
	assert.doesNotMatch(d.msg, /买齐/);
	// 不在家、还不会：不买
	const away = cookWithShopping({ ...s, loc: 'fremantle' }, WA, 'tomato-egg');
	assert.equal(away.ok, false);
	assert.equal(away.state.cash, s.cash);
	const locked = cookWithShopping(s, WA, 'braised-pork');
	assert.equal(locked.ok, false);
	assert.equal(locked.msg, '还不会（烹饪 30）', '不去超市，原因原样');
	assert.equal(away.msg, '要在住处');
	assert.equal(locked.state.cash, s.cash);
});

test('买齐并请客：买菜 25 分钟后过了饭点，就当没买（钱和食材都不动）', () => {
	const s = hungry(withRel(kitchen({ clock: at(18) }), 'mia', 40));
	const ok = cookWithShopping(s, WA, 'tomato-egg', true);
	assert.ok(ok.ok, ok.msg);
	assert.equal(ok.state.relations.mia.score, 46);
	assert.equal(pantryTotal(ok.state), 0);
	const late = { ...s, clock: at(21, 0, 45) }; // 超市 22 点关门，买完 22:10，请客饭点到 22 点
	assert.equal(buyListBlocked(late, WA, 'tomato-egg', true), undefined, '超市还开着');
	const r = cookWithShopping(late, WA, 'tomato-egg', true);
	assert.equal(r.ok, false);
	assert.match(r.msg, /^买完菜饭点才请客.*先没买。$/);
	assert.equal(r.state.cash, late.cash);
	assert.deepEqual(r.state.cooking.pantry, late.cooking.pantry);
	assert.equal(r.state.clock, late.clock);
});

test('厨房概览：能做 → 买齐能做 → 做不了 → 没学会；推荐先用快过期的，再按买齐最便宜', () => {
	const s = hungry(kitchen({ clock: at(18) }));
	const empty = dishViews(s, WA);
	const order = { ready: 0, buy: 1, blocked: 2, locked: 3 };
	for (let i = 1; i < empty.length; i++) assert.ok(order[empty[i - 1].state] <= order[empty[i].state], '按状态排好');
	assert.ok(empty.every((v) => v.state !== 'ready'), '空柜子没有现在就能做的');
	assert.ok(empty.some((v) => v.state === 'locked' && v.recipe.id === 'braised-pork' && v.why === '烹饪 30'));
	const cheapest = suggestDish(empty)!;
	assert.equal(cheapest.state, 'buy');
	assert.equal(cheapest.shop!.cost, Math.min(...empty.filter((v) => v.state === 'buy').map((v) => v.shop!.cost)));
	// 有现成的就推荐现成的
	const ready = dishViews(withPantry(s, { meat: 1, staple: 1 }), WA);
	assert.equal(suggestDish(ready)!.recipe.id, 'sausage-sizzle');
	// 快过期的优先：肉明天过期，香肠夹面包（饱食 55）排在番茄炒蛋（60）前面
	const soon = { ...s, cooking: { ...s.cooking, pantry: [{ id: 'veg', n: 1, exp: at(0, 6) }, { id: 'dairy', n: 1, exp: at(0, 9) }, { id: 'staple', n: 2, exp: at(0, 50) }, { id: 'meat', n: 1, exp: at(0, 1) + 600 }] } };
	assert.deepEqual(expiringSoon(soon), ['meat']);
	assert.equal(suggestDish(dishViews(soon, WA))!.recipe.id, 'sausage-sizzle');
	const fresh = { ...soon, cooking: { ...soon.cooking, pantry: soon.cooking.pantry.map((r) => ({ ...r, exp: at(0, 9) })) } };
	assert.equal(suggestDish(dishViews(fresh, WA))!.recipe.id, 'tomato-egg', '都不快过期时按饱食');
	assert.equal(expiringSoon({ ...soon, cooking: { ...soon.cooking, pantry: [{ id: 'veg', n: 1, exp: at(0, 2) + 1 }] } }).length, 0, '后天才过期的不算');
	// 买不齐（钱不够）：做不了，原因写出来
	const poor = dishViews({ ...s, cash: 0 }, WA).find((v) => v.recipe.id === 'tomato-egg')!;
	assert.equal(poor.state, 'blocked');
	assert.match(poor.why ?? '', /^还缺.*；需要 \$\d+$/);
	assert.equal(suggestDish(dishViews({ ...s, cash: 0 }, WA)), undefined);
	// 要烤箱：会做但做不了
	const views25 = dishViews({ ...s, cooking: { ...s.cooking, xp: 25 } }, WA);
	assert.deepEqual([...new Set(views25.map((v) => v.state))], ['buy', 'blocked', 'locked'], '买齐能做排在做不了前面');
	const oven = views25.find((v) => v.recipe.id === 'meat-pie')!;
	assert.deepEqual([oven.state, oven.why], ['blocked', '需要带烤箱的厨房']);
});

test('下一道靠技能解锁的菜', () => {
	const s = make();
	assert.deepEqual([nextSkillUnlock(s)?.recipe.id, nextSkillUnlock(s)?.at], ['fried-rice', 5]);
	assert.equal(nextSkillUnlock({ ...s, cooking: { ...s.cooking, xp: 17 } })?.at, 20);
	assert.equal(nextSkillUnlock({ ...s, cooking: { ...s.cooking, xp: 100 } }), undefined);
});

test('协议：做菜 / 请客可带 buy:true，按菜买食材；买菜的动作都不进离线队列', () => {
	assert.deepEqual(parseAction({ t: 'home', op: 'cook', recipe: 'tomato-egg', buy: true }), { t: 'home', op: 'cook', recipe: 'tomato-egg', buy: true });
	assert.deepEqual(parseAction({ t: 'home', op: 'host', recipe: 'hotpot', buy: true }), { t: 'home', op: 'host', recipe: 'hotpot', buy: true });
	assert.deepEqual(parseAction({ t: 'home', op: 'cook', recipe: 'tomato-egg' }), { t: 'home', op: 'cook', recipe: 'tomato-egg' });
	for (const bad of [{ t: 'home', op: 'cook', recipe: 'tomato-egg', buy: 'yes' }, { t: 'home', op: 'cook', buy: true }, { t: 'home', op: 'host', recipe: 'hotpot', buy: 1 }]) assert.equal(parseAction(bad), null, JSON.stringify(bad));
	assert.deepEqual(parseAction({ t: 'grocery', recipe: 'hotpot' }), { t: 'grocery', recipe: 'hotpot' });
	assert.deepEqual(parseAction({ t: 'grocery', recipe: 'hotpot', host: true, price: 0 }), { t: 'grocery', recipe: 'hotpot', host: true });
	for (const bad of [{ t: 'grocery', recipe: '' }, { t: 'grocery', recipe: 'hotpot', id: 'veg' }, { t: 'grocery', recipe: 'hotpot', host: 'y' }]) assert.equal(parseAction(bad), null, JSON.stringify(bad));
	assert.equal(queueable({ t: 'home', op: 'cook', recipe: 'tomato-egg' }), true, '不买菜的做菜照旧可以排队');
	assert.equal(queueable({ t: 'home', op: 'cook', recipe: 'tomato-egg', buy: true }), false);
	assert.equal(queueable({ t: 'grocery', recipe: 'hotpot' }), false);
	for (const a of [{ t: 'home', op: 'cook', recipe: 'hotpot', buy: true }, { t: 'grocery', recipe: 'hotpot' }] as GameAction[]) assert.deepEqual(actionCats(a), ['shop', 'shop']);
	// applyAction 走到对的函数
	const s = hungry(withPantry(kitchen({ clock: at(18) }), { veg: 1 }));
	const r = applyAction(s, WA, { t: 'home', op: 'cook', recipe: 'tomato-egg', buy: true });
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.cooking.made['tomato-egg'], 1);
	assert.equal(applyAction(s, WA, { t: 'home', op: 'cook', recipe: 'tomato-egg' }).ok, false, '不带 buy 不会自己去买');
	const g = applyAction(s, WA, { t: 'grocery', recipe: 'tomato-egg' });
	assert.deepEqual(pantryCount(g.state), { veg: 1, dairy: 1, staple: 1 });
	const gh = applyAction(withRel(s, 'mia', 40), WA, { t: 'grocery', recipe: 'tomato-egg', host: true });
	assert.deepEqual(pantryCount(gh.state), { veg: 2, dairy: 2, staple: 2 }, 'host 按一桌的量');
	assert.equal(applyAction({ ...s, cash: 0 }, WA, { t: 'home', op: 'host', recipe: 'tomato-egg', buy: true }).ok, false);
});

test('界面：推荐菜一键做；买齐并做带花费确认；原因写成看得见的字；快过期标红；文字都经过 esc()', () => {
	const mark = (v: unknown) => `«${String(v)}»`;
	const s = hungry(kitchen({ clock: at(18) }));
	const html = kitchenHtml(s, WA, mark);
	const pick = suggestDish(dishViews(s, WA))!;
	const cost = pick.shop!.cost;
	assert.ok(html.includes(`<button class="primary" data-cook="«${pick.recipe.id}»" data-cook-buy="1" data-cash-cost="${cost}" data-cash-label="«买菜做${pick.recipe.name}»">买齐并做 $${cost}</button>`), '推荐菜：买齐并做');
	assert.ok(html.includes(`今天做«${pick.recipe.name}»？`));
	assert.ok(html.includes('<b>买齐就能做</b>'));
	assert.ok(html.includes('还没学会：'));
	assert.ok(html.includes('«红烧肉»（«烹饪 30»）'));
	assert.ok(/到 5 学会«蛋炒饭»/.test(html), '技能进度写下一道菜');
	assert.ok(html.includes('<div class="bar"><i style="width:0%"></i></div>'));
	assert.ok(kitchenHtml({ ...s, cooking: { ...s.cooking, xp: 12.5 } }, WA, mark).includes('<i style="width:50%">'), '从上一道（10）算到下一道（15）');
	// 有现成食材：推荐直接做
	const ready = kitchenHtml(withPantry(s, { meat: 1, staple: 1 }), WA, mark);
	assert.ok(ready.includes('<button class="primary" data-cook="«sausage-sizzle»">做«香肠夹面包»</button>'));
	assert.ok(ready.includes('<b>现在就能做</b>'));
	// 看得见的原因：要烤箱
	const oven = kitchenHtml({ ...s, cooking: { ...s.cooking, xp: 25 } }, WA, mark);
	assert.ok(oven.includes('<small class="warn-text">«需要带烤箱的厨房»</small>'), '做不了的原因写出来，不只放在 title 里');
	// 请客：饭点外大家都一样的原因只写一次
	const morning = kitchenHtml({ ...s, clock: at(9) }, WA, mark);
	assert.ok(morning.includes('<span class="warn-text">«饭点才请客（11:00–22:00）»</span>'));
	assert.ok(!morning.includes('请客：'), '不在每行重复');
	// 快过期标红、同种合并
	const p = { ...s, cooking: { ...s.cooking, pantry: [{ id: 'veg', n: 1, exp: at(0, 1) + 600 }, { id: 'veg', n: 2, exp: at(0, 5) }, { id: 'staple', n: 1, exp: at(0, 50) }] } };
	const ph = kitchenHtml(p, WA, mark);
	assert.ok(ph.includes('<span class="pill bad">🥬«新鲜蔬菜»×3 · 明天到期</span>'), '三份蔬菜合成一个，按最早的到期');
	assert.ok(ph.includes('<span class="chip">🍚«米面»×1 · 49 天后到期</span>'));
	assert.ok(ph.includes('<span class="warn-text">1 样快过期</span>'));
	// 不在家：不出推荐，各行不重复「要在住处」
	const away = kitchenHtml({ ...s, loc: 'fremantle' }, WA, mark);
	assert.ok(!away.includes('今天做'));
	assert.ok(!away.includes('class="warn-text">«要在住处»'));
	// 超市：按菜买齐 + 家里有几份
	const g = groceryHtml(withPantry(make({ cash: 500, clock: at(10) }), { veg: 2 }), WA, mark);
	assert.ok(g.includes('<b>按菜买齐</b>'));
	assert.ok(/<button data-grocery-recipe="«[a-z-]+»" data-cash-cost="\d+" data-cash-label="«买[^»]+的菜»">买齐 \$\d+<\/button>/.test(g));
	assert.ok(g.includes('«新鲜蔬菜» · $') && g.includes(' · 家里有 2<small>'));
	assert.ok(!groceryHtml(make({ cash: 500, clock: at(23) }), WA, mark).includes('按菜买齐'), '关门时不出按菜买齐');
});
