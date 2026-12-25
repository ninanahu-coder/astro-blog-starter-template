// 数据导入器的校验规则（tools/earth/openclaw/checks.mjs）。只导入校验函数，不会触发导入流程、不写任何文件。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { locateInRegion } from '../../src/game/core/geo.ts';
import { WA } from '../../src/game/data/wa.ts';
import venuesData from '../../src/game/data/wa.venues.json' with { type: 'json' };
import saVenuesData from '../../src/game/data/sa.venues.json' with { type: 'json' };
import poisData from '../../src/game/data/wa.pois.json' with { type: 'json' };
import saPoisData from '../../src/game/data/sa.pois.json' with { type: 'json' };
import { readdirSync, readFileSync } from 'node:fs';
import { areaOf } from '../../src/game/data/areas-base.ts';
import { HELD_MAX } from '../../src/game/core/held.ts';
import { checkPoi, checkVenue, dedupeVenues, isPoiBatchFile, isStrayPoiBatch, poiBatchRegion } from '../../tools/earth/openclaw/checks.mjs';
import excludeData from '../../tools/earth/openclaw/venue-exclude.json' with { type: 'json' };

const fre = WA.locations.find((l) => l.id === 'fremantle')!;
const venue = (over = {}) => ({ id: 'osm-node-1', loc: 'fremantle', name: '测试咖啡馆', lat: fre.lat, lon: fre.lon, type: 'cafe', source: 'osm', ...over });
const poi = (over = {}) => ({ id: 'seed-test', loc: 'fremantle', name: '测试打卡点', lat: fre.lat, lon: fre.lon, category: 'landmark', source: 'seed', ...over });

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

test('导入器：打卡点的 id、来源、许可要对得上（打卡记录永久按 id 存，写错了以后改不了）', () => {
	const osm = { id: 'osm-node-123', source: 'osm', license: 'ODbL' };
	const wd = { id: 'wd-q123', source: 'wikidata', license: 'CC0' };
	for (const ok of [osm, { ...osm, id: 'osm-way-1' }, { ...osm, id: 'osm-relation-9' }, wd]) assert.equal(checkPoi(poi(ok)), null, JSON.stringify(ok));
	for (const id of ['osm-n123', 'osm-w123', 'osm-node-', 'osm-node-12a', 'wd-q123', 'xosm-node-123', 'osm-node-123-x']) assert.match(checkPoi(poi({ ...osm, id })) ?? '', /id/, id);
	for (const id of ['wd-123', 'q123', 'osm-node-123', 'wd-q12x', 'wd-q123-b']) assert.match(checkPoi(poi({ ...wd, id })) ?? '', /id/, id);
	for (const license of ['CC0', 'odbl', '', undefined]) assert.match(checkPoi(poi({ ...osm, license })) ?? '', /license/, String(license));
	for (const license of ['ODbL', 'CC BY-SA', undefined]) assert.match(checkPoi(poi({ ...wd, license })) ?? '', /license/, String(license));
	// 别的来源标成 seed 就不用写许可、页面也不署名，所以种子的 id 也要对得上
	for (const id of ['osm-node-123', 'wd-q123', 'test-poi', 'seed-', 'xseed-a']) assert.match(checkPoi(poi({ id })) ?? '', /id/, id);
});

test('导入器：打卡点周围 400 米要整圈归本镇，贴着判定圈边的不收', () => {
	const south = (km: number) => checkPoi(poi({ lat: fre.lat - km / 111.195 }));
	assert.equal(south(fre.radiusKm - 0.45), null);
	assert.match(south(fre.radiusKm - 0.2) ?? '', /400 米/, '坐标在圈里，往外走两百米就不归这个镇了');
	assert.match(south(fre.radiusKm + 0.1) ?? '', /超出打卡半径|更近/);
});

test('导入器：经纬度都落在整分上的坐标不收（只精确到一两公里，人到了现场打不上）', () => {
	const nancy = { id: 'wd-q21887013', source: 'wikidata', license: 'CC0', loc: 'kalbarri', category: 'beach' };
	assert.match(checkPoi(poi({ ...nancy, lat: -27.8, lon: 114.116667 })) ?? '', /整分/); // 南纬 27°48′、东经 114°07′
	assert.match(checkPoi(poi({ ...nancy, lat: -27.8, lon: 114.1167 })) ?? '', /整分/, '四舍五入到四位小数也认得出');
	assert.equal(checkPoi(poi({ ...nancy, lat: -27.8, lon: 114.1182 })), null, '只有一个落在整分上是碰巧');
	assert.equal(checkPoi(poi({ ...nancy, lat: -27.802, lon: 114.118 })), null);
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
	// 南澳打卡点（v199）
	const saPois = saPoisData as { region: string; attribution: string; pois: { id: string; loc: string; blurb?: string }[] };
	assert.equal(saPois.region, 'sa');
	assert.match(saPois.attribution, /OpenStreetMap/);
	assert.equal(saPois.pois.length, 60);
	for (const p of saPois.pois) {
		assert.equal(checkPoi(p), null, JSON.stringify(p));
		assert.equal(areaOf(p.loc)?.id, 'sa', `${p.id} 不在南澳`);
		assert.ok(p.blurb, `${p.id} 没有简介：页面只会显示一个类别`);
	}
});

test('导入器：仓库里的打卡点就是 inbox 批次的内容，没有手改过（要改先改批次再重跑导入）', () => {
	const inbox = new URL('../../tools/earth/openclaw/inbox/', import.meta.url);
	const want = new Map<string, unknown>();
	const twice: string[] = [];
	for (const f of readdirSync(inbox).filter(isPoiBatchFile).sort()) for (const p of JSON.parse(readFileSync(new URL(f, inbox), 'utf8')).pois) {
		if (want.has(p.id)) twice.push(`${f} ${p.id}`);
		want.set(p.id, p);
	}
	assert.deepEqual(twice, [], '一个点只写在一个批次里：不然改了旧批次那条，导入后不起作用');
	const have = [...(poisData as { pois: { id: string; source: string }[] }).pois, ...(saPoisData as { pois: { id: string; source: string }[] }).pois];
	assert.ok(want.size >= 180);
	for (const p of have) if (p.source !== 'seed') assert.deepEqual(p, want.get(p.id), p.id);
	assert.deepEqual([...want.keys()].filter((id) => !have.some((p) => p.id === id)), [], '批次里的都导进来了');
});

test('导入器：装着打卡点的文件名字都要合约定（不合的会被跳过）；一批不超过存档的寄存上限', () => {
	const inbox = new URL('../../tools/earth/openclaw/inbox/', import.meta.url);
	for (const f of readdirSync(inbox).filter((f) => f.endsWith('.json'))) {
		const doc = JSON.parse(readFileSync(new URL(f, inbox), 'utf8'));
		assert.equal(isStrayPoiBatch(f, doc), false, `${f} 里是打卡点，名字不合约定`);
		// 线上切回旧代码时，它不认识的打卡点寄存在存档的 held 里，每个清单最多 HELD_MAX 个，超出的记录会丢（core/held.ts）
		if (isPoiBatchFile(f)) assert.ok(doc.pois.length <= HELD_MAX, `${f} 有 ${doc.pois.length} 个，超过寄存上限 ${HELD_MAX}`);
	}
	assert.equal(isStrayPoiBatch('sa-2026-12-25b.json', { pois: [] }), true);
	assert.equal(isStrayPoiBatch('sa-2026-12-25.json', { pois: [] }), false);
	for (const doc of [null, 5, [], {}, { pois: 'x' }, { venues: [] }]) assert.equal(isStrayPoiBatch('venues-x.json', doc), false, JSON.stringify(doc));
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

test('导入器：打卡点只读 inbox/<区域>-<日期>.json，同目录别的原始数据不会被当成打卡点', () => {
	const files = readdirSync(new URL('../../tools/earth/openclaw/inbox/', import.meta.url)).filter((f) => f.endsWith('.json'));
	const picked = files.filter(isPoiBatchFile);
	assert.ok(picked.includes('wa-2026-12-20.json'), '西澳地标批次要被读到');
	assert.ok(picked.includes('sa-2026-12-25.json'), '南澳批次要被读到');
	for (const f of picked) assert.match(f, /^(wa|sa)-\d{4}-\d{2}-\d{2}\.json$/);
	// 12-07 的体验原始数据、自然现象、南澳地点、真实地点、小知识都在同一个目录里
	for (const prefix of ['things-to-do-', 'nature-', 'sa-locations-', 'venues-', 'facts-']) {
		const same = files.filter((f) => f.startsWith(prefix));
		assert.ok(same.length > 0, `inbox 里应该有 ${prefix} 文件，测试才有意义`);
		for (const f of same) assert.equal(isPoiBatchFile(f), false, `${f} 不能当打卡点批次`);
	}
	assert.equal(poiBatchRegion('wa-2026-12-20.json'), 'wa');
	assert.equal(poiBatchRegion('sa-2026-12-20.json'), 'sa');
	// 没注册的区域、原型上的名字、日期写错、备份文件都不认
	for (const f of ['wa-2026-12-20.json.bak', 'xwa-2026-12-20.json', 'vic-2026-12-20.json', 'constructor-2026-12-20.json', 'wa-latest.json', 'sa-locations-2026-12-20.json', 'WA-2026-12-20.json']) {
		assert.equal(poiBatchRegion(f), null, f);
		assert.equal(isPoiBatchFile(f), false, f);
	}
});
