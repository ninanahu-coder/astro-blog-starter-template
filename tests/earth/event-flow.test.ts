// 事件弹窗的流程文案（src/game/ui/event-flow.ts）：检定结果、后续提示、「还没完的事」卡片
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCharacter } from '../../src/game/core/character.ts';
import type { EventChoice, GameEvent, PlayerState } from '../../src/game/core/types.ts';
import { EVENTS } from '../../src/game/data/events.ts';
import { WA } from '../../src/game/data/wa.ts';
import { choiceVerdict as cv, followupCard as fc, followupText, followupWhere as fw, newFollowups as nf, openFollowups as of, type FlowData } from '../../src/game/ui/event-flow.ts';
import { SKILL_META } from '../../src/game/core/character.ts';
import { SEASONS } from '../../src/game/core/time.ts';
import { VENUE_TYPES } from '../../src/game/data/venues.ts';
import { WEATHERS } from '../../src/game/data/weather.ts';

// 和页面传进去的是同一份数据（earth.astro 的 flowData）
const DATA: FlowData = { events: EVENTS, venueTypes: VENUE_TYPES, weathers: WEATHERS, seasons: SEASONS, skills: SKILL_META };
const choiceVerdict = (c: Parameters<typeof cv>[1], msg: string) => cv(DATA, c, msg);
const followupWhere = (e: GameEvent, r: typeof WA) => fw(DATA, e, r);
const newFollowups = (a: PlayerState, b: PlayerState, r: typeof WA) => nf(DATA, a, b, r);
const openFollowups = (a: PlayerState, r: typeof WA) => of(DATA, a, r);
const followupCard = (a: PlayerState, r: typeof WA, e: typeof esc) => fc(DATA, a, r, e);

const DAY = 1440;
const fresh = (): PlayerState => createCharacter({ id: 'event-flow', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 1 });
const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ev = (id: string, extra: Partial<GameEvent> = {}): GameEvent => ({
	id, title: `标题${id}`, icon: '·', text: id, weight: 0, choices: [{ label: '好', ok: { text: '好', fx: {} } }], ...extra,
});
function withEvents<T>(extra: GameEvent[], fn: () => T): T {
	const n = EVENTS.length;
	EVENTS.push(...extra);
	try { return fn(); } finally { EVENTS.length = n; }
}

test('检定结果：按结果文字开头对上成功 / 没过；后面接着法律后果也认得', () => {
	const c: EventChoice = { label: '试试', check: { skill: 'charisma', dc: 30 }, ok: { text: '成了。', fx: {} }, fail: { text: '没成。', fx: {} } };
	assert.equal(choiceVerdict(c, '成了。')!.good, true);
	assert.match(choiceVerdict(c, '成了。')!.text, /魅力检定 · 成功/);
	assert.equal(choiceVerdict(c, '没成。')!.good, false);
	assert.match(choiceVerdict(c, '没成。罚款 $200。')!.text, /没过/);
	// 不认识的文字（服务端版本不一样）：不乱说
	assert.equal(choiceVerdict(c, '别的结果'), null);
	// 没有检定也没有风险、没有 fail：不显示
	assert.equal(choiceVerdict({ label: 'x', ok: { text: 'a', fx: {} } }, 'a'), null);
	assert.equal(choiceVerdict({ label: 'x', check: { skill: 'charisma', dc: 3 }, ok: { text: 'a', fx: {} } }, 'a'), null);
	assert.equal(choiceVerdict(undefined, 'a'), null);
	// 风险：没有能力，只说运气
	const r: EventChoice = { label: '冒险', risk: 0.3, ok: { text: '没人发现。', fx: {} }, fail: { text: '被查到了。', fx: {} } };
	assert.deepEqual(choiceVerdict(r, '没人发现。'), { text: '运气不错，没出事', good: true });
	assert.deepEqual(choiceVerdict(r, '被查到了。罚款。'), { text: '这次运气不好', good: false });
	// 一段是另一段的开头：取更长的那段
	const p: EventChoice = { label: 'x', check: { skill: 'street', dc: 3 }, ok: { text: '他走了', fx: {} }, fail: { text: '他走了，还带走了你的包', fx: {} } };
	assert.equal(choiceVerdict(p, '他走了，还带走了你的包')!.good, false);
	assert.equal(choiceVerdict(p, '他走了')!.good, true);
	// 反过来：成功的文字更长、失败的是它的开头
	const q: EventChoice = { label: 'x', check: { skill: 'street', dc: 3 }, ok: { text: '他走了，没回头', fx: {} }, fail: { text: '他走了', fx: {} } };
	assert.equal(choiceVerdict(q, '他走了，没回头')!.good, true);
	assert.equal(choiceVerdict(q, '他走了')!.good, false);
	// 有 fail 但既没检定也没风险（引擎不会走到 fail）：不显示
	assert.equal(choiceVerdict({ label: 'x', ok: { text: 'a', fx: {} }, fail: { text: 'b', fx: {} } }, 'b'), null);
		// 两段一模一样：分不出来，不显示
	assert.equal(choiceVerdict({ label: 'x', risk: 0.5, ok: { text: '同', fx: {} }, fail: { text: '同', fx: {} } }, '同'), null);
});

test('后续在哪、什么时候：只说条件不说标题', () => {
	assert.equal(followupWhere(ev('a', { locs: ['fremantle'], periods: ['dawn'] }), WA), '清晨，去弗里曼特尔时');
	assert.equal(followupWhere(ev('a', { seasons: ['summer'], weather: ['rain'], locs: ['perth', 'fremantle'] }), WA), '夏天、小雨的日子，去珀斯、弗里曼特尔时');
	assert.equal(followupWhere(ev('a', { venueTypes: ['cafe'] }), WA), '在真实的咖啡馆做事时');
	assert.equal(followupWhere(ev('a', { tags: ['beach'] }), WA), '去合适的地方时');
	assert.equal(followupWhere(ev('a'), WA), '到下一个地方时');
	assert.equal(followupWhere(ev('a', { locs: ['nowhere'] }), WA), '去合适的地方时');
	assert.equal(followupWhere(ev('a', { hours: [20, 6] }), WA), '20–6 点，到下一个地方时');
	const many = followupWhere(ev('a', { locs: ['perth', 'fremantle', 'rottnest', 'broome'] }), WA);
	assert.match(many, /等地/);
});

test('刚解锁的后续、还挂着的后续：带期限，过期的不列', () => {
	const a = ev('t-a', { locked: true, locs: ['fremantle'], unlockDays: 3 });
	const b = ev('t-b', { locked: true });
	withEvents([a, b], () => {
		const before = fresh();
		const t0 = before.clock;
		const after: PlayerState = { ...before, evMem: { ...before.evMem, open: { 't-a': t0, 't-b': t0 - 10 } } };
		const got = newFollowups(before, after, WA);
		assert.deepEqual(got.map((f) => [f.id, f.daysLeft]), [['t-a', 3], ['t-b', null]]);
		assert.equal(newFollowups(after, after, WA).length, 0, '之前就有的不算新的');
		assert.deepEqual(openFollowups(after, WA).map((f) => f.id), ['t-b', 't-a'], '最早解锁的在前');
		const day2 = { ...after, clock: t0 + 2 * DAY + 5 };
		assert.equal(openFollowups(day2, WA).find((f) => f.id === 't-a')!.daysLeft, 0);
		const late = { ...after, clock: t0 + 3 * DAY + 1 };
		assert.deepEqual(openFollowups(late, WA).map((f) => f.id), ['t-b'], '过期的不列');
		// 已经删掉的事件不列
		assert.equal(openFollowups({ ...after, evMem: { ...after.evMem, open: { gone: 1 } } }, WA).length, 0);
		assert.equal(followupText(got[0]), '去弗里曼特尔时，可能会接着发生（3 天内）');
		assert.equal(followupText({ id: 'x', where: '去珀斯时', daysLeft: 0 }), '去珀斯时，可能会接着发生（今天之内）');
		assert.equal(followupText(got[1]), '到下一个地方时，可能会接着发生');
		// 卡片
		assert.equal(followupCard(before, WA, esc), '');
		const card = followupCard(after, WA, esc);
		assert.match(card, /还没完的事/);
		assert.equal((card.match(/<li>/g) ?? []).length, 2);
		assert.doesNotMatch(card, /标题t-a/, '不剧透标题');
	});
});

test('旧存档没有 evMem 也不出错', () => {
	const s = fresh();
	const { evMem: _x, ...old } = s;
	assert.deepEqual(openFollowups(old as PlayerState, WA), []);
	assert.deepEqual(newFollowups(old as PlayerState, s, WA), []);
});
