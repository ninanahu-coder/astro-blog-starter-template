// 入境卡（创建角色）的交互规则（v126）：纯函数，页面和测试共用。
// 目标是少碰壁：勾满两个性格时再点别的直接换掉、相反的性格点了就替换、每个出身给出定位和推荐性格、半路刷新不丢填好的内容。
import { AVATARS, ORIGINS, type Origin } from '../core/character.ts';
import { validTraits } from '../core/attributes.ts';
import { CAREERS } from '../data/careers.ts';
import { MAX_TRAITS, TRAITS } from '../data/traits.ts';

const traitName = (id: string) => TRAITS.find((t) => t.id === id)?.name ?? id;

/**
 * 点一个性格之后的勾选结果。规则（按顺序）：
 * 1. 已勾的再点 → 取消；
 * 2. 和已勾的某一项相反 → 换掉那一项；
 * 3. 还没勾满 → 加上；
 * 4. 勾满了 → 换掉最早勾的那一项。
 * 换不成合法组合时保持原样。
 */
export function toggleTrait(picked: string[], id: string, max = MAX_TRAITS): string[] {
	if (picked.includes(id)) return picked.filter((x) => x !== id);
	if (!TRAITS.some((t) => t.id === id)) return picked;
	const def = TRAITS.find((t) => t.id === id)!;
	const clash = picked.find((x) => def.conflicts?.includes(x) || TRAITS.find((t) => t.id === x)?.conflicts?.includes(id));
	let next: string[];
	if (clash) next = [...picked.filter((x) => x !== clash), id];
	else if (picked.length < max) next = [...picked, id];
	else next = [...picked.slice(1), id];
	return validTraits(next, max) ? next : picked;
}

/** 点这个性格会换掉哪一项（界面上写成「会换掉『自来熟』」）；直接加上或取消时为空 */
export function traitSwapNote(picked: string[], id: string, max = MAX_TRAITS): string {
	if (picked.includes(id)) return '';
	const next = toggleTrait(picked, id, max);
	const gone = picked.filter((x) => !next.includes(x));
	return gone.length ? `会换掉「${gone.map(traitName).join('」「')}」` : '';
}

export interface OriginBrief {
	role: string;
	/** 对口职业的名字，如「咖啡店 · 酒吧」 */
	jobs: string;
	/** 推荐性格的名字，如「自来熟 + 爱干净」 */
	suggest: string;
	suggestIds: string[];
}

/** 出身卡下面那一行：定位、开局就能做的工作、推荐性格 */
export function originBrief(o: Origin): OriginBrief {
	const jobs = o.careers.map((id) => CAREERS.find((c) => c.id === id)?.name).filter((x): x is string => !!x).join(' · ');
	const ids = validTraits(o.suggestTraits, MAX_TRAITS) ? o.suggestTraits : [];
	return { role: o.role, jobs, suggest: ids.map(traitName).join(' + '), suggestIds: ids };
}

/** 填到一半的入境卡（本机草稿，只是方便：读不出来就当没有） */
export interface CreateDraft {
	name: string;
	avatar: string;
	origin: string;
	traits: string[];
}

export const CREATE_DRAFT_KEY = 'earth.create.v1';

/** 读草稿：字段逐个校验，不认识的出身、形象回到默认，非法的性格组合整组丢掉 */
export function parseDraft(raw: string | null): CreateDraft | null {
	if (!raw) return null;
	let v: unknown;
	try { v = JSON.parse(raw); } catch { return null; }
	if (!v || typeof v !== 'object') return null;
	const r = v as Record<string, unknown>;
	const name = typeof r.name === 'string' ? r.name.slice(0, 40) : '';
	const avatar = typeof r.avatar === 'string' && AVATARS.includes(r.avatar) ? r.avatar : AVATARS[0];
	const origin = typeof r.origin === 'string' && ORIGINS.some((o) => o.id === r.origin) ? r.origin : ORIGINS[0].id;
	const list = Array.isArray(r.traits) ? r.traits.filter((x): x is string => typeof x === 'string') : [];
	const traits = validTraits(list, MAX_TRAITS) ? list : [];
	return { name, avatar, origin, traits };
}
