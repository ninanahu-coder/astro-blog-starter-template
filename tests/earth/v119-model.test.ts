// v119：属性和公式向现实口径对齐的第一批（疾病、利率、出身）。依据见 docs/earth-game/health.md、banking.md、initial-stats.md 的 v119 说明
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { createCharacter, ORIGINS } from '../../src/game/core/character.ts';
import { programsAt } from '../../src/game/core/education.ts';
import { FINANCE, weeklyInterest } from '../../src/game/core/finance.ts';
import { careOutcome, illnessRisk, illnessTick, rxInTime, rxPending, startIllness } from '../../src/game/core/health.ts';
import { getAsset, priceOn, savingsRateOn } from '../../src/game/core/market.ts';
import { sickOn } from '../../src/game/core/npc-behavior.ts';
import { YEAR_DAYS } from '../../src/game/core/time.ts';
import { weatherOn } from '../../src/game/core/weather.ts';
import { getIndicator, indicatorOn } from '../../src/game/core/world.ts';
import { SAVINGS_SPREAD } from '../../src/game/data/assets.ts';
import { CARE, CONDITIONS, HEALTH, RX_PRICE } from '../../src/game/data/health.ts';
import { NPC_SICK } from '../../src/game/data/npc-behavior.ts';
import { NPCS } from '../../src/game/data/npcs.ts';
import { NEWS_TEXT, WORLD_FX } from '../../src/game/data/world.ts';
import { WA } from '../../src/game/data/wa.ts';
import { investCard } from '../../src/game/ui/invest.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const make = (over: Partial<PlayerState> = {}, origin = 'student'): PlayerState => ({
	...createCharacter({ id: 'v119-player', name: '测', avatar: '🧑', origin, region: 'wa', spawn: WA.spawn, seed: 7 }),
	needs: { hunger: 90, energy: 90, hygiene: 90, fun: 60, social: 90 },
	loc: 'perth', cash: 5000, clock: at(10, 5), nextWeek: 99999,
	...over,
});
const cond = (id: string) => CONDITIONS.find((c) => c.id === id)!;

test('流感（v119）：一个游戏年的期望次数落在现实一季的有症状感染率附近（约 8%–15%），风暴天不加流感', () => {
	const s = make();
	let flu = 0, cold = 0;
	for (let d = 0; d < YEAR_DAYS * 10; d++) {
		const r = illnessRisk(s, d);
		flu += r.flu ?? 0;
		cold += r.cold ?? 0;
	}
	flu /= 10; cold /= 10;
	assert.ok(flu > 0.08 && flu < 0.15, `每游戏年流感 ${flu.toFixed(3)} 次`);
	assert.ok(cold > 0.6 && cold < 1.6, `感冒没动：每游戏年 ${cold.toFixed(2)} 次`);
	// 同一个季节里，风暴天和晴天的流感概率一样
	let storm = -1, sunny = -1;
	for (let d = 0; d < 28 && (storm < 0 || sunny < 0); d++) {
		const w = weatherOn('perth', d).id;
		if (w === 'storm' && storm < 0) storm = d;
		if (w === 'sunny' && sunny < 0) sunny = d;
	}
	if (storm >= 0 && sunny >= 0) assert.equal(illnessRisk(s, storm).flu, illnessRisk(s, sunny).flu);
	assert.equal(HEALTH.weather.storm.flu, undefined);
	assert.ok(HEALTH.winterFlu > HEALTH.base.flu * 5, '流感集中在冬季');
});

test('发病倍率（v119）：看睡眠债，1 + 0.15 × 小时数，最多算 12 小时；精力低不再单独加倍', () => {
	const s = make();
	const base = illnessRisk(s, 3);
	assert.deepEqual(illnessRisk({ ...s, needs: { ...s.needs, energy: 0 } }, 3), base, '睡前精力见底但不欠觉');
	const withDebt = (debt: number) => illnessRisk({ ...s, rest: { ...s.rest, debt } }, 3).cold;
	assert.equal(withDebt(0), base.cold);
	assert.equal(withDebt(4), base.cold * 1.6);
	assert.ok(Math.abs(withDebt(0.5) - base.cold * (1 + HEALTH.debtMult * 0.5)) < 1e-12, '不到一小时的债也按比例算');
	assert.equal(withDebt(12), base.cold * (1 + 0.15 * 12));
	assert.equal(withDebt(40), withDebt(12), '封顶');
	assert.equal(withDebt(-5), base.cold, '负数按 0');
	assert.equal(HEALTH.debtMult, 0.15);
	assert.equal(HEALTH.debtCap, 12);
	const noRest = { ...s } as Record<string, unknown>;
	delete noRest.rest;
	assert.equal(illnessRisk(noRest as never, 3).cold, base.cold, '旧存档没有 rest：按不欠觉');
});

test('就医（v119）：感冒吃药、看医生都不缩短病程，药只让病中少掉一半额外的精力；流感的药 48 小时内吃才缩短 15%', () => {
	assert.deepEqual(cond('cold').care, { pharmacy: 1, gp: 1 });
	assert.equal(cond('flu').rx, 0.85);
	for (const k of ['gp', 'pharmacy', 'ed'] as const) assert.equal(cond('flu').care[k], 1, `流感 ${k} 本身不缩短`);
	const ill = (id: string, since: number, now: number, over: Partial<PlayerState> = {}) => {
		const s = make({ clock: since, cash: 500, ...over });
		startIllness(s, id, since);
		s.clock = now;
		return s;
	};
	// 感冒：药房不缩短
	const cold = ill('cold', at(0, 2), at(10, 2));
	const c1 = applyAction(cold, WA, { t: 'care', kind: 'pharmacy' });
	assert.ok(c1.ok, c1.msg);
	assert.equal(c1.state.illness!.until, cold.illness!.until, '病程不变');
	assert.doesNotMatch(c1.msg, /剩余病程 ×/);
	// 药缓解症状：同样病 10 小时，吃过药的少掉一半额外精力，健康掉得一样
	const drain = (care: string[]) => {
		const s = ill('cold', at(0, 2), at(0, 2), { needs: { hunger: 90, energy: 80, hygiene: 90, fun: 60, social: 90 }, health: 90 });
		s.illness = { ...s.illness!, care };
		const t0 = s.clock;
		s.clock = t0 + 600;
		illnessTick(s, t0, () => 0.99);
		return { energy: 80 - s.needs.energy, health: 90 - s.health };
	};
	const plain = drain([]), med = drain(['pharmacy']), rx = drain(['gp', 'rx']);
	for (const only of [['gp'], ['ed'], ['gp', 'ed']]) assert.ok(Math.abs(drain(only).energy - plain.energy) < 1e-9, `只去了 ${only.join('+')}、没买药：不减`);
	assert.ok(Math.abs(plain.energy - cond('cold').energyPerHour * 10) < 1e-9);
	assert.equal(HEALTH.reliefMult, 0.5, '更新日志和文档写的是「减半」');
	assert.ok(med.energy < plain.energy, '吃了药确实少掉');
	assert.ok(Math.abs(med.energy - plain.energy * HEALTH.reliefMult) < 1e-9, '买了药：额外掉的精力减半');
	assert.ok(Math.abs(rx.energy - plain.energy * HEALTH.reliefMult) < 1e-9, '按处方取的药也算');
	assert.equal(med.health, plain.health, '健康照掉');
	// 流感：发病 10 小时看 GP 再取药
	const flu = ill('flu', at(0, 2), at(10, 2));
	const g = applyAction(flu, WA, { t: 'care', kind: 'gp' }).state;
	assert.equal(g.illness!.until, flu.illness!.until, 'GP 不缩短');
	const leftBefore = g.illness!.until - g.clock;
	const early = applyAction(g, WA, { t: 'care', kind: 'pharmacy' });
	assert.ok(early.ok, early.msg);
	assert.match(early.msg, /剩余病程 ×0\.85/);
	assert.ok(early.state.illness!.until < g.illness!.until);
	assert.ok(Math.abs(early.state.illness!.until - early.state.clock - leftBefore * 0.85) <= 60);
	// 边界：正好 48 小时还算早，多一分钟就晚了
	const rxAt = (minutes: number) => {
		const s = ill('flu', at(0, 2), at(0, 2) + minutes);
		s.illness = { ...s.illness!, rx: true, care: ['gp'] };
		return careOutcome(s, 'pharmacy');
	};
	const onTime = rxAt(HEALTH.rxWindowMin);
	assert.equal(onTime.factor, 0.85);
	assert.equal(onTime.fillRx, true);
	assert.equal(onTime.listPrice, RX_PRICE);
	const late = rxAt(HEALTH.rxWindowMin + 1);
	assert.equal(late.factor, 1);
	assert.equal(late.fillRx, false, '过了窗口不按处方取：不收处方药的钱');
	assert.equal(late.listPrice, CARE.find((x) => x.id === 'pharmacy')!.fee, '按非处方药的价');
	assert.ok(late.notes.some((n) => /超过 48 小时/.test(n)), '晚了要写明原因');
	assert.equal(late.blocked, undefined, '还能买非处方药');
	assert.equal(HEALTH.rxWindowMin, 2880);
	// GP 那头：算上看病（90 分钟）和去药房（20 分钟）赶不上就不开处方
	const gpAt = (minutes: number) => careOutcome(ill('flu', at(0, 2), at(0, 2) + minutes), 'gp');
	const lead = CARE.find((x) => x.id === 'gp')!.minutes + CARE.find((x) => x.id === 'pharmacy')!.minutes;
	assert.equal(gpAt(HEALTH.rxWindowMin - lead).script, true, '刚好赶得上');
	const tooLate = gpAt(HEALTH.rxWindowMin - lead + 1);
	assert.equal(tooLate.script, false, '压着线开出来到药房已经过期：不开');
	assert.ok(tooLate.notes.some((n) => /来不及/.test(n)), '看病前就告诉玩家');
	assert.equal(gpAt(58 * 60).script, false);
	// 页面提示：处方还有用才提示去取
	const pend = ill('flu', at(0, 2), at(10, 2));
	pend.illness = { ...pend.illness!, rx: true, care: ['gp'] };
	assert.equal(rxPending(pend), true);
	assert.equal(rxPending({ ...pend, clock: at(0, 2) + HEALTH.rxWindowMin + 1 }), false);
	assert.equal(rxPending({ ...pend, illness: { ...pend.illness!, care: ['gp', 'pharmacy', 'rx'] } }), false);
	assert.equal(rxPending(make()), false);
	// 没有时间窗口的病（处方药不缩短病程的）不受影响
	assert.equal(rxInTime(pend, pend.illness!, { ...cond('flu'), rx: undefined }, 1e9), true);
	// 预览里写明药的作用，付钱之前就能看到
	const coldPh = careOutcome(ill('cold', at(0, 2), at(10, 2)), 'pharmacy');
	assert.ok(coldPh.notes.some((n) => n.includes(`额外掉的精力 ×${HEALTH.reliefMult}`) && n.includes('不会好得更快')), coldPh.notes.join('|'));
	const coldGp = careOutcome(ill('cold', at(0, 2), at(10, 2)), 'gp');
	assert.ok(coldGp.notes.some((n) => /感冒看医生不会好得更快/.test(n)), coldGp.notes.join('|'));
	const sprain = careOutcome(ill('sprain', at(0, 2), at(10, 2)), 'pharmacy');
	assert.ok(!sprain.notes.some((n) => /额外掉的精力/.test(n)), '扭伤病中不掉精力：不写这句');
	const taking = ill('cold', at(0, 2), at(10, 2));
	taking.illness = { ...taking.illness!, care: ['pharmacy'] };
	assert.ok(!careOutcome({ ...taking, health: 50 }, 'pharmacy').notes.some((n) => /额外掉的精力/.test(n)), '已经吃着药：不重复写');
});

test('NPC 病假（v119）：每游戏年约 3–5 天，冬天比夏天多但不到两倍', () => {
	assert.equal(NPC_SICK.maxDays, 3);
	assert.ok(NPC_SICK.rate.winter / NPC_SICK.rate.summer < 2 && NPC_SICK.rate.winter > NPC_SICK.rate.summer);
	let days = 0;
	const years = 8;
	for (const n of NPCS) for (let d = 0; d < YEAR_DAYS * years; d++) if (sickOn(n, d * 1440 + 600)) days++;
	const perYear = days / NPCS.length / years;
	assert.ok(perYear > 3 && perYear < 5, `每位每游戏年病 ${perYear.toFixed(2)} 天`);
});

test('房贷利率（v119）：年化 = 现金利率中心值 + 利差 = 6%', () => {
	assert.ok(Math.abs(FINANCE.weeklyRate * 52 - 0.06) < 1e-12);
	assert.ok(Math.abs(FINANCE.weeklyRate * 52 * 100 - (getIndicator('rate').center + WORLD_FX.mortgageSpread)) < 1e-9);
	assert.equal(weeklyInterest(63000), 73);
	assert.equal(weeklyInterest(63000, 0), 0);
});

test('高息储蓄（v119）：年利率 = 当天现金利率 − 1 个百分点，中心值时还是 3%；加息时存钱更划算；一个利率周期下来和固定 3% 差不多', () => {
	const cash = getIndicator('rate');
	assert.equal(SAVINGS_SPREAD, 1);
	assert.ok(Math.abs(cash.center - SAVINGS_SPREAD - 3) < 1e-9, '中心值时和原来固定的 3% 一样');
	let hi = 0, lo = 0;
	for (let d = 0; d < 2000; d++) {
		assert.ok(Math.abs(savingsRateOn(d) - Math.max(0, indicatorOn(cash, d) - 1) / 100) < 1e-12);
		assert.ok(savingsRateOn(d) >= 0);
		if (indicatorOn(cash, d) > indicatorOn(cash, hi)) hi = d;
		if (indicatorOn(cash, d) < indicatorOn(cash, lo)) lo = d;
	}
	assert.ok(savingsRateOn(hi) > 0.035 && savingsRateOn(lo) < 0.025, `利率要真的在动：${savingsRateOn(lo)} – ${savingsRateOn(hi)}`);
	const s = getAsset('savings')!;
	const step = (d: number) => Math.log(priceOn(s, 1, d) / priceOn(s, 1, d - 1));
	assert.ok(Math.abs(step(hi) - savingsRateOn(hi) / 365) < 1e-12);
	assert.ok(step(hi) > step(lo), '利率高的那天利息多');
	for (let d = 1; d < 400; d++) assert.ok(priceOn(s, 1, d) > priceOn(s, 1, d - 1), '只涨不跌');
	// 和旧公式（固定 3%）相比，前 2000 天里差不超过 1%
	for (const d of [112, 365, 448, 1000, 2000]) assert.ok(Math.abs(priceOn(s, 1, d) / Math.exp((0.03 * d) / 365) - 1) < 0.01, `第 ${d} 天`);
	// 页面显示当天的利率，不是写死的 3%
	const card = (day: number) => investCard(make({ clock: at(10, day) }));
	const pct = (day: number) => `现在年化 ${Math.round(savingsRateOn(day) * 1000) / 10}%`;
	assert.ok(card(hi).includes(pct(hi)), pct(hi));
	assert.ok(card(lo).includes(pct(lo)), pct(lo));
	assert.notEqual(pct(hi), pct(lo));
	for (const dir of ['up', 'down', 'hold'] as const) assert.match(NEWS_TEXT.rate[dir]!.effect, /储蓄/);
});

test('留学生开局带英语学历（v119），其他出身没有；可以直接报需要英语的正课', () => {
	for (const o of ORIGINS) {
		const c = createCharacter({ id: 'o-' + o.id, name: '测', avatar: '🧑', origin: o.id, region: 'wa', spawn: WA.spawn, seed: 1 });
		assert.deepEqual(c.certs, o.id === 'student' ? ['english'] : [], o.id);
	}
	const a = createCharacter({ id: 'a', name: '测', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 1 });
	a.certs.push('x');
	const b = createCharacter({ id: 'b', name: '测', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 1 });
	assert.deepEqual(b.certs, ['english'], '每个角色各有一份，不共用数组');
	// 开局自带的不算「考到第一张证书」；后来真考到一张才算
	const first = applyAction(make({ clock: at(10, 5) }), WA, { t: 'activity', id: 'rest' });
	assert.ok(first.ok, first.msg);
	assert.equal(first.state.tally.ms['ms-cert'], undefined, '留学生第一天不该点亮这个里程碑');
	const later = applyAction({ ...first.state, certs: ['english', 'rsa'] }, WA, { t: 'activity', id: 'rest' });
	assert.ok(later.ok, later.msg);
	assert.notEqual(later.state.tally.ms['ms-cert'], undefined, '考到别的证书照常点亮');
	const bpCert = applyAction({ ...make({ clock: at(10, 5) }, 'backpacker'), certs: ['english'] }, WA, { t: 'activity', id: 'rest' });
	assert.notEqual(bpCert.state.tally.ms['ms-cert'], undefined, '背包客自己读出来的英语学历算');
	const needsEnglish = (s: PlayerState) => programsAt(s, WA).filter((o) => o.program.needs?.includes('english'));
	const stu = needsEnglish(make({ clock: at(10, 5) }));
	const bp = needsEnglish(make({ clock: at(10, 5) }, 'backpacker'));
	assert.ok(stu.length > 0 && bp.length === stu.length);
	for (const o of stu) assert.doesNotMatch(o.blocked ?? '', /英语/, `留学生 ${o.program.id}`);
	for (const o of bp) assert.match(o.blocked ?? '', /英语/, `背包客 ${o.program.id} 仍要先上英语班`);
});
