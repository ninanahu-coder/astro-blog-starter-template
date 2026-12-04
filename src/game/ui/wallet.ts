// 成长页重排和地图路标（v121，方向 B 三期）：证件夹、收藏总览、钉住的目标在哪做。
// 只读派生和小片段，不改任何规则、不加存档字段。设计见 docs/earth-game/growth-ui-design.md 第 9 节。页面（earth.astro）和测试共用。
import { matches } from '../core/engine.ts';
import { CAREERS } from '../data/careers.ts';
import { CERTS } from '../data/certs.ts';
import { PROGRAMS, credentialName } from '../data/education.ts';
import type { PlayerState, Region, Where } from '../core/types.ts';
import { hoursLabel } from '../core/time.ts';

type Esc = (v: unknown) => string;

/** 成长页的三个分页：资料（等级、任务、成就、称号）、证件（学历和证书）、收藏（各种图鉴和足迹） */
export const GROW_TABS = ['profile', 'wallet', 'shelf'] as const;
export type GrowTab = (typeof GROW_TABS)[number];
export const isGrowTab = (v: unknown): v is GrowTab => (GROW_TABS as readonly unknown[]).includes(v);

// ---------- 证件夹 ----------
export interface WalletEntry {
	id: string;
	name: string;
	kind: 'degree' | 'cert';
	held: boolean;
	/** 有了它能做什么：要它的职位、要它才能报的课、对口职业加薪 */
	opens: string[];
	/** 还没有的：怎么拿（在读的写进度） */
	how: string;
}

/** 最多列几个地点名：再多就写「等」 */
const PLACES_MAX = 3;
function placesText(region: Region, w: Where): string {
	const all = region.locations.filter((l) => matches(w, l));
	if (!all.length) return '';
	return all.slice(0, PLACES_MAX).map((l) => l.name).join('、') + (all.length > PLACES_MAX ? '等地' : '');
}

/** 数据里哪些职位要这张证或学历 */
function jobsNeeding(id: string): string[] {
	const out: string[] = [];
	for (const c of CAREERS) for (const lv of c.levels) if (lv.req?.certs?.includes(id)) out.push(`${c.name}·${lv.title}`);
	return out;
}

/**
 * 证件夹里的每一张：数据表里所有的学历和证书，拿到的排前面（各自保持数据表里的先后）。
 * 学历按 award 去重；签证课程读出来的硕士不在 certs 里，单独补一张（只在读着或读完时出现）
 */
export function walletEntries(s: PlayerState, region: Region): WalletEntry[] {
	const out: WalletEntry[] = [];
	const seen = new Set<string>();
	for (const p of PROGRAMS) {
		if (seen.has(p.award)) continue;
		seen.add(p.award);
		const held = s.certs.includes(p.award);
		const opens = [...jobsNeeding(p.award), ...PROGRAMS.filter((q) => q.needs?.includes(p.award)).map((q) => `报读${q.name}`)];
		let how = '';
		if (!held) {
			const n = s.study?.[p.id]?.n ?? 0;
			const course = s.visa.course?.award === p.award ? s.visa.course : null;
			const miss = p.needs?.find((id) => !s.certs.includes(id));
			const where = placesText(region, p.where);
			if (course) how = `签证课程在读，第 ${course.end + 1} 天毕业`;
			else if (n > 0) how = `在读，已上 ${Math.min(n, p.sessions)}/${p.sessions} 次课`;
			else how = `${p.sessions} 次课，每次 $${p.fee}，每天最多上一次${p.hours ? `（${hoursLabel(p.hours)}）` : ''}${miss ? `，要先有${credentialName(miss)}` : ''}`;
			if (!course && where) how += ` · 在${where}上课`;
		}
		out.push({ id: p.award, name: p.name, kind: 'degree', held, opens, how });
	}
	const v = s.visa;
	if (v.degree === 'master' || v.course?.award === 'master') {
		out.push({ id: 'master', name: '硕士学位（签证课程）', kind: 'degree', held: v.degree === 'master', opens: ['移民打分的学历分'], how: v.degree === 'master' ? '' : `签证课程在读，第 ${(v.course?.end ?? 0) + 1} 天毕业` });
	}
	for (const c of CERTS) {
		if (seen.has(c.id)) continue;
		seen.add(c.id);
		const held = s.certs.includes(c.id);
		const career = CAREERS.find((x) => x.id === c.career);
		const opens = [...jobsNeeding(c.id), ...PROGRAMS.filter((q) => q.needs?.includes(c.id)).map((q) => `报读${q.name}`), ...(career && c.payBonus > 0 ? [`${career.name}每班工资 +${Math.round(c.payBonus * 100)}%`] : [])];
		const where = placesText(region, c.where);
		const hours = Math.round((c.minutes / 60) * 10) / 10;
		out.push({ id: c.id, name: c.name, kind: 'cert', held, opens, how: held ? '' : `$${c.price}，${hours} 小时${c.hours ? `，每天 ${hoursLabel(c.hours)} 开课` : ''}${where ? ` · 在${where}考` : ''}` });
	}
	// 拿到的排前面；sort 稳定，各自保持原来的先后
	return out.sort((a, b) => Number(b.held) - Number(a.held));
}

/** 证件夹卡片。没拿到的那几张收在折叠里：这页先看手里有什么 */
export function walletCard(entries: WalletEntry[], esc: Esc): string {
	const held = entries.filter((e) => e.held), rest = entries.filter((e) => !e.held);
	const row = (e: WalletEntry) => `<div class="wallet-item${e.held ? ' held' : ''}"><span class="wallet-kind">${e.kind === 'degree' ? '学历' : '证书'}</span><span class="wallet-body"><b>${esc(e.name)}</b>${e.opens.length ? `<small>${esc(`${e.held ? '用在' : '有了可以'}：${e.opens.join('、')}`)}</small>` : ''}${e.how ? `<small>${esc(`怎么拿：${e.how}`)}</small>` : ''}</span><span class="sr">${e.held ? '（已持有）' : '（还没有）'}</span></div>`;
	const heldHtml = held.length ? `<div class="wallet">${held.map(row).join('')}</div>` : '<p>手里还没有学历和证书。有的工作入行就要证，下面写了每张怎么拿。</p>';
	const restHtml = rest.length ? `<details class="wallet-more"${held.length ? '' : ' open'}><summary>还没拿到的 ${rest.length} 张</summary><div class="wallet">${rest.map(row).join('')}</div></details>` : '';
	return `<div class="card"><h3>证件夹 ${held.length}/${entries.length}</h3><p class="muted">学历和证书。考证和上课在今天页的学习抽屉里（要人在能考的地方）。</p>${heldHtml}${restHtml}</div>`;
}

// ---------- 收藏总览 ----------
export interface ShelfTile { id: string; icon: string; name: string; got: number; total: number }

/** 一共收了多少：各项相加（上限按各项自己的总数，不会超过 100%） */
export function shelfTotal(tiles: ShelfTile[]): { got: number; total: number; pct: number } {
	const got = tiles.reduce((n, t) => n + Math.min(t.got, t.total), 0);
	const total = tiles.reduce((n, t) => n + t.total, 0);
	return { got, total, pct: total > 0 ? Math.floor((got / total) * 100) : 0 };
}

/** 收藏总览：每一类一格（收了几个、一共几个），最上面是合计。格子不是按钮，下面就是各类的卡片 */
export function shelfCard(tiles: ShelfTile[], esc: Esc): string {
	const all = shelfTotal(tiles);
	const cells = tiles.map((t) => {
		const pct = t.total > 0 ? Math.min(100, Math.round((t.got / t.total) * 100)) : 0;
		return `<div class="shelf-cell${t.total > 0 && t.got >= t.total ? ' full' : ''}"><span class="shelf-ico" aria-hidden="true">${esc(t.icon)}</span><b>${esc(t.name)}</b><span class="shelf-n">${Math.min(t.got, t.total)}/${t.total}</span><span class="bar" aria-hidden="true"><i style="width:${pct}%"></i></span></div>`;
	}).join('');
	return `<div class="card"><h3>收藏 ${all.got}/${all.total}</h3><p class="muted">一共收了 ${all.pct}%。每一类的明细在下面。</p><div class="shelf">${cells}</div></div>`;
}

// ---------- 地图路标 ----------
/** 地图下面那一行：钉住的目标在哪做。here：人就在那里 */
export function flagStrip(goalTitle: string, placeId: string, placeName: string, areaName: string, here: boolean, esc: Esc): string {
	const text = here ? `钉住的目标「${goalTitle}」在这里就能做` : `钉住的目标「${goalTitle}」在${placeName}${areaName ? `（${areaName}）` : ''}`;
	return `<button class="goal-flag" data-loc="${esc(placeId)}"><span aria-hidden="true">🚩</span><span class="flag-text">${esc(text)}</span><span class="flag-go">${here ? '回今天页' : '看怎么去'}</span></button>`;
}
