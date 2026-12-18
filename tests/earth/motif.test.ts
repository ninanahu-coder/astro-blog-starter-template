// 任务和能力的图形（12-18 本地优化）：图标、进度圆环、涨了多少、从上次长到现在
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { SKILL_KEYS } from '../../src/game/core/types.ts';
import { GOAL_MOTIF, gainChip, goalMedal, growStyle, medal, SeenValues, SKILL_MOTIF, skillMedal } from '../../src/game/ui/motif.ts';
import { LUCIDE_NAMES } from '../../src/game/ui/lucide-sprite.ts';
import { goalsCard, type Goal } from '../../src/game/ui/goals.ts';
import { skillBar } from '../../src/game/ui/growth.ts';

const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

test('每项能力、每类目标都有雪碧图里的图标和不同色相', () => {
	for (const k of SKILL_KEYS) assert.ok(LUCIDE_NAMES.includes(SKILL_MOTIF[k].icon), k);
	assert.equal(new Set(SKILL_KEYS.map((k) => SKILL_MOTIF[k].hue)).size, SKILL_KEYS.length, '能力颜色互不相同');
	for (const kind of ['story', 'promo', 'skill', 'study', 'pet', 'level', 'ach', 'paper', 'visa', 'house', 'shop', 'side']) assert.ok(LUCIDE_NAMES.includes(GOAL_MOTIF[kind].icon), kind);
});

test('奖章：圆环按进度画、钳在 0–100；只有比上次大才播生长；读屏跳过', () => {
	const a = medal('star', 45, 62.34);
	assert.match(a, /^<span class="medal" style="--hue:45;--p:62.3;--f:62.3" aria-hidden="true">/);
	assert.match(a, /stroke-dasharray="62.3 100"/);
	assert.match(a, /<use href="#lu-star"\/>/);
	assert.match(medal('star', 45, 250), /stroke-dasharray="100 100"/);
	assert.match(medal('star', 45, -5), /stroke-dasharray="0 100"/);
	assert.match(medal('star', 45, NaN), /stroke-dasharray="0 100"/);
	const g = skillMedal('swimming', 40, 32);
	assert.match(g, /class="medal sk grow" style="--hue:190;--p:40;--f:32"/);
	assert.doesNotMatch(skillMedal('swimming', 40, 45), /grow/, '掉了不播生长');
	assert.doesNotMatch(skillMedal('swimming', 40), /grow/, '第一次看到不播');
	assert.match(goalMedal('nonsense', 10), /lu-target/, '没见过的类别用通用图标');
});

test('涨了多少：≥0.1 才显示，掉了或第一次看到不显示', () => {
	assert.equal(gainChip(12.34, 12), '<span class="gain-chip" aria-hidden="true">+0.3</span>');
	assert.equal(gainChip(12.04, 12), '');
	assert.equal(gainChip(11, 12), '');
	assert.equal(gainChip(11, undefined), '');
});

test('进度条从上次长到现在：只在变大时带 --from', () => {
	assert.equal(growStyle(50), 'width:50%');
	assert.equal(growStyle(50, 20), 'width:50%;--from:20%');
	assert.equal(growStyle(50, 70), 'width:50%');
	assert.match(skillBar('swimming', 30, esc, 25), /<i style="width:30%;--from:25%">/);
	assert.match(skillBar('swimming', 30, esc), /<i style="width:30%">/);
});

test('记住上次的值：同一角色取上次，换角色清空', () => {
	const s = new SeenValues();
	assert.equal(s.swap('a', 'x', 1), undefined);
	assert.equal(s.swap('a', 'x', 2), 1);
	assert.equal(s.swap('b', 'x', 5), undefined, '换了角色不拿别人的值');
	assert.equal(s.swap('b', 'x', 6), 5);
});

test('目标卡：每行有类别奖章和原来的类别字；进度涨了的那行播动画', () => {
	const g: Goal = { id: 'skill:swimming:40', kind: 'skill', tag: '能力', title: '游泳到 40', detail: '还差 7', pct: 82, go: { tab: 'me', metab: 'overview' } };
	const html = goalsCard([g], '', esc, () => 70);
	assert.match(html, /<span class="goal-lead"><span class="medal gl grow" style="--hue:150;--p:82;--f:70"/);
	assert.match(html, /<span class="goal-tag">能力<\/span>/);
	assert.match(html, /<i style="width:82%;--from:70%">/);
	assert.doesNotMatch(goalsCard([g], '', esc), /grow|--from/, '没有上次的值就不动');
});

test('页面：动画都在「不减少动态效果」里；深色主题有奖章配色；能力行用奖章代替 emoji', () => {
	const astro = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	const block = astro.slice(astro.indexOf('@media (prefers-reduced-motion: no-preference) {\n\t\t\t\t.medal.grow'));
	assert.ok(block.length > 0);
	const end = block.indexOf('\n\t\t\t}\n');
	for (const sel of ['.medal.grow .m-fill', '.bar i[style*=\'--from\']', '.gain-chip', '.goals .goal.fresh {']) assert.ok(block.slice(0, end).includes(sel), sel);
	assert.match(astro, /@media \(prefers-color-scheme: dark\) \{ \.medal \{/);
	assert.match(astro, /skillMedal\(k, s\.skills\[k\], was\)/);
	assert.doesNotMatch(astro, /<div class="skill"><span>\$\{SKILL_META\[k\]\.icon\}<\/span>/, '能力行不再只放 emoji');
});

// ---- 12-18 独立审查后的修正 ----
test('记住上次的值：涨了以后 2.5 秒内别的原因重画，起点不变（「+N」不会立刻没了）；过了窗口起点追上现在', () => {
	let now = 0;
	const s = new SeenValues(2500, () => now);
	assert.equal(s.swap('a', 'x', 10), undefined);
	now = 100;
	assert.equal(s.swap('a', 'x', 12), 10, '涨了：起点是 10');
	now = 1500;
	assert.equal(s.swap('a', 'x', 12), 10, '窗口内重画：还是 10');
	now = 2700;
	assert.equal(s.swap('a', 'x', 12), 12, '过了窗口：起点追上现在，不再播');
	now = 2800;
	assert.equal(s.swap('a', 'x', 13), 12);
});

test('目标行：第一次出现才带 fresh（进场动画），之后重画不再播', () => {
	const g: Goal = { id: 'g1', kind: 'skill', tag: '能力', title: 't', detail: 'd', pct: 10, go: { tab: 'me' } };
	assert.match(goalsCard([g], '', esc), /<div class="goal fresh">/);
	assert.match(goalsCard([g], '', esc, () => 10), /<div class="goal">/);
});

test('页面：能力卡、任务卡懒算（只在真的画出来时取上次的值）；奖章只转圆环不转图标；下一步按钮保留原来的按下效果', () => {
	const astro = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.match(astro, /get skills\(\) \{ return `<div class="card" id="card-skills"/);
	assert.match(astro, /get quests\(\) \{ return questHtml\(\); \}/);
	assert.match(astro, /\.medal > svg:not\(\.lu\) \{[^}]*rotate\(-90deg\)/);
	assert.doesNotMatch(astro, /\.medal svg \{[^}]*rotate/);
	assert.match(astro, /\.next > button:active:not\(:disabled\) \{ transform: translateY\(1px\); \}/);
	assert.match(astro, /\.goals \.goal\.fresh \{ animation: goal-in/);
});
