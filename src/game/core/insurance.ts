// 保险：保单生效判断、保费、理赔核算、存档清洗。纯函数，只依赖数据表；设计见 docs/earth-game/insurance.md。
// 改状态的只有 settleLoss（改调用方已经 clone 过的 state，和引擎里的结算函数一样）。
import { CLAIM_LOADING, CLAIM_WINDOW, CLAIMS_MAX, COVER_AHEAD_MAX, getPolicy, LOSS_LABEL, POLICIES, type PolicyDef } from '../data/insurance.ts';
import { VEHICLES } from '../data/vehicles.ts';
import { drawSavings } from './market.ts';
import type { Cover, Loss, PlayerState } from './types.ts';

/** 这张保单今天管不管用：已过等待期、没到期 */
export function coverActive(cover: Record<string, Cover>, id: string, day: number): boolean {
	const c = Object.hasOwn(cover, id) ? cover[id] : undefined;
	return !!c && c.from <= day && day < c.until;
}

/** 最近 CLAIM_WINDOW 天内的理赔次数 */
export function recentClaims(c: Cover | undefined, day: number): number {
	return c ? c.claims.filter((d) => d <= day && day - d < CLAIM_WINDOW).length : 0;
}

/** 下一期保费：基础保费 × (1 + 近一年理赔次数 × perClaim)，加价有上限 */
export function premiumFor(cover: Record<string, Cover>, id: string, day: number): number {
	const p = getPolicy(id);
	if (!p) return 0;
	const n = recentClaims(Object.hasOwn(cover, id) ? cover[id] : undefined, day);
	return Math.round(p.premium * (1 + Math.min(CLAIM_LOADING.max, n * CLAIM_LOADING.perClaim)));
}

/** 能不能买 / 续这张保单；能买返回 undefined，不能返回原因 */
export function insureBlocked(state: PlayerState, id: string, day: number): string | undefined {
	const p = getPolicy(id);
	if (!p) return '没有这种保险。';
	if (p.compulsory) return '强制险随车辆费用交，不用单独买。';
	if (p.needs === 'vehicle' && !VEHICLES.some((v) => v.id === state.vehicle)) return '你没有车。';
	if (p.needs === 'home' && !state.home) return '要先有住处。';
	const c = Object.hasOwn(state.cover, id) ? state.cover[id] : undefined;
	if (c && c.until > day && c.until + p.days - day > COVER_AHEAD_MAX) return '已经续到很久以后了。';
	const price = premiumFor(state.cover, id, day);
	if (state.cash < price) return `需要 $${price}`;
	return undefined;
}

/** 买或续一期：还没到期就从原到期日往后接（不重新等待）；已过期或第一次买，从 day + 等待期开始 */
export function extendCover(c: Cover | undefined, p: PolicyDef, day: number): Cover {
	if (c && c.until > day) return { from: c.from, until: c.until + p.days, claims: [...c.claims] };
	const from = day + p.wait;
	return { from, until: from + p.days, claims: c ? [...c.claims] : [] };
}

/**
 * 这张保单从哪天起开始的自然灾害才赔（第二十六轮 U10）：投保日（from − wait）+ disasterWait，不早于 from。
 * 按到期前续保，from 不变，所以不重新等；过期后重买，from 重新起算。
 */
export function disasterCoverFrom(c: Cover, p: PolicyDef): number {
	return Math.max(c.from, c.from - p.wait + (p.disasterWait ?? 0));
}

/** 这张保单管不管「since 那天开始的那场灾害」：since 那天在保，而且已过灾害等待期 */
export function coversDisaster(cover: Record<string, Cover>, p: PolicyDef, since: number): boolean {
	const c = Object.hasOwn(cover, p.id) ? cover[p.id] : undefined;
	return !!c && coverActive(cover, p.id, since) && disasterCoverFrom(c, p) <= since;
}

export interface ClaimResult {
	policy: PolicyDef | null; // 走了哪张保单；没有对口保单为 null
	youPay: number; // 自己付（免赔额 + 超出赔付上限的部分；没保险就是全额）
	insurerPays: number;
}

/**
 * 核算一笔损失：在今天有效、赔这种损失的保单里挑免赔额最低的（policies 只给测试换数据表用）。
 * 自己车的损失（保单的 capByCar）最多赔到车的当前价值（carValue），超出的自己付；赔别人的不封顶。免赔额不超过可赔金额。
 */
export function assessClaim(cover: Record<string, Cover>, day: number, loss: Loss, carValue: number, policies: PolicyDef[] = POLICIES, since?: number): ClaimResult {
	const amount = Math.max(0, Math.round(loss.amount));
	// since：自然灾害开始的那天（第二十六轮 U10）。传了就还要过灾害等待期；在等待期内投保的不赔这场灾害
	const policy = policies.filter((p) => p.covers.includes(loss.kind) && coverActive(cover, p.id, day) && (since === undefined || coversDisaster(cover, p, since))).sort((a, b) => a.excess - b.excess)[0] ?? null;
	if (!policy || amount === 0) return { policy: null, youPay: amount, insurerPays: 0 };
	const coverable = policy.capByCar?.includes(loss.kind) ? Math.min(amount, Math.max(0, Math.round(carValue))) : amount;
	const excess = Math.min(policy.excess, coverable);
	const insurerPays = coverable - excess;
	return { policy, youPay: amount - insurerPays, insurerPays };
}

/**
 * 结算一笔损失（改传进来的 state）：自己付的部分先从现金扣，现金不够从高息储蓄补（第二十六轮 A2：以前扣到现金 0 为止，
 * 把钱存进储蓄、身上不放现金就能躲掉损失，保险也就没用了），两样加起来还不够才付不出；保险赔了钱就记一次理赔（影响续保保费）。
 * 返回核算结果和一句日志（按实际扣到的钱写），以及从储蓄里取了多少（drawn，调用方记账时扣掉，储蓄取款已记成「其他」收入）。
 * since：自然灾害开始的那天（第二十六轮 U10），见 assessClaim。
 */
export function settleLoss(state: PlayerState, loss: Loss, day: number, carValue: number, since?: number): ClaimResult & { text: string; drawn: number } {
	const r = assessClaim(state.cover, day, loss, carValue, POLICIES, since);
	const drawn = r.youPay > 0 ? drawSavings(state, r.youPay) : 0;
	const unpaid = Math.max(0, Math.round(r.youPay - state.cash));
	state.cash = Math.max(0, Math.round(state.cash - r.youPay));
	const what = LOSS_LABEL[loss.kind];
	const how = (drawn ? `其中 $${drawn} 从高息储蓄里取。` : '') + (unpaid ? `现金和储蓄都不够，还有 $${unpaid} 付不出。` : '');
	let text: string;
	if (r.policy && r.insurerPays > 0) {
		const c = state.cover[r.policy.id];
		state.cover[r.policy.id] = { ...c, claims: [...c.claims, day].slice(-CLAIMS_MAX) };
		// 自付 = 免赔额 + 超出车值不赔的部分；分开写（v117：以前整笔都标「免赔额」，比保单上写的大）
		const total = Math.max(0, Math.round(loss.amount));
		const worth = Math.max(0, Math.round(carValue));
		const over = r.policy.capByCar?.includes(loss.kind) ? Math.max(0, total - worth) : 0;
		const excess = r.youPay - over;
		const why = over > 0 ? `（${excess > 0 ? `免赔额 $${excess}，` : ''}车只值 $${worth}，超出的 $${over} 不赔）` : excess > 0 ? '（免赔额）' : '';
		text = `${what} $${total}：${r.policy.name}理赔 $${r.insurerPays}，自付 $${r.youPay}${why}。`;
	} else if (r.policy) {
		// 损失真的不到免赔额才这么写；损失超过了却一分不赔，是因为车值不到免赔额（v117）
		const worth = Math.max(0, Math.round(carValue));
		text = r.youPay <= r.policy.excess
			? `${what} $${r.youPay}：没超过${r.policy.name}的免赔额 $${r.policy.excess}，自己付了。`
			: `${what} $${r.youPay}：${r.policy.name}最多赔到车值 $${worth}，不到免赔额 $${r.policy.excess}，保险不赔，全部自己付。`;
	} else {
		// 有对口保单、也在保，只是还在灾害等待期：说清楚为什么不赔（第二十六轮 U10）
		const waiting = since === undefined ? undefined : POLICIES.find((p) => p.covers.includes(loss.kind) && coverActive(state.cover, p.id, since) && !coversDisaster(state.cover, p, since));
		text = waiting
			? `${what} $${r.youPay}：${waiting.name}投保不满 ${waiting.disasterWait} 天就遇上这场灾害（灾害等待期），不赔，全部自己付。`
			: `${what} $${r.youPay}：没有对口的保险，全部自己付。`;
	}
	return { ...r, text: text + how, drawn };
}

/**
 * 存档清洗（save-sync.md §5）：旧存档没有这个字段给 {}；只留数据表里能买的保单；
 * 日期取整、钳到 [0, 今天 + COVER_AHEAD_MAX]，from ≤ until；理赔日不晚于今天，按时间排、最多 CLAIMS_MAX 条。幂等。
 */
export function cleanCover(raw: unknown, day: number): Record<string, Cover> {
	const out: Record<string, Cover> = {};
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
	const top = Math.max(0, Math.floor(day)) + COVER_AHEAD_MAX;
	const int = (v: unknown, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(0, Math.floor(v))) : null);
	for (const p of POLICIES) {
		if (p.compulsory || !Object.hasOwn(raw, p.id)) continue;
		const c = (raw as Record<string, unknown>)[p.id];
		if (!c || typeof c !== 'object') continue;
		const r = c as Record<string, unknown>;
		const until = int(r.until, top);
		const from = int(r.from, top);
		if (until === null || from === null) continue;
		const claims = (Array.isArray(r.claims) ? r.claims : [])
			.map((d) => int(d, Math.max(0, Math.floor(day))))
			.filter((d): d is number => d !== null)
			.sort((a, b) => a - b)
			.slice(-CLAIMS_MAX);
		out[p.id] = { from: Math.min(from, until), until, claims };
	}
	return out;
}
