import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { claimDaily, DAILY, realDayOf } from '../../src/game/core/daily.ts';
import { areaTitles, experiencesAt, festivalActive, festivalCalendar, festivalsNow, festivalsSoon, travel } from '../../src/game/core/engine.ts';
import { dateLabel, dateOf, inSpan, YEAR_DAYS } from '../../src/game/core/time.ts';
import { refreshWishes, wishMatches } from '../../src/game/core/wishes.ts';
import { EVENTS } from '../../src/game/data/events.ts';
import { EXPERIENCES } from '../../src/game/data/experiences.ts';
import { FESTIVALS } from '../../src/game/data/festivals.ts';
import { WISH_REWARD, WISHES, WISHES_PER_DAY } from '../../src/game/data/wishes.ts';
import { WA, WORLD } from '../../src/game/data/wa.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const make = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'cal-player', name: '测', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 31 }),
	...over,
});

// ---------- 日历 ----------
test('日历：四季各 28 天，一年 112 天', () => {
	assert.equal(YEAR_DAYS, 112);
	assert.deepEqual(dateOf(at(8)), { year: 1, season: 'spring', seasonName: '春', day: 1, dayOfYear: 0 });
	assert.equal(dateLabel(at(8, 27)), '春季第 28 天');
	assert.equal(dateLabel(at(8, 28)), '夏季第 1 天');
	assert.equal(dateOf(at(0, 111)).season, 'winter');
	assert.deepEqual(dateOf(at(0, 112)), { year: 2, season: 'spring', seasonName: '春', day: 1, dayOfYear: 0 });
});

test('时间段：进行中、倒计时、跨年', () => {
	assert.deepEqual(inSpan(at(8, 9), 'spring', 10, 3), { active: true, startsIn: 0 });
	assert.deepEqual(inSpan(at(8, 11), 'spring', 10, 3), { active: true, startsIn: 0 });
	assert.deepEqual(inSpan(at(8, 12), 'spring', 10, 3), { active: false, startsIn: 109 });
	assert.deepEqual(inSpan(at(8, 0), 'spring', 10, 3), { active: false, startsIn: 9 });
	assert.equal(inSpan(at(8, 111), 'spring', 1, 2).startsIn, 1, '冬季最后一天，离春季第 1 天还有 1 天');
});

test('节日数据自洽', () => {
	const locs = new Set(WORLD.locations.map((l) => l.id)); // 第 2 轮起有南澳的节日
	for (const f of FESTIVALS) {
		assert.ok(locs.has(f.loc), f.id);
		// 珍珠节（v178）、阿德莱德边缘艺术节（v179）按真实日期跨季；inSpan 本来就按一年循环算，只要求起点在季内、长度不超过一季
		assert.ok(f.day >= 1 && f.day <= 28 && f.days >= 1 && f.days <= 28, `${f.id} 日子合法`);
		if (f.day + f.days - 1 > 28) assert.ok(['pearl-festival', 'adelaide-fringe'].includes(f.id), `${f.id} 跨季要有真实日期依据`);
		const exp = EXPERIENCES.filter((e) => e.festival === f.id);
		assert.ok(exp.length >= 1, `${f.id} 至少有一个专属体验`);
		for (const e of exp) assert.equal(e.loc, f.loc, `${e.id} 在节日举办地`);
	}
	for (const e of EXPERIENCES) if (e.festival) assert.ok(FESTIVALS.some((f) => f.id === e.festival), e.id);
	for (const ev of EVENTS) for (const s of ev.seasons ?? []) assert.ok(['spring', 'summer', 'autumn', 'winter'].includes(s), ev.id);
});

test('节日：只在当天开放专属体验；到场有提示', () => {
	const fireworksDay = 28 + 17; // 夏季第 18 天，约 1 月 26 日国庆日（v179）
	assert.ok(festivalActive('skyshow', at(19, fireworksDay)));
	assert.ok(!festivalActive('skyshow', at(19, fireworksDay + 1)), '只办一晚');
	assert.ok(!festivalActive('skyshow', at(19, fireworksDay - 1)));
	assert.deepEqual(festivalsNow(at(19, fireworksDay)).map((f) => f.id), ['skyshow']);
	const cal = festivalCalendar(at(8, 0));
	assert.deepEqual(cal[0], { festival: FESTIVALS.find((f) => f.id === 'pearl-festival'), active: true, startsIn: 0 }, 'v178：珍珠节从冬末办到春季第 2 天，排在最前');
	assert.equal(cal[1].festival.id, 'south-west-japan', '第 2 轮：班伯里日本文化节春季第 2 天开始');
	assert.equal(cal[1].startsIn, 1);
	assert.equal(cal.find((c) => c.festival.id === 'wildflower')!.startsIn, 4, 'v179：野花季春季第 5 天开始');

	const s = make({ clock: at(19, fireworksDay), cash: 500 });
	assert.ok(experiencesAt(s, WA).some((o) => o.exp.id === 'fest-skyshow'));
	assert.ok(!experiencesAt({ ...s, clock: at(19, 0) }, WA).some((o) => o.exp.id === 'fest-skyshow'));
	const r = applyAction(s, WA, { t: 'experience', id: 'fest-skyshow' });
	assert.ok(r.ok, r.msg);
	assert.ok(r.state.collected.includes('fest-skyshow'));
	assert.equal(applyAction({ ...s, clock: at(19, 0) }, WA, { t: 'experience', id: 'fest-skyshow' }).ok, false, '平时去不了');

	const arrive = travel(make({ loc: 'fremantle', clock: at(15, fireworksDay), cash: 500 }), WA, 'perth', 'road');
	assert.ok(arrive.state.journal.some((j) => j.text.includes('天鹅河烟火夜')));
	// 节日气氛还在时再进城不重复加娱乐
	const from = make({ loc: 'fremantle', clock: at(15, fireworksDay), cash: 500, needs: { hunger: 80, energy: 80, hygiene: 80, fun: 40, social: 80 } });
	const first = travel(from, WA, 'perth', 'road').state;
	const again = travel({ ...from, moodlets: [{ id: 'festival', until: from.clock + 600 }] }, WA, 'perth', 'road').state;
	assert.equal(Math.round(first.needs.fun - again.needs.fun), 10);
	assert.ok(again.moodlets.some((m) => m.id === 'festival' && m.until > from.clock + 600), '状态时长照常刷新');
});

test('季节事件只在对应季节出现', () => {
	const seen = (day: number) => {
		const ids = new Set<string>();
		for (let seed = 1; seed <= 300; seed++) {
			const s = { ...make({ loc: 'geraldton', clock: at(9, day), cash: 5000, visited: { perth: 1, geraldton: 1, kalbarri: 3 } }), seed };
			const r = travel(s, WA, 'kalbarri', 'road');
			if (r.state.pending) ids.add(r.state.pending.eventId);
		}
		return ids;
	};
	assert.ok(seen(3).has('wildflowers'), '春天有野花季');
	assert.ok(!seen(40).has('wildflowers'), '夏天没有');
	assert.ok(seen(40).has('heatwave'), '夏天有热浪');
	assert.ok(!seen(3).has('heatwave'));
});

// ---------- 心愿 ----------
test('心愿数据：每条都能被某个动作满足', () => {
	assert.equal(new Set(WISHES.map((w) => w.id)).size, WISHES.length);
	const s = make();
	const visitedMore = { ...s, loc: 'fremantle', visited: { ...s.visited, fremantle: 1 }, photos: [...s.photos, 'fremantle|sunny'] };
	const probes = [
		{ t: 'activity', id: 'eat' }, { t: 'activity', id: 'swim' }, { t: 'activity', id: 'pub' }, { t: 'activity', id: 'hike' },
		{ t: 'npc', npc: 'mia', act: 'chat' }, { t: 'npc', npc: 'mia', act: 'gift' }, { t: 'npc', npc: 'mia', act: 'help' },
		{ t: 'job', op: 'work' }, { t: 'course', id: 'x' }, { t: 'experience', id: 'x' }, { t: 'home', op: 'cook' }, { t: 'home', op: 'relax' },
		{ t: 'buy', item: 'water' }, { t: 'travel', to: 'fremantle', mode: 'road' },
	] as const;
	for (const w of WISHES) assert.ok(probes.some((a) => wishMatches(w, a, s, visitedMore)), `${w.id} 没有动作能完成`);
});

test('心愿：每天换一批、不重复、按条件筛选', () => {
	const s = structuredClone(make());
	assert.equal(s.wishDay, -1);
	assert.ok(refreshWishes(s));
	assert.equal(s.wishes.length, WISHES_PER_DAY);
	assert.equal(new Set(s.wishes).size, WISHES_PER_DAY);
	assert.ok(!refreshWishes(s), '同一天不重新生成');
	for (let seed = 0; seed < 200; seed++) {
		const t = structuredClone({ ...make(), seed });
		refreshWishes(t);
		assert.ok(!t.wishes.includes('work') && !t.wishes.includes('cook'), '没工作没住处时不会想上班和做饭');
	}
});

test('心愿：做到了加心情和声望，过了当天换新', () => {
	const s = make({ clock: at(12), wishes: ['eat-out', 'chat'], wishDay: 0, needs: { hunger: 30, energy: 80, hygiene: 80, fun: 40, social: 40 } });
	const plain = applyAction({ ...s, wishes: [] }, WA, { t: 'activity', id: 'eat' });
	const r = applyAction(s, WA, { t: 'activity', id: 'eat' });
	assert.ok(r.ok);
	assert.match(r.msg, /心愿达成：想在外面吃顿好的/);
	assert.deepEqual(r.state.wishes, ['chat']);
	assert.equal(r.state.respect, plain.state.respect + WISH_REWARD.respect);
	assert.ok(r.state.needs.fun > plain.state.needs.fun);
	const failed = applyAction(s, WA, { t: 'activity', id: 'work-mine' });
	assert.equal(failed.state, s, '失败的动作不结算心愿');
	const next = applyAction({ ...r.state, clock: at(22) }, WA, { t: 'activity', id: 'sleep-shelter' });
	assert.equal(next.state.wishDay, 1);
	assert.equal(next.state.wishes.length, WISHES_PER_DAY, '第二天换了一批');
});

// ---------- 每日奖励 ----------
test('每日奖励：一天一次，连续递增，第 7 天大礼，断了重来', () => {
	assert.equal(realDayOf(Date.UTC(2026, 0, 1, 15, 59)), realDayOf(Date.UTC(2026, 0, 1, 0, 0)), '珀斯时间同一天');
	assert.equal(realDayOf(Date.UTC(2026, 0, 1, 16, 0)), realDayOf(Date.UTC(2026, 0, 1, 15, 59)) + 1, 'UTC 16 点是珀斯的 0 点');
	let s = make();
	const d1 = claimDaily(s, 1000)!;
	assert.equal(d1.cash, 30);
	assert.equal(d1.state.cash, s.cash + 30);
	assert.equal(d1.state.rev, s.rev + 1);
	assert.equal(claimDaily(d1.state, 1000), null, '同一天不能再领');
	assert.equal(claimDaily(d1.state, 999), null, '日期倒退不发');
	s = d1.state;
	const cashes = [30];
	for (let day = 1001; day <= 1007; day++) {
		const c = claimDaily(s, day)!;
		cashes.push(c.cash);
		s = c.state;
	}
	assert.deepEqual(cashes, [30, 40, 50, 60, 70, 80, 90 + DAILY.bonus, 90]);
	assert.equal(s.daily.streak, 8);
	const broken = claimDaily(s, 1010)!;
	assert.equal(broken.streak, 1);
	assert.equal(broken.cash, 30);
	assert.equal(claimDaily(make(), 1.5), null);
});

test('存档校验：心愿与每日奖励', () => {
	const c = sanitizeState(make({ wishes: ['eat-out', 'eat-out', 'win-lottery'], wishDay: 3.7, daily: { day: -5, streak: 1e12 } }))!;
	assert.deepEqual(c.wishes, ['eat-out']);
	assert.equal(c.wishDay, 3);
	assert.deepEqual(c.daily, { day: 0, streak: 1e6 });
	const old = { ...make() } as Record<string, unknown>;
	for (const k of ['wishes', 'wishDay', 'daily']) Reflect.deleteProperty(old, k);
	const m = sanitizeState(old)!;
	assert.deepEqual([m.wishes, m.wishDay, m.daily], [[], -1, { day: 0, streak: 0 }]);
});

test('每日奖励金额：第 1 天 $30，每天 +$10，第 7 天封顶并另加 $150，之后按周循环', async () => {
	const { dailyReward, DAILY } = await import('../../src/game/core/daily.ts');
	assert.deepEqual([1, 2, 6, 7, 8, 14, 15].map((n) => dailyReward(n).cash), [30, 40, 80, 90 + DAILY.bonus, 90, 90 + DAILY.bonus, 90]);
	assert.equal(dailyReward(7).full, true);
	assert.equal(dailyReward(8).full, false);
	assert.equal(dailyReward(0).cash, 30, '异常输入按第 1 天算');
});

test('节日分布：每个季节至少一个，同一天最多两个；体验时段里有节日', () => {
	for (const season of ['spring', 'summer', 'autumn', 'winter']) assert.ok(FESTIVALS.some((f) => f.season === season), season);
	for (let d = 0; d < 112; d++) assert.ok(festivalsNow(at(12, d)).length <= 2, `第 ${d} 天节日太多`);
	for (const f of FESTIVALS) {
		const start = ['spring', 'summer', 'autumn', 'winter'].indexOf(f.season) * 28 + f.day - 1;
		const exp = EXPERIENCES.filter((e) => e.festival === f.id);
		const s = make({ loc: f.loc, clock: at(exp[0].hours ? exp[0].hours[0] + 1 : 12, start), cash: 500 });
		assert.ok(experiencesAt(s, WA).some((o) => o.exp.id === exp[0].id && !o.blocked), `${f.id} 当天能做 ${exp[0].id}`);
	}
});

test('第 2 轮新增的节日：数据和专属体验都在（鲸鲨节 v179 删了，2019 年后没再办）', () => {
	const want: Record<string, [string, string]> = {
		'gourmet-escape': ['margaret-river', 'fest-long-table'],
		'street-arts': ['fremantle', 'fest-street-show'],
		'whale-season': ['albany', 'fest-whale-watch'],
	};
	for (const [id, [loc, exp]] of Object.entries(want)) {
		const f = FESTIVALS.find((x) => x.id === id);
		assert.ok(f, id);
		assert.equal(f!.loc, loc);
		assert.equal(EXPERIENCES.find((e) => e.id === exp)?.festival, id);
	}
});

test('附近页的节日：近 14 天的全部列出，不足 2 个时补到 2 个；这里正在办的单独给出', () => {
	for (let d = 0; d < YEAR_DAYS; d++) {
		const { here, soon } = festivalsSoon(at(12, d), 'perth');
		const cal = festivalCalendar(at(12, d)).filter((c) => c.festival.id !== here?.festival.id);
		assert.ok(soon.length >= 2, `第 ${d} 天至少 2 个`);
		for (const c of cal) if (c.startsIn <= 14) assert.ok(soon.some((x) => x.festival.id === c.festival.id), `第 ${d} 天漏了 ${c.festival.id}`);
		assert.ok(soon.every((c, i) => i < 2 || c.startsIn <= 14), '超过两个以后只列 14 天内的');
	}
	const fireworks = 28 + 17;
	assert.equal(festivalsSoon(at(19, fireworks), 'perth').here?.festival.id, 'skyshow');
	assert.equal(festivalsSoon(at(19, fireworks), 'fremantle').here, undefined, '别处的节日不算这里的');
});

test('片区称号：旧存档按旧清单集齐过的保留称号，补齐新体验不重复发奖；新存档集齐时只发一次', () => {
	const locs = new Set(WA.locations.map((l) => l.id));
	const legacy = ['fest-wildflower-walk', 'fest-race-day', 'fest-skyshow', 'fest-surf-final', 'fest-lantern-walk'];
	const whaleDay = 3 * 28; // 冬季第 1 天，观鲸季开始（v179）
	const old: Record<string, unknown> = { ...make({ loc: 'albany', clock: at(10, whaleDay), cash: 500, collected: [...legacy, 'fest-long-table', 'fest-street-show', 'fest-lantern-float'] }) };
	delete old.areas;
	const s = sanitizeState(old, locs, { fallbackLoc: 'perth', now: Date.now() })!;
	assert.deepEqual(s.areas, ['festival'], '旧存档迁移：集齐过原来的 5 个节日体验');
	assert.ok(areaTitles(s).includes('节日达人'), '加了新体验后称号不掉');
	const r = applyAction(s, WA, { t: 'experience', id: 'fest-whale-watch' });
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.respect, s.respect + 5, '只有体验本身的声望，片区奖励不重复');
	assert.doesNotMatch(r.msg, /获得称号/);
	// 新存档：最后一项补齐时发一次
	const fresh = make({ loc: 'albany', clock: at(10, whaleDay), cash: 500, collected: EXPERIENCES.filter((e) => e.festival && e.id !== 'fest-whale-watch').map((e) => e.id) });
	assert.deepEqual(fresh.areas, []);
	const r2 = applyAction(fresh, WA, { t: 'experience', id: 'fest-whale-watch' });
	assert.equal(r2.state.respect, fresh.respect + 10, '体验 +5 和集齐片区 +5');
	assert.deepEqual(r2.state.areas, ['festival']);
	assert.match(r2.msg, /节日达人/);
	// 存档里的 areas 只留存在的片区
	assert.deepEqual(sanitizeState({ ...r2.state, areas: ['festival', 'nope', 'festival'] }, locs, { fallbackLoc: 'perth', now: Date.now() })!.areas, ['festival']);
});

test('存档校验：到访次数取正整数', () => {
	const locs = new Set(WA.locations.map((l) => l.id));
	const s = sanitizeState({ ...make(), visited: { perth: 2.8, albany: 0.4 } }, locs, { fallbackLoc: 'perth', now: Date.now() })!;
	assert.deepEqual(s.visited, { perth: 2, albany: 1 });
});

test('节日卡只列这张地图上的节日（第 2 轮加了南澳节日）', () => {
	for (let d = 0; d < 112; d++) {
		const { soon } = festivalsSoon(at(12, d), 'perth', WA);
		for (const c of soon) assert.ok(WA.locations.some((l) => l.id === c.festival.loc), `第 ${d} 天列了地图外的 ${c.festival.id}`);
	}
	const fringeDay = 28 + 25; // 夏季第 26 天，约 2 月 20 日（v179）
	assert.ok(festivalsSoon(at(19, fringeDay), 'adelaide', WORLD).here, '在阿德莱德能看到边缘艺术节');
	assert.ok(!festivalsSoon(at(19, fringeDay), 'perth', WA).soon.some((c) => c.festival.id === 'adelaide-fringe'));
});

test('珍珠节按官网真实日期：约 8 月下旬到 9 月初，跨冬春两季', async () => {
	const { realDayOfYear, realDateLabel } = await import('../../src/game/core/sky.ts');
	const winter = 3 * 28; // 冬季第 1 天是一年第 84 天（春夏秋冬）
	const active = (doy: number) => festivalActive('pearl-festival', doy * 1440 + 600);
	const on: string[] = [];
	for (let i = 0; i < YEAR_DAYS; i++) { const d = (winter + i) % YEAR_DAYS; if (active(d)) on.push(realDateLabel(realDayOfYear(d * 1440 + 600))); }
	assert.equal(on.length, 5);
	assert.equal(on[0], '8 月 23 日');
	assert.ok(active(winter + 27) && active(0) && active(1), '跨进春季');
	assert.ok(!active(winter + 24) && !active(2));
	assert.ok(on.every((l) => /^(8 月 (2|3)\d|9 月 \d) 日$/.test(l)), on.join('、'));
});

test('同一天最多两个节日（第 2 轮定下的规则，v179 起有测试）', () => {
	for (let d = 0; d < YEAR_DAYS; d++) assert.ok(festivalsNow(d * 1440 + 600).length <= 2, `第 ${d} 天有 ${festivalsNow(d * 1440 + 600).map((f) => f.id).join('、')}`);
});

test('节日开始那天折回现实，落在官方来源给的日子附近（v179，来源见 docs/earth-game/festivals-real-dates.md）', async () => {
	const { realDayOfYear } = await import('../../src/game/core/sky.ts');
	const doy = (m: number, d: number) => [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334][m - 1] + d - 1;
	// [最早, 最晚]：现实里近几届的开幕日（或季节开头），容许折算误差约 ±4 天
	const want: Record<string, [number, number]> = {
		'whale-season': [doy(5, 28), doy(6, 8)], // 观鲸季 6 月开始
		'opal-festival': [doy(6, 8), doy(6, 22)], // 2024–2027：6/14、6/13、6/12、6/18
		'pearl-festival': [doy(8, 19), doy(8, 31)], // 2025 8/23、2027 8/27
		'south-west-japan': [doy(9, 3), doy(9, 12)], // 2025 9/8、2026 9/7
		wildflower: [doy(8, 1), doy(9, 30)], // 盛开 8–9 月
		'goldfields-cup': [doy(9, 27), doy(10, 8)], // 2026 汉南斯让磅赛 10/1、卡尔古利杯 10/3
		'sunshine-festival': [doy(10, 1), doy(10, 8)], // 十月第一个周日
		'gourmet-escape': [doy(11, 10), doy(11, 24)], // Pair'd 2024 11/14、2025 11/20、2026 11/19
		'christmas-lights': [doy(11, 27), doy(12, 6)], // 2025 11/28、2026 12/1–12/4
		christkindlmarkt: [doy(12, 8), doy(12, 17)], // 2025 12/12、2026 12/11
		tunarama: [doy(1, 11), doy(1, 21)], // 2026 1/16、2027 1/15
		skyshow: [doy(1, 24), doy(1, 28)], // 国庆日 1/26
		'ki-racing': [doy(2, 14), doy(2, 24)], // 2025 2/20、2026 2/19、2027 2/18
		'adelaide-fringe': [doy(2, 15), doy(2, 25)], // 2025 2/21、2026 2/20、2027 2/19
		'street-arts': [doy(3, 22), doy(4, 22)], // 复活节长周末，每年不同
		'surf-pro': [doy(4, 9), doy(4, 24)], // 2024 4/11、2026 4/16（2025 挪到 5 月）
		'ord-valley-muster': [doy(5, 10), doy(5, 20)], // 2025 5/16、2026 5/15、2027 5/14
	};
	assert.deepEqual(Object.keys(want).sort(), FESTIVALS.map((f) => f.id).sort(), '每个节日都有现实日期');
	const S = ['spring', 'summer', 'autumn', 'winter'];
	for (const f of FESTIVALS) {
		const start = S.indexOf(f.season) * 28 + f.day - 1;
		const real = realDayOfYear(start * 1440 + 600);
		const [a, b] = want[f.id];
		assert.ok(real >= a && real <= b, `${f.id} 开始在一年第 ${real} 天，应在 ${a}–${b}`);
	}
});

// ---------- 季节限定的体验（第四轮采集） ----------
test('季节限定体验：按现实月份开放，跨年的区间也对；数据里的月份都在 1–12', async () => {
	const { inExpSeason } = await import('../../src/game/core/engine.ts');
	const { monthOfDay } = await import('../../src/game/core/disasters.ts');
	const base = EXPERIENCES.find((e) => !e.festival)!;
	const winter = { ...base, months: [6, 10] as [number, number] };
	const summer = { ...base, months: [11, 3] as [number, number] };
	let sawIn = 0, sawOut = 0;
	for (let d = 0; d < YEAR_DAYS; d++) {
		const m = monthOfDay(d) + 1;
		assert.equal(inExpSeason(winter, at(10, d)), m >= 6 && m <= 10, `第 ${d} 天（${m} 月）`);
		assert.equal(inExpSeason(summer, at(10, d)), m >= 11 || m <= 3, `跨年 第 ${d} 天（${m} 月）`);
		if (inExpSeason(winter, at(10, d))) sawIn++; else sawOut++;
		assert.ok(inExpSeason(base, at(10, d)) || !!base.months, '没写 months 的全年都有');
	}
	assert.ok(sawIn > 0 && sawOut > 0);
	for (const e of EXPERIENCES) if (e.months) {
		assert.ok(e.months.every((m) => Number.isInteger(m) && m >= 1 && m <= 12), `${e.id} 月份要在 1–12`);
		assert.notEqual(e.months[0], e.months[1] % 12 + 1, `${e.id} 首尾相接等于全年，不该写 months`);
	}
});

test('季节限定体验：不在季节时卡片写明几月才有，按钮不能点', () => {
	const seasonal = EXPERIENCES.filter((e) => e.months && !e.festival);
	for (const e of seasonal) {
		let blocked = false, open = false;
		for (let d = 0; d < YEAR_DAYS; d++) {
			const s = make({ loc: e.loc, cash: 99999, clock: at(e.hours ? e.hours[0] : 10, d) });
			const o = experiencesAt(s, WORLD).find((x) => x.exp.id === e.id)!;
			if (o.blocked?.startsWith('季节限定')) { blocked = true; assert.match(o.blocked, /\d+–\d+ 月才有/); } else open = true;
		}
		assert.ok(blocked && open, `${e.id} 一年里既有开的时候也有关的时候`);
	}
});
