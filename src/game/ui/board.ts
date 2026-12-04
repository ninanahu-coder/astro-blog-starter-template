// 「社交」页的排行榜卡片（第一版，见 docs/earth-game/leaderboard.md）：只负责把服务端返回的榜单拼成 HTML。
// 服务端返回的所有字符串（名字、头像、徽章、称号、地区名）都过 esc()；数字先转成数字再插。

import { lu } from './lu.ts';

export type LbDimId = 'worth' | 'places' | 'dex' | 'respect' | 'contest';
export interface LbRowView { rank: number; name: string; avatar: string; score: number; day: number; me: boolean; badge?: string }
export interface LbData {
	q: { dim: LbDimId; scope: 'all' | 'season'; board: 'global' | 'region' | 'friends' };
	top: LbRowView[];
	me: LbRowView | null;
	total: number;
	mine: { status: 'on' | 'off' | 'hold' | 'none'; score: number | null };
	season: { label: string; daysLeft: number };
	pref: { on: boolean; anon: boolean; region: boolean; friends: boolean };
	titles: { text: string }[];
	region: { name: string } | null;
}

/** 维度按钮（和服务端 data/leaderboard.ts 的 LB_DIMS 一致；比赛只有赛季榜） */
export const LB_DIM_TABS: [LbDimId, string, boolean][] = [
	['worth', '💰 身家', true],
	['places', '📍 打卡', true],
	['dex', '📖 图鉴', true],
	['respect', '⭐ 声望', true],
	['contest', '🏆 比赛', false],
];

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** 分数怎么写：身家带 $，图鉴是千分比转成百分比，赛季榜带「+」 */
export function lbScoreText(dim: LbDimId, score: unknown, season: boolean): string {
	const n = num(score);
	const sign = season && n > 0 ? '+' : '';
	if (dim === 'worth') return `${sign}${n < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
	if (dim === 'dex') return `${sign}${(n / 10).toFixed(1)}%`;
	if (dim === 'places') return `${sign}${Math.round(n)} 个地点`;
	if (dim === 'contest') return `${Math.round(n)} 分`;
	return `${sign}${Math.round(n)}`;
}

/** 一个榜的查询条件写成一个键：页面按它缓存榜单，切回刚看过的榜不用再等 */
export type LbQuery = LbData['q'];
export const lbKey = (q: LbQuery) => `${q.dim}|${q.scope}|${q.board}`;

/** 切榜时记住的选择（只存在本机，坏数据回到默认） */
export function parseLbUi(raw: string | null): LbQuery {
	const def: LbQuery = { dim: 'worth', scope: 'season', board: 'global' };
	try {
		const v = JSON.parse(raw ?? 'null');
		if (!v || typeof v !== 'object') return def;
		const dim = LB_DIM_TABS.find((x) => x[0] === v.dim);
		return {
			dim: dim ? dim[0] : def.dim,
			scope: dim && !dim[2] ? 'season' : v.scope === 'all' ? 'all' : 'season',
			board: v.board === 'region' || v.board === 'friends' ? v.board : 'global',
		};
	} catch {
		return def;
	}
}

export interface LbUi extends LbQuery { loading: boolean; error: string; saving?: boolean }

const EMPTY: Record<LbQuery['board'], string> = {
	global: '还没有人上榜。',
	region: '这个州还没有人上榜，你可以是第一个。',
	friends: '常遇见的人里还没有人上榜。多去同一个地方，遇见的人会出现在这里。',
};

export function lbCardHtml(d: LbData | null, ui: LbUi, esc: (s: unknown) => string): string {
	const seg = (items: [string, string][], attr: string, cur: string) =>
		`<div class="seg" role="group">${items.map(([v, label]) => `<button data-lbq="${attr}:${v}" class="${cur === v ? 'on' : ''}" aria-pressed="${cur === v}">${label}</button>`).join('')}</div>`;
	const dimTab = LB_DIM_TABS.find((x) => x[0] === ui.dim)!;
	const head = `${seg(LB_DIM_TABS.map(([id, label]) => [id, label]), 'dim', ui.dim)}
		${dimTab[2] ? seg([['season', '本赛季'], ['all', '总榜']], 'scope', ui.scope) : ''}
		${seg([['global', '全服'], ['region', '地区'], ['friends', '好友']], 'board', ui.board)}`;
	if (!d) {
		// 还没有任何榜单：加载中只写一句；出错时给「重试」，不用找刷新按钮
		const msg = ui.loading || !ui.error ? '<p class="muted" role="status">正在加载…</p>'
			: `<p class="muted" role="status">${esc(ui.error)}</p><div class="inline" style="margin-top:8px"><button data-board>重试</button></div>`;
		return `<div class="card"><h3>${lu('trophy')}排行榜</h3>${head}${msg}</div>`;
	}
	// 手上的榜单不是现在选中的榜（刚切过去，新的还在路上）：旧列表先留着、变淡，不整块消失
	const stale = d.q.dim !== ui.dim || d.q.scope !== ui.scope || d.q.board !== ui.board;
	const season = d.q.scope === 'season';
	const row = (r: LbRowView) =>
		`<div class="row${r.me ? ' lb-me' : ''}"><span class="ico">${num(r.rank)}</span><span class="body">${esc(r.avatar)} ${r.me ? `<b>${esc(r.name)}（你）</b>` : esc(r.name)}${r.badge ? ` ${esc(r.badge)}` : ''}<small>${esc(lbScoreText(d.q.dim, r.score, season))}</small></span></div>`;
	const where = d.q.board === 'region' ? `${esc(d.region?.name ?? '')}榜` : d.q.board === 'friends' ? '好友榜（常遇见的人）' : '全服';
	const list = `${d.top.map(row).join('') || `<p class="muted">${EMPTY[d.q.board] ?? EMPTY.global}</p>`}${d.me && !d.top.some((r) => r.me) ? `<p class="muted" style="margin:6px 0">……</p>${row(d.me)}` : ''}`;
	const myScore = d.mine.score === null ? '' : `你的成绩：${esc(lbScoreText(d.q.dim, d.mine.score, season))}。`;
	const dis = ui.saving ? ' disabled' : '';
	const status = d.mine.status === 'off'
		? `<p>${myScore}你还没有上榜。上榜后别人能看到你的名字（或「匿名旅人」）和成绩，<b>不会显示位置</b>。</p>
			<div class="inline"><button class="primary" data-lbpref="on:1,anon:0"${dis}>用昵称上榜</button><button data-lbpref="on:1,anon:1"${dis}>匿名上榜</button></div>`
		: d.mine.status === 'hold'
			? `<p class="muted">${myScore}你的成绩涨得异常，正在复核，暂时不在公开榜上。复核期间不发赛季奖励。</p>`
			: d.mine.status === 'none'
				? `<p class="muted">${myScore}${season ? '本赛季还没有成绩。' : '这个榜上还没有你的成绩。'}</p>`
				: '';
	// 设置用开关写清现在的状态（「匿名：开」），按钮上不再是一句要人反过来理解的话
	const sw = (k: string, on: boolean, label: string) =>
		`<button data-lbpref="${k}:${on ? 0 : 1}" aria-pressed="${on}"${dis}>${label}：${on ? '开' : '关'}</button>`;
	const prefs = d.pref.on
		? `<details style="margin-top:8px"${ui.saving ? ' open' : ''}><summary>上榜设置${d.pref.anon ? ' · 匿名中' : ''}</summary><div class="inline" style="margin-top:6px;flex-wrap:wrap">
			${sw('anon', d.pref.anon, '匿名')}${sw('region', d.pref.region, '地区榜')}${sw('friends', d.pref.friends, '好友榜')}
			<button data-lbpref="on:0"${dis}>退出排行榜</button></div></details>`
		: '';
	const titles = d.titles.length ? `<p style="margin-top:8px">我的赛季称号：${d.titles.map((t) => esc(t.text)).join('、')}</p>` : '';
	// 切到新榜却拉不下来：说清楚现在看到的还是上一个榜，并给「重试」
	const note = stale ? (!ui.loading && ui.error ? `<p class="muted" role="status">${esc(ui.error)}，下面还是上一个榜。<button data-board>重试</button></p>` : '<p class="muted" role="status">正在加载…</p>') : ui.saving ? '<p class="muted" role="status">正在保存设置…</p>' : '';
	return `<div class="card"><h3>${lu('trophy')}排行榜 · ${esc(d.season.label)} 赛季</h3>${head}
		<p>${where} · 共 ${num(d.total)} 人上榜 · 本赛季还剩 ${num(d.season.daysLeft)} 天。成绩由服务端计算；赛季奖励只有称号和徽章。</p>
		${note}<div class="list${stale ? ' lb-stale' : ''}" style="margin-top:8px"${stale ? ' aria-busy="true"' : ''}>${list}</div>
		${stale ? '' : `${status}${titles}${prefs}`}
		<div class="inline" style="margin-top:8px"><button data-board ${ui.loading ? 'disabled' : ''}>${ui.loading ? '正在刷新…' : '刷新'}</button></div></div>`;
}

/** 按钮上的 data-lbpref="on:1,anon:0" → { on: true, anon: false }；只认四个开关 */
export function parseLbPref(v: string): Record<string, boolean> | null {
	const out: Record<string, boolean> = {};
	for (const part of v.split(',')) {
		const [k, x] = part.split(':');
		if (!['on', 'anon', 'region', 'friends'].includes(k) || (x !== '0' && x !== '1')) return null;
		out[k] = x === '1';
	}
	return Object.keys(out).length ? out : null;
}

/**
 * 给旧玩家的一次性上榜提示（弹窗内容）：排行榜改成「要本人同意」后，旧角色都下了榜。
 * 三个按钮都会把回答记到服务端（lbp:），之后在任何设备上都不再弹。全是静态文字，没有插值。
 */
export function lbAskHtml(): string {
	return `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="lbask-title">
		<div class="ev-body"><h2 id="lbask-title">🏆 排行榜要你同意才上榜</h2>
		<p>排行榜改版了：现在分身家、打卡、图鉴、声望、比赛五个榜，每 4 周一个赛季，赛季前 100 名有称号和徽章（只有外观）。</p>
		<p>以前所有人默认在净资产榜上，现在要你自己同意。上榜后别人能看到你的名字（或「匿名旅人」）和成绩，<b>不会显示你在哪里</b>。以后随时可以在「社交」页的排行榜里改。</p>
		<div class="list">
			<button class="row choice first" data-lbask="nick"><span class="label">用昵称上榜</span></button>
			<button class="row choice" data-lbask="anon"><span class="label">匿名上榜</span></button>
			<button class="row choice" data-lbask="no"><span class="label">暂不上榜</span></button>
		</div></div></div>`;
}

/** 弹窗按钮 → 要发给服务端的上榜设置 */
export function lbAskPref(v: string | undefined): Record<string, boolean> | null {
	return v === 'nick' ? { on: true, anon: false } : v === 'anon' ? { on: true, anon: true } : v === 'no' ? { on: false } : null;
}
