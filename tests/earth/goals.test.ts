// 最近的 3 个目标（v118，方向 B 二期）：候选从哪来、怎么挑、钉住的判定（进行中 / 达成 / 做不了了）、卡片和追踪条的片段。只读派生
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { achievements } from '../../src/game/core/achievements.ts';
import { level } from '../../src/game/core/attributes.ts';
import { createCharacter } from '../../src/game/core/character.ts';
import { promotionStatus } from '../../src/game/core/engine.ts';
import { storyProgress } from '../../src/game/core/story.ts';
import { SKILL_KEYS } from '../../src/game/core/types.ts';
import { PROMOTE_GOOD, PROMOTE_SHIFTS } from '../../src/game/data/careers.ts';
import { STORY } from '../../src/game/data/story.ts';
import { SIDE_QUESTS } from '../../src/game/data/quests.ts';
import { WORLD } from '../../src/game/data/wa.ts';
import { goalById, goalCandidates, GOALS_SHOWN, goalsCard, goalState, nextGoals, pinOf, pinValue, trackStrip, type Goal } from '../../src/game/ui/goals.ts';
import { nextSkillMark, skillMarks } from '../../src/game/ui/growth.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const make = (over: Partial<PlayerState> = {}): PlayerState => ({ ...createCharacter({ id: 'goal-player', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: 'perth', seed: 7 }), loc: 'perth', ...over });
const job = { career: 'barista', loc: 'perth', level: 0, shifts: 6, good: 4, lastDay: 3 };
const pet = (bond: number, board: { loc: string; until: number } | null = null) => ({ kind: 'dog', name: '豆豆', from: 'shelter' as const, since: 0, bond, fedDay: 0, playDay: -1, walkDay: -1, vetDay: 0, board });
const kinds = (gs: Goal[]) => gs.map((g) => g.kind);
/** 手续都办到「现在没有能着手的」（v149 起头两周手续排在主线后面）：给只测别的目标排序的用例 */
const settled = (): Partial<PlayerState> => { const b = make(); return { papers: { phone: { at: 0, ready: 0 }, 'transit-wa': { at: 0, ready: 0 } }, bank: { ...b.bank, open: true }, tax: { ...b.tax, tfn: 0 } }; };

test('候选目标：每一类最多一条，id 稳定且不重复，完成度在 0–99，「去哪做」指向真的页面', () => {
	const s = make({ job, pet: pet(52), respect: 18, study: { 'english-class': { n: 4, day: 2 } }, home: { type: 'flat', loc: 'perth', furniture: {} } });
	const all = goalCandidates(s, WORLD);
	assert.equal(new Set(kinds(all)).size, all.length, '每类一条');
	assert.equal(new Set(all.map((g) => g.id)).size, all.length);
	assert.deepEqual(goalCandidates(s, WORLD), all, '同一份存档两次算出来一样');
	for (const g of all) {
		assert.ok(g.pct >= 0 && g.pct <= 99 && Number.isInteger(g.pct), `${g.id} ${g.pct}`);
		assert.ok(g.title.length > 0 && g.detail.length > 0 && g.tag.length > 0, g.id);
		assert.ok(['place', 'go', 'grow', 'social', 'me'].includes(g.go.tab), g.id);
		assert.deepEqual(goalById(s, WORLD, g.id), g, `${g.id}：按 id 取回来是同一条`);
		assert.equal(goalState(s, WORLD, g.id), 'active');
	}
	for (const k of ['story', 'promo', 'skill', 'study', 'pet', 'level'] as const) assert.ok(kinds(all).includes(k), `缺 ${k}`);
});

test('各类目标的内容和别处显示的是同一个数', () => {
	const s = make({ job, pet: pet(52), respect: 18, study: { 'english-class': { n: 4, day: 2 } } });
	const by = Object.fromEntries(goalCandidates(s, WORLD).map((g) => [g.kind, g]));
	// 主线：当前章第一条没做完的；完成度是这一章已做 / 要做
	const sp = storyProgress(s)!;
	const cur = sp.steps.find((x) => x.got < x.need)!;
	assert.equal(by.story.title, cur.step.text);
	assert.equal(by.story.id, `story:${sp.chapter.id}:${cur.step.id}`);
	assert.equal(by.story.pct, Math.round((sp.steps.reduce((n, x) => n + x.got, 0) / sp.steps.reduce((n, x) => n + x.need, 0)) * 100));
	assert.deepEqual(by.story.go, { tab: 'grow' });
	// 升职：三项各占三分之一
	const promo = promotionStatus(s)!;
	assert.equal(by.promo.title, `升到${promo.next.title}`);
	assert.ok(by.promo.detail.includes(`再上 ${PROMOTE_SHIFTS - 6} 班`) && by.promo.detail.includes(`表现好 ${PROMOTE_GOOD - 4} 次`), by.promo.detail);
	if (promo.blocked) assert.ok(by.promo.detail.includes(promo.blocked));
	assert.equal(by.promo.pct, Math.round(((6 / PROMOTE_SHIFTS + 4 / PROMOTE_GOOD + (promo.blocked ? 0 : 1)) / 3) * 100));
	assert.deepEqual(by.promo.go, { tab: 'place', drawer: 'work' });
	assert.ok(!by.promo.detail.includes('要回'), '人就在上班的地方：不提回去');
	// 能力：七项里差得最少的那个门槛
	const gaps = SKILL_KEYS.map((k) => ({ k, m: nextSkillMark(k, s.skills[k]) })).filter((x) => x.m).map((x) => ({ k: x.k, v: x.m!.v, gap: x.m!.v - s.skills[x.k] }));
	const near = [...gaps].sort((a, b) => a.gap - b.gap)[0];
	assert.equal(by.skill.id, `skill:${near.k}:${near.v}`);
	assert.equal(by.skill.pct, Math.round((s.skills[near.k] / near.v) * 100));
	assert.deepEqual(by.skill.go, { tab: 'me', metab: 'overview', card: 'skills' }, '跳过去以后滚到能力卡');
	// 学业、宠物、等级
	assert.match(by.study.detail, /还差 6 次课/);
	assert.equal(by.study.pct, 40);
	assert.deepEqual(by.study.go, { tab: 'place', drawer: 'study' });
	assert.match(by.pet.title, /和豆豆到「很亲你」/);
	assert.match(by.pet.detail, /好感还差 8/);
	assert.equal(by.pet.pct, Math.round(((52 - 30) / (60 - 30)) * 100));
	assert.deepEqual(by.pet.go, { tab: 'place', drawer: 'pet' });
	const lv = level(18);
	assert.equal(by.level.title, `升到 Lv${lv.lv + 1}`);
	assert.match(by.level.detail, new RegExp(`声望还差 ${lv.next! - 18}`));
	assert.equal(by.level.pct, Math.round(((18 - 10) / (25 - 10)) * 100), '按这一级的起点到下一级算，不是从 0 算');
	assert.equal(goalCandidates(make({ respect: 1e9 }), WORLD).some((g) => g.kind === 'level'), false, '声望再大也算得动（满级没有等级目标）');
});

test('升职目标：人不在上班的地方时指去出行页，并写明要回哪上班（这里的工作抽屉里只有别家的「跳槽」）', () => {
	const away = goalCandidates(make({ job, loc: 'fremantle' }), WORLD).find((g) => g.kind === 'promo')!;
	assert.deepEqual(away.go, { tab: 'go' });
	assert.match(away.detail, /要回珀斯上班/);
	const here = goalCandidates(make({ job }), WORLD).find((g) => g.kind === 'promo')!;
	assert.equal(here.id, away.id, '同一个目标，id 不随人在哪变');
});

test('没有的就不出：没工作没有升职，没宠物、寄养中不主动推荐陪伴，没在读没有学业，读完了的不算，满级没有等级', () => {
	const bare = kinds(goalCandidates(make(), WORLD));
	for (const k of ['promo', 'pet', 'study']) assert.ok(!bare.includes(k as never), k);
	assert.ok(!kinds(goalCandidates(make({ pet: pet(52, { loc: 'perth', until: 9 }) }), WORLD)).includes('pet'), '寄养中');
	assert.ok(!kinds(goalCandidates(make({ pet: pet(95) }), WORLD)).includes('pet'), '已经最亲');
	assert.ok(!kinds(goalCandidates(make({ certs: ['english'], study: { 'english-class': { n: 10, day: 2 } } }), WORLD)).includes('study'), '读完了');
	assert.ok(!kinds(goalCandidates(make({ respect: 9999 }), WORLD)).includes('level'), '满级');
	// 学业：几门在读的，取上得最多的
	const two = goalCandidates(make({ study: { 'english-class': { n: 2, day: 1 }, 'cert4-it': { n: 12, day: 1 } } }), WORLD).find((g) => g.kind === 'study')!;
	assert.equal(two.id, 'study:cert4-it');
	// 成就：只挑已经动过手、还没达成的里面做得最多的
	const s = make({ cash: 6000 });
	const ach = goalCandidates(s, WORLD).find((g) => g.kind === 'ach');
	const open = achievements(s, WORLD).filter((a) => !a.done && a.cur > 0);
	assert.ok(open.length > 0 && achievements(s, WORLD).some((a) => !a.done && a.cur === 0), '前提：既有动过手的，也有没动过的');
	assert.equal(ach?.id, `ach:${[...open].sort((x, y) => y.cur / y.goal - x.cur / x.goal)[0].def.id}`);
});

test('挑三个：钉住的排第一，主线一定在，其余按完成度从高到低；同一类不出两条', () => {
	const s = make({ job, pet: pet(52), respect: 18, study: { 'english-class': { n: 9, day: 2 } }, ...settled() });
	const all = goalCandidates(s, WORLD);
	assert.equal(GOALS_SHOWN, 3, '卡片标题、更新日志和文档写的都是三个');
	assert.ok(all.length > GOALS_SHOWN, '前提：候选比要显示的多');
	const top = nextGoals(s, WORLD);
	assert.equal(top.length, GOALS_SHOWN);
	assert.equal(top[0].kind, 'story');
	const rest = all.filter((g) => g.kind !== 'story').sort((a, b) => b.pct - a.pct);
	assert.ok(rest[0].pct > rest[rest.length - 1].pct, '前提：完成度有高有低');
	assert.deepEqual(top.slice(1).map((g) => g.id), rest.slice(0, GOALS_SHOWN - 1).map((g) => g.id));
	// 钉住一个本来排不上的
	const low = rest[rest.length - 1];
	assert.ok(!top.includes(low), '前提：它本来不在前三');
	const pinned = nextGoals(s, WORLD, low.id);
	assert.equal(pinned[0].id, low.id);
	assert.equal(pinned[1].kind, 'story');
	assert.equal(pinned.length, GOALS_SHOWN);
	assert.equal(new Set(kinds(pinned)).size, GOALS_SHOWN, '每类还是只出一条');
	assert.equal(nextGoals(s, WORLD, top[0].id).filter((g) => g.kind === 'story').length, 1, '钉住主线：不重复出现');
	assert.deepEqual(nextGoals(s, WORLD, 'no-such-goal').map((g) => g.id), top.map((g) => g.id));
	assert.deepEqual(nextGoals(s, WORLD, 'skill:nonsense:5').map((g) => g.id), top.map((g) => g.id));
	// 候选不足三个：有几个出几个
	// 长线目标（第二十六轮 U1）也都做完了：有房、开过店、支线全部做完、已拿到永居（背包客 U8 起持打工度假签证，也有签证目标）
	const done = make();
	const few = nextGoals(make({ respect: 9999, story: { ch: STORY.length, done: {} } as never, ...settled(), properties: [{ id: 'perth-apartment', loan: 0, rented: false, missed: 0 }], biz: { ...done.biz, opened: true }, side: { done: SIDE_QUESTS.map((q) => q.id), cur: {} }, visa: { ...done.visa, kind: 'pr', until: -1 } }), WORLD);
	assert.ok(few.length < GOALS_SHOWN);
});

test('钉住的目标按它自己算：同类里别的更近了，它还在、还排第一；真的做到了是 done，做不了了是 gone', () => {
	// 能力：钉住魅力的门槛，再把别的能力练到离门槛更近
	const s = make();
	const first = goalCandidates(s, WORLD).find((g) => g.kind === 'skill')!;
	const [, k, v] = first.id.split(':') as [string, (typeof SKILL_KEYS)[number], string];
	const other = SKILL_KEYS.find((x) => x !== k && nextSkillMark(x, s.skills[x]))!;
	const om = nextSkillMark(other, s.skills[other])!;
	const s2 = make({ skills: { ...s.skills, [other]: om.v - 0.1 } });
	assert.notEqual(goalCandidates(s2, WORLD).find((g) => g.kind === 'skill')!.id, first.id, '前提：这一类里最近的换成了别的能力');
	assert.equal(goalById(s2, WORLD, first.id)?.id, first.id, '钉住的那条还在');
	assert.equal(goalState(s2, WORLD, first.id), 'active');
	const shown = nextGoals(s2, WORLD, first.id);
	assert.equal(shown[0].id, first.id);
	assert.equal(shown.filter((g) => g.kind === 'skill').length, 1, '同类的候选被它顶掉');
	// 标签和能力条上的刻度是同一个
	assert.ok(first.detail.includes(skillMarks(k, s.skills[k]).find((m) => m.v === Number(v))!.label));
	// 做到了
	const reached = make({ skills: { ...s.skills, [k]: Number(v) } });
	assert.equal(goalById(reached, WORLD, first.id), undefined);
	assert.equal(goalState(reached, WORLD, first.id), 'done');
	assert.equal(goalState(make({ skills: { ...s.skills, [k]: Number(v) - 0.1 } }), WORLD, first.id), 'active', '差一点不算');
	// 学业：另一门课进度反超，钉住的还在；毕业是 done；数据里没有的课是 gone
	const st = make({ study: { 'english-class': { n: 2, day: 1 }, 'cert4-it': { n: 12, day: 1 } } });
	assert.equal(goalById(st, WORLD, 'study:english-class')?.id, 'study:english-class');
	assert.equal(goalState(make({ certs: ['english'], study: { 'english-class': { n: 10, day: 1 } } }), WORLD, 'study:english-class'), 'done');
	assert.equal(goalState(make(), WORLD, 'study:no-such-course'), 'gone');
	assert.equal(goalState(make(), WORLD, 'study:english-class'), 'gone', '没在读、也没毕业');
	// 成就：另一个比例更高，钉住的还在；达成是 done
	const rich = make({ cash: 6000 });
	assert.equal(goalById(rich, WORLD, 'ach:worth-10k')?.id, 'ach:worth-10k');
	assert.equal(goalState(make({ cash: 20000 }), WORLD, 'ach:worth-10k'), 'done');
	assert.equal(goalState(make(), WORLD, 'ach:no-such'), 'gone');
	// 宠物：寄养中照样留着（写明在寄养）；到了那一档是 done；宠物不在了是 gone
	const boarded = make({ pet: pet(52, { loc: 'perth', until: 9 }) });
	assert.match(goalById(boarded, WORLD, 'pet:60')!.detail, /在寄养/);
	assert.equal(goalState(boarded, WORLD, 'pet:60'), 'active');
	assert.equal(goalState(make({ pet: pet(60) }), WORLD, 'pet:60'), 'done');
	assert.equal(goalState(make({ pet: null }), WORLD, 'pet:60'), 'gone');
	assert.equal(goalById(make({ pet: pet(20) }), WORLD, 'pet:60')?.id, 'pet:60', '隔着一档的也能钉着');
	// 升职：升上去了是 done；离职、换了行是 gone
	const pid = 'promo:barista:1';
	assert.equal(goalState(make({ job }), WORLD, pid), 'active');
	assert.equal(goalState(make({ job: { ...job, level: 1, shifts: 0, good: 0 } }), WORLD, pid), 'done');
	assert.equal(goalState(make({ job: null }), WORLD, pid), 'gone');
	assert.equal(goalState(make({ job: { ...job, career: 'bartender' } }), WORLD, pid), 'gone');
	// 等级
	assert.equal(goalState(make({ respect: 9 }), WORLD, 'level:2'), 'active');
	assert.equal(goalState(make({ respect: 10 }), WORLD, 'level:2'), 'done');
	assert.equal(goalState(make({ respect: 0 }), WORLD, 'level:5'), 'gone', '不是下一级的不算在做');
	// 主线：这一步做完了、或者已经到后面的章是 done；不认识的章是 gone
	const sp = storyProgress(s)!;
	const sid = goalCandidates(s, WORLD).find((g) => g.kind === 'story')!.id;
	const stepId = sid.split(':')[2];
	const need = sp.steps.find((x) => x.step.id === stepId)!.need;
	assert.equal(goalState({ ...s, story: { ...s.story, done: { ...s.story.done, [stepId]: need } } }, WORLD, sid), 'done');
	assert.equal(goalState({ ...s, story: { ch: 1, done: {} } }, WORLD, sid), 'done');
	assert.equal(goalState(s, WORLD, 'story:no-such-chapter:x'), 'gone');
	assert.equal(goalState(s, WORLD, 'whatever'), 'gone');
	assert.equal(goalState(s, WORLD, ''), 'gone');
});

test('钉住的记录绑在角色上：换了角色不算数，格式不对当没钉', () => {
	assert.equal(pinValue('abc', 'skill:swimming:40'), 'abc|skill:swimming:40');
	assert.equal(pinValue('abc', ''), '');
	assert.equal(pinOf('abc|skill:swimming:40', 'abc'), 'skill:swimming:40');
	assert.equal(pinOf('abc|skill:swimming:40', 'other'), '', '别的角色钉的');
	assert.equal(pinOf('skill:swimming:40', 'abc'), '', '没有角色前缀');
	assert.equal(pinOf('|x', 'abc'), '');
	assert.equal(pinOf('', 'abc'), '');
	assert.equal(pinOf(null, 'abc'), '');
	assert.equal(pinOf(undefined, 'abc'), '');
	assert.equal(pinOf('abcd|x', 'abc'), '', '前缀要整个相等');
});

test('目标卡和追踪条：每行一个去做的按钮和一个钉住按钮；进度条对读屏隐藏、完成度写成字；读屏名字以看得见的字开头；内容转义', () => {
	const g: Goal = { id: 'skill:swimming:40', kind: 'skill', tag: '能力', title: '游泳到 40 <x>', detail: '还差 7 & 到了可以：救生员', pct: 82, go: { tab: 'me', metab: 'overview' } };
	const h: Goal = { id: 'promo:barista:1', kind: 'promo', tag: '升职', title: '升到咖啡师', detail: '还差：再上 2 班', pct: 60, go: { tab: 'place', drawer: 'work' } };
	const html = goalsCard([g, h], g.id, esc);
	assert.match(html, /<h3>最近的目标<\/h3>/);
	assert.equal((html.match(/class="goal-main"/g) ?? []).length, 2);
	assert.match(html, /data-goal-go="me" data-goal-metab="overview"/);
	assert.match(html, /data-goal-go="place" data-goal-drawer="work"/);
	assert.match(html, /<small>完成 82% · [^<]*<\/small><span class="bar" aria-hidden="true"><i style="width:82%">/);
	assert.ok(!html.includes('role="progressbar"'), '按钮里不放进度条角色（读屏会把标题念两遍）');
	assert.match(html, /<div class="goal pinned( fresh)?">/);
	assert.match(html, /data-goal-pin="skill:swimming:40" aria-pressed="true" aria-label="已钉住：[^"]*">已钉住</);
	assert.match(html, /data-goal-pin="promo:barista:1" aria-pressed="false" aria-label="钉住：升到咖啡师">钉住</);
	assert.equal((html.match(/goal pinned/g) ?? []).length, 1);
	assert.ok(html.includes('游泳到 40 &#60;x&#62;') && html.includes('还差 7 &#38; 到了'), '转义');
	assert.ok(!html.includes('<x>'));
	assert.ok(!goalsCard([g, h], '', esc).includes('goal pinned'));
	assert.equal(goalsCard([], '', esc), '');
	const strip = trackStrip(h, esc);
	assert.match(strip, /^<button class="goal-track" data-goal-go="place" data-goal-drawer="work" aria-label="升职 升到咖啡师 60%，钉住的目标。还差：再上 2 班">/);
	assert.match(strip, /<span class="goal-tag">升职<\/span><span class="track-title">升到咖啡师<\/span><span class="track-pct">60%<\/span>/);
	assert.match(trackStrip(g, esc), /data-goal-go="me" data-goal-metab="overview"/);
});

test('v149 手续目标：下一件该办的进候选；落地头两周排在主线后面；要去别处办的带地点；办好了算完成，不适用的算做不了', () => {
	const s = make({ clock: 10 * 60 });
	const g = goalCandidates(s, WORLD).find((x) => x.kind === 'paper')!;
	assert.ok(g, '有手续目标');
	assert.equal(g.id, 'paper:phone');
	assert.equal(g.tag, '手续');
	assert.deepEqual(g.go, { tab: 'place', drawer: 'papers' });
	assert.match(g.detail, /^清单 0\/\d+ · /);
	assert.equal(g.place, 'perth', '在珀斯就能办');
	const day0 = nextGoals(s, WORLD);
	assert.deepEqual(kinds(day0).slice(0, 2), ['story', 'paper'], '头两周：主线后面就是手续');
	const later = make({ clock: 20 * 1440 + 600, respect: 18 });
	const cands = goalCandidates(later, WORLD);
	const byPct = [cands.find((x) => x.kind === 'story'), ...cands.filter((x) => x.kind !== 'story').sort((a, b) => b.pct - a.pct)].slice(0, GOALS_SHOWN);
	assert.deepEqual(nextGoals(later, WORLD).map((x) => x.id), byPct.map((x) => x!.id), '两周后和其他目标一样按完成度排');
	assert.notEqual(kinds(nextGoals(later, WORLD))[1], 'paper', '一件没办（完成度 0）时不再挤在主线后面');
	const island = goalCandidates(make({ loc: 'rottnest', clock: 600 }), WORLD).find((x) => x.kind === 'paper')!;
	assert.equal(island.place, 'fremantle', '岛上办不了手机卡：路标指弗里曼特尔');
	assert.match(goalsCard([island], '', esc), /data-goal-go="place" data-goal-drawer="papers" data-goal-loc="fremantle"/);
	const phoned = make({ clock: 600, papers: { phone: { at: 0, ready: 0 } } });
	assert.equal(goalState(phoned, WORLD, 'paper:phone'), 'done');
	assert.equal(goalById(phoned, WORLD, 'paper:phone'), undefined);
	assert.equal(goalState(s, WORLD, 'paper:phone'), 'active');
	assert.equal(goalState(s, WORLD, 'paper:transit-sa'), 'gone', '西澳的人不用办南澳交通卡');
	assert.equal(goalState(s, WORLD, 'paper:no-such'), 'gone');
	const pinned = nextGoals(make({ clock: 600, papers: { phone: { at: 0, ready: 0 } } }), WORLD, 'paper:address');
	assert.equal(pinned[0].id, 'paper:address', '钉住的手续排第一，哪怕现在办不了');
	assert.equal(kinds(pinned).filter((k) => k === 'paper').length, 1, '同类不出两条');
});
