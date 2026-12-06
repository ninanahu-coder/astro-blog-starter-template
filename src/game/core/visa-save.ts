// 签证存档字段（第 43 批）：新建角色的初始值和不可信存档的清洗。
// 只依赖数据表，不依赖 engine.ts（character.ts 要用它，避免循环引用）。规范见 docs/earth-game/save-sync.md §5。
import { PROGRAMS } from '../data/education.ts';
import { OCCUPATIONS, VISA_KINDS, VISA_RULES, type VisaKind } from '../data/visas.ts';
import type { PlayerState, VisaState } from './types.ts';

const KINDS = new Set<VisaKind>(VISA_KINDS.map((k) => k.id));
const DEGREES = ['none', 'bachelor', 'master'] as const;

/** 出身对应的开局签证：只有留学生走签证路线 */
export function newVisa(origin: string, day: number): VisaState {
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
