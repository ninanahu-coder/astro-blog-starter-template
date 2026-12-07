// 自然现象提醒（ui/nature-alerts.ts）：谁会被提醒、什么时候、只提醒一次、开关、页面接线
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCharacter } from '../../src/game/core/character.ts';
import { nextWindow, whyNot } from '../../src/game/core/nature.ts';
import { dayOf } from '../../src/game/core/time.ts';
import type { PlayerState } from '../../src/game/core/types.ts';
import { getNature } from '../../src/game/core/nature.ts';
import { WA } from '../../src/game/data/wa.ts';
import { EN } from '../../src/game/i18n/strings/en.ts';
import { ZH_HANS } from '../../src/game/i18n/strings/zh-Hans.ts';
import { ZH_HANT } from '../../src/game/i18n/strings/zh-Hant.ts';
import { wholeSpan, addNatureSeen, NATURE_ALERT_DAYS, NATURE_SEEN_MAX, natureAlertKey, natureAlerts, natureAlertText, nextNatureAlert, parseNatureSeen } from '../../src/game/ui/nature-alerts.ts';
import { parsePrefs, TIP_OPTIONS } from '../../src/game/ui/prefs.ts';

const base = createCharacter({ id: 'nalert-1', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: 'perth', seed: 7 });
const make = (o: Partial<PlayerState>): PlayerState => ({ ...structuredClone(base), ...o });
const broome = WA.locations.find((l) => l.id === 'broome')!;
const stair = getNature('staircase-moon')!;

/** 找一个时刻：登月阶梯在布鲁姆的下一次正好是 k 天后（傍晚前，k=0 时还没开始） */
function clockBefore(k: number): number {
	for (let d = 1; d < 3 * 365; d++) {
		const t = d * 1440 + 8 * 60; // 早上 8 点
		const span = nextWindow(stair, broome, t, 5);
		if (span && dayOf(span[0]) - d === k && span[0] > t) return t;
	}
	throw new Error('三年里找不到');
}

test('提醒：去过的地方、还没看过、两天内才提醒', () => {
	const t = clockBefore(1);
	// 没去过布鲁姆：不提醒
	assert.ok(!natureAlerts(make({ loc: 'perth', clock: t, visited: { perth: 1 } }), WA).some((a) => a.def.id === 'staircase-moon'));
	// 去过：提醒，明天，在布鲁姆
	const s = make({ loc: 'perth', clock: t, visited: { perth: 1, broome: 2 } });
	const a = natureAlerts(s, WA).find((x) => x.def.id === 'staircase-moon')!;
	assert.ok(a, '去过布鲁姆要提醒');
	assert.equal(a.inDays, 1);
	assert.equal(a.here, false);
	assert.equal(a.key, natureAlertKey('staircase-moon', 'broome', dayOf(t) + 1));
	const text = natureAlertText(a, s.clock);
	assert.match(text, /^🌕 明天 \d{1,2}:\d\d–\d{1,2}:\d\d，布鲁姆能看登月阶梯（第一次看声望 \+5）$/);
	// 已经看过：不提醒
	assert.ok(!natureAlerts(make({ loc: 'perth', clock: t, visited: { broome: 1 }, nature: { seen: ['staircase-moon'], sets: [] } }), WA).some((x) => x.def.id === 'staircase-moon'));
	// 人就在布鲁姆（没记过到访也算）：这里
	const h = natureAlerts(make({ loc: 'broome', clock: t, visited: {} }), WA).find((x) => x.def.id === 'staircase-moon')!;
	assert.equal(h.here, true);
	assert.match(natureAlertText(h, t), /，这里能看登月阶梯/);
});

test('提醒：超过两天的不提醒；三天后的到了前两天才提醒', () => {
	const t = clockBefore(NATURE_ALERT_DAYS + 1);
	const s = make({ loc: 'broome', clock: t });
	assert.ok(!natureAlerts(s, WA).some((a) => a.def.id === 'staircase-moon'));
	const later = natureAlerts(make({ loc: 'broome', clock: t + 1440 }), WA).find((a) => a.def.id === 'staircase-moon');
	assert.ok(later);
	assert.equal(later.inDays, NATURE_ALERT_DAYS);
	assert.match(natureAlertText(later, t + 1440), /^🌕 后天 /);
});

test('提醒：别处已经开始的那段赶不过去，不提醒；这里正在看得到的写「现在到」', () => {
	const t0 = clockBefore(0);
	const span = nextWindow(stair, broome, t0, 1)!;
	const mid = span[0] + 15;
	assert.ok(!natureAlerts(make({ loc: 'perth', clock: mid, visited: { broome: 1 } }), WA).some((a) => a.def.id === 'staircase-moon' && dayOf(a.span[0]) === dayOf(mid)));
	const here = natureAlerts(make({ loc: 'broome', clock: mid }), WA).find((a) => a.def.id === 'staircase-moon')!;
	assert.ok(here.span[0] <= mid);
	assert.match(natureAlertText(here, mid), /^🌕 现在到 \d{1,2}:\d\d，这里能看登月阶梯/);
});

test('提醒：每种现象只取一处，此刻所在的地方优先；按时间排', () => {
	for (let d = 1; d < 400; d += 3) {
		const s = make({ loc: 'albany', clock: d * 1440 + 6 * 60, visited: Object.fromEntries(WA.locations.map((l) => [l.id, 1])) });
		const list = natureAlerts(s, WA);
		const ids = list.map((a) => a.def.id);
		assert.equal(new Set(ids).size, ids.length, '每种只一条');
		for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].span[0] <= list[i].span[0], '按时间排');
		for (const a of list) {
			assert.ok(a.inDays >= 0 && a.inDays <= NATURE_ALERT_DAYS);
			if (a.def.locs.includes('albany') && !a.here) {
				// 奥尔巴尼也能看，却选了别处：只能是奥尔巴尼两天内看不到
				const own = nextWindow(a.def, WA.locations.find((l) => l.id === 'albany')!, s.clock, NATURE_ALERT_DAYS);
				assert.ok(!own || dayOf(own[0]) - d > NATURE_ALERT_DAYS, `${a.def.id} 应优先奥尔巴尼`);
			}
		}
	}
});

test('只提醒一次：记过的跳到下一条；本机记录当不可信数据', () => {
	const t = clockBefore(1);
	const s = make({ loc: 'broome', clock: t });
	const first = nextNatureAlert(s, WA, [])!;
	assert.ok(first);
	const seen = addNatureSeen([], first.key);
	assert.notEqual(nextNatureAlert(s, WA, seen)?.key, first.key);
	// 坏数据
	assert.deepEqual(parseNatureSeen(null), []);
	assert.deepEqual(parseNatureSeen('{bad'), []);
	assert.deepEqual(parseNatureSeen('{"a":1}'), []);
	assert.deepEqual(parseNatureSeen(JSON.stringify(['ok-1@broome@12', '<img>@x@1', 5, 'ok-1@broome@12', 'a@b@x'])), ['ok-1@broome@12']);
	assert.deepEqual(addNatureSeen(['a@b@1'], 'bad key'), ['a@b@1']);
	// 上限：只留最近的
	let many: string[] = [];
	for (let i = 0; i < NATURE_SEEN_MAX + 10; i++) many = addNatureSeen(many, `x@y@${i}`);
	assert.equal(many.length, NATURE_SEEN_MAX);
	assert.equal(many[many.length - 1], `x@y@${NATURE_SEEN_MAX + 9}`);
	assert.equal(parseNatureSeen(JSON.stringify(many)).length, NATURE_SEEN_MAX);
});

test('提醒文字：收费的写价钱', () => {
	const t = clockBefore(1);
	const a = natureAlerts(make({ loc: 'broome', clock: t }), WA).find((x) => x.def.id === 'staircase-moon')!;
	const paid = { ...a, def: { ...a.def, price: 120 } };
	assert.match(natureAlertText(paid, t), /（第一次看声望 \+5，要 \$120）$/);
});

test('开关：默认开，设置页有这一项，三种语言都有文字，关掉能存住', () => {
	assert.equal(parsePrefs(null).natureToast, true);
	assert.ok(TIP_OPTIONS.some(([k, name, hint]) => k === 'natureToast' && name === 'pref.tip.nature-toast' && hint === 'pref.tip.nature-toast.hint'));
	assert.equal(ZH_HANS['pref.tip.nature-toast'], '自然现象提醒');
	assert.equal(ZH_HANT['pref.tip.nature-toast'], '自然現象提醒');
	assert.equal(EN['pref.tip.nature-toast'], 'Nature alerts');
	assert.equal(parsePrefs(JSON.stringify({ natureToast: false })).natureToast, false);
	assert.equal(parsePrefs(JSON.stringify({ natureToast: 'no' })).natureToast, true, '坏值退回默认');
});

test('页面接线：每次画完调用；尊重开关；弹出来才记；按钮去这里或出行页', () => {
	const src = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.match(src, /maybeWorldToast\(\);\n\t+maybeNatureToast\(\);/);
	const fn = src.slice(src.indexOf('function maybeNatureToast()'), src.indexOf('/** 今天页「在这里」的世界经济一行 */'));
	assert.match(fn, /!prefs\.natureToast/);
	assert.match(fn, /s\.pending/);
	// 关掉开关时也清掉「算过」的记号，重新打开能马上提醒
	assert.match(fn, /if \(!s \|\| !prefs\.natureToast\) \{ natureToastKey = ''; natureCalcAt = ''; return; \}/);
	// 记「提醒过」在 toast 之前紧挨着，且只在 show 里（让路时不记）
	assert.equal(fn.split('store.set(NATURE_ALERT_KEY').length - 1, 1);
	assert.match(fn, /store\.set\(NATURE_ALERT_KEY, JSON\.stringify\(addNatureSeen\(seen, now\.key\)\)\);\n\t+toast\(natureAlertText\(now, s\.clock\), false, now\.here \? \{ label: '去看看', tab: 'place' \} : \{ label: '去出行', tab: 'go' \}\);/);
	assert.match(src, /'guide' \| 'recap' \| 'achToast' \| 'worldToast' \| 'natureToast'/);
});

test('跨午夜的夜间窗口接成一段：写「次日」，过了午夜不再提醒一次', () => {
	const ex = WA.locations.find((l) => l.id === 'exmouth')!;
	const turtle = getNature('turtle-nesting')!;
	let found = 0;
	for (let d = 1; d < 3 * 365 && found < 5; d++) {
		const t = d * 1440 + 22 * 60;
		if (whyNot(turtle, ex, t) || whyNot(turtle, ex, t + 150)) continue; // 22:00 和次日 0:30 都看得到
		found++;
		const s = make({ loc: 'exmouth', clock: t });
		const a = natureAlerts(s, WA).find((x) => x.def.id === 'turtle-nesting')!;
		assert.ok(a.span[1] > (d + 1) * 1440, '整段过了午夜');
		assert.match(natureAlertText(a, t), /^🐢 现在到 次日 \d{1,2}:\d\d，这里能看/);
		const after = natureAlerts(make({ loc: 'exmouth', clock: t + 150 }), WA).find((x) => x.def.id === 'turtle-nesting')!;
		assert.equal(after.key, a.key, '同一个夜晚同一个提醒');
		assert.equal(after.start, a.start);
		assert.equal(after.span[1], a.span[1]);
		assert.deepEqual(wholeSpan(turtle, ex, [t + 150, t + 165]), { start: a.start, end: a.span[1] });
	}
	assert.ok(found >= 3, `三年里只找到 ${found} 个跨午夜的晚上`);
});

test('别处正开着的那段跳过，但明天、后天的照样提醒', () => {
	const alb = WA.locations.find((l) => l.id === 'albany')!;
	const wh = getNature('whales-albany')!;
	let found = 0;
	for (let d = 1; d < 3 * 365 && found < 5; d++) {
		const t = d * 1440 + 12 * 60;
		if (whyNot(wh, alb, t)) continue; // 中午正看得到
		const later = nextWindow(wh, alb, (d + 1) * 1440, 1);
		if (!later) continue;
		found++;
		const a = natureAlerts(make({ loc: 'perth', clock: t, visited: { albany: 1 } }), WA).find((x) => x.def.id === 'whales-albany')!;
		assert.ok(a, `第 ${d} 天：明天或后天还有，要提醒`);
		assert.ok(a.span[0] > t && a.inDays >= 1);
		assert.equal(a.span[0], later[0]);
	}
	assert.ok(found >= 3);
});
