// 「我 · 资产」里的银行卡片，以及买车、买家具时的借贷按钮和展开的确认面板。只读存档、拼 HTML；所有插值经过调用方传入的 esc()。
// 取现、借款、还款、车贷、先买后付不再用浏览器的 prompt/confirm：点按钮在原地展开一个面板，选金额、看测算，再确认。
// 面板里的数字只是测算，真正能不能批、扣多少都由服务端按同一套规则结算（core/bank.ts）。
// 规则见 core/credit.ts、core/bank.ts；设计见 docs/earth-game/banking.md。
import { bankCapacity, homeLoanOffer, shopWeekly } from '../core/bank.ts';
import type { GameAction } from '../core/actions.ts';
import { bankDebt, bankWeekly, bnplBlocked, bnplSplit, cardMinPay, cardOffer, carOffer, cashFee, creditScore, personalOffer, scoreBand, scoreParts } from '../core/credit.ts';
import { dayOf } from '../core/time.ts';
import { visaLendBlocked } from '../core/estate.ts';
import type { PlayerState } from '../core/types.ts';
import { BANK, BNPL_WARNING, type DebtKind } from '../data/credit.ts';
import { FURNITURE } from '../data/furniture.ts';
import { lowCashConfirm } from './cash-confirm.ts';

type Esc = (s: unknown) => string;

// 第二十六轮 U7：签证过期时银行不受理新的信用卡和贷款。界面上的测算和服务端（core/bank.ts）同一个判断
const cardFor = (s: PlayerState, day: number, cap: number) => { const v = visaLendBlocked(s); return v ? { blocked: v } as const : cardOffer(s.bank, day, cap); };
const personalFor = (s: PlayerState, day: number, cap: number, amt: number) => { const v = visaLendBlocked(s); return v ? { blocked: v } as const : personalOffer(s.bank, day, cap, amt); };
const carFor = (s: PlayerState, day: number, cap: number, net: number) => { const v = visaLendBlocked(s); return v ? { blocked: v } as const : carOffer(s.bank, day, cap, net); };

const KIND_NAME = { card: '信用卡', personal: '个人贷款', car: '车贷' } as const;
const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const pct = (r: number) => `${Math.round(r * 10000) / 100}%`;

// ---------- 展开面板的状态（只在本机内存里） ----------
export type BankOp = 'card' | 'draw' | 'loan' | 'repay' | 'carloan' | 'bnpl';
export interface BankForm {
	op: BankOp;
	/** 还款时还哪一笔 */
	kind?: DebtKind;
	/** 车贷、先买后付：车或家具的 id */
	id?: string;
	/** 车贷、先买后付：折抵后的价格（只用于显示测算，服务端会重算） */
	net?: number;
	/** 取现、借款、还款的金额 */
	amount: number;
	/** 先买后付：勾了「看过风险提示」 */
	ack?: boolean;
}

/** 按每周固定还款还到清，要几周、利息多少（和周结算同一个算法：先计息，再扣一期） */
export function payoff(bal: number, rate: number, pay: number): { weeks: number; interest: number } {
	let weeks = 0;
	let interest = 0;
	while (bal > 0 && weeks < 2000) {
		const i = Math.round(bal * rate);
		const due = Math.min(pay, bal + i);
		if (due <= i) return { weeks: Infinity, interest: Infinity }; // 还款盖不住利息（不该出现）
		bal = bal + i - due;
		interest += i;
		weeks++;
	}
	return { weeks, interest };
}

/** 信用卡现在最多能取多少（取现额 + 手续费不超过可用额度） */
export function maxDraw(s: PlayerState): number {
	const c = s.bank.card;
	if (!c) return 0;
	const avail = c.limit - c.bal;
	let a = avail - cashFee(avail);
	while (a > 0 && a + cashFee(a) > avail) a--;
	while (a + 1 + cashFee(a + 1) <= avail) a++;
	return Math.max(0, a);
}

/** 个人贷款按现在的情况最多能批多少（取 $50 的整数倍）；一分都批不了返回 0 */
export function maxPersonal(s: PlayerState): number {
	const day = dayOf(s.clock);
	const cap = bankCapacity(s);
	const P = BANK.personal;
	const ok = (n: number) => !('blocked' in personalFor(s, day, cap, n));
	if (!ok(P.min)) return 0;
	let lo: number = P.min;
	let hi: number = P.max;
	if (ok(hi)) return hi;
	while (hi - lo > 1) {
		const mid = Math.floor((lo + hi) / 2);
		if (ok(mid)) lo = mid;
		else hi = mid;
	}
	return Math.max(P.min, Math.floor(lo / 50) * 50);
}

const debtOf = (s: PlayerState, kind: DebtKind) => (kind === 'card' ? s.bank.card ?? undefined : s.bank.loans.find((l) => l.kind === kind));

/** 本周（下次周结算）要自动扣的那一期 */
function dueOf(s: PlayerState, kind: DebtKind): number {
	if (kind === 'card') return cardMinPay(s.bank.card?.bal ?? 0);
	const l = s.bank.loans.find((x) => x.kind === kind);
	return l ? Math.min(l.pay, l.bal) : 0;
}

/** 点按钮时打开的面板，带一个合适的默认金额 */
export function openBankForm(s: PlayerState, op: BankOp, extra: { kind?: DebtKind; id?: string; net?: number } = {}): BankForm {
	const f: BankForm = { op, amount: 0, ...extra };
	if (op === 'draw') f.amount = Math.min(100, maxDraw(s));
	else if (op === 'loan') f.amount = Math.min(1000, maxPersonal(s) || BANK.personal.min);
	else if (op === 'repay' && f.kind) {
		const bal = debtOf(s, f.kind)?.bal ?? 0;
		// 默认：现金够就一次还清（省利息），不够就先还这一期
		f.amount = Math.max(0, Math.floor(s.cash >= bal ? bal : Math.min(s.cash, Math.max(dueOf(s, f.kind), Math.floor(s.cash / 2)))));
	}
	return f;
}

/** 快捷金额 */
export function bankChips(s: PlayerState, f: BankForm): { label: string; amount: number }[] {
	const out: { label: string; amount: number }[] = [];
	const add = (label: string, n: number) => {
		const amount = Math.floor(n);
		if (amount >= 1 && !out.some((x) => x.amount === amount)) out.push({ label, amount });
	};
	if (f.op === 'draw') {
		const top = maxDraw(s);
		for (const n of [50, 100, 200, 500]) if (n < top) add(money(n), n);
		add(`最多 ${money(top)}`, top);
	} else if (f.op === 'loan') {
		const top = maxPersonal(s);
		for (const n of [500, 1000, 2000, 3000]) if (n < top) add(money(n), n);
		if (top) add(`最多 ${money(top)}`, top);
	} else if (f.op === 'repay' && f.kind) {
		const bal = debtOf(s, f.kind)?.bal ?? 0;
		const cash = Math.max(0, Math.floor(s.cash));
		const due = dueOf(s, f.kind);
		if (due && due < bal) add(`这一期 ${money(Math.min(due, cash))}`, Math.min(due, cash));
		if (bal > 1) add('一半', Math.min(cash, Math.ceil(bal / 2)));
		add(cash >= bal ? `全部还清 ${money(bal)}` : `现金全部 ${money(cash)}`, Math.min(cash, bal));
	}
	return out;
}

export interface BankPreview {
	/** 测算的每一行（纯文本，调用方 esc） */
	lines: string[];
	/** 提醒（钱紧、信用分会降……），不挡确认 */
	warn: string[];
	/** 不能确认的原因和下一步；有它就不出确认按钮 */
	why?: string;
	/** 确认时发给服务端的动作 */
	action?: GameAction;
	/** 确认按钮上的字 */
	go: string;
	/** 先买后付：要先勾「看过风险提示」 */
	needAck?: boolean;
}

const lowCash = (s: PlayerState, label: string, cost: number, rent: number) => lowCashConfirm({ label, cash: s.cash, cost, rent })?.replace(/仍要继续吗？$/, '').trim();

/** 面板里的测算：确认前就把扣多少、每周还多少、信用分会怎样说清楚 */
export function bankPreview(s: PlayerState, f: BankForm, rent = 0): BankPreview {
	const day = dayOf(s.clock);
	const b = s.bank;
	const enq = `申请会记一次查询，信用分 −${BANK.enqPenalty}（半年后消失）。`;
	const amt = Math.floor(f.amount);
	if (f.op === 'card') {
		const o = cardFor(s, day, bankCapacity(s));
		if ('blocked' in o) return { lines: [], warn: [], why: o.blocked, go: '' };
		return {
			lines: [`能批额度 ${money(o.limit)}（按 ${BANK.cardYears} 年内还清整个额度评估）。`, `游戏里信用卡只能取现：手续费 ${pct(BANK.cashFee)}（最低 $${BANK.cashFeeMin}），从当天起计息，每周 ${pct(BANK.cardWeeklyRate)}。`, `有欠款时，每周结算自动扣最低还款（欠款的 ${pct(BANK.cardMinPay)}，最少 $${BANK.cardMinFloor}）。`],
			warn: [enq],
			action: { t: 'bank', op: 'card' },
			go: '确认申请',
		};
	}
	if (f.op === 'draw') {
		const c = b.card;
		if (!c) return { lines: [], warn: [], why: '你没有信用卡。', go: '' };
		if (c.def || c.missed) return { lines: [], warn: [], why: '信用卡有欠款没还上，暂停取现。先在上面「还款」补上这一期。', go: '' };
		const top = maxDraw(s);
		if (!(amt >= 1)) return { lines: [], warn: [], why: '填一个金额。', go: '' };
		const fee = cashFee(amt);
		if (amt > top) return { lines: [], warn: [], why: `最多能取 ${money(top)}（取现额加手续费不能超过可用额度 ${money(c.limit - c.bal)}）。`, go: '' };
		const bal = c.bal + amt + fee;
		const warn: string[] = [];
		if (bal / c.limit > BANK.utilHigh && !(c.bal / c.limit > BANK.utilHigh)) warn.push(`用掉的额度会超过一半，信用分 −${BANK.utilPenalty}；还到一半以下就恢复。`);
		return {
			lines: [`到手 ${money(amt)}，手续费 ${money(fee)}。`, `信用卡欠款 ${money(c.bal)} → ${money(bal)}。`, `之后每周利息约 ${money(Math.round(bal * BANK.cardWeeklyRate))}，周结算自动扣最低还款 ${money(cardMinPay(bal + Math.round(bal * BANK.cardWeeklyRate)))}。`],
			warn,
			action: { t: 'bank', op: 'draw', amount: amt },
			go: `取现 ${money(amt)}`,
		};
	}
	if (f.op === 'loan') {
		if (!(amt >= 1)) return { lines: [], warn: [], why: '填一个金额。', go: '' };
		const o = personalFor(s, day, bankCapacity(s), amt);
		if ('blocked' in o) {
			const top = maxPersonal(s);
			return { lines: [], warn: [], why: top && top !== amt ? `${o.blocked}。按你现在的收入和开销，最多能借 ${money(top)}。` : `${o.blocked}。`, go: '' };
		}
		const p = payoff(amt, o.rate, o.pay);
		return {
			lines: [`今天到账 ${money(amt)}。`, `每周还 ${money(o.pay)}，${BANK.personal.weeks} 周还清（周利率 ${pct(o.rate)}，按信用分定）。`, `利息合计约 ${money(p.interest)}，一共要还约 ${money(amt + p.interest)}。`, '提前还款不收违约金，越早还利息越少。'],
			warn: [enq],
			action: { t: 'bank', op: 'loan', amount: amt },
			go: `借 ${money(amt)}`,
		};
	}
	if (f.op === 'repay' && f.kind) {
		const kind = f.kind;
		const d = debtOf(s, kind);
		if (!d || d.bal <= 0) return { lines: [], warn: [], why: `${KIND_NAME[kind]}已经还清了。`, go: '' };
		if (!(amt >= 1)) return { lines: [], warn: [], why: '填一个金额。', go: '' };
		if (s.cash < 1) return { lines: [], warn: [], why: '手上没有现金。', go: '' };
		const paid = Math.floor(Math.min(amt, d.bal, s.cash));
		const left = d.bal - paid;
		const lines = [paid < amt ? `按 ${money(paid)} 算（${s.cash < amt && s.cash < d.bal ? `现金只有 ${money(s.cash)}` : `只欠 ${money(d.bal)}`}）。` : `还 ${money(paid)}。`, left ? `还完还欠 ${money(left)}。` : `${KIND_NAME[kind]}就还清了。`];
		if (kind === 'card') {
			if (left) lines.push(`每周最低还款 ${money(cardMinPay(d.bal))} → ${money(cardMinPay(left))}。`);
		} else {
			const l = d as (typeof b.loans)[number];
			const before = payoff(l.bal, l.rate, l.pay);
			const after = payoff(left, l.rate, l.pay);
			if (left && Number.isFinite(before.weeks)) lines.push(`每周还款还是 ${money(l.pay)}，还清时间 ${before.weeks} 周 → ${after.weeks} 周，少付利息约 ${money(before.interest - after.interest)}。`);
			else if (Number.isFinite(before.interest)) lines.push(`省下以后的利息约 ${money(before.interest)}。`);
			if (kind === 'car' && !left && l.vehicle) lines.push('车不再是抵押物，可以卖或换了。');
		}
		if (d.missed) {
			const unit = Math.max(1, kind === 'card' ? cardMinPay(d.bal) : Math.min((d as { pay: number }).pay, d.bal));
			const fixed = left ? Math.min(d.missed, Math.floor(paid / unit)) : d.missed;
			lines.push(fixed >= d.missed ? `拖欠的 ${d.missed} 期全部补上（已经记下的逾期、违约记录不会撤销）。` : `补上 ${fixed} 期拖欠，还差 ${d.missed - fixed} 期。`);
		}
		const w = lowCash(s, `还${KIND_NAME[kind]}`, paid, rent);
		return { lines, warn: w ? [w] : [], action: { t: 'bank', op: 'repay', kind, amount: paid }, go: left ? `还 ${money(paid)}` : `还清 ${money(paid)}` };
	}
	if (f.op === 'carloan' && f.id) {
		const net = Math.max(0, Math.floor(f.net ?? 0));
		const o = carFor(s, day, bankCapacity(s), net);
		if ('blocked' in o) return { lines: [], warn: [], why: `车贷不批：${o.blocked}。`, go: '' };
		if (s.cash < o.down) return { lines: [], warn: [], why: `首付要 ${money(o.down)}，现金还差 ${money(o.down - s.cash)}。`, go: '' };
		const p = payoff(o.loan, o.rate, o.pay);
		const w = lowCash(s, '付车贷首付', o.down, rent);
		return {
			lines: [`车款 ${money(net)} = 今天付首付 ${money(o.down)}（${pct(BANK.car.minDown)}）+ 车贷 ${money(o.loan)}。`, `每周还 ${money(o.pay)}，${BANK.car.weeks} 周还清（周利率 ${pct(o.rate)}），利息合计约 ${money(p.interest)}。`, `车是抵押物：还清前不能卖或换；连续欠款 ${BANK.repossessMissed} 周会被收车，按到手价的 ${pct(BANK.repossessShare)} 抵债。`],
			warn: [enq, ...(w ? [w] : [])],
			action: { t: 'bank', op: 'carloan', id: f.id },
			go: `付首付 ${money(o.down)}，买下`,
		};
	}
	if (f.op === 'bnpl' && f.id) {
		const net = Math.max(0, Math.floor(f.net ?? 0));
		const { first, amt: part } = bnplSplit(net);
		const blocked = bnplBlocked(b, day);
		if (blocked) return { lines: [], warn: [], why: `${blocked}。`, go: '' };
		if (part <= 0) return { lines: [], warn: [], why: '金额太小，不能分期。', go: '' };
		if (s.cash < first) return { lines: [], warn: [], why: `第一期要 ${money(first)}，现金还差 ${money(first - s.cash)}。`, go: '' };
		const w = lowCash(s, '付先买后付第一期', first, rent);
		return {
			lines: [`今天付 ${money(first)}，之后 ${BANK.bnplParts - 1} 周每周自动扣 ${money(part)}，一共 ${money(net)}，不收利息。`, `哪一期没扣到，收逾期费 $${BANK.bnplLateFee}（一笔订单最多收到金额的 ${pct(BANK.bnplFeeCap)}），并记进信用记录。`],
			warn: w ? [w] : [],
			action: { t: 'bank', op: 'bnpl', id: f.id, ack: true },
			go: `付第一期 ${money(first)}`,
			needAck: true,
		};
	}
	return { lines: [], warn: [], why: '没有这个操作。', go: '' };
}

/** 测算 + 确认 / 取消按钮（金额输入框改动时只重画这一块，不打断输入） */
export function bankPreviewHtml(s: PlayerState, f: BankForm, esc: Esc, rent = 0): string {
	const p = bankPreview(s, f, rent);
	const list = p.lines.length ? `<ul class="bank-pv-lines">${p.lines.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
	const warn = p.warn.map((x) => `<p class="bank-warn">⚠️ ${esc(x)}</p>`).join('');
	const why = p.why ? `<p class="bank-why">${esc(p.why)}</p>` : '';
	const risk = p.needAck
		? `<div class="bank-risk"><b>先买后付的风险</b><ol>${BNPL_WARNING.map((x) => `<li>${esc(x)}</li>`).join('')}</ol><label class="bank-ack"><input type="checkbox" data-bank="ack" ${f.ack ? 'checked' : ''}/> 我看过上面的风险提示</label></div>`
		: '';
	const canGo = !!p.action && (!p.needAck || !!f.ack);
	const go = p.action ? `<button class="primary" data-bank="go" ${canGo ? '' : 'disabled'}>${esc(p.go)}</button>` : '';
	return `${list}${risk}${warn}${why}<div class="inline bank-actions">${go}<button data-bank="cancel">${p.action ? '取消' : '收起'}</button></div>`;
}

const FORM_TITLE: Record<BankOp, string> = { card: '申请信用卡', draw: '信用卡取现', loan: '申请个人贷款', repay: '还款', carloan: '用车贷买车', bnpl: '先买后付' };

/** 展开的面板 */
export function bankFormHtml(s: PlayerState, f: BankForm, esc: Esc, rent = 0): string {
	const title = f.op === 'repay' && f.kind ? `还${KIND_NAME[f.kind]}` : FORM_TITLE[f.op];
	const withAmount = f.op === 'draw' || f.op === 'loan' || f.op === 'repay';
	const chips = withAmount ? bankChips(s, f) : [];
	const amount = withAmount
		? `<label class="bank-amt"><span>金额（澳元）</span><input id="bank-amt" type="number" inputmode="numeric" min="1" step="1" value="${f.amount >= 1 ? Math.floor(f.amount) : ''}" aria-describedby="bank-pv" /></label>${chips.length ? `<div class="bank-chips">${chips.map((c) => `<button class="chip" data-bank="amt" data-bank-amt="${c.amount}" aria-pressed="${c.amount === Math.floor(f.amount)}">${esc(c.label)}</button>`).join('')}</div>` : ''}`
		: '';
	return `<div class="bank-form" role="group" aria-label="${esc(title)}"><b class="bank-form-title">${esc(title)}</b>${amount}<div id="bank-pv" aria-live="polite">${bankPreviewHtml(s, f, esc, rent)}</div></div>`;
}

/** 打开面板的按钮属性 */
const formAttrs = (f: BankForm | null | undefined, op: BankOp, extra: { kind?: DebtKind; id?: string } = {}) => {
	const open = !!f && f.op === op && f.kind === extra.kind && f.id === extra.id;
	return `data-bank="form" data-bank-op="${op}"${extra.kind ? ` data-bank-kind="${extra.kind}"` : ''} aria-expanded="${open}"`;
};
const isOpen = (f: BankForm | null | undefined, op: BankOp, kind?: DebtKind, id?: string) => !!f && f.op === op && f.kind === kind && f.id === id;

/** 信用分那一行：分数、档位、进度条，和「怎么涨分」 */
function scoreLine(s: PlayerState, esc: Esc): string {
	const day = dayOf(s.clock);
	const score = creditScore(s.bank, day);
	if (score === null) return `<p>信用分：<b>还没有记录</b><small style="display:block">第一次申请信用卡、贷款或先买后付后开始记录；在那之前银行按 ${BANK.base} 分审批。</small></p>`;
	const p = scoreParts(s.bank, day);
	const parts = [
		`记录 ${p.weeks} 周`,
		`按时还款 ${p.ok} 周`,
		p.enq ? `近半年申请 ${p.enq} 次` : '',
		p.late ? `两年内逾期 ${p.late} 次` : '',
		p.def ? `五年内违约 ${p.def} 次` : '',
		p.highUse ? '信用卡用了一半以上额度' : '',
	].filter(Boolean);
	const bands = [...BANK.bands].sort((a, b) => a.min - b.min);
	const next = bands.find((x) => x.min > score);
	const width = Math.round((score / BANK.scoreMax) * 100);
	const tips = [
		`有记录后每满一周 +${BANK.perWeek}（最多 +${BANK.weekCap}）`,
		`每周结算按时扣到还款 +${BANK.perOk}（最多算 ${BANK.okCap} 周）`,
		`每次申请 −${BANK.enqPenalty}，半年后消失`,
		`信用卡用掉一半以上额度 −${BANK.utilPenalty}，还下去就恢复`,
		`拖欠满 14 天记逾期 −${BANK.latePenalty}，保留两年`,
		`拖欠 60 天以上记违约 −${BANK.defPenalty}，保留五年，期间银行不批新信用`,
	];
	return `<div class="bank-score"><p>信用分 <b>${score}</b> · ${esc(scoreBand(score))}${next ? `<small> · 离「${esc(next.name)}」还差 ${next.min - score} 分</small>` : ''}</p>
		<div class="bank-meter" role="img" aria-label="信用分 ${score}，满分 ${BANK.scoreMax}"><i style="width:${width}%"></i></div>
		<small style="display:block">${esc(parts.join(' · '))}</small>
		<details class="bank-how"><summary>信用分怎么算</summary><ul>${tips.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details></div>`;
}

/** 下次周结算要自动扣的钱，现金不够时提前说 */
function dueLine(s: PlayerState): string {
	const b = s.bank;
	const weekly = bankWeekly(b);
	if (!weekly) return '';
	if (s.cash >= weekly) return `<p class="bank-due">下次周结算自动扣约 ${money(weekly)}，现金够。</p>`;
	return `<p class="bank-due bad">⚠️ 下次周结算要扣约 ${money(weekly)}，现金只有 ${money(s.cash)}，还差 ${money(weekly - s.cash)}。扣不到会记一次欠款，连续两次（满 14 天）记逾期。</p>`;
}

/** 「我 · 资产」页的银行卡片；form 是现在展开的面板（没有就传 null） */
/** art：没开户时卡片里的空状态插图（页面按清单拼好、已转义；没有图传空串） */
export function bankCardHtml(s: PlayerState, esc: Esc, form: BankForm | null = null, rent = 0, art = ''): string {
	const b = s.bank;
	const foot = '<p style="margin-top:8px"><small>游戏机制参照澳洲公开的规则简化，不是理财建议。</small></p>';
	if (!b.open) {
		return `<div class="card"><h3>🏦 银行</h3>${art}<p>还没有银行账户。开户免费，用护照在手机上验证身份，送一张借记卡。</p><p><small>有了账户才能申请信用卡、贷款（包括房贷、车贷）和先买后付。开户本身不查信用、不影响信用分。</small></p><div class="inline" style="margin-top:6px"><button class="primary" data-bank="open">开户</button></div>${foot}</div>`;
	}
	const day = dayOf(s.clock);
	const cap = bankCapacity(s);
	const rows: string[] = [];
	const panel = (op: BankOp, kind?: DebtKind) => (isOpen(form, op, kind) ? bankFormHtml(s, form!, esc, rent) : '');
	// 第二十六轮 U4：违约满 BANK.collectAfterWeeks 周起，每周结算从高息储蓄强制扣还；写清还有几天开始
	const collectNote = (at: number | undefined) => {
		if (at === undefined) return '';
		const left = at + BANK.collectAfterWeeks * 7 - day;
		return left > 0 ? `，${left} 天后起每周从高息储蓄强制扣还` : '，每周结算从高息储蓄强制扣还';
	};
	const warn = (x: { missed: number; def?: true; defAt?: number }) => (x.def ? ` · ⚠️ 违约，催收中${collectNote(x.defAt)}` : x.missed ? ` · ⚠️ 已欠款 ${x.missed} 次` : '');
	if (b.card) {
		const c = b.card;
		const top = maxDraw(s);
		const drawWhy = c.def || c.missed ? '有欠款没还上，暂停取现' : top < 1 ? '额度用完了' : '';
		rows.push(`<div class="row" style="margin-top:8px"><span class="body">💳 信用卡 · 额度 ${money(c.limit)}<small>欠款 ${money(c.bal)}${c.bal ? `，每周最低还 ${money(cardMinPay(c.bal))}` : ''}${warn(c)} · 还能取 ${money(top)}；取现手续费 ${BANK.cashFee * 100}%（至少 $${BANK.cashFeeMin}）、当天起计息</small></span></div>
			<div class="inline" style="margin-top:6px"><button ${formAttrs(form, 'draw')} ${drawWhy ? `disabled title="${esc(drawWhy)}"` : ''}>取现</button>${c.bal ? `<button ${formAttrs(form, 'repay', { kind: 'card' })}>还款</button>` : ''}</div>${panel('draw')}${panel('repay', 'card')}`);
	} else {
		const o = cardFor(s, day, cap);
		rows.push(`<div class="row" style="margin-top:8px"><span class="body">💳 信用卡<small>${esc('blocked' in o ? o.blocked : `可以批 ${money(o.limit)} 额度，点「申请」先看条件`)}</small></span><button ${formAttrs(form, 'card')} ${'blocked' in o ? 'disabled' : ''}>申请</button></div>${panel('card')}`);
	}
	for (const l of b.loans) {
		rows.push(`<div class="row" style="margin-top:8px"><span class="body">${l.kind === 'car' ? '🚗' : '💵'} ${KIND_NAME[l.kind]} · 欠 ${money(l.bal)}<small>每周还 ${money(l.pay)}${l.kind === 'car' ? (l.vehicle ? ' · 车是抵押物' : ' · 车已被收走') : ''}${warn(l)}</small></span><button ${formAttrs(form, 'repay', { kind: l.kind })}>还款</button></div>${panel('repay', l.kind)}`);
	}
	if (!b.loans.some((l) => l.kind === 'personal')) {
		const o = personalFor(s, day, cap, BANK.personal.min);
		const top = 'blocked' in o ? 0 : maxPersonal(s);
		rows.push(`<div class="row" style="margin-top:8px"><span class="body">💵 个人贷款（无抵押）<small>${esc('blocked' in o ? o.blocked : `最多能借 ${money(top)}，${BANK.personal.weeks} 周还清；每周还款能力 ${money(cap)}${shopWeekly(s) > 0 ? `，店铺收入按 ${Math.round(BANK.bizShade * 100)}% 算进了 ${money(shopWeekly(s))}` : ''}`)}</small></span><button ${formAttrs(form, 'loan')} ${'blocked' in o ? 'disabled' : ''}>申请</button></div>${panel('loan')}`);
	}
	for (const p of b.bnpl) {
		const name = FURNITURE.find((f) => f.id === p.item)?.name ?? '家具';
		rows.push(`<div class="row" style="margin-top:8px"><span class="body">🧾 先买后付 · ${esc(name)}<small>还剩 ${p.left} 期，每期 ${money(p.amt)}${p.owe ? `，另欠逾期费 $${p.owe}` : ''}${warn(p)}</small></span></div>`);
	}
	const debt = bankDebt(b);
	return `<div class="card"><h3>🏦 银行</h3>${scoreLine(s, esc)}<p>借记卡 ✅ · 欠银行合计 ${money(debt)}${debt ? ` · 每周约还 ${money(bankWeekly(b))}` : ''}</p>${dueLine(s)}${rows.join('')}
		<p style="margin-top:8px"><small>每周结算自动扣款，现金不够就算欠款：拖欠满 14 天记逾期；拖欠 60 天以上、$${BANK.defaultMin} 以上记违约（转催收）；车贷连续欠款 ${BANK.repossessMissed} 周会收车；违约满 ${BANK.collectAfterWeeks} 周起，每周结算从高息储蓄里强制扣还（每笔最多 ${BANK.collectDues} 期的量），直到还清。</small></p>${foot}</div>`;
}

/** 房产卡片上「贷款买」的审批说明；能批返回说明文字，批不了返回原因（都是纯文本，调用方 esc） */
export function homeLoanNote(s: PlayerState, id: string): { ok: boolean; text: string; loan?: number } {
	if (!s.bank.open) return { ok: false, text: '按揭要先在「我 · 资产」开银行账户。' };
	const o = homeLoanOffer(s, id);
	if ('blocked' in o) return { ok: false, text: `房贷不批：${o.blocked}` };
	return { ok: true, loan: o.loan, text: `房贷可批 $${o.loan.toLocaleString('en-US')}${o.lmi ? `（含首付不足 20% 的贷款保险 $${o.lmi}）` : ''}；按利率上浮 3 个百分点测算每周 $${o.test}。` };
}

/** 车行每辆车的「车贷」按钮（没开户不显示；批不了禁用并说原因）。点了展开 bankDealPanel */
export function carLoanButton(s: PlayerState, id: string, net: number, esc: Esc, form: BankForm | null = null): string {
	if (!s.bank.open || net <= 0) return '';
	const o = carFor(s, dayOf(s.clock), bankCapacity(s), net);
	const why = 'blocked' in o ? o.blocked : s.cash < o.down ? `首付需要 $${o.down}` : '';
	const open = isOpen(form, 'carloan', undefined, id);
	return `<button data-bank="form" data-bank-op="carloan" data-bank-id="${esc(id)}" data-bank-net="${Math.floor(net)}" aria-expanded="${open}" ${why ? `disabled title="${esc(why)}"` : ''}>${'blocked' in o ? '车贷' : `车贷 · 首付 $${o.down}，每周 $${o.pay}`}</button>${why ? `<small class="btn-why">${esc(why)}</small>` : ''}`;
}

/** 家具的「先买后付」按钮 */
export function bnplButton(s: PlayerState, id: string, net: number, esc: Esc, form: BankForm | null = null): string {
	if (!s.bank.open) return '';
	const { first, amt } = bnplSplit(net);
	if (amt <= 0) return '';
	const why = bnplBlocked(s.bank, dayOf(s.clock)) ?? (s.cash < first ? `第一期需要 $${first}` : '');
	const open = isOpen(form, 'bnpl', undefined, id);
	return `<button data-bank="form" data-bank-op="bnpl" data-bank-id="${esc(id)}" data-bank-net="${Math.floor(net)}" aria-expanded="${open}" ${why ? `disabled title="${esc(why)}"` : ''}>分 ${BANK.bnplParts} 期</button>${why ? `<small class="btn-why">${esc(why)}</small>` : ''}`;
}

/** 车行、家具那一行下面展开的面板（不是这一行的就返回空） */
export function bankDealPanel(s: PlayerState, form: BankForm | null, op: 'carloan' | 'bnpl', id: string, esc: Esc, rent = 0): string {
	return isOpen(form, op, undefined, id) ? bankFormHtml(s, form!, esc, rent) : '';
}

/** 先买后付的风险提示全文（面板和文档共用） */
export const bnplConfirmText = (name: string, first: number, amt: number) =>
	`先买后付「${name}」：今天付 $${first}，之后每周 $${amt}，共 ${BANK.bnplParts - 1} 期。\n\n风险提示：\n${BNPL_WARNING.map((w, i) => `${i + 1}. ${w}`).join('\n')}`;
