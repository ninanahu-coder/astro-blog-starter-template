// 签证状态接进买房和贷款（第二十六轮 U7，按 A 实现）：纯函数，只读存档和房源数据。
// 现实口径和出处见 docs/earth-game/home-and-vehicle.md「签证与买房、贷款」一节（查证日期 2026-12-06）：
// - 联邦（FIRB Guidance Note 6 v3）：2025-04-01 至 2027-03-31 外国人（含临时签证持有人）一般不得购买二手（已有）住宅；新房可以买，要先拿外国投资批准、交申请费。
// - 西澳 foreign transfer duty、南澳 foreign ownership surcharge：外国人买住宅加征房价 7%；临时签证算外国人，永居、公民不算。
// - 银行：临时签证的贷款成数通常封顶 80%（即首付至少 20%）。这一条只有贷款中介网站的说法，没有官方原文（未核实），按最保守的常见口径做。
// 游戏里房价约为现实的 1/5（data/properties.ts），FIRB 申请费按「现实价位查官方费率表，再除以 5」折算；附加费是比例，直接按游戏房价算。
import { downPayment, FINANCE } from './finance.ts';
import { isTemporary, visaKindNow } from './visa.ts';
import type { PlayerState, PropertyDef } from './types.ts';

/** 买家身份：本地（公民、本地出身、永居）／临时签证／签证已过期 */
export type BuyerStatus = 'local' | 'temporary' | 'expired';

export const ESTATE = {
	surcharge: 0.07, // 外国买家附加费：西澳、南澳都是房价的 7%（官方，2026-12-06 查证）。比例照搬现实，在游戏里收多少待平衡（交 Codex）
	tempMinDown: 0.2, // 临时签证的最低首付比例（银行贷款成数封顶 80%，中介网站口径，未核实官方）。待平衡（交 Codex）
	priceScale: 5, // 游戏房价 ≈ 现实房价 / 5（data/properties.ts 的约定）：FIRB 申请费按现实价位查表后除以它。待平衡（交 Codex）
	// FIRB 新房（非已有住宅）申请费，2026-27 财年（Schedule of fees v8，2026-07-01）：[现实成交价上限, 费用]。超过表的按每多 100 万 +$31,300 估
	firbFees: [[75_000, 4_600], [1_000_000, 15_600], [2_000_000, 31_300], [3_000_000, 62_600]] as const,
	banEnds: '2027-03-31', // 联邦禁止外国人买二手房的政策截止日（GN6 v3）；游戏里没有日历年份，一直按禁令期处理（最保守）
};

/** 现在按哪种身份买房、贷款 */
export function buyerStatus(s: PlayerState): BuyerStatus {
	const k = visaKindNow(s);
	if (k === 'expired') return 'expired';
	return isTemporary(k) ? 'temporary' : 'local';
}

/** 一套房是不是新建的（没人住过）。没写的按二手房 */
export const isNewBuild = (def: PropertyDef) => def.isNew === true;

/** FIRB 申请费（游戏金额）：按现实价位（游戏价 × priceScale）查表，再折回游戏金额 */
export function firbFee(price: number): number {
	const real = Math.max(0, price) * ESTATE.priceScale;
	// 第一档是「低于 $75,000」，之后各档是「不超过」
	const row = ESTATE.firbFees.find(([cap], i) => (i === 0 ? real < cap : real <= cap));
	const top = ESTATE.firbFees[ESTATE.firbFees.length - 1];
	const fee = row ? row[1] : top[1] + Math.ceil((real - top[0]) / 1_000_000) * 31_300;
	return Math.round(fee / ESTATE.priceScale);
}

export interface BuyTerms {
	status: BuyerStatus;
	/** 不能买的原因（过期签证、临时签证买二手房）；能买为 undefined */
	blocked?: string;
	surcharge: number; // 外国买家附加费
	fee: number; // FIRB 申请费
	extra: number; // 两者合计：全款和贷款买都要另外付
	downShare: number; // 贷款买的最低首付比例
	down: number; // 贷款买的首付（不含 extra）
	/** 买房卡上给临时签证持有人看的说明：拿到永居后少付多少（本地身份为空串） */
	note: string;
}

/** 这个玩家买这套房的条件：能不能买、额外费用、首付 */
export function buyTerms(s: PlayerState, def: PropertyDef): BuyTerms {
	const status = buyerStatus(s);
	if (status === 'local') return { status, surcharge: 0, fee: 0, extra: 0, downShare: FINANCE.minDown, down: downPayment(def), note: '' };
	if (status === 'expired') {
		return { status, blocked: '签证已过期，不能买房。先去「我」页重新申请签证', surcharge: 0, fee: 0, extra: 0, downShare: ESTATE.tempMinDown, down: downPayment(def, ESTATE.tempMinDown), note: '' };
	}
	const surcharge = Math.round(def.price * ESTATE.surcharge);
	const fee = firbFee(def.price);
	const down = downPayment(def, ESTATE.tempMinDown);
	const blocked = isNewBuild(def) ? undefined : '持临时签证不能买二手房（联邦禁止外国人购买已有住宅），只能买新房；拿到永居后就能买';
	const note = isNewBuild(def)
		? `临时签证买房：外国买家附加费 $${surcharge.toLocaleString('en-US')}（房价 ${Math.round(ESTATE.surcharge * 100)}%）+ 外国投资申请费 $${fee.toLocaleString('en-US')}，贷款首付至少 ${Math.round(ESTATE.tempMinDown * 100)}%。永居后无附加费、无申请费，首付 ${Math.round(FINANCE.minDown * 100)}% 起。`
		: '';
	return { status, blocked, surcharge, fee, extra: surcharge + fee, downShare: ESTATE.tempMinDown, down, note };
}

/** 签证过期时银行不受理新的贷款和信用卡（按揭、车贷、个人贷款、信用卡）；能申请返回 undefined */
export function visaLendBlocked(s: PlayerState): string | undefined {
	return buyerStatus(s) === 'expired' ? '签证已过期，银行不受理新的贷款和信用卡申请' : undefined;
}

/** 买这套房今天要付多少现金（全款：房价 + 额外费用；贷款：首付 + 额外费用）。模拟和提醒用 */
export function buyCash(s: PlayerState, def: PropertyDef, loan: boolean): number {
	const t = buyTerms(s, def);
	return (loan ? t.down : def.price) + t.extra;
}
