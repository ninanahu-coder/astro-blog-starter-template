// 法律记录的界面（v154）：把散在档案卡、出行卡、「下一步」里的法律提示收到一处，并且每条都告诉玩家「接下来怎么办」。
// 只读派生：不改规则、不进存档。返回 HTML 的函数所有插值都过 esc()。页面和测试共用。
// 设计见 docs/earth-game/law.md §12。
import { wantedStars } from '../core/attributes.ts';
import { activitiesAt, HEAT_CHECK_AT, type TravelOption } from '../core/engine.ts';
import { banDaysLeft, demeritTotal, drankAt, licenceBanned, visaNote } from '../core/law.ts';
import { VITALS } from '../core/vitals.ts';
import { COMMUNITY_SERVICE, DEMERITS, DRINK } from '../data/law.ts';
import type { PlayerState, Region } from '../core/types.ts';

type Esc = (v: unknown) => string;
const DAY = 1440;
const LAY_LOW = 'lay-low';
/** 「快到期」：社区服务剩这么多天以内，「下一步」先提醒它 */
export const CS_URGENT_DAYS = 3;

/** 分钟写成「X 小时 Y 分」（不足 1 分按 1 分） */
export function waitLabel(min: number): string {
	const m = Math.max(1, Math.ceil(min));
	const h = Math.floor(m / 60), r = m % 60;
	return h ? `${h} 小时${r ? ` ${r} 分` : ''}` : `${r} 分钟`;
}

/** 麻烦值自然冷却到 target 以下要多少游戏小时（向上取整）；已经在下面返回 0 */
export function hoursToCool(heat: number, target: number): number {
	if (heat < target) return 0;
	return Math.ceil((heat - target + 0.01) / VITALS.heatCoolPerHour);
}

/** 3 年内还算数的扣分里，最早那笔哪天过期（游戏日）；没有扣分返回 null */
export function nextPointsExpiry(s: PlayerState): { day: number; pts: number } | null {
	const from = s.clock - DEMERITS.windowDays * DAY;
	const live = s.law.hist.filter((h) => h.n > 0 && h.t > from).sort((a, b) => a.t - b.t)[0];
	return live ? { day: Math.floor((live.t + DEMERITS.windowDays * DAY) / DAY), pts: live.n } : null;
}

export interface LawView {
	heat: number;
	stars: number;
	/** 到达下一个地点就会被盘查 */
	checked: boolean;
	/** 自然冷却到盘查线以下还要几小时（不盘查时为 0） */
	coolHours: number;
	pts: number;
	limit: number;
	expiry: { day: number; pts: number } | null;
	banDays: number;
	banEndDay: number | null;
	owed: number;
	/** 下次周结算（补交欠款）是第几个游戏日 */
	payDay: number;
	cs: number;
	csDue: number;
	/** 社区服务还剩几天（今天截止为 0，逾期为负） */
	csDaysLeft: number | null;
	/** 还要做几次（每次的小时数按活动时长） */
	csVisits: number;
	/** 现在在这里就能做社区服务 */
	csHere: boolean;
	/** 这里能「低调几天」 */
	layLowHere: boolean;
	record: number;
	visa: string | null;
	/** 喝酒窗口到哪一分钟结束（没喝过为 null） */
	soberAt: number | null;
	/** 什么都没有：没扣分、没停驾、没欠款、没社区服务、没定罪、不到 1 星 */
	clean: boolean;
}

export function lawView(s: PlayerState, region: Region): LawView {
	const today = Math.floor(s.clock / DAY);
	const acts = activitiesAt(s, region);
	const can = (id: string) => acts.some((a) => a.act.id === id && !a.blocked);
	const csAct = acts.find((a) => a.act.id === COMMUNITY_SERVICE.activity)?.act;
	const perVisit = (csAct?.minutes ?? 240) / 60;
	const pts = demeritTotal(s);
	const stars = wantedStars(s.heat);
	const banDays = banDaysLeft(s);
	const v: LawView = {
		heat: s.heat,
		stars,
		checked: s.heat >= HEAT_CHECK_AT,
		coolHours: hoursToCool(s.heat, HEAT_CHECK_AT),
		pts,
		limit: DEMERITS.limit,
		expiry: nextPointsExpiry(s),
		banDays,
		banEndDay: licenceBanned(s) ? Math.floor(s.law.ban / DAY) : null,
		owed: s.law.owed,
		payDay: s.nextWeek,
		cs: s.law.cs,
		csDue: s.law.csDue,
		csDaysLeft: s.law.cs > 0 && s.law.csDue >= 0 ? s.law.csDue - today : null,
		csVisits: s.law.cs > 0 ? Math.ceil(s.law.cs / perVisit) : 0,
		csHere: s.law.cs > 0 && can(COMMUNITY_SERVICE.activity),
		layLowHere: can(LAY_LOW),
		record: s.law.record,
		visa: visaNote(s),
		soberAt: s.law.drank >= 0 && drankAt(s, s.clock) ? s.law.drank + DRINK.windowMin : null,
		clean: false,
	};
	v.clean = !pts && !banDays && !v.owed && !v.cs && !v.record && stars === 0;
	return v;
}

/** 期限写法：「今天截止」「还剩 N 天」「逾期 N 天」 */
function dueWords(left: number): string {
	return left > 0 ? `还剩 ${left} 天` : left === 0 ? '今天截止' : `已逾期 ${-left} 天`;
}

/**
 * 「我 · 总览」里的法律记录卡。什么记录都没有返回空串（不占地方）。
 * 每一项写清现状、期限和接下来怎么办；能当场处理的给按钮（做社区服务、低调几天），要换地方的指去出行页。
 */
export function lawCardHtml(s: PlayerState, region: Region, esc: Esc): string {
	const v = lawView(s, region);
	if (v.clean) return '';
	const rows: string[] = [];
	const today = Math.floor(s.clock / DAY);

	if (v.stars || v.heat >= 1) {
		const lvl = v.checked ? 'warn' : '';
		const next = v.checked
			? `到下一个地方会被警察拦下盘查。不做什么的话约 ${esc(v.coolHours)} 小时后降到盘查线以下${v.layLowHere ? '；在这里「低调几天」降得快' : ''}。`
			: '会随时间慢慢降下来。';
		rows.push(`<div class="law-row ${lvl}"><b>麻烦值 ${esc(Math.round(v.heat))}/100${v.stars ? ` · ${'★'.repeat(v.stars)}` : ''}</b><small>${next}</small>${v.checked && v.layLowHere ? `<button data-act="${LAY_LOW}">低调几天</button>` : ''}</div>`);
	}
	if (v.cs) {
		const left = v.csDaysLeft ?? 0;
		const where = v.csHere ? '现在在这里就能做。' : '城市或城镇白天（8–16 点）能做。';
		rows.push(`<div class="law-row ${left <= CS_URGENT_DAYS ? 'warn' : ''}"><b>社区服务还差 ${esc(v.cs)} 小时</b><small>第 ${esc(v.csDue + 1)} 天前做完（${esc(dueWords(left))}），大约还要去 ${esc(v.csVisits)} 次。${where}逾期麻烦值会上涨。</small>${v.csHere ? `<button data-act="${COMMUNITY_SERVICE.activity}">去做 4 小时</button>` : '<button data-tab="go">去出行</button>'}</div>`);
	}
	if (v.owed) {
		const enough = s.cash >= v.owed;
		const when = v.payDay <= today ? '今天' : `第 ${v.payDay + 1} 天`;
		rows.push(`<div class="law-row ${enough ? '' : 'warn'}"><b>没交的罚款 $${esc(v.owed.toLocaleString('en-US'))}</b><small>${esc(when)}周结算时自动补交。${enough ? '手上的钱够。' : `手上只有 $${esc(s.cash.toLocaleString('en-US'))}，交不清的话麻烦值会上涨。`}</small></div>`);
	}
	if (v.banDays) {
		rows.push(`<div class="law-row warn"><b>驾照暂停，还剩 ${esc(v.banDays)} 天</b><small>到第 ${esc((v.banEndDay ?? today) + 1)} 天恢复。这段时间有车也只能坐大巴、火车或公交。</small></div>`);
	}
	if (v.pts) {
		const pct = Math.min(100, Math.round((v.pts / v.limit) * 100));
		const exp = v.expiry ? `最早的 ${esc(v.expiry.pts)} 分第 ${esc(v.expiry.day + 1)} 天过期。` : '';
		rows.push(`<div class="law-row ${v.pts >= v.limit - 3 ? 'warn' : ''}"><b>驾照扣分 ${esc(v.pts)}/${esc(v.limit)}</b><span class="law-bar" role="img" aria-label="扣分 ${esc(v.pts)}，满 ${esc(v.limit)} 分停驾"><i style="width:${pct}%"></i></span><small>3 年内扣满 ${esc(v.limit)} 分停驾 ${esc(DEMERITS.banDays)} 天。${exp}</small></div>`);
	}
	if (v.record) rows.push(`<div class="law-row"><b>法庭定罪 ${esc(v.record)} 次</b><small>普通罚单不算定罪；拒绝呼气测试、被盘查时逃跑被拦下、3 年内第二次酒驾才会上法庭。</small></div>`);
	if (v.visa) rows.push(`<p class="muted">${esc(v.visa)}</p>`);
	return `<div class="card law-card"><h3>法律记录</h3>${rows.join('')}</div>`;
}

export interface LawStep {
	title: string;
	text: string;
	btn: string;
	attr: string;
	/** urgent：先于上班、心愿；soft：别的都不急时才提 */
	level: 'urgent' | 'soft';
}

/** 今天页「下一步」的法律建议：社区服务快到期、麻烦值高到会被盘查（urgent），这里能做社区服务（soft）。没有返回 null */
export function lawNextStep(s: PlayerState, region: Region): LawStep | null {
	const v = lawView(s, region);
	if (v.cs && v.csDaysLeft !== null && v.csDaysLeft <= CS_URGENT_DAYS) {
		const due = dueWords(v.csDaysLeft);
		return v.csHere
			? { level: 'urgent', title: '社区服务快到期', text: `还差 ${v.cs} 小时（${due}），这里现在就能做`, btn: '社区服务 · 4 小时', attr: `data-act="${COMMUNITY_SERVICE.activity}"` }
			: { level: 'urgent', title: '社区服务快到期', text: `还差 ${v.cs} 小时（${due}），去城市或城镇白天做`, btn: '去出行', attr: 'data-tab="go"' };
	}
	if (v.checked) {
		return v.layLowHere
			? { level: 'urgent', title: '麻烦值太高', text: `到下一个地方会被警察盘查。先在这里低调几天，或者等约 ${v.coolHours} 小时`, btn: '低调几天', attr: `data-act="${LAY_LOW}"` }
			: { level: 'urgent', title: '麻烦值太高', text: `到下一个地方会被警察盘查，约 ${v.coolHours} 小时后才会降到盘查线以下`, btn: '看法律记录', attr: 'data-tab="me" data-metab-go="overview"' };
	}
	if (v.csHere) return { level: 'soft', title: '做社区服务', text: `还差 ${v.cs} 小时（${dueWords(v.csDaysLeft ?? 0)}），这里现在就能做`, btn: '社区服务 · 4 小时', attr: `data-act="${COMMUNITY_SERVICE.activity}"` };
	return null;
}

/**
 * 出行卡里选中一种走法后的法律提醒（替换原来两句固定文字）：
 * - 刚喝过酒还选自己开车：算出到达时会不会还在窗口里、还要等多久；有不用自己开的走法就给一个一键切换的按钮；
 * - 驾照暂停：写明哪天恢复；
 * - 麻烦值到了盘查线：到了会被盘查。
 * 只是提醒，不拦着出发。
 */
export function lawTravelNote(s: PlayerState, destId: string, chosen: TravelOption, ways: TravelOption[], esc: Esc): string {
	const out: string[] = [];
	const banned = licenceBanned(s);
	const selfDrive = chosen.mode === 'road' && s.vehicle !== 'none' && !banned;
	const arrive = s.clock + chosen.minutes;
	if (selfDrive && drankAt(s, arrive)) {
		const wait = s.law.drank + DRINK.windowMin - arrive;
		const alt = ways.find((o) => o.available && o.mode !== 'road' && o.mode !== 'track');
		const swap = alt ? `<button class="law-swap" data-dmode="${esc(alt.mode)}" data-dest="${esc(destId)}">改${esc(alt.label)}</button>` : '';
		out.push(`<div class="budget tight law-note"><span>刚喝过酒：自己开车到那边时还没过 ${esc(DRINK.windowMin / 60)} 小时，遇到路边呼气测试会超标。再等 ${esc(waitLabel(wait))} 出发就没事${alt ? '，或者换一种不用自己开的走法' : ''}。</span>${swap}</div>`);
	} else if (banned && s.vehicle !== 'none') {
		out.push(`<p class="budget">驾照暂停中（还剩 ${esc(banDaysLeft(s))} 天，第 ${esc(Math.floor(s.law.ban / DAY) + 1)} 天恢复），这段时间只能坐车。</p>`);
	}
	if (s.heat >= HEAT_CHECK_AT) out.push(`<p class="budget tight">麻烦值 ${esc(Math.round(s.heat))}：到了那边会被警察拦下盘查。先「低调几天」能降下来。</p>`);
	return out.join('');
}
