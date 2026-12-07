// 「这里」页的自然现象卡（玩法见 docs/earth-game/nature.md）：这里能看的、下一次什么时候、别处最近有什么、图鉴进度。
// 只拼 HTML：所有插进去的字符串都过 esc；按钮 data-nature 由 earth.astro 的点击处理发 { t: 'nature', id } 动作。
import { natureAt, natureProgress, natureSoon, spanLabel, monthsLabel, type NatureStatus } from '../core/nature.ts';
import { getLocation } from '../core/engine.ts';
import { dayOf } from '../core/time.ts';
import type { PlayerState, Region } from '../core/types.ts';
import { NATURE as NATURE_ALL } from '../data/nature.ts';

type Esc = (s: string) => string;

/** 0 → 今天，1 → 明天，其余「N 天后」 */
export const inDaysLabel = (n: number) => (n <= 0 ? '今天' : n === 1 ? '明天' : `${n} 天后`);

function when(st: NatureStatus, clock: number): string {
	if (!st.span) return st.def.months ? `近四周看不到；季节是 ${monthsLabel(st.def.months)}` : '近四周看不到';
	return `下一次：${inDaysLabel(dayOf(st.span[0]) - dayOf(clock))} ${spanLabel(st.span)}`;
}

/** 当地人才知道：只列这个地点的（没写 loc 的各处都列），每条带出处链接 */
export function localTips(d: NatureStatus['def'], loc: string | undefined, esc: Esc): string {
	return (d.local ?? []).filter((t) => !t.loc || !loc || t.loc === loc).map((t) => `<small class="muted nature-local">📌 当地人才知道：${esc(t.text)} <a href="${esc(t.source)}" target="_blank" rel="noopener">来源</a></small>`).join('');
}

function row(st: NatureStatus, s: PlayerState, esc: Esc, thumb: (key: string) => string): string {
	const d = st.def;
	const cost = d.price ? `$${d.price}` : '免费';
	const head = `${st.seen ? '✅ ' : '✨ '}${esc(d.name)} · ${cost}`;
	const sub = st.now
		? `现在就能看 · 大约 ${Math.round(d.minutes / 6) / 10} 小时 · ${st.seen ? '看过了，再看只加心情' : `第一次：声望 +${d.respect}，记进自然图鉴`}`
		: `${st.why ?? ''}。${when(st, s.clock)}`;
	const poor = st.now && d.price !== undefined && s.cash < d.price;
	return `<div class="row nature-row" style="margin-top:8px">${thumb('nature:' + d.id)}<span class="body">${head}<small>${esc(sub)}</small><small class="muted">${esc(d.how)}</small>${localTips(d, s.loc, esc)}</span>${st.now ? `<button data-nature="${esc(d.id)}" ${poor ? 'disabled' : ''}>去看</button>` : ''}</div>`;
}

export interface NatureCardOut { html: string; summary: string }

export function natureCard(s: PlayerState, region: Region, esc: Esc, thumb: (key: string) => string = () => ''): NatureCardOut {
	const here = natureAt(s, region).sort((a, b) => Number(b.now) - Number(a.now) || (a.next ?? Infinity) - (b.next ?? Infinity));
	const soon = natureSoon(s, region, 10).slice(0, 5);
	const prog = natureProgress(s);
	const loc = getLocation(region, s.loc);
	const hereHtml = here.length ? here.map((st) => row(st, s, esc, thumb)).join('') : `<p class="muted">${esc(loc?.name ?? '这里')}没有要等时候才看得到的自然现象。</p>`;
	const soonHtml = soon.length
		? `<details style="margin-top:8px"><summary>别处十天内能看的（${soon.length}）</summary>${soon.map((x) => `<p style="margin-top:6px">${x.def.icon} ${esc(x.def.name)} · ${esc(getLocation(region, x.loc)?.name ?? x.loc)} · ${esc(inDaysLabel(x.inDays))} ${esc(spanLabel(x.span))}</p>`).join('')}</details>`
		: '';
	const progHtml = `<p class="muted" style="margin-top:8px">自然图鉴：${prog.map((g) => `${g.icon} ${esc(g.name)} ${g.got}/${g.total}${g.done ? ' ✅' : ''}`).join(' · ')}</p>`;
	const html = `<div class="card nature"><h3>🌿 自然现象</h3><p class="muted">有的要等季节，有的要等满月、退潮或晴夜；条件对了才看得到，所有人看到的一样。</p>${hereHtml}${soonHtml}${progHtml}</div>`;
	const now = here.filter((x) => x.now);
	const summary = now.length ? `能看${now[0].def.name}` : soon.length ? `${inDaysLabel(soon[0].inDays)}${getLocation(region, soon[0].loc)?.name ?? ''}有${soon[0].def.name}` : '';
	return { html, summary };
}

/** 成长页图鉴分页里的「自然图鉴」：看过的显示名字和说明，没看过的只给季节和地点提示 */
export function natureDexHtml(s: PlayerState, region: Region, esc: Esc): string {
	const seen = new Set(s.nature.seen);
	const prog = natureProgress(s);
	const hint = (d: NatureStatus['def']) => [d.months ? monthsLabel(d.months) : d.doy ? '一年只有几晚' : '全年', d.locs.map((id) => getLocation(region, id)?.name).filter(Boolean).slice(0, 3).join('、')].filter(Boolean).join(' · ');
	return `<div class="card"><h3>自然图鉴 ${seen.size}/${NATURE_ALL.length}</h3><p>要算好季节、月相、潮汐和天气赶过去才看得到。一组集齐加声望。</p>
		<p>${prog.map((g) => `${g.icon} ${esc(g.name)} ${g.got}/${g.total}${g.done ? ' ✅' : ''}`).join(' · ')}</p>
		<div class="ach-grid">${NATURE_ALL.map((d) => seen.has(d.id)
			? `<div class="ach done"><span class="ach-ico" aria-hidden="true">${d.icon}</span><span><b>${esc(d.name)}</b><small>${esc(d.desc)} <a class="muted" href="${esc(d.source)}" target="_blank" rel="noopener">来源</a></small>${localTips(d, undefined, esc)}</span></div>`
			: `<div class="ach"><span class="ach-ico" aria-hidden="true">❔</span><span><b>？？？</b><small>${esc(hint(d))}</small></span><span class="sr">（还没看过）</span></div>`).join('')}</div></div>`;
}
