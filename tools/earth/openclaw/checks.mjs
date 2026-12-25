// 导入器的校验规则：纯函数。导入这个文件不会执行导入流程、不写任何文件；
// 它依赖 wa.ts，所以会读取现有的 *.pois.json / *.venues.json（这些文件损坏时这里也会加载失败）。
// 地点和「运行时归到最近的地点」都按整个世界（所有区域）算，和服务器一致。
// import-venues.mjs / import-pois.mjs 和测试共用。
import { haversineKm, locateInRegion, POI_RADIUS_KM } from '../../../src/game/core/geo.ts';
import { AREAS } from '../../../src/game/data/areas-base.ts';
import { WORLD } from '../../../src/game/data/wa.ts';
import { VENUE_TYPES } from '../../../src/game/data/venues.ts';

const LOCS = new Map(WORLD.locations.map((l) => [l.id, l]));
const VENUE_TYPE_IDS = new Set(VENUE_TYPES.map((t) => t.id));
const VENUE_FIELDS = ['id', 'loc', 'name', 'lat', 'lon', 'type', 'source', 'tier'];
const POI_CATEGORIES = new Set(['park', 'beach', 'landmark', 'heritage', 'market', 'museum', 'lookout', 'food', 'pub', 'wildlife', 'trail']);
const POI_SOURCES = new Set(['osm', 'wikidata', 'seed']);
const POI_FIELDS = ['id', 'loc', 'name', 'lat', 'lon', 'category', 'source', 'license', 'blurb'];
/** id 和许可必须跟来源对得上：玩家的打卡记录永久按 id 存，上线后改不了；页面按来源署名 */
const POI_ORIGIN = {
	seed: { id: /^seed-[a-z0-9-]{1,40}$/, idHint: 'seed-<英文名>' }, // 人工录入，没有外部许可
	osm: { id: /^osm-(node|way|relation)-\d{1,15}$/, idHint: 'osm-<node|way|relation>-<数字>', license: 'ODbL' },
	wikidata: { id: /^wd-q\d{1,12}$/, idHint: 'wd-q<数字>', license: 'CC0' },
};
const REGION_IDS = new Set(AREAS.map((a) => a.id));

/** 真实地点（venue）：返回错误信息；合法返回 null */
export function checkVenue(v) {
	if (!v || typeof v !== 'object') return '不是对象';
	const extra = Object.keys(v).filter((k) => !VENUE_FIELDS.includes(k));
	if (extra.length) return `多余字段: ${extra.join(',')}`;
	if (typeof v.id !== 'string' || !/^osm-(node|way|relation)-\d{1,15}$/.test(v.id)) return 'id 必须是 osm-<node|way|relation>-<数字>';
	if (typeof v.name !== 'string' || !v.name.trim() || v.name.length > 60 || /[<>]/.test(v.name)) return 'name 不合法';
	if (!VENUE_TYPE_IDS.has(v.type)) return `type 不合法: ${v.type}`;
	if (v.source !== 'osm') return 'source 只能是 osm';
	if (v.tier !== undefined && (!Number.isInteger(v.tier) || v.tier < 1 || v.tier > 4)) return 'tier 只能是 1–4 的整数';
	if (!Number.isFinite(v.lat) || !Number.isFinite(v.lon)) return '坐标不是数字';
	if (v.lat < -90 || v.lat > 90 || v.lon < -180 || v.lon > 180) return '坐标超出经纬度范围';
	const loc = LOCS.get(v.loc);
	if (!loc) return `未知地点: ${v.loc}`;
	const km = haversineKm(v.lat, v.lon, loc.lat, loc.lon);
	if (km > loc.radiusKm) return `距 ${loc.id} ${km.toFixed(1)}km，超出半径 ${loc.radiusKm}km`;
	// 半径会重叠：游戏运行时把人归到最近的地点，标成别的地点的话这条数据永远用不上
	const near = locateInRegion(WORLD, v.lat, v.lon);
	if (near?.id !== loc.id) return `坐标离 ${near?.id} 更近，运行时会归到那里，不能标成 ${loc.id}`;
	return null;
}

/**
 * inbox 里的打卡点批次是哪个区域的：只认 TASK.md 约定的 <区域>-<日期>.json，区域要注册过；别的文件返回 null。
 * 同目录的 venues-*、facts-*、nature-*、things-to-do-*、sa-locations-* 是别的导入脚本、数据来源注释和测试在读的原始数据，不能当打卡点读进来。
 */
export function poiBatchRegion(name) {
	const region = /^([a-z]+)-\d{4}-\d{2}-\d{2}\.json$/.exec(name)?.[1];
	return region !== undefined && REGION_IDS.has(region) ? region : null;
}
export const isPoiBatchFile = (name) => poiBatchRegion(name) !== null;
/** 里面是打卡点、名字却不合约定的文件：导入时要报错。悄悄跳过的话照样打印「校验通过」，以为导进去了 */
export const isStrayPoiBatch = (name, doc) => !isPoiBatchFile(name) && Array.isArray(doc?.pois);

/** 打卡认 400 米以内：以打卡点为圆心走一圈（36 个方向），有几个方向的人会被算到别的地点、或哪个地点都不算 */
function ringMisses(p) {
	const d = POI_RADIUS_KM / 111.195;
	let n = 0;
	for (let i = 0; i < 36; i++) {
		const a = (i * Math.PI) / 18;
		if (locateInRegion(WORLD, p.lat + d * Math.cos(a), p.lon + (d * Math.sin(a)) / Math.cos((p.lat * Math.PI) / 180))?.id !== p.loc) n++;
	}
	return n;
}

/** 落在整分上（1′ 约 1.8 公里；容差放到四位小数的四舍五入） */
const wholeMinute = (deg) => Math.abs(deg * 60 - Math.round(deg * 60)) < 0.0031;

/** 打卡点（POI）：返回错误信息；合法返回 null */
export function checkPoi(p) {
	if (!p || typeof p !== 'object') return '不是对象';
	const extra = Object.keys(p).filter((k) => !POI_FIELDS.includes(k));
	if (extra.length) return `多余字段: ${extra.join(',')}`;
	if (typeof p.id !== 'string' || !/^[a-z0-9][a-z0-9-]{2,63}$/.test(p.id)) return 'id 不合法';
	if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 60 || /[<>]/.test(p.name)) return 'name 不合法';
	if (!POI_CATEGORIES.has(p.category)) return `category 不合法: ${p.category}`;
	if (!POI_SOURCES.has(p.source)) return `source 不合法: ${p.source}`;
	const origin = POI_ORIGIN[p.source];
	if (!origin.id.test(p.id)) return `source 是 ${p.source} 时 id 必须是 ${origin.idHint}`;
	if (origin.license && p.license !== origin.license) return `source 是 ${p.source} 时 license 必须是 ${origin.license}`;
	if (p.blurb !== undefined && (typeof p.blurb !== 'string' || !p.blurb.trim() || [...p.blurb].length > 40 || /[<>]/.test(p.blurb))) return 'blurb 不合法（≤40 字，不含尖括号）';
	if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return '坐标不是数字';
	if (p.lat < -90 || p.lat > 90 || p.lon < -180 || p.lon > 180) return '坐标超出经纬度范围';
	const loc = LOCS.get(p.loc);
	if (!loc) return `未知地点: ${p.loc}`;
	const km = haversineKm(p.lat, p.lon, loc.lat, loc.lon);
	if (km > loc.radiusKm) return `距 ${loc.id} ${km.toFixed(1)}km，超出打卡半径 ${loc.radiusKm}km`;
	// 半径会重叠：游戏运行时把人归到最近的地点，标成别的地点的话这个打卡点永远领不到
	const near = locateInRegion(WORLD, p.lat, p.lon);
	if (near?.id !== loc.id) return `坐标离 ${near?.id} 更近，运行时会归到那里，不能标成 ${loc.id}`;
	// 两个都落在整分上几乎不会是碰巧：是从只精确到分的旧资料抄来的，离真正的地方可以差一公里以上
	if (wholeMinute(p.lat) && wholeMinute(p.lon)) return '坐标只精确到整分，到现场打不上：换成观景台、入口或停车场的坐标';
	const miss = ringMisses(p);
	if (miss) return `四周 400 米有 ${miss}/36 个方向不归 ${loc.id}，人站在那边打不上：把点往里挪，或把 ${loc.id} 的半径放大一点`;
	return null;
}

/** 同一个场所在 OSM 里常有两条记录（一个点加一个轮廓，或重复录入）：同类型、同名、相距不超过这么多米就算同一个 */
export const DUP_VENUE_M = 30;

/**
 * 去掉重复的真实地点。只按 OSM id 去重不够：同一场所的 node 和 way 是两个 id。
 * 每组重复里保留 id 排序靠前的那条。返回留下的记录和被去掉的记录（附保留的是哪条、相距多少米）。不修改入参。
 */
export function dedupeVenues(venues) {
	const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
	const sorted = [...venues].sort((a, b) => a.id.localeCompare(b.id));
	const kept = [];
	const dropped = [];
	for (const v of sorted) {
		const twin = kept.find((k) => k.type === v.type && norm(k.name) === norm(v.name) && haversineKm(k.lat, k.lon, v.lat, v.lon) * 1000 <= DUP_VENUE_M);
		if (twin) dropped.push({ venue: v, keep: twin.id, meters: Math.round(haversineKm(twin.lat, twin.lon, v.lat, v.lon) * 1000) });
		else kept.push(v);
	}
	return { kept, dropped };
}
