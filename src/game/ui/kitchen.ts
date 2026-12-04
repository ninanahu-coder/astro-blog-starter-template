// 做饭的界面片段（住处卡里的厨房、地点页的超市）。纯函数，返回 HTML 字符串；所有插入的文字都经过调用方传进来的 esc()。
// 第二版（界面顺手）：推荐一道菜放在外面一键做；缺食材的菜直接「买齐并做」；不能点的按钮把原因写成看得见的字（手机没有悬停）。
import {
	buyListBlocked, cookBlocked, deliveryBlocked, deliveryPrice, dishViews, expiringSoon, freshPantry, getIngredient, getRecipe, groceriesAt, hostBatches, hostBlocked, hostGuests,
	kitchenLevel, nextSkillUnlock, pantryCount, pantryTotal, recipeKnown, shoppingList, suggestDish, type DishView,
} from '../core/cooking.ts';
import { dayOf } from '../core/time.ts';
import { HOSTING, PANTRY_MAX, RECIPES } from '../data/cooking.ts';
import type { PlayerState, RecipeDef, Region } from '../core/types.ts';

type Esc = (s: unknown) => string;

const btn = (attrs: string, label: string, why: string | undefined, esc: Esc) =>
	`<button ${attrs} ${why ? `disabled title="${esc(why)}"` : ''}>${label}</button>`;

const ingLabel = (id: string, n: number, esc: Esc) => `${getIngredient(id)?.icon ?? ''}${esc(getIngredient(id)?.name ?? id)}×${n}`;

const needsLabel = (r: RecipeDef, esc: Esc) => Object.entries(r.ingredients).map(([id, n]) => ingLabel(id, n, esc)).join(' ');

/** 「买齐并做」按钮带的钱：买菜 + 菜本身要花的 */
const buyCost = (v: DishView) => (v.shop?.cost ?? 0) + (v.recipe.cash ?? 0);

/** 和每道菜都一样的请客限制（今天请过 / 不在饭点 / 太累），写一次就够，不在每行重复 */
function hostGate(s: PlayerState): string | undefined {
	if (s.cooking.hostDay === dayOf(s.clock)) return '今天已经请过客了';
	const any = RECIPES.find((r) => r.cuisine !== 'basic');
	const why = any ? hostBlocked(s, any.id) : undefined;
	return why && (why.startsWith('饭点') || why === '太累了') ? why : undefined;
}

/** 推荐的那道菜：放在厨房折叠外面，一键做或一键买齐并做 */
function suggestHtml(s: PlayerState, v: DishView | undefined, esc: Esc): string {
	if (!v) return '';
	const r = v.recipe;
	const exp = new Set(expiringSoon(s));
	const soonNames = Object.keys(r.ingredients).filter((id) => exp.has(id)).map((id) => getIngredient(id)?.name ?? id);
	const note = v.state === 'ready'
		? soonNames.length ? `用掉快过期的${soonNames.join('、')}` : '食材都在家'
		: `缺${v.shop!.lines.map((l) => `${l.item.name}×${l.n}`).join('、')}，附近超市一趟买齐`;
	const button = v.state === 'ready'
		? `<button class="primary" data-cook="${esc(r.id)}">做${esc(r.name)}</button>`
		: `<button class="primary" data-cook="${esc(r.id)}" data-cook-buy="1" data-cash-cost="${buyCost(v)}" data-cash-label="${esc(`买菜做${r.name}`)}">买齐并做 $${buyCost(v)}</button>`;
	return `<div class="row" style="margin-top:8px"><span class="ico">${r.icon}</span><span class="body">今天做${esc(r.name)}？<small>${esc(note)} · ${r.minutes} 分钟 · 饱食约 +${Math.round(r.hunger * v.quality)}</small></span><span class="inline">${button}</span></div>`;
}

/** 烹饪技能进度：离下一道靠技能解锁的菜还差多少 */
function skillHtml(s: PlayerState, esc: Esc): string {
	const xp = Math.floor(s.cooking.xp);
	const next = nextSkillUnlock(s);
	if (!next) return `<p style="margin-top:6px" class="muted">烹饪 ${xp} · 靠技能能学的菜都会了</p>`;
	const from = Math.max(0, ...RECIPES.map((r) => (r.unlock && 'skill' in r.unlock && r.unlock.skill <= s.cooking.xp ? r.unlock.skill : 0)));
	const pct = Math.max(0, Math.min(100, Math.round(((s.cooking.xp - from) / Math.max(1, next.at - from)) * 100)));
	return `<p style="margin-top:6px">烹饪 ${xp} <small class="muted">· 到 ${next.at} 学会${esc(next.recipe.name)}</small></p><div class="bar"><i style="width:${pct}%"></i></div>`;
}

/** 食材柜：同一种食材合成一个，按最早到期排；明天前过期的标红 */
function pantryHtml(s: PlayerState, esc: Esc): string {
	const rows = freshPantry(s.cooking.pantry, s.clock).rows;
	if (!rows.length) return '<span class="muted">空的。去超市买点食材，或者直接点菜谱里的「买齐并做」。</span>';
	const today = dayOf(s.clock);
	const by = new Map<string, { n: number; exp: number }>();
	for (const r of rows) {
		const g = by.get(r.id);
		by.set(r.id, { n: (g?.n ?? 0) + r.n, exp: Math.min(g?.exp ?? Infinity, r.exp) });
	}
	return [...by.entries()].sort((a, b) => a[1].exp - b[1].exp).map(([id, g]) => {
		const left = Math.max(0, Math.ceil(g.exp / 1440) - today - 1);
		const when = left === 0 ? '今天到期' : left === 1 ? '明天到期' : `${left} 天后到期`;
		return `<span class="${left <= 1 ? 'pill bad' : 'chip'}">${ingLabel(id, g.n, esc)} · ${when}</span>`;
	}).join(' ');
}

/** 一道会做的菜：说明一行 + 做 / 请客按钮；不能点的原因写在说明里 */
function dishRow(s: PlayerState, region: Region, v: DishView, common: string | undefined, gate: string | undefined, esc: Esc): string {
	const r = v.recipe;
	const made = s.cooking.made[r.id] ?? 0;
	const cook = v.state === 'ready'
		? btn(`data-cook="${esc(r.id)}"`, '做', undefined, esc)
		: v.state === 'buy'
			? `<button data-cook="${esc(r.id)}" data-cook-buy="1" data-cash-cost="${buyCost(v)}" data-cash-label="${esc(`买菜做${r.name}`)}">买齐并做 $${buyCost(v)}</button>`
			: btn(`data-cook="${esc(r.id)}"`, '做', v.why, esc);
	const batches = hostBatches(s, r);
	const hb = hostBlocked(s, r.id, region);
	const hostBuy = hb?.startsWith('还缺') && !buyListBlocked(s, region, r.id, true);
	const hostCost = hostBuy ? shoppingList(s, region, r, batches).cost + (r.cash ?? 0) : 0;
	const hostLabel = `请客${batches > 1 ? `（${batches} 锅）` : ''}`;
	const host = hostBuy
		? `<button data-host="${esc(r.id)}" data-cook-buy="1" data-cash-cost="${hostCost}" data-cash-label="${esc(`买菜请客做${r.name}`)}">买齐并${hostLabel} $${hostCost}</button>`
		: btn(`data-host="${esc(r.id)}"`, hostLabel, hb, esc);
	// 看得见的原因：做不了的写做不了的原因；能做但请不了客、又不是大家都一样的原因（饭点、请过了）时写请客的原因
	const reasons: string[] = [];
	if (v.state === 'blocked' && v.why && v.why !== common) reasons.push(v.why);
	if (hb && !hostBuy && hb !== gate && hb !== v.why && hb !== common) reasons.push(`请客：${hb}`);
	const tags = [made ? `做过 ${made} 次` : '', v.usesExpiring && v.state !== 'blocked' ? '用得上快过期的食材' : ''].filter(Boolean).join(' · ');
	return `<div class="row" style="margin-top:8px"><span class="ico">${r.icon}</span><span class="body">${esc(r.name)}${tags ? ` <small class="muted" style="display:inline">· ${esc(tags)}</small>` : ''}<small>${needsLabel(r, esc)} · ${r.minutes} 分钟 · 饱食约 +${Math.round(r.hunger * v.quality)}${r.serves > 1 ? ` · 一锅够 ${r.serves} 人` : ''}</small>${reasons.length ? `<small class="warn-text">${esc(reasons.join('；'))}</small>` : ''}</span>
		<span class="inline">${cook}${host}</span></div>`;
}

const SECTION: Record<'ready' | 'buy' | 'blocked', string> = { ready: '现在就能做', buy: '买齐就能做', blocked: '暂时做不了' };

/** 住处卡里的厨房：随手做、叫外卖、推荐一道菜；下面折叠技能进度、食材柜和分好组的菜谱 */
export function kitchenHtml(s: PlayerState, region: Region, esc: Esc): string {
	const quick = cookBlocked(s, 'quick', region);
	const delivery = deliveryBlocked(s, region);
	const lv = kitchenLevel(s);
	const views = dishViews(s, region);
	const pick = suggestDish(views);
	const soon = expiringSoon(s).length;
	const gate = hostGate(s);
	const guests = hostGuests(s);
	const groups = (['ready', 'buy', 'blocked'] as const).map((k) => {
		const list = views.filter((v) => v.state === k);
		return list.length ? `<p style="margin-top:10px"><b>${SECTION[k]}</b> <small class="muted">${list.length} 道</small></p>${list.map((v) => dishRow(s, region, v, quick, gate, esc)).join('')}` : '';
	}).join('');
	const locked = views.filter((v) => v.state === 'locked');
	const lockedHtml = locked.length
		? `<p style="margin-top:10px" class="muted">还没学会：${locked.map((v) => `${v.recipe.icon}${esc(v.recipe.name)}（${esc(v.why ?? '')}${v.recipe.kitchen > 1 ? '，要烤箱' : ''}）`).join('、')}</p>`
		: '';
	const hostLine = `${guests.length ? `请客能请来：${guests.map((n) => esc(n.name)).join('、')}（关系 +${HOSTING.rel}）。` : '这里还没有能请来家里的朋友（关系到「朋友」才会来），请客就请邻居和室友。'}每天请一次${gate ? `，<span class="warn-text">${esc(gate)}</span>` : ''}。`;
	return `<div class="inline" style="margin-top:8px">${btn('data-home="cook"', `随手做一顿 $${getRecipe('quick')?.cash ?? 0}`, quick, esc)}${btn('data-home="delivery"', `叫外卖 $${deliveryPrice(s)}`, delivery, esc)}</div>
		${quick || delivery ? `<p style="margin-top:4px">${esc([...new Set([quick, delivery].filter(Boolean))].join('；'))}</p>` : ''}
		${suggestHtml(s, pick, esc)}
		<details style="margin-top:8px"><summary class="muted">厨房 · 烹饪 ${Math.floor(s.cooking.xp)} · 食材 ${pantryTotal(s)}/${PANTRY_MAX}${soon ? ` · <span class="warn-text">${soon} 样快过期</span>` : ''}${lv ? ` · ${lv >= 2 ? '有烤箱' : '只有炉灶'}` : ' · 还没有炊具'}</summary>
		${skillHtml(s, esc)}
		<p style="margin-top:8px">${pantryHtml(s, esc)}</p>
		<p style="margin-top:6px" class="muted">${hostLine}</p>
		${groups}${lockedHtml}</details>`;
}

/** 地点页的超市卡：按菜一趟买齐（最多 3 道），再是每样食材买 1 份或 4 份，旁边写家里还有几份 */
export function groceryHtml(s: PlayerState, region: Region, esc: Esc): string {
	const offers = groceriesAt(s, region);
	if (!offers.length) return '';
	const asian = offers.some((o) => o.item.store === 'asian');
	const have = pantryCount(s);
	const byDish = RECIPES.filter((r) => r.cuisine !== 'basic' && recipeKnown(s, r) && !buyListBlocked(s, region, r.id))
		.map((r) => ({ r, ...shoppingList(s, region, r) }))
		.sort((a, b) => a.cost - b.cost)
		.slice(0, 3);
	const dishHtml = byDish.length
		? `<p style="margin-top:8px"><b>按菜买齐</b> <small class="muted">只买缺的，一趟付清</small></p>${byDish.map(({ r, lines, cost }) => `
		<div class="row" style="margin-top:6px"><span class="ico">${r.icon}</span><span class="body">${esc(r.name)}<small>${lines.map((l) => ingLabel(l.item.id, l.n, esc)).join(' ')}</small></span>
		<span class="inline"><button data-grocery-recipe="${esc(r.id)}" data-cash-cost="${cost}" data-cash-label="${esc(`买${r.name}的菜`)}">买齐 $${cost}</button></span></div>`).join('')}
		<p style="margin-top:10px"><b>单买</b></p>`
		: '';
	return `<div class="card"><h3>${asian ? '超市 · 亚洲超市' : '超市'}</h3><p>买食材回家照食谱做菜。新鲜的放不久，过期会扔掉。食材柜 ${pantryTotal(s)}/${PANTRY_MAX}。</p>${dishHtml}${offers.map(({ item, price, blocked }) => `
		<div class="row" style="margin-top:8px"><span class="ico">${item.icon}</span><span class="body">${esc(item.name)} · $${price}/份${item.store === 'asian' ? ' · 亚洲超市' : ''}${have[item.id] ? ` · 家里有 ${have[item.id]}` : ''}<small>${esc(blocked ?? `${item.desc} 保质 ${item.days} 天`)}</small></span>
		<span class="inline">${btn(`data-grocery="${item.id}" data-n="1"`, '×1', blocked, esc)}${btn(`data-grocery="${item.id}" data-n="4"`, `×4 $${price * 4}`, blocked ?? (s.cash < price * 4 ? `需要 $${price * 4}` : pantryTotal(s) + 4 > PANTRY_MAX ? '食材柜放不下 4 份' : undefined), esc)}</span></div>`).join('')}</div>`;
}
