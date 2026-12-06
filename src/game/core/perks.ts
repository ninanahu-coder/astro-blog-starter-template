// 声望等级加成（第二十六轮体检 U11，方案 A）：纯函数，不改入参。
// 声望到某一级后：租房申请更容易通过、在常去的地方买东西有熟客折扣、几项高价体验给熟人价。
// 体验只打折、不设门槛：最初版本让等级不够的人做不了，等于把开局就能做的内容收回去，和「给声望加用途」相反（主控验收时改）。
// 每档数值在 data/perks.ts（待平衡，交 Codex）；设计见 docs/earth-game/level-perks.md。
import { level, levelInfo } from './attributes.ts';
import { PERK_TIERS, REGULAR_VISITS, VIP_EXP_DISCOUNT, type PerkTier } from '../data/perks.ts';
import { EXPERIENCES } from '../data/experiences.ts';
import type { ExperienceDef, PlayerState } from './types.ts';

export interface LevelPerks {
	lv: number;
	title: string;
	/** 租房申请成功率加成 */
	rentOdds: number;
	/** 熟客折扣比例（只在常去的地方生效，见 regularDiscount） */
	regular: number;
	/** 到这一级已经有熟人价的体验 */
	vip: ExperienceDef[];
}

/** 第 lv 级适用的那一档：不超过 lv 的最高一档 */
export function tierAt(lv: number): PerkTier {
	let t = PERK_TIERS[0];
	for (const x of PERK_TIERS) if (x.lv <= lv) t = x;
	return t;
}

const vipExps = () => EXPERIENCES.filter((e) => (e.vipLevel ?? 0) > 1);

/** 某一级的全部加成（UI、测试用；lv 按 1–10 钳） */
export function perksAtLevel(lv: number): LevelPerks {
	const n = Math.max(1, Math.min(10, Math.floor(lv) || 1));
	const t = tierAt(n);
	return { lv: n, title: levelInfo(n)?.title ?? '', rentOdds: t.rentOdds, regular: t.regular, vip: vipExps().filter((e) => (e.vipLevel ?? 0) <= n) };
}

/** 现在的声望等级给的加成 */
export function levelPerks(state: PlayerState): LevelPerks {
	return perksAtLevel(level(state.respect).lv);
}

/** 这个地方是不是常去的地方（到访次数够了） */
export const isRegularAt = (state: PlayerState, loc = state.loc) => (state.visited?.[loc] ?? 0) >= REGULAR_VISITS;

/** 在这个地方买东西的熟客折扣比例：等级给了折扣、又是常去的地方才有；否则 0 */
export function regularDiscount(state: PlayerState, loc = state.loc): number {
	return isRegularAt(state, loc) ? levelPerks(state).regular : 0;
}

/** 这项体验现在给不给熟人价 */
export const expVip = (state: PlayerState, exp: ExperienceDef): boolean => (exp.vipLevel ?? 0) > 1 && level(state.respect).lv >= exp.vipLevel!;

/** 这项体验按现在的声望要付多少：够熟人价的等级打折，否则原价 */
export const expPrice = (state: PlayerState, exp: ExperienceDef): number => (expVip(state, exp) ? Math.round(exp.price * (1 - VIP_EXP_DISCOUNT)) : exp.price);

/** 收藏册里给有熟人价、还没到等级的项目标一句「（Lv4 起熟人价）」；已经是熟人价写「（熟人价）」；没有熟人价的返回空串 */
export function expLevelTag(state: PlayerState, exp: ExperienceDef): string {
	if (!((exp.vipLevel ?? 0) > 1)) return '';
	return expVip(state, exp) ? '（熟人价）' : `（Lv${exp.vipLevel} 起熟人价）`;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** 这一级的加成，写成给玩家看的几行（没有加成时返回空数组） */
export function perkLines(p: LevelPerks): string[] {
	const out: string[] = [];
	if (p.rentOdds > 0) out.push(`租房申请更容易通过（成功率 +${pct(p.rentOdds)}）`);
	if (p.regular > 0) out.push(`熟客折扣：在去过 ${REGULAR_VISITS} 次以上的地方买东西便宜 ${pct(p.regular)}`);
	if (p.vip.length) out.push(`熟人价（便宜 ${pct(VIP_EXP_DISCOUNT)}）：${p.vip.map((e) => e.name).join('、')}`);
	return out;
}

/** 从 a 档到 b 档多出来的加成（给玩家看的短句）；没有变化时返回空数组 */
export function perkGain(a: LevelPerks, b: LevelPerks): string[] {
	const lines: string[] = [];
	if (b.rentOdds > a.rentOdds) lines.push(`租房申请成功率 +${pct(b.rentOdds)}`);
	if (b.regular > a.regular) lines.push(`熟客折扣 ${pct(b.regular)}`);
	const fresh = b.vip.filter((e) => !a.vip.includes(e));
	if (fresh.length) lines.push(`${fresh.map((e) => `「${e.name}」`).join('')}熟人价`);
	return lines;
}

/** 下一个有新加成的等级，和比现在多出来的东西；已经没有更高的加成时返回 null */
export function nextPerkStep(state: PlayerState): { lv: number; title: string; need: number; lines: string[] } | null {
	const cur = levelPerks(state);
	for (let lv = cur.lv + 1; lv <= 10; lv++) {
		const p = perksAtLevel(lv);
		const lines = perkGain(cur, p);
		if (lines.length) return { lv, title: p.title, need: Math.max(0, (levelInfo(lv)?.floor ?? 0) - state.respect), lines };
	}
	return null;
}
