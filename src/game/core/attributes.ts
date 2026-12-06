// 派生属性：全部由 PlayerState 现算，不落盘，避免存档里出现互相矛盾的冗余字段。
// 引擎所有涉及特质 / 物品 / 心情的数值都走这里，调参只改这一个文件和 data/。
import { ITEMS } from '../data/items.ts';
import { faultComfort, paidAhead, rentDue } from './rental.ts';
import { TRAITS } from '../data/traits.ts';
import { HOMES } from '../data/housing.ts';
import { FURNITURE, FURNITURE_SETS } from '../data/furniture.ts';
import { VEHICLES } from '../data/vehicles.ts';
import { PROPERTIES } from '../data/properties.ts';
import { propertyDue } from './finance.ts';
import { flatComfort, flatRentDue } from './flatmates.ts';
import { weatherAt } from './weather.ts';
import { dayOf } from './time.ts';
import { loanRateMult } from './world.ts';
import { MOODLETS } from '../data/moodlets.ts';
import type { MoodletDef } from './types.ts';
import type { ItemDef, NeedKey, PlayerState, SkillKey, TraitDef, TraitMods } from './types.ts';

const traitById = new Map(TRAITS.map((t) => [t.id, t]));
const itemById = new Map(ITEMS.map((i) => [i.id, i]));

export const getTrait = (id: string): TraitDef | undefined => traitById.get(id);
export const getItem = (id: string): ItemDef | undefined => itemById.get(id);

function mods(state: PlayerState): TraitMods[] {
	return state.traits.map((id) => traitById.get(id)?.mods).filter((m): m is TraitMods => !!m);
}

/** 连乘所有特质的某个乘数 */
function product(state: PlayerState, pick: (m: TraitMods) => number | undefined): number {
	return mods(state).reduce((acc, m) => acc * (pick(m) ?? 1), 1);
}

export const decayMult = (s: PlayerState, k: NeedKey) => product(s, (m) => m.decay?.[k]);
export const gainMult = (s: PlayerState, k: SkillKey) => product(s, (m) => m.gain?.[k]);
export const costMult = (s: PlayerState) => product(s, (m) => m.cost);
export const heatMult = (s: PlayerState) => product(s, (m) => m.heat);
export const hurtMult = (s: PlayerState) => product(s, (m) => m.hurt);

// ---------- 住处与每周开销 ----------
/** 住处的心情加成 = 房型舒适度 + 家具舒适度 */
export function homeComfort(state: PlayerState): number {
	if (!state.home) return 0;
	const base = HOMES.find((h) => h.id === state.home!.type)?.comfort ?? 0;
	const extra = Object.values(state.home.furniture).reduce((a, id) => a + (FURNITURE.find((f) => f.id === id)?.comfort ?? 0), 0);
	// 紧急故障没修好（租房市场，rental.ts）：舒适度打折扣
	return base + extra + furnitureSets(state).filter((x) => x.done).reduce((a, x) => a + x.set.comfort, 0) - faultComfort(state) + flatComfort(state); // 室友：隐私和家里卫生（flatmates.md）
}

/** 住处的成套家具进度：每套已经摆了几件、凑齐没有（没有住处为空） */
export function furnitureSets(state: PlayerState): { set: (typeof FURNITURE_SETS)[number]; have: number; done: boolean }[] {
	if (!state.home) return [];
	const placed = new Set(Object.values(state.home.furniture));
	return FURNITURE_SETS.map((set) => {
		const have = set.items.filter((id) => placed.has(id)).length;
		return { set, have, done: have === set.items.length };
	});
}

export interface WeeklyCosts {
	rent: number;
	vehicle: number;
	property: number; // 物业费 + 还款
	total: number;
	/** 下一次结算用签约预收抵掉的房租（第十轮平衡）；之后的结算不再有，按 rent + ahead 算 */
	ahead: number;
}

/** 下一次周结算按哪天的世界行情算：就是下一个结算日（weeklyTick、settleProperties 结算时用的那天）。结算日已过还没结算时取今天 */
export const settleDay = (state: PlayerState) => Math.max(dayOf(state.clock), state.nextWeek);

/** 每周固定开销：房租（住自有房时为 0）+ 车辆保险保养 + 房产的物业费与还款。不含租金收入。
 * 房租和房贷按下一个结算日的行情（世界事件），和结算时实际扣的一致：「结算前钱不够」的提示不会在换期那周说错 */
export function weeklyCosts(state: PlayerState): WeeklyCosts {
	const day = settleDay(state);
	const def = state.home && !state.home.owned ? HOMES.find((h) => h.id === state.home!.type) : undefined;
	const owed = def ? flatRentDue(state, rentDue(state, def, day)) : 0; // 有租约按租约房租（租房市场），没有按租金指数（世界事件）；再按合租分摊、扣转租收入（flatmates.md）
	const ahead = Math.min(owed, def ? paidAhead(state) : 0); // 签约预收的这周房租，结算时先抵扣（engine weeklyTick），和实际扣的一致
	const rent = owed - ahead;
	const vehicle = VEHICLES.find((v) => v.id === state.vehicle)?.weekly ?? 0;
	const property = state.properties.reduce((sum, p) => {
		const def = PROPERTIES.find((d) => d.id === p.id);
		return sum + (def ? propertyDue(def, p, loanRateMult(day)) : 0); // 世界事件：利率
	}, 0);
	return { rent, vehicle, property, total: rent + vehicle + property, ahead };
}

// ---------- 心情 ----------
export interface ActiveMoodlet {
	def: MoodletDef;
	minutesLeft: number;
}

/** 当前生效的心情状态（已过期的不算），按影响大小排序 */
export function activeMoodlets(state: PlayerState): ActiveMoodlet[] {
	return state.moodlets
		.filter((m) => m.until > state.clock)
		.map((m) => ({ def: MOODLETS.find((d) => d.id === m.id)!, minutesLeft: m.until - state.clock }))
		.filter((m) => m.def)
		.sort((a, b) => Math.abs(b.def.value) - Math.abs(a.def.value));
}

export interface MoodBreakdown {
	needs: number; // 需求部分：平均值 × 0.75 + 最低值 × 0.25
	traits: number;
	home: number;
	moodlets: ActiveMoodlet[];
	total: number; // 钳制到 0–100
}

/** 心情的来源拆解，界面用它解释“为什么心情是这个数” */
export function moodBreakdown(state: PlayerState): MoodBreakdown {
	const v = Object.values(state.needs);
	const avg = v.reduce((a, b) => a + b, 0) / v.length;
	const needs = Math.round(avg * 0.75 + Math.min(...v) * 0.25);
	const traits = mods(state).reduce((a, m) => a + (m.mood ?? 0), 0);
	const home = homeComfort(state);
	const moodlets = activeMoodlets(state);
	const sum = needs + traits + home + moodlets.reduce((a, m) => a + m.def.value, 0);
	return { needs, traits, home, moodlets, total: Math.max(0, Math.min(100, sum)) };
}

/** 心情 0–100 = 需求（短板效应）+ 特质 + 住处 + 带时限的心情状态 */
export function mood(state: PlayerState): number {
	return moodBreakdown(state).total;
}

export interface MoodTier {
	name: string;
	check: number; // 对所有检定的加值
}
export function moodTier(m: number): MoodTier {
	if (m < 25) return { name: '低落', check: -10 };
	if (m < 50) return { name: '一般', check: 0 };
	if (m < 85) return { name: '愉快', check: 5 };
	return { name: '亢奋', check: 10 };
}

// ---------- 检定 ----------
export interface CheckBreakdown {
	skill: number;
	trait: number;
	item: number;
	mood: number;
	total: number;
}

/** 检定分 = 能力值 + 特质加值 + 装备加值（取最高一件；天气限定的装备只在对应天气算）+ 心情加值。随机数在引擎里加 */
export function checkScore(state: PlayerState, k: SkillKey): CheckBreakdown {
	const skill = Math.floor(state.skills[k]);
	const trait = mods(state).reduce((a, m) => a + (m.check?.[k] ?? 0), 0);
	let item = 0;
	let today: string | undefined; // 有天气限定的装备才去算天气
	for (const [id, n] of Object.entries(state.inventory)) {
		const def = n > 0 ? itemById.get(id) : undefined;
		if (def?.weather && !def.weather.includes((today ??= weatherAt(state).id))) continue;
		const bonus = def?.passive?.[k] ?? 0;
		item = Math.max(item, bonus);
	}
	const moodBonus = moodTier(mood(state)).check;
	return { skill, trait, item, mood: moodBonus, total: skill + trait + item + moodBonus };
}

// ---------- 通缉星级与等级 ----------
/** 麻烦值 0–100 → 0–5 星；3 星（≥60）起到达新地点会被盘查 */
export const wantedStars = (heat: number) => Math.min(5, Math.floor(heat / 20));

const LEVELS = [0, 10, 25, 50, 90, 150, 240, 360, 520, 720];
const TITLES = ['新来的', '过客', '常客', '熟面孔', '本地通', '老资格', '传说中的人', '远近闻名', '活地图', '土生土长'];

/** 声望 → 等级与称号 */
export function level(respect: number): { lv: number; title: string; next: number | null; floor: number } {
	let lv = 0;
	while (lv + 1 < LEVELS.length && respect >= LEVELS[lv + 1]) lv++;
	return { lv: lv + 1, title: TITLES[lv], next: LEVELS[lv + 1] ?? null, floor: LEVELS[lv] };
}

/** 第 lv 级（1–10）的称号和起点声望；超出范围返回 undefined */
export function levelInfo(lv: number): { title: string; floor: number } | undefined {
	const i = Math.floor(lv) - 1;
	return i >= 0 && i < LEVELS.length ? { title: TITLES[i], floor: LEVELS[i] } : undefined;
}

/** 特质组合是否合法：数量、去重、存在、互斥 */
export function validTraits(ids: string[], max: number): boolean {
	if (ids.length > max || new Set(ids).size !== ids.length) return false;
	for (const id of ids) {
		const t = traitById.get(id);
		if (!t || t.conflicts?.some((c) => ids.includes(c))) return false;
	}
	return true;
}
