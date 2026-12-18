// v189：已还清贷款的房子付不起物业费不强卖（用户 12-18 拍板），记成欠款，有钱补交，卖房时从房款里扣
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { advance, getProperty, netWorth, sellProperty } from '../../src/game/core/engine.ts';
import { FINANCE, saleProceeds, strataOwed } from '../../src/game/core/finance.ts';
import { WA } from '../../src/game/data/wa.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const def = getProperty('kal-cottage')!;
const make = (loan: number): PlayerState => {
	const s = createCharacter({ id: 'v189-player', name: '测', avatar: '🧑', origin: 'fifo', region: 'wa', spawn: WA.spawn, seed: 5 });
	return { ...s, cash: 0, loc: 'kalgoorlie', home: null, properties: [{ id: def.id, loan, rented: false, missed: 0 }], needs: { hunger: 100, energy: 100, hygiene: 100, fun: 100, social: 100 }, health: 100 };
};
const week = (s: PlayerState, cash: number) => {
	s.cash = cash;
	s.nextWeek = Math.floor(s.clock / 1440);
	advance(s, 1, WA);
};

test('没贷款的房：连续付不起物业费也不强卖，欠款按周累计、计入净资产', () => {
	const s = make(0);
	const nw0 = netWorth(s);
	for (let w = 0; w < 6; w++) week(s, 0);
	assert.equal(s.properties.length, 1);
	assert.equal(s.properties[0].missed, 6);
	assert.equal(strataOwed(def, s.properties[0]), 6 * def.weekly);
	assert.equal(netWorth(s), nw0 - 6 * def.weekly);
});

test('没贷款的房：有钱时补交，钱不够就能交几周交几周', () => {
	const s = make(0);
	for (let w = 0; w < 4; w++) week(s, 0);
	week(s, def.weekly * 2); // 这周 + 以前 4 周 = 5 周，只够 2 周
	assert.equal(s.properties[0].missed, 3);
	assert.equal(s.cash, 0);
	week(s, def.weekly * 10);
	assert.equal(s.properties[0].missed, 0);
	assert.equal(s.cash, def.weekly * 6);
});

test('没贷款的房：卖房时扣掉欠的物业费', () => {
	const s = make(0);
	for (let w = 0; w < 3; w++) week(s, 0);
	const r = sellProperty(s, def.id);
	assert.ok(r.ok);
	assert.equal(r.state.cash, saleProceeds(def, 0) - 3 * def.weekly);
	assert.match(r.msg, /物业费/);
});

test('有贷款的房照旧：超过宽限周数强制卖出', () => {
	const s = make(10_000);
	for (let w = 0; w <= FINANCE.graceWeeks; w++) week(s, 0);
	assert.equal(s.properties.length, 0);
});

test('存档清洗：没贷款的房欠款周数可以超过宽限周数，有贷款的仍钳到宽限周数', () => {
	const paid = sanitizeState({ ...make(0), properties: [{ id: def.id, loan: 0, rented: false, missed: 40 }] })!;
	assert.equal(paid.properties[0].missed, 40);
	const loaned = sanitizeState({ ...make(5_000), properties: [{ id: def.id, loan: 5_000, rented: false, missed: 40 }] })!;
	assert.equal(loaned.properties[0].missed, FINANCE.graceWeeks);
	const huge = sanitizeState({ ...make(0), properties: [{ id: def.id, loan: 0, rented: false, missed: 99_999 }] })!;
	assert.equal(huge.properties[0].missed, FINANCE.strataMaxWeeks);
});
