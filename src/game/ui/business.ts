// 「地点」页的「副业与生意」卡片：下一步提示、这里能做的副业、我的店、能租的铺面、证照、本年账本。
// 只拼 HTML 字符串：所有来自数据或存档的文字都经过调用方传入的 esc()；按钮用 data-biz 属性，由页面统一派发成 { t: 'biz', … } 动作。
// 交互原则（第 2 版）：
// - 不能按的按钮旁边直接写原因（手机上没有悬停提示），缺证照时把「去做 / 开店」换成「先办某证」；
// - 人不在店里时给「去店里」（data-loc，打开出行页选中店铺所在地）；
// - 花大钱、不能反悔的操作（开店、辞退、关店）弹确认框，确认文字带上具体金额（data-biz-confirm）。
import {
	closeRefund, getLicenseDef, licenseExpires, gigsAt, licenseOffers, licenseValid, openBudget, openEstimate, resolveLicense, shopActions, shopBond, shopLicenses, shopOffersAt,
	shopSummary, stateOf,
} from '../core/business.ts';
import { dayOf } from '../core/time.ts';
import { canWork, visaKindNow } from '../core/visa.ts';
import { SELF_EMPLOY_NOTE } from '../data/visas.ts';
import { GST, SHOP_RULES } from '../data/business.ts';
import type { PlayerState, Region } from '../core/types.ts';
import type { ShopSiteDef, ShopTypeDef } from '../data/business.ts';
import { lu } from './lu.ts';
import { labeledWhy, whyLine } from './flow.ts';

type Esc = (s: unknown) => string;
const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
const why = (text: string | undefined, esc: Esc) => (text ? `<small class="muted" style="display:block;margin-top:2px">${esc(text)}</small>` : '');

/** 进货按钮一次进多少（旧接口，保留给模拟和旧测试）：补到上限，最多一批 100 单 */
export const restockLot = (stock: number, max: number) => Math.max(1, Math.min(100, max - stock));

/** 开店预算提示（第十四轮）：开张后第一周还要备多少钱；钱只够开门时提醒，但不拦 */
export function budgetNote(type: ShopTypeDef, site: ShopSiteDef, cash: number, s?: PlayerState): string {
	const b = openBudget(type, site);
	// 第二十九轮 A19：雇一个人看店以后一天大约净赚多少，开店前就能看出这家店养不养得起员工
	const e = s ? openEstimate(s, type, site) : undefined;
	const est = e ? `雇一个人看店：刚开张一天约卖 ${e.sold} 单，毛利 ${money(e.margin)}，减去店租和工资 ${money(e.fixed)}${e.gst ? `、GST ${money(e.gst)}` : ''}，一天约${e.net >= 0 ? '净赚' : '亏'} ${money(Math.abs(e.net))}（口碑起来后会变）。` : '';
	const base = `开张后还要备：第一批货 ${money(b.stock)}、一周店租 ${money(b.rent)}（雇一个人每周再加 ${money(b.staffWeek)}），手里最好有 ${money(b.total)} 以上。${est}`;
	return cash >= b.cost && cash < b.total ? `${base}⚠️ 现在的钱只够开门：进不了货就卖不出东西，店租照付会欠款。` : base;
}

/** 一天大约卖多少单：有最近记录用最近开门日的平均，没有就按客流和人手估 */
export function perDayEstimate(s: PlayerState): number {
	const sum = shopSummary(s);
	if (!sum) return 0;
	const { shop, type, site } = sum;
	const open = shop.hist.filter((h) => h.sold > 0);
	if (open.length) return Math.max(1, Math.round(open.reduce((n, h) => n + h.sold, 0) / open.length));
	const traffic = type.customers * site.traffic * (0.6 + (shop.rep / 100) * 0.8);
	return Math.max(1, Math.round(Math.min(traffic, Math.max(1, shop.staff) * type.perHand)));
}

/**
 * 进货的几个选项：「补 3 天的量」和「补满」（钱不够时变成「钱够的全进」）。
 * 返回空数组 = 进不了（满了或一单都买不起）；数量和服务端 restockShop 的截断口径一致
 */
export function restockChoices(stock: number, max: number, unitCost: number, cash: number, perDay: number): { qty: number; label: string }[] {
	const room = Math.max(0, max - stock);
	const afford = Math.max(0, Math.floor(cash / unitCost));
	const full = Math.min(room, afford);
	if (full < 1) return [];
	const out: { qty: number; label: string }[] = [];
	const three = Math.max(1, perDay * 3);
	if (three < full) out.push({ qty: three, label: '补 3 天的量' });
	out.push({ qty: full, label: full === room ? '补满' : '钱够的全进' });
	return out;
}

/** 一串证照里第一张还没有的；它自己的前置证（比如商号要先有 ABN）没有时，返回最前面那张 */
export function firstMissingLicense(s: PlayerState, ids: string[]): string | undefined {
	for (const id of ids) {
		if (licenseValid(s, id)) continue;
		const pre = firstMissingLicense(s, getLicenseDef(id)?.needs ?? []);
		return pre ?? id;
	}
	return undefined;
}

/** 「先办某证」按钮：这张证现在办得了才给（办不了就让原来的灰按钮和原因留着） */
function licenseFix(s: PlayerState, ids: string[], esc: Esc): string {
	const id = firstMissingLicense(s, ids);
	const offer = id ? licenseOffers(s).find((o) => o.lic.id === id) : undefined;
	if (!offer || offer.blocked) return '';
	const l = offer.lic;
	return `<button class="primary" data-biz="license" data-biz-id="${esc(l.id)}" data-cash-cost="${l.fee}" data-cash-label="办理证照">先办${esc(l.name.split(' ')[0])} · ${l.fee ? money(l.fee) : '免费'}</button>`;
}

/** 店的警示（界面抽屉摘要和卡片顶部共用），按紧急程度排 */
export function shopAlerts(s: PlayerState): string[] {
	const sum = shopSummary(s);
	if (!sum) return [];
	const { shop, type, closeAt } = sum;
	const today = dayOf(s.clock);
	const out: string[] = [];
	// 第二十六轮 U3：签证过期的日子店停业，排在最前
	const shut = !canWork(s);
	if (shut) out.push('签证过期，暂停营业：不进账，房租和店员工资照付；续签后自动恢复');
	if (shop.debt) out.push(`欠款 ${money(shop.debt)}，到 ${money(closeAt)} 就倒闭`);
	if (!shut && shop.staff === 0 && shop.tend !== today) out.push('今天没人看店，不开门');
	if (shop.stock === 0) out.push('没货了，开门也卖不出去');
	else if (shop.stock < perDayEstimate(s)) out.push(`库存 ${shop.stock} 单，不够卖一天`);
	if (type.food) {
		const food = `food-${sum.site.state}`;
		const left = licenseExpires(s, food);
		if (!licenseValid(s, food)) out.push('食品登记过期了，被抽查要罚款');
		else if (left !== null && left - today <= 14) out.push(`食品登记 ${left - today} 天后到期，记得续办`);
	}
	return out;
}

/** 「工作」抽屉的一行摘要里关于店的那段 */
export function shopBrief(s: PlayerState): string {
	const sum = shopSummary(s);
	if (!sum) return '';
	const alerts = shopAlerts(s);
	return `你的${sum.type.name}${alerts.length ? ` · ${alerts[0]}` : ''}`;
}

/** 还没开始做生意时的下一步：先 ABN，再商号 */
export function bizNext(s: PlayerState, shopsHere = false): { text: string; lic: string } | undefined {
	if (s.biz.shop) return undefined;
	if (!licenseValid(s, 'abn')) return { text: '第一步：网上免费办 ABN（半小时）。送外卖、接摄影单、开店都要它。', lic: 'abn' };
	if (shopsHere && !licenseValid(s, 'bizname')) return { text: '想开店：再登记一个商号。卖吃的还要办店铺所在州的食品登记。', lic: 'bizname' };
	return undefined;
}

function openConfirm(type: ShopTypeDef, site: ShopSiteDef): string {
	const bond = shopBond(site);
	return `在${site.name}开${type.name}？\n现在一次付 ${money(type.fitout + bond)}：装修 ${money(type.fitout)}（关店不退）+ 押金 ${money(bond)}（${SHOP_RULES.bondWeeks} 周租金）。\n之后每天房租约 ${money(site.rent / 7)}，货要自己进；没人看店的日子不开门，房租照交。`;
}

function licenseChecklist(s: PlayerState, ids: string[], esc: Esc): string {
	return ids.map((id) => `${licenseValid(s, id) ? '✅' : '⬜'}${esc(getLicenseDef(id)?.name.split(' ')[0] ?? id)}`).join(' ');
}

/**
 * 第二十六轮 U9：持临时签证（或签证过期）的人做副业、开店前要知道：自雇不计签证工作经验，也没有自雇移民路线。
 * 本地人、永居不显示。返回 HTML（已过 esc），不显示时为空串
 */
export function selfEmployHtml(s: PlayerState, esc: Esc): string {
	const k = visaKindNow(s);
	if (k === 'none' || k === 'pr') return '';
	return `<p class="muted warn-text" style="margin-top:6px">🛂 ${esc(SELF_EMPLOY_NOTE)}</p>`;
}

export function bizCard(s: PlayerState, region: Region, esc: Esc): string {
	const gigs = gigsAt(s, region);
	const sum = shopSummary(s);
	const offers = sum ? [] : shopOffersAt(s);
	if (!gigs.length && !sum && !offers.length) return '';
	const today = dayOf(s.clock);
	const st = stateOf(s.loc);

	// 下一步
	const next = bizNext(s, offers.length > 0);
	const nextOffer = next && licenseOffers(s).find((o) => o.lic.id === next.lic);
	const nextHtml = next && nextOffer ? `<div class="row" style="margin-top:8px"><span class="ico">${nextOffer.lic.icon}</span><span class="body">${esc(next.text)}${why(nextOffer.blocked, esc)}</span>
		<button class="primary" data-biz="license" data-biz-id="${esc(next.lic)}" data-cash-cost="${nextOffer.lic.fee}" data-cash-label="办理证照" ${nextOffer.blocked ? 'disabled' : ''}>办${esc(nextOffer.lic.name.split(' ')[0])} · ${nextOffer.lic.fee ? money(nextOffer.lic.fee) : '免费'}</button></div>` : '';

	// 副业：能做的排前面；缺证时按钮换成「先办某证」
	const sorted = [...gigs].sort((a, b) => Number(!!a.blocked) - Number(!!b.blocked));
	const gigHtml = sorted.map(({ gig, range, blocked }) => {
		const fix = blocked?.startsWith('要先办') ? licenseFix(s, (gig.licenses ?? []).map((id) => resolveLicense(id, st)), esc) : '';
		const hours = Math.round(gig.minutes / 60 * 10) / 10;
		const detail = `${gig.desc} ${hours} 小时${gig.cost ? `，先垫 ${money(gig.cost)}` : ''}`;
		return `<div class="row" style="margin-top:8px"><span class="ico">${gig.icon}</span><span class="body">${esc(gig.name)} · 预计 ${money(range[0])}–${money(range[1])}<small>${esc(detail)}</small>${blocked ? `<small class="warn-text" style="display:block;margin-top:2px">${esc(blocked)}</small>` : ''}</span>
		${fix || `<button data-biz="gig" data-biz-id="${esc(gig.id)}" data-cash-cost="${gig.cost ?? 0}" data-cash-label="${esc(gig.name)}" ${blocked ? 'disabled' : ''}>去做</button>`}</div>`;
	}).join('');

	let shopHtml = '';
	if (sum) {
		const { shop, type, site, daily, recentNet, recentSold } = sum;
		const can = shopActions(s, region);
		const perDay = perDayEstimate(s);
		const alerts = shopAlerts(s);
		const away = can.restock?.startsWith('要到') ? can.restock : undefined;
		const days = Math.floor(shop.stock / perDay);
		const choices = restockChoices(shop.stock, type.maxStock, type.unitCost, s.cash, perDay);
		const { back } = closeRefund(shop);
		const btn = (op: string, label: string, reason: string | undefined, extra = '') => `<button data-biz="${op}" ${extra} ${reason ? 'disabled' : ''}>${label}</button>`;
		const restockBtns = choices.length
			? choices.map((c) => `<button data-biz="restock" data-biz-qty="${c.qty}" data-cash-cost="${c.qty * type.unitCost}" data-cash-label="进货">${c.label} ${c.qty} 单 · ${money(c.qty * type.unitCost)}</button>`).join('')
			: btn('restock', '进货', can.restock ?? '钱不够进货');
		// 不能按的原因：人不在店里时只说一次，其余逐个写在按钮下面
		const reasons = away ? [] : labeledWhy([['进货', choices.length ? undefined : can.restock ?? '钱不够进货'], ['看店', can.tend], ['雇人', can.hire], ['辞退', shop.staff > 0 ? can.fire : undefined]]);
		shopHtml = `<div style="margin-top:12px"><p><b>${type.icon} 我的${esc(type.name)} · ${esc(site.name)}</b></p>
			${alerts.map((a) => `<p class="warn-text" style="margin-top:4px">⚠️ ${esc(a)}</p>`).join('')}
			<div class="inline" style="margin-top:6px;flex-wrap:wrap;gap:6px">
				<span class="chip">库存 ${shop.stock}/${type.maxStock}${shop.stock ? `（约 ${days} 天）` : ''}</span>
				<span class="chip">店员 ${shop.staff}/${SHOP_RULES.maxStaff}</span>
				<span class="chip">口碑 ${Math.round(shop.rep)}</span>
				<span class="chip">每天固定 ${money(daily.total)}</span>
			</div>
			<p class="muted" style="margin-top:6px">最近 7 天卖出 ${recentSold} 单，净${recentNet >= 0 ? '赚' : '亏'} ${money(Math.abs(recentNet))}。房租每天 ${money(daily.rent)}${daily.wages ? `，工资养老金保险 ${money(daily.wages + daily.superPay + daily.comp)}` : ''}。每天的账在第二天第一次行动时结。</p>
			${away ? `<div class="row" style="margin-top:8px"><span class="ico">🚶</span><span class="body">${esc(away)}才能进货、看店、雇人<small>关店在哪都能办。</small></span><button class="primary" data-loc="${esc(site.loc)}">去店里</button></div>` : `
			<div class="inline" style="margin-top:8px;flex-wrap:wrap;gap:6px">
				${restockBtns}
				${btn('tend', `看店 ${SHOP_RULES.tendMinutes / 60} 小时`, can.tend, shop.staff === 0 && !can.tend ? 'class="primary"' : '')}
				${btn('hire', `雇人 · 每天 ${money(SHOP_RULES.staffWage)}`, can.hire)}
				${shop.staff ? btn('fire', '辞退一人', can.fire, `data-biz-confirm="${esc(`辞退一名店员？之后店里 ${shop.staff - 1} 人${shop.staff - 1 ? '' : '，没人看店的日子不开门'}。`)}"`) : ''}
			</div>
			${whyLine(reasons, esc)}`}
			<details style="margin-top:8px"><summary class="muted">关店</summary>
				<div class="row" style="margin-top:6px"><span class="body">现在关店${back >= 0 ? `能拿回约 ${money(back)}` : `还要倒贴约 ${money(-back)}`}<small>押金 ${money(shop.bond)}${shop.stock ? ` + 库存五折清货` : ''}${shop.debt ? ` − 欠款 ${money(shop.debt)}` : ''}；装修不退。</small></span>
				<button data-biz="close" data-biz-confirm="${esc(`确定关掉${site.name}的${type.name}？\n${back >= 0 ? `大约拿回 ${money(back)}` : `大约还要倒贴 ${money(-back)}`}，装修 ${money(type.fitout)} 不退。关了就不能恢复。`)}">关店</button></div>
			</details></div>`;
	} else if (offers.length) {
		const ready = offers.filter((o) => !o.blocked).length;
		const sites = [...new Map(offers.map((o) => [o.site.id, o.site])).values()];
		shopHtml = `<details style="margin-top:10px"${ready ? ' open' : ''}><summary class="muted">在这里开店 · ${sites.length} 个街区${ready ? ` · ${ready} 个现在就能开` : ''}</summary>
			${sites.map((site) => `<p style="margin-top:10px"><b>${esc(site.name)}</b> <span class="muted">每周租金 ${money(site.rent)} · ${esc(site.desc)}</span></p>
			${offers.filter((o) => o.site.id === site.id).map(({ type, cost, blocked }) => {
				const ids = shopLicenses(type, site);
				const fix = blocked?.startsWith('要先办') ? licenseFix(s, ids, esc) : '';
				return `<div class="row" style="margin-top:6px"><span class="ico">${type.icon}</span><span class="body">${esc(type.name)} · 开店 ${money(cost)}<small>${esc(type.desc)} 证照：${licenseChecklist(s, ids, esc)}</small><small>${esc(budgetNote(type, site, s.cash, s))}</small>${blocked && !fix ? `<small class="warn-text" style="display:block;margin-top:2px">${esc(blocked)}</small>` : ''}</span>
				${fix || `<button data-biz="open" data-biz-shop="${esc(type.id)}" data-biz-site="${esc(site.id)}" data-biz-confirm="${esc(openConfirm(type, site) + (selfEmployHtml(s, esc) ? `\n\n${SELF_EMPLOY_NOTE}` : ''))}" data-cash-cost="${cost}" data-cash-label="开店" ${blocked ? 'disabled' : ''}>开店</button>`}</div>`;
			}).join('')}`).join('')}</details>`;
	}

	const lic = licenseOffers(s);
	const soon = lic.filter((o) => o.valid && o.expires !== null && o.expires - today <= 14).length;
	const licHtml = `<details style="margin-top:10px"><summary class="muted">证照 · 已有 ${lic.filter((o) => o.valid).length}/${lic.length}${soon ? ` · ${soon} 张快到期` : ''} · 网上办，在哪都能办</summary>
		${lic.map(({ lic: l, valid, expires, blocked }) => {
			const left = expires !== null ? expires - today : null;
			const status = valid ? (left !== null ? `还有 ${left} 天到期` : '长期有效') : l.desc;
			return `<div class="row" style="margin-top:8px"><span class="ico">${valid ? '✅' : l.icon}</span><span class="body">${esc(l.name)} · ${l.fee ? money(l.fee) : '免费'}<small>${esc(status)}</small>${!valid && blocked ? why(blocked, esc) : ''}</span>
			${valid ? '<span class="meta muted">已办</span>' : `<button data-biz="license" data-biz-id="${esc(l.id)}" data-cash-cost="${l.fee}" data-cash-label="办理证照" ${blocked ? 'disabled' : ''}>${s.biz.lic[l.id] !== undefined ? '续办' : '办理'}</button>`}</div>`;
		}).join('')}</details>`;

	const book = s.biz.book;
	const gstLine = s.biz.gst ? '已登记 GST，营业额里的 1/11 要交给税局。' : `到 ${money(GST.threshold)} 要登记 GST（还差 ${money(Math.max(0, GST.threshold - book.gross))}）。`;
	const bookHtml = `<p class="muted" style="margin-top:8px">今年生意营业额 ${money(book.gross)}，净 ${money(book.net)}。${gstLine}</p>`;
	return `<div class="card"><h3>${lu('briefcase-business')}副业与生意</h3>${selfEmployHtml(s, esc)}${nextHtml}${gigHtml}${shopHtml}${licHtml}${bookHtml}</div>`;
}
