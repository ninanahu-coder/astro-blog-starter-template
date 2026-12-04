// 志愿者卡界面（ui/volunteer-card.ts）：折叠状态、摘要、等开门、进度条、做完会误事的提醒、别处能做的志愿和跳转按钮
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCharacter } from '../../src/game/core/character.ts';
import { realDayOf } from '../../src/game/core/daily.ts';
import { haversineKm } from '../../src/game/core/geo.ts';
import { gigAt, volunteerAt } from '../../src/game/core/volunteer.ts';
import { festivalsNow } from '../../src/game/core/engine.ts';
import type { PlayerState } from '../../src/game/core/types.ts';
import { VOL_RULES, VOL_TIERS, VOLUNTEER_GIGS } from '../../src/game/data/volunteer.ts';
import { WA } from '../../src/game/data/wa.ts';
import { blockedNote, waitNote, ELSEWHERE_KM, ELSEWHERE_MAX, minutesUntilOpen, volLeftToday, volSummary, volunteerCard, volunteerElsewhere } from '../../src/game/ui/volunteer-card.ts';

const at = (hour: number, day = 0, min = 0) => day * 1440 + hour * 60 + min;
const NOW = 1_800_000_000_000;
const REAL_DAY = realDayOf(NOW);
const make = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'vol-ui', name: '测', avatar: '🧑', origin: 'student', region: 'wa', spawn: 'perth', seed: 7 }),
	clock: at(10, 2),
	...over,
});
const vol = (o: Partial<PlayerState['volunteer']> = {}): PlayerState['volunteer'] => ({ day: -1, today: [], n: {}, refs: [], real: { day: -1, n: 0 }, ...o });
/** 标记式 esc：插值都经过它的文字会被包起来，没经过的会露出来 */
const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const none = () => undefined;
const card = (s: PlayerState, conflict: (m: number) => string | undefined = none) => volunteerCard(s, WA, volunteerAt(s, WA, NOW), NOW, esc, conflict);
const FREO = 'fremantle';

test('前提：珀斯有能做的志愿；弗里曼特尔没有食物银行和陪伴老人（要去珀斯）', () => {
	assert.ok(volunteerAt(make(), WA, NOW).some((v) => !v.blocked));
	const freo = WA.locations.find((l) => l.id === FREO)!;
	for (const id of ['food-bank', 'elder-visit']) assert.equal(gigAt(VOLUNTEER_GIGS.find((g) => g.id === id)!, freo, at(10, 2)), false, id);
	assert.ok(VOLUNTEER_GIGS.find((g) => g.id === 'elder-visit')!.minTier, '陪伴老人有信誉门槛');
});

test('没有志愿时不出卡；有能做的默认展开，摘要写还能做几次', () => {
	assert.equal(volunteerCard(make(), WA, [], NOW, esc, none), '');
	const html = card(make());
	assert.match(html, /^<details class="card" open>/);
	assert.match(html, new RegExp(`今天还能做 ${VOL_RULES.dailyMax} 次`));
	assert.match(html, /<button data-vol="food-bank" {2}aria-label/, '能做的按钮没有 disabled');
	assert.ok(volunteerAt(make(), WA, NOW).every((v) => !v.blocked || !v.blocked.includes('才有人组织')), '前提：10 点都开着');
	assert.ok(!html.includes('class="fix"'), '开着的行不补「多久以后开始」');
});

test('做满了：收起，摘要写明天再来；现实日上限也算在内', () => {
	const s = make({ volunteer: vol({ day: 2, today: ['food-bank', 'cn-assoc'] }) });
	assert.equal(volLeftToday(s, NOW), 0);
	const html = card(s);
	assert.match(html, /^<details class="card">/);
	assert.match(html, /今天的志愿做满了，明天再来/);
	const real = make({ volunteer: vol({ real: { day: REAL_DAY, n: VOL_RULES.realDayMax - 1 } }) });
	assert.equal(volLeftToday(real, NOW), 1, '游戏日还剩 2 次，现实日只剩 1 次');
	assert.equal(volLeftToday(real, NOW + 86_400_000), VOL_RULES.dailyMax, '换了现实日不再算');
	assert.equal(volLeftToday(make({ volunteer: vol({ day: 1, today: ['food-bank', 'cn-assoc'] }) }), NOW), VOL_RULES.dailyMax, '昨天的次数不算');
});

test('都没开门：收起，摘要写还要等多久（取最早开门的那项），每行也写', () => {
	const s = make({ clock: at(5, 2, 30) });
	const vols = volunteerAt(s, WA, NOW);
	assert.ok(vols.length && vols.every((v) => v.blocked && minutesUntilOpen(v.gig.hours, s.clock) > 0), '前提：清晨 5:30 全都没开门');
	const open = Math.min(...vols.map((v) => v.gig.hours[0]));
	const html = card(s);
	assert.match(html, /^<details class="card">/);
	assert.match(html, new RegExp(`<span class="muted">约 ${Math.round((open * 60 - 330) / 60)} 小时后开始（${open}:00）</span>`), '摘要取最早开门的那项');
	assert.match(html, /才有人组织<\/small><div class="fix"><span>约 \d+ 小时后开始（\d+:00）<\/span><\/div>/, '每行在原因下面补一行');
});

test('有的没开门、有的因为别的原因做不了：摘要写「现在做不了」，不说等多久', () => {
	const s = make({ clock: at(8, 2, 30), needs: { ...make().needs, energy: VOL_RULES.minEnergy - 1 } });
	const vols = volunteerAt(s, WA, NOW);
	assert.ok(vols.every((v) => v.blocked), '前提：全都做不了');
	assert.ok(vols.some((v) => minutesUntilOpen(v.gig.hours, s.clock) === 0) && vols.some((v) => minutesUntilOpen(v.gig.hours, s.clock) > 0), '前提：有开着的也有没开的');
	const html = card(s);
	assert.match(html, /<span class="muted">现在做不了<\/span>/);
	assert.match(html, /太累了/);
});

test('开始时间的说法：不到 1 小时写分钟，否则约几小时（四舍五入）带钟点；过了开门时间写明天', () => {
	assert.equal(waitNote([9, 15], at(8, 2, 15)), '45 分钟后开始');
	assert.equal(waitNote([9, 15], at(7, 2, 59)), '约 1 小时后开始（9:00）');
	assert.equal(waitNote([9, 15], at(5, 2, 20)), '约 4 小时后开始（9:00）', '3 小时 40 分 → 约 4');
	assert.equal(waitNote([9, 15], at(15, 2)), '明天 9:00 开始');
	assert.equal(waitNote([7, 11], at(23, 2)), '明天 7:00 开始');
});

test('等开门：时段内为 0，开门前算到开门，关门后算到第二天', () => {
	assert.equal(minutesUntilOpen([9, 15], at(10, 2)), 0);
	assert.equal(minutesUntilOpen([9, 15], at(8, 2, 15)), 45);
	assert.equal(minutesUntilOpen([9, 15], at(9, 2)), 0, '正好 9 点已开');
	assert.equal(minutesUntilOpen([9, 15], at(15, 2)), 18 * 60, '15 点整已关，等到明早 9 点');
	assert.equal(minutesUntilOpen([9, 15], at(23, 2, 59)), 9 * 60 + 1);
});

test('不能做的原因：只有「没开门」补等待时间，其他原因原样', () => {
	const g = VOLUNTEER_GIGS.find((x) => x.id === 'food-bank')!;
	const s = make({ clock: at(7, 2) });
	assert.equal(blockedNote(s, g, '9:00–15:00 才有人组织'), '约 2 小时后开始（9:00）');
	assert.equal(blockedNote(s, g, '太累了，先歇一歇'), undefined);
	assert.equal(blockedNote(s, g, '7:00–11:00 才有人组织'), undefined, '别的时段文字不配这一项');
	assert.ok(!card(make({ clock: at(10, 2), needs: { ...make().needs, energy: 0 } })).includes('class="fix"'), '认不出的原因不补行');
});

test('社区信誉进度条：从这一档起点算到下一档；满档不画条', () => {
	const s = make({ volunteer: vol({ n: { 'food-bank': VOL_TIERS[1].at + 2 } }) });
	const html = card(s);
	const span = VOL_TIERS[2].at - VOL_TIERS[1].at;
	assert.match(html, new RegExp(`社区信誉「${VOL_TIERS[1].name}」· 再做 ${VOL_TIERS[2].at - VOL_TIERS[1].at - 2} 次升「${VOL_TIERS[2].name}」`));
	assert.match(html, new RegExp(`aria-valuemax="${span}" aria-valuenow="2"`));
	const top = card(make({ volunteer: vol({ n: { 'food-bank': VOL_TIERS.at(-1)!.at } }) }));
	assert.match(top, /已经到最高档/);
	assert.ok(!top.includes('升「'));
});

test('推荐信进度：做过但没拿到时画 n/满；没做过写提示；拿到后写已拿到', () => {
	const mid = card(make({ volunteer: vol({ n: { 'food-bank': 3 } }) }));
	assert.match(mid, new RegExp(`推荐信 3/${VOL_RULES.refShifts}`));
	const fresh = card(make());
	assert.ok(!/推荐信 \d+\//.test(fresh));
	assert.match(fresh, new RegExp(`做满 ${VOL_RULES.refShifts} 次给推荐信`));
	const got = card(make({ volunteer: vol({ n: { 'food-bank': VOL_RULES.refShifts }, refs: ['food-bank'] }) }));
	assert.match(got, /✉️ 推荐信已拿到/);
	assert.ok(!got.includes(`推荐信 ${VOL_RULES.refShifts}/`));
	assert.match(got, /推荐信 1 封：应聘、升职看声望时抵 \d+ 点/);
});

test('做完会误事：能做的行带 ⚠ 提醒；做不了的行不带', () => {
	const warn = (m: number) => (m >= 150 ? '赶不上今天的班' : undefined);
	const html = card(make(), warn);
	const vols = volunteerAt(make(), WA, NOW).filter((v) => !v.blocked);
	assert.ok(vols.some((v) => v.gig.minutes >= 150), '前提：有一项超过 150 分钟');
	assert.match(html, /⚠ 赶不上今天的班/);
	const shut = card(make({ clock: at(5, 2) }), () => '赶不上今天的班');
	assert.ok(!shut.includes('⚠'));
	const btns = shut.match(/<button data-vol="[^"]+"[^>]*>/g)!;
	assert.ok(btns.length >= 2 && btns.every((b) => b.includes(' disabled ')), '做不了的按钮都是 disabled');
});

test('别处：只列这里没有的、非节日的志愿，每种取最近的地点（限 ELSEWHERE_KM 内），按距离排，最多 ELSEWHERE_MAX 个', () => {
	const s = make({ loc: FREO });
	const here = WA.locations.find((l) => l.id === s.loc)!;
	const away = volunteerElsewhere(s, WA);
	assert.ok(away.length > 0 && away.length <= ELSEWHERE_MAX);
	for (const x of away) {
		assert.ok(!x.gig.festival);
		assert.equal(gigAt(x.gig, here, s.clock), false, `${x.gig.id} 这里就有`);
		assert.notEqual(x.loc.id, here.id);
		assert.ok(gigAt(x.gig, x.loc, s.clock));
		assert.ok(x.km <= ELSEWHERE_KM);
		for (const l of WA.locations) if (l.id !== here.id && gigAt(x.gig, l, s.clock)) assert.ok(haversineKm(here.lat, here.lon, l.lat, l.lon) >= x.km - 1e-9, `${x.gig.id} 有更近的 ${l.id}`);
	}
	assert.equal(new Set(away.map((x) => x.gig.id)).size, away.length, '每种一个');
	for (let i = 1; i < away.length; i++) assert.ok(away[i].km >= away[i - 1].km);
	assert.ok(away.some((x) => x.gig.id === 'food-bank' && x.loc.id === 'perth'), '弗里曼特尔附近的食物银行在珀斯');
	const html = card(s);
	assert.match(html, new RegExp(`附近别的地方还能做 ${away.length} 项`));
	for (const x of away) assert.ok(html.includes(`data-goal-go="go" data-goal-loc="${x.loc.id}"`), x.loc.id);
	assert.deepEqual(volunteerElsewhere(make({ loc: 'nowhere' }), WA), []);
	// 珀斯本地五项都有，只缺香肠摊：别处正好一项，在弗里曼特尔
	assert.deepEqual(volunteerElsewhere(make(), WA).map((x) => `${x.gig.id}@${x.loc.id}`), ['sausage-sizzle@fremantle']);
	// 罗特内斯岛：香肠摊在弗里曼特尔更近，排在珀斯的两项前面
	const rot = volunteerElsewhere(make({ loc: 'rottnest' }), WA);
	assert.equal(rot[0]?.gig.id, 'sausage-sizzle', '最近的排第一');
	assert.ok(rot.length >= 2 && rot[0].km < rot[1].km, '前提：距离不一样');
	// 偏远地方：最近的也在 ELSEWHERE_KM 以外，就不列
	const far = WA.locations.find((l) => WA.locations.every((o) => o.id === l.id || haversineKm(l.lat, l.lon, o.lat, o.lon) > ELSEWHERE_KM));
	assert.ok(far, '前提：有一个 200 公里内没有别的地点的地方');
	assert.deepEqual(volunteerElsewhere(make({ loc: far!.id }), WA), []);
});

test('别处：社区信誉不够的标出来，够了就不标', () => {
	const s = make({ loc: FREO });
	const locked = volunteerElsewhere(s, WA).filter((x) => x.gig.minTier);
	assert.ok(locked.length, '前提：弗里曼特尔附近有要信誉的志愿');
	assert.ok(locked.every((x) => x.locked));
	assert.ok(volunteerElsewhere(s, WA).filter((x) => !x.gig.minTier).every((x) => !x.locked));
	assert.match(card(s), /社区信誉到第 \d 档才能做/);
	const vet = make({ loc: FREO, volunteer: vol({ n: { 'food-bank': VOL_TIERS[1].at } }) });
	assert.ok(volunteerElsewhere(vet, WA).every((x) => !x.locked));
});

test('抽屉摘要：写几项、几项现在能做', () => {
	assert.equal(volSummary([]), '');
	const vols = volunteerAt(make(), WA, NOW);
	const ok = vols.filter((v) => !v.blocked).length;
	assert.ok(ok > 0);
	assert.equal(volSummary(vols), `${vols.length} 项志愿（${ok} 项现在能做）`);
	assert.equal(volSummary(volunteerAt(make({ clock: at(5, 2) }), WA, NOW)), `${vols.length} 项志愿`);
});

test('插值都经过 esc：数据里的尖括号不会变成标签', () => {
	const g = VOLUNTEER_GIGS.find((x) => x.id === 'food-bank')!;
	const bad = { ...g, name: '<img src=x>', desc: '<b>x</b>' };
	const html = volunteerCard(make(), WA, [{ gig: bad, count: 0, letter: false }], NOW, esc, none);
	assert.ok(!html.includes('<img') && !html.includes('<b>x'));
	assert.ok(html.includes('&#60;img src=x&#62;'));
});

test('别处：节日志愿不列（看日子、只在节日当天当地）', () => {
	const fest = VOLUNTEER_GIGS.find((g) => g.festival)!;
	assert.ok(fest, '前提：有节日志愿');
	// 找一个节日当天，节日地点 200 公里内另有一个没过节的地点
	let hit: { clock: number; from: string; at: string } | undefined;
	for (let d = 0; d < 112 && !hit; d++) {
		const clock = at(10, d);
		for (const f of festivalsNow(clock)) {
			const fl = WA.locations.find((l) => l.id === f.loc);
			const near = fl && WA.locations.find((l) => l.id !== fl.id && !festivalsNow(clock).some((x) => x.loc === l.id) && haversineKm(l.lat, l.lon, fl.lat, fl.lon) <= ELSEWHERE_KM / 2);
			if (fl && near) { hit = { clock, from: near.id, at: fl.id }; break; }
		}
	}
	assert.ok(hit, '前提：一年里有这样的节日');
	const s = make({ loc: hit!.from, clock: hit!.clock });
	assert.ok(gigAt(fest, WA.locations.find((l) => l.id === hit!.at)!, s.clock), '前提：节日地点今天有节日志愿');
	assert.ok(!volunteerElsewhere(s, WA).some((x) => x.gig.festival));
});
