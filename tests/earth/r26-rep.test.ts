// 第二十六轮体检 U11（方案 A）：声望等级给机制加成——租房申请、熟客折扣、限等级体验，以及成长页的加成卡
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCharacter } from '../../src/game/core/character.ts';
import { doExperience, experiencesAt, oddsInput, shopAt } from '../../src/game/core/engine.ts';
import { costMult, level, levelInfo } from '../../src/game/core/attributes.ts';
import { expLevelBlocked, expLevelTag, isRegularAt, levelPerks, nextPerkStep, perkLines, perksAtLevel, regularDiscount, tierAt } from '../../src/game/core/perks.ts';
import { applyOdds, oddsFactors, type OddsInput } from '../../src/game/core/rental.ts';
import { buyPrice } from '../../src/game/core/shop.ts';
import { groceryPrice } from '../../src/game/core/cooking.ts';
import { perkCard, stampsBetween } from '../../src/game/ui/growth.ts';
import { handoffFor } from '../../src/game/ui/handoff.ts';
import { PERK_TIERS, REGULAR_VISITS } from '../../src/game/data/perks.ts';
import { EXPERIENCES } from '../../src/game/data/experiences.ts';
import { INGREDIENTS } from '../../src/game/data/cooking.ts';
import { ITEMS } from '../../src/game/data/items.ts';
import { HOMES } from '../../src/game/data/housing.ts';
import { ODDS } from '../../src/game/data/rental.ts';
import { WA } from '../../src/game/data/wa.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const make = (over: Partial<PlayerState> = {}): PlayerState => ({ ...createCharacter({ id: 'rep-player', name: '声', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: 'perth', seed: 26 }), ...over });
/** 第 lv 级刚好够的声望 */
const rep = (lv: number) => levelInfo(lv)!.floor;
const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const at = (h: number) => h * 60;

test('数据：档位按等级递增、加成不降；限等级的体验门槛在 2–10 之间', () => {
	for (let i = 1; i < PERK_TIERS.length; i++) {
		assert.ok(PERK_TIERS[i].lv > PERK_TIERS[i - 1].lv);
		assert.ok(PERK_TIERS[i].rentOdds >= PERK_TIERS[i - 1].rentOdds);
		assert.ok(PERK_TIERS[i].regular >= PERK_TIERS[i - 1].regular);
	}
	assert.equal(PERK_TIERS[0].lv, 1);
	for (const t of PERK_TIERS) assert.ok(t.regular < 0.2 && t.rentOdds < 0.2, '每档加成都要小');
	const gated = EXPERIENCES.filter((e) => e.minLevel);
	assert.deepEqual(gated.map((e) => e.id).sort(), ['bungle-flight', 'margaret-dinner']);
	for (const e of gated) assert.ok(e.minLevel! >= 2 && e.minLevel! <= 10);
});

test('levelPerks：各档生效、档间沿用下面最近的一档、边界正好在升级那一点', () => {
	assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((lv) => perksAtLevel(lv).rentOdds), [0, 0.02, 0.03, 0.05, 0.07, 0.08, 0.1, 0.1, 0.1, 0.1]);
	assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((lv) => perksAtLevel(lv).regular), [0, 0, 0, 0.03, 0.05, 0.06, 0.08, 0.08, 0.08, 0.08]);
	assert.equal(tierAt(9).lv, 7);
	for (const lv of [2, 4, 5, 7]) {
		assert.equal(levelPerks(make({ respect: rep(lv) })).lv, lv, `声望 ${rep(lv)} 正好是 Lv${lv}`);
		assert.equal(levelPerks(make({ respect: rep(lv) - 0.5 })).lv, lv - 1, '差半点还是上一级');
	}
	assert.equal(levelPerks(make({ respect: 0 })).rentOdds, 0);
	assert.equal(levelPerks(make({ respect: 1e6 })).lv, 10);
	assert.equal(perksAtLevel(0).lv, 1, '钳到 1');
	assert.equal(perksAtLevel(99).lv, 10, '钳到 10');
	assert.equal(perksAtLevel(Number.NaN).lv, 1);
	assert.deepEqual(perksAtLevel(3).unlocked, []);
	assert.deepEqual(perksAtLevel(4).unlocked.map((e) => e.id), ['margaret-dinner']);
	assert.deepEqual(perksAtLevel(5).unlocked.map((e) => e.id).sort(), ['bungle-flight', 'margaret-dinner']);
});

test('不改入参', () => {
	const s = make({ respect: rep(5), visited: { perth: REGULAR_VISITS } });
	const before = structuredClone(s);
	levelPerks(s); regularDiscount(s); nextPerkStep(s); oddsInput(s, HOMES[0]); shopAt(s, WA); experiencesAt(s, WA); perkCard(s, esc);
	for (const it of ITEMS) buyPrice(s, it);
	assert.deepEqual(s, before);
});

test('租房：声望等级加进申请成功率，成功率因素里列出来；不写 standing 和以前一样', () => {
	const base: OddsInput = { rent: 160, income: 1000, cash: 0, refs: 0, marks: 0, applicants: ODDS.crowdFree };
	assert.equal(applyOdds(base), applyOdds({ ...base, standing: 0 }));
	assert.ok(Math.abs(applyOdds({ ...base, standing: 0.05 }) - applyOdds(base) - 0.05) < 1e-9);
	assert.equal(applyOdds({ ...base, standing: -1 }), applyOdds(base), '负数不算');
	assert.equal(applyOdds({ ...base, income: 5000, cash: 1e6, refs: 9, standing: 0.1 }), ODDS.max, '照样钳在上限');
	assert.ok(oddsFactors({ ...base, standing: 0.03 }).good.some((x) => x.includes('声望')));
	assert.ok(!oddsFactors(base).good.some((x) => x.includes('声望')));
	const home = HOMES.find((h) => !h.vehicleSleep && !h.employerCareer)!;
	assert.equal(oddsInput(make({ respect: 0 }), home).standing, 0);
	assert.equal(oddsInput(make({ respect: rep(4) }), home).standing, perksAtLevel(4).rentOdds);
	assert.ok(applyOdds(oddsInput(make({ respect: rep(7) }), home)) > applyOdds(oddsInput(make({ respect: 0 }), home)));
});

test('熟客折扣：要等级够、又是常去的地方；商店和超市的价钱都算进去', () => {
	const pricey = ITEMS.reduce((a, b) => (b.price > a.price ? b : a));
	const low = make({ respect: rep(3), visited: { perth: 50 } });
	const newcomer = make({ respect: rep(7), visited: { perth: REGULAR_VISITS - 1 } });
	const regular = make({ respect: rep(7), visited: { perth: REGULAR_VISITS } });
	assert.equal(regularDiscount(low), 0, 'Lv3 没有折扣');
	assert.equal(regularDiscount(newcomer), 0, '不常来没有折扣');
	assert.equal(isRegularAt(regular), true);
	assert.equal(regularDiscount(regular), perksAtLevel(7).regular);
	assert.equal(regularDiscount(regular, 'broome'), 0, '别的地方不算');
	assert.equal(buyPrice(newcomer, pricey), Math.round(pricey.price * (buyPrice(make(), pricey) / pricey.price)), '不常来按原价');
	assert.equal(buyPrice(regular, pricey), Math.max(1, Math.round(pricey.price * (1 - perksAtLevel(7).regular))));
	assert.ok(buyPrice(regular, pricey) < buyPrice(newcomer, pricey));
	const shopReg = shopAt(regular, WA), shopNew = shopAt(newcomer, WA);
	assert.ok(shopReg.length > 0 && shopReg.some((e, i) => e.price < shopNew[i].price), '商店列表的价钱也打了折');
	const ing = INGREDIENTS.reduce((a, b) => (b.price > a.price ? b : a));
	assert.ok(groceryPrice(regular, ing) <= groceryPrice(newcomer, ing));
	// 超市食材真的打了折（单价小的四舍五入后可能看不出，找一份打折后有差别的）
	assert.ok(INGREDIENTS.some((x) => groceryPrice(regular, x) < groceryPrice(newcomer, x)), '超市食材也打了熟客折扣');
	assert.equal(groceryPrice(regular, ing), Math.max(1, Math.round(ing.price * costMult(regular) * (1 - perksAtLevel(7).regular))), '按标价 × 特质 × 熟客折扣');
	for (const it of ITEMS) assert.ok(buyPrice(regular, it) >= 1, '至少 $1');
});

test('限等级体验：等级不够写明要几级，做不了；够了就能做', () => {
	const dinner = EXPERIENCES.find((e) => e.id === 'margaret-dinner')!;
	const lowS = make({ loc: 'margaret-river', clock: at(18), cash: 5000, respect: rep(4) - 1 });
	const why = expLevelBlocked(lowS, dinner)!;
	assert.match(why, /Lv4「熟面孔」/);
	assert.equal(experiencesAt(lowS, WA).find((o) => o.exp.id === 'margaret-dinner')!.blocked, why);
	const r0 = doExperience(lowS, WA, 'margaret-dinner');
	assert.equal(r0.ok, false);
	assert.equal(r0.msg, why);
	const okS = { ...lowS, respect: rep(4) };
	assert.equal(expLevelBlocked(okS, dinner), undefined);
	const r1 = doExperience(okS, WA, 'margaret-dinner');
	assert.ok(r1.ok, r1.msg);
	assert.ok(r1.state.collected.includes('margaret-dinner'));
	// 没有门槛的体验不受影响
	assert.equal(expLevelBlocked(make({ respect: 0 }), EXPERIENCES.find((e) => e.id === 'swan-cruise')!), undefined);
	// 等级门槛先于营业时间说
	assert.equal(experiencesAt({ ...lowS, clock: at(10) }, WA).find((o) => o.exp.id === 'margaret-dinner')!.blocked, why);
});

test('成长页加成卡：写这一级有什么、下一档加什么；最高档写不再加', () => {
	const c0 = perkCard(make({ respect: 0 }), esc);
	assert.match(c0, /还没有加成/);
	assert.match(c0, /Lv2「过客」/);
	const c4 = perkCard(make({ respect: rep(4) }), esc);
	assert.match(c4, /熟客折扣/);
	assert.match(c4, /酒庄晚宴/);
	assert.match(c4, /Lv5「本地通」（还差 40 声望）/);
	assert.match(c4, /邦格尔邦格尔观光飞行/);
	const cTop = perkCard(make({ respect: rep(7) }), esc);
	assert.match(cTop, /不再加新的优待/);
	assert.equal(nextPerkStep(make({ respect: rep(7) })), null);
	assert.deepEqual(perkLines(perksAtLevel(1)), []);
	const n = nextPerkStep(make({ respect: rep(3) + 3 }))!;
	assert.equal(n.lv, 4);
	assert.equal(n.need, rep(4) - rep(3) - 3);
});

test('升级结算卡写出新加成', () => {
	const a = make({ respect: rep(4) - 1 });
	const b = { ...a, respect: rep(4) };
	const card = stampsBetween(a, b).find((c) => c.kind === 'level')!;
	assert.match(card.got, /新加成：.*熟客折扣 3%.*解锁「酒庄晚宴」/);
	assert.equal(level(b.respect).lv, 4);
	// 升到不加新优待的一级时不写
	const c = make({ respect: rep(8) - 1 });
	const card8 = stampsBetween(c, { ...c, respect: rep(8) }).find((x) => x.kind === 'level')!;
	assert.doesNotMatch(card8.got, /新加成/);
});

test('做不了的下一步：认得等级门槛，说还差多少声望', () => {
	const dinner = EXPERIENCES.find((e) => e.id === 'margaret-dinner')!;
	const s = make({ respect: rep(4) - 7.5 });
	assert.equal(handoffFor(expLevelBlocked(s, dinner), s, WA)?.note, '声望还差 7.5；成长页能看到各级的优待');
	assert.equal(handoffFor(expLevelBlocked(s, dinner), { ...s, respect: rep(4) }, WA), null, '已经够了不补话');
});

// ---------- 对抗审查补的 ----------
test('租房：standing 是坏值（NaN）时按 0 算，成功率不变成 NaN，也不列「小有名气」', () => {
	const base: OddsInput = { rent: 160, income: 1000, cash: 0, refs: 0, marks: 0, applicants: ODDS.crowdFree };
	assert.equal(applyOdds({ ...base, standing: Number.NaN }), applyOdds(base));
	assert.ok(!oddsFactors({ ...base, standing: Number.NaN }).good.some((x) => x.includes('声望')));
});

test('收藏册标签：没体验过、等级不够的限等级项目写「（LvN 起）」；够了或没门槛不写', () => {
	const flight = EXPERIENCES.find((e) => e.id === 'bungle-flight')!;
	const cruise = EXPERIENCES.find((e) => e.id === 'swan-cruise')!;
	assert.equal(expLevelTag(make({ respect: rep(5) - 0.5 }), flight), '（Lv5 起）');
	assert.equal(expLevelTag(make({ respect: rep(5) }), flight), '');
	assert.equal(expLevelTag(make({ respect: 0 }), cruise), '');
});
