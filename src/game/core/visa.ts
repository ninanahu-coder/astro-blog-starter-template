// 留学生签证工时：纯函数，只读数据和 PlayerState（logWork 原地修改调用方已经复制的存档）。
// 规则和现实出处见 data/education.ts 的 VISA 注释和 docs/earth-game/education-career.md 第 3 节。
import { PROGRAMS, VISA, VISA_COURSE } from '../data/education.ts';
import { dayOf } from './time.ts';
import type { PlayerState, ProgramDef } from './types.ts';

// ---------- 签证状态（签证路线，第 43 批，合并 main 时从 core/immigration.ts 挪过来：engine 的上班、零工判断也要用） ----------
type VisaKindLike = NonNullable<PlayerState['visa']>['kind'];
/** 会到期的临时签证 */
export const isTemporary = (k: VisaKindLike) => k === 'whm' || k === 'student' || k === 'graduate' || k === 'graduate2' || k === 'sponsored' || k === 'regional';

/** 还剩几天到期（到期日当天算 0）；不会到期、或老存档没有签证记录时返回 null */
export function daysLeft(s: PlayerState): number | null {
	return s.visa && isTemporary(s.visa.kind) ? s.visa.until - dayOf(s.clock) : null;
}

/** 实际状态：临时签证过了到期日就算过期（存档里的 kind 要等下一个动作结算时才改） */
export function visaKindNow(s: PlayerState): VisaKindLike {
	const left = daysLeft(s);
	return left !== null && left < 0 ? 'expired' : (s.visa?.kind ?? 'none');
}

/** 现在能不能合法工作。none（本地人等）和 PR 都能；过期不能 */
export const canWork = (s: PlayerState) => visaKindNow(s) !== 'expired';

/**
 * 某个签证记录在第 d 天是否有效（第二十六轮 U3：店铺按天结算时用当时的签证，而不是结算那一刻的）。
 * 过期记录（kind 为 expired）一律无效；临时签证过了到期日（until）无效；none、PR 和老存档没有签证记录的都有效
 */
export function visaValidOn(visa: PlayerState['visa'] | undefined, d: number): boolean {
	if (!visa) return true;
	if (visa.kind === 'expired') return false;
	return !(isTemporary(visa.kind) && d > visa.until);
}

/** 签证过期时的提示（上班、零工、真实地点打卡、应聘都用这一句） */
export const VISA_EXPIRED_MSG = '签证已过期，不能工作。去「我」页重新申请签证。';

/** 游戏时钟所在的「两周」序号 */
export const fortnightOf = (clock: number) => Math.floor(dayOf(clock) / VISA.periodDays);

/** 正在读的学历课程（上过、没上完、最近 inSessionDays 天内上过课） */
export function inSession(state: PlayerState): boolean {
	const today = dayOf(state.clock);
	return PROGRAMS.some((p) => {
		const st = state.study[p.id];
		return !!st && st.n > 0 && st.n < p.sessions && today - st.day <= VISA.inSessionDays;
	});
}

// ---------- 签证课程（第二十六轮 U2）：学生签证在读的本科、硕士绑定 PROGRAMS 里 award 相同的那门学历课程 ----------
export interface VisaCourseProgress {
	program: ProgramDef;
	/** 已上几次（不超过 sessions） */
	done: number;
	/** 还差几次；已经拿到这个学历（certs 里有）算 0 */
	left: number;
}

/** 签证课程绑定的学历课程和进度；没有签证课程（或数据表里找不到对应课程）返回 null */
export function visaCourse(s: PlayerState): VisaCourseProgress | null {
	const c = s.visa?.course;
	if (!c) return null;
	const program = PROGRAMS.find((p) => p.award === c.award);
	if (!program) return null;
	const done = Math.min(program.sessions, Math.max(0, s.study?.[program.id]?.n ?? 0));
	return { program, done, left: s.certs?.includes(c.award) ? 0 : program.sessions - done };
}

/** 签证课程还没上完（还差课次） */
export const visaCourseOpen = (s: PlayerState) => (visaCourse(s)?.left ?? 0) > 0;

/** 这门学历课程是不是签证课程（报名不另查前置学历、按 VISA_COURSE.fee 收学费） */
export const isVisaCourse = (s: PlayerState, p: ProgramDef) => s.visa?.course?.award === p.award;

/** 上一次这门学历课程要交的学费：签证课程的学费申请签证时交过 */
export const programFee = (s: PlayerState, p: ProgramDef) => (isVisaCourse(s, p) ? VISA_COURSE.fee : p.fee);

/**
 * 现在受不受签证工时限制：持学生签证、并且在读学历课程。
 * 合并签证路线（第 43 批，docs/earth-game/visa.md §3.7）后：拿到 485、482、永居之后不再限；老存档没有 visa 字段时按出身判断。
 * 第二十六轮 U2：签证课程没上完的整段时间都算学期内（以前签证课程是计时器，不上课也不限工时）。
 */
export const visaCapped = (state: PlayerState) => (state.visa ? visaKindNow(state) === 'student' : state.origin === VISA.origin) && (inSession(state) || visaCourseOpen(state));

/** 这两周已经算进签证工时的分钟数 */
export const workedMinutes = (state: PlayerState) => (state.workLog.f === fortnightOf(state.clock) ? state.workLog.min : 0);

/** 这两周还能上多少分钟班；不受限制时返回 null */
export function workMinutesLeft(state: PlayerState): number | null {
	return visaCapped(state) ? Math.max(0, VISA.capHours * 60 - workedMinutes(state)) : null;
}

/** 再上 minutes 分钟班会不会超签证工时；会的话返回原因 */
export function visaBlocked(state: PlayerState, minutes: number): string | undefined {
	if (!canWork(state)) return VISA_EXPIRED_MSG; // 签证过期（第 43 批）：上班、雇佣性质的零工都不行，界面提前置灰
	const left = workMinutesLeft(state);
	if (left === null || minutes <= left) return undefined;
	return `学生签证学期内每两周最多打工 ${VISA.capHours} 小时（这两周已打 ${Math.round(workedMinutes(state) / 6) / 10} 小时）`;
}

/** 记一段上班时间（不管受不受限都记，方便中途开始读书时接着算）。原地修改 */
export function logWork(state: PlayerState, minutes: number, clock: number) {
	const f = fortnightOf(clock);
	state.workLog = { f, min: (state.workLog.f === f ? state.workLog.min : 0) + minutes };
}
