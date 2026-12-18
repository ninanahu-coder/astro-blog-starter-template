// v188 全面检验修正（docs/earth-game/check-r27.md）：每条对应一个确认过的问题
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { createCharacter } from '../../src/game/core/character.ts';
import { workStopped } from '../../src/game/core/disasters.ts';
import { experiencesAt, startEvent } from '../../src/game/core/engine.ts';
import { paperGate } from '../../src/game/core/paperwork.ts';
import { weekdayOf } from '../../src/game/core/time.ts';
import { weatherOn } from '../../src/game/core/weather.ts';
import { wishMatches } from '../../src/game/core/wishes.ts';
import { WORLD_BASE } from '../../src/game/data/areas-base.ts';
import { EVENTS } from '../../src/game/data/events.ts';
import { DRINK } from '../../src/game/data/law.ts';
import { RETURN_EVENTS } from '../../src/game/data/trips.ts';
import { VENUE_EVENTS } from '../../src/game/data/venue-events.ts';
import { WORLD } from '../../src/game/data/wa.ts';
import { fmtMoney } from '../../src/game/ui/numfmt.ts';
import { goalCandidates } from '../../src/game/ui/goals.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const make = (over: Partial<PlayerState> = {}, origin = 'backpacker'): PlayerState => ({
	...createCharacter({ id: 'v188-player', name: '测', avatar: '🧑', origin, region: 'wa', spawn: 'perth', seed: 7 }),
	needs: { hunger: 90, energy: 90, hygiene: 90, fun: 60, social: 90 },
	cash: 1000, nextWeek: 99999,
	...over,
});
const firstDay = (pred: (d: number) => boolean, from = 0) => {
	for (let d = from; d < 3000; d++) if (pred(d)) return d;
	throw new Error('没找到');
};

test('打零工也看灾害停工：停工那天咖啡店、矿场都不开工', () => {
	for (const [locId, act] of [['kalgoorlie', 'work-mine'], ['exmouth', 'work-cafe']] as const) {
		const loc = WORLD.locations.find((l) => l.id === locId)!;
		const day = firstDay((d) => !!workStopped(loc, d));
		const base = make({ loc: locId, clock: at(7, day) }, 'fifo');
		const s = { ...base, skills: { ...base.skills, strength: 40 } };
		const r = applyAction(s, WORLD, { t: 'activity', id: act });
		assert.equal(r.ok, false, `${locId} 第 ${day} 天`);
		assert.match(r.msg, /停工/);
	}
});

test('看星星、看日出的体验下雨天做不了', () => {
	const day = firstDay((d) => weatherOn('pinnacles', d).id === 'rain');
	const s = make({ loc: 'pinnacles', clock: at(20, day) });
	const o = experiencesAt(s, WORLD).find((x) => x.exp.id === 'pinnacles-stars')!;
	assert.match(o.blocked ?? '', /下雨/);
	const clear = firstDay((d) => weatherOn('pinnacles', d).id === 'sunny');
	assert.equal(experiencesAt(make({ loc: 'pinnacles', clock: at(20, clear) }), WORLD).find((x) => x.exp.id === 'pinnacles-stars')!.blocked, undefined);
});

test('按星期开：巴罗萨农夫市集只在周六，班伯里野生动物园周一闭园', () => {
	for (let d = 0; d < 7; d++) {
		const sat = weekdayOf(at(8, d)) === 5;
		const m = experiencesAt(make({ loc: 'barossa', clock: at(8, d) }), WORLD).find((x) => x.exp.id === 'barossa-market')!;
		assert.equal(!m.blocked, sat, `第 ${d} 天`);
		const mon = weekdayOf(at(10, d)) === 0;
		const z = experiencesAt(make({ loc: 'bunbury', clock: at(10, d) }), WORLD).find((x) => x.exp.id === 'bunbury-wildlife-park')!;
		assert.equal(!!z.blocked, mon, `第 ${d} 天`);
	}
});

test('品酒算喝过酒', () => {
	assert.ok(DRINK.experiences.includes('barossa-tasting') && DRINK.experiences.includes('darenberg-cube'));
});

test('南澳签名事件里买东西的选项走 cost：钱不够不能选，标价写在选项上', () => {
	for (const [id, loc] of [['central-market', 'adelaide'], ['remarkable-rocks', 'kangaroo-island'], ['ceduna-oysters', 'ceduna']] as const) {
		const ev = EVENTS.find((e) => e.id === id)!;
		assert.ok(ev.choices[0].cost && ev.choices[0].label.includes(`$${ev.choices[0].cost}`), id);
		const s = make({ loc, cash: 0, clock: at(10, 3) });
		startEvent(s, ev);
		const r = applyAction(s, WORLD, { t: 'event', choice: 0 });
		assert.equal(r.ok, false, id);
	}
});

test('南澳下海、上船的事件选项风暴天不能选', () => {
	for (const [id, loc, c] of [['glenelg-tram', 'glenelg', 1], ['tuna-port', 'port-lincoln', 0]] as const) {
		const day = firstDay((d) => weatherOn(loc, d).id === 'storm');
		const s = make({ loc, clock: at(10, day) });
		startEvent(s, EVENTS.find((e) => e.id === id)!);
		const r = applyAction(s, WORLD, { t: 'event', choice: c });
		assert.equal(r.ok, false, id);
		assert.match(r.msg, /风暴/);
	}
});

test('爆胎、黄昏袋鼠只在自己开车时出现；倒时差事件只在有时差的行程后出现', () => {
	for (const id of ['flat-tyre', 'roo-dusk']) assert.equal(EVENTS.find((e) => e.id === id)!.driving, true, id);
	assert.equal(RETURN_EVENTS.find((r) => r.id === 'trip-jetlag-night')!.needJetlag, true);
});

test('真实地点事件的文字不写死珀斯（南澳的酒吧、咖啡馆也会抽到）', () => {
	for (const e of VENUE_EVENTS) assert.doesNotMatch(JSON.stringify(e), /珀斯|天鹅河/, e.id);
});

test('拍照心愿：完成摄影任务或在没拍过的地方出作品也算', () => {
	const w = { id: 'photo', text: '', done: { t: 'photo' as const } };
	const before = make();
	assert.ok(wishMatches(w, { t: 'photo' }, before, { ...before, photoQuest: before.photoQuest + 1 }));
	assert.ok(wishMatches(w, { t: 'hobby', id: 'photo' } as never, before, { ...before, hobby: { ...before.hobby, works: { ...before.hobby.works, perth: 50 } } }));
	assert.ok(!wishMatches(w, { t: 'hobby', id: 'photo' } as never, before, before));
});

test('买房目标按自己的条件：临时签证不指向二手房；开店、买房目标只在人所在的州找', () => {
	for (const origin of ['student', 'backpacker']) {
		const s = make({ loc: 'kalgoorlie', cash: 5600, clock: at(8, 3) }, origin);
		const g = goalCandidates(s, WORLD_BASE).find((x) => x.kind === 'house');
		assert.ok(!g || g.id !== 'house:kal-cottage', origin);
	}
	const wa = make({ loc: 'broome', cash: 2000, clock: at(8, 3) }, 'fifo');
	const sa = make({ loc: 'adelaide', cash: 2000, clock: at(8, 3) }, 'fifo');
	const saLocs = new Set(['adelaide', 'glenelg', 'hahndorf', 'barossa', 'mclaren-vale', 'victor-harbor', 'cape-jervis', 'kangaroo-island', 'port-lincoln', 'coober-pedy', 'flinders-ranges', 'mount-gambier', 'ceduna']);
	for (const g of goalCandidates(wa, WORLD_BASE).filter((x) => x.kind === 'shop' || x.kind === 'house')) assert.doesNotMatch(g.title, /甘比尔山|库伯佩迪|阿德莱德/, g.title);
	for (const g of goalCandidates(sa, WORLD_BASE).filter((x) => x.kind === 'shop' || x.kind === 'house')) assert.doesNotMatch(g.title, /卡尔古利|珀斯|曼杜拉|布鲁姆/, g.title);
	void saLocs;
});

test('证书 id 写成 constructor：按普通的拒绝处理，不抛异常', () => {
	assert.equal(paperGate(make(), { t: 'cert', id: 'constructor' }), undefined);
	assert.doesNotThrow(() => applyAction(make(), WORLD, { t: 'cert', id: 'constructor' } as never));
});

test('钱数格式：负数写成 −$3,200，不随设备语言变', () => {
	assert.equal(fmtMoney(-3200), '−$3,200');
	assert.equal(fmtMoney(1234567), '$1,234,567');
	assert.equal(fmtMoney(Number.NaN), '$0');
});
