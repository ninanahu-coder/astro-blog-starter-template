// 旅行卡片（v145 体验优化）：只拼 HTML 的 src/game/ui/trips.ts，直接调函数检查，不开页面。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCharacter } from '../../src/game/core/character.ts';
import { shopAt } from '../../src/game/core/engine.ts';
import { awayPreview, packingList, planRoadTrip, tripOptions } from '../../src/game/core/trips.ts';
import { travelOptions } from '../../src/game/core/engine.ts';
import { dateLabel, SEASON_DAYS, SEASONS } from '../../src/game/core/time.ts';
import { PACKING } from '../../src/game/data/trips.ts';
import { WORLD } from '../../src/game/data/wa.ts';
import { defaultTripDays, roadTripCard, tripHint, tripsCard } from '../../src/game/ui/trips.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const W = WORLD;
const esc = (v: unknown) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const mk = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'trip-ui', name: '旅', avatar: '🧑', origin: 'student', region: 'wa', spawn: 'perth', seed: 7 }),
	cash: 5000,
	...over,
});
const at = (season: string, day: number) => (SEASONS.findIndex((s) => s.id === season) * SEASON_DAYS + day - 1) * 1440 + 600;
const OFF = at('autumn', 10);
const card = (s: PlayerState, pick: string | null, days: Record<string, number> = {}) => tripsCard(s, W, tripOptions(s), [], pick, days, esc);

test('旅行卡片：收起时只有目的地行；展开一行、默认第一个去得了的天数、记住选过的天数', () => {
	const s = mk({ clock: OFF });
	const closed = card(s, null);
	assert.doesNotMatch(closed, /data-trip="|class="trip-plan"/);
	assert.equal((closed.match(/data-tripdest=/g) ?? []).length, tripOptions(s).length);
	const open = card(s, 'sydney');
	assert.equal((open.match(/class="trip-plan"/g) ?? []).length, 1, '只展开一行');
	assert.match(open, /data-tripdest="sydney" aria-expanded="true"/);
	const o = tripOptions(s).find((x) => x.dest.id === 'sydney')!;
	const d0 = defaultTripDays(s, o);
	assert.equal(d0, o.dest.days[0]);
	assert.match(open, new RegExp(`data-tripday="${d0}" aria-pressed="true"`));
	// 方块上写哪天回来
	assert.ok(open.includes(`${dateLabel(s.clock + d0 * 1440)}回`));
	const d2 = o.dest.days[o.dest.days.length - 1];
	assert.match(card(s, 'sydney', { sydney: d2 }), new RegExp(`data-trip="sydney" data-days="${d2}">出发去`));
	assert.match(card(s, 'sydney', { sydney: 999 }), new RegExp(`data-trip="sydney" data-days="${d0}">`), '没有的天数退回默认');
});

test('旅行卡片：有的天数去不了——方块写「去不了」；都去不了时出发按钮禁用并写原因', () => {
	const pet: NonNullable<PlayerState['pet']> = { kind: 'dog', name: '豆豆', from: 'shelter', since: 0, bond: 50, fedDay: 0, playDay: -1, walkDay: -1, vetDay: 0, board: null };
	const none = mk({ clock: OFF, pet });
	const o = tripOptions(none).find((x) => x.dest.id === 'sydney')!;
	assert.equal(defaultTripDays(none, o), o.dest.days[0], '都去不了取第一个');
	assert.match(card(none, 'sydney'), /<p class="warn-text">[^<]*寄养[^<]*<\/p><button class="primary wide" data-trip="sydney" data-days="3" disabled>去不了/);
	// 寄养只付到后天：3 天去得了，5、7 天去不了
	const day = Math.floor(OFF / 1440);
	const short = mk({ clock: OFF, pet: { ...pet, board: { loc: 'perth', until: day + 3 } } });
	const html = card(short, 'sydney');
	assert.match(html, /data-tripday="3" aria-pressed="true"><b>3 天<\/b><small>[^<]*回<\/small>/);
	assert.match(html, /data-tripday="5" aria-pressed="false"><b>5 天<\/b><small>去不了<\/small>/);
	assert.match(html, /data-trip="sydney" data-days="3">出发去悉尼/);
	assert.match(card(short, 'sydney', { sydney: 5 }), /data-days="5" disabled>去不了/);
});

test('旅行卡片：账单、工作、现金不够、旺季更便宜', () => {
	const job = { career: 'barista', loc: 'perth', level: 1, shifts: 3, good: 2, lastDay: 1 };
	const s = mk({ clock: OFF, job, nextWeek: Math.floor(OFF / 1440) + 2 } as never);
	const o = tripOptions(s).find((x) => x.dest.id === 'home-cn')!;
	const pv = awayPreview(s, 7, o.price + o.packing);
	const html = card(s, 'home-cn', { 'home-cn': 7 });
	assert.match(html, new RegExp(`离开期间 ${pv.settlements} 次周结算`));
	assert.match(html, /工作保留，不带薪（今年还剩 9 天，这趟用 7 天）/);
	assert.match(card(s, 'home-cn', { 'home-cn': 14 }), /工作会丢/);
	assert.doesNotMatch(html, /现在是旺季/, '淡季不提示');
	assert.doesNotMatch(html, /可能不够离开期间/);
	// 现金只够机票：提醒周结算不够
	const poor = mk({ clock: OFF, cash: o.price + o.packing + 1, nextWeek: Math.floor(OFF / 1440) + 2 });
	const po = tripOptions(poor).find((x) => x.dest.id === 'home-cn');
	if (po && !po.blocked) assert.match(card(poor, 'home-cn', { 'home-cn': 7 }), /现金加高息储蓄可能不够离开期间的周结算（还差约 \$/);
	// 圣诞暑假：几天后更便宜
	const peak = mk({ clock: at('summer', 3) });
	assert.match(card(peak, 'sydney'), /现在是旺季。16 天后出发，往返约 \$[0-9,]+（省 \$[0-9,]+）/);
	// 没工作不写工作
	assert.doesNotMatch(card(mk({ clock: OFF }), 'sydney'), /工作保留|工作会丢/);
});

test('旅行卡片：行李——带了打勾；没带的写补买价，这里商店更便宜时提一句', () => {
	const s = mk({ clock: OFF, inventory: {} });
	const html = card(s, 'sydney');
	const sold = new Map(shopAt(s, W).map((e) => [e.item.id, e]));
	for (const p of packingList(s, 'interstate')) {
		assert.ok(html.includes(esc(p.label)), p.label);
		const cheap = (PACKING.find((x) => x.id === p.id)?.items ?? []).map((id) => sold.get(id)).filter((e) => e && !e.blocked && e.price < p.missCost);
		const line = html.split('<li').find((l) => l.includes(esc(p.label)))!;
		assert.equal(line.includes('这里的商店'), cheap.length > 0, `${p.id} 的商店提示`);
	}
	assert.ok(html.includes('这里的商店'), '珀斯至少有一样比补买便宜');
	const packed = mk({ clock: OFF, inventory: { umbrella: 1, sunscreen: 1, firstaid: 1, snack: 1 } });
	const h2 = card(packed, 'sydney');
	assert.match(h2, /<li class="ok">/);
	assert.doesNotMatch(h2, /没带：/);
});

test('不在机场时的提示：最近的机场；在机场不显示', () => {
	assert.equal(tripHint(mk({ loc: 'perth' }), W, esc), '');
	assert.equal(tripHint(mk({ loc: 'adelaide' }), W, esc), '');
	assert.match(tripHint(mk({ loc: 'fremantle' }), W, esc), /data-loc="perth"[^]*点这里看怎么去珀斯/);
	assert.match(tripHint(mk({ loc: 'hahndorf' }), W, esc), /data-loc="adelaide"[^]*点这里看怎么去阿德莱德/, '南澳那边指向阿德莱德');
});

test('自驾游卡片：路线、第一站按钮只在走得了时出', () => {
	const s = mk({ clock: OFF });
	const plan = planRoadTrip(s, W, 3);
	assert.ok(plan.stops.length >= 2);
	const html = roadTripCard(s, W, plan, travelOptions(s, W), true, esc);
	assert.match(html, new RegExp(`data-go="${plan.stops[0].to}" data-mode="${plan.stops[0].mode}">出发去第一站：`));
	assert.equal((html.match(/<li>/g) ?? []).length, plan.stops.length + 1);
	const blocked = travelOptions(s, W).map((o) => ({ ...o, available: false }));
	assert.doesNotMatch(roadTripCard(s, W, plan, blocked, true, esc), /data-go=/);
	assert.match(roadTripCard(s, W, plan, travelOptions(s, W), false, esc), /三天坐车游建议[^]*坐车约 \d+ 小时[^]*每天最多坐 6 小时/, '没车时写坐车');
	assert.equal(roadTripCard(s, W, { ...plan, stops: plan.stops.slice(0, 1) }, travelOptions(s, W), true, esc), '');
});
