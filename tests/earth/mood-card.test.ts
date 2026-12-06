// 心情卡（v146，ui/mood-card.ts）：心情条、离下一档多远、心事四种状态和一键缓解、顶栏心情签、新心事提示、求助渠道链接
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mood } from '../../src/game/core/attributes.ts';
import { createCharacter } from '../../src/game/core/character.ts';
import { addMoodlet } from '../../src/game/core/engine.ts';
import { mindSignals } from '../../src/game/core/mind.ts';
import { HELP_LINES, MIND, MIND_TIPS } from '../../src/game/data/mind.ts';
import { WA } from '../../src/game/data/wa.ts';
import { enteredLowSpell, helpHtml, leftLabel, mindButton, moodCardHtml, moodChip, moodGauge, newWorries, nextTier, worryNudge, worryState } from '../../src/game/ui/mood-card.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const make = (origin = 'surfer', over: Partial<PlayerState> = {}): PlayerState =>
	structuredClone({ ...createCharacter({ id: 'mood-card', name: '测', avatar: '🧑', origin, region: 'wa', spawn: WA.spawn, seed: 7 }), clock: at(10, 2), mind: { day: 2, low: 0 }, ...over });
const setNeeds = (s: PlayerState, v: number) => { for (const k of Object.keys(s.needs) as (keyof typeof s.needs)[]) s.needs[k] = v; return s; };
const count = (html: string, needle: string) => html.split(needle).length - 1;

test('离下一档：四档分界和 moodTier 一致；最高档返回 null', () => {
	assert.deepEqual(nextTier(0), { need: 25, name: '一般', check: 0 });
	assert.deepEqual(nextTier(24), { need: 1, name: '一般', check: 0 });
	assert.deepEqual(nextTier(25), { need: 25, name: '愉快', check: 5 });
	assert.deepEqual(nextTier(84), { need: 1, name: '亢奋', check: 10 });
	assert.equal(nextTier(85), null);
	assert.equal(nextTier(100), null);
});

test('心情条：指针位置钳到 0–100，读屏念出档位和差多少', () => {
	assert.match(moodGauge(47), /left:47%/);
	assert.match(moodGauge(47), /aria-label="心情 47，一般。再加 3 到愉快"/);
	assert.match(moodGauge(-5), /left:0%/);
	assert.match(moodGauge(130), /left:100%.*/);
	assert.match(moodGauge(90), /已经是最高一档/);
	assert.equal(count(moodGauge(50), 'class="mg-seg'), 4, '四段');
	// 四段宽度加起来是 100%
	const widths = [...moodGauge(50).matchAll(/width:(\d+)%/g)].map((m) => Number(m[1]));
	assert.equal(widths.reduce((a, b) => a + b, 0), 100);
});

test('剩余时间：两小时以上按小时，以下按分钟，至少 1 分钟', () => {
	assert.equal(leftLabel(120), '2 小时');
	assert.equal(leftLabel(119), '119 分钟');
	assert.equal(leftLabel(0.2), '1 分钟');
});

test('心事四种状态：现在有 / 明天可能有 / 被挡住 / 没事', () => {
	const sig = (over: Partial<ReturnType<typeof mindSignals>[number]>) => ({ key: 'lonely' as const, score: 0, trigger: 0.25, active: false, ...over });
	assert.equal(worryState(sig({ active: true, relievedBy: 'good-time' })), 'on', '生效中优先');
	assert.equal(worryState(sig({ relievedBy: 'good-time', score: 0.9 })), 'guarded');
	assert.equal(worryState(sig({ score: 0.25 })), 'soon', '到门槛');
	assert.equal(worryState(sig({ score: 0.24 })), 'calm');
});

test('调节按钮：写明时长、心情加多少、化解什么；有待处理事件时灰掉', () => {
	const s = make();
	const call = mindButton(s, 'call', esc, true);
	assert.match(call, /class="mind-btn primary" data-mind="call"/);
	assert.match(call, /40 分钟 · 心情 \+5 · 化解想家/);
	assert.doesNotMatch(call, /disabled/);
	// 第二十六轮 U12：没熟人时只缓解压力，按钮写明每天一次
	assert.match(mindButton(s, 'talk', esc), /30 分钟 · 心情 \+2 · 化解压力有点大 · 每天一次 · 还没有熟人，只能缓解压力/);
	assert.match(mindButton({ ...s, relations: { mia: { score: 40, last: {}, seen: [], known: [] } } }, 'talk', esc), /30 分钟 · 心情 \+4 · 化解有点孤单、压力有点大、想家 · 每天一次/);
	assert.match(mindButton({ ...s, pending: { eventId: 'x' } }, 'talk', esc), /disabled title="先处理眼前的事件"/);
});

test('心情卡：什么心事都没有时只说一句，不放一排心事行；下面放两个调节按钮', () => {
	const s = setNeeds(make(), 90);
	const html = moodCardHtml(s, esc);
	assert.match(html, /孤单、想家、压力都没有/);
	assert.equal(count(html, 'class="worry '), 0);
	assert.equal(count(html, 'data-mind="call"'), 1);
	assert.equal(count(html, 'data-mind="talk"'), 1);
	assert.match(html, /<details class="help">/, '求助渠道平时收起');
	assert.match(html, new RegExp(`心情 ${mood(s)} · `));
});

test('心情卡：有心事时排在最前，带原因、建议和一键缓解；按钮不重复出现', () => {
	const s = setNeeds(make('student', { clock: at(10, 10), mind: { day: 10, low: 0 }, cash: 10 }), 15);
	addMoodlet(s, 'homesick');
	addMoodlet(s, 'stressed');
	const html = moodCardHtml(s, esc);
	assert.match(html, /有 2 件心事压着/);
	const order = [...html.matchAll(/class="worry (on|soon|guarded|calm)"/g)].map((m) => m[1]);
	assert.deepEqual(order.slice(0, 2), ['on', 'on'], '现在有的排前面');
	assert.match(html, /原因：现金不够下一次每周开销|原因：身上快没钱了/);
	assert.match(html, /class="mind-btn primary" data-mind="call"/, '想家推荐打视频');
	assert.match(html, /data-tab="place"/, '孤单（社交 15，明天可能有）给出去今天页找人的入口');
	assert.equal(count(html, 'class="worry-acts quiet"'), 0, '心事行里有按钮时不再放一排');
});

test('心情卡：只是「明天可能有」时给办法，但不用实心按钮催', () => {
	const s = setNeeds(make(), 90);
	s.needs.social = 15;
	const html = moodCardHtml(s, esc);
	assert.match(html, /class="worry soon"/);
	assert.match(html, /class="mind-btn" data-mind="talk"/);
	assert.doesNotMatch(html, /primary/);
});

test('心情卡：被好心情挡住的心事写出挡了多久', () => {
	const s = setNeeds(make('student', { clock: at(10, 10), mind: { day: 10, low: 0 } }), 15);
	addMoodlet(s, 'called-home');
	const html = moodCardHtml(s, esc);
	assert.match(html, /被「和家里视频了」挡住了，还剩 24 小时/);
});

test('心情卡：低谷期换成鼓励的话，求助渠道自动展开', () => {
	const s = setNeeds(make('surfer', { mind: { day: 2, low: MIND.helpAfter + 1 } }), 10);
	const html = moodCardHtml(s, esc);
	assert.match(html, new RegExp(`已经连续 ${MIND.helpAfter + 1} 天心情低落了`));
	assert.match(html, /<details class="help" open>/);
});

test('求助渠道：每个号码都能直接点着打，短信用 sms:；外链新开且不带来源', () => {
	const html = helpHtml(false, esc);
	for (const h of HELP_LINES) for (const n of h.tel ?? []) assert.ok(html.includes(`href="tel:${n.replace(/\s/g, '')}"`), n);
	assert.ok(html.includes('href="tel:131114"') && html.includes('href="tel:000"'));
	assert.ok(html.includes('href="sms:0477131114"'));
	assert.equal(count(html, 'target="_blank" rel="noopener noreferrer"'), HELP_LINES.length);
	assert.doesNotMatch(html, /<details class="help" open>/);
});

test('顶栏心情签：档位、小圆点、读屏念出心事名字', () => {
	const s = setNeeds(make(), 90);
	const calm = moodChip(s, 90);
	assert.equal(calm.cls, '');
	assert.equal(calm.dot, false);
	assert.equal(calm.aria, '心情 亢奋 90。点开看心情的来源');
	addMoodlet(s, 'lonely');
	const w = moodChip(s, 40);
	assert.equal(w.cls, ' mid');
	assert.equal(w.dot, true);
	assert.equal(w.aria, '心情 一般 40，有心事：有点孤单。点开看心情的来源和缓解办法');
	assert.equal(moodChip(s, 24).cls, ' low');
	assert.equal(moodChip(s, 25).cls, ' mid');
	assert.equal(moodChip(s, 50).cls, '');
});

test('新心事：只报动作前没有、动作后生效的；提示说清去哪缓解', () => {
	const a = make();
	const b = structuredClone(a);
	addMoodlet(b, 'homesick');
	addMoodlet(b, 'well-fed');
	assert.deepEqual(newWorries(a, b), ['homesick']);
	assert.deepEqual(newWorries(b, b), [], '一直都有的不再报');
	assert.equal(worryNudge([]), '');
	assert.equal(worryNudge(['homesick', 'lonely']), '🌙 想家、🌧️ 有点孤单。点顶上的心情签，有一键能做的缓解办法');
});

test('第一次进入低谷期才提醒，之后几天不重复', () => {
	const a = make('surfer', { mind: { day: 2, low: MIND.helpAfter - 1 } });
	const b = make('surfer', { mind: { day: 3, low: MIND.helpAfter } });
	const c = make('surfer', { mind: { day: 4, low: MIND.helpAfter + 1 } });
	assert.equal(enteredLowSpell(a, b), true);
	assert.equal(enteredLowSpell(b, c), false);
	assert.equal(enteredLowSpell(a, a), false);
});

test('插值都过 esc：心事名字、建议、原因、求助渠道文字都经过传进来的 esc', () => {
	const s = setNeeds(make('student', { clock: at(10, 10), mind: { day: 10, low: 3 }, cash: 10 }), 10);
	addMoodlet(s, 'lonely');
	addMoodlet(s, 'stressed');
	const mark = (v: unknown) => `⟦${String(v)}⟧`;
	const html = moodCardHtml(s, mark);
	assert.ok(html.includes(`⟦${MIND_TIPS.lonely}⟧`));
	assert.ok(html.includes('⟦有点孤单⟧'));
	assert.match(html, /⟦原因|原因：⟦/);
	for (const h of HELP_LINES) assert.ok(html.includes(`⟦${h.desc}⟧`), h.name);
});

test('页面接线（v146）：心情卡、心情签、结果里的心情变化、新心事提示都接上了', async () => {
	const { readFileSync } = await import('node:fs');
	const page = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.match(page, /mood: moodCardHtml\(s, esc\)/, '「我」页用模块出心情卡');
	assert.match(page, /const mc = moodChip\(s, m\);/);
	assert.match(page, /class="moodchip\$\{mc\.cls\}\$\{mc\.dot \? ' worried' : ''\}"[^`]*aria-label="\$\{esc\(mc\.aria\)\}"/, '心情签带小圆点和读屏句子');
	assert.match(page, /push\('心情', mood\(b\) - mood\(a\), 1\)/, '动作结果写心情变化');
	assert.match(page, /if \(cue\) sfx\(cue\);\n\t*\/\/[^\n]*\n\t*const worries = newWorries\(before, state\);/, '新心事提示在出声之后');
	assert.match(page, /enteredLowSpell\(before, state\) \?/);
	assert.match(page, /if \(nudge\) setTimeout\(\(\) => toast\(nudge\)/);
	assert.match(page, /\[data-mind\]/, '点击名单里有 data-mind');
	assert.match(page, /Object\.hasOwn\(MIND_ACTS, d\.mind\)/);
	assert.doesNotMatch(page, /const mindHtml = /, '旧的页内心情卡删干净了');
});
