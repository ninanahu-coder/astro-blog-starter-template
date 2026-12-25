// 打卡点（GPS 实地打卡，v199 起南澳也有）：站到坐标上真的打得上、每个南澳地点都有、挤在一起的几个一次打上不会被排行榜当成异常。
// 数据格式的校验（checkPoi）在 importers.test.ts；点按钮到存档的整条链路在 ui.test.ts。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { achievementMetric } from '../../src/game/core/achievements.ts';
import { applyAction } from '../../src/game/core/actions.ts';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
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

/**
 * 游客真正会站的地方：停车场、入口、观景台、厕所。2026-12-25 在 OpenStreetMap（© OpenStreetMap contributors，ODbL）上查的，
 * 每个点为什么放在那里见 tools/earth/openclaw/inbox/wa-2026-12-25.meta.txt。这几个点原来在湖心、海上、树林里，或者离主停车场太远，站在这些地方打不上。
 */
const VISITOR_SPOTS: Record<string, [name: string, lat: number, lon: number][]> = {
	'seed-kings-park': [['战争纪念碑', -31.96088, 115.84455], ['问讯处', -31.96001, 115.84344], ['Wadjuk 停车场', -31.96008, 115.84127], ['Forrest 停车场', -31.96187, 115.84121]],
	'wd-q5002024': [['桥头平台', -33.644105, 115.344701], ['游客中心', -33.64519, 115.345691], ['停车场', -33.644951, 115.346183]],
	'wd-q1362815': [['游客中心', -30.603077, 115.155613], ['观景台', -30.603062, 115.15681], ['收费亭', -30.603163, 115.154699], ['停车场', -30.604612, 115.155505]],
	'wd-q21951076': [['西停车场', -23.142882, 113.76805], ['观景点', -23.143403, 113.767393], ['东停车场', -23.142297, 113.771555]],
	'wd-q257151': [['树下', -34.447782, 116.05748], ['停车场', -34.447382, 116.056492]],
	'wd-q21936423': [['泳池停车场', -34.44404, 116.02973], ['厕所', -34.44446, 116.02699], ['房车营地', -34.44399, 116.02546]],
	'wd-q21896302': [['湖东岸的公路', -32.00325, 115.54282], ['北岸的小路', -32.00032, 115.54067], ['定居点火车站', -31.999644, 115.541522]],
	'wd-q21931350': [['西头', -15.842471, 128.791006], ['东头', -15.840681, 128.794235], ['路边', -15.84127, 128.79252]],
	'seed-cable-beach': [['观景点', -17.93161, 122.21011], ['主停车场', -17.93201, 122.21127], ['北停车场', -17.93063, 122.21183], ['沙滩上', -17.9318, 122.208]],
	'seed-pinnacles': [['西边的观景台', -30.60306, 115.15681], ['东边的观景台', -30.60275, 115.16142], ['西边的停车处', -30.60238, 115.15726], ['东边的停车处', -30.60252, 115.16177]],
	'wd-q21955706': [['主停车场', -33.98976, 114.99202], ['船坡道', -33.9902, 114.99102], ['厕所', -33.99054, 114.99126], ['观景台停车场', -33.99118, 114.99123]],
	'wd-q21955614': [['主停车场', -33.89576, 121.82176], ['厕所', -33.89521, 121.82157], ['东北头的小停车场', -33.89185, 121.82373]],
	'wd-q21955601': [['停车场', -33.61928, 115.41314], ['厕所', -33.61904, 115.41356], ['四驱车下海滩的口子', -33.61883, 115.41303]],
	'wd-q29026435': [['街的东北头', -30.75006, 121.46769], ['市中心这头的停车场', -30.74938, 121.46891]],
	'wd-q98073244': [['野餐区', -22.47425, 118.55957], ['停车场', -22.47412, 118.55896], ['圆形池观景台', -22.47554, 118.56182], ['三岔峡谷观景台', -22.47737, 118.56189], ['地名册的峡谷观景台', -22.47644, 118.56163]],
	'wd-q112243503': [['步道起点', -32.55322, 115.73403], ['观景平台', -32.55459, 115.7335], ['观鸟台', -32.55739, 115.73185], ['凉亭', -32.55568, 115.73556]],
	'wd-q12073126': [['主屋', -33.62877, 115.43226], ['停车场', -33.63149, 115.42963]],
	'wd-q21955705': [['下海滩的台阶', -33.93149, 114.99242], ['四驱车路的尽头', -33.93141, 114.99288]],
	'wd-q21972669': [['停车场', -15.785587, 128.737122], ['厕所', -15.785498, 128.737033]],
	'wd-q7493667': [['贝壳屋观景台', -27.80137, 114.11845], ['看台岩观景台', -27.8032, 114.11721], ['停车场', -27.80321, 114.11808]],
};

test('西澳：站在停车场、入口、观景台这些游客真正会站的地方打得上，还留 50 米给定位误差', () => {
	const misses: string[] = [];
	for (const [id, spots] of Object.entries(VISITOR_SPOTS)) {
		const p = WORLD.pois.find((x) => x.id === id);
		if (!p) { misses.push(`${id} 不在数据里`); continue; }
		for (const [name, lat, lon] of spots) {
			const m = Math.round(haversineKm(lat, lon, p.lat, p.lon) * 1000);
			const r = applyAction(at(p.loc), WORLD, gps({ lat, lon }), T);
			if (m > POI_RADIUS_KM * 1000 - 50 || !r.state.checkins.includes(id)) misses.push(`${p.name}，站在${name}：离打卡点 ${m} 米`);
		}
	}
	assert.deepEqual(misses, []);
});

test('去掉的打卡点：以前打过的记录留在存档里（以后加回来还认），只是不算数；榜单不会因此停榜', () => {
	const gone = ['wd-q21970827', 'wd-q21887013']; // 麦奎公园（只有土路、没有设施）、南希海滩（红崖海滩的旧名）
	assert.deepEqual(gone.filter((id) => WORLD.pois.some((p) => p.id === id)), []);
	const old = { ...at('kalbarri'), checkins: [...gone, 'wd-q21955647'] };
	const s = sanitizeState(JSON.parse(JSON.stringify(old)))!;
	assert.deepEqual(s.checkins, ['wd-q21955647']);
	assert.deepEqual(s.held.lists?.checkins, gone);
	const caps = { places: WORLD.pois.length };
	const after = lbEntry({ ...s, rev: old.rev + 1 }, T + HOUR, lbEntry(old, T, undefined, caps), caps);
	assert.equal(after.hold, null, after.hold?.why);
	assert.equal(after.stats.places, 1);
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
