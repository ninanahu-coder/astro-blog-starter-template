// 身体提示（界面用，纯函数）：把 core/vitals 里看不见的隐藏属性翻成玩家看得懂的一句话。
// - bodyForecast：今天页状态卡下面的一两句「饱食约 2 小时后见底」「身心紧绷，饿得更快」
// - actBodyWarn：活动列表里做之前的提醒「做到一半会饿到见底」「做完精力只剩 6」
// - sleepFillText：「下一步」推荐睡觉时，精力回到哪里（精力上限不到 100 时写上限）
// 只读状态，不改数值；数值见 core/vitals.ts（待平衡）。返回纯文本，页面插进 HTML 前仍要 esc()。
import { bodyScaled, energyCap, minutesTo, moodletRegenMult, needRate, stress, VITALS } from '../core/vitals.ts';
import type { Effect, PlayerState } from '../core/types.ts';

/** 多久以内见底算「快了」，要提醒（游戏分钟） */
export const BODY_SOON = 180;
/** 做完一件事精力低于这个数就提醒 */
export const BODY_LOW_AFTER = 10;

const NAME: Record<'hunger' | 'energy', string> = { hunger: '饱食', energy: '精力' };

/** 分钟 → 「约 40 分钟」「约 2 小时」「约 1.5 小时」 */
export function aboutLabel(m: number): string {
	if (m < 60) return `约 ${Math.max(5, Math.round(m / 5) * 5)} 分钟`;
	const h = Math.round(m / 30) / 2;
	return `约 ${h} 小时`;
}

/** 醒着时饱食、精力各还能撑多少分钟（已见底为 0） */
export function runOut(s: PlayerState): Record<'hunger' | 'energy', number> {
	return {
		hunger: minutesTo(s.needs.hunger, needRate(s, 'hunger'), 0),
		energy: minutesTo(s.needs.energy, needRate(s, 'energy'), 0),
	};
}

/** 今天页状态卡下的身体提示，最多 2 句，没什么要说时为空数组 */
export function bodyForecast(s: PlayerState): string[] {
	const out: string[] = [];
	const left = runOut(s);
	for (const k of ['hunger', 'energy'] as const) {
		if (left[k] === 0) out.push(`${NAME[k]}见底了，健康每小时掉 ${VITALS.starvePerHour}，${k === 'hunger' ? '先吃点东西' : '先睡一觉'}`);
		else if (left[k] <= BODY_SOON) out.push(`${NAME[k]}${aboutLabel(left[k])}后见底，见底后开始掉健康`);
	}
	const st = stress(s);
	if (out.length < 2 && st > 0) out.push(`${s.needs.fun <= s.needs.social ? '太无聊' : '太孤单'}，身心紧绷，饿得更快`);
	if (out.length < 2 && s.health < 100 && s.needs.hunger >= VITALS.regenMinNeed && s.needs.energy >= VITALS.regenMinNeed) {
		out.push(`吃饱睡足，健康在慢慢回升${moodletRegenMult(s) > 1 ? '（维生素加快中）' : ''}`);
	}
	return out; // 两项见底最多两句，后两句都要求 out.length < 2
}

/**
 * 做这件事之前的身体提醒（只是估算，结算以服务器为准）：
 * 先流逝时间（期间饱食或精力见底就掉健康），再加减这件事的效果（体质影响精力消耗和睡觉恢复）。
 * 没问题返回空串
 */
export function actBodyWarn(s: PlayerState, fx: Effect, minutes: number): string {
	const asleep = !!fx.asleep;
	const left = runOut(s);
	// 期间见底：睡着只看饱食
	const hit = (['hunger', 'energy'] as const).find((k) => (asleep ? k === 'hunger' : true) && left[k] < minutes && minutes > 0);
	if (hit) return left[hit] === 0 ? `${NAME[hit]}已经见底，做这件事会一直掉健康` : `做到一半${hit === 'hunger' ? '会饿到见底' : '会累到见底'}，开始掉健康`;
	const en = bodyScaled(s, fx).needs?.energy ?? 0;
	if (en >= 0) return '';
	const after = Math.max(0, s.needs.energy - (asleep ? 0 : needRate(s, 'energy') * minutes)) + en;
	if (after <= 0) return '做完精力会见底，开始掉健康';
	return after < BODY_LOW_AFTER ? `做完精力只剩 ${Math.round(after)}` : '';
}

/** 「下一步」推荐睡觉时的说法：精力上限 100 时「能回满」，否则「能回到上限 88」 */
export function sleepFillText(s: PlayerState): string {
	const cap = Math.round(energyCap(s));
	return cap >= 100 ? '能回满' : `能回到精力上限 ${cap}`;
}

/** 状态环的读屏补充：精力环说上限（不到 100 时） */
export function ringExtra(s: PlayerState, key: string): string {
	if (key !== 'energy') return '';
	const cap = Math.round(energyCap(s));
	return cap < 100 ? `，上限 ${cap}` : '';
}
