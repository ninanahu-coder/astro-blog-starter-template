// 成长看得见（v116，方向 B 一期）：只读的派生和小片段，不改任何规则、不加存档字段。
// 设计见 docs/earth-game/growth-ui-design.md 第 7 节。页面（earth.astro）和测试共用。
import { growStyle } from './motif.ts';
import { level } from '../core/attributes.ts';
import { careerPay, getCareer } from '../core/engine.ts';
import { raisesOf } from '../core/work.ts';
import { ACTIVITIES } from '../data/activities.ts';
import { CAREERS, PAY_REVIEW } from '../data/careers.ts';
import { CERTS } from '../data/certs.ts';
import { PROGRAMS } from '../data/education.ts';
import { getPetKind } from '../data/pets.ts';
import { RACES } from '../data/sports.ts';
import { SKILL_META } from '../core/character.ts';
import { levelPerks, nextPerkStep, perkGain, perkLines, perksAtLevel } from '../core/perks.ts';
import type { PlayerState, SkillKey } from '../core/types.ts';

type Esc = (v: unknown) => string;

// ---------- 能力门槛刻度 ----------
export interface SkillMark {
	/** 门槛值 0–100 */
	v: number;
	/** 到了能做什么（同一个值上有几样就并在一起，最多写两样） */
	label: string;
	passed: boolean;
}

/** 每条能力条上最多画几个刻度：太密会变成清单 */
export const SKILL_MARKS_MAX = 4;

/** 数据里所有用到这项能力的门槛：职位（入职和升职）、活动、比赛。只读数据表 */
function allMarks(k: SkillKey): { v: number; label: string }[] {
	const out: { v: number; label: string }[] = [];
	for (const c of CAREERS) for (const lv of c.levels) {
		const v = lv.req?.skills?.[k];
		if (v) out.push({ v, label: `${c.name}·${lv.title}` });
	}
	for (const a of ACTIVITIES) {
		const v = a.requires?.skill?.[k];
		if (v) out.push({ v, label: a.name });
	}
	for (const r of RACES) {
		const v = r.requires?.[k];
		if (v) out.push({ v, label: r.name });
	}
	return out;
}

/**
 * 一条能力条上要画的刻度：同值合并，按值排；超过 SKILL_MARKS_MAX 个时留「最近过掉的一个 + 接下来的几个」。
 * cur：这项能力现在的值
 */
export function skillMarks(k: SkillKey, cur: number): SkillMark[] {
	const byV = new Map<number, string[]>();
	for (const m of allMarks(k)) {
		const list = byV.get(m.v) ?? [];
		if (!list.includes(m.label)) list.push(m.label);
		byV.set(m.v, list);
	}
	const all = [...byV.entries()].sort((a, b) => a[0] - b[0]).map(([v, labels]) => ({ v, label: labels.slice(0, 2).join('、') + (labels.length > 2 ? ` 等 ${labels.length} 项` : ''), passed: cur >= v }));
	if (all.length <= SKILL_MARKS_MAX) return all;
	const firstAhead = all.findIndex((m) => !m.passed);
	if (firstAhead < 0) return all.slice(-SKILL_MARKS_MAX);
	const from = Math.max(0, Math.min(firstAhead - 1, all.length - SKILL_MARKS_MAX));
	return all.slice(from, from + SKILL_MARKS_MAX);
}

/** 从 from 涨到 to 跨过了哪些门槛（from < v ≤ to），同值合并、按值排。成长单用：不受「一条最多画几个」的限制 */
export function marksCrossed(k: SkillKey, from: number, to: number): { v: number; label: string }[] {
	const byV = new Map<number, string[]>();
	for (const m of allMarks(k)) {
		if (!(m.v > from && m.v <= to)) continue;
		const list = byV.get(m.v) ?? [];
		if (!list.includes(m.label)) list.push(m.label);
		byV.set(m.v, list);
	}
	return [...byV.entries()].sort((a, b) => a[0] - b[0]).map(([v, labels]) => ({ v, label: labels.slice(0, 2).join('、') + (labels.length > 2 ? ` 等 ${labels.length} 项` : '') }));
}

/** 离得最近、还没到的那个刻度 */
export const nextSkillMark = (k: SkillKey, cur: number): SkillMark | undefined => skillMarks(k, cur).find((m) => !m.passed);

/** 能力条：进度 + 刻度 + 「下一个」一行。fmt：一位小数的写法 */
export function skillBar(k: SkillKey, cur: number, esc: Esc, prev?: number): string {
	const marks = skillMarks(k, cur);
	const next = marks.find((m) => !m.passed);
	const v = Math.max(0, Math.min(100, cur));
	const ticks = marks.map((m) => `<i class="tick${m.passed ? ' done' : m === next ? ' next' : ''}" style="left:${m.v}%" aria-hidden="true"></i>`).join('');
	const gap = next ? Math.max(0.1, Math.round((next.v - cur) * 10) / 10) : 0;
	const line = next
		? `<small class="mark-next">下一个：${next.v} · ${esc(next.label)}（还差 ${gap}）</small>`
		: marks.length ? '<small class="mark-next">这项能力的门槛都过了。</small>' : '';
	const label = `${SKILL_META[k].name} ${Math.floor(v)}/100${next ? `，下一个门槛 ${next.v}：${next.label}` : ''}`;
	return `<div class="bar marked" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.floor(v)}"><i style="${growStyle(v, prev)}"></i>${ticks}</div>${line}`;
}

// ---------- 通用进度条 ----------
/** 一条带名字的进度条（role=progressbar）。text：条上方那行字 */
export function progressRow(text: string, now: number, max: number, esc: Esc, cls = ''): string {
	const m = Math.max(1, max);
	const n = Math.max(0, Math.min(m, now));
	return `<div class="prog${cls ? ' ' + cls : ''}"><small>${esc(text)}</small><div class="bar" role="progressbar" aria-label="${esc(text)}" aria-valuemin="0" aria-valuemax="${m}" aria-valuenow="${Math.round(n)}"><i style="width:${Math.round((n / m) * 100)}%"></i></div></div>`;
}

// ---------- 宠物成长阶段 ----------
/** 好感分四段，只是叫法和进度，不改任何数值；好感掉了阶段也会跟着退（规则没变） */
export const PET_STAGES = [
	{ min: 0, name: '还认生' },
	{ min: 30, name: '熟悉了' },
	{ min: 60, name: '很亲你' },
	{ min: 85, name: '形影不离' },
] as const;

export function petStage(bond: number): { index: number; name: string; next: { min: number; name: string } | null; pct: number } {
	let i = 0;
	while (i + 1 < PET_STAGES.length && bond >= PET_STAGES[i + 1].min) i++;
	const next = PET_STAGES[i + 1] ?? null;
	const lo = PET_STAGES[i].min;
	const hi = next ? next.min : 100;
	return { index: i, name: PET_STAGES[i].name, next, pct: Math.max(0, Math.min(100, Math.round(((bond - lo) / Math.max(1, hi - lo)) * 100))) };
}

/** 宠物卡里的阶段条：四格，当前格按进度填 */
export function petStageBar(bond: number, esc: Esc): string {
	const st = petStage(bond);
	const cells = PET_STAGES.map((s, i) => `<i class="seg-cell${i < st.index ? ' full' : i === st.index ? ' cur' : ''}"${i === st.index ? ` style="--fill:${st.next ? st.pct : 100}%"` : ''} aria-hidden="true"></i>`).join('');
	const tail = st.next ? `离「${st.next.name}」还差 ${Math.max(1, Math.ceil(st.next.min - bond))}` : '已经是最亲的一档';
	const label = `好感 ${Math.round(bond)}/100，${st.name}，${tail}`;
	return `<div class="stage" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(bond)}">${cells}</div><small class="stage-note">${esc(`${st.name} · ${tail}`)}</small>`;
}

// ---------- 节点结算：升级、升职、毕业、拿证、宠物升档 ----------
export interface StampCard {
	kind: 'level' | 'promo' | 'grad' | 'cert' | 'pet';
	/** 章上的两个字 */
	stamp: string;
	title: string;
	/** 这次得到了什么 */
	got: string;
	/** 下一个节点还差什么；到头了为空 */
	next: string;
}

const credName = (id: string) => PROGRAMS.find((p) => p.award === id)?.name ?? CERTS.find((c) => c.id === id)?.name ?? id;
const half = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * 一个动作前后跨过了哪些节点。只比较两份存档，不读别的状态；顺序：升级 → 升职 → 学历和证书 → 宠物。
 * 每天每周照常涨的数不在这里（那些走变化小签），只有「到了一个新台阶」才出卡。
 */
export function stampsBetween(a: PlayerState, b: PlayerState): StampCard[] {
	const out: StampCard[] = [];
	const la = level(a.respect), lb = level(b.respect);
	if (lb.lv > la.lv) out.push({ kind: 'level', stamp: '升级', title: `Lv${lb.lv} ${lb.title}`, got: `声望到了 ${half(b.respect)}，从「${la.title}」升到「${lb.title}」。${((g) => (g.length ? `新加成：${g.join('；')}。` : ''))(perkGain(perksAtLevel(la.lv), perksAtLevel(lb.lv)))}`, next: lb.next !== null ? `下一级还差 ${half(Math.max(0, lb.next - b.respect))} 声望。` : '' });
	if (a.job && b.job && a.job.career === b.job.career && b.job.level > a.job.level) {
		const c = getCareer(b.job.career);
		const now = c?.levels[b.job.level];
		const was = c?.levels[a.job.level];
		const up = c?.levels[b.job.level + 1];
		if (c && now) out.push({ kind: 'promo', stamp: '升职', title: `${c.name} · ${now.title}`, got: `每班工资 ${was ? `$${careerPay(a, a.job.career, a.job.level)}` : '?'} → $${careerPay(b, b.job.career, b.job.level)}。`, next: up ? `再往上是${up.title}（每班 $${careerPay(b, b.job.career, b.job.level + 1)}）。` : '这是这家的最高职位了。' }); // 工资用 careerPay：和工作那一行同一个数（含证书加成、矿业行情）
	}
	// 谈成加薪（第三十一轮）：同一份工作、职级没变
	if (a.job && b.job && a.job.career === b.job.career && a.job.level === b.job.level && raisesOf(b) > raisesOf(a)) {
		const c = getCareer(b.job.career);
		const more = PAY_REVIEW.max - raisesOf(b);
		if (c) out.push({ kind: 'promo', stamp: '加薪', title: `${c.name} · ${c.levels[b.job.level].title}`, got: `每班工资 $${careerPay(a, a.job.career, a.job.level)} → $${careerPay(b, b.job.career, b.job.level)}。`, next: more ? `再攒 ${PAY_REVIEW.good} 个表现好的班，还能谈下一次（最多再加 ${more} 次）。` : '' });
	}
	for (const id of b.certs) {
		if (a.certs.includes(id)) continue;
		const prog = PROGRAMS.find((p) => p.award === id);
		const opens = CAREERS.flatMap((c) => c.levels.filter((lv) => lv.req?.certs?.includes(id)).map((lv) => `${c.name}·${lv.title}`)).slice(0, 3);
		out.push({ kind: prog ? 'grad' : 'cert', stamp: prog ? '毕业' : '拿证', title: credName(id), got: prog ? `上满 ${prog.sessions} 次课，拿到了学历。` : '考过了，证书记在档案里。', next: opens.length ? `有了它可以做：${opens.join('、')}。` : '' });
	}
	if (a.pet && b.pet && a.pet.name === b.pet.name && a.pet.kind === b.pet.kind) {
		const sa = petStage(a.pet.bond), sb = petStage(b.pet.bond);
		if (sb.index > sa.index) out.push({ kind: 'pet', stamp: '更亲了', title: `${getPetKind(b.pet.kind)?.icon ?? ''} ${b.pet.name}：${sb.name}`, got: `好感到了 ${Math.round(b.pet.bond)}，从「${sa.name}」变成「${sb.name}」。`, next: sb.next ? `离「${sb.next.name}」还差 ${Math.max(1, Math.ceil(sb.next.min - b.pet.bond))}。` : '' });
	}
	return out;
}

/** 成长页等级卡下面的「声望加成」：这一级给了什么、下一档再加什么（U11） */
export function perkCard(s: PlayerState, esc: Esc): string {
	const now = perkLines(levelPerks(s));
	const nx = nextPerkStep(s);
	const cur = now.length ? `<ul class="perk-list">${now.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="muted">现在还没有加成：声望升级后，租房、买东西和一些体验会有优待。</p>';
	const next = nx ? `<p class="muted">Lv${esc(nx.lv)}「${esc(nx.title)}」（还差 ${esc(half(Math.round(nx.need * 2) / 2))} 声望）：${esc(nx.lines.join('；'))}</p>` : '<p class="muted">更高的等级不再加新的优待。</p>';
	return `<div class="card"><h3>声望加成</h3>${cur}${next}</div>`;
}

/** 结算卡排队最多留几张（一次动作不会跨这么多；防意外堆积） */
export const STAMP_QUEUE_MAX = 6;

/** 一张盖章结算卡的弹窗内容。more：后面还排着几张 */
export function stampSheet(c: StampCard, more: number, fresh: boolean, esc: Esc): string {
	return `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="stamp-title">
		<div class="ev-hero"><span class="ev-stamp${fresh ? ' fresh' : ''}">${esc(c.stamp)}</span><h2 id="stamp-title">${esc(c.title)}</h2></div>
		<div class="ev-body"><p>${esc(c.got)}</p>${c.next ? `<p class="muted">${esc(c.next)}</p>` : ''}
		<button class="primary" data-stamp-ok="one">收下</button>${more > 0 ? `<button data-stamp-ok="all" style="margin-top:8px">全部收下（还有 ${more} 张）</button>` : ''}</div></div>`;
}

// ---------- 变化小签里补上的几项 ----------
/** 动作前后宠物好感、人际关系的变化（现金、需求、能力原来就有）。返回的写法和页面的 stateDelta 一样 */
export function growthDelta(a: PlayerState, b: PlayerState, npcName: (id: string) => string): { text: string; up: boolean; gold?: boolean }[] {
	const out: { text: string; up: boolean; gold?: boolean }[] = [];
	if (a.pet && b.pet && a.pet.name === b.pet.name) {
		const d = Math.round(b.pet.bond) - Math.round(a.pet.bond);
		if (d) out.push({ text: `${b.pet.name}好感 ${d > 0 ? '+' : '−'}${Math.abs(d)}`, up: d > 0 });
	}
	const rels: { d: number; text: string }[] = [];
	for (const [id, rel] of Object.entries(b.relations ?? {})) {
		const d = Math.round(rel.score) - Math.round(a.relations?.[id]?.score ?? 0);
		if (d) rels.push({ d, text: `${npcName(id)} ${d > 0 ? '+' : '−'}${Math.abs(d)}` });
	}
	rels.sort((x, y) => Number(y.d > 0) - Number(x.d > 0) || Math.abs(y.d) - Math.abs(x.d));
	for (const r of rels) out.push({ text: r.text, up: r.d > 0 });
	return out.slice(0, 4);
}

// ---------- 连续登录的日期戳 ----------
/** 今天页顶部那一行：7 格日期戳，写今天领了什么、明天能领多少。cap：一轮几天；today / tomorrow：金额 */
export function dailyStrip(streak: number, cap: number, note: string, tomorrow: { cash: number; full: boolean }, esc: Esc): string {
	const pos = ((Math.max(1, streak) - 1) % cap) + 1;
	const cells = Array.from({ length: cap }, (_, i) => `<span class="dstamp${i + 1 < pos ? ' on' : i + 1 === pos ? ' on today' : ''}${i === cap - 1 ? ' big' : ''}" aria-hidden="true">${i + 1}</span>`).join('');
	return `<div class="card daily-strip"><div class="dstamps" role="img" aria-label="连续登录这一轮 ${cap} 天里到了第 ${pos} 天">${cells}</div>
		<p><b>${esc(note)}</b> · 明天接着来能领 $${tomorrow.cash}${tomorrow.full ? '（满一轮的大礼）' : ''}。</p>
		<button data-daily-ok="1">知道了</button></div>`;
}
