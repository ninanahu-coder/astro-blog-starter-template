// 灾害预警在页面上的样子（第 43 批）：今天页「今天的天」卡里的预警行、顶栏标签。
// 第 123 批（体验）：撤离建议变成一个能点的按钮（直接打开出行页、选中那个地点）；
// 「不是真实预警」的说明合成卡片里的一行，不在每条预警里重复；明天要升级的预警提前一天说；
// 停电或灾害天没有应急包时说一句哪里买；顶栏标签能点，点了滚到「今天的天」。
// 只拼 HTML，不碰 DOM；所有插值都过调用方传进来的 esc()（和页面同一个）。
import { evacuationTarget, warnTitle, type Warning } from '../core/disasters.ts';
import { HAZARDS, WARN_AGENCY, WARN_LEVELS, type HazardId } from '../data/disasters.ts';
import { getItem } from '../core/attributes.ts';
import type { GameLocation, Region } from '../core/types.ts';

type Esc = (s: unknown) => string;

export function warnAgency(areaId: string, hazard: HazardId): { name: string; url: string } {
	const a = Object.hasOwn(WARN_AGENCY, areaId) ? WARN_AGENCY[areaId] : WARN_AGENCY.wa;
	return (hazard === 'bushfire' && a.bushfire) || a.default;
}

/** 卡片里预警行的附加信息 */
export interface WarnRowOpts {
	/** 明天新出现或升级的预警（core 的 tomorrowWarnings） */
	tomorrow?: Warning[];
	/** 背包里有没有应急包；不传当作有（不提示） */
	hasKit?: boolean;
}

/** 「卡片顶上锚点」：顶栏标签点了滚到这里 */
export const SKY_CARD_ID = 'sky-card';

/** 卡片里的预警行；没有预警时返回空数组 */
/** reachable：玩家此刻真能去的地点（见 evacuationTarget），页面从 travelOptions 取 */
export function warningRows(ws: Warning[], region: Region, loc: GameLocation, day: number, areaId: string, esc: Esc, reachable?: ReadonlySet<string>, opts: WarnRowOpts = {}): string[] {
	const rows = ws.map((w) => {
		const h = HAZARDS[w.hazard];
		const lv = WARN_LEVELS[w.level];
		const evacuate = w.level === 3 && w.hazard !== 'heatwave' && w.hazard !== 'outage';
		const go = evacuate ? evacuationTarget(region, loc, day, reachable) : null;
		const evac = go ? `可以撤到 ${esc(go.name)}。` : evacuate ? '现在走不了：留在坚固的建筑里，听从当地指示。' : '';
		// 撤离去处做成按钮：打开出行页并选中那个地点（复用目标「去做」的按钮，不新加点击处理）
		const btn = go ? `<span class="meta"><button class="primary" data-goal-go="go" data-goal-loc="${esc(go.id)}" aria-label="看去${esc(go.name)}的路">去${esc(go.name)}</button></span>` : '';
		return `<div class="row warn warn-${esc(lv.color)}"><span class="ico" aria-hidden="true">${esc(h.icon)}</span><span class="body">${esc(h.name)} · ${esc(lv.name)}（${esc(lv.en)}）<small>${esc(h.advice[w.level])}${evac}</small></span>${btn}</div>`;
	});
	const ahead = (opts.tomorrow ?? []).map((w) => {
		const h = HAZARDS[w.hazard];
		return `<div class="row warn warn-ahead"><span class="ico" aria-hidden="true">🗓️</span><span class="body">明天：${esc(h.icon)} ${esc(h.name)} · ${esc(WARN_LEVELS[w.level].name)}<small>今天就可以准备：${esc(h.advice[w.level])}</small></span></div>`;
	});
	const all = [...ws, ...(opts.tomorrow ?? [])];
	if (!all.length) return [];
	const kit = getItem('emergency-kit');
	const needKit = opts.hasKit === false && kit && all.some((w) => w.hazard === 'outage' || w.level >= 2);
	const kitRow = needKit ? `<div class="row"><span class="ico" aria-hidden="true">${esc(kit.icon)}</span><span class="body">还没有${esc(kit.name)}<small>五金店、户外用品店有卖（$${esc(kit.price)}）：停电时在家也能做饭。</small></span></div>` : '';
	// 「不是真实预警」只说一次，列出这几种灾害对应的真实发布机构（去重）
	const ags = [...new Map(all.map((w) => warnAgency(areaId, w.hazard)).map((a) => [a.url, a])).values()];
	const links = ags.map((a) => `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.name)}</a>`).join('、');
	const note = `<p class="muted warn-note">以上是游戏里的模拟，不是真实预警；真实情况看 ${links}。</p>`;
	return [...rows, ...ahead, kitRow, note].filter(Boolean);
}

/**
 * 顶栏标签：今天有「注意并行动」及以上时显示最高的一条；今天没有、明天有时显示「明天」的一条（颜色淡一些）。
 * 是个按钮，点了滚到「今天的天」卡（data-warn-jump）
 */
export function warningChip(ws: Warning[], esc: Esc, tomorrow: Warning[] = []): string {
	const top = ws[0];
	if (top && top.level >= 2) {
		return `<button class="chip fire-chip warn-chip" data-warn-jump title="${esc(`${WARN_LEVELS[top.level].en}（游戏模拟，不是真实预警）`)}" aria-label="${esc(`${warnTitle(top)}，看详情和该怎么做`)}">${esc(warnTitle(top))}</button>`;
	}
	const next = tomorrow[0];
	if (next) {
		return `<button class="chip warn-chip ahead" data-warn-jump title="明天的预警（游戏模拟，不是真实预警）" aria-label="${esc(`明天：${warnTitle(next)}，看详情`)}">明天 ${esc(warnTitle(next))}</button>`;
	}
	return '';
}
