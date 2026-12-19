// 出行页的旅行卡片（体验优化）：跨州旅行和回国探亲改成「先选目的地 → 选天数 → 看账单 → 一个出发按钮」，
// 不在机场时给一行「去哪个机场出发」；自驾游建议能直接出发去第一站。只拼 HTML，不改规则、不进存档。
// 设计见 docs/earth-game/travel.md §10。
import { awayPreview, cheaperLater, packingList, packingReminders, tripDaysBlocked, tripSublet, type RoadTripPlan, type TripOption } from '../core/trips.ts';
import { getLocation, shopAt, type TravelOption } from '../core/engine.ts';
import { haversineKm } from '../core/geo.ts';
import { savingsAvailable } from '../core/market.ts';
import { dateLabel, WEEKDAYS, weekdayOf } from '../core/time.ts';
import { AWAY_DESTS, JOB_LEAVE_DAYS, PACKING } from '../data/trips.ts';
import { FLAT_RULES } from '../data/flatmates.ts';
import { lu } from './lu.ts';
import type { PlayerState, Region } from '../core/types.ts';

type Esc = (v: unknown) => string;

const money = (n: number) => `$${Math.round(n).toLocaleString('en-AU')}`;

/** 这条航线离开某天数去不去得了：选项本身挡住（现金、事件……）或者这个天数挡住（宠物、签证） */
export function tripWhy(s: PlayerState, o: TripOption, days: number): string | undefined {
	return o.blocked ?? tripDaysBlocked(s, o.dest.kind, days);
}

/** 打开卡片时默认选哪个天数：第一个去得了的；都去不了就第一个 */
export function defaultTripDays(s: PlayerState, o: TripOption): number {
	return o.dest.days.find((d) => !tripWhy(s, o, d)) ?? o.dest.days[0];
}

/** 回来那天写成「冬季第 3 天（周五）」 */
function backLabel(clock: number): string {
	return `${dateLabel(clock)}（${WEEKDAYS[weekdayOf(clock)]}）`;
}

/** 行李一行：带了打勾；没带写补买价，这里的商店有卖、比补买便宜就提一句 */
function packingRows(s: PlayerState, region: Region, o: TripOption, esc: Esc): string {
	const sold = new Map(shopAt(s, region).map((e) => [e.item.id, e]));
	return packingList(s, o.dest.kind).map((p) => {
		if (p.packed) return `<li class="ok">${lu('circle-check')}<span>${esc(p.label)}<small>带了</small></span></li>`;
		const items = PACKING.find((x) => x.id === p.id)?.items ?? [];
		const here = items.map((id) => sold.get(id)).filter((e) => e && !e.blocked).sort((a, b) => a!.price - b!.price)[0];
		const tip = here && here.price < p.missCost ? `，这里的商店 ${money(here.price)} 就能买到${esc(here.item.name)}` : '';
		return `<li>${lu('circle')}<span>${esc(p.label)}<small>没带：到了当地补买 ${money(p.missCost)}${tip}</small></span></li>`;
	}).join('');
}

/** 选中的那条航线：天数方块、账单、工作和回来的日子、行李、出发按钮 */
function planHtml(s: PlayerState, region: Region, o: TripOption, days: number, subletOn: boolean, esc: Esc): string {
	const why = tripWhy(s, o, days);
	const upfront = o.price + o.packing;
	const sub = tripSublet(s);
	const subOn = subletOn && !sub.blocked && !sub.already;
	const pv = awayPreview(s, days, upfront, subOn);
	const tiles = o.dest.days.map((d) => {
		const on = d === days;
		const no = tripWhy(s, o, d);
		return `<button class="tile${on ? ' on' : ''}" data-tripday="${d}" aria-pressed="${on}"><b>${d} 天</b><small>${no ? '去不了' : `${dateLabel(s.clock + d * 1440)}回`}</small></button>`;
	}).join('');
	const bill = [
		['往返机票', money(o.price)],
		...(o.packing ? [['到了当地补买行李', money(o.packing)]] : []),
		[pv.settlements ? `离开期间 ${pv.settlements} 次周结算（房租、车险、还款${subOn && pv.subletBack > pv.subletReturn ? '，已减去转租收回' : ''}）` : '离开期间没有周结算', pv.settlements ? `约 ${money(pv.weeklyDue)}` : money(0)],
		...(pv.subletReturn ? [['回来那天收回转租的零头', `约 −${money(pv.subletReturn)}`]] : []),
	].map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
	const total = upfront + pv.weeklyDue - pv.subletReturn;
	// 出远门时一起转租（第二十八轮 A15）：租的住处才有；已经转租着的只说一句
	const subRow = sub.already ? `<p class="muted">房间已经转租着，回来后仍然转租。</p>`
		: sub.blocked ? ''
		: `<button class="row sublet-toggle${subOn ? ' sel' : ''}" data-tripsublet="1" aria-pressed="${subOn}"><span class="ico" aria-hidden="true">${lu(subOn ? 'circle-check' : 'circle')}</span><span class="body">离开期间把房间转租出去<small>整周收回 ${money(sub.perWeek)}（你那份房租的 ${Math.round(FLAT_RULES.subletRate * 100)}%），这趟约 ${money(sub.back(days))}；离开期间不能回去住，回来自动收回</small></span></button>`;
	const job = !s.job ? ''
		: pv.loseJob ? `<p class="warn-text">超过可保留工作的请假（今年还剩 ${pv.leaveLeft} 天），工作会丢。</p>`
		: `<p>工作保留，不带薪（今年还剩 ${pv.leaveLeft} 天，这趟用 ${days} 天）。</p>`;
	const short = pv.short && !why ? `<p class="warn-text">付完机票以后，现金加高息储蓄可能不够离开期间的周结算（还差约 ${money(pv.weeklyDue - (s.cash + savingsAvailable(s) - upfront))}），付不起房租先记欠租，连续还不上会被收房。</p>` : '';
	const later = cheaperLater(s, o.fare, o.dest.kind);
	const laterHtml = later ? `<p class="muted">现在是旺季。${later.inDays} 天后出发，往返约 ${money(later.price)}（省 ${money(o.price - later.price)}）。</p>` : '';
	const fly = o.fare.flightMin ? ` · 飞行约 ${Math.floor(o.fare.flightMin / 60)} 小时${o.fare.flightMin % 60 ? ` ${o.fare.flightMin % 60} 分钟` : ''}` : ''; // 时长统一写「分钟」（合并 main）
	const remind = packingReminders(o.dest.kind).map(esc).join('；');
	const go = why
		? `<p class="warn-text">${esc(why)}。</p><button class="primary wide" data-trip="${esc(o.dest.id)}" data-days="${days}" disabled>去不了</button>`
		: `<button class="primary wide" data-trip="${esc(o.dest.id)}" data-days="${days}"${subOn ? ' data-tripsub="1"' : ''}>出发去${esc(o.dest.name)} · ${days} 天 · 现在付 ${money(upfront)}</button>`;
	return `<div class="trip-plan" id="trip-plan-${esc(o.dest.id)}">
		<p>${esc(o.dest.blurb)}</p>
		<p class="muted">${esc(o.fare.carrier)}${fly}${o.fare.note === 'verify' ? ' · <span class="warn-text">票价待核对</span>' : ''}</p>
		<p class="trip-step">离开几天</p>
		<div class="tiles" role="group" aria-label="离开几天">${tiles}</div>
		<p class="trip-step">账单</p>
		<dl class="trip-bill">${bill}<div class="sum"><dt>合计约</dt><dd>${esc(money(total))}</dd></div></dl>
		<p>回来是${esc(backLabel(pv.returnClock))}，回到${esc(getLocation(region, s.loc)?.name ?? '')}。</p>
		${subRow}${job}${short}${laterHtml}
		<p class="trip-step">行李</p>
		<ul class="trip-pack">${packingRows(s, region, o, esc)}</ul>
		<p class="muted">别忘了：${remind}</p>
		${go}
		<p class="muted"><small>票价出处：${esc(o.fare.source)}</small></p>
	</div>`;
}

/**
 * 跨州旅行和回国探亲卡片：每个目的地一行（往返价、航司），点开一条只展开那一条。
 * pick：展开的目的地 id；days：各目的地选过的天数；sublet：玩家勾了「一起转租」（只在内存里）
 */
export function tripsCard(s: PlayerState, region: Region, opts: TripOption[], seasons: string[], pick: string | null, days: Record<string, number>, esc: Esc, sublet = false): string {
	if (!opts.length) return '';
	const rows = opts.map((o) => {
		const open = o.dest.id === pick;
		const d = open ? (o.dest.days.includes(days[o.dest.id]) ? days[o.dest.id] : defaultTripDays(s, o)) : 0;
		const sub = o.blocked ? esc(o.blocked) : `${esc(o.fare.carrier)} · ${o.dest.days.join(' / ')} 天`;
		const row = `<button class="row${open ? ' sel' : ''}" data-tripdest="${esc(o.dest.id)}" aria-expanded="${open}" aria-controls="trip-plan-${esc(o.dest.id)}">
			<span class="ico" aria-hidden="true">${esc(o.dest.icon)}</span>
			<span class="body">${esc(o.dest.name)}<small>${sub}</small></span>
			<span class="meta"><b>${money(o.price)}</b>往返</span></button>`;
		return open ? row + planHtml(s, region, o, d, sublet, esc) : row;
	}).join('');
	const season = seasons.length ? `现在是${seasons.map(esc).join('、')}，机票偏贵。` : '';
	return `<div class="card trips"><h3>${lu('ticket')}跨州旅行和回国探亲</h3>
		<p class="muted">离开期间房租、车险、贷款照常扣；${s.job ? `有工作的话，一年里可保留工作的请假共 ${JOB_LEAVE_DAYS} 天，离开期间不发工资；` : ''}旅途吃住不另收费，不掉需求。${season}点一个目的地看账单。</p>
		<div class="list">${rows}</div></div>`;
}

/** 不在能飞出去的机场时：一行告诉玩家去哪出发（最近的那个），点了在地图上选中它 */
export function tripHint(s: PlayerState, region: Region, esc: Esc): string {
	const ports = [...new Set(AWAY_DESTS.flatMap((d) => d.fares.map((f) => f.from)))];
	if (ports.includes(s.loc)) return '';
	const here = getLocation(region, s.loc);
	if (!here) return '';
	const near = ports.map((id) => getLocation(region, id)).filter((l) => !!l)
		.sort((a, b) => haversineKm(here.lat, here.lon, a!.lat, a!.lon) - haversineKm(here.lat, here.lon, b!.lat, b!.lon))[0];
	if (!near) return '';
	return `<button class="row" data-loc="${esc(near.id)}"><span class="ico" aria-hidden="true">${lu('ticket')}</span><span class="body">跨州旅行、回国探亲<small>要从${ports.map((id) => esc(getLocation(region, id)?.name ?? id)).join('或')}机场出发；点这里看怎么去${esc(near.name)}</small></span><span class="chev" aria-hidden="true">${lu('chevron-right')}</span></button>`;
}

/** 三天自驾游建议：路线、总账，能直接出发去第一站，也能先在地图上看。drive=false（没车或驾照暂停）时公路段排的是长途巴士，标题和说明写「坐车」（合并 main 的 v134） */
export function roadTripCard(s: PlayerState, region: Region, plan: RoadTripPlan, opts: TravelOption[], drive: boolean, esc: Esc): string {
	if (plan.stops.length < 2) return ''; // 只能到一站的不算「三天自驾游」
	const name = (id: string) => esc(getLocation(region, id)?.name ?? id);
	const stops = plan.stops.map((st) => `<li>${name(st.to)}${st.fresh ? '<small>没去过</small>' : ''}</li>`).join('');
	const first = plan.stops[0];
	const way = opts.find((o) => o.to === first.to && o.mode === first.mode);
	const go = way?.available
		? `<button class="primary wide" data-go="${esc(first.to)}" data-mode="${esc(first.mode)}">出发去第一站：${name(first.to)} · ${money(way.cost)}</button>`
		: '';
	return `<div class="card road-trip"><h3>${lu('car')}${drive ? '三天自驾游建议' : '三天坐车游建议'}</h3>
		<ol class="trip-route"><li>${name(s.loc)}<small>出发</small></li>${stops}</ol>
		<p class="muted">共 ${plan.km} km，${drive ? '开车' : '坐车'}约 ${Math.round(plan.minutes / 60)} 小时，路费约 ${money(plan.cost)}。每天最多${drive ? '开' : '坐'} 6 小时，不出本州；住宿、吃饭另算。先去没去过的地方。</p>
		${go}<button class="wide" data-loc="${esc(first.to)}">先在地图上看${name(first.to)}</button></div>`;
}
