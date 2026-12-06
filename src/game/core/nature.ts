// 自然现象（玩法见 docs/earth-game/nature.md）：data/nature.ts 里每种现象有月份、天色、月相、潮汐、天气、几率条件。
// 判定是纯函数：只看地点和游戏时刻，所有玩家看到的一样（和天气一样能「预报」）；几率用哈希，不推进存档的随机种子。
import { applyEffect, clone, collapsedResult, fail, getLocation, log } from './engine.ts';
import { moonPhase, SYNODIC, FULL_HALF_WIDTH } from './moon.ts';
import { realDayOfYear, skyPhase, tideHeight, hasTide, hhmm, type SkyLoc } from './sky.ts';
import { dayOf, hoursLabel, isOpen } from './time.ts';
import { realMonth, unit, weatherOn } from './weather.ts';
import type { ActionResult, PlayerState, Region } from './types.ts';
import { NATURE, NATURE_GROUPS, NATURE_REPEAT_SHARE, NATURE_SET_BONUS, type NatureDef, type NatureGroup } from '../data/nature.ts';

export const getNature = (id: string): NatureDef | undefined => NATURE.find((n) => n.id === id);

const MONTH_NAMES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
/** [3,4,5,9] → 「3–5 月、9 月」 */
export function monthsLabel(months: number[]): string {
	const ms = [...new Set(months)].sort((a, b) => a - b);
	// 跨年的连续段（11、12、1、2）从 11 月起写
	let start = 0;
	if (ms.length < 12 && ms.includes(1) && ms.includes(12)) start = ms.findIndex((m, i) => i > 0 && m !== ms[i - 1] + 1);
	const seq = [...ms.slice(start), ...ms.slice(0, start)];
	const runs: number[][] = [];
	for (const m of seq) {
		const last = runs[runs.length - 1];
		if (last && (last[last.length - 1] % 12) + 1 === m) last.push(m);
		else runs.push([m]);
	}
	return runs.map((r) => (r.length === 1 ? `${MONTH_NAMES[r[0] - 1]} 月` : `${r[0]}–${r[r.length - 1]} 月`)).join('、');
}

function inDoy(doy: number, [a, b]: [number, number]) {
	return a <= b ? doy >= a && doy <= b : doy >= a || doy <= b;
}

/** 这一天（游戏日）在不在季节里：月份或日子区间 */
export function inSeason(def: NatureDef, day: number): boolean {
	if (def.doy) return inDoy(realDayOfYear(day * 1440), def.doy);
	return !def.months || def.months.includes(realMonth(day));
}

export function moonOk(def: NatureDef, clock: number): boolean {
	if (!def.moon) return true;
	const p = moonPhase(clock);
	if (def.moon === 'full') return p.full;
	if (def.moon === 'dark') return p.dark;
	if (def.moon === 'not-full') return Math.abs(p.age - SYNODIC / 2) > FULL_HALF_WIDTH + 3;
	const [a, b] = def.moon;
	return p.age >= a && p.age <= b;
}

/** 今天（游戏日）在这个地点出没出现：几率按地点 + 日子（sharedChance 时只按日子） */
export function chanceOk(def: NatureDef, locId: string, day: number): boolean {
	if (def.chance === undefined) return true;
	return unit(`nature|${def.id}|${def.sharedChance ? '*' : locId}|${day}`) < def.chance;
}

const weatherOk = (def: NatureDef, locId: string, day: number) => !def.weather || def.weather.includes(weatherOn(locId, day).id);
const timeOk = (def: NatureDef, loc: SkyLoc, clock: number) => (!def.sky || def.sky.includes(skyPhase(loc, clock))) && (!def.hours || isOpen(def.hours, clock));
const tideOk = (def: NatureDef, loc: SkyLoc, clock: number) => def.tideBelow === undefined || (hasTide(loc) && tideHeight(loc, clock) < def.tideBelow);

/** 这一天里能看到的时刻（游戏时钟，每 15 分钟看一次）；没有就是空。天色、小时、潮位都满足才算 */
export function windowsOn(def: NatureDef, loc: SkyLoc, day: number): number[] {
	if (!def.locs.includes(loc.id) || !inSeason(def, day) || !weatherOk(def, loc.id, day) || !chanceOk(def, loc.id, day)) return [];
	const out: number[] = [];
	for (let t = day * 1440; t < (day + 1) * 1440; t += 15) if (moonOk(def, t) && timeOk(def, loc, t) && tideOk(def, loc, t)) out.push(t);
	return out;
}

export interface NatureStatus {
	def: NatureDef;
	/** 此刻就能看 */
	now: boolean;
	/** 看不了的原因（now 为 false 时） */
	why?: string;
	/** 下一次能看的时刻（游戏时钟）；今天稍后也算；28 天内没有就是 undefined */
	next?: number;
	/** 下一次那天能看的时间段 [开始, 结束)（游戏时钟） */
	span?: [number, number];
	seen: boolean;
}

/** 从 clock 起往后找下一个能看的时间段（最多看 days 天） */
export function nextWindow(def: NatureDef, loc: SkyLoc, clock: number, days = 28): [number, number] | undefined {
	const d0 = dayOf(clock);
	for (let d = d0; d <= d0 + days; d++) {
		// 取样是每 15 分钟一次：此刻所在的那一格要按此刻再核一遍（天色可能在格内变了），不成立就从下一格找
		const w = windowsOn(def, loc, d).filter((t) => t >= clock || (t + 15 > clock && !whyNot(def, loc, clock)));
		if (!w.length) continue;
		// 连续的一段（相邻 15 分钟）
		let end = w[0] + 15;
		for (const t of w.slice(1)) if (t === end) end += 15; else break;
		return [Math.max(w[0], clock), end];
	}
	return undefined;
}

/** 此刻看不了的主要原因（按玩家最先该知道的顺序） */
export function whyNot(def: NatureDef, loc: SkyLoc, clock: number): string | undefined {
	const day = dayOf(clock);
	if (!inSeason(def, day)) return def.months ? `不在季节里（${monthsLabel(def.months)}才有）` : '不在这几天';
	if (!moonOk(def, clock)) {
		if (def.moon === 'full') return '要等满月夜';
		if (def.moon === 'dark' || def.moon === 'not-full') return '月光太亮，要等月亮小一点的晚上';
		return '月相不对';
	}
	if (!weatherOk(def, loc.id, day)) return `今天${weatherOn(loc.id, day).name}，看不到`;
	if (!chanceOk(def, loc.id, day)) return '季节里也不是天天有，今天没出现';
	if (def.sky && !def.sky.includes(skyPhase(loc, clock))) return def.sky.includes('night') ? '要等天黑' : def.sky.includes('dawn') && !def.sky.includes('day') ? '要等清晨' : def.sky.includes('dusk') ? '要等傍晚' : '要等天亮';
	if (def.hours && !isOpen(def.hours, clock)) return `只在 ${hoursLabel(def.hours)} 看得到`;
	if (!tideOk(def, loc, clock)) return `要等潮水退到 ${def.tideBelow!.toFixed(1)} 米以下`;
	return undefined;
}

/** 这个地点的所有自然现象和此刻的状态 */
export function natureAt(state: PlayerState, region: Region): NatureStatus[] {
	const loc = getLocation(region, state.loc);
	if (!loc) return [];
	return NATURE.filter((n) => n.locs.includes(loc.id)).map((def) => {
		const why = whyNot(def, loc, state.clock);
		const span = nextWindow(def, loc, state.clock);
		return { def, now: !why, why, next: span?.[0], span, seen: state.nature.seen.includes(def.id) };
	});
}

export interface NatureSoon { def: NatureDef; loc: string; at: number; span: [number, number]; inDays: number }
/** 别的地点接下来 days 天里能看的（每种现象只列最早的一处），按时间排；只列这张地图上的地点 */
export function natureSoon(state: PlayerState, region: Region, days = 10): NatureSoon[] {
	const out: NatureSoon[] = [];
	const d0 = dayOf(state.clock);
	for (const def of NATURE) {
		let best: NatureSoon | undefined;
		for (const id of def.locs) {
			if (id === state.loc) continue;
			const loc = getLocation(region, id);
			if (!loc) continue;
			const span = nextWindow(def, loc, state.clock, days);
			if (span && (!best || span[0] < best.at)) best = { def, loc: id, at: span[0], span, inDays: dayOf(span[0]) - d0 };
		}
		if (best) out.push(best);
	}
	return out.sort((a, b) => a.at - b.at);
}

export function natureProgress(state: PlayerState): { group: NatureGroup; name: string; icon: string; got: number; total: number; done: boolean }[] {
	return (Object.keys(NATURE_GROUPS) as NatureGroup[]).map((g) => {
		const all = NATURE.filter((n) => n.group === g);
		const got = all.filter((n) => state.nature.seen.includes(n.id)).length;
		return { group: g, ...NATURE_GROUPS[g], got, total: all.length, done: state.nature.sets.includes(g) };
	});
}

/** 「12 点–14 点 30 分」：游戏时钟 → 当地时刻 */
export const spanLabel = ([a, b]: [number, number]) => `${hhmm(a % 1440)}–${hhmm(b % 1440 || 1440)}`;

/** 去看：此刻条件满足才行；第一次收进图鉴、给声望，再看只给一部分开心 */
export function watchNature(prev: PlayerState, region: Region, id: string): ActionResult {
	if (prev.pending) return fail(prev, '先处理眼前的事件。');
	const def = getNature(id);
	const loc = getLocation(region, prev.loc);
	if (!def || !loc || !def.locs.includes(loc.id)) return fail(prev, '这里看不到这个。');
	const why = whyNot(def, loc, prev.clock);
	if (why) return fail(prev, why);
	const price = def.price ?? 0;
	if (prev.cash < price) return fail(prev, `需要 $${price}`);
	const state = clone(prev);
	state.cash -= price;
	const first = !state.nature.seen.includes(def.id);
	if (first) {
		if (applyEffect(state, { minutes: def.minutes, needs: { fun: def.fun }, respect: def.respect, moodlet: 'experience' }, region)) return collapsedResult(state);
		state.nature.seen.push(def.id);
	} else if (applyEffect(state, { minutes: def.minutes, needs: { fun: Math.round(def.fun * NATURE_REPEAT_SHARE) }, moodlet: 'good-time' }, region)) return collapsedResult(state);
	let msg = first ? `${def.icon} 亲眼看到了${def.name}，记进了自然图鉴（声望 +${def.respect}）。` : `${def.icon} 又看了一次${def.name}。`;
	const g = def.group;
	if (first && !state.nature.sets.includes(g) && NATURE.filter((n) => n.group === g).every((n) => state.nature.seen.includes(n.id))) {
		state.nature.sets.push(g);
		state.respect += NATURE_SET_BONUS;
		msg += ` 「${NATURE_GROUPS[g].name}」一组集齐了（声望 +${NATURE_SET_BONUS}）！`;
	}
	log(state, msg);
	return { ok: true, state, msg };
}

/** 天象卡片上的一行：今晚的月相、下一个满月 */
export function moonLine(clock: number): { icon: string; name: string; note: string } {
	const p = moonPhase(clock);
	let k = 0;
	while (k <= 40 && !moonPhase(clock + k * 1440).full) k++;
	const note = p.full ? '今晚满月' : k <= 40 ? `${k} 天后满月` : '';
	return { icon: p.icon, name: p.name, note };
}

