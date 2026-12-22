// 数据导入器的校验规则（tools/earth/openclaw/checks.mjs）。只导入校验函数，不会触发导入流程、不写任何文件。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { locateInRegion } from '../../src/game/core/geo.ts';
import { WA } from '../../src/game/data/wa.ts';
import venuesData from '../../src/game/data/wa.venues.json' with { type: 'json' };
import saVenuesData from '../../src/game/data/sa.venues.json' with { type: 'json' };
import poisData from '../../src/game/data/wa.pois.json' with { type: 'json' };
import { readdirSync } from 'node:fs';
import { checkPoi, checkVenue, dedupeVenues, isPoiBatchFile } from '../../tools/earth/openclaw/checks.mjs';
import excludeData from '../../tools/earth/openclaw/venue-exclude.json' with { type: 'json' };

const fre = WA.locations.find((l) => l.id === 'fremantle')!;
const venue = (over = {}) => ({ id: 'osm-node-1', loc: 'fremantle', name: '测试咖啡馆', lat: fre.lat, lon: fre.lon, type: 'cafe', source: 'osm', ...over });
const poi = (over = {}) => ({ id: 'test-poi', loc: 'fremantle', name: '测试打卡点', lat: fre.lat, lon: fre.lon, category: 'landmark', source: 'seed', ...over });

test('导入器：地点归属必须和运行时判定一致（半径重叠时按最近的地点）', () => {
	assert.equal(checkVenue(venue()), null);
	assert.equal(checkPoi(poi()), null);
	// 弗里曼特尔市中心在珀斯的半径内，但运行时归弗里曼特尔：标成珀斯要拒绝
	assert.equal(locateInRegion(WA, fre.lat, fre.lon)?.id, 'fremantle');
	assert.match(checkVenue(venue({ loc: 'perth' })) ?? '', /更近/);
	assert.match(checkPoi(poi({ loc: 'perth' })) ?? '', /更近/);
	// 原有规则仍然生效
	assert.match(checkVenue(venue({ lat: fre.lat + 360 })) ?? '', /经纬度/);
	assert.match(checkPoi(poi({ lat: fre.lat + 360 })) ?? '', /经纬度/);
	assert.match(checkVenue(venue({ loc: 'atlantis' })) ?? '', /未知地点/);
	assert.match(checkPoi(poi({ source: 'blog' })) ?? '', /source/);
	// 简介（v192 起）：可选，≤40 字，不能有尖括号
	assert.equal(checkPoi(poi({ blurb: '弗里曼特尔老城边的海滩。' })), null);
	assert.match(checkPoi(poi({ blurb: '长'.repeat(41) })) ?? '', /blurb/);
	assert.match(checkPoi(poi({ blurb: '<b>x</b>' })) ?? '', /blurb/);
	assert.match(checkPoi(poi({ blurb: ' ' })) ?? '', /blurb/);
	assert.match(checkPoi(poi({ blurb: 1 })) ?? '', /blurb/);
});

test('导入器：仓库里现有的地点和打卡点全部通过校验', () => {
	const venues = (venuesData as { venues: unknown[] }).venues;
	const pois = (poisData as { pois: unknown[] }).pois;
	for (const v of venues) assert.equal(checkVenue(v), null, JSON.stringify(v));
	for (const p of pois) assert.equal(checkPoi(p), null, JSON.stringify(p));
	assert.ok(venues.length >= 647 && pois.length >= 8);
	// 西澳第二批（2026-11-19）：珀斯、弗里曼特尔以外 18 个地点也有了；尖峰石阵、卡瑞吉尼 OSM 上没有这些场所
	assert.ok(venues.length >= 1500, `西澳真实地点只有 ${venues.length} 个`);
	const waLocs = new Set((venues as { loc: string }[]).map((v) => v.loc));
	for (const loc of ['rottnest', 'bunbury', 'margaret-river', 'albany', 'esperance', 'wave-rock', 'kalgoorlie', 'geraldton', 'kalbarri', 'monkey-mia', 'exmouth', 'port-hedland', 'broome', 'kununurra', 'mandurah', 'busselton', 'pemberton', 'coral-bay']) assert.ok(waLocs.has(loc), `${loc} 没有真实地点`);
	assert.deepEqual(dedupeVenues(venues).dropped, [], '仓库里的地点没有重复记录');
	// 南澳（2026-11-19）：同样全部过校验、没有重复、id 和西澳不撞
	const sa = (saVenuesData as { region: string; venues: { id: string }[] });
	assert.equal(sa.region, 'sa');
	for (const v of sa.venues) assert.equal(checkVenue(v), null, JSON.stringify(v));
	assert.ok(sa.venues.length >= 800);
	assert.deepEqual(dedupeVenues(sa.venues).dropped, [], '南澳地点没有重复记录');
	const waIds = new Set((venues as { id: string }[]).map((v) => v.id));
	assert.deepEqual(sa.venues.filter((v) => waIds.has(v.id)), [], '南澳和西澳的 id 不撞');
});

test('导入器：排除名单（抽查确认关门、私人场所）每条有理由和来源，且不在任何区域的数据里', () => {
	const ex = (excludeData as { venues: { id: string; region: string; name: string; reason: string; source: string; checked: string }[] }).venues;
	assert.ok(ex.length >= 2);
	for (const e of ex) {
		assert.match(e.id, /^osm-(node|way|relation)-\d+$/, e.id);
		assert.ok(['wa', 'sa'].includes(e.region), e.id);
		assert.ok(e.name && e.reason.length >= 6 && e.checked, e.id);
		assert.match(e.source, /^https:\/\//, e.id);
	}
	assert.equal(new Set(ex.map((e) => e.id)).size, ex.length, '排除名单不重复');
	const all = [...(venuesData as { venues: { id: string }[] }).venues, ...(saVenuesData as { venues: { id: string }[] }).venues].map((v) => v.id);
	for (const e of ex) assert.ok(!all.includes(e.id), `${e.name}（${e.id}）应该已经从数据里删掉`);
});

test('导入器：同一场所的重复记录只留一条，不同的场所不误并', () => {
	const a = venue({ id: 'osm-node-2', name: 'Prime Radiology', type: 'clinic' });
	const sameSpot = { ...a, id: 'osm-node-1' };
	const outline = { ...a, id: 'osm-way-9', name: ' prime  radiology ', lat: a.lat + 0.00003 }; // 约 3 米，名字只差大小写和空格
	const otherType = { ...a, id: 'osm-node-3', type: 'cafe' };
	const branch = { ...a, id: 'osm-node-4', lat: a.lat + 0.003 }; // 约 330 米外的同名分店
	const otherName = { ...a, id: 'osm-node-5', name: 'Prime Dental' };
	const input = [a, sameSpot, outline, otherType, branch, otherName];
	const { kept, dropped } = dedupeVenues(input);
	assert.deepEqual(kept.map((v: { id: string }) => v.id), ['osm-node-1', 'osm-node-3', 'osm-node-4', 'osm-node-5'], '每组留 id 靠前的');
	assert.deepEqual(dropped.map((d: { venue: { id: string }; keep: string }) => [d.venue.id, d.keep]), [['osm-node-2', 'osm-node-1'], ['osm-way-9', 'osm-node-1']]);
	assert.equal(input.length, 6, '不修改入参');
});

test('导入器：打卡点只读 inbox/wa-*.json，同目录别的原始数据不会被当成打卡点', () => {
	const files = readdirSync(new URL('../../tools/earth/openclaw/inbox/', import.meta.url)).filter((f) => f.endsWith('.json'));
	const picked = files.filter(isPoiBatchFile);
	assert.ok(picked.includes('wa-2026-12-20.json'), '西澳地标批次要被读到');
	for (const f of picked) assert.match(f, /^wa-/);
	// 12-07 的体验原始数据、自然现象、南澳地点、真实地点、小知识都在同一个目录里
	for (const prefix of ['things-to-do-', 'nature-', 'sa-locations-', 'venues-', 'facts-']) {
		const same = files.filter((f) => f.startsWith(prefix));
		assert.ok(same.length > 0, `inbox 里应该有 ${prefix} 文件，测试才有意义`);
		for (const f of same) assert.equal(isPoiBatchFile(f), false, `${f} 不能当打卡点批次`);
	}
	assert.equal(isPoiBatchFile('wa-2026-12-20.json.bak'), false);
	assert.equal(isPoiBatchFile('sa-2026-12-20.json'), false);
});
