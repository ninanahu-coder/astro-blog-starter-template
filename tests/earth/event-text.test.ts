// 事件正文按需加载（P1，docs/earth-game/performance.md）：首屏只有事件目录，正文和选项在 data/events.ts。
// 前两条要在正文加载之前跑，所以 events.ts、actions.ts、world.ts 在这个文件里只能动态引用。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EVENTS, hasBody } from '../../src/game/data/event-book.ts';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { getPendingEvent } from '../../src/game/core/engine.ts';
import { WA } from '../../src/game/data/wa.ts';

const before = EVENTS;
const newChar = () => createCharacter({ id: 'event-text-test', name: '目录', avatar: '🧑', origin: 'backpacker', traits: [], region: WA.id, spawn: WA.spawn, seed: 7 });

test('只有目录时：标题和条件都在，正文和选项没有；存档里挂着的事件不会被清掉', () => {
	assert.ok(EVENTS.length > 100);
	assert.ok(EVENTS.every((e) => e.id && e.title && e.icon && !hasBody(e) && e.text === ''));
	const s = { ...newChar(), pending: { eventId: 'whale-shark' } };
	const clean = sanitizeState(JSON.parse(JSON.stringify(s)), new Set(WA.locations.map((l) => l.id)));
	assert.deepEqual(clean?.pending, { eventId: 'whale-shark' });
	const ev = getPendingEvent(clean!)!;
	assert.equal(ev.title, '鲸鲨');
	assert.equal(hasBody(ev), false);
});

test('服务器的结算代码自己带着正文：引用 actions.ts 就够，不用谁记得去加载', async () => {
	const src = readFileSync(new URL('../../src/game/core/actions.ts', import.meta.url), 'utf8');
	assert.match(src, /^import '\.\.\/data\/events\.ts';$/m);
	const { applyAction } = await import('../../src/game/core/actions.ts');
	assert.ok(EVENTS.every(hasBody), '每个事件都有选项了');
	const r = applyAction({ ...newChar(), loc: 'exmouth', pending: { eventId: 'whale-shark' } }, WA, { t: 'event', choice: 1 });
	assert.ok(r.ok, r.msg);
	assert.match(r.msg, /隔着水面也足够震撼/);
	assert.equal(r.state.pending, null);
});

test('目录和正文对得上：改了事件要跑 npm run earth:events', async () => {
	const full = await import('../../src/game/data/events.ts');
	assert.equal(full.EVENTS, before, '引擎、页面、events.ts 用的是同一个数组');
	const { indexText } = await import('../../tools/earth/events-index.mjs' as string);
	assert.equal(readFileSync(new URL('../../src/game/data/events-index.json', import.meta.url), 'utf8'), indexText(EVENTS), '事件目录过期了：跑 npm run earth:events');
});

test('页面不引用结算代码和正文的值（引用了，正文又会回到首屏）', () => {
	const astro = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.doesNotMatch(astro, /^\s*import (?!type )[^;]*core\/actions\.ts'/m);
	assert.doesNotMatch(astro, /^\s*import [^;(]*data\/events\.ts'/m);
});
