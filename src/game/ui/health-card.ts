// 今天页的健康卡（v135 起）：把「病了 → 看谁 → 取药 → 休养」排成一条看得见的流程。
// 纯函数：只读存档和页面算好的就医选项，返回视图和 HTML；所有插进 HTML 的文字都过 esc（由页面传入）。
//
// 比原来的一列按钮多做了四件事：
//   1. 推荐下一步（处方快过期先取药、重症先急诊、能开处方先看 GP……），推荐的那一行排第一并标「推荐」；
//   2. 流程条：看医生 → 取药 → 休养，做过的打勾、来不及的写明；
//   3. 病程进度条和「大约什么时候好」，用天 / 小时说，不用一大串小时数；
//   4. 每个就医写清「标价 − 报销 = 自付」和「大约早多少小时好」；这里看不了病就给最近能看病的地方，一点就去出行页。
import { careAvailableAt, rxInTime } from '../core/health.ts';
import { haversineKm } from '../core/geo.ts';
import type { CareOutcome } from '../core/health.ts';
import type { PlayerState, Region } from '../core/types.ts';
import type { CareDef, CareKind, ConditionDef, CoverDef } from '../data/health.ts';
import { CARE } from '../data/health.ts';

export interface CareOffer {
	care: CareDef;
	out: CareOutcome;
	blocked?: string;
}

export interface CareTip {
	kind: CareKind;
	/** 为什么推荐它，一句话 */
	why: string;
	/** 拖了会吃亏（处方快过期、重症）：「下一步」卡要把它排在最前 */
	urgent: boolean;
}

export type StepState = 'done' | 'now' | 'todo' | 'skip';
export interface CareStep {
	label: string;
	state: StepState;
	note?: string;
}

export interface CareRow {
	id: CareKind;
	icon: string;
	name: string;
	cost: number;
	minutes: number;
	/** 「标价 $85 − Medicare 报销 $43.90 = 自付 $41」；不报销时只写自付 */
	price: string;
	/** 「大约早 20 小时好 · 健康 +10」之类 */
	effect: string;
	blocked?: string;
	recommended: boolean;
}

export interface HealthView {
	title: string;
	cover: { name: string; note: string };
	illness: null | {
		icon: string;
		name: string;
		desc: string;
		/** 已经过去的病程 0–100 */
		pct: number;
		left: string;
		end: string;
		blocks: string[];
	};
	health: number;
	tip: CareTip | null;
	steps: CareStep[];
	rows: CareRow[];
	nearest: { id: string; name: string; km: number } | null;
}

const LOAD_TEXT: Record<string, string> = { heavy: '剧烈运动', sea: '下海', work: '上班' };

/** 分钟数 → 「1 天 6 小时」「3 小时」「40 分钟」 */
export function spanLabel(min: number): string {
	const m = Math.max(0, Math.round(min));
	if (m < 60) return `${m} 分钟`;
	const h = Math.round(m / 60);
	if (h < 24) return `${h} 小时`;
	const d = Math.floor(h / 24);
	const r = h % 24;
	return r ? `${d} 天 ${r} 小时` : `${d} 天`;
}

/** 游戏时钟 → 「今天 18 点」「明天 9 点」「第 5 天 9 点」（只到整点，玩家只要个大概） */
export function whenLabel(at: number, now: number): string {
	const d = Math.floor(at / 1440) - Math.floor(now / 1440);
	const h = Math.floor((at % 1440) / 60);
	const day = d <= 0 ? '今天' : d === 1 ? '明天' : d === 2 ? '后天' : `第 ${Math.floor(at / 1440) + 1} 天`;
	return `${day} ${h} 点`;
}

/** 这次病有没有处方这一步（会开处方的病才有） */
const hasRxStep = (def: ConditionDef) => !!def.script;

/**
 * 推荐下一步：只在这里能做、没被拦的就医里挑。
 *   1. 手里有还来得及的处方 → 药房（急）
 *   2. 重症 → 急诊（急）
 *   3. 会开处方、还没看过、还来得及 → GP（急：处方有 48 小时窗口）
 *   4. 其余挑最能缩短病程的（同样效果挑便宜的），都缩短不了时没吃过药就去药房缓解
 *   没病只是健康低：GP，没有就药房
 */
export function recommendCare(s: PlayerState, offers: CareOffer[], def: ConditionDef | null): CareTip | null {
	const open = offers.filter((o) => !o.blocked);
	const has = (k: CareKind) => open.find((o) => o.care.id === k);
	const ill = s.illness;
	if (!def || !ill) {
		const o = has('gp') ?? has('pharmacy');
		return o ? { kind: o.care.id, why: `健康只有 ${Math.round(s.health)}，${o.care.id === 'gp' ? '找 GP 看看' : '去药房买点药'}能回一些`, urgent: false } : null;
	}
	if (ill.rx && !ill.care.includes('rx') && rxInTime(s, ill, def) && has('pharmacy')) {
		return { kind: 'pharmacy', why: '医生开了处方，发病 48 小时内吃上才有用，先去取药', urgent: true };
	}
	if (def.severity >= 3 && !ill.care.includes('ed') && has('ed')) return { kind: 'ed', why: `${def.name}比较重，先去急诊`, urgent: true };
	if (def.script && !ill.rx && !ill.care.includes('gp') && has('gp')) {
		const gp = has('gp')!;
		if (gp.out.script) return { kind: 'gp', why: '看 GP 能开处方，趁早吃药好得快', urgent: true };
	}
	// 急诊只给重症推荐：普通病去急诊要排几个小时，挤占急诊也不该是建议
	const better = open.filter((o) => !ill.care.includes(o.care.id) && o.out.factor < 1 && (o.care.id !== 'ed' || def.severity >= 3)).sort((a, b) => a.out.factor - b.out.factor || a.out.cost - b.out.cost)[0];
	if (better) return { kind: better.care.id, why: `${better.care.name}能让${def.name}好得快一些`, urgent: false };
	const relief = has('pharmacy');
	if (relief && def.energyPerHour > 0 && !ill.care.includes('pharmacy') && !ill.care.includes('rx')) return { kind: 'pharmacy', why: '买点药，病中没那么累', urgent: false };
	return null;
}

/** 流程条：看医生 → 取药（会开处方的病才有）→ 休养 */
export function careSteps(s: PlayerState, def: ConditionDef): CareStep[] {
	const ill = s.illness!;
	const took = ill.care.includes('rx');
	const steps: CareStep[] = [];
	// 看医生帮不上忙的病（感冒）：第一步是去药房买药缓解
	const doctorHelps = !!def.script || (def.care.gp ?? 1) < 1 || (def.care.ed ?? 1) < 1;
	const saw = doctorHelps ? ill.care.includes('gp') || ill.care.includes('ed') : ill.care.includes('pharmacy') || took;
	steps.push({ label: doctorHelps ? '看医生' : '买药缓解', state: saw ? 'done' : 'now' });
	if (hasRxStep(def)) {
		const late = !took && !rxInTime(s, ill, def);
		const rx: CareStep = took ? { label: '取药', state: 'done' }
			: late ? { label: '取药', state: 'skip', note: '过了 48 小时，药没用了' }
			: ill.rx ? { label: '取药', state: 'now', note: '处方在手' }
			: saw ? { label: '取药', state: 'skip', note: '这次没开处方' }
			: { label: '取药', state: 'todo' };
		steps.push(rx);
	}
	const busy = steps.some((x) => x.state === 'now');
	steps.push({ label: '休养', state: busy ? 'todo' : 'now', note: busy ? undefined : '按时吃饭睡觉，等它好' });
	// 没看医生也能自己好：休养一直可以做，只是第一步没做时不算「现在这步」
	return steps;
}

/** 这次就医大约让病早好多少分钟（用时内病程照常走，剩下的乘倍率） */
export function savedMinutes(s: PlayerState, out: CareOutcome): number {
	if (!s.illness || out.factor >= 1) return 0;
	const left = Math.max(0, s.illness.until - s.clock - out.minutes);
	return Math.round(left * (1 - out.factor));
}

function priceLine(out: CareOutcome, cover: CoverDef): string {
	if (!out.rebate) return out.cost ? `自付 $${out.cost}` : '免费';
	const rebate = Number.isInteger(out.rebate) ? `$${out.rebate}` : `$${out.rebate.toFixed(2)}`;
	return `标价 $${out.listPrice} − ${cover.name}${out.fillRx ? ' / PBS' : ''} ${rebate} = 自付 $${out.cost}`;
}

/** 就医说明里和价钱、倍率重复的那几句不再写（已经在价钱行和效果行里了） */
const isDup = (n: string) => /^自付 |MBS 收费标准报销|剩余病程 ×|公立医院急诊不收费|急诊按医院标价收费/.test(n);

function effectLine(s: PlayerState, out: CareOutcome): string {
	const saved = savedMinutes(s, out);
	const parts = [saved >= 60 ? `大约早 ${spanLabel(saved)}好` : '', out.health ? `健康 +${out.health}` : '', ...out.notes.filter((n) => !isDup(n))];
	return parts.filter(Boolean).join(' · ');
}

/** 离当前地点最近、能看 GP 或急诊的地方（这里看不了病时给玩家一个去处） */
export function nearestCare(region: Region, from: string): { id: string; name: string; km: number } | null {
	const here = region.locations.find((l) => l.id === from);
	if (!here) return null;
	let best: { id: string; name: string; km: number } | null = null;
	for (const l of region.locations) {
		if (l.id === from || !CARE.some((c) => c.id !== 'pharmacy' && careAvailableAt(c, l))) continue;
		const km = Math.round(haversineKm(here.lat, here.lon, l.lat, l.lon));
		if (!best || km < best.km) best = { id: l.id, name: l.name, km };
	}
	return best;
}

/** 生病或健康低于 70 才有健康卡；否则 null */
export function healthView(s: PlayerState, offers: CareOffer[], cur: { def: ConditionDef } | null, cover: CoverDef, nearest: HealthView['nearest']): HealthView | null {
	if (!cur && s.health >= 70) return null;
	const def = cur?.def ?? null;
	const tip = recommendCare(s, offers, def);
	const rows: CareRow[] = offers.map(({ care, out, blocked }) => ({
		id: care.id, icon: care.icon, name: care.name, cost: out.cost, minutes: out.minutes,
		price: priceLine(out, cover), effect: effectLine(s, out), blocked, recommended: tip?.kind === care.id,
	}));
	rows.sort((a, b) => Number(b.recommended) - Number(a.recommended));
	let illness: HealthView['illness'] = null;
	if (def && s.illness) {
		const total = Math.max(1, s.illness.until - s.illness.since);
		const pct = Math.round(Math.max(0, Math.min(100, ((s.clock - s.illness.since) / total) * 100)));
		illness = { icon: def.icon, name: def.name, desc: def.desc, pct, left: spanLabel(s.illness.until - s.clock), end: whenLabel(s.illness.until, s.clock), blocks: def.blocks.map((b) => LOAD_TEXT[b] ?? b) };
	}
	return {
		title: def ? `生病了：${def.name}` : '身体不太好',
		cover: { name: cover.name, note: cover.note },
		illness, health: Math.round(s.health), tip,
		steps: def && s.illness ? careSteps(s, def) : [],
		rows,
		nearest: offers.length ? null : nearest,
	};
}

const STEP_MARK: Record<StepState, string> = { done: '✓', now: '●', todo: '○', skip: '–' };
const STEP_SR: Record<StepState, string> = { done: '已完成', now: '现在这步', todo: '还没到', skip: '跳过' };

export function healthCardHtml(v: HealthView, esc: (x: unknown) => string, minutesLabel: (m: number) => string): string {
	const ill = v.illness;
	const head = ill
		? `<div class="care-ill"><span class="care-ico" aria-hidden="true">${esc(ill.icon)}</span><div><b>${esc(ill.name)}</b> · 还要约 ${esc(ill.left)}，预计${esc(ill.end)}好
			<div class="bar care-bar" role="progressbar" aria-label="${esc(ill.name)}病程" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${ill.pct}" aria-valuetext="已过去 ${ill.pct}%"><i style="width:${ill.pct}%"></i></div></div></div>
			${ill.blocks.length ? `<p class="care-blocks">${ill.blocks.map((b) => `<span class="chip">不能${esc(b)}</span>`).join('')}</p>` : ''}
			<p class="muted">${esc(ill.desc)}</p>`
		: `<p>健康 ${v.health}，看看医生能回一些。</p>`;
	const steps = v.steps.length
		? `<ol class="care-steps" aria-label="就医流程">${v.steps.map((x) => `<li class="st-${x.state}"><span aria-hidden="true">${STEP_MARK[x.state]}</span> ${esc(x.label)}<span class="sr-only">（${STEP_SR[x.state]}）</span>${x.note ? `<small>${esc(x.note)}</small>` : ''}</li>`).join('')}</ol>`
		: '';
	const tip = v.tip ? `<p class="care-tip${v.tip.urgent ? ' urgent' : ''}">${v.tip.urgent ? '要紧：' : '建议：'}${esc(v.tip.why)}</p>` : ill && v.rows.length ? '<p class="care-tip">能做的都做了，好好吃饭睡觉，等它自己好。</p>' : '';
	const rows = v.rows.map((r) => {
		const label = `${r.name}，${r.cost ? `自付 ${r.cost} 澳元` : '免费'}，${minutesLabel(r.minutes)}${r.recommended ? '，推荐' : ''}${r.blocked ? `，现在不行：${r.blocked}` : ''}`;
		return `<button class="row${r.recommended ? ' care-rec' : ''}" data-care="${esc(r.id)}" aria-label="${esc(label)}" ${r.blocked ? 'disabled' : ''}><span class="ico" aria-hidden="true">${esc(r.icon)}</span>
			<span class="body">${esc(r.name)}${r.recommended ? ' <em class="care-badge">推荐</em>' : ''}<small>${esc(r.blocked ?? r.price)}</small>${r.blocked ? '' : `<small>${esc(r.effect)}</small>`}</span>
			<span class="meta"><b>${r.cost ? '$' + r.cost : '免费'}</b>${esc(minutesLabel(r.minutes))}</span></button>`;
	}).join('');
	const where = v.nearest
		? `<div class="row" style="margin-top:8px"><span class="body">这里没有诊所和医院<small>最近能看病的是${esc(v.nearest.name)}，约 ${v.nearest.km} 公里</small></span><button data-loc="${esc(v.nearest.id)}">去${esc(v.nearest.name)}</button></div>`
		: v.rows.length ? '' : '<p class="muted" style="margin-top:6px">这里没有诊所和药房，去城镇或有医院的地方。</p>';
	return `<div class="card care-card"><h3>${esc(v.title)} <span class="chip">${esc(v.cover.name)}</span></h3>${head}${steps}${tip}${rows ? `<div class="list" style="margin-top:8px">${rows}</div>` : ''}${where}
		<details class="care-cover"><summary>看病怎么收费</summary><p class="muted">${esc(v.cover.note)} 游戏里的简化，不是医疗建议。</p></details></div>`;
}

/** 就医之后的一句话：病程缩短了多少、下一步是什么（拼在引擎消息后面给玩家看） */
export function afterCareLine(before: PlayerState, after: PlayerState, next: CareTip | null): string {
	const parts: string[] = [];
	if (before.illness && after.illness && before.illness.id === after.illness.id) {
		const saved = before.illness.until - after.illness.until; // 病程照常走的那段不算
		if (saved >= 60) parts.push(`病能早 ${spanLabel(saved)}好`);
		if (!before.illness.rx && after.illness.rx) parts.push('拿到处方了');
	}
	if (next) parts.push(`下一步：${next.why}`);
	else if (after.illness) parts.push(`还要约 ${spanLabel(after.illness.until - after.clock)}，好好休息`);
	return parts.join('；');
}
