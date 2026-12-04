// 页面比服务端旧的兜底（save4）：服务器存档里有这版页面不认识的事件或地点时，提示玩家刷新。
// 判断是纯函数（ui/stale.ts），页面接线读 earth.astro 源码核对。说明见 docs/earth-game/save-sync.md §4.2 R9。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { EVENTS } from '../../src/game/data/events.ts';
import { WA } from '../../src/game/data/wa.ts';
import { pageStale, staleHtml } from '../../src/game/ui/stale.ts';

const LOCS = new Set(WA.locations.map((l) => l.id));
const base = () => createCharacter({ id: 'stale-test-1', name: '旧', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 5 });
const clean = (raw: unknown) => sanitizeState(raw, LOCS, { fallbackLoc: WA.spawn });

test('旧页面：服务器存档里有不认识的待处理事件，判为「卡在事件上」', () => {
	const raw = { ...base(), pending: { eventId: 'future-event-x' } };
	const c = clean(raw);
	assert.ok(c);
	assert.equal(c.pending, null, '前提：页面清洗时把不认识的事件清成空');
	assert.equal(pageStale(raw, c, LOCS), 'event');
});

test('旧页面：认识的事件、没有事件都不算旧（不能每次出事件都弹刷新）', () => {
	const known = { ...base(), pending: { eventId: EVENTS[0].id } };
	const c = clean(known);
	assert.deepEqual(c?.pending, { eventId: EVENTS[0].id });
	assert.equal(pageStale(known, c, LOCS), null);
	const none = { ...base(), pending: null };
	assert.equal(pageStale(none, clean(none), LOCS), null);
});

test('旧页面：所在地点不认识判为「地点」；同时有不认识的事件时以事件为准', () => {
	const raw = { ...base(), loc: 'future-loc' };
	const c = clean(raw);
	assert.equal(c?.loc, WA.spawn, '前提：清洗时挪回出生点');
	assert.equal(pageStale(raw, c, LOCS), 'loc');
	const both = { ...raw, pending: { eventId: 'future-event-x' } };
	assert.equal(pageStale(both, clean(both), LOCS), 'event');
	// 地点不认识、事件认识：事件卡照常出，只算地点旧（不换失败提示）
	const locOnly = { ...raw, pending: { eventId: EVENTS[0].id } };
	assert.equal(pageStale(locOnly, clean(locOnly), LOCS), 'loc');
});

test('旧页面：坏数据不算旧页面', () => {
	const b = base();
	assert.equal(pageStale({ ...b, pending: { eventId: 'future-event-x' } }, null, LOCS), null, '清洗不过的存档');
	for (const raw of [null, undefined, 'x', 7]) assert.equal(pageStale(raw, clean(b), LOCS), null);
	for (const pending of [{ eventId: 7 }, {}, { eventId: '' }, 'future-event-x', 3]) {
		const raw = { ...b, pending };
		assert.equal(pageStale(raw, clean(raw), LOCS), null, JSON.stringify(pending));
	}
	for (const loc of ['', 5, null]) assert.equal(pageStale({ ...b, loc }, clean(b), LOCS), null, JSON.stringify(loc));
});

test('旧页面提示卡：两个按钮都在，文案按是否卡住区分', () => {
	const blocked = staleHtml(true);
	const locOnly = staleHtml(false);
	for (const html of [blocked, locOnly]) {
		assert.match(html, /游戏更新了/);
		assert.match(html, /<button[^>]* data-stale-reload>刷新页面<\/button>/);
		assert.match(html, /<button[^>]* data-stale-later>稍后<\/button>/);
		assert.match(html, /刷新不会丢/);
	}
	assert.match(blocked, /现在做不了事/);
	assert.doesNotMatch(locOnly, /做不了事/);
	assert.match(locOnly, /有新地点显示不出来/);
});

const PAGE = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
/** 从 start 起截到 end 第一次出现处（都必须找得到） */
function between(start: string, end: string): string {
	const a = PAGE.indexOf(start);
	assert.ok(a >= 0, `页面里找不到 ${start}`);
	const b = PAGE.indexOf(end, a + start.length);
	assert.ok(b > a, `页面里 ${start} 后面找不到 ${end}`);
	return PAGE.slice(a, b);
}

test('旧页面接线：adopt 每次用原始存档判断；恢复、换码两条路径也传原始存档', () => {
	const adopt = between('function adopt(remote: unknown', '\n\t\t\t}\n');
	assert.match(adopt, /const st = pageStale\(remote, clean, LOC_IDS\);/);
	assert.match(adopt, /staleBlocked = st === 'event';/, 'staleBlocked 每次重算（事件在别处处理掉后要复位）');
	assert.match(adopt, /if \(st\) stalePage = true;/);
	assert.ok(adopt.indexOf('if (!clean) return false;') < adopt.indexOf('pageStale('), '清洗不过的存档不判断');
	// cloudSave 给的是清洗过的存档（pending 已是 null），拿它给 adopt 判不出来
	assert.doesNotMatch(PAGE, /adopt\(clean\b/);
	assert.match(between('async function recode()', '\n\t\t\t}\n'), /adopt\(data\.state, '同步码已更新'\)/);
	assert.match(between('async function restoreFrom(', '\n\t\t\t}\n'), /adopt\(data\.state, why\)/);
});

test('旧页面接线：提示卡排在事件结果之后、上榜提示之前；有事件时不抢', () => {
	const fn = between('function renderEvent() {', 'paint(modal, lbAskHtml());');
	const at = fn.indexOf('if (!ev && stalePage && !staleSnooze) {');
	assert.ok(at > fn.indexOf('if (!ev && eventResult) {'), '事件结果页先显示');
	const branch = fn.slice(at);
	assert.match(branch, /paint\(modal, staleHtml\(staleBlocked\)\);/);
	assert.match(branch, /modal\.classList\.remove\('hidden'\);\s*game\.inert = true;/);
	assert.match(branch, /drawer = null;/, '收掉后面的抽屉');
	assert.match(branch, /modalShown = 'stale';\s*return;/);
});

test('旧页面接线：两个按钮在点击白名单里，并且各有分支（漏了白名单按钮点不动，页面被锁死）', () => {
	const sel = /closest<HTMLElement>\('(\[data-tab\],[^']*)'\)/.exec(PAGE)?.[1] ?? '';
	const items = sel.split(',');
	assert.ok(items.includes('[data-stale-reload]'), '点击白名单里要有 [data-stale-reload]');
	assert.ok(items.includes('[data-stale-later]'), '点击白名单里要有 [data-stale-later]');
	assert.match(PAGE, /else if \('staleReload' in d\) location\.reload\(\);/);
	assert.match(PAGE, /else if \('staleLater' in d\) \{ staleSnooze = true; renderEvent\(\); \}/);
});

test('旧页面接线：只有卡在不认识的事件上时才换失败提示，其余照旧显示服务器给的原因', () => {
	assert.match(PAGE, /toast\(staleBlocked \? '页面是旧版本，刷新后才能继续' : data\.msg \|\| '没做成，过一会儿再试；一直不行就刷新页面', true\)/);
	assert.doesNotMatch(PAGE, /toast\(stalePage \?/, '不能用粘性的 stalePage 盖掉所有失败原因');
});
