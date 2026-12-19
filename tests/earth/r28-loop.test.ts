// 第二十八轮「游戏模型与大循环」：第二十六轮体检（docs/earth-game/loop-audit-r26.md）A 栏剩下的接线修正
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCharacter } from '../../src/game/core/character.ts';
import { routeUnmet } from '../../src/game/core/immigration.ts';
import { recentClaims } from '../../src/game/core/insurance.ts';
import { openShop } from '../../src/game/core/business.ts';
import { takeTrip } from '../../src/game/core/trips.ts';
import { YEAR_DAYS } from '../../src/game/core/time.ts';
import { goalCandidates, goalPlace } from '../../src/game/ui/goals.ts';
import { CLAIM_WINDOW } from '../../src/game/data/insurance.ts';
import { WA, WORLD } from '../../src/game/data/wa.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const make = (over: Partial<PlayerState> = {}, origin = 'student'): PlayerState => ({
	...createCharacter({ id: 'r28-player', name: '测', avatar: '🧑', origin, region: 'wa', spawn: WA.spawn, seed: 7 }),
	needs: { hunger: 90, energy: 90, hygiene: 90, fun: 60, social: 90 },
	loc: 'perth', cash: 50000, clock: at(10, 5), nextWeek: 99999,
	...over,
});
const job = (career: string, level: number) => ({ career, loc: 'perth', level, shifts: 0, good: 0, lastDay: -1 });

test('A7 491 / 190 没攒到清单职业经验：没工作、级别不够、刚入行分开说，不再一律写「不在清单上」', () => {
	const none = make({ job: null });
	for (const id of ['regional', 'state'] as const) {
		assert.match(routeUnmet(none, WA, id)!, /先找一份清单上的工作/, `${id} 没工作`);
		assert.doesNotMatch(routeUnmet(none, WA, id)!, /不在/);
	}
	// 咖啡师 2 级才算「咖啡馆经理」（两份清单都在列）
	const low = make({ job: job('barista', 1), visaExp: {} });
	for (const id of ['regional', 'state'] as const) assert.match(routeUnmet(low, WA, id)!, /要升到「[^」]+」才算/, `${id} 级别不够`);
	const fresh = make({ job: job('barista', 2), visaExp: {} });
	assert.match(routeUnmet(fresh, WA, 'regional')!, /继续上班就会攒/);
	// 真不在清单上的照旧
	const guide = make({ job: job('guide', 2), visaExp: {} });
	assert.match(routeUnmet(guide, WA, 'regional')!, /不在州担保偏远地区清单上/);
	assert.match(routeUnmet(make({ job: job('guide', 2) }), WA, 'state')!, /州担保（190）清单职业的工作经验/);
});

test('A8 「近一年理赔」按游戏年算：一年前的理赔不再抬保费', () => {
	assert.equal(CLAIM_WINDOW, YEAR_DAYS);
	const cover = { id: 'contents', from: 0, until: 999, claims: [300 - YEAR_DAYS - 5, 290] } as never;
	assert.equal(recentClaims(cover, 300), 1, '只算一个游戏年内的');
	assert.equal(recentClaims(cover, 290 + YEAR_DAYS - 1), 1, '满一个游戏年的前一天还算');
	assert.equal(recentClaims(cover, 290 + YEAR_DAYS), 0, '满一个游戏年就不算了');
});

test('A9 开店当天晕倒：装修费照样记进生意账（报税能抵扣）', () => {
	const base = make({ clock: at(10, 5) });
	const s = { ...base, biz: { ...base.biz, lic: { ...base.biz.lic, abn: 0, bizname: 0, 'food-wa': 0 } } };
	const ok = openShop(s, WA, 'milk-tea', 'northbridge');
	assert.ok(ok.ok, ok.msg);
	const faint = openShop({ ...s, health: 1, needs: { ...s.needs, hunger: 0 } }, WA, 'milk-tea', 'northbridge');
	assert.ok(faint.collapsed, '前提：途中晕倒');
	assert.ok(ok.state.biz.book.net < 0, '前提：正常开店记了装修费');
	assert.equal(faint.state.biz.book.net, ok.state.biz.book.net, '晕倒也记同样的装修费');
	assert.equal(faint.state.tax.book.biz, ok.state.tax.book.biz);
});

test('A10 旅行回来抽到的事件记进事件记忆（冷却、今天次数才算得上）', () => {
	let hit = 0;
	for (let seed = 1; seed <= 40; seed++) {
		const r = takeTrip(make({ clock: at(10, 40), seed, vehicle: 'none', inventory: { firstaid: 1, sunscreen: 1, snack: 1 } }), WORLD, 'home-cn', 7);
		assert.ok(r.ok, r.msg);
		const ev = r.state.pending?.eventId;
		if (!ev) continue;
		hit++;
		assert.ok(r.state.evMem.recent.includes(ev), `${ev} 记进了 recent`);
	}
	assert.ok(hit > 5, `抽到过回程事件：${hit}/40`);
});

test('A11 主线「去弗里曼特尔看看」这一步有地图路标；去过以后路标换成下一步', () => {
	const s = make();
	s.story = { ...s.story, ch: 0, done: { meal: 1, chat: 2, buy: 1 } };
	const g = goalCandidates(s, WA).find((x) => x.kind === 'story');
	assert.ok(g, '前提：有主线目标');
	assert.match(g!.title, /弗里曼特尔/);
	assert.equal(goalPlace(s, WA, g!), 'fremantle');
	const after = make();
	after.story = { ...after.story, ch: 0, done: { meal: 1, chat: 2, buy: 1, freo: 1 } };
	const g2 = goalCandidates(after, WA).find((x) => x.kind === 'story')!;
	assert.doesNotMatch(g2.title, /弗里曼特尔/);
	assert.notEqual(goalPlace(after, WA, g2), 'fremantle');
});
