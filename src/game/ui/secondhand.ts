// 二手市场「邻里换手墙」卡片：只拼 HTML 字符串，所有来自数据和存档的文字都过 esc()。
// 点击由 earth.astro 的 [data-wall] 处理（不用 data-swap：那是 main 面交换物的选择器在用），发 { t: 'swap', ... } 给服务端结算。
//
// 交互（v142 改版）：先看清、再交接。
// - 挂单按分类分组，每条收成一行（东西、价钱、比新的便宜多少、可疑点色块），点开才是「怎么交接」两种方式；
// - 砍价跟着每条挂单走（勾选框 data-wall-haggle），旁边直接写成功率和砍下来的价；
// - 稳妥的方式是实心主按钮、写明为什么稳；有风险的方式是描边按钮、写明会亏什么；
// - 卖东西时没有可疑点的买家一键当面成交，有可疑点的买家默认「等钱到账再交货」。
// 展开状态用 data-open-key 记，重画后按 key 放回（不按序号：卖掉一件东西后序号会错位）。
import { lu } from './lu.ts';
import { buyBlocked, buyCost, goodName, haggleChance, newPrice, replacedFurniture, sellOffers, swapBoard, swapOwned, swapToday, type SwapListing, type SwapOffer } from '../core/secondhand.ts';
import type { PlayerState, Region } from '../core/types.ts';
import { BUYER_FLAGS, LISTING_FLAGS, SWAP, SWAP_GOODS, SWAP_NAME, SWAP_TIPS, type SwapFlag, type SwapKind } from '../data/secondhand.ts';

const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const money = (n: number) => `$${n.toLocaleString('en-US')}`;
/** 分类显示顺序：照数据表里第一次出现的顺序 */
const CATS = [...new Set(SWAP_GOODS.map((g) => g.cat))];

/** 可疑点色块：0 个绿、1 个黄、2 个以上红 */
export function riskChip(n: number): string {
	if (n <= 0) return '<span class="wall-chip ok">没看到可疑点</span>';
	return `<span class="wall-chip ${n === 1 ? 'warn' : 'bad'}">${n} 个可疑点</span>`;
}

const flagList = (flags: string[], table: SwapFlag[]) =>
	flags.length ? `<ul class="wall-flags">${flags.map((id) => `<li>${esc(table.find((f) => f.id === id)?.text ?? id)}</li>`).join('')}</ul>` : '';

/** 比新的便宜多少（整数百分比，至少 0） */
export const offNew = (l: Pick<SwapListing, 'good' | 'ask'>) => {
	const np = newPrice(l.good);
	return np > 0 ? Math.max(0, Math.round((1 - l.ask / np) * 100)) : 0;
};

/** 一种交接方式：标题、说明、按钮（能做时）或做不了的原因 */
function way(title: string, note: string, btn: string, blocked: string | undefined, cls: string): string {
	return `<div class="wall-way ${cls}"><div class="wall-way-text"><b>${title}</b><small>${note}</small>${blocked ? `<small class="wall-why">${esc(blocked)}</small>` : ''}</div>${blocked ? '' : btn}</div>`;
}

function listingItem(s: PlayerState, l: SwapListing, chance: number): string {
	const { name, icon } = l;
	const off = offNew(l);
	const where = l.remote ? `${esc(l.locName)}（外地）` : esc(l.locName);
	const head = `<summary class="wall-sum"><span class="ico">${esc(icon)}</span><span class="body">${esc(name)}<small>${where}${off ? ` · 比新的便宜 ${off}%` : ''}</small></span><span class="wall-price"><b>${money(l.ask)}</b>${l.done ? '<span class="wall-chip done">今天看过了</span>' : riskChip(l.flags.length)}</span></summary>`;
	if (l.done) return `<details class="wall-item done" data-open-key="wall-${esc(l.id)}">${head}<div class="wall-body"><p class="muted">这条你今天已经处理过了，明天墙上会换一批。</p></div></details>`;
	const facts: string[] = [`新的要 ${money(newPrice(l.good))}`];
	if (l.good.kind === 'vehicle') facts.push(`已开 ${l.km.toLocaleString('en-US')} 公里`, `离上次保养 ${l.since.toLocaleString('en-US')} 公里`, `车到手时另交过户印花税 ${money(buyCost(s, l, 'pickup').duty)}`);
	const swapOut = replacedFurniture(s, l);
	if (swapOut) facts.push(`买下会替换你现在的${swapOut.name}（旧的折现 ${money(swapOut.back)}）`);
	const pickBlocked = buyBlocked(s, l, 'pickup');
	const preBlocked = buyBlocked(s, l, 'prepay');
	const carry = buyCost(s, l, 'pickup').fee;
	const fee = buyCost(s, l, 'prepay').fee;
	const attrs = `data-wall="buy" data-wall-id="${esc(l.id)}" data-wall-ref="${esc(l.good.ref)}"`;
	const minutes = l.good.kind === 'vehicle' ? SWAP.testDriveMinutes : SWAP.pickupMinutes;
	const haggle = l.haggled < l.ask
		? `<label class="wall-haggle"><input type="checkbox" data-wall-haggle="${esc(l.id)}"> 先砍价：成功率约 ${Math.round(chance * 100)}%，成了只付 ${money(l.haggled)}，不成按 ${money(l.ask)}</label>`
		: '<p class="muted wall-note">卖家标的已经是底价，不用砍了。</p>';
	const pickup = way(
		l.good.kind === 'vehicle' ? '上门看车、试驾' : '上门看货、当面付款',
		`约 ${minutes} 分钟${carry ? ` · 你没有车，找人帮搬 ${money(carry)}` : ''} · 是骗子当场就能识破，一分钱不亏`,
		`<button class="primary" ${attrs} data-wall-how="pickup">${l.good.kind === 'vehicle' ? '去看车' : '去看货'}</button>`,
		pickBlocked, 'safe',
	);
	const prepay = way(
		'先转账，等对方送来',
		`运费 ${money(fee)} · 不用跑一趟，外地的也能买 · 遇到骗子钱拿不回来`,
		`<button ${attrs} data-wall-how="prepay">先转账 ${money(l.ask + fee)}</button>`,
		preBlocked, 'risky',
	);
	const flags = l.flags.length ? `<p class="wall-sub">要留意</p>${flagList(l.flags, LISTING_FLAGS)}` : '';
	return `<details class="wall-item" data-open-key="wall-${esc(l.id)}">${head}<div class="wall-body">
		<p class="muted wall-note">${facts.map(esc).join(' · ')}</p>${flags}${haggle}
		<p class="wall-sub">怎么交接</p>${pickup}${prepay}</div></details>`;
}

function buyerRow(kind: SwapKind, ref: string, o: SwapOffer, i: number, blocked: boolean): string {
	const attrs = `data-wall="sell" data-wall-kind="${kind}" data-wall-ref="${esc(ref)}" data-wall-buyer="${i}"`;
	const head = `<div class="wall-buyer-head"><b>买家 ${i + 1} 出 ${money(o.amount)}</b>${o.done ? '<span class="wall-chip done">谈过了</span>' : riskChip(o.flags.length)}</div>`;
	if (o.done) return `<div class="wall-buyer done">${head}</div>`;
	if (!o.flags.length) {
		const btn = blocked ? '' : `<button class="primary" ${attrs} data-wall-verify="0">当面成交</button>`;
		return `<div class="wall-buyer">${head}<div class="wall-way safe"><div class="wall-way-text"><small>约好当面付现金，${SWAP.quickMinutes} 分钟成交。</small></div>${btn}</div></div>`;
	}
	const btns = blocked ? '' : `<div class="wall-btns"><button class="primary" ${attrs} data-wall-verify="1">等钱到账再交货</button><button class="wall-link" ${attrs} data-wall-verify="0">不等了，直接交货</button></div>`;
	return `<div class="wall-buyer">${head}${flagList(o.flags, BUYER_FLAGS)}<small class="wall-note">等钱真的进了账户再交货要 ${SWAP.verifyMinutes} 分钟；是假付款的话，东西还在你手里。</small>${btns}</div>`;
}

/** 当前地点的换手墙卡片；这里没有换手墙返回空字符串 */
export function swapCard(s: PlayerState, region: Region): string {
	const board = swapBoard(s, region);
	if (!board) return '';
	const today = swapToday(s);
	const left = board.listings.filter((l) => !l.done).length;
	const sellLeft = Math.max(0, SWAP.sellDaily - today.sold);
	const chance = haggleChance(s, board.season);
	const status = [`今天在挂 ${left} 条`, `还能卖 ${sellLeft} 次`];
	if (s.swap.dodged || s.swap.lost) status.push(`识破骗局 ${s.swap.dodged} 次 · 被骗 ${s.swap.lost} 次`);
	const season = board.season.id === 'normal' ? '' : `<p class="wall-season"><span class="wall-chip season">${esc(board.season.name)}</span> ${esc(board.season.desc)}</p>`;
	const tips = `<details class="wall-tips" data-open-key="wall-tips"><summary>交接前看一眼：防骗四条</summary><ul>${Object.values(SWAP_TIPS).map((t) => `<li>${esc(t)}</li>`).join('')}</ul></details>`;
	const groups = CATS.map((cat) => {
		const items = board.listings.filter((l) => l.good.cat === cat).sort((a, b) => Number(a.done) - Number(b.done));
		if (!items.length) return '';
		const open = items.filter((l) => !l.done).length;
		return `<p class="wall-cat">${esc(cat)}<small>${open ? `${open} 条` : '都看过了'}</small></p>${items.map((l) => listingItem(s, l, chance)).join('')}`;
	}).join('');
	const buys = left ? groups : `<p class="muted">今天墙上的都看过了，明天会换一批。</p>${groups}`;
	const sells = swapOwned(s).map((g) => {
		const so = sellOffers(s, region, g.kind, g.ref);
		if (!so) return '';
		const { name, icon } = goodName(g);
		const live = so.offers.filter((o) => !o.done);
		const best = live.length ? Math.max(...live.map((o) => o.amount)) : 0;
		const sub = so.blocked ?? (live.length ? `${live.length} 个人出价，最高 ${money(best)}` : '今天的买家都谈过了');
		const vehicle = g.kind === 'vehicle' ? `<p class="muted wall-note">买家按里程出价：你的车已开 ${s.car.km.toLocaleString('en-US')} 公里。</p>` : '';
		return `<details class="wall-item" data-open-key="wall-sell-${g.kind}-${esc(g.ref)}"><summary class="wall-sum"><span class="ico">${esc(icon)}</span><span class="body">卖${esc(name)}<small>${esc(sub)}</small></span>${best && !so.blocked ? `<span class="wall-price"><b>${money(best)}</b></span>` : ''}</summary>
			<div class="wall-body">${vehicle}${so.blocked ? `<p class="wall-why">${esc(so.blocked)}</p>` : ''}${so.offers.map((o, i) => buyerRow(g.kind, g.ref, o, i, !!so.blocked)).join('')}</div></details>`;
	}).join('');
	return `<div class="card wall"><h3>${lu('users')}${esc(SWAP_NAME)}</h3>
		<p class="muted">附近的人挂出来的二手家具、电器、车和户外用品，点一条看详情再决定怎么交接。</p>
		<p class="wall-status">${status.map(esc).join(' · ')}</p>${season}${tips}
		<p class="section-title">在卖的</p>${buys}
		${sells ? `<p class="section-title">卖掉手上的东西</p>${sells}` : ''}</div>`;
}

/**
 * 点按钮之后、发给服务端之前要不要再问一句；不用问返回 null。
 * 只在有风险时问：先转账（钱可能拿不回来）、有可疑点的买家不等到账就交货（东西可能拿不回来）。
 * 写明具体金额和可疑点数量，不只是「确定吗」。
 */
export function wallConfirm(s: PlayerState, region: Region, a: { op: 'buy'; id: string; ref: string; how: 'pickup' | 'prepay' } | { op: 'sell'; kind: SwapKind; ref: string; buyer: number; verify: boolean }): string | null {
	if (a.op === 'buy') {
		if (a.how !== 'prepay') return null;
		const l = swapBoard(s, region)?.listings.find((x) => x.id === a.id && x.good.ref === a.ref);
		if (!l) return null;
		const { fee } = buyCost(s, l, 'prepay');
		const flags = l.flags.length ? `这条有 ${l.flags.length} 个可疑点。` : '';
		return `先转 ${money(l.ask + fee)}（含运费 ${money(fee)}）给还没见过面的卖家买${l.name}。${flags}如果对方是骗子，这笔钱拿不回来。确定先转账？`;
	}
	if (a.verify) return null;
	const so = sellOffers(s, region, a.kind, a.ref);
	const o = so?.offers[a.buyer];
	if (!so || !o || !o.flags.length) return null;
	const { name } = goodName(so.good);
	return `买家 ${a.buyer + 1} 有 ${o.flags.length} 个可疑点。钱还没到账就交出${name}，如果是假付款，东西就拿不回来了。确定不等了？`;
}
