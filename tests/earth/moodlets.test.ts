import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { activeMoodlets, mood, moodBreakdown } from '../../src/game/core/attributes.ts';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { addJoy, addMoodlet, homesAt, pruneMoodlets, rentHome, sleepHome } from '../../src/game/core/engine.ts';
import { ACTIVITIES } from '../../src/game/data/activities.ts';
import { EVENTS } from '../../src/game/data/events.ts';
import { JOY_COOLDOWN_DAYS, MOODLET_MAX, MOODLETS } from '../../src/game/data/moodlets.ts';
import { WA } from '../../src/game/data/wa.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const make = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'mood-player', name: '测', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 41 }),
	...over,
});
const ids = (s: PlayerState) => activeMoodlets(s).map((m) => m.def.id).sort();

test('心情状态数据自洽，数据里引用的都存在', () => {
	assert.equal(new Set(MOODLETS.map((m) => m.id)).size, MOODLETS.length);
	for (const m of MOODLETS) assert.ok(m.value !== 0 && m.hours > 0, m.id);
	const known = new Set(MOODLETS.map((m) => m.id));
	for (const a of ACTIVITIES) if (a.fx.moodlet) assert.ok(known.has(a.fx.moodlet), a.id);
	for (const e of EVENTS) for (const c of e.choices) for (const o of [c.ok, c.fail]) if (o?.fx.moodlet) assert.ok(known.has(o.fx.moodlet), e.id);
});

test('获得、刷新、过期', () => {
	const s = structuredClone(make({ clock: at(8) }));
	addMoodlet(s, 'well-fed');
	assert.deepEqual(s.moodlets, [{ id: 'well-fed', until: at(14) }]);
	s.clock = at(10);
	addMoodlet(s, 'well-fed');
	assert.deepEqual(s.moodlets, [{ id: 'well-fed', until: at(16) }], '同种刷新时长，不叠加');
	addMoodlet(s, 'no-such-thing');
	assert.equal(s.moodlets.length, 1, '未知状态忽略');
	s.clock = at(16);
	assert.deepEqual(ids(s), [], '到点失效');
	pruneMoodlets(s);
	assert.deepEqual(s.moodlets, []);
	for (const m of MOODLETS) addMoodlet(s, m.id);
	assert.equal(s.moodlets.length, MOODLET_MAX, '有上限');
});

test('心情 = 需求 + 特质 + 住处 + 状态，钳制在 0–100', () => {
	const base = make({ clock: at(8), needs: { hunger: 60, energy: 60, hygiene: 60, fun: 60, social: 60 } });
	assert.equal(mood(base), 60);
	const happy = structuredClone(base);
	addMoodlet(happy, 'promoted');
	addMoodlet(happy, 'experience');
	assert.equal(mood(happy), 82);
	const b = moodBreakdown(happy);
	assert.deepEqual([b.needs, b.traits, b.home, b.moodlets.map((m) => m.def.id)], [60, 0, 0, ['promoted', 'experience']]);
	const sad = structuredClone(make({ clock: at(8), needs: { hunger: 5, energy: 5, hygiene: 5, fun: 5, social: 5 } }));
	addMoodlet(sad, 'evicted');
	addMoodlet(sad, 'collapsed');
	assert.equal(mood(sad), 0, '不会为负');
});

test('数据里的活动会留下状态：外出吃饭、住旅馆、露营', () => {
	const s = make({ clock: at(12), cash: 500, needs: { hunger: 30, energy: 20, hygiene: 60, fun: 60, social: 60 } });
	assert.deepEqual(ids(applyAction(s, WA, { t: 'activity', id: 'eat' }).state), ['well-fed']);
	assert.ok(ids(applyAction(s, WA, { t: 'activity', id: 'sleep-motel' }).state).includes('great-sleep'));
	// 第二十六轮 U13：城里不能露营，到能露营的海岸（奥尔巴尼）
	assert.ok(ids(applyAction({ ...s, loc: 'albany' }, WA, { t: 'activity', id: 'sleep-camp' }).state).includes('camp-calm'));
});

test('引擎时刻：新地方、乔迁、受伤、晕倒', () => {
	const s = make({ clock: at(9), cash: 2000 });
	const moved = applyAction(s, WA, { t: 'travel', to: 'fremantle', mode: 'road' }).state;
	assert.ok(ids(moved).includes('first-visit'));
	const rented = rentHome(s, WA, 'room').state;
	assert.ok(ids(rented).includes('new-home'));
	const slept = sleepHome({ ...rented, needs: { ...rented.needs, energy: 5 } }, WA).state;
	assert.ok(!ids(slept).includes('great-sleep'), '光板合租房间睡不出好觉');
	const collapsed = applyAction({ ...s, loc: 'albany', health: 3, needs: { hunger: 0, energy: 0, hygiene: 50, fun: 50, social: 50 } }, WA, { t: 'activity', id: 'sleep-camp' }).state;
	assert.equal(collapsed.loc, 'albany', '在有医院的奥尔巴尼露营晕倒，就近送进当地医院');
	assert.ok(ids(collapsed).includes('collapsed'), '晕倒');
	const left = collapsed.moodlets.find((m) => m.id === 'collapsed')!.until - collapsed.clock;
	assert.equal(left, 48 * 60, '出院时「刚从医院出来」还剩满 48 小时');
	assert.ok(!ids(collapsed).includes('camp-calm'), '晕倒中止了原动作，不再拿露营的状态');
});

test('上班途中晕倒：不发工资、不计班次、心愿不算完成', () => {
	const hired = applyAction(make({ clock: at(7), cash: 0 }), WA, { t: 'job', op: 'apply', career: 'barista' }).state;
	const s = { ...hired, health: 1, wishes: ['work'], wishDay: 0, needs: { hunger: 0, energy: 90, hygiene: 80, fun: 60, social: 60 } };
	const r = applyAction(s, WA, { t: 'job', op: 'work' });
	assert.ok(r.ok && r.collapsed, r.msg);
	assert.equal(r.state.loc, WA.hospital);
	assert.equal(r.state.cash, 0, '没上完的班没有工资');
	assert.equal(r.state.job!.shifts, 0);
	assert.ok(!ids(r.state).includes('wish-done'), '心愿不算完成');
	assert.ok(r.state.clock >= at(0, 1), '住院到了第二天');
	assert.equal(r.state.wishDay, 1, '跨日晕倒后换成新一天的心愿，昨天的不能留到今天完成');
	// 对照：同样的人吃饱了上班，照常发工资、计班次、完成心愿
	const fine = applyAction({ ...s, needs: { ...s.needs, hunger: 90 }, health: 80 }, WA, { t: 'job', op: 'work' });
	assert.ok(fine.ok && !fine.collapsed);
	assert.ok(fine.state.cash >= 120 * (1 - 0.47), '没有 TFN 按 47% 预扣，照样发工资');
	assert.equal(fine.state.job!.shifts, 1);
	assert.ok(ids(fine.state).includes('wish-done'));
});

test('心愿达成留下状态；失败的动作不留', () => {
	const s = make({ clock: at(12), wishes: ['eat-out'], wishDay: 0, needs: { hunger: 30, energy: 80, hygiene: 80, fun: 40, social: 40 } });
	const r = applyAction(s, WA, { t: 'activity', id: 'eat' });
	assert.deepEqual(ids(r.state), ['well-fed', 'wish-done']);
	const failed = applyAction(s, WA, { t: 'activity', id: 'work-mine' });
	assert.deepEqual(failed.state.moodlets, []);
});

test('存档校验：未知、重复、过期、超长的状态都会被处理', () => {
	const clock = at(10);
	const dirty = make({
		clock,
		moodlets: [
			{ id: 'well-fed', until: clock + 60 },
			{ id: 'well-fed', until: clock + 120 },
			{ id: 'won-lottery', until: clock + 60 },
			{ id: 'promoted', until: clock - 1 },
			{ id: 'experience', until: clock + 1e9 },
		],
	});
	const c = sanitizeState(dirty)!;
	assert.deepEqual(c.moodlets, [{ id: 'well-fed', until: clock + 60 }, { id: 'experience', until: clock + 48 * 60 }]);
	const old = { ...make() } as Record<string, unknown>;
	Reflect.deleteProperty(old, 'moodlets');
	assert.deepEqual(sanitizeState(old)!.moodlets, []);
});

test('乔迁之喜的间隔（v115）：租房签约两次之间不到 14 天不再给，满 14 天再给；签约本身照常', () => {
	assert.equal(JOY_COOLDOWN_DAYS, 14, '更新日志 v115 和文档写的都是 14 天，改这个数要一起改');
	for (const id of ['new-home', 'new-pet']) assert.ok(JOY_COOLDOWN_DAYS * 24 > MOODLETS.find((x) => x.id === id)!.hours, `${id}：间隔要比心情持续的时间长`);
	const has = (st: PlayerState) => st.moodlets.some((m) => m.id === 'new-home');
	const other = (st: PlayerState) => homesAt(st, WA).find((o) => !o.blocked && o.home.id !== st.home?.type)!.home.id;
	/** 清掉心情、把钟拨到第 day 天，换一处租 */
	const moveOn = (st: PlayerState, day: number) => {
		const s = { ...st, moodlets: [], clock: at(9, day), cash: 50000 };
		const r = rentHome(s, WA, other(s));
		assert.ok(r.ok, r.msg);
		return r.state;
	};
	const first = rentHome(make({ clock: at(9, 3), cash: 50000 }), WA, 'room').state;
	assert.ok(has(first));
	assert.deepEqual(first.joyDay, { home: 3, pet: -1 });
	const soon = moveOn(first, 3 + JOY_COOLDOWN_DAYS - 1);
	assert.notEqual(soon.home!.type, 'room', '房子照样换了');
	assert.ok(!has(soon), '差一天不给');
	assert.equal(soon.joyDay.home, 3, '没给就不改日子');
	const same = moveOn(first, 3);
	assert.ok(!has(same), '当天再签不给');
	const later = moveOn(soon, 3 + JOY_COOLDOWN_DAYS);
	assert.ok(has(later), '满 14 天给');
	assert.equal(later.joyDay.home, 3 + JOY_COOLDOWN_DAYS);
	// 两类各算各的
	const s = make({ clock: at(9, 5) });
	assert.equal(addJoy(s, 'home', 'new-home'), true);
	assert.equal(addJoy(s, 'home', 'new-home'), false);
	assert.equal(addJoy(s, 'pet', 'new-pet'), true);
	assert.deepEqual(s.joyDay, { home: 5, pet: 5 });
	// 第 0 天给过的也算数（−1 才是没给过）
	const z = make({ clock: at(9, 0) });
	assert.equal(addJoy(z, 'home', 'new-home'), true);
	z.clock = at(9, 1);
	assert.equal(addJoy(z, 'home', 'new-home'), false);
});

test('joyDay 存档清洗（v115）：旧存档按没给过，写成将来的日子按今天算，乱写的按没给过', () => {
	const locs = new Set(WA.locations.map((l) => l.id));
	const san = (joyDay: unknown, drop = false) => {
		const raw: Record<string, unknown> = { ...make({ clock: at(9, 20) }), joyDay };
		if (drop) delete raw.joyDay;
		return sanitizeState(raw as never, locs)!.joyDay;
	};
	assert.deepEqual(san(undefined, true), { home: -1, pet: -1 });
	assert.deepEqual(san({ home: 7, pet: 20 }), { home: 7, pet: 20 });
	assert.deepEqual(san({ home: 999, pet: 12.9 }), { home: 20, pet: 12 }, '将来的日子压到今天，小数取整');
	assert.deepEqual(san({ home: -5, pet: 'x' }), { home: -1, pet: -1 });
	assert.deepEqual(san({ home: NaN, pet: Infinity }), { home: -1, pet: -1 });
	assert.deepEqual(san([3, 4]), { home: -1, pet: -1 });
	assert.deepEqual(san(Object.setPrototypeOf({ pet: 2 }, { home: 5 })), { home: -1, pet: 2 }, '只认自己的键');
	assert.deepEqual(make().joyDay, { home: -1, pet: -1 }, '新角色');
});

test('joyDay 旧存档（v115）：没有这个字段但心情还挂着的，按到期时间倒推发放日，升级后不能马上再领', () => {
	const locs = new Set(WA.locations.map((l) => l.id));
	const H = MOODLETS.find((x) => x.id === 'new-home')!.hours * 60;
	const old = (moodlets: unknown, joyDay?: unknown) => {
		const raw: Record<string, unknown> = { ...make({ clock: at(9, 20) }), moodlets };
		if (joyDay === undefined) delete raw.joyDay; else raw.joyDay = joyDay;
		return sanitizeState(raw as never, locs)!;
	};
	// 第 19 天 15 点签的约，心情挂到第 22 天
	const live = old([{ id: 'new-home', until: at(15, 19) + H }, { id: 'new-pet', until: at(8, 18) + H }]);
	assert.deepEqual(live.joyDay, { home: 19, pet: 18 });
	assert.equal(addJoy(live, 'home', 'new-home'), false, '升级后马上再签不给');
	assert.equal(addJoy(live, 'pet', 'new-pet'), false);
	assert.deepEqual(old([{ id: 'new-home', until: at(8, 20) }]).joyDay, { home: -1, pet: -1 }, '已经过期的不算');
	assert.deepEqual(old([{ id: 'well-fed', until: at(9, 21) }]).joyDay, { home: -1, pet: -1 }, '别的心情不算');
	assert.deepEqual(old([{ id: 'new-home', until: at(9, 999) }]).joyDay.home, 20, '到期时间写得很远：压到今天');
	assert.deepEqual(old([{ id: 'new-home', until: 'x' }, null, 3], { home: 4, pet: 2 }).joyDay, { home: 4, pet: 2 }, '乱写的条目不影响');
	assert.equal(old([{ id: 'new-home', until: at(15, 19) + H }], { home: 3, pet: -1 }).joyDay.home, 19, '存的比倒推的早：取晚的');
	assert.equal(old([{ id: 'new-home', until: at(15, 19) + H }], { home: 20, pet: -1 }).joyDay.home, 20, '存的更晚：不往回改');
});
