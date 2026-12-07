// 当地人才知道（data/facts.ts LOCAL_TIPS）和到达时的小知识提示（ui/fact-toast.ts）：数据出处、解锁、弹哪条、开关、页面接线
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { achievements } from '../../src/game/core/achievements.ts';
import { createCharacter } from '../../src/game/core/character.ts';
import { localTips, placeFacts, travel } from '../../src/game/core/engine.ts';
import type { PlayerState } from '../../src/game/core/types.ts';
import { FACTS, LOCAL_TIPS } from '../../src/game/data/facts.ts';
import { NATURE } from '../../src/game/data/nature.ts';
import { WA, WORLD } from '../../src/game/data/wa.ts';
import { EN } from '../../src/game/i18n/strings/en.ts';
import { ZH_HANS } from '../../src/game/i18n/strings/zh-Hans.ts';
import { ZH_HANT } from '../../src/game/i18n/strings/zh-Hant.ts';
import { factBase, factToastText, newFact } from '../../src/game/ui/fact-toast.ts';
import { parsePrefs, TIP_OPTIONS } from '../../src/game/ui/prefs.ts';

const base = createCharacter({ id: 'ftoast-1', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: 'perth', seed: 3 });
const make = (o: Partial<PlayerState>): PlayerState => ({ ...structuredClone(base), ...o });

test('当地人才知道数据：地点存在；每条有 https 出处、不超过 60 字、不和小知识或自然现象说明重复', () => {
	const ids = new Set(WORLD.locations.map((l) => l.id));
	const old = new Set([...Object.values(FACTS).flat().map((f) => f.text), ...NATURE.flatMap((d) => (d.local ?? []).map((t) => t.text))]);
	const seen = new Set<string>();
	let n = 0;
	for (const [loc, list] of Object.entries(LOCAL_TIPS)) {
		assert.ok(ids.has(loc), `地点 ${loc}`);
		assert.ok(list.length >= 1 && list.length <= 3, `${loc} 1–3 条`);
		for (const t of list) {
			n++;
			assert.ok(t.source.startsWith('https://'), t.source);
			assert.ok([...t.text].length <= 60, t.text);
			assert.ok(!old.has(t.text) && !seen.has(t.text), `重复：${t.text}`);
			seen.add(t.text);
		}
	}
	assert.ok(n >= 30, `至少 30 条（现在 ${n}）`);
});

test('当地人才知道出处：每条都来自采集结果里的原始出处（不凭印象补链接）', () => {
	const dir = new URL('../../tools/earth/openclaw/inbox/', import.meta.url);
	const collected = new Map<string, Set<string>>(); // 出处 → 采集时对应的地点
	for (const f of readdirSync(dir).filter((f) => f.startsWith('things-to-do-') && f.endsWith('.json'))) {
		for (const l of JSON.parse(readFileSync(new URL(f, dir), 'utf8')).locations) {
			for (const x of l.local ?? []) {
				if (!collected.has(x.source_url)) collected.set(x.source_url, new Set());
				collected.get(x.source_url)!.add(l.id);
			}
		}
	}
	assert.ok(collected.size >= 40, '采集结果读到了');
	for (const [loc, list] of Object.entries(LOCAL_TIPS)) {
		for (const t of list) {
			assert.ok(collected.has(t.source), `${loc}：${t.source} 不在采集结果里`);
			assert.ok(collected.get(t.source)!.has(loc), `${loc}：${t.source} 采集时属于 ${[...collected.get(t.source)!]}`);
		}
	}
});

test('当地人才知道解锁：第 n 次到访解锁第 n 条；不算进小知识成就', () => {
	const loc = 'bunbury';
	assert.equal(LOCAL_TIPS[loc].length, 3);
	assert.deepEqual(localTips(make({ visited: {} }), loc).map((t) => t.unlocked), [false, false, false]);
	assert.deepEqual(localTips(make({ visited: { bunbury: 2 } }), loc).map((t) => t.unlocked), [true, true, false]);
	assert.deepEqual(localTips(make({ visited: { bunbury: 9 } }), loc).map((t) => t.unlocked), [true, true, true]);
	assert.deepEqual(localTips(make({}), 'kalgoorlie'), [], '没有的地点是空的');
	// 成就只数小知识：5 个地点各来 3 次正好 15 张，和加当地常识以前一样
	const visited = Object.fromEntries(WA.locations.slice(0, 5).map((l) => [l.id, 3]));
	assert.ok(achievements(make({ visited }), WA).find((a) => a.def.id === 'facts-15')!.done);
	const four = Object.fromEntries(WA.locations.slice(0, 4).map((l) => [l.id, 9]));
	assert.ok(!achievements(make({ visited: four }), WA).find((a) => a.def.id === 'facts-15')!.done, '4 个地点来再多次也只有 12 张');
	assert.equal(placeFacts(make({ visited: { bunbury: 9 } }), loc).length, 3, '小知识还是 3 条');
});

test('到达提示：基线为空、换了存档、次数没涨都不弹；涨了先弹当地人才知道，没有就弹小知识，都没有不弹', () => {
	const s = make({ loc: 'bunbury', visited: { perth: 1, bunbury: 1 } });
	assert.equal(newFact(null, s), null, '刚打开页面只记基线');
	assert.equal(newFact(factBase(s), s), null, '次数没涨');
	assert.equal(newFact({ id: 'other', visited: {} }, s), null, '换了存档');
	const t = newFact({ id: s.id, visited: { perth: 1 } }, s)!;
	assert.deepEqual([t.loc, t.index, t.local, t.total], ['bunbury', 0, true, 3]);
	assert.equal(t.fact, LOCAL_TIPS.bunbury[0]);
	// 卡尔古利没有当地常识：弹小知识
	const p = make({ loc: 'kalgoorlie', visited: { perth: 1, kalgoorlie: 2 } });
	const tp = newFact({ id: p.id, visited: { perth: 1, kalgoorlie: 1 } }, p)!;
	assert.deepEqual([tp.index, tp.local], [1, false]);
	assert.equal(tp.fact, FACTS.kalgoorlie[1]);
	// 第 4 次来：两组都解锁完了
	const b4 = make({ loc: 'bunbury', visited: { bunbury: 4 } });
	assert.equal(newFact({ id: b4.id, visited: { bunbury: 3 } }, b4), null);
	// 别的地点次数涨了（比如同步来的）不算：只看此刻所在的地方
	const other = make({ loc: 'perth', visited: { perth: 1, bunbury: 1 } });
	assert.equal(newFact({ id: other.id, visited: { perth: 1 } }, other), null);
	// 基线是拷贝：之后改存档不影响基线
	const b = factBase(s);
	s.visited.bunbury = 5;
	assert.equal(b.visited.bunbury, 1);
});

test('到达提示和真的出行接得上：开车到弗里曼特尔，弹那里解锁的第一条', () => {
	const s = make({});
	const before = factBase(s);
	const r = travel(structuredClone(s), WA, 'fremantle', 'road');
	assert.ok(r.ok);
	const t = newFact(before, r.state)!;
	assert.equal(t.loc, 'fremantle');
	assert.equal(t.index, 0);
	assert.equal(t.local, !!LOCAL_TIPS.fremantle?.length);
	const txt = factToastText({ loc: 'bunbury', index: 0, fact: LOCAL_TIPS.bunbury[0], total: 3, local: true }, '班伯里');
	assert.ok(txt.startsWith('📖 当地人才知道 · 班伯里（1/3）：'));
	assert.match(factToastText({ loc: 'perth', index: 1, fact: FACTS.perth[1], total: 3, local: false }, '珀斯'), /^📖 小知识 · 珀斯（2\/3）：/);
});

test('设置：到达时的小知识默认开，能关；三种语言都有名字和说明', () => {
	assert.equal(parsePrefs(null).factToast, true);
	assert.equal(parsePrefs(JSON.stringify({ factToast: false })).factToast, false);
	assert.equal(parsePrefs(JSON.stringify({ factToast: 1 })).factToast, true, '坏值退回默认');
	assert.ok(TIP_OPTIONS.some(([k, name, hint]) => k === 'factToast' && name === 'pref.tip.fact-toast' && hint === 'pref.tip.fact-toast.hint'));
	for (const t of [ZH_HANS, ZH_HANT, EN] as Record<string, string>[]) {
		assert.ok(t['pref.tip.fact-toast'] && t['pref.tip.fact-toast.hint']);
	}
});

test('页面接线：每次画完调用；先记基线再看开关；有事件时一直等；弹出后卡片展开；卡片列出当地人才知道', () => {
	const src = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.match(src, /maybeNatureToast\(\);\n\t+maybeFactToast\(\);/);
	const fn = src.slice(src.indexOf('function maybeFactToast()'), src.indexOf('/** 今天页「在这里」的世界经济一行 */'));
	// 基线每次都更新，关着开关时也更新：重新打开不会把攒下的弹出来
	assert.match(fn, /const t = factArm \? newFact\(factSeen, s\) : null;\n\t+factArm = false;\n\t+factSeen = factBase\(s\);/);
	// 只认自己动作带来的那一版：actOnce 在「返回的正好是动作前那一版的下一版」里置真；同步、冲突采用的别处进度不弹
	const act = src.slice(src.indexOf('async function actOnce('), src.indexOf('async function actOnce(') + 3000);
	assert.match(act, /if \(data\.ok && state && state\.rev === nextRev\(before\.rev\)\) \{\n\t+lastDelta = stateDelta\(before, state\);\n\t+factArm = true;/);
	assert.equal(src.split('factArm = true').length - 1, 1, '只有 actOnce 置真');
	// 玩家收起卡片就不再强制展开
	assert.match(src, /el\?\.classList\?\.contains\('fact-card'\) && !el\.open\) factOpenLoc = '';/);
	// 按钮直接打开「地点」抽屉
	assert.match(src, /data-drawer-go="\$\{esc\(go\.drawer\)\}"/);
	assert.match(src, /if \(d\.drawerGo && Object\.hasOwn\(placeGroups, d\.drawerGo\)\) \{ drawer = d\.drawerGo; renderPanel\(\); \}/);
	assert.ok(fn.indexOf('factSeen = factBase(s)') < fn.indexOf('!prefs.factToast'));
	assert.match(fn, /if \(s\.pending\) \{ factToastTimer = window\.setTimeout\(\(\) => show\(tries\), 1500\); return; \}/);
	assert.match(fn, /s\.loc !== t\.loc/, '走开了就不弹');
	assert.match(fn, /factOpenLoc = t\.loc;\n\t+toast\(factToastText\(t, getLocation\(region, t\.loc\)\?\.name \?\? t\.loc\), false, \{ label: '看小知识', tab: 'place', drawer: 'place' \}\);/);
	assert.match(src, /const tips = localTips\(s, loc\.id\);/);
	assert.match(src, /factOpenLoc === loc\.id \? ' open' : ''/);
	assert.match(src, /<b>📌 当地人才知道<\/b><\/p>\$\{tips\.map\(tipRow\)\.join\(''\)\}/);
	// 当地人才知道锁着时不写「第几次来」：解锁还算闲聊听来的
	assert.match(src, /const tipRow = \(t: [^\n]*t\.unlocked \? factRow\(t, i\) : `[^`]*聊得投机时解锁/);
	assert.match(src, /'guide' \| 'recap' \| 'achToast' \| 'worldToast' \| 'natureToast' \| 'factToast'/);
});
