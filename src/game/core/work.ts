// 上班这条线的规则（第三十一轮，设计见 docs/earth-game/work-events.md）：表现几率、加班费、谈薪、事件改关系。
// 纯函数，不引用 engine.ts（引擎引用它）；会改 state 的只有 addRelation，调用方传入的是引擎新建的对象。
import { CAREERS, OVERTIME_MULT, PAY_REVIEW, SHIFT_DC, SHIFT_FORM } from '../data/careers.ts';
import { checkScore, type CheckBreakdown } from './attributes.ts';
import { efficiency } from './formulas.ts';
import { wageSplit } from './tax.ts';
import { dayOf } from './time.ts';
import type { GameEvent, Job, PayTalk, PlayerState, ShiftRule, SkillKey } from './types.ts';

// ---------- 这一班表现好的几率 ----------
/** 身体状态扣的检定分（≤ 0）：健康和疲劳两个系数来自 efficiency()；心情已经在 checkScore 里，不重复算 */
export function shiftForm(state: PlayerState): number {
	const e = efficiency(state);
	const body = Math.round((1 - e.health * e.fatigue) * SHIFT_FORM.body);
	const hungry = state.needs.hunger < SHIFT_FORM.hungryBelow ? SHIFT_FORM.hungry : 0;
	return -(body + hungry) || 0; // 不返回 -0
}

export interface ShiftOdds extends CheckBreakdown {
	/** 身体状态（≤ 0） */
	form: number;
	dc: number;
	/** 表现好的几率 0–1 */
	p: number;
}

/** 现在去上一个班，表现好的几率和拆开的各项。引擎结算和工作卡显示用的是同一个函数 */
export function shiftOdds(state: PlayerState, skill: SkillKey, level: number): ShiftOdds {
	const c = checkScore(state, skill);
	const form = shiftForm(state);
	const total = c.total + form;
	const dc = SHIFT_DC[Math.min(level, SHIFT_DC.length - 1)];
	return { ...c, form, total, dc, p: Math.max(0, Math.min(1, (total + 60 - dc) / 60)) };
}

// ---------- 谈薪 ----------
const topLevel = (job: Job) => job.level === (CAREERS.find((c) => c.id === job.career)?.levels.length ?? 0) - 1;

type Talker = Pick<PlayerState, 'job' | 'payTalk'>;

/** 现在这份工作的谈薪记录；换过职业、换过城市、重新应聘、升过职的都对不上，当没谈过（null） */
export function talkOf(s: Talker): PayTalk | null {
	const { job, payTalk: t } = s;
	return job && t && t.career === job.career && t.loc === job.loc && t.shifts <= job.shifts ? t : null;
}

/** 在现在这份工作上谈成过几次加薪 */
export const raisesOf = (s: Talker): number => talkOf(s)?.raise ?? 0;

/** 谈成的加薪比例：只对现在这份工作生效 */
export const raiseRate = (s: Talker, careerId: string): number => (s.job?.career === careerId ? raisesOf(s) * PAY_REVIEW.step : 0);

/** 离下次谈薪还差几个表现好的班，0 表示这个班上完就谈；没到最高职位、或者加薪已经到头时为 null */
export function reviewLeft(s: Talker): number | null {
	if (!s.job || !topLevel(s.job) || raisesOf(s) >= PAY_REVIEW.max) return null;
	return Math.max(0, PAY_REVIEW.good - (s.job.good - (talkOf(s)?.good ?? 0)));
}

// ---------- 上班事件 ----------
/** 这份工作符不符合事件的条件（职业、等级） */
export const shiftFits = (rule: ShiftRule, job: Job): boolean => (!rule.careers || rule.careers.includes(job.career)) && (!rule.levels || rule.levels.includes(job.level));

/** 这个事件最多要加几分钟班（没有为 0） */
export const needsOvertime = (ev: GameEvent): number => Math.max(0, ...ev.choices.flatMap((c) => [c.ok.job?.overtime ?? 0, c.fail?.job?.overtime ?? 0]));

type PayOf = (s: PlayerState, career: string, level: number) => number;

/** 平时每分钟多少工资（没扣税）；没有工作时为 null。payOf 由引擎传 careerPay（避免循环引用） */
function minuteRate(state: PlayerState, payOf: PayOf): number | null {
	const job = state.job;
	const c = job ? CAREERS.find((x) => x.id === job.career) : undefined;
	return job && c ? payOf(state, job.career, job.level) / c.minutes : null;
}

/** 加班费：平时时薪 × OVERTIME_MULT，再按正常工资预扣税。没有工作时为 null */
export function overtimeOf(state: PlayerState, minutes: number, payOf: PayOf): { minutes: number; pay: number; net: number; withheld: number } | null {
	const rate = minuteRate(state, payOf);
	if (rate === null) return null;
	const pay = Math.round(rate * minutes * OVERTIME_MULT);
	return { minutes, pay, ...wageSplit(state, pay) };
}

/** 按平时时薪多拿（正）或少拿（负）几个小时的工资：税也跟着多扣、少扣，所以三个数同号。没有工作时为 null */
export function wageHoursOf(state: PlayerState, hours: number, payOf: PayOf): { pay: number; net: number; withheld: number } | null {
	const rate = minuteRate(state, payOf);
	if (rate === null) return null;
	const pay = Math.round(rate * 60 * Math.abs(hours));
	const w = wageSplit(state, pay);
	const sign = hours < 0 ? -1 : 1;
	return { pay: sign * pay, net: sign * w.net, withheld: sign * w.withheld };
}

/** 接在上班结果后面的那一句。界面马上弹出这件事时，用同一个函数把它从结果里去掉（后面接着的心愿、主线、签证提醒要留着） */
export const shiftNote = (ev: GameEvent): string => ` 收工前：${ev.icon} ${ev.title}。`;

/** 事件改变和 NPC 的关系：没认识过的从陌生人算起；记一次来往，关系不会马上开始变淡。剧情门槛留到下次见面时触发 */
export function addRelation(state: PlayerState, npc: string, n: number): void {
	const old = state.relations[npc] ?? { score: 0, last: {}, seen: [], known: [] };
	state.relations[npc] = { ...old, score: Math.max(-100, Math.min(100, old.score + n)), last: { ...old.last, event: dayOf(state.clock) } };
}
