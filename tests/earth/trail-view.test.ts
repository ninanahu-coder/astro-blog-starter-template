// 定位与路线的界面文字（v128）：方向、步行时间、导航链接只带站点坐标、定位失败说清楚怎么办、「接着做」的有效期。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bearingLabel, locErrKind, locErrView, mapsUrl, resumeLive, RESUME_TTL_MS, walkLabel, WALK_M_PER_MIN } from '../../src/game/ui/trail-view.ts';
import { TRAILS } from '../../src/game/data/trails.ts';

const P = { lat: -31.95, lon: 115.86 };
const d = 0.01; // 约 1 公里

test('方向：八方位，南半球也按真北算', () => {
	assert.equal(bearingLabel(P, { lat: P.lat + d, lon: P.lon }), '北');
	assert.equal(bearingLabel(P, { lat: P.lat - d, lon: P.lon }), '南');
	assert.equal(bearingLabel(P, { lat: P.lat, lon: P.lon + d }), '东');
	assert.equal(bearingLabel(P, { lat: P.lat, lon: P.lon - d }), '西');
	assert.equal(bearingLabel(P, { lat: P.lat + d, lon: P.lon + d }), '东北');
	assert.equal(bearingLabel(P, { lat: P.lat - d, lon: P.lon - d }), '西南');
	assert.equal(bearingLabel(P, { lat: P.lat - d, lon: P.lon + d }), '东南');
	assert.equal(bearingLabel(P, { lat: P.lat + d, lon: P.lon - d }), '西北');
	// 真实路线：伊丽莎白码头 → 城市图书馆 在东北边
	const city = TRAILS.find((t) => t.id === 'perth-city-walk')!;
	assert.equal(bearingLabel(city.stops[0], city.stops[1]), '东北');
});

test('步行距离和时间：1 公里内按 10 米，以上按 0.1 公里；至少 1 分钟', () => {
	assert.equal(walkLabel(0), '约 10 米 · 步行约 1 分钟');
	assert.equal(walkLabel(347), `约 350 米 · 步行约 ${Math.round(347 / WALK_M_PER_MIN)} 分钟`);
	assert.equal(walkLabel(1260), '约 1.3 公里 · 步行约 17 分钟');
	assert.equal(walkLabel(-5), '约 10 米 · 步行约 1 分钟');
});

test('导航链接：步行路线、只带站点坐标（不带玩家位置），坐标取 5 位小数', () => {
	const u = new URL(mapsUrl({ lat: -31.9580001, lon: 115.857312345 }));
	assert.equal(u.origin + u.pathname, 'https://www.google.com/maps/dir/');
	assert.equal(u.searchParams.get('destination'), '-31.958,115.85731');
	assert.equal(u.searchParams.get('travelmode'), 'walking');
	assert.equal(u.searchParams.get('origin'), null, '不放出发点');
	assert.deepEqual([...u.searchParams.keys()].sort(), ['api', 'destination', 'travelmode']);
});

test('定位失败：按错误码分原因，每种都说怎么办；权限被拒要说明不影响主线；设备不支持不给重试', () => {
	assert.equal(locErrKind(1), 'denied');
	assert.equal(locErrKind(2), 'unavailable');
	assert.equal(locErrKind(3), 'timeout');
	assert.equal(locErrKind(99), 'unavailable');
	const denied = locErrView('denied');
	assert.match(denied.text, /设置/);
	assert.match(denied.text, /不影响主线/);
	assert.equal(denied.retry, true);
	assert.equal(locErrView('unsupported').retry, false);
	const bad = locErrView('inaccurate', 212.4, 150);
	assert.match(bad.text, /约 212 米.*150 米以内/);
	const titles = new Set((['denied', 'unavailable', 'timeout', 'unsupported', 'inaccurate'] as const).map((k) => locErrView(k).title));
	assert.equal(titles.size, 5, '每种原因的标题都不一样');
});

test('「接着做」：15 分钟内有效，时间在未来或没有都不算', () => {
	const now = 1_800_000_000_000;
	const r = { kind: 'trail' as const, id: 'perth-city-walk', at: now };
	assert.equal(resumeLive(r, now), true);
	assert.equal(resumeLive(r, now + RESUME_TTL_MS), true);
	assert.equal(resumeLive(r, now + RESUME_TTL_MS + 1), false);
	assert.equal(resumeLive({ ...r, at: now + 1000 }, now), false);
	assert.equal(resumeLive(null, now), false);
});

// 页面接线（静态检查）：处理完事件回到发起的页面；定位中禁用按钮；路线卡的数据插值经过 esc()
test('页面：事件处理完按 eventReturn 回页面；定位走同一个 locate()；导航链接经过 esc()', () => {
	const page = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.match(page, /tab = back \?\? 'place';/);
	assert.doesNotMatch(page, /\n\t+tab = 'place';\n\t+render\(\);\n\t+\}\n\t+\}\);\n\t+\}\n\t+else if \('resultClose'/, '事件处理完不再一律跳回今天页');
	assert.equal((page.match(/navigator\.geolocation\.getCurrentPosition/g) ?? []).length, 1, '只有 locate() 一处取定位');
	assert.match(page, /href="\$\{esc\(mapsUrl\(next\)\)\}"/);
	assert.match(page, /rel="noopener noreferrer"/);
	assert.match(page, /if \(locating\) return Promise\.resolve\(null\);/);
});
