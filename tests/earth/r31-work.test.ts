// 第三十一轮：上班这条线（docs/earth-game/work-events.md）——下班前的事（D8）、身体状态（D16）、事件改关系（D21）、谈薪（D25）、银行认生意收入（D9）。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { checkScore } from '../../src/game/core/attributes.ts';
import { bankCapacity, bankIncome, shopWeekly } from '../../src/game/core/bank.ts';
import { shopDailyCost } from '../../src/game/core/business.ts';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import {
	afterShift, applyJob, careerPay, careersAt, eventMatches, getPendingEvent, pickArrivalEvent, pickShiftEvent, pickVenueEvent, quitJob, resolveEvent, roll, startEvent, tryPromote, workShift,
} from '../../src/game/core/engine.ts';
import { validateEvents } from '../../src/game/core/event-rules.ts';
import { unstash } from '../../src/game/core/held.ts';
import { npcWhere, planFor } from '../../src/game/core/npc-behavior.ts';
import { carryUnknown } from '../../src/game/core/save.ts';
import { debtNow } from '../../src/game/core/sleep.ts';
import { recordWage, wageSplit } from '../../src/game/core/tax.ts';
import { takeTrip, tripOptions } from '../../src/game/core/trips.ts';
import { venueAction } from '../../src/game/core/venues.ts';
import { fortnightOf, visaCapped } from '../../src/game/core/visa.ts';
import { weatherOn } from '../../src/game/core/weather.ts';
import { addRelation, needsOvertime, overtimeOf, raiseRate, raisesOf, reviewLeft, shiftForm, shiftNote, shiftOdds, talkOf, wageHoursOf } from '../../src/game/core/work.ts';
import type { GameEvent, Job, PayTalk, PlayerState, Region, ShopState, Venue } from '../../src/game/core/types.ts';
import { SHOP_RULES, SHOP_TYPES } from '../../src/game/data/business.ts';
import { CAREERS, OVERTIME_MULT, PAY_REVIEW, PROMOTE_GOOD, PROMOTE_SHIFTS, SHIFT_DC, SHIFT_EVENT_CHANCE, SHIFT_FORM } from '../../src/game/data/careers.ts';
import { BANK } from '../../src/game/data/credit.ts';
import { VISA } from '../../src/game/data/education.ts';
import { EVENTS } from '../../src/game/data/events.ts';
import { CHAIN_EVENTS } from '../../src/game/data/events-chains.ts';
import { NPCS } from '../../src/game/data/npcs.ts';
import { VENUE_TYPES } from '../../src/game/data/venues.ts';
import { WA, WORLD } from '../../src/game/data/wa.ts';
import { WORK_EVENTS } from '../../src/game/data/work-events.ts';
import { followupWhere, type FlowData } from '../../src/game/ui/event-flow.ts';
import { goalById, goalCandidates, goalState } from '../../src/game/ui/goals.ts';
import { stampsBetween } from '../../src/game/ui/growth.ts';
import { goodDelta, offerText, overtimePill, payText, raiseLost, reviewHtml, reviewNote, shiftOddsHtml } from '../../src/game/ui/work.ts';

const DAY = 1440;
const at = (hour: number, day = 0) => day * DAY + hour * 60;
const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const REST = { hunger: 100, energy: 100, hygiene: 100, fun: 100, social: 100 };
const career = (id: string) => CAREERS.find((c) => c.id === id)!;
/** 这份职业在西澳的一个上班地点 */
const locOf = (id: string) => {
	const w = career(id).where;
	return WA.locations.find((l) => w.kinds?.includes(l.kind) || w.tags?.some((t) => l.tags.includes(t)))!.id;
};
const make = (over: Partial<PlayerState> = {}, seed = 31): PlayerState => ({
	...createCharacter({ id: 'r31-player', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed }),
	cash: 5000, needs: { ...REST }, health: 100, ...over,
});
/** 正在 loc 上着某份工作、到了能打卡的时间、吃饱睡好的人 */
const worker = (id: string, job: Partial<Job> = {}, over: Partial<PlayerState> = {}, seed = 31): PlayerState => {
	const loc = job.loc ?? locOf(id);
	return make({ loc, clock: at(career(id).start[0], 3), job: { career: id, loc, level: 0, shifts: 5, good: 2, lastDay: -1, ...job }, ...over }, seed);
};
const byId = (id: string): GameEvent => EVENTS.find((e) => e.id === id)!;
/** 直接挂上一个事件再选 */
const choose = (s: PlayerState, id: string, choice: number) => {
	const st = structuredClone(s);
	startEvent(st, byId(id), 'random');
	return resolveEvent(st, WA, choice);
};
/** 换着种子选，直到检定 / 风险的结果是想要的那一边 */
const until = (s: PlayerState, id: string, choice: number, ok: boolean) => {
	const c = byId(id).choices[choice];
	for (let seed = 1; seed < 400; seed++) {
		const r = choose({ ...s, seed: seed * 7919 }, id, choice);
		assert.ok(r.ok, r.msg);
		if (r.msg.startsWith((ok ? c.ok : c.fail!).text)) return r;
	}
	throw new Error(`${id} 第 ${choice} 项一直没出现${ok ? '成功' : '失败'}`);
};
const top = (id: string) => career(id).levels.length - 1;
/** 给一个正在上班的人配上谈薪记录（默认对得上现在这份工作） */
const talked = (s: PlayerState, t: Partial<PayTalk> = {}): PlayerState => ({ ...s, payTalk: { career: s.job!.career, loc: s.job!.loc, raise: 0, good: 0, shifts: 1, ...t } });

// ---------- 数据 ----------
test('上班事件：数据自洽，每份工作每个等级都有够多的事', () => {
	assert.deepEqual(validateEvents(EVENTS), []);
	assert.ok(WORK_EVENTS.every((e) => e.shift && e.id.startsWith('w-') && EVENTS.includes(e)), '都接进了总表');
	assert.deepEqual(EVENTS.filter((e) => e.shift && !WORK_EVENTS.includes(e)), [], '上班事件都放在 work-events.ts');
	assert.equal(WORK_EVENTS.filter((e) => e.shift!.first).length, 1);
	assert.equal(WORK_EVENTS.filter((e) => e.shift!.review).length, 1);
	const careers = new Set(CAREERS.map((c) => c.id));
	const npcs = new Set(NPCS.map((n) => n.id));
	const maxLevel = Math.max(...CAREERS.map((c) => c.levels.length)) - 1;
	for (const e of WORK_EVENTS) {
		for (const id of e.shift!.careers ?? []) assert.ok(careers.has(id), `${e.id}：职业 ${id}`);
		for (const n of e.shift!.levels ?? []) assert.ok(n <= maxLevel, `${e.id}：等级 ${n}`);
		if (e.shift!.npc) assert.ok(npcs.has(e.shift!.npc) && e.locs?.length, `${e.id}：碰见 NPC 的事要写地点`);
	}
	for (const e of EVENTS) for (const c of e.choices) for (const o of [c.ok, c.fail]) if (o?.rel) assert.ok(npcs.has(o.rel.npc), `${e.id}：rel 里的 NPC ${o.rel.npc}`);
	for (const c of CAREERS) {
		assert.ok(WORK_EVENTS.filter((e) => e.weight > 0 && e.shift!.careers?.length === 1 && e.shift!.careers[0] === c.id && !e.shift!.npc).length >= 2, `${c.id} 有自己的事`);
		for (let lv = 0; lv < c.levels.length; lv++) {
			const pool = WORK_EVENTS.filter((e) => e.weight > 0 && !e.locs && !e.seasons && !e.weather && (!e.shift!.careers || e.shift!.careers.includes(c.id)) && (!e.shift!.levels || e.shift!.levels.includes(lv)));
			assert.ok(pool.length >= 7, `${c.id} ${lv} 级一年四季都能遇到的有 ${pool.length} 个`);
		}
	}
});

test('做到最高职位的人能遇到的事，不写「主管」「队长」这类称呼：那时玩家自己就是', () => {
	const BOSS = /主管|经理|队长|班长|班组长|组长|工头|工长|店长|领队/;
	const words = (e: GameEvent) => [e.text, ...e.choices.flatMap((c) => [c.label, c.ok.text, c.fail?.text ?? ''])].join('\n');
	let low = 0;
	for (const e of WORK_EVENTS) {
		if (e.shift!.first) continue;
		const careers = CAREERS.filter((c) => !e.shift!.careers || e.shift!.careers.includes(c.id));
		const atTop = careers.some((c) => !e.shift!.levels || e.shift!.levels.includes(c.levels.length - 1));
		if (atTop) assert.doesNotMatch(words(e), BOSS, e.id);
		else if (BOSS.test(words(e))) low++;
	}
	assert.ok(low >= 2, '只在低等级出的事可以这么写（当众挨说、按筐算钱）');
});

test('危险、违规的选项做成了也不给工作上的好处：不多记表现好、不加薪、不多拿工资', () => {
	let n = 0;
	for (const e of WORK_EVENTS) for (const c of e.choices) {
		if (c.risk === undefined) continue;
		n++;
		const j = c.ok.job ?? {};
		assert.ok(!(j.good! > 0) && !j.raise && !j.overtime && !(j.wageHours! > 0) && !(c.ok.rel && c.ok.rel.n > 0), `${e.id}：${c.label}`);
	}
	assert.ok(n >= 15, `${n}`);
});

test('风暴天不出海滩上有人下水的事；急救课不排在后半夜', () => {
	const pick = (id: string, over: Partial<PlayerState>, job: Partial<Job> = {}) => {
		const got = new Set<string>();
		for (let seed = 1; seed <= 500; seed++) got.add(pickShiftEvent(worker(id, job, { ...over }, seed * 7919), WA)?.ev.id ?? '');
		return got;
	};
	const days = Array.from({ length: 365 }, (_, d) => d);
	const storm = days.find((d) => weatherOn('perth', d).closesSea)!;
	const calm = days.find((d) => !weatherOn('perth', d).closesSea)!;
	const beach = { loc: 'perth' };
	const bad = pick('lifeguard', { clock: at(15, storm) }, beach);
	assert.ok(!bad.has('w-guard-rip') && !bad.has('w-guard-shark') && bad.size > 4, [...bad].join());
	const good = pick('lifeguard', { clock: at(15, calm) }, beach);
	assert.ok(good.has('w-guard-rip') && good.has('w-guard-shark'));
	assert.ok(!pick('trucker', { clock: at(5, calm) }).has('w-firstaid'), '司机清早收工');
	assert.ok(!pick('bartender', { clock: at(1, calm) }).has('w-firstaid'), '酒保后半夜收工');
	assert.ok(pick('builder', { clock: at(15, calm) }).has('w-firstaid'));
});

test('和 NPC 一起上班的事：写的地点确实招这份工，这位 NPC 也确实会在那里', () => {
	for (const e of WORK_EVENTS.filter((x) => x.shift!.npc)) {
		const npc = NPCS.find((n) => n.id === e.shift!.npc)!;
		for (const loc of e.locs!) {
			const l = WA.locations.find((x) => x.id === loc)!;
			for (const id of e.shift!.careers!) {
				const w = career(id).where;
				assert.ok(w.kinds?.includes(l.kind) || w.tags?.some((t) => l.tags.includes(t)), `${e.id}：${loc} 招 ${id}`);
			}
			const days = Array.from({ length: 112 }, (_, d) => planFor(npc, at(12, d))).filter((p) => !p.away && p.loc === loc).length;
			assert.ok(days >= 20, `${e.id}：${npc.id} 一年里有 ${days} 天在 ${loc}`);
		}
	}
});

test('校验：上班事件的写法错了会报出来', () => {
	const ev = (extra: Partial<GameEvent> = {}): GameEvent => ({ id: 'a', title: 'a', icon: '·', text: 'a', weight: 1, choices: [{ label: '好', ok: { text: '好', fx: {} } }], ...extra });
	const out = (o: object) => [{ label: '好', ok: { text: '好', fx: {}, ...o } }];
	const errs = (e: GameEvent) => validateEvents([e]).join('\n');
	assert.equal(errs(ev({ shift: {} })), '');
	assert.equal(errs(ev({ shift: { careers: ['barista'], levels: [0, 1], npc: 'mia' }, locs: ['perth'], choices: out({ job: { good: 1, overtime: 60, wageHours: -1 }, rel: { npc: 'mia', n: 3 } }) })), '');
	assert.equal(errs(ev({ shift: { review: true }, weight: 0, choices: out({ job: { raise: true } }) })), '');
	const cases: [GameEvent, RegExp][] = [
		[ev({ shift: 1 as never }), /shift 必须是对象/],
		[ev({ shift: { carers: ['x'] } as never }), /shift 里不认识的字段「carers」/],
		[ev({ shift: { careers: [] } }), /shift\.careers/],
		[ev({ shift: { levels: [-1] } }), /shift\.levels/],
		[ev({ shift: { npc: '' } }), /shift\.npc/],
		[ev({ shift: { first: 1 as never }, weight: 0 }), /shift\.first 只能写 true/],
		[ev({ shift: { first: true, review: true }, weight: 0 }), /不能同时写/],
		[ev({ shift: { first: true } }), /weight 写 0/],
		[ev({ shift: { review: true }, weight: 0, locked: true }), /不写 locked/],
		...(['tags', 'kinds', 'arrivedBy', 'venueTypes'] as const).map((k): [GameEvent, RegExp] => [ev({ shift: {}, [k]: ['x'] }), new RegExp(`上班事件不能写 ${k}`)]),
		[ev({ shift: {}, once: true }), /上班事件不能写 once/],
		[ev({ shift: {}, driving: true }), /上班事件不能写 driving/],
		[ev({ choices: out({ job: { good: 1 } }) }), /只能写在上班事件里/],
		[ev({ shift: {}, choices: out({ job: {} }) }), /job 必须是写了内容的对象/],
		[ev({ shift: {}, choices: out({ job: { good: 2 } }) }), /good 只能是 1 或 -1/],
		[ev({ shift: {}, choices: out({ job: { overtime: 0 } }) }), /overtime 必须是正整数/],
		[ev({ shift: {}, choices: out({ job: { raise: true } }) }), /raise 只能写在谈薪事件/],
		...[0, 5, -4.5, NaN, '1'].map((wageHours): [GameEvent, RegExp] => [ev({ shift: {}, choices: out({ job: { wageHours } }) }), /wageHours 必须是 −4 到 4/]),
		[ev({ shift: {}, choices: out({ job: { bonus: 1 } }) }), /job 里不认识的字段「bonus」/],
		...[{ npc: 'mia', n: 0 }, { npc: 'mia', n: 21 }, { npc: 'mia', n: 1.5 }, { npc: '', n: 2 }, 3].map((rel): [GameEvent, RegExp] => [ev({ choices: out({ rel }) }), /rel 要写 npc 和 n/]),
	];
	for (const [e, re] of cases) assert.match(errs(e), re);
});

// ---------- 什么时候出 ----------
test('上班事件只在下班后抽：到达城镇、真实地点都抽不到；下班后也抽不到别处的事件', () => {
	const shiftIds = new Set(WORK_EVENTS.map((e) => e.id));
	for (const loc of WORLD.locations) for (const e of WORK_EVENTS) assert.equal(eventMatches(e, loc, 'road', at(12)), false, `${e.id} @ ${loc.id}`);
	let arrivals = 0;
	let shifts = 0;
	for (let i = 0; i < 1500; i++) {
		const s = make({ clock: at(i % 24, i % 300) }, i + 1);
		const loc = WORLD.locations[i % WORLD.locations.length];
		const a = pickArrivalEvent({ ...s, evMem: { ...s.evMem, open: { 'w-wallet-owner': 1e9 } } }, loc, 'road', false, null);
		if (a) { arrivals++; assert.ok(!shiftIds.has(a.ev.id), a.ev.id); }
		const v = pickVenueEvent({ ...s, evMem: { ...s.evMem, open: { 'w-wallet-owner': 1e9 } } }, VENUE_TYPES[i % VENUE_TYPES.length].id, 1);
		if (v) assert.ok(!shiftIds.has(v.ev.id), v.ev.id);
		const c = CAREERS[i % CAREERS.length];
		const w = pickShiftEvent(worker(c.id, { level: i % c.levels.length }, { clock: at(i % 24, i % 300) }, i + 1), WA);
		if (w) { shifts++; assert.ok(shiftIds.has(w.ev.id), w.ev.id); }
	}
	assert.ok(arrivals > 200 && shifts > 200, `两边都抽到过：${arrivals} / ${shifts}`);
	assert.equal(pickShiftEvent(make({ job: null }), WA), null, '没有工作就没有');
});

test('第一个班：每份工作都必出一次，说的是刚入职；升职后重新数的第一个班不算', () => {
	for (const c of CAREERS) {
		const s = worker(c.id, { shifts: 0, good: 0 });
		const r = workShift(s, WA);
		assert.ok(r.ok, `${c.id}：${r.msg}`);
		assert.equal(getPendingEvent(r.state)?.id, 'w-first-day', c.id);
		assert.match(r.msg, /收工前：👋 第一个班上完了。$/);
		// 挂着事的时候不能再上班；处理完就好
		assert.equal(workShift(r.state, WA).ok, false);
		const done = resolveEvent(r.state, WA, 2);
		assert.ok(done.ok && !done.state.pending);
	}
	let seen = 0;
	for (let seed = 1; seed <= 200; seed++) {
		const p = pickShiftEvent(worker('barista', { level: 1, shifts: 1, good: 1 }, {}, seed), WA);
		if (p) { seen++; assert.notEqual(p.ev.id, 'w-first-day', '升到 1 级后的第一个班不是第一天'); }
	}
	assert.ok(seen > 20);
});

test('随机的事：大约四个班一次，两周内不重复；升职那一班、没上完的班都不叠', () => {
	let hit = 0;
	const n = 2400;
	for (let seed = 1; seed <= n; seed++) if (pickShiftEvent(worker('carer', {}, {}, seed * 31), WA)) hit++;
	assert.ok(Math.abs(hit / n - SHIFT_EVENT_CHANCE) < 0.035, `${(hit / n).toFixed(3)} 约等于 ${SHIFT_EVENT_CHANCE}`);

	// 连着上 60 天班：同一件事隔两周以上
	const last: Record<string, number> = {};
	let events = 0;
	let s = worker('barista', { shifts: 1 }, {}, 77);
	s = { ...s, visa: { ...s.visa, kind: 'pr', until: -1 } }; // 永居：两个月里不会因为签证停工
	for (let d = 3; d < 63; d++) {
		s = { ...s, clock: at(7, d), needs: { ...REST }, health: 100, cash: 5000 };
		const r = workShift(s, WA);
		assert.ok(r.ok, r.msg);
		s = r.state;
		const ev = getPendingEvent(s);
		if (!ev) continue;
		events++;
		if (ev.weight > 0) {
			if (last[ev.id] !== undefined) assert.ok(d - last[ev.id] >= (ev.cooldown ?? 0) / 24, `${ev.id} 隔了 ${d - last[ev.id]} 天`);
			last[ev.id] = d;
		}
		s = resolveEvent(s, WA, 0).state;
	}
	assert.ok(events >= 8, `60 天遇到 ${events} 件事`);

	for (let seed = 1; seed <= 60; seed++) {
		const up = workShift(worker('barista', { shifts: PROMOTE_SHIFTS - 1, good: PROMOTE_GOOD }, { skills: { ...make().skills, charisma: 100 } }, seed), WA);
		assert.equal(up.state.job!.level, 1, up.msg);
		assert.equal(up.state.pending, null, '升职那一班不叠别的事');
	}
	const faint = workShift(worker('miner', { shifts: 0, good: 0 }, { needs: { ...REST, hunger: 5, energy: 21 }, health: 6 }), WA);
	assert.equal(faint.state.job!.shifts, 0, '晕倒没上完');
	assert.equal(faint.state.pending, null);
});

test('钱包这条短链：交出去以后，失主下次在你下班时来；换了别的行当就等不到', () => {
	const r = choose(worker('barista'), 'w-wallet', 0);
	assert.ok('w-wallet-owner' in r.state.evMem.open);
	const next = pickShiftEvent({ ...r.state, clock: at(14, 5) }, WA);
	assert.equal(next?.ev.id, 'w-wallet-owner');
	assert.equal(next?.src, 'chain');
	const miner = worker('miner', {}, { evMem: r.state.evMem, clock: at(14, 5) });
	for (let seed = 1; seed < 60; seed++) assert.notEqual(pickShiftEvent({ ...miner, seed }, WA)?.ev.id, 'w-wallet-owner');
	const left = choose(worker('barista'), 'w-wallet', 2);
	assert.ok(!('w-wallet-owner' in left.state.evMem.open), '放回原处就没有后续');
	assert.equal(followupWhere({} as FlowData, byId('w-wallet-owner'), WA), '在现在这份工作上完一个班时');
});

test('离开一份工作：在那里还没完的事、谈成的加薪都作废；和工作无关的后续留着', () => {
	const other = EVENTS.find((e) => e.locked && !e.shift)!;
	const s0 = choose(worker('barista', { loc: 'perth', level: top('barista'), shifts: 60, good: 45 }), 'w-wallet', 0).state;
	const s = talked({ ...s0, evMem: { ...s0.evMem, open: { ...s0.evMem.open, [other.id]: s0.clock } } }, { raise: 3, good: 40, shifts: 50 });
	assert.deepEqual(Object.keys(s.evMem.open).sort(), [other.id, 'w-wallet-owner'].sort());
	assert.equal(raisesOf(s), 3);
	const gone = (x: PlayerState, how: string) => {
		assert.deepEqual(Object.keys(x.evMem.open), [other.id], how);
		assert.equal(x.payTalk, null, how);
		assert.deepEqual(sanitizeState(JSON.parse(JSON.stringify(x))), JSON.parse(JSON.stringify(x)), `${how}：落盘的就是规范形式`);
	};
	gone(applyAction(s, WA, { t: 'job', op: 'quit' }).state, '辞职');
	const elsewhere = WA.locations.find((l) => l.id !== 'perth' && careersAt({ ...s, loc: l.id }, WA).some((o) => o.career.id === 'barista' && !o.blocked))!.id;
	const moved = applyAction({ ...s, loc: elsewhere }, WA, { t: 'job', op: 'apply', career: 'barista' });
	assert.ok(moved.ok, moved.msg);
	gone(moved.state, '换个城市做同一行');
	// 回来重新应聘同一家：班次从 0 数，以前的记录对不上
	const back = applyJob({ ...quitJob(s).state, payTalk: s.payTalk }, WA, 'barista');
	assert.ok(back.ok, back.msg);
	assert.equal(raisesOf(back.state), 0);
	// 请假太久、工作没了
	const fly = { ...s, loc: 'perth', cash: 60000, health: 100 };
	const dest = tripOptions(fly).find((o) => !o.blocked && Math.max(...o.dest.days) > 14)?.dest;
	assert.ok(dest, '前提：有能去两周以上的地方');
	const away = takeTrip({ ...fly, job: { ...fly.job!, leave: { y: Math.floor(Math.floor(fly.clock / DAY) / 112), d: 365 } } }, WA, dest.id, Math.max(...dest.days));
	assert.ok(away.ok, away.msg);
	assert.equal(away.state.job, null, '前提：工作没了');
	assert.equal(away.state.payTalk, null);
	assert.ok(!('w-wallet-owner' in away.state.evMem.open));
});

test('认识的人那天不在城里，就碰不上', () => {
	const mia = NPCS.find((n) => n.id === 'mia')!;
	let away = 0;
	let met = 0;
	for (let d = 0; d < 224; d++) {
		const clock = at(13, d);
		const plan = planFor(mia, clock);
		const here = !plan.away && plan.loc === 'perth';
		if (!here) away++;
		for (let seed = 1; seed <= 25; seed++) {
			const p = pickShiftEvent(worker('barista', { loc: 'perth' }, { clock, seed: seed * 104729 + d }), WA);
			if (p?.ev.id === 'w-npc-mia') { met++; assert.ok(here, `第 ${d} 天米娅不在珀斯`); }
		}
	}
	assert.ok(away > 5, `前提：米娅有 ${away} 天不在`);
	assert.ok(met > 30, `在的日子能碰上 ${met} 次`);
	// 她去弗里曼特尔那天，在弗里曼特尔上班的咖啡师也不会碰上：这件事写的是珀斯
	const freo = Array.from({ length: 224 }, (_, d) => at(11, d)).filter((c) => { const p = planFor(mia, c); return !p.away && p.loc === 'fremantle'; });
	assert.ok(freo.length > 5, `前提：她有 ${freo.length} 天在弗里曼特尔`);
	for (const clock of freo) for (let seed = 1; seed <= 40; seed++) assert.notEqual(pickShiftEvent(worker('barista', { loc: 'fremantle' }, { clock, seed: seed * 7907 }), WA)?.ev.id, 'w-npc-mia');
});

test('夜班跨过午夜：看的是收工那一刻他在哪，不是那天日历上的安排', () => {
	const dave = NPCS.find((n) => n.id === 'dave')!;
	const draw = (clock: number) => {
		let n = 0;
		for (let seed = 1; seed <= 400; seed++) if (pickShiftEvent(worker('trucker', { loc: 'port-hedland' }, { clock, seed: seed * 7907 }), WA)?.ev.id === 'w-npc-dave') n++;
		return n;
	};
	const dawns = Array.from({ length: 60 }, (_, d) => at(4, d));
	const where = (c: number) => npcWhere(dave, c, WA);
	// 日历上今天在黑德兰港，但昨晚跑布鲁姆线，凌晨四点还没回来
	const out = dawns.filter((c) => planFor(dave, c).loc === 'port-hedland' && !planFor(dave, c).away && where(c).loc !== 'port-hedland');
	const home = dawns.filter((c) => ['there', 'off'].includes(where(c).kind) && where(c).loc === 'port-hedland');
	assert.ok(out.length >= 3 && home.length >= 10, `${out.length} / ${home.length}`);
	assert.equal(out.slice(0, 3).reduce((n, c) => n + draw(c), 0), 0, '还在外地就碰不上');
	assert.ok(home.slice(0, 3).reduce((n, c) => n + draw(c), 0) > 5);
	// 下了班也算在城里：清晨六点他已经收工，卸完货照样碰得上
	const asleep = Array.from({ length: 60 }, (_, d) => at(6, d)).filter((c) => where(c).kind === 'off' && where(c).loc === 'port-hedland');
	assert.ok(asleep.length >= 3 && asleep.slice(0, 3).reduce((n, c) => n + draw(c), 0) > 5, `${asleep.length}`);
});

// ---------- 结果：表现、加班、关系 ----------
test('加班：按平时时薪 1.5 倍、照常预扣税、记进工资和签证工时', () => {
	const s = worker('barista', { level: 1 }, { tax: { ...make().tax, tfn: 0 } });
	const c = career('barista');
	const pay = Math.round((careerPay(s, 'barista', 1) / c.minutes) * 120 * OVERTIME_MULT);
	const w = wageSplit(s, pay);
	const r = choose(s, 'w-overtime', 0);
	assert.ok(r.ok, r.msg);
	assert.match(r.msg, new RegExp(`加班 2 小时，加班费 \\$${pay}`));
	assert.equal(r.state.cash - s.cash, w.net);
	assert.ok(pay > 0 && w.withheld > 0 && w.net === pay - w.withheld);
	assert.equal(r.state.tax.book.wages - s.tax.book.wages, pay);
	assert.equal(r.state.clock - s.clock, 120, '多上了两个小时');
	assert.equal(r.state.workLog.min - (s.workLog.f === fortnightOf(s.clock) ? s.workLog.min : 0), 120);
	assert.equal(r.state.tally!.in.work ?? 0, w.net, '生涯统计里算工作挣的');
	assert.equal(overtimeOf({ ...s, job: null }, 60, careerPay), null);
	assert.match(overtimePill(s, byId('w-overtime').choices[0], esc), new RegExp(`加班 2 小时 · 加班费 &#36;${pay}|加班 2 小时 · 加班费 \\$${pay}`));
	assert.equal(overtimePill(s, byId('w-overtime').choices[2], esc), '');
	// 加班途中晕倒：不发加班费
	const faint = choose({ ...s, needs: { ...REST, hunger: 1, energy: 11 }, health: 1 }, 'w-overtime', 0);
	assert.ok(faint.ok);
	assert.equal(faint.state.tax.book.wages, s.tax.book.wages, faint.msg);
	assert.ok(faint.state.cash <= s.cash);
});

test('按时薪多拿、少拿几个小时的工资：跟着职位走，税一起多扣少扣，进报税', () => {
	const s = worker('farmhand', { level: 1 }, { tax: { ...make().tax, tfn: 0 }, skills: { ...make().skills, stamina: 100 }, clock: at(9, 3) });
	const hour = careerPay(s, 'farmhand', 1) / (career('farmhand').minutes / 60);
	const more = until(s, 'w-farm-piece', 1, true);
	const w = wageHoursOf(s, 1.5, careerPay)!;
	assert.equal(w.pay, Math.round(hour * 1.5));
	assert.equal(w.net, w.pay - w.withheld);
	assert.ok(w.withheld > 0);
	assert.equal(more.state.cash - s.cash, w.net);
	assert.equal(more.state.tax.book.wages - s.tax.book.wages, w.pay);
	assert.equal(more.state.tax.book.withheld - s.tax.book.withheld, w.withheld);
	assert.equal(more.state.tally!.in.work ?? 0, w.net);
	assert.match(more.msg, new RegExp(`多拿工资 \\$${w.pay}，预扣税 \\$${w.withheld}，到手 \\$${w.net}。`));
	assert.equal(more.state.clock, s.clock, '钱是这一班里挣的，不另外花时间');

	const paid = structuredClone(s);
	recordWage(paid, 1000, 200);
	const less = choose(paid, 'w-payslip', 2);
	const l = wageHoursOf(s, -1, careerPay)!;
	assert.equal(l.pay, -Math.round(hour), '少记一个小时，就少一个小时的工资');
	assert.equal(less.state.cash - paid.cash, l.net);
	assert.equal(less.state.tax.book.wages, 1000 + l.pay);
	assert.equal(less.state.tax.book.withheld, 200 + l.withheld);
	assert.match(less.msg, new RegExp(`少拿了 \\$${-l.net} 工资。`));
	assert.equal(choose(s, 'w-payslip', 2).state.tax.book.wages, 0, '台账是空的也不会变成负数');
	assert.ok(choose({ ...s, cash: 3 }, 'w-payslip', 2).state.cash >= 0);
	assert.equal(wageHoursOf({ ...s, job: null }, 1, careerPay), null);
});

test('被蛇咬了住院观察：从出院重新算醒着的时间，之前欠的觉照记', () => {
	const s = worker('farmhand', {}, { clock: at(17, 3) });
	s.rest = { wake: at(5, 2), debt: 1 }; // 熬了一夜又上了一天班
	assert.ok(debtNow(s) > 3, '前提：欠着觉');
	const r = until(s, 'w-farm-snake', 1, false);
	assert.equal(r.state.clock - s.clock, 720);
	assert.equal(Math.floor(r.state.clock / DAY), 4, '观察到第二天');
	assert.deepEqual(r.state.rest, { wake: r.state.clock, debt: debtNow(s) });
	// 没住院的选项不动作息
	assert.deepEqual(choose(s, 'w-farm-snake', 0).state.rest, s.rest);
});

test('签证工时不够加班的学生，不会被问要不要加班；别的事照常', () => {
	const base = createCharacter({ id: 'r31-student', name: '测', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 7 });
	const job: Job = { career: 'barista', loc: 'perth', level: 0, shifts: 5, good: 2, lastDay: -1 };
	const st = (left: number, seed: number): PlayerState => ({ ...base, needs: { ...REST }, health: 100, job, loc: 'perth', seed, workLog: { f: fortnightOf(base.clock), min: VISA.capHours * 60 - left } });
	assert.ok(visaCapped(st(0, 1)), '前提：学期中受限');
	const ids = (left: number) => new Set(Array.from({ length: 1200 }, (_, i) => pickShiftEvent(st(left, i * 7919 + 1), WA)?.ev.id));
	const full = ids(0);
	assert.ok(![...full].some((id) => id && needsOvertime(byId(id)) > 0), '工时打满：不出加班的事');
	assert.ok(full.size > 5, '别的事照常');
	assert.ok(!ids(60).has('w-overtime'), '只剩一小时：最多要加两小时的也不出');
	assert.ok(ids(600).has('w-overtime'), '有余量就会出');
});

test('表现好：多记一次、少记一次都有边界；凑够了当场升职', () => {
	const add = (job: Partial<Job>, over: Partial<PlayerState> = {}) => choose(worker('barista', job, over), 'w-barista-nuts', 0);
	assert.equal(add({ shifts: 5, good: 2 }).state.job!.good, 3);
	assert.equal(add({ shifts: 5, good: 5 }).state.job!.good, 5, '不会比上过的班还多');
	assert.equal(until(worker('barista', { shifts: 5, good: 0 }), 'w-barista-nuts', 2, false).state.job!.good, 0, '不会变成负数');
	assert.equal(until(worker('barista', { shifts: 5, good: 3 }), 'w-barista-nuts', 2, false).state.job!.good, 2);
	const strong = { skills: { ...make().skills, charisma: 100 } };
	const up = add({ shifts: PROMOTE_SHIFTS, good: PROMOTE_GOOD - 1 }, strong);
	assert.equal(up.state.job!.level, 1, up.msg);
	assert.match(up.msg, /升职|升为|升到/);
	assert.equal(add({ shifts: PROMOTE_SHIFTS - 1, good: PROMOTE_GOOD - 1 }, strong).state.job!.level, 0, '班次不够不升');
});

test('事件会改变和 NPC 的关系（D21）', () => {
	const s = worker('barista', { loc: 'perth' });
	assert.equal(s.relations.mia, undefined, '前提：还不认识');
	const r = choose(s, 'w-npc-mia', 1);
	assert.equal(r.state.relations.mia.score, 3);
	assert.equal(r.state.relations.mia.last.event, Math.floor(r.state.clock / DAY), '算今天来往过');
	assert.deepEqual(sanitizeState(JSON.parse(JSON.stringify(r.state)))!.relations.mia, r.state.relations.mia, '存档清洗保留');
	const t = structuredClone(r.state);
	addRelation(t, 'mia', 200);
	assert.equal(t.relations.mia.score, 100);
	addRelation(t, 'mia', -500);
	assert.equal(t.relations.mia.score, -100);
	assert.deepEqual(t.relations.mia.seen, r.state.relations.mia.seen);
	// 杰克、米娅、琳达那几条事件链也接上了
	for (const id of ['jack', 'mia', 'linda']) {
		const n = CHAIN_EVENTS.flatMap((e) => e.choices.flatMap((c) => [c.ok, c.fail])).filter((o) => o?.rel?.npc === id).length;
		assert.ok(n >= 3, `${id} 有 ${n} 个结果改关系`);
	}
});

// ---------- 身体状态（D16） ----------
test('身体状态：吃饱睡好不扣，越累越病扣得越多；和工作卡写的几率、引擎结算一致', () => {
	const s = worker('builder');
	assert.equal(Object.is(shiftForm(s), 0), true, '不扣，也不是 -0');
	assert.equal(shiftForm({ ...s, needs: { ...REST, energy: 40 } }), 0, '精力 40 以上不扣');
	assert.equal(shiftForm({ ...s, needs: { ...REST, hunger: SHIFT_FORM.hungryBelow } }), 0);
	assert.equal(shiftForm({ ...s, needs: { ...REST, hunger: SHIFT_FORM.hungryBelow - 1 } }), -SHIFT_FORM.hungry);
	const forms = [40, 30, 20, 10, 0].map((energy) => shiftForm({ ...s, needs: { ...REST, energy } }));
	for (let i = 1; i < forms.length; i++) assert.ok(forms[i] < forms[i - 1], forms.join());
	assert.ok(shiftForm({ ...s, health: 40, needs: { ...REST, energy: 20 } }) < shiftForm({ ...s, needs: { ...REST, energy: 20 } }));
	assert.ok(forms.at(-1)! >= -(SHIFT_FORM.body + SHIFT_FORM.hungry), '有下限');

	// 引擎：同一个种子，先掷的那一下决定好不好
	let good = 0;
	let expected = 0;
	const n = 900;
	for (let i = 0; i < n; i++) {
		const c = CAREERS[i % CAREERS.length];
		const lv = i % c.levels.length;
		const st = worker(c.id, { level: lv, shifts: 3, good: 0 }, { needs: { ...REST, energy: 30 + (i % 60), hunger: 20 + (i % 70) }, health: 60 + (i % 40), skills: { ...make().skills, [c.skill]: 20 + (i % 70) } }, i * 101 + 1);
		const o = shiftOdds(st, c.skill, lv);
		assert.equal(o.total, checkScore(st, c.skill).total + shiftForm(st));
		assert.equal(o.dc, SHIFT_DC[lv]);
		const want = o.total + roll(structuredClone(st)) * 60 >= o.dc;
		const r = workShift(st, WA);
		assert.ok(r.ok, r.msg);
		if (r.state.job!.shifts !== 4) continue; // 累倒了没上完
		assert.equal(r.state.job!.good === 1, want, `${c.id} ${lv} 级`);
		assert.equal(/表现出色/.test(r.msg), want);
		if (want) good++;
		expected += o.p;
	}
	assert.ok(good > 100 && Math.abs(good - expected) < n * 0.06, `表现好 ${good} 次，几率加起来 ${expected.toFixed(0)}`);

	const html = shiftOddsHtml({ ...s, needs: { ...REST, energy: 20, hunger: 10 } }, esc);
	const o = shiftOdds({ ...s, needs: { ...REST, energy: 20, hunger: 10 } }, 'strength', 0);
	assert.ok(html.includes(`约 ${Math.round(o.p * 100)}%`), html);
	assert.match(html, /身体 −\d+/);
	assert.match(html, /睡一觉、吃点东西，几率会更高/);
	assert.doesNotMatch(shiftOddsHtml(s, esc), /身体|几率会更高/);
	assert.equal(shiftOddsHtml(make({ job: null }), esc), '');
});

// ---------- 谈薪（D25） ----------
test('谈薪：做到最高职位，每多 20 个好班次谈一次，每次 +2%，最多 5 次', () => {
	const lv = top('barista');
	const ready = (job: Partial<Job> = {}, seed = 9) => worker('barista', { level: lv, shifts: 80, good: PAY_REVIEW.good, ...job }, { skills: { ...make().skills, charisma: 100 } }, seed);
	assert.equal(reviewLeft(ready({ good: 5 })), PAY_REVIEW.good - 5);
	assert.equal(reviewLeft(ready({ level: lv - 1 })), null, '没到顶不谈');
	assert.equal(reviewLeft(make({ job: null })), null);

	const first = workShift(ready({ good: PAY_REVIEW.good }), WA);
	assert.equal(getPendingEvent(first.state)?.id, 'w-review', first.msg);
	assert.deepEqual(first.state.payTalk, { career: 'barista', loc: first.state.loc, raise: 0, good: first.state.job!.good, shifts: first.state.job!.shifts }, '从这里重新攒');
	const before = careerPay(first.state, 'barista', lv);
	const won = until(first.state, 'w-review', 0, true);
	assert.equal(raisesOf(won.state), 1);
	const after = careerPay(won.state, 'barista', lv);
	assert.equal(after, Math.round(career('barista').levels[lv].pay * (1 + PAY_REVIEW.step)));
	assert.ok(after > before);
	assert.match(won.msg, new RegExp(`每班工资涨到 \\$${after}`));
	assert.equal(reviewLeft(won.state), PAY_REVIEW.good, '要再攒 20 个');
	assert.equal(raiseRate(won.state, 'lifeguard'), 0, '只对现在这份工作有效');
	// 职业表以后加了更高一级：升上去以后，在旧职级谈成的加薪作废，不会等班次攒够了又冒出来
	const below = talked(worker('barista', { level: lv - 1, shifts: PROMOTE_SHIFTS, good: PROMOTE_GOOD }, { respect: 90, skills: { ...make().skills, charisma: 100 } }), { raise: 4 });
	assert.equal(raisesOf(below), 4);
	assert.match(tryPromote(below), /升职为/);
	assert.equal(below.payTalk, null);
	// 谈完以后有个班被记了一次不好：加薪还在，只是要多攒一个
	const slip = { ...won.state, job: { ...won.state.job!, good: won.state.job!.good - 1 } };
	assert.equal(raisesOf(slip), 1);
	assert.equal(reviewLeft(slip), PAY_REVIEW.good + 1);
	assert.equal(careerPay(won.state, 'lifeguard', 0), careerPay({ ...won.state, job: null }, 'lifeguard', 0));

	const shy = { ...first.state, skills: { ...first.state.skills, charisma: 20 } };
	const lost = until(shy, 'w-review', 0, false);
	assert.equal(raisesOf(lost.state), 0);
	assert.equal(reviewLeft(lost.state), PAY_REVIEW.good, '没谈成也要再攒');
	for (const i of [1, 2]) {
		const chill = choose(first.state, 'w-review', i);
		assert.equal(raisesOf(chill.state), 0);
		assert.equal(reviewLeft(chill.state), PAY_REVIEW.good, '不谈钱也算谈过一次');
	}
	assert.match(reviewNote(byId('w-review')), new RegExp(`再攒 ${PAY_REVIEW.good} 个表现好的班`));
	assert.equal(reviewNote(byId('w-cake')), '');

	// 一路谈到头
	const maxed = talked(ready({ good: 500, shifts: 700 }), { raise: PAY_REVIEW.max });
	assert.equal(reviewLeft(maxed), null);
	assert.equal(careerPay(maxed, 'barista', lv), Math.round(career('barista').levels[lv].pay * (1 + PAY_REVIEW.max * PAY_REVIEW.step)));
	for (let seed = 1; seed < 80; seed++) assert.notEqual(pickShiftEvent({ ...maxed, seed }, WA)?.ev.id, 'w-review');
	// 早就到顶、攒了几百个好班次的老存档：先谈一次，之后照常，不会连着谈
	const old = workShift(ready({ good: 400, shifts: 900 }), WA);
	assert.equal(getPendingEvent(old.state)?.id, 'w-review');
	assert.ok(reviewLeft(old.state)! >= PAY_REVIEW.good - 1);
	// 辞职就没了
	const quit = quitJob({ ...won.state, pending: null });
	assert.ok(quit.ok && quit.state.job === null && quit.state.payTalk === null);
	assert.match(raiseLost(won.state), /谈成的 1 次加薪（每班 \+2%）也没有了/);
	assert.equal(raiseLost(first.state), '', '没谈成过就不提');
});

test('谈薪记录的存档：旧存档没有就是空的，对不上工作的作废，坏值钳回去', () => {
	const plain = worker('barista', { shifts: 90, good: 60 });
	const { payTalk: _none, ...v197 } = JSON.parse(JSON.stringify(plain));
	const once = sanitizeState(v197)!;
	assert.equal(once.payTalk, null, '旧存档');
	assert.deepEqual(Object.keys(once.job!).sort(), ['career', 'good', 'lastDay', 'level', 'loc', 'shifts'], '工作的形状没变');
	assert.equal(JSON.stringify(sanitizeState(JSON.parse(JSON.stringify(once)))), JSON.stringify(once), '再洗一遍不变');
	const clean = (t: unknown, job: Partial<Job> = {}) => sanitizeState({ ...plain, job: { ...plain.job!, ...job }, payTalk: t } as never)!.payTalk;
	const ok = talked(plain, { raise: 3, good: 44, shifts: 70 }).payTalk!;
	assert.deepEqual(clean(ok), ok);
	for (const [raise, want] of [[99, PAY_REVIEW.max], [-3, 0], ['x', 0], [NaN, 0], [2.7, 2], [null, 0]] as const) assert.equal(clean({ ...ok, raise })?.raise, want, String(raise));
	for (const good of [-5, 'x', NaN, {}]) assert.equal(clean({ ...ok, good })?.good, 0);
	for (const bad of [null, 3, 'x', [], {}, { ...ok, career: 'miner' }, { ...ok, loc: 'broome' }, { ...ok, shifts: 91 }, { ...ok, shifts: 0 }, { ...ok, shifts: 'x' }]) assert.equal(clean(bad), null, JSON.stringify(bad));
	assert.equal(clean(ok, { shifts: 3 }), null, '重新应聘过');
	assert.equal(sanitizeState({ ...plain, job: null, payTalk: ok } as never)!.payTalk, null, '没有工作');
	// 读的时候也要对得上
	assert.equal(talkOf({ job: plain.job, payTalk: { ...ok, loc: 'broome' } }), null);
	assert.equal(talkOf({ job: plain.job, payTalk: { ...ok, shifts: 91 } }), null);
	assert.equal(talkOf({ job: null, payTalk: ok }), null);
});

test('线上切到旧版本再切回来：谈成的加薪还在', () => {
	const s = talked(worker('barista', { level: top('barista'), shifts: 140, good: 110 }), { raise: 5, good: 100, shifts: 128 });
	// 旧版本：清洗时不认识 payTalk，落盘时 carryUnknown 把它原样带着（save-sync.md §5）
	const raw = JSON.parse(JSON.stringify(s));
	const { payTalk: _gone, ...old } = sanitizeState(raw)!;
	const saved = JSON.parse(JSON.stringify(carryUnknown(raw, old)));
	const back = sanitizeState(saved)!;
	assert.deepEqual(back.payTalk, s.payTalk);
	assert.equal(careerPay(back, 'barista', top('barista')), careerPay(s, 'barista', top('barista')));
	assert.ok(careerPay(back, 'barista', top('barista')) > career('barista').levels[top('barista')].pay);
	// 切到不认识这份职业的版本：工作寄存，记录跟着留；工作回来以后还对得上
	const cleaned = sanitizeState(JSON.parse(JSON.stringify({ ...s, job: { ...s.job!, career: 'future-job' }, payTalk: { ...s.payTalk!, career: 'future-job' } })))!;
	assert.equal(cleaned.job, null, '前提：这一版不认识');
	const again = unstash(sanitizeState(JSON.parse(JSON.stringify(cleaned))) as never) as PlayerState;
	assert.equal(raisesOf(again), 5);
});

// ---------- 真实地点打卡 ----------
test('真实地点打卡算成一个班次：第一个班、谈薪照出，随机的上班事件不出', () => {
	const cafe: Venue = { id: 'r31-cafe', loc: 'perth', name: 'r31-cafe', lat: -31.95, lon: 115.86, type: 'cafe', source: 'seed' };
	const R: Region = { ...WA, venues: [cafe] };
	const T0 = Date.UTC(2026, 11, 7, 1, 0);
	const go = (job: Partial<Job>, seed: number, over: Partial<PlayerState> = {}) => {
		const s = worker('barista', { loc: 'perth', ...job }, over, seed);
		const inn = venueAction(s, R, { op: 'work', venue: cafe.id, lat: cafe.lat, lon: cafe.lon, acc: 10 }, T0);
		assert.ok(inn.ok, inn.msg);
		const out = venueAction(inn.state, R, { op: 'work', venue: cafe.id, lat: cafe.lat, lon: cafe.lon, acc: 10 }, T0 + 200 * 60_000);
		assert.ok(out.ok, out.msg);
		return out;
	};
	const first = go({ shifts: 0, good: 0 }, 3);
	assert.equal(getPendingEvent(first.state)?.id, 'w-first-day');
	assert.match(first.msg, /算作一个班次.*收工前：/);
	const rv = go({ level: top('barista'), shifts: 80, good: PAY_REVIEW.good }, 3);
	assert.equal(getPendingEvent(rv.state)?.id, 'w-review');
	let venue = 0;
	for (let seed = 1; seed <= 150; seed++) {
		const p = getPendingEvent(go({ shifts: 5 }, seed * 13).state);
		if (p) { venue++; assert.ok(!p.shift, p.id); }
	}
	assert.ok(venue > 0, '真实地点自己的事件照常');
	// 解锁了的后续：今天页写着「在现在这份工作上完一个班时」，在真实地点上完班也算
	const chain = go({ shifts: 5 }, 3, { evMem: { ...make().evMem, open: { 'w-wallet-owner': at(6, 3) } } });
	assert.equal(getPendingEvent(chain.state)?.id, 'w-wallet-owner', chain.msg);
	// 谈成的加薪，真实地点计薪也算上
	const pay = (raise: number) => go({ level: top('barista'), shifts: 80, good: 1 }, 3, { payTalk: { career: 'barista', loc: 'perth', raise, good: 1, shifts: 70 } }).state.tax.book.wages;
	assert.ok(pay(5) > pay(0) * 1.07, `${pay(5)} > ${pay(0)}`);
	// 不抽随机：同一份存档、同一个种子，不掷骰子
	const quiet = worker('barista');
	const seed = quiet.seed;
	assert.equal(afterShift(quiet, WA, false), '');
	assert.equal(quiet.seed, seed);
});

// ---------- 银行认生意收入（D9） ----------
test('银行认生意收入：满 14 天账按平均净额算，赚的打六折，亏的全算；没满只算固定开销', () => {
	const type = SHOP_TYPES[0];
	const shop = (net: number, sold: number, days = SHOP_RULES.histDays): ShopState => ({ type: type.id, site: 'northbridge', day: 0, last: days, stock: 50, staff: 1, tend: -1, rep: 50, debt: 0, bond: 100, hist: Array.from({ length: days }, (_, d) => ({ d, sold, net })) });
	const s0 = worker('barista');
	const withShop = (x: ShopState | null): PlayerState => ({ ...s0, bank: { ...s0.bank, open: true } as PlayerState['bank'], biz: { ...s0.biz, shop: x } });
	const fixed = shopDailyCost({ site: 'northbridge', staff: 1 }).total * 7;
	assert.equal(shopWeekly(withShop(null)), 0);
	assert.equal(shopWeekly(withShop(shop(500, 10, SHOP_RULES.histDays - 1))), -fixed, '差一天也按老规矩');
	assert.equal(bankCapacity(withShop(shop(500, 10, 3))), Math.max(0, Math.floor((bankIncome(s0) - (bankIncome(s0) * BANK.dsr - bankCapacity(withShop(null))) / BANK.dsr - fixed) * BANK.dsr)));
	const day = 500 - 10 * type.unitCost;
	assert.ok(day > 0);
	assert.equal(shopWeekly(withShop(shop(500, 10))), Math.round(day * 7 * BANK.bizShade));
	assert.equal(shopWeekly(withShop(shop(-80, 10))), Math.round((-80 - 10 * type.unitCost) * 7), '亏的全额算');
	const [none, good, bad] = [null, shop(500, 10), shop(-80, 10)].map((x) => bankCapacity(withShop(x)));
	assert.ok(good > none && none > bad, `${good} > ${none} > ${bad}`);
	assert.ok(Math.abs(good - none - shopWeekly(withShop(shop(500, 10))) * BANK.dsr) <= 1, '增加的正好是打折后的生意收入 × 可用比例');
});

// ---------- 界面 ----------
test('界面：每班工资写清加薪，到顶后写还差几个好班，目标和印章跟上', () => {
	const lv = top('barista');
	const s = talked(worker('barista', { loc: 'perth', level: lv, shifts: 40, good: 28 }), { raise: 1, good: 20, shifts: 30 });
	const withRaise = (raise: number) => talked(s, { raise, good: 20, shifts: 30 });
	assert.match(payText(s, 'barista', lv), /每班 \$\d+（含加薪 \+2%）/);
	assert.doesNotMatch(payText(worker('barista'), 'barista', 0), /含/);
	const left = reviewLeft(s)!;
	assert.equal(left, 12);
	const html = reviewHtml(s, esc);
	assert.match(html, /谈成过 1 次加薪（每班 \+2%）/);
	assert.match(html, /再有 12 个表现好的班/);
	assert.match(html, /aria-valuenow="8"/);
	assert.match(reviewHtml(withRaise(PAY_REVIEW.max), esc), /加到头了/);
	assert.match(reviewHtml({ ...s, job: { ...s.job!, good: 40 } }, esc), /下个班上完，老板会找你谈薪/);

	assert.ok(goalCandidates(s, WA).some((g) => g.id === 'promo:barista:raise2'), '出现在「最近的目标」候选里');
	const goal = goalById(s, WA, 'promo:barista:raise2')!;
	assert.equal(goal.tag, '加薪');
	assert.match(goal.detail, /再有 12 个表现好的班/);
	assert.equal(goalState(s, WA, 'promo:barista:raise2'), 'active');
	assert.equal(goalState(withRaise(2), WA, 'promo:barista:raise2'), 'done');
	assert.equal(goalState({ ...s, job: null }, WA, 'promo:barista:raise2'), 'gone');
	assert.equal(goalState(withRaise(PAY_REVIEW.max), WA, `promo:barista:raise${PAY_REVIEW.max}`), 'done');
	assert.equal(goalState(worker('barista', { level: 1 }), WA, 'promo:barista:1'), 'done', '原来的升职目标不受影响');

	const b = structuredClone(withRaise(2));
	const cards = stampsBetween(s, b);
	assert.deepEqual(cards.map((c) => c.stamp), ['加薪']);
	assert.match(cards[0].got, new RegExp(`\\$${careerPay(s, 'barista', lv)} → \\$${careerPay(b, 'barista', lv)}`));
	assert.match(cards[0].next, /最多再加 3 次/);
	assert.deepEqual(stampsBetween(s, structuredClone(s)), []);
});

test('界面：上班结果只去掉「收工前」那一句，后面的心愿、签证提醒留着；表现好的班次多了少了看得见', () => {
	const ev = byId('w-bar-lastdrink'); // 标题带引号和标点
	const msg = `吧台帮手上班 6 小时，收入 $130。${shiftNote(ev)} ✨ 心愿达成：上一个班 📖 第一章 签证还剩 3 天。`;
	assert.equal(msg.replace(shiftNote(ev), ''), '吧台帮手上班 6 小时，收入 $130。 ✨ 心愿达成：上一个班 📖 第一章 签证还剩 3 天。');
	// 引擎接上去的就是这一句
	const r = workShift(worker('barista', { shifts: 0, good: 0 }), WA);
	assert.ok(r.msg.endsWith(shiftNote(byId('w-first-day'))), r.msg);

	const s = worker('barista', { shifts: 5, good: 2 });
	const job = (o: Partial<Job>) => ({ ...s, job: { ...s.job!, ...o } });
	assert.deepEqual(goodDelta(s, job({ shifts: 6, good: 3 })), { text: '表现好 +1 班', up: true });
	assert.deepEqual(goodDelta(s, job({ good: 1 })), { text: '表现好 −1 班', up: false });
	assert.equal(goodDelta(s, job({ shifts: 6 })), null);
	assert.equal(goodDelta(s, job({ level: 1, shifts: 0, good: 0 })), null, '升职清零不算少了');
	assert.equal(goodDelta(s, job({ loc: 'broome', shifts: 0, good: 0 })), null);
	assert.equal(goodDelta(s, job({ shifts: 0, good: 0 })), null, '重新应聘');
	assert.equal(goodDelta(s, { ...s, job: null }), null);
});

test('界面：应聘列表写的职位和工资，就是真去应聘会拿到的', () => {
	const hireCheck = (s: PlayerState, loc: string, id: string) => {
		const there = { ...s, loc };
		const t = offerText(there, id);
		const r = applyAction(there, WA, { t: 'job', op: 'apply', career: id });
		assert.ok(r.ok, r.msg);
		const j = r.state.job!;
		assert.equal(j.career, id);
		assert.equal(t.title, career(id).levels[j.level].title);
		assert.match(t.pay, new RegExp(`^每班 \\$${careerPay(r.state, id, j.level)}(，|$)`));
		return { t, j };
	};
	// 第一次做：最低一级
	const fresh = hireCheck(make({ clock: at(9, 3) }), 'perth', 'barista');
	assert.equal(fresh.j.level, 0);
	assert.match(fresh.t.pay, /最高可升到/);
	// 以前做到过最高一级：按那一级录用
	const lv = top('barista');
	const back = hireCheck(make({ clock: at(9, 3), careerLevels: { barista: lv } }), 'perth', 'barista');
	assert.equal(back.j.level, lv);
	assert.match(back.t.pay, /已是最高职位/);
	// 正在别的城市做同一份工作、谈成过加薪：级别带走，加薪不带走
	const here = talked(worker('barista', { loc: 'perth', level: lv, shifts: 60, good: 45 }), { raise: 3, good: 40, shifts: 50 });
	const other = WA.locations.find((l) => l.id !== 'perth' && careersAt({ ...here, loc: l.id }, WA).some((o) => o.career.id === 'barista' && !o.blocked))!.id;
	const moved = hireCheck(here, other, 'barista');
	assert.equal(moved.j.level, lv);
	assert.ok(careerPay(here, 'barista', lv) > careerPay({ ...here, job: moved.j }, 'barista', lv), '加薪没了，工资要低一点');
});

test('动作入口：上班遇到事以后，先处理完才能做别的；处理完接着玩', () => {
	const s = worker('barista', { shifts: 0, good: 0 });
	const r = applyAction(s, WA, { t: 'job', op: 'work' });
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.pending?.eventId, 'w-first-day');
	assert.equal(applyAction(r.state, WA, { t: 'job', op: 'quit' }).ok, false);
	const saved = sanitizeState(JSON.parse(JSON.stringify(r.state)))!;
	assert.equal(saved.pending?.eventId, 'w-first-day', '挂着的事存档后还在');
	const done = applyAction(saved, WA, { t: 'event', choice: 0 });
	assert.ok(done.ok, done.msg);
	assert.equal(done.state.pending, null);
	assert.ok(applyAction(done.state, WA, { t: 'job', op: 'quit' }).ok);
});
