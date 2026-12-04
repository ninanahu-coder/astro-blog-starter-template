// 世界事件 · 对你的影响（第 2 期界面）：把宏观行情翻译成「这对我意味着什么」。纯函数，只读存档。
// 单独成文件：要用租房（rental.ts）、财务和每周开销，而这些模块本身 import 了 world.ts，放进 world.ts 会循环引用。
import { settleDay } from './attributes.ts';
import { weeklyInterest } from './finance.ts';
import { rentDue } from './rental.ts';
import { dayOf } from './time.ts';
import type { PlayerState } from './types.ts';
import { careerPayMult, fuelMult, getIndicator, indicatorOn, loanRateMult, miningHiring, rentOn, type WorldNews } from './world.ts';
import { HOMES } from '../data/housing.ts';
import { PROPERTIES } from '../data/properties.ts';
import { VEHICLES } from '../data/vehicles.ts';
import { MINING_CAREERS, type IndicatorId } from '../data/world.ts';

export type ImpactKey = 'rent' | 'loan' | 'income' | 'fuel' | 'mining';

export interface WorldImpact {
	key: ImpactKey;
	/** 哪个指标引起的 */
	from: IndicatorId;
	/** 对玩家是好事（省钱/多赚）、坏事，还是只是告知 */
	tone: 'good' | 'bad' | 'info';
	text: string;
}

/** 新闻和影响的对应：这条新闻的指标影响了你哪一项 */
const NEWS_KEYS: Record<IndicatorId, ImpactKey[]> = { rate: ['loan'], oil: ['fuel'], mining: ['mining'], rent: ['rent', 'income'], house: [], fx: [] };

const pct = (m: number) => Math.round((m - 1) * 100);
const signed = (n: number) => `${n > 0 ? '+' : '−'}${Math.abs(n)}%`;

/**
 * 行情对这个玩家的影响，按「钱多钱少」从大到小排。没有影响的项不列（没租房就不说房租）。
 * 房租、房贷、出租收入按下一个结算日（和结算一致）；路费、工资按今天。
 */
export function worldImpacts(state: PlayerState): WorldImpact[] {
	const today = dayOf(state.clock);
	const day = settleDay(state);
	const out: (WorldImpact & { weight: number })[] = [];

	// 房租：签了租约的按租约，不跟行情（告诉玩家「行情跌了也不影响你」，免得以为算错了）
	const home = state.home && !state.home.owned ? HOMES.find((h) => h.id === state.home!.type) : undefined;
	if (home) {
		const l = state.rental.lease;
		const leased = !!l && l.home === home.id && l.loc === state.home!.loc;
		const market = rentOn(home.rentWeek, day);
		const diff = market - home.rentWeek;
		if (leased) {
			if (diff) out.push({ key: 'rent', from: 'rent', tone: 'info', weight: Math.abs(diff), text: `你签了租约，房租按合同 $${rentDue(state, home, day)}/周；租金行情${diff > 0 ? '涨' : '跌'}了也不影响你` });
		} else if (diff) {
			out.push({ key: 'rent', from: 'rent', tone: diff > 0 ? 'bad' : 'good', weight: Math.abs(diff), text: `这周房租 $${market}，比标价${diff > 0 ? '贵' : '省'} $${Math.abs(diff)}` });
		}
	}

	// 房贷：每周利息比「中心利率」多付或少付多少
	const mult = loanRateMult(day);
	let extra = 0;
	for (const p of state.properties) if (p.loan > 0) extra += weeklyInterest(p.loan, mult) - weeklyInterest(p.loan);
	if (extra) {
		const rate = indicatorOn(getIndicator('rate'), day).toFixed(2);
		out.push({ key: 'loan', from: 'rate', tone: extra > 0 ? 'bad' : 'good', weight: Math.abs(extra), text: `房贷利息每周${extra > 0 ? '多' : '少'}付 $${Math.abs(extra)}（现金利率 ${rate}%）` });
	}

	// 出租收入
	let income = 0;
	for (const p of state.properties) {
		const def = p.rented ? PROPERTIES.find((d) => d.id === p.id) : undefined;
		if (def) income += rentOn(def.rentIncome, day) - def.rentIncome;
	}
	if (income) out.push({ key: 'income', from: 'rent', tone: income > 0 ? 'good' : 'bad', weight: Math.abs(income), text: `出租收入每周${income > 0 ? '多' : '少'} $${Math.abs(income)}` });

	// 路费：有车说自驾，没车说长途巴士和机票（公交、火车、渡轮按真实票价，不跟油价）
	const car = state.vehicle !== 'none' && VEHICLES.some((v) => v.id === state.vehicle);
	const fp = pct(fuelMult(today, car ? 'road' : 'bus'));
	if (fp) out.push({ key: 'fuel', from: 'oil', tone: fp > 0 ? 'bad' : 'good', weight: Math.abs(fp), text: car ? `自驾油费 ${signed(fp)}` : `长途巴士和机票 ${signed(fp)}` });

	// 矿业：在矿上干活的说工资；矿区出身、还没矿上工作的说招不招人
	const miner = !!state.job && MINING_CAREERS.includes(state.job.career);
	if (miner) {
		const mp = pct(careerPayMult(state.job!.career, today));
		if (mp) out.push({ key: 'mining', from: 'mining', tone: mp > 0 ? 'good' : 'bad', weight: Math.abs(mp) * 3, text: `矿上工资 ${signed(mp)}` });
	} else if (state.origin === 'fifo' && !miningHiring(today)) {
		out.push({ key: 'mining', from: 'mining', tone: 'bad', weight: 50, text: '矿业降温，矿上暂停招新人' });
	}

	return out.sort((a, b) => b.weight - a.weight).map(({ weight: _w, ...x }) => x);
}

/** 这条新闻和你有关吗（它的指标影响了你列出来的某一项） */
export const newsTouches = (news: WorldNews, impacts: WorldImpact[]) => impacts.some((i) => NEWS_KEYS[news.id].includes(i.key));

/** 今天页摘要行的一句话：最要紧的两项影响；没有影响时写最新一条新闻的标题 */
export function impactDigest(impacts: WorldImpact[], latest: WorldNews | undefined): string {
	if (impacts.length) return impacts.slice(0, 2).map((i) => i.text).join(' · ');
	return latest ? `${latest.title}，对你影响不大` : '行情平稳';
}
