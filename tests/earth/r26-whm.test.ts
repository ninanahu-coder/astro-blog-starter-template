// 第二十六轮 U8（D36）背包客打工度假签证（462）。设计和现实出处见 docs/earth-game/visa.md §3.11
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { applyVisa, canWork, routeChecklist, routeUnmet, settleVisa, visaAge, visaGrantPreview, visaKindNow, visaOptions, whmAreasAt, whmCounts } from '../../src/game/core/immigration.ts';
import { taxStatusOf, withholding } from '../../src/game/core/tax.ts';
import { bindWhm } from '../../src/game/core/visa-save.ts';
import { visaCardHtml, visaNextStep, visaPathSteps, whmHereText } from '../../src/game/ui/visa-card.ts';
import { NO_TFN_RATE } from '../../src/game/data/tax.ts';
import { VISA_ROUTES, VISA_RULES, WHM_POSTCODES, WHM_RULES } from '../../src/game/data/visas.ts';
import { SA_BASE as SA } from '../../src/game/data/sa-base.ts';
import { WA } from '../../src/game/data/wa.ts';
import type { PlayerState, VisaState, WhmState } from '../../src/game/core/types.ts';

const R = VISA_RULES;
const Y = R.daysPerYear;
const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const NEEDS = { hunger: 90, energy: 90, hygiene: 90, fun: 90, social: 90 };
const make = (over: Partial<PlayerState> = {}, visa: Partial<VisaState> = {}, whm: Partial<WhmState> = {}, origin = 'backpacker'): PlayerState => {
	const s = createCharacter({ id: 'r26-whm', name: '背', avatar: '🧑', origin, region: 'wa', spawn: WA.spawn, seed: 7 });
	return { ...s, loc: 'margaret-river', needs: { ...NEEDS }, cash: 5000, ...over, visa: { ...s.visa, ...visa }, whm: { ...s.whm, ...whm } };
};
const esc = (x: unknown) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const job = (career: string, level = 0, loc = 'margaret-river') => ({ career, loc, level, shifts: 0, good: 0, lastDay: -1 });

test('数据：游戏里每个地点都有邮编；地区类别按 LIN 22/013 附表 1 的邮编算', () => {
	for (const l of [...WA.locations, ...SA.locations]) assert.ok(Object.hasOwn(WHM_POSTCODES, l.id), `${l.id} 没填邮编`);
	assert.deepEqual(whmAreasAt('perth'), [], '珀斯 6000 不算任何地区');
	assert.deepEqual(whmAreasAt('fremantle'), []);
	assert.deepEqual(whmAreasAt('rottnest'), ['remote'], '罗特尼斯岛 6161 在偏僻地区名单上，但不在偏远地区范围');
	assert.deepEqual(whmAreasAt('margaret-river'), ['regional']);
	assert.deepEqual(whmAreasAt('kalgoorlie'), ['regional'], '6430 不在偏僻名单（6431 才在）');
	assert.deepEqual(whmAreasAt('broome'), ['north', 'regional']);
	assert.deepEqual(whmAreasAt('mandurah'), ['regional'], '6210 落在 6200–6799');
	assert.deepEqual(whmAreasAt('adelaide'), ['regional'], '南澳全部邮编都是偏远地区');
	assert.deepEqual(whmAreasAt('coober-pedy'), ['regional', 'remote']);
	assert.deepEqual(whmAreasAt('nowhere'), []);
	// 行业 × 地区
	assert.ok(whmCounts('cultivation', 'margaret-river') && whmCounts('construction', 'adelaide'));
	assert.ok(!whmCounts('hospitality', 'margaret-river'), '餐饮旅游只在北澳或偏僻地区算');
	assert.ok(whmCounts('hospitality', 'broome') && whmCounts('hospitality', 'rottnest'));
	assert.ok(!whmCounts('cultivation', 'perth') && !whmCounts('cultivation', 'rottnest'));
	assert.ok(!whmCounts(undefined, 'broome'), '采矿等不在名单上的工作不算');
	const route = VISA_ROUTES.find((r) => r.id === 'whm')!;
	assert.deepEqual(route.from, ['whm', 'expired']);
	for (const id of ['sponsored', 'regional'] as const) assert.ok(VISA_ROUTES.find((r) => r.id === id)!.from.includes('whm'), `${id} 能从打工度假签证申请`);
	for (const id of ['skilled', 'state', 'graduate', 'ens', 'regionalPr'] as const) assert.ok(!VISA_ROUTES.find((r) => r.id === id)!.from.includes('whm'), id);
});

test('开局：背包客持打工度假签证第一年，一个签证年后到期；能上班；年龄 24 岁', () => {
	const s = make();
	assert.equal(s.visa.kind, 'whm');
	assert.equal(s.visa.until - s.visa.since, Y);
	assert.deepEqual(s.whm, { year: 1, days: 0, last: -1, end: s.visa.until });
	assert.equal(visaAge(s), WHM_RULES.startAge);
	assert.ok(canWork(s));
	const fifo = make({}, {}, {}, 'fifo');
	assert.equal(fifo.visa.kind, 'none');
	assert.equal(fifo.whm.year, 0);
});

test('计天：在偏远地区农场采摘记一天，同一天再做不重复记；城市打零工、采矿不记；途中晕倒不记', () => {
	const s = make({ clock: at(8, 5) });
	const r = applyAction(s, WA, { t: 'activity', id: 'work-farm' });
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.whm.days, 1);
	assert.equal(r.state.whm.last, 5);
	assert.equal(s.whm.days, 0, '不改入参');
	const again = applyAction({ ...r.state, needs: { ...NEEDS } }, WA, { t: 'activity', id: 'work-farm' });
	assert.ok(again.ok, again.msg);
	assert.equal(again.state.whm.days, 1, '同一天只记一次');
	const next = applyAction({ ...again.state, clock: at(8, 6), needs: { ...NEEDS } }, WA, { t: 'activity', id: 'work-farm' });
	assert.equal(next.state.whm.days, 2);
	// 珀斯的咖啡店：不在指定地区
	const city = applyAction(make({ loc: 'perth', clock: at(8, 5) }), WA, { t: 'activity', id: 'work-cafe' });
	assert.ok(city.ok, city.msg);
	assert.equal(city.state.whm.days, 0);
	// 职业上班：看职业和上班的地点
	const before = make({ clock: at(8, 5), workDay: 4, job: job('farmhand') });
	const after = { ...before, clock: at(16, 5), workDay: 5, whm: { ...before.whm }, visa: { ...before.visa } };
	settleVisa(before, after, true, { t: 'job' });
	assert.equal(after.whm.days, 1, '玛格丽特河的农场工');
	const mine = make({ loc: 'kalgoorlie', clock: at(8, 5), workDay: 4, job: job('miner', 0, 'kalgoorlie') });
	const mineAfter = { ...mine, workDay: 5, whm: { ...mine.whm }, visa: { ...mine.visa } };
	settleVisa(mine, mineAfter, true, { t: 'job' });
	assert.equal(mineAfter.whm.days, 0, '采矿对 462 不算');
	const guide = make({ loc: 'broome', clock: at(8, 5), workDay: 4, job: job('guide', 0, 'broome') });
	const guideAfter = { ...guide, workDay: 5, whm: { ...guide.whm }, visa: { ...guide.visa } };
	settleVisa(guide, guideAfter, true, { t: 'job' });
	assert.equal(guideAfter.whm.days, 1, '北澳的导游算餐饮旅游');
	const collapsed = { ...before, workDay: 5, whm: { ...before.whm }, visa: { ...before.visa } };
	settleVisa(before, collapsed, false, { t: 'job' });
	assert.equal(collapsed.whm.days, 0, '途中晕倒的班不记');
	// 持别的签证时不记
	const sp = make({ clock: at(8, 5) }, { kind: 'sponsored', until: 999 });
	const spR = applyAction(sp, WA, { t: 'activity', id: 'work-farm' });
	assert.equal(spR.state.whm.days, 0);
	// 满了提示一次
	const almost = make({ clock: at(8, 9) }, {}, { days: WHM_RULES.need[0] - 1 });
	const full = applyAction(almost, WA, { t: 'activity', id: 'work-farm' });
	assert.equal(full.state.whm.days, WHM_RULES.need[0]);
	assert.match(full.msg, /可以续签打工度假签证/);
});

test('续签：第一年满 15 天能续第二年，新的一年接在旧签证后面；第二年要 30 天；三年封顶；超龄不行；清单和原因一致', () => {
	const need1 = WHM_RULES.need[0];
	const short = make({ clock: at(10, 20) }, {}, { days: need1 - 1 });
	assert.match(routeUnmet(short, WA, 'whm')!, new RegExp(`做满 ${need1} 天指定工作（现在 ${need1 - 1} 天）`));
	assert.equal(routeChecklist(short, WA, 'whm').every((c) => c.ok), false);
	const ok = make({ clock: at(10, 20) }, {}, { days: need1 });
	assert.equal(routeUnmet(ok, WA, 'whm'), undefined);
	assert.ok(routeChecklist(ok, WA, 'whm').every((c) => c.ok));
	const preview = visaGrantPreview(ok, WA, 'whm')!;
	const r = applyVisa(ok, WA, 'whm');
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.visa.kind, 'whm');
	assert.equal(r.state.visa.until, ok.visa.until + Y, '不让早申请的人吃亏');
	assert.equal(r.state.visa.until, preview.until);
	assert.deepEqual(r.state.whm, { year: 2, days: 0, last: ok.whm.last, end: r.state.visa.until });
	assert.equal(ok.whm.year, 1, '不改入参');
	// 第二年：要 30 天
	const y2 = { ...r.state, whm: { ...r.state.whm, days: WHM_RULES.need[0] } };
	assert.match(routeUnmet(y2, WA, 'whm')!, new RegExp(`做满 ${WHM_RULES.need[1]} 天`));
	const y3 = applyVisa({ ...y2, whm: { ...y2.whm, days: WHM_RULES.need[1] } }, WA, 'whm');
	assert.ok(y3.ok, y3.msg);
	assert.equal(y3.state.whm.year, 3);
	assert.match(routeUnmet({ ...y3.state, whm: { ...y3.state.whm, days: 999 } }, WA, 'whm')!, /最多 3 年/);
	// 超龄
	const old = make({ clock: at(10, 20) }, { age0: WHM_RULES.maxAge + 1 }, { days: need1 });
	assert.match(routeUnmet(old, WA, 'whm')!, /年龄/);
	assert.equal(routeChecklist(old, WA, 'whm').every((c) => c.ok), false);
	// 钱不够
	assert.match(applyVisa({ ...ok, cash: 10 }, WA, 'whm').msg, /需要 \$/);
});

test('过期：到期后不能工作，还能凭指定工作续签（新的一年从今天起）；没拿过打工度假签证的人看不到这一行', () => {
	const s = make({ clock: at(10, Y + 2) }, {}, { days: 3 });
	assert.equal(visaKindNow(s), 'expired');
	assert.equal(canWork(s), false);
	const after = { ...s, visa: { ...s.visa }, whm: { ...s.whm } };
	const note = settleVisa(make({ clock: at(10, Y) }), after);
	assert.match(note, /过期/);
	assert.equal(after.visa.kind, 'expired');
	assert.ok(after.whm.end >= 0, '过期后还能续签');
	const blocked = visaOptions(after, WA).find((o) => o.route.id === 'whm')!;
	assert.match(blocked.blocked!, /做满 15 天/);
	assert.match(visaNextStep(after, WA).urgent!, /已过期/);
	const enough = { ...after, whm: { ...after.whm, days: WHM_RULES.need[0] } };
	const r = applyVisa(enough, WA, 'whm');
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.visa.until, Y + 2 + Y);
	assert.ok(canWork(r.state));
	// 留学生签证过期：不列打工度假续签
	const stu = make({ clock: at(10, 500) }, {}, {}, 'student');
	assert.equal(visaKindNow(stu), 'expired');
	assert.ok(!visaOptions(stu, WA).some((o) => o.route.id === 'whm'));
	assert.match(routeUnmet(stu, WA, 'whm')!, /只有打工度假签证/);
});

test('接 482 / 491：持打工度假签证可以找雇主担保或州担保；换了签证以后不能再续打工度假', () => {
	const s = make({ clock: at(10, 30), job: job('barista', 2, 'perth'), visaExp: { barista: Y } }, { exp: Y, occ: 'barista', ielts: 5 });
	assert.equal(routeUnmet(s, WA, 'sponsored'), undefined);
	const ielts = make({ clock: at(10, 30), job: job('barista', 2, 'perth'), visaExp: { barista: Y } }, { exp: Y, occ: 'barista' });
	assert.match(routeUnmet(ielts, WA, 'sponsored')!, /雅思要 5 分（现在 4.5）/, '开局雅思 4.5');
	const r = applyVisa(s, WA, 'sponsored');
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.visa.kind, 'sponsored');
	assert.equal(r.state.whm.end, -1);
	assert.equal(r.state.whm.year, 1, '记得拿过第几年');
	assert.ok(!visaOptions(r.state, WA).some((o) => o.route.id === 'whm'), '482 不能申请打工度假续签');
	// 482 也过期了：不能回头续打工度假
	const exp482 = { ...r.state, clock: at(10, r.state.visa.until + 3) };
	assert.match(routeUnmet(exp482, WA, 'whm')!, /只有打工度假签证/);
	// 491 列在选项里，条件用打分
	const reg = visaOptions(s, WA).find((o) => o.route.id === 'regional')!;
	assert.ok(reg && typeof reg.points === 'number');
	assert.match(reg.blocked!, /雅思|打分/);
	// 路线进度：背包客那条
	assert.deepEqual(visaPathSteps(make()).map((p) => p.state), ['now', 'todo', 'todo', 'todo']);
	assert.deepEqual(visaPathSteps({ ...s, whm: { ...s.whm, year: 2 } }).map((p) => p.state), ['done', 'now', 'todo', 'todo']);
	assert.deepEqual(visaPathSteps(r.state).map((p) => p.state), ['done', 'skip', 'now', 'todo']);
});

test('旧存档：背包客（签证 none、没有 whm 字段）迁移成打工度假第一年，剩余期限按已过天数折算、至少留 30 天；幂等；来回部署能恢复', () => {
	const base = make();
	const legacy = (day: number) => {
		const o = JSON.parse(JSON.stringify({ ...base, clock: at(10, day), visa: { kind: 'none', until: -1, since: 0, age0: 0, ielts: 0, degree: 'none', course: null, exp: 0, occ: null, sponsor: null, expAt: 0, had: [], warned: false } })) as Record<string, unknown>;
		delete o.whm;
		return o;
	};
	const early = sanitizeState(legacy(10), new Set(WA.locations.map((l) => l.id)))!;
	assert.equal(early.visa.kind, 'whm');
	assert.equal(early.visa.until, Y, '第 0 天落地：还剩 daysPerYear − 10 天');
	assert.deepEqual(early.whm, { year: 1, days: 0, last: -1, end: Y });
	assert.equal(visaAge(early), WHM_RULES.startAge);
	const late = sanitizeState(legacy(300), new Set(WA.locations.map((l) => l.id)))!;
	assert.equal(late.visa.kind, 'whm');
	assert.equal(late.visa.until, 300 + WHM_RULES.migrateMinDays, '玩了很久的老玩家也至少留 30 天');
	assert.ok(canWork(late));
	assert.deepEqual(sanitizeState(JSON.parse(JSON.stringify(late)), new Set(WA.locations.map((l) => l.id))), late, '幂等');
	// 来回部署：旧代码把 visa.kind 'whm' 当坏数据换成 none，但 whm 字段带回来了
	const roundTrip = { ...JSON.parse(JSON.stringify(late)), visa: legacy(300).visa };
	const back = sanitizeState(roundTrip, new Set(WA.locations.map((l) => l.id)))!;
	assert.equal(back.visa.kind, 'whm');
	assert.equal(back.visa.until, late.visa.until);
	assert.deepEqual(back.whm, late.whm);
	const backExpired = sanitizeState({ ...roundTrip, clock: at(10, late.visa.until + 5) }, new Set(WA.locations.map((l) => l.id)))!;
	assert.equal(backExpired.visa.kind, 'expired');
	assert.ok(backExpired.whm.end >= 0);
	// 坏值
	for (const bad of [null, 'x', [], { year: 'a' }, { year: 99, days: -5, last: 1e12, end: NaN }]) {
		const r = bindWhm(bad, { visa: base.visa, origin: 'backpacker' }, 0);
		assert.ok(r.whm.year >= 0 && r.whm.year <= WHM_RULES.maxYears && r.whm.days >= 0 && r.whm.days <= 999, JSON.stringify(bad));
	}
	// 其他出身不受影响；留学生老存档没有 whm 字段 → 没拿过
	const fifo = { ...legacy(10), origin: 'fifo' };
	assert.equal(sanitizeState(fifo, new Set(WA.locations.map((l) => l.id)))!.visa.kind, 'none');
	const stu = JSON.parse(JSON.stringify(make({}, {}, {}, 'student'))) as Record<string, unknown>;
	delete stu.whm;
	assert.deepEqual(sanitizeState(stu, new Set(WA.locations.map((l) => l.id)))!.whm, { year: 0, days: 0, last: -1, end: -1 });
});

test('税务口径和签证一致：持打工度假签证按 WHM；转 482 后按税务居民；过期按出身；留学生不变', () => {
	const s = make();
	assert.equal(taxStatusOf(s).residency, 'whm');
	assert.equal(withholding({ ...s, tax: { ...s.tax, tfn: -1 } } as PlayerState, 100) >= 0, true);
	const sp = make({}, { kind: 'sponsored', until: 999 });
	assert.equal(taxStatusOf(sp).residency, 'resident', '482 不再按打工度假税率');
	const pr = make({}, { kind: 'pr', until: -1 });
	assert.equal(taxStatusOf(pr).residency, 'resident');
	const expired = make({ clock: at(10, Y + 5) });
	assert.equal(taxStatusOf(expired).residency, 'whm', '过期按出身（最保守，和以前一样）');
	assert.equal(taxStatusOf(make({}, {}, {}, 'student')).residency, 'resident');
	assert.equal(taxStatusOf(make({}, {}, {}, 'fifo')).residency, 'resident');
	assert.ok(NO_TFN_RATE.whm > 0);
});

test('签证卡：显示指定工作天数进度和这里做什么算；文字过 esc', () => {
	const s = make({}, {}, { days: 8 });
	const html = visaCardHtml(s, WA, esc);
	assert.match(html, /打工度假签证（462）/);
	assert.match(html, /指定工作/);
	assert.ok(html.includes(esc('8 / 15 天（第 1 年，满了能续第 2 年）')));
	assert.ok(html.includes(esc(whmHereText(s, WA))));
	assert.match(whmHereText(s, WA), /玛格丽特河（偏远地区）：农场种养、建筑算/);
	assert.match(whmHereText({ ...s, loc: 'perth' }, WA), /珀斯不在指定地区/);
	const marks: string[] = [];
	visaCardHtml(s, WA, (x) => { marks.push(String(x)); return esc(x); });
	assert.ok(marks.includes(whmHereText(s, WA)), '过 esc');
	// 快到期：提醒还差几天
	const soon = make({ clock: at(10, Y - 10) }, {}, { days: 8 });
	assert.match(visaNextStep(soon, WA).urgent!, /还差 7 天指定工作/);
	// 下一步推荐续签
	const ready = make({ clock: at(10, 20) }, {}, { days: 15 });
	assert.equal(visaNextStep(ready, WA).route?.route.id, 'whm');
});

test('出路：打工度假签证过期 28 天内能申请 482 / 491 / 读本科的 500；过了就不行；留学生过期不能这样走', () => {
	const end = make().whm.end;
	const lapsed = (d: number, over: Partial<PlayerState> = {}) => make({ clock: at(10, end + d), ...over }, {}, { days: 0 });
	// 第 28 天还行，第 29 天不行
	const ok = lapsed(WHM_RULES.lapseDays, { job: job('barista', 2, 'perth'), visaExp: { barista: Y } } as Partial<PlayerState>);
	assert.equal(visaKindNow(ok), 'expired');
	const okS = { ...ok, visa: { ...ok.visa, exp: Y, occ: 'barista', ielts: 5 } };
	assert.equal(routeUnmet(okS, WA, 'sponsored'), undefined, '过期 28 天内能找雇主担保');
	const r482 = applyVisa(okS, WA, 'sponsored');
	assert.ok(r482.ok, r482.msg);
	assert.ok(canWork(r482.state));
	const late = { ...okS, clock: at(10, end + WHM_RULES.lapseDays + 1) };
	assert.match(routeUnmet(late, WA, 'sponsored')!, /过期不到 28 天/);
	assert.match(routeUnmet(late, WA, 'regional')!, /过期不到 28 天/);
	assert.ok(routeChecklist(late, WA, 'sponsored').some((c) => !c.ok && /过期不到 28 天/.test(c.label)));
	// 读本科：没学历给本科课程，签证跟课程走；能上班（受学期工时上限）
	const stu = lapsed(10);
	assert.equal(routeUnmet(stu, WA, 'studentWhm'), undefined);
	assert.ok(visaOptions(stu, WA).some((o) => o.route.id === 'studentWhm' && !o.blocked));
	const r500 = applyVisa(stu, WA, 'studentWhm');
	assert.ok(r500.ok, r500.msg);
	assert.equal(stu.cash - r500.state.cash, VISA_ROUTES.find((r) => r.id === 'studentWhm')!.fee);
	assert.equal(VISA_ROUTES.find((r) => r.id === 'studentWhm')!.fee, 800);
	assert.equal(r500.state.visa.kind, 'student');
	assert.equal(r500.state.visa.course?.award, 'bachelor');
	assert.equal(r500.state.visa.until, end + 10 + VISA_RULES.startCourseDays + VISA_RULES.courseTailDays);
	assert.ok(canWork(r500.state));
	assert.equal(r500.state.whm.end, -1, '换了学生签就不能再续打工度假');
	assert.match(routeUnmet(lapsed(WHM_RULES.lapseDays + 1), WA, 'studentWhm')!, /过期不到 28 天/);
	// 持着打工度假签证时也能报
	assert.equal(routeUnmet(make({ clock: at(10, 30) }), WA, 'studentWhm'), undefined);
	// 留学生签证过期：看不到 482 / 491 / studentWhm 这几行，原因写明
	const stuExp = make({ clock: at(10, 500) }, {}, {}, 'student');
	assert.equal(visaKindNow(stuExp), 'expired');
	assert.ok(!visaOptions(stuExp, WA).some((o) => ['sponsored', 'regional', 'studentWhm'].includes(o.route.id)));
	assert.match(routeUnmet(stuExp, WA, 'sponsored')!, /打工度假签证过期不到/);
	// 过期提示说实话：宽限内写还剩几天，过了就不说「都能恢复」
	assert.match(visaNextStep(stu, WA).urgent!, /还剩 18 天/);
	assert.doesNotMatch(visaNextStep(lapsed(60), WA).urgent!, /都能恢复/);
});

test('出路复核（审查 2aca01ae）：转过 482 的背包客过期看不到出路行；已有硕士不能白拿学生签；下一步不引到补不回的路线', () => {
	const s0 = make();
	const end = s0.whm.end;
	// 背包客转 482 后 482 过期：whm.end = −1，不再列 482 / 491 / studentWhm
	const ex482 = make({ clock: at(10, 400) }, { kind: 'expired', until: -1, had: ['whm', 'sponsored'] }, { year: 1, end: -1 });
	assert.equal(visaKindNow(ex482), 'expired');
	assert.ok(!visaOptions(ex482, WA).some((o) => ['sponsored', 'regional', 'studentWhm'].includes(o.route.id)), '转过 482 的人过期不列出路');
	// 有本科：报硕士，课程绑定 master；读完能接 485
	const ba = make({ clock: at(10, 30), certs: ['bachelor'] });
	const rBa = applyVisa(ba, WA, 'studentWhm');
	assert.ok(rBa.ok, rBa.msg);
	assert.equal(rBa.state.visa.course?.award, 'master');
	assert.equal(rBa.state.visa.until, 30 + VISA_RULES.masterCourseDays + VISA_RULES.courseTailDays);
	// 已有硕士：不能这样申请（以前批一门课次为 0 的硕士课程，当场毕业）；清单同一条打叉
	const ma = make({ clock: at(10, 30), certs: ['bachelor', 'master'] });
	assert.match(routeUnmet(ma, WA, 'studentWhm')!, /已经有硕士/);
	assert.ok(!applyVisa(ma, WA, 'studentWhm').ok);
	assert.ok(routeChecklist(ma, WA, 'studentWhm').some((c) => !c.ok && /硕士/.test(c.label)));
	// 过了宽限：第三年续不了、没工作，「下一步」不推荐 482 / 491 / studentWhm（缺的那条补不回来）
	// 别的条件都够（担保职业、经验、雅思），只差「过期不到 28 天」：以前按缺项最少会推荐 482
	const late = make({ clock: at(10, end + WHM_RULES.lapseDays + 5), job: job('barista', 2, 'perth'), visaExp: { barista: Y } } as Partial<PlayerState>, { exp: Y, occ: 'barista', ielts: 5 }, { year: 3, days: 0 });
	assert.deepEqual(routeChecklist(late, WA, 'sponsored').filter((c) => !c.ok).length, 1);
	assert.equal(visaKindNow(late), 'expired');
	const next = visaNextStep(late, WA);
	assert.ok(!next.route || !['sponsored', 'regional', 'studentWhm'].includes(next.route.route.id), `推荐了 ${next.route?.route.id}`);
	// 宽限最后一天：说「今天是最后一天」，不说「还剩 0 天」
	const last = make({ clock: at(10, end + WHM_RULES.lapseDays) }, {}, { days: 0 });
	assert.match(visaNextStep(last, WA).urgent!, /今天是最后一天/);
	assert.equal(visaNextStep(last, WA).route?.route.id, 'studentWhm', '宽限内还能报本科');
});

test('下一步：过期后补不回的条件（指定工作天数、没课可延期）不拿来推荐', () => {
	const end = make().whm.end;
	const late = make({ clock: at(10, end + WHM_RULES.lapseDays + 5) }, {}, { days: 3 });
	assert.equal(visaKindNow(late), 'expired');
	const step = visaNextStep(late, WA);
	assert.notEqual(step.route?.route.id, 'whm');
	assert.notEqual(step.route?.route.id, 'studentExt');
	// 天数已经够的过期背包客：续签照样推荐
	const enough = make({ clock: at(10, end + 40) }, {}, { days: WHM_RULES.need[0] });
	assert.equal(visaNextStep(enough, WA).route?.route.id, 'whm');
});
