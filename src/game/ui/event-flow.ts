// 事件弹窗的流程文案（只读，不改任何规则）：
// - 选完以后告诉玩家检定 / 运气的结果，而不只是一段文字；
// - 结果解锁了后续事件（链式事件，见 docs/earth-game/event-engine.md §3.3）时，给一句「这事还没完」的提示，说在哪、什么时候、几天内，不剧透标题；
// - 今天页列出还没发生的后续，免得玩家忘了。
// 这个模块按需下载、不进首屏，所以不直接引用事件、天气这些数据（那样会把它们拆成单独的包，首屏反而变大）：
// 页面把已经加载的数据作为 FlowData 传进来。
import type { EventChoice, GameEvent, PlayerState, Region } from '../core/types.ts';

/** 页面已经有的数据：事件、真实地点类型、天气、季节、能力名 */
export interface FlowData {
	events: readonly GameEvent[];
	venueTypes: readonly { id: string; name: string }[];
	weathers: readonly { id: string; name: string }[];
	seasons: readonly { id: string; name: string }[];
	skills: Record<string, { name: string; icon: string }>;
}

const DAY = 1440;
const PERIOD_NAME: Record<string, string> = { dawn: '清晨', day: '白天', dusk: '傍晚', night: '夜里' };

export interface Verdict {
	/** 显示在结果页的一句：「💬 魅力检定 · 成功」「运气不错，没被查到」 */
	text: string;
	good: boolean;
}

/**
 * 这次选择是成功还是失败。服务端只回结果文字（后面可能接着法律后果），所以按文字开头对上 ok / fail；
 * 两段文字一样、或者选项本来就没有检定和风险时，返回 null（不显示）。
 */
export function choiceVerdict(data: FlowData, choice: EventChoice | undefined, msg: string): Verdict | null {
	if (!choice?.fail || (!choice.check && choice.risk === undefined)) return null;
	const okHit = msg.startsWith(choice.ok.text);
	const failHit = msg.startsWith(choice.fail.text);
	if (okHit === failHit) {
		// 一段是另一段的开头时，取更长的那段
		if (!okHit || choice.ok.text.length === choice.fail.text.length) return null;
	}
	const failed = failHit && (!okHit || choice.fail.text.length > choice.ok.text.length);
	if (choice.check) {
		const m = data.skills[choice.check.skill] ?? { icon: '', name: choice.check.skill };
		return { text: `${m.icon} ${m.name}检定 · ${failed ? '没过' : '成功'}`, good: !failed };
	}
	return failed ? { text: '这次运气不好', good: false } : { text: '运气不错，没出事', good: true };
}

const join = (xs: string[]) => (xs.length > 3 ? `${xs.slice(0, 3).join('、')}等地` : xs.join('、'));

/** 后续事件会在哪里、什么时候出现：只说条件，不说标题和内容 */
export function followupWhere(data: FlowData, ev: GameEvent, region: Region): string {
	const parts: string[] = [];
	const when = [
		ev.seasons?.length ? ev.seasons.map((s) => data.seasons.find((x) => x.id === s)?.name ?? s).join('、') + '天' : '',
		ev.weather?.length ? ev.weather.map((w) => data.weathers.find((x) => x.id === w)?.name ?? w).join('或') + '的日子' : '',
		ev.periods?.length ? ev.periods.map((p) => PERIOD_NAME[p] ?? p).join('或') : '',
		ev.hours ? `${ev.hours[0]}–${ev.hours[1] % 24} 点` : '',
	].filter(Boolean);
	if (when.length) parts.push(when.join('、'));
	if (ev.shift) parts.push('在现在这份工作上完一个班'); // 上班事件（第三十一轮）：不按到达哪里算；辞职、跳槽后这类后续会作废（engine.ts 的 leaveJob）
	else if (ev.locs?.length) {
		const names = ev.locs.map((id) => region.locations.find((l) => l.id === id)?.name).filter((x): x is string => !!x);
		parts.push(names.length ? `去${join(names)}` : '去合适的地方');
	} else if (ev.venueTypes?.length) {
		const names = ev.venueTypes.map((id) => data.venueTypes.find((v) => v.id === id)?.name ?? id);
		parts.push(`在真实的${join(names)}做事`);
	} else if (ev.tags?.length || ev.kinds?.length) parts.push('去合适的地方');
	else parts.push('到下一个地方');
	return parts.join('，') + '时';
}

export interface Followup {
	id: string;
	/** 「傍晚去弗里曼特尔时」 */
	where: string;
	/** 还剩几天（不写 unlockDays 的没有期限，为 null）；0 表示今天最后一天 */
	daysLeft: number | null;
}

function toFollowup(data: FlowData, id: string, at: number, clock: number, region: Region): Followup | null {
	const ev = data.events.find((e) => e.id === id);
	if (!ev) return null;
	const daysLeft = ev.unlockDays === undefined ? null : Math.max(0, Math.floor((at + ev.unlockDays * DAY - clock) / DAY));
	if (ev.unlockDays !== undefined && clock - at > ev.unlockDays * DAY) return null; // 已经过期，引擎不会再出
	return { id, where: followupWhere(data, ev, region), daysLeft };
}

/** 这一步刚解锁的后续（之前没有、现在有） */
export function newFollowups(data: FlowData, before: PlayerState, after: PlayerState, region: Region): Followup[] {
	const was = before.evMem?.open ?? {};
	return Object.entries(after.evMem?.open ?? {})
		.filter(([id]) => !(id in was))
		.map(([id, at]) => toFollowup(data, id, at, after.clock, region))
		.filter((x): x is Followup => !!x);
}

/** 现在还挂着、没过期的全部后续，最早解锁的在前 */
export function openFollowups(data: FlowData, state: PlayerState, region: Region): Followup[] {
	return Object.entries(state.evMem?.open ?? {})
		.sort((a, b) => a[1] - b[1])
		.map(([id, at]) => toFollowup(data, id, at, state.clock, region))
		.filter((x): x is Followup => !!x);
}

/** 一条后续的说明文字 */
export function followupText(f: Followup): string {
	const due = f.daysLeft === null ? '' : f.daysLeft === 0 ? '（今天之内）' : `（${f.daysLeft} 天内）`;
	return `${f.where}，可能会接着发生${due}`;
}

/** 今天页的「还没完的事」卡片；没有就返回空串 */
export function followupCard(data: FlowData, state: PlayerState, region: Region, esc: (v: unknown) => string): string {
	const list = openFollowups(data, state, region);
	if (!list.length) return '';
	return `<section class="card followups" aria-labelledby="fu-title"><h3 id="fu-title">还没完的事</h3><ul>${list
		.map((f) => `<li>📌 ${esc(followupText(f))}</li>`)
		.join('')}</ul></section>`;
}
