// 真实底图（第 31 轮）：能不能用的判断、范围、标记内容与转义、地图生命周期（加载成功、失败退回手绘地图、拆掉）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { t, TABLES, type Locale } from '../../src/game/i18n/index.ts';
import { readFileSync } from 'node:fs';
import { basemapBounds, BASEMAP_STYLE, canUseBasemap, createBasemap, exitPoint, keepLibClass, labelBox, placeLabels, pinLabelWidth, mapLabel, pinClass, pinHtml, pinLabel, routesGeoJson, webglSupported, type MapLib, type Pin, type PinSide } from '../../src/game/ui/basemap.ts';
import { DEFAULT_PREFS, parsePrefs } from '../../src/game/ui/prefs.ts';
import { WA } from '../../src/game/data/wa.ts';
import { AREAS, exitsOf, WORLD_BASE } from '../../src/game/data/areas-base.ts';

const pin = (over: Partial<Pin> = {}): Pin => ({ id: 'perth', name: '珀斯', lon: 115.86, lat: -31.95, here: false, visited: true, selected: false, wx: '☀️', count: 0, ...over });

test('能不能用：设置开、联网、有 WebGL、没失败过，缺一样就用手绘地图', () => {
	const ok = { pref: true, online: true, webgl: true, failed: false };
	assert.equal(canUseBasemap(ok), true);
	for (const k of ['pref', 'online', 'webgl'] as const) assert.equal(canUseBasemap({ ...ok, [k]: false }), false, k);
	assert.equal(canUseBasemap({ ...ok, failed: true }), false);
	// WebGL 检测：没有 createElement（测试环境）、拿不到上下文、抛错都算不支持
	assert.equal(webglSupported(undefined), false);
	assert.equal(webglSupported({}), false);
	assert.equal(webglSupported({ createElement: () => ({ getContext: () => null }) }), false);
	assert.equal(webglSupported({ createElement: () => { throw new Error('x'); } }), false);
	assert.equal(webglSupported({ createElement: () => ({ getContext: (t: string) => (t === 'webgl' ? {} : null) }) }), true);
});

test('设置：真实地图默认开，坏值退回默认，旧设置没有这一项也是开', () => {
	assert.equal(DEFAULT_PREFS.basemap, true);
	assert.equal(parsePrefs(JSON.stringify({ basemap: false })).basemap, false);
	assert.equal(parsePrefs(JSON.stringify({ basemap: 'no' })).basemap, true);
	assert.equal(parsePrefs(JSON.stringify({ sound: true })).basemap, true);
	assert.equal(parsePrefs(JSON.stringify(Object.create({ basemap: false }))).basemap, true);
});

test('范围：框住西澳所有地点，四周留边', () => {
	const [[w, s], [e, n]] = basemapBounds(WA.locations);
	for (const l of WA.locations) assert.ok(l.lon > w && l.lon < e && l.lat > s && l.lat < n, l.id);
	// 只有一个点时也有一点范围，不会缩成一个点
	const [[w1, s1], [e1, n1]] = basemapBounds([{ lon: 115, lat: -32 }]);
	assert.ok(e1 - w1 > 0 && n1 - s1 > 0);
});

test('标记：名字转义、天气不给读屏念、读屏名字带状态和人数', () => {
	const h = pinHtml(pin({ name: '<b>x</b>', count: 2 }));
	assert.ok(!h.includes('<b>x</b>') && h.includes('&lt;b&gt;x&lt;/b&gt;'));
	assert.match(h, /<span aria-hidden="true">☀️<\/span>/);
	assert.match(h, /👥2/);
	assert.equal(pinLabel(pin({ here: true, count: 3 })), '珀斯（你在这里），3 位玩家');
	assert.equal(pinLabel(pin({ visited: false })), '珀斯（没去过）');
	const g = routesGeoJson([{ a: [1, 2], b: [3, 4], live: true }]);
	assert.deepEqual(g.features[0].geometry.coordinates, [[1, 2], [3, 4]]);
	assert.equal(g.features[0].properties.live, true);
});

/** 假的地图库：记下建了几张地图、标记、事件处理，手动触发 load / error */
function fakeLib() {
	const log = { maps: 0, removed: 0, markers: [] as { el: any; ll: [number, number]; removed: boolean }[], data: null as unknown, opts: null as Record<string, unknown> | null, layers: 0, resized: 0 };
	const handlers: Record<string, (e?: unknown) => void> = {};
	class FakeMap {
		touchZoomRotate = { disableRotation() {} };
		constructor(o: Record<string, unknown>) { log.maps++; log.opts = o; }
		on(t: string, f: (e?: unknown) => void) { handlers[t] = f; }
		addSource() {}
		addLayer() { log.layers++; }
		getSource() { return { setData: (d: unknown) => { log.data = d; } }; }
		resize() { log.resized++; }
		remove() { log.removed++; }
	}
	class FakeMarker {
		rec: { el: any; ll: [number, number]; removed: boolean };
		// 和真的地图库一样：建标记时往元素上加自己的样式类（定位靠它）
		constructor(o: { element: unknown }) { const e = o.element as { className: string }; e.className = `${e.className} maplibregl-marker maplibregl-marker-anchor-left`.trim(); this.rec = { el: o.element, ll: [0, 0], removed: false }; log.markers.push(this.rec); }
		setLngLat(ll: [number, number]) { this.rec.ll = ll; return this; }
		addTo() { return this; }
		remove() { this.rec.removed = true; }
	}
	const doc = { createElement: () => { const a: Record<string, string> = {}; return { className: '', innerHTML: '', dataset: {} as Record<string, string>, attrs: a, setAttribute(k: string, v: string) { a[k] = v; } }; } };
	return { lib: { Map: FakeMap, Marker: FakeMarker } as unknown as MapLib, log, handlers, doc };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('地图生命周期：加载好之前不建标记；加载好后标记是带 data-loc 的按钮，再更新只改内容不重建', async () => {
	const { lib, log, handlers, doc } = fakeLib();
	const states: string[] = [];
	const bm = createBasemap({ container: {}, bounds: [[0, 0], [1, 1]], doc, routeColor: '#123456', onState: (s) => states.push(s), load: async () => lib });
	bm.update({ pins: [pin()], routes: [] });
	await tick();
	assert.equal(log.maps, 1);
	assert.equal(log.opts!.style, BASEMAP_STYLE);
	assert.equal(bm.ready, false);
	assert.equal(log.markers.length, 0, '还没加载好');
	handlers.load();
	assert.equal(bm.ready, true);
	assert.deepEqual(states, ['ready']);
	assert.equal(log.markers.length, 1, '加载好后补上之前的更新');
	const el = log.markers[0].el;
	assert.equal(el.dataset.loc, 'perth');
	assert.deepEqual(log.markers[0].ll, [115.86, -31.95]);
	assert.equal(el.attrs['aria-label'], '珀斯');
	bm.update({ pins: [pin({ here: true, name: '珀斯市' })], routes: [{ a: [1, 2], b: [3, 4], live: true }] });
	assert.equal(log.markers.length, 1, '同一个地点不重建标记');
	assert.match(el.className, /here/);
	assert.match(el.innerHTML, /珀斯市/);
	assert.equal((log.data as { features: unknown[] }).features.length, 1, '路线画上了');
	// 内容没变时不重写标记（第 35 轮）：手动改掉的内容保持原样，说明没碰 DOM
	el.innerHTML = '未动';
	bm.update({ pins: [pin({ here: true, name: '珀斯市' })], routes: [] });
	assert.equal(el.innerHTML, '未动', '内容没变不重写');
	bm.update({ pins: [pin({ here: true, name: '珀斯市', count: 4 })], routes: [] });
	assert.match(el.innerHTML, /👥4/, '内容变了才重写');
	// 加载好之后个别图块出错不算失败
	handlers.error();
	assert.equal(bm.failed, false);
	bm.destroy();
	assert.equal(log.removed, 1);
	assert.equal(log.markers[0].removed, true);
});

test('加载失败：地图库下载失败、或加载好之前出错，都通知页面退回手绘地图', async () => {
	const states: string[] = [];
	const a = createBasemap({ container: {}, bounds: [[0, 0], [1, 1]], doc: fakeLib().doc, routeColor: '#000', onState: (s) => states.push(s), load: async () => { throw new Error('offline'); } });
	await tick();
	assert.equal(a.failed, true);
	assert.deepEqual(states, ['failed']);
	const { lib, log, handlers, doc } = fakeLib();
	const b = createBasemap({ container: {}, bounds: [[0, 0], [1, 1]], doc, routeColor: '#000', onState: (s) => states.push(s), load: async () => lib });
	await tick();
	handlers.error();
	handlers.error();
	assert.equal(b.failed, true);
	assert.equal(log.removed, 1, '失败后拆掉地图');
	assert.deepEqual(states, ['failed', 'failed'], '只通知一次');
	// 拆掉之后地图库才下载完：不再建地图
	const c = fakeLib();
	const d = createBasemap({ container: {}, bounds: [[0, 0], [1, 1]], doc: c.doc, routeColor: '#000', onState: (s) => states.push(s), load: async () => c.lib });
	d.destroy();
	await tick();
	assert.equal(c.log.maps, 0);
});

test('页面：地图库不进首屏脚本（只能动态加载），设置页有真实地图开关并写明图块来源', () => {
	const astro = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.doesNotMatch(astro, /from 'maplibre-gl'/, '页面不能静态导入地图库');
	const mod = readFileSync(new URL('../../src/game/ui/basemap.ts', import.meta.url), 'utf8');
	assert.doesNotMatch(mod, /^import .*maplibre-gl/m, 'basemap.ts 也只能动态导入');
	assert.match(astro, /data-pref="basemap"/);
	// 设置页文案第 38 批搬进了字符串表：页面引用那条文案，文案里写明图块来源（每门语言都要写）
	assert.match(astro, /tx\('pref\.basemap\.hint'\)/);
	for (const l of Object.keys(TABLES) as Locale[]) assert.match(t(l, 'pref.basemap.hint'), /OpenFreeMap/, l);
});

// ---------- v42：跨区域出口、读屏说明、深色模式、联网重试 ----------

test('读屏说明：按区域名写，真实地图多「真实」二字，都保留「下面的列表是同样的内容」', () => {
	assert.equal(mapLabel('南澳大利亚', true), '南澳大利亚真实地图：点地点看去那里的走法；下面的列表是同样的内容');
	assert.equal(mapLabel('西澳大利亚', false), '西澳大利亚地图：点地点看去那里的走法；下面的列表是同样的内容');
	const astro = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.match(astro, /\$\('basemap'\)\.setAttribute\('aria-label', mapLabel\(area\.name, true\)\)/, '底图换区域时读屏说明跟着换');
	assert.doesNotMatch(astro, /\$\('basemap'\)[^\n]*西澳/, '不能写死西澳');
});

test('出口位置：目的地在范围里就放在目的地；在范围外就停在范围边上（往里收一点），方向不变', () => {
	const b: [[number, number], [number, number]] = [[0, 0], [10, 10]];
	assert.deepEqual(exitPoint([5, 5], [7, 6], b), [7, 6]);
	// 往东出界：停在 x = 10 - 0.6
	const [x, y] = exitPoint([5, 5], [25, 5], b);
	assert.ok(Math.abs(x - 9.4) < 1e-9 && Math.abs(y - 5) < 1e-9, `${x},${y}`);
	// 往西南出界：先碰到的那条边为准，方向保持在连线上
	const [x2, y2] = exitPoint([5, 5], [-5, 3], b);
	assert.ok(Math.abs(x2 - 0.6) < 1e-9 && Math.abs(y2 - (5 - 4.4 * 0.2)) < 1e-9, `${x2},${y2}`);
	// 往北出界
	const [x3, y3] = exitPoint([5, 5], [5, 30], b);
	assert.ok(Math.abs(x3 - 5) < 1e-9 && Math.abs(y3 - 9.4) < 1e-9);
	// 往南出界
	const [, y4] = exitPoint([5, 5], [5, -30], b);
	assert.ok(Math.abs(y4 - 0.6) < 1e-9);
	// 斜着往东北出界：停在先碰到的东边，纬度按连线算（不是直接把终点夹到边上）
	const [x6, y6] = exitPoint([5, 5], [25, 7], b);
	assert.ok(Math.abs(x6 - 9.4) < 1e-9 && Math.abs(y6 - (5 + 2 * 0.22)) < 1e-9, `${x6},${y6}`);
	const [x7, y7] = exitPoint([5, 5], [6, 25], b);
	assert.ok(Math.abs(x7 - (5 + 0.22)) < 1e-9 && Math.abs(y7 - 9.4) < 1e-9, `${x7},${y7}`);
	// 起点已在收边之外：不往回走（纬度不往反方向偏）
	assert.deepEqual(exitPoint([9.9, 5], [39.9, 8], b), [9.4, 5]);
	// 起点自己在边缘外也不会跑出范围
	const [x5, y5] = exitPoint([9.9, 9.9], [40, 40], b);
	assert.ok(x5 <= 9.4 + 1e-9 && y5 <= 9.4 + 1e-9 && x5 >= 0.6 && y5 >= 0.6);
	// 真实数据：每个区域的每个出口都落在该区域底图范围里
	for (const area of AREAS) {
		const bounds = basemapBounds(area.locations);
		for (const r of exitsOf(area)) {
			const mine = area.locations.find((l) => l.id === r.a || l.id === r.b)!;
			const far = WORLD_BASE.locations.find((l) => l.id === (mine.id === r.a ? r.b : r.a))!;
			const [lon, lat] = exitPoint([mine.lon, mine.lat], [far.lon, far.lat], bounds);
			assert.ok(lon > bounds[0][0] && lon < bounds[1][0] && lat > bounds[0][1] && lat < bounds[1][1], `${area.id}→${far.id}`);
			// 朝目的地方向：离目的地比起点更近
			assert.ok(Math.hypot(far.lon - lon, far.lat - lat) < Math.hypot(far.lon - mine.lon, far.lat - mine.lat), `${area.id}→${far.id} 方向`);
		}
	}
});

test('出口标记：图标 + 目的地（区域），名字转义，读屏念去哪的航线/公路，往东的靠右放', () => {
	const ex = pin({ id: 'adelaide', name: '<i>阿德莱德</i>', exit: { mode: 'air', area: '南澳<大利亚>', end: true } });
	const h = pinHtml(ex);
	assert.ok(!h.includes('<i>') && h.includes('&lt;i&gt;阿德莱德&lt;/i&gt;'));
	assert.ok(h.includes('（南澳&lt;大利亚&gt;）'));
	assert.match(h, /<span aria-hidden="true">✈️ <\/span>/);
	assert.ok(!h.includes('☀️'), '出口不显示天气');
	assert.equal(pinLabel(pin({ name: '阿德莱德', exit: { mode: 'air', area: '南澳大利亚', end: true } })), '去阿德莱德（南澳大利亚）的航线');
	assert.equal(pinLabel(pin({ name: '锡杜纳', exit: { mode: 'road', area: '南澳大利亚', end: true } })), '去锡杜纳（南澳大利亚）的公路');
	assert.match(pinHtml(pin({ exit: { mode: 'road', area: 'x', end: false } })), /🛣️/);
	assert.equal(pinClass(ex), 'pin exit end');
	assert.equal(pinClass({ ...ex, selected: true, exit: { ...ex.exit!, end: false } }), 'pin exit sel');
	// 普通地点照旧
	assert.equal(pinClass(pin({ here: true })), 'pin here');
	assert.equal(pinClass(pin({ visited: false, selected: true })), 'pin new sel');
});

test('出口标记在地图上：带 data-loc（点它出目的地卡片），往东的名字默认往左排', async () => {
	const { lib, log, handlers, doc } = fakeLib();
	const anchors: string[] = [];
	const Marker = (lib as unknown as { Marker: new (o: { element: unknown; anchor?: string }) => unknown }).Marker;
	class SpyMarker extends (Marker as unknown as new (o: { element: unknown; anchor?: string }) => object) {
		constructor(o: { element: unknown; anchor?: string }) { super(o); anchors.push(o.anchor ?? ''); }
	}
	const bm = createBasemap({ container: {}, bounds: [[0, 0], [1, 1]], doc, routeColor: '#000', onState: () => {}, load: async () => ({ ...lib, Marker: SpyMarker } as unknown as MapLib) });
	await tick();
	handlers.load();
	bm.update({ pins: [pin(), pin({ id: 'adelaide', name: '阿德莱德', exit: { mode: 'air', area: '南澳大利亚', end: true } }), pin({ id: 'x', exit: { mode: 'road', area: '西澳', end: false } })], routes: [] });
	assert.deepEqual(anchors, ['center', 'center', 'center'], '标记中心就是地点');
	assert.deepEqual(log.markers.map((m) => /at-(\w+)/.exec(m.el.className)?.[1]), ['right', 'left', 'right'], '量不到屏幕位置时用默认的一边');
	assert.equal(log.markers[1].el.dataset.loc, 'adelaide');
	assert.equal(log.markers[1].el.attrs['aria-label'], '去阿德莱德（南澳大利亚）的航线');
	bm.destroy();
});

test('页面：深色模式下真实地图也压暗；断网失败的底图联网后重试；出口标记接上了', () => {
	const astro = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.match(astro, /@media \(prefers-color-scheme: dark\) \{\s*#basemap \.maplibregl-canvas \{ filter: invert/);
	const online = astro.slice(astro.indexOf("window.addEventListener('online'"));
	assert.match(online.slice(0, 600), /if \(basemapFailed\) \{ basemapFailed = false; if \(state && tab === 'go'\) renderMap\(\); \}/);
	assert.match(astro, /exitPoint\(\[mine\.lon, mine\.lat\], \[far\.lon, far\.lat\], bounds\)/);
	assert.match(astro, /pins: \[\.\.\.area\.locations\.map\([\s\S]{0,400}\.\.\.exitPins\]/);
});

test('页面模板（v42）：真实地图的标记带上跨区域出口，手绘地图读屏说明也用 mapLabel', () => {
	const astro = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.match(astro, /const exitPins: Pin\[\] = exitsOf\(area\)\.map\(/, '每条跨区路线一个出口标记');
	assert.match(astro, /pins: \[\.\.\.area\.locations\.map\([^\n]*\.\.\.exitPins\]/, '出口标记和地点一起交给底图');
	assert.match(astro, /map\.setAttribute\('aria-label', mapLabel\(area\.name, false\)\)/, '手绘地图读屏说明跟区域');
});

// ---- Google 图块接入（本地准备）：有 key 先试 Google，失败依次退回 OpenFreeMap、手绘 ----
import { basemapSources, googleMapsKey, googleTileStyle } from '../../src/game/ui/basemap.ts';
const KEY = 'AIzaSyA0123456789abcdefghijklmnopqrstu';
const okJson = (j: unknown) => ({ ok: true, json: async () => j });

test('Google key：只认像样的 key；没配 key 只有 OpenFreeMap', () => {
	assert.equal(googleMapsKey(undefined), '');
	assert.equal(googleMapsKey(' bad key '), '');
	assert.equal(googleMapsKey(` ${KEY} `), KEY);
	assert.deepEqual(basemapSources({ bounds: [[0, 0], [1, 1]] }).map((s) => s.name), ['openfreemap']);
	assert.deepEqual(basemapSources({ googleKey: KEY, bounds: [[0, 0], [1, 1]], fetch: async () => okJson({}) }).map((s) => s.name), ['google', 'openfreemap']);
});

test('Google 图块样式：先建会话，图块地址带会话和 key，版权按视野取并转义', async () => {
	const calls: string[] = [];
	const style = (await googleTileStyle({
		key: KEY, bounds: [[115, -33], [116, -31]],
		fetch: async (u) => { calls.push(u); return u.includes('createSession') ? okJson({ session: 'S1' }) : okJson({ copyright: 'Map data ©2026 Google <b>' }); },
	})) as { sources: { base: { tiles: string[]; attribution: string } } };
	assert.match(calls[0], /\/v1\/createSession\?key=/);
	assert.match(calls[1], /\/tile\/v1\/viewport\?session=S1&key=.+north=-31&south=-33&east=116&west=115/);
	assert.match(style.sources.base.tiles[0], /^https:\/\/tile\.googleapis\.com\/v1\/2dtiles\/\{z\}\/\{x\}\/\{y\}\?session=S1&key=/);
	assert.match(style.sources.base.attribution, /gmaps-logo">Google<\/span> Map data ©2026 Google &lt;b&gt;/);
	await assert.rejects(googleTileStyle({ key: KEY, bounds: [[0, 0], [1, 1]], fetch: async () => ({ ok: false, json: async () => ({}) }) }));
	await assert.rejects(googleTileStyle({ key: KEY, bounds: [[0, 0], [1, 1]], fetch: async () => okJson({}) }), '没拿到会话也算失败');
});

test('底图来源依次退：Google 建会话失败用 OpenFreeMap；Google 图块加载前出错也换 OpenFreeMap；都不行才退回手绘', async () => {
	const states: string[] = [];
	const used: string[] = [];
	// 1. 建会话失败 → 直接用 OpenFreeMap
	const a = fakeLib();
	const bmA = createBasemap({ container: {}, bounds: [[0, 0], [1, 1]], doc: a.doc, routeColor: '#000', onState: (s) => states.push(s), onSource: (n) => used.push(n), load: async () => a.lib,
		sources: basemapSources({ googleKey: KEY, bounds: [[0, 0], [1, 1]], fetch: async () => ({ ok: false, json: async () => ({}) }) }) });
	await tick(); await tick();
	assert.equal(a.log.maps, 1);
	assert.equal(a.log.opts!.style, BASEMAP_STYLE);
	a.handlers.load();
	assert.deepEqual(used, ['openfreemap']);
	bmA.destroy();
	// 2. Google 样式拿到了，但加载好之前出错 → 拆掉重建成 OpenFreeMap
	const b = fakeLib();
	const bmB = createBasemap({ container: {}, bounds: [[0, 0], [1, 1]], doc: b.doc, routeColor: '#000', onState: (s) => states.push(s), onSource: (n) => used.push(n), load: async () => b.lib,
		sources: basemapSources({ googleKey: KEY, bounds: [[0, 0], [1, 1]], fetch: async (u) => okJson(u.includes('createSession') ? { session: 'S' } : {}) }) });
	await tick(); await tick(); await tick();
	assert.equal(typeof b.log.opts!.style, 'object', '先用 Google 样式');
	b.handlers.error();
	await tick();
	assert.equal(b.log.maps, 2);
	assert.equal(b.log.removed, 1);
	assert.equal(b.log.opts!.style, BASEMAP_STYLE);
	assert.equal(bmB.failed, false);
	b.handlers.load();
	assert.equal(bmB.ready, true);
	assert.deepEqual(used, ['openfreemap', 'openfreemap']);
	// 3. OpenFreeMap 也出错 → 失败，页面退回手绘
	const c = fakeLib();
	const bmC = createBasemap({ container: {}, bounds: [[0, 0], [1, 1]], doc: c.doc, routeColor: '#000', onState: (s) => states.push(s), load: async () => c.lib });
	await tick();
	c.handlers.error();
	await tick();
	assert.equal(bmC.failed, true);
	assert.deepEqual(states, ['ready', 'ready', 'failed']);
});

test('页面：Google key 只从构建变量读，三种语言都有来源说明', () => {
	const astro = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.match(astro, /googleMapsKey\(import\.meta\.env\?\.PUBLIC_GOOGLE_MAPS_KEY\)/);
	assert.doesNotMatch(astro, /AIza[0-9A-Za-z_-]{20,}/, '仓库里不能有写死的 key');
	for (const l of Object.keys(TABLES) as Locale[]) for (const k of ['pref.basemap.google', 'pref.basemap.src.google', 'pref.basemap.src.osm'] as const) assert.ok(t(l, k), `${l} ${k}`);
});

test('审查 12-18：建地图时就抛错（WebGL 建不起来）也换下一种来源，都抛错才退回手绘', async () => {
	const states: string[] = [];
	const used: string[] = [];
	let made = 0;
	const lib = fakeLib();
	const Throwing = class { constructor() { made++; throw new Error('Failed to initialize WebGL'); } };
	const bm = createBasemap({ container: {}, bounds: [[0, 0], [1, 1]], doc: lib.doc, routeColor: '#000', onState: (s) => states.push(s), onSource: (n) => used.push(n), load: async () => ({ ...lib.lib, Map: Throwing } as unknown as MapLib),
		sources: basemapSources({ googleKey: KEY, bounds: [[0, 0], [1, 1]], fetch: async (u) => okJson(u.includes('createSession') ? { session: 'S' } : {}) }) });
	for (let i = 0; i < 6; i++) await tick();
	assert.equal(made, 2, 'Google 和 OpenFreeMap 各试一次');
	assert.equal(bm.failed, true);
	assert.deepEqual(states, ['failed']);
});

test('审查 12-18：Google 来源不收起版权角标，视野变了重新取版权；OpenFreeMap 照旧收起', async () => {
	const removed: string[] = [];
	const inner = { innerHTML: '' };
	const container = { querySelector: (sel: string) => (sel.includes('attrib-inner') ? inner : { classList: { remove: (c: string) => removed.push(c), add() {} } }) };
	const calls: string[] = [];
	const g = fakeLib();
	const handlers = g.handlers;
	const lib = { ...g.lib, Map: class extends (g.lib.Map as unknown as new (o: Record<string, unknown>) => object) { getBounds() { return { getWest: () => 115, getSouth: () => -32, getEast: () => 116, getNorth: () => -31 }; } getZoom() { return 11.4; } } } as unknown as MapLib;
	const bm = createBasemap({ container, bounds: [[0, 0], [1, 1]], doc: g.doc, routeColor: '#000', onState: () => {}, load: async () => lib,
		sources: basemapSources({ googleKey: KEY, bounds: [[0, 0], [1, 1]], fetch: async (u) => { calls.push(u); return okJson(u.includes('createSession') ? { session: 'S9' } : { copyright: 'Map data ©2026 Google, Landgate <x>' }); } }) });
	for (let i = 0; i < 4; i++) await tick();
	handlers.load();
	assert.deepEqual(removed, [], 'Google 不收起');
	handlers.moveend();
	await new Promise((r) => setTimeout(r, 450));
	await tick();
	assert.match(calls.at(-1)!, /viewport\?session=S9&key=.+zoom=11&north=-31&south=-32&east=116&west=115/);
	assert.match(inner.innerHTML, /gmaps-logo">Google<\/span> Map data ©2026 Google, Landgate &lt;x&gt;/);
	bm.destroy();
	// OpenFreeMap：收起
	const o = fakeLib();
	const bm2 = createBasemap({ container, bounds: [[0, 0], [1, 1]], doc: o.doc, routeColor: '#000', onState: () => {}, load: async () => o.lib });
	await tick();
	o.handlers.load();
	assert.deepEqual(removed, ['maplibregl-compact-show']);
	bm2.destroy();
});

test('标记换样式时留住地图库的定位类：第一次画、换状态、出口标记都不丢（v197）', async () => {
	const { lib, log, handlers, doc } = fakeLib();
	const bm = createBasemap({ container: {}, bounds: [[0, 0], [1, 1]], doc, routeColor: '#000', onState: () => {}, load: async () => lib });
	const out = pin({ id: 'adelaide', name: '阿德莱德', exit: { area: '南澳大利亚', mode: 'air', end: true } } as Partial<Pin>);
	bm.update({ pins: [pin({ visited: false }), pin({ id: 'broome', name: '布鲁姆' }), out], routes: [] });
	await tick();
	handlers.load();
	const has = (i: number) => (log.markers[i].el.className as string).split(' ');
	assert.equal(log.markers.length, 3);
	for (const i of [0, 1, 2]) assert.ok(has(i).includes('maplibregl-marker') && has(i).includes('maplibregl-marker-anchor-left') && has(i).includes('pin'), String(i));
	assert.ok(has(0).includes('new'));
	bm.update({ pins: [pin({ here: true }), pin({ id: 'broome', name: '布鲁姆', selected: true }), out], routes: [] });
	assert.deepEqual(has(0), ['maplibregl-marker', 'maplibregl-marker-anchor-left', 'pin', 'here', 'at-right'], '旧的状态类（new）要去掉，地图库的类只留一份');
	assert.ok(has(1).includes('maplibregl-marker') && has(1).includes('sel'));
	assert.equal(keepLibClass('', 'pin'), 'pin');
	// 前提：地图库确实把定位写在这个类上，页面样式也没有另外改标记的定位
	const css = readFileSync(new URL('../../node_modules/maplibre-gl/dist/maplibre-gl.css', import.meta.url), 'utf8');
	assert.match(css, /\.maplibregl-marker\{[^}]*position:absolute/);
	const astro = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	const rules = [...astro.matchAll(/#basemap \.pin(?![-\w])[^\s{]*\s*\{([^}]*)\}/g)];
	assert.ok(rules.length >= 3);
	for (const r of rules) assert.doesNotMatch(r[1], /position\s*:/, r[0]);
});

/** 按墨卡托把区域铺进手机上的地图框（356×304，四周留 16），和 MapLibre fitBounds 同样的算法 */
function screenOf(area: (typeof AREAS)[number], size = { w: 356, h: 304 }) {
	const bounds = basemapBounds(area.locations);
	const my = (lat: number) => (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180) / Math.PI;
	const [[w, s], [e, n]] = bounds;
	const k = Math.min((size.w - 32) / (e - w), (size.h - 32) / (my(n) - my(s)));
	const at = (p: { lon: number; lat: number }) => ({ x: size.w / 2 + (p.lon - (w + e) / 2) * k, y: size.h / 2 - (my(p.lat) - (my(s) + my(n)) / 2) * k });
	return { at, bounds, size };
}
type R4 = [number, number, number, number];
const boxOf = (p: Pin, side: PinSide, c: { x: number; y: number }): R4 => labelBox(side as Exclude<PinSide, 'none'>, c.x, c.y, pinLabelWidth(p));
const cross = (a: R4, b: R4) => a[0] < b[2] - 0.01 && b[0] < a[2] - 0.01 && a[1] < b[3] - 0.01 && b[1] < a[3] - 0.01;

test('地名避让（v197）：西澳、南澳站在任何一个地方，名字都不互相压、不出地图，别人的圆点最多蹭掉四分之一', () => {
	for (const area of AREAS) {
		const { at, bounds, size } = screenOf(area);
		for (const me of area.locations) {
			const exits: Pin[] = exitsOf(area).map((r) => {
				const all = AREAS.flatMap((a) => a.locations);
				const mine = area.locations.find((l) => l.id === r.a || l.id === r.b)!;
				const far = all.find((l) => l.id === (mine.id === r.a ? r.b : r.a))!;
				const [lon, lat] = exitPoint([mine.lon, mine.lat], [far.lon, far.lat], bounds);
				return pin({ id: far.id, name: far.name, lon, lat, wx: '', exit: { mode: r.mode, area: AREAS.find((a) => a.locations.includes(far))!.name, end: far.lon > mine.lon } });
			});
			const pins = [...area.locations.map((l) => pin({ id: l.id, name: l.name, lon: l.lon, lat: l.lat, here: l.id === me.id })), ...exits];
			const sides = placeLabels(pins, at, size);
			assert.equal(sides.size, pins.length);
			assert.notEqual(sides.get(me.id), 'none', `${me.id}：你在这里一定有名字`);
			for (const x of exits) assert.notEqual(sides.get(x.id), 'none', `${x.id}：出口一定有名字`);
			const shown = pins.filter((p) => sides.get(p.id) !== 'none').map((p) => ({ p, b: boxOf(p, sides.get(p.id)!, at(p)) }));
			for (const [i, a] of shown.entries()) {
				assert.ok(a.b[0] >= 0 && a.b[1] >= 0 && a.b[2] <= size.w && a.b[3] <= size.h, `${me.id}：${a.p.id} 出边`);
				for (const c of shown.slice(i + 1)) assert.ok(!cross(a.b, c.b), `${me.id}：${a.p.id} 压 ${c.p.id}`);
				for (const o of pins) if (o !== a.p) { const q = at(o); const c = Math.max(0, Math.min(a.b[2], q.x + 5) - Math.max(a.b[0], q.x - 5)) * Math.max(0, Math.min(a.b[3], q.y + 5) - Math.max(a.b[1], q.y - 5)); assert.ok(c <= 25, `${me.id}：${a.p.id} 盖住 ${o.id} 的圆点 ${c}`); }
			}
			assert.ok(shown.length >= pins.length * 0.5, `${me.id}：至少一半有名字，实际 ${shown.length}/${pins.length}`);
		}
	}
});

test('地名避让：放不下的先不写，放大后再排一次就有；选中的一定有名字', async () => {
	const a = pin(), near = [1, 2, 3, 4, 5].map((i) => pin({ id: 'n' + i, name: '邻居' + i }));
	const at = () => ({ x: 150, y: 150 });
	const s = placeLabels([a, ...near], at, { w: 300, h: 300 });
	assert.ok([...s.values()].includes('none'));
	assert.notEqual(placeLabels([a, ...near.slice(0, 4), { ...near[4], selected: true }], at, { w: 300, h: 300 }).get('n5'), 'none');
	// 接到地图上：moveend 之后按新的屏幕位置重排
	const { lib, log, handlers, doc } = fakeLib();
	let zoom = 1;
	(lib.Map as unknown as { prototype: Record<string, unknown> }).prototype.project = ([lon]: [number, number]) => ({ x: 20 + lon * zoom, y: 100 });
	const bm = createBasemap({ container: { clientWidth: 2000, clientHeight: 200 }, bounds: [[0, 0], [1, 1]], doc, routeColor: '#000', onState: () => {}, load: async () => lib });
	bm.update({ pins: near.map((p, i) => ({ ...p, lon: i })), routes: [] });
	await tick();
	handlers.load();
	const none = () => log.markers.filter((m) => /at-none/.test(m.el.className)).length;
	assert.ok(none() > 0);
	zoom = 200;
	handlers.moveend();
	assert.equal(none(), 0, '放大后名字都出来');
	bm.destroy();
	handlers.moveend();
});

test('地名避让：页面样式里每一边的偏移和 labelBox 对得上（按钮 24px，中心是地点）', () => {
	const astro = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.match(astro, /#basemap \.pin \{[^}]*width: 24px; height: 24px;/);
	assert.match(astro, /#basemap \.pin-label \{[^}]*left: 22px;[^}]*height: 22px;/);
	for (const side of ['left', 'top', 'bottom', 'tr', 'tl', 'br', 'bl', 'none']) assert.ok(astro.includes(`#basemap .pin.at-${side}`), side);
	// 12（按钮中心）+ 10（间隔）= 22；斜角从按钮边缘（12px）开始
	assert.deepEqual(labelBox('right', 12, 12, 50), [22, 1, 72, 23]);
	assert.deepEqual(labelBox('bl', 12, 12, 50), [-26, 22, 24, 44]);
	assert.deepEqual(labelBox('tr', 12, 12, 50), [0, -20, 50, 2]);
});
