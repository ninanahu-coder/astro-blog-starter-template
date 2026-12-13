import { RENTAL } from '../../src/game/data/rental.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { energyCap } from '../../src/game/core/vitals.ts';
import { applyAction, parseAction } from '../../src/game/core/actions.ts';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import {
	areaTitles, buyVehicle, coursePrice, coursesAt, dealerAt, doExperience, experiencesAt, resaleValue, sellVehicle,
	sleepInVehicle, takeCourse, travelOptions,
} from '../../src/game/core/engine.ts';
import { COURSES } from '../../src/game/data/courses.ts';
import { AREAS, EXPERIENCES } from '../../src/game/data/experiences.ts';
import { VEHICLES } from '../../src/game/data/vehicles.ts';
import { WA, WORLD } from '../../src/game/data/wa.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const make = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'econ-player', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 11 }),
	...over,
});

test('消费数据自洽', () => {
	const locs = new Set(WORLD.locations.map((l) => l.id)); // 第 2 轮起有南澳的体验
	for (const v of VEHICLES) assert.ok(v.resale > 0 && v.resale < 1, `${v.id} 转手必亏`);
	assert.ok(WA.locations.some((l) => l.tags.includes('dealer')), '至少有一个车行');
	for (const e of EXPERIENCES) {
		assert.ok(locs.has(e.loc), `${e.id} 地点存在`);
		assert.ok(AREAS[e.area], `${e.id} 片区存在`);
	}
	assert.equal(new Set(EXPERIENCES.map((e) => e.id)).size, EXPERIENCES.length);
	for (const c of COURSES) {
		assert.ok(WA.locations.some((l) => c.where.kinds?.includes(l.kind) || c.where.tags?.some((t) => l.tags.includes(t))), `${c.id} 至少一个地点能上`);
	}
});

test('车行：买、换、卖；营业时间；钱不够', () => {
	const s = make({ cash: 20000, clock: at(10) });
	assert.equal(dealerAt({ ...s, loc: 'broome' }, WA).length, 0, '布鲁姆没有车行');
	assert.match(dealerAt({ ...s, clock: at(20) }, WA)[0].blocked!, /营业时间/);
	const r1 = buyVehicle(s, WA, 'car');
	assert.ok(r1.ok);
	assert.equal(r1.state.vehicle, 'car');
	assert.equal(r1.state.cash, 20000 - 4500 - 124, '车价 + 西澳过户印花税 4500 × 2.75% ≈ $124（第 26 批）');
	const r2 = buyVehicle({ ...r1.state, clock: at(10, 1) }, WA, '4wd');
	assert.ok(r2.ok, '以旧换新');
	assert.equal(r2.state.cash, 15376 - (12000 + 330 - resaleValue('car')), '新车价 + 印花税 12000 × 2.75% − 旧车折抵（没开过，不折旧）');
	const r3 = sellVehicle({ ...r2.state, clock: at(10, 2) }, WA);
	assert.ok(r3.ok);
	assert.equal(r3.state.vehicle, 'none');
	assert.equal(buyVehicle(make({ cash: 100, clock: at(10) }), WA, 'car').ok, false);
});

test('买了马上卖一定亏钱（没有套利）', () => {
	for (const v of VEHICLES) {
		const s = make({ cash: 50000, clock: at(10) });
		const bought = buyVehicle(s, WA, v.id).state;
		const sold = sellVehicle(bought, WA).state;
		assert.ok(sold.cash < s.cash, `${v.id}: ${s.cash} → ${sold.cash}`);
	}
});

test('车型决定能不能走土路、开多快、花多少', () => {
	const base = make({ loc: 'exmouth', cash: 5000 });
	const karijini = (v: string) => travelOptions({ ...base, vehicle: v }, WA).find((o) => o.to === 'karijini')!;
	assert.equal(karijini('car').available, false);
	assert.equal(karijini('motorbike').available, false);
	assert.equal(karijini('4wd').available, true);
	assert.equal(karijini('campervan').available, true);
	const toHedland = (v: string) => travelOptions({ ...base, vehicle: v }, WA).find((o) => o.to === 'port-hedland' && o.mode === 'road')!;
	assert.ok(toHedland('motorbike').minutes < toHedland('car').minutes, '摩托更快');
	assert.ok(toHedland('motorbike').cost < toHedland('campervan').cost, '摩托更省油');
	assert.match(toHedland('none').label, /巴士/);
});

test('摩托车长途更累；露营车可以睡', () => {
	const s = make({ cash: 5000, clock: at(8) });
	const ride = (v: string) => applyAction({ ...s, vehicle: v }, WA, { t: 'travel', to: 'pinnacles', mode: 'road' }).state.needs.energy;
	assert.ok(ride('motorbike') < ride('car'));
	assert.equal(sleepInVehicle(s, WA).ok, false);
	const slept = sleepInVehicle({ ...s, vehicle: 'campervan', needs: { ...s.needs, energy: 10 } }, WA);
	assert.ok(slept.ok);
	const camped = applyAction({ ...s, needs: { ...s.needs, energy: 10 } }, WA, { t: 'activity', id: 'sleep-shelter' }).state;
	assert.ok(slept.state.needs.energy > camped.needs.energy, '露营车比露营睡得好');
});

test('课程：价格随能力上涨、每天一次、比自练快', () => {
	const s = make({ cash: 2000, clock: at(9) });
	const drive = COURSES.find((c) => c.id === 'driving-school')!;
	assert.ok(coursePrice({ ...s, skills: { ...s.skills, driving: 60 } }, drive) > coursePrice(s, drive) * 2);
	const r = takeCourse(s, WA, 'driving-school');
	assert.ok(r.ok, r.msg);
	assert.ok(r.state.skills.driving > s.skills.driving + 1);
	assert.equal(r.state.cash, s.cash - coursePrice(s, drive));
	assert.equal(takeCourse({ ...r.state, clock: at(14) }, WA, 'driving-school').ok, false, '同一天不能再上');
	assert.ok(takeCourse({ ...r.state, clock: at(9, 1) }, WA, 'driving-school').ok, '第二天可以');
	assert.match(coursesAt({ ...s, clock: at(3) }, WA).find((o) => o.course.id === 'driving-school')!.blocked!, /上课时间/);
});

test('体验：首次进收藏册加声望，重复只给心情；集齐片区得称号', () => {
	let s = make({ cash: 5000, clock: at(10) });
	const r = doExperience(s, WA, 'swan-cruise');
	assert.ok(r.ok, r.msg);
	assert.ok(r.state.collected.includes('swan-cruise'));
	assert.ok(r.state.respect > s.respect);
	const again = doExperience({ ...r.state, clock: at(10, 1) }, WA, 'swan-cruise');
	assert.ok(again.ok);
	assert.equal(again.state.respect, r.state.respect, '重复不加声望');
	assert.equal(experiencesAt({ ...s, clock: at(17) }, WA)[0].blocked, '开放时间 9:00–15:00', 'v182：观光游船白天开（官网班次）');

	s = { ...r.state, loc: 'rottnest', clock: at(10, 2) };
	s = doExperience(s, WA, 'rottnest-cycle').state;
	assert.deepEqual(areaTitles(s), []);
	s = doExperience({ ...s, loc: 'fremantle', clock: at(19, 2) }, WA, 'prison-night').state;
	assert.deepEqual(areaTitles(s), [], '第 2 轮珀斯周边多了曼杜拉和环岛巴士，旧的三项不够了');
	const rest = EXPERIENCES.filter((e) => e.area === 'perth' && !s.collected.includes(e.id)).map((e) => e.id);
	assert.deepEqual(rest.sort(), ['mandurah-dolphin-cruise', 'mandurah-jetski', 'rottnest-bayseeker', 'rottnest-snorkel-boat', 'wild-seafood-cruise']);
	s = { ...s, collected: [...s.collected, ...rest] };
	assert.deepEqual(areaTitles(s), ['珀斯通']);
});

test('动作协议与存档校验', () => {
	assert.deepEqual(parseAction({ t: 'vehicle', op: 'buy', id: 'campervan' }), { t: 'vehicle', op: 'buy', id: 'campervan' });
	assert.deepEqual(parseAction({ t: 'vehicle', op: 'sleep' }), { t: 'vehicle', op: 'sleep' });
	assert.equal(parseAction({ t: 'vehicle', op: 'steal' }), null);
	assert.deepEqual(parseAction({ t: 'course', id: 'surf-school' }), { t: 'course', id: 'surf-school' });
	assert.equal(parseAction({ t: 'experience' }), null);

	const dirty = make({ vehicle: 'tank', collected: ['swan-cruise', 'swan-cruise', 'moon-landing'], courseDays: { 'surf-school': 3.6, hacking: 1 } });
	const clean = sanitizeState(dirty)!;
	assert.equal(clean.vehicle, 'none');
	assert.deepEqual(clean.collected, ['swan-cruise']);
	assert.deepEqual(clean.courseDays, { 'surf-school': 3 });
	assert.equal(sanitizeState(make({ vehicle: 'campervan' }))!.vehicle, 'campervan');
	const old = { ...make() } as Record<string, unknown>;
	Reflect.deleteProperty(old, 'collected');
	Reflect.deleteProperty(old, 'courseDays');
	const migrated = sanitizeState(old)!;
	assert.deepEqual(migrated.collected, []);
	assert.deepEqual(migrated.courseDays, {});
});

// ---------- 阶段 B：家具、在家活动、每周结算 ----------
import { homeComfort, mood, weeklyCosts } from '../../src/game/core/attributes.ts';
import {
	advance, buyFurniture, firstRent, furnitureAt, furnitureValue, homeActionBlocked, leaveHome, netWorth, relaxAtHome, rentHome as signLease,
	sellFurniture, sleepHome,
} from '../../src/game/core/engine.ts';
import { cookAtHome } from '../../src/game/core/cooking.ts';
import { FURNITURE, FURNITURE_SLOTS } from '../../src/game/data/furniture.ts';
import { HOMES } from '../../src/game/data/housing.ts';

/** 这里只测押金本身：把签约时种子定的「入住时原有损坏」（租房市场 rental 批次）清零，退房时房东没有可扣的；扣损坏的规则见 rental.test.ts */
const rentHome = (...a: Parameters<typeof signLease>) => {
	const r = signLease(...a);
	if (r.state.rental.lease) r.state.rental.lease.prior = 0;
	return r;
};

const housed = (over: Partial<PlayerState> = {}) => rentHome(make({ cash: 5000, clock: at(9), ...over }), WA, 'room').state;

test('家具数据自洽', () => {
	assert.equal(new Set(FURNITURE.map((f) => f.id)).size, FURNITURE.length);
	for (const f of FURNITURE) assert.ok(FURNITURE_SLOTS[f.slot], `${f.id} 槽位存在`);
	for (const op of ['cook', 'relax']) assert.ok(FURNITURE.some((f) => f.unlock === op));
});

test('租房首期按到结算日的天数折算', () => {
	const room = HOMES.find((h) => h.id === 'room')!;
	assert.equal(firstRent(make({ clock: at(9) }), room), 120, '第 1 天租：整周');
	assert.equal(firstRent(make({ clock: at(9, 5) }), room), Math.round((120 * 2) / 7), '第 6 天租：只付 2 天');
	const r = rentHome(make({ cash: 1000, clock: at(9, 5) }), WA, 'room');
	assert.equal(r.state.cash, 1000 - 34 - 120 - 240, '首期只付 2 天，预收下周房租一整周（第十轮），押金照收 2 周（第 26 批）');
	assert.equal(r.state.rental.lease!.paidAhead, 120);
	const day0 = rentHome(make({ cash: 1000, clock: at(9) }), WA, 'room');
	assert.equal(day0.state.cash, 1000 - 120 - 240, '结算日（开局第 0 天）签约：首期已是整周，不预收');
	assert.equal(day0.state.rental.lease!.paidAhead, undefined);
});

test('预收的下周房租：每周开销、压力、旅行预估按实际要扣的算；存档清洗幂等（第十轮审查补）', async () => {
	const { pressureSources } = await import('../../src/game/core/mind.ts');
	const { awayPreview } = await import('../../src/game/core/trips.ts');
	const s = rentHome(make({ cash: 34 + 120 + 240, clock: at(9, 5) }), WA, 'room').state;
	assert.equal(s.cash, 0);
	const wc = weeklyCosts(s);
	assert.equal(wc.rent, 0, '下一次结算的房租已预收');
	assert.equal(wc.ahead, 120);
	assert.ok(!pressureSources(s).some((p) => p.id === 'rent'), '不报交租压力');
	const one = awayPreview(s, 3, 0);
	assert.equal(one.settlements, 1);
	assert.equal(one.weeklyDue, 0, '只经过第一次结算：全被预收抵掉');
	const two = awayPreview(s, 9, 0);
	assert.equal(two.settlements, 2);
	assert.equal(two.weeklyDue, 120, '第二次结算起按整周');
	// 存档清洗幂等：结算日字段异常时，判断预收用的是钳过的结算日
	const raw = JSON.parse(JSON.stringify(s));
	raw.clock = at(9, 30);
	raw.nextWeek = -100;
	raw.rental.lease.start = 0;
	const a = sanitizeState(raw);
	const b = sanitizeState(JSON.parse(JSON.stringify(a)));
	assert.ok(a && b);
	assert.equal(a.rental.lease?.paidAhead, b.rental.lease?.paidAhead);
	assert.equal(a.rental.lease?.paidAhead, undefined, '早已过了第一个结算日的预收作废');
});

test('预收的下周房租：第一个结算日抵扣、存档保留、提前搬走退回、计入净资产（第十轮平衡）', () => {
	const r = rentHome(make({ cash: 1000, clock: at(9, 5) }), WA, 'room');
	const s = r.state;
	assert.equal(netWorth(s), s.cash + s.home!.bond! + 120 + furnitureValue(s), '预收的房租算在净资产里');
	const saved = sanitizeState(JSON.parse(JSON.stringify(s)));
	assert.equal(saved!.rental.lease!.paidAhead, 120, '存档清洗保留预收');
	const gone = leaveHome(s);
	assert.ok(gone.ok, gone.msg);
	assert.equal(gone.state.cash, s.cash + s.home!.bond! + 120, '结算日前搬走：押金和预收的房租都退回');
	assert.match(gone.msg, /预收的下周房租退回 \$120/);
	const t = structuredClone(s);
	t.cash = 0; // 身上没钱也不会在第一个结算日被收房
	advance(t, 2 * 1440, WA);
	assert.ok(t.home, '第一个结算日用预收抵扣，不收房');
	assert.equal(t.rental.lease!.paidAhead, undefined, '抵扣后清掉');
	assert.ok(t.journal.some((l) => /已在签约时预收/.test(l.text)), '日志写明预收抵扣');
	const late = sanitizeState({ ...JSON.parse(JSON.stringify(t)), rental: { ...t.rental, lease: { ...t.rental.lease, paidAhead: 120 } } });
	assert.equal(late!.rental.lease!.paidAhead, undefined, '签约一周后的存档带预收字段：清洗掉，不会再抵一周');
});

test('家具：要在住处买、同槽位替换半价折旧、可卖', () => {
	const s = housed();
	assert.equal(furnitureAt({ ...s, loc: 'fremantle' }).length, 0);
	assert.equal(buyFurniture(make({ cash: 5000 }), WA, 'mattress').ok, false, '没有住处');
	const r1 = buyFurniture(s, WA, 'mattress');
	assert.ok(r1.ok);
	assert.equal(r1.state.cash, s.cash - 400);
	const r2 = buyFurniture(r1.state, WA, 'kingbed');
	assert.equal(r2.state.cash, r1.state.cash - (1200 - 200), '旧床垫折 $200');
	assert.equal(r2.state.home!.furniture.bed, 'kingbed');
	const r3 = sellFurniture(r2.state, 'bed');
	assert.equal(r3.state.cash, r2.state.cash + 600);
	assert.equal(r3.state.home!.furniture.bed, undefined);
	assert.ok(r3.state.cash < s.cash, '买了再卖一定亏');
});

test('家具效果：睡得更好、在家做饭和放松、心情', () => {
	let s = housed();
	assert.equal(homeActionBlocked(s, 'cook'), '需要炊具');
	assert.equal(cookAtHome(s, WA).ok, false);
	for (const id of ['cookset', 'stereo', 'mattress', 'designer']) s = buyFurniture(s, WA, id).state;
	const hungry = { ...s, needs: { ...s.needs, hunger: 10, fun: 10 } };
	const cooked = cookAtHome(hungry, WA);
	assert.ok(cooked.ok);
	assert.equal(cooked.state.cash, hungry.cash - 6);
	assert.ok(cooked.state.needs.hunger > 55);
	assert.ok(relaxAtHome(hungry, WA).state.needs.fun > 35);
	assert.equal(cookAtHome({ ...hungry, loc: 'fremantle' }, WA).ok, false, '不在家');
	assert.equal(homeComfort(s), 5);
	assert.equal(mood(s) - mood({ ...s, home: { ...s.home!, furniture: {} } }), 5);
	const hurt = { ...s, health: 40 };
	const plain = { ...hurt, home: { ...s.home!, furniture: {} } };
	// 好床垫本身 +10 健康；时间和睡眠合并后床位有家具、舒适度更高，睡眠质量也更高，基础的 15 + 舒适度那部分也多回一点
	const diff = Math.round(sleepHome(hurt, WA).state.health - sleepHome(plain, WA).state.health);
	assert.ok(diff >= 10 && diff <= 13, `好床垫 +10 健康，外加睡得更好（实际 ${diff}）`);
});

test('搬走或被收房：家具半价折现', () => {
	let s = housed();
	s = buyFurniture(s, WA, 'mattress').state;
	s = buyFurniture(s, WA, 'plants').state;
	assert.equal(furnitureValue(s), 275);
	assert.equal(s.home!.bond, 240, '合租房间押金 = 2 周房租（第 26 批）');
	const left = leaveHome(s);
	assert.equal(left.state.cash, s.cash + 275 + 240, '家具折现 + 押金全退');
	const due = structuredClone(s);
	due.rental.lease!.arrears = { owe: 60, missed: RENTAL.arrearsGrace }; // 第二十六轮 U5：宽限用完才收房
	const evicted = applyAction({ ...due, cash: 10, clock: at(20, 6) }, WA, { t: 'activity', id: 'sleep-shelter' }).state;
	assert.equal(evicted.home, null);
	assert.equal(evicted.cash, 10 + 275 + 60, '押金先扣欠租 $60 和这周房租 $120，剩下 $60 退回');
});

test('每周结算：房租 + 车辆保险；没钱续保记麻烦值', () => {
	const s = housed({ vehicle: '4wd' });
	assert.deepEqual(weeklyCosts(s), { rent: 120, vehicle: 40, property: 0, total: 160, ahead: 0 });
	const after = applyAction({ ...s, clock: at(20, 6) }, WA, { t: 'activity', id: 'sleep-shelter' }).state;
	assert.equal(after.cash, s.cash - 160);
	assert.equal(after.nextWeek, 14);
	const two = applyAction({ ...s, clock: at(20, 13) }, WA, { t: 'activity', id: 'sleep-shelter' }).state;
	assert.equal(two.cash, s.cash - 320, '跨两周扣两次');
	const broke = applyAction(make({ vehicle: 'car', cash: 5, clock: at(20, 6) }), WA, { t: 'activity', id: 'sleep-shelter' }).state;
	assert.equal(broke.cash, 5);
	assert.ok(broke.heat > 0);
	assert.equal(broke.vehicle, 'car', '车不会被收走');
});

test('阶段 B 的动作协议与旧存档迁移', () => {
	assert.deepEqual(parseAction({ t: 'home', op: 'cook' }), { t: 'home', op: 'cook' });
	assert.deepEqual(parseAction({ t: 'furniture', op: 'buy', id: 'stereo' }), { t: 'furniture', op: 'buy', id: 'stereo' });
	assert.deepEqual(parseAction({ t: 'furniture', op: 'sell', slot: 'bed' }), { t: 'furniture', op: 'sell', slot: 'bed' });
	assert.equal(parseAction({ t: 'furniture', op: 'sell' }), null);

	// 旧存档：home.paidUntil，没有 nextWeek / furniture
	const old = { ...make({ clock: at(9, 10) }), home: { type: 'room', loc: 'perth', paidUntil: 12 } } as Record<string, unknown>;
	Reflect.deleteProperty(old, 'nextWeek');
	const m = sanitizeState(old)!;
	assert.equal(m.nextWeek, 12, '沿用旧的房租到期日');
	assert.deepEqual(m.home, { type: 'room', loc: 'perth', furniture: {} });
	const dirty = housed();
	const c = sanitizeState({ ...dirty, nextWeek: -9999, home: { ...dirty.home, furniture: { bed: 'stereo', decor: 'plants', hax: 'x' } } })!;
	assert.deepEqual(c.home!.furniture, { decor: 'plants' }, '家具必须放在自己的槽位');
	assert.ok(c.nextWeek >= -7, '结算日不会落后太多，避免一次补扣几百周');
});

test('跨周结算前先发这一班的工资：工资够付刚到期的房租就不会被收房', () => {
	const s = housed({ clock: at(9) });
	const job = { career: 'barista', loc: s.loc, level: 0, shifts: 0, good: 0, lastDay: -1 };
	// 有 TFN（按正常税率预扣，见 core/tax.ts）：$80 + 税后工资（表现好有奖金时预扣也多）≥ 房租 $120（第十一轮）
	const due = { ...s, job, cash: 80, clock: at(7, 6), nextWeek: 6, tax: { ...s.tax, tfn: 0 }, needs: { hunger: 90, energy: 90, hygiene: 80, fun: 60, social: 60 } };
	const r = applyAction(due, WA, { t: 'job', op: 'work' });
	assert.ok(r.ok && !r.collapsed, r.msg);
	assert.ok(r.state.home, '$80 + 税后工资（表现好有奖金时预扣也多）≥ 房租 $120，不该被收房');
	assert.equal(r.state.nextWeek, 13);
	assert.ok(r.state.cash < 50 + 200, '房租照扣');
});

test('直接耗时的动作途中晕倒也要停下：出行、买家具、应聘', () => {
	const weak = { health: 0.2, needs: { hunger: 0, energy: 90, hygiene: 80, fun: 60, social: 60 } };
	const trip = applyAction(make({ cash: 500, clock: at(9), wishes: ['road-trip'], wishDay: 0, ...weak }), WA, { t: 'travel', to: 'fremantle', mode: 'road' });
	assert.ok(trip.ok && trip.collapsed, trip.msg);
	assert.notEqual(trip.state.loc, 'fremantle', '没到达');
	assert.ok(!trip.state.moodlets.some((m) => m.id === 'wish-done'), '出行心愿不算完成');
	const home = housed();
	const bed = applyAction({ ...home, ...weak }, WA, { t: 'furniture', op: 'buy', id: 'mattress' });
	assert.ok(bed.ok && bed.collapsed, bed.msg);
	assert.equal(bed.state.home?.furniture.bed, 'mattress', '已经成交的家具保留');
	const hired = applyAction(make({ clock: at(9), ...weak }), WA, { t: 'job', op: 'apply', career: 'barista' });
	assert.ok(hired.ok && hired.collapsed, hired.msg);
});

test('跨周结算在动作途中收走住处、房产时，任何动作都不会抛异常', async () => {
	const { ACTIVITIES } = await import('../../src/game/data/activities.ts');
	const { PROPERTIES } = await import('../../src/game/data/properties.ts');
	const { FINANCE } = await import('../../src/game/core/finance.ts');
	const locs = new Set(WA.locations.map((l) => l.id));
	const needs = { hunger: 80, energy: 80, hygiene: 80, fun: 80, social: 80 };
	// 第 6 天 23:30，下一次结算在第 7 天：任何耗时动作都会跨过结算日
	const base = { clock: 6 * 1440 + 23 * 60 + 30, nextWeek: 7, cash: 0, needs, job: { career: 'barista', loc: 'perth', level: 0, shifts: 0, good: 0, lastDay: -1 } };
	const flat = PROPERTIES.find((p) => p.loc === 'perth')!;
	const scenarios: Record<string, PlayerState> = {
		'租客付不起房租': make({ ...base, home: { type: 'room', loc: 'perth', furniture: { bed: FURNITURE.find((f) => f.slot === 'bed')!.id } } }),
		'房主断供被强制卖房': make({ ...base, home: { type: flat.homeType, loc: 'perth', furniture: {}, owned: flat.id }, properties: [{ id: flat.id, loan: 50000, rented: false, missed: FINANCE.graceWeeks }] }),
		'有车付不起保险': make({ ...base, vehicle: VEHICLES[0].id }),
	};
	const actions: unknown[] = [
		{ t: 'home', op: 'sleep' }, { t: 'home', op: 'cook' }, { t: 'home', op: 'relax' }, { t: 'home', op: 'leave' },
		{ t: 'vehicle', op: 'sleep' }, { t: 'vehicle', op: 'sell' }, { t: 'job', op: 'work' }, { t: 'job', op: 'quit' },
		{ t: 'furniture', op: 'sell', slot: 'bed' }, { t: 'property', op: 'sell', id: flat.id }, { t: 'property', op: 'movein', id: flat.id },
		...ACTIVITIES.map((a) => ({ t: 'activity', id: a.id })),
		...COURSES.map((c) => ({ t: 'course', id: c.id })),
		...EXPERIENCES.map((e) => ({ t: 'experience', id: e.id })),
		...WA.routes.filter((r) => r.a === 'perth' || r.b === 'perth').map((r) => ({ t: 'travel', to: r.a === 'perth' ? r.b : r.a, mode: r.mode })),
	];
	for (const [name, s] of Object.entries(scenarios)) {
		for (const raw of actions) {
			const a = parseAction(raw);
			if (!a) continue;
			for (const cash of [0, 5000]) {
				let r;
				assert.doesNotThrow(() => { r = applyAction({ ...s, cash }, WA, a); }, `${name}：${JSON.stringify(raw)}（现金 ${cash}）`);
				assert.ok(sanitizeState(r!.state, locs), `${name}：${JSON.stringify(raw)} 之后的存档仍然合法`);
			}
		}
	}
	// 确认场景真的触发了收房：睡一觉醒来住处没了，但这一觉照样算（带床的好觉）
	for (const name of ['租客付不起房租', '房主断供被强制卖房']) {
		const r = applyAction(scenarios[name], WA, { t: 'home', op: 'sleep' });
		assert.ok(r.ok, r.msg);
		assert.equal(r.state.home, null, name);
		assert.match(r.msg, /住处已经没了/);
		assert.equal(r.state.needs.energy, energyCap(r.state), '睡醒精力回到精力上限（第 23 批起上限随体质，不再固定 100）');
	}
	assert.ok(applyAction(scenarios['租客付不起房租'], WA, { t: 'home', op: 'sleep' }).state.moodlets.some((m) => m.id === 'great-sleep'));
});

test('成套家具：数据自洽；凑齐才加心情，少一件或卖掉一件就没了（第 13 轮）', async () => {
	const { FURNITURE_SETS } = await import('../../src/game/data/furniture.ts');
	const { furnitureSets } = await import('../../src/game/core/attributes.ts');
	assert.equal(new Set(FURNITURE_SETS.map((x) => x.id)).size, FURNITURE_SETS.length);
	for (const set of FURNITURE_SETS) {
		const defs = set.items.map((id) => FURNITURE.find((f) => f.id === id));
		assert.ok(defs.every(Boolean), `${set.id} 的家具都存在`);
		assert.equal(new Set(defs.map((f) => f!.slot)).size, set.items.length, `${set.id} 每件在不同槽位`);
		assert.ok(set.comfort > 0);
	}
	// 套装加成从数据里读（平衡分析第九轮改过数值，测试只管规则）
	const bonus = (id: string) => FURNITURE_SETS.find((x) => x.id === id)!.comfort;
	let s = housed({ cash: 20_000 });
	s = buyFurniture(s, WA, 'kingbed').state;
	const one = homeComfort(s);
	assert.equal(furnitureSets(s).find((x) => x.set.id === 'restful')!.have, 1);
	s = buyFurniture(s, WA, 'bathtub').state;
	assert.equal(homeComfort(s), one + 1 + bonus('restful'), '浴缸 +1，凑齐安睡套房再加套装分');
	assert.ok(furnitureSets(s).find((x) => x.set.id === 'restful')!.done);
	for (const id of ['espresso', 'console', 'designer']) s = buyFurniture(s, WA, id).state;
	const all = homeComfort(s);
	assert.equal(all, 2 + 1 + 1 + 1 + 5 + bonus('restful') + bonus('host') + bonus('full-house'), '五件 + 三套');
	assert.equal(homeComfort(sellFurniture(s, 'fun').state), all - 1 - bonus('host') - bonus('full-house'), '卖掉游戏机：两套都散了');
	assert.ok(cookAtHome({ ...s, needs: { ...s.needs, hunger: 10 } }, WA).ok, '咖啡机厨房也能做饭');
	assert.equal(homeActionBlocked(s, 'relax'), undefined, '游戏机能放松');
	assert.deepEqual(furnitureSets({ ...s, home: null }), []);
});
