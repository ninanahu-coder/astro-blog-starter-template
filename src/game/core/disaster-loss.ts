// 自然灾害的财产损失（第二十六轮 U10）：把 disasters.ts 的预警接到保险理赔上。设计见 docs/earth-game/disasters.md §14、insurance.md §11。
// 规则：
// - 逐日结算，每天只算一次（state.disasterDay 记已经算到哪天），跨天、离线补算都不重复；一次最多补算 DISASTER_CATCHUP_MAX 天。
// - 一天按「这天开始时」住处和车在哪里算：住处在 home.loc；车跟着人，在 state.loc。不住在灾区、人也不在灾区的不受影响。
// - 只算一场灾害「开始」那天（emergencyStarts：今天紧急警告、昨天不是），同一场灾害连着几天紧急警告，对同一样财产只结算一次。
// - 受损按几率（roll，来自存档种子），金额见 data/insurance.ts DISASTER_LOSS；走 settleLoss，传灾害开始那天，等待期内投保的不赔。
// 纯函数式：只改调用方已经 clone 过的 state；随机数由调用方传进来（引擎的 roll）。
import { emergencyStarts } from './disasters.ts';
import { settleLoss } from './insurance.ts';
import { tallyCash } from './tally.ts';
import { dayOf } from './time.ts';
import { HAZARDS } from '../data/disasters.ts';
import { DISASTER_LOSS } from '../data/insurance.ts';
import { VEHICLES } from '../data/vehicles.ts';
import type { Loss, PlayerState, Region } from './types.ts';

/** 日志里灾害损失那一行的开头（界面按它找最近的灾害结算） */
export const DISASTER_TAG = '【灾害损失】';
/** 一次最多往回补算几天（离线很久回来不会一下子算几年） */
export const DISASTER_CATCHUP_MAX = 366;

export interface DisasterHit {
	day: number;
	loc: string;
	hazard: 'cyclone' | 'bushfire' | 'flood';
	asset: 'home' | 'vehicle';
	text: string;
}

/**
 * 从 state.disasterDay + 1 结算到今天。carValue：车现在值多少（引擎的 resaleValue）；rnd：随机数（引擎的 roll）。
 * 返回这次结算出的损失（日志已经写好的句子在 text 里，调用方负责写进日志）。
 */
export function settleDisasters(state: PlayerState, region: Region, carValue: number, rnd: () => number): DisasterHit[] {
	const today = dayOf(state.clock);
	const last = Number.isFinite(state.disasterDay) ? Math.floor(state.disasterDay) : today;
	if (last >= today) return [];
	state.disasterDay = today;
	const hits: DisasterHit[] = [];
	const hasCar = VEHICLES.some((v) => v.id === state.vehicle);
	for (let day = Math.max(last + 1, today - DISASTER_CATCHUP_MAX + 1); day <= today; day++) {
		const places: [string, 'home' | 'vehicle'][] = [];
		if (state.home) places.push([state.home.loc, 'home']);
		if (hasCar) places.push([state.loc, 'vehicle']);
		for (const [locId, asset] of places) {
			const loc = region.locations.find((l) => l.id === locId);
			if (!loc) continue;
			for (const hazard of emergencyStarts(loc, day)) {
				if (hazard !== 'cyclone' && hazard !== 'bushfire' && hazard !== 'flood') continue;
				const rule = DISASTER_LOSS[hazard];
				if (!(rnd() < rule.chance)) continue;
				const amount = asset === 'home' ? rule.contents : Math.round(Math.max(0, carValue) * rule.carShare);
				if (!(amount > 0)) continue;
				const loss: Loss = { kind: asset === 'home' ? 'contents-hazard' : 'car-hazard', amount };
				const c0 = state.cash;
				const r = settleLoss(state, loss, day, carValue, day);
				tallyCash(state, asset === 'home' ? 'housing' : 'vehicle', state.cash - c0 - r.drawn); // 从储蓄取的钱 drawSavings 已记成「其他」收入
				hits.push({ day, loc: locId, hazard, asset, text: `${DISASTER_TAG}${loc.name}${HAZARDS[hazard].name}：${r.text}` });
			}
		}
	}
	return hits;
}

/** 存档清洗（save-sync.md §5）：旧存档没有这个字段，从今天起算（不回头补算以前的灾害）；钳到 [今天 − 补算上限, 今天]。幂等 */
export function cleanDisasterDay(raw: unknown, today: number): number {
	const t = Math.max(0, Math.floor(today));
	if (typeof raw !== 'number' || !Number.isFinite(raw)) return t;
	return Math.min(t, Math.max(Math.max(0, t - DISASTER_CATCHUP_MAX), Math.floor(raw)));
}
