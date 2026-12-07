// 自然现象：月相、数据、出现频率、去看的动作、存档清洗、卡片（docs/earth-game/nature.md）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, parseAction } from '../../src/game/core/actions.ts';
import { cleanNature, createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { daysToFullMoon, moonAge, moonPhase, SYNODIC } from '../../src/game/core/moon.ts';
import { getNature, monthsLabel, natureAt, natureProgress, natureSoon, watchNature, whyNot, windowsOn } from '../../src/game/core/nature.ts';
import { realDayOfYear } from '../../src/game/core/sky.ts';
import type { PlayerState } from '../../src/game/core/types.ts';
import { NATURE, NATURE_GROUPS, NATURE_SET_BONUS, type NatureDef } from '../../src/game/data/nature.ts';
import { WEATHERS } from '../../src/game/data/weather.ts';
import { WA, WORLD } from '../../src/game/data/wa.ts';
import { natureCard, natureDexHtml } from '../../src/game/ui/nature-card.ts';

const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const YEAR = 112;
const base = createCharacter({ id: 'nature-1', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: 'perth', seed: 7 });
const make = (o: Partial<PlayerState>): PlayerState => ({ ...base, cash: 1000, ...o });
const locOf = (id: string) => WORLD.locations.find((l) => l.id === id)!;
/** 这个现象在这个地点第一次能看的时刻（从第 0 天找，最多三年） */
function firstWindow(def: NatureDef, loc: string): number {
	for (let d = 0; d < YEAR * 3; d++) {
		const w = windowsOn(def, locOf(loc), d);
		if (w.length) return w[0];
	}
	throw new Error(`${def.id} 在 ${loc} 三年都看不到`);
}

test('月相：月龄在 0–29.53 之间；一年约 12 个满月夜，每 12 个游戏日内至少一个', () => {
	let full = 0;
	let last = -1;
	for (let d = 0; d < YEAR * 3; d++) {
		const p = moonPhase(d * 1440 + 20 * 60);
		assert.ok(p.age >= 0 && p.age < SYNODIC);
		assert.equal(moonPhase(d * 1440).age, p.age, '同一游戏日内月相不变');
		if (p.full) {
			full++;
			if (last >= 0) assert.ok(d - last <= 12, `第 ${last} 到 ${d} 天之间没有满月`);
			last = d;
		}
	}
	assert.ok(full / 3 >= 11 && full / 3 <= 14, `一年 ${full / 3} 个满月夜`);
	// 月龄跟着现实天数走：游戏一天跨现实三天多，月龄也走三天多
	const step = (moonAge(1440 * 6) - moonAge(1440 * 5) + SYNODIC) % SYNODIC;
	assert.ok(step > 3 && step < 3.4, `一天走了 ${step}`);
	assert.ok(daysToFullMoon(0) >= 0 && daysToFullMoon(0) <= 10);
	assert.ok(moonPhase(firstFull() * 1440).icon === '🌕');
});
function firstFull() { for (let d = 0; ; d++) if (moonPhase(d * 1440).full) return d; }

test('数据：id 不重复，地点都在地图上，月份、日子、天气、月相、出处合法', () => {
	assert.equal(new Set(NATURE.map((n) => n.id)).size, NATURE.length);
	const weathers = new Set(WEATHERS.map((w) => w.id));
	for (const n of NATURE) {
		assert.ok(n.locs.length > 0, n.id);
		for (const l of n.locs) assert.ok(WORLD.locations.some((x) => x.id === l), `${n.id}：没有地点 ${l}`);
		assert.ok(n.group in NATURE_GROUPS, n.id);
		assert.ok(!(n.months && n.doy), `${n.id}：months 和 doy 只写一个`);
		for (const m of n.months ?? []) assert.ok(Number.isInteger(m) && m >= 1 && m <= 12, n.id);
		if (n.doy) for (const x of n.doy) assert.ok(Number.isInteger(x) && x >= 0 && x < 365, n.id);
		for (const w of n.weather ?? []) assert.ok(weathers.has(w), `${n.id}：天气 ${w}`);
		if (Array.isArray(n.moon)) assert.ok(n.moon[0] >= 0 && n.moon[1] <= SYNODIC && n.moon[0] < n.moon[1], n.id);
		if (n.chance !== undefined) assert.ok(n.chance > 0 && n.chance <= 1, n.id);
		assert.ok(n.minutes >= 15 && n.minutes <= 360 && n.fun > 0 && n.respect >= 0 && (n.price ?? 0) >= 0, n.id);
		assert.match(n.source, /^https:\/\//, n.id);
		assert.ok(n.desc && n.how && n.name, n.id);
	}
	for (const g of Object.keys(NATURE_GROUPS)) assert.ok(NATURE.some((n) => n.group === g), `分组 ${g} 是空的`);
});

test('频率：每种现象三年里都看得到；登月阶梯每年至少 5 晚；流星雨一年只有几晚；极光很少', () => {
	const daysPerYear = (n: NatureDef) => {
		let c = 0;
		for (let d = 0; d < YEAR * 3; d++) if (n.locs.some((l) => windowsOn(n, locOf(l), d).length)) c++;
		return c / 3;
	};
	for (const n of NATURE) assert.ok(daysPerYear(n) > 0, `${n.id} 三年都看不到`);
	assert.ok(daysPerYear(getNature('staircase-moon')!) >= 5);
	for (const id of ['eta-aquariids', 'geminids']) assert.ok(daysPerYear(getNature(id)!) <= 6, id);
	assert.ok(daysPerYear(getNature('aurora')!) <= 6);
	const aurora = getNature('aurora')!;
	for (const loc of aurora.locs) {
		assert.ok(Array.from({ length: 365 }, (_, d) => windowsOn(aurora, locOf(loc), d).length > 0).some(Boolean), `${loc} 365 天都没有极光`);
	}
	// 登月阶梯只在满月夜、3–10 月
	const sm = getNature('staircase-moon')!;
	for (let d = 0; d < YEAR * 2; d++) for (const t of windowsOn(sm, locOf('broome'), d)) {
		assert.ok(moonPhase(t).full, `第 ${d} 天不是满月`);
		assert.ok(t % 1440 >= 17 * 60 && t % 1440 < 22 * 60);
	}
	// 恐龙脚印只在潮水很低时
	const df = getNature('dinosaur-footprints')!;
	assert.ok(windowsOn(df, locOf('broome'), 10).length < 96, '不会整天都露着');
});

test('季节：月份对应现实月份（游戏春季 = 9–11 月）；跨年月份写法', () => {
	const bl = getNature('blue-lake')!; // 12–2 月 = 游戏夏季
	for (let d = 0; d < YEAR; d++) {
		const has = windowsOn(bl, locOf('mount-gambier'), d).length > 0;
		const doy = realDayOfYear(d * 1440);
		if (has) assert.ok(doy >= 334 || doy < 59, `第 ${d} 天（现实第 ${doy} 天）不该变蓝`);
	}
	assert.equal(monthsLabel([12, 1, 2]), '12–2 月');
	assert.equal(monthsLabel([3, 4, 5, 9]), '3–5 月、9 月');
	assert.equal(monthsLabel([7]), '7 月');
});

test('去看：条件对了才能看；第一次收进图鉴给声望，再看只加心情；不改入参', () => {
	const sm = getNature('staircase-moon')!;
	const at = firstWindow(sm, 'broome');
	const s0 = make({ loc: 'broome', clock: at });
	const frozen = structuredClone(s0);
	const r = watchNature(s0, WA, 'staircase-moon');
	assert.ok(r.ok, r.msg);
	assert.deepEqual(s0, frozen, '入参没被改');
	assert.deepEqual(r.state.nature.seen, ['staircase-moon']);
	assert.equal(r.state.respect, s0.respect + sm.respect);
	assert.equal(r.state.cash, s0.cash, '免费');
	assert.ok(r.state.clock >= s0.clock + sm.minutes);
	// 同一窗口再看一次（时间倒回去）：不再加声望
	const r2 = watchNature({ ...r.state, clock: at }, WA, 'staircase-moon');
	assert.ok(r2.ok);
	assert.equal(r2.state.respect, r.state.respect);
	assert.deepEqual(r2.state.nature.seen, ['staircase-moon']);
	// 白天看不了，原因写清楚
	const noon = Math.floor(at / 1440) * 1440 + 12 * 60;
	const bad = watchNature(make({ loc: 'broome', clock: noon }), WA, 'staircase-moon');
	assert.ok(!bad.ok);
	assert.equal(bad.msg, whyNot(sm, locOf('broome'), noon));
	assert.ok(bad.msg.length > 0);
	// 不在这里、不认识、有事件没处理
	assert.ok(!watchNature(make({ loc: 'perth', clock: at }), WA, 'staircase-moon').ok);
	assert.ok(!watchNature(make({ loc: 'broome', clock: at }), WA, 'nope').ok);
	assert.ok(!watchNature(make({ loc: 'broome', clock: at, pending: { id: 'x', at } as unknown as PlayerState['pending'] }), WA, 'staircase-moon').ok);
});

test('去看：收费的扣钱，钱不够看不了', () => {
	const cs = getNature('coral-spawning')!;
	const at = firstWindow(cs, 'exmouth');
	const ok = watchNature(make({ loc: 'exmouth', clock: at, cash: 500 }), WA, 'coral-spawning');
	assert.ok(ok.ok, ok.msg);
	assert.ok(ok.state.cash <= 500 - cs.price!, '扣了钱（看的时候可能还有别的开销）');
	const poor = watchNature(make({ loc: 'exmouth', clock: at, cash: cs.price! - 1 }), WA, 'coral-spawning');
	assert.ok(!poor.ok);
	assert.match(poor.msg, /需要 \$/);
});

test('一组集齐：多给一次声望，只发一次', () => {
	const land = NATURE.filter((n) => n.group === 'land');
	const last = land[land.length - 1];
	const at = firstWindow(last, last.locs[0]);
	const s = make({ loc: last.locs[0], clock: at, nature: { seen: land.slice(0, -1).map((n) => n.id), sets: [] } });
	const r = watchNature(s, WA, last.id);
	assert.ok(r.ok, r.msg);
	assert.deepEqual(r.state.nature.sets, ['land']);
	assert.equal(r.state.respect, s.respect + last.respect + NATURE_SET_BONUS);
	assert.ok(natureProgress(r.state).find((g) => g.group === 'land')!.done);
});

test('动作：parseAction 收 nature，applyAction 结算', () => {
	assert.deepEqual(parseAction({ t: 'nature', id: 'blue-lake' }), { t: 'nature', id: 'blue-lake' });
	assert.equal(parseAction({ t: 'nature' }), null);
	assert.equal(parseAction({ t: 'nature', id: 5 }), null);
	const sm = getNature('staircase-moon')!;
	const at = firstWindow(sm, 'broome');
	const r = applyAction(make({ loc: 'broome', clock: at }), WA, { t: 'nature', id: 'staircase-moon' });
	assert.ok(r.ok, r.msg);
	assert.ok(r.state.nature.seen.includes('staircase-moon'));
});

test('存档：旧存档没有 nature、坏值、不认识的 id 都清掉；幂等', () => {
	assert.deepEqual(cleanNature(undefined), { seen: [], sets: [] });
	for (const bad of [null, 5, 'x', [], { seen: 'a' }, { seen: [1, null, {}], sets: {} }, Object.create({ seen: ['blue-lake'] })]) assert.deepEqual(cleanNature(bad), { seen: [], sets: [] });
	assert.deepEqual(cleanNature({ seen: ['blue-lake', 'blue-lake', 'nope', 'aurora'], sets: ['sky', 'xx', 'sky'] }), { seen: ['blue-lake', 'aurora'], sets: ['sky'] });
	assert.deepEqual(base.nature, { seen: [], sets: [] });
	const { nature: _drop, ...old } = base as PlayerState & Record<string, unknown>;
	void _drop;
	const s1 = sanitizeState(old)!;
	assert.deepEqual(s1.nature, { seen: [], sets: [] });
	const s2 = sanitizeState({ ...base, nature: { seen: ['milky-way', 'nope'], sets: ['sea'] } })!;
	assert.deepEqual(s2.nature, { seen: ['milky-way'], sets: ['sea'] });
	assert.deepEqual(sanitizeState(s2), s2);
});

test('预报：这里的状态和下一次；别处只列这张地图上的，按时间排', () => {
	const s = make({ loc: 'broome', clock: 0 });
	const here = natureAt(s, WA);
	assert.deepEqual(here.map((x) => x.def.id).sort(), NATURE.filter((n) => n.locs.includes('broome')).map((n) => n.id).sort());
	for (const st of here) {
		if (st.now) assert.equal(st.why, undefined);
		else assert.ok(st.why, st.def.id);
		if (st.span) assert.ok(st.span[0] < st.span[1] && st.span[0] >= s.clock);
	}
	for (let d = 0; d < YEAR; d += 7) {
		const soon = natureSoon(make({ loc: 'perth', clock: d * 1440 }), WA, 10);
		for (const x of soon) {
			assert.ok(WA.locations.some((l) => l.id === x.loc), `${x.loc} 不在西澳地图上`);
			assert.ok(x.inDays >= 0 && x.inDays <= 10);
		}
		for (let i = 1; i < soon.length; i++) assert.ok(soon[i].at >= soon[i - 1].at);
	}
});

test('卡片：插值转义；能看时有按钮，钱不够时按钮禁用；图鉴没看过的不露名字', () => {
	const sm = getNature('staircase-moon')!;
	const at = firstWindow(sm, 'broome');
	const s = make({ loc: 'broome', clock: at });
	const { html, summary } = natureCard(s, WA, esc, (k) => `<i data-k="${k}"></i>`);
	assert.match(html, /data-nature="staircase-moon"/);
	assert.match(summary, /登月阶梯/);
	assert.ok(!/<script/i.test(html));
	const cs = getNature('coral-spawning')!;
	const at2 = firstWindow(cs, 'exmouth');
	const poor = natureCard(make({ loc: 'exmouth', clock: at2, cash: 0 }), WA, esc).html;
	assert.match(poor, /data-nature="coral-spawning" disabled/);
	const quiet = natureCard(make({ loc: 'kalgoorlie', clock: at }), WA, esc).html;
	assert.match(quiet, /没有要等时候才看得到的自然现象/);
	const dex = natureDexHtml(make({ nature: { seen: ['blue-lake'], sets: [] } }), WORLD, esc);
	assert.match(dex, /蓝湖变蓝/);
	assert.ok(!dex.includes('登月阶梯'), '没看过的不露名字');
	assert.match(dex, new RegExp(`自然图鉴 1/${NATURE.length}`));
});

test('事件：登月阶梯事件只在 3–10 月满月晴夜的傍晚和夜里出现（和自然现象同一套条件）', async () => {
	const { eventMatches } = await import('../../src/game/core/engine.ts');
	const { EVENTS } = await import('../../src/game/data/events.ts');
	const ev = EVENTS.find((e) => e.id === 'staircase-moon')!;
	let hits = 0;
	for (let d = 0; d < YEAR; d++) for (const h of [10, 19, 21]) {
		const t = d * 1440 + h * 60;
		const sm = getNature('staircase-moon')!;
		if (eventMatches(ev, locOf('broome'), null, t)) { hits++; assert.ok(moonPhase(t).full && h >= 17, `第 ${d} 天 ${h} 点`); assert.equal(whyNot({ ...sm, hours: undefined }, locOf('broome'), t), undefined, `第 ${d} 天：事件出了，自然现象卡却说看不到`); }
	}
	assert.ok(hits > 0);
});

test('状态和下一次一致：此刻看不了时，「下一次」不会是此刻；原因按小时窗口写', () => {
	for (const def of NATURE) for (const id of def.locs.slice(0, 2)) {
		const loc = locOf(id);
		for (let d = 0; d < YEAR; d += 5) for (let m = 0; m < 1440; m += 37) {
			const clock = d * 1440 + m;
			const why = whyNot(def, loc, clock);
			const st = natureAt(make({ loc: id, clock }), WORLD).find((x) => x.def.id === def.id)!;
			if (why && st.span) assert.ok(st.span[0] > clock, `${def.id}@${id} ${clock}：看不了却说下一次就是现在`);
			if (!why && def.hours) assert.ok(st.span && st.span[0] <= clock + 15);
		}
	}
	const sm = getNature('staircase-moon')!;
	const day = Math.floor(firstWindow(sm, 'broome') / 1440);
	assert.equal(whyNot(sm, locOf('broome'), day * 1440 + 22 * 60 + 30), '只在 17:00–22:00 看得到');
});

test('当地人才知道：出处来自本地常识采集，地点对得上，卡片只列当地的，文字转义', async () => {
	const { readFileSync, readdirSync } = await import('node:fs');
	const dir = new URL('../../tools/earth/openclaw/inbox/', import.meta.url);
	const collected = new Set<string>();
	for (const f of readdirSync(dir).filter((f) => /^things-to-do-.*-2026-12-07\.json$/.test(f))) {
		for (const l of JSON.parse(readFileSync(new URL(f, dir), 'utf8')).locations) for (const x of l.local ?? []) collected.add(x.source_url);
	}
	assert.ok(collected.size >= 40, '读到了采集结果');
	const withTips = NATURE.filter((d) => d.local?.length);
	assert.ok(withTips.length >= 3);
	for (const d of withTips) for (const t of d.local!) {
		assert.ok(collected.has(t.source), `${d.id} 的常识出处不在采集结果里：${t.source}`);
		assert.ok(t.text.length >= 10 && !/[<>]/.test(t.text), d.id);
		if (t.loc) assert.ok(d.locs.includes(t.loc), `${d.id} 的常识地点 ${t.loc} 不是它的地点`);
	}
	// 写了 loc 的只在那个地点显示：珊瑚产卵（埃克斯茅斯、珊瑚湾）临时挂一条只给珊瑚湾的
	const coral = getNature('coral-spawning')!;
	const ci = NATURE.indexOf(coral);
	const only = { text: '只在珊瑚湾显示的测试常识', source: 'https://x.test/a', loc: 'coral-bay' };
	(NATURE as NatureDef[])[ci] = { ...coral, local: [only] };
	try {
		assert.ok(natureCard(make({ loc: 'coral-bay', clock: 2000 }), WA, esc).html.includes(only.text));
		assert.ok(!natureCard(make({ loc: 'exmouth', clock: 2000 }), WA, esc).html.includes(only.text));
	} finally { (NATURE as NatureDef[])[ci] = coral; }
	// 邂逅湾两条都显示，带来源链接
	const vh = natureCard(make({ loc: 'victor-harbor', clock: 2000 }), WORLD, esc).html;
	assert.equal(vh.split('📌 当地人才知道：').length - 1, 2);
	assert.match(vh, /href="https:\/\/www\.thebigduck\.com\.au\/southern-ocean-adventure" target="_blank" rel="noopener">来源<\/a>/);
	// 图鉴：看过的才显示常识（没看过连名字都不给）
	const bl = getNature('blue-lake')!;
	assert.ok(natureDexHtml(make({ nature: { seen: ['blue-lake'], sets: [] } }), WORLD, esc).includes(esc(bl.local![0].text)));
	assert.ok(!natureDexHtml(make({}), WORLD, esc).includes(esc(bl.local![0].text)));
	// 转义
	const evil = { ...bl, local: [{ text: '<img src=x onerror=alert(1)>', source: 'https://x.test/"><b>' }] };
	const orig = NATURE.indexOf(bl);
	(NATURE as NatureDef[])[orig] = evil;
	try {
		const h = natureCard(make({ loc: 'mount-gambier', clock: 2000 }), WORLD, esc).html;
		assert.ok(!h.includes('<img') && h.includes('&lt;img'));
		assert.ok(!h.includes('"><b>'));
	} finally { (NATURE as NatureDef[])[orig] = bl; }
});
