// 真实地点：玩家拿着手机真的走到某家餐馆、健身房、公园，就能在游戏里做对应的事。
// 纯函数：现实时间 now（毫秒）由服务端传入，客户端无法伪造；坐标来自手机定位，可以伪造，所以做了精度、距离和速度三道检查。
import { careerPayMult } from './world.ts';
import { canWork, logWork, visaBlocked, VISA_EXPIRED_MSG, workMinutesLeft } from './visa.ts';
import { workStopped } from './disasters.ts';
import { noteDrink } from './law.ts';
import { realDayOf } from './daily.ts';
import { addMoodlet, afterShift, applyEffect, certBonus, clone, collapsedResult, fail, getCareer, getLocation, log, pickVenueEvent, startEvent, tryPromote } from './engine.ts';
import {
	drinkOutcome, exerciseOutcome, groceriesOutcome, healOutcome, mealOutcome, relaxOutcome, studyOutcome, trainOutcome, workPay,
	type OpOutcome,
} from './formulas.ts';
import { haversineKm } from './geo.ts';
import { fixProblem, roundFix } from './fix.ts';
export { fixProblem } from './fix.ts';
import { dayOf } from './time.ts';
import { recordWage, wageSplit } from './tax.ts';
import { raiseRate } from './work.ts';
import { FIX_RULES, VENUE_OPS, VENUE_TYPES, type VenueOpDef } from '../data/venues.ts';
import { illnessBlock } from './health.ts';
import type { Load } from '../data/health.ts';
import type { ActionResult, PlayerState, Region, SkillKey, Venue, VenueOp, VenueTypeDef } from './types.ts';

/** 实地到岗的时薪加成（第六轮平衡：1.15 → 1.05） */
export const ON_SITE_BONUS = 1.05;

export const getVenueType = (id: string): VenueTypeDef | undefined => VENUE_TYPES.find((t) => t.id === id);
export const getVenueOp = (id: string): VenueOpDef | undefined => VENUE_OPS.find((o) => o.id === id);

/** 零工用哪项能力算加成 */
const GIG_SKILL: Record<string, SkillKey> = { supermarket: 'strength', pool: 'swimming' };

export interface WorkTerms {
	hourly: number;
	skill: SkillKey;
	career: boolean; // 按职业计（算班次、能升职）还是零工
}

/** 零工条件：这类地点有零工时薪才有 */
function gigTerms(type: VenueTypeDef): WorkTerms | null {
	return type.gigRate ? { hourly: type.gigRate, skill: GIG_SKILL[type.id] ?? 'charisma', career: false } : null;
}

/**
 * 在这个地点上班的条件：有对应职业、且这个地点就在工作所在地（和游戏内上班一样；看地点而不是人现在在哪，「附近」列表在抵达前就要判断对）时，按职业工资折算时薪（不低于零工时薪）再加到岗加成；
 * 否则用零工时薪；都没有返回 null
 */
export function workTerms(state: PlayerState, type: VenueTypeDef, venue: Venue): WorkTerms | null {
	const job = state.job;
	const c = job ? getCareer(job.career) : undefined;
	if (job && job.loc === venue.loc && c?.venues?.includes(type.id)) {
		// 先和零工时薪取高，再乘证书加成：持证在哪家店打卡都是完整的加成（和游戏内上班一致）
		// 世界事件：矿业景气系数乘在职业时薪上（和游戏内上班 careerPay 一致），零工时薪不受影响
		const base = Math.max((c.levels[job.level].pay / (c.minutes / 60)) * careerPayMult(c.id, dayOf(state.clock)), type.gigRate ?? 0) * (1 + certBonus(state, c.id) + raiseRate(state, c.id));
		return { hourly: Math.round(base * ON_SITE_BONUS * 10) / 10, skill: c.skill, career: true };
	}
	return gigTerms(type);
}

/**
 * 下班结算用哪套条件：以打上班卡时的身份为准，不能事后变更。
 * 按职业打的卡 → 现在还是同一份职业才按职业结算，否则不计薪；按零工打的卡（含旧存档的卡）→ 只按零工结算，不算班次
 */
function settleTerms(state: PlayerState, type: VenueTypeDef, venue: Venue, ci: NonNullable<PlayerState['clockIn']>): WorkTerms | null {
	if (!ci.career) return gigTerms(type);
	const now = workTerms(state, type, venue);
	return now?.career && state.job?.career === ci.career ? now : null;
}

/** 除上班外，各动作的结算预览 */
export function opOutcome(state: PlayerState, op: VenueOp, type: VenueTypeDef, venue: Venue): OpOutcome | null {
	const out = baseOutcome(state, op, type, venue);
	const sick = out && !out.blocked ? illnessBlock(state, VENUE_LOAD[op] ?? []) : undefined; // 生病时练不了、跑不了、游不了（core/health.ts）
	return sick ? { ...out!, blocked: sick } : out;
}

/** 真实地点动作的负荷（生病时按这个拦）；上班不拦：下班卡要能打 */
const VENUE_LOAD: Partial<Record<VenueOp, Load[]>> = { train: ['heavy'], run: ['heavy'], swim: ['heavy', 'sea'] };

function baseOutcome(state: PlayerState, op: VenueOp, type: VenueTypeDef, venue: Venue): OpOutcome | null {
	const tier = venue.tier ?? type.tier;
	switch (op) {
		case 'meal': return mealOutcome(state, type, tier);
		case 'train': return trainOutcome(state, type);
		case 'run':
		case 'swim': return exerciseOutcome(state, op);
		case 'relax': return relaxOutcome(state);
		case 'study': return studyOutcome(state);
		case 'drink': return drinkOutcome(state, tier);
		case 'groceries': return groceriesOutcome(state);
		case 'heal': return healOutcome(state);
		default: return null;
	}
}

/** 冷却中返回原因 */
function cooldownLeft(state: PlayerState, op: VenueOpDef, now: number): string | undefined {
	const last = state.venueCd[op.id];
	if (last === undefined || !op.cooldownMin) return undefined;
	const left = Math.ceil((last + op.cooldownMin * 60_000 - now) / 60_000);
	return left > 0 ? `${left} 分钟后可以再${op.name}` : undefined;
}

export interface NearbyOp {
	op: VenueOpDef;
	outcome: OpOutcome | null; // 上班为 null
	blocked?: string;
	voids?: string; // 上班：点一下只会作废旧卡（过期了但这里打不了新卡，或打卡时的身份没了）；值是给玩家看的说明
	renews?: string; // 上班：点一下会作废旧卡（过期的，或别处还没打下班卡的），并在这里打一张新的上班卡；值是给玩家看的说明
}

export interface NearbyVenue {
	venue: Venue;
	type: VenueTypeDef;
	distM: number;
	inRange: boolean;
	ops: NearbyOp[];
}

/** 真实坐标附近的地点（默认 1.5 公里内），按距离排序；在判定半径内的才能做事 */
export function venuesNear(state: PlayerState, region: Region, lat: number, lon: number, acc: number, now: number, maxM = 1500): NearbyVenue[] {
	const slack = Math.min(Number.isFinite(acc) ? acc : 0, FIX_RULES.accuracySlackM);
	const out: NearbyVenue[] = [];
	for (const venue of region.venues) {
		const type = getVenueType(venue.type);
		if (!type) continue;
		const distM = Math.round(haversineKm(lat, lon, venue.lat, venue.lon) * 1000);
		if (distM > maxM) continue;
		const ops = type.ops.map((id) => {
			const op = getVenueOp(id)!;
			if (id === 'work') return { op, outcome: null, ...workPreview(state, region, type, venue, now) };
			const outcome = opOutcome(state, id, type, venue);
			return { op, outcome, blocked: cooldownLeft(state, op, now) ?? outcome?.blocked };
		});
		out.push({ venue, type, distM, inRange: distM <= type.radiusM + slack, ops });
	}
	return out.sort((a, b) => a.distM - b.distM);
}

const DEAD_CARD = '你已经不在这里工作，这次不计薪';

/** 这个地点的上班卡已经结算不了（打卡时的身份没了）：点一下只清卡、不计薪。work() 和预览都先查这个 */
function cardDead(state: PlayerState, type: VenueTypeDef, venue: Venue): boolean {
	const ci = state.clockIn;
	return !!ci && ci.venue === venue.id && !settleTerms(state, type, venue, ci);
}

/** 打了上班卡还没待够最短时长：返回给玩家看的原因；待够了返回 undefined。work() 和预览共用 */
function clockOutTooSoon(ci: NonNullable<PlayerState['clockIn']>, now: number): string | undefined {
	const elapsed = Math.floor((now - ci.at) / 60_000);
	if (elapsed >= FIX_RULES.clockInMinMin) return undefined;
	return `才待了 ${Math.max(0, elapsed)} 分钟，至少 ${FIX_RULES.clockInMinMin} 分钟才计薪，还要 ${FIX_RULES.clockInMinMin - Math.max(0, elapsed)} 分钟。`;
}

/** 上班卡是否已经过期（太久没打下班卡） */
export function clockStale(state: PlayerState, now: number): boolean {
	return !!state.clockIn && now - state.clockIn.at > FIX_RULES.clockInStaleMin * 60_000;
}

/**
 * 上班按钮点下去会发生什么，和 work() 的分支一一对应：
 * 身份没了的卡 → 只清卡（voids）；没有卡或这里自己的有效卡 → 照常；别处的有效卡 → 这里上得了班就换卡（renews），上不了就禁用；
 * 过期的卡 → 这里上不了班就只作废旧卡（voids），上得了就作废旧卡并打新卡（renews）
 */
function workPreview(state: PlayerState, region: Region, type: VenueTypeDef, venue: Venue, now: number): Pick<NearbyOp, 'blocked' | 'voids' | 'renews'> {
	if (cardDead(state, type, venue)) return { voids: DEAD_CARD };
	const ci = state.clockIn;
	const stale = clockStale(state, now);
	// 没有卡，或是这里自己的、还没过期的卡：照常打上班卡 / 下班卡
	if (!ci || (ci.venue === venue.id && !stale)) {
		const short = ci ? clockOutTooSoon(ci, now) : undefined;
		return { blocked: short ?? workBlocked(state, region, type, venue, now) };
	}
	// 手里有一张别处的卡或过期的卡：在这里打卡会让它作废
	const why = workBlocked({ ...state, clockIn: null }, region, type, venue, now);
	if (!stale) return why ? { blocked: why } : { renews: '还有一张别处的上班卡没打下班卡：在这里打卡会让它作废、不计薪' };
	return why ? { voids: `${why}，打不了新卡` } : { renews: '上一张卡太久没打下班卡，不计薪；这里会打一张新的上班卡' };
}

function workBlocked(state: PlayerState, region: Region, type: VenueTypeDef, venue: Venue, now: number): string | undefined {
	if (state.clockIn?.venue === venue.id) return undefined; // 可以打下班卡
	if (!canWork(state)) return VISA_EXPIRED_MSG;
	if (!workTerms(state, type, venue)) return '这里需要在你的工作地点有对应的职业才能上班';
	// 生病不能打上班卡，和游戏内上班一致；已经打的卡上面已经放行，下班卡照样能打（合并 main 后复核）
	const sick = illnessBlock(state, ['work']);
	if (sick) return sick;
	// 自然灾害（第 43 批，合并 main 后复核）：这个地点今天紧急警告停工，真实打卡也不能打上班卡（和游戏内上班 shiftBlocked 一致）
	const where = getLocation(region, venue.loc);
	const stop = where ? workStopped(where, dayOf(state.clock)) : undefined;
	if (stop) return stop;
	const today = realDayOf(now);
	if (state.realWork.day === today && state.realWork.min >= FIX_RULES.dayMaxMin) return `今天已经计满 ${FIX_RULES.dayMaxMin / 60} 小时`;
	// 学生签证两周工时（D26）：实地打卡上班也算签证工时，这两周已打满就不能打上班卡（和游戏内上班 visaBlocked 一致）
	if (workMinutesLeft(state) === 0) return visaBlocked(state, 1);
	return undefined;
}

export interface VenueRequest {
	venue: string;
	op: VenueOp;
	lat: number;
	lon: number;
	acc: number;
}

/**
 * 在真实地点做一件事。检查顺序：有没有待处理事件 → 地点和动作存在 → 定位可信 → 人在判定半径内 → 游戏里也在这个地点 → 冷却。
 * 成功后记下这次定位（坐标保留 3 位小数），用于下一次的速度检查。
 */
export function venueAction(prev: PlayerState, region: Region, req: VenueRequest, now: number): ActionResult {
	if (prev.pending) return fail(prev, '先处理眼前的事件。');
	if (!Number.isFinite(now) || now <= 0) return fail(prev, '真实地点需要联网才能用。');
	const venue = region.venues.find((v) => v.id === req.venue);
	const type = venue ? getVenueType(venue.type) : undefined;
	if (!venue || !type) return fail(prev, '没有这个地点。');
	const op = getVenueOp(req.op);
	if (!op || !type.ops.includes(req.op)) return fail(prev, `${type.name}不能${op?.name ?? '这样做'}。`);
	const bad = fixProblem(prev, req.lat, req.lon, req.acc, now);
	if (bad) return fail(prev, bad);
	const distM = Math.round(haversineKm(req.lat, req.lon, venue.lat, venue.lon) * 1000);
	const reach = type.radiusM + Math.min(req.acc, FIX_RULES.accuracySlackM);
	if (distM > reach) return fail(prev, `你离${venue.name}还有 ${distM - type.radiusM} 米。`);
	if (prev.loc !== venue.loc) return fail(prev, `先用真实定位抵达${getLocation(region, venue.loc)?.name ?? venue.loc}。`);

	const r = req.op === 'work' ? work(prev, region, venue, type, now) : simpleOp(prev, region, venue, type, op, now);
	if (r.ok) r.state.fix = roundFix(req.lat, req.lon, now);
	return r;
}

function simpleOp(prev: PlayerState, region: Region, venue: Venue, type: VenueTypeDef, op: VenueOpDef, now: number): ActionResult {
	const cd = cooldownLeft(prev, op, now);
	if (cd) return fail(prev, cd);
	const out = opOutcome(prev, op.id, type, venue)!;
	if (out.blocked) return fail(prev, out.blocked);
	const state = clone(prev);
	// 先流逝时间再结算（applyEffect 内部顺序），所以时长单独传
	state.venueCd[op.id] = now; // 晕倒也算来过一次，冷却照常
	if (applyEffect(state, { ...out.fx, minutes: op.minutes }, region)) return collapsedResult(state);
	if (op.id === 'train') addMoodlet(state, 'sore'); // 练完 12 小时内再练只有一半效果（超量恢复）
	noteDrink(state, op.id, 'venue'); // 法律：在真实酒吧喝过酒，4 小时内自己开车遇到呼气测试会超标
	const msg = `在${venue.name}${op.name}：${out.notes.join('，')}。`;
	log(state, msg);
	return { ok: true, state, msg: msg + venueEvent(state, type, now) };
}

/** 做完一件事后可能遇到事件：同一时间只有一个，现实里至少隔 eventGapMin 分钟 */
function venueEvent(state: PlayerState, type: VenueTypeDef, now: number): string {
	if (state.pending || now - state.venueEvAt < FIX_RULES.eventGapMin * 60_000) return '';
	const picked = pickVenueEvent(state, type.id, FIX_RULES.eventChance);
	if (!picked) return '';
	const ev = picked.ev;
	startEvent(state, ev, picked.src);
	state.venueEvAt = now;
	return ` 这时：${ev.icon} ${ev.title}。`;
}

/** 打卡上班 / 下班。第一次点是上班卡，同一地点再点是下班卡，按真实停留时长计薪 */
function work(prev: PlayerState, region: Region, venue: Venue, type: VenueTypeDef, now: number): ActionResult {
	const state = clone(prev);
	const ci = state.clockIn;
	const stale = clockStale(state, now);
	if (cardDead(state, type, venue)) {
		// 打上班卡之后辞职或换了工作：不管待了多久、卡有没有过期，下班卡都能打，只是不计薪，不然这张卡会一直挂着
		state.clockIn = null;
		log(state, `在${venue.name}打了下班卡，但你已经不在这里工作，这次不计薪。`);
		return { ok: true, state, msg: `${DEAD_CARD}。` };
	}
	if (!ci || ci.venue !== venue.id || stale) {
		const why = workBlocked({ ...state, clockIn: null }, region, type, venue, now);
		if (why) {
			if (!stale) return fail(prev, why);
			// 过期的卡不管能不能开始新的一班都作废
			state.clockIn = null;
			log(state, '上一张上班卡太久没打下班卡，作废了。');
			return { ok: true, state, msg: `上一张上班卡太久没打下班卡，作废了。${why}，没有打上新的卡。` };
		}
		const voided = ci ? (stale ? '上一张上班卡太久没打下班卡，作废了。' : '上一张别处的上班卡作废了。') : '';
		// 记下是按职业还是按零工打的卡，下班时按这个身份结算
		state.clockIn = workTerms(state, type, venue)!.career ? { venue: venue.id, at: now, career: state.job!.career } : { venue: venue.id, at: now };
		const msg = `${voided}在${venue.name}打了上班卡。离开前在这里再打一次下班卡，至少待 ${FIX_RULES.clockInMinMin} 分钟。`;
		log(state, `在${venue.name}打了上班卡。`);
		return { ok: true, state, msg };
	}
	const short = clockOutTooSoon(ci, now);
	if (short) return fail(prev, short);
	const elapsed = Math.floor((now - ci.at) / 60_000);
	const terms = settleTerms(state, type, venue, ci)!; // 结算不了的情况在上面已经清卡返回
	const today = realDayOf(now);
	if (state.realWork.day !== today) state.realWork = { day: today, min: 0 };
	// 学生签证两周工时（D26）：只计到签证允许的上限，超出的部分不计薪
	const visaLeft = workMinutesLeft(state);
	const dayLeft = FIX_RULES.dayMaxMin - state.realWork.min;
	const uncapped = Math.min(elapsed, FIX_RULES.shiftMaxMin, dayLeft);
	const minutes = Math.min(uncapped, visaLeft ?? Infinity);
	state.clockIn = null;
	if (minutes <= 0) {
		if (dayLeft > 0 && visaLeft !== null) {
			const why = visaBlocked(state, 1) ?? '签证工时已满';
			log(state, `在${venue.name}打了下班卡，签证工时已满，这次不计薪。`);
			return { ok: true, state, msg: `${why}，这次不计薪。` };
		}
		log(state, `在${venue.name}打了下班卡，今天的计薪时长已满。`);
		return { ok: true, state, msg: `今天已经计满 ${FIX_RULES.dayMaxMin / 60} 小时，这次不计薪。` };
	}
	const visaCut = minutes < uncapped;
	const w = workPay(state, terms.hourly, minutes, terms.skill);
	const hours = minutes / 60;
	state.realWork.min += minutes;
	// 途中晕倒：工资不发、不算班次、不抽事件
	const split = wageSplit(state, w.pay);
	if (applyEffect(state, { minutes, cash: split.net, needs: { energy: -w.energy, fun: -Math.round(hours * 2), social: Math.round(hours * 3) } }, region)) return collapsedResult(state);
	recordWage(state, w.pay, split.withheld);
	logWork(state, minutes, prev.clock); // 算进学生签证两周工时（D26）：和游戏内上班一样，晕倒的一班不记，按开始那一刻所在的两周记
	let msg = `在${venue.name}上班 ${Math.round(hours * 10) / 10} 小时，收入 $${w.pay}（${w.notes.join('，')}）${split.withheld ? `，预扣税 $${split.withheld}，到手 $${split.net}` : ''}。${visaCut ? '签证工时到这里就满了，多待的时间不计薪。' : ''}`;
	const job = state.job;
	const c = job ? getCareer(job.career) : undefined;
	if (terms.career && job && c && minutes >= c.minutes / 2 && job.lastDay !== dayOf(prev.clock)) {
		// 实地上满半个班，算作职业的一个班次：能升职，但当天游戏里不能再上班
		applyEffect(state, { skills: c.shift.skills }, region);
		job.shifts++;
		if (w.perf >= 1) job.good++;
		job.lastDay = state.workDay = state.shiftDay = dayOf(prev.clock);
		const up = tryPromote(state);
		msg += ` 算作一个班次${w.perf >= 1 ? '（表现出色）' : ''}。${up}`;
		log(state, msg);
		// 第一个班、谈薪、解锁了的后续在这里也算数（第三十一轮）；没有才轮到真实地点事件
		return { ok: true, state, msg: msg + ((up ? '' : afterShift(state, region, false)) || venueEvent(state, type, now)) };
	}
	log(state, msg);
	return { ok: true, state, msg: msg + venueEvent(state, type, now) };
}
