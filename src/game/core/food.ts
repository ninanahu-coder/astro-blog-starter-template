// 现在怎么吃上饭（第二十六轮 U13，loop-audit-r26.md D30）：纯函数，不改入参。
// 「吃顿饭」只在城镇类地点的营业时段，偏远地方是公路餐馆；夜里饭馆关门时，界面的「下一步」和模拟器的机器人都靠这里找替代：
// 这里能做的吃饭活动 → 包里的吃的 → 这里商店卖的吃的 → 等饭馆开门。测试「任何地点都有办法吃上饭」也用它。
import { activitiesAt, shopAt } from './engine.ts';
import { getItem } from './attributes.ts';
import { hourOf } from './time.ts';
import type { Activity, ItemDef, PlayerState, Region } from './types.ts';

export type FoodWay =
	| { kind: 'activity'; act: Activity }
	| { kind: 'use'; item: ItemDef }
	| { kind: 'buy'; item: ItemDef; price: number }
	/** 这里有吃饭的地方，只是还没开门：几点开（0–23） */
	| { kind: 'wait'; act: Activity; opens: number };

const hungerOf = (fx: { needs?: { hunger?: number } } | undefined) => fx?.needs?.hunger ?? 0;
/** 包里的、商店的东西至少补这么多饱食才算「吃的」：饮用水（+4）、电解质冲剂（+3）是喝的，不拿来当饭（第二十六轮复核） */
export const MIN_SNACK_HUNGER = 10;

/** 现在就能做的、能补饱食的活动，补得最多的在前 */
export function foodActsNow(state: PlayerState, region: Region): Activity[] {
	return activitiesAt(state, region)
		.filter((x) => !x.blocked && hungerOf(x.act.fx) > 0)
		.map((x) => x.act)
		.sort((a, b) => hungerOf(b.fx) - hungerOf(a.fx));
}

/** 现在吃上饭的最好办法；一样都没有返回 null */
export function foodNow(state: PlayerState, region: Region): FoodWay | null {
	if (state.pending) return null;
	const act = foodActsNow(state, region)[0];
	if (act) return { kind: 'activity', act };
	const have = Object.keys(state.inventory)
		.map((id) => getItem(id))
		.filter((it): it is ItemDef => !!it && hungerOf(it.use) >= MIN_SNACK_HUNGER && (state.inventory[it.id] ?? 0) > 0)
		.sort((a, b) => hungerOf(b.use) - hungerOf(a.use))[0];
	if (have) return { kind: 'use', item: have };
	const buy = shopAt(state, region)
		.filter((e) => !e.blocked && hungerOf(e.item.use) >= MIN_SNACK_HUNGER)
		.sort((a, b) => hungerOf(b.item.use) / b.price - hungerOf(a.item.use) / a.price)[0];
	if (buy) return { kind: 'buy', item: buy.item, price: buy.price };
	// 有吃饭的地方，只是时段不对：报最近的开门时间
	const closed = activitiesAt(state, region)
		.filter((x) => hungerOf(x.act.fx) > 0 && x.act.hours && x.blocked?.startsWith('营业时间'))
		.map((x) => ({ act: x.act, opens: x.act.hours![0], wait: (x.act.hours![0] - hourOf(state.clock) + 24) % 24 }))
		.sort((a, b) => a.wait - b.wait)[0];
	return closed ? { kind: 'wait', act: closed.act, opens: closed.opens } : null;
}
