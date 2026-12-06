// 第二十六轮 U10（D20）：灾害接保险。规则见 docs/earth-game/disasters.md §14、insurance.md §11。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { CLAIMABLE, emergencySince, emergencyStarts, warningsOn } from '../../src/game/core/disasters.ts';
import { cleanDisasterDay, DISASTER_CATCHUP_MAX, DISASTER_TAG, settleDisasters } from '../../src/game/core/disaster-loss.ts';
import { awayTime } from '../../src/game/core/engine.ts';
import { coversDisaster, disasterCoverFrom, extendCover } from '../../src/game/core/insurance.ts';
import type { PlayerState } from '../../src/game/core/types.ts';
import { DISASTER_LOSS, getPolicy } from '../../src/game/data/insurance.ts';
import { WA } from '../../src/game/data/wa.ts';
import { disasterLossRows, hazardCover, hazardCoverRows } from '../../src/game/ui/disasters.ts';
import { insuranceCard } from '../../src/game/ui/insurance.ts';

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const loc = (id: string) => WA.locations.find((l) => l.id === id)!;
const HEDLAND = 'port-hedland';
const home = (at: string) => ({ type: 'room', loc: at, furniture: {} }) as never;
/** 第一场在黑德兰港开始的可报案灾害（第几天、哪种） */
const first = (() => {
	for (let d = 1; d < 400; d++) {
		const hs = emergencyStarts(loc(HEDLAND), d);
		if (hs.length) return { day: d, hazard: hs[0] as 'cyclone' | 'bushfire' | 'flood' };
	}
	throw new Error('黑德兰港一年内没有可报案灾害');
})();
/** 一个人：clock 在 day 那天中午，灾害已经结算到 last */
const make = (over: Partial<PlayerState> & { day: number; last: number }): PlayerState => {
	const { day, last, ...rest } = over;
	return { ...createCharacter({ id: 'r26-disaster', name: '测', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 7 }), clock: day * 1440 + 12 * 60, disasterDay: last, ...rest };
};
const always = () => 0;
const never = () => 0.999;

test('emergencyStarts：只在一场紧急警告的第一天给，连着几天的同一场灾害只算一次', () => {
	let runs = 0;
	for (const l of WA.locations) for (let d = 1; d < 300; d++) {
		const lv3 = (x: number) => warningsOn(l, x).filter((w) => w.level === 3 && CLAIMABLE.includes(w.hazard)).map((w) => w.hazard);
		const starts = emergencyStarts(l, d);
		for (const h of starts) { assert.ok(lv3(d).includes(h)); assert.ok(!lv3(d - 1).includes(h), `${l.id} 第 ${d} 天 ${h} 前一天已经是紧急警告`); }
		for (const h of lv3(d)) if (!lv3(d - 1).includes(h)) assert.ok(starts.includes(h));
		if (lv3(d).some((h) => lv3(d - 1).includes(h))) runs++;
	}
	assert.ok(runs > 0, '至少要有一场连着两天以上的紧急警告，才测得到去重');
});

test('住在灾区：没保险全额自付，日志写清损失；同一天再结算、往后再结算都不重复', () => {
	const s = make({ day: first.day, last: first.day - 1, home: home(HEDLAND), loc: 'perth', vehicle: 'none', cash: 5000 });
	const hits = settleDisasters(s, WA, 0, always);
	assert.equal(hits.length, 1);
	assert.equal(hits[0].asset, 'home');
	const lost = DISASTER_LOSS[first.hazard].contents;
	assert.equal(s.cash, 5000 - lost);
	assert.match(hits[0].text, new RegExp(`^${DISASTER_TAG}`));
	assert.match(hits[0].text, /没有对口的保险，全部自己付/);
	assert.equal(s.disasterDay, first.day);
	assert.deepEqual(settleDisasters(s, WA, 0, always), [], '同一天第二次不再算');
	// 往后推到这场灾害结束以后：这场不再算（紧急警告连着几天也只算开始那天）
	let end = first.day;
	while (warningsOn(loc(HEDLAND), end + 1).some((w) => w.level === 3 && w.hazard === first.hazard)) end++;
	s.clock = (end + 1) * 1440 + 60;
	const later = settleDisasters(s, WA, 0, always);
	assert.ok(later.every((h) => !(h.hazard === first.hazard && h.day <= end)), '同一场灾害不能对住处结算第二次');
});

test('不住在灾区、人也不在灾区：不受影响；人在灾区带着车：车受损，按车值的比例', () => {
	const off = make({ day: first.day, last: first.day - 1, home: home('perth'), loc: 'perth', vehicle: 'car', cash: 5000 });
	assert.deepEqual(settleDisasters(off, WA, 3000, always), []);
	assert.equal(off.cash, 5000);
	const there = make({ day: first.day, last: first.day - 1, home: null, loc: HEDLAND, vehicle: 'car', cash: 5000 });
	const hits = settleDisasters(there, WA, 3000, always);
	assert.deepEqual(hits.map((h) => h.asset), ['vehicle']);
	assert.equal(there.cash, 5000 - Math.round(3000 * DISASTER_LOSS[first.hazard].carShare));
	// 没车的人在灾区、不住那里：什么都不算
	const walker = make({ day: first.day, last: first.day - 1, home: null, loc: HEDLAND, vehicle: 'none', cash: 5000 });
	assert.deepEqual(settleDisasters(walker, WA, 0, always), []);
	// 几率没中：不受损，但这天照样记为已结算
	const lucky = make({ day: first.day, last: first.day - 1, home: home(HEDLAND), loc: HEDLAND, vehicle: 'none', cash: 5000 });
	assert.deepEqual(settleDisasters(lucky, WA, 0, never), []);
	assert.equal(lucky.disasterDay, first.day);
});

test('有对口保险就理赔：只付免赔额，记一次理赔', () => {
	const p = getPolicy('contents')!;
	const cover = { contents: extendCover(undefined, p, first.day - 10) };
	const s = make({ day: first.day, last: first.day - 1, home: home(HEDLAND), loc: 'perth', vehicle: 'none', cash: 5000, cover });
	const [h] = settleDisasters(s, WA, 0, always);
	assert.equal(s.cash, 5000 - p.excess);
	assert.match(h.text, /租客财产险理赔 \$\d+，自付 \$500/);
	assert.deepEqual(s.cover.contents.claims, [first.day]);
});

test('灾害等待期：投保不满 disasterWait 天就开始的灾害不赔，写明原因；满了才赔；按期续保不重新等', () => {
	const p = getPolicy('contents')!;
	assert.ok(p.disasterWait && p.disasterWait > p.wait, '灾害等待期要比普通等待期长，不然没有意义');
	const at = (bought: number) => {
		const s = make({ day: first.day, last: first.day - 1, home: home(HEDLAND), loc: 'perth', vehicle: 'none', cash: 5000, cover: { contents: extendCover(undefined, p, bought) } });
		return { s, hits: settleDisasters(s, WA, 0, always) };
	};
	const late = at(first.day - p.disasterWait! + 1); // 普通等待期已过、保单在保，但还在灾害等待期
	assert.ok(late.s.cover.contents.from <= first.day, '这时保单本身已经生效');
	assert.equal(late.s.cash, 5000 - DISASTER_LOSS[first.hazard].contents);
	assert.match(late.hits[0].text, /灾害等待期/);
	assert.deepEqual(late.s.cover.contents.claims, []);
	const ok = at(first.day - p.disasterWait!);
	assert.equal(ok.s.cash, 5000 - p.excess);
	// 续保：from 不变，灾害等待期不重新算
	const c0 = extendCover(undefined, p, 0);
	const renewed = extendCover(c0, p, c0.until - 1);
	assert.equal(disasterCoverFrom(renewed, p), disasterCoverFrom(c0, p));
	assert.ok(coversDisaster({ contents: renewed }, p, c0.until + 1));
});

test('引擎接入：时间推进跨天时结算，日志里只出现一次；离线补算有上限', () => {
	let found = 0;
	for (let seed = 1; seed <= 60 && !found; seed++) {
		const s = make({ day: first.day - 1, last: first.day - 1, home: home(HEDLAND), loc: HEDLAND, vehicle: 'none', cash: 5000, seed, nextWeek: 9999 });
		awayTime(s, 1440 * 2, WA);
		const tagged = s.journal.filter((j) => j.text.startsWith(DISASTER_TAG));
		assert.equal(s.disasterDay, first.day + 1);
		if (!tagged.length) continue;
		found++;
		assert.ok(tagged.length <= emergencyStarts(loc(HEDLAND), first.day).length + emergencyStarts(loc(HEDLAND), first.day + 1).length, '每场灾害对住处最多一次');
		awayTime(s, 1, WA);
		awayTime(s, 60, WA);
		assert.equal(s.journal.filter((j) => j.text.startsWith(DISASTER_TAG)).length, tagged.length, '同一天再推进不重复');
	}
	assert.ok(found, '60 个种子里至少有一个受损');
	// 离线很久：最多补算 DISASTER_CATCHUP_MAX 天
	const s = make({ day: 2000, last: 0, home: home(HEDLAND), loc: HEDLAND, vehicle: 'none', cash: 1e6 });
	const hits = settleDisasters(s, WA, 0, always);
	assert.ok(hits.length > 0);
	assert.ok(hits.every((h) => h.day > 2000 - DISASTER_CATCHUP_MAX));
});

test('存档：旧存档没有 disasterDay 从今天起算，不回头补；坏值、未来值钳住；幂等', () => {
	const base = make({ day: 50, last: 50 });
	const { disasterDay: _, ...old } = base;
	assert.equal(sanitizeState(old)!.disasterDay, 50);
	for (const bad of [null, 'x', NaN, Infinity, -5, [3], {}]) assert.ok(cleanDisasterDay(bad, 50) >= 0 && cleanDisasterDay(bad, 50) <= 50, String(bad));
	assert.equal(cleanDisasterDay(999, 50), 50);
	assert.equal(cleanDisasterDay(-5, 50), 0);
	assert.equal(cleanDisasterDay(10, 1000), 1000 - DISASTER_CATCHUP_MAX);
	assert.equal(cleanDisasterDay(cleanDisasterDay(10, 1000), 1000), cleanDisasterDay(10, 1000));
	const once = sanitizeState({ ...base, disasterDay: 12.7 })!;
	assert.equal(once.disasterDay, 12);
	assert.deepEqual(sanitizeState(once), once);
	assert.equal(createCharacter({ id: 'n', name: 'n', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 1 }).disasterDay, 0);
});

test('界面：预警卡写清有没有对口保险、是不是还在等待期；不住也不在灾区不出现；灾后结算写进今天页', () => {
	const day = first.day;
	const p = getPolicy('contents')!;
	const none = make({ day, last: day, home: home(HEDLAND), loc: 'perth', vehicle: 'none' });
	const rows = hazardCoverRows(none, WA, esc).join('');
	assert.match(rows, new RegExp(`你住处所在的${loc(HEDLAND).name}`));
	assert.match(rows, /没有对口的保险/);
	const waiting = make({ day, last: day, home: home(HEDLAND), loc: 'perth', vehicle: 'none', cover: { contents: extendCover(undefined, p, day - 1) } });
	assert.equal(hazardCover(waiting, 'home', day).kind, 'waiting');
	assert.match(hazardCoverRows(waiting, WA, esc).join(''), /还在等待期/);
	const ok = make({ day, last: day, home: home(HEDLAND), loc: 'perth', vehicle: 'none', cover: { contents: extendCover(undefined, p, day - 10) } });
	assert.match(hazardCoverRows(ok, WA, esc).join(''), /有租客财产险，受损只付免赔额 \$500/);
	const far = make({ day, last: day, home: home('perth'), loc: 'perth', vehicle: 'car' });
	assert.deepEqual(hazardCoverRows(far, WA, esc), []);
	// 车跟着人：人在灾区就提示车
	const driver = make({ day, last: day, home: null, loc: HEDLAND, vehicle: 'car' });
	assert.match(hazardCoverRows(driver, WA, esc).join(''), /你的车没有对口的保险/);
	// 灾后结算：最近一天的灾害损失显示在今天页，文字经过 esc
	const hit = make({ day, last: day - 1, home: home(HEDLAND), loc: 'perth', vehicle: 'none', cash: 5000 });
	const [h] = settleDisasters(hit, WA, 0, always);
	hit.journal.push({ t: hit.clock, text: h.text });
	hit.journal.push({ t: hit.clock, text: `${DISASTER_TAG}<b>` });
	const lossRows = disasterLossRows(hit, esc).join('');
	assert.match(lossRows, /灾后结算/);
	assert.match(lossRows, /全部自己付/);
	assert.ok(!lossRows.includes('<b>') && lossRows.includes('&lt;b&gt;'));
	assert.deepEqual(disasterLossRows({ ...hit, clock: hit.clock + 2 * 1440 }, esc), [], '过了一天就不在今天页显示');
	// 保险卡：没买时说新买几天内开始的灾害不赔；买了还在等待期时说几天后才赔
	assert.match(insuranceCard(none, false, esc), /新买 3 天内开始的自然灾害不赔/);
	assert.match(insuranceCard(waiting, false, esc), /天后才赔自然灾害/);
});

test('审查补充：灾害损失记进生涯统计（住处记「住房」、车记「车」），从储蓄取的钱不重复记', () => {
	const s = make({ day: first.day, last: first.day - 1, home: home(HEDLAND), loc: HEDLAND, vehicle: 'car', cash: 100 });
	s.holdings = { ...s.holdings, savings: { units: 100_000, cost: 100_000 } };
	const out0 = { ...s.tally!.out };
	const in0 = { ...s.tally!.in };
	const cash0 = s.cash;
	const hits = settleDisasters(s, WA, 3000, always);
	assert.deepEqual(hits.map((h) => h.asset).sort(), ['home', 'vehicle']);
	const lostHome = DISASTER_LOSS[first.hazard].contents;
	const lostCar = Math.round(3000 * DISASTER_LOSS[first.hazard].carShare);
	assert.equal((s.tally!.out.housing ?? 0) - (out0.housing ?? 0), lostHome);
	assert.equal((s.tally!.out.vehicle ?? 0) - (out0.vehicle ?? 0), lostCar);
	// 统计的净额等于现金的实际变化（储蓄取款记「其他」收入）
	const net = (o: Record<string, number | undefined>) => Object.values(o).reduce<number>((a, b) => a + (b ?? 0), 0);
	const delta = net(s.tally!.in) - net(in0) - (net(s.tally!.out) - net(out0));
	assert.equal(delta, s.cash - cash0);
});

test('审查补充：紧急警告进行中的提示按这场开始那天判断保险（进行中才过等待期的，这场照样不赔）', () => {
	// 找一场连着至少两天的紧急警告
	let at: { id: string; start: number; hazard: 'cyclone' | 'bushfire' | 'flood' } | null = null;
	for (const l of WA.locations) {
		for (let d = 1; d < 400 && !at; d++) for (const h of emergencyStarts(l, d)) {
			if (!at && warningsOn(l, d + 1).some((w) => w.level === 3 && w.hazard === h)) at = { id: l.id, start: d, hazard: h as 'cyclone' | 'bushfire' | 'flood' };
		}
		if (at) break;
	}
	assert.ok(at, '要有一场连着两天的紧急警告');
	assert.equal(emergencySince(loc(at.id), at.start + 1, at.hazard), at.start);
	assert.equal(emergencySince(loc(at.id), at.start, at.hazard), at.start);
	const p = getPolicy('contents')!;
	// 开始那天还在灾害等待期，第二天已过：这场不赔，提示要说在等待期
	const bought = at.start - p.disasterWait! + 1;
	const s = make({ day: at.start + 1, last: at.start + 1, home: home(at.id), loc: 'perth', vehicle: 'none', cover: { contents: extendCover(undefined, p, bought) } });
	assert.ok(coversDisaster(s.cover, p, at.start + 1) && !coversDisaster(s.cover, p, at.start));
	const rows = hazardCoverRows(s, WA, esc).join('');
	assert.match(rows, /还在等待期/);
	assert.doesNotMatch(rows, /受损只付免赔额/);
	// 没有保险时，说哪种能保、新买要等几天（数字取数据表）
	const none = make({ day: at.start + 1, last: at.start + 1, home: home(at.id), loc: 'perth', vehicle: 'none' });
	assert.match(hazardCoverRows(none, WA, esc).join(''), new RegExp(`租客财产险能保，但新买头 ${p.disasterWait} 天开始的灾害不赔`));
});
