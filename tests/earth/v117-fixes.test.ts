// v117 的十处修正（docs/earth-game/security-review.md S-35 起、各系统文档的 v117 说明）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { applyForHome, doExperience, experiencesAt, homesAt, inspectHome, netWorth } from '../../src/game/core/engine.ts';
import { settleLoss } from '../../src/game/core/insurance.ts';
import { applyOffence, demeritTotal } from '../../src/game/core/law.ts';
import { assetPrice, getAsset } from '../../src/game/core/market.ts';
import { petAction } from '../../src/game/core/pets.ts';
import { addRejected, cleanRental, emptyRental, REJECT_MAX, rejectedToday } from '../../src/game/core/rental.ts';
import { clubRenewBlocked, joinClub } from '../../src/game/core/sports.ts';
import { taxTick } from '../../src/game/core/tax.ts';
import { YEAR_DAYS } from '../../src/game/core/time.ts';
import { weatherOn } from '../../src/game/core/weather.ts';
import { SHOP_RULES, SHOP_SITES } from '../../src/game/data/business.ts';
import { EXPERIENCES } from '../../src/game/data/experiences.ts';
import { getPolicy } from '../../src/game/data/insurance.ts';
import { DEMERITS } from '../../src/game/data/law.ts';
import { getPetKind } from '../../src/game/data/pets.ts';
import { PROPERTIES } from '../../src/game/data/properties.ts';
import { CLUBS, SPORT_RULES } from '../../src/game/data/sports.ts';
import { TAX_GAME } from '../../src/game/data/tax.ts';
import { WA } from '../../src/game/data/wa.ts';
import { sportsCard } from '../../src/game/ui/sports-card.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const locs = new Set(WA.locations.map((l) => l.id));
const make = (over: Partial<PlayerState> = {}, origin = 'student'): PlayerState => ({
	...createCharacter({ id: 'v117-player', name: '测', avatar: '🧑', origin, region: 'wa', spawn: WA.spawn, seed: 7 }),
	needs: { hunger: 90, energy: 90, hygiene: 90, fun: 60, social: 90 },
	loc: 'perth', cash: 5000, clock: at(10, 5), nextWeek: 99999,
	...over,
});
const savings = (state: PlayerState, dollars: number): PlayerState['holdings'] => ({ savings: { units: dollars / assetPrice(state, getAsset('savings')!), cost: dollars } });
const saved = (state: PlayerState) => Math.round((state.holdings.savings?.units ?? 0) * assetPrice(state, getAsset('savings')!));

test('寄养超期（v117）：在别处送回救助站也要结清超期费，现金不够先取储蓄；没超期不收', () => {
	const dog = getPetKind('dog')!;
	const pet = { kind: 'dog', name: '豆豆', from: 'shelter' as const, since: 0, bond: 50, fedDay: 0, playDay: -1, walkDay: -1, vetDay: 0, board: { loc: 'perth', until: 10 } };
	const s = make({ loc: 'fremantle', clock: at(10, 30), pet });
	const r = petAction(s, WA, 'rehome');
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.pet, null);
	assert.equal(s.cash - r.state.cash, 20 * dog.board, '超期 20 天');
	assert.match(r.msg, new RegExp(`补交超期 20 天的寄养费 \\$${20 * dog.board}`));
	// 和回去接的收费一样
	const pick = petAction({ ...s, loc: 'perth' }, WA, 'pickup');
	assert.equal(pick.state.cash, r.state.cash);
	// 现金存进储蓄躲不掉
	const hid = make({ loc: 'fremantle', clock: at(10, 30), pet, cash: 0 });
	hid.holdings = savings(hid, 5000);
	const h = petAction(hid, WA, 'rehome');
	assert.equal(h.state.cash, 0);
	assert.ok(Math.abs(5000 - saved(h.state) - 20 * dog.board) <= 1, `储蓄少了超期费，实际剩 ${saved(h.state)}`);
	assert.match(h.msg, /从高息储蓄里取/);
	// 真没钱：付能付的，不欠
	const poor = petAction(make({ loc: 'fremantle', clock: at(10, 30), pet, cash: 100 }), WA, 'rehome');
	assert.ok(poor.ok);
	assert.equal(poor.state.cash, 0);
	// 没超期、没寄养：不收
	for (const p of [{ ...pet, board: { loc: 'perth', until: 30 } }, { ...pet, board: null }]) {
		const ok = petAction(make({ loc: 'fremantle', clock: at(10, 30), pet: p }), WA, 'rehome');
		assert.ok(ok.ok);
		assert.equal(ok.state.cash, 5000);
		assert.doesNotMatch(ok.msg, /补交/);
	}
});

test('俱乐部会费（v117）：最多预付 clubAhead 期，再续被拒、不扣钱；续满的存档清洗后不变；页面按钮变灰', () => {
	const club = CLUBS.find((c) => c.loc === 'perth') ?? CLUBS[0];
	let s = make({ loc: club.loc, cash: 100000 });
	const d = Math.floor(s.clock / 1440);
	assert.equal(SPORT_RULES.clubAhead, 13, '文档和提示写的是 13 期');
	for (let i = 1; i <= SPORT_RULES.clubAhead; i++) {
		const r = joinClub(s, club.id);
		assert.ok(r.ok, `第 ${i} 次：${r.msg}`);
		s = r.state;
		assert.equal(s.sport.club!.until, d + i * SPORT_RULES.clubDays);
	}
	assert.match(clubRenewBlocked(s, club.id) ?? '', /最多预付 13 期/);
	const over = joinClub(s, club.id);
	assert.ok(!over.ok);
	assert.equal(over.state.cash, s.cash, '被拒不扣钱');
	assert.match(over.msg, /最多预付/);
	// 付过钱的有效期读档后一天不少
	assert.equal(sanitizeState(structuredClone(s), locs)!.sport.club!.until, s.sport.club!.until);
	// 过一天又能续一期（上限跟着今天走）
	const next = { ...s, clock: s.clock + SPORT_RULES.clubDays * 1440 };
	assert.equal(clubRenewBlocked(next, club.id), undefined);
	assert.ok(joinClub(next, club.id).ok);
	// 没入会、别的俱乐部：不拦
	assert.equal(clubRenewBlocked(make(), club.id), undefined);
	assert.equal(clubRenewBlocked(s, 'no-such-club'), undefined);
	// 页面：续满时按钮带原因
	assert.match(sportsCard(s, WA, String), /最多预付 13 期/);
	assert.doesNotMatch(sportsCard(next, WA, String), /最多预付 13 期/);
});

test('理赔日志（v117）：超出车值不赔的部分和免赔额分开写，免赔额和保单上的一致', () => {
	const pol = getPolicy('car-comp')!;
	const cover = { 'car-comp': { from: 0, until: 100, claims: [] } };
	// 车值 1350、损失 1800：可赔 1350，免赔额 800，理赔 550，自付 1250 = 800 + 450
	const a = settleLoss(make({ cover }), { kind: 'collision', amount: 1800 }, 10, 1350);
	assert.equal(a.youPay, 1800 - (1350 - pol.excess));
	assert.match(a.text, new RegExp(`自付 \\$${a.youPay}（免赔额 \\$${pol.excess}，车只值 \\$1350，超出的 \\$450 不赔）`));
	// 车值够：只有免赔额
	const b = settleLoss(make({ cover }), { kind: 'collision', amount: 1800 }, 10, 20000);
	assert.equal(b.youPay, pol.excess);
	assert.match(b.text, new RegExp(`自付 \\$${pol.excess}（免赔额）。`));
	assert.doesNotMatch(b.text, /车只值/);
	// 车值不到免赔额：保险一分不赔，不能写成「没超过免赔额」
	const c = settleLoss(make({ cover }), { kind: 'collision', amount: 1800 }, 10, 500);
	assert.equal(c.insurerPays, 0);
	assert.equal(c.youPay, 1800);
	assert.doesNotMatch(c.text, /没超过/);
	assert.match(c.text, new RegExp(`最多赔到车值 \\$500，不到免赔额 \\$${pol.excess}，保险不赔`));
	// 损失真的不到免赔额：照旧
	const d = settleLoss(make({ cover }), { kind: 'collision', amount: pol.excess - 100 }, 10, 20000);
	assert.match(d.text, new RegExp(`没超过.*免赔额 \\$${pol.excess}`));
	const e = settleLoss(make({ cover }), { kind: 'collision', amount: pol.excess }, 10, 20000);
	assert.match(e.text, /没超过/, '刚好等于免赔额也算没超过');
});

test('欠税（v117）：分期现金不够先取储蓄，取出的不重复记账；净资产减掉欠税和没交的罚款', () => {
	const base = make({ cash: 0 });
	base.holdings = savings(base, 20000);
	base.tax = { ...base.tax, debt: 5000 };
	const want = Math.max(TAX_GAME.planMin, Math.ceil(5000 * TAX_GAME.planShare));
	const s = structuredClone(base);
	let told = 0;
	const lines = taxTick(s, (n) => { told += n; });
	assert.equal(s.tax.debt, 5000 - want, '照常扣一期');
	assert.equal(s.cash, 0);
	assert.equal(told, want, '告诉调用方从储蓄取了多少');
	assert.ok(Math.abs(20000 - saved(s) - want) <= 1);
	assert.ok(lines.some((l) => l.includes('分期补税') && l.includes('从高息储蓄里取')), lines.join('|'));
	// 现金够：不动储蓄
	const rich = structuredClone({ ...base, cash: 3000 });
	taxTick(rich, () => assert.fail('不该取储蓄'));
	assert.equal(rich.cash, 3000 - want);
	// 真没钱：这期不扣，也不写日志
	const poor = make({ cash: 0 });
	poor.tax = { ...poor.tax, debt: 5000 };
	assert.ok(!taxTick(poor).some((l) => l.includes('分期补税')));
	assert.equal(poor.tax.debt, 5000);
	// 整周结算走一遍：生涯统计里取出的记一次「其他」收入、补税记一次「其他」支出
	const wk = make({ cash: 0, clock: at(20, 6), nextWeek: 7 });
	wk.holdings = savings(wk, 20000);
	wk.tax = { ...wk.tax, debt: 5000 };
	const r = applyAction(wk, WA, { t: 'activity', id: 'sleep-shelter' });
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.tax.debt, 5000 - want);
	// 对照：同一周、没欠税（这一周别的固定开销两边一样）
	const ctl = structuredClone(wk);
	ctl.tax = { ...ctl.tax, debt: 0 };
	const c = applyAction(ctl, WA, { t: 'activity', id: 'sleep-shelter' });
	assert.ok(c.ok, c.msg);
	assert.equal((r.state.tally.in.other ?? 0) - (c.state.tally.in.other ?? 0), want, '取出的只记一次');
	assert.equal((r.state.tally.out.other ?? 0) - (c.state.tally.out.other ?? 0), want, '补税照记支出');
	assert.ok(Math.abs(saved(c.state) - saved(r.state) - want) <= 1, '储蓄只多取了这一期补税');
	// 净资产
	const w0 = make({ cash: 10000 });
	const debt = structuredClone(w0);
	debt.tax = { ...debt.tax, debt: 3000 };
	debt.law = { ...debt.law, owed: 400 };
	assert.equal(netWorth(debt), netWorth(w0) - 3400);
	const paid = structuredClone({ ...debt, cash: 10000 - 3000 });
	paid.tax = { ...paid.tax, debt: 0 };
	assert.equal(netWorth(paid), netWorth(debt), '还税不改变净资产');
});

test('店铺口碑（v117）：存档清洗留一位小数，每天 +0.5 不再被抹掉；乱写的回到起始值', () => {
	const site = SHOP_SITES.find((x) => x.loc === 'perth')!;
	const withRep = (rep: unknown) => {
		const s = make();
		const raw = { ...s, biz: { ...s.biz, opened: true, shop: { type: 'phone-repair', site: site.id, day: 1, last: 4, stock: 10, staff: 1, tend: -1, rep, debt: 0, bond: 0, hist: [] } } };
		return sanitizeState(raw as never, locs)!.biz.shop!.rep;
	};
	assert.equal(withRep(50.5), 50.5);
	assert.equal(withRep(50.54), 50.5);
	assert.equal(withRep(50.56), 50.6);
	assert.equal(withRep(99.99), 100);
	assert.equal(withRep(150), 100);
	assert.equal(withRep(-3), 0);
	for (const bad of [NaN, Infinity, '60', null, undefined]) assert.equal(withRep(bad), SHOP_RULES.repStart, String(bad));
	assert.equal(SHOP_RULES.repServed * 10 % 1, 0, '每天的增量不能比一位小数更细，不然还是会被清洗抹掉');
	// 每天结算一次、每次都过一遍清洗（服务端就是这样）：口碑要能涨
	let s = make({ cash: 100000, clock: at(9, 11) });
	s = { ...s, biz: { ...s.biz, opened: true, shop: { type: 'phone-repair', site: site.id, day: 9, last: 10, stock: 60, staff: 1, tend: -1, rep: 50, debt: 0, bond: 0, hist: [] } } };
	let ups = 0;
	for (let d = 0; d < 6; d++) {
		s = { ...s, clock: at(9, 12 + d), pending: null, needs: { hunger: 90, energy: 90, hygiene: 90, fun: 90, social: 90 } };
		const before = s.biz.shop!.rep;
		const r = applyAction(s, WA, { t: 'biz', op: 'restock', qty: 60 } as never);
		assert.ok(r.ok, r.msg);
		s = sanitizeState(r.state, locs)!;
		if (!s.biz.shop) break;
		assert.equal(s.biz.shop.rep, r.state.biz.shop!.rep, '清洗不改规则算出来的口碑');
		if (s.biz.shop.rep - before === SHOP_RULES.repServed) ups++;
	}
	assert.ok(ups > 0, '至少有一天 +0.5 留住了');
});

test('心愿「想学点新东西」（v117）：上学历课也算', () => {
	const s = make({ wishes: ['learn'], wishDay: 5, certs: [] } as never); // certs: []：v119 起留学生开局带英语，这里要能报英语班
	const r = applyAction(s, WA, { t: 'study', id: 'english-class' } as never);
	assert.ok(r.ok, r.msg);
	assert.ok(!(r.state as unknown as { wishes: string[] }).wishes.includes('learn'), '心愿达成后从清单里去掉');
});

test('物业费（v117）：现金不够先取储蓄，不记欠款；真没钱照旧记一次欠款', () => {
	const flat = PROPERTIES.find((p) => p.id === 'perth-apartment')!;
	const week = (cash: number, dollars: number) => {
		const s = make({ cash, clock: at(20, 6), nextWeek: 7, properties: [{ id: flat.id, loan: 0, rented: false, missed: 0 }] }, 'backpacker');
		if (dollars) s.holdings = savings(s, dollars);
		const r = applyAction(s, WA, { t: 'activity', id: 'sleep-shelter' });
		assert.ok(r.ok, r.msg);
		return { s, state: r.state, p: r.state.properties.find((x) => x.id === flat.id)!, text: r.state.journal.map((j) => j.text).join('|') };
	};
	const hid = week(0, 5000);
	assert.equal(hid.p.missed, 0, '有储蓄就不算欠款');
	assert.ok(Math.abs(5000 - saved(hid.state) - flat.weekly) <= 1, `储蓄少了物业费 ${flat.weekly}，实际剩 ${saved(hid.state)}`);
	assert.match(hid.text, new RegExp(`物业费 \\$${flat.weekly}（其中 \\$${flat.weekly} 从高息储蓄里取）`));
	assert.equal((hid.state.tally.in.other ?? 0) - (hid.s.tally.in.other ?? 0), flat.weekly, '取出的记一次「其他」收入');
	const poor = week(0, 0);
	assert.equal(poor.p.missed, 1);
	assert.match(poor.text, /付不起/);
	// 加上储蓄也凑不够：储蓄不动，照旧记一次欠款
	const short = week(0, flat.weekly - 1);
	assert.equal(short.p.missed, 1);
	assert.equal(saved(short.state), saved(short.s), '凑不够就不取');
	assert.equal(short.state.cash, 0);
	assert.equal((short.state.tally.in.other ?? 0) - (short.s.tally.in.other ?? 0), 0);
	// 现金加储蓄刚好够
	const exact = week(10, flat.weekly - 10);
	assert.equal(exact.p.missed, 0);
	assert.equal(exact.state.cash, 0);
	const rich = week(1000, 5000);
	assert.equal(rich.p.missed, 0);
	assert.ok(saved(rich.state) >= 5000, '现金够就不动储蓄');
	assert.doesNotMatch(rich.text, /物业费[^|]*从高息储蓄里取/);
});

test('拒租记录（v117）：在别处被拒不盖掉前一处的；清洗认新旧三种形状，丢掉乱写的，条数有上限', () => {
	let rj = addRejected(null, 'perth', 'room', 3);
	rj = addRejected(rj, 'fremantle', 'room', 3);
	rj = addRejected(rj, 'fremantle', 'room', 3);
	assert.deepEqual(rj, { day: 3, homes: ['perth|room', 'fremantle|room'] });
	const r = { ...emptyRental(), rejected: rj };
	assert.ok(rejectedToday(r, 'perth', 'room', 3), '回到珀斯仍然被挡');
	assert.ok(rejectedToday(r, 'fremantle', 'room', 3));
	assert.ok(!rejectedToday(r, 'perth', 'flat', 3));
	assert.ok(!rejectedToday(r, 'perth', 'room', 4), '第二天解除');
	assert.deepEqual(addRejected(rj, 'perth', 'flat', 4), { day: 4, homes: ['perth|flat'] }, '换了一天从头记');
	// 页面上：回到珀斯那套房还是灰的
	const back = make({ clock: at(9, 3), loc: 'perth', rental: r }, 'backpacker');
	assert.match(homesAt(back, WA).find((o) => o.home.id === 'room')!.blocked ?? '', /被拒/);
	// 清洗
	const clean = (rejected: unknown) => cleanRental({ ...emptyRental(), rejected }, null, 3, locs).rejected;
	assert.deepEqual(clean(rj), rj);
	assert.deepEqual(clean(clean(rj)), rj, '幂等');
	assert.deepEqual(clean({ loc: 'perth', day: 3, homes: ['room', 'flat'] }), { day: 3, homes: ['perth|room', 'perth|flat'] }, 'v115 的形状');
	assert.deepEqual(clean({ loc: 'perth', home: 'room', day: 3 }), { day: 3, homes: ['perth|room'] }, '更早的形状');
	assert.equal(clean({ day: 2, homes: ['perth|room'] }), null, '不是今天的没用');
	assert.equal(clean({ day: 3, homes: ['atlantis|room', 'perth|castle', 'perth|room|x', 'room', 7, null] }), null, '地点、房型不认识的，没有地点的，都丢掉');
	assert.deepEqual(clean({ day: 3, homes: ['perth|room', 'perth|room', 'atlantis|room'] }), { day: 3, homes: ['perth|room'] }, '去重');
	const many = Array.from({ length: 200 }, (_, i) => `${WA.locations[i % WA.locations.length].id}|${['room', 'flat', 'studio', 'house'][Math.floor(i / WA.locations.length) % 4]}`);
	assert.ok((clean({ day: 3, homes: many })?.homes.length ?? 0) <= REJECT_MAX);
	let grow: ReturnType<typeof addRejected> | null = null;
	for (const k of many) grow = addRejected(grow, k.split('|')[0], k.split('|')[1], 3);
	assert.ok(grow!.homes.length <= REJECT_MAX, '规则这边也不让它无限长');
});

test('驾照扣分（v117）：「3 年内」按 3 个游戏年算，过了就不计', () => {
	assert.equal(DEMERITS.windowDays, 3 * YEAR_DAYS);
	const s = make({ clock: at(12, 10) });
	applyOffence(s, 'speed-mid');
	const pts = demeritTotal(s);
	assert.ok(pts > 0);
	assert.equal(demeritTotal({ ...s, clock: at(11, 10 + 3 * YEAR_DAYS) }), pts, '差一小时满 3 年：还在');
	assert.equal(demeritTotal({ ...s, clock: at(12, 10 + 3 * YEAR_DAYS) }), 0, '满 3 个游戏年：过期');
});

test('出海的体验（v117）：风暴天取消，不出海的照常；标了出海的就是坐船下海那几项', () => {
	assert.deepEqual(EXPERIENCES.filter((e) => e.exposed === 'sea').map((e) => e.id).sort(), ['albany-whales', 'big-duck-boat', 'bunbury-dolphin-cruise', 'cape-jervis-fishing', 'coral-bay-glass-boat', 'coral-bay-snorkel', 'dirk-hartog-day', 'dolphin-sanctuary-kayak', 'fest-lights-cruise', 'geraldton-seal-kayak', 'hedland-harbour-tour', 'lake-argyle-cruise', 'mandurah-dolphin-cruise', 'mandurah-jetski', 'ningaloo-glass-boat', 'oyster-deck', 'recherche-cruise', 'rottnest-snorkel-boat', 'sea-lion-swim', 'seal-island-cruise', 'shark-cage-dive', 'swan-cruise', 'whale-shark-swim', 'wild-seafood-cruise', 'willie-creek-pearls']);
	// v182：鲸鲨同游有了季节（3–8 月），风暴天的检查换成全年都开的宁格鲁玻璃底船
	let storm = -1, fine = -1;
	for (let d = 0; d < 2000 && (storm < 0 || fine < 0); d++) {
		const sea = !!weatherOn('exmouth', d).closesSea;
		if (sea && storm < 0) storm = d;
		if (!sea && fine < 0) fine = d;
	}
	assert.ok(storm >= 0 && fine >= 0, '2000 天里埃克斯茅斯应该既有风暴天也有好天');
	const on = (day: number) => make({ loc: 'exmouth', cash: 2000, clock: at(8, day) });
	const bad = doExperience(on(storm), WA, 'ningaloo-glass-boat');
	assert.ok(!bad.ok);
	assert.match(bad.msg, /风暴/);
	assert.equal(bad.state.cash, 2000, '不扣钱');
	assert.match(experiencesAt(on(storm), WA).find((o) => o.exp.id === 'ningaloo-glass-boat')!.blocked ?? '', /风暴/);
	const good = doExperience(on(fine), WA, 'ningaloo-glass-boat');
	assert.ok(good.ok, good.msg);
	// 不出海的项目风暴天不受这条影响
	for (const e of EXPERIENCES.filter((x) => x.exposed !== 'sea' && !x.festival)) {
		for (let d = 0; d < 400; d++) {
			if (!weatherOn(e.loc, d).closesSea) continue;
			const s = make({ loc: e.loc, cash: 5000, clock: at(e.hours ? e.hours[0] : 10, d) });
			assert.doesNotMatch(experiencesAt(s, WA).find((o) => o.exp.id === e.id)?.blocked ?? '', /风暴/, e.id);
			break;
		}
	}
});

test('拒租记录走引擎（v117）：珀斯被拒 → 弗里曼特尔被拒 → 当天回珀斯还是不能申请；别处的同名房型不受牵连', () => {
	/** 在当前地点看房再申请，换种子直到被拒 */
	const rejectedAt = (from: PlayerState): PlayerState => {
		const seen = inspectHome(from, WA, 'room');
		assert.ok(seen.ok, seen.msg);
		for (let seed = 1; seed < 400; seed++) {
			const r = applyForHome({ ...seen.state, seed }, WA, 'room', 'fixed');
			assert.ok(r.ok, r.msg);
			if (!r.state.home) return r.state;
		}
		return assert.fail('400 个种子都没被拒');
	};
	const blockedAt = (s: PlayerState, loc: string) => homesAt({ ...s, loc }, WA).find((o) => o.home.id === 'room')?.blocked ?? '';
	const p = rejectedAt(make({ loc: 'perth', clock: at(9, 3), cash: 3000 }, 'backpacker'));
	assert.deepEqual(p.rental.rejected, { day: 3, homes: ['perth|room'] });
	assert.match(blockedAt(p, 'perth'), /被拒/);
	assert.doesNotMatch(blockedAt(p, 'fremantle'), /被拒/, '只在珀斯被拒，弗里曼特尔的同名房型照常能申请');
	const f = rejectedAt({ ...p, loc: 'fremantle', clock: at(13, 3) });
	assert.deepEqual(f.rental.rejected, { day: 3, homes: ['perth|room', 'fremantle|room'] });
	const back = { ...f, loc: 'perth', clock: at(17, 3) };
	assert.match(blockedAt(back, 'perth'), /被拒/, '回到珀斯那套房还是挡着');
	const again = applyForHome(back, WA, 'room', 'fixed');
	assert.ok(!again.ok);
	assert.match(again.msg, /被拒/);
	assert.equal(again.state.seed, back.seed, '不掷骰子');
	assert.doesNotMatch(blockedAt({ ...back, clock: at(9, 4) }, 'perth'), /被拒/, '第二天解除');
});
