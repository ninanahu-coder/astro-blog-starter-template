// 自然灾害（第 43 批）：山火、洪水封路、热带气旋、热浪、停电。设计见 docs/earth-game/disasters.md，数据在 data/disasters.ts。
// 和天气一样只由「地点 + 游戏日」决定：所有玩家看到的一样、能提前看到，不用存档种子，不进存档。
// 纯函数：不读时钟、不用 Math.random；往前、往后看的天数都有上限，任何一天都能单独算出来。
// 这里是游戏里的模拟，不是真实预警；界面上要写明，并链到真实发布机构。
import { dayOf } from './time.ts';
import { fireDanger, isCoastal, realDayOfYear } from './sky.ts';
import { unit, weatherOn } from './weather.ts';
import type { GameLocation, PlayerState, Region } from './types.ts';
import { DISASTER_RULES as R, HAZARDS, KIT_ITEM, WARN_LEVELS, type HazardId, type WarnLevel } from '../data/disasters.ts';

export interface Warning {
	hazard: HazardId;
	level: WarnLevel;
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** 游戏日 → 对应现实的月份 0–11（和 sky.ts 的山火季同一套换算） */
export function monthOfDay(day: number): number {
	let d = realDayOfYear(day * 1440);
	let m = 0;
	while (m < 11 && d >= MONTH_DAYS[m]) d -= MONTH_DAYS[m++];
	return m;
}

const wx = (loc: GameLocation, day: number) => weatherOn(loc.id, day).id;

// ---------- 各灾害 ----------
/** 这天这里有没有起山火：0 没有，2 注意并行动，3 紧急警告 */
function fireOn(loc: GameLocation, day: number): 0 | 2 | 3 {
	if (!R.bushfire.kinds.includes(loc.kind) || (R.bushfire.exclude as readonly string[]).includes(loc.id)) return 0;
	const f = fireDanger(loc, day * 1440, wx(loc, day)).id;
	const r = unit(`bushfire|${loc.id}|${day}`);
	if (f === 'catastrophic' && r < R.bushfire.igniteCatastrophic) return 3;
	if (f === 'extreme' && r < R.bushfire.igniteExtreme) return 2;
	return 0;
}
export function bushfireLevel(loc: GameLocation, day: number): WarnLevel | 0 {
	const today = fireOn(loc, day);
	if (today) return today;
	return fireOn(loc, day - 1) ? 1 : 0; // 前一天起过火：余火，降为提示
}

export function floodLevel(loc: GameLocation, day: number): WarnLevel | 0 {
	if (loc.lat <= R.flood.latAbove) return 0;
	if (!(R.flood.months as readonly number[]).includes(monthOfDay(day))) return 0;
	let storms = 0;
	for (let d = day - R.flood.lookback + 1; d <= day; d++) if (wx(loc, d) === 'storm') storms++;
	const today = wx(loc, day) === 'storm';
	if (today && storms >= 2) return 3;
	if (today) return 2;
	return storms ? 1 : 0;
}

/** 这天这里是不是气旋过境日 */
function cycloneDay(loc: GameLocation, day: number): boolean {
	if (!(R.cyclone.locs as readonly string[]).includes(loc.id)) return false;
	if (!(R.cyclone.months as readonly number[]).includes(monthOfDay(day))) return false;
	return wx(loc, day) === 'storm' && unit(`cyclone|${loc.id}|${day}`) < R.cyclone.chance;
}
export function cycloneLevel(loc: GameLocation, day: number): WarnLevel | 0 {
	if (cycloneDay(loc, day)) return 3;
	if (cycloneDay(loc, day + 1)) return 2;
	if (cycloneDay(loc, day + 2) || cycloneDay(loc, day - 1)) return 1;
	return 0;
}

/** 截至这天连续炎热了几天（最多看 lookback 天） */
export function hotRun(loc: GameLocation, day: number): number {
	let n = 0;
	while (n < R.heatwave.lookback && wx(loc, day - n) === 'hot') n++;
	return n;
}
export function heatwaveLevel(loc: GameLocation, day: number): WarnLevel | 0 {
	const run = hotRun(loc, day);
	const inland = !isCoastal(loc);
	if (run >= R.heatwave.emergencyRun && inland) return 3;
	if (run >= R.heatwave.watchRun || (run >= R.heatwave.minRun && inland)) return 2;
	return run >= R.heatwave.minRun ? 1 : 0;
}

/** 停电跟着别的灾害来，不单独起 */
export function outageLevel(loc: GameLocation, day: number, others: { bushfire: number; cyclone: number; heatwave: number }): WarnLevel | 0 {
	if (others.cyclone >= 3 || others.bushfire >= 3) return 2;
	const r = unit(`outage|${loc.id}|${day}`);
	if (others.cyclone >= 2 && r < R.outage.cycloneWatchChance) return 1;
	if (others.heatwave >= 2 && r < R.outage.heatChance) return 1;
	if (loc.kind !== 'city' && wx(loc, day) === 'storm' && r < R.outage.stormChance) return 1;
	return 0;
}

/** 这天这里的所有预警，级别高的在前 */
export function warningsOn(loc: GameLocation, day: number): Warning[] {
	const lv = {
		bushfire: bushfireLevel(loc, day),
		flood: floodLevel(loc, day),
		cyclone: cycloneLevel(loc, day),
		heatwave: heatwaveLevel(loc, day),
	};
	const outage = outageLevel(loc, day, lv);
	const all: [HazardId, WarnLevel | 0][] = [['cyclone', lv.cyclone], ['bushfire', lv.bushfire], ['flood', lv.flood], ['heatwave', lv.heatwave], ['outage', outage]];
	return all.filter((x): x is [HazardId, WarnLevel] => x[1] > 0).map(([hazard, level]) => ({ hazard, level })).sort((a, b) => b.level - a.level);
}

/** 这条预警是否达到某个门槛 */
const reaches = (w: Warning, at: WarnLevel | undefined) => at !== undefined && w.level >= at;
export const warnTitle = (w: Warning) => `${HAZARDS[w.hazard].icon} ${HAZARDS[w.hazard].name} · ${WARN_LEVELS[w.level].name}`;

// ---------- 玩家应对：封路、户外关闭、停工、停电 ----------
/** 往后看几天给「按预报哪天恢复」（v143，体验）。灾害由地点和游戏日决定，所以这个预报在游戏里是准的 */
export const OUTLOOK_DAYS = 3;
/** 关着的东西按预报哪天恢复：stillClosed(某天) 为假的第一天。只在已经关着时调用，平时不多算 */
export function reopenNote(stillClosed: (day: number) => boolean, day: number): string {
	for (let k = 1; k <= OUTLOOK_DAYS; k++) if (!stillClosed(day + k)) return k === 1 ? '按预报明天恢复' : `按预报 ${k} 天后恢复`;
	return `按预报 ${OUTLOOK_DAYS} 天内不会恢复`;
}
const withNote = (why: string | undefined, stillClosed: (day: number) => boolean, day: number) => (why ? `${why}；${reopenNote(stillClosed, day)}` : undefined);

/** 这趟路线今天走不走得了；走不了返回原因（带「按预报哪天恢复」）。from 端的「只封进来方向」的灾害不拦（留着撤离的路） */
export function routeClosed(from: GameLocation, to: GameLocation, mode: string, day: number): string | undefined {
	return withNote(routeClosedOn(from, to, mode, day), (d) => !!routeClosedOn(from, to, mode, d), day);
}
function routeClosedOn(from: GameLocation, to: GameLocation, mode: string, day: number): string | undefined {
	if (mode === 'ferry') return undefined; // 渡轮看风暴（data/weather.ts），这里不重复
	const key = mode === 'air' ? 'closeAir' : mode === 'track' ? 'closeTrack' : 'closeRoad';
	for (const [end, loc] of [['to', to], ['from', from]] as const) {
		for (const w of warningsOn(loc, day)) {
			const h = HAZARDS[w.hazard];
			if (!reaches(w, h[key])) continue;
			if (end === 'from' && h.inboundOnly) continue;
			// 合并 main 后：公交、火车、步行（main 的 transitOptions）也按陆路封闭处理，提示按交通方式写
			const what = mode === 'air' ? '航班停飞' : mode === 'track' ? '土路封闭' : mode === 'rail' ? '火车停运' : mode === 'transit' ? '公交停运' : mode === 'walk' ? '道路封闭' : '公路封闭';
			return `${loc.name}${h.name}${WARN_LEVELS[w.level].name}，${what}`;
		}
	}
	return undefined;
}

/** 某个活动今天在这里是不是因为灾害关闭 */
export function activityClosed(loc: GameLocation, day: number, actId: string): string | undefined {
	return withNote(activityClosedOn(loc, day, actId), (d) => !!activityClosedOn(loc, d, actId), day);
}
function activityClosedOn(loc: GameLocation, day: number, actId: string): string | undefined {
	for (const w of warningsOn(loc, day)) {
		const h = HAZARDS[w.hazard];
		if (reaches(w, h.closeOutdoor) && h.outdoor?.includes(actId)) return `${h.name}${WARN_LEVELS[w.level].name}，户外活动暂停`;
	}
	return undefined;
}

/** 这里今天是否停工 */
export function workStopped(loc: GameLocation, day: number): string | undefined {
	return withNote(workStoppedOn(loc, day), (d) => !!workStoppedOn(loc, d), day);
}
function workStoppedOn(loc: GameLocation, day: number): string | undefined {
	for (const w of warningsOn(loc, day)) {
		const h = HAZARDS[w.hazard];
		if (reaches(w, h.stopWork)) return `${h.name}${WARN_LEVELS[w.level].name}，今天停工`;
	}
	return undefined;
}

/** 停电时在家做不了饭，除非带着应急包（里面有不用电的炉头） */
export function outageBlocksCook(state: PlayerState, loc: GameLocation, day: number): string | undefined {
	if (!warningsOn(loc, day).some((w) => w.hazard === 'outage')) return undefined;
	if ((state.inventory[KIT_ITEM] ?? 0) > 0) return undefined;
	return `停电了，电炉用不了（应急包里有炉头）；${reopenNote((d) => warningsOn(loc, d).some((w) => w.hazard === 'outage'), day)}`;
}

/**
 * 撤离去处：从这里今天还能走的路线里，挑没有「注意并行动」以上预警、最近的地点；没有返回 null。
 * reachable：这名玩家此刻真能去的地点（调用方从 travelOptions 里取可用的，已经算了封路、车、驾照、天气、钱和公交）。
 * 传了就只在这些地点里挑，不会建议一条走不了的路（合并 main 后复核）；不传按路线表和封路判断
 */
export function evacuationTarget(region: Region, loc: GameLocation, day: number, reachable?: ReadonlySet<string>): GameLocation | null {
	let best: { to: GameLocation; km: number } | null = null;
	const ids = reachable
		? [...reachable]
		: region.routes
				.filter((r) => r.a === loc.id || r.b === loc.id)
				.filter((r) => {
					const to = region.locations.find((l) => l.id === (r.a === loc.id ? r.b : r.a));
					return !!to && !routeClosedOn(loc, to, r.mode, day);
				})
				.map((r) => (r.a === loc.id ? r.b : r.a));
	for (const toId of ids) {
		const to = toId && toId !== loc.id ? region.locations.find((l) => l.id === toId) : undefined;
		if (!to) continue;
		if (warningsOn(to, day).some((w) => w.level >= 2)) continue;
		const km = Math.hypot(to.lat - loc.lat, (to.lon - loc.lon) * Math.cos((loc.lat * Math.PI) / 180));
		if (!best || km < best.km || (km === best.km && to.id < best.to.id)) best = { to, km };
	}
	return best?.to ?? null;
}

/** 玩家此刻所在地点的预警 */
export function warningsAt(state: PlayerState, region: Region): Warning[] {
	const loc = region.locations.find((l) => l.id === state.loc);
	return loc ? warningsOn(loc, dayOf(state.clock)) : [];
}

// ---------- 保险理赔接口（只提供数据，不改存档）。第二十六轮 U10 起由 core/disaster-loss.ts 按 emergencyStarts 逐日结算 ----------
export interface DisasterIncident {
	hazard: HazardId;
	level: WarnLevel;
	loc: string;
	day: number;
	/** 可能受影响的财产：租/住的房子在灾区、车停在灾区（按玩家当天结束时所在地点近似） */
	assets: ('home' | 'vehicle')[];
}

/** 能报案的灾害：气旋、山火、洪水的紧急警告。热浪、停电不算财产损失 */
export const CLAIMABLE: readonly HazardId[] = ['cyclone', 'bushfire', 'flood'];

/**
 * [fromDay, toDay] 之间，玩家的住处或车所在地点遇到的可报案灾害。
 * 只返回事实（哪天、哪种、多严重、涉及哪样财产），赔不赔、赔多少由保险规则决定。
 * 车的位置按「现在所在地点」近似（存档里没有逐日位置），调用方需要更精确时自己传 vehicleLoc。
 */
export function incidentsFor(state: PlayerState, region: Region, fromDay: number, toDay: number, vehicleLoc: string = state.loc): DisasterIncident[] {
	const out: DisasterIncident[] = [];
	if (!(toDay >= fromDay)) return out; // 区间反了（同一天重复结算）：没有，不能把明天算进来（合并 main 后复核）
	const span = Math.min(toDay - fromDay, 366); // 一次最多查一年
	const places = new Map<string, ('home' | 'vehicle')[]>();
	if (state.home) places.set(state.home.loc, ['home']);
	if (state.vehicle && state.vehicle !== 'none') places.set(vehicleLoc, [...(places.get(vehicleLoc) ?? []), 'vehicle']);
	for (const [locId, assets] of places) {
		const loc = region.locations.find((l) => l.id === locId);
		if (!loc) continue;
		for (let day = fromDay; day <= fromDay + span; day++) {
			for (const w of warningsOn(loc, day)) if (w.level === 3 && CLAIMABLE.includes(w.hazard)) out.push({ hazard: w.hazard, level: w.level, loc: locId, day, assets });
		}
	}
	return out.sort((a, b) => a.day - b.day || a.loc.localeCompare(b.loc) || a.hazard.localeCompare(b.hazard));
}

/**
 * 这天在这里「开始」的可报案灾害（第二十六轮 U10）：今天是紧急警告、前一天不是（同一场灾害连着几天紧急警告只算第一天）。
 * 灾害结算按「这一天开始时住处和车在哪」逐日调用，一场灾害对同一样财产只结算一次。
 */
export function emergencyStarts(loc: GameLocation, day: number): HazardId[] {
	const today = warningsOn(loc, day).filter((w) => w.level === 3 && CLAIMABLE.includes(w.hazard)).map((w) => w.hazard);
	if (!today.length) return today;
	const before = new Set(warningsOn(loc, day - 1).filter((w) => w.level === 3).map((w) => w.hazard));
	return today.filter((h) => !before.has(h));
}

/**
 * 这天正在进行的这场紧急警告是哪天开始的（emergencyStarts 给它的那天）；这天不是紧急警告返回 undefined。
 * 界面按开始那天判断保险管不管（和结算一致：灾害进行中才买的，这一场不赔）。最多往回找 60 天
 */
export function emergencySince(loc: GameLocation, day: number, hazard: HazardId): number | undefined {
	const lv3 = (d: number) => warningsOn(loc, d).some((w) => w.level === 3 && w.hazard === hazard);
	if (!lv3(day)) return undefined;
	let d = day;
	while (d > day - 60 && lv3(d - 1)) d--;
	return d;
}

/**
 * 明天要注意的预警（v143，体验）：明天新出现的、或比今天升级的，只取「注意并行动」及以上。
 * 让玩家今天就能准备（买应急包、换地方、把要做的户外活动挪到今天）
 */
export function tomorrowWarnings(loc: GameLocation, day: number): Warning[] {
	const today = new Map(warningsOn(loc, day).map((w) => [w.hazard, w.level]));
	return warningsOn(loc, day + 1).filter((w) => w.level >= 2 && w.level > (today.get(w.hazard) ?? 0));
}
