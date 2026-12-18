// 住处、车、房产之间的衔接（v139）：把「要付多少、付完剩多少、下一步去哪」算成短句，
// 给车行、修车厂、租房、房产卡片和今天页的「下一步」用。只读派生，不改规则、不进存档；结算仍由服务器做。
import { weeklyCosts } from '../core/attributes.ts';
import { breakdownChance, CASH_CUSHION, furnitureAt, garageAt, getLocation, getProperty, getVehicle, matches, resaleValue } from '../core/engine.ts';
import { haversineKm } from '../core/geo.ts';
import { isOpen } from '../core/time.ts';
import { weatherOn } from '../core/weather.ts';
import { DEPRECIATION, GARAGE, SERVICE_KM } from '../data/vehicles.ts';
import type { PlayerState, Region } from '../core/types.ts';

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

/** 车行一行的账：车价 + 印花税 − 旧车折抵 = 要付；付完剩多少，剩得少时提醒（只提示，不拦） */
export function dealerBill(s: PlayerState, o: { vehicle: { price: number }; duty: number; net: number }): { text: string; tight: boolean } {
	const trade = o.vehicle.price + o.duty - o.net;
	const parts = [`车价 ${usd(o.vehicle.price)}`, o.duty ? `+ 印花税 ${usd(o.duty)}` : '', trade > 0 ? `− 旧车折抵 ${usd(trade)}` : ''].filter(Boolean);
	const pay = o.net >= 0 ? `要付 ${usd(o.net)}` : `倒找你 ${usd(-o.net)}`;
	const left = s.cash - Math.max(0, o.net);
	if (left < 0) return { text: `${parts.join(' ')}，${pay}`, tight: false };
	const need = CASH_CUSHION + weeklyCosts(s).total;
	const tight = left < need;
	return { text: `${parts.join(' ')}，${pay}；付完剩 ${usd(left)}${tight ? `，不到一周开销加应急钱 ${usd(need)}` : ''}`, tight };
}

/** 你的车值多少、为什么：里程折旧说明 */
export function carValueNote(s: PlayerState): string {
	const v = getVehicle(s.vehicle);
	if (!v) return '';
	const now = resaleValue(v.id, s.car.km), fresh = resaleValue(v.id, 0);
	const km = Math.max(0, Math.round(s.car.km));
	const per10k = Math.round(v.price * DEPRECIATION.perKm * 10000);
	return `你的${v.name}开了 ${km.toLocaleString('en-US')} 公里，现在能折抵 ${usd(now)}${now < fresh ? `（没开过时 ${usd(fresh)}）` : ''}；每多开 1 万公里少 ${usd(per10k)}，最低 ${usd(v.price * DEPRECIATION.floor)}。`;
}

/** 车况一句话：还能开多少公里才要保养，或者已经超了、每趟抛锚几率多少 */
export function serviceNote(s: PlayerState): string {
	if (!getVehicle(s.vehicle)) return '';
	const chance = breakdownChance(s);
	if (chance > 0) return `离上次保养 ${Math.round(s.car.since).toLocaleString('en-US')} 公里，超过 ${SERVICE_KM.toLocaleString('en-US')} 了：每趟自驾抵达有 ${Math.round(chance * 100)}% 几率抛锚，越拖越高。`;
	const left = SERVICE_KM - s.car.since;
	return `离上次保养 ${Math.round(s.car.since).toLocaleString('en-US')} 公里，再开 ${Math.round(left).toLocaleString('en-US')} 公里该保养。`;
}

/** 离这里最近的修车厂（这里就有时返回这里）；没有车返回 null */
export function nearestGarage(s: PlayerState, region: Region): { id: string; name: string; km: number } | null {
	if (!getVehicle(s.vehicle)) return null;
	const here = getLocation(region, s.loc);
	if (!here) return null;
	const best = region.locations
		.filter((l) => matches(GARAGE.where, l))
		.map((l) => ({ id: l.id, name: l.name, km: Math.round(haversineKm(here.lat, here.lon, l.lat, l.lon)) }))
		.sort((a, b) => a.km - b.km)[0];
	return best ?? null;
}

/** 从这里出发的路况：今天的天气让陆路慢多少 / 土路渡轮停不停，明天会不会封路。没有影响返回空串 */
export function roadNote(locId: string, day: number): string {
	const w = weatherOn(locId, day);
	const out: string[] = [];
	if (w.road) {
		const pct = (m: number) => `${Math.round((m - 1) * 100)}%`;
		const bits = [w.road.mult > 1 ? `公路多花 ${pct(w.road.mult)} 时间` : '', w.road.trackClosed ? '土路封闭' : w.road.trackMult > 1 ? `土路多花 ${pct(w.road.trackMult)}` : '', w.closesSea ? '渡轮停航' : ''].filter(Boolean);
		out.push(`今天这里${w.name}：${bits.join('，')}；航班照常。`);
	}
	const t = weatherOn(locId, day + 1);
	if (t.road?.trackClosed && !w.road?.trackClosed) out.push(`明天这里${t.name}，土路会封${t.closesSea ? '、渡轮停航' : ''}，要走趁今天。`);
	return out.join('');
}

export interface Nudge {
	title: string;
	text: string;
	btn: string;
	attr: string;
}

/** 今天页「下一步」里和车、房有关的建议。safety：只给要紧的（车该保养了且这里能修）；否则也给收尾的事（空着的新房、空荡荡的住处） */
export function homeCarNudge(s: PlayerState, region: Region, safety: boolean): Nudge | null {
	const chance = breakdownChance(s);
	if (chance > 0) {
		const g = garageAt(s, region);
		if (g && !g.blocked) return { title: '车该保养了', text: `每趟自驾有 ${Math.round(chance * 100)}% 几率抛锚，这里就有修车厂`, btn: `保养 · $${g.price} · 2 小时`, attr: 'data-veh="service"' };
		if (!safety) {
			const near = nearestGarage(s, region);
			if (near && near.id !== s.loc) return { title: '车该保养了', text: `每趟自驾有 ${Math.round(chance * 100)}% 几率抛锚；最近的修车厂在${near.name}（约 ${near.km} 公里），营业时间 ${GARAGE.hours[0]}–${GARAGE.hours[1]} 点`, btn: `看看去${near.name}`, attr: `data-loc="${near.id}"` };
			if (near && g && g.blocked && !isOpen(GARAGE.hours, s.clock)) return { title: '车该保养了', text: `每趟自驾有 ${Math.round(chance * 100)}% 几率抛锚；这里的修车厂 ${GARAGE.hours[0]} 点开门`, btn: '看看车和房产', attr: 'data-drawer="garage"' };
		}
	}
	if (safety) return null;
	// 买了房还没住也没出租：每周照付物业费和房贷，却什么都没换来
	const idle = s.properties.find((p) => !p.rented && s.home?.owned !== p.id);
	if (idle) {
		const def = getProperty(idle.id);
		if (def) return { title: `${def.name}空着`, text: '每周照付物业费和房贷：搬进去不用交房租，或者挂牌出租收租金', btn: '去资产页处理', attr: 'data-tab="me" data-metab-go="assets"' };
	}
	// 一件家具都没有（不在住处时 furnitureAt 为空，不催）、钱够买最便宜的一件还剩一周开销：提醒添一件
	if (s.home && !Object.keys(s.home.furniture).length) {
		const cheapest = furnitureAt(s).filter((o) => !o.blocked).sort((a, b) => a.net - b.net)[0];
		if (cheapest && s.cash - cheapest.net >= CASH_CUSHION + weeklyCosts(s).total) {
			return { title: '住处还空着', text: `添一件家具住着更舒服，最便宜的${cheapest.item.name}只要 $${cheapest.net}`, btn: '看看家具', attr: 'data-drawer="home"' };
		}
	}
	return null;
}
