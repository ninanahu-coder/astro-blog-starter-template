// 第二十六轮 U1（用户 2026-12-06 选 A）：主线第三、四章。目标全是状态条件；新判定 visa / property / cert / shop / side-n / career / paper；
// 每种出身都能走完；旧存档进行中的进度不变、已满足的状态目标下一次结算自动打勾；最近的目标里有身份、买房、开店、支线
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GameAction } from '../../src/game/core/actions.ts';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { returnView } from '../../src/game/core/onboard.ts';
import { checkMet } from '../../src/game/core/steps.ts';
import { settleStory, storyProgress } from '../../src/game/core/story.ts';
import { ORIGINS } from '../../src/game/core/character.ts';
import { SIDE_QUESTS } from '../../src/game/data/quests.ts';
import { STORY, type StoryCheck } from '../../src/game/data/story.ts';
import { WA, WORLD } from '../../src/game/data/wa.ts';
import { goalById, goalCandidates, goalState } from '../../src/game/ui/goals.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const make = (origin = 'student', over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: `r26-${origin}`, name: '根', avatar: '🧑', origin, region: 'wa', spawn: WA.spawn, seed: 9 }),
	...over,
});
const EAT: GameAction = { t: 'activity', id: 'eat' };
const CH3 = STORY.findIndex((c) => c.id === 'roots');
const CH4 = STORY.findIndex((c) => c.id === 'home-ground');
const met = (s: PlayerState, c: StoryCheck) => checkMet(s, c);
const settle = (s: PlayerState) => { const after = structuredClone(s); const notes = settleStory(s, after, EAT); return { after, notes }; };

test('数据：第三、四章紧跟在第二章后面；每个目标都是状态目标；签证目标写了不走签证出身的说法', () => {
	assert.equal(CH3, 2);
	assert.equal(CH4, 3);
	for (const c of [STORY[CH3], STORY[CH4]]) {
		for (const s of c.steps) {
			assert.ok(s.state && !s.act, `${c.id}/${s.id} 必须是状态目标`);
			if (s.state.t === 'visa') assert.ok(s.noVisa, `${c.id}/${s.id} 缺 noVisa`);
		}
		assert.ok((c.reward.cash ?? 0) > 0 && (c.reward.respect ?? 0) > 0, c.id);
	}
	const types = new Set([STORY[CH3], STORY[CH4]].flatMap((c) => c.steps.map((s) => s.state!.t)));
	for (const t of ['visa', 'property', 'cert', 'shop', 'side-n', 'career']) assert.ok(types.has(t as never), `章节里用到 ${t}`);
});

test('判定 visa：现在持有或拿到过；过期不算现在持有；不走签证的出身看 alt，没写 alt 算达成', () => {
	const s = make('student');
	const work: StoryCheck = { t: 'visa', kinds: ['graduate', 'sponsored', 'pr'] };
	assert.equal(met(s, work), false, '学生签不算工作签');
	assert.equal(met(make('student', { visa: { ...s.visa, kind: 'graduate', had: ['student', 'graduate'] } }), work), true);
	// 485 拿过、后来过期了：拿到过也算
	assert.equal(met(make('student', { visa: { ...s.visa, kind: 'expired', had: ['student', 'graduate'] } }), work), true);
	assert.equal(met(make('student', { visa: { ...s.visa, kind: 'expired', had: ['student'] } }), work), false);
	assert.equal(met(make('student', { visa: { ...s.visa, kind: 'pr', had: ['student', 'pr'] } }), { t: 'visa', kinds: ['pr'] }), true);
	// 临时签证过了到期日：现在算过期
	assert.equal(met(make('student', { visa: { ...s.visa, kind: 'graduate', until: 0, had: [] }, clock: 10 * 1440 }), { t: 'visa', kinds: ['graduate'] }), false);
	const bp = make('fifo'); // 背包客 U8 起持打工度假签证，不走签证的出身改用矿区轮班工
	assert.equal(bp.visa.kind, 'none');
	assert.equal(met(bp, { t: 'visa', kinds: ['pr'] }), true, '不走签证：自动达成');
	assert.equal(met(bp, { t: 'visa', kinds: ['pr'], alt: { t: 'paper', id: 'tfn' } }), false, '有 alt 看 alt：还没办 TFN');
	assert.equal(met(make('fifo', { tax: { ...bp.tax, tfn: 0 } }), { t: 'visa', kinds: ['pr'], alt: { t: 'paper', id: 'tfn' } }), true);
});

test('判定 property / cert / shop / side-n / career / paper', () => {
	const s = make('student');
	assert.equal(met(s, { t: 'property', n: 1 }), false);
	assert.equal(met(make('student', { properties: [{ id: 'perth-apartment', loan: 1000, rented: false, missed: 0 }] }), { t: 'property', n: 1 }), true);
	assert.equal(met(make('student', { properties: [{ id: 'perth-apartment', loan: 1000, rented: false, missed: 0 }] }), { t: 'property', n: 2 }), false);
	// 证书：留学生自带的英语不算新拿到的；指定 id 看持有
	assert.ok(s.certs.includes('english'));
	assert.equal(met(s, { t: 'cert', n: 1 }), false, '出身自带的不算');
	assert.equal(met(s, { t: 'cert', id: 'english' }), true);
	assert.equal(met(make('student', { certs: [...s.certs, 'rsa'] }), { t: 'cert', n: 1 }), true);
	assert.equal(met(make('backpacker', { certs: ['rsa'] }), { t: 'cert', n: 2 }), false);
	assert.equal(met(make('backpacker', { certs: ['rsa', 'white-card'] }), { t: 'cert', n: 2 }), true);
	// 店：开着，或开过（关了也算）
	assert.equal(met(s, { t: 'shop' }), false);
	assert.equal(met(make('student', { biz: { ...s.biz, opened: true } }), { t: 'shop' }), true);
	assert.equal(met(make('student', { biz: { ...s.biz, shop: { type: 'cafe', site: 'northbridge', day: 1, last: 1, stock: 0, staff: 0, tend: -1, rep: 50, debt: 0, bond: 0, hist: [] } } }), { t: 'shop' }), true);
	// 支线条数
	assert.equal(met(make('student', { side: { done: [SIDE_QUESTS[0].id], cur: {} } }), { t: 'side-n', n: 2 }), false);
	assert.equal(met(make('student', { side: { done: SIDE_QUESTS.slice(0, 2).map((q) => q.id), cur: {} } }), { t: 'side-n', n: 2 }), true);
	// 职业等级：现在的工作，或以前做过的最高级
	const job = { career: 'barista', loc: 'perth', level: 1, shifts: 0, good: 0, lastDay: -1 };
	assert.equal(met(s, { t: 'career', level: 1 }), false);
	assert.equal(met(make('student', { job }), { t: 'career', level: 1 }), true);
	assert.equal(met(make('student', { job: { ...job, level: 0 }, careerLevels: { miner: 2 } }), { t: 'career', level: 2 }), true);
	assert.equal(met(make('student', { job: { ...job, level: 0 }, careerLevels: { barista: 0 } }), { t: 'career', level: 1 }), false);
	// 落地清单
	assert.equal(met(s, { t: 'paper', id: 'bank' }), false);
	assert.equal(met(make('student', { bank: { ...s.bank, open: true } }), { t: 'paper', id: 'bank' }), true);
});

/** 把第三、四章的条件全部做到（按出身：留学生、背包客要真拿到签证和永居，其他出身办好 TFN 就行） */
function rooted(origin: string, stage: 3 | 4): Partial<PlayerState> {
	const b = make(origin);
	const first = b.visa.kind === 'whm' ? 'whm' as const : 'student' as const;
	const visa = b.visa.kind !== 'none' ? { ...b.visa, kind: stage === 3 ? 'sponsored' as const : 'pr' as const, until: stage === 3 ? 99999 : -1, had: stage === 3 ? [first, 'sponsored' as const] : [first, 'sponsored' as const, 'pr' as const] } : b.visa;
	const rel = { score: 60, last: {}, seen: [], known: [] };
	return {
		visa,
		tax: { ...b.tax, tfn: 0 },
		certs: [...b.certs, 'rsa', ...(stage === 4 ? ['white-card'] : [])],
		job: { career: 'barista', loc: 'perth', level: 1, shifts: 0, good: 0, lastDay: -1 },
		side: { done: SIDE_QUESTS.slice(0, stage === 3 ? 2 : 3).map((q) => q.id), cur: {} },
		relations: { ...b.relations, [Object.keys(b.relations)[0] ?? 'mia']: rel, mia: rel },
		...(stage === 4 ? { properties: [{ id: 'perth-apartment', loan: 50000, rented: false, missed: 0 }], biz: { ...b.biz, opened: true } } : {}),
	};
}

for (const o of ORIGINS) {
	test(`出身 ${o.name}：第三章、第四章都能走完`, () => {
		let s = make(o.id, { story: { ch: CH3, done: {} } });
		// 什么都没做：第三章不动
		assert.equal(settle(s).after.story.ch, CH3);
		s = make(o.id, { story: { ch: CH3, done: {} }, ...rooted(o.id, 3) });
		let r = settle(s);
		assert.deepEqual(r.notes, [`${STORY[CH3].title} 完成`], `${o.id} 第三章`);
		assert.equal(r.after.story.ch, CH4);
		assert.equal(r.after.cash, s.cash + (STORY[CH3].reward.cash ?? 0));
		// 第四章的条件：签证在第三章时还不是永居的留学生，第四章的 PR 还没打勾
		if (o.id === 'student') assert.equal(r.after.story.done.pr ?? 0, 0, '留学生还没拿到永居');
		s = { ...r.after, ...rooted(o.id, 4) };
		r = settle(s);
		assert.deepEqual(r.notes, [`${STORY[CH4].title} 完成`], `${o.id} 第四章`);
		assert.equal(r.after.story.ch, STORY.length);
		assert.equal(storyProgress(r.after), null);
	});
}

test('不走签证的出身：签证目标显示等价的说法；留学生显示原文', () => {
	const bp = storyProgress(make('fifo', { story: { ch: CH3, done: {} } }))!;
	const st = storyProgress(make('student', { story: { ch: CH3, done: {} } }))!;
	const visaStep = STORY[CH3].steps.find((x) => x.state?.t === 'visa')!;
	assert.equal(bp.steps.find((x) => x.step.id === visaStep.id)!.step.text, visaStep.noVisa);
	assert.equal(st.steps.find((x) => x.step.id === visaStep.id)!.step.text, visaStep.text);
	assert.ok(STORY[CH3].steps.find((x) => x.id === visaStep.id)!.text === visaStep.text, '不改数据本身');
	// 第四章的永居：不走签证的出身一进来就自动打勾
	const r = settle(make('fifo', { story: { ch: CH4, done: {} } }));
	assert.equal(r.after.story.done.pr, 1);
	// 回流卡片也用换过的说法
	const s = make('fifo', { story: { ch: CH3, done: {} }, onboard: { ...make('fifo').onboard, back: { day: 100, gap: 5, seen: false } } });
	assert.equal(returnView(s, 100)?.story?.step, visaStep.noVisa);
});

test('旧存档：写完两章的（ch=2）读进来停在第三章开头；已经满足的状态目标下一次结算自动打勾；第二章进行中的进度不变', () => {
	const old = { ...make('student'), story: { ch: 2, done: {} } } as unknown as Record<string, unknown>;
	const s = sanitizeState(old)!;
	assert.equal(s.story.ch, CH3);
	assert.deepEqual(s.story.done, {});
	// 已经拿到 482、带着一张证书：下一次动作结算时这两项打勾，其余还没做到的不动
	const b = make('student');
	const ready = { ...s, visa: { ...b.visa, kind: 'sponsored' as const, had: ['student' as const, 'sponsored' as const] }, certs: [...s.certs, 'rsa'] };
	const r = settle(ready);
	assert.equal(r.after.story.ch, CH3);
	assert.equal(r.after.story.done['visa-work'], 1);
	assert.equal(r.after.story.done.cert, 1);
	assert.equal(r.after.story.done.sides ?? 0, 0);
	// 第二章做到一半的旧存档：进度原样留着
	const mid = sanitizeState({ ...make('student'), story: { ch: 1, done: { shifts: 3, sleep: 1 } } } as unknown as Record<string, unknown>)!;
	assert.deepEqual(mid.story, { ch: 1, done: { shifts: 3, sleep: 1 } });
	// 状态目标做到就记下：之后签证过期也不收回
	const lost = settle({ ...r.after, visa: { ...r.after.visa, kind: 'expired' as const } });
	assert.equal(lost.after.story.done['visa-work'], 1);
});

test('最近的目标：走签证的人有「拿到永居」，不走签证的没有；买房、开店、支线各一条；做到了算 done', () => {
	const st = make('student', { loc: 'perth' });
	const kinds = goalCandidates(st, WORLD).map((g) => g.kind);
	for (const k of ['visa', 'house', 'shop'] as const) assert.ok(kinds.includes(k), `留学生缺 ${k}`);
	assert.ok(!goalCandidates(make('fifo', { loc: 'perth' }), WORLD).some((g) => g.kind === 'visa'), '矿区轮班工不走签证');
	assert.ok(goalCandidates(make('backpacker', { loc: 'perth' }), WORLD).some((g) => g.kind === 'visa'), '背包客 U8 起持打工度假签证，也有永居目标');
	assert.equal(goalState(make('student', { visa: { ...st.visa, kind: 'pr', had: ['student', 'pr'] } }), WORLD, 'visa:pr'), 'done');
	// 买房：指向首付最低的那套，带地点；买了以后 done
	const house = goalCandidates(st, WORLD).find((g) => g.kind === 'house')!;
	assert.ok(house.place, '买房目标带地点');
	assert.deepEqual(goalById(st, WORLD, house.id), house);
	assert.equal(goalState(make('student', { properties: [{ id: 'kal-cottage', loan: 0, rented: false, missed: 0 }] }), WORLD, house.id), 'done');
	// 开店：钱越多完成度越高；开过店 done
	const shop = goalCandidates(st, WORLD).find((g) => g.kind === 'shop')!;
	const richer = goalById(make('student', { loc: 'perth', cash: st.cash * 3 }), WORLD, shop.id)!;
	assert.ok(richer.pct > shop.pct);
	assert.equal(goalState(make('student', { biz: { ...st.biz, opened: true } }), WORLD, shop.id), 'done');
	// 支线：写完第一章后「过上本地人的日子」接下来，出现在候选里；做完 done
	const ch1 = make('student', { loc: 'perth', story: { ch: 1, done: {} } });
	const side = goalCandidates(ch1, WORLD).find((g) => g.kind === 'side');
	assert.ok(side, '有接下的支线');
	assert.equal(goalState(make('student', { story: { ch: 1, done: {} }, side: { done: [side.id.split(':')[1]], cur: {} } }), WORLD, side.id), 'done');
	assert.ok(!goalCandidates(make('student', { loc: 'perth' }), WORLD).some((g) => g.kind === 'side'), '第一章没写完：还没有接下的支线');
});

// 对抗审查补充（第二十六轮 U1 复核）
test('判定 visa：老存档没有 visa.had（清洗成空），现在持有的签证照样算', () => {
	const b = make('student');
	const raw = { ...b, visa: { ...b.visa, kind: 'graduate', until: 99999, had: undefined } } as unknown as Record<string, unknown>;
	const s = sanitizeState(raw)!;
	assert.equal(s.visa.kind, 'graduate');
	assert.deepEqual(s.visa.had, [], '清洗后没有拿过的记录');
	assert.equal(met(s, { t: 'visa', kinds: ['graduate', 'sponsored', 'pr'] }), true, '现在持有 485 就算');
	const r = settle({ ...s, story: { ch: CH3, done: {} } });
	assert.equal(r.after.story.done['visa-work'], 1);
	// PR 也一样：老存档只记了 kind
	assert.equal(met({ ...s, visa: { ...s.visa, kind: 'pr', had: [] } }, { t: 'visa', kinds: ['pr'] }), true);
});

test('第三、四章文案不写死「西澳」：住在南澳的玩家也走这两章', () => {
	for (const c of [STORY[CH3], STORY[CH4]]) {
		const text = [c.title, c.intro, c.outro, ...c.steps.flatMap((s) => [s.text, s.noVisa ?? ''])].join('\n');
		assert.ok(!/西澳|南澳|珀斯|阿德莱德/.test(text), `${c.id} 文案里有具体州名或城市`);
	}
});
