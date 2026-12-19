// 出远门时一起转租（第二十八轮 A15，docs/earth-game/loop-audit-r26.md D18）：
// 出发时把租的住处转租出去，离开期间的周结算按转租的天数少扣房租，回来那天收回零头、自动收回房间
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, parseAction } from '../../src/game/core/actions.ts';
import { createCharacter } from '../../src/game/core/character.ts';
import { setSublet, subletBlocked } from '../../src/game/core/flat-actions.ts';
import { rentShare, subletIncome } from '../../src/game/core/flatmates.ts';
import { awayPreview, subletSchedule, takeTrip, tripOptions, tripSublet } from '../../src/game/core/trips.ts';
import { SEASON_DAYS, SEASONS } from '../../src/game/core/time.ts';
import { FLAT_RULES } from '../../src/game/data/flatmates.ts';
import { HOMES } from '../../src/game/data/housing.ts';
import { WORLD } from '../../src/game/data/wa.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const W = WORLD;
const OFF = (SEASONS.findIndex((s) => s.id === 'autumn') * SEASON_DAYS + 9) * 1440 + 600; // 秋季第 10 天 10:00，不在票价季节里
const DAY0 = Math.floor(OFF / 1440);
const room = () => ({ type: 'room', loc: 'perth', furniture: {} });
const mk = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'trip-sublet', name: '转', avatar: '🧑', origin: 'student', region: 'wa', spawn: 'perth', seed: 7 }),
	cash: 8000, clock: OFF, vehicle: 'none', inventory: { umbrella: 1, sunhat: 1, firstaid: 1, snack: 1, sunscreen: 1 },
	home: room(), loc: 'perth',
	...over,
});
const subletOn = (from: number) => ({ ...mk().flatshare, sublet: true, subFrom: from });
/** 同一个存档转租和不转租各走一趟，转租多拿回的钱 */
function gain(s: PlayerState, dest: string, days: number) {
	const plain = takeTrip(s, W, dest, days);
	const sub = takeTrip(s, W, dest, days, true);
	assert.ok(plain.ok && sub.ok, `${plain.msg} ${sub.msg}`);
	return { plain, sub, gain: sub.state.cash - plain.state.cash };
}

test('能不能一起转租：只有租的住处；营地车位、公司床位、自己的房子不行；人在家也能（出发前一刻）', () => {
	const s = mk();
	const sub = tripSublet(s);
	assert.equal(sub.blocked, undefined);
	assert.equal(sub.already, false);
	const share = rentShare(s);
	assert.ok(share > 0, '前提：租着房');
	assert.equal(sub.perWeek, Math.round(share * FLAT_RULES.subletRate));
	for (const d of [3, 7, 14, 21]) assert.equal(sub.back(d), Math.round((share * FLAT_RULES.subletRate * d) / 7), `${d} 天`);
	// 人在住处：手动转租不行，出远门一起转租行
	assert.equal(s.loc, s.home!.loc, '前提：人在住处');
	assert.match(subletBlocked(s, true) ?? '', /出远门时再转租/);
	assert.equal(subletBlocked(s, true, true), undefined);
	assert.match(tripSublet(mk({ home: null })).blocked ?? '', /租的住处/);
	assert.match(tripSublet(mk({ home: { ...room(), owned: true } as never })).blocked ?? '', /租的住处/);
	const camp = HOMES.find((h) => h.vehicleSleep), bed = HOMES.find((h) => h.employerCareer);
	assert.ok(camp && bed, '前提：数据里有营地车位和公司床位');
	assert.match(tripSublet(mk({ home: { type: camp.id, loc: 'perth', furniture: {} } })).blocked ?? '', /营地/);
	assert.match(tripSublet(mk({ home: { type: bed.id, loc: 'perth', furniture: {} } })).blocked ?? '', /公司床位/);
	// 已经转租着的：不算挡住，回来后照旧
	const already = mk({ loc: 'fremantle', flatshare: subletOn(DAY0 - 2) });
	assert.equal(tripSublet(already).already, true);
	assert.equal(tripSublet(already).blocked, undefined);
});

test('一起转租：各种天数和结算日，实际多拿回的钱、预估、时间表三者一分不差；房间自动收回', () => {
	let withSettle = 0, returnOnSettle = 0;
	for (const [dest, days] of [['sydney', 3], ['home-cn', 7], ['home-cn', 14], ['home-cn', 21]] as const) {
		for (const off of [0, 1, 3, days - 1, days, ...(days <= 7 ? [30] : [])]) { // 真实存档下次结算最多在 7 天后；30 只给不跨周的短途用
			if (off > 7 && days > 7) continue;
			const s = mk({ nextWeek: DAY0 + off });
			const { sub, gain: got } = gain(s, dest, days);
			const pv = awayPreview(s, days, 0, true), pv0 = awayPreview(s, days, 0);
			const plan = subletSchedule(s, days, DAY0, pv.settlements);
			const want = plan.settle.reduce((a, b) => a + b, 0) + plan.atReturn;
			assert.equal(got, want, `${dest} ${days} 天，结算日 +${off}：实际 ${got}，时间表 ${want}`);
			assert.equal(pv.subletBack, want, '预估合计');
			assert.equal(pv.subletReturn, plan.atReturn, '回来那天的零头');
			assert.equal(pv0.weeklyDue - pv.weeklyDue + pv.subletReturn, got, '账单：结算少扣的 + 零头 = 实际多拿的');
			assert.equal(sub.state.flatshare.sublet, false, '回来自动收回');
			assert.equal(sub.state.flatshare.subFrom, undefined);
			assert.ok(sub.state.home, '房子还在');
			if (plan.atReturn) assert.match(sub.msg, new RegExp(`房间已经收回（这几天的转租收回 \\$${plan.atReturn}）`));
			else assert.match(sub.msg, /房间已经收回。/);
			assert.ok(Math.abs(want - tripSublet(s).back(days)) <= pv.settlements + 1, `${dest} ${days} 天 +${off}：和整段折算只差取整（${want} 对 ${tripSublet(s).back(days)}）`);
			if (pv.settlements) withSettle++;
			if (off <= days && (days - off) % 7 === 0) { returnOnSettle++; assert.equal(plan.atReturn, 0, '回来那天正好结算：零头在结算里收了'); }
		}
	}
	assert.ok(withSettle >= 10 && returnOnSettle >= 5, `前提：覆盖了有结算（${withSettle}）和回来那天正好结算（${returnOnSettle}）`);
	// 回来就能回家睡
	const s = mk({ nextWeek: DAY0 + 3 });
	const r = takeTrip(s, W, 'home-cn', 7, true);
	const log = r.state.journal.map((j) => j.text).join('|');
	assert.match(log, /短期转租出去了/);
	assert.match(log, /回来收回了房间，上次结算以后转租的 4 天收回 \$\d+/);
	const sleep = applyAction({ ...r.state, pending: null }, W, { t: 'home', op: 'sleep' } as never);
	assert.ok(sleep.ok, sleep.msg);
});

test('出发前已经转租着：回来后照旧转租，不提前收回、不重复收钱；预估按整周转租算', () => {
	for (const off of [1, 3, 30]) {
		const s = mk({ nextWeek: DAY0 + off, loc: 'fremantle', flatshare: subletOn(DAY0) });
		s.loc = 'perth'; // 机场在珀斯；转租着的人不住家里（不影响规则）
		const a = takeTrip(s, W, 'home-cn', 21, true);
		const b = takeTrip(s, W, 'home-cn', 21);
		assert.ok(a.ok && b.ok, a.msg);
		assert.equal(a.state.cash, b.state.cash, '勾不勾都一样');
		assert.equal(a.state.flatshare.sublet, true);
		assert.doesNotMatch(a.msg, /房间已经收回/);
		// 预估：离开期间每次结算都按实际转租天数少扣（第一次按出发前的天数，之后整周）
		const pv = awayPreview(s, 21, 0);
		const real = 8000 - b.state.cash - (tripOptions(s).find((o) => o.dest.id === 'home-cn')!.price + tripOptions(s).find((o) => o.dest.id === 'home-cn')!.packing);
		assert.ok(Math.abs(pv.weeklyDue - real) <= 2, `结算 +${off}：预估周结算 ${pv.weeklyDue}，实际 ${real}`);
		assert.equal(pv.subletBack, 0, '已经转租着的不算「这趟收回」');
		assert.ok(subletIncome(s) >= 0);
	}
});

test('存档里下次结算日已经过期：转租天数不多算（结算只把起点往后推）', () => {
	for (const stale of [1, 3, 6]) {
		const s = mk({ nextWeek: DAY0 - stale });
		const pv = awayPreview(s, 7, 0, true);
		const { gain: got } = gain(s, 'home-cn', 7);
		assert.equal(got, pv.subletBack, `过期 ${stale} 天：实际 ${got}，预估 ${pv.subletBack}`);
		assert.ok(got <= tripSublet(s).back(7) + 1, '不超过 7 天的转租');
	}
});

test('离开期间被收房：转租跟着结束，不付零头、不说「房间已经收回」', () => {
	const base = mk({ nextWeek: DAY0 + 1, home: { type: 'flat', loc: 'perth', furniture: {} } });
	const o = tripOptions(base).find((x) => x.dest.id === 'home-cn')!;
	const s = { ...base, cash: o.price + o.packing };
	const r = takeTrip(s, W, 'home-cn', 21, true);
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.home, null, '前提：钱不够，被收房了');
	assert.equal(r.state.flatshare.sublet, false);
	assert.equal(r.state.flatshare.subFrom, undefined);
	assert.doesNotMatch(r.msg, /房间已经收回/);
	assert.ok(!r.state.journal.some((j) => /回来收回了房间/.test(j.text)));
});

test('生涯统计：转租收回记「住房」，机票还是那么多', () => {
	for (const off of [3, 30]) {
		const s = mk({ nextWeek: DAY0 + off });
		const a = applyAction(s, W, { t: 'trip', dest: 'home-cn', days: 7 });
		const b = applyAction(s, W, { t: 'trip', dest: 'home-cn', days: 7, sublet: true });
		assert.ok(a.ok && b.ok);
		assert.equal(b.state.tally.out.transport, a.state.tally.out.transport, `结算 +${off}：交通不变`);
		const housing = (x: PlayerState) => (x.tally.in.housing ?? 0) - (x.tally.out.housing ?? 0);
		assert.equal(housing(b.state) - housing(a.state), b.state.cash - a.state.cash, '多拿的钱全记在住房');
	}
});

test('不能转租时要求转租：出发失败，说明原因；不要求就照常出发', () => {
	const s = mk({ home: null });
	const r = takeTrip(s, W, 'sydney', 3, true);
	assert.equal(r.ok, false);
	assert.match(r.msg, /转租办不了：只有租的住处能转租/);
	assert.equal(r.state, s, '失败不改存档');
	assert.ok(takeTrip(s, W, 'sydney', 3).ok);
});

test('动作：sublet 只认 true；服务端同一套规则，收回的钱和时间表一致', () => {
	assert.deepEqual(parseAction({ t: 'trip', dest: 'sydney', days: 3, sublet: true }), { t: 'trip', dest: 'sydney', days: 3, sublet: true });
	assert.deepEqual(parseAction({ t: 'trip', dest: 'sydney', days: 3, sublet: 'yes' }), { t: 'trip', dest: 'sydney', days: 3 });
	assert.deepEqual(parseAction({ t: 'trip', dest: 'sydney', days: 3, sublet: 1 }), { t: 'trip', dest: 'sydney', days: 3 });
	assert.deepEqual(parseAction({ t: 'trip', dest: 'sydney', days: 3 }), { t: 'trip', dest: 'sydney', days: 3 });
	const s = mk({ nextWeek: DAY0 + 30 });
	const r = applyAction(s, W, { t: 'trip', dest: 'sydney', days: 3, sublet: true });
	const p = applyAction(s, W, { t: 'trip', dest: 'sydney', days: 3 });
	assert.ok(r.ok && p.ok, r.msg);
	assert.equal(r.state.cash - p.state.cash, subletSchedule(s, 3, DAY0, 0).atReturn);
	assert.ok(subletSchedule(s, 3, DAY0, 0).atReturn > 0);
});

test('手动转租的规则不变（人在外面才能手动转租，人在家不行）', () => {
	const on = setSublet(mk({ loc: 'fremantle' }), W, true);
	assert.ok(on.ok, on.msg);
	assert.ok(setSublet(on.state, W, false).ok);
	assert.equal(setSublet(mk({ loc: 'perth' }), W, true).ok, false);
});
