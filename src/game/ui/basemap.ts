// 真实底图（第 31 轮）：出行页用 MapLibre 画 OpenStreetMap 真实地图，地点、路线叠在上面。
// 图块来自 OpenFreeMap（OSM 数据，免费、不要 key）。地图库只在第一次要画真实地图时才下载，不拖慢首屏。
// 离线、浏览器不支持 WebGL、设置里关掉、或底图加载失败时，页面继续用原来的手绘 SVG 地图。

export const BASEMAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

// ---- Google 地图图块（本地准备，未上线）----
// 构建时配了 PUBLIC_GOOGLE_MAPS_KEY（浏览器 key，须在 Google Cloud 里限制 HTTP 来源、只开 Map Tiles API）才会用 Google 2D 图块；
// 没配 key、建会话失败、或图块加载出错，依次退回 OpenFreeMap，再退回手绘 SVG。地点标记和路线照旧由 MapLibre 叠在上面。
// 接口：https://developers.google.com/maps/documentation/tile/2d-tiles-overview（createSession → 2dtiles/{z}/{x}/{y} → viewport 取版权）

export const GOOGLE_TILES_ORIGIN = 'https://tile.googleapis.com';

/** 可用的浏览器 key：去掉空白；明显不像 key 的（太短、带奇怪字符）当没配 */
export const googleMapsKey = (raw: unknown): string => {
	const k = typeof raw === 'string' ? raw.trim() : '';
	return /^[A-Za-z0-9_-]{30,60}$/.test(k) ? k : '';
};

/** 一种底图来源：name 给设置页和日志看，style 返回 MapLibre 样式（URL 或样式对象），出错就换下一种 */
export interface BasemapSource {
	name: 'google' | 'openfreemap';
	style: () => Promise<string | Record<string, unknown>>;
	/** 按视野取版权文字（Google 要求随视野更新）；没有就用样式里写死的 */
	credit?: (bounds: Bounds, zoom: number) => Promise<string>;
}

type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** 只有栅格图块的 MapLibre 样式（不需要字体和雪碧图） */
export const rasterStyle = (tiles: string, attribution: string, tileSize = 256) => ({
	version: 8,
	sources: { base: { type: 'raster', tiles: [tiles], tileSize, attribution, maxzoom: 22 } },
	layers: [{ id: 'base', type: 'raster', source: 'base' }],
});

/** 建一个 Google 2D 图块会话，并按当前区域取版权文字；任何一步失败都抛出，由调用方换下一种来源 */
/** 按视野取 Google 版权文字；取不到返回空串 */
export async function googleCredit(fetch: FetchLike, sq: string, bounds: Bounds, zoom: number): Promise<string> {
	const [[w, south], [e, north]] = bounds;
	const z = Math.max(0, Math.min(22, Math.round(zoom)));
	const v = await fetch(`${GOOGLE_TILES_ORIGIN}/tile/v1/viewport?${sq}&zoom=${z}&north=${north}&south=${south}&east=${e}&west=${w}`);
	const c = v.ok ? ((await v.json()) as { copyright?: unknown }).copyright : '';
	return typeof c === 'string' ? c.trim().slice(0, 200) : '';
}

export async function googleTileStyle(o: { key: string; bounds: Bounds; fetch: FetchLike; language?: string; region?: string; onSession?: (sq: string) => void }) {
	const q = `key=${encodeURIComponent(o.key)}`;
	const r = await o.fetch(`${GOOGLE_TILES_ORIGIN}/v1/createSession?${q}`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ mapType: 'roadmap', language: o.language ?? 'zh-CN', region: o.region ?? 'AU', scale: 'scaleFactor2x', highDpi: true }),
	});
	if (!r.ok) throw new Error('google session');
	const j = (await r.json()) as { session?: unknown; tileWidth?: unknown };
	const session = typeof j.session === 'string' ? j.session : '';
	if (!session) throw new Error('google session');
	const sq = `session=${encodeURIComponent(session)}&${q}`;
	// 版权文字按视野取，取不到就用最基本的一句（Google 要求一定要显示）
	const copyright = (await googleCredit(o.fetch, sq, o.bounds, 7).catch(() => '')) || 'Map data \u00a9Google';
	o.onSession?.(sq);
	// 高清图块 512 像素，按 256 的格子摆（和 Google 文档里 scaleFactor2x 的用法一致）
	return rasterStyle(`${GOOGLE_TILES_ORIGIN}/v1/2dtiles/{z}/{x}/{y}?${sq}`, `<span class="gmaps-logo">Google</span> ${esc(copyright)}`, 256);
}

/** 按配置排出底图来源：有 Google key 先试 Google，OpenFreeMap 永远垫底 */
export function basemapSources(o: { googleKey?: string; bounds: Bounds; fetch?: FetchLike; language?: string }): BasemapSource[] {
	const osm: BasemapSource = { name: 'openfreemap', style: async () => BASEMAP_STYLE };
	const key = googleMapsKey(o.googleKey);
	const f = o.fetch;
	if (!key || !f) return [osm];
	let sq = '';
	return [{
		name: 'google',
		style: () => googleTileStyle({ key, bounds: o.bounds, fetch: f, language: o.language, onSession: (v) => { sq = v; } }),
		credit: (bounds, zoom) => (sq ? googleCredit(f, sq, bounds, zoom) : Promise.resolve('')),
	}, osm];
}

/** 地图上的一个地点 */
export interface Pin {
	id: string;
	name: string;
	lon: number;
	lat: number;
	here: boolean; // 玩家现在在这里
	visited: boolean;
	selected: boolean;
	wx: string; // 天气图标
	count: number; // 在这里的其他玩家
	/** 跨区域出口（v42）：不是本区域的地点，而是通往另一个区域某地的入口，画在地图边上 */
	exit?: { mode: string; area: string; end: boolean };
	/** 钉住的目标在这里做（v121）；出口上表示目标在出口通往的那个区域 */
	goal?: boolean;
}

/** 两个地点之间的一条路线；live 表示从玩家现在的地点出发 */
export interface RouteLine { a: [number, number]; b: [number, number]; live: boolean }

export interface BasemapView { pins: Pin[]; routes: RouteLine[] }

type Bounds = [[number, number], [number, number]];

/** 要不要用真实底图：设置开着、联网、浏览器支持 WebGL，且这次没有加载失败过 */
export const canUseBasemap = (o: { pref: boolean; online: boolean; webgl: boolean; failed: boolean }) => o.pref && o.online && o.webgl && !o.failed;

/** 浏览器能不能画 WebGL 地图（测试环境、很旧的浏览器、关了硬件加速时不能） */
export function webglSupported(doc: { createElement?: (t: string) => unknown } | undefined): boolean {
	try {
		const c = doc?.createElement?.('canvas') as { getContext?: (t: string) => unknown } | undefined;
		return !!(c?.getContext?.('webgl2') || c?.getContext?.('webgl'));
	} catch {
		return false;
	}
}

/** 把所有地点框进来的经纬度范围，四周各留一点边 */
export function basemapBounds(pts: { lon: number; lat: number }[], pad = 0.08): Bounds {
	const lons = pts.map((p) => p.lon);
	const lats = pts.map((p) => p.lat);
	const [w, e, s, n] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
	const dx = Math.max((e - w) * pad, 0.05);
	const dy = Math.max((n - s) * pad, 0.05);
	return [[w - dx, s - dy], [e + dx, n + dy]];
}

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** 地点标记的样式类 */
export const pinClass = (p: Pin) =>
	p.exit
		? `pin exit${p.exit.end ? ' end' : ''}${p.selected ? ' sel' : ''}${p.goal ? ' goal' : ''}`
		: `pin${p.here ? ' here' : p.visited ? '' : ' new'}${p.selected ? ' sel' : ''}${p.goal ? ' goal' : ''}`;

/** 路标：只画给眼睛看，读屏靠 pinLabel 里的那句 */
const FLAG = (p: Pin) => (p.goal ? '<span class="pin-flag" aria-hidden="true">🚩</span>' : '');

const EXIT_ICON = (mode: string) => (mode === 'air' ? '✈️' : '🛣️');

/** 地点标记按钮的内容：圆点 + 名字 + 天气（读屏跳过）+ 在线人数；出口是 图标 + 目的地（区域） */
export const pinHtml = (p: Pin) =>
	p.exit
		? `<span class="pin-dot" aria-hidden="true"></span><span class="pin-label">${FLAG(p)}<span aria-hidden="true">${EXIT_ICON(p.exit.mode)} </span>${esc(p.name)}（${esc(p.exit.area)}）</span>`
		: `<span class="pin-dot" aria-hidden="true"></span><span class="pin-label">${FLAG(p)}${esc(p.name)}<span aria-hidden="true">${esc(p.wx)}</span>${p.count ? ` <span class="cnt">👥${p.count}</span>` : ''}</span>`;

/** 读屏念的名字：地点名，加上「你在这里」「没去过」和在线人数；出口念成「去哪（哪个区域）的航线/公路」 */
export const pinLabel = (p: Pin) =>
	p.exit
		? `去${p.name}（${p.exit.area}）的${p.exit.mode === 'air' ? '航线' : '公路'}${p.goal ? '，钉住的目标在那边' : ''}`
		: `${p.name}${p.here ? '（你在这里）' : p.visited ? '' : '（没去过）'}${p.count ? `，${p.count} 位玩家` : ''}${p.goal ? '，钉住的目标在这里做' : ''}`;

/** 地图的读屏说明（SVG 示意图和真实底图共用）：按区域名写，并保留「下面的列表是同样的内容」 */
export const mapLabel = (areaName: string, real: boolean) => `${areaName}${real ? '真实' : ''}地图：点地点看去那里的走法；下面的列表是同样的内容`;

/**
 * 跨区域出口标记放在哪（v42）：从本区域的地点 a 朝另一区域的地点 b 走，走到底图范围（往里收 inset）的边上为止；
 * b 本来就在范围里就放在 b。这样出口标记总在屏幕上，点它和手绘地图的出口一样出目的地卡片。
 */
export function exitPoint(a: [number, number], b: [number, number], bounds: Bounds, inset = 0.06): [number, number] {
	const [[w, s], [e, n]] = bounds;
	const lo = [w + (e - w) * inset, s + (n - s) * inset];
	const hi = [e - (e - w) * inset, n - (n - s) * inset];
	let t = 1;
	for (const k of [0, 1]) {
		const d = b[k] - a[k];
		if (d > 0 && b[k] > hi[k]) t = Math.min(t, (hi[k] - a[k]) / d);
		if (d < 0 && b[k] < lo[k]) t = Math.min(t, (lo[k] - a[k]) / d);
	}
	t = Math.max(0, t);
	const clamp = (v: number, k: number) => Math.min(hi[k], Math.max(lo[k], v));
	return [clamp(a[0] + (b[0] - a[0]) * t, 0), clamp(a[1] + (b[1] - a[1]) * t, 1)];
}

/** 路线的 GeoJSON */
export const routesGeoJson = (rs: RouteLine[]) => ({
	type: 'FeatureCollection' as const,
	features: rs.map((r) => ({ type: 'Feature' as const, properties: { live: r.live }, geometry: { type: 'LineString' as const, coordinates: [r.a, r.b] } })),
});

/** 地图库里用到的那部分接口（测试里换成假的） */
export interface MapLib {
	Map: new (o: Record<string, unknown>) => MapLike;
	Marker: new (o: { element: unknown; anchor?: string }) => MarkerLike;
}
export interface MapLike {
	on(t: string, f: (e?: unknown) => void): unknown;
	addSource(id: string, s: unknown): unknown;
	addLayer(l: unknown): unknown;
	getSource(id: string): { setData(d: unknown): unknown } | undefined;
	getBounds?(): { getWest(): number; getSouth(): number; getEast(): number; getNorth(): number };
	getZoom?(): number;
	resize(): unknown;
	remove(): unknown;
	touchZoomRotate?: { disableRotation(): unknown };
}
export interface MarkerLike { setLngLat(ll: [number, number]): MarkerLike; addTo(m: MapLike): MarkerLike; remove(): unknown }
interface PinEl { className: string; innerHTML: string; dataset: Record<string, string>; setAttribute(k: string, v: string): void }
export interface DocLike { createElement(t: string): unknown }

/** 能往 <head> 里加标签的文档（测试里用假的） */
export interface HeadDoc { head: { appendChild(n: unknown): unknown }; createElement(t: string): unknown }
interface LinkLike { rel: string; href: string; crossOrigin: string | null; onload: (() => void) | null; onerror: (() => void) | null }
const added = new WeakMap<HeadDoc, Set<string>>();

/**
 * 往 <head> 加一个 <link>，同一个文档里同一个 rel+href 只加一次（第 41 批，性能）。
 * stylesheet 等它加载完再返回；加载失败或 3 秒还没好也照常返回：没有样式只是地图控件难看，不该让底图整体失败。
 */
export function addHeadLink(doc: HeadDoc, rel: string, href: string, opts: { crossOrigin?: boolean; timeoutMs?: number } = {}): Promise<void> {
	const seen = added.get(doc) ?? new Set<string>();
	added.set(doc, seen);
	const key = rel + ' ' + href;
	if (seen.has(key)) return Promise.resolve();
	seen.add(key);
	const l = doc.createElement('link') as LinkLike;
	l.rel = rel;
	l.href = href;
	if (opts.crossOrigin) l.crossOrigin = 'anonymous';
	const done = rel !== 'stylesheet' ? Promise.resolve() : new Promise<void>((ok) => {
		l.onload = l.onerror = () => ok();
		setTimeout(ok, opts.timeoutMs ?? 3000);
	});
	doc.head.appendChild(l);
	return done;
}

/** 图块服务的源站：开始下载地图库时就先连上（DNS + TLS），地图库下完马上能拉样式和图块 */
export const BASEMAP_ORIGIN = new URL(BASEMAP_STYLE).origin;

/**
 * 真正的地图库：动态加载（单独打包，打开出行页时才下载），后台线程用构建出来的文件。
 * 样式表按 URL 引用、用的时候才插进 <head>（第 41 批）：直接 import CSS 会被 Astro 提到页面 <head> 里，
 * 每次打开页面都要先下载 70KB 地图样式才开始渲染，哪怕玩家根本没开真实地图。
 */
export async function loadMapLibre(): Promise<MapLib> {
	void addHeadLink(document, 'preconnect', BASEMAP_ORIGIN, { crossOrigin: true });
	const [ml, worker, css] = await Promise.all([
		import('maplibre-gl'),
		import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'),
		import('maplibre-gl/dist/maplibre-gl.css?url'),
	]);
	ml.setWorkerUrl(worker.default);
	await addHeadLink(document, 'stylesheet', css.default);
	return ml as unknown as MapLib;
}

/** 手势提示改成中文（单指拖动页面、双指移动地图） */
const LOCALE = {
	'CooperativeGesturesHandler.WindowsHelpText': '按住 Ctrl 再滚动来缩放地图',
	'CooperativeGesturesHandler.MacHelpText': '按住 ⌘ 再滚动来缩放地图',
	'CooperativeGesturesHandler.MobileHelpText': '用两根手指移动地图',
	'AttributionControl.ToggleAttribution': '地图来源',
	'NavigationControl.ZoomIn': '放大',
	'NavigationControl.ZoomOut': '缩小',
};

/** 把 MapLibre 的版权角标收起（只改类名，内容和链接都还在） */
export function collapseAttribution(container: unknown) {
	const el = (container as { querySelector?: (s: string) => { classList?: { remove(c: string): void; add(c: string): void } } | null })?.querySelector?.('.maplibregl-ctrl-attrib.maplibregl-compact');
	el?.classList?.remove('maplibregl-compact-show');
}

export interface Basemap {
	readonly ready: boolean;
	readonly failed: boolean;
	update(v: BasemapView): void;
	resize(): void;
	destroy(): void;
}

/**
 * 在 container 里建一张真实地图。加载成功调 onState('ready')；还没加载好就出错（断网、图块服务挂了、
 * 地图库下载失败）调 onState('failed')，页面就退回手绘地图。地点标记是带 data-loc 的按钮，点击走页面原来的处理。
 */
export function createBasemap(o: {
	container: unknown;
	bounds: Bounds;
	doc: DocLike;
	routeColor: string;
	onState: (s: 'ready' | 'failed') => void;
	load?: () => Promise<MapLib>;
	/** 底图来源，按顺序试（默认只有 OpenFreeMap）；加载好之前出错就换下一个，都不行才算失败 */
	sources?: BasemapSource[];
	/** 实际用上的来源（设置页显示） */
	onSource?: (name: BasemapSource['name']) => void;
}): Basemap {
	const sources = o.sources?.length ? o.sources : [{ name: 'openfreemap', style: async () => BASEMAP_STYLE } as BasemapSource];
	let map: MapLike | null = null;
	let lib: MapLib | null = null;
	let ready = false;
	let failed = false;
	let gone = false;
	let last: BasemapView | null = null;
	const pins = new Map<string, { m: MarkerLike; el: PinEl; key: string }>();
	const drop = () => {
		for (const p of pins.values()) p.m.remove();
		pins.clear();
		try { map?.remove(); } catch {}
		map = null;
	};
	const fail = () => {
		if (failed || gone) return;
		failed = true;
		drop();
		o.onState('failed');
	};
	const apply = (v: BasemapView) => {
		if (!map || !lib || !ready) return;
		for (const p of v.pins) {
			let hit = pins.get(p.id);
			if (!hit) {
				const el = o.doc.createElement('button') as PinEl;
				el.dataset.loc = p.id;
				hit = { el, m: new lib.Marker({ element: el, anchor: p.exit?.end ? 'right' : 'left' }).setLngLat([p.lon, p.lat]).addTo(map), key: '' };
				pins.set(p.id, hit);
			}
			// 内容没变就不碰 DOM：在线人数一变就会整体更新，几十个标记每次都重写会卡（第 35 轮）
			const cls = pinClass(p), html = pinHtml(p), label = pinLabel(p);
			const key = `${cls}|${html}|${label}`;
			if (hit.key === key) continue;
			hit.key = key;
			hit.el.className = cls;
			hit.el.innerHTML = html;
			hit.el.setAttribute('aria-label', label);
		}
		map.getSource('game-routes')?.setData(routesGeoJson(v.routes));
	};
	let tries = 0;
	const next = () => {
		if (gone || failed) return;
		if (tries >= sources.length || !lib) return fail();
		const src = sources[tries++];
		// 样式拿不到、或建地图时就抛错（WebGL 建不起来、样式对象不合法）都换下一种来源
		src.style().then((style) => start(style, src), () => next()).catch(() => {
			try { map?.remove(); } catch {}
			map = null;
			next();
		});
	};
	const start = (style: string | Record<string, unknown>, src: BasemapSource) => {
			const name = src.name;
			if (gone || failed || !lib) return;
			const ml = lib;
			map = new ml.Map({
				container: o.container,
				style,
				bounds: o.bounds,
				fitBoundsOptions: { padding: 16 },
				attributionControl: { compact: true },
				cooperativeGestures: true,
				dragRotate: false,
				pitchWithRotate: false,
				locale: LOCALE,
			});
			map.touchZoomRotate?.disableRotation();
			const mine = map;
			map.on('error', () => {
				if (ready || map !== mine) return;
				// 这种来源加载不出来：拆掉，换下一种（Google → OpenFreeMap → 手绘）
				try { mine.remove(); } catch {}
				map = null;
				next();
			});
			map.on('load', () => {
				if (!map || gone) return;
				map.addSource('game-routes', { type: 'geojson', data: routesGeoJson([]) });
				map.addLayer({
					id: 'game-routes', type: 'line', source: 'game-routes',
					paint: { 'line-color': o.routeColor, 'line-width': ['case', ['get', 'live'], 2, 1], 'line-opacity': ['case', ['get', 'live'], 0.85, 0.3], 'line-dasharray': [3, 2] },
				});
				ready = true;
				// OpenFreeMap：版权角标收起成一个「i」（MapLibre 窄屏下默认展开，会盖住地图下沿三分之一），点它照样能展开。
				// Google：条款要求标志和当前视野的版权一直看得见，不收起；视野变了重新取版权（审查 12-18）
				if (name === 'openfreemap') collapseAttribution(o.container);
				if (src.credit && map.getBounds && map.getZoom) {
					const m2 = map;
					const refresh = () => {
						const bb = m2.getBounds?.();
						if (!bb) return;
						void src.credit!([[bb.getWest(), bb.getSouth()], [bb.getEast(), bb.getNorth()]], Math.round(m2.getZoom?.() ?? 7)).then((txt) => {
							if (map !== m2 || gone) return;
							const el = (o.container as { querySelector?: (s: string) => { innerHTML: string } | null })?.querySelector?.('.maplibregl-ctrl-attrib-inner');
							if (el && txt) el.innerHTML = `<span class="gmaps-logo">Google</span> ${esc(txt)}`;
						}, () => {});
					};
					let timer: ReturnType<typeof setTimeout> | undefined;
					m2.on('moveend', () => { clearTimeout(timer); timer = setTimeout(refresh, 400); });
				}
				if (last) apply(last);
				o.onSource?.(name);
				o.onState('ready');
			});
	};
	(o.load ?? loadMapLibre)()
		.then((ml) => {
			if (gone || failed) return;
			lib = ml;
			next();
		})
		.catch(fail);
	return {
		get ready() { return ready; },
		get failed() { return failed; },
		update(v) { last = v; apply(v); },
		resize() { try { map?.resize(); } catch {} },
		destroy() { gone = true; drop(); },
	};
}
