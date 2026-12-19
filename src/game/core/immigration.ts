// 签证路线（第 43 批）：学生签 500 → 毕业生签 485 → 技术移民 / 雇主担保 → PR。
// 纯函数：查询函数只读；动作函数不改入参，返回新存档；settleVisa 原地修改 applyAction 新建的存档。
// 单向依赖 engine.ts（engine 不引用本文件）。设计和现实出处见 docs/earth-game/visa.md。以官方为准、游戏简化。
import { CATEGORY2_POSTCODES, OCCUPATIONS, POINTS, VISA_GIGS, VISA_KINDS, VISA_ROUTES, VISA_RULES, WHM_ACTIVITY_WORK, WHM_AREA_POSTCODES, WHM_CAREER_WORK, WHM_POSTCODES, WHM_RULES, WHM_WORK_AREAS, type OccupationDef, type VisaKind, type VisaRoute, type VisaRouteDef, type WhmArea, type WhmWork } from '../data/visas.ts';
import { applyEffect, clone, collapsedResult, fail, getCareer, getLocation, log, roll } from './engine.ts';
import { dayOf } from './time.ts';
import { canWork, daysLeft, isTemporary, VISA_EXPIRED_MSG, visaCourse, visaKindNow } from './visa.ts';
// 签证状态的判断在 core/visa.ts（engine 也要用），这里转出，保持原来的导入路径
export { canWork, daysLeft, isTemporary, visaKindNow };
import type { ActionResult, PlayerState, Region } from './types.ts';

const R = VISA_RULES;
export const getVisaKind = (id: VisaKind) => VISA_KINDS.find((k) => k.id === id)!;
export const getRoute = (id: string) => VISA_ROUTES.find((r) => r.id === id);

/** 临时签证（会到期） */
/** 打分和资格用的学历：签证课程毕业的，和学历课程考到的（certs 里的 'bachelor' / 'master'），取较高的 */
export function degreeOf(s: PlayerState): 'none' | 'bachelor' | 'master' {
	if (s.visa.degree === 'master' || s.certs.includes('master')) return 'master';
	return s.visa.degree === 'bachelor' || s.certs.includes('bachelor') ? 'bachelor' : 'none';
}

/** 现在的年龄：开局年龄 + 过了几个签证年 */
export const visaAge = (s: PlayerState) => s.visa.age0 + Math.floor(dayOf(s.clock) / R.daysPerYear);

/** 签证年（经验、在签时间）：游戏日 ÷ daysPerYear，保留一位小数 */
export const years = (days: number) => Math.floor((days / R.daysPerYear) * 10) / 10;

/** 当前位置的地区类别（现实按邮编分类；游戏按地点查表，见 data/visas.ts 的 CATEGORY2_POSTCODES）。region 留给以后别的州 */
export function regionalCategory(s: PlayerState, _region?: Region): 2 | 3 {
	return Object.hasOwn(CATEGORY2_POSTCODES, s.loc) ? 2 : 3;
}

// ---------- 打工度假签证（第二十六轮 U8，visa.md §3.11） ----------
/** 一个地点按邮编落在哪些指定工作地区（LIN 22/013 附表 1）；没有邮编的地点为空 */
export function whmAreasAt(loc: string): WhmArea[] {
	const pc = Object.hasOwn(WHM_POSTCODES, loc) ? WHM_POSTCODES[loc] : undefined;
	if (pc === undefined) return [];
	return (Object.keys(WHM_AREA_POSTCODES) as WhmArea[]).filter((a) => WHM_AREA_POSTCODES[a].some(([lo, hi]) => pc >= lo && pc <= hi));
}

/** 在 loc 做 work 这种工作算不算指定工作 */
export const whmCounts = (work: WhmWork | undefined, loc: string) => !!work && whmAreasAt(loc).some((a) => WHM_WORK_AREAS[work].includes(a));

const NO_WHM: PlayerState['whm'] = { year: 0, days: 0, last: -1, end: -1 };
/** 打工度假进度（直接构造、没过 sanitizeState 的旧状态没有这个字段时按没拿过） */
export const whmOf = (s: PlayerState): PlayerState['whm'] => s.whm ?? NO_WHM;

/** 最近一张签证是打工度假签证（持有中，或者过期了还没换别的签证）：可以续签 */
export const whmOpen = (s: PlayerState) => whmOf(s).year > 0 && whmOf(s).end >= 0;

/** 续下一年要做满几天指定工作（year 是现在第几年；第三年以后不能再续，按最后一档显示） */
export const whmNeed = (year: number) => WHM_RULES.need[Math.max(0, Math.min(year, WHM_RULES.need.length) - 1)];

/** 某份工作在某个等级算不算「清单职业」经验；不算返回 undefined */
export function occupationFor(career: string, level: number): OccupationDef | undefined {
	const o = OCCUPATIONS.find((x) => x.career === career);
	return o && level >= o.minLevel ? o : undefined;
}

/** 按职业读签证经验；直接构造的旧状态没过 sanitizeState 时，仍把差额给 visa.occ。 */
export function visaExperienceDays(s: PlayerState, career: string): number {
	const rows = s.visaExp && typeof s.visaExp === 'object' ? s.visaExp : {};
	const own = Number.isFinite(rows[career]) ? Math.max(0, Math.floor(rows[career])) : 0;
	const tracked = Object.values(rows).reduce((n, x) => n + (Number.isFinite(x) ? Math.max(0, Math.floor(x)) : 0), 0);
	return career === s.visa.occ && tracked < s.visa.exp ? own + s.visa.exp - tracked : own;
}

function bestOccupation(s: PlayerState, route: 'skilled' | 'state' | 'regional'): { occupation: OccupationDef; days: number } | undefined {
	return OCCUPATIONS
		.filter((o) => (route === 'regional' ? o.regional : route === 'state' ? o.state : o.skilled))
		.map((occupation) => ({ occupation, days: visaExperienceDays(s, occupation.career) }))
		.sort((a, b) => b.days - a.days || a.occupation.career.localeCompare(b.occupation.career))[0];
}

export interface PointsLine { label: string; pts: number }

/** 技术移民打分（189 / 190 / 491 共用一张表，nomination 是州提名加分）。返回明细和总分 */
export function visaPoints(s: PlayerState, nomination?: 'state' | 'regional', occDays = s.visa.exp): { total: number; lines: PointsLine[] } {
	const v = s.visa;
	const age = visaAge(s);
	const yrs = occDays / R.daysPerYear;
	const lines: PointsLine[] = [
		{ label: `年龄 ${age} 岁`, pts: POINTS.age.find(([lo, hi]) => age >= lo && age <= hi)?.[2] ?? 0 },
		{ label: `英语 雅思 ${v.ielts || '未考'}`, pts: POINTS.english.find(([min]) => v.ielts >= min)?.[1] ?? 0 },
		{ label: `澳洲本行经验 ${years(occDays)} 年`, pts: POINTS.ausExp.find(([min]) => yrs >= min)?.[1] ?? 0 },
		{ label: `学历：${{ none: '无', bachelor: '本科', master: '硕士' }[degreeOf(s)]}`, pts: POINTS.degree[degreeOf(s)] ?? 0 },
		{ label: '在澳洲读满两年', pts: degreeOf(s) !== 'none' ? POINTS.ausStudy : 0 },
		{ label: '在偏远地区读书（西澳、南澳）', pts: degreeOf(s) !== 'none' ? POINTS.regionalStudy : 0 },
		{ label: '单身申请', pts: POINTS.single },
	];
	if (nomination) lines.push({ label: nomination === 'state' ? '州政府提名（190）' : '偏远地区提名（491）', pts: POINTS.nomination[nomination] });
	return { total: lines.reduce((a, l) => a + l.pts, 0), lines };
}

export interface RouteOffer {
	route: VisaRouteDef;
	/** 不满足的第一条原因；满足为 undefined */
	blocked?: string;
	/** 打分类路线的分数 */
	points?: number;
}

/** 签证课程还差几次课（第二十六轮 U2）；没有签证课程为 0 */
const courseLeft = (s: PlayerState) => visaCourse(s)?.left ?? 0;
/** 「还差 N 次课」这句话，带上去哪上 */
function courseLeftText(s: PlayerState): string {
	const c = visaCourse(s);
	return c ? `${c.program.name}还差 ${c.left} 次课（${c.done}/${c.program.sessions}）` : '';
}
/** 打工度假签证的出路（第二十六轮 U8）：持着打工度假签证，或它过期不到 WHM_RULES.lapseDays 天 */
export function whmLapseOk(s: PlayerState): boolean {
	const now = visaKindNow(s);
	if (now === 'whm') return true;
	return now === 'expired' && whmOpen(s) && dayOf(s.clock) - whmOf(s).end <= WHM_RULES.lapseDays;
}
/** 过期后申请 482 / 491 的那一条额外条件：只有刚过期的打工度假签证能直接申请 */
const lapseNeeded = (s: PlayerState, id: VisaRoute) => visaKindNow(s) === 'expired' && (id === 'sponsored' || id === 'regional');
const LAPSE_WHY = `签证过期后只有打工度假签证过期不到 ${WHM_RULES.lapseDays} 天才能直接申请这一类`;

/** 延期续签（studentExt）的时间窗：签证到期前 windowDays 天内，或已经过期 */
const inExtendWindow = (s: PlayerState) => visaKindNow(s) === 'expired' || (daysLeft(s) ?? Infinity) <= R.extend.windowDays;

/** 一条路线不满足的原因（第一条）；满足返回 undefined。不查钱和事件 */
export function routeUnmet(s: PlayerState, region: Region, id: VisaRoute): string | undefined {
	const v = s.visa;
	const route = getRoute(id)!;
	const now = visaKindNow(s);
	const today = dayOf(s.clock);
	const age = visaAge(s);
	if (!route.from.includes(now)) return `现在的签证（${getVisaKind(now).name}）不能申请这一类`;
	const ielts = (min: number) => (v.ielts < min ? `雅思要 ${min} 分（现在 ${v.ielts || '未考'}）` : undefined);
	const exp = (y: number, days = v.exp) => (days < y * R.daysPerYear ? `清单职业经验要 ${y} 年（现在 ${years(days)} 年）` : undefined);
	if (lapseNeeded(s, id) && !whmLapseOk(s)) return LAPSE_WHY;
	switch (id) {
		case 'whm': {
			if (!whmOpen(s)) return '只有打工度假签证（或它刚过期）才能续签';
			const y = whmOf(s).year;
			if (y >= WHM_RULES.maxYears) return `打工度假签证最多 ${WHM_RULES.maxYears} 年`;
			if (age > WHM_RULES.maxAge) return `年龄要在 ${WHM_RULES.maxAge} 岁以下`;
			const need = whmNeed(y);
			return whmOf(s).days < need ? `这张签证期间要在偏远地区做满 ${need} 天指定工作（现在 ${whmOf(s).days} 天）` : undefined;
		}
		case 'student':
			return courseLeft(s) > 0 ? `现在的课程还没读完：${courseLeftText(s)}` : degreeOf(s) === 'none' ? '本科毕业后才能报硕士' : undefined;
		case 'studentWhm':
			// 已有硕士时没有更高的课程可报：以前照样批硕士课程，课次按已有学历算 0、当场「毕业」，等于白拿一张学生签证再接 485
			return !whmLapseOk(s) ? `只有打工度假签证持有人（或它过期不到 ${WHM_RULES.lapseDays} 天）能这样申请` : degreeOf(s) === 'master' ? '已经有硕士学历，没有更高的课程可以报' : undefined;
		case 'studentExt':
			return courseLeft(s) === 0 ? '没有没上完的签证课程' : !inExtendWindow(s) ? `签证到期前 ${R.extend.windowDays} 天内才能申请延期（还有 ${daysLeft(s)} 天）` : undefined;
		case 'graduate':
			return courseLeft(s) > 0 ? `上满课次毕业才能申请：${courseLeftText(s)}` : degreeOf(s) === 'none' ? '要先毕业' : age > R.graduate.maxAge ? `年龄要在 ${R.graduate.maxAge} 岁以下` : v.had.includes('graduate') ? '毕业生签证只能拿一次' : ielts(R.graduate.minIelts);
		case 'graduate2':
			return v.had.includes('graduate2') ? '第二次毕业生签证只能拿一次' : age > R.graduate.maxAge ? `年龄要在 ${R.graduate.maxAge} 岁以下` : undefined;
		case 'sponsored': {
			const o = s.job ? occupationFor(s.job.career, s.job.level) : undefined;
			if (!s.job) return '要先有一份工作，由雇主担保';
			if (!o?.sponsor) return `现在这份工作（${getCareer(s.job.career)?.levels[s.job.level]?.title ?? ''}）不在担保职业里`;
			if (now === 'sponsored' && v.sponsor?.career === s.job.career) return '你已经在这份职业的担保下';
			return exp(R.sponsored.minExpYears, visaExperienceDays(s, o.career)) ?? ielts(R.sponsored.minIelts);
		}
		case 'ens':
			// 第二十六轮 A6：186 是原担保雇主提名转永居，辞职或换了职业就不能再递（以前只看担保天数，离职后照样能申请）
			return (v.sponsor?.days ?? 0) < R.ens.sponsorYears * R.daysPerYear ? `要在担保下工作满 ${R.ens.sponsorYears} 年（现在 ${years(v.sponsor?.days ?? 0)} 年）`
				: s.job?.career !== v.sponsor?.career ? `要还在担保你的${getCareer(v.sponsor!.career)?.name ?? '雇主'}工作，由他们提名`
				: age >= R.ens.maxAge ? `年龄要在 ${R.ens.maxAge} 岁以下` : ielts(R.ens.minIelts);
		case 'skilled':
		case 'state':
		case 'regional': {
			const best = bestOccupation(s, id);
			if (!best?.days) {
				// 第二十八轮 A7：没工作、在清单职业上但级别不够、级别够了还没攒到天数，分开说（以前一律写「不在清单上」）
				if (id === 'regional' || id === 'state') {
					const list = id === 'regional' ? '州担保偏远地区清单' : '州担保（190）清单';
					const listed = s.job ? OCCUPATIONS.find((o) => o.career === s.job!.career && o[id]) : undefined;
					if (!s.job) return `要有${list}职业的工作经验（先找一份清单上的工作）`;
					if (listed && s.job.level < listed.minLevel) return `要升到「${getCareer(listed.career)?.levels[listed.minLevel]?.title ?? listed.title}」才算${list}职业的经验`;
					if (listed) return `要有${list}职业的工作经验（继续上班就会攒）`;
					if (id === 'regional') return '这份职业不在州担保偏远地区清单上（可以走 482 雇主担保）';
					return '要有州担保（190）清单职业的工作经验';
				}
				// v111：游戏里没有职业在 189 用的长期技术清单（MLTSSL）上；以后加了在列的职业，会走上面的 bestOccupation
				return OCCUPATIONS.some((o) => o.skilled) ? '要有技术移民（189）清单职业的工作经验' : '游戏里的职业都不在 189 的长期技术清单上（可以走 190 / 491 州担保）';
			}
			if (age >= R.points.maxAge) return `年龄要在 ${R.points.maxAge} 岁以下`;
			const why = exp(R.points.minExpYears, best.days) ?? ielts(R.points.minIelts);
			if (why) return why;
			const pts = visaPoints(s, id === 'skilled' ? undefined : id, best.days).total;
			return pts < R.points.pass ? `打分 ${pts}，要 ${R.points.pass} 分` : undefined;
		}
		case 'regionalPr': {
			const need = R.regionalPr.years * R.daysPerYear;
			if (today - v.since < need) return `持 491 要满 ${R.regionalPr.years} 年（还差 ${need - (today - v.since)} 天）`;
			const worked = v.exp - v.expAt;
			const want = Math.ceil(need * R.regionalPr.workShare);
			return worked < want ? `持 491 期间做清单职业上班的日子要有 ${want} 天（现在 ${worked} 天）` : undefined;
		}
	}
}

/** 现在能看到的路线（只列从当前签证出发的），带不满足的原因 */
export function visaOptions(s: PlayerState, region: Region): RouteOffer[] {
	const now = visaKindNow(s);
	if (now === 'none' || now === 'pr') return [];
	// 打工度假续签只给拿过打工度假签证的人看（留学生签证过期时不列这一行）
	// 读本科的 500 也只给拿过打工度假签证的人看；482 / 491 从过期申请的那一行只给刚过期的打工度假签证持有人看
	// 用 whmOpen 而不是「拿过」：背包客转 482 后 whm.end = −1，482 过期时不该再看到这几行（审查 2aca01ae）
	return VISA_ROUTES.filter((r) => r.from.includes(now) && (r.id !== 'whm' || (s.whm?.year ?? 0) > 0) && (r.id !== 'studentWhm' || whmOpen(s)) && (!lapseNeeded(s, r.id) || whmOpen(s))).map((route) => {
		const blocked = routeUnmet(s, region, route.id) ?? (s.cash < route.fee ? `需要 $${route.fee}` : undefined);
		const scored = route.id === 'skilled' || route.id === 'state' || route.id === 'regional' ? bestOccupation(s, route.id) : undefined;
		const points = route.id === 'skilled' ? visaPoints(s, undefined, scored?.days ?? 0).total
			: route.id === 'state' || route.id === 'regional' ? visaPoints(s, route.id, scored?.days ?? 0).total : undefined;
		return { route, blocked, points };
	});
}

export interface CheckItem {
	/** 条件，玩家看的话（如「雅思 ≥ 6.5」） */
	label: string;
	ok: boolean;
	/** 现在的情况（如「现在 6」）；没什么好说的为空 */
	now?: string;
	/** 没满足时怎么补：给「下一步」用的一句提示 */
	hint?: string;
}

/**
 * 一条路线的全部条件（界面用，v135）：和 routeUnmet 用同一套数值，routeUnmet 只给第一条没满足的原因，这里列出全部，
 * 让玩家一次看清还差几项。不含「现在的签证能不能申请这一类」（列表本来只列能申请的类别）和钱（另外显示）。
 * 约定：routeUnmet 为 undefined ⇔ 全部 ok（测试逐条路线、随机状态核对）。
 */
function lapseItem(s: PlayerState): CheckItem {
	const ok = whmLapseOk(s);
	const gone = visaKindNow(s) === 'expired' && whmOpen(s) ? dayOf(s.clock) - whmOf(s).end : 0;
	return { label: `持打工度假签证，或它过期不到 ${WHM_RULES.lapseDays} 天`, ok, now: gone > 0 ? `已过期 ${gone} 天` : undefined };
}

export function routeChecklist(s: PlayerState, _region: Region, id: VisaRoute): CheckItem[] {
	const v = s.visa;
	const today = dayOf(s.clock);
	const age = visaAge(s);
	const now = visaKindNow(s);
	const ieltsItem = (min: number): CheckItem => ({ label: `雅思 ≥ ${min}`, ok: v.ielts >= min, now: `现在 ${v.ielts || '未考'}`, hint: '在城市考雅思（每次有几率涨半分）' });
	const expItem = (y: number, days: number, what: string): CheckItem => ({ label: `${what}经验 ≥ ${y} 年`, ok: days >= y * R.daysPerYear, now: `现在 ${years(days)} 年`, hint: '做清单职业、到够级别后，每上一天班记一天' });
	const ageItem = (max: number, inclusive: boolean): CheckItem => ({ label: inclusive ? `年龄 ≤ ${max} 岁` : `年龄 < ${max} 岁`, ok: inclusive ? age <= max : age < max, now: `现在 ${age} 岁` });
	switch (id) {
		case 'whm': {
			const w = whmOf(s);
			const need = whmNeed(w.year);
			return [
				{ label: '最近一张签证是打工度假签证', ok: whmOpen(s) },
				{ label: `打工度假签证不满 ${WHM_RULES.maxYears} 年`, ok: w.year < WHM_RULES.maxYears, now: w.year ? `现在第 ${w.year} 年` : undefined },
				ageItem(WHM_RULES.maxAge, true),
				{ label: `这张签证期间做满 ${need} 天指定工作`, ok: w.days >= need, now: `现在 ${w.days} 天`, hint: '在偏远地区的农场、工地，或北部、偏僻地区的餐馆旅店上班' },
			];
		}
		case 'student':
			return [
				{ label: '现在的课程读完', ok: courseLeft(s) === 0, now: courseLeft(s) > 0 ? courseLeftText(s) : undefined, hint: '去城市上课，每天最多一次' },
				{ label: '本科毕业', ok: degreeOf(s) !== 'none', hint: '先读完本科' },
			];
		case 'studentWhm':
			return [lapseItem(s), { label: '还没有硕士学历（没本科报本科，有本科报硕士）', ok: degreeOf(s) !== 'master' }];
		case 'studentExt':
			return [
				{ label: '有没上完的签证课程', ok: courseLeft(s) > 0, now: courseLeft(s) > 0 ? courseLeftText(s) : undefined },
				{ label: `签证到期前 ${R.extend.windowDays} 天内（或已过期）`, ok: inExtendWindow(s), now: inExtendWindow(s) ? undefined : `还有 ${daysLeft(s)} 天`, hint: '快到期时再申请' },
			];
		case 'graduate':
			return [
				{ label: '已经毕业', ok: courseLeft(s) === 0 && degreeOf(s) !== 'none', now: courseLeft(s) > 0 ? courseLeftText(s) : undefined, hint: courseLeft(s) > 0 ? '去城市上课，上满课次才毕业' : '先读完本科' },
				ageItem(R.graduate.maxAge, true),
				{ label: '没拿过毕业生签证', ok: !v.had.includes('graduate') },
				ieltsItem(R.graduate.minIelts),
			];
		case 'graduate2':
			return [{ label: '没拿过第二次毕业生签证', ok: !v.had.includes('graduate2') }, ageItem(R.graduate.maxAge, true)];
		case 'sponsored': {
			const o = s.job ? occupationFor(s.job.career, s.job.level) : undefined;
			const title = s.job ? getCareer(s.job.career)?.levels[s.job.level]?.title ?? '' : '';
			const listed = OCCUPATIONS.find((x) => x.career === s.job?.career && x.sponsor);
			const minTitle = listed ? getCareer(listed.career)?.levels[listed.minLevel]?.title ?? '' : '';
			return [
				...(lapseNeeded(s, id) ? [lapseItem(s)] : []),
				{ label: '有一份工作（雇主担保）', ok: !!s.job, hint: '先应聘一份工作' },
				{ label: '这份工作在担保职业里、级别够', ok: !!o?.sponsor, now: s.job ? title : undefined, hint: listed ? `升到「${minTitle}」` : '换一份在担保清单上的职业' },
				...(now === 'sponsored' && v.sponsor?.career === s.job?.career ? [{ label: '不是已经在这份职业的担保下', ok: false }] : []),
				expItem(R.sponsored.minExpYears, listed ? visaExperienceDays(s, listed.career) : 0, '这份职业的'), // 级别还不够时也照实写已经攒了多少（routeUnmet 在级别那一步就停了）
				ieltsItem(R.sponsored.minIelts),
			];
		}
		case 'ens':
			return [
				{ label: `在担保下工作满 ${R.ens.sponsorYears} 年`, ok: (v.sponsor?.days ?? 0) >= R.ens.sponsorYears * R.daysPerYear, now: `现在 ${years(v.sponsor?.days ?? 0)} 年`, hint: '继续在担保的职业上班' },
				{ label: '还在担保你的雇主那里工作', ok: !!v.sponsor && s.job?.career === v.sponsor.career, now: s.job ? getCareer(s.job.career)?.name : '没有工作', hint: v.sponsor ? `回到${getCareer(v.sponsor.career)?.name ?? '担保雇主'}上班` : undefined },
				ageItem(R.ens.maxAge, false),
				ieltsItem(R.ens.minIelts),
			];
		case 'skilled':
		case 'state':
		case 'regional': {
			const best = bestOccupation(s, id);
			const days = best?.days ?? 0;
			const list = id === 'regional' ? '州担保偏远地区清单' : id === 'state' ? '州担保（190）清单' : '技术移民（189）清单';
			const pts = visaPoints(s, id === 'skilled' ? undefined : id, days).total;
			return [
				...(lapseNeeded(s, id) ? [lapseItem(s)] : []),
				{ label: `做过${list}上的职业`, ok: days > 0, now: best && days > 0 ? best.occupation.title : undefined, hint: `找一份${list}上的职业` },
				ageItem(R.points.maxAge, false),
				expItem(R.points.minExpYears, days, '本行'),
				ieltsItem(R.points.minIelts),
				{ label: `打分 ≥ ${R.points.pass}`, ok: pts >= R.points.pass, now: `现在 ${pts}`, hint: '雅思、经验、年龄都影响打分' },
			];
		}
		case 'regionalPr': {
			const need = R.regionalPr.years * R.daysPerYear;
			const worked = v.exp - v.expAt;
			const want = Math.ceil(need * R.regionalPr.workShare);
			return [
				{ label: `持 491 满 ${R.regionalPr.years} 年`, ok: today - v.since >= need, now: today - v.since >= need ? undefined : `还差 ${need - (today - v.since)} 天` },
				{ label: `持 491 期间做清单职业上班 ≥ ${want} 天`, ok: worked >= want, now: `现在 ${worked} 天`, hint: '继续做清单职业上班' },
			];
		}
	}
}

/** 批下来会怎样（界面的确认框用）：变成哪种签证、有效到哪天；PR 为 −1 */
export function visaGrantPreview(s: PlayerState, region: Region, id: string): { to: VisaKind; until: number } | undefined {
	const route = getRoute(id);
	if (!route) return undefined;
	return { to: route.to, until: grantedUntil(s, region, route.id, dayOf(s.clock)) };
}

/** 延期续签后课程的新结课日：从今天（或原结课日，取晚的）起，按剩下的课次每次 daysPerSession 天 */
function extendedEnd(s: PlayerState, today: number): number {
	return Math.max(today, s.visa.course?.end ?? today) + Math.max(1, courseLeft(s)) * R.extend.daysPerSession;
}

/** 批下来的新签证有效期（游戏日）。学生签跟课程走 */
function grantedUntil(s: PlayerState, region: Region, id: VisaRoute, today: number): number {
	const d = R.daysPerYear;
	switch (id) {
		case 'student': return today + R.masterCourseDays + R.courseTailDays;
		case 'studentWhm': return today + (degreeOf(s) === 'none' ? R.startCourseDays : R.masterCourseDays) + R.courseTailDays;
		case 'studentExt': return extendedEnd(s, today) + R.courseTailDays;
		case 'whm': return Math.max(today, s.visa.until) + d; // 签证还没到期就续：新的一年接在旧签证后面（游戏简化，不让早申请的人吃亏）
		case 'graduate2': return Math.max(today, s.visa.until) + (regionalCategory(s, region) === 2 ? R.graduate2.cat2Years : R.graduate2.cat3Years) * d;
		default: {
			const years = getVisaKind(getRoute(id)!.to).years;
			return years ? today + years * d : -1;
		}
	}
}

/** 申请签证：条件满足就当场批（游戏简化：现实要排队审理、可能拒签）。交申请费 */
export function applyVisa(prev: PlayerState, region: Region, id: string): ActionResult {
	if (prev.pending) return fail(prev, '先处理眼前的事件。');
	const route = getRoute(id);
	if (!route) return fail(prev, '没有这种签证。');
	const why = routeUnmet(prev, region, route.id) ?? (prev.cash < route.fee ? `需要 $${route.fee}` : undefined);
	if (why) return fail(prev, why);
	const s = clone(prev);
	const today = dayOf(s.clock);
	const v = s.visa;
	s.cash -= route.fee;
	v.until = grantedUntil(prev, region, route.id, today);
	v.kind = route.to;
	v.since = today;
	v.expAt = v.exp;
	v.warned = false;
	if (!v.had.includes(route.to)) v.had.push(route.to);
	// 第二十六轮 U2：续读硕士开一门新的签证课程（绑定 PROGRAMS 的 master）；延期续签保留原课程和已上的课次，只推后结课日
	v.course = route.id === 'student' ? { end: today + R.masterCourseDays, award: 'master' }
		: route.id === 'studentWhm' ? (degreeOf(prev) === 'none' ? { end: today + R.startCourseDays, award: 'bachelor' } : { end: today + R.masterCourseDays, award: 'master' })
		: route.id === 'studentExt' && prev.visa.course ? { end: extendedEnd(prev, today), award: prev.visa.course.award } : null;
	s.visaCourseEnd = v.course ? v.course.end : -1;
	v.sponsor = route.id === 'sponsored' && s.job ? { career: s.job.career, days: 0 } : null;
	// 第二十六轮 U8：续打工度假签证记下一年、指定工作天数从零算；换成别的签证后不能再续（end = −1）
	const w0 = whmOf(prev);
	s.whm = route.id === 'whm' ? { year: w0.year + 1, days: 0, last: w0.last, end: v.until } : w0.year ? { ...w0, end: -1 } : w0;
	const kind = getVisaKind(route.to);
	const msg = route.to === 'pr'
		? `🎉 ${route.name}（${route.sub}）批下来了，你成为澳大利亚永久居民！`
		: `${route.name}（${route.sub}）批下来了，有效到第 ${v.until + 1} 天。${kind.desc}`;
	log(s, msg);
	if (route.to === 'pr') s.respect += 10; // 待平衡
	return { ok: true, state: s, msg };
}

export interface IeltsOffer { fee: number; chance: number; blocked?: string }

/** 这里能不能考雅思（城市里才有考点）、涨分几率 */
export function ieltsAt(s: PlayerState, region: Region): IeltsOffer | null {
	const loc = getLocation(region, s.loc);
	if (!loc || s.visa.kind === 'none' || !R.ielts.kinds.includes(loc.kind)) return null;
	const chance = Math.min(R.ielts.max, R.ielts.base + s.skills.charisma / R.ielts.charismaDiv);
	const blocked = s.visa.ielts >= 9 ? '已经满分' : s.cash < R.ielts.fee ? `需要 $${R.ielts.fee}` : s.needs.energy < 20 ? '太累了' : undefined;
	return { fee: R.ielts.fee, chance, blocked };
}

/** 考一次雅思：有几率涨半分，不会掉分（游戏简化：现实每次重考分数可能高也可能低） */
export function takeIelts(prev: PlayerState, region: Region): ActionResult {
	if (prev.pending) return fail(prev, '先处理眼前的事件。');
	const offer = ieltsAt(prev, region);
	if (!offer) return fail(prev, '这里没有雅思考点。');
	if (offer.blocked) return fail(prev, offer.blocked);
	const s = clone(prev);
	s.cash -= offer.fee; // 先交钱：途中晕倒不退
	if (applyEffect(s, { minutes: R.ielts.minutes, needs: { energy: -20, fun: -10 } }, region)) return collapsedResult(s);
	const up = roll(s) < offer.chance && s.visa.ielts < 9;
	const base = s.visa.ielts || R.startIelts;
	s.visa.ielts = up ? Math.min(9, base + 0.5) : base;
	const msg = up ? `雅思考了 ${s.visa.ielts} 分，比上次高！` : `雅思这次 ${s.visa.ielts} 分，没涨。`;
	log(s, msg);
	return { ok: true, state: s, msg };
}

/** 签证过期时不能做的动作；返回原因 */
export function visaWorkBlocked(s: PlayerState, a: { t: string; op?: string; id?: string; venue?: string }): string | undefined {
	if (canWork(s)) return undefined;
	// 真实地点：打上班卡要合法工作；已经打了卡（签证有效时打的）照样能打下班卡，不然卡会一直挂着（合并 main 后复核）
	const clockOut = a.t === 'venue' && a.op === 'work' && !!s.clockIn && s.clockIn.venue === a.venue;
	const work = (a.t === 'job' && (a.op === 'apply' || a.op === 'work')) || (a.t === 'activity' && !!a.id && VISA_GIGS.includes(a.id)) || (a.t === 'venue' && a.op === 'work' && !clockOut);
	return work ? VISA_EXPIRED_MSG : undefined;
}

/**
 * 动作结算后的签证收尾（原地修改 after，after 是 applyAction 新建的存档）：
 * 上了一天清单职业的班就记一天经验（担保签证另记担保天数）；签证课程上满课次毕业；快到期提醒一次；过期改状态。
 * 返回要追加到提示里的话（没有为空串）。
 * worked 为 false 表示这次动作途中晕倒、班没上完：不记经验和担保天数（workShift 在晕倒前就写了 workDay，光看 workDay 分不出来）；
 * 毕业、到期提醒、过期照常结算（晕倒住院会跨时间，可能正好跨过毕业日或到期日）。
 */
export function settleVisa(before: PlayerState, after: PlayerState, worked = true, a?: { t: string; id?: string }): string {
	const v = after.visa;
	if (v.kind === 'none' || v.kind === 'pr') return '';
	const notes: string[] = [];
	// 第二十六轮 U8：持打工度假签证时，在指定地区做了指定工作（职业上班、农场采摘之类的零工）记一天；同一天只记一次
	if (worked && v.kind === 'whm' && before.visa.kind === 'whm') {
		const shift = !!after.job && after.workDay > before.workDay ? WHM_CAREER_WORK[after.job.career] : undefined;
		const gig = a?.t === 'activity' && a.id && after.clock > before.clock ? WHM_ACTIVITY_WORK[a.id] : undefined;
		const day = dayOf(before.clock);
		const w = whmOf(after);
		if ((whmCounts(shift, before.loc) || whmCounts(gig, before.loc)) && w.last !== day && w.year > 0) {
			after.whm = { ...w, days: Math.min(999, w.days + 1), last: day };
			const need = whmNeed(w.year);
			if (w.year < WHM_RULES.maxYears && after.whm.days === need) {
				notes.push(`🎒 指定工作满 ${need} 天，可以续签打工度假签证了`);
				log(after, `打工度假签证的指定工作做满 ${need} 天了，可以在「我」页申请续签第 ${w.year + 1} 年。`);
			}
		}
	}
	if (worked && after.job && after.workDay > before.workDay) {
		const o = occupationFor(after.job.career, after.job.level);
		if (o) {
			v.exp += 1;
			v.occ = o.career;
			after.visaExp[o.career] = (after.visaExp[o.career] ?? 0) + 1;
		}
		if (v.kind === 'sponsored' && v.sponsor && v.sponsor.career === after.job.career) v.sponsor.days += 1;
	}
	const today = dayOf(after.clock);
	// 第二十六轮 U2：签证课程上满课次才毕业（以前到结课日自动发学历，不上课也拿本科）。学历课程在 studyProgram 里记进 certs，这里补签证这边
	const vc = visaCourse(after);
	if (v.course && vc && vc.left === 0) {
		const award = v.course.award;
		if (award === 'master' || v.degree !== 'master') v.degree = award;
		if (!after.certs.includes(award)) after.certs = [...after.certs, award];
		const name = award === 'master' ? '硕士' : '本科';
		v.course = null;
		after.visaCourseEnd = -1;
		notes.push(`🎓 ${name}毕业了！`);
		log(after, `${name}毕业了，可以申请下一步签证。`);
	}
	if (isTemporary(v.kind)) {
		const left = v.until - today;
		if (left < 0) {
			v.kind = 'expired';
			v.until = -1;
			notes.push('⛔ 签证过期了，不能再工作');
			log(after, '签证过期了：不能工作，去「我」页重新申请签证。');
		} else if (left <= R.warnDays && !v.warned) {
			v.warned = true;
			notes.push(`⏳ 签证还有 ${left} 天到期`);
			// 课没上完时说清楚能申请延期（第二十六轮 U2）
			log(after, (vc?.left ?? 0) > 0 && v.kind === 'student'
				? `${getVisaKind(v.kind).name}还有 ${left} 天到期，${vc!.program.name}还差 ${vc!.left} 次课：可以在「我」页申请延期接着读。`
				: `${getVisaKind(v.kind).name}还有 ${left} 天到期，记得申请下一步。`);
		}
	}
	return notes.join('；');
}
