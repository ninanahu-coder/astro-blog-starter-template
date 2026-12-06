// 做不了的下一步（第 125 批）：「在这里」抽屉里，做不了的行只写了一句原因（「需要 $40」「营业时间 8:00–17:00」「需要急救证」）。
// 这里把原因读成「还差多少 / 多久以后 / 去哪里补」，能补的再给一个直达按钮（复用目标卡的 data-goal-* 跳转）。
// 只认下面列出的几种原因写法（白名单，和 core 里拼原因的地方一一对应，tests/earth/handoff.test.ts 用真实原因核对）；认不出的原样显示，不猜。
// 纯函数：只读存档和地图数据，不改存档、不读时钟。
import { SKILL_META } from '../core/character.ts';
import { levelInfo } from '../core/attributes.ts';
import { haversineKm } from '../core/geo.ts';
import { matches, travelOptions } from '../core/engine.ts';
import { evacuationTarget } from '../core/disasters.ts';
import { weatherOn } from '../core/weather.ts';
import type { GameLocation, PlayerState, Region, SkillKey, Where } from '../core/types.ts';
import { CERTS } from '../data/certs.ts';
import { COURSES } from '../data/courses.ts';
import { PROGRAMS } from '../data/education.ts';

export interface HandoffGo {
	/** 按钮上的字 */
	label: string;
	/** 就在这里：打开今天页的哪个抽屉 */
	drawer?: string;
	/** 在别处：出行页选中这个地点 */
	loc?: string;
	/** 要去用的功能（新手引导的功能 id）：还没解开时页面不画按钮，免得到了地方却找不到。出行页一直都在，去别处避开灾害时不写 */
	feature?: string;
}
export interface Handoff {
	/** 补在原因后面的一句话 */
	note: string;
	go?: HandoffGo;
}

const money = (n: number) => `$${n.toLocaleString('en-AU')}`;
const num = (s: string) => Number(s.replace(/,/g, ''));
const hm = (min: number) => `${Math.floor(min / 60) % 24}:${String(min % 60).padStart(2, '0')}`;

/** 离现在最近的、满足条件的地点（直线距离；同距离按 id 排，结果固定） */
export function nearestPlace(state: PlayerState, region: Region, where: Where): GameLocation | undefined {
	const here = region.locations.find((l) => l.id === state.loc);
	const ranked = region.locations.filter((l) => matches(where, l)).map((loc) => ({ loc, km: here ? haversineKm(here.lat, here.lon, loc.lat, loc.lon) : 0 }));
	ranked.sort((a, b) => a.km - b.km || a.loc.id.localeCompare(b.loc.id));
	return ranked[0]?.loc;
}

/** 去某类地方做事：就在这里就开抽屉，否则去出行页选中最近的那一处 */
function goWhere(state: PlayerState, region: Region, where: Where, drawer: string, verb: string): { place?: GameLocation; go?: HandoffGo } {
	const place = nearestPlace(state, region, where);
	if (!place) return {};
	if (place.id === state.loc) return { place, go: { label: verb, drawer, feature: drawer } };
	return { place, go: { label: `去${place.name}`, loc: place.id, feature: drawer } };
}

// ---------- 认得的原因写法 ----------
/** engine / education：`营业时间 8:00–17:00`、`上课时间 …`、`开放时间 …`、`车行营业时间 …`（hoursLabel 的格式） */
const RE_HOURS = /^(营业|上课|开放|车行营业)时间 (\d{1,2}):(\d{2})–(\d{1,2}):(\d{2})$/;
/** 钱：`需要 $120`（还要和现金比）。车行的「还差 $N」本身就是差额、旁边还有车贷按钮，不再补话 */
const RE_NEED = /^需要 \$([\d,]+)$/;
/** 租房：`首期租金 $N + 预收下周房租 $N + 押金 $N`（后两项可能没有） */
const RE_RENT = /^首期租金 \$([\d,]+)(?: \+ 预收下周房租 \$([\d,]+))?(?: \+ 押金 \$([\d,]+))?$/;
/** 能力：`游泳需达到 30` */
const RE_SKILL = /^(.+?)需达到 (\d+)$/;
/** 证书 / 学历：`需要急救证（HLTAID011）`、`需要先拿到英语强化班`（名字要能在证书或学历里找到） */
const RE_CRED = /^需要(?:先拿到)?(.+)$/;
const RE_STORM = /^今天有风暴，海上的活动取消了$/;
/** 灾害（v143，core/disasters.ts 的 activityClosed）：`山火注意并行动，户外活动暂停；按预报明天恢复`。哪天恢复原因里已经写了，这里只补「去哪能做」 */
const RE_OUTDOOR_CLOSED = /^.+(?:提示|注意并行动|紧急警告)，户外活动暂停；按预报.+$/;

/** 限等级的体验（U11，core/perks.ts 的 expLevelBlocked）：`位子先留给熟人：声望到 Lv4「熟面孔」才接待` */
const RE_LEVEL = /^位子先留给熟人：声望到 Lv(\d+)「.+」才接待$/;

function hoursNote(state: PlayerState, m: RegExpMatchArray): string {
	const open = Number(m[2]) * 60 + Number(m[3]);
	const now = ((state.clock % 1440) + 1440) % 1440;
	const verb = m[1] === '上课' ? '开课' : '开门';
	if (now < open) {
		const wait = open - now;
		return wait < 60 ? `${wait} 分钟后${verb}` : `约 ${Math.round(wait / 60)} 小时后${verb}（${hm(open)}）`;
	}
	return `明天 ${hm(open)} ${verb}`;
}

function cashNote(state: PlayerState, need: number): Handoff | null {
	const gap = Math.ceil(need - state.cash);
	return gap > 0 ? { note: `还差 ${money(gap)}` } : null;
}

/** 认出原因就返回补充说明和（能补的话）直达按钮；认不出返回 null，页面原样只显示原因 */
export function handoffFor(reason: string | undefined, state: PlayerState, region: Region): Handoff | null {
	if (!reason) return null;
	let m = reason.match(RE_HOURS);
	if (m) return { note: hoursNote(state, m) };
	if ((m = reason.match(RE_NEED))) return cashNote(state, num(m[1]));
	if ((m = reason.match(RE_RENT))) return cashNote(state, num(m[1]) + num(m[2] ?? '0') + num(m[3] ?? '0'));
	if ((m = reason.match(RE_LEVEL))) {
		const gap = (levelInfo(Number(m[1]))?.floor ?? 0) - state.respect;
		return gap > 0 ? { note: `声望还差 ${Math.round(gap * 2) / 2}；成长页能看到各级的优待` } : null;
	}
	if (RE_STORM.test(reason)) {
		const tomorrow = weatherOn(state.loc, Math.floor(state.clock / 1440) + 1);
		return { note: tomorrow.closesSea ? '明天还是风暴，过两天再看' : `明天${tomorrow.icon}${tomorrow.name}，可以再来` };
	}
	if (RE_OUTDOOR_CLOSED.test(reason)) {
		// 去处：玩家现在真能直达、今天没有「注意并行动」以上预警的最近地点（和撤离建议同一套挑法）
		const here = region.locations.find((l) => l.id === state.loc);
		if (!here) return null;
		const reachable = new Set(travelOptions(state, region).filter((o) => o.available).map((o) => o.to));
		const safe = evacuationTarget(region, here, Math.floor(state.clock / 1440), reachable);
		return safe ? { note: `${safe.name}今天没有预警，可以去那边做`, go: { label: `去${safe.name}`, loc: safe.id } } : { note: '附近能直达的地方也都有预警，等恢复了再做' };
	}
	if ((m = reason.match(RE_SKILL))) {
		const key = (Object.keys(SKILL_META) as SkillKey[]).find((k) => SKILL_META[k].name === m![1]);
		if (!key) return null;
		const have = Math.floor(state.skills[key]);
		const need = Number(m[2]);
		if (have >= need) return null; // 原因是旧的（能力已经够了）：不补话
		const course = COURSES.find((c) => c.skill === key);
		const base = `${SKILL_META[key].name}现在 ${have}，还差 ${need - have}`;
		if (!course) return { note: base };
		const { place, go } = goWhere(state, region, course.where, 'study', '去上课');
		return place ? { note: `${base}；${course.name}能练（${place.id === state.loc ? '这里就有' : `最近在${place.name}`}）`, go } : { note: base };
	}
	if ((m = reason.match(RE_CRED))) {
		const name = m[1];
		const cert = CERTS.find((c) => c.name === name);
		const prog = cert ? undefined : PROGRAMS.find((p) => p.name === name);
		const def = cert ?? prog;
		if (!def) return null;
		const { place, go } = goWhere(state, region, def.where, 'study', cert ? '去考证' : '去报名');
		if (!place) return null;
		const cost = cert ? `${money(cert.price)}，一次考完` : `${prog!.sessions} 次 × ${money(prog!.fee)}`;
		return { note: `${place.id === state.loc ? '这里就能' : `最近在${place.name}能`}${cert ? '考' : '上'}（${cost}）`, go };
	}
	return null;
}

/**
 * 补在「做不了」那一行后面的一小行：说明 + 直达按钮。认不出原因时返回空串。
 * inDrawer：这一行所在的抽屉；按钮要去的就是这个抽屉时不画按钮（已经在这里了，往下找就是）
 */
export function handoffHtml(h: Handoff | null, esc: (s: string) => string, inDrawer?: string): string {
	if (!h) return '';
	const go = h.go && !(h.go.drawer && h.go.drawer === inDrawer) ? h.go : undefined;
	const btn = !go ? ''
		: go.drawer ? `<button class="fix-go" data-goal-go="place" data-goal-drawer="${esc(go.drawer)}">${esc(go.label)}</button>`
		: `<button class="fix-go" data-goal-go="go" data-goal-loc="${esc(go.loc!)}">${esc(go.label)}</button>`;
	return `<div class="fix"><span>${esc(h.note)}</span>${btn}</div>`;
}
