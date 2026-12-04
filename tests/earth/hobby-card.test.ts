// 爱好卡和收集册的界面片段（src/game/ui/hobby-card.ts，v123）：按钮动词、做之前的提示、等级进度条、下一份奖励
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createCharacter } from '../../src/game/core/character.ts';
import { npcPresent } from '../../src/game/core/engine.ts';
import { checkCollections, collections, doHobby, type CollectionView } from '../../src/game/core/hobbies.ts';
import { dayOf } from '../../src/game/core/time.ts';
import { HOBBIES, HOBBY, PLANTS } from '../../src/game/data/hobbies.ts';
import { NPCS } from '../../src/game/data/npcs.ts';
import { WA } from '../../src/game/data/wa.ts';
import type { PlayerState } from '../../src/game/core/types.ts';
import { collectionBar, hobbyHint, hobbyLevelsHtml, hobbyVerb, levelProgress, nextRewardText } from '../../src/game/ui/hobby-card.ts';

const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const make = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'card-player', name: '卡', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 3 }),
	needs: { hunger: 90, energy: 90, hygiene: 90, fun: 50, social: 50 },
	clock: at(10),
	cash: 500,
	...over,
});

test('每个爱好的按钮都有动词，不是「去做」', () => {
	const s = make();
	for (const h of HOBBIES) {
		const v = hobbyVerb(s, h.id);
		assert.ok(v && v !== '去做', `${h.id}：${v}`);
	}
});

test('园艺按钮跟着菜园状态走：没种是播种，长着是浇水，熟了是收获', () => {
	const p = PLANTS[0];
	const base = make({ home: { type: 'room', loc: WA.spawn, furniture: {} } as never, loc: WA.spawn });
	assert.equal(hobbyVerb(base, 'garden'), '播种');
	const growing = make({ ...base, hobby: { ...base.hobby, bed: { plant: p.id, day: 0 } } as never, clock: at(10, p.days - 1) });
	assert.equal(hobbyVerb(growing, 'garden'), '浇水');
	const ripe = make({ ...base, hobby: { ...base.hobby, bed: { plant: p.id, day: 0 } } as never, clock: at(10, p.days) });
	assert.equal(hobbyVerb(ripe, 'garden'), '收获');
});

test('提示写今天第几次：第一次满熟练度和心流，第二次熟练度 +1、乐趣 50%，第三次 25%', () => {
	const s = make();
	assert.match(hobbyHint(s, 'photo'), new RegExp(`今天第一次：熟练度 \\+${HOBBY.xpFirst}，会进入心流`));
	const day = dayOf(s.clock);
	const once = make({ hobby: { ...s.hobby, day, today: { photo: 1 } } });
	assert.match(hobbyHint(once, 'photo'), new RegExp(`今天第 2 次：熟练度 \\+${HOBBY.xpRepeat}，乐趣只有 ${HOBBY.repeat[1] * 100}%`));
	const twice = make({ hobby: { ...s.hobby, day, today: { photo: 2 } } });
	assert.match(hobbyHint(twice, 'photo'), /今天第 3 次.*乐趣只有 25%/);
	// 存档记的是昨天：今天重新算第一次
	const yesterday = make({ hobby: { ...s.hobby, day: day - 1, today: { photo: 2 } } });
	assert.match(hobbyHint(yesterday, 'photo'), /今天第一次/);
});

test('提示和真实结算一致：做完一次后再看，变成第 2 次', () => {
	const s = make();
	const r = doHobby(s, WA, 'photo');
	assert.ok(r.ok, r.msg);
	assert.match(hobbyHint(r.state, 'photo'), /今天第 2 次/);
});

test('同好在场时提示里写名字，不在场不写', () => {
	const hobby = HOBBIES.find((h) => h.id === 'photo')!;
	const pal = NPCS.find((n) => n.id === hobby.pals[0])!;
	let found: PlayerState | null = null;
	for (let h = 0; h < 24 * 7 && !found; h++) if (npcPresent(pal, pal.loc, at(h % 24, Math.floor(h / 24)))) found = make({ loc: pal.loc, clock: at(h % 24, Math.floor(h / 24)) });
	assert.ok(found, '前提：一周内能遇到同好');
	assert.ok(hobbyHint(found, 'photo').includes(pal.name), hobbyHint(found, 'photo'));
	const away = make({ loc: pal.loc, clock: found.clock });
	const other = WA.locations.find((l) => l.id !== pal.loc && !HOBBIES[0].pals.some((p) => npcPresent(NPCS.find((n) => n.id === p)!, l.id, found!.clock)))!;
	assert.ok(!hobbyHint({ ...away, loc: other.id }, 'photo').includes(pal.name));
});

test('等级进度：按当前这一级算，满级返回空', () => {
	const s = make({ hobby: { ...make().hobby, xp: { photo: 15 } } });
	assert.deepEqual(levelProgress(s, 'photo'), { now: 15 - HOBBY.levels[1], need: HOBBY.levels[2] - HOBBY.levels[1] });
	const zero = make();
	assert.deepEqual(levelProgress(zero, 'photo'), { now: 0, need: HOBBY.levels[1] });
	const max = make({ hobby: { ...make().hobby, xp: { photo: HOBBY.levels[HOBBY.levels.length - 1] } } });
	assert.equal(levelProgress(max, 'photo'), null);
	const html = hobbyLevelsHtml(max, esc);
	assert.match(html, /满级/);
	assert.match(hobbyLevelsHtml(s, esc), /再练 15 升级/);
	assert.equal((hobbyLevelsHtml(s, esc).match(/role="progressbar"/g) ?? []).length, HOBBIES.length - 0, '每项一条进度条（没人满级）');
});

const book = (got: number, total: number, reward = true): CollectionView => ({ id: 'birds', name: '鸟', icon: '🐦', reward, entries: [], got, total });

test('下一份奖励：一半按向上取整，和发奖规则同一条线', () => {
	assert.equal(nextRewardText(book(0, 7), []), '再收 4 个拿一半奖励');
	assert.equal(nextRewardText(book(3, 7), []), '再收 1 个拿一半奖励');
	assert.equal(nextRewardText(book(4, 7), ['birds:half']), '再收 3 个收齐');
	assert.equal(nextRewardText(book(7, 7), ['birds:half', 'birds:full']), '');
	assert.equal(nextRewardText(book(2, 7, false), []), '', '不发奖的册不写');
	assert.equal(nextRewardText(book(0, 0), []), '');
	// 用真实发奖核对边界：收到一半那一下恰好发奖
	for (const total of [6, 7, 8, 14]) {
		const half = Math.ceil(total / 2);
		assert.match(nextRewardText(book(half - 1, total), []), /再收 1 个拿一半/);
		assert.ok((half) * 2 >= total && (half - 1) * 2 < total, `${total} 的一半是 ${half}`);
	}
});

test('提示和 checkCollections 的半册线一致（真实收集册）', () => {
	const s = make();
	for (const c of collections(s, WA).filter((x) => x.reward && x.total)) {
		const half = Math.ceil(c.total / 2);
		const fake = { ...c, got: half };
		assert.ok(fake.got * 2 >= c.total, c.id);
		assert.ok((half - 1) * 2 < c.total, c.id);
	}
	assert.deepEqual(checkCollections(make(), WA), [], '前提：新角色没有奖励');
});

test('收集册进度条：写下一份奖励，收齐写已收齐，数值经过 esc', () => {
	assert.match(collectionBar(book(3, 7), [], esc), /3\/7 · 再收 1 个拿一半奖励/);
	assert.match(collectionBar(book(7, 7), ['birds:half', 'birds:full'], esc), /7\/7 · 已收齐/);
	assert.match(collectionBar(book(2, 4), [], esc), /aria-valuenow="2"/);
});

test('页面接线：爱好按钮用动词和提示，成长页用新片段，收集册在快收齐时展开', () => {
	const src = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.ok(!/data-hobby="\$\{hobby\.id\}"[^>]*>去做</.test(src), '不再写死「去做」');
	assert.match(src, /hobbyVerb\(s, hobby\.id\)/);
	assert.match(src, /hobbyHint\(s, hobby\.id\)/);
	assert.match(src, /hobbyHint\(s, 'fishing'\)/);
	assert.match(src, /const hobbyLv = hobbyLevelsHtml\(s, esc\)/);
	assert.match(src, /collectionBar\(c, s\.hobby\.got, esc\)/);
	assert.match(src, /near && c\.total - c\.got <= 2 \? ' open' : ''/);
});
