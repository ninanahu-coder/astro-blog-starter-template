// 每日摘要（第 27 轮）：存档里记下「今天开始时」的现金、声望、到过几个地方；
// 动作跨过午夜时，算出上一段日子的变化存成 yday，界面在今天页显示「昨天回顾」。纯函数，只改传进来的新存档。
import { CAREERS } from '../data/careers.ts';
import { getPetKind } from '../data/pets.ts';
import { dayOf } from './time.ts';
import { SKILL_KEYS } from './types.ts';
import type { GrowMark, PlayerState, Skills } from './types.ts';

/** at：记号是哪一分钟记下的（跨日动作结束的时刻）；它之后的日志才算新的一天 */
export interface DayMark { day: number; at: number; cash: number; respect: number; places: number }
/** from / to：这段日子的日志范围（from 之后、到 to 为止）。跨午夜的那个动作，数值和日志都算在这段里 */
export interface DayRecap { day: number; days: number; from: number; to: number; cash: number; respect: number; places: number }

const placesOf = (s: Pick<PlayerState, 'visited'>) => Object.values(s.visited).filter((n) => n > 0).length;

/** 现在这一刻作为「今天开始」的记号 */
export const markOf = (s: Pick<PlayerState, 'clock' | 'cash' | 'respect' | 'visited'>): DayMark => ({ day: dayOf(s.clock), at: s.clock, cash: s.cash, respect: s.respect, places: placesOf(s) });

/**
 * 跨日结账：after 已经跨过午夜就把 dayMark 那天起到现在的变化记进 yday，再把记号换成新的一天。
 * 一个动作跨好几天（晕倒住院、长途旅行）时 days > 1，界面写「过去 N 天」。没跨日什么也不做。
 * 返回是否换了日子。
 */
export function rollDay(after: PlayerState): boolean {
	const today = dayOf(after.clock);
	const m = after.dayMark;
	if (today <= m.day) return false;
	after.yday = { day: m.day, days: today - m.day, from: m.at, to: after.clock, cash: after.cash - m.cash, respect: after.respect - m.respect, places: Math.max(0, placesOf(after) - m.places) };
	after.dayMark = markOf(after);
	// 成长单（v122）：今天开始时的那份快照变成「上一段日子开始时」，再记一份新的
	after.growPrev = after.growMark.day === m.day ? after.growMark : null;
	after.growMark = growOf(after);
	return true;
}

// ---------- 成长单（v122）：能力、宠物好感、职位、证书的快照 ----------
/** 证书一栏最多记几个（和存档 certs 的上限一样） */
export const GROW_CERTS_MAX = 50;

/** 现在这一刻的成长快照；day 取今天的记号（dayMark.day），两个记号永远是同一天 */
type GrowSource = Pick<PlayerState, 'dayMark' | 'skills' | 'respect' | 'pet' | 'job' | 'certs' | 'held'>;

/**
 * 现在这一刻的成长快照；day 取今天的记号（dayMark.day），两个记号永远是同一天。
 * 寄存着的证书和工作（这版代码的数据表不认识，core/held.ts）也算进去：不然换回认识它们的代码时，成长单会把早就有的证书写成「拿证」
 */
export function growOf(s: GrowSource): GrowMark {
	const hj = s.held.job;
	const heldJob = hj && typeof hj.career === 'string' && typeof hj.level === 'number' ? { career: hj.career, level: hj.level } : null;
	return {
		day: s.dayMark.day,
		skills: { ...s.skills },
		respect: s.respect,
		pet: s.pet ? { kind: s.pet.kind, since: s.pet.since, bond: s.pet.bond } : null,
		job: s.job ? { career: s.job.career, level: s.job.level } : heldJob,
		certs: [...new Set([...s.certs, ...(s.held.lists?.certs ?? [])])].slice(0, GROW_CERTS_MAX),
	};
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const own = (o: Record<string, unknown>, k: string) => (Object.hasOwn(o, k) ? o[k] : undefined);
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** id 的写法（和 core/held.ts 寄存的一样宽）：只查格式，不查数据表 */
const ID = /^[A-Za-z0-9][A-Za-z0-9:_.|-]{0,63}$/;
const okId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
/** 职级的上限：只防离谱的数，真正有几级由数据表说了算 */
export const GROW_LEVEL_MAX = 99;

/**
 * 读一份存档里的成长快照：结构不对（不是对象、天数或哪项能力不是有限数）返回 null，由调用方决定从现在算起还是丢掉。
 * 数值钳住；宠物种类只认数据表里有的（存档清洗对宠物也是这样）。职业和证书只查 id 的写法、不查数据表：
 * 别的分支的数据表里才有的 id 要原样留着（存档里它们寄存在 held），显示时不认识的那一行不出。对任何输入不抛异常，结果再读一遍不变。
 */
export function parseGrow(raw: unknown, respectMax: number): GrowMark | null {
	const r = obj(raw);
	if (!r) return null;
	const day = own(r, 'day');
	const sk = obj(own(r, 'skills'));
	if (!fin(day) || day < 0 || !Number.isInteger(day) || !sk) return null;
	const skills = {} as Skills;
	for (const k of SKILL_KEYS) {
		const v = own(sk, k);
		if (!fin(v)) return null;
		skills[k] = clamp(v, 0, 100);
	}
	const respect = own(r, 'respect');
	if (!fin(respect)) return null;
	const p = obj(own(r, 'pet'));
	const kind = p ? own(p, 'kind') : undefined;
	const since = p ? own(p, 'since') : undefined;
	const bond = p ? own(p, 'bond') : undefined;
	const pet = typeof kind === 'string' && getPetKind(kind) && fin(since) && fin(bond) ? { kind, since: Math.floor(clamp(since, 0, 1e7)), bond: clamp(bond, 0, 100) } : null; // 领回家那天不和快照那天比：快照可以比宠物早（记号还没换日时领的），钳了就认不出是同一只
	const j = obj(own(r, 'job'));
	const career = j ? own(j, 'career') : undefined;
	const level = j ? own(j, 'level') : undefined;
	const def = okId(career) ? CAREERS.find((c) => c.id === career) : undefined;
	const job = okId(career) && fin(level) ? { career, level: Math.floor(clamp(level, 0, def ? def.levels.length - 1 : GROW_LEVEL_MAX)) } : null;
	const list = own(r, 'certs');
	const certs = Array.isArray(list) ? [...new Set(list.slice(0, GROW_CERTS_MAX).filter(okId))] : [];
	const out: GrowMark = { day, skills, respect: clamp(respect, 0, respectMax), pet, job, certs };
	if (own(r, 'part') === true) out.part = true;
	return out;
}

/**
 * 存档清洗用：今天的快照必须和今天的记号同一天，否则（旧存档没有、坏了、在不认识这个字段的代码上跨过了日）从现在算起；
 * 上一段的快照必须和 yday 同一天，否则丢掉——成长单只是少几行，不会算出错的数。
 * 必须在寄存（held）算好之后调用：补记的快照要把寄存的证书和工作算进去。
 */
export function cleanGrow(rawMark: unknown, rawPrev: unknown, s: GrowSource & Pick<PlayerState, 'yday' | 'clock'>, respectMax: number): { growMark: GrowMark; growPrev: GrowMark | null } {
	const m = parseGrow(rawMark, respectMax);
	const p = parseGrow(rawPrev, respectMax);
	// 从现在补记的一份：记号也是这一刻记的（旧存档连记号都没有）就是一份完整的起点；记号更早，说明这天已经过了一段，标成半路的
	const fresh = (): GrowMark => (s.dayMark.at === s.clock ? growOf(s) : { ...growOf(s), part: true });
	return { growMark: m && m.day === s.dayMark.day ? m : fresh(), growPrev: p && s.yday && p.day === s.yday.day ? p : null };
}

/** 昨天回顾要不要显示：只在 yday 结束后的那一天显示（再过一天就过时了） */
export function recapFor(s: PlayerState): DayRecap | null {
	const y = s.yday;
	return y && y.day + y.days === dayOf(s.clock) ? y : null;
}

/**
 * 那段日子的日志，最多 n 条，取最后的。按记号的时刻划分而不是按午夜：
 * 跨午夜的动作（23:30 住旅馆）日志写在次日早上，但它的花费已经算进这段日子，日志也要跟着算进来，两边对得上
 */
export function recapLog(s: PlayerState, y: DayRecap, n = 6) {
	return s.journal.filter((j) => j.t > y.from && j.t <= y.to).slice(-n);
}
