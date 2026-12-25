import assert from 'node:assert/strict';
import { test } from 'node:test';
import { energyCap } from '../../src/game/core/vitals.ts';
import { applyAction, parseAction } from '../../src/game/core/actions.ts';
import { mood } from '../../src/game/core/attributes.ts';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import {
	applyJob, careersAt, homesAt, leaveHome, performActivity, promotionStatus, quitJob, rentHome, shiftBlocked, sleepHome, workShift,
	tryPromote,
} from '../../src/game/core/engine.ts';
import { CAREERS, PROMOTE_SHIFTS } from '../../src/game/data/careers.ts';
import { HOMES } from '../../src/game/data/housing.ts';
import { WA } from '../../src/game/data/wa.ts';
import { sleepQuality } from '../../src/game/core/sleep.ts';
import { homeSpot } from '../../src/game/core/engine.ts';
import { withholding } from '../../src/game/core/tax.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const make = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'life-player', name: '测', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 5 }),
	...over,
});
const rested = (s: PlayerState): PlayerState => ({ ...s, needs: { hunger: 90, energy: 90, hygiene: 90, fun: 90, social: 90 } });

test('职业与住房数据自洽', () => {
	assert.equal(new Set(CAREERS.map((c) => c.id)).size, CAREERS.length);
	for (const c of CAREERS) {
		assert.ok(c.levels.length >= 2, c.id);
		for (let i = 1; i < c.levels.length; i++) assert.ok(c.levels[i].pay > c.levels[i - 1].pay, `${c.id} 工资逐级上涨`);
		assert.ok(WA.locations.some((l) => c.where.kinds?.includes(l.kind) || c.where.tags?.some((t) => l.tags.includes(t))), `${c.id} 至少有一个地点能应聘`);
	}
	assert.equal(new Set(HOMES.map((h) => h.id)).size, HOMES.length);
});

test('第二十四轮：IT 在岗主技能每班成长为 1，与护理并列最慢', () => {
	const it = CAREERS.find((c) => c.id === 'it-support')!;
	assert.equal(it.shift.skills?.street, 1);
	assert.deepEqual(CAREERS.filter((c) => (c.shift.skills?.[c.skill] ?? 0) <= 1).map((c) => c.id), ['carer', 'it-support']);
});

test('应聘：地点与条件', () => {
	const s = make({ clock: at(9) });
	const ids = careersAt(s, WA).map((o) => o.career.id);
	assert.ok(ids.includes('barista') && ids.includes('lifeguard') && !ids.includes('miner'), ids.join());
	assert.match(applyJob(s, WA, 'lifeguard').msg, /游泳需达到/);
	assert.equal(applyJob(s, WA, 'miner').ok, false, '珀斯没有矿业公司');
	const r = applyJob(s, WA, 'barista');
	assert.ok(r.ok);
	assert.deepEqual({ ...r.state.job }, { career: 'barista', loc: 'perth', level: 0, shifts: 0, good: 0, lastDay: -1 });
});

test('上班：时段、地点、每天一次、发工资', () => {
	let s = applyJob(make({ clock: at(7) }), WA, 'barista').state;
	s = { ...rested(s), tax: { ...s.tax, tfn: 0 } }; // 有 TFN：按正常税率预扣
	assert.equal(shiftBlocked({ ...s, clock: at(15) }), '上班时间 6:00–11:00 开始');
	assert.equal(shiftBlocked({ ...s, loc: 'fremantle' }), '要到工作地点才能上班');
	assert.equal(shiftBlocked({ ...s, needs: { ...s.needs, energy: 10 } }), '太累了，先休息');
	const r = workShift(s, WA);
	assert.ok(r.ok, r.msg);
	assert.ok(r.state.cash >= s.cash + 120 - withholding(s, 120) - 1, '到手 = 工资 − 预扣税');
	assert.equal(r.state.tax.book.wages >= 120, true, '税前工资记进本财年账目');
	assert.equal(r.state.job!.shifts, 1);
	assert.equal(workShift(rested(r.state), WA).ok, false, '同一天不能上两个班');
});

test('升职：上满班次、表现好、满足下一级要求', () => {
	let s = applyJob(make({ clock: at(7) }), WA, 'barista').state;
	s = { ...s, skills: { ...s.skills, charisma: 100 } }; // 保证检定通过、满足下一级要求
	for (let day = 0; day < PROMOTE_SHIFTS; day++) {
		s = rested({ ...s, clock: at(7, day) });
		const r = workShift(s, WA);
		assert.ok(r.ok, r.msg);
		s = { ...r.state, pending: null }; // 下班前弹出的事不在这条测试里管（第三十一轮）
	}
	assert.equal(s.job!.level, 1, '升到咖啡师');
	assert.equal(s.job!.shifts, 0, '新等级重新计数');
	assert.equal(promotionStatus(s)!.next.title, '店长');
	assert.match(promotionStatus(s)!.blocked ?? '', /声望/, '店长要声望');
	assert.equal(quitJob({ ...s, pending: { eventId: 'heat-check' } }).ok, false, '有待处理事件时不能辞职');
	assert.ok(quitJob(s).ok);
	assert.equal(quitJob(s).state.job, null);
});

test('租房：首周租金、按周扣租、付不起被收回', () => {
	const s = make({ cash: 1000, clock: at(9) });
	assert.ok(homesAt(s, WA).some((o) => o.home.id === 'beach'), '珀斯有海滩，可租海景小屋');
	const r = rentHome(s, WA, 'room');
	assert.ok(r.ok);
	assert.equal(r.state.cash, 880 - 240, '首周 $120 + 押金 2 周 $240（第 26 批；第十一轮合租 $120）');
	assert.equal(r.state.nextWeek, 7);
	// 第 8 天睡一觉：自动扣第二周
	const later = performActivity({ ...r.state, clock: at(20, 6) }, WA, 'sleep-shelter').state;
	assert.equal(later.nextWeek, 14);
	assert.equal(later.cash, 640 - 120 - 25, '房租 + 轿车保险');
	// 没钱：先记欠租（第二十六轮 U5），宽限用完还没钱才被收回
	const owing = performActivity({ ...r.state, cash: 10, clock: at(20, 6) }, WA, 'sleep-shelter').state;
	assert.ok(owing.home, '第一次付不起不收房');
	assert.deepEqual(owing.rental.lease!.arrears, { owe: 120, missed: 1 });
	const broke = performActivity({ ...owing, clock: at(20, 21) }, WA, 'sleep-shelter').state;
	assert.equal(broke.home, null);
	assert.ok(broke.journal.some((j) => j.text.includes('收回')));
});

test('回家睡觉与住房心情加成', () => {
	const s = rentHome(make({ cash: 2000, clock: at(9) }), WA, 'beach').state;
	const tired = { ...s, health: 40, needs: { hunger: 80, energy: 5, hygiene: 10, fun: 40, social: 60 } };
	const r = sleepHome(tired, WA);
	assert.ok(r.ok);
	// 时间和睡眠：白天 9 点在城里睡，质量打折；醒来精力不超过精力上限，夜里睡比白天睡回得多
	const q = sleepQuality(tired, WA, homeSpot(tired)).q;
	assert.ok(q < 1, '白天、城里睡不满');
	assert.ok(r.state.needs.energy <= energyCap(r.state));
	const night = sleepHome({ ...tired, clock: at(22) }, WA);
	assert.ok(night.state.needs.energy >= r.state.needs.energy);
	assert.ok(night.state.health > r.state.health, '夜里睡比白天睡回的健康多（合并 main 后：精力有上限（约 81–84），住旅馆、回家睡夜里和白天都能睡到上限，睡眠质量的差别体现在健康恢复、心情和睡眠债上）');
	assert.equal(sleepHome({ ...tired, loc: 'fremantle' }, WA).ok, false, '不在住处');
	assert.equal(mood(s) - mood({ ...s, home: null }), 10, '海景小屋 +10 心情');
});

test('动作协议支持职业与住房', () => {
	assert.deepEqual(parseAction({ t: 'job', op: 'apply', career: 'barista' }), { t: 'job', op: 'apply', career: 'barista' });
	assert.deepEqual(parseAction({ t: 'home', op: 'sleep', home: 'x' }), { t: 'home', op: 'sleep' });
	assert.equal(parseAction({ t: 'job', op: 'promote' }), null);
	assert.equal(parseAction({ t: 'home', op: 'rent' }), null);
	// 租房市场（rental 批次）：要先看房再申请；申请通过或被拒都算成功的动作
	const s = make({ clock: at(9), cash: 500 });
	assert.equal(applyAction(s, WA, { t: 'home', op: 'rent', home: 'room' }).ok, false, '没看房不能申请');
	const seen = applyAction(s, WA, { t: 'rental', op: 'inspect', home: 'room' });
	assert.ok(seen.ok && seen.state.rev === 1, seen.msg);
	const r = applyAction(seen.state, WA, { t: 'home', op: 'rent', home: 'room' });
	assert.ok(r.ok && r.state.rev === 2, r.msg);
});

test('上过班后辞职再应聘：当天不能再上一班，第二天可以', () => {
	const hired = applyJob(rested(make({ clock: at(6) })), WA, 'barista');
	assert.ok(hired.ok, hired.msg);
	const first = workShift(rested(hired.state), WA);
	assert.ok(first.ok, first.msg);
	assert.equal(first.state.workDay, 0);
	const again = applyJob(rested(quitJob({ ...first.state, pending: null }).state), WA, 'barista');
	assert.ok(again.ok, again.msg);
	assert.equal(shiftBlocked(rested(again.state)), '今天已经上过班了');
	const second = workShift(rested(again.state), WA);
	assert.ok(!second.ok);
	assert.equal(second.state.cash, again.state.cash);
	assert.notEqual(shiftBlocked(rested({ ...again.state, clock: at(7, 1) })), '今天已经上过班了');
});

test('同职业换城和回聘保留最高等级，但当前档班次归零；跨职业仍从最低档开始', () => {
	const senior = make({
		loc: 'fremantle',
		job: { career: 'barista', loc: 'perth', level: 2, shifts: 7, good: 6, lastDay: 3 },
		careerLevels: {},
		skills: { ...make().skills, swimming: 100, stamina: 100 },
	});
	const moved = applyJob(senior, WA, 'barista');
	assert.ok(moved.ok, moved.msg);
	assert.deepEqual(moved.state.job, { career: 'barista', loc: 'fremantle', level: 2, shifts: 0, good: 0, lastDay: senior.workDay });
	const other = applyJob(moved.state, WA, 'lifeguard');
	assert.ok(other.ok, other.msg);
	assert.equal(other.state.job!.level, 0, '第一次做另一个部门仍从最低档开始');
	const back = applyJob(other.state, WA, 'barista');
	assert.ok(back.ok, back.msg);
	assert.equal(back.state.job!.level, 2, '做过别的部门后回原行仍恢复历史最高档');
	const rehired = applyJob(quitJob(back.state).state, WA, 'barista');
	assert.ok(rehired.ok, rehired.msg);
	assert.equal(rehired.state.job!.level, 2);
	assert.equal(rehired.state.job!.shifts, 0);
	const respect = rehired.state.respect;
	assert.equal(tryPromote(rehired.state), '', '顶级回聘不能重复领取升职奖励');
	assert.equal(rehired.state.respect, respect);
});

test('存档校验：旧存档没有 workDay，用当前工作的 lastDay 补上', () => {
	const locs = new Set(WA.locations.map((l) => l.id));
	const old = { ...make({ job: { career: 'barista', loc: 'perth', level: 0, shifts: 1, good: 0, lastDay: 3 } }) } as Record<string, unknown>;
	delete old.workDay;
	assert.equal(sanitizeState(old as never, locs)!.workDay, 3);
	assert.equal(sanitizeState({ ...make(), workDay: 'x' } as never, locs)!.workDay, -1);
	assert.equal(sanitizeState({ ...make(), workDay: 7 } as never, locs)!.workDay, 7);
});

test('存档校验（v112）：shiftDay 旧存档按 workDay 补，不会比 workDay 晚，晕倒状态不被抬回去', () => {
	const locs = new Set(WA.locations.map((l) => l.id));
	const san = (o: Record<string, unknown>) => sanitizeState(o as never, locs)!.shiftDay;
	const old = { ...make(), workDay: 3 } as Record<string, unknown>;
	delete old.shiftDay;
	assert.equal(san(old), 3, '旧存档没有这个字段：沿用 workDay');
	const older = { ...make({ job: { career: 'barista', loc: 'perth', level: 0, shifts: 1, good: 0, lastDay: 3 } }) } as Record<string, unknown>;
	delete older.shiftDay;
	delete older.workDay;
	assert.equal(san(older), 3, '两个字段都没有：用工作的 lastDay');
	assert.equal(san({ ...make(), workDay: 3, shiftDay: 'x' }), -1);
	assert.equal(san({ ...make(), workDay: 3, shiftDay: 9 }), 3, '不超过 workDay');
	assert.equal(san({ ...make(), workDay: 3, shiftDay: -1 }), -1, '第一班晕倒的状态校验后保持');
	assert.equal(san({ ...make(), workDay: 3, shiftDay: 2.7 }), 2);
	// 在不认识这个字段的旧代码上完的班：workDay、班次都有，shiftDay 还是带过来的 −1 → 按 workDay 补
	const viaOld = { ...make({ job: { career: 'barista', loc: 'perth', level: 0, shifts: 2, good: 0, lastDay: 4 } }), workDay: 4, shiftDay: -1 };
	assert.equal(san(viaOld), 4, '已经算过班次的工作，shiftDay 不会停在 −1');
	assert.equal(san({ ...viaOld, job: { ...viaOld.job!, shifts: 0 } }), -1, '班次是 0（第一班晕倒）保持 −1');
	assert.equal(make().shiftDay, -1, '新角色');
	assert.equal(san({ ...make() }), -1);
});

test('存档校验：职业与住房', () => {
	const locs = new Set(WA.locations.map((l) => l.id));
	const dirty = make({
		job: { career: 'barista', loc: 'perth', level: 99, shifts: -4, good: 2.5, lastDay: 3 },
		home: { type: 'castle', loc: 'perth', furniture: {} },
	});
	const clean = sanitizeState(dirty, locs)!;
	assert.deepEqual(clean.job, { career: 'barista', loc: 'perth', level: 2, shifts: 0, good: 2, lastDay: 3 });
	assert.equal(clean.home, null, '未知房型丢弃');
	assert.equal(sanitizeState(make({ job: { career: 'barista', loc: 'atlantis', level: 0, shifts: 0, good: 0, lastDay: -1 } }), locs)!.job, null);
	const old = { ...make() } as Record<string, unknown>;
	Reflect.deleteProperty(old, 'job');
	Reflect.deleteProperty(old, 'home');
	const migrated = sanitizeState(old, locs)!;
	assert.equal(migrated.job, null);
	assert.equal(migrated.home, null);
});

test('存档校验：职业最高等级兼容旧存档、过滤坏值并幂等', () => {
	const locs = new Set(WA.locations.map((l) => l.id));
	const old = { ...make({ job: { career: 'barista', loc: 'perth', level: 2, shifts: 0, good: 0, lastDay: 3 } }) } as Record<string, unknown>;
	Reflect.deleteProperty(old, 'careerLevels');
	const restored = sanitizeState(old, locs)!;
	assert.deepEqual(restored.careerLevels, { barista: 2 });
	const bad = Object.create({ barista: 2 });
	bad.miner = 99;
	bad.guide = -3;
	bad.bogus = 2;
	const clean = sanitizeState({ ...make({ job: { career: 'barista', loc: 'perth', level: 1, shifts: 0, good: 0, lastDay: 3 } }), careerLevels: bad }, locs)!;
	assert.deepEqual(clean.careerLevels, { barista: 1, miner: 2 });
	assert.deepEqual(sanitizeState(clean, locs), clean, '幂等');
});

test('有待处理事件时不能退房', () => {
	const s = { ...make(), cash: 2000 };
	const home = rentHome(s, WA, 'room').state;
	assert.equal(leaveHome({ ...home, pending: { eventId: 'heat-check' } }).ok, false);
	assert.ok(leaveHome(home).ok);
});

test('第 11 轮新职业：酒保在有酒吧的地方晚上上班，农场工在内陆和酒庄清晨上班', () => {
	const fre = make({ loc: 'fremantle', clock: at(9) });
	assert.ok(careersAt(fre, WA).some((o) => o.career.id === 'bartender'), '弗里曼特尔有酒吧');
	assert.ok(!careersAt(make({ loc: 'rottnest', clock: at(9) }), WA).some((o) => o.career.id === 'bartender'), '罗特尼斯岛没有酒吧');
	let s = rested(applyJob(fre, WA, 'bartender').state);
	assert.match(shiftBlocked({ ...s, clock: at(12) })!, /17:00/);
	const r = workShift({ ...s, clock: at(18) }, WA);
	assert.ok(r.ok, r.msg);
	assert.ok(r.state.cash > s.cash && r.state.skills.charisma > s.skills.charisma);
	for (const loc of ['margaret-river', 'wave-rock', 'kununurra']) assert.ok(careersAt(make({ loc, clock: at(9) }), WA).some((o) => o.career.id === 'farmhand'), loc);
	s = rested(applyJob(make({ loc: 'margaret-river', clock: at(9) }), WA, 'farmhand').state);
	assert.match(shiftBlocked({ ...s, clock: at(11) })!, /5:00/, '第十一轮上班窗口 5–10 点');
	assert.equal(shiftBlocked({ ...s, clock: at(9) }), undefined, '第十一轮起 9 点还能开工（原来 7 点截止）');
	assert.ok(shiftBlocked({ ...s, clock: at(4) }), '5 点前还不能开工');
	assert.ok(workShift({ ...s, clock: at(6, 1) }, WA).ok, '第二天清晨 6 点');
});

test('第 14 轮新住处：房车营地要有能睡人的车，住着时不能把车卖成没法睡的；海景公寓在海边', async () => {
	const { applyEffect, buyVehicle, dealerAt, sellVehicle } = await import('../../src/game/core/engine.ts');
	const rich = { cash: 50_000 };
	const esp = make({ loc: 'esperance', clock: at(9), ...rich });
	assert.match(homesAt(esp, WA).find((o) => o.home.id === 'campground')!.blocked!, /能睡人的车/);
	assert.equal(rentHome(esp, WA, 'campground').ok, false);
	const vanner = { ...esp, vehicle: 'campervan' };
	const r = rentHome(vanner, WA, 'campground');
	assert.ok(r.ok, r.msg);
	assert.ok(sleepHome(rested(r.state), WA).ok, '回营地睡车里');
	assert.ok(homesAt(make({ clock: at(9), ...rich }), WA).some((o) => o.home.id === 'seaview' && !o.blocked), '珀斯有海景公寓');
	assert.ok(!homesAt(make({ loc: 'kalgoorlie', clock: at(9), ...rich }), WA).some((o) => o.home.id === 'seaview'), '卡尔古利没有海');
	// 住在营地，人到珀斯车行：不能卖车，不能换成睡不了人的车
	const camper = { ...r.state, loc: 'perth', clock: at(10, 1) };
	assert.match(sellVehicle(camper, WA).msg, /营地/);
	const offers = dealerAt(camper, WA);
	assert.match(offers.find((o) => o.vehicle.id === 'car')!.blocked!, /营地/);
	assert.equal(buyVehicle(camper, WA, '4wd').ok, false);
	assert.ok(sellVehicle({ ...camper, home: null }, WA).ok, '不住营地就能卖');
	// 车没了（旧存档或别的途径）：营地睡不了，到周结算自动退掉
	const lost = { ...r.state, vehicle: 'none' };
	assert.match(sleepHome(rested(lost), WA).msg, /营地/);
	const after = structuredClone(lost);
	applyEffect(after, { minutes: 8 * 1440 }, WA);
	assert.equal(after.home, null, '周结算退掉营地');
	assert.ok(after.journal.some((j) => /没有能睡人的车/.test(j.text)));
});
