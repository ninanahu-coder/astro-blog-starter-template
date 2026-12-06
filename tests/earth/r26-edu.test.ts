// 第二十六轮 U2（D5）签证课程绑定学历课程、U9（D13）自雇不计签证经验的提示。设计见 docs/earth-game/visa.md §3.8、§3.9
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { programsAt } from '../../src/game/core/education.ts';
import { applyVisa, degreeOf, routeChecklist, routeUnmet, settleVisa, visaGrantPreview, visaOptions } from '../../src/game/core/immigration.ts';
import { programFee, visaBlocked, visaCapped, visaCourse, workMinutesLeft } from '../../src/game/core/visa.ts';
import { bindVisaCourse } from '../../src/game/core/visa-save.ts';
import { bizCard, selfEmployHtml } from '../../src/game/ui/business.ts';
import { visaCardHtml, visaNextStep } from '../../src/game/ui/visa-card.ts';
import { walletEntries } from '../../src/game/ui/wallet.ts';
import { PROGRAMS, VISA, VISA_COURSE } from '../../src/game/data/education.ts';
import { SELF_EMPLOY_NOTE, VISA_ROUTES, VISA_RULES } from '../../src/game/data/visas.ts';
import { WA } from '../../src/game/data/wa.ts';
import type { PlayerState, VisaState } from '../../src/game/core/types.ts';

const R = VISA_RULES;
const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const BACHELOR = PROGRAMS.find((p) => p.id === 'bachelor')!;
const MASTER = PROGRAMS.find((p) => p.id === 'master')!;
const make = (over: Partial<PlayerState> = {}, visa: Partial<VisaState> = {}, origin = 'student'): PlayerState => {
	const s = createCharacter({ id: 'r26-edu', name: '学', avatar: '🧑', origin, region: 'wa', spawn: WA.spawn, seed: 5 });
	return { ...s, loc: 'perth', needs: { hunger: 90, energy: 90, hygiene: 90, fun: 90, social: 90 }, cash: 5000, ...over, visa: { ...s.visa, ...visa } };
};
const studied = (n: number, id = 'bachelor', day = -1) => ({ [id]: { n, day } });
const esc = (x: unknown) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

test('数据：签证课程绑定的本科、硕士都在 PROGRAMS 里，award 和签证课程的 award 同名；延期路线只从学生签和过期出发', () => {
	for (const award of ['bachelor', 'master'] as const) {
		const p = PROGRAMS.find((x) => x.award === award);
		assert.ok(p && p.id === award && p.sessions > 0, award);
	}
	assert.deepEqual(MASTER.needs, ['bachelor']);
	const ext = VISA_ROUTES.find((r) => r.id === 'studentExt')!;
	assert.deepEqual(ext.from, ['student', 'expired']);
	assert.equal(ext.to, 'student');
	// 开局的签证课程能在 startCourseDays 天里每天一次上完，延期给的天数也够每天一次上完
	assert.ok(R.startCourseDays >= BACHELOR.sessions && R.masterCourseDays >= MASTER.sessions && R.extend.daysPerSession >= 1);
});

test(`U2：上满课次才毕业——到了结课日不上课不发学历；第 ${BACHELOR.sessions} 次课那个动作里签证也一起结算毕业`, () => {
	const s = make();
	assert.equal(s.visaCourseEnd, s.visa.course!.end, '新角色一开始就绑定好');
	// 不上课，到结课日以后照样没有学历
	const idle = applyAction({ ...s, clock: at(10, R.startCourseDays + 3) }, WA, { t: 'activity', id: 'rest' });
	assert.ok(idle.ok, idle.msg);
	assert.equal(idle.state.visa.degree, 'none');
	assert.equal(degreeOf(idle.state), 'none');
	assert.ok(idle.state.visa.course, '课程还在读');
	assert.match(routeUnmet(idle.state, WA, 'graduate')!, new RegExp(`还差 ${BACHELOR.sessions} 次课`));
	// 差一次，再上一次就毕业
	const almost = make({ clock: at(10, 40), study: studied(BACHELOR.sessions - 1, 'bachelor', 39) });
	const r = applyAction(almost, WA, { t: 'study', id: 'bachelor' });
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.study.bachelor.n, BACHELOR.sessions);
	assert.ok(r.state.certs.includes('bachelor'));
	assert.equal(r.state.visa.degree, 'bachelor');
	assert.equal(r.state.visa.course, null);
	assert.equal(r.state.visaCourseEnd, -1);
	assert.match(r.msg, /本科毕业/);
	assert.equal(almost.visa.course !== null, true, '不改入参');
	assert.equal(routeUnmet({ ...r.state, visa: { ...r.state.visa, ielts: 7 } }, WA, 'graduate'), undefined, '毕业后能申请 485');
	// 早于结课日也照样毕业：只看课次
	assert.ok(r.state.clock < at(0, almost.visa.course!.end));
});

test('U2：签证课程不另收学费、不查前置学历（老存档的留学生没有英语证书也能上）；别人上同一门照常收费、查前置', () => {
	const s = make({ clock: at(10, 5), certs: [] });
	const offer = programsAt(s, WA).find((o) => o.program.id === 'bachelor')!;
	assert.equal(offer.visa, true);
	assert.equal(offer.fee, VISA_COURSE.fee);
	assert.equal(offer.blocked, undefined, '不要求英语证书');
	const r = applyAction(s, WA, { t: 'study', id: 'bachelor' });
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.cash, s.cash - VISA_COURSE.fee);
	const local = make({ clock: at(10, 5), certs: [] }, {}, 'backpacker');
	const o2 = programsAt(local, WA).find((o) => o.program.id === 'bachelor')!;
	assert.equal(o2.visa, false);
	assert.equal(o2.fee, BACHELOR.fee);
	assert.match(o2.blocked!, /需要先拿到/);
	assert.equal(programFee(local, BACHELOR), BACHELOR.fee);
});

test('U2：签证课程没上完的整段时间算学期内，受每两周 48 小时限制；毕业后、换了签证不再限', () => {
	const busy = { workLog: { f: 0, min: VISA.capHours * 60 } };
	// 一次课也没上过、也没读别的学历课程：以前算假期不限，现在算学期内
	const s = make({ clock: at(9, 3), ...busy, study: {} });
	assert.ok(visaCapped(s));
	assert.match(visaBlocked(s, 60)!, /48 小时/);
	assert.equal(workMinutesLeft(make({ clock: at(9, 3), study: {} })), VISA.capHours * 60);
	// 实际上班被拦
	const job = { career: 'barista', loc: 'perth', level: 0, shifts: 0, good: 0, lastDay: -1 };
	const shift = applyAction({ ...s, clock: at(7, 3), job } as PlayerState, WA, { t: 'job', op: 'work' });
	assert.equal(shift.ok, false);
	assert.match(shift.msg, /48 小时/);
	// 上满毕业：签证课程清掉，不再限
	const grad = make({ clock: at(9, 3), ...busy, study: studied(BACHELOR.sessions), certs: ['bachelor'] }, { course: null, degree: 'bachelor' });
	assert.equal(visaCapped(grad), false);
	assert.equal(visaBlocked(grad, 60), undefined);
	// 课次上满、还没结算（同一时刻）：visaCourse 算 0 次，不限
	assert.equal(visaCapped(make({ clock: at(9, 3), ...busy, study: studied(BACHELOR.sessions) })), false);
	// 换成 485 / 过期：不限（过期另外不能工作）
	assert.equal(visaCapped({ ...s, visa: { ...s.visa, kind: 'graduate', until: 500 } }), false);
});

test('U2：签证快到期课还没上完，可以申请延期——保留已上的课次，按剩下的课次延长课程和签证；条件清单和 routeUnmet 对得上', () => {
	const until = R.startCourseDays + R.courseTailDays;
	const early = make({ clock: at(10, 30), study: studied(10) });
	assert.match(routeUnmet(early, WA, 'studentExt')!, /到期前 30 天内才能申请延期/);
	assert.equal(routeChecklist(early, WA, 'studentExt').every((c) => c.ok), false);
	const late = make({ clock: at(10, until - 10), study: studied(10) });
	assert.equal(routeUnmet(late, WA, 'studentExt'), undefined);
	assert.ok(routeChecklist(late, WA, 'studentExt').every((c) => c.ok));
	const pv = visaGrantPreview(late, WA, 'studentExt')!;
	const r = applyVisa(late, WA, 'studentExt');
	assert.ok(r.ok, r.msg);
	const left = BACHELOR.sessions - 10;
	const end = Math.max(until - 10, R.startCourseDays) + left * R.extend.daysPerSession;
	assert.deepEqual(r.state.visa.course, { end, award: 'bachelor' });
	assert.equal(r.state.visa.until, end + R.courseTailDays);
	assert.equal(r.state.visa.until, pv.until, '预览和真的一样');
	assert.equal(r.state.visaCourseEnd, end);
	assert.equal(r.state.study.bachelor.n, 10, '已上的课次保留');
	assert.equal(r.state.cash, late.cash - VISA_ROUTES.find((x) => x.id === 'studentExt')!.fee);
	// 过期了也能延期，恢复工作
	const expired = make({ clock: at(10, until + 5), study: studied(10) });
	assert.equal(routeUnmet(expired, WA, 'studentExt'), undefined);
	const back = applyAction(expired, WA, { t: 'visa', op: 'apply', route: 'studentExt' });
	assert.ok(back.ok, back.msg);
	assert.equal(back.state.visa.kind, 'student');
	// 没有没上完的课：不能延期；续读硕士要先读完
	assert.match(routeUnmet(make({ clock: at(10, until - 3), study: studied(BACHELOR.sessions), certs: ['bachelor'] }, { course: null, degree: 'bachelor' }), WA, 'studentExt')!, /没有没上完的签证课程/);
	assert.match(routeUnmet(late, WA, 'student')!, new RegExp(`还差 ${left} 次课`));
	// 「下一步」快到期时推荐延期、提醒文字说可以延期
	const next = visaNextStep(late, WA);
	assert.match(next.urgent!, /申请延期/);
	// 到期前提醒那一次也说可以延期
	const warnAt = make({ clock: at(10, until - R.warnDays), study: studied(10) });
	const after = structuredClone(warnAt);
	settleVisa(warnAt, after);
	assert.match(after.journal.at(-1)!.text, new RegExp(`还差 ${left} 次课：可以在「我」页申请延期`));
});

test(`U2：续读硕士开一门绑定 PROGRAMS 的硕士课程，上满 ${MASTER.sessions} 次才拿硕士，硕士记进 certs、打分认`, () => {
	const g = make({ clock: at(10, 120), certs: ['bachelor'], study: studied(BACHELOR.sessions) }, { kind: 'graduate', since: 100, until: 300, degree: 'bachelor', course: null, had: ['student', 'graduate'] });
	const r = applyVisa(g, WA, 'student');
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.visa.course!.award, 'master');
	assert.equal(visaCourse(r.state)!.program.id, 'master');
	assert.equal(visaCourse(r.state)!.left, MASTER.sessions);
	const done = { ...r.state, study: { ...r.state.study, master: { n: MASTER.sessions, day: 120 } }, certs: [...r.state.certs, 'master'] };
	const after = structuredClone(done);
	settleVisa(done, after);
	assert.equal(after.visa.degree, 'master');
	assert.equal(after.visa.course, null);
	assert.equal(degreeOf({ ...after, visa: { ...after.visa, degree: 'none' } }), 'master', 'certs 里的硕士也算');
});

test('U2 旧存档迁移：在读课程按已过时间折算课次（向上取整、不少于已上的），满了当场毕业；幂等；计时器发过的学历保留', () => {
	const base = make();
	const start = 0;
	const course = { end: start + R.startCourseDays, award: 'bachelor' as const };
	// 读了三分之一的时间：折算 10 次
	const third = Math.round(R.startCourseDays / 3);
	const old = { ...base, clock: at(10, third), visa: { ...base.visa, course }, study: {} } as Record<string, unknown>;
	delete old.visaCourseEnd;
	const a = sanitizeState(old)!;
	assert.equal(a.study.bachelor.n, Math.ceil((third / R.startCourseDays) * BACHELOR.sessions));
	assert.equal(a.visaCourseEnd, a.visa.course!.end);
	assert.equal(a.visa.course!.end >= course.end, true, '结课日不提前');
	assert.deepEqual(sanitizeState(a), a, '幂等：第二次不再折算');
	assert.ok(!('visaCourseEnd' in old), '不改入参');
	// 已经自己上过更多次：取较大的
	const moreN = BACHELOR.sessions - 3;
	const more = sanitizeState({ ...old, study: studied(moreN) })!;
	assert.equal(more.study.bachelor.n, moreN);
	// 快到结课日：剩下的课按每天一次还上得完，结课日只会往后推（按每次 daysPerSession 天留够时间），到期日跟着
	const day = R.startCourseDays - 10;
	const near = sanitizeState({ ...old, clock: at(10, day), study: {} })!;
	const left = BACHELOR.sessions - near.study.bachelor.n;
	assert.ok(left > 0 && left <= course.end - day, '折算后剩下的课在结课日前每天一次上得完');
	assert.equal(near.visa.course!.end, Math.max(course.end, day + left * R.extend.daysPerSession));
	assert.ok(near.visa.until >= near.visa.course!.end + R.courseTailDays, '不会一读档就因为课上不完而过期');
	// 过了结课日还没结算（计时器时代本来该毕业）：折算满，当场毕业
	const due = sanitizeState({ ...old, clock: at(10, R.startCourseDays + 1) })!;
	assert.equal(due.visa.course, null);
	assert.equal(due.visa.degree, 'bachelor');
	assert.ok(due.certs.includes('bachelor'));
	assert.equal(due.visaCourseEnd, -1);
	// 计时器时代已经发下来的学历：本科保留；只记在 visa.degree 的硕士补进 certs
	const legacy = { ...base, visa: { ...base.visa, kind: 'graduate', until: 300, degree: 'master', course: null }, certs: ['bachelor'] } as Record<string, unknown>;
	delete legacy.visaCourseEnd;
	const l = sanitizeState(legacy)!;
	assert.deepEqual([l.visa.degree, l.certs.includes('bachelor'), l.certs.includes('master'), l.visaCourseEnd], ['master', true, true, -1]);
	assert.deepEqual(sanitizeState(l), l);
	// 旧代码开的新课程（visaCourseEnd 对不上）：照样迁移一次
	const stale = sanitizeState({ ...a, clock: at(10, 300), visa: { ...a.visa, course: { end: 400, award: 'master' } }, certs: ['bachelor'] })!;
	assert.equal(stale.visaCourseEnd, stale.visa.course!.end);
	assert.equal(stale.study.master.n, Math.ceil(((300 - (400 - R.masterCourseDays)) / R.masterCourseDays) * MASTER.sessions));
	// 坏值：不抛异常
	for (const bad of [null, 'x', NaN, 1e30, -5, {}, []]) assert.doesNotThrow(() => bindVisaCourse(bad, a, 10));
});

test('U9：持临时签证的人在副业与生意卡片、开店确认、签证卡上看到「自雇不计签证经验、没有自雇移民路线」；本地人和永居看不到；过 esc', () => {
	assert.match(SELF_EMPLOY_NOTE, /自雇（副业、开店）不计签证工作经验/);
	assert.match(SELF_EMPLOY_NOTE, /188/);
	const marks: string[] = [];
	const spy = (x: unknown) => { marks.push(String(x)); return esc(x); };
	const s = make({ clock: at(10, 5) });
	assert.ok(selfEmployHtml(s, spy).includes(esc(SELF_EMPLOY_NOTE)));
	assert.ok(marks.includes(SELF_EMPLOY_NOTE), '过 esc');
	const card = bizCard(s, WA, esc);
	assert.ok(card.includes(selfEmployHtml(s, esc)), '副业卡片里有（单独一行，不只在开店确认框里）');
	assert.ok(card.includes(`data-biz="open"`) ? card.split(esc(SELF_EMPLOY_NOTE)).length > 2 : true, '开店确认框里也有');
	assert.equal(selfEmployHtml(make({}, {}, 'fifo'), esc), '', '本地人（不走签证）不显示');
	assert.ok(selfEmployHtml(make({}, {}, 'backpacker'), esc), '背包客持打工度假签证（第二十六轮 U8）也显示');
	assert.equal(selfEmployHtml(make({}, { kind: 'pr', until: -1 }), esc), '', '永居不显示');
	assert.ok(selfEmployHtml(make({ clock: at(10, 500) }), esc), '过期也显示');
	assert.ok(visaCardHtml(s, WA, esc).includes(esc(SELF_EMPLOY_NOTE)), '签证卡上有');
	assert.ok(!visaCardHtml(make({}, { kind: 'pr', until: -1 }), WA, esc).includes(esc(SELF_EMPLOY_NOTE)));
	// 只加提示，不开新路线
	assert.ok(!VISA_ROUTES.some((r) => /188|商业|创业|自雇/.test(r.name + r.sub)));
	assert.ok(!visaOptions(s, WA).some((o) => /188/.test(o.route.sub)));
});

// ---------- 独立复核补的测试（第二十六轮 U2 对抗审查） ----------

test('U2 复核：结课日之前就申请延期，新结课日从原结课日往后接，不从今天算（早申请的人不吃亏）', () => {
	const end = R.startCourseDays; // 90
	const day = end + R.courseTailDays - R.extend.windowDays + 5; // 签证 25 天后到期，已在窗口里，但还没到结课日
	assert.ok(day < end, '前提：申请时还没到结课日');
	const s = make({ clock: at(10, day), study: studied(10) });
	assert.equal(routeUnmet(s, WA, 'studentExt'), undefined);
	const r = applyVisa(s, WA, 'studentExt');
	assert.ok(r.ok, r.msg);
	const want = end + (BACHELOR.sessions - 10) * R.extend.daysPerSession;
	assert.equal(r.state.visa.course!.end, want, '原结课日 + 剩下课次 × 每次天数');
	assert.equal(r.state.visa.until, want + R.courseTailDays);
	assert.equal(visaGrantPreview(s, WA, 'studentExt')!.until, r.state.visa.until, '预览一致');
});

test('U2 复核：已经有硕士学历的人读完签证本科（坏数据或旧档），最高学历不降回本科', () => {
	const s = make({ clock: at(10, 40), study: studied(BACHELOR.sessions), certs: ['bachelor', 'master'] }, { degree: 'master' });
	const after = structuredClone(s);
	settleVisa(s, after);
	assert.equal(after.visa.course, null, '本科照样结算毕业');
	assert.equal(after.visa.degree, 'master');
	const raw = { ...s, study: {}, clock: at(10, R.startCourseDays + 1) } as Record<string, unknown>;
	delete raw.visaCourseEnd;
	assert.equal(sanitizeState(raw)!.visa.degree, 'master', '迁移当场毕业也不降');
});

test('U2 复核：证件夹里硕士「用在移民打分」只写给走签证的人，本地人看不到这句', () => {
	const local = make({}, {}, 'fifo');
	assert.equal(local.visa.kind, 'none');
	assert.deepEqual(walletEntries(local, WA).find((e) => e.id === 'master')!.opens, []);
	assert.deepEqual(walletEntries(make(), WA).find((e) => e.id === 'master')!.opens, ['移民打分的学历分']);
});
