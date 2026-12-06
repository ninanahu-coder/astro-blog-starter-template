// 声望等级加成（第二十六轮体检 U11，方案 A）：声望过了升职门槛以后还有用。
// 每一档给多少写在这里，规则在 core/perks.ts 的 levelPerks()；说明见 docs/earth-game/level-perks.md。
// 下面所有数值都是初始值，待平衡（交 Codex）。

export interface PerkTier {
	/** 从这一级（level().lv，1–10）起生效 */
	lv: number;
	/** 租房申请成功率加多少（加在 applyOdds 里，和别的因素一样钳在 0.05–0.95） */
	rentOdds: number;
	/** 熟客折扣：在常去的地方（到访 ≥ REGULAR_VISITS 次）买东西少付的比例 */
	regular: number;
}

/** 按等级从低到高；没写的等级沿用下面最近的一档。待平衡（交 Codex） */
export const PERK_TIERS: PerkTier[] = [
	{ lv: 1, rentOdds: 0, regular: 0 },
	{ lv: 2, rentOdds: 0.02, regular: 0 },
	{ lv: 3, rentOdds: 0.03, regular: 0 },
	{ lv: 4, rentOdds: 0.05, regular: 0.03 },
	{ lv: 5, rentOdds: 0.07, regular: 0.05 },
	{ lv: 6, rentOdds: 0.08, regular: 0.06 },
	{ lv: 7, rentOdds: 0.1, regular: 0.08 },
];

/** 熟人价：声望到体验的 vipLevel 起，这项体验少付的比例。待平衡（交 Codex） */
export const VIP_EXP_DISCOUNT = 0.25;

/** 到过几次算「常去的地方」（state.visited 里的到访次数）。待平衡（交 Codex） */
export const REGULAR_VISITS = 5;
