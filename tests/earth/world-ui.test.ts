// 世界经济第 2 期界面：对你的影响、已读记录、行情提示、卡片结构（docs/earth-game/world-events.md §12）。
import { EN } from '../../src/game/i18n/strings/en.ts';
import { ZH_HANS } from '../../src/game/i18n/strings/zh-Hans.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCharacter } from '../../src/game/core/character.ts';
import { weeklyInterest } from '../../src/game/core/finance.ts';
import { startLease } from '../../src/game/core/rental.ts';
import type { PlayerState } from '../../src/game/core/types.ts';
import { impactDigest, newsTouches, worldImpacts } from '../../src/game/core/world-impact.ts';
import {
	fuelMult, getIndicator, indicatorHistory, indicatorOn, loanRateMult, miningHiring, nextUpdateIn, rentOn, worldNews,
} from '../../src/game/core/world.ts';
import { settleDay } from '../../src/game/core/attributes.ts';
import { HOMES } from '../../src/game/data/housing.ts';
import { PROPERTIES } from '../../src/game/data/properties.ts';
import { WA } from '../../src/game/data/wa.ts';
import { INDICATORS } from '../../src/game/data/world.ts';
import { parseWorldSeen, unseenNews, worldCard, worldToast } from '../../src/game/ui/world.ts';
import { parsePrefs, TIP_OPTIONS } from '../../src/game/ui/prefs.ts';

const DAY = 1440;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const firstDay = (f: (d: number) => boolean) => {
	const d = range(1500).find(f);
	assert.ok(d !== undefined, '应该能找到这样的一天');
	return d!;
};
const make = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'wx-player', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 3 }),
	...over,
});
/** 把时钟放到某天早上，结算日放在当天（settleDay = 这一天） */
const on = (day: number, over: Partial<PlayerState> = {}) => make({ clock: day * DAY + 8 * 60, nextWeek: day, ...over });
const home = HOMES.find((h) => h.rentWeek >= 200 && !h.vehicleSleep && !h.employerCareer)!;
const key = (s: PlayerState) => worldImpacts(s).map((i) => i.key);

test('开局第 0 天：所有系数为 1，没有任何影响', () => {
	assert.deepEqual(worldImpacts(make({ home: { type: home.id, loc: WA.spawn, furniture: {} } })), []);
	assert.equal(impactDigest([], undefined), '行情平稳');
});

test('房租：没签租约按行情说贵了省了多少；签了租约说明按合同、行情不影响', () => {
	const day = firstDay((d) => rentOn(home.rentWeek, d) < home.rentWeek && fuelMult(d, 'bus') === 1);
	const free = on(day, { home: { type: home.id, loc: WA.spawn, furniture: {} } });
	const r = worldImpacts(free).find((i) => i.key === 'rent')!;
	assert.equal(r.tone, 'good');
	assert.equal(r.text, `这周房租 $${rentOn(home.rentWeek, settleDay(free))}，比标价省 $${home.rentWeek - rentOn(home.rentWeek, settleDay(free))}`);
	const leased = on(day, { home: { type: home.id, loc: WA.spawn, furniture: {} }, rental: { ...free.rental, lease: startLease(3, home, WA.spawn, day - 10, 'periodic') } });
	const l = worldImpacts(leased).find((i) => i.key === 'rent')!;
	assert.equal(l.tone, 'info');
	assert.match(l.text, /签了租约.*按合同 \$\d+\/周.*跌了也不影响你/);
	// 自有房不说房租
	assert.ok(!key(on(day, { home: { type: home.id, loc: WA.spawn, furniture: {}, owned: PROPERTIES[0].id } as PlayerState['home'] })).includes('rent'));
});

test('房贷：按利率说每周多付或少付多少，和 weeklyInterest 一致', () => {
	const pr = PROPERTIES[0];
	const hi = firstDay((d) => loanRateMult(d) > 1.05);
	const lo = firstDay((d) => loanRateMult(d) < 0.95);
	const loan = 60000;
	for (const [d, tone, word] of [[hi, 'bad', '多付'], [lo, 'good', '少付']] as const) {
		const s = on(d, { properties: [{ id: pr.id, loan, rented: false, missed: 0 }] });
		const i = worldImpacts(s).find((x) => x.key === 'loan')!;
		const extra = Math.abs(weeklyInterest(loan, loanRateMult(d)) - weeklyInterest(loan));
		assert.equal(i.tone, tone);
		assert.ok(i.text.startsWith(`房贷利息每周${word} $${extra}（现金利率 `), i.text);
	}
	// 还清了的房不算
	assert.ok(!key(on(hi, { properties: [{ id: pr.id, loan: 0, rented: false, missed: 0 }] })).includes('loan'));
});

test('出租收入：只算出租中的房', () => {
	const pr = PROPERTIES[0];
	const d = firstDay((x) => rentOn(pr.rentIncome, x) > pr.rentIncome);
	const rented = worldImpacts(on(d, { properties: [{ id: pr.id, loan: 0, rented: true, missed: 0 }] })).find((i) => i.key === 'income')!;
	assert.equal(rented.text, `出租收入每周多 $${rentOn(pr.rentIncome, d) - pr.rentIncome}`);
	assert.ok(!key(on(d, { properties: [{ id: pr.id, loan: 0, rented: false, missed: 0 }] })).includes('income'));
});

test('路费：有车说自驾，没车说长途巴士和机票；百分比和 fuelMult 一致', () => {
	const d = firstDay((x) => fuelMult(x, 'road') >= 1.06);
	const bus = worldImpacts(on(d)).find((i) => i.key === 'fuel')!;
	assert.equal(bus.text, `长途巴士和机票 +${Math.round((fuelMult(d, 'bus') - 1) * 100)}%`);
	assert.equal(bus.tone, 'bad');
	const car = worldImpacts(on(d, { vehicle: 'car' })).find((i) => i.key === 'fuel')!;
	assert.equal(car.text, `自驾油费 +${Math.round((fuelMult(d, 'road') - 1) * 100)}%`);
	const cheap = firstDay((x) => fuelMult(x, 'road') <= 0.94);
	assert.match(worldImpacts(on(cheap, { vehicle: 'car' })).find((i) => i.key === 'fuel')!.text, /^自驾油费 −\d+%$/);
});

test('矿业：矿工说工资；矿区出身没矿上工作时说暂停招人；别人不说', () => {
	const boom = firstDay((d) => indicatorOn(getIndicator('mining'), d) >= 110);
	const miner = on(boom, { job: { career: 'miner', loc: 'kalgoorlie', level: 0, shifts: 0, good: 0, lastDay: -1 } as PlayerState['job'] });
	assert.match(worldImpacts(miner).find((i) => i.key === 'mining')!.text, /^矿上工资 \+\d+%$/);
	const bust = firstDay((d) => !miningHiring(d));
	assert.equal(worldImpacts(on(bust, { origin: 'fifo' })).find((i) => i.key === 'mining')?.text, '矿业降温，矿上暂停招新人');
	assert.ok(!key(on(bust)).includes('mining'), '背包客不说矿上的事');
});

test('影响按金额从大到小排，摘要取前两项', () => {
	// 同时有房租（差几块钱）和大额房贷（差几十上百）：数据里房租排在前面，排序后房贷在前
	const d = firstDay((x) => loanRateMult(x) > 1.1 && fuelMult(x, 'bus') !== 1 && rentOn(home.rentWeek, x) !== home.rentWeek);
	const s = on(d, { home: { type: home.id, loc: WA.spawn, furniture: {} }, properties: [{ id: PROPERTIES[0].id, loan: 200000, rented: false, missed: 0 }] });
	const im = worldImpacts(s);
	assert.deepEqual(im.map((i) => i.key).slice(0, 2), ['loan', 'rent'], '房贷差额比房租差额大，排在前面');
	assert.equal(impactDigest(im, undefined), im.slice(0, 2).map((i) => i.text).join(' · '));
	const n = worldNews(60)[0];
	assert.equal(impactDigest([], n), `${n.title}，对你影响不大`);
});

test('新闻和你有关：利率新闻对应房贷，油价对应路费，房价和汇率不对应任何一项', () => {
	const fake = (id: 'rate' | 'oil' | 'house' | 'fx' | 'rent' | 'mining') => ({ day: 1, id, dir: 'up' as const, title: '', body: '', from: '', to: '' });
	const loan = [{ key: 'loan' as const, from: 'rate' as const, tone: 'bad' as const, text: '' }];
	const fuel = [{ key: 'fuel' as const, from: 'oil' as const, tone: 'bad' as const, text: '' }];
	assert.ok(newsTouches(fake('rate'), loan));
	assert.ok(!newsTouches(fake('oil'), loan));
	assert.ok(newsTouches(fake('oil'), fuel));
	for (const id of ['house', 'fx'] as const) assert.ok(!newsTouches(fake(id), [...loan, ...fuel]));
	assert.ok(newsTouches(fake('rent'), [{ key: 'income', from: 'rent', tone: 'good', text: '' }]));
});

test('已读记录：坏数据当没看过；合法值原样读回', () => {
	for (const raw of [null, '', '{', '[]', '42', '"x"', 'null', JSON.stringify({ seen: 'x', toasted: 1.5 }), JSON.stringify({ seen: -5, toasted: 99999999 }), JSON.stringify({ __proto__: { seen: 5 } })]) {
		assert.deepEqual(parseWorldSeen(raw), { seen: -1, toasted: -1 }, String(raw));
	}
	assert.deepEqual(parseWorldSeen(JSON.stringify({ seen: 40, toasted: 42 })), { seen: 40, toasted: 42 });
	const day = 60;
	assert.equal(unseenNews(day, { seen: -1, toasted: -1 }).length, worldNews(day).length);
	assert.equal(unseenNews(day, { seen: day, toasted: -1 }).length, 0);
});

test('行情提示：只为和你有关、没看过、没弹过的最新一条弹一次', () => {
	const d = firstDay((x) => x > 30 && worldNews(x).some((n) => n.id === 'oil' && n.day === x));
	const s = on(d);
	const impacts = worldImpacts(s);
	assert.ok(impacts.some((i) => i.key === 'fuel'), '那天油价有偏离，背包客有巴士路费的影响');
	const t = worldToast(d, { seen: -1, toasted: -1 }, impacts)!;
	assert.ok(t, '应该弹');
	assert.equal(t.day, d);
	assert.match(t.text, /^📈 油价(上涨|回落)：长途巴士和机票 [+−]\d+%。详情在「在这里 · 世界经济」。$/);
	assert.equal(worldToast(d, { seen: -1, toasted: d }, impacts), null, '弹过不再弹');
	assert.equal(worldToast(d, { seen: d, toasted: -1 }, impacts), null, '看过不再弹');
	assert.equal(worldToast(d, { seen: -1, toasted: -1 }, []), null, '和你无关不弹');
});

test('下次更新和走势历史', () => {
	const rate = getIndicator('rate');
	assert.equal(nextUpdateIn(rate, 0), 14);
	assert.equal(nextUpdateIn(rate, 13), 1);
	assert.equal(nextUpdateIn(rate, 14), 14);
	const oil = getIndicator('oil');
	assert.deepEqual(indicatorHistory(oil, 0, 8), [oil.center]);
	const h = indicatorHistory(oil, 100, 8);
	assert.equal(h.length, 8);
	assert.equal(h[7], indicatorOn(oil, 100));
	assert.equal(h[6], indicatorOn(oil, 100 - 7));
});

test('卡片：对你的影响在最前；六格行情带比上期和下次更新；新闻只展开 3 条，其余收起；新的标「新」，相关的标「和你有关」', () => {
	const d = firstDay((x) => x > 60 && worldNews(x).length > 4 && fuelMult(x, 'bus') !== 1);
	const s = on(d);
	const impacts = worldImpacts(s);
	const html = worldCard(d, { impacts, seen: d - 10 });
	assert.ok(html.indexOf('对你的影响') < html.indexOf('wx-grid'), '影响在行情前面');
	assert.equal((html.match(/class="wx-chip"/g) ?? []).length, INDICATORS.length);
	assert.match(html, /下次议息 \d+ 天后/);
	assert.match(html, /季度报告 \d+ 天后/);
	assert.match(html, /比上期(高|低)|和上期一样/);
	const open = html.split('<details')[0];
	assert.equal((open.match(/<li><b>/g) ?? []).length, 3, '展开的新闻 3 条');
	assert.match(html, /<details class="wx-older"><summary>更早的新闻 · \d+ 条<\/summary>/);
	const news = worldNews(d);
	assert.equal((html.match(/class="new-tag"/g) ?? []).length, news.filter((n) => n.day > d - 10).length, '比已读新的才标「新」');
	if (news.some((n) => newsTouches(n, impacts))) assert.match(html, /和你有关/);
	// 没有影响时说清楚什么时候会有
	assert.match(worldCard(d, { impacts: [] }), /眼下的行情对你影响不大/);
	// 不传影响（旧调用）不画这一块；抽屉里不重复标题
	assert.ok(!worldCard(d).includes('对你的影响'));
	assert.ok(!worldCard(d, { inDrawer: true }).includes('<h3>'));
	assert.match(worldCard(d), /<h3><svg class="lu"[^>]*><use href="#lu-landmark"\/><\/svg> 世界经济/);
});

test('卡片：影响文字也转义', () => {
	const html = worldCard(60, { impacts: [{ key: 'rent', from: 'rent', tone: 'bad', text: '<img src=x onerror=alert(1)>' }] });
	assert.ok(!html.includes('<img'));
	assert.ok(html.includes('&lt;img'));
});

test('行情提示开关：默认开，设置页有这一项，关掉能存住', () => {
	assert.equal(parsePrefs(null).worldToast, true);
	assert.ok(TIP_OPTIONS.some(([k, name, hint]) => k === 'worldToast' && name === 'pref.tip.world-toast' && hint === 'pref.tip.world-toast.hint'));
	assert.equal(ZH_HANS['pref.tip.world-toast'], '行情提示');
	assert.equal(EN['pref.tip.world-toast'], 'Market news pop-up');
	assert.equal(parsePrefs(JSON.stringify({ worldToast: false })).worldToast, false);
	assert.equal(parsePrefs(JSON.stringify({ worldToast: 'no' })).worldToast, true, '坏值退回默认');
});
