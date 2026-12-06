// 第二十六轮「游戏模型与大循环」体检的修正（docs/earth-game/loop-audit-r26.md 的 A 栏）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { createCharacter } from '../../src/game/core/character.ts';
import { emptyBank } from '../../src/game/core/credit.ts';
import { applyEffect } from '../../src/game/core/engine.ts';
import { settleLoss } from '../../src/game/core/insurance.ts';
import { getPolicy } from '../../src/game/data/insurance.ts';
import { assetPrice, getAsset } from '../../src/game/core/market.ts';
import { WA } from '../../src/game/data/wa.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const make = (over: Partial<PlayerState> = {}, origin = 'backpacker'): PlayerState => ({
	...createCharacter({ id: 'r26-player', name: '测', avatar: '🧑', origin, region: 'wa', spawn: WA.spawn, seed: 7 }),
	needs: { hunger: 90, energy: 90, hygiene: 90, fun: 60, social: 90 },
	loc: 'perth', cash: 5000, clock: at(10, 5), nextWeek: 99999,
	...over,
});
const savings = (state: PlayerState, dollars: number): PlayerState['holdings'] => ({ savings: { units: dollars / assetPrice(state, getAsset('savings')!), cost: dollars } });
const saved = (state: PlayerState) => Math.round((state.holdings.savings?.units ?? 0) * assetPrice(state, getAsset('savings')!));

/** 跨过一次周结算（第 7 天），返回结算前后的状态和这次的日志 */
function week(over: Partial<PlayerState>, dollars: number) {
	const s = make({ clock: at(20, 6), nextWeek: 7, ...over });
	if (dollars) s.holdings = savings(s, dollars);
	const r = applyAction(s, WA, { t: 'activity', id: 'sleep-shelter' });
	assert.ok(r.ok, r.msg);
	const text = r.state.journal.slice(0, r.state.journal.length - s.journal.length).map((j) => j.text).join('|') || r.state.journal.map((j) => j.text).join('|');
	return { s, state: r.state, text };
}

test('A1 房租：现金不够先从高息储蓄补，不收房、不留坏记录；凑不够不动储蓄，照旧收房', () => {
	const home = { type: 'room', loc: 'perth', furniture: {} };
	const hid = week({ cash: 0, home }, 5000);
	assert.ok(hid.state.home && !hid.state.home.owned, `有储蓄不该被收房：${hid.text}`);
	assert.match(hid.text, /房租 \$\d+[^|]*（其中 \$\d+ 从高息储蓄里取）/);
	assert.equal(hid.state.rental.marks, hid.s.rental.marks, '没有新的坏记录');
	assert.ok(saved(hid.state) < 5000, '储蓄少了房租');
	assert.equal(hid.state.cash, 0);
	// 凑不够：照旧收房，储蓄一分不动
	const short = week({ cash: 0, home }, 5);
	assert.equal(short.state.home, null, `凑不够照旧收房：${short.text}`);
	assert.equal(saved(short.state), saved(short.s), '凑不够就不取');
	// 现金够：不动储蓄
	const rich = week({ cash: 3000, home }, 5000);
	assert.ok(saved(rich.state) >= 5000, '现金够就不动储蓄');
	assert.doesNotMatch(rich.text, /房租[^|]*从高息储蓄里取/);
});

test('A1 房租从储蓄取的钱：生涯统计记一次「其他」收入，住房支出按足额记', () => {
	const home = { type: 'room', loc: 'perth', furniture: {} };
	const hid = week({ cash: 0, home }, 5000);
	const drawn = 5000 - saved(hid.state);
	const other = (hid.state.tally.in.other ?? 0) - (hid.s.tally.in.other ?? 0);
	assert.ok(Math.abs(other - drawn) <= 1, `「其他」收入 ${other} 应等于取出的 ${drawn}`);
	const housing = (hid.state.tally.out.housing ?? 0) - (hid.s.tally.out.housing ?? 0);
	assert.ok(Math.abs(housing - drawn) <= 1, `住房支出 ${housing} 应按足额记（${drawn}）`);
});

test('A1 车辆保险保养：现金不够先取储蓄，不记无保险上路；凑不够照旧记', () => {
	const hid = week({ cash: 0, vehicle: 'car', heat: 0 }, 5000);
	assert.equal(hid.state.heat, 0, `有储蓄不该记无保险上路：${hid.text}`);
	assert.match(hid.text, /保险保养 \$25（其中 \$25 从高息储蓄里取）/);
	const poor = week({ cash: 0, vehicle: 'car', heat: 0 }, 0);
	assert.ok(poor.state.heat > 0, '真没钱照旧记一笔');
	assert.match(poor.text, /没钱续/);
});

test('A1 信用卡、贷款、先买后付：现金不够先取储蓄，不记欠款；凑不够不动储蓄、照旧记欠款', () => {
	const bank = (): PlayerState['bank'] => ({ ...emptyBank(), open: true, card: { limit: 2000, bal: 500, missed: 0 }, loans: [{ kind: 'personal', bal: 1000, pay: 40, rate: 0.002, missed: 0 }], bnpl: [{ amt: 50, left: 3, owe: 0, fees: 0, missed: 0 }] } as never);
	const hid = week({ cash: 0, bank: bank() }, 5000);
	assert.equal(hid.state.bank.card!.missed, 0, hid.text);
	assert.equal(hid.state.bank.loans[0].missed, 0, hid.text);
	assert.equal(hid.state.bank.bnpl[0].missed, 0, hid.text);
	assert.match(hid.text, /现金不够还信用卡，从高息储蓄里取了 \$\d+/);
	assert.match(hid.text, /现金不够还个人贷款，从高息储蓄里取了 \$\d+/);
	assert.match(hid.text, /现金不够还先买后付，从高息储蓄里取了 \$\d+/);
	assert.ok(hid.state.bank.card!.bal < 500 + 50, '信用卡还了最低');
	const short = week({ cash: 0, bank: bank() }, 3);
	assert.equal(short.state.bank.card!.missed, 1, '凑不够照旧记一次');
	assert.equal(saved(short.state), saved(short.s), '凑不够不动储蓄');
});

test('A2 事故损失：自付部分现金不够先从储蓄补，躲不掉；有全险的只付免赔额，比不投保的少付', () => {
	const D = 5;
	const cov = { from: 0, until: 30, claims: [] as number[] };
	const comp = getPolicy('car-comp')!;
	// 身上没现金、钱都在储蓄：以前一分不付，现在照样要付
	const bare = make({ cash: 0, cover: {} });
	bare.holdings = savings(bare, 5000);
	const r0 = settleLoss(bare, { kind: 'collision', amount: 2000 }, D, 4000);
	assert.equal(5000 - saved(bare), 2000, '没保险：储蓄少了全额');
	assert.match(r0.text, /其中 \$2000 从高息储蓄里取/);
	const ins = make({ cash: 0, cover: { 'car-comp': cov } });
	ins.holdings = savings(ins, 5000);
	settleLoss(ins, { kind: 'collision', amount: 2000 }, D, 4000);
	assert.equal(5000 - saved(ins), comp.excess, '有全险：只付免赔额');
	assert.ok(5000 - saved(ins) < 5000 - saved(bare), '买保险真的少付');
	// 现金和储蓄加起来不够：付掉能付的，说清楚差多少
	const thin = make({ cash: 100, cover: {} });
	thin.holdings = savings(thin, 300);
	const r1 = settleLoss(thin, { kind: 'collision', amount: 2000 }, D, 4000);
	assert.equal(thin.cash, 0);
	assert.ok(saved(thin) <= 1);
	assert.match(r1.text, /还有 \$1600 付不出/);
});

test('A2 事件扣钱：现金不够先从储蓄补，存起来躲不掉', () => {
	const s = make({ cash: 50 });
	s.holdings = savings(s, 1000);
	applyEffect(s, { cash: -300 }, WA);
	assert.equal(s.cash, 0);
	assert.ok(Math.abs(1000 - saved(s) - 250) <= 1, `储蓄补了差额 250，实际剩 ${saved(s)}`);
	const rich = make({ cash: 500 });
	rich.holdings = savings(rich, 1000);
	applyEffect(rich, { cash: -300 }, WA);
	assert.equal(rich.cash, 200);
	assert.ok(saved(rich) >= 1000, '现金够就不动储蓄');
});

test('A3 签证过期：店里不能再进货、雇人，辞退照常；签证有效时不受影响', async () => {
	const { shopActions } = await import('../../src/game/core/business.ts');
	const { SHOP_SITES } = await import('../../src/game/data/business.ts');
	const site = SHOP_SITES.find((x) => x.id === 'northbridge')!;
	const shop = { type: 'milk-tea', site: site.id, day: 1, last: 4, stock: 0, staff: 1, tend: -1, rep: 50, debt: 0, bond: 0, hist: [] };
	const base = make({ loc: site.loc, cash: 5000 }, 'student');
	const ok = shopActions({ ...base, biz: { ...base.biz, shop } } as PlayerState);
	assert.equal(ok.restock, undefined);
	assert.equal(ok.hire, undefined);
	const ex = { ...base, visa: { ...base.visa, kind: 'expired' as const }, biz: { ...base.biz, shop } } as PlayerState;
	const no = shopActions(ex);
	assert.match(no.restock!, /签证已过期/);
	assert.match(no.hire!, /签证已过期/);
	assert.equal(no.fire, undefined, '辞退照常可以');
});

test('A4 超市买菜算「买东西」：心愿、主线「买一样用得上的东西」、支线「自己采购一次」都认；没花钱的不算', async () => {
	const { wishMatches } = await import('../../src/game/core/wishes.ts');
	const { stepActMatches } = await import('../../src/game/core/steps.ts');
	const { STORY } = await import('../../src/game/data/story.ts');
	const { SIDE_QUESTS } = await import('../../src/game/data/quests.ts');
	const { groceriesAt } = await import('../../src/game/core/cooking.ts');
	const s = make({ cash: 500, wishes: ['buy'] } as never);
	const offer = groceriesAt(s, WA)[0];
	assert.ok(offer, '珀斯能买菜');
	const a = { t: 'grocery', id: offer.item.id, n: 1 } as const;
	const r = applyAction(s, WA, a);
	assert.ok(r.ok, r.msg);
	assert.ok(r.state.cash < s.cash);
	const buyWish = { id: 'buy', text: '', done: { t: 'buy' as const } };
	assert.ok(wishMatches(buyWish, a, s, r.state), '心愿认买菜');
	assert.equal(wishMatches(buyWish, a, s, s), false, '没花钱不算');
	const step = STORY.flatMap((c) => c.steps).find((x) => x.act?.t === 'buy')!;
	assert.ok(stepActMatches(step, a, s, r.state), '主线的买东西认买菜');
	const side = SIDE_QUESTS.flatMap((q) => q.steps).find((x) => x.id === 'groceries')!;
	assert.ok(stepActMatches(side, a, s, r.state), '支线「自己采购一次」认买菜');
});

test('A5 驾照停驾：货运司机不能上班，停驾结束恢复；不开车的工作不受影响', async () => {
	const { shiftBlocked } = await import('../../src/game/core/engine.ts');
	const job = (career: string, loc: string) => ({ career, loc, level: 0, shifts: 0, good: 0, lastDay: -1 });
	const base = make({ loc: 'kalgoorlie', clock: at(19, 5), job: job('trucker', 'kalgoorlie') } as never, 'local');
	assert.equal(shiftBlocked(base, WA), undefined, '没停驾能上班');
	const banned = { ...base, law: { ...base.law, ban: base.clock + 3 * 1440 } } as PlayerState;
	assert.match(shiftBlocked(banned, WA)!, /驾照停驾中（还剩 3 天）/);
	const over = { ...banned, clock: banned.law.ban + 60 } as PlayerState;
	assert.doesNotMatch(shiftBlocked(over, WA) ?? '', /停驾/, '停驾结束恢复');
	const cafe = make({ loc: 'perth', clock: at(7, 5), job: job('barista', 'perth') } as never, 'local');
	const cafeBan = { ...cafe, law: { ...cafe.law, ban: cafe.clock + 3 * 1440 } } as PlayerState;
	assert.equal(shiftBlocked(cafeBan, WA), shiftBlocked(cafe, WA), '咖啡店不看驾照');
});

test('A6 186 提名：担保满年限后辞职或换职业就不能递，回到担保职业又可以；条件清单同步', async () => {
	const { routeUnmet, routeChecklist } = await import('../../src/game/core/immigration.ts');
	const Y = 365;
	const base = make({ clock: at(10, 900), job: { loc: 'perth', career: 'barista', level: 1 } } as never, 'local');
	const s = { ...base, visa: { ...base.visa, kind: 'sponsored', until: 9999, ielts: 8, sponsor: { career: 'barista', days: 2 * Y }, age0: 30 - Math.floor(900 / Y) } } as PlayerState;
	assert.equal(routeUnmet(s, WA, 'ens'), undefined);
	const quit = { ...s, job: null } as PlayerState;
	assert.match(routeUnmet(quit, WA, 'ens')!, /要还在担保你的咖啡店工作/);
	assert.equal(routeChecklist(quit, WA, 'ens').find((c) => /担保你的雇主/.test(c.label))!.ok, false);
	const other = { ...s, job: { ...s.job!, career: 'bartender' } } as PlayerState;
	assert.match(routeUnmet(other, WA, 'ens')!, /咖啡店/);
	assert.ok(routeChecklist(s, WA, 'ens').every((c) => c.ok));
});
