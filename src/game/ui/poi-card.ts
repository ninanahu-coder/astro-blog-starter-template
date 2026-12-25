// 「打卡点」卡片（v199 从页面拆出来）和 OpenStreetMap 署名。只拼 HTML，不改状态；名字和简介都经过页面传进来的 esc()。
import type { Poi } from '../core/types.ts';
import { fireAgency } from './alerts.ts';

type Esc = (v: unknown) => string;

/** 没有简介的点（最早人工录入的几个）显示类别。键和导入器的类别一致（poi.schema.json） */
export const POI_CATEGORY_NAME: Record<string, string> = {
	park: '公园', beach: '海滩', landmark: '地标', heritage: '古迹', market: '市集', museum: '博物馆',
	lookout: '观景点', food: '美食', pub: '酒馆', wildlife: '看动物', trail: '步道',
};

/** OpenStreetMap 的数据按 ODbL 许可要求署名，并链到它的版权页；打卡点和附近的真实地点共用。版权符号写成 &copy;：直接写会被当成缺图的 emoji（ux-p2.test.ts） */
export const osmCreditHtml = '<p class="muted" style="margin-top:8px">地点数据 &copy; <a class="muted" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap 贡献者</a>（ODbL）</p>';

/** 一个地点的打卡点卡片；没有打卡点返回空串。每张都提醒先看公告（不按类别挑：峡谷、灯塔在数据里是「地标」）；areaId 决定火情看哪个州的机构 */
export function poiCardHtml(pois: Poi[], checkins: readonly string[], areaId: string, esc: Esc): string {
	if (!pois.length) return '';
	const done = (p: Poi) => checkins.includes(p.id);
	const agency = fireAgency(areaId);
	return `<div class="card"><h3>打卡点</h3><p>人到现场、打开定位即可打卡（${pois.filter(done).length}/${pois.length}）</p>
		<div class="list" style="margin-top:8px">${pois.map((p) => `<div class="row"><span class="ico">${done(p) ? '✅' : '📌'}</span><span class="body">${esc(p.name)}<small>${esc(p.blurb ?? POI_CATEGORY_NAME[p.category] ?? '')}</small></span></div>`).join('')}</div>
		<p class="muted" style="margin-top:8px">去公园、海边和野外前先看天气和当天公告，山火危险高的日子公园可能关闭。真实火情看 <a class="muted" href="${agency.url}" target="_blank" rel="noopener">${esc(agency.name)}</a>。</p>${pois.some((p) => p.source === 'osm') ? osmCreditHtml : ''}</div>`;
}
