// 第 25 批：金融资产（储蓄、指数基金、金条、虚拟币）。设计见 docs/earth-game/economy-design.md 第 11 节
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, parseAction, publicState } from '../../src/game/core/actions.ts';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { netWorth } from '../../src/game/core/engine.ts';
import { buyAsset, marketQuotes, sellAsset } from '../../src/game/core/invest.ts';
import { assetPrice, deriveMarketSeed, drawSavings, getAsset, holdingsValue, priceHistory, priceOn, savingsRateOn } from '../../src/game/core/market.ts';
import { FINANCE, repairRange } from '../../src/game/core/finance.ts';
import { PROPERTIES } from '../../src/game/data/properties.ts';
import { ASSET_MIN_TRADE, ASSETS, MARKET_DAYS_MAX } from '../../src/game/data/assets.ts';
import { WA } from '../../src/game/data/wa.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const make = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'market-player', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 2501 }),
	...over,
});
const locs = new Set(WA.locations.map((l) => l.id));
const asset = (id: string) => getAsset(id)!;

test('资产数据自洽：id 唯一、手续费 0–5%、波动率和起始价合法、虚拟币注明虚构', () => {
	assert.equal(new Set(ASSETS.map((a) => a.id)).size, ASSETS.length);
	for (const a of ASSETS) {
		assert.ok(a.fee >= 0 && a.fee <= 0.05, `${a.id} 手续费`);
		assert.ok(a.vol >= 0 && a.vol <= 1.5 && a.start > 0, `${a.id} 参数`);
		assert.ok(/^[a-z0-9-]{1,40}$/.test(a.id), `${a.id} 能通过动作校验`);
	}
	for (const a of ASSETS.filter((x) => x.kind === 'crypto')) assert.match(a.desc, /虚构/, '虚拟币要写明是虚构的');
	for (const a of ASSETS.filter((x) => x.vol > 0)) assert.ok(a.fee > 0, `${a.id} 会波动的资产必须有手续费，不然同日来回买卖没有成本`);
});

test('价格：第 0 天是起始价；同一种子同一天永远一样；不同种子走势不同', () => {
	const idx = asset('asx-index');
	assert.equal(priceOn(idx, 7, 0), idx.start);
	assert.equal(priceOn(idx, 7, 120), priceOn(idx, 7, 120));
	const a = [1, 2, 3, 4, 5].map((d) => priceOn(idx, 7, d));
	const b = [1, 2, 3, 4, 5].map((d) => priceOn(idx, 8, d));
	assert.notDeepEqual(a, b);
});

test('储蓄没有波动，按天复利', () => {
	const s = asset('savings');
	// v119：利率跟着现金利率走（savingsRateOn），和种子无关
	for (const d of [1, 30, 365]) {
		let log = 0;
		for (let i = 1; i <= d; i++) log += savingsRateOn(i) / 365;
		assert.ok(Math.abs(priceOn(s, 99, d) - s.start * Math.exp(log)) < 1e-9, `第 ${d} 天`);
		assert.equal(priceOn(s, 99, d), priceOn(s, 12345, d), '和种子无关');
	}
});

test('价格校准：一年的对数收益均值 ≈ drift − vol²/2，标准差 ≈ vol', () => {
	for (const def of ASSETS.filter((a) => a.vol > 0)) {
		const r = Array.from({ length: 600 }, (_, i) => Math.log(priceOn(def, 1000 + i, 365) / def.start));
		const mean = r.reduce((a, b) => a + b, 0) / r.length;
		const sd = Math.sqrt(r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1));
		const expect = def.drift - (def.vol * def.vol) / 2;
		assert.ok(Math.abs(mean - expect) < 4 * (def.vol / Math.sqrt(r.length)) + 0.005, `${def.id} 均值 ${mean.toFixed(3)}，应约 ${expect.toFixed(3)}`);
		assert.ok(Math.abs(sd / def.vol - 1) < 0.15, `${def.id} 标准差 ${sd.toFixed(3)}，应约 ${def.vol}`);
	}
});

test('价格只算到 MARKET_DAYS_MAX 天，之后不变', () => {
	const coin = asset('emu-coin');
	assert.equal(priceOn(coin, 5, MARKET_DAYS_MAX + 1000), priceOn(coin, 5, MARKET_DAYS_MAX));
	assert.equal(priceOn(coin, 5, -3), coin.start);
});

test('走势：最近 n 天，最后一个是今天', () => {
	const s = make({ clock: 40 * 1440 + 600 });
	const idx = asset('asx-index');
	const h = priceHistory(s, idx, 30);
	assert.equal(h.length, 30);
	assert.equal(h[29], assetPrice(s, idx));
	assert.equal(priceHistory(make(), idx, 30).length, 1, '开局第 0 天只有一个点');
});

test('买入：扣现金、按手续费后的金额换份数、记成本、花 10 分钟；不修改入参', () => {
	const s = make({ cash: 1000 });
	const before = JSON.stringify(s);
	const idx = asset('asx-index');
	const r = buyAsset(s, WA, 'asx-index', 400);
	assert.ok(r.ok, r.msg);
	assert.equal(JSON.stringify(s), before);
	assert.equal(r.state.cash, 600);
	assert.ok(Math.abs(r.state.holdings['asx-index'].units - (400 * (1 - idx.fee)) / assetPrice(s, idx)) < 1e-9);
	assert.equal(r.state.holdings['asx-index'].cost, 400);
	assert.equal(r.state.clock, s.clock + 10);
});

test('买入被拒：事件未处理、没有这种资产、低于最低额、现金不够', () => {
	assert.equal(buyAsset(make({ cash: 1000, pending: { eventId: 'x' } }), WA, 'gold', 100).ok, false);
	assert.equal(buyAsset(make({ cash: 1000 }), WA, 'nope', 100).ok, false);
	assert.equal(buyAsset(make({ cash: 1000 }), WA, 'gold', ASSET_MIN_TRADE - 1).ok, false);
	assert.equal(buyAsset(make({ cash: 50 }), WA, 'gold', 100).ok, false);
	assert.equal(sellAsset(make(), WA, 'gold', 100).ok, false, '没有持仓不能卖');
});

test('同一天买了马上全卖：有手续费的一定亏，储蓄不赚不亏', () => {
	for (const def of ASSETS) {
		const s = make({ cash: 5000 });
		const bought = buyAsset(s, WA, def.id, 1000).state;
		const sold = sellAsset(bought, WA, def.id, 1e9).state;
		assert.equal(sold.holdings[def.id], undefined, `${def.id} 全卖后清掉持仓`);
		// 买卖各收一次手续费：到手 = 1000 × (1 − fee)²，向下取整
		const expect = 4000 + Math.floor(1000 * (1 - def.fee) ** 2 + 1e-9);
		assert.ok(Math.abs(sold.cash - expect) <= 1, `${def.id} 来回一趟应剩约 $${expect}，实际 $${sold.cash}`);
		if (def.fee > 0) assert.ok(sold.cash < 5000, `${def.id} 来回一趟应该亏，实际剩 $${sold.cash}`);
		else assert.ok(sold.cash <= 5000 && sold.cash >= 4999, `${def.id} 来回一趟不赚不亏，实际 $${sold.cash}`);
	}
});

test('卖出一部分：份数和成本按比例减少，到手 = 市值 × (1 − 手续费)', () => {
	const gold = asset('gold');
	const bought = buyAsset(make({ cash: 5000 }), WA, 'gold', 2000).state;
	const h = bought.holdings.gold;
	const price = assetPrice(bought, gold);
	const r = sellAsset(bought, WA, 'gold', 500);
	assert.ok(r.ok, r.msg);
	const share = 500 / price / h.units;
	assert.ok(Math.abs(r.state.holdings.gold.units - h.units * (1 - share)) < 1e-9);
	assert.ok(Math.abs(r.state.holdings.gold.cost - h.cost * (1 - share)) < 1e-6);
	assert.equal(r.state.cash, bought.cash + Math.floor(500 * (1 - gold.fee)), '卖出价值 $500，到手扣手续费');
});

test('drawSavings：现金不够时从高息储蓄取差额；够了不动；储蓄不够全取；别的资产不碰；不掷骰子不花时间', () => {
	const hold = (units: number) => ({ savings: { units, cost: units } });
	// 第 0 天储蓄单价正好是 1
	const a = make({ cash: 100, holdings: hold(1000) });
	const t0 = structuredClone(a.tally);
	assert.equal(drawSavings(a, 300), 200);
	assert.equal(a.cash, 300);
	assert.ok(Math.abs(a.holdings.savings.units - 800) < 1e-9 && Math.abs(a.holdings.savings.cost - 800) < 1e-9);
	assert.equal((a.tally.in.other ?? 0) - (t0.in.other ?? 0), 200, '取出的钱记「其他」收入，和手动卖储蓄一致');
	// 现金已够、need 为 0 或负数：什么都不变
	for (const need of [50, 100, 0, -5, NaN]) {
		const b = make({ cash: 100, holdings: hold(1000) });
		const before = structuredClone(b);
		assert.equal(drawSavings(b, need), 0, `need ${need}`);
		assert.deepEqual(b, before);
	}
	// 储蓄不够：全取，删掉这一项
	const c = make({ cash: 0, holdings: { ...hold(50), gold: { units: 1, cost: 140 } } });
	assert.equal(drawSavings(c, 300), 50);
	assert.equal(c.cash, 50);
	assert.deepEqual(c.holdings, { gold: { units: 1, cost: 140 } });
	// 正好取光
	const c2 = make({ cash: 0, holdings: hold(300) });
	assert.equal(drawSavings(c2, 300), 300);
	assert.ok(!('savings' in c2.holdings) && c2.cash === 300);
	// 只有别的资产：不强卖（有手续费和波动，强卖会让玩家亏）
	const d = make({ cash: 0, holdings: { 'asx-index': { units: 10, cost: 1000 }, gold: { units: 5, cost: 700 }, 'emu-coin': { units: 9, cost: 450 } } });
	const dBefore = structuredClone(d);
	assert.equal(drawSavings(d, 300), 0);
	assert.deepEqual(d, dBefore);
	// 不到 $1 的储蓄零头：取不出钱，也不删
	const e = make({ cash: 0, holdings: hold(0.4) });
	assert.equal(drawSavings(e, 300), 0);
	assert.deepEqual(e.holdings, hold(0.4));
	// 不掷骰子、不花时间、不写日志
	const f = make({ cash: 0, holdings: hold(1000) });
	const { seed, clock } = f, logs = f.journal.length;
	drawSavings(f, 123);
	assert.deepEqual([f.seed, f.clock, f.journal.length], [seed, clock, logs]);
	// 单价不是 1 的日子：现金一侧分毫不差，取出的总是整数；市值向下取整，剩余市值和「原市值 − 取出额」最多差 $1（浮点）
	let off = 0;
	for (let day = 1; day < 400; day += 7) for (const [cash0, need] of [[4865, 540], [1234, 77], [20000, 19999], [333, 1]] as const) {
		const bought = buyAsset(make({ cash: cash0, clock: day * 1440 + 600, nextWeek: 9999 }), WA, 'savings', cash0).state;
		const worth = holdingsValue(bought);
		const got = drawSavings(bought, need);
		assert.equal(got, Math.min(need, worth), `第 ${day} 天 ${cash0}/${need}`);
		assert.equal(bought.cash, got);
		const gap = worth - got - holdingsValue(bought);
		assert.ok(Math.abs(gap) <= 1, `第 ${day} 天 ${cash0}/${need}：差 ${gap}`);
		off += Math.abs(gap);
	}
	assert.ok(off > 0, '这组数据里确实有差 $1 的情况（没有的话上面的容差该收紧）');
});

test('租客报修：现金不够先从高息储蓄取，不能靠把现金存进储蓄躲掉', () => {
	const flat = PROPERTIES.find((p) => p.id === 'perth-apartment')!;
	const [lo, hi] = repairRange(flat);
	assert.ok(lo > flat.rentIncome, '前提：维修费下限比一周租金高，现金 0 时光靠当周租金付不起');
	const week = (seed: number, holdings: PlayerState['holdings']) => {
		const s = make({
			seed, cash: 0, holdings, clock: 6 * 1440 + 20 * 60, nextWeek: 7,
			needs: { hunger: 90, energy: 90, hygiene: 90, fun: 90, social: 90 },
			properties: [{ id: flat.id, loan: 0, rented: true, missed: 0 }],
		});
		const r = applyAction(s, WA, { t: 'activity', id: 'sleep-shelter' });
		assert.ok(r.ok, r.msg);
		const line = r.state.journal.map((j) => j.text).find((x) => x.includes('租客报修'));
		return { s, state: r.state, line, cost: line ? Number(/花了 \$(\d+)/.exec(line)![1]) : 0 };
	};
	let hit = 0;
	for (let seed = 1; seed < 400 && hit < 5; seed++) {
		const none = week(seed, {});
		if (!none.line) continue;
		hit++;
		assert.ok(none.cost < lo, `没有储蓄：和以前一样先付能付的（最多是当周租金），实际 ${none.cost}`);
		assert.doesNotMatch(none.line, /高息储蓄/);
		const w = week(seed, { savings: { units: 100_000, cost: 100_000 } });
		assert.ok(w.line, '有没有储蓄不影响掷骰子：同一个种子照样报修');
		assert.ok(w.cost >= lo && w.cost <= hi, `维修费应在 ${lo}–${hi}，实际 ${w.cost}`);
		const drawn = Number(/其中 \$(\d+) 从高息储蓄里取/.exec(w.line)?.[1] ?? 0);
		assert.ok(drawn > 0 && drawn <= w.cost, w.line);
		// v117：同一次结算里物业费不够也从储蓄取，统计按整次结算取出的总数对
		const drawnAll = w.state.journal.map((j) => Number(/其中 \$(\d+) 从高息储蓄里取/.exec(j.text)?.[1] ?? 0)).reduce((a, b) => a + b, 0);
		assert.equal(w.state.seed, none.state.seed, '掷骰子的次数不变');
		// 生涯统计：取出的记「其他」收入，不能混进「住房」把维修费抵掉
		assert.equal((w.state.tally.in.other ?? 0) - (w.s.tally.in.other ?? 0), drawnAll);
		assert.ok((w.state.tally.out.housing ?? 0) - (none.state.tally.out.housing ?? 0) >= drawnAll - 1, '「住房」支出比没储蓄时多记取出的数');
	}
	assert.ok(hit > 0, `399 个种子里应至少有一周报修（概率 ${FINANCE.repairChance}）`);
});

test('净资产算上持仓（按今天的卖出到手价）；报价列表对得上', () => {
	const s = buyAsset(make({ cash: 3000 }), WA, 'emu-coin', 1000).state;
	assert.ok(holdingsValue(s) > 0);
	assert.equal(netWorth(s) - netWorth({ ...s, holdings: {} }), holdingsValue(s));
	const q = marketQuotes(s).find((x) => x.asset.id === 'emu-coin')!;
	assert.equal(q.value, holdingsValue(s));
	assert.equal(q.sellBlocked, undefined);
	assert.equal(marketQuotes(s).find((x) => x.asset.id === 'gold')!.sellBlocked, '没有持仓');
});

test('动作协议：校验形状，经 applyAction 结算', () => {
	assert.deepEqual(parseAction({ t: 'asset', op: 'buy', id: 'gold', amount: 100 }), { t: 'asset', op: 'buy', id: 'gold', amount: 100 });
	for (const bad of [{ t: 'asset', op: 'hold', id: 'gold', amount: 1 }, { t: 'asset', op: 'buy', id: 'GOLD!', amount: 1 }, { t: 'asset', op: 'sell', id: 'gold', amount: -5 }, { t: 'asset', op: 'buy', id: 'gold', amount: Infinity }, { t: 'asset', op: 'buy', id: 'gold' }]) {
		assert.equal(parseAction(bad), null, JSON.stringify(bad));
	}
	const r = applyAction(make({ cash: 500 }), WA, { t: 'asset', op: 'buy', id: 'savings', amount: 200 });
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.cash, 300);
});

test('行情种子：创建时派生，不发给客户端；存档校验补旧存档、丢掉坏持仓', () => {
	const s = make();
	assert.equal(s.marketSeed, deriveMarketSeed(2501));
	assert.notEqual(s.marketSeed, s.seed);
	assert.equal(publicState(s).marketSeed, 0);
	const raw = JSON.parse(JSON.stringify({ ...s, holdings: { gold: { units: 3, cost: 400 }, nope: { units: 5, cost: 1 }, 'emu-coin': { units: -2, cost: 9 } } })) as Record<string, unknown>;
	const clean = sanitizeState(raw, locs)!;
	assert.deepEqual(clean.holdings, { gold: { units: 3, cost: 400 } });
	assert.equal(clean.marketSeed, s.marketSeed);
	const old = { ...raw };
	Reflect.deleteProperty(old, 'marketSeed');
	Reflect.deleteProperty(old, 'holdings');
	const migrated = sanitizeState(old, locs)!;
	assert.deepEqual(migrated.holdings, {});
	assert.equal(migrated.marketSeed, deriveMarketSeed(s.seed));
	assert.equal(sanitizeState({ ...raw, marketSeed: -1 }, locs)!.marketSeed, deriveMarketSeed(s.seed), '坏的行情种子按随机种子重新派生');
});
