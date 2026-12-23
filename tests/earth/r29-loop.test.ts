import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanParkDay, createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { doExperience, experiencesAt, getLocation, pickArrivalEvent, resolveEvent, startEvent } from '../../src/game/core/engine.ts';
import { weatherOn } from '../../src/game/core/weather.ts';
import { eventReady } from '../../src/game/core/event-rules.ts';
import { EVENTS } from '../../src/game/data/events.ts';
import { CHAIN_EVENTS } from '../../src/game/data/events-chains.ts';
import { dayOf } from '../../src/game/core/time.ts';
import { EXPERIENCES } from '../../src/game/data/experiences.ts';
import { STORY } from '../../src/game/data/story.ts';
import { SIDE_QUESTS } from '../../src/game/data/quests.ts';
import { returnView } from '../../src/game/core/onboard.ts';
import { achievements } from '../../src/game/core/achievements.ts';
import { RECIPES } from '../../src/game/data/cooking.ts';
import { openEstimate, settleShopDay, shopDailyCost } from '../../src/game/core/business.ts';
import { budgetNote } from '../../src/game/ui/business.ts';
import { GST, SHOP_RULES, SHOP_SITES, SHOP_TYPES } from '../../src/game/data/business.ts';
import { venueAction } from '../../src/game/core/venues.ts';
import { VISA } from '../../src/game/data/education.ts';
import { fortnightOf, visaCapped, workedMinutes, workMinutesLeft } from '../../src/game/core/visa.ts';
import { WA } from '../../src/game/data/wa.ts';
import type { PlayerState, Region, Venue } from '../../src/game/core/types.ts';

const cafe: Venue = { id: 't-cafe', loc: 'perth', name: 't-cafe', lat: -31.95, lon: 115.86, type: 'cafe', source: 'seed' };
const R: Region = { ...WA, venues: [cafe] };
const T0 = Date.UTC(2026, 10, 14, 1, 0);
const MIN = 60_000;
const at = { venue: cafe.id, lat: cafe.lat, lon: cafe.lon, acc: 10 };

/** 学期中的学生签证，这两周已经打了 worked 分钟 */
function student(worked: number): PlayerState {
	const s = createCharacter({ id: 'r29-student', name: '测', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 7 });
	const st: PlayerState = { ...s, tax: { ...s.tax, tfn: 0 }, workLog: { f: fortnightOf(s.clock), min: worked } };
	assert.ok(visaCapped(st), '前提：开局学生在学期中，受两周工时限制');
	return st;
}

test('实地打卡上班算进学生签证两周工时（第二十九轮 D26）', () => {
	const cap = VISA.capHours * 60;
	// 1. 还有余量：下班后计薪的分钟数记进签证工时
	const s = student(cap - 300);
	const inn = venueAction(s, R, { op: 'work', ...at }, T0);
	assert.ok(inn.ok && inn.state.clockIn, inn.msg);
	const out = venueAction(inn.state, R, { op: 'work', ...at }, T0 + 120 * MIN);
	assert.ok(out.ok, out.msg);
	assert.equal(out.state.workLog.min, cap - 300 + 120, '两小时记进签证工时');
	assert.equal(out.state.realWork.min, 120);

	// 2. 只剩 60 分钟：待了 2 小时只计 60 分钟，说明原因
	const s2 = student(cap - 60);
	const in2 = venueAction(s2, R, { op: 'work', ...at }, T0);
	assert.ok(in2.ok && in2.state.clockIn, in2.msg);
	const out2 = venueAction(in2.state, R, { op: 'work', ...at }, T0 + 120 * MIN);
	assert.ok(out2.ok, out2.msg);
	assert.equal(out2.state.realWork.min, 60, '只计到签证上限');
	assert.equal(out2.state.workLog.min, cap);
	assert.equal(out2.state.clock, s2.clock + 60, '游戏时间按计薪时长走');
	assert.match(out2.msg, /签证工时到这里就满了/);
	const pay2 = out2.state.cash - s2.cash;
	const full = out.state.cash - s.cash;
	assert.ok(pay2 > 0 && pay2 < full, `60 分钟的工资少于 120 分钟（${pay2} < ${full}）`);

	// 3. 已经打满：不能打上班卡
	const s3 = student(cap);
	assert.equal(workMinutesLeft(s3), 0);
	const in3 = venueAction(s3, R, { op: 'work', ...at }, T0);
	assert.equal(in3.ok, false);
	assert.match(in3.msg, /每两周最多打工/);
	assert.equal(in3.state.clockIn ?? null, null);

	// 4. 打上班卡时还有余量，下班前在游戏里打满了：这次不计薪，卡清掉
	const in4 = venueAction(student(cap - 60), R, { op: 'work', ...at }, T0);
	assert.ok(in4.ok && in4.state.clockIn, in4.msg);
	const full4: PlayerState = { ...in4.state, workLog: { f: fortnightOf(in4.state.clock), min: cap } };
	const out4 = venueAction(full4, R, { op: 'work', ...at }, T0 + 120 * MIN);
	assert.ok(out4.ok, out4.msg);
	assert.match(out4.msg, /每两周最多打工.*不计薪/);
	assert.equal(out4.state.cash, full4.cash, '不发钱');
	assert.equal(out4.state.clockIn, null);
	assert.equal(workedMinutes(out4.state), cap, '不多记');

	// 5. 不受限的人（毕业后工签）不受影响
	const bp = createCharacter({ id: 'r29-bp', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 7 });
	const free: PlayerState = { ...bp, tax: { ...bp.tax, tfn: 0 }, loc: 'perth' };
	assert.equal(visaCapped(free), false, '前提：不受限');
	const i5 = venueAction(free, R, { op: 'work', ...at }, T0);
	const o5 = venueAction(i5.state, R, { op: 'work', ...at }, T0 + 120 * MIN);
	assert.equal(o5.state.realWork.min, 120);
	assert.equal(workedMinutes(o5.state), workedMinutes(free) + 120, '不受限也记工时（中途开学接着算）');

	// 6. 上一个两周打满了，新的两周重新算：能打上班卡，下班计满两小时，工时从 120 记起
	const prev: PlayerState = { ...student(0), workLog: { f: fortnightOf(student(0).clock) - 1, min: cap } };
	assert.equal(workMinutesLeft(prev), cap, '前提：新的两周还没打过');
	const i6 = venueAction(prev, R, { op: 'work', ...at }, T0);
	assert.ok(i6.ok && i6.state.clockIn, i6.msg);
	const o6 = venueAction(i6.state, R, { op: 'work', ...at }, T0 + 120 * MIN);
	assert.equal(o6.state.realWork.min, 120);
	assert.deepEqual(o6.state.workLog, { f: fortnightOf(prev.clock), min: 120 });
});

test('西澳国家公园一日票：同一天第二个收费公园不再收票钱（第二十九轮，第二十七轮遗留）', () => {
	const base = createCharacter({ id: 'r29-park', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 7 });
	const day = dayOf(base.clock) + 1;
	const s: PlayerState = { ...base, loc: 'pemberton', cash: 500, clock: day * 1440 + 10 * 60 };
	assert.equal(s.parkDay, -1, '新角色没买过');
	const offer = (st: PlayerState, id: string) => experiencesAt(st, WA).find((o) => o.exp.id === id)!;
	assert.equal(offer(s, 'gloucester-tree').price, 18);
	const a = doExperience(s, WA, 'gloucester-tree');
	assert.ok(a.ok, a.msg);
	assert.equal(a.state.cash, 500 - 18);
	assert.equal(a.state.parkDay, day);
	const o2 = offer(a.state, 'beedelup-falls');
	assert.equal(o2.price, 0);
	assert.equal(o2.passSaved, 18);
	const b = doExperience(a.state, WA, 'beedelup-falls');
	assert.ok(b.ok, b.msg);
	assert.equal(b.state.cash, a.state.cash, '同一天不再收');
	assert.match(b.msg, /省了 \$18/);
	// 第二天重新收
	const next: PlayerState = { ...b.state, clock: (day + 1) * 1440 + 10 * 60 };
	assert.equal(offer(next, 'gloucester-tree').price, 18);
	assert.equal(offer(next, 'gloucester-tree').passSaved, undefined);
	// 不是国家公园门票的项目不受影响，也不记票
	const fs: PlayerState = { ...b.state, loc: 'fremantle' };
	for (const o of experiencesAt(fs, WA)) assert.equal(o.passSaved, undefined, o.exp.id);
	const fresh: PlayerState = { ...s, loc: 'fremantle', cash: 500, clock: day * 1440 + 19 * 60 };
	const paid = experiencesAt(fresh, WA).find((o) => o.price > 0 && !o.exp.parkPass && !o.blocked);
	assert.ok(paid, '前提：弗里曼特尔有收费的非公园项目');
	const d = doExperience(fresh, WA, paid.exp.id);
	assert.ok(d.ok, d.msg);
	assert.equal(d.state.parkDay, -1, `做 ${paid.exp.id} 不算买了公园票`);
	assert.equal(offer({ ...d.state, loc: 'pemberton' }, 'gloucester-tree').price, 18, '之后去公园照常收票');
	// 卡尔巴里海崖的野花步道不算公园门票（没核实收不收）
	assert.equal(EXPERIENCES.find((e) => e.id === 'fest-wildflower-walk')?.parkPass, undefined);
	// 标了 parkPass 的都是西澳的、票钱不超过价钱
	const passes = EXPERIENCES.filter((e) => e.parkPass);
	assert.ok(passes.length >= 3);
	for (const e of passes) assert.ok(e.parkPass! <= e.price && WA.locations.some((l) => l.id === e.loc), e.id);
});

test('parkDay 存档清洗：旧存档、坏值、未来日期记 -1，幂等', () => {
	const c = 3 * 1440 + 600;
	assert.equal(cleanParkDay(undefined, c), -1);
	for (const bad of [null, 'x', [], {}, NaN, 1.5, -2, 4, 1e12]) assert.equal(cleanParkDay(bad, c), -1, String(bad));
	assert.equal(cleanParkDay(3, c), 3);
	assert.equal(cleanParkDay(0, c), 0);
	const s = createCharacter({ id: 'r29-park2', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 7 });
	const old = { ...s } as Record<string, unknown>;
	delete old.parkDay;
	const once = sanitizeState(old);
	assert.ok(once);
	assert.equal(once!.parkDay, -1);
	const kept = sanitizeState({ ...s, parkDay: dayOf(s.clock) })!;
	assert.equal(kept.parkDay, dayOf(s.clock));
	assert.deepEqual(sanitizeState(kept), kept);
});

test('回流卡片：主线写完后显示进行中的支线停在哪一步（第二十九轮 A12）', () => {
	const today = 20_400;
	const s0 = createCharacter({ id: 'r29-back', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 3 });
	const back: PlayerState = { ...s0, onboard: { ...s0.onboard, back: { day: today, gap: 6, seen: false } } };
	const jack = { score: 30, last: {}, seen: [], known: [] };
	const done: PlayerState = { ...back, story: { ch: STORY.length, done: {} }, relations: { ...back.relations, jack } };
	const v = returnView(done, today)!;
	assert.equal(v.story, null);
	assert.equal(v.side?.title, '老杰克的早班船');
	assert.equal(v.side?.step, '下一步：在弗里曼特尔钓到 2 回鱼（0/2）');
	// 做了一回：进度跟着走
	const one: PlayerState = { ...done, side: { ...done.side, cur: { 'jack-early-boat': { 'fish-freo': 1 } } } };
	assert.equal(returnView(one, today)!.side?.step, '下一步：在弗里曼特尔钓到 2 回鱼（1/2）');
	// 支线做完了、或者还没解锁：不写这一条（主线写完后「过上本地人的日子」自动接下，写的是它）
	assert.notEqual(returnView({ ...done, side: { ...done.side, done: ['jack-early-boat'] } }, today)!.side?.title, '老杰克的早班船');
	assert.notEqual(returnView({ ...back, story: { ch: STORY.length, done: {} } }, today)!.side?.title, '老杰克的早班船');
	// 所有支线都做完：不写这一行
	const all = SIDE_QUESTS.map((q) => q.id);
	assert.equal(returnView({ ...done, side: { ...done.side, done: all } }, today)!.side, null);
	// 主线没写完：只写主线，不写支线
	const mid = returnView({ ...back, relations: { ...back.relations, jack } }, today)!;
	assert.ok(mid.story);
	assert.equal(mid.side, null);
});

test('开店卡写出雇一个人以后一天大约净赚多少，和每天结算用同一套公式（第二十九轮 A19）', () => {
	const s0 = createCharacter({ id: 'r29-shop', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 11 });
	for (const site of SHOP_SITES) for (const type of SHOP_TYPES) {
		const e = openEstimate(s0, type, site);
		assert.equal(e.net, e.margin - e.fixed - e.gst, `${site.id}/${type.id} 算式`);
		assert.equal(e.fixed, shopDailyCost({ site: site.id, staff: 1 }).total);
		// 模拟 350 天：每天口碑放回开张时的值、货备足、一个员工，平均卖出单数和估计相差不超过 8%
		const s: PlayerState = structuredClone(s0);
		s.visa = { ...s.visa, until: 1e6 }; // 打工度假签证 60 天就到期，模拟一年要让它一直有效
		s.biz = { ...s.biz, shop: { type: type.id, site: site.id, day: 0, last: -1, stock: 0, staff: 1, tend: -1, rep: SHOP_RULES.repStart, debt: 0, bond: 0, hist: [] } };
		let sold = 0;
		const N = 350;
		for (let d = 0; d < N; d++) {
			s.biz.shop!.rep = SHOP_RULES.repStart;
			s.biz.shop!.stock = type.maxStock;
			s.cash = 1e6;
			const r = settleShopDay(s, dayOf(s0.clock) + d);
			assert.ok(r.open, '前提：签证有效、开门');
			sold += r.sold;
		}
		const avg = sold / N;
		assert.ok(Math.abs(avg - e.sold) <= Math.max(1, e.sold * 0.08), `${site.id}/${type.id} 估 ${e.sold}，模拟平均 ${avg.toFixed(1)}`);
	}
	// 登记了 GST：估的税和每天结算平均下来对得上（按毛利算，不是按营业额）
	{
		const g: PlayerState = structuredClone(s0);
		g.biz = { ...g.biz, gst: true };
		const type = SHOP_TYPES[0];
		const site = SHOP_SITES[0];
		const e = openEstimate(g, type, site);
		assert.ok(e.gst > 0, '前提：登记后要交');
		assert.equal(e.gst, Math.round((type.price - type.unitCost) * e.sold * GST.rate));
		g.visa = { ...g.visa, until: 1e6 };
		g.biz.shop = { type: type.id, site: site.id, day: 0, last: -1, stock: 0, staff: 1, tend: -1, rep: SHOP_RULES.repStart, debt: 0, bond: 0, hist: [] };
		let gst = 0;
		for (let d = 0; d < 350; d++) {
			g.biz.shop!.rep = SHOP_RULES.repStart;
			g.biz.shop!.stock = type.maxStock;
			g.cash = 1e6;
			gst += settleShopDay(g, dayOf(s0.clock) + d).gst;
		}
		assert.ok(Math.abs(gst / 350 - e.gst) <= Math.max(1, e.gst * 0.08), `GST 估 ${e.gst}，模拟 ${(gst / 350).toFixed(1)}`);
	}
	// 开店卡上的那句话
	const site = SHOP_SITES[0];
	const type = SHOP_TYPES[0];
	const e = openEstimate(s0, type, site);
	const note = budgetNote(type, site, s0.cash, s0);
	assert.ok(note.includes(`一天约卖 ${e.sold} 单`) && note.includes(e.net >= 0 ? '净赚' : '亏'), note);
	// 亏钱的组合写「亏」
	const losing = SHOP_SITES.flatMap((st) => SHOP_TYPES.map((t) => ({ st, t }))).find(({ st, t }) => openEstimate(s0, t, st).net < 0);
	assert.ok(losing, '前提：有一家刚开张雇人就亏的组合');
	assert.match(budgetNote(losing.t, losing.st, s0.cash, s0), /一天约亏 \$\d/);
	// 旧调用（不传存档）不写估算
	assert.ok(!budgetNote(type, site, s0.cash).includes('雇一个人看店'));
});

test('新成就：运动、开店、志愿、做饭、信用（第二十九轮）——新角色都是 0，达到条件就完成', () => {
	const s0 = createCharacter({ id: 'r29-ach', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 5 });
	const ids = ['race-1', 'race-4', 'shop-1', 'vol-5', 'vol-ref', 'cook-5', 'cook-10', 'credit-26'];
	const st = (s: PlayerState) => new Map(achievements(s, WA).map((a) => [a.def.id, a]));
	const m0 = st(s0);
	for (const id of ids) {
		assert.ok(m0.get(id), id);
		assert.equal(m0.get(id)!.cur, 0, `${id} 新角色是 0`);
		assert.equal(m0.get(id)!.done, false);
	}
	const recipes = Object.fromEntries(RECIPES.slice(0, 10).map((r) => [r.id, 1]));
	const s: PlayerState = {
		...s0,
		sport: { ...s0.sport, pb: { 'park-5k': 1500, a: 1, b: 2, c: 3 } },
		biz: { ...s0.biz, opened: true },
		volunteer: { ...s0.volunteer, n: { x: 3, y: 2 }, refs: ['r'] },
		cooking: { ...s0.cooking, made: recipes },
		bank: { ...s0.bank, hist: { ...s0.bank.hist, ok: 26 } },
	};
	const m = st(s);
	for (const id of ids) assert.equal(m.get(id)!.done, true, id);
	assert.ok(RECIPES.length >= 10, '菜谱够做 10 道');
	// 志愿是各处次数相加：一共 4 次不算
	const v4 = st({ ...s, volunteer: { ...s.volunteer, n: { x: 2, y: 2 } } }).get('vol-5')!;
	assert.equal(v4.cur, 4);
	assert.equal(v4.done, false);
	// 关了店也还算开过
	assert.equal(st({ ...s, biz: { ...s.biz, shop: null, opened: true } }).get('shop-1')!.done, true);
	// 逾期扣回去以后不算完成
	assert.equal(st({ ...s, bank: { ...s.bank, hist: { ...s.bank.hist, ok: 25 } } }).get('credit-26')!.done, false);
});

test('第一批链式事件：第一幕要有交情才出现，结果解锁第二幕，到了地方时段对了优先出，then 接下一幕，过期作废', () => {
	const base = createCharacter({ id: 'r29-chain', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 9 });
	const freo = getLocation(WA, 'fremantle')!;
	const ev = (id: string) => EVENTS.find((e) => e.id === id)!;
	const rel = (score: number) => ({ score, last: {}, seen: [], known: [] });
	// 找一个弗里曼特尔不刮风暴的日子
	let day = dayOf(base.clock) + 1;
	while (weatherOn('fremantle', day).closesSea || weatherOn('fremantle', day + 1).closesSea) day++;
	const s: PlayerState = { ...base, loc: 'fremantle', clock: day * 1440 + 10 * 60, cash: 100, relations: { ...base.relations, jack: rel(20) } };

	// 没交情：第一幕不进池
	const stranger: PlayerState = { ...s, relations: {} };
	for (let i = 0; i < 30; i++) {
		const p = pickArrivalEvent(structuredClone({ ...stranger, seed: i + 1 }), freo, 'road', false);
		assert.notEqual(p?.ev.id, 'chain-jack-net', '没交情不出现');
	}
	// 第一幕：两个结果（成功、失败）都解锁出海
	const a: PlayerState = structuredClone(s);
	startEvent(a, ev('chain-jack-net'), 'random');
	const r1 = resolveEvent(a, WA, 0);
	assert.ok(r1.ok, r1.msg);
	assert.ok(r1.state.evMem.open['chain-jack-boat'] !== undefined, '解锁了出海');
	// 白天到弗里曼特尔：出海只在清晨，不出
	const noon: PlayerState = structuredClone(r1.state);
	assert.notEqual(pickArrivalEvent(noon, freo, 'road', false)?.ev.id, 'chain-jack-boat');
	// 第二天清晨到：优先出（不掷骰）
	const dawn: PlayerState = structuredClone({ ...r1.state, clock: (day + 1) * 1440 + 6 * 60 });
	const p2 = pickArrivalEvent(dawn, freo, 'road', false);
	assert.equal(p2?.ev.id, 'chain-jack-boat');
	assert.equal(p2?.src, 'chain');
	startEvent(dawn, p2!.ev, p2!.src);
	assert.equal(dawn.evMem.open['chain-jack-boat'], undefined, '出现后消耗掉解锁');
	// 上船：不论成败都接着弹「回港路上」
	const r2 = resolveEvent(dawn, WA, 0);
	assert.ok(r2.ok, r2.msg);
	assert.equal(r2.state.pending?.eventId, 'chain-jack-tale');
	const r3 = resolveEvent(r2.state, WA, 0);
	assert.ok(r3.ok && r3.state.pending === null);
	// 不上船（晕船）：没有下一幕
	const r2b = resolveEvent(dawn, WA, 1);
	assert.equal(r2b.state.pending, null);
	// 解锁后 7 天没来：作废（第 7 天整还算数，多一分钟就不算）
	const late: PlayerState = structuredClone({ ...r1.state, clock: (day + 9) * 1440 + 6 * 60 });
	assert.notEqual(pickArrivalEvent(late, freo, 'road', false)?.ev.id, 'chain-jack-boat', '过期作废');
	const u = r1.state.evMem.open['chain-jack-boat'];
	assert.equal(eventReady(ev('chain-jack-boat'), r1.state.evMem, u + 7 * 1440), true, '第 7 天整仍有效');
	assert.equal(eventReady(ev('chain-jack-boat'), r1.state.evMem, u + 7 * 1440 + 1), false, '过了 7 天作废');
	// 风暴天清晨到：不出海那一幕（出海选项选不了），解锁留着
	let sd = day + 1;
	while (!weatherOn('fremantle', sd).closesSea) sd++;
	const storm: PlayerState = structuredClone({ ...r1.state, clock: sd * 1440 + 6 * 60, evMem: { ...r1.state.evMem, open: { 'chain-jack-boat': sd * 1440 } } });
	assert.notEqual(pickArrivalEvent(storm, freo, 'road', false)?.ev.id, 'chain-jack-boat', '风暴天不出海');
	assert.ok(storm.evMem.open['chain-jack-boat'] !== undefined, '解锁没被用掉');
	// 第一幕不限总次数：拒绝过很多次以后还能再遇到
	const many: PlayerState = structuredClone({ ...s, evMem: { ...s.evMem, n: { 'chain-jack-net': 50 } } });
	assert.equal(eventReady(ev('chain-jack-net'), many.evMem, many.clock), true);

	// 三条链的结构：第一幕要交情，第二幕 locked 且和第一幕同一个地方、被第一幕解锁；then 的目标不会被随机抽到
	const firsts = CHAIN_EVENTS.filter((e) => !e.locked && e.weight > 0);
	assert.equal(firsts.length, 3);
	for (const f of firsts) {
		assert.ok(f.need?.rel?.length, `${f.id} 要交情`);
		const next = f.choices.flatMap((c) => [c.ok, c.fail]).flatMap((o) => o?.unlocks ?? []);
		assert.ok(next.length, `${f.id} 有后续`);
		for (const id of next) {
			const n = ev(id);
			assert.ok(n.locked && n.unlockDays, id);
			assert.deepEqual(n.locs, f.locs, `${id} 和第一幕同一个地方`);
			assert.ok(n.periods!.some((p) => p !== 'night'), `${id} 不在半夜`);
		}
	}
	for (const e of CHAIN_EVENTS) for (const c of e.choices) {
		if (!c.check || !c.fail) continue;
		assert.deepEqual(c.fail.unlocks ?? [], c.ok.unlocks ?? [], `${e.id}「${c.label}」成败解锁一样`);
		assert.equal(c.fail.then, c.ok.then, `${e.id}「${c.label}」成败都接同一幕`);
	}
	for (const f of firsts) assert.equal(f.max, undefined, `${f.id} 不限总次数`);
	for (const e of CHAIN_EVENTS) if (e.choices.some((c) => c.exposed === 'sea')) assert.ok(e.weather && !e.weather.includes('storm'), `${e.id} 有出海选项，风暴天不出`);
	for (const e of CHAIN_EVENTS.filter((x) => !x.locked && x.weight === 0)) assert.ok(CHAIN_EVENTS.some((x) => x.choices.some((c) => c.ok.then === e.id || c.fail?.then === e.id)), `${e.id} 由 then 接上`);
});
