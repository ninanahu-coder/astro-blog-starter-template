// 税务系统（docs/earth-game/tax.md）：税额计算、预扣、记账、财年结转、报税、存档清洗、动作协议、界面卡片。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, parseAction } from '../../src/game/core/actions.ts';
import { createCharacter, ORIGINS, sanitizeState } from '../../src/game/core/character.ts';
import { applyAbn, applyTfn, lodgeReturn } from '../../src/game/core/tax-actions.ts';
import { assess, cleanTax, emptyBook, latePenalty, lodgeWindow, returnPreview, taxStatus, taxTick, withholding } from '../../src/game/core/tax.ts';
import { dayOf, YEAR_DAYS } from '../../src/game/core/time.ts';
import { ACTIVITY_INCOME, NO_TFN_RATE, ORIGIN_TAX, TAX_BANDS, TAX_GAME } from '../../src/game/data/tax.ts';
import { ACTIVITIES } from '../../src/game/data/activities.ts';
import { getProperty } from '../../src/game/core/engine.ts';
import { lodgeConfirmText, nextInstalment, taxCard, taxNudge } from '../../src/game/ui/tax.ts';
import { WA } from '../../src/game/data/wa.ts';
import type { PlayerState, TaxBook } from '../../src/game/core/types.ts';
import { coverOf } from '../../src/game/core/health.ts';
import { rentOn } from '../../src/game/core/world.ts';
import { hasAbn, taxStatusOf } from '../../src/game/core/tax.ts';
import { recordBiz as bizBook } from '../../src/game/core/business.ts';
import { actionCats } from '../../src/game/core/tally.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const make = (origin = 'student', over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'tax-player', name: '税', avatar: '🧑', origin, region: 'wa', spawn: WA.spawn, seed: 7 }),
	...over,
});
const withTfn = (s: PlayerState, tax: Partial<PlayerState['tax']> = {}): PlayerState => ({ ...s, tax: { ...s.tax, tfn: 0, ...tax } });
const book = (b: Partial<TaxBook>): TaxBook => ({ ...emptyBook(), ...b });
const sc = TAX_GAME.scale;
/** 游戏里按 scale 缩小的现实金额：所有门槛都乘 scale、税率不变，所以税额也正好缩小 scale 倍 */
const real = (realIncome: number, origin: string) => assess(book({ wages: realIncome * sc }), taxStatus(origin)).tax;
const near = (actual: number, expected: number, msg: string) => assert.ok(Math.abs(actual - expected) <= 1, `${msg}：得到 ${actual}，应为 ${expected}`);

test('数据：税档从低到高、税率不降；每个出身都有税务身份；活动收入性质引用的活动都存在', () => {
	for (const [k, bands] of Object.entries(TAX_BANDS)) {
		assert.equal(bands.at(-1)!.upTo, null, `${k} 最后一档不封顶`);
		for (let i = 1; i < bands.length; i++) {
			assert.ok(bands[i].rate >= bands[i - 1].rate, `${k} 税率不降`);
			if (bands[i].upTo !== null) assert.ok(bands[i].upTo! > bands[i - 1].upTo!, `${k} 门槛递增`);
		}
	}
	for (const o of ORIGINS) assert.ok(ORIGIN_TAX[o.id], `${o.id} 有税务身份`);
	for (const id of Object.keys(ACTIVITY_INCOME)) assert.ok(ACTIVITIES.some((a) => a.id === id), `${id} 活动存在`);
	assert.ok(sc > 0 && sc < 1);
});

test('税额：按 ATO 2026–27 税率（现实金额 × scale）', () => {
	// 居民 $60,000：(45,000−18,200)×15% + 15,000×30% = 8,520；LITO 325 − 15,000×1.5% = 100；Medicare 2% = 1,200
	near(real(60000, 'fifo'), Math.round(9620 * sc), '居民 $60k');
	near(real(60000, 'student'), Math.round(8420 * sc), '留学生（居民、免 Medicare）$60k');
	// 打工度假 $60,000：45,000×15% + 15,000×30% = 11,250，没有 LITO、不交 Medicare
	near(real(60000, 'backpacker'), Math.round(11250 * sc), '打工度假 $60k');
	assert.equal(real(18000, 'fifo'), 0, '居民免税额以内不交税');
	assert.ok(real(18000, 'backpacker') > 0, '打工度假第一块钱起就交税');
	// 居民 $30,000：1,770 − LITO 700；Medicare 在低收入减免区间：(30,000 − 28,011)×10% = 198.9
	near(real(30000, 'fifo'), Math.round((1770 - 700 + 198.9) * sc), '居民 $30k 的 Medicare 减免');
	// 居民 $40,000：LITO 700 − 2,500×5% = 575
	near(real(40000, 'student'), Math.round((3270 - 575) * sc), '居民 $40k 的 LITO 第一段递减');
	// LITO 只抵到 0，不倒退钱
	assert.equal(assess(book({ wages: 19000 * sc }), taxStatus('student')).tax, 0);
	// 出租亏损抵工资（负扣税），应税收入不低于 0
	const a = assess(book({ wages: 50000 * sc, rent: 1000, rentCost: 3000 }), taxStatus('fifo'));
	assert.equal(a.taxable, Math.round(50000 * sc) - 2000);
	assert.equal(assess(book({ rent: 100, rentCost: 900 }), taxStatus('fifo')).taxable, 0);
});

test('预扣：没 TFN 按最高税率，在等号码和已有 TFN 按正常税率，按一笔 × 一年工作日折年', () => {
	const s = make('student');
	assert.equal(s.tax.tfn, -1, '新角色没有 TFN');
	assert.equal(withholding(s, 100), Math.round(100 * NO_TFN_RATE.resident));
	assert.equal(withholding(make('backpacker'), 100), Math.round(100 * NO_TFN_RATE.whm));
	const waiting = { ...s, tax: { ...s.tax, tfn: 99 } };
	const ok = withTfn(s);
	const d = TAX_GAME.payDaysPerYear;
	const expect = Math.round(assess(book({ wages: 300 * d }), taxStatus('student')).tax / d);
	assert.equal(withholding(ok, 300), expect);
	assert.equal(withholding(waiting, 300), expect, '等号码期间雇主有宽限，按正常税率');
	assert.equal(withholding(ok, 0), 0);
	assert.ok(withholding(ok, 300) < withholding(s, 300), '有 TFN 比没有扣得少');
	for (const g of [1, 50, 120, 620, 5000]) assert.ok(withholding(ok, g) <= g && withholding(ok, g) >= 0, `预扣不超过工资：${g}`);
});

test('上班：到手 = 工资 − 预扣，税前工资和预扣记进本财年账目；入参不变', () => {
	const hired = applyAction(withTfn(make('fifo', { clock: at(5), loc: 'kalgoorlie', skills: { ...make('fifo').skills, strength: 40 } })), WA, { t: 'job', op: 'apply', career: 'miner' }).state;
	const s = { ...hired, needs: { hunger: 95, energy: 95, hygiene: 90, fun: 80, social: 80 } };
	const before = structuredClone(s);
	const r = applyAction(s, WA, { t: 'job', op: 'work' });
	assert.ok(r.ok, r.msg);
	assert.deepEqual(s, before, '不修改入参');
	const b = r.state.tax.book;
	assert.ok(b.wages >= 300 && b.withheld > 0, `记账 ${JSON.stringify(b)}`);
	assert.equal(b.withheld, withholding(s, b.wages));
	assert.equal(r.state.cash, s.cash + b.wages - b.withheld);
	assert.match(r.msg, /预扣税/);
});

test('零工与街头表演：临时工预扣；街头表演没 ABN 是爱好不计税，有 ABN 多挣且记生意收入；捡瓶子不是收入', () => {
	// 打工度假从第一块钱起按 15% 预扣（第十轮税档 ×0.46 后，居民单班咖啡店折年低于免税额 + LITO，预扣为 0）
	const base = withTfn(make('backpacker', { clock: at(10), needs: { hunger: 95, energy: 95, hygiene: 90, fun: 80, social: 80 } }));
	const cafe = applyAction(base, WA, { t: 'activity', id: 'work-cafe' });
	assert.ok(cafe.ok, cafe.msg);
	const gross = ACTIVITIES.find((a) => a.id === 'work-cafe')!.fx.cash!;
	assert.equal(cafe.state.tax.book.wages, gross);
	assert.ok(cafe.state.tax.book.withheld > 0, '临时工也预扣');
	const res = withTfn(make('student', { clock: at(10), needs: { hunger: 95, energy: 95, hygiene: 90, fun: 80, social: 80 } }));
	const resCafe = applyAction(res, WA, { t: 'activity', id: 'work-cafe' });
	assert.ok(resCafe.ok, resCafe.msg);
	assert.equal(resCafe.state.tax.book.withheld, 0, '居民单班低收入折年在免税额内，不预扣');
	assert.equal(resCafe.state.tax.book.withheld, withholding(res, gross));
	assert.equal(cafe.state.tax.book.withheld, withholding(base, gross));
	assert.equal(cafe.state.cash, base.cash + gross - cafe.state.tax.book.withheld);

	const busk = ACTIVITIES.find((a) => a.id === 'busk')!.fx.cash!;
	const hobby = applyAction(base, WA, { t: 'activity', id: 'busk' });
	assert.ok(hobby.ok, hobby.msg);
	assert.equal(hobby.state.cash, base.cash + busk, '爱好收入原样到手');
	assert.deepEqual(hobby.state.tax.book, emptyBook(), '爱好收入不记账');
	const biz = applyAction({ ...base, tax: { ...base.tax, abn: true } }, WA, { t: 'activity', id: 'busk' });
	assert.equal(biz.state.tax.book.biz, Math.round(busk * (1 + TAX_GAME.abnBonus)));
	assert.equal(biz.state.cash, base.cash + biz.state.tax.book.biz, '个体户收入不预扣');

	const bottles = applyAction(base, WA, { t: 'activity', id: 'recycle' });
	assert.ok(bottles.ok, bottles.msg);
	assert.deepEqual(bottles.state.tax.book, emptyBook());
});

test('出租：租金和可抵扣费用（物业费、利息、维修）在周结算时记账；自住不记', () => {
	const def = getProperty('perth-apartment')!;
	const s = withTfn(make('fifo', { clock: at(23, 6), cash: 50000, nextWeek: 7, properties: [{ id: def.id, loan: 50000, rented: true, missed: 0 }] }));
	const r = applyAction(s, WA, { t: 'activity', id: 'rest' });
	assert.ok(r.ok, r.msg);
	const b = r.state.tax.book;
	let paid = 0;
	for (let seed = 1; seed <= 8; seed++) {
		const x = applyAction({ ...s, seed }, WA, { t: 'activity', id: 'rest' }).state;
		const vacant = x.journal.some((j) => j.text.includes('空置'));
		assert.equal(x.tax.book.rent, vacant ? 0 : rentOn(def.rentIncome, 6), '租金收入按实收（租金指数，合并 main 后；空置那周没有）');
		if (!vacant) paid++;
	}
	assert.ok(paid > 0, '几个种子里总有收到租金的');
	assert.ok(b.rentCost >= def.weekly + 50, `物业费 + 利息：${b.rentCost}`);
	const own = applyAction({ ...s, properties: [{ id: def.id, loan: 50000, rented: false, missed: 0 }] }, WA, { t: 'activity', id: 'rest' });
	assert.deepEqual({ ...own.state.tax.book, wk: undefined, mx: undefined }, { ...emptyBook(), wk: undefined, mx: undefined }, '自住的费用不能抵税（周结算记的 Medicare 保障周数不算账目）');
});

test('财年结转：跨进新一年时账目转成待申报，没有收入的年份不用报', () => {
	const end = YEAR_DAYS - 1;
	const s = withTfn(make('fifo', { clock: at(23, end), nextWeek: YEAR_DAYS }), { book: book({ wages: 5000, withheld: 700 }) });
	const r = applyAction(s, WA, { t: 'activity', id: 'rest' });
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.tax.fy, 2);
	assert.deepEqual(r.state.tax.ret, { fy: 1, ...book({ wages: 5000, withheld: 700 }) });
	assert.deepEqual(r.state.tax.book, emptyBook());
	assert.ok(r.state.journal.some((j) => j.text.includes('报税期开始')));
	const quiet = applyAction(withTfn(make('fifo', { clock: at(23, end), nextWeek: YEAR_DAYS })), WA, { t: 'activity', id: 'rest' });
	assert.equal(quiet.state.tax.ret, null);
	assert.equal(quiet.state.tax.fy, 2);
});

test('报税：退税入账、补税扣钱，付不起的进分期；要有 TFN；不修改入参', () => {
	const day = YEAR_DAYS + 3;
	const refund = withTfn(make('fifo', { clock: at(10, day), cash: 100 }), { fy: 2, ret: { fy: 1, ...book({ wages: 3000, withheld: 900 }) } });
	const p = returnPreview(refund)!;
	assert.ok(p.due < 0 && !p.late && p.daysLeft === TAX_GAME.lodgeDays - 3);
	const before = structuredClone(refund);
	const r1 = lodgeReturn(refund);
	assert.ok(r1.ok, r1.msg);
	assert.deepEqual(refund, before);
	assert.equal(r1.state.cash, 100 - p.due);
	assert.equal(r1.state.tax.ret, null);
	assert.deepEqual(r1.state.tax.last, { fy: 1, due: p.due, penalty: 0 });
	assert.equal(lodgeReturn(r1.state).ok, false, '报过了不能再报');

	const owe = { ...refund, tax: { ...refund.tax, ret: { fy: 1, ...book({ wages: 18000, withheld: 0 }) } } };
	const due = returnPreview(owe)!.due;
	const r2 = lodgeReturn({ ...owe, cash: 100 });
	assert.equal(r2.state.cash, 0);
	assert.equal(r2.state.tax.debt, due - 100, '付不起的进分期');
	const r3 = lodgeReturn({ ...owe, cash: 1e6 });
	assert.equal(r3.state.cash, 1e6 - due);
	assert.equal(r3.state.tax.debt, 0);

	const noTfn = lodgeReturn({ ...refund, tax: { ...refund.tax, tfn: -1 } });
	assert.equal(noTfn.ok, false);
	assert.match(noTfn.msg, /先有 TFN/);
	assert.equal(lodgeReturn(withTfn(make())).ok, false, '没有待申报的税表');
	assert.equal(lodgeReturn({ ...refund, pending: { eventId: 'x' } }).ok, false);
});

test('逾期：报税期过后要补税的按逾期天数罚款（有上限），退税的不罚', () => {
	const { end } = lodgeWindow(1);
	assert.equal(latePenalty(1, end - 1, 500), 0);
	assert.equal(latePenalty(1, end, 500), TAX_GAME.lateUnit);
	assert.equal(latePenalty(1, end + TAX_GAME.lateEveryDays, 500), 2 * TAX_GAME.lateUnit);
	assert.equal(latePenalty(1, end + 1000, 500), TAX_GAME.lateMaxUnits * TAX_GAME.lateUnit);
	assert.equal(latePenalty(1, end + 50, -500), 0, '退税的不罚');
	assert.equal(latePenalty(1, end + 50, 0), 0);
	const s = withTfn(make('fifo', { clock: at(10, end + 1), cash: 1e6 }), { fy: 2, ret: { fy: 1, ...book({ wages: 18000 }) } });
	const p = returnPreview(s)!;
	assert.ok(p.late && p.penalty === TAX_GAME.lateUnit);
	assert.equal(lodgeReturn(s).state.cash, 1e6 - p.due - p.penalty);
});

test('一直不报：下一个财年结转时 ATO 默认评税；没有 TFN 多扣的退不回', () => {
	const day = 2 * YEAR_DAYS;
	const mk = (tfn: number, ret: TaxBook) => ({ ...make('fifo', { clock: at(10, day), cash: 1000 }), tax: { ...make('fifo').tax, tfn, fy: 2, ret: { fy: 1, ...ret } } });
	const keep = mk(-1, book({ wages: 1000, withheld: 470 }));
	const t = structuredClone(keep);
	const msgs = taxTick(t);
	assert.ok(msgs.some((m) => m.includes('默认评税') && m.includes('退不回')), msgs.join(' / '));
	assert.equal(t.cash, 1000);
	assert.equal(t.tax.ret, null);
	assert.equal(t.tax.fy, 3);
	const paid = structuredClone(mk(0, book({ wages: 1000, withheld: 470 })));
	taxTick(paid);
	assert.ok(paid.cash > 1000, '有 TFN 的照样退');
	const owe = structuredClone(mk(0, book({ wages: 18000 })));
	const due = returnPreview(owe)!;
	taxTick(owe);
	assert.ok(owe.cash <= 1000 - Math.min(1000, due.due), '默认评税补税加罚款');
	assert.ok(owe.tax.last!.penalty > 0);
});

test('欠税每周分期扣，不超过现金', () => {
	const s = structuredClone(withTfn(make('fifo', { clock: at(10, 3), cash: 50 }), { debt: 1000 }));
	taxTick(s);
	assert.equal(s.cash, 0);
	assert.equal(s.tax.debt, 950);
	const rich = structuredClone(withTfn(make('fifo', { clock: at(10, 3), cash: 1e5 }), { debt: 1000 }));
	taxTick(rich);
	assert.equal(rich.tax.debt, 1000 - Math.max(TAX_GAME.planMin, Math.ceil(1000 * TAX_GAME.planShare)));
	const tiny = structuredClone(withTfn(make('fifo', { clock: at(10, 3), cash: 1e5 }), { debt: 5 }));
	taxTick(tiny);
	assert.equal(tiny.tax.debt, 0, '最后一笔不多扣');
	assert.equal(tiny.cash, 1e5 - 5);
});

test('TFN 和 ABN：申请一次、等几天到；ABN 要先有 TFN', () => {
	const s = make('backpacker', { clock: at(9, 2) });
	assert.match(applyAbn(s).msg, /先有 TFN/);
	const r = applyTfn(s);
	assert.ok(r.ok);
	assert.equal(r.state.tax.tfn, 2 + TAX_GAME.tfnWaitDays);
	assert.equal(r.state.clock, s.clock, '网上申请不花时间');
	assert.equal(applyTfn(r.state).ok, false, '不能重复申请');
	assert.match(applyAbn(r.state).msg, /先有 TFN/, '号码还没到');
	const later = { ...r.state, clock: at(9, 2 + TAX_GAME.tfnWaitDays) };
	const abn = applyAbn(later);
	assert.ok(abn.ok, abn.msg);
	assert.equal(abn.state.tax.abn, true);
	assert.equal(applyAbn(abn.state).ok, false);
});

test('动作协议：只认三种税务操作', () => {
	for (const op of ['tfn', 'abn', 'lodge']) assert.deepEqual(parseAction({ t: 'tax', op }), { t: 'tax', op });
	for (const bad of [{ t: 'tax' }, { t: 'tax', op: 'refund' }, { t: 'tax', op: 1 }, { t: 'tax', op: '__proto__' }]) assert.equal(parseAction(bad), null);
	const r = applyAction(make(), WA, { t: 'tax', op: 'tfn' });
	assert.ok(r.ok && r.state.tax.tfn > 0);
});

test('存档清洗：旧存档缺字段视为已有 TFN；坏值钳住；幂等', () => {
	const s = make('fifo', { clock: at(9, YEAR_DAYS + 5) });
	const old = structuredClone(s) as any;
	delete old.tax;
	const c = sanitizeState(old)!;
	assert.equal(c.tax.tfn, 0, '老玩家不突然按 47% 扣');
	assert.equal(c.tax.fy, 2);
	assert.deepEqual(c.tax.book, emptyBook());
	for (const junk of [null, 1, 'x', [], { tfn: 'a', fy: 1e9, book: [], ret: 5, debt: -9, last: [] }, { tfn: 1e12, abn: 'yes', debt: NaN, book: { wages: -5, withheld: Infinity } }]) {
		const t = cleanTax(junk, s.clock);
		assert.ok(t.fy >= 1 && t.fy <= 2, JSON.stringify(t));
		assert.ok(t.debt >= 0 && t.tfn <= YEAR_DAYS + 5 + TAX_GAME.tfnWaitDays && t.book.wages >= 0 && t.book.withheld >= 0);
		assert.ok(t.abn === false);
		assert.deepEqual(cleanTax(t, s.clock), t, '幂等');
	}
	const ret = cleanTax({ fy: 2, ret: { fy: 2, wages: 10 } }, s.clock);
	assert.equal(ret.ret, null, '待申报的必须是更早的财年');
	const ok = cleanTax({ tfn: 3, abn: true, fy: 2, book: { wages: 10 }, ret: { fy: 1, wages: 5, withheld: 1 }, debt: 7, last: { fy: 1, due: -3, penalty: 0 } }, s.clock);
	assert.deepEqual(ok, { tfn: 3, abn: true, fy: 2, book: book({ wages: 10 }), ret: { fy: 1, ...book({ wages: 5, withheld: 1 }) }, debt: 7, last: { fy: 1, due: -3, penalty: 0 } });
	const full = sanitizeState({ ...s, tax: ok })!;
	assert.deepEqual(sanitizeState(full), full, '整份存档幂等');
});

test('界面卡片：按状态出按钮；插值都经过 esc', () => {
	const esc = (v: unknown) => `«${String(v)}»`;
	const none = taxCard(make('student'), esc);
	assert.match(none, /data-tax="tfn"/);
	assert.doesNotMatch(none, /data-tax="abn"|data-tax="lodge"/);
	const ok = withTfn(make('student', { clock: at(9, YEAR_DAYS + 1) }), { fy: 2, ret: { fy: 1, ...book({ wages: 3000, withheld: 900 }) } });
	const html = taxCard(ok, esc);
	assert.match(html, /data-tax="abn"/);
	assert.match(html, /<button data-tax="lodge">«报税 · 退 \$\d/, '「现在要做」在最上面，按钮写明退多少');
	assert.ok(html.indexOf('data-tax="lodge"') < html.indexOf('data-tax="abn"'), '报税排在注册 ABN 前面');
	assert.match(html, /«第 1 财年：应纳税 \$[\d,]+，已预扣 \$900 → 退税/, '细账折叠在「怎么算的」里');
	assert.match(html, /<details[^>]*><summary>怎么算的<\/summary>/);
	// 没 TFN：不出报税按钮，最上面是申请 TFN；TFN 办理中：报税按钮灰掉并说明在等几天
	const noTfn = taxCard({ ...ok, tax: { ...ok.tax, tfn: -1 } }, esc);
	assert.match(noTfn, /«报税要先有 TFN»/);
	assert.doesNotMatch(noTfn, /data-tax="lodge"/);
	assert.equal(noTfn.match(/data-tax="tfn"/g)!.length, 1, 'TFN 按钮只出一个');
	const waiting = taxCard({ ...ok, tax: { ...ok.tax, tfn: dayOf(ok.clock) + 2 } }, esc);
	assert.match(waiting, /data-tax="lodge" disabled>«等 TFN（2 天）»/);
	const debt = taxCard({ ...ok, tax: { ...ok.tax, debt: 300 } }, esc);
	assert.match(debt, /«欠税 \$300»/);
	assert.match(debt, new RegExp(`下一期 \\$${nextInstalment(300)}`));
	// 所有文字都经过 esc：拿一个会被 HTML 解析的转义函数换掉，卡片里不能残留未转义的尖括号内容
	const evil = taxCard(ok, () => '<x>');
	assert.doesNotMatch(evil.replace(/<x>/g, ''), /退税|报税能退|应纳税/, '文案都走 esc');
});

test('税务提示：逾期 > 报税期内 > 没 TFN 报不了 > 有工作没 TFN；办理中不提示', () => {
	const base = withTfn(make('student', { clock: at(9, YEAR_DAYS + 1) }), { fy: 2 });
	const owe = { ...base, tax: { ...base.tax, ret: { fy: 1, ...book({ wages: 18000, withheld: 0 }) } } };
	const p = returnPreview(owe)!;
	const n1 = taxNudge(owe)!;
	assert.equal(n1.attr, 'data-tax="lodge"');
	assert.equal(n1.btn, `报税 · 补 $${p.due.toLocaleString('en-US')}`);
	assert.match(n1.text, new RegExp(`报税期还剩 ${TAX_GAME.lodgeDays - 1} 天`));
	assert.equal(n1.urgent, false, '报税期还早，不标红');
	const lastWeek = { ...owe, clock: at(9, lodgeWindow(1).end - 3) };
	assert.equal(taxNudge(lastWeek)!.urgent, true, '最后一周要醒目');
	// 逾期：按钮金额含罚款
	const late = { ...owe, clock: at(9, lodgeWindow(1).end + 10) };
	const lp = returnPreview(late)!;
	assert.ok(lp.penalty > 0);
	const n2 = taxNudge(late)!;
	assert.equal(n2.title, '报税逾期了');
	assert.equal(n2.btn, `报税 · 补 $${(lp.due + lp.penalty).toLocaleString('en-US')}`);
	assert.match(n2.text, new RegExp(`逾期罚款 \\$${lp.penalty}`));
	assert.equal(n2.urgent, true);
	// 逾期但是退税：不罚、不标红
	const lateRefund = { ...late, tax: { ...late.tax, ret: { fy: 1, ...book({ wages: 3000, withheld: 900 }) } } };
	assert.equal(taxNudge(lateRefund)!.title, '去年的税还没报');
	assert.equal(taxNudge(lateRefund)!.urgent, false);
	// 没 TFN 有待申报 → 先办 TFN；办理中 → 没事可做
	assert.equal(taxNudge({ ...owe, tax: { ...owe.tax, tfn: -1 } })!.attr, 'data-tax="tfn"');
	assert.equal(taxNudge({ ...owe, tax: { ...owe.tax, tfn: dayOf(owe.clock) + 1 } }), null);
	// 没待申报：有工作或已经领过工资才催 TFN
	const fresh = make('student');
	assert.equal(fresh.tax.tfn, -1);
	assert.equal(taxNudge({ ...fresh, job: null }), null, '没工作不催');
	assert.equal(taxNudge({ ...fresh, job: { career: 'barista', level: 0 } as PlayerState['job'] })!.attr, 'data-tax="tfn"');
	assert.equal(taxNudge({ ...fresh, job: null, tax: { ...fresh.tax, book: book({ wages: 50 }) } })!.attr, 'data-tax="tfn"');
	assert.equal(taxNudge(withTfn(fresh)), null, '有 TFN、没待申报：没事');
});

test('报税确认：退税不问；补税写清金额、现金够不够、分期和房租', () => {
	const pv = (due: number, penalty = 0) => ({ fy: 1, due, penalty, withheld: 0, late: penalty > 0, daysLeft: 0, assess: { taxable: 0, gross: 0, offset: 0, medicare: 0, tax: 0 } });
	assert.equal(lodgeConfirmText(pv(-200), 0, 300), undefined);
	assert.equal(lodgeConfirmText(pv(0), 0, 300), undefined);
	const enough = lodgeConfirmText(pv(400, 60), 1000, 300)!;
	assert.match(enough, /要补 \$460（含逾期罚款 \$60）/);
	assert.match(enough, /剩 \$540/);
	assert.doesNotMatch(enough, /房租|欠税/);
	assert.match(lodgeConfirmText(pv(400), 500, 300)!, /剩 \$100。下周房租 \$300/);
	const short = lodgeConfirmText(pv(1000), 200, 0)!;
	assert.match(short, /先付 \$200，剩下 \$800 记成欠税/);
	assert.match(short, new RegExp(`下一期 \\$${nextInstalment(800)}`));
	assert.match(lodgeConfirmText(pv(1000), -50, 0)!, /现金 \$0 不够/);
});

test('欠税分期金额：卡片上写的「下一期」和周结算实际扣的一样', () => {
	for (const debt of [10, 300, 5000]) {
		const s = withTfn(make('student', { cash: 1e6 }), { debt });
		const before = s.cash;
		taxTick(s);
		assert.equal(before - s.cash, nextInstalment(debt), `欠 ${debt}`);
	}
	assert.equal(nextInstalment(0), 0);
});

// ---------- 合并 main 后：签证保障、ABN 共用、副业收入、生涯统计 ----------
test('Medicare 税免不免跟着签证带的保障走：学生签证 OSHC 免，拿到永居有 Medicare 就要交（合并 main 后）', () => {
	const st = make('student');
	assert.equal(coverOf(st).id, 'oshc');
	assert.equal(taxStatusOf(st).medicareExempt, true);
	const pr = { ...st, visa: { ...st.visa, kind: 'pr' as const } } as PlayerState;
	assert.equal(coverOf(pr).id, 'medicare');
	assert.equal(taxStatusOf(pr).medicareExempt, false);
	const income = 60000 * sc;
	assert.ok(assess(book({ wages: income }), taxStatusOf(pr)).tax > assess(book({ wages: income }), taxStatusOf(st)).tax, '永居多交 Medicare 税');
	assert.equal(taxStatusOf(make('fifo')).medicareExempt, false);
});

test('ABN 两边是同一个：税务卡注册的副业能用，副业里办的税务卡也认；办 ABN 都要先有 TFN（合并 main 后）', () => {
	const s = withTfn(make('student', { clock: at(10, 5) }));
	const viaTax = applyAbn(s);
	assert.ok(viaTax.ok, viaTax.msg);
	assert.equal(typeof viaTax.state.biz.lic.abn, 'number', '税务卡注册后副业的 ABN 也有了');
	const viaBiz = applyAction(s, WA, { t: 'biz', op: 'license', id: 'abn' });
	assert.ok(viaBiz.ok, viaBiz.msg);
	assert.equal(viaBiz.state.tax.abn, true, '副业里办的税务卡也认');
	assert.ok(hasAbn(viaBiz.state));
	assert.equal(applyAbn(viaBiz.state).ok, false, '不会重复注册');
	const noTfn = applyAction(make('student', { clock: at(10, 5) }), WA, { t: 'biz', op: 'license', id: 'abn' });
	assert.equal(noTfn.ok, false);
	assert.match(noTfn.msg, /TFN/);
});

test('副业和自己店的净额记进个体户收入：本年带符号累计，亏损不丢、算税时不低于 0（合并 main 后）', () => {
	const s = withTfn(make('student', { clock: at(12, 1) }));
	const x = structuredClone(s);
	bizBook(x, 1, 300, 200);
	assert.equal(x.tax.book.biz, 200);
	bizBook(x, 1, 0, -500);
	assert.equal(x.tax.book.biz, -300, '本年净额带符号累计');
	assert.equal(assess(x.tax.book, taxStatusOf(x)).taxable, x.tax.book.wages, '生意全年亏了按 0 计，不抵工资');
	// 先亏后赚：开店装修的亏损照样能扣（合并 main 后复核：原来每笔钳到 0，先发生的亏损被丢掉）
	const y = structuredClone(s);
	for (const net of [-8000, 3000, 3000]) bizBook(y, 1, 0, net);
	assert.equal(y.tax.book.biz, -2000);
	assert.equal(assess(y.tax.book, taxStatusOf(y)).taxable, 0);
	assert.deepEqual(actionCats({ t: 'tax', op: 'lodge' }), ['other', 'other']);
});

test('Medicare 税按这一年里免税的周数比例算，不按报税那天的身份（合并 main 后复核）', () => {
	const st = taxStatusOf(make('fifo'));
	const income = 60000 * sc;
	const full = assess(book({ wages: income, wk: 16, mx: 0 }), st).medicare;
	assert.ok(full > 0);
	assert.equal(assess(book({ wages: income, wk: 16, mx: 16 }), st).medicare, 0, '全年免');
	near(assess(book({ wages: income, wk: 16, mx: 8 }), st).medicare, Math.round(full / 2), '一半周数免');
	// 拿到永居（有了 Medicare）之后报上一年的税：上一年都是学生签证，照样全免
	const student = withTfn(make('student', { clock: at(10, 5) }));
	let s = student;
	for (let w = 0; w < 30; w++) { s = { ...s, clock: s.clock + 7 * 1440, nextWeek: dayOf(s.clock) + 7 }; taxTick(s); }
	assert.ok((s.tax.book.wk ?? 0) > 0 || (s.tax.ret?.wk ?? 0) > 0, '周结算记了保障周数');
	const ret = s.tax.ret ?? { fy: 1, ...s.tax.book };
	const pr = { ...s, visa: { ...s.visa, kind: 'pr' as const }, tax: { ...s.tax, ret: { ...ret, wages: income } } } as PlayerState;
	assert.equal(returnPreview(pr)!.assess.medicare, 0, '当年没有 Medicare，就算报税时已经永居也不交');
});

test('复核修正补测：租金按指数实收记账；只有副业里办的 ABN（老存档）也算有 ABN；生意亏损不抵工资（合并 main 后）', () => {
	// 找一个租金指数不是 1 的结算日
	let day = 6;
	while (rentOn(1000, day) === 1000 && day < 2000) day += 7;
	assert.ok(rentOn(1000, day) !== 1000, '前提：指数会变');
	const def = getProperty('perth-apartment')!;
	const s = withTfn(make('fifo', { clock: at(23, day), cash: 50000, nextWeek: day + 1, properties: [{ id: def.id, loan: 50000, rented: true, missed: 0 }] }));
	for (let seed = 1; seed <= 8; seed++) {
		const x = applyAction({ ...s, seed }, WA, { t: 'activity', id: 'rest' }).state;
		if (x.journal.some((j) => j.text.includes('空置'))) continue;
		assert.equal(x.tax.book.rent, rentOn(def.rentIncome, day));
		break;
	}
	const old = withTfn(make('student'));
	const bizOnly = { ...old, tax: { ...old.tax, abn: false }, biz: { ...old.biz, lic: { ...old.biz.lic, abn: 0 } } };
	assert.equal(hasAbn(bizOnly), true);
	assert.equal(applyAbn(bizOnly).ok, false, '不会再注册一个');
	const loss = book({ wages: 5000, biz: -3000 });
	assert.equal(assess(loss, taxStatusOf(old)).taxable, 5000, '生意亏损不抵工资');
});
