// 签证路线（第 43 批）：数据自洽、存档、打分、毕业和到期、各条路线的条件、雅思、动作协议、卡片转义
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, parseAction } from '../../src/game/core/actions.ts';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { applyVisa, canWork, degreeOf, ieltsAt, regionalCategory, routeChecklist, routeUnmet, visaGrantPreview, settleVisa, takeIelts, visaAge, visaExperienceDays, visaKindNow, visaOptions, visaPoints, visaWorkBlocked } from '../../src/game/core/immigration.ts';
import { visaBlocked, visaCapped } from '../../src/game/core/visa.ts';
import { shiftBlocked } from '../../src/game/core/engine.ts';
import { venueAction } from '../../src/game/core/venues.ts';
import { SYSTEM_IDS, systemOf } from '../../tools/earth/balance/systems.ts';
import { cleanVisa, cleanVisaExp, newVisa } from '../../src/game/core/visa-save.ts';
import { courseLossNote, visaCardHtml, visaConfirmText, visaNextStep, visaPathSteps, visaStatus } from '../../src/game/ui/visa-card.ts';
import { CAREERS } from '../../src/game/data/careers.ts';
import { ACTIVITIES } from '../../src/game/data/activities.ts';
import { WORLD_BASE } from '../../src/game/data/areas-base.ts';
import { PROGRAMS } from '../../src/game/data/education.ts';
import { CATEGORY2_POSTCODES, CATEGORY2_RANGES, OCCUPATIONS, POINTS, VISA_GIGS, VISA_KINDS, VISA_ROUTES, VISA_RULES } from '../../src/game/data/visas.ts';
import { WA } from '../../src/game/data/wa.ts';
import type { PlayerState, VisaState } from '../../src/game/core/types.ts';

const R = VISA_RULES;
const Y = R.daysPerYear;
const BACHELOR = PROGRAMS.find((p) => p.id === 'bachelor')!;
const MASTER = PROGRAMS.find((p) => p.id === 'master')!;
const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const escHtmlForTest = (x: unknown) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const careers = new Set(CAREERS.map((c) => c.id));
const make = (over: Partial<PlayerState> = {}, visa: Partial<VisaState> = {}): PlayerState => {
	const s = createCharacter({ id: 'visa-player', name: '签', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 11 });
	return { ...s, needs: { hunger: 90, energy: 90, hygiene: 90, fun: 90, social: 90 }, cash: 20000, ...over, visa: { ...s.visa, ...visa } };
};
/** 签证课程（第二十六轮 U2）上了 n 次的学历课程进度 */
const studied = (n: number, award: 'bachelor' | 'master' = 'bachelor') => ({ [award]: { n, day: -1 } });
/** 毕业了、还持学生签的留学生 */
const graduate = (over: Partial<PlayerState> = {}, visa: Partial<VisaState> = {}) => make({ clock: at(10, 95), ...over }, { degree: 'bachelor', course: null, ...visa });

test('数据：路线 id 唯一、起止状态存在、费用为正；职业对应已有职业和等级；打分年龄段连续', () => {
	const kinds = new Set(VISA_KINDS.map((k) => k.id));
	assert.equal(new Set(VISA_ROUTES.map((r) => r.id)).size, VISA_ROUTES.length);
	for (const r of VISA_ROUTES) {
		assert.ok(kinds.has(r.to) && r.from.length && r.from.every((k) => kinds.has(k)), r.id);
		assert.ok(r.fee > 0, r.id);
		assert.ok(!r.from.includes('pr') && !r.from.includes('none'), `${r.id}：PR 和非签证出身不能再申请`);
	}
	for (const o of OCCUPATIONS) {
		const c = CAREERS.find((x) => x.id === o.career);
		assert.ok(c, o.career);
		assert.ok(o.minLevel >= 0 && o.minLevel < c!.levels.length, o.career);
		assert.ok(o.skilled || o.state || o.regional || o.sponsor, o.career);
		if (o.skilled || o.state) assert.equal(o.regional, true, `${o.career} 的技术职业也能走偏远提名`);
	}
	for (let i = 1; i < POINTS.age.length; i++) assert.equal(POINTS.age[i][0], POINTS.age[i - 1][1] + 1);
	assert.equal(POINTS.age.at(-1)![1], R.points.maxAge - 1, '45 岁起不能打分');
	for (const g of VISA_GIGS) assert.ok(ACTIVITIES.some((a) => a.id === g), g);
});

test('地区类别：表里的地点都存在、邮编都在第二类范围；珀斯、阿德莱德第二类，卡尔古利、布鲁姆第三类', () => {
	const ids = new Set(WORLD_BASE.locations.map((l) => l.id));
	for (const [id, pc] of Object.entries(CATEGORY2_POSTCODES)) {
		assert.ok(ids.has(id), id);
		assert.ok(CATEGORY2_RANGES.some(([lo, hi]) => pc >= lo && pc <= hi), `${id} ${pc}`);
	}
	assert.equal(regionalCategory(make({ loc: 'perth' })), 2);
	assert.equal(regionalCategory(make({ loc: 'adelaide' })), 2);
	assert.equal(regionalCategory(make({ loc: 'kalgoorlie' })), 3);
	assert.equal(regionalCategory(make({ loc: 'broome' })), 3);
});

test('开局：留学生持学生签、在读本科，签证比课程晚到期；背包客持打工度假签证（第二十六轮 U8）；其他出身不走签证路线', () => {
	const s = make();
	assert.equal(s.visa.kind, 'student');
	assert.equal(s.visa.course!.award, 'bachelor');
	assert.equal(s.visa.course!.end, R.startCourseDays);
	assert.equal(s.visa.until, R.startCourseDays + R.courseTailDays);
	assert.equal(visaAge(s), R.startAge);
	const bp = createCharacter({ id: 'visa-bp', name: 'x', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 1 });
	assert.equal(bp.visa.kind, 'whm');
	assert.equal(bp.whm.year, 1);
	assert.ok(canWork(bp));
	for (const o of ['fifo', 'surfer']) {
		const c = createCharacter({ id: 'visa-other', name: 'x', avatar: '🧑', origin: o, region: 'wa', spawn: WA.spawn, seed: 1 });
		assert.equal(c.visa.kind, 'none', o);
		assert.equal(visaOptions(c, WA).length, 0);
		assert.equal(visaCardHtml(c, WA), '');
		assert.ok(canWork(c));
	}
});

test('存档：旧存档没有 visa 按今天补开局签证；坏值不抛异常；幂等', () => {
	const s = make({ clock: at(9, 200) });
	const { visa: _v, ...old } = s;
	const a = sanitizeState(old)!;
	assert.equal(a.visa.kind, 'student');
	assert.equal(a.visa.until, 200 + R.startCourseDays + R.courseTailDays, '老玩家不会一读档就过期');
	for (const bad of [null, [], 'x', 42, NaN, { kind: 'alien' }, { kind: 'student', until: 1e30, ielts: -3, exp: 'a', occ: 'ceo', had: ['pr', 'pr', 'bogus'], course: { end: NaN, award: 'phd' } }, { kind: 'sponsored', sponsor: { career: 'nope', days: 5 } }, Object.create({ kind: 'pr' })]) {
		const v = cleanVisa(bad, 'student', 10, careers);
		assert.ok(VISA_KINDS.some((k) => k.id === v.kind));
		assert.ok(v.ielts >= 0 && v.ielts <= 9 && Number.isFinite(v.until) && v.exp >= 0 && v.expAt <= v.exp);
		assert.deepEqual(cleanVisa(v, 'student', 10, careers), v, '幂等');
		assert.ok(v.occ === null || careers.has(v.occ));
	}
	const weird = cleanVisa({ kind: 'student', until: 1e30, ielts: 7.3, had: ['pr', 'pr', 'bogus'] }, 'student', 10, careers);
	assert.equal(weird.ielts, 7.5);
	assert.deepEqual(weird.had, ['pr']);
	const twice = sanitizeState(sanitizeState({ ...s, visa: { ...s.visa, kind: 'sponsored', sponsor: { career: 'barista', days: 3 } } }));
	assert.deepEqual(twice!.visa.sponsor, { career: 'barista', days: 3 });
	assert.equal(cleanVisa({ kind: 'pr', until: 99 }, 'student', 5, careers).until, -1, 'PR 不会到期');
	assert.equal(newVisa('fifo', 3).kind, 'none');
	assert.deepEqual(cleanVisa({ kind: 'graduate', had: 'graduate' }, 'student', 5, careers).had, [], '坏的 had 清成空列表');
	const oldVisa = { ...s.visa, exp: 60, occ: 'barista' };
	assert.deepEqual(cleanVisaExp(undefined, oldVisa, careers), { barista: 60 }, '旧档把总经验给最后职业');
	const dirty = { barista: 20, 'it-support': 10, nope: 99, bad: NaN, negative: -2 };
	const cleaned = cleanVisaExp(dirty, oldVisa, careers);
	assert.deepEqual(cleaned, { barista: 50, 'it-support': 10 });
	assert.deepEqual(cleanVisaExp(cleaned, oldVisa, careers), cleaned, '分职业经验清洗幂等');
});

test('打分：刚毕业的留学生 60 分；190 加 5、491 加 15；年龄、英语、经验分档', () => {
	const s = graduate();
	assert.equal(visaPoints(s).total, 25 + 15 + 5 + 5 + 10);
	assert.equal(visaPoints(s, 'state').total, 65);
	assert.equal(visaPoints(s, 'regional').total, 75);
	const age = (a: number) => visaPoints(graduate({}, { age0: a })).lines[0].pts;
	assert.deepEqual([24, 25, 32, 33, 39, 40, 44, 45].map((a) => age(a - Math.floor(95 / Y))), [25, 30, 30, 25, 25, 15, 15, 0]);
	const eng = (i: number) => visaPoints(graduate({}, { ielts: i })).lines[1].pts;
	assert.deepEqual([6, 6.5, 7, 7.5, 8, 9].map(eng), [0, 0, 10, 10, 20, 20]);
	const exp = (y: number) => visaPoints(graduate({}, { exp: Math.round(y * Y) })).lines[2].pts;
	assert.deepEqual([0.9, 1, 3, 5, 8].map(exp), [0, 5, 10, 15, 20]);
	assert.equal(visaPoints(make()).lines.find((l) => l.label.includes('学历'))!.pts, 0, '没毕业不算学历分');
	assert.equal(visaPoints(make()).total, 25 + 10, '没毕业：只有年龄和单身');
});

test('毕业和到期：签证课程上满课次那次动作结算毕业；过了到期日改为过期，不能打工、应聘、上班；之前提醒一次', () => {
	// 第二十六轮 U2：到了结课日、课没上满不毕业（以前是计时器，到日子自动发本科）
	const idle = applyAction(make({ clock: at(23, R.startCourseDays - 1), loc: 'perth' }), WA, { t: 'activity', id: 'rest' });
	assert.ok(idle.ok, idle.msg);
	assert.equal(idle.state.visa.degree, 'none', '不上课不毕业');
	assert.ok(idle.state.visa.course && !idle.state.certs.includes('bachelor'));
	const s = make({ clock: at(23, R.startCourseDays - 1), loc: 'perth', study: studied(BACHELOR.sessions) });
	const r = applyAction(s, WA, { t: 'activity', id: 'rest' });
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.visa.degree, 'bachelor');
	assert.equal(r.state.visa.course, null);
	assert.match(r.msg, /本科毕业/);
	assert.equal(s.visa.degree, 'none', '不改入参');

	const until = r.state.visa.until;
	const warn = applyAction({ ...r.state, clock: at(10, until - R.warnDays) }, WA, { t: 'activity', id: 'rest' });
	assert.equal(warn.state.visa.warned, true);
	assert.match(warn.msg, /到期/);
	const again = applyAction({ ...warn.state, clock: at(12, until - 2) }, WA, { t: 'activity', id: 'rest' });
	assert.doesNotMatch(again.msg, /到期/, '只提醒一次');

	const late = { ...again.state, clock: at(10, until + 1) };
	assert.equal(visaKindNow(late), 'expired', '没结算也按过期算');
	assert.match(applyAction(late, WA, { t: 'job', op: 'apply', career: 'barista' }).msg, /签证已过期/);
	assert.match(applyAction(late, WA, { t: 'activity', id: 'work-cafe' }).msg, /签证已过期/);
	const e = applyAction(late, WA, { t: 'activity', id: 'rest' });
	assert.ok(e.ok);
	assert.equal(e.state.visa.kind, 'expired');
	assert.equal(e.state.visa.until, -1);
	assert.equal(visaWorkBlocked(e.state, { t: 'job', op: 'work' }) !== undefined, true);
	assert.equal(visaWorkBlocked(e.state, { t: 'venue', op: 'work' }) !== undefined, true);
	assert.equal(visaWorkBlocked(e.state, { t: 'activity', id: 'busk' }), undefined, '街头表演不是雇佣');
	assert.equal(visaWorkBlocked(e.state, { t: 'job', op: 'quit' }), undefined);

	// 续读：过期后重新申请学生签证，签证跟硕士课程走，又能工作
	const back = applyAction({ ...e.state, cash: 5000 }, WA, { t: 'visa', op: 'apply', route: 'student' });
	assert.ok(back.ok, back.msg);
	assert.equal(back.state.visa.kind, 'student');
	assert.equal(back.state.visa.course!.award, 'master');
	assert.equal(back.state.visa.until, until + 1 + R.masterCourseDays + R.courseTailDays);
	assert.equal(back.state.cash, 5000 - VISA_ROUTES.find((x) => x.id === 'student')!.fee);
	assert.ok(canWork(back.state));
});

test('485：要毕业、35 岁以下、雅思 6.5；只能拿一次；批下来有效 2 个签证年', () => {
	assert.match(routeUnmet(make({ clock: at(10, 20) }), WA, 'graduate')!, new RegExp(`还差 ${BACHELOR.sessions} 次课`));
	assert.match(routeUnmet(graduate(), WA, 'graduate')!, /雅思要 6.5/);
	assert.match(routeUnmet(graduate({}, { ielts: 7, age0: 40 }), WA, 'graduate')!, /35 岁以下/);
	const g35 = (age: number) => graduate({}, { ielts: 6.5, age0: age - Math.floor(95 / Y) });
	assert.equal(routeUnmet(g35(35), WA, 'graduate'), undefined, '35 岁还行');
	assert.match(routeUnmet(g35(36), WA, 'graduate')!, /35 岁以下/);
	const g = graduate({}, { ielts: 6.5 });
	assert.match(routeUnmet({ ...g, visa: { ...g.visa, kind: 'graduate', until: 300, had: ['student', 'graduate', 'graduate2'] } }, WA, 'graduate2')!, /只能拿一次/);
	const r = applyVisa(graduate({}, { ielts: 6.5 }), WA, 'graduate');
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.visa.kind, 'graduate');
	assert.equal(r.state.visa.until, 95 + 2 * Y);
	assert.deepEqual(r.state.visa.had, ['student', 'graduate']);
	assert.equal(applyVisa({ ...r.state, cash: 10 }, WA, 'graduate2').ok, false, '钱不够');
	assert.match(applyVisa(graduate({}, { ielts: 6.5, had: ['student', 'graduate'] }), WA, 'graduate').msg, /只能拿一次/);
});

test('第二次 485：珀斯多 1 年，卡尔古利（第三类）多 2 年，从原到期日接着算；只能一次', () => {
	const g = applyVisa(graduate({}, { ielts: 6.5 }), WA, 'graduate').state;
	const perth = applyVisa({ ...g, loc: 'perth' }, WA, 'graduate2');
	const kal = applyVisa({ ...g, loc: 'kalgoorlie' }, WA, 'graduate2');
	assert.ok(perth.ok && kal.ok);
	assert.equal(perth.state.visa.until, g.visa.until + Y);
	assert.equal(kal.state.visa.until, g.visa.until + 2 * Y);
	assert.equal(perth.state.visa.kind, 'graduate2');
	assert.ok(!visaOptions(perth.state, WA).some((o) => o.route.id === 'graduate2'), '第二次 485 之后没有这条路线');
});

test('482 → 186：要在担保职业的对应等级、经验 1 年；担保下上班记天数，满 2 年转 PR', () => {
	const base = graduate({ loc: 'perth', clock: at(7, 95) }, { ielts: 6 });
	assert.match(routeUnmet(base, WA, 'sponsored')!, /先有一份工作/);
	const junior = { ...base, job: { career: 'barista', loc: 'perth', level: 0, shifts: 0, good: 0, lastDay: -1 } };
	assert.match(routeUnmet(junior, WA, 'sponsored')!, /不在担保职业/);
	assert.match(routeUnmet({ ...junior, job: { ...junior.job, level: 1 } }, WA, 'sponsored')!, /不在担保职业/, '咖啡师还不算，要店长');
	const manager = { ...junior, job: { ...junior.job, level: 2 } };
	assert.match(routeUnmet(manager, WA, 'sponsored')!, /经验要 1 年/);
	const r = applyVisa({ ...manager, visa: { ...manager.visa, exp: Y, occ: 'barista' }, visaExp: { barista: Y } }, WA, 'sponsored');
	assert.ok(r.ok, r.msg);
	assert.deepEqual(r.state.visa.sponsor, { career: 'barista', days: 0 });
	assert.equal(r.state.visa.until, 95 + 4 * Y);
	// 上一天班：经验和担保天数都 +1；同一天再结算不重复记
	const shift = applyAction(r.state, WA, { t: 'job', op: 'work' });
	assert.ok(shift.ok, shift.msg);
	assert.equal(shift.state.visa.exp, Y + 1);
	assert.equal(shift.state.visaExp.barista, Y + 1);
	assert.equal(shift.state.visa.sponsor!.days, 1);
	assert.equal(shift.state.visa.occ, 'barista');
	const after = applyAction(shift.state, WA, { t: 'activity', id: 'rest' });
	assert.equal(after.state.visa.exp, Y + 1);
	assert.match(routeUnmet(shift.state, WA, 'ens')!, /担保下工作满 2 年/);
	const ens = applyVisa({ ...shift.state, visa: { ...shift.state.visa, sponsor: { career: 'barista', days: 2 * Y } } }, WA, 'ens');
	assert.ok(ens.ok, ens.msg);
	assert.equal(ens.state.visa.kind, 'pr');
	assert.equal(ens.state.visa.until, -1);
	assert.equal(visaOptions(ens.state, WA).length, 0, 'PR 之后没有路线');
	assert.ok(canWork({ ...ens.state, clock: at(10, 9999) }), 'PR 不会过期');
});

test('第二十四轮：持 482 换职业可重新担保，同职业不得重复交费', () => {
	const job = { career: 'barista', loc: 'perth', level: 2, shifts: 40, good: 20, lastDay: -1 };
	const sponsored = graduate({ job }, { kind: 'sponsored', until: 999, ielts: 6, exp: 2 * Y, occ: 'barista', sponsor: { career: 'barista', days: Y } });
	assert.match(routeUnmet(sponsored, WA, 'sponsored')!, /已经在这份职业的担保下/);
	const switched = { ...sponsored, job: { ...job, career: 'carer', level: 1 }, visaExp: { barista: Y, carer: Y } };
	assert.equal(routeUnmet(switched, WA, 'sponsored'), undefined);
	const r = applyVisa(switched, WA, 'sponsored');
	assert.ok(r.ok, r.msg);
	assert.deepEqual(r.state.visa.sponsor, { career: 'carer', days: 0 });
	assert.equal(r.state.cash, switched.cash - 750);
});

test('学徒的班不算清单职业经验', () => {
	const s = make({ loc: 'perth', clock: at(7, 3), job: { career: 'barista', loc: 'perth', level: 0, shifts: 0, good: 0, lastDay: -1 } });
	const r = applyAction(s, WA, { t: 'job', op: 'work' });
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.visa.exp, 0);
	const after = { ...s, workDay: 3, job: { ...s.job!, level: 2 } };
	const v = structuredClone(after);
	settleVisa(s, v);
	assert.equal(v.visa.exp, 1, '直接调用：换日上过班、等级够就记');
});

test('上班途中晕倒：不记签证经验和担保天数，当天也不能再上班', () => {
	const faint = (visa: Partial<VisaState> = {}) =>
		make({ loc: 'perth', clock: at(7, 3), health: 3, needs: { hunger: 0, energy: 90, hygiene: 90, fun: 90, social: 90 }, job: { career: 'barista', loc: 'perth', level: 2, shifts: 0, good: 0, lastDay: -1 } }, visa);
	const r = applyAction(faint(), WA, { t: 'job', op: 'work' });
	// 前置：这组数值确实会在上班途中晕倒，班没算（否则下面的断言是空转）
	assert.ok(r.ok, r.msg);
	assert.equal(r.collapsed, true);
	assert.equal(r.state.job!.shifts, 0);
	assert.equal(r.state.visa.exp, 0, '晕倒的班不记经验');
	assert.deepEqual(r.state.visaExp, {});
	assert.equal(r.state.visa.occ, null);
	// 不是靠挪 workDay/lastDay 赋值修的：晕倒当天仍然算上过班，不能再上一次
	assert.equal(r.state.job!.lastDay, 3);
	assert.equal(r.state.workDay, 3);
	assert.equal(r.state.shiftDay, -1, '没上完的班不写 shiftDay（v112：新手指南和漏斗看它）');
	// 之后也不补记：下一个普通动作 workDay 没再涨
	const next = applyAction(r.state, WA, { t: 'activity', id: 'rest' });
	assert.ok(next.ok && !next.collapsed, next.msg);
	assert.equal(next.state.visa.exp, 0, '晕倒那天之后不补记');
	// 担保签证：担保天数同样不记
	const sp = applyAction(faint({ kind: 'sponsored', sponsor: { career: 'barista', days: 0 } }), WA, { t: 'job', op: 'work' });
	assert.ok(sp.ok && sp.collapsed, sp.msg);
	assert.equal(sp.state.visa.sponsor!.days, 0, '晕倒的班不记担保天数');
	assert.equal(sp.state.visa.exp, 0);
	// 对照：同一份存档吃饱了、健康正常，上完班就记（证明上面的 0 来自晕倒，不是别的条件没满足）
	const okRun = applyAction({ ...faint({ kind: 'sponsored', sponsor: { career: 'barista', days: 0 } }), health: 90, needs: { hunger: 90, energy: 90, hygiene: 90, fun: 90, social: 90 } }, WA, { t: 'job', op: 'work' });
	assert.ok(okRun.ok && !okRun.collapsed, okRun.msg);
	assert.equal(okRun.state.visa.exp, 1);
	assert.equal(okRun.state.visa.sponsor!.days, 1);
});

test('settleVisa 的 worked 参数：false 不记经验和担保天数，默认照记；毕业和过期不受影响', () => {
	const s = make({ loc: 'perth', clock: at(7, 3), job: { career: 'barista', loc: 'perth', level: 2, shifts: 0, good: 0, lastDay: -1 } }, { kind: 'sponsored', sponsor: { career: 'barista', days: 0 } });
	const after = { ...s, workDay: 3 };
	const off = structuredClone(after);
	settleVisa(s, off, false);
	assert.equal(off.visa.exp, 0);
	assert.deepEqual(off.visaExp, {});
	assert.equal(off.visa.sponsor!.days, 0);
	const on = structuredClone(after);
	settleVisa(s, on);
	assert.equal(on.visa.exp, 1, '不传第三个参数仍然记');
	assert.equal(on.visaExp.barista, 1);
	assert.equal(on.visa.sponsor!.days, 1);
	// worked 为 false 只挡经验：课程到期照常毕业、签证过了到期日照常改状态
	const stu = make({ clock: at(7, 3), study: studied(BACHELOR.sessions) }, { kind: 'student', course: { end: 3, award: 'bachelor' }, degree: 'none', until: 2 });
	const g = structuredClone(stu);
	const note = settleVisa(stu, g, false);
	assert.equal(g.visa.degree, 'bachelor');
	assert.equal(g.visa.course, null);
	assert.ok(g.certs.includes('bachelor'));
	assert.equal(g.visa.kind, 'expired');
	assert.match(note, /毕业/);
	assert.match(note, /过期/);
});

test('打分类：要技术移民清单职业的经验、45 岁以下、雅思 6、分数够；491 担保清单职业也行', () => {
	// v111 起 189 / 190 分开：游戏职业都不在 189 的 MLTSSL 上；咖啡、IT 在 STSOL，能走 190 / 491（visa.md §3.5 2026-12-01）
	const g = graduate({}, { ielts: 6, exp: Y, occ: 'barista' });
	assert.match(routeUnmet(g, WA, 'skilled')!, /189 的长期技术清单/);
	assert.equal(routeUnmet(g, WA, 'state'), undefined, '咖啡馆经理能走 190');
	assert.equal(routeUnmet(g, WA, 'regional'), undefined, '咖啡馆经理能走 491');
	for (const career of ['bartender', 'lifeguard', 'trucker', 'carer']) {
		const blocked = graduate({ job: { career, loc: 'perth', level: 2, shifts: 0, good: 0, lastDay: -1 }, visaExp: { [career]: Y } }, { ielts: 6, exp: Y, occ: career });
		assert.match(routeUnmet(blocked, WA, 'state')!, /州担保（190）清单/);
		assert.match(routeUnmet(blocked, WA, 'regional')!, /州担保偏远地区清单/);
		assert.equal(routeUnmet(blocked, WA, 'sponsored'), undefined, `${career} 仍可走 482`);
	}
	// v110 按 WA 完整清单收紧（visa.md §3.5 2026-11-30）：导游、矿工两州都不在列，只走 482；农场、建筑只给 491
	for (const career of ['guide', 'miner', 'farmhand', 'builder']) {
		const s2 = graduate({ job: { career, loc: 'perth', level: 2, shifts: 0, good: 0, lastDay: -1 }, visaExp: { [career]: Y } }, { ielts: 6, exp: Y, occ: career });
		assert.match(routeUnmet(s2, WA, 'skilled')!, /189 的长期技术清单/, `${career} 不走 189`);
		assert.match(routeUnmet(s2, WA, 'state')!, /州担保（190）清单/, `${career} 不走 190`);
		const only482 = career === 'guide' || career === 'miner';
		if (only482) assert.match(routeUnmet(s2, WA, 'regional')!, /州担保偏远地区清单/, `${career} 不走 491`);
		else assert.equal(routeUnmet(s2, WA, 'regional'), undefined, `${career} 仍可走 491`);
		assert.equal(routeUnmet(s2, WA, 'sponsored'), undefined, `${career} 仍可走 482`);
	}
	assert.ok(OCCUPATIONS.every((o) => !o.skilled), '游戏职业都不在 MLTSSL 上');
	const m = graduate({}, { ielts: 6, exp: Y, occ: 'it-support' });
	assert.match(routeUnmet(m, WA, 'skilled')!, /189 的长期技术清单/, 'IT 在 STSOL，不走 189');
	assert.match(routeUnmet(graduate({}, { ielts: 6, exp: Y - 1, occ: 'it-support' }), WA, 'state')!, /经验要 1 年/);
	assert.equal(visaPoints(m).total, 65, '60 + 一年经验 5 分');
	assert.equal(visaPoints(m, 'state').total, 70, '州提名 +5');
	assert.match(routeUnmet(graduate({}, { ielts: 5.5, exp: Y, occ: 'it-support' }), WA, 'state')!, /雅思要 6/);
	assert.match(routeUnmet(graduate({}, { ielts: 8, exp: Y, occ: 'it-support', age0: 50 }), WA, 'state')!, /45 岁以下/);
	const a45 = (age: number) => graduate({}, { ielts: 8, exp: Y, occ: 'it-support', age0: age - Math.floor(95 / Y) });
	assert.match(routeUnmet(a45(45), WA, 'state')!, /45 岁以下/);
	assert.equal(routeUnmet(a45(44), WA, 'state'), undefined);
	// 60 分：40 岁 15 + 经验 3 年 10 + 学历 15 + 两项学习 10 + 单身 10；州提名 +5 刚好及格
	const sixty = graduate({}, { ielts: 6, exp: 3 * Y, occ: 'it-support', age0: 40 - Math.floor(95 / Y) });
	assert.equal(visaPoints(sixty).total, 60);
	assert.equal(routeUnmet(sixty, WA, 'state'), undefined, '州提名 +5 刚好及格');
	const pr = applyVisa(m, WA, 'state');
	assert.ok(pr.ok && pr.state.visa.kind === 'pr', pr.msg);
	assert.equal(pr.state.respect, m.respect + 10);
	const fast = applyVisa(g, WA, 'state');
	assert.ok(fast.ok && fast.state.visa.kind === 'pr', '咖啡馆经理走 190 直接拿永居');
});

test('第二十四轮：签证经验按职业分开，上一班 IT 不能把咖啡经验变成 IT 经验', () => {
	const s = graduate({
		job: { career: 'it-support', loc: 'perth', level: 0, shifts: 1, good: 0, lastDay: 95 },
		visaExp: { barista: Y, 'it-support': 1 },
	}, { ielts: 6, exp: Y + 1, occ: 'it-support' });
	assert.equal(visaExperienceDays(s, 'barista'), Y);
	assert.equal(visaExperienceDays(s, 'it-support'), 1);
	assert.equal(visaPoints(s, undefined, visaExperienceDays(s, 'it-support')).lines.find((l) => l.label.includes('本行经验'))!.pts, 0);
	assert.match(visaCardHtml(s, WA), /技术移民打分：65 分/, '签证卡按最好的一行清单经验（咖啡 1 年）算，不把两行加在一起');
	assert.equal(routeUnmet(s, WA, 'state'), undefined, '咖啡经验可用来申请 190（v111 起咖啡在 190 清单）');
	assert.equal(routeUnmet(s, WA, 'regional'), undefined, '旧咖啡经验仍可用来申请 491');
	assert.match(routeUnmet(s, WA, 'sponsored')!, /经验要 1 年/, '482 也只认当前 IT 经验');
});

test('491 → 191：住满 3 年、期间一半日子在做清单职业的工作才能转永居', () => {
	const g = graduate({ loc: 'kalgoorlie' }, { ielts: 6, exp: Y, occ: 'builder' });
	const r = applyVisa(g, WA, 'regional');
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.visa.until, 95 + 5 * Y);
	assert.equal(r.state.visa.expAt, Y);
	const later = (days: number, worked: number) => ({ ...r.state, clock: at(10, 95 + days), visa: { ...r.state.visa, exp: Y + worked } });
	assert.match(routeUnmet(later(3 * Y - 1, 3 * Y), WA, 'regionalPr')!, /要满 3 年/);
	assert.match(routeUnmet(later(3 * Y, 3 * Y * R.regionalPr.workShare - 1), WA, 'regionalPr')!, /做清单职业上班的日子要有 \d+ 天/);
	assert.match(VISA_ROUTES.find((x) => x.id === 'regionalPr')!.desc, /清单职业/);
	assert.match(VISA_KINDS.find((x) => x.id === 'regional')!.desc, /清单职业/);
	assert.equal(routeUnmet(later(3 * Y, 3 * Y * R.regionalPr.workShare), WA, 'regionalPr'), undefined);
});

test('雅思：只在城市考；先交钱、花时间；有几率涨半分、不会掉分；同一种子结果固定', () => {
	assert.equal(ieltsAt(make({ loc: 'kalgoorlie' }), WA), null);
	const s = make({ loc: 'perth', clock: at(10, 2) });
	const o = ieltsAt(s, WA)!;
	assert.ok(o && !o.blocked && o.chance > 0 && o.chance <= R.ielts.max);
	assert.match(ieltsAt({ ...s, cash: 10 }, WA)!.blocked!, /需要/);
	let x = s;
	let ups = 0;
	for (let i = 0; i < 40 && x.visa.ielts < 9; i++) {
		const r = takeIelts({ ...x, needs: s.needs, cash: 20000, clock: at(10, 2 + i) }, WA);
		assert.ok(r.ok, r.msg);
		assert.ok(r.state.visa.ielts >= x.visa.ielts && r.state.visa.ielts - x.visa.ielts <= 0.5);
		assert.ok(r.state.cash <= 20000 - R.ielts.fee, '交了报名费（跨周结算可能另扣车险）');
		if (r.state.visa.ielts > x.visa.ielts) ups++;
		x = r.state;
	}
	assert.ok(ups > 0 && x.visa.ielts <= 9);
	let tries = 0;
	let fails = 0;
	for (let i = 0; i < 60; i++) {
		const r = takeIelts({ ...s, seed: 1000 + i, visa: { ...s.visa, ielts: 6 } }, WA);
		tries++;
		if (r.state.visa.ielts === 6) fails++;
	}
	assert.ok(fails > tries * 0.2 && fails < tries * 0.9, `不是每次都涨（${fails}/${tries} 次没涨）`);
	assert.match(ieltsAt({ ...x, visa: { ...x.visa, ielts: 9 } }, WA)!.blocked!, /满分/);
	assert.deepEqual(takeIelts(s, WA).state.visa, takeIelts(s, WA).state.visa);
	assert.equal(s.visa.ielts, R.startIelts, '不改入参');
});

test('动作协议：visa 两种动作；路线不认识、字段不对一律拒绝；非留学生出身申请不了', () => {
	assert.deepEqual(parseAction({ t: 'visa', op: 'ielts' }), { t: 'visa', op: 'ielts' });
	assert.deepEqual(parseAction({ t: 'visa', op: 'apply', route: 'graduate' }), { t: 'visa', op: 'apply', route: 'graduate' });
	for (const bad of [{ t: 'visa' }, { t: 'visa', op: 'apply' }, { t: 'visa', op: 'apply', route: 'pr' }, { t: 'visa', op: 'apply', route: '__proto__' }, { t: 'visa', op: 'grant' }]) assert.equal(parseAction(bad), null, JSON.stringify(bad));
	const other = createCharacter({ id: 'visa-other', name: 'x', avatar: '🧑', origin: 'fifo', region: 'wa', spawn: WA.spawn, seed: 1 });
	assert.equal(applyAction(other, WA, { t: 'visa', op: 'apply', route: 'graduate' }).ok, false);
	assert.equal(applyAction({ ...other, loc: 'perth' }, WA, { t: 'visa', op: 'ielts' }).ok, false);
	const r = applyAction(graduate({ pending: { eventId: 'quokka-selfie' } }, { ielts: 7 }), WA, { t: 'visa', op: 'apply', route: 'graduate' });
	assert.equal(r.ok, false, '有待处理事件不能申请');
});

test('签证卡片：数据文字都经过 esc；有出处和免责声明；按钮和路线对应', () => {
	const marks: string[] = [];
	const esc = (x: unknown) => { marks.push(String(x)); return `⟦${String(x)}⟧`; };
	const s = graduate({ loc: 'perth', clock: at(10, 95) }, { ielts: 6 });
	const html = visaCardHtml(s, WA, esc);
	for (const o of visaOptions(s, WA)) {
		if (o.route.id === 'skilled') continue; // v112：没有职业能走 189 时不占按钮行，下面单独查
		assert.ok(html.includes(`⟦${o.route.name}⟧`), o.route.id);
		assert.ok(html.includes(`data-visa="⟦${o.route.id}⟧"`), o.route.id);
	}
	// v112：189 改成末尾一句说明，没有按钮、价格和分数；以后有职业上了 189 清单，这里会报错提醒恢复成普通行
	assert.ok(OCCUPATIONS.every((o) => !o.skilled), '有职业能走 189 了：签证卡会恢复成普通行，改这段断言');
	const o189 = visaOptions(s, WA).find((o) => o.route.id === 'skilled')!;
	assert.ok(o189 && o189.blocked, '学生 / 毕业生的路线里仍有 189，只是界面不画按钮');
	assert.ok(!html.includes('data-visa="⟦skilled⟧"'), '189 没有按钮');
	const note = `⟦${o189.route.name}（${o189.route.sub}）：${o189.blocked}⟧`;
	assert.ok(html.includes(note), '189 的说明过 esc');
	assert.match(note, /189 的长期技术清单/);
	assert.ok(html.indexOf(note) > html.lastIndexOf('data-visa'), '说明排在所有路线和雅思之后');
	assert.ok(html.indexOf(note) < html.indexOf('⟦Home Affairs⟧'), '说明排在免责声明之前');
	assert.ok(html.includes('⟦Home Affairs⟧'));
	assert.ok(marks.some((m) => m.includes('以官方为准、游戏简化')));
	assert.ok(html.includes('data-visa-ielts'));
	const plain = visaCardHtml(s, WA);
	assert.doesNotMatch(plain.replace(/<\/?[a-z][^>]*>/g, ''), /[<>]/, '默认 esc 之后正文里没有裸尖括号');
});

// ---------- 合并 main 后复核补的 ----------
test('职业对应（合并 main 后）：每个职业要么算签证经验，要么明确列为不算；main 的持证职业都算', () => {
	// 不算签证经验的职业（游戏里没有对应的清单职业）：新加职业时要在 OCCUPATIONS 或这里二选一
	const NOT_LISTED = new Set<string>([]);
	for (const c of CAREERS) assert.ok(OCCUPATIONS.some((o) => o.career === c.id) || NOT_LISTED.has(c.id), `职业 ${c.id} 没有决定算不算签证经验`);
	for (const id of ['builder', 'carer', 'it-support']) assert.ok(OCCUPATIONS.some((o) => o.career === id), id);
	// 持证职业上班也攒经验
	const before = graduate({ job: { career: 'it-support', level: 0, loc: 'perth', shifts: 0, lastDay: -1 } as never, workDay: 0 } as never);
	const after = structuredClone(before);
	after.workDay = 1;
	settleVisa(before, after);
	assert.equal(after.visa.exp, 1);
	assert.equal(after.visa.occ, 'it-support');
});

test('学生签证工时（合并 main 后，visa.md §3.7）：只有持学生签证时才限；485、永居之后不限；老存档没有签证记录按出身', () => {
	const enrolled = (visa: Partial<VisaState>, over: Partial<PlayerState> = {}) => make({ clock: at(10, 20), study: { bachelor: { n: 3, day: 19 } } as never, ...over }, visa);
	assert.equal(visaCapped(enrolled({ kind: 'student', until: 200 })), true, '学生签证在读：限');
	assert.equal(visaCapped(enrolled({ kind: 'graduate', until: 200 })), false, '485：不限');
	assert.equal(visaCapped(enrolled({ kind: 'pr', until: -1 })), false, '永居：不限');
	const old = enrolled({});
	delete (old as { visa?: unknown }).visa;
	assert.equal(visaCapped(old), true, '老存档没有签证记录：按出身（留学生）');
});

test('签证过期（合并 main 后）：上班、雇佣零工、真实地点打上班卡在界面上就置灰；已经打了的卡照样能打下班卡', () => {
	const s = make({ clock: at(10, 80), job: { career: 'barista', level: 0, loc: WA.spawn, shifts: 0, lastDay: -1 } as never, loc: WA.spawn }, { kind: 'student', until: 70 });
	assert.equal(canWork(s), false);
	assert.match(shiftBlocked(s) ?? '', /签证已过期/, '上班按钮置灰');
	assert.match(visaBlocked(s, 60) ?? '', /签证已过期/, '雇佣零工置灰');
	assert.match(visaWorkBlocked(s, { t: 'venue', op: 'work', venue: 'v1' }) ?? '', /签证已过期/, '没打卡：不能打上班卡');
	const clocked = { ...s, clockIn: { venue: 'v1', at: 1, career: 'barista' } as never };
	assert.equal(visaWorkBlocked(clocked, { t: 'venue', op: 'work', venue: 'v1' }), undefined, '已经打了上班卡：能打下班卡');
	assert.match(visaWorkBlocked(clocked, { t: 'venue', op: 'work', venue: 'v2' }) ?? '', /签证已过期/, '别的地点不行');
});

test('学历两边同步（合并 main 后）：签证课程毕业记进 certs；main 学历课程考到的学位也算进打分和申请资格', () => {
	const s = make({ clock: at(10, 95), study: studied(BACHELOR.sessions) }, { course: { end: 90, award: 'bachelor' }, degree: 'none' });
	const after = structuredClone(s);
	settleVisa(s, after);
	assert.equal(after.visa.degree, 'bachelor');
	assert.ok(after.certs.includes('bachelor'), '记进 certs，系统管理员这类职业要求看它');
	const viaProgram = make({ clock: at(10, 95), certs: ['bachelor'] }, { course: null, degree: 'none' });
	assert.equal(degreeOf(viaProgram), 'bachelor');
	assert.ok(visaPoints(viaProgram).lines.some((x) => /学历：本科/.test(x.label) && x.pts > 0), '打分算本科');
	assert.equal(routeUnmet(viaProgram, WA, 'graduate')?.includes('要先毕业') ?? false, false, '毕业生签证不再说要先毕业');
});

test('老存档补签证（合并 main 后）：在第几百天补，年龄也是 22 岁，不会一读档就超龄', () => {
	for (const day of [0, 300, 3000]) {
		const v = newVisa('student', day);
		const s = make({ clock: at(10, day) }, v);
		assert.equal(visaAge(s), R.startAge, `第 ${day} 天补的签证`);
	}
});

test('签证过期（合并 main 后）：真实地点直接调也打不了上班卡；平衡工具认得签证系统', () => {
	const cafe = { id: 't-visa-cafe', loc: WA.spawn, name: 't-visa-cafe', lat: -31.95, lon: 115.86, type: 'cafe', source: 'seed' } as const;
	const region = { ...WA, venues: [cafe] };
	const s = make({ clock: at(10, 80), job: { career: 'barista', level: 0, loc: WA.spawn, shifts: 0, lastDay: -1 } as never, loc: WA.spawn }, { kind: 'student', until: 70 });
	const r = venueAction(s, region as never, { op: 'work', venue: cafe.id, lat: cafe.lat, lon: cafe.lon, acc: 10 }, Date.UTC(2026, 10, 14, 1, 0));
	assert.equal(r.ok, false);
	assert.match(r.msg, /签证已过期/);
	assert.equal(systemOf({ t: 'visa', op: 'ielts' }), 'visa');
	assert.ok(SYSTEM_IDS.includes('visa'));
});

test('路线起点（v114 补）：现在的签证不在这条路线的起点里，一律「不能申请这一类」', () => {
	let checked = 0;
	const seen = new Set<string>();
	for (const k of VISA_KINDS) {
		// 条件给足（学历、雅思、经验、担保天数）：被拒只能是因为起点不对
		const s = make({ clock: at(10, 95) }, { kind: k.id, until: k.id === 'expired' ? 0 : k.id === 'pr' || k.id === 'none' ? -1 : 9999, degree: 'bachelor', course: null, ielts: 8, exp: 5 * Y, occ: 'it-support', sponsor: { career: 'barista', days: 3 * Y } });
		const now = visaKindNow(s);
		for (const r of VISA_ROUTES) {
			if (r.from.includes(now)) continue;
			assert.match(routeUnmet(s, WA, r.id) ?? '', /不能申请这一类/, `${now} → ${r.id}`);
			assert.equal(applyVisa(s, WA, r.id).ok, false, `${now} → ${r.id} 申请不了`);
			seen.add(`${now}>${r.id}`);
			checked++;
		}
	}
	assert.ok(checked >= 20, `只查到 ${checked} 组`);
	for (const must of ['regional>state', 'regional>skilled', 'pr>regionalPr', 'student>ens', 'student>regionalPr']) assert.ok(seen.has(must), `没覆盖 ${must}`);
});

test('及格线和 186 年龄上限（v114 补）：打分 60 被拒、65 通过；186 在 44 岁通过、45 岁被拒', () => {
	const pts = (exp: number) => graduate({}, { ielts: 6, exp, occ: 'it-support', age0: 40 - Math.floor(95 / Y) });
	assert.equal(visaPoints(pts(Y), 'state').total, 60);
	assert.match(routeUnmet(pts(Y), WA, 'state')!, new RegExp(`打分 60，要 ${R.points.pass} 分`));
	assert.equal(visaPoints(pts(3 * Y), 'state').total, 65);
	assert.equal(routeUnmet(pts(3 * Y), WA, 'state'), undefined, '刚好及格');
	const ens = (age: number) => make({ clock: at(10, 95), job: { loc: 'perth', career: 'barista', level: 1 } as never }, { kind: 'sponsored', until: 9999, ielts: 8, sponsor: { career: 'barista', days: R.ens.sponsorYears * Y }, age0: age - Math.floor(95 / Y) });
	assert.equal(visaKindNow(ens(44)), 'sponsored');
	assert.equal(visaAge(ens(44)), 44);
	assert.equal(routeUnmet(ens(44), WA, 'ens'), undefined, '44 岁还行');
	assert.match(routeUnmet(ens(45), WA, 'ens')!, new RegExp(`${R.ens.maxAge} 岁以下`));
});

// ---------- v120：转签证前提醒在读课程会作废 ----------

test('转签提醒（v120；第二十六轮 U2 改成还差几次课）：在读时能申请的路线写明课程作废和还差几次课；点不了的行、续读硕士、已毕业都不提醒', () => {
	// 在读本科、IT 公司上班满 1 年清单经验、雅思够：雇主担保能申请，毕业生签证还不能
	const end = 95;
	const s = make({ loc: 'perth', clock: at(10, 90), job: { loc: 'perth', career: 'it-support', level: 1 } as never, visaExp: { 'it-support': 60 }, study: studied(BACHELOR.sessions - 5) }, { ielts: 6, exp: 60, occ: 'it-support', course: { end, award: 'bachelor' } });
	const offers = visaOptions(s, WA);
	const open = offers.filter((o) => !o.blocked);
	// 第二十六轮 U2：签证 15 天后到期、课没上完，延期续签也能申请（它保留课程，不提醒）
	assert.deepEqual(open.map((o) => o.route.id), ['studentExt', 'sponsored'], '前提：这个状态下只有延期和雇主担保能申请');
	const note = courseLossNote(s, 'sponsored')!;
	assert.equal(note, '现在申请会退学：在读的本科作废，拿不到学历（还差 5 次课）');
	const marks: string[] = [];
	const html = visaCardHtml(s, WA, (x) => { marks.push(String(x)); return escHtmlForTest(x); });
	assert.ok(marks.includes(note), '提醒文字过 esc');
	assert.equal(html.split('现在申请会退学').length - 1, open.filter((o) => o.route.id !== 'studentExt').length, '只有能申请、会丢课程的行有提醒，点不了的行和延期没有');
	// v135：「下一步」框里也有一个雇主担保的按钮（只点一句「会中断在读的课程」），整句提醒在「全部路线」那一行，用最后一个按钮定位；行里多了条件清单，窗口放宽到 1500 字
	const row = html.slice(html.lastIndexOf('data-visa="sponsored"') - 1500, html.lastIndexOf('data-visa="sponsored"'));
	assert.match(row, /<small><span class="warn-text">⚠️ 现在申请会退学/, '红字在雇主担保那一行；类名放在 small 里面的 span 上，直接放在 small 上会被 .row .body small 的灰色盖掉');

	// 提醒说的是真的：申请之后课程没了，到了原定毕业日也没有学历
	const r = applyAction(s, WA, { t: 'visa', op: 'apply', route: 'sponsored' });
	assert.equal(r.ok, true);
	assert.equal(r.state.visa.course, null);
	assert.equal(r.state.visa.degree, 'none');
	assert.ok(!r.state.certs.includes('bachelor'));

	// 第二十六轮 U2：到了结课日课没上满，照样在读、照样提醒（不再「到日子就毕业」）
	assert.match(courseLossNote({ ...s, clock: at(10, end + 3) }, 'sponsored')!, /还差 5 次课/);
	assert.match(courseLossNote({ ...s, study: studied(BACHELOR.sessions - 1) }, 'sponsored')!, /还差 1 次课/);
	// 本科已经另外读出来的人，签证课程清掉不少什么：不吓人
	assert.equal(courseLossNote({ ...s, certs: [...s.certs, 'bachelor'] }, 'sponsored'), undefined);
	assert.match(courseLossNote({ ...s, certs: [...s.certs, 'bachelor'], visa: { ...s.visa, course: { end, award: 'master' } } }, 'sponsored')!, /在读的硕士作废/, '硕士在读不受本科证书影响');
	assert.match(courseLossNote({ ...s, visa: { ...s.visa, course: { end, award: 'master' } } }, 'sponsored')!, /在读的硕士作废/);
	assert.equal(courseLossNote(s, 'studentExt'), undefined, '延期保留课程，不提醒');
	const done = graduate({ loc: 'perth' }, { ielts: 7 });
	assert.equal(courseLossNote(done, 'graduate'), undefined);
	assert.doesNotMatch(visaCardHtml(done, WA), /现在申请会退学/, '已毕业的人看不到提醒');
});

// ---------- v135：签证卡重排（状态 → 路线进度 → 下一步 → 全部路线）----------

/** 一批覆盖各种签证和条件的状态（确定性，不用 Math.random） */
function visaStates(): PlayerState[] {
	let seed = 7;
	// 取高位：线性同余的低位周期很短（只取 % n 时 rnd(6) 只出偶数，一半状态永远造不出来）
	const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
	const kinds: VisaState['kind'][] = ['student', 'graduate', 'graduate2', 'sponsored', 'regional', 'expired'];
	const jobs = [undefined, { loc: 'perth', career: 'it-support', level: 0 }, { loc: 'perth', career: 'barista', level: 1 }, { loc: 'perth', career: 'barista', level: 2 }];
	const out: PlayerState[] = [];
	for (let i = 0; i < 1500; i++) {
		const day = 20 + rnd(600);
		const kind = kinds[rnd(kinds.length)];
		const job = jobs[rnd(jobs.length)];
		const exp = [0, 30, 59, 60, 120, 200][rnd(6)];
		const career = job?.career ?? (rnd(2) ? 'it-support' : 'barista');
		const inCourse = (kind === 'student' || kind === 'expired') && rnd(2) === 0;
		const progress = rnd(6); // 签证课程进度档（第二十六轮 U2）
		// 在读本科（还没学历）或本科毕业后续读硕士：两种都要有，「已经毕业」那项才分得出「有学历但课没上完」
		const award = inCourse && rnd(2) ? 'master' as const : 'bachelor' as const;
		const sessions = award === 'master' ? MASTER.sessions : BACHELOR.sessions;
		const n = [0, Math.floor(sessions / 3), Math.floor(sessions / 2), sessions - 1, sessions, sessions + 1][progress];
		out.push(make({
			loc: ['perth', 'kalgoorlie', 'broome'][rnd(3)], clock: at(10, day), cash: [0, 500, 20000][rnd(3)],
			job: job as never, visaExp: exp ? { [career]: exp } : {}, study: inCourse ? studied(n, award) : {},
		}, {
			kind, since: Math.max(0, day - rnd(250)), until: kind === 'expired' ? day - 1 : day + rnd(200),
			age0: 22 - rnd(30) + Math.floor(-day / Y) * 0, ielts: [0, 5, 5.5, 6, 6.5, 7][rnd(6)],
			degree: inCourse ? (award === 'master' ? 'bachelor' : 'none') : (['none', 'bachelor', 'master'] as const)[rnd(3)],
			course: inCourse ? { end: day - 20 + rnd(60), award } : null,
			exp, expAt: rnd(2) ? 0 : Math.min(exp, rnd(60)), occ: career,
			sponsor: kind === 'sponsored' ? { career: rnd(2) ? 'barista' : 'it-support', days: [0, 60, 119, 120, 200][rnd(5)] } : null,
			had: rnd(2) ? ['student', 'graduate'] : ['student'],
		}));
	}
	// 第二十六轮 U8 复核：背包客的打工度假签证（持有 / 过期 / 换了 482）。另用一个种子，上面 1500 个状态不变
	let seed2 = 26;
	const rnd2 = (n: number) => { seed2 = (seed2 * 1103515245 + 12345) % 2147483648; return Math.floor((seed2 / 2147483648) * n); };
	for (let i = 0; i < 400; i++) {
		const day = 20 + rnd2(300);
		const kind = (['whm', 'whm', 'expired', 'sponsored'] as const)[rnd2(4)];
		const until = kind === 'expired' ? -1 : day + rnd2(60);
		const year = [0, 1, 1, 2, 2, 3][rnd2(6)];
		const end = kind === 'sponsored' || rnd2(5) === 0 ? -1 : kind === 'whm' ? until : day - 1 - rnd2(30);
		const base = make({ origin: 'backpacker', loc: ['perth', 'margaret-river', 'broome'][rnd2(3)], clock: at(10, day), cash: [0, 500, 20000][rnd2(3)] });
		// 年龄压在 30 岁边界附近：visaAge = age0 + floor(day / Y)
		const age0 = 29 + rnd2(3) - Math.floor(day / Y);
		const barista = i % 3 === 0;
		// 学历按 i 轮换（不多耗 rnd2，上面的状态不变）：studentWhm 的「已有硕士」两边都要有
		out.push({
			...base,
			visa: { ...base.visa, kind, until, since: Math.max(0, day - 30), age0, ielts: [4.5, 5, 6][rnd2(3)], degree: (['none', 'none', 'bachelor', 'master'] as const)[i % 4], course: null, exp: barista ? Y : 0, occ: barista ? 'barista' : null, sponsor: kind === 'sponsored' ? { career: 'barista', days: 0 } : null, had: ['whm'] },
			whm: { year, days: year ? [0, 14, 15, 29, 30, 31][rnd2(6)] : 0, last: -1, end: year ? end : -1 },
			// 一部分有一份够级别的担保职业（咖啡师 2 级、1 年经验）：过期宽限内的 482 才有能批的一边
			...(barista ? { job: { career: 'barista', loc: 'perth', level: 2, shifts: 0, good: 0, lastDay: -1 }, visaExp: { barista: Y } } : {}),
		});
	}
	return out;
}

test('条件清单（v135）：和 routeUnmet 一一对应——全部打勾 ⇔ 没有不满足的原因（1500 个状态 × 全部路线）', () => {
	let open = 0, closed = 0;
	const whm = [0, 0];
	const lapse: Record<string, [number, number]> = { studentWhm: [0, 0], sponsored: [0, 0], regional: [0, 0] }; // 审查 2aca01ae：新分支两边都要覆盖到
	for (const s of visaStates()) {
		const now = visaKindNow(s);
		for (const r of VISA_ROUTES) {
			if (!r.from.includes(now)) continue; // 「现在的签证能不能申请这一类」不在清单里：列表本来只列能申请的类别
			const items = routeChecklist(s, WA, r.id);
			assert.ok(items.length > 0, r.id);
			const unmet = routeUnmet(s, WA, r.id);
			assert.equal(items.every((c) => c.ok), unmet === undefined, `${r.id}：清单 ${JSON.stringify(items.filter((c) => !c.ok).map((c) => c.label))}，routeUnmet「${unmet}」`);
			if (unmet === undefined) open++; else closed++;
			if (r.id === 'whm') whm[unmet === undefined ? 0 : 1]++;
			if (r.id === 'studentWhm' || (now === 'expired' && (r.id === 'sponsored' || r.id === 'regional'))) lapse[r.id][unmet === undefined ? 0 : 1]++;
		}
	}
	for (const [id, [yes, no]] of Object.entries(lapse)) assert.ok(no > 10 && (id === 'regional' || yes > 10), `${id} 出路两边都要覆盖到（能 ${yes}，不能 ${no}）`);
	assert.ok(open > 20 && closed > 100, `两边都要覆盖到（能申请 ${open}，不能 ${closed}）`);
	assert.ok(whm[0] > 10 && whm[1] > 50, `打工度假续签两边都要覆盖到（能 ${whm[0]}，不能 ${whm[1]}）`);
});

test('批下来的预览（v135）：和真的申请之后一样——签证种类、到期日', () => {
	let n = 0;
	for (const s of visaStates()) {
		for (const o of visaOptions(s, WA)) {
			if (o.blocked || s.pending) continue;
			const p = visaGrantPreview(s, WA, o.route.id)!;
			const r = applyAction(s, WA, { t: 'visa', op: 'apply', route: o.route.id });
			assert.equal(r.ok, true, o.route.id);
			assert.equal(r.state.visa.kind, p.to, o.route.id);
			if (p.to !== 'pr') assert.equal(r.state.visa.until, p.until, o.route.id);
			n++;
		}
	}
	assert.ok(n > 20, `覆盖到 ${n} 次申请`);
	assert.equal(visaGrantPreview(make(), WA, 'nope'), undefined);
});

test('签证卡（v135）：状态颜色、路线进度、下一步', () => {
	// 刚毕业、雅思够：毕业生签证是下一步，有主按钮；路线进度停在学生签
	const g = graduate({ loc: 'perth' }, { ielts: 7, until: 200 });
	const steps = visaPathSteps(g);
	assert.deepEqual(steps.map((p) => p.state), ['now', 'todo', 'todo', 'todo']);
	const next = visaNextStep(g, WA);
	assert.equal(next.kind, 'go');
	assert.equal(next.route!.route.id, 'graduate');
	const html = visaCardHtml(g, WA);
	assert.match(html, /<div class="visa-next go">[\s\S]*data-visa="graduate"/);
	assert.ok(html.indexOf('visa-next') < html.indexOf('visa-all'), '下一步排在全部路线前面');
	assert.match(html, /aria-current="step"/);

	// 持 482 的人：学生签、毕业生签都走过；进度停在工作签
	const sp = make({ clock: at(10, 300) }, { kind: 'sponsored', since: 200, until: 500, had: ['student', 'graduate', 'sponsored'], degree: 'bachelor', course: null });
	assert.deepEqual(visaPathSteps(sp).map((p) => p.state), ['done', 'done', 'now', 'todo']);
	// 跳过毕业生签直接拿 482：中间那站标「跳过」
	assert.deepEqual(visaPathSteps({ ...sp, visa: { ...sp.visa, had: ['student', 'sponsored'] } }).map((p) => p.state), ['done', 'skip', 'now', 'todo']);
	// 过期：停在最后拿过的那一站，红色，提醒恢复
	const ex = { ...sp, visa: { ...sp.visa, kind: 'expired' as const, until: 299 } };
	assert.deepEqual(visaPathSteps(ex).map((p) => p.state), ['done', 'done', 'now', 'todo']);
	assert.equal(visaStatus(ex).tone, 'bad');
	assert.match(visaCardHtml(ex, WA), /visa-urgent bad[^>]*>签证已过期/);
	// PR：走完了，没有打分和申请按钮
	const pr = { ...sp, visa: { ...sp.visa, kind: 'pr' as const, until: -1, had: ['student', 'graduate', 'sponsored', 'pr'] as VisaState['had'] } };
	assert.deepEqual(visaPathSteps(pr).map((p) => p.state), ['done', 'done', 'done', 'now']);
	assert.equal(visaNextStep(pr, WA).kind, 'done');
	assert.doesNotMatch(visaCardHtml(pr, WA), /data-visa=|技术移民打分/);

	// 状态颜色：剩得多绿色、30 天内黄色、7 天内红色；快到期时下一步上面有一句提醒
	assert.equal(visaStatus({ ...g, visa: { ...g.visa, until: 95 + 31 } }).tone, 'ok');
	assert.equal(visaStatus({ ...g, visa: { ...g.visa, until: 95 + 30 } }).tone, 'soon');
	assert.equal(visaStatus({ ...g, visa: { ...g.visa, until: 95 + R.warnDays } }).tone, 'bad');
	assert.equal(visaStatus({ ...g, visa: { ...g.visa, until: 95 } }).text, '今天到期');
	assert.equal(visaNextStep({ ...g, visa: { ...g.visa, until: 200 } }, WA).urgent, undefined);
	assert.match(visaNextStep({ ...g, visa: { ...g.visa, until: 110 } }, WA).urgent!, /15 天后到期/);
});

test('下一步（v135）：能申请的挑离永居最近的；都不能时列出最近那条还差的全部条件；只差钱单独说；续读硕士平时不推荐', () => {
	// 482 做满两年：186 和换担保都可能能申请，先推 186（永居）
	const ens = make({ clock: at(10, 400), job: { loc: 'perth', career: 'barista', level: 2 } as never, visaExp: { barista: 200 } }, { kind: 'sponsored', since: 200, until: 600, ielts: 7, degree: 'bachelor', course: null, exp: 200, occ: 'barista', sponsor: { career: 'barista', days: 2 * Y }, had: ['student', 'sponsored'] });
	assert.equal(visaNextStep(ens, WA).route!.route.id, 'ens');
	// 只差钱
	const poor = { ...ens, cash: 10 };
	const cash = visaNextStep(poor, WA);
	assert.equal(cash.kind, 'cash');
	assert.match(visaCardHtml(poor, WA), /还差 \$\d+ 申请费/);
	// 还在读、啥都不够：近的那条列出全部没满足的条件，带提示
	const fresh = make({ loc: 'perth', clock: at(10, 10) }, { ielts: 5 });
	const near = visaNextStep(fresh, WA);
	assert.equal(near.kind, 'near');
	assert.ok(near.missing!.length >= 1 && near.missing!.every((c) => !c.ok));
	assert.deepEqual(near.missing!.map((c) => c.label), routeChecklist(fresh, WA, near.route!.route.id).filter((c) => !c.ok).map((c) => c.label));
	assert.match(visaCardHtml(fresh, WA), /<ul class="visa-todo">/);
	assert.ok(near.route!.route.id !== 'student', '续读硕士平时不推荐');
	// 本科毕业、第二次毕业生签证 5 天后到期、别的都不够：这时才推荐续读硕士
	const late = graduate({ loc: 'kalgoorlie', clock: at(10, 95), cash: 20000 }, { kind: 'graduate2', since: 0, until: 100, had: ['student', 'graduate', 'graduate2'], ielts: 5 });
	const lateNext = visaNextStep(late, WA);
	assert.equal(lateNext.route!.route.id, 'student');
	assert.match(lateNext.urgent!, /5 天后到期/);
	// 不在城市、又差雅思：告诉玩家去哪考
	assert.match(visaCardHtml({ ...fresh, loc: 'kalgoorlie' }, WA), /雅思只能在城市考：/);
	assert.doesNotMatch(visaCardHtml(fresh, WA), /雅思只能在城市考/, '在城市里直接给报名按钮');
});

test('申请确认框（v135）：一个对话框说清费用不退、批下来后的签证和到期日、会不会退学', () => {
	const g = graduate({ loc: 'perth' }, { ielts: 7 });
	const t = visaConfirmText(g, WA, 'graduate')!;
	const p = visaGrantPreview(g, WA, 'graduate')!;
	assert.match(t, /申请费 \$650，不退/);
	assert.ok(t.includes(`有效到第 ${p.until + 1} 天`));
	assert.doesNotMatch(t, /退学/);
	assert.match(t, /确定申请？$/);
	const ens = make({ clock: at(10, 400) }, { kind: 'sponsored', since: 200, until: 600, ielts: 7, degree: 'bachelor', course: null, sponsor: { career: 'barista', days: 2 * Y } });
	assert.match(visaConfirmText(ens, WA, 'ens')!, /成为永久居民/);
	const studying = make({ loc: 'perth', clock: at(10, 90), job: { loc: 'perth', career: 'it-support', level: 1 } as never, visaExp: { 'it-support': 60 }, study: studied(BACHELOR.sessions - 5) }, { ielts: 6, exp: 60, occ: 'it-support', course: { end: 95, award: 'bachelor' } });
	assert.match(visaConfirmText(studying, WA, 'sponsored')!, /⚠️ 现在申请会退学：在读的本科作废/);
	assert.equal(visaConfirmText(g, WA, 'nope'), undefined);
});

test('条件清单逐项（v135）：被前面一项挡住的条件也照实打勾打叉；边界当天算满足', () => {
	const item = (s: PlayerState, id: Parameters<typeof routeChecklist>[2], label: RegExp) => routeChecklist(s, WA, id).find((c) => label.test(c.label))!;
	// 482：咖啡馆级别不够，经验已经 2 年——级别那项打叉，经验那项照实打勾，提示升到哪一级
	const low = make({ loc: 'perth', clock: at(10, 200), job: { loc: 'perth', career: 'barista', level: 1 } as never, visaExp: { barista: 120 } }, { kind: 'graduate', since: 100, until: 500, degree: 'bachelor', course: null, ielts: 6, exp: 120, occ: 'barista', had: ['student', 'graduate'] });
	assert.equal(item(low, 'sponsored', /级别够/).ok, false);
	assert.match(item(low, 'sponsored', /级别够/).hint!, /升到「.+」/);
	assert.equal(item(low, 'sponsored', /经验/).ok, true, '经验不因为级别不够就算 0');
	// 打分类：没做过清单职业那项单独打叉
	const none = make({ loc: 'perth', clock: at(10, 200) }, { kind: 'graduate', since: 100, until: 500, degree: 'bachelor', course: null, ielts: 8, had: ['student', 'graduate'] });
	assert.equal(item(none, 'state', /做过/).ok, false);
	assert.equal(item(none, 'state', /雅思/).ok, true);
	// 学生签：课次正好上满算读完（和 routeUnmet 一样），差一次不算；和结课日无关（第二十六轮 U2）
	const due = make({ clock: at(10, 49), study: studied(MASTER.sessions, 'master') }, { degree: 'bachelor', course: { end: 50, award: 'master' } });
	assert.equal(item(due, 'student', /课程读完/).ok, true);
	assert.equal(routeUnmet(due, WA, 'student'), undefined);
	assert.equal(item({ ...due, study: studied(MASTER.sessions - 1, 'master') }, 'student', /课程读完/).ok, false);
	assert.equal(item({ ...due, clock: at(10, 80), study: studied(MASTER.sessions - 1, 'master') }, 'student', /课程读完/).ok, false, '过了结课日也不算');
	// 491 → 191：正好满 3 年、正好上够一半的日子都算满足，差一天不算
	const need = R.regionalPr.years * Y, want = Math.ceil(need * R.regionalPr.workShare);
	const reg = make({ loc: 'kalgoorlie', clock: at(10, 100 + need) }, { kind: 'regional', since: 100, until: 100 + 5 * Y, degree: 'bachelor', course: null, exp: 50 + want, expAt: 50, had: ['student', 'regional'] });
	assert.equal(routeUnmet(reg, WA, 'regionalPr'), undefined);
	assert.ok(routeChecklist(reg, WA, 'regionalPr').every((c) => c.ok));
	assert.equal(item({ ...reg, clock: at(10, 99 + need) }, 'regionalPr', /满/).ok, false);
	assert.equal(item({ ...reg, visa: { ...reg.visa, exp: 49 + want } }, 'regionalPr', /上班/).ok, false);
});

test('下一步挑路线（v135）：几条都能申请时先推离永居近的；都不能时挑差得最少的；平时不推续读硕士', () => {
	// 持毕业生签证、做了 2 年的咖啡馆经理、雅思 8：190 和 482 都能申请，先推 190（直接永居）
	const s = make({ loc: 'perth', clock: at(10, 300), job: { loc: 'perth', career: 'barista', level: 2 } as never, visaExp: { barista: 2 * Y } }, { kind: 'graduate', since: 200, until: 600, degree: 'bachelor', course: null, ielts: 8, exp: 2 * Y, occ: 'barista', had: ['student', 'graduate'] });
	const open = visaOptions(s, WA).filter((o) => !o.blocked).map((o) => o.route.id);
	assert.ok(open.includes('state') && open.includes('sponsored'), `前提：190 和 482 都能申请（${open}）`);
	assert.equal(visaNextStep(s, WA).route!.route.id, 'state');
	// 毕业生签证还有很久、只有续读硕士能申请：不推续读，推离得最近的那条
	const g = graduate({ loc: 'kalgoorlie' }, { kind: 'graduate2', since: 0, until: 400, had: ['student', 'graduate', 'graduate2'], ielts: 5 });
	assert.deepEqual(visaOptions(g, WA).filter((o) => !o.blocked).map((o) => o.route.id), ['student'], '前提：只有续读能申请');
	const n = visaNextStep(g, WA);
	assert.equal(n.kind, 'near');
	const counts = visaOptions(g, WA).filter((o) => o.route.id !== 'student' && o.route.id !== 'skilled').map((o) => routeChecklist(g, WA, o.route.id).filter((c) => !c.ok).length);
	assert.equal(n.missing!.length, Math.min(...counts), '挑差得最少的那条');
});

test('下一步挑差得最少的（v135）：离永居近但差 3 项的，让给只差 1 项的；485 年龄 35 岁当天还算满足', () => {
	// 刚当上咖啡馆经理（级别够、还没攒经验）、雅思 5：482 只差经验，190 / 491 差三项
	const s = graduate({ loc: 'kalgoorlie', job: { loc: 'kalgoorlie', career: 'barista', level: 2 } as never, visaExp: {} }, { kind: 'graduate2', since: 0, until: 400, had: ['student', 'graduate', 'graduate2'], ielts: 5, exp: 0, occ: null });
	const miss = (id: Parameters<typeof routeChecklist>[2]) => routeChecklist(s, WA, id).filter((c) => !c.ok).length;
	assert.ok(miss('sponsored') < miss('state'), `前提：482 差 ${miss('sponsored')} 项、190 差 ${miss('state')} 项`);
	assert.equal(visaNextStep(s, WA).route!.route.id, 'sponsored');
	// 485 年龄上限是「≤ 35」：35 岁那天满足，36 岁不满足（和 routeUnmet 一致）
	const g = graduate({ loc: 'perth' }, { ielts: 7 });
	const g35 = { ...g, visa: { ...g.visa, age0: g.visa.age0 + 35 - visaAge(g) } };
	assert.equal(visaAge(g35), 35);
	const age = (x: PlayerState) => routeChecklist(x, WA, 'graduate').find((c) => /年龄/.test(c.label))!.ok;
	assert.equal(age(g35), true);
	assert.equal(routeUnmet(g35, WA, 'graduate'), undefined);
	assert.equal(age({ ...g35, visa: { ...g35.visa, age0: g35.visa.age0 + 1 } }), false);
});
