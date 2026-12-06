// 灾害预警在页面上的样子（第 43 批）：今天页「今天的天」卡里的预警行、顶栏标签。
// v143（体验）：撤离建议变成一个能点的按钮（直接打开出行页、选中那个地点）；
// 「不是真实预警」的说明合成卡片里的一行，不在每条预警里重复；明天要升级的预警提前一天说；
// 停电或灾害天没有应急包时说一句哪里买；顶栏标签能点，点了滚到「今天的天」。
// 只拼 HTML，不碰 DOM；所有插值都过调用方传进来的 esc()（和页面同一个）。
import { CLAIMABLE, emergencySince, evacuationTarget, warningsOn, warnTitle, type Warning } from '../core/disasters.ts';
import { DISASTER_TAG } from '../core/disaster-loss.ts';
import { coversDisaster, disasterCoverFrom } from '../core/insurance.ts';
import { dayOf } from '../core/time.ts';
import { POLICIES, type PolicyDef } from '../data/insurance.ts';
import { VEHICLES } from '../data/vehicles.ts';
import type { LossKind, PlayerState } from '../core/types.ts';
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

// ---------- 灾害和保险（第二十六轮 U10） ----------
export interface HazardCover {
	asset: 'home' | 'vehicle';
	/** covered：这场灾害能赔；waiting：有保单但还在灾害等待期（或还没生效），这场不赔；none：没有对口保险 */
	kind: 'covered' | 'waiting' | 'none';
	/** 走哪张保单（covered、waiting 时有） */
	policy?: string;
	excess?: number;
	/** waiting：从第几个游戏日起开始的灾害才赔 */
	from?: number;
	/** none：能保这样财产的保单（文案里说买哪种、新买要等几天，数字取数据表） */
	offer?: PolicyDef;
}

/** 一样财产对「since 那天开始的灾害」有没有保险（规则和 core/disaster-loss.ts 结算时一致：走 coversDisaster） */
export function hazardCover(s: PlayerState, asset: 'home' | 'vehicle', since: number): HazardCover {
	const kind: LossKind = asset === 'home' ? 'contents-hazard' : 'car-hazard';
	const ps = POLICIES.filter((p) => p.covers.includes(kind)).sort((a, b) => a.excess - b.excess);
	const ok = ps.find((p) => coversDisaster(s.cover, p, since));
	if (ok) return { asset, kind: 'covered', policy: ok.name, excess: ok.excess };
	// 有保单、到那天还没到期，只是没生效或还在灾害等待期
	const wait = ps.find((p) => Object.hasOwn(s.cover, p.id) && s.cover[p.id].until > since);
	if (wait) return { asset, kind: 'waiting', policy: wait.name, from: disasterCoverFrom(s.cover[wait.id], wait) };
	return { asset, kind: 'none', offer: ps.find((p) => !p.compulsory) };
}

const ASSET_NAME = { home: '住处的东西', vehicle: '你的车' } as const;

/**
 * 预警卡里的「有没有保险」行：你此刻所在地、你住处所在地，今天有能造成财产损失的灾害预警（注意并行动以上）、或明天会有时，
 * 说清楚会受影响的财产有没有对口保险、是不是还在等待期。不住在灾区、人也不在灾区就不出现。
 */
export function hazardCoverRows(s: PlayerState, region: Region, esc: Esc): string[] {
	const day = dayOf(s.clock);
	const places = new Map<string, ('home' | 'vehicle')[]>();
	if (VEHICLES.some((v) => v.id === s.vehicle)) places.set(s.loc, ['vehicle']);
	if (s.home) places.set(s.home.loc, [...(places.get(s.home.loc) ?? []), 'home']);
	const rows: string[] = [];
	for (const [locId, assets] of places) {
		const loc = region.locations.find((l) => l.id === locId);
		if (!loc) continue;
		const now = warningsOn(loc, day).filter((w) => CLAIMABLE.includes(w.hazard) && w.level >= 2);
		const next = warningsOn(loc, day + 1).filter((w) => CLAIMABLE.includes(w.hazard) && w.level >= 2);
		const top = now[0] ?? next[0];
		if (!top) continue;
		// 今天已经是紧急警告：按这场开始那天算（和结算一致：灾害进行中才买的这一场不赔；预警按级别排，紧急警告在最前）；否则按明天可能开始算
		const since = top.level === 3 && now[0] === top ? (emergencySince(loc, day, top.hazard) ?? day) : day + 1;
		const away = locId !== s.loc;
		const where = away ? `你住处所在的${loc.name}${now[0] ? '' : '明天'}有${warnTitle(top)}` : `${now[0] ? '这里' : '这里明天'}的${HAZARDS[top.hazard].name}预警`;
		for (const asset of assets) {
			const c = hazardCover(s, asset, since);
			const tip = c.kind === 'covered'
				? `🛡 ${ASSET_NAME[asset]}有${c.policy}，受损只付免赔额 $${c.excess}${asset === 'vehicle' ? '（最多赔到车值）' : ''}`
				: c.kind === 'waiting'
					? `⏳ ${ASSET_NAME[asset]}的${c.policy}还在等待期：${c.from! - day <= 0 ? '今天' : `${c.from! - day} 天后`}起开始的自然灾害才赔，这场受损要全额自付`
					: `⚠ ${ASSET_NAME[asset]}没有对口的保险，受损要全额自付${c.offer ? `（${c.offer.name}能保${c.offer.disasterWait ? `，但新买头 ${c.offer.disasterWait} 天开始的灾害不赔` : ''}）` : ''}`;
			rows.push(`<div class="row warn-cover"><span class="ico" aria-hidden="true">${asset === 'home' ? '🏠' : '🚗'}</span><span class="body">${esc(where)}<small>${esc(tip)}</small></span></div>`);
		}
	}
	return rows;
}

/** 最近一天的灾害结算（日志里带 DISASTER_TAG 的行）：损失多少、保险赔多少、自付多少，放在今天页让玩家看得到 */
export function disasterLossRows(s: PlayerState, esc: Esc): string[] {
	return s.journal
		.filter((j) => j.text.startsWith(DISASTER_TAG) && j.t > s.clock - 1440)
		.slice(-4)
		.map((j) => `<div class="row warn warn-red"><span class="ico" aria-hidden="true">🧾</span><span class="body">灾后结算<small>${esc(j.text.slice(DISASTER_TAG.length))}</small></span></div>`);
}
