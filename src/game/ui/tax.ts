// 「我 · 资产」里的税务卡片、今天页「下一步」的税务提示、报税前的确认文案。
// 纯函数，只拼 HTML / 文字；按钮带 data-tax，点击由 earth.astro 发 { t: 'tax', op }。卡片里所有插值都经过调用方传入的 esc()。
import { TAX_GAME } from '../data/tax.ts';
import { assess, fyOf, hasAbn, lodgeWindow, RESIDENCY_LABEL, returnPreview, taxStatusOf, tfnState, type ReturnPreview } from '../core/tax.ts';
import { dayOf, YEAR_DAYS } from '../core/time.ts';
import type { PlayerState } from '../core/types.ts';
import { lu } from './lu.ts';

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

/** 退或补一句话：正数补税，负数退税 */
const dueText = (due: number) => (due < 0 ? `退税 ${money(-due)}` : due > 0 ? `补税 ${money(due)}` : '不补不退');

/** 没有 TFN 时预扣的税率（文案用） */
const noTfnRate = (s: PlayerState) => (taxStatusOf(s).residency === 'resident' ? '47%' : '45%');

/** 欠税下一次周结算要扣多少（和 core/tax.ts taxTick 的分期规则一致） */
export const nextInstalment = (debt: number) => (debt > 0 ? Math.min(debt, Math.max(TAX_GAME.planMin, Math.ceil(debt * TAX_GAME.planShare))) : 0);

export interface TaxNudge {
	title: string;
	text: string;
	btn: string;
	/** 按钮属性，只会是 data-tax="lodge" / data-tax="tfn" */
	attr: string;
	/** 晚了要罚款 / 正在被多扣：卡片里用醒目颜色 */
	urgent: boolean;
}

/**
 * 现在税务上最该做的一件事；没有就返回 null。今天页「下一步」和税务卡片顶部共用。
 * 顺序：待申报（逾期 > 报税期内）> 没 TFN 报不了税 > 有工作却没 TFN（工资被按最高税率扣）。TFN 办理中、什么都做不了时不提示。
 */
export function taxNudge(s: PlayerState): TaxNudge | null {
	const day = dayOf(s.clock);
	const tfn = tfnState(s.tax, day);
	const p = returnPreview(s);
	const apply = { btn: '申请 TFN（免费）', attr: 'data-tax="tfn"' };
	if (p && tfn === 'ok') {
		const lodge = 'data-tax="lodge"';
		const owe = p.due + p.penalty;
		if (p.late) {
			if (p.due < 0) return { title: '去年的税还没报', text: `第 ${p.fy} 财年多扣了税，现在报税能退 ${money(-p.due)}`, btn: `报税 · 退 ${money(-p.due)}`, attr: lodge, urgent: false };
			const max = TAX_GAME.lateMaxUnits * TAX_GAME.lateUnit;
			const pen = p.penalty ? `，已经加了逾期罚款 ${money(p.penalty)}（拖得越久罚得越多，最多 ${money(max)}）` : '';
			return { title: '报税逾期了', text: `第 ${p.fy} 财年${dueText(p.due)}${pen}`, btn: owe > 0 ? `报税 · 补 ${money(owe)}` : '报税', attr: lodge, urgent: owe > 0 };
		}
		const left = `报税期还剩 ${p.daysLeft} 天`;
		if (p.due < 0) return { title: `报税能退 ${money(-p.due)}`, text: `第 ${p.fy} 财年的工资多扣了税，${left}`, btn: `报税 · 退 ${money(-p.due)}`, attr: lodge, urgent: false };
		if (p.due > 0) return { title: '该报税了', text: `第 ${p.fy} 财年要补 ${money(p.due)}，${left}；过期会加罚款`, btn: `报税 · 补 ${money(p.due)}`, attr: lodge, urgent: p.daysLeft <= 7 };
		return { title: '该报税了', text: `第 ${p.fy} 财年不补不退，报一下就结了（${left}）`, btn: '报税', attr: lodge, urgent: false };
	}
	if (p && tfn === 'none') return { title: '报税要先有 TFN', text: `第 ${p.fy} 财年要申报（${dueText(p.due)}），没有税号报不了；网上申请免费，${TAX_GAME.tfnWaitDays} 天到`, ...apply, urgent: true };
	if (tfn === 'none' && (s.job || s.tax.book.wages > 0)) return { title: '办个税号（TFN）', text: `没有 TFN，工资按 ${noTfnRate(s)} 预扣；网上申请免费，${TAX_GAME.tfnWaitDays} 天到`, ...apply, urgent: true };
	return null;
}

/**
 * 报税前要不要确认、确认什么：退税和不补不退直接报（返回 undefined）；要补税时写清楚补多少、现金够不够、
 * 不够的部分怎么分期、补完够不够下周房租。只是提示，结算以服务端为准。
 */
export function lodgeConfirmText(p: ReturnPreview, cash: number, rent: number): string | undefined {
	const owe = p.due + p.penalty;
	if (owe <= 0) return undefined;
	const c = Math.max(0, Math.round(cash));
	const pen = p.penalty ? `（含逾期罚款 ${money(p.penalty)}）` : '';
	const lines = [`第 ${p.fy} 财年报税要补 ${money(owe)}${pen}。`];
	if (c >= owe) {
		const left = c - owe;
		lines.push(`现金付清后剩 ${money(left)}。`);
		if (rent > 0 && left < rent) lines.push(`下周房租 ${money(rent)}，到时候会不够。`);
	} else {
		const debt = owe - c;
		lines.push(`现金 ${money(c)} 不够，先付 ${money(c)}，剩下 ${money(debt)} 记成欠税，每周结算分期扣（下一期 ${money(nextInstalment(debt))}）。`);
	}
	lines.push('确定报税？');
	return lines.join('');
}

export function taxCard(s: PlayerState, esc: (v: unknown) => string): string {
	const t = s.tax;
	const day = dayOf(s.clock);
	const st = taxStatusOf(s);
	const tfn = tfnState(t, day);
	const abn = hasAbn(s);
	const p = returnPreview(s);
	const nudge = taxNudge(s);
	const out: string[] = [];
	const row = (body: string, small: string, btn = '', cls = '') =>
		`<div class="row${cls ? ` ${cls}` : ''}" style="margin-top:8px${cls ? ';padding:8px 12px;border-radius:12px' : ''}"><span class="body">${body}<small>${small}</small></span>${btn}</div>`;

	// 1. 现在要做的事放最上面
	if (nudge) out.push(row(esc(nudge.title), esc(nudge.text), `<button ${nudge.attr}>${esc(nudge.btn)}</button>`, nudge.urgent ? 'warn-orange' : 'new'));

	// 2. 身份和证件，一眼看完
	const tfnPill = tfn === 'ok' ? '<span class="pill up">TFN ✓</span>' : tfn === 'waiting' ? `<span class="pill">TFN ${esc(t.tfn - day)} 天后到</span>` : '<span class="pill bad">没有 TFN</span>';
	const abnPill = abn ? '<span class="pill up">ABN ✓ 个体户</span>' : '';
	out.push(`<div class="pills" style="margin-top:8px"><span class="pill">${esc(RESIDENCY_LABEL[st.residency])}${st.medicareExempt ? ' · 免 Medicare 税' : ''}</span>${tfnPill}${abnPill}</div>`);
	// 没进「现在要做」的 TFN 申请（还没工作，不急）
	if (tfn === 'none' && nudge?.attr !== 'data-tax="tfn"') out.push(row('申请 TFN', esc(`以后上班要用：没有税号，工资按 ${noTfnRate(s)} 预扣。网上办，免费，${TAX_GAME.tfnWaitDays} 天到`), '<button data-tax="tfn">申请</button>'));

	// 3. 本财年：进度条 + 一句话估算
	const b = t.book;
	const start = (t.fy - 1) * YEAR_DAYS;
	const passed = Math.min(YEAR_DAYS, Math.max(0, day - start));
	const left = Math.max(0, t.fy * YEAR_DAYS - day);
	const est = assess(b, st);
	const has = b.wages || b.biz || b.rent || b.rentCost;
	const parts = [`工资 ${money(b.wages)}（已预扣 ${money(b.withheld)}）`];
	if (b.biz) parts.push(`个体户 ${money(b.biz)}`);
	if (b.rent || b.rentCost) parts.push(`出租 ${money(b.rent)} − 费用 ${money(b.rentCost)}`);
	const guess = has ? `照现在的账，明年报税预计${dueText(est.tax - b.withheld)}` : '还没有要报税的收入';
	out.push(`<p style="margin-top:10px"><b>第 ${esc(t.fy)} 财年</b> <span class="muted">还剩 ${esc(left)} 天，结束后 ${esc(TAX_GAME.lodgeDays)} 天内报税</span></p>
		<div class="bar" role="img" aria-label="${esc(`财年过了 ${passed} / ${YEAR_DAYS} 天`)}"><i style="width:${esc(Math.round((passed / YEAR_DAYS) * 100))}%"></i></div>
		<p class="muted" style="margin-top:4px">${esc(guess)}</p>`);

	// 4. 待申报：「现在要做」已经带了按钮就只补细账；TFN 办理中时给一个灰按钮说明在等什么
	if (p && !nudge) {
		const w = lodgeWindow(p.fy);
		const when = p.late ? '已过报税期' : `报税期还剩 ${p.daysLeft} 天（第 ${w.start + 1}–${w.end} 天）`;
		out.push(row(esc(`第 ${p.fy} 财年待申报 · ${dueText(p.due)}`), esc(when), `<button data-tax="lodge" disabled>${esc(tfn === 'waiting' ? `等 TFN（${t.tfn - day} 天）` : '报税')}</button>`));
	}

	// 5. ABN：有 TFN 才能办
	if (tfn === 'ok' && !abn) out.push(row('注册 ABN', esc(`街头表演算个体户生意：多挣 ${Math.round(TAX_GAME.abnBonus * 100)}%，报税时要交税`), '<button data-tax="abn">注册</button>'));

	// 6. 欠税
	if (t.debt) out.push(row(esc(`欠税 ${money(t.debt)}`), esc(`每周结算自动分期扣，下一期 ${money(nextInstalment(t.debt))}；现金不够先从高息储蓄里取`), '', 'warn-red'));

	// 7. 细账和规则折叠起来
	const lines: string[] = [];
	if (has) {
		lines.push(`本财年收入：${parts.join('，')}`);
		lines.push(`应税收入 ${money(est.taxable)} → 税表算出 ${money(est.gross)}${est.offset ? `，低收入减免 −${money(est.offset)}` : ''}${est.medicare ? `，Medicare 税 +${money(est.medicare)}` : ''} = 应纳税 ${money(est.tax)}`);
	}
	if (p) lines.push(`第 ${p.fy} 财年：应纳税 ${money(p.assess.tax)}，已预扣 ${money(p.withheld)} → ${dueText(p.due)}${p.penalty ? `，逾期罚款 ${money(p.penalty)}` : ''}`);
	if (t.last) lines.push(`上次申报（第 ${t.last.fy} 财年）：${dueText(t.last.due)}${t.last.penalty ? `，罚款 ${money(t.last.penalty)}` : ''}`);
	lines.push(`规则参照 ATO 2026–27 年度税率，游戏里一年一结、金额按比例缩小。报税期是每年开头 ${TAX_GAME.lodgeDays} 天（现实是 7 月 1 日到 10 月 31 日）；过了期限没报，下一年结束时 ATO 按记录默认评税。`);
	out.push(`<details style="margin-top:8px"><summary>怎么算的</summary>${lines.map((l) => `<p class="muted">${esc(l)}</p>`).join('')}</details>`);

	return `<div class="card"><h3>${lu('receipt')}税务 · 第 ${esc(fyOf(day))} 财年</h3>${out.join('')}</div>`;
}
