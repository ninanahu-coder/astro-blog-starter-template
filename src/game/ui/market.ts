// 交易所（寄卖、拍卖）和面交换物的界面：只拼 HTML 字符串，所有插值经过页面传进来的 esc()。
// 规则检查用 core/exchange.ts 的同一套函数（只用来显示按钮状态，最终以服务端为准）。设计见 docs/earth-game/player-trade.md
// 页面按需加载本模块（打开社交页时），不进首屏。
// 交互（第二版，docs/earth-game/player-trade.md §6.1）：规则收进折叠区；「在卖的 / 我挂的」分页和筛选；
// 挂单、面交都分步走，每步写第几步、能回上一步；每个价格旁边写卖出到手多少、和商店价比贵还是便宜。
import { getItem } from '../core/attributes.ts';
import { EXCHANGE, feeOf, listBlocked, priceBand, refPrice, roomFor, sideValue, swapCashBand, type LotView, type SwapSide } from '../core/exchange.ts';
import { ITEMS } from '../data/items.ts';
import type { PlayerState } from '../core/types.ts';
import { lu } from './lu.ts';

type Esc = (s: unknown) => string;

/** 服务端 market list 的返回 */
export interface MarketData {
	lots: LotView[];
	mine: LotView[];
	mail: { id: string; cash: number; item: string | null; n: number; text: string; at: number }[];
	quota: { deals: number; volume: number; maxDeals: number; maxVolume: number };
	newbie: string | null;
}

/** 选「挂什么」时的界面状态：一步步填，hours 只有拍卖用 */
export interface SellPick {
	item?: string;
	kind?: 'fixed' | 'auction';
	hours?: number;
}

/** 面交换物正在选的内容；all：想要的东西列出全部（默认只列价值相近的几件） */
export interface SwapPick {
	to: string;
	name: string;
	give?: string;
	want?: string | '';
	all?: boolean;
}

/** 交易所卡片的分页和筛选（页面里记着，切页不丢） */
export type MarketTab = 'browse' | 'mine';
export type MarketFilter = 'all' | 'fixed' | 'auction' | 'afford';
export interface MarketView {
	tab: MarketTab;
	filter: MarketFilter;
}
export const MARKET_FILTERS: [MarketFilter, string][] = [['all', '全部'], ['fixed', '一口价'], ['auction', '拍卖'], ['afford', '买得起']];

/** 防诈骗和禁止真钱交易的提示（交易所和面交都显示；折叠区里是全文） */
export const SAFETY_TIP = '只用游戏币交易。禁止用真钱买卖游戏币、物品或角色（发现会清空交易所里的东西并停用交易）。不要相信「场外先转账」「代充」「加微信便宜卖」；任何人（包括自称客服的）都不会找你要同步码。';
/** 一直露在外面的短提示 */
export const SAFETY_SHORT = '只用游戏币交易，别信场外转账和代充；没人会找你要同步码。';

/** 剩余时间的说法：不到 1 分钟说「马上结束」，不到 30 分钟算「快结束」 */
export function timeLeft(endsAt: number, now: number): { text: string; soon: boolean } {
	const m = Math.max(0, Math.round((endsAt - now) / 60_000));
	if (m < 1) return { text: '马上结束', soon: true };
	if (m < 60) return { text: `还剩 ${m} 分钟`, soon: m < 30 };
	const h = Math.floor(m / 60);
	return { text: h >= 24 ? `还剩 ${Math.floor(h / 24)} 天${h % 24 ? ` ${h % 24} 小时` : ''}` : `还剩 ${h} 小时${m % 60 ? ` ${m % 60} 分` : ''}`, soon: false };
}

/** 和商店价比：便宜（绿）/ 贵（琥珀）/ 差不多（不标）。差价在 5% 以内算差不多 */
export function vsShop(itemId: string, price: number): { text: string; tone: 'cheap' | 'dear' | '' } {
	const ref = refPrice(itemId);
	if (ref === null) return { text: '', tone: '' };
	const d = price - ref;
	if (Math.abs(d) <= Math.max(1, ref * 0.05)) return { text: `和商店价 $${ref} 差不多`, tone: '' };
	return d < 0 ? { text: `比商店便宜 $${-d}`, tone: 'cheap' } : { text: `比商店贵 $${d}`, tone: 'dear' };
}

/** 卖出 price 时卖家到手（扣成交佣金） */
export const netOf = (price: number) => price - feeOf(price, EXCHANGE.commission);

/** 一件东西挂单时给的三个价：最低、商店价、最高 */
export function pricePresets(itemId: string): number[] {
	const b = priceBand(itemId);
	const ref = refPrice(itemId);
	if (!b || ref === null) return [];
	return [...new Set([b.min, Math.min(b.max, Math.max(b.min, ref)), b.max])];
}

/** 按筛选条件挑出要显示的拍品 */
export function filterLots(lots: LotView[], filter: MarketFilter, s: PlayerState): LotView[] {
	if (filter === 'fixed' || filter === 'auction') return lots.filter((l) => l.kind === filter);
	if (filter === 'afford') return lots.filter((l) => roomFor(s, l.item) >= 1 && !l.leading && s.cash >= (l.kind === 'fixed' ? l.price : l.next));
	return lots;
}

const tag = (text: string, tone: string) => (text ? `<span class="mk-tag${tone ? ' ' + tone : ''}">${text}</span>` : '');
const step = (n: number, total: number, title: string) => `<p class="mk-step">第 ${n} / ${total} 步 · ${title}</p>`;
const backBtn = (attr: string) => `<button ${attr}>上一步</button>`;

/** 邮箱汇总：一共多少钱、几件东西 */
export function mailSummary(mail: MarketData['mail']): { cash: number; items: number } {
	return { cash: mail.reduce((n, m) => n + m.cash, 0), items: mail.reduce((n, m) => n + (m.item ? m.n : 0), 0) };
}

/** 交易所卡片 */
export function marketCard(esc: Esc, s: PlayerState, d: MarketData | null, pick: SellPick | null, now: number, view: MarketView = { tab: 'browse', filter: 'all' }): string {
	const rules = `<details class="mk-rules"><summary>规则、手续费和安全须知</summary><ul>
		<li>一口价寄卖 ${EXCHANGE.fixedHours} 小时，拍卖 ${EXCHANGE.auctionHours.join(' 或 ')} 小时，买卖双方不用同时在线。</li>
		<li>挂单费 ${Math.round(EXCHANGE.listFeeRate * 100)}%（不退），卖出再扣 ${Math.round(EXCHANGE.commission * 100)}% 佣金；价格在商店价的 ${EXCHANGE.priceMin}–${EXCHANGE.priceMax} 倍之间。</li>
		<li>东西挂出就由交易所保管；出价的钱先扣下，被别人超过会全额退回邮箱。拍卖结束前 ${EXCHANGE.snipeMin} 分钟内有人出价，会顺延 ${EXCHANGE.snipeMin} 分钟。</li>
		<li>每天最多交易 ${EXCHANGE.dailyDeals} 笔、付出 $${EXCHANGE.dailyVolume}，和同一位玩家每天最多 ${EXCHANGE.pairDaily} 笔。</li>
		<li>${esc(SAFETY_TIP)}</li></ul></details>`;
	const head = `<h3>${lu('landmark')}交易所</h3><p class="muted">${esc(SAFETY_SHORT)}</p>`;
	if (!d) return `<div class="card market">${head}<p class="muted">正在读取交易所…</p>${rules}</div>`;
	const parts: string[] = [];
	// 新角色：说清楚还要等多久、现在能做什么
	if (d.newbie) parts.push(`<p class="mk-note">${esc(d.newbie)} 在那之前可以先逛逛，或者在「常遇见的人」里送礼、纯换物。</p>`);
	// 邮箱：有东西就放最上面，一键领
	if (d.mail.length) {
		const sum = mailSummary(d.mail);
		const what = [sum.cash ? `$${sum.cash}` : '', sum.items ? `${sum.items} 件东西` : ''].filter(Boolean).join(' 和 ');
		const rows = d.mail.map((m) => `<li class="rc-row"><span class="rc-k">${esc(m.text)}</span><span class="rc-v">${m.cash ? `$${m.cash}` : m.item ? `${getItem(m.item)?.icon ?? ''}×${m.n}` : ''}</span></li>`).join('');
		parts.push(`<div class="mk-mail">${lu('receipt')}<span class="body"><b>邮箱里有 ${what} 待领</b><small>卖出的货款、被超过的出价、拍到的东西都在这里</small></span><button class="primary" data-mkt="claim">全部领取</button></div><details class="mk-mail-list receipt"><summary>看明细 · ${d.mail.length} 笔</summary><ul class="rc-list">${rows}</ul></details>`);
	}
	const left = Math.max(0, d.quota.maxDeals - d.quota.deals);
	const room = Math.max(0, d.quota.maxVolume - d.quota.volume);
	parts.push(`<p class="muted">今天还能交易 ${left} 笔、付出 $${room}。</p>`);
	if (pick) {
		parts.push(sellPicker(esc, s, d, pick));
		return `<div class="card market">${head}${parts.join('')}${rules}</div>`;
	}
	const seg = `<div class="seg" role="tablist" aria-label="交易所">${([['browse', `在卖的 · ${d.lots.length}`], ['mine', `我挂的 · ${d.mine.length}`]] as const).map(([id, label]) => `<button role="tab" data-mkt="tab" data-v="${id}" class="${view.tab === id ? 'on' : ''}" aria-selected="${view.tab === id}">${label}</button>`).join('')}</div>`;
	parts.push(seg);
	if (view.tab === 'mine') parts.push(mineList(esc, d, now));
	else parts.push(browseList(esc, s, d, now, view.filter));
	// 挂单入口：两个分页都有
	const canSell = Object.keys(s.inventory).some((id) => priceBand(id));
	if (!d.newbie && canSell) parts.push(`<div class="inline" style="margin-top:10px"><button class="primary" data-mkt="sellpick">挂一件东西</button>${d.mine.length >= EXCHANGE.maxLots ? `<span class="muted">同时最多挂 ${EXCHANGE.maxLots} 件，先等卖掉或撤回一件</span>` : ''}</div>`);
	return `<div class="card market">${head}${parts.join('')}${rules}</div>`;
}

function browseList(esc: Esc, s: PlayerState, d: MarketData, now: number, filter: MarketFilter): string {
	const chips = `<div class="mk-filter" role="group" aria-label="筛选">${MARKET_FILTERS.map(([id, label]) => `<button data-mkt="filter" data-v="${id}" class="${filter === id ? 'on' : ''}" aria-pressed="${filter === id}">${label}</button>`).join('')}</div>`;
	if (!d.lots.length) return `${chips}<p class="mk-empty">现在还没有别人挂东西。你可以先挂一件：别人不用和你同时在线也能买。</p>`;
	const shown = filterLots(d.lots, filter, s).slice(0, 20);
	if (!shown.length) return `${chips}<p class="mk-empty">没有符合「${MARKET_FILTERS.find(([id]) => id === filter)![1]}」的东西，换个筛选看看。</p>`;
	const rows = shown.map((l) => {
		const it = getItem(l.item);
		if (!it) return '';
		const t = timeLeft(l.endsAt, now);
		const full = roomFor(s, l.item) < 1;
		if (l.kind === 'fixed') {
			const why = d.newbie ? '新角色还不能买' : full ? `${it.name}已经带满了` : s.cash < l.price ? `还差 $${l.price - s.cash}` : '';
			const cmp = vsShop(l.item, l.price);
			return `<div class="row mk-lot"><span class="ico">${it.icon}</span><span class="body">${esc(it.name)}<small>${esc(l.name)} 寄卖 · ${t.text}</small><span class="mk-tags">${tag(cmp.text, cmp.tone)}${why ? tag(esc(why), 'warn') : ''}</span></span><span class="meta"><button class="primary" data-mkt="buy" data-lot="${esc(l.id)}" ${why ? 'disabled' : ''} aria-label="花 $${l.price} 买下${esc(it.name)}">$${l.price} 买下</button></span></div>`;
		}
		const next = l.next;
		const why = l.leading ? '' : d.newbie ? '新角色还不能出价' : full ? `${it.name}已经带满了` : s.cash < next ? `还差 $${next - s.cash}` : '';
		const cmp = vsShop(l.item, next);
		const status = l.leading ? tag('你现在出价最高', 'cheap') : l.bid ? tag(`最高 $${l.bid}`, '') : tag(`起拍 $${l.price}，还没人出价`, '');
		const btn = l.leading
			? `<button disabled>你领先</button>`
			: `<button class="primary" data-mkt="bid" data-lot="${esc(l.id)}" data-amount="${next}" ${why ? 'disabled' : ''} aria-label="出价 $${next} 拍${esc(it.name)}">出 $${next}</button>`;
		return `<div class="row mk-lot"><span class="ico">${it.icon}</span><span class="body">${esc(it.name)}<small>${esc(l.name)} 拍卖 · ${t.text}</small><span class="mk-tags">${status}${t.soon ? tag('快结束', 'dear') : ''}${tag(cmp.text, cmp.tone)}${why ? tag(esc(why), 'warn') : ''}</span></span><span class="meta">${btn}</span></div>`;
	}).join('');
	const more = d.lots.length > shown.length && filter === 'all' ? `<p class="muted">按结束时间先后显示前 ${shown.length} 件。</p>` : '';
	const bidNote = shown.some((l) => l.kind === 'auction') ? `<p class="muted">出价的钱先扣下；被别人超过会全额退回邮箱，不会白扣。</p>` : '';
	return `${chips}<div class="list" style="margin-top:8px">${rows}</div>${more}${bidNote}`;
}

function mineList(esc: Esc, d: MarketData, now: number): string {
	if (!d.mine.length) return `<p class="mk-empty">你现在没有挂着的东西。挂出去以后，卖掉的钱会进上面的邮箱。</p>`;
	const rows = d.mine.map((l) => {
		const it = getItem(l.item);
		if (!it) return '';
		const t = timeLeft(l.endsAt, now);
		let what: string;
		if (l.kind === 'fixed') what = `一口价 $${l.price} · 卖出到手 $${netOf(l.price)}`;
		else if (l.bid) what = `拍卖 · 最高出价 $${l.bid}，到手约 $${netOf(l.bid)}`;
		else what = `拍卖 · 起拍 $${l.price}，还没人出价`;
		const canCancel = l.kind === 'fixed' || !l.bid;
		const note = canCancel ? '' : tag('有人出价了，不能撤回', '');
		return `<div class="row mk-lot"><span class="ico">${it.icon}</span><span class="body">${esc(it.name)}<small>${what} · ${t.text}</small>${note ? `<span class="mk-tags">${note}</span>` : ''}</span><span class="meta">${canCancel ? `<button data-mkt="cancel" data-lot="${esc(l.id)}" aria-label="撤回${esc(it.name)}">撤回</button>` : ''}</span></div>`;
	}).join('');
	return `<div class="list" style="margin-top:8px">${rows}</div><p class="muted">没卖掉的到期会退回邮箱；挂单费不退。</p>`;
}

function sellPicker(esc: Esc, s: PlayerState, d: MarketData, pick: SellPick): string {
	const open = d.mine.length;
	const cancel = '<button data-mkt="pickcancel">不挂了</button>';
	const total = 3;
	if (!pick.item) {
		const rows = Object.keys(s.inventory).map((id) => getItem(id)).filter((x): x is NonNullable<typeof x> => !!x && !!priceBand(x.id))
			.map((it) => `<button class="row" data-mkt="pickitem" data-item="${esc(it.id)}"><span class="ico">${it.icon}</span><span class="body">${esc(it.name)} ×${s.inventory[it.id]}<small>商店价 $${it.price} · 能卖 $${priceBand(it.id)!.min}–$${priceBand(it.id)!.max}</small></span>${lu('chevron-right')}</button>`).join('');
		return `<div class="trade-pick">${step(1, total, '挑一件')}<b>挂哪一件？</b><div class="list" style="margin-top:8px">${rows || '<p class="muted">背包里没有能挂的东西。</p>'}</div><div class="inline" style="margin-top:8px">${cancel}</div></div>`;
	}
	const it = getItem(pick.item);
	if (!it) return '';
	if (!pick.kind) {
		const opt = (kind: 'fixed' | 'auction', title: string, sub: string) => `<button class="row" data-mkt="pickkind" data-kind="${kind}"><span class="body">${title}<small>${sub}</small></span>${lu('chevron-right')}</button>`;
		return `<div class="trade-pick">${step(2, total, '怎么卖')}<b>${it.icon} ${esc(it.name)}：怎么卖？</b><div class="list" style="margin-top:8px">${opt('fixed', '一口价寄卖', `定一个价，谁先付钱就卖给谁；挂 ${EXCHANGE.fixedHours} 小时`)}${opt('auction', '拍卖', `定起拍价，价高者得；${EXCHANGE.auctionHours.join(' 或 ')} 小时后成交`)}</div><div class="inline" style="margin-top:8px">${backBtn('data-mkt="back"')} ${cancel}</div></div>`;
	}
	const hours = pick.kind === 'fixed' ? EXCHANGE.fixedHours : pick.hours ?? EXCHANGE.auctionHours[EXCHANGE.auctionHours.length - 1];
	const hoursSeg = pick.kind === 'auction'
		? `<div class="seg" role="group" aria-label="拍卖时长" style="margin-top:8px">${EXCHANGE.auctionHours.map((h) => `<button data-mkt="pickhours" data-hours="${h}" class="${hours === h ? 'on' : ''}" aria-pressed="${hours === h}">${h} 小时</button>`).join('')}</div>`
		: '';
	const rows = pricePresets(it.id).map((pr) => {
		const why = listBlocked(s, { kind: pick.kind!, item: it.id, price: pr, hours }, open);
		const fee = feeOf(pr, EXCHANGE.listFeeRate);
		const cmp = vsShop(it.id, pr);
		const label = pick.kind === 'fixed' ? `卖 $${pr}` : `起拍 $${pr}`;
		const sub = pick.kind === 'fixed' ? `卖出到手 $${netOf(pr)} · 现在付挂单费 $${fee}` : `至少到手 $${netOf(pr)} · 现在付挂单费 $${fee}`;
		return `<button class="row" data-mkt="sell" data-item="${esc(it.id)}" data-kind="${pick.kind}" data-price="${pr}" data-hours="${hours}" ${why ? 'disabled' : ''}><span class="body">${label}<small>${why ? esc(why) : sub}</small>${cmp.text ? `<span class="mk-tags">${tag(cmp.text, cmp.tone)}</span>` : ''}</span>${lu('chevron-right')}</button>`;
	}).join('');
	return `<div class="trade-pick">${step(3, total, '定价')}<b>${it.icon} ${esc(it.name)}：${pick.kind === 'fixed' ? '一口价' : '起拍价'}定多少？</b>${hoursSeg}<div class="list" style="margin-top:8px">${rows}</div><p class="muted">价格只能在商店价 $${it.price} 的 ${EXCHANGE.priceMin}–${EXCHANGE.priceMax} 倍之间；点一下就挂出，东西交给交易所保管。</p><div class="inline" style="margin-top:8px">${backBtn('data-mkt="back"')} ${cancel}</div></div>`;
}

const side = (item: string | undefined, cash = 0): SwapSide => ({ items: item ? [{ item, n: 1 }] : [], cash });

/** 面交的加钱选项：不加钱；按商店价差价由少的一方补（差价不在允许区间时不给这个选项） */
export function swapCashOptions(give: string | undefined, want: string | undefined): { label: string; give: number; want: number }[] {
	const out = [] as { label: string; give: number; want: number }[];
	if (give && want) out.push({ label: '直接换', give: 0, want: 0 });
	const g = sideValue(side(give));
	const w = sideValue(side(want));
	if (w > g && want) {
		const band = swapCashBand(side(want), side(give));
		const d = w - g;
		if (band && d >= band.min && d <= band.max) out.push({ label: `我补 $${d}`, give: d, want: 0 });
	}
	if (g > w && give) {
		const band = swapCashBand(side(give), side(want));
		const d = g - w;
		if (band && d >= band.min && d <= band.max) out.push({ label: `对方付我 $${d}`, give: 0, want: d });
	}
	return out;
}

/** 想要的东西按和「我拿出的」价值相近排序：差得越少越靠前；没拿东西时按价格从低到高 */
export function wantOrder(give: string | undefined): typeof ITEMS {
	const g = give ? refPrice(give) ?? 0 : 0;
	return ITEMS.filter((it) => it.price > 0 && it.id !== give).sort((a, b) => (give ? Math.abs(a.price - g) - Math.abs(b.price - g) : a.price - b.price) || a.price - b.price);
}
/** 想要的东西默认先列几件 */
export const WANT_SHOWN = 8;

/** 按商店价比一笔面交：你给出的总价值、拿到的总价值（给收发双方判断划不划算） */
export function swapValues(give: SwapSide, want: SwapSide): { out: number; got: number } {
	return { out: sideValue(give) + give.cash, got: sideValue(want) + want.cash };
}

/** 面交换物的选择器：先选给什么、再选要什么、最后核对清单再发 */
export function swapPicker(esc: Esc, s: PlayerState, pick: SwapPick): string {
	const cancel = '<button data-swap="cancel">不换了</button>';
	const tip = `<p class="muted">${esc(SAFETY_SHORT)}</p>`;
	const total = 3;
	if (pick.give === undefined) {
		const rows = Object.keys(s.inventory).map((id) => getItem(id)).filter((x): x is NonNullable<typeof x> => !!x && !!priceBand(x.id))
			.map((it) => `<button class="row" data-swap="give" data-item="${esc(it.id)}"><span class="ico">${it.icon}</span><span class="body">${esc(it.name)} ×${s.inventory[it.id]}<small>商店价 $${it.price}</small></span>${lu('chevron-right')}</button>`).join('');
		return `<div class="trade-pick">${step(1, total, '你拿出什么')}<b>和${esc(pick.name)}面交：你拿出什么？</b><div class="list" style="margin-top:8px">${rows}<button class="row" data-swap="give" data-item=""><span class="body">什么也不拿<small>只出钱，买对方的东西</small></span>${lu('chevron-right')}</button></div>${tip}<div class="inline" style="margin-top:8px">${cancel}</div></div>`;
	}
	if (pick.want === undefined) {
		const list = wantOrder(pick.give || undefined);
		const shown = pick.all ? list : list.slice(0, WANT_SHOWN);
		const rows = shown.map((it) => `<button class="row" data-swap="want" data-item="${esc(it.id)}"><span class="ico">${it.icon}</span><span class="body">${esc(it.name)}<small>商店价 $${it.price}</small></span>${lu('chevron-right')}</button>`).join('');
		const more = !pick.all && list.length > shown.length ? `<button data-swap="all">显示全部 ${list.length} 件</button>` : '';
		const sellRow = pick.give ? '<button class="row" data-swap="want" data-item=""><span class="body">什么也不要<small>把东西卖给对方，收钱</small></span>' + lu('chevron-right') + '</button>' : '';
		return `<div class="trade-pick">${step(2, total, '想换来什么')}<b>想从${esc(pick.name)}那里换来什么？</b><p class="muted">${pick.give ? '价值和你拿出的差不多的排在前面。' : '按价格从低到高。'}对方有没有，发出去后由对方决定。</p><div class="list" style="margin-top:8px">${sellRow}${rows}</div><div class="inline" style="margin-top:8px">${more}${backBtn('data-swap="back"')} ${cancel}</div></div>`;
	}
	const opts = swapCashOptions(pick.give || undefined, pick.want || undefined);
	const g = pick.give ? getItem(pick.give) : undefined;
	const w = pick.want ? getItem(pick.want) : undefined;
	const rows = opts.map((o) => {
		const giveSide = side(pick.give || undefined, o.give);
		const wantSide = side(pick.want || undefined, o.want);
		const fee = feeOf(o.give + o.want, EXCHANGE.swapFee);
		const outText = [g ? `${g.icon}${esc(g.name)}` : '', o.give ? `$${o.give}` : ''].filter(Boolean).join(' + ') || '—';
		const gotText = [w ? `${w.icon}${esc(w.name)}` : '', o.want ? `$${o.want}` : ''].filter(Boolean).join(' + ') || '—';
		const v = swapValues(giveSide, wantSide);
		const feeLine = o.want ? `<li class="rc-row down"><span class="rc-k">手续费（收钱的一方付）</span><span class="rc-v">−$${fee}</span></li>` : '';
		const blocked = o.give > s.cash ? `还差 $${o.give - s.cash}` : '';
		return `<div class="receipt mk-offer"><ul class="rc-list"><li class="rc-row"><span class="rc-k">你给出</span><span class="rc-v">${outText}</span></li><li class="rc-row up"><span class="rc-k">你拿到</span><span class="rc-v">${gotText}</span></li>${feeLine}<li class="rc-row flat"><span class="rc-k">按商店价</span><span class="rc-v">给出 $${v.out} · 拿到 $${v.got}</span></li></ul><div class="inline" style="margin-top:8px"><button class="primary" data-swap="send" data-give-cash="${o.give}" data-want-cash="${o.want}" ${blocked ? 'disabled' : ''}>${blocked ? esc(blocked) : `${esc(o.label)}，发给${esc(pick.name)}`}</button></div></div>`;
	}).join('');
	const none = '<p class="mk-empty">这样换不了：带钱的交易按商店价算，差价要在允许范围内。回上一步换一件试试。</p>';
	const note = `<p class="muted">发出后等${esc(pick.name)}同意，30 分钟没回应自动撤下；在那之前东西还在你背包里，随时能撤回。带钱的面交：收钱一方付 ${Math.round(EXCHANGE.swapFee * 100)}% 手续费，新角色不能带钱交易。</p>`;
	return `<div class="trade-pick">${step(3, total, '核对再发')}<b>${g ? `${g.icon} ${esc(g.name)}` : '钱'} ⇄ ${w ? `${w.icon} ${esc(w.name)}` : '钱'}</b>${rows || none}${note}${tip}<div class="inline" style="margin-top:8px">${backBtn('data-swap="back"')} ${cancel}</div></div>`;
}

/** 收到的面交请求的一行说明 */
export function swapDesc(esc: Esc, give?: SwapSide, want?: SwapSide): string {
	const d = (x?: SwapSide) => {
		if (!x) return '';
		const items = x.items.map((y) => { const it = getItem(y.item); return it ? `${it.icon}${esc(it.name)}${y.n > 1 ? `×${y.n}` : ''}` : ''; });
		return [...items, ...(x.cash ? [`$${x.cash}`] : [])].join('、') || '什么也没有';
	};
	return `拿出 ${d(give)}，想换你的 ${d(want)}`;
}

/**
 * 收到面交时给收件人看的划算程度（按商店价，站在收件人这边算）：对方给出的是收件人拿到的。
 * 差 10% 以内算差不多；只用来提醒，不拦。
 */
export function swapFairness(give?: SwapSide, want?: SwapSide): { text: string; tone: 'cheap' | 'dear' | '' } {
	if (!give || !want) return { text: '', tone: '' };
	const v = swapValues(give, want);
	const got = v.out; // 收件人拿到的 = 发起人给出的
	const out = v.got;
	const d = got - out;
	if (Math.abs(d) <= Math.max(1, Math.max(got, out) * 0.1)) return { text: `按商店价差不多（你拿到 $${got}，给出 $${out}）`, tone: '' };
	return d > 0 ? { text: `按商店价你多拿 $${d}`, tone: 'cheap' } : { text: `按商店价你亏 $${-d}，想清楚再同意`, tone: 'dear' };
}
