// 保险的界面（纯函数，返回 HTML 字符串；所有插进 HTML 的文字都过页面传入的 esc）：
// - insuranceCard：「我 · 资产」的保险卡。上面一句总结（几份在保、哪份快到期），在保的排前面，用不上的收进折叠里
// - insuranceReminder：今天页的到期提醒，只在有保单 3 天内到期、或刚过期 2 天内时出现，按钮直接续保
// - lossPills：事件选项上的小标签，这一项可能造成的损失有没有保险兜着（不报损失金额，只说有没有、免赔额多少）
import { LOSS_LABEL, POLICIES, type PolicyDef } from '../data/insurance.ts';
import { coverActive, disasterCoverFrom, insureBlocked, premiumFor, recentClaims } from '../core/insurance.ts';
import { dayOf } from '../core/time.ts';
import type { EventChoice, LossKind, PlayerState } from '../core/types.ts';

type Esc = (v: unknown) => string;

/** 快到期：剩这么多天（含今天）以内提醒续保 */
export const EXPIRING_DAYS = 3;
/** 过期后今天页还提醒几天 */
export const LAPSED_DAYS = 2;

export interface PolicyStatus {
	kind: 'active' | 'pending' | 'lapsed' | 'none';
	/** active：还剩几天（含今天，1 = 今天是最后一天）；pending：还要等几天生效；lapsed：过期了几天 */
	days: number;
	/** 下一期保费（含出险加价） */
	price: number;
	/** 出险加价的百分比，没加价为 0 */
	loading: number;
	/** 买不了的原因 */
	blocked?: string;
	/** 续这一期以后保到第几天（显示用，游戏日 +1 后的「第 N 天」，含） */
	nextUntil: number;
}

/** 一张保单在今天的状态（界面用；规则判断仍在 core/insurance.ts） */
export function policyStatus(s: PlayerState, p: PolicyDef, day = dayOf(s.clock)): PolicyStatus {
	const c = Object.hasOwn(s.cover, p.id) ? s.cover[p.id] : undefined;
	const price = premiumFor(s.cover, p.id, day);
	const loading = p.premium ? Math.round((price / p.premium - 1) * 100) : 0;
	const blocked = insureBlocked(s, p.id, day);
	// 和 extendCover 一样：没到期从原到期日接，否则从今天 + 等待期起
	const nextUntil = c && c.until > day ? c.until + p.days : day + p.wait + p.days;
	const base = { price, loading, blocked, nextUntil };
	if (c && coverActive(s.cover, p.id, day)) return { kind: 'active', days: c.until - day, ...base };
	if (c && c.until > day) return { kind: 'pending', days: c.from - day, ...base };
	if (c && c.until <= day && c.until > 0) return { kind: 'lapsed', days: day - c.until + 1, ...base };
	return { kind: 'none', days: 0, ...base };
}

const statusText = (st: PolicyStatus): string =>
	st.kind === 'active' ? (st.days <= 1 ? '今天是最后一天' : `还剩 ${st.days} 天`)
	: st.kind === 'pending' ? `${st.days} 天后生效`
	: st.kind === 'lapsed' ? '已过期'
	: '未投保';

const statusTone = (st: PolicyStatus): string =>
	st.kind === 'active' ? (st.days <= EXPIRING_DAYS ? 'gold' : 'up') : st.kind === 'pending' ? '' : st.kind === 'lapsed' ? 'bad' : 'cost';

/** 「用不上」：要有车 / 住处才能买，而现在没有（这些收进折叠里，不占一行禁用按钮） */
function needsMissing(s: PlayerState, p: PolicyDef, hasVehicle: boolean): string | undefined {
	if (p.needs === 'vehicle' && !hasVehicle) return '买车后能买';
	if (p.needs === 'home' && !s.home) return '有住处后能买';
	return undefined;
}

/** 灾害等待期（第二十六轮 U10）：没买时说新买几天内开始的灾害不赔；买了还没过等待期时说几天后才赔 */
function disasterPill(s: PlayerState, p: PolicyDef, st: PolicyStatus): string {
	if (!p.disasterWait) return '';
	if (st.kind === 'none' || st.kind === 'lapsed') return `<span class="pill">新买 ${p.disasterWait} 天内开始的自然灾害不赔</span>`;
	const day = dayOf(s.clock);
	const left = disasterCoverFrom(s.cover[p.id], p) - day;
	return left > 0 ? `<span class="pill gold">${left} 天后才赔自然灾害</span>` : '';
}

function policyRow(s: PlayerState, p: PolicyDef, st: PolicyStatus, esc: Esc): string {
	const weekly = Math.round((st.price / p.days) * 7);
	const pills = [
		`<span class="pill ${statusTone(st)}">${esc(statusText(st))}</span>`,
		`<span class="pill">${p.days} 天 $${st.price}${p.days > 7 ? `（约 $${weekly}/周）` : ''}</span>`,
		p.excess ? `<span class="pill">免赔 $${p.excess}</span>` : '<span class="pill">不用自付</span>',
		st.loading > 0 ? `<span class="pill bad">出险加价 +${st.loading}%</span>` : '',
		p.wait && (st.kind === 'none' || st.kind === 'lapsed') ? `<span class="pill">买后 ${p.wait} 天生效</span>` : '',
		disasterPill(s, p, st),
	].join('');
	const n = recentClaims(Object.hasOwn(s.cover, p.id) ? s.cover[p.id] : undefined, dayOf(s.clock));
	const covers = p.covers.map((k) => LOSS_LABEL[k]).join('、');
	const renew = st.kind === 'active' || st.kind === 'pending';
	const label = `${renew ? '续保' : '投保'} $${st.price}`;
	const hint = st.blocked ? st.blocked : renew ? `续一期保到第 ${st.nextUntil} 天` : '';
	const btn = `<button data-insure="${esc(p.id)}"${st.blocked ? ` disabled title="${esc(st.blocked)}"` : ''} aria-label="${esc(`${label}：${p.name}`)}">${esc(label)}</button>`;
	return `<div class="row" style="margin-top:10px"><span class="ico" aria-hidden="true">${esc(p.icon)}</span><span class="body">${esc(p.name)}
		<span class="pills" style="margin-top:4px">${pills}</span>
		<small>${esc(p.desc)}</small>
		<small>赔：${esc(covers)}${n ? ` · 近一年理赔 ${n} 次` : ''}${hint ? ` · ${esc(hint)}` : ''}</small></span>${btn}</div>`;
}

/** 卡片顶上的一句总结 */
function summary(rows: { p: PolicyDef; st: PolicyStatus }[]): string {
	const active = rows.filter((r) => r.st.kind === 'active');
	const pending = rows.filter((r) => r.st.kind === 'pending');
	const soon = active.filter((r) => r.st.days <= EXPIRING_DAYS);
	if (!active.length && !pending.length) return '现在没有任何保险：出了事要全额自付。';
	const parts = [`${active.length} 份在保`];
	if (pending.length) parts.push(`${pending.length} 份等待生效`);
	if (soon.length) parts.push(`${soon.map((r) => r.p.name).join('、')}快到期`);
	return parts.join(' · ') + '。';
}

/** 「我 · 资产」的保险卡 */
export function insuranceCard(s: PlayerState, hasVehicle: boolean, esc: Esc): string {
	const day = dayOf(s.clock);
	const all = POLICIES.filter((p) => !p.compulsory).map((p) => ({ p, st: policyStatus(s, p, day), missing: needsMissing(s, p, hasVehicle) }));
	const order = { active: 0, pending: 1, lapsed: 2, none: 3 };
	const usable = all.filter((r) => !r.missing).sort((a, b) => order[a.st.kind] - order[b.st.kind]);
	const later = all.filter((r) => r.missing);
	const ctp = hasVehicle ? POLICIES.filter((p) => p.compulsory).map((p) => `<div class="row" style="margin-top:10px"><span class="ico" aria-hidden="true">${esc(p.icon)}</span><span class="body">${esc(p.name)}<small>${esc(p.desc)}</small></span><span class="muted">已含</span></div>`).join('') : '';
	const laterHtml = later.length
		? `<details style="margin-top:10px"><summary class="muted">现在用不上的保险（${later.length}）</summary>${later.map((r) => `<p class="muted" style="margin-top:6px">${esc(r.p.icon)} ${esc(r.p.name)}：${esc(r.missing)}。${esc(r.p.desc)}</p>`).join('')}</details>`
		: '';
	return `<div class="card"><h3>保险</h3><p>${esc(summary(all))}</p>
		<p class="muted">出了事，有对口的保险只付免赔额，没有就全额自付。车辆抛锚是保养问题，保险不赔。价格参照真实行情，数值还在调。</p>
		${usable.map((r) => policyRow(s, r.p, r.st, esc)).join('')}${ctp}${laterHtml}</div>`;
}

/** 今天页的到期提醒：在保的 EXPIRING_DAYS 天内到期，或过期 LAPSED_DAYS 天内（还用得上的险种才提醒）；没有返回空串 */
export function insuranceReminder(s: PlayerState, hasVehicle: boolean, esc: Esc): string {
	const day = dayOf(s.clock);
	const due = POLICIES.filter((p) => !p.compulsory && !needsMissing(s, p, hasVehicle))
		.map((p) => ({ p, st: policyStatus(s, p, day) }))
		.filter(({ st }) => (st.kind === 'active' && st.days <= EXPIRING_DAYS) || (st.kind === 'lapsed' && st.days <= LAPSED_DAYS));
	if (!due.length) return '';
	const rows = due.map(({ p, st }) => {
		const when = st.kind === 'lapsed' ? '已经过期，现在出事要全额自付' : st.days <= 1 ? '今天是最后一天' : `${st.days} 天后到期`;
		const gap = st.kind === 'lapsed' && p.wait ? `，重新买要等 ${p.wait} 天才生效` : '';
		const label = `${st.kind === 'lapsed' ? '投保' : '续保'} $${st.price}`;
		return `<div class="row" style="margin-top:8px"><span class="ico" aria-hidden="true">${esc(p.icon)}</span><span class="body">${esc(p.name)}<small>${esc(when + gap)}</small></span><button data-insure="${esc(p.id)}"${st.blocked ? ` disabled title="${esc(st.blocked)}"` : ''}>${esc(label)}</button></div>`;
	}).join('');
	return `<div class="card" role="status"><h3>保险快到期</h3>${rows}</div>`;
}

/** 事件选项可能造成的损失（成功和失败两种结果都算），去重 */
export function choiceLosses(c: EventChoice): LossKind[] {
	const kinds = new Set<LossKind>();
	for (const o of [c.ok, c.fail]) for (const l of o?.fx.loss ?? []) kinds.add(l.kind);
	return [...kinds];
}

/** 事件选项上的保险标签：每种可能的损失一个，有今天有效的对口保单写「有保险」，否则写「没保险」 */
export function lossPills(s: PlayerState, c: EventChoice, esc: Esc): string {
	const day = dayOf(s.clock);
	return choiceLosses(c).map((k) => {
		const p = POLICIES.filter((x) => x.covers.includes(k) && coverActive(s.cover, x.id, day)).sort((a, b) => a.excess - b.excess)[0];
		return p
			? `<span class="pill up" title="${esc(`${p.name}在保`)}">🛡 ${esc(LOSS_LABEL[k])}有保险${p.excess ? `（免赔 $${p.excess}）` : ''}</span>`
			: `<span class="pill bad">⚠ ${esc(LOSS_LABEL[k])}没保险</span>`;
	}).join('');
}
