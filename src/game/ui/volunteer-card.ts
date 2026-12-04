// 「志愿者」卡（今天页 · 体验和爱好抽屉）：这里能做的志愿、社区信誉进度、推荐信进度、别处还能做什么。
// 只拼 HTML，不改存档、不改规则；所有文字插值经过调用方传入的 esc()。规则见 core/volunteer.ts，设计见 docs/earth-game/volunteer.md §6。
import type { GameLocation, PlayerState, Region } from '../core/types.ts';
import type { VolunteerOffer } from '../core/volunteer.ts';
import { gigAt } from '../core/volunteer.ts';
import { refRespect, volTier } from '../core/respect.ts';
import { realDayOf } from '../core/daily.ts';
import { haversineKm } from '../core/geo.ts';
import { dayOf, hoursLabel, isOpen } from '../core/time.ts';
import { VISA_HINT, VOL_RULES, VOL_TIERS, VOLUNTEER_GIGS, type VolunteerGig } from '../data/volunteer.ts';
import { progressRow } from './growth.ts';

type Esc = (s: unknown) => string;

/** 别处最多列几个地方；只列这么远以内的（再远就不是「顺路去帮个忙」了） */
export const ELSEWHERE_MAX = 3;
export const ELSEWHERE_KM = 200;

const durLabel = (m: number) => {
	const h = Math.floor(m / 60);
	const r = m % 60;
	return h ? `${h} 小时${r ? ` ${r} 分` : ''}` : `${r} 分钟`;
};

/** 还要等多久才开始（分钟）；已经在时段内返回 0 */
export function minutesUntilOpen(hours: [number, number], clock: number): number {
	if (isOpen(hours, clock)) return 0;
	const d = hours[0] * 60 - (((clock % 1440) + 1440) % 1440); // 没开门时 d 不会是 0
	return d > 0 ? d : d + 1440;
}

/** 今天（游戏日）还能做几次：每天上限、现实日上限取小的 */
export function volLeftToday(s: PlayerState, now: number): number {
	const v = s.volunteer;
	const game = v.day === dayOf(s.clock) ? v.today.length : 0;
	const real = v.real.day === realDayOf(now) ? v.real.n : 0;
	return Math.max(0, Math.min(VOL_RULES.dailyMax - game, VOL_RULES.realDayMax - real));
}

const hm = (min: number) => `${Math.floor(min / 60) % 24}:${String(min % 60).padStart(2, '0')}`;

/** 多久以后开始；说法和 ui/handoff.ts 的开门提示一致（「约 N 小时后开门（8:00）」「明天 8:00 开门」） */
export function waitNote(hours: [number, number], clock: number): string {
	const open = hours[0] * 60;
	const now = ((clock % 1440) + 1440) % 1440;
	if (now < open) {
		const w = open - now;
		return w < 60 ? `${w} 分钟后开始` : `约 ${Math.round(w / 60)} 小时后开始（${hm(open)}）`;
	}
	return `明天 ${hm(open)} 开始`;
}

/** 不能做的原因能不能补一句下一步：只认「没开门」这一种写法（core/volunteer.ts 拼的），别的原样显示，不猜 */
export function blockedNote(s: PlayerState, gig: VolunteerGig, blocked: string): string | undefined {
	return blocked === `${hoursLabel(gig.hours)} 才有人组织` ? waitNote(gig.hours, s.clock) : undefined;
}

export interface Elsewhere {
	gig: VolunteerGig;
	loc: GameLocation;
	km: number;
	locked: boolean; // 社区信誉还不够
}

/** 这里没有、附近别处有的志愿：每种取最近的一个地点（ELSEWHERE_KM 以内），按距离排，最多 ELSEWHERE_MAX 个（节日志愿看日子，不列） */
export function volunteerElsewhere(s: PlayerState, region: Region): Elsewhere[] {
	const here = region.locations.find((l) => l.id === s.loc);
	if (!here) return [];
	const tier = volTier(s).lv;
	const out: Elsewhere[] = [];
	for (const gig of VOLUNTEER_GIGS) {
		if (gig.festival || gigAt(gig, here, s.clock)) continue;
		let best: Elsewhere | undefined;
		for (const loc of region.locations) {
			if (!gigAt(gig, loc, s.clock)) continue; // 这里有的种类上面已经跳过，所以不会选到这里
			const km = haversineKm(here.lat, here.lon, loc.lat, loc.lon);
			if (km <= ELSEWHERE_KM && (!best || km < best.km)) best = { gig, loc, km, locked: !!gig.minTier && tier < gig.minTier };
		}
		if (best) out.push(best);
	}
	return out.sort((a, b) => a.km - b.km || a.gig.id.localeCompare(b.gig.id)).slice(0, ELSEWHERE_MAX);
}

/** 抽屉摘要：几项志愿、现在能做几项 */
export function volSummary(vols: VolunteerOffer[]): string {
	if (!vols.length) return '';
	const ok = vols.filter((v) => !v.blocked).length;
	return ok ? `${vols.length} 项志愿（${ok} 项现在能做）` : `${vols.length} 项志愿`;
}

/**
 * 整张卡。conflict(minutes) 给「做完会误了什么」的提醒（和活动行同一套 timeConflict），没有就返回 undefined。
 * 有能做的就默认展开；全都做不了时收起，摘要写原因，不占地方。
 */
export function volunteerCard(s: PlayerState, region: Region, vols: VolunteerOffer[], now: number, esc: Esc, conflict: (minutes: number) => string | undefined): string {
	if (!vols.length) return '';
	const tier = volTier(s);
	const left = volLeftToday(s, now);
	const ok = vols.filter((v) => !v.blocked);
	const refs = s.volunteer.refs.length;

	// 摘要：一眼看出现在能不能去
	let status: string;
	if (left === 0) status = '今天的志愿做满了，明天再来';
	else if (ok.length) status = `今天还能做 ${left} 次`;
	else {
		const waits = vols.map((v) => minutesUntilOpen(v.gig.hours, s.clock)).filter((m) => m > 0);
		const first = vols.reduce((a, b) => (minutesUntilOpen(b.gig.hours, s.clock) < minutesUntilOpen(a.gig.hours, s.clock) ? b : a));
		status = waits.length === vols.length ? waitNote(first.gig.hours, s.clock) : '现在做不了';
	}

	// 社区信誉进度：从这一档的起点算到下一档
	const cur = VOL_TIERS[tier.lv].at;
	const tierBar = tier.next !== null
		? progressRow(`社区信誉「${tier.name}」· 再做 ${tier.next - tier.shifts} 次升「${VOL_TIERS[tier.lv + 1].name}」`, tier.shifts - cur, tier.next - cur, esc)
		: `<p>社区信誉「${esc(tier.name)}」· 已经到最高档，做过 ${tier.shifts} 次</p>`;
	const refLine = refs ? `<p class="muted">推荐信 ${refs} 封：应聘、升职看声望时抵 ${refRespect(s)} 点</p>` : '';

	const rows = vols.map(({ gig, org, count, letter, blocked }) => {
		const warn = (m: number) => { const w = conflict(m); return w ? ` · ⚠ ${w}` : ''; };
		const note = blocked ?? `${gig.desc} · ${durLabel(gig.minutes)}${warn(gig.minutes)}`;
		const next = blocked ? blockedNote(s, gig, blocked) : undefined;
		const letterBar = !letter && count > 0 ? progressRow(`推荐信 ${count}/${VOL_RULES.refShifts}`, count, VOL_RULES.refShifts, esc) : '';
		const sub = letter ? '✉️ 推荐信已拿到' : count ? '' : `做满 ${VOL_RULES.refShifts} 次给推荐信`;
		return `<div class="row" style="margin-top:8px"><span class="ico" aria-hidden="true">${esc(gig.icon)}</span><span class="body">${esc(gig.name)} · 声望 +${esc(gig.respect)}<small>${esc(note)}</small>${next ? `<div class="fix"><span>${esc(next)}</span></div>` : ''}${sub ? `<small class="muted">${esc(sub)}</small>` : ''}${letterBar}${org ? `<small>现实里：<a href="${esc(org.source)}" target="_blank" rel="noopener">${esc(org.name)} ${esc(org.en)}</a></small>` : ''}</span><button data-vol="${esc(gig.id)}" ${blocked ? 'disabled' : ''} aria-label="${esc(`去帮忙：${gig.name}，${durLabel(gig.minutes)}`)}">去帮忙</button></div>`;
	}).join('');

	const away = volunteerElsewhere(s, region);
	const awayHtml = away.length
		? `<details style="margin-top:10px"><summary class="muted">附近别的地方还能做 ${away.length} 项</summary>${away.map((x) => `<div class="row" style="margin-top:6px"><span class="ico" aria-hidden="true">${esc(x.gig.icon)}</span><span class="body">${esc(x.gig.name)} · ${esc(x.loc.name)}<small>${esc(`约 ${Math.max(1, Math.round(x.km))} 公里 · ${hoursLabel(x.gig.hours)}${x.locked ? ` · 社区信誉到第 ${(x.gig.minTier ?? 0) + 1} 档才能做` : ''}`)}</small></span><button data-goal-go="go" data-goal-loc="${esc(x.loc.id)}">看怎么去</button></div>`).join('')}</details>`
		: '';

	const open = ok.length ? ' open' : '';
	return `<details class="card"${open}><summary><h3 style="display:inline">🤝 志愿者</h3> <span class="muted">${esc(status)}</span></summary>
		${tierBar}${refLine}${rows}${awayHtml}
		<details style="margin-top:8px"><summary class="muted">做志愿对签证有用吗？</summary><p style="margin-top:6px">${esc(VISA_HINT.text)} <a class="muted" href="${esc(VISA_HINT.source)}" target="_blank" rel="noopener">来源</a></p></details></details>`;
}
