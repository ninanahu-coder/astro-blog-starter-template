// 第二十六轮 U7（签证状态接进买房和贷款）和 U3（签证过期店铺停业）——都按推荐 A 实现。
// 设计：docs/earth-game/home-and-vehicle.md「签证与买房、贷款」、docs/earth-game/side-business.md「签证过期停业」
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { homeLoanOffer } from '../../src/game/core/bank.ts';
import { createCharacter } from '../../src/game/core/character.ts';
import { buyerStatus, buyTerms, ESTATE, firbFee, visaLendBlocked } from '../../src/game/core/estate.ts';
import { propertiesAt } from '../../src/game/core/engine.ts';
import { FINANCE } from '../../src/game/core/finance.ts';
import { settleBiz, settleShopDay, shopDailyCost, shopOffersAt } from '../../src/game/core/business.ts';
import { visaValidOn } from '../../src/game/core/visa.ts';
import { dayOf } from '../../src/game/core/time.ts';
import type { PlayerState, ShopState } from '../../src/game/core/types.ts';
import { PROPERTIES } from '../../src/game/data/properties.ts';
import { SHOP_SITES } from '../../src/game/data/business.ts';
import { WA } from '../../src/game/data/wa.ts';
import { bankCardHtml, homeLoanNote } from '../../src/game/ui/bank.ts';
import { shopAlerts } from '../../src/game/ui/business.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const esc = (x: unknown) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const make = (origin: string, over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'r26-estate', name: '测', avatar: '🧑', origin, region: 'wa', spawn: WA.spawn, seed: 11 }),
	needs: { hunger: 90, energy: 90, hygiene: 90, fun: 60, social: 90 },
	loc: 'perth', cash: 200_000, clock: at(10, 5), nextWeek: 99999,
	...over,
});
const JOB = { career: 'barista', loc: 'perth', level: 2, shifts: 0, good: 0, lastDay: -1 };
const withVisa = (s: PlayerState, kind: PlayerState['visa']['kind'], until = 9999): PlayerState => ({ ...s, visa: { ...s.visa, kind, until } });
/** 留学生（学生签证，有效）、本地背包客、永居、签证过期 */
const student = (over: Partial<PlayerState> = {}) => withVisa(make('student', over), 'student');
const local = (over: Partial<PlayerState> = {}) => make('fifo', over); // 背包客 U8 起持打工度假签证（临时签），没有签证限制的出身改用 fifo
const pr = (over: Partial<PlayerState> = {}) => withVisa(make('student', over), 'pr', -1);
const expired = (over: Partial<PlayerState> = {}) => withVisa(make('student', over), 'expired', -1);
const banked = (s: PlayerState): PlayerState => ({ ...s, job: { ...JOB }, bank: { ...s.bank, open: true } });

const flat = PROPERTIES.find((p) => p.id === 'perth-apartment')!; // 新房
const terrace = PROPERTIES.find((p) => p.id === 'freo-terrace')!; // 二手房（弗里曼特尔）

test('U7 数据：有新房也有二手房，珀斯的公寓是新房；新房在西澳、南澳都有', () => {
	const fresh = PROPERTIES.filter((p) => p.isNew);
	assert.ok(fresh.length > 0 && fresh.length < PROPERTIES.length);
	assert.ok(flat.isNew && !terrace.isNew);
	assert.ok(fresh.some((p) => p.id === 'glenelg-unit'), '南澳也有一套新房');
});

test('U7 买家身份：本地出身和永居算本地；学生签证算临时；过了到期日算过期', () => {
	assert.equal(buyerStatus(local()), 'local');
	assert.equal(buyerStatus(pr()), 'local');
	assert.equal(buyerStatus(student()), 'temporary');
	assert.equal(buyerStatus(expired()), 'expired');
	// 存档里还写着 student，但已经过了到期日
	const lapsed = withVisa(make('student'), 'student', 2);
	assert.equal(buyerStatus(lapsed), 'expired');
});

test('U7 FIRB 申请费：按现实价位（游戏价 ×5）查 2026-27 费率表再折回', () => {
	assert.equal(firbFee(flat.price), Math.round(15_600 / ESTATE.priceScale), '7 万 → 现实 35 万，属于「100 万以下」档');
	assert.equal(firbFee(220_000), Math.round(31_300 / ESTATE.priceScale), '22 万 → 现实 110 万，「200 万以下」档');
	assert.equal(firbFee(10_000), Math.round(4_600 / ESTATE.priceScale), '现实 5 万，「低于 7.5 万」档');
	assert.equal(firbFee(15_000), Math.round(15_600 / ESTATE.priceScale), '正好 7.5 万不算「低于 7.5 万」');
});

test('U7 买房条件：临时签证只能买新房、另付 7% 附加费和申请费、首付 20%；本地和永居都没有', () => {
	const t = buyTerms(student(), flat);
	assert.equal(t.blocked, undefined);
	assert.equal(t.surcharge, Math.round(flat.price * 0.07));
	assert.equal(t.fee, firbFee(flat.price));
	assert.equal(t.extra, t.surcharge + t.fee);
	assert.equal(t.down, Math.round(flat.price * 0.2));
	assert.match(t.note, /永居后无附加费、无申请费/);
	assert.match(buyTerms(student(), terrace).blocked!, /二手房/);
	for (const s of [local(), pr()]) {
		for (const def of [flat, terrace]) {
			const x = buyTerms(s, def);
			assert.equal(x.blocked, undefined);
			assert.equal(x.extra, 0);
			assert.equal(x.down, Math.round(def.price * FINANCE.minDown));
			assert.equal(x.note, '');
		}
	}
	assert.match(buyTerms(expired(), flat).blocked!, /签证已过期/);
});

test('U7 房源列表：临时签证的全款、首付门槛含附加费；二手房两个按钮都锁；过期全锁', () => {
	const t = buyTerms(student(), flat);
	const need = flat.price + t.extra;
	const poor = propertiesAt(student({ cash: need - 1 }), WA).find((o) => o.property.id === flat.id)!;
	assert.match(poor.blockedCash!, new RegExp(`全款需要 \\$${need}`));
	const rich = propertiesAt(student({ cash: need }), WA).find((o) => o.property.id === flat.id)!;
	assert.equal(rich.blockedCash, undefined);
	assert.equal(rich.extra, t.extra);
	const loanPoor = propertiesAt(student({ cash: t.down + t.extra - 1 }), WA).find((o) => o.property.id === flat.id)!;
	assert.match(loanPoor.blockedLoan!, /首付需要/);
	const freo = propertiesAt(student({ loc: 'fremantle' }), WA).find((o) => o.property.id === terrace.id)!;
	assert.match(freo.blockedCash!, /二手房/);
	assert.match(freo.blockedLoan!, /二手房/);
	const ex = propertiesAt(expired(), WA).find((o) => o.property.id === flat.id)!;
	assert.match(ex.blockedCash!, /签证已过期/);
	assert.match(ex.blockedLoan!, /签证已过期/);
	// 本地人同一套房只要房价
	assert.equal(propertiesAt(local({ cash: flat.price }), WA).find((o) => o.property.id === flat.id)!.blockedCash, undefined);
});

test('U7 全款买（经动作）：临时签证多付附加费和申请费，提示里写明；本地人只付房价', () => {
	const s = student();
	const r = applyAction(s, WA, { t: 'property', op: 'buy', id: flat.id, loan: false });
	assert.ok(r.ok, r.msg);
	const t = buyTerms(s, flat);
	assert.equal(s.cash - r.state.cash, flat.price + t.extra);
	assert.match(r.msg, /外国买家附加费/);
	assert.equal(r.state.properties[0].loan, 0, '附加费不进贷款');
	const l = local();
	const lr = applyAction(l, WA, { t: 'property', op: 'buy', id: flat.id, loan: false });
	assert.ok(lr.ok, lr.msg);
	assert.equal(l.cash - lr.state.cash, flat.price);
	assert.doesNotMatch(lr.msg, /附加费/);
	// 临时签证买二手房、过期买任何房：服务端拒绝，不改存档
	const fs = student({ loc: 'fremantle' });
	const no = applyAction(fs, WA, { t: 'property', op: 'buy', id: terrace.id, loan: false });
	assert.ok(!no.ok);
	assert.match(no.msg, /二手房/);
	const ex = expired();
	const no2 = applyAction(ex, WA, { t: 'property', op: 'buy', id: flat.id, loan: false });
	assert.ok(!no2.ok);
	assert.match(no2.msg, /签证已过期/);
	// 永居买二手房没问题
	const p = pr({ loc: 'fremantle' });
	const ok = applyAction(p, WA, { t: 'property', op: 'buy', id: terrace.id, loan: false });
	assert.ok(ok.ok, ok.msg);
	assert.equal(p.cash - ok.state.cash, terrace.price);
});

test('U7 按揭（经动作）：临时签证首付 20%、不收贷款保险；本地人首付 10% 加贷款保险；过期不批', () => {
	const s = banked(student({ cash: 30_000 }));
	const offer = homeLoanOffer(s, flat.id);
	assert.ok(!('blocked' in offer), JSON.stringify(offer));
	assert.equal((offer as { lmi: number }).lmi, 0, '首付 20% 不用贷款保险');
	const r = applyAction(s, WA, { t: 'property', op: 'buy', id: flat.id, loan: true });
	assert.ok(r.ok, r.msg);
	const t = buyTerms(s, flat);
	assert.equal(s.cash - r.state.cash, t.down + t.extra);
	assert.equal(r.state.properties[0].loan, flat.price - t.down);
	const l = banked(local({ cash: 30_000 }));
	const lr = applyAction(l, WA, { t: 'property', op: 'buy', id: flat.id, loan: true });
	assert.ok(lr.ok, lr.msg);
	assert.equal(l.cash - lr.state.cash, Math.round(flat.price * FINANCE.minDown));
	assert.ok(lr.state.properties[0].loan > flat.price - Math.round(flat.price * FINANCE.minDown), '本地人首付不到 20% 加贷款保险');
	const ex = banked(expired({ cash: 30_000 }));
	assert.match((homeLoanOffer(ex, flat.id) as { blocked: string }).blocked, /签证已过期/);
	assert.ok(!applyAction(ex, WA, { t: 'property', op: 'buy', id: flat.id, loan: true }).ok);
	assert.match(homeLoanNote(ex, flat.id).text, /签证已过期/);
});

test('U7 过期签证：信用卡、个人贷款、车贷都不受理；签证有效时照常', () => {
	const ex = banked(expired({ cash: 3000, vehicle: undefined }));
	assert.match(visaLendBlocked(ex)!, /签证已过期/);
	for (const a of [{ t: 'bank', op: 'card' }, { t: 'bank', op: 'loan', amount: 1000 }, { t: 'bank', op: 'carloan', id: 'car' }] as const) {
		const r = applyAction(ex, WA, a);
		assert.ok(!r.ok, `${a.op} 应被拒`);
		assert.match(r.msg, /签证已过期/, a.op);
	}
	assert.match(bankCardHtml(ex, esc), /签证已过期，银行不受理/);
	// 有效的学生签证：车贷照常能批
	const ok = banked(student({ cash: 3000, vehicle: undefined }));
	assert.equal(visaLendBlocked(ok), undefined);
	const car = applyAction(ok, WA, { t: 'bank', op: 'carloan', id: 'car' });
	assert.ok(car.ok, car.msg);
});

// ---------- U3 签证过期店铺停业 ----------
const site = SHOP_SITES.find((x) => x.id === 'northbridge')!;
const shopState = (over: Partial<ShopState> = {}): ShopState => ({ type: 'milk-tea', site: site.id, day: 1, last: 4, stock: 300, staff: 1, tend: -1, rep: 50, debt: 0, bond: 0, hist: [], ...over });
const withShop = (s: PlayerState, over: Partial<ShopState> = {}): PlayerState => ({ ...s, loc: site.loc, biz: { ...s.biz, shop: shopState(over) } });

test('U3 visaValidOn：按那一天判断；永居、无签证、老存档都有效', () => {
	const s = withVisa(make('student'), 'student', 10);
	assert.equal(visaValidOn(s.visa, 10), true, '到期日当天还有效');
	assert.equal(visaValidOn(s.visa, 11), false);
	assert.equal(visaValidOn(expired().visa, 0), false);
	assert.equal(visaValidOn(pr().visa, 99999), true);
	assert.equal(visaValidOn(local().visa, 99999), true);
	assert.equal(visaValidOn(undefined, 5), true);
});

test('U3 结算一天：签证过期就停业——不卖货、不进账、不抽事件，房租工资照付；有效时照常营业', () => {
	const open = withShop(student());
	const day = 5;
	const a = settleShopDay(structuredClone(open), day);
	assert.ok(a.open && a.sold > 0, '签证有效照常卖');
	const shut = withShop(expired());
	const s2 = structuredClone(shut);
	const b = settleShopDay(s2, day);
	assert.equal(b.visaShut, true);
	assert.equal(b.open, false);
	assert.equal(b.sold, 0);
	assert.equal(b.revenue, 0);
	assert.equal(b.gst, 0);
	assert.equal(b.event, undefined);
	const fixed = shopDailyCost(shut.biz.shop!).total;
	assert.equal(b.net, -fixed, '只有固定开销');
	assert.equal(s2.cash, shut.cash - fixed);
	assert.equal(s2.biz.shop!.stock, 300, '库存不动');
	assert.equal(s2.biz.shop!.rep, 49, '关门的日子口碑掉 1');
	// 自己看过店也一样不开门
	const tended = settleShopDay(structuredClone(withShop(expired(), { tend: day })), day);
	assert.equal(tended.open, false);
});

test('U3 经动作：过期期间的日子停业，续签那次补结的也停业；续签以后自动恢复营业', () => {
	// 学生签证第 6 天到期；店结算到第 4 天；第 9 天上午做动作，结算第 5–8 天：第 5、6 天营业，第 7、8 天停业
	const s0 = withShop(withVisa(make('student', { clock: at(10, 9) }), 'student', 6));
	const r1 = applyAction(s0, WA, { t: 'activity', id: 'rest' });
	assert.ok(r1.ok, r1.msg);
	const hist = r1.state.biz.shop!.hist;
	const byDay = new Map(hist.map((h) => [h.d, h]));
	assert.ok(byDay.get(5)!.sold > 0 && byDay.get(6)!.sold > 0, '到期日以前照常营业');
	assert.equal(byDay.get(7)!.sold, 0);
	assert.equal(byDay.get(8)!.sold, 0);
	assert.match(r1.msg, /签证过期停业 2 天/);
	assert.match(shopAlerts(r1.state)[0], /签证过期，暂停营业/);
	// 续签：过了两天才去续，这次动作补结的第 9、10 天仍按过期停业
	const s1: PlayerState = { ...r1.state, clock: at(10, 11), cash: 50_000, visa: { ...r1.state.visa, degree: 'bachelor', course: null } };
	const r2 = applyAction(s1, WA, { t: 'visa', op: 'apply', route: 'student' });
	assert.ok(r2.ok, r2.msg);
	assert.equal(r2.state.visa.kind, 'student');
	const h2 = new Map(r2.state.biz.shop!.hist.map((h) => [h.d, h]));
	assert.equal(h2.get(9)!.sold, 0);
	assert.equal(h2.get(10)!.sold, 0);
	assert.equal(shopAlerts(r2.state).some((x) => /签证过期/.test(x)), false, '续签后不再提示停业');
	// 续签以后的日子恢复营业
	const s3: PlayerState = { ...r2.state, clock: at(10, dayOf(r2.state.clock) + 2) };
	const r3 = applyAction(s3, WA, { t: 'activity', id: 'rest' });
	assert.ok(r3.ok, r3.msg);
	const after = r3.state.biz.shop!.hist.filter((h) => h.d >= 11);
	assert.ok(after.length >= 1 && after.every((h) => h.sold > 0), `续签后营业：${JSON.stringify(after)}`);
	assert.doesNotMatch(r3.msg, /停业/);
});

test('U3 settleBiz 默认按存档现在的签证；传入别的签证记录时按传入的', () => {
	const s = withShop(expired({ clock: at(10, 7) }));
	const a = structuredClone(s);
	settleBiz(a, WA);
	assert.ok(a.biz.shop!.hist.every((h) => h.sold === 0));
	const b = structuredClone(s);
	settleBiz(b, WA, student().visa);
	assert.ok(b.biz.shop!.hist.some((h) => h.sold > 0));
});

test('U3 复核：签证过期不能开新店（开了只会停业白交房租）；签证有效时不拦', () => {
	const perth = { loc: 'perth', cash: 500_000 } as Partial<PlayerState>;
	const bad = shopOffersAt(expired(perth));
	assert.ok(bad.length > 0);
	assert.ok(bad.every((o) => /签证已过期/.test(o.blocked ?? '')), JSON.stringify(bad.map((o) => o.blocked)));
	const lapsed = shopOffersAt(withVisa(make('student', perth), 'student', 2)); // 存档还写着 student，但已过到期日
	assert.ok(lapsed.every((o) => /签证已过期/.test(o.blocked ?? '')));
	for (const s of [student(perth), local(perth), pr(perth)]) {
		assert.ok(shopOffersAt(s).every((o) => !/签证/.test(o.blocked ?? '')));
	}
	const r = applyAction(expired(perth), WA, { t: 'biz', op: 'open', shop: bad[0].type.id, site: bad[0].site.id });
	assert.equal(r.ok, false);
	assert.match(r.msg, /签证已过期/);
});
