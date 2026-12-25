// 打卡点（GPS 实地打卡，v199 起南澳也有）：站到坐标上真的打得上、每个南澳地点都有、挤在一起的几个一次打上不会被排行榜当成异常。
// 数据格式的校验（checkPoi）在 importers.test.ts；点按钮到存档的整条链路在 ui.test.ts。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { achievementMetric } from '../../src/game/core/achievements.ts';
import { applyAction } from '../../src/game/core/actions.ts';
import { createCharacter } from '../../src/game/core/character.ts';
import { haversineKm, locateInRegion, POI_RADIUS_KM } from '../../src/game/core/geo.ts';
import { lbEntry, lbHeld } from '../../src/game/core/leaderboard.ts';
import { ACHIEVEMENTS } from '../../src/game/data/achievements.ts';
import { AREAS, areaOf } from '../../src/game/data/areas-base.ts';
import { LB_ANOMALY } from '../../src/game/data/leaderboard.ts';
import { WORLD } from '../../src/game/data/wa.ts';
import { fireAgency } from '../../src/game/ui/alerts.ts';
import { osmCreditHtml, poiCardHtml, POI_CATEGORY_NAME } from '../../src/game/ui/poi-card.ts';
import type { PlayerState, Poi } from '../../src/game/core/types.ts';

const T = 1_800_000_000_000;
const HOUR = 3_600_000;
const at = (locId: string): PlayerState => ({ ...createCharacter({ id: 'poi-player', name: '打卡', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: 'perth', seed: 4 }), loc: locId });
const settle = (s: PlayerState) => {
	while (s.pending) s = applyAction(s, WORLD, { t: 'event', choice: 0 }).state;
	return s;
};
const gps = (p: { lat: number; lon: number }) => ({ t: 'gps' as const, lat: p.lat, lon: p.lon, acc: 10 });
const poisOf = (area: string) => WORLD.pois.filter((p) => areaOf(p.loc)?.id === area);

/**
 * 站在一个点上最多能同时够到几个打卡点。重叠最多的位置一定在某个打卡点上，或在两个打卡圈的交点上，所以只试这些位置；
 * 归到别的地点的位置不算（引擎只打所在地点的）。
 */
function densestSpot(locId: string): { n: number; lat: number; lon: number } {
	const list = WORLD.pois.filter((p) => p.loc === locId);
	const r = POI_RADIUS_KM - 1e-4;
	const spots: { lat: number; lon: number }[] = list.map(({ lat, lon }) => ({ lat, lon }));
	for (const a of list) for (const b of list) {
		if (a === b) continue;
		const kx = 111.195 * Math.cos((a.lat * Math.PI) / 180);
		const dx = (b.lon - a.lon) * kx, dy = (b.lat - a.lat) * 111.195;
		const d = Math.hypot(dx, dy);
		if (!d || d > 2 * r) continue;
		const h = Math.sqrt(r * r - (d * d) / 4);
		spots.push({ lat: a.lat + (dy / 2 + (dx * h) / d) / 111.195, lon: a.lon + (dx / 2 - (dy * h) / d) / kx });
	}
	let best = { n: 0, lat: 0, lon: 0 };
	for (const s of spots) {
		if (locateInRegion(WORLD, s.lat, s.lon)?.id !== locId) continue;
		const n = list.filter((p) => haversineKm(s.lat, s.lon, p.lat, p.lon) <= POI_RADIUS_KM).length;
		if (n > best.n) best = { n, ...s };
	}
	return best;
}

test('打卡点：每个区域都有，南澳 13 个地点每处至少 4 个；全世界 id 不重复', () => {
	for (const a of AREAS) assert.ok(poisOf(a.id).length > 0, `${a.name}一个打卡点都没有`);
	const sa = AREAS.find((a) => a.id === 'sa')!;
	assert.equal(sa.locations.length, 13);
	for (const l of sa.locations) assert.ok(sa.pois.filter((p) => p.loc === l.id).length >= 4, `${l.name}的打卡点不到 4 个`);
	assert.equal(new Set(WORLD.pois.map((p) => p.id)).size, WORLD.pois.length, '打卡记录按 id 存，重复的话打一个等于打两个');
});

/** 打卡点正中间，加上 8 个方向各走 390 米 */
const around = (p: { lat: number; lon: number }) => [{ lat: p.lat, lon: p.lon }, ...Array.from({ length: 8 }, (_, i) => {
	const a = (i * Math.PI) / 4, d = (POI_RADIUS_KM - 0.01) / 111.195;
	return { lat: p.lat + d * Math.cos(a), lon: p.lon + (d * Math.sin(a)) / Math.cos((p.lat * Math.PI) / 180) };
})];

test('打卡点：人站在打卡点上、或者离它 390 米，在哪个方向都能打上（不会被算到隔壁镇、也不会哪个镇都不算）', () => {
	const misses: string[] = [];
	for (const p of WORLD.pois) for (const [i, spot] of around(p).entries()) {
		const r = applyAction(at(p.loc), WORLD, gps(spot), T);
		if (!r.ok || !r.state.checkins.includes(p.id)) misses.push(`${p.id} ${p.name} ${i ? `方向 ${(i - 1) * 45}°` : '正中间'}：${r.msg}`);
	}
	assert.deepEqual(misses, []);
});

test('南澳：不去西澳也能拿到「打卡达人」（GEO-5）', () => {
	const goal = Number(ACHIEVEMENTS.find((a) => a.metric === 'checkins')!.goal);
	let s = at('perth');
	let t = T;
	const seen = new Set<string>();
	for (const p of poisOf('sa')) {
		if (seen.has(p.loc) || achievementMetric(s, WORLD, 'checkins') >= goal) continue;
		seen.add(p.loc);
		t += 24 * HOUR;
		const r = applyAction(s, WORLD, gps(p), t);
		assert.ok(r.ok, `${p.name}：${r.msg}`);
		assert.equal(r.state.loc, p.loc, `${p.name}打卡后人在${p.loc}`);
		s = settle(r.state);
	}
	assert.ok(achievementMetric(s, WORLD, 'checkins') >= goal, `只打到 ${s.checkins.length} 个`);
	assert.ok(s.checkins.every((id) => poisOf('sa').some((p) => p.id === id)), '全部是南澳的');
});

test('排行榜：站在打卡点最密的地方，一次定位打上好几个，不会被当成异常挂起', () => {
	const spots = WORLD.locations.map((l) => ({ l, ...densestSpot(l.id) })).sort((a, b) => b.n - a.n);
	assert.ok(spots[0].n >= 4, '至少有一个地方能一次打上好几个，这条测试才有意义');
	assert.ok(spots[0].n <= LB_ANOMALY.placesPerRev, `${spots[0].l.name}一次能打上 ${spots[0].n} 个，超过榜单的每个动作上限 ${LB_ANOMALY.placesPerRev}`);
	for (const { l, n, lat, lon } of spots) {
		if (n < 2) continue;
		const s = at(l.id);
		const before = lbEntry(s, T, undefined, { places: WORLD.pois.length });
		const r = applyAction(s, WORLD, gps({ lat, lon }), T + HOUR);
		assert.ok(r.ok, r.msg);
		assert.equal(r.state.checkins.length, n, `${l.name}：算出来能打 ${n} 个`);
		const after = lbEntry({ ...r.state, rev: s.rev + 1 }, T + HOUR, before, { places: WORLD.pois.length });
		assert.equal(after.hold, null, `${l.name}：${after.hold?.why}`);
		assert.equal(lbHeld(after, T + HOUR), false);
		assert.equal(after.stats.places, n);
	}
});

test('打卡点：来自 OpenStreetMap 的都带 ODbL，来自 Wikidata 的都带 CC0（页面按 source 署名）', () => {
	for (const p of WORLD.pois as Poi[]) {
		if (p.source === 'osm') assert.equal(p.license, 'ODbL', p.id);
		else if (p.source === 'wikidata') assert.equal(p.license, 'CC0', p.id);
		else assert.equal(p.source, 'seed', p.id);
	}
});

// ---------- 「打卡点」卡片 ----------

const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const poi = (over: Partial<Poi> = {}): Poi => ({ id: 'wd-q1', loc: 'adelaide', name: '某馆 Some Hall', lat: 0, lon: 0, category: 'museum', source: 'wikidata', license: 'CC0', blurb: '一座馆。', ...over });
const OSM_LINK = 'https://www.openstreetmap.org/copyright';

test('打卡点卡片：列出名字和简介、打过的打勾、写几个里打了几个；没有打卡点就不出卡', () => {
	assert.equal(poiCardHtml([], [], 'sa', esc), '');
	const html = poiCardHtml([poi(), poi({ id: 'wd-q2', name: '另一处 Other', blurb: '第二处。' })], ['wd-q2', 'wd-q999'], 'sa', esc);
	assert.match(html, /（1\/2）/, '别处打过的不算进来');
	assert.match(html, /📌<\/span><span class="body">某馆 Some Hall<small>一座馆。<\/small>/);
	assert.match(html, /✅<\/span><span class="body">另一处 Other<small>第二处。<\/small>/);
	const evil = poiCardHtml([poi({ name: '<img src=x>', blurb: '"><b>x' })], [], 'sa', esc);
	assert.ok(!/<img|<b>/.test(evil), '名字和简介都经过 esc');
});

test('打卡点卡片：没有简介的显示中文类别，不显示英文代号；导入器认的类别都有中文名', () => {
	const schema = JSON.parse(readFileSync(new URL('../../tools/earth/openclaw/poi.schema.json', import.meta.url), 'utf8'));
	const cats: string[] = schema.properties.pois.items.properties.category.enum;
	assert.ok(cats.length >= 11);
	for (const c of cats) assert.match(POI_CATEGORY_NAME[c] ?? '', /^[\u4e00-\u9fff]+$/, c);
	const html = poiCardHtml([poi({ blurb: undefined, category: 'beach' })], [], 'wa', esc);
	assert.match(html, /<small>海滩<\/small>/);
	for (const l of WORLD.locations) assert.doesNotMatch(poiCardHtml(WORLD.pois.filter((p) => p.loc === l.id), [], 'wa', esc), /<small>[a-z]+<\/small>/, `${l.name}的卡片里有英文类别`);
});

test('打卡点卡片：有 OpenStreetMap 的点才写它的署名并链到版权页；每个镇的卡片都提醒先看公告，链到所在州的机构', () => {
	assert.ok(osmCreditHtml.includes(`href="${OSM_LINK}"`) && /&copy;/.test(osmCreditHtml) && /ODbL/.test(osmCreditHtml));
	assert.ok(!poiCardHtml([poi()], [], 'sa', esc).includes(OSM_LINK));
	assert.ok(poiCardHtml([poi(), poi({ id: 'osm-node-1', source: 'osm', license: 'ODbL' })], [], 'sa', esc).includes(osmCreditHtml));
	// 不按类别挑：卡瑞吉尼的峡谷在数据里全是「地标」，挑类别的话最该提醒的地方反而没有
	assert.notEqual(fireAgency('wa').url, fireAgency('sa').url);
	for (const l of WORLD.locations) {
		const area = areaOf(l.id)!.id, pois = WORLD.pois.filter((p) => p.loc === l.id);
		if (pois.length) assert.match(poiCardHtml(pois, [], area, esc), new RegExp(`先看天气和当天公告.*href="${fireAgency(area).url}"`), l.name);
	}
});
