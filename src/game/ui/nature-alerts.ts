// 自然现象提醒（玩法见 docs/earth-game/nature.md「提醒」）：还没看过的现象，在你去过的地方（或此刻所在的地方）两天内要出现，弹一句提示。
// 游戏时间由玩家的动作推进，所以「推送」是游戏内的提示条，不是系统通知。
// 每个「现象 + 地点 + 那天」只提醒一次，记在本机；本机存储当不可信数据：只认固定格式的字符串，最多记最近 NATURE_SEEN_MAX 个。
import { getLocation } from '../core/engine.ts';
import { nextWindow, windowsOn } from '../core/nature.ts';
import { hhmm } from '../core/sky.ts';
import { dayOf } from '../core/time.ts';
import type { PlayerState, Region } from '../core/types.ts';
import type { SkyLoc } from '../core/sky.ts';
import { NATURE, type NatureDef } from '../data/nature.ts';

export const NATURE_ALERT_KEY = 'earth.nature-alert.v1';
export const NATURE_SEEN_MAX = 40;
/** 往后看几天（游戏日）：今天、明天、后天 */
export const NATURE_ALERT_DAYS = 2;
const KEY_RE = /^[a-z0-9-]{1,40}@[a-z0-9-]{1,40}@\d{1,7}$/;

export const natureAlertKey = (id: string, loc: string, day: number) => `${id}@${loc}@${day}`;

export function parseNatureSeen(raw: string | null): string[] {
	let v: unknown = null;
	try { v = raw ? JSON.parse(raw) : null; } catch {}
	if (!Array.isArray(v)) return [];
	return [...new Set(v.filter((x): x is string => typeof x === 'string' && KEY_RE.test(x)))].slice(-NATURE_SEEN_MAX);
}

/** 记下一个已提醒的；返回新的列表（原列表不变） */
export function addNatureSeen(seen: string[], key: string): string[] {
	if (!KEY_RE.test(key)) return seen;
	return [...seen.filter((k) => k !== key), key].slice(-NATURE_SEEN_MAX);
}

/**
 * 整段窗口：nextWindow 按游戏日取样，夜里的窗口会在午夜被切成两段。这里往前、往后把相邻的 15 分钟接起来（各最多一天），
 * 返回这一段真正的开始和结束。提醒的去重按真正开始的那天记，所以同一个夜晚过了午夜不会再提醒一次。
 */
export function wholeSpan(def: NatureDef, loc: SkyLoc, span: [number, number]): { start: number; end: number } {
	const days = new Map<number, Set<number>>();
	const open = (t: number) => {
		const d = dayOf(t);
		let w = days.get(d);
		if (!w) days.set(d, (w = new Set(windowsOn(def, loc, d))));
		return w.has(t);
	};
	let start = span[0] - (span[0] % 15);
	while (start - 15 >= span[0] - 1440 && open(start - 15)) start -= 15;
	let end = span[1];
	while (end < span[1] + 1440 && open(end)) end += 15;
	return { start: Math.min(start, span[0]), end };
}

export interface NatureAlert {
	def: NatureDef;
	loc: string;
	locName: string;
	here: boolean;
	/** 那次能看的时间段（游戏时钟）：从现在或开始时起，到整段结束（跨午夜的接起来） */
	span: [number, number];
	/** 这一段真正开始的时刻（可能早于现在） */
	start: number;
	/** 0 今天，1 明天，2 后天 */
	inDays: number;
	key: string;
}

/**
 * 要提醒的现象：还没看过；地点在这张地图上、去过或就是此刻所在的地方；下一次能看的时间在今天到 days 天后之间。
 * 每种现象只取一处（此刻所在的地方优先，其次最早的），按开始时间排。
 */
export function natureAlerts(s: PlayerState, region: Region, days = NATURE_ALERT_DAYS): NatureAlert[] {
	const d0 = dayOf(s.clock);
	const out: NatureAlert[] = [];
	for (const def of NATURE) {
		if (s.nature.seen.includes(def.id)) continue;
		let best: NatureAlert | undefined;
		for (const id of def.locs) {
			const here = id === s.loc;
			if (!here && !((s.visited[id] ?? 0) > 0)) continue;
			const loc = getLocation(region, id);
			if (!loc) continue;
			let span = nextWindow(def, loc, s.clock, days); // 只往后看 days 天
			if (!span) continue;
			let whole = wholeSpan(def, loc, span);
			// 别处已经开始的那段赶不过去：跳过这一段，从它结束后接着找（明天、后天的照样提醒）
			if (!here && whole.start <= s.clock) {
				const left = d0 + days - dayOf(whole.end);
				span = left >= 0 ? nextWindow(def, loc, whole.end, left) : undefined;
				if (!span) continue;
				whole = wholeSpan(def, loc, span);
			}
			const a: NatureAlert = { def, loc: id, locName: loc.name, here, span: [span[0], whole.end], start: whole.start, inDays: dayOf(span[0]) - d0, key: natureAlertKey(def.id, id, dayOf(whole.start)) };
			if (!best || (a.here && !best.here) || (a.here === best.here && a.span[0] < best.span[0])) best = a;
		}
		if (best) out.push(best);
	}
	return out.sort((a, b) => a.span[0] - b.span[0]);
}

/** 第一条还没提醒过的 */
export function nextNatureAlert(s: PlayerState, region: Region, seen: string[]): NatureAlert | undefined {
	return natureAlerts(s, region).find((a) => !seen.includes(a.key));
}

const DAY_WORD = ['今天', '明天', '后天'];
/** 提示条的文字（不含 HTML；界面插入时再转义） */
export function natureAlertText(a: NatureAlert, clock: number): string {
	const now = a.span[0] <= clock;
	const endDay = dayOf(a.span[1] - 1);
	const end = endDay > dayOf(now ? clock : a.span[0]) ? `次日 ${hhmm(a.span[1])}` : a.span[1] % 1440 === 0 ? '24:00' : hhmm(a.span[1]);
	const when = now ? `现在到 ${end}` : `${DAY_WORD[a.inDays] ?? `${a.inDays} 天后`} ${hhmm(a.span[0] % 1440)}–${end}`;
	const where = a.here ? '这里' : a.locName;
	const reward = `第一次看声望 +${a.def.respect}${a.def.price ? `，要 $${a.def.price}` : ''}`;
	return `${a.def.icon} ${when}，${where}能看${a.def.name}（${reward}）`;
}
