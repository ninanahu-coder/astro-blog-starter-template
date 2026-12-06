// 签证存档字段（第 43 批）：新建角色的初始值和不可信存档的清洗。
// 只依赖数据表，不依赖 engine.ts（character.ts 要用它，避免循环引用）。规范见 docs/earth-game/save-sync.md §5。
import { PROGRAMS } from '../data/education.ts';
import { OCCUPATIONS, VISA_KINDS, VISA_RULES, WHM_RULES, type VisaKind } from '../data/visas.ts';
import type { PlayerState, VisaState, WhmState } from './types.ts';

const KINDS = new Set<VisaKind>(VISA_KINDS.map((k) => k.id));
const DEGREES = ['none', 'bachelor', 'master'] as const;

/** 背包客的打工度假签证（第二十六轮 U8）：第一年，从 day 起一个签证年 */
function whmVisa(day: number, until = day + VISA_RULES.daysPerYear): VisaState {
	return {
		kind: 'whm', until, since: day,
		// 和留学生一样按「拿到签证那天 startAge 岁」倒推第 0 天的年龄，老存档迁移时不会一读档就超龄
		age0: WHM_RULES.startAge - Math.floor(day / VISA_RULES.daysPerYear),
		ielts: WHM_RULES.startIelts, degree: 'none', course: null,
		exp: 0, occ: null, sponsor: null, expAt: 0, had: ['whm'], warned: false,
	};
}

/** 出身对应的开局签证：留学生持学生签证，背包客持打工度假签证（第二十六轮 U8），其余出身不走签证路线 */
export function newVisa(origin: string, day: number): VisaState {
	if (origin === 'backpacker') return whmVisa(day);
	if (origin !== 'student') return noneVisa();
	const end = day + VISA_RULES.startCourseDays;
	return {
		kind: 'student', until: end + VISA_RULES.courseTailDays, since: day,
		// 年龄按「拿到这份签证那天 22 岁」倒推第 0 天的年龄：老存档在第几百天补签证也不会一读档就超龄（合并 main 后复核）
		// age0 可以小于 16 甚至为负：它只是倒推出来的「第 0 天」年龄，真正显示和判断用的是 visaAge
		age0: VISA_RULES.startAge - Math.floor(day / VISA_RULES.daysPerYear),
		ielts: VISA_RULES.startIelts, degree: 'none', course: { end, award: 'bachelor' },
		exp: 0, occ: null, sponsor: null, expAt: 0, had: ['student'], warned: false,
	};
}

const noneVisa = (): VisaState => ({ kind: 'none', until: -1, since: 0, age0: 0, ielts: 0, degree: 'none', course: null, exp: 0, occ: null, sponsor: null, expAt: 0, had: [], warned: false });

const int = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(Math.max(lo, Math.min(hi, v))) : d);
const careerId = (v: unknown, careers: ReadonlySet<string>) => (typeof v === 'string' && careers.has(v) ? v : null);

/**
 * 清洗存档里的 visa（不可信）。旧存档没有这个字段：按出身补一份「从今天起」的开局签证，
 * 留学生老玩家不会一读档就过期。任何输入都不抛异常；幂等。
 * day：存档的游戏日（dayOf(clock)），careers：已知职业 id。
 */
export function cleanVisa(raw: unknown, origin: string, day: number, careers: ReadonlySet<string>): VisaState {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return newVisa(origin, day);
	const r = raw as Record<string, unknown>;
	const kind = typeof r.kind === 'string' && KINDS.has(r.kind as VisaKind) ? (r.kind as VisaKind) : null;
	if (!kind) return newVisa(origin, day);
	if (kind === 'none') return noneVisa();
	const max = 1e7;
	const temp = kind !== 'pr' && kind !== 'expired';
	const c = r.course as Record<string, unknown> | null | undefined;
	const course = kind === 'student' && c && typeof c === 'object' && (c.award === 'bachelor' || c.award === 'master') && typeof c.end === 'number' && Number.isFinite(c.end)
		? { end: int(c.end, 0, max, 0), award: c.award as 'bachelor' | 'master' } : null;
	const sp = r.sponsor as Record<string, unknown> | null | undefined;
	const spCareer = kind === 'sponsored' && sp && typeof sp === 'object' ? careerId(sp.career, careers) : null;
	const exp = int(r.exp, 0, max, 0);
	const ielts = typeof r.ielts === 'number' && Number.isFinite(r.ielts) ? Math.round(Math.max(0, Math.min(9, r.ielts)) * 2) / 2 : 0;
	return {
		kind,
		until: temp ? int(r.until, 0, max, day) : -1,
		since: int(r.since, 0, max, 0),
		age0: int(r.age0, -100_000, 80, VISA_RULES.startAge),
		ielts,
		degree: DEGREES.includes(r.degree as never) ? (r.degree as VisaState['degree']) : 'none',
		course,
		exp,
		occ: careerId(r.occ, careers),
		sponsor: spCareer ? { career: spCareer, days: int((sp as Record<string, unknown>).days, 0, max, 0) } : null,
		expAt: Math.min(exp, int(r.expAt, 0, max, 0)),
		had: Array.isArray(r.had) ? [...new Set(r.had.filter((k): k is VisaKind => typeof k === 'string' && KINDS.has(k as VisaKind)))].slice(0, 16) : [],
		warned: r.warned === true,
	};
}

/**
 * 新顶层字段 visaExp 的不可信输入清洗。旧档把全部总经验给最后一个职业，不追溯削弱旧资格。
 * 各项和小于 visa.exp 时，差额补给 visa.occ；和大于总数时重建，保证幂等和回滚后自愈。
 */
export function cleanVisaExp(raw: unknown, visa: VisaState, careers: ReadonlySet<string>): Record<string, number> {
	const allowed = new Set(OCCUPATIONS.map((o) => o.career).filter((id) => careers.has(id)));
	const out: Record<string, number> = {};
	if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
		for (const key of Object.keys(raw).slice(0, 16)) {
			if (!Object.hasOwn(raw, key) || !allowed.has(key)) continue;
			const value = (raw as Record<string, unknown>)[key];
			if (typeof value !== 'number' || !Number.isFinite(value)) continue;
			out[key] = Math.floor(Math.max(0, Math.min(visa.exp, value)));
		}
	}
	let sum = Object.values(out).reduce((a, b) => a + b, 0);
	const occ = visa.occ && allowed.has(visa.occ) ? visa.occ : null;
	if (sum > visa.exp) return occ && visa.exp ? { [occ]: visa.exp } : {};
	if (sum < visa.exp && occ) out[occ] = (out[occ] ?? 0) + visa.exp - sum;
	sum = Object.values(out).reduce((a, b) => a + b, 0);
	return sum === visa.exp ? out : occ && visa.exp ? { [occ]: visa.exp } : {};
}

/**
 * 签证课程绑定学历课程（第二十六轮 U2）的清洗和旧存档迁移。sanitizeState 在 out 建好之后调用，返回要覆盖的四个字段（不改入参）。
 * - visaCourseEnd 和 visa.course.end 对得上：已经绑定过，原样返回（幂等）。
 * - 对不上（旧存档没有这个字段，或旧代码开了一门新课程）：按课程已过的时间折算已上课次（向上取整，不让玩家吃亏），
 *   和学历课程里已经上过的取较大的；折算满了当场毕业（记学历）；没满时，剩下的课按每次 extend.daysPerSession 天留够时间，
 *   结课日和签证到期日只往后推、不提前，避免一读档就因为课上不完而过期。
 * - 计时器时代已经发下来的学历（visa.degree、certs 里的 bachelor）不动。
 * day：存档的游戏日（dayOf(clock)）。
 */
export function bindVisaCourse(raw: unknown, s: Pick<PlayerState, 'visa' | 'study' | 'certs'>, day: number): Pick<PlayerState, 'visa' | 'study' | 'certs' | 'visaCourseEnd'> {
	// 计时器时代签证课程读出来的硕士只记在 visa.degree：补进 certs（本科当时就补过），证件夹和学历判断两边一致。幂等
	if (s.visa.degree === 'master' && !s.certs.includes('master')) s = { ...s, certs: [...s.certs, 'master'] };
	const c = s.visa.course;
	if (!c) return { visa: s.visa, study: s.study, certs: s.certs, visaCourseEnd: -1 };
	if (raw === c.end) return { visa: s.visa, study: s.study, certs: s.certs, visaCourseEnd: c.end };
	const p = PROGRAMS.find((x) => x.award === c.award);
	if (!p) return { visa: s.visa, study: s.study, certs: s.certs, visaCourseEnd: c.end };
	const R = VISA_RULES;
	const total = c.award === 'master' ? R.masterCourseDays : R.startCourseDays;
	const elapsed = Math.max(0, Math.min(total, day - (c.end - total)));
	const had = s.study[p.id];
	const n = Math.min(p.sessions, Math.max(had?.n ?? 0, Math.ceil((elapsed / total) * p.sessions)));
	const study = { ...s.study, [p.id]: { n, day: had?.day ?? -1 } };
	if (n >= p.sessions || s.certs.includes(c.award)) {
		const certs = s.certs.includes(c.award) ? s.certs : [...s.certs, c.award];
		const degree = c.award === 'master' || s.visa.degree !== 'master' ? c.award : s.visa.degree;
		return { visa: { ...s.visa, degree, course: null }, study, certs, visaCourseEnd: -1 };
	}
	const end = Math.max(c.end, day + (p.sessions - n) * R.extend.daysPerSession);
	const temp = s.visa.kind === 'student';
	const visa: VisaState = { ...s.visa, course: { end, award: c.award }, until: temp ? Math.max(s.visa.until, end + R.courseTailDays) : s.visa.until };
	return { visa, study, certs: s.certs, visaCourseEnd: end };
}

/** 没拿过打工度假签证 */
export const noWhm = (): WhmState => ({ year: 0, days: 0, last: -1, end: -1 });

/** 新角色的打工度假进度：开局签证是打工度假签证时记第一年 */
export const newWhm = (visa: VisaState): WhmState => (visa.kind === 'whm' ? { year: 1, days: 0, last: -1, end: visa.until } : noWhm());

/**
 * 打工度假签证（第二十六轮 U8）的清洗和旧存档迁移。sanitizeState 在 out 建好之后调用，返回要覆盖的 visa 和 whm（不改入参）。幂等。
 * - raw 是对象：逐项钳制。year 0 时其余归零；visa 不是 whm、也不是过期时 end 记 −1（已经换成别的签证）。
 * - raw 缺失或坏（旧存档）：
 *   - 背包客、签证还是 none（v158 及以前背包客不走签证）：迁移成打工度假第一年。不知道老玩家来了多少天算「签证日」，
 *     按「第 0 天落地」折算剩余：还剩 daysPerYear − day 天，但至少 migrateMinDays 天，保证不会一迁移就过期或马上到期；
 *     以前在农场做的工不补记（当时没有按地点记录）。
 *   - 已经是 whm（cleanVisa 按出身新开的，或者别的路径）：按这张签证记第一年。
 *   - 其他：没拿过。
 * - 来回部署：不认识 whm 的旧代码会把 visa.kind 'whm' 当坏数据换成 none，但 whm 字段原样带回来。这时 end ≥ 0，
 *   按 end 恢复这张打工度假签证（已经过了 end 就是过期）。
 * day：存档的游戏日。
 */
export function bindWhm(raw: unknown, s: Pick<PlayerState, 'visa' | 'origin'>, day: number): Pick<PlayerState, 'visa' | 'whm'> {
	const R = VISA_RULES;
	const ok = !!raw && typeof raw === 'object' && !Array.isArray(raw);
	if (!ok) {
		if (s.origin === 'backpacker' && s.visa.kind === 'none') {
			const visa = whmVisa(day, day + Math.max(WHM_RULES.migrateMinDays, R.daysPerYear - day));
			return { visa, whm: newWhm(visa) };
		}
		return { visa: s.visa, whm: newWhm(s.visa) };
	}
	const o = raw as Record<string, unknown>;
	const year = int(o.year, 0, WHM_RULES.maxYears, 0);
	if (!year) return { visa: s.visa, whm: newWhm(s.visa) };
	let end = int(o.end, -1, 1e7, -1);
	let visa = s.visa;
	if (visa.kind === 'whm') end = visa.until;
	else if (visa.kind === 'none' && s.origin === 'backpacker' && end >= 0) {
		// 来回部署回来：恢复这张打工度假签证（年龄、雅思等丢了的按开局值补）
		visa = end >= day ? { ...whmVisa(Math.max(0, end - R.daysPerYear), end), had: ['whm'] } : { ...whmVisa(Math.max(0, end - R.daysPerYear), end), kind: 'expired', until: -1 };
	} else if (visa.kind !== 'expired') end = -1;
	return { visa, whm: { year, days: int(o.days, 0, 999, 0), last: int(o.last, -1, 1e7, -1), end } };
}
