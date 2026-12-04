// 今日日程的界面判断（v123）：折叠时的一句话摘要、每行能直接点的下一步、什么时候自动展开、会错过上班时的二次确认、顶栏的熬夜提示。
// 纯 UI 判断：不执行动作，也不替代服务端结算（上班窗口、住处、车能不能睡，最终仍由引擎把关）。设计见 docs/earth-game/time-sleep.md §3.2.1。
import { getVehicle } from '../core/engine.ts';
import { shiftConflict, shiftStatus, type AgendaItem } from '../core/schedule.ts';
import { awakeMinutes, debtNow, minutesToLate, nightStart } from '../core/sleep.ts';
import { hourOf } from '../core/time.ts';
import { CAREERS } from '../data/careers.ts';
import { SLEEP } from '../data/sleep.ts';
import type { PlayerState } from '../core/types.ts';

/** 一行日程上的按钮：label 是按钮字，data 是按钮的 data-* 属性（交给页面现有的点击处理） */
export interface RowAction {
	label: string;
	data: Record<string, string>;
}

/** 离熬夜还剩多少分钟以内，就把「去睡」放到日程上（待平衡） */
export const SLEEP_SOON_MIN = 120;
/** 离开工还有多少分钟以内，日程自动展开（待平衡） */
export const SHIFT_SOON_MIN = 60;

const hours = (min: number) => Math.round((min / 60) * 10) / 10;
const homeHere = (s: PlayerState) => !!s.home && s.home.loc === s.loc && !s.flatshare?.sublet;

/** 该不该提醒去睡：快熬夜了、已经在熬，或者还欠着觉 */
export function sleepDue(s: PlayerState): boolean {
	return minutesToLate(s) <= SLEEP_SOON_MIN || debtNow(s) > 0;
}

/** 日程某一行的下一步。没有合适的就不给按钮 */
export function agendaAction(item: AgendaItem, s: PlayerState): RowAction | undefined {
	if (item.kind === 'work') {
		const job = s.job;
		if (!job || (item.status !== 'now' && item.status !== 'later')) return undefined;
		if (job.loc !== s.loc) return { label: '去上班的地方', data: { loc: job.loc } };
		return item.status === 'now' ? { label: '上班', data: { job: 'work' } } : undefined;
	}
	if (!sleepDue(s)) return undefined;
	if (homeHere(s)) {
		// 白天欠觉：先补个觉；夜里或者在熬夜：整觉
		const nap = !nightStart(s.clock) && minutesToLate(s) > 0;
		return nap ? { label: `补觉 ${SLEEP.napMinutes / 60} 小时`, data: { home: 'nap' } } : { label: '回家睡觉', data: { home: 'sleep' } };
	}
	if (getVehicle(s.vehicle)?.sleep) return { label: '在车里睡', data: { veh: 'sleep' } };
	if (s.home && s.home.loc !== s.loc) return { label: '回住处', data: { loc: s.home.loc } };
	return undefined;
}

/** 折叠时标题后面的一句话：上班到了哪一步 + 醒了多久 / 熬夜 / 欠觉 */
export function agendaSummary(items: AgendaItem[], s: PlayerState): string {
	const parts: string[] = [];
	const work = items.find((i) => i.kind === 'work');
	if (work) {
		const word: Record<AgendaItem['status'], string> = { done: '今天的班上完了', now: '现在能开工', later: `${work.when}`, missed: '今天的班错过了', blocked: '今天上不了班' };
		parts.push(word[work.status]);
	}
	const late = minutesToLate(s);
	const debt = debtNow(s);
	parts.push(late > 0 ? `醒了 ${hours(awakeMinutes(s))} 小时` : '在熬夜');
	if (debt > 0) parts.push(`欠觉 ${debt} 小时`);
	return parts.join(' · ');
}

/** 有要紧事时日程自动展开：现在能开工、一小时内要开工、在熬夜、欠觉多到会挂坏心情 */
export function agendaUrgent(s: PlayerState): boolean {
	const st = shiftStatus(s);
	if (st === 'now') return true;
	const c = s.job && CAREERS.find((x) => x.id === s.job!.career);
	if (st === 'later' && c && c.start[0] < c.start[1]) {
		const until = c.start[0] * 60 - ((s.clock % 1440) + 1440) % 1440;
		if (until > 0 && until <= SHIFT_SOON_MIN) return true;
	}
	return minutesToLate(s) === 0 || debtNow(s) >= SLEEP.debtMoodletAt;
}

/**
 * 做一件要 minutes 分钟的事会错过今天的班时，给一句二次确认（不会错过返回 undefined）。
 * 熬夜只在列表里提醒，不弹确认：玩家常常就是想玩通宵，弹窗太烦。
 */
export function missShiftConfirm(s: PlayerState, minutes: number, label: string): string | undefined {
	const w = shiftConflict(s, minutes);
	return w ? `${label}要 ${hours(minutes)} 小时，${w}。仍要继续吗？` : undefined;
}

/** 顶栏时间后面的熬夜提示：醒着没超过上限返回空串；凌晨 0–5 点再补一句「该睡了」 */
export function lateNote(s: PlayerState): string {
	if (minutesToLate(s) > 0) return '';
	const h = hourOf(s.clock);
	return `熬夜中，已醒 ${hours(awakeMinutes(s))} 小时${h >= 0 && h < 5 ? '，该睡了' : ''}`;
}
