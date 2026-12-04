// 定位和主要路线的界面文字（v124）：纯函数，页面和测试共用，不碰 DOM。
// 目标是让「定位 → 抵达城市 → 到站 / 店里做事 → 处理事件 → 接着走」这一串衔接得上：
// 失败时说清楚为什么、下一步做什么；下一站给方向、步行时间和导航入口。
import type { TrailStop } from '../data/trails.ts';

type Pt = { lat: number; lon: number };

const DIRS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'] as const;

/** 从 from 看 to 在哪个方向（八方位） */
export function bearingLabel(from: Pt, to: Pt): string {
	const r = Math.PI / 180;
	const y = Math.sin((to.lon - from.lon) * r) * Math.cos(to.lat * r);
	const x = Math.cos(from.lat * r) * Math.sin(to.lat * r) - Math.sin(from.lat * r) * Math.cos(to.lat * r) * Math.cos((to.lon - from.lon) * r);
	const deg = ((Math.atan2(y, x) / r) + 360) % 360;
	return DIRS[Math.round(deg / 45) % 8];
}

/** 步行速度（米/分钟），约 4.5 km/h */
export const WALK_M_PER_MIN = 75;

/** 「约 350 米 · 步行约 5 分钟」：1 公里内按 10 米取整，以上按 0.1 公里 */
export function walkLabel(m: number): string {
	const d = Math.max(0, m);
	const dist = d < 1000 ? `约 ${Math.max(10, Math.round(d / 10) * 10)} 米` : `约 ${(Math.round(d / 100) / 10).toFixed(1)} 公里`;
	return `${dist} · 步行约 ${Math.max(1, Math.round(d / WALK_M_PER_MIN))} 分钟`;
}

/**
 * 去下一站的导航链接（地图 App 打开步行路线）。只放站点自己的公开坐标，不放玩家的位置：
 * 出发点由地图 App 自己定位。
 */
export function mapsUrl(stop: Pick<TrailStop, 'lat' | 'lon'>): string {
	const c = (v: number) => (Math.round(v * 1e5) / 1e5).toString();
	return `https://www.google.com/maps/dir/?api=1&destination=${c(stop.lat)},${c(stop.lon)}&travelmode=walking`;
}

export type LocErr = 'denied' | 'unavailable' | 'timeout' | 'unsupported' | 'inaccurate';

/** 浏览器定位错误码（GeolocationPositionError.code）→ 原因 */
export function locErrKind(code: number): LocErr {
	return code === 1 ? 'denied' : code === 3 ? 'timeout' : 'unavailable';
}

/** 定位失败时给玩家看的话：为什么、怎么办，并说明不开定位也能玩 */
export function locErrView(kind: LocErr, acc?: number, maxAcc?: number): { title: string; text: string; retry: boolean } {
	switch (kind) {
		case 'denied':
			return { title: '定位权限没打开', text: '在手机的「设置 → 隐私 → 定位服务」里允许浏览器（或这个 App）使用位置，回来再点一次。不开定位也不影响主线和其他玩法。', retry: true };
		case 'timeout':
			return { title: '定位超时了', text: '可能在室内或信号弱。走到窗边或室外，等几秒再试。', retry: true };
		case 'unsupported':
			return { title: '这台设备不能定位', text: '换一台带 GPS 的手机打开就能用「附近」和主要路线；其他玩法照常。', retry: false };
		case 'inaccurate':
			return { title: '定位不够准', text: `现在误差约 ${Math.round(acc ?? 0)} 米${maxAcc ? `，要在 ${maxAcc} 米以内` : ''}。到开阔处、打开手机的「精确位置」，等几秒再试。`, retry: true };
		default:
			return { title: '暂时拿不到位置', text: '手机没给出位置，可能 GPS 刚打开。等几秒，或到室外再试。', retry: true };
	}
}

/** 被事件打断、处理完要接着做的那件事 */
export type Resume = { kind: 'trail'; id: string; at: number } | { kind: 'venue'; venue: string; op: string; at: number };

/** 接着做的提示多久之内有效（现实毫秒）：太久以前点的事，人多半已经不在那里了 */
export const RESUME_TTL_MS = 15 * 60_000;

export const resumeLive = (r: Resume | null, now: number): r is Resume => !!r && now - r.at >= 0 && now - r.at <= RESUME_TTL_MS;
