// 世界经济卡（第 43 批；第 2 期界面改版，docs/earth-game/world-events.md §12）。
// 结构：先说「对你的影响」，再是六个指标（值、比上期、走势线、下次更新），最后新闻（最近 3 条展开，更早的收起）。
// 所有插进 HTML 的文字都经过 esc()（新闻文案来自数据表，也照样转义）。
// 本机记一个「看过的新闻到第几天」：只当提示用，坏值当没看过。
import { INDICATORS, WORLD_DISCLAIMER } from '../data/world.ts';
import { fmtIndicator, indicatorHistory, indicatorOn, nextUpdateIn, worldNews, type WorldNews } from '../core/world.ts';
import { newsTouches, type WorldImpact } from '../core/world-impact.ts';
import { dateLabel } from '../core/time.ts';
import { lu } from './lu.ts';
import { sparkPoints } from './invest.ts';

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// ---------- 看过到哪天（本机，不可信） ----------
export const WORLD_SEEN_KEY = 'earth.world.v1';
const DAY_MAX = 20000;

export interface WorldSeen {
	/** 看过的新闻到第几天（含） */
	seen: number;
	/** 已经为第几天的新闻弹过提示 */
	toasted: number;
}

export function parseWorldSeen(raw: string | null): WorldSeen {
	let v: unknown = null;
	try { v = raw ? JSON.parse(raw) : null; } catch {}
	const num = (x: unknown) => (Number.isInteger(x) && (x as number) >= -1 && (x as number) <= DAY_MAX ? (x as number) : -1);
	const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
	return { seen: num(o.seen), toasted: num(o.toasted) };
}

/** 没看过的新闻（新的在前） */
export const unseenNews = (day: number, seen: WorldSeen) => worldNews(day).filter((n) => n.day > seen.seen);

/**
 * 要不要弹一条提示：只为「和你有关、没看过、也没弹过」的最新一条。返回提示文字和要记下的天；不弹返回 null。
 * 一天最多弹一次，看过世界经济卡之后不再弹那天以前的。
 */
export function worldToast(day: number, seen: WorldSeen, impacts: WorldImpact[]): { text: string; day: number } | null {
	const n = unseenNews(day, seen).find((x) => x.day > seen.toasted && newsTouches(x, impacts));
	if (!n) return null;
	const hit = impacts.find((i) => newsTouches(n, [i]));
	return { text: `📈 ${n.title}${hit ? `：${hit.text}` : ''}。详情在「在这里 · 世界经济」。`, day: n.day };
}

// ---------- 卡片 ----------
function chip(def: (typeof INDICATORS)[number], day: number): string {
	const now = indicatorOn(def, day);
	const prev = indicatorOn(def, day - def.step);
	const moved = day >= def.step && now !== prev;
	const dir = !moved ? 'flat' : now > prev ? 'up' : 'down';
	const delta = moved ? `${now > prev ? '↑' : '↓'} 比上期${now > prev ? '高' : '低'} ${esc(fmtIndicator(def, Math.abs(now - prev)).replace(/^0\./, '0.'))}` : '和上期一样';
	const hist = indicatorHistory(def, day, 8);
	const spark = hist.length > 1
		? `<svg class="spark ${dir}" viewBox="0 0 72 22" width="72" height="22" aria-hidden="true"><polyline points="${sparkPoints(hist, 72, 22)}" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`
		: '';
	const next = nextUpdateIn(def, day);
	const when = def.id === 'rate' ? `下次议息 ${next} 天后` : def.step >= 28 ? `季度报告 ${next} 天后` : `${next} 天后更新`;
	return `<li class="wx-chip"><span class="wx-name">${esc(def.icon)} ${esc(def.name)}</span><b class="wx-val">${esc(fmtIndicator(def, now))}</b><span class="wx-delta ${dir}">${delta}</span>${spark}<small>${esc(when)}</small></li>`;
}

function newsItem(n: WorldNews, seen: number, impacts: WorldImpact[]): string {
	const tags = [n.day > seen ? '<span class="new-tag">新</span>' : '', newsTouches(n, impacts) ? '<span class="wx-tag">和你有关</span>' : ''].join('');
	return `<li><b>${esc(n.title)}</b>${tags} <span class="muted">${esc(dateLabel(n.day * 1440))}</span><br>${esc(n.body)}</li>`;
}

export interface WorldCardOpts {
	/** 对这个玩家的影响（core/world-impact.ts）；不传就不画「对你的影响」 */
	impacts?: WorldImpact[];
	/** 看过的新闻到第几天；比它新的标「新」 */
	seen?: number;
	/** 在抽屉里：不重复画卡片标题（抽屉头已经有了） */
	inDrawer?: boolean;
}

/** 世界经济卡。day：玩家当前的游戏日（dayOf(state.clock)） */
export function worldCard(day: number, opts: WorldCardOpts = {}): string {
	const impacts = opts.impacts ?? [];
	const seen = opts.seen ?? Infinity;
	const you = opts.impacts
		? `<div class="wx-you"><h4>对你的影响</h4>${impacts.length
			? `<ul>${impacts.map((i) => `<li class="${i.tone === 'good' ? 'up' : i.tone === 'bad' ? 'down' : ''}">${esc(i.text)}</li>`).join('')}</ul>`
			: '<p class="muted">眼下的行情对你影响不大。租房、买房贷款、开车或在矿上干活之后，这里会写清楚多花或省下多少。</p>'}</div>`
		: '';
	const news = worldNews(day);
	const head = news.slice(0, 3);
	const older = news.slice(3);
	const list = news.length
		? `<ul class="wx-news">${head.map((n) => newsItem(n, seen, impacts)).join('')}</ul>${older.length ? `<details class="wx-older"><summary>更早的新闻 · ${older.length} 条</summary><ul class="wx-news">${older.map((n) => newsItem(n, seen, impacts)).join('')}</ul></details>` : ''}`
		: '<p class="muted">最近四周没有大新闻。</p>';
	const title = opts.inDrawer ? '' : `<h3>${lu('landmark')} 世界经济 <span class="muted">全澳同一天都一样</span></h3>`;
	return `<div class="card news world">${title}${you}<ul class="wx-grid" aria-label="今天的行情">${INDICATORS.map((def) => chip(def, day)).join('')}</ul><h4>新闻</h4>${list}<p class="muted wx-note">${esc(WORLD_DISCLAIMER)}</p></div>`;
}
