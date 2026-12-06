// 第二十六轮体检 money 组（docs/earth-game/loop-audit-r26.md U4、U5、U6，全部按 A）：
// U4 银行违约满几周后从高息储蓄强制扣还；U5 欠租先记欠款、给宽限，坏记录有有效期；U6 正常损耗不扣押金，只扣不报修造成的损坏。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { cleanBank, emptyBank, repayDebt, settleBank, type SettleHooks } from '../../src/game/core/credit.ts';
import { leaveHome, netWorth, oddsInput, rentHome } from '../../src/game/core/engine.ts';
import { weeklyDue } from '../../src/game/core/bank.ts';
import { assetPrice, getAsset, takeSavings } from '../../src/game/core/market.ts';
import { activeMarks, arrearsInfo, cleanRental, damageClaim, leaseOwed, leaseTodos, marksClearDay, moveOutSplit, rentalWeek, startLease } from '../../src/game/core/rental.ts';
import type { BankState, PlayerState } from '../../src/game/core/types.ts';
import { BANK } from '../../src/game/data/credit.ts';
import { HOMES } from '../../src/game/data/housing.ts';
import { RENTAL } from '../../src/game/data/rental.ts';
import { WA, WORLD } from '../../src/game/data/wa.ts';
import { awayPreview } from '../../src/game/core/trips.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const locs = new Set(WORLD.locations.map((l) => l.id));
const make = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'r26-money', name: '钱', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 11 }),
	needs: { hunger: 90, energy: 90, hygiene: 90, fun: 60, social: 90 },
	...over,
});
const savings = (state: PlayerState, dollars: number): PlayerState['holdings'] => ({ savings: { units: dollars / assetPrice(state, getAsset('savings')!), cost: dollars } });
const saved = (state: PlayerState) => Math.round((state.holdings.savings?.units ?? 0) * assetPrice(state, getAsset('savings')!));
const home = (id: string) => HOMES.find((h) => h.id === id)!;
/** 签下合租房间（周租 $120、押金 $240），原有损坏清零，结算日第 7 天 */
const housed = (over: Partial<PlayerState> = {}) => {
	const r = rentHome(make({ cash: 5000, clock: at(9), ...over }), WA, 'room', 'periodic');
	assert.ok(r.ok, r.msg);
	r.state.rental.lease!.prior = 0;
	return r.state;
};
/** 睡一觉跨到 day 那天晚上（中间的结算日全部结算），返回新状态和新增日志 */
const sleepTo = (s: PlayerState, day: number) => {
	const r = applyAction({ ...s, clock: at(20, day - 1) }, WA, { t: 'activity', id: 'sleep-shelter' });
	assert.ok(r.ok, r.msg);
	return { state: r.state, text: r.state.journal.slice(s.journal.length).map((j) => j.text).join('|') }; // 日志按时间顺序追加在后面
};

// ---------- U4 违约后强制扣还 ----------
/** 只带储蓄钱包的结算钩子：left 读余额，take 真扣 */
function hooks(day: number, wallet: { v: number }, logs: string[]): SettleHooks {
	return {
		day, log: (t) => logs.push(t), before: [], after: [], propName: () => '', repossess: () => 0,
		collect: { left: () => wallet.v, take: (n) => { const g = Math.min(n, wallet.v); wallet.v -= g; return g; } },
	};
}
const defaulted = (defAt: number): BankState => ({
	...emptyBank(), open: true,
	card: { limit: 1500, bal: 1000, missed: 12, def: true, defAt },
	loans: [{ kind: 'personal', bal: 900, pay: 40, rate: 0.002, missed: 12, def: true, defAt }],
	bnpl: [{ item: 'mattress', amt: 50, left: 3, owe: 6, fees: 6, missed: 12, def: true, defAt }],
});

test('U4：违约不满 N 周不追讨；满了每周从储蓄强制扣还，每笔最多 collectDues 期，不动现金', () => {
	const day = 100;
	const early = defaulted(day - BANK.collectAfterWeeks * 7 + 1);
	const w0 = { v: 10000 }, l0: string[] = [];
	assert.equal(settleBank(early, 0, hooks(day, w0, l0)), 0);
	assert.equal(w0.v, 10000, '不满 N 周：储蓄一分不动');
	assert.equal(early.loans[0].bal, 900);

	const b = defaulted(day - BANK.collectAfterWeeks * 7);
	const wallet = { v: 10000 }, logs: string[] = [];
	const cash = settleBank(b, 0, hooks(day, wallet, logs));
	assert.equal(cash, 0, '强制扣还只从储蓄出，现金不变');
	// 信用卡违约后不计息：最低还款 = max(10, 1000×3%) = 30，最多扣 4 期 = 120
	assert.equal(b.card!.bal, 1000 + 0 - 120);
	assert.equal(b.loans[0].bal, 900 - 40 * BANK.collectDues);
	// 先买后付：这周没付上又收 $2 逾期费（共欠 8），强制扣先扣逾期费，再按整期扣：(200 − 8) / 50 = 3 期 → 全部还清，计划去掉
	assert.equal(b.bnpl.length, 0);
	assert.equal(wallet.v, 10000 - 120 - 160 - (8 + 150));
	assert.ok(logs.some((t) => /信用卡违约已满 \d+ 周，银行从你的高息储蓄里强制扣了 \$120 还债（还欠 \$880）/.test(t)), logs.join('|'));
	assert.ok(logs.some((t) => /先买后付违约已满.*这笔欠款还清了，催收停止/.test(t)), logs.join('|'));
});

test('U4：储蓄不够时有多少扣多少；储蓄为 0 什么都不发生；还清后违约状态解除', () => {
	const day = 200;
	const b = defaulted(0);
	const wallet = { v: 70 }, logs: string[] = [];
	settleBank(b, 0, hooks(day, wallet, logs));
	assert.equal(wallet.v, 0);
	assert.equal(b.card!.bal, 1000 - 70, '信用卡排第一个，先扣');
	assert.equal(b.loans[0].bal, 900, '储蓄空了，后面的不扣');
	const empty = defaulted(0);
	const none = { v: 0 }, l2: string[] = [];
	settleBank(empty, 0, hooks(day, none, l2));
	assert.ok(!l2.some((t) => t.includes('强制扣')));
	// 小额欠款被扣清：违约解除、defAt 一起去掉
	const small: BankState = { ...emptyBank(), open: true, card: { limit: 1500, bal: 25, missed: 12, def: true, defAt: 0 }, loans: [], bnpl: [] };
	settleBank(small, 0, hooks(day, { v: 999 }, []));
	assert.equal(small.card!.bal, 0);
	assert.equal(small.card!.def, undefined);
	assert.equal(small.card!.defAt, undefined);
	// 没给 collect 钩子（旧行为）：不追讨
	const old = defaulted(0);
	settleBank(old, 0, { ...hooks(day, { v: 999 }, []), collect: undefined });
	assert.equal(old.loans[0].bal, 900);
});

test('U4：记违约时写下日子；手动还清去掉；存档清洗：旧存档按今天补、钳到今天、幂等', () => {
	const b: BankState = { ...emptyBank(), open: true, card: null, loans: [{ kind: 'personal', bal: 900, pay: 40, rate: 0.002, missed: BANK.defaultMissed - 1 }], bnpl: [] };
	settleBank(b, 0, { day: 77, log: () => {}, before: [], after: [], propName: () => '', repossess: () => 0 });
	assert.equal(b.loans[0].def, true);
	assert.equal(b.loans[0].defAt, 77);
	assert.equal(repayDebt(b, 'personal', 99999, 99999) > 0, true);
	assert.equal(b.loans.length, 0);
	const card: BankState = { ...emptyBank(), open: true, card: { limit: 1500, bal: 30, missed: 9, def: true, defAt: 5 }, loans: [], bnpl: [] };
	repayDebt(card, 'card', 30, 100);
	assert.equal(card.card!.defAt, undefined);

	const raw = { open: true, hist: {}, card: { limit: 1500, bal: 500, missed: 9, def: true }, loans: [{ kind: 'personal', bal: 900, pay: 40, rate: BANK.personalRates[0].rate, missed: 9, def: true, defAt: 1e9 }], bnpl: [{ item: 'mattress', amt: 50, left: 2, missed: 9, fees: 0, owe: 0, def: true, defAt: 'x' }] };
	const c = cleanBank(raw, 50, false, new Set(), new Set(['mattress']));
	assert.equal(c.card!.defAt, 50, '旧存档没有：按今天，从读档起才开始计时');
	assert.equal(c.loans[0].defAt, 50, '未来的日子钳到今天');
	assert.equal(c.bnpl[0].defAt, 50, '坏值按今天');
	assert.deepEqual(cleanBank(c, 50, false, new Set(), new Set(['mattress'])), c, '幂等');
	const ok = cleanBank({ ...raw, card: { ...raw.card, defAt: 12 } }, 50, false, new Set(), new Set(['mattress']));
	assert.equal(ok.card!.defAt, 12);
	const noDef = cleanBank({ ...raw, card: { limit: 1500, bal: 500, missed: 0, defAt: 12 } }, 50, false, new Set(), new Set(['mattress']));
	assert.equal(noDef.card!.defAt, undefined, '没违约不留 defAt');
});

test('U4 经引擎：违约满 N 周后周结算从储蓄扣还，日志写明，生涯统计记「其他」收入和支出', () => {
	const s = make({ cash: 0, clock: at(20, 6 + 70), nextWeek: 77 });
	s.bank = { ...emptyBank(), open: true, card: null, loans: [{ kind: 'personal', bal: 900, pay: 4000, rate: 0.002, missed: 12, def: true, defAt: 30 }], bnpl: [], hist: { since: 0, ok: 0, late: [], def: [30], enq: [] } };
	s.holdings = savings(s, 100);
	s.tally = { ...s.tally, cash: 0 }; // 生涯统计按现金差记账：和现金对齐，不然开局的 $600 会被算成支出
	const r = applyAction(s, WA, { t: 'activity', id: 'sleep-shelter' });
	assert.ok(r.ok, r.msg);
	const text = r.state.journal.map((j) => j.text).join('|');
	assert.match(text, /个人贷款违约已满 \d+ 周，银行从你的高息储蓄里强制扣了 \$\d+ 还债/);
	const got = 100 - saved(r.state);
	assert.ok(got >= 99, `储蓄几乎被扣光：${got}`);
	assert.equal(r.state.bank.loans[0].bal, 900 - got);
	assert.equal(r.state.cash, 0, '现金不受影响');
	const inOther = (r.state.tally.in.other ?? 0) - (s.tally.in.other ?? 0);
	const outOther = (r.state.tally.out.other ?? 0) - (s.tally.out.other ?? 0);
	assert.equal(inOther, got);
	assert.equal(outOther, got);
	assert.equal(takeSavings(r.state, 0), 0);
});

// ---------- U5 欠租 ----------
test('U5：付不起先记欠租发通知，不收房；宽限用完那次结算还付不起才收房，押金先抵欠租', () => {
	const s = { ...housed(), cash: 0 };
	const w1 = sleepTo(s, 7);
	assert.ok(w1.state.home, `第一次付不起不收房：${w1.text}`);
	assert.deepEqual(w1.state.rental.lease!.arrears, { owe: 120, missed: 1 });
	assert.match(w1.text, /房东发来欠租通知：共欠 \$120，还能宽限 1 次结算/);
	assert.equal(w1.state.rental.marks, 0);
	const w2 = sleepTo(w1.state, 14);
	assert.deepEqual(w2.state.rental.lease!.arrears, { owe: 240, missed: 2 });
	assert.match(w2.text, /下次结算是最后期限/);
	const w3 = sleepTo(w2.state, 21);
	assert.equal(w3.state.home, null, w3.text);
	assert.equal(w3.state.rental.marks, 1);
	assert.deepEqual(w3.state.rental.markDays, [21]);
	assert.match(w3.text, /欠租宽限期满还没交清（共欠 \$360），房东收回了房子，押金扣了 \$240 抵房租/);
	assert.equal(w3.state.cash, 0, '押金不够抵欠租，没有退款');
});

test('U5：宽限内现金加储蓄够就自动补清，租约照常；只够这周的先付这周，欠租不变、照样算一次', () => {
	const s = { ...housed(), cash: 0 };
	const w1 = sleepTo(s, 7).state;
	const paid = sleepTo({ ...w1, cash: 1000 }, 14);
	assert.ok(paid.state.home);
	assert.equal(paid.state.rental.lease!.arrears, undefined);
	assert.equal(paid.state.cash, 1000 - 240);
	assert.match(paid.text, /补交了欠的房租 \$120，加上这周的 \$120，宽限期内付清，租约照常/);
	// 储蓄帮着补清
	const sav = { ...w1, cash: 0 };
	sav.holdings = savings(sav, 1000);
	const viaSav = sleepTo(sav, 14);
	assert.equal(viaSav.state.rental.lease!.arrears, undefined);
	assert.match(viaSav.text, /补交了欠的房租 \$120.*（其中 \$240 从高息储蓄里取）/);
	// 只够这周
	const part = sleepTo({ ...w1, cash: 150 }, 14);
	assert.deepEqual(part.state.rental.lease!.arrears, { owe: 120, missed: 2 });
	assert.equal(part.state.cash, 30);
	assert.match(part.text, /付了这周房租 \$120，但之前欠的还没补上/);
});

test('U5：欠着租搬走，押金先扣欠租；欠租算进周结算要付的、从净资产扣掉；今天页和住处卡讲清', () => {
	const s = { ...housed(), cash: 0 };
	const w1 = sleepTo(s, 7).state;
	assert.equal(leaseOwed(w1), 120);
	assert.equal(moveOutSplit(w1, 7).refund, 240 - 120);
	const left = leaveHome({ ...w1, cash: 0 });
	assert.ok(left.ok, left.msg);
	assert.equal(left.state.cash, 120, '押金扣掉欠租后退回');
	assert.equal(weeklyDue(w1).arrears, 120);
	assert.equal(weeklyDue(w1).total, weeklyDue({ ...w1, rental: { ...w1.rental, lease: { ...w1.rental.lease!, arrears: undefined } } }).total + 120);
	const clean = structuredClone(w1);
	Reflect.deleteProperty(clean.rental.lease!, 'arrears');
	assert.equal(netWorth(w1), netWorth(clean) - 120);
	const info = arrearsInfo(w1, 7)!;
	assert.equal(info.owe, 120);
	assert.equal(info.graceLeft, RENTAL.arrearsGrace - 1);
	assert.equal(info.due, 240);
	assert.match(info.text, /欠房租 \$120.*共 \$240.*还能宽限 1 次结算.*押金先抵欠租.*被收房记录/);
	const last = structuredClone(w1);
	last.rental.lease!.arrears = { owe: 240, missed: RENTAL.arrearsGrace };
	assert.match(arrearsInfo(last, 7)!.text, /最后一次宽限，再交不上房东就收房/);
	const todo = leaseTodos(w1, 7)[0];
	assert.equal(todo.key, 'arrears');
	assert.ok(todo.urgent);
	assert.equal(arrearsInfo(housed(), 0), null);
});

test('U5：被收房记录有有效期，过期后不再影响申请；旧存档按今天补日子', () => {
	const r = { markDays: [10] };
	assert.equal(activeMarks(r, 10), 1);
	assert.equal(activeMarks(r, 10 + RENTAL.markDays - 1), 1);
	assert.equal(activeMarks(r, 10 + RENTAL.markDays), 0, '满有效期不再算');
	assert.equal(marksClearDay(r, 50), 10 + RENTAL.markDays);
	assert.equal(marksClearDay(r, 10 + RENTAL.markDays), -1);
	assert.equal(RENTAL.markDays, 3 * 112, '真实规则 3 年，按游戏一年 112 天换算');
	const s = make({ clock: at(9, 400) });
	s.rental = { ...s.rental, marks: 1, markDays: [10] };
	assert.equal(oddsInput(s, home('room')).marks, 0, '申请成功率只算有效的');
	s.rental.markDays = [300];
	assert.equal(oddsInput(s, home('room')).marks, 1);
	// 清洗
	const c1 = cleanRental({ marks: 2 }, null, 50);
	assert.deepEqual(c1.markDays, [50, 50], '旧存档：从读档起算');
	const c2 = cleanRental({ marks: 1, markDays: [9, 3, 1e9, -1, 'x', 2.5] }, null, 50);
	assert.deepEqual(c2.markDays, [9], '只留合法的，按 marks 留最近的');
	const c3 = cleanRental({ marks: 3, markDays: [4] }, null, 50);
	assert.deepEqual(c3.markDays, [4, 50, 50], '旧代码期间新记的按今天补');
	assert.deepEqual(cleanRental(c3, null, 50), c3, '幂等');
	assert.deepEqual(cleanRental(null, null, 0).markDays, []);
});

test('U5：存档清洗欠租：钳住金额和次数，坏值丢掉，幂等；sanitizeState 往返不变', () => {
	const s = housed();
	const lease = s.rental.lease!;
	const h = { type: 'room', loc: 'perth' };
	const ok = cleanRental({ ...s.rental, lease: { ...lease, arrears: { owe: 120, missed: 1 } } }, h, 3, locs);
	assert.deepEqual(ok.lease!.arrears, { owe: 120, missed: 1 });
	const big = cleanRental({ ...s.rental, lease: { ...lease, arrears: { owe: 1e9, missed: 99 } } }, h, 3, locs);
	assert.deepEqual(big.lease!.arrears, { owe: lease.rent * (RENTAL.arrearsGrace + 1), missed: RENTAL.arrearsGrace });
	for (const bad of [null, 'x', { owe: -5 }, { owe: 'a', missed: 1 }, []]) {
		assert.equal(cleanRental({ ...s.rental, lease: { ...lease, arrears: bad } }, h, 3, locs).lease!.arrears, undefined, JSON.stringify(bad));
	}
	const st = structuredClone(s);
	st.rental.lease!.arrears = { owe: 120, missed: 2 };
	const once = sanitizeState(st, locs)!;
	assert.deepEqual(once.rental.lease!.arrears, { owe: 120, missed: 2 });
	assert.deepEqual(sanitizeState(once, locs), once, '幂等');
});

// ---------- U6 正常损耗不扣押金 ----------
test('U6：正常住着不产生可扣的损坏；只有故障不报修才累积；住满 30 周没坏东西押金全退', () => {
	const s = housed();
	const l = s.rental.lease!;
	for (let w = 1; w <= 30; w++) {
		l.fault = null;
		rentalWeek(s, w * 7);
		l.fault = null; // 每周都马上修好（不让随机故障进来）
	}
	assert.equal(l.dmg, 0, '正常居住不算损坏');
	assert.ok(l.wear >= 30, '旧字段照旧涨，给还不认识 dmg 的旧代码用');
	assert.deepEqual(damageClaim(l, 240), { amount: 0, prior: 0 });
	l.fault = { urgent: false, name: '门锁松了', since: 0, asked: -1 };
	rentalWeek(s, 31 * 7);
	assert.equal(l.dmg, RENTAL.wearUnreported, '不报修才算');
	l.fault = { urgent: false, name: '门锁松了', since: 0, asked: 200 };
	rentalWeek(s, 32 * 7);
	assert.equal(l.dmg, RENTAL.wearUnreported, '报了修就不再加');
	assert.equal(damageClaim(l, 240).amount, Math.round((240 * RENTAL.wearUnreported) / 100));
	assert.equal(startLease(1, home('room'), 'perth', 0, 'periodic').dmg, 0);
});

test('U6：旧存档没有 dmg：从 wear 里减掉住了几周的正常损耗来估；有 dmg 照用；幂等', () => {
	const s = housed();
	const lease = { ...s.rental.lease!, start: 0, wear: 25 };
	const h = { type: 'room', loc: 'perth' };
	Reflect.deleteProperty(lease, 'dmg');
	assert.equal(cleanRental({ ...s.rental, lease }, h, 70, locs).lease!.dmg, 25 - 10 * RENTAL.wearWeek, '住 10 周，正常损耗 10');
	assert.equal(cleanRental({ ...s.rental, lease: { ...lease, wear: 5 } }, h, 70, locs).lease!.dmg, 0, '不会是负数');
	assert.equal(cleanRental({ ...s.rental, lease: { ...lease, dmg: 7 } }, h, 70, locs).lease!.dmg, 7);
	const c = cleanRental({ ...s.rental, lease }, h, 70, locs);
	assert.deepEqual(cleanRental(c, h, 70, locs), c, '幂等');
});

// ---------- 对抗审查补的用例 ----------
test('U5 复核：欠着租搬走不记推荐人；出行预估算上欠租；没欠租住满照常记推荐人', () => {
	const s = { ...housed(), cash: 0 };
	const w1 = sleepTo(s, 7).state; // 欠 $120
	const day15 = { ...w1, clock: at(9, RENTAL.cleanDays + 1), cash: 0 };
	const owing = leaveHome(day15);
	assert.ok(owing.ok, owing.msg);
	assert.equal(owing.state.rental.refs, 0, '欠租走人不算干净退房');
	const clean = structuredClone(day15);
	Reflect.deleteProperty(clean.rental.lease!, 'arrears');
	const ok = leaveHome(clean);
	assert.ok(ok.ok, ok.msg);
	assert.equal(ok.state.rental.refs, 1, '没欠租照常记一条');
	// 出行预估：第一次结算要连欠租一起交
	const a = awayPreview(w1, 8, 0), b = awayPreview({ ...clean, clock: w1.clock }, 8, 0);
	assert.ok(a.settlements >= 1);
	assert.equal(a.weeklyDue - b.weeklyDue, 120);
	const none = awayPreview({ ...w1, nextWeek: 1000 }, 3, 0);
	assert.equal(none.settlements, 0);
	assert.equal(none.weeklyDue, 0, '离开期间没有结算就不算欠租');
});

test('U6 复核：旧存档 dmg 估算按住过的周数向上取整（偏向玩家）', () => {
	const s = housed();
	const lease = { ...s.rental.lease!, start: 0, wear: 25 };
	Reflect.deleteProperty(lease, 'dmg');
	// 第 64 天：已过 9 个整周加 1 天，可能已经结算过 10 次，按 10 周正常损耗减
	assert.equal(cleanRental({ ...s.rental, lease }, { type: 'room', loc: 'perth' }, 64, locs).lease!.dmg, 25 - 10 * RENTAL.wearWeek);
});
