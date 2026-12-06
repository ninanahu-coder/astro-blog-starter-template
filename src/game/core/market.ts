// 行情：每种资产的价格是一条几何随机游走，按游戏日逐日生成。纯函数。
//
// 设计（参考 GitHub 上开源游戏的做法，只借机制）：
//   - bitburner-official/bitburner-src 的 src/StockMarket：每只股票有自己的波动率、买卖价差和手续费，价格随机游走
//   - OpenTTD/OpenTTD 的 src/economy.cpp：物价和收入分开通胀、贷款按月计息
//
// 价格 = 起始价 × exp(Σ 每天的 (μ − σ²/2) + σ·z)，μ、σ 是把年化 drift / vol 折到一天（÷365、÷√365），z 是标准正态随机数。
// z 来自 (行情种子, 资产, 天) 的哈希，不消耗 state.seed：同一个玩家同一天看到的价格永远一样，别的随机结果也不受影响。
// 行情种子不发给客户端，所以玩家没法从前端代码推算明天的价格。
// v106：行情种子只有 32 位，能从发给客户端的行情价穷举出来。有密钥的存档（state.rngKey，见 prf.ts）从 rngDay 的后一天起改用带密钥的 z，
// rngDay 及以前仍按旧算法：老玩家已经看过的历史价格不变，走势在换算法那天不断档。
import { ASSETS, MARKET_DAYS_MAX, QUOTE_DAYS, SAVINGS_SPREAD } from '../data/assets.ts';
import { getIndicator, indicatorOn } from './world.ts';
import { keyOf, prf32, PRF_MARKET } from './prf.ts';
import { tallyCash } from './tally.ts';
import { dayOf } from './time.ts';
import type { AssetDef, PlayerState } from './types.ts';

export const getAsset = (id: string): AssetDef | undefined => ASSETS.find((a) => a.id === id);

/** 32 位整数混合（murmur3 的 fmix32） */
function mix(h: number): number {
	h ^= h >>> 16;
	h = Math.imul(h, 0x85ebca6b);
	h ^= h >>> 13;
	h = Math.imul(h, 0xc2b2ae35);
	h ^= h >>> 16;
	return h >>> 0;
}

function strHash(s: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
	return h >>> 0;
}

/** (0, 1) 之间的均匀随机数 */
const uniform = (seed: number, asset: number, day: number, k: number) => (mix(mix(mix(seed ^ asset) + day) ^ (k * 0x9e3779b9)) + 0.5) / 4294967296;

/** 行情密钥：key = 存档的 rngKey，from = 从哪一天之后才用它（那天及以前按旧算法） */
export interface MarketKey {
	key: string;
	from: number;
}

/** 这份存档的行情密钥；没有密钥（旧存档、模拟、客户端）返回 undefined */
export function marketKeyOf(state: Pick<PlayerState, 'rngKey' | 'rngDay'>): MarketKey | undefined {
	const key = keyOf(state);
	return key ? { key, from: Math.max(0, Math.floor(Number(state.rngDay) || 0)) } : undefined;
}

/** 标准正态随机数（Box–Muller）。带 key 时两个均匀数来自带密钥的函数 */
export function shock(seed: number, assetId: string, day: number, key = ''): number {
	const a = strHash(assetId);
	const u1 = key ? (prf32(key, seed, a, day, PRF_MARKET ^ 1) + 0.5) / 4294967296 : uniform(seed, a, day, 1);
	const u2 = key ? (prf32(key, seed, a, day, PRF_MARKET ^ 2) + 0.5) / 4294967296 : uniform(seed, a, day, 2);
	return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** 由服务端随机种子派生行情种子（创建角色、旧存档补字段时用） */
export const deriveMarketSeed = (seed: number) => mix((seed ^ 0x5bd1e995) >>> 0);

// 对数价格的缓存：同一个 (种子, 资产) 只算一遍，往后按需延长。服务器会同时服务很多玩家，条目多了整体清空
const cache = new Map<string, number[]>();
const CACHE_MAX = 512;

/** 高息储蓄第 day 天的年利率（小数）：现金利率减利差，不会是负的（v119） */
export const savingsRateOn = (day: number) => Math.max(0, indicatorOn(getIndicator('rate'), day) - SAVINGS_SPREAD) / 100;

function logLevels(seed: number, def: AssetDef, upTo: number, mk?: MarketKey): number[] {
	const key = mk ? `${seed}:${def.id}:${mk.key}:${mk.from}` : `${seed}:${def.id}`;
	let arr = cache.get(key);
	if (!arr) {
		if (cache.size >= CACHE_MAX) cache.clear();
		arr = [Math.log(def.start)];
		cache.set(key, arr);
	}
	const mu = def.drift / 365;
	const sigma = def.vol / Math.sqrt(365);
	while (arr.length <= upTo) {
		const d = arr.length;
		if (def.kind === 'cash') {
			arr.push(arr[d - 1] + savingsRateOn(d) / 365); // 储蓄：按当天的利率连续计息，和种子无关
			continue;
		}
		arr.push(arr[d - 1] + mu - (sigma * sigma) / 2 + (sigma ? sigma * shock(seed, def.id, d, mk && d > mk.from ? mk.key : '') : 0));
	}
	return arr;
}

/** 某个行情种子下，某资产第 day 天的单价（不四舍五入，展示时自己取整）。mk：这份存档的行情密钥（marketKeyOf） */
export function priceOn(def: AssetDef, seed: number, day: number, mk?: MarketKey): number {
	const d = Math.max(0, Math.min(MARKET_DAYS_MAX, Math.floor(day)));
	if (d === 0) return def.start; // exp(log(x)) 有浮点误差，第 0 天直接给起始价
	return Math.exp(logLevels(seed >>> 0, def, d, mk)[d]);
}

/**
 * 玩家此刻看到的单价。
 * 客户端拿到的存档没有行情种子（publicState 清零了），而是带着服务端算好的 quotes：有 quotes 就用它的最后一个价。
 * 服务端的存档永远没有 quotes（只有 publicState 的副本里有），所以结算一定按行情种子算。
 */
export function assetPrice(state: PlayerState, def: AssetDef): number {
	const q = state.quotes?.[def.id];
	return q?.length ? q[q.length - 1] : priceOn(def, state.marketSeed, dayOf(state.clock), marketKeyOf(state));
}

/** 发给客户端的行情：每种资产最近 QUOTE_DAYS 天的价格（含今天，从早到晚），保留 6 位有效数字 */
export function marketView(state: PlayerState): Record<string, number[]> {
	const plain = { ...state, quotes: undefined };
	return Object.fromEntries(ASSETS.map((def) => [def.id, priceHistory(plain, def, QUOTE_DAYS).map((p) => Number(p.toPrecision(6)))]));
}

/** 最近 n 天的价格（含今天，从早到晚），界面画走势用 */
export function priceHistory(state: PlayerState, def: AssetDef, n: number): number[] {
	const q = state.quotes?.[def.id];
	if (q?.length) return q.slice(-n);
	const today = dayOf(state.clock);
	const out: number[] = [];
	const mk = marketKeyOf(state);
	for (let d = Math.max(0, today - n + 1); d <= today; d++) out.push(priceOn(def, state.marketSeed, d, mk));
	return out;
}

/** 卖出一部分持仓的到手金额：市值 × (1 − 手续费)，取整 */
export const sellValue = (def: AssetDef, units: number, price: number) => Math.floor(units * price * (1 - def.fee));

/** 全部持仓按今天价格卖掉能拿到的钱（计入净资产） */
export function holdingsValue(state: PlayerState): number {
	let sum = 0;
	for (const [id, h] of Object.entries(state.holdings)) {
		const def = getAsset(id);
		if (def && h.units > 0) sum += sellValue(def, h.units, assetPrice(state, def));
	}
	return sum;
}

/** 从某项持仓里减掉 units 份，成本按比例减；all 时把这一项整个删掉。原地修改（state 必须是 clone 出来的）。卖出和自动取储蓄共用 */
export function cutHolding(state: PlayerState, id: string, units: number, all: boolean) {
	const h = state.holdings[id];
	if (!h) return;
	if (all) {
		state.holdings = Object.fromEntries(Object.entries(state.holdings).filter(([k]) => k !== id));
		return;
	}
	const held = h.units;
	h.cost = h.cost * (1 - units / held);
	h.units = held - units;
}

/**
 * 现金不够付 need 时，从高息储蓄里取出差额，返回取了多少（整数）。原地修改（state 必须是 clone 出来的）。
 * 不花时间、不掷骰子、不写日志。只动储蓄：它没有手续费也不会跌；别的资产强卖会让玩家亏，属于惩罚，不碰。
 * 取出的钱在生涯统计里记成「其他」收入，和玩家自己先卖储蓄再付钱记的一样，这样随后的那笔扣款才会按足额记进支出。
 * 部分取出后，剩余持仓的市值（向下取整）可能因浮点误差比「原市值 − 取出额」少 $1，和手动卖出一部分的情况相同。
 */
/** 高息储蓄现在全取能到手多少（只读；储蓄有手续费时按 0 算，和 drawSavings 同一口径） */
export function savingsAvailable(state: PlayerState): number {
	const def = getAsset('savings');
	const h = state.holdings?.savings;
	if (!def || def.fee !== 0 || !h || !(h.units > 0)) return 0;
	return Math.max(0, sellValue(def, h.units, assetPrice(state, def)));
}

export function drawSavings(state: PlayerState, need: number): number {
	const short = Math.ceil(need - state.cash);
	if (!(short > 0)) return 0;
	const def = getAsset('savings');
	const h = state.holdings?.savings;
	// fee !== 0：以后谁给储蓄加了手续费，这里自动失效，不会悄悄亏玩家的钱
	if (!def || def.fee !== 0 || !h || !(h.units > 0)) return 0;
	const price = assetPrice(state, def);
	const total = sellValue(def, h.units, price); // 全取能到手多少
	if (!(total > 0)) return 0;
	const all = short >= total;
	const got = all ? total : short;
	cutHolding(state, 'savings', got / price, all);
	state.cash += got;
	tallyCash(state, 'other', got);
	return got;
}

/**
 * 从高息储蓄里取出最多 want 元，返回实取多少（整数），加进现金（第二十六轮 U4：违约满几周后银行强制扣还用）。
 * 和 drawSavings 同一口径：不花时间、不写日志，只动没有手续费的储蓄；取出的钱在生涯统计里记成「其他」收入，调用方随后把它当支出扣掉。
 */
export function takeSavings(state: PlayerState, want: number): number {
	const n = Math.floor(want);
	if (!(n > 0)) return 0;
	const def = getAsset('savings');
	const h = state.holdings?.savings;
	if (!def || def.fee !== 0 || !h || !(h.units > 0)) return 0;
	const price = assetPrice(state, def);
	const total = sellValue(def, h.units, price);
	if (!(total > 0)) return 0;
	const all = n >= total;
	const got = all ? total : n;
	cutHolding(state, 'savings', got / price, all);
	state.cash += got;
	tallyCash(state, 'other', got);
	return got;
}
