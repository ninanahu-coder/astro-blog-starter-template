// 银行界面的展开面板（ui/bank.ts）：默认金额、快捷金额、测算和服务端结算对得上；批不了说原因和下一步；插值走 esc。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, parseAction } from '../../src/game/core/actions.ts';
import { bankCapacity } from '../../src/game/core/bank.ts';
import { createCharacter } from '../../src/game/core/character.ts';
import { cardMinPay, carOffer, cashFee, emptyBank, personalOffer, settleBank } from '../../src/game/core/credit.ts';
import type { PlayerState } from '../../src/game/core/types.ts';
import { BANK, BNPL_WARNING } from '../../src/game/data/credit.ts';
import { WA } from '../../src/game/data/wa.ts';
import { bankCardHtml, bankChips, bankDealPanel, bankFormHtml, bankPreview, bankPreviewHtml, carLoanButton, maxDraw, maxPersonal, openBankForm, payoff } from '../../src/game/ui/bank.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const JOB = (level = 2) => ({ career: 'barista', loc: 'perth', level, shifts: 0, good: 0, lastDay: -1 });
const make = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'bank-ui', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 5 }),
	...over,
});
const worker = (over: Partial<PlayerState> = {}) => {
	const s = make({ cash: 5000, clock: at(10), job: JOB(), ...over });
	s.bank.open = true;
	return s;
};
/** 有一年多良好记录的人（个人贷款要 600 分以上） */
const seasoned = (over: Partial<PlayerState> = {}) => {
	const s = worker({ clock: at(10, 400), ...over });
	s.bank.hist = { since: 0, ok: 40, late: [], def: [], enq: [] };
	return s;
};
const esc = (v: unknown) => String(v).replace(/[&<>"']/g, '_');
const day = (s: PlayerState) => Math.floor(s.clock / 1440);

test('payoff 和周结算同一个算法：等额本息按期数还清', () => {
	const w = seasoned();
	const o = personalOffer(w.bank, day(w), bankCapacity(w), 1000);
	assert.ok('pay' in o);
	if ('pay' in o) {
		const p = payoff(1000, o.rate, o.pay);
		// 拿真的周结算一周一周扣，和测算的周数、利息逐分对上
		const b = emptyBank();
		b.open = true;
		b.loans.push({ kind: 'personal', bal: 1000, pay: o.pay, rate: o.rate, missed: 0 });
		let cash = 1e6;
		let weeks = 0;
		while (b.loans.length && weeks < 200) { cash = settleBank(b, cash, { day: weeks * 7, log: () => {}, repossess: () => 0, before: [], after: [], propName: () => '' } as Parameters<typeof settleBank>[2]); weeks++; }
		assert.equal(p.weeks, weeks);
		assert.equal(1000 + p.interest, 1e6 - cash, '利息合计和实际多付的一样');
		assert.ok(p.weeks <= BANK.personal.weeks);
	}
	assert.deepEqual(payoff(0, 0.01, 10), { weeks: 0, interest: 0 });
	assert.equal(payoff(1000, 0.1, 50).weeks, Infinity, '还款盖不住利息时不死循环');
});

test('取现：最多能取的刚好不超额度；测算的手续费、欠款和服务端结算一致', () => {
	const s = worker();
	s.bank.card = { limit: 500, bal: 120, missed: 0 };
	const top = maxDraw(s);
	assert.ok(top + cashFee(top) <= 380 && top + 1 + cashFee(top + 1) > 380, `最多 ${top}`);
	// 各种可用额度下都是刚好最多：再多取 $1 就超
	for (let avail = 0; avail <= 3000; avail++) {
		const t = worker();
		t.bank.card = { limit: 3000, bal: 3000 - avail, missed: 0 };
		const m = maxDraw(t);
		assert.ok(m === 0 || m + cashFee(m) <= avail, `可用 ${avail} 取 ${m}`);
		assert.ok(m + 1 + cashFee(m + 1) > avail, `可用 ${avail} 还能多取：${m}`);
	}
	const f = openBankForm(s, 'draw');
	assert.equal(f.amount, 100);
	assert.ok(bankChips(s, f).some((c) => c.amount === top), '有「最多」快捷金额');
	const p = bankPreview(s, f);
	assert.ok(p.action && !p.why);
	assert.deepEqual(parseAction(p.action), p.action, '确认发的动作能过服务端校验');
	const r = applyAction(s, WA, p.action!);
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.bank.card!.bal, 120 + 100 + cashFee(100));
	assert.ok(p.lines.some((x) => x.includes(`$${120 + 100 + cashFee(100)}`)));
	const over = bankPreview(s, { ...f, amount: top + 1 });
	assert.ok(over.why?.includes(`最多能取 $${top}`) && !over.action, '超额不出确认按钮，说最多能取多少');
	assert.ok(bankPreview(s, { ...f, amount: 0 }).why, '空金额要提示');
	const util = bankPreview(s, { ...f, amount: 200 });
	assert.ok(util.warn.some((w) => w.includes(`−${BANK.utilPenalty}`)), '超过一半额度提前说信用分会降');
	s.bank.card.missed = 1;
	assert.match(bankPreview(s, f).why ?? '', /先在上面「还款」/);
});

test('个人贷款：最多能借的刚好能批；测算的每周还款和批下来的一致；批不了给出能借的上限', () => {
	const s = seasoned();
	const top = maxPersonal(s);
	assert.ok(top >= BANK.personal.min, `最多 ${top}`);
	assert.ok(!('blocked' in personalOffer(s.bank, day(s), bankCapacity(s), top)));
	if (top < BANK.personal.max) assert.ok('blocked' in personalOffer(s.bank, day(s), bankCapacity(s), top + 50));
	const f = openBankForm(s, 'loan');
	const p = bankPreview(s, f);
	assert.ok(p.action, p.why);
	assert.ok(p.warn.some((w) => w.includes('查询')), '提前说申请会记查询');
	const r = applyAction(s, WA, p.action!);
	assert.ok(r.ok, r.msg);
	const loan = r.state.bank.loans.find((l) => l.kind === 'personal')!;
	assert.ok(p.lines.some((x) => x.includes(`每周还 $${loan.pay}`)), '测算的每周还款就是批下来的');
	// 还款能力卡在中间的人：最多能借的那个数能批，多 $50 就不批
	const mids = [480, 500, 520, 540, 560].map((pay) => { const x = seasoned({ job: JOB(0) }); x.bank.loans.push({ kind: 'car', bal: 20000, pay, rate: 0.0013, missed: 0, vehicle: 'car' }); return x; }).filter((x) => { const m = maxPersonal(x); return m > BANK.personal.min && m < BANK.personal.max; });
	assert.ok(mids.length, '找得到还款能力卡在中间的例子');
	for (const x of mids) {
		const m = maxPersonal(x);
		assert.ok(!('blocked' in personalOffer(x.bank, day(x), bankCapacity(x), m)), `能批 ${m}`);
		assert.ok('blocked' in personalOffer(x.bank, day(x), bankCapacity(x), m + 50), `多 50 不批 ${m}`);
	}
	const poor = seasoned({ job: JOB(0), cash: 100 });
	const ptop = maxPersonal(poor);
	if (ptop && ptop < BANK.personal.max) {
		const big = bankPreview(poor, { op: 'loan', amount: BANK.personal.max });
		assert.ok(big.why?.includes(`最多能借 $${ptop.toLocaleString('en-US')}`), big.why);
	}
	assert.equal(maxPersonal(worker()), 0, '新人信用分不到 600 借不到');
	const none = seasoned({ job: null });
	assert.equal(maxPersonal(none), 0);
	assert.ok(bankPreview(none, { op: 'loan', amount: 500 }).why);
});

test('还款：默认现金够就还清；快捷金额不超过现金；提前还贷说清少付多少利息、补上几期拖欠', () => {
	const s = worker({ cash: 400 });
	s.bank.loans.push({ kind: 'personal', bal: 1000, pay: 25, rate: 0.0023, missed: 2 });
	const f = openBankForm(s, 'repay', { kind: 'personal' });
	assert.ok(f.amount > 0 && f.amount <= 400, '现金不够还清时默认不超过现金');
	for (const c of bankChips(s, f)) assert.ok(c.amount <= 400 && c.amount >= 1, c.label);
	const p = bankPreview(s, { ...f, amount: 300 });
	assert.ok(p.lines.some((x) => x.includes('少付利息')), p.lines.join('|'));
	assert.ok(p.lines.some((x) => x.includes('拖欠的 2 期全部补上')), p.lines.join('|'));
	const r = applyAction(s, WA, p.action!);
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.bank.loans[0].bal, 700);
	assert.equal(r.state.bank.loans[0].missed, 0);
	const capped = bankPreview(s, { ...f, amount: 5000 });
	assert.equal((capped.action as { amount: number }).amount, 400, '按现金封顶');
	assert.ok(capped.lines[0].includes('现金只有'));
	const rich = worker({ cash: 5000 });
	rich.bank.card = { limit: 500, bal: 200, missed: 0 };
	const rf = openBankForm(rich, 'repay', { kind: 'card' });
	assert.equal(rf.amount, 200, '现金够就默认还清');
	assert.match(bankPreview(rich, rf).go, /还清/);
	assert.ok(bankChips(rich, rf).some((c) => c.amount === cardMinPay(200)), '有「这一期」');
	assert.ok(bankPreview(worker(), { op: 'repay', kind: 'car', amount: 10 }).why, '没有车贷时说已还清');
});

test('车贷、先买后付面板：测算和审批同一套规则；先买后付不勾风险提示不能确认', () => {
	const s = worker({ cash: 3000 });
	const o = carOffer(s.bank, day(s), bankCapacity(s), 4000);
	assert.ok('down' in o);
	const cf = openBankForm(s, 'carloan', { id: 'car', net: 4000 });
	const cp = bankPreview(s, cf);
	if ('down' in o) assert.match(cp.go, new RegExp(`\\$${o.down}`));
	assert.deepEqual(parseAction(cp.action), cp.action);
	assert.ok(cp.lines.some((x) => x.includes('抵押物')));
	assert.ok(bankPreview(worker({ cash: 10 }), cf).why?.includes('现金还差'), '首付不够说差多少');
	const bf = openBankForm(s, 'bnpl', { id: 'mattress', net: 400 });
	const bp = bankPreview(s, bf);
	assert.ok(bp.needAck && bp.action);
	assert.deepEqual(parseAction(bp.action), bp.action);
	const shut = bankPreviewHtml(s, bf, esc);
	for (const w of BNPL_WARNING) assert.ok(shut.includes(esc(w)), '风险提示全文都在面板里');
	assert.match(shut, /data-bank="go" disabled/, '没勾不能确认');
	assert.doesNotMatch(bankPreviewHtml(s, { ...bf, ack: true }, esc), /data-bank="go" disabled/);
	assert.equal(bankDealPanel(s, bf, 'bnpl', 'other', esc), '', '只在那一行下面展开');
	assert.match(bankDealPanel(s, bf, 'bnpl', 'mattress', esc), /bank-form/);
	assert.match(carLoanButton(s, 'car', 4000, esc, cf), /aria-expanded="true"/);
});

test('银行卡片：面板在对应那一行下展开；现金不够下周扣款提前提醒；信用分有进度条和下一档；插值走 esc', () => {
	const s = worker({ cash: 5 });
	s.bank.hist = { since: 0, ok: 3, late: [], def: [], enq: [0] };
	s.bank.card = { limit: 500, bal: 300, missed: 0 };
	s.bank.loans.push({ kind: 'personal', bal: 900, pay: 30, rate: 0.0023, missed: 0 });
	const plain = bankCardHtml(s, esc);
	assert.doesNotMatch(plain, /bank-form/, '没点按钮不展开');
	assert.match(plain, /bank-meter/);
	assert.match(plain, /离「/);
	assert.match(plain, /还差 \$/, '现金不够下周扣款');
	const open = bankCardHtml(s, esc, openBankForm(s, 'repay', { kind: 'personal' }));
	const i = open.indexOf('bank-form');
	assert.ok(i > open.indexOf('个人贷款 · 欠') && i > 0, '面板在个人贷款那一行后面');
	assert.match(open, /data-bank-op="repay" data-bank-kind="personal" aria-expanded="true"/);
	assert.ok(!/<[^>]*<[^>]*>/.test(open.replace(/<[^<>]*>/g, '')), '没有残缺标签');
	const html = bankFormHtml(s, { op: 'draw', amount: 50 }, esc);
	assert.match(html, /id="bank-amt"[^>]*value="50"/);
	assert.match(html, /aria-live="polite"/);
	const fresh = worker();
	assert.match(bankCardHtml(fresh, esc), /还没有记录/);
	assert.match(bankCardHtml(make(), esc), /data-bank="open"/);
});
