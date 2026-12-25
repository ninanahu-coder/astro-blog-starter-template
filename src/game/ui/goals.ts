// 最近的 3 个目标（v118，方向 B 二期）：从主线、升职、能力门槛、学历、宠物、等级、成就里挑离得最近的，
// 第二十六轮 U1 起再加四类长线目标：身份（签证到永居）、买房、开店、支线。
// 放在今天页「下一步」下面；可以钉住一个显示在顶栏。只读派生，不改规则、不进存档（钉住记在本机）。
// 设计见 docs/earth-game/growth-ui-design.md 第 8 节。
import { goalMedal, growStyle } from './motif.ts';
import { achievements } from '../core/achievements.ts';
import { level } from '../core/attributes.ts';
import { SKILL_META } from '../core/character.ts';
import { getLocation, matches, promotionStatus } from '../core/engine.ts';
import { dayOf } from '../core/time.ts';
import { getPaper, paperChecklist, paperDone, paperNext, paperPlace, paperProgress, papersFor } from '../core/paperwork.ts';
import { storyProgress } from '../core/story.ts';
import { SKILL_KEYS } from '../core/types.ts';
import { ACTIVITIES } from '../data/activities.ts';
import { PAY_REVIEW, PROMOTE_GOOD, PROMOTE_SHIFTS } from '../data/careers.ts';
import { reviewLeft } from '../core/work.ts';
import { PROGRAMS } from '../data/education.ts';
import { STORY } from '../data/story.ts';
import { SHOP_SITES, SHOP_TYPES } from '../data/business.ts';
import { PROPERTIES } from '../data/properties.ts';
import { VISA_KINDS, type VisaKind } from '../data/visas.ts';
import { openCost } from '../core/business.ts';
import { buyTerms } from '../core/estate.ts';
import { areaOf } from '../data/areas-base.ts';
import { activeSide, noVisaRoute } from '../core/steps.ts';
import { daysLeft, visaKindNow } from '../core/visa.ts';
import { nextSkillMark, PET_STAGES, petStage, skillMarks } from './growth.ts';
import type { PlayerState, Region, SkillKey, Where } from '../core/types.ts';

type Esc = (v: unknown) => string;

export type GoalKind = 'story' | 'promo' | 'skill' | 'study' | 'pet' | 'level' | 'ach' | 'paper' | 'visa' | 'house' | 'shop' | 'side';

export interface Goal {
	/** 稳定的 id：钉住用。写明是哪一件事（哪项能力到几、哪门课、哪个成就），不随「现在谁最近」变 */
	id: string;
	kind: GoalKind;
	/** 这是哪一类（行首的小标签） */
	tag: string;
	title: string;
	/** 还差什么 */
	detail: string;
	/** 完成度 0–99 */
	pct: number;
	/** 去哪做：主标签，可带「我」页的子页或今天页的抽屉 */
	go: { tab: string; metab?: string; drawer?: string; /** 跳过去以后滚到哪张卡（卡片 id 是 card-<这个值>） */ card?: string };
	/** 在哪做（v121）：游戏地点 id。地图上给它画路标；人不在那里时，点目标先去出行页看怎么走。没有固定地点的目标不带 */
	place?: string;
}

const clampPct = (n: number) => Math.max(0, Math.min(99, Math.round(n)));
const isSkill = (k: string): k is SkillKey => (SKILL_KEYS as readonly string[]).includes(k);

/** 这一级声望的起点：用 level() 反推，不另抄一份门槛表 */
function levelFloor(respect: number): number {
	const lv = level(respect).lv;
	let lo = 0, hi = Math.max(0, Math.floor(respect));
	while (lo < hi) { // 最小的、等级已经是 lv 的整数声望
		const mid = (lo + hi) >> 1;
		if (level(mid).lv >= lv) hi = mid; else lo = mid + 1;
	}
	return lo;
}

// ---------- 每一类怎么造一条（候选和「按 id 取」共用） ----------
function storyGoal(s: PlayerState): Goal | undefined {
	const sp = storyProgress(s);
	const cur = sp?.steps.find((x) => x.got < x.need);
	if (!sp || !cur) return undefined;
	const total = sp.steps.reduce((n, x) => n + x.need, 0);
	const got = sp.steps.reduce((n, x) => n + x.got, 0);
	return { id: `story:${sp.chapter.id}:${cur.step.id}`, kind: 'story', tag: '主线', title: cur.step.text, detail: `第 ${sp.index + 1} 章「${sp.chapter.title}」${cur.need > 1 ? ` · ${cur.got}/${cur.need}` : ''}`, pct: clampPct((got / Math.max(1, total)) * 100), go: { tab: 'grow' } };
}

function promoGoal(s: PlayerState, region: Region): Goal | undefined {
	const promo = promotionStatus(s);
	if (s.job && !promo) return raiseGoal(s, region);
	if (!promo || !s.job) return undefined;
	const a = Math.min(1, promo.shifts / PROMOTE_SHIFTS), b = Math.min(1, promo.good / PROMOTE_GOOD);
	const left = [promo.shifts < PROMOTE_SHIFTS ? `再上 ${PROMOTE_SHIFTS - promo.shifts} 班` : '', promo.good < PROMOTE_GOOD ? `表现好 ${PROMOTE_GOOD - promo.good} 次` : '', promo.blocked ?? ''].filter(Boolean);
	// 人不在上班的地方：这里的工作抽屉里没有「上班」，只有别家的「跳槽」——指去出行页，并写明要回哪上班
	const away = s.job.loc !== s.loc;
	const where = away ? ` · 要回${getLocation(region, s.job.loc)?.name ?? '上班的地方'}上班` : '';
	return { id: `promo:${s.job.career}:${s.job.level + 1}`, kind: 'promo', tag: '升职', title: `升到${promo.next.title}`, detail: `${left.length ? `还差：${left.join('，')}` : '条件都够了，再上一班就升'}${where}`, pct: clampPct(((a + b + (promo.blocked ? 0 : 1)) / 3) * 100), go: away ? { tab: 'go' } : { tab: 'place', drawer: 'work' } };
}

/** 做到最高职位以后的下一步：谈薪（第三十一轮 D25）。加到头了就没有这一条 */
function raiseGoal(s: PlayerState, region: Region): Goal | undefined {
	const job = s.job!;
	const left = reviewLeft(job);
	if (left === null) return undefined;
	const n = (job.raise ?? 0) + 1;
	const away = job.loc !== s.loc;
	const where = away ? ` · 要回${getLocation(region, job.loc)?.name ?? '上班的地方'}上班` : '';
	return { id: `promo:${job.career}:raise${n}`, kind: 'promo', tag: '加薪', title: `谈成第 ${n} 次加薪`, detail: `${left ? `再有 ${left} 个表现好的班，老板会找你谈` : '下个班上完，老板会找你谈'}${where}`, pct: clampPct((1 - left / PAY_REVIEW.good) * 100), go: away ? { tab: 'go' } : { tab: 'place', drawer: 'work' } };
}

function skillGoal(s: PlayerState, k: SkillKey, v: number): Goal | undefined {
	const cur = s.skills[k];
	if (!(v > 0) || cur >= v) return undefined;
	const label = skillMarks(k, cur).find((m) => m.v === v)?.label ?? nextSkillMark(k, v - 0.01)?.label ?? '';
	return { id: `skill:${k}:${v}`, kind: 'skill', tag: '能力', title: `${SKILL_META[k].name}到 ${v}`, detail: `还差 ${Math.max(0.1, Math.round((v - cur) * 10) / 10)}${label ? ` · 到了可以：${label}` : ''}`, pct: clampPct((cur / v) * 100), go: { tab: 'me', metab: 'overview', card: 'skills' } };
}

function studyGoal(s: PlayerState, id: string): Goal | undefined {
	const p = PROGRAMS.find((x) => x.id === id);
	const n = p ? s.study?.[p.id]?.n ?? 0 : 0;
	if (!p || n <= 0 || s.certs.includes(p.award)) return undefined;
	return { id: `study:${p.id}`, kind: 'study', tag: '学业', title: `读完${p.name}`, detail: `还差 ${Math.max(1, p.sessions - n)} 次课`, pct: clampPct((n / p.sessions) * 100), go: { tab: 'place', drawer: 'study' } };
}

function petGoal(s: PlayerState, min?: number): Goal | undefined {
	if (!s.pet) return undefined;
	const st = petStage(s.pet.bond);
	const target = min === undefined ? st.next : PET_STAGES.find((x) => x.min === min && x.min > s.pet!.bond) ?? null;
	if (!target) return undefined;
	const lo = [...PET_STAGES].reverse().find((x) => x.min < target.min)?.min ?? 0;
	const pct = ((s.pet.bond - lo) / Math.max(1, target.min - lo)) * 100;
	return { id: `pet:${target.min}`, kind: 'pet', tag: '陪伴', title: `和${s.pet.name}到「${target.name}」`, detail: `好感还差 ${Math.max(1, Math.ceil(target.min - s.pet.bond))}${s.pet.board ? ' · 现在在寄养，接回来才能照顾' : ''}`, pct: clampPct(pct), go: { tab: 'place', drawer: 'pet' } };
}

/** 落地清单（证件和办事）：没指定就是「下一件该办」；指定了就是那一件（钉住用），办好或不适用了返回 undefined */
function paperGoal(s: PlayerState, region: Region, id?: string): Goal | undefined {
	const row = id ? paperChecklist(s, region).find((r) => r.paper.id === id) : paperNext(s, region)?.row;
	if (!row || row.status === 'done' || row.status === 'na') return undefined;
	const { done, total } = paperProgress(s);
	const p = row.paper;
	const detail = row.status === 'waiting' ? row.blocked ?? '在办理中' : row.blocked ?? (p.unlocks.now[0] ? `办好后：${p.unlocks.now[0]}` : '现在就能办');
	return { id: `paper:${p.id}`, kind: 'paper', tag: '手续', title: p.name, detail: `清单 ${done}/${total} · ${detail}`, pct: clampPct((done / Math.max(1, total)) * 100), go: { tab: 'place', drawer: 'papers' } };
}

/** 落地头两周，手续排在主线后面优先给；之后和其他目标一样按完成度排 */
export const PAPER_FIRST_DAYS = 14;

function levelGoal(s: PlayerState): Goal | undefined {
	const lv = level(s.respect);
	if (lv.next === null) return undefined;
	const lo = levelFloor(s.respect);
	return { id: `level:${lv.lv + 1}`, kind: 'level', tag: '等级', title: `升到 Lv${lv.lv + 1}`, detail: `声望还差 ${Math.max(0.5, Math.round((lv.next - s.respect) * 2) / 2)}`, pct: clampPct(((s.respect - lo) / Math.max(1, lv.next - lo)) * 100), go: { tab: 'grow' } };
}

function achGoal(s: PlayerState, region: Region, id?: string): Goal | undefined {
	const open = achievements(s, region).filter((a) => !a.done);
	// 没指定：已经动过手的里面做得最多的；并列时按数据表里的先后（sort 稳定）
	const a = id ? open.find((x) => x.def.id === id) : open.filter((x) => x.cur > 0).sort((x, y) => y.cur / y.goal - x.cur / x.goal)[0];
	if (!a) return undefined;
	return { id: `ach:${a.def.id}`, kind: 'ach', tag: '成就', title: a.def.name, detail: `${a.def.desc} · ${a.cur.toLocaleString('en-US')}/${a.goal.toLocaleString('en-US')}`, pct: clampPct((a.cur / a.goal) * 100), go: { tab: 'grow', card: 'ach' } };
}

// ---------- 长线目标（第二十六轮 U1）：身份、买房、开店、支线 ----------
/** 签证走到哪一步了，折成完成度（只用来排「最近的目标」的先后，不是规则）。待平衡（交 Codex）：各档取值 */
export const VISA_STAGE_PCT: Partial<Record<VisaKind, number>> = { expired: 5, student: 20, graduate: 40, graduate2: 45, sponsored: 60, regional: 60 };

/** 拿到永居：只给走签证路线、还没拿到 PR 的人。签证过期时改成「重新办下签证」 */
function visaGoal(s: PlayerState): Goal | undefined {
	if (noVisaRoute(s)) return undefined;
	const now = visaKindNow(s);
	if (now === 'pr') return undefined;
	const def = VISA_KINDS.find((k) => k.id === now);
	const left = daysLeft(s);
	const detail = `现在：${def?.name ?? '签证'}${left !== null && left >= 0 ? ` · 还剩 ${left} 天到期` : ''}`;
	return { id: 'visa:pr', kind: 'visa', tag: '身份', title: now === 'expired' ? '重新办下签证' : '拿到永居（PR）', detail, pct: clampPct(VISA_STAGE_PCT[now] ?? 0), go: { tab: 'me', metab: 'overview' } };
}

const money = (n: number) => `$${Math.max(0, Math.floor(n)).toLocaleString('en-US')}`;

/** 人在哪个州就在哪个州里找（v188：全图合并后不再把西澳玩家指去南澳开店） */
function localLocs(s: PlayerState, region: Region): Set<string> {
	const here = areaOf(s.loc)?.id;
	return new Set(region.locations.filter((l) => !here || areaOf(l.id)?.id === here).map((l) => l.id));
}

/** 买房：名下还没有房时，指向这个区域首付最低的那套；钉住的那套按 id 取 */
function houseGoal(s: PlayerState, region: Region, id?: string): Goal | undefined {
	if (s.properties.length) return undefined;
	const locs = localLocs(s, region);
	// v188：按这个玩家自己的买房条件挑（临时签证只能买新房、首付比例更高、另付附加费和申请费），不能买的不指
	const list = PROPERTIES.filter((p) => (id ? p.id === id : locs.has(p.loc)) && !buyTerms(s, p).blocked);
	const cashOf = (p: (typeof PROPERTIES)[number]) => { const t = buyTerms(s, p); return t.down + t.extra; };
	const p = [...list].sort((a, b) => cashOf(a) - cashOf(b))[0];
	if (!p) return undefined;
	const down = cashOf(p);
	const where = getLocation(region, p.loc)?.name ?? '';
	const detail = s.cash >= down ? `首付 ${money(down)} 够了 · 去${where}看房` : `首付 ${money(down)} · 还差 ${money(down - Math.max(0, s.cash))}`;
	return { id: `house:${p.id}`, kind: 'house', tag: '买房', title: `买下${where}的${p.name}`, detail, pct: clampPct((Math.max(0, s.cash) / Math.max(1, down)) * 100), go: { tab: 'place', drawer: 'garage' } };
}

/** 开店：没开过店时，指向这个区域开张花费最低的铺面和店型 */
function shopGoal(s: PlayerState, region: Region, typeId?: string, siteId?: string): Goal | undefined {
	if (s.biz.shop || s.biz.opened) return undefined;
	const locs = localLocs(s, region);
	const offers = SHOP_SITES.filter((x) => locs.has(x.loc) && (!siteId || x.id === siteId))
		.flatMap((site) => SHOP_TYPES.filter((t) => !typeId || t.id === typeId).map((type) => ({ type, site, cost: openCost(type, site) })));
	const o = offers.sort((a, b) => a.cost - b.cost)[0];
	if (!o) return undefined;
	const detail = s.cash >= o.cost ? `开张要 ${money(o.cost)}，钱够了 · 先办好证照` : `开张要 ${money(o.cost)} · 还差 ${money(o.cost - Math.max(0, s.cash))}`;
	return { id: `shop:${o.type.id}:${o.site.id}`, kind: 'shop', tag: '开店', title: `在${o.site.name}开一家${o.type.name}`, detail, pct: clampPct((Math.max(0, s.cash) / Math.max(1, o.cost)) * 100), go: { tab: 'place', drawer: 'work' } };
}

/** 支线：已经接下、还没做完的里面做得最多的（并列按数据表里的先后） */
function sideGoal(s: PlayerState, id?: string): Goal | undefined {
	const best = activeSide(s, id);
	if (!best) return undefined;
	return { id: `side:${best.id}`, kind: 'side', tag: '支线', title: best.title, detail: best.next, pct: clampPct(best.r * 100), go: { tab: 'grow' } };
}

// ---------- 在哪做（v121，地图路标） ----------
/** 能做这件事的地点里离现在最近的（按经纬度直线，不算路线）；人所在的地方能做就是这里 */
function nearest(s: PlayerState, region: Region, wheres: Where[]): string | undefined {
	const here = getLocation(region, s.loc);
	if (!here) return undefined;
	let best: { id: string; d: number } | undefined;
	for (const l of region.locations) {
		if (!wheres.some((w) => matches(w, l))) continue;
		const d = (l.lon - here.lon) ** 2 + (l.lat - here.lat) ** 2;
		if (!best || d < best.d) best = { id: l.id, d };
	}
	return best?.id;
}

/** 这个目标在哪做。主线看步骤限定的地点；升职是上班的地方；学业是最近的能上这门课的地方；能力是最近的能练它的地方（现在够得上门槛的互动里涨得最多的 3 个）。其余没有固定地点 */
export function goalPlace(s: PlayerState, region: Region, g: Goal): string | undefined {
	const [, a = ''] = g.id.split(':');
	if (g.kind === 'story') {
		const step = storyProgress(s)?.steps.find((x) => x.got < x.need)?.step;
		// 第二十八轮 A11：「去过某地」的步骤没写 at，路标指到要去的那个地点
		const at = step?.at ?? (step?.state?.t === 'visited' ? step.state.loc : undefined);
		return at && getLocation(region, at) ? at : undefined;
	}
	if (g.kind === 'paper') { const p = getPaper(a); return p ? paperPlace(s, region, p) : undefined; }
	if (g.kind === 'promo') return s.job && getLocation(region, s.job.loc) ? s.job.loc : undefined;
	if (g.kind === 'house') { const p = PROPERTIES.find((x) => x.id === a); return p && getLocation(region, p.loc) ? p.loc : undefined; }
	if (g.kind === 'shop') { const site = SHOP_SITES.find((x) => x.id === g.id.split(':')[2]); return site && getLocation(region, site.loc) ? site.loc : undefined; }
	if (g.kind === 'study') {
		const p = PROGRAMS.find((x) => x.id === a);
		return p ? nearest(s, region, [p.where]) : undefined;
	}
	if (g.kind === 'skill' && isSkill(a)) {
		// 自己还够不上门槛的互动不算（矿场轮班涨力量，但要力量 20 才能做：不能把「力量到 20」指到矿区去）
		const can = (x: (typeof ACTIVITIES)[number]) => !SKILL_KEYS.some((k) => (x.requires?.skill?.[k] ?? 0) > s.skills[k]);
		const top = ACTIVITIES.filter((x) => (x.fx.skills?.[a] ?? 0) > 0 && can(x)).sort((x, y) => (y.fx.skills![a] ?? 0) - (x.fx.skills![a] ?? 0)).slice(0, 3);
		// 哪儿都能做的互动（不限地点类型）：不用去别处，不画路标
		if (top.some((x) => !x.kinds?.length && !x.tags?.length)) return undefined;
		return nearest(s, region, top.map((x) => ({ kinds: x.kinds, tags: x.tags })));
	}
	return undefined;
}

const placed = (s: PlayerState, region: Region, g: Goal): Goal => {
	const place = goalPlace(s, region, g);
	return place ? { ...g, place } : g;
};

/** 所有候选目标（没排序）。每一类最多出一条：这一类里现在离得最近的 */
export function goalCandidates(s: PlayerState, region: Region): Goal[] {
	const out: (Goal | undefined)[] = [storyGoal(s), promoGoal(s, region)];
	// 能力门槛：七项里差得最少的（并列按 SKILL_KEYS 的先后）
	let best: { k: SkillKey; v: number; gap: number } | null = null;
	for (const k of SKILL_KEYS) {
		const m = nextSkillMark(k, s.skills[k]);
		if (m && (!best || m.v - s.skills[k] < best.gap)) best = { k, v: m.v, gap: m.v - s.skills[k] };
	}
	if (best) out.push(skillGoal(s, best.k, best.v));
	// 在读的学历：上得最多的那门（并列按数据表里的先后）
	let prog: { id: string; r: number } | null = null;
	for (const p of PROGRAMS) {
		const n = s.study?.[p.id]?.n ?? 0;
		if (n > 0 && !s.certs.includes(p.award) && (!prog || n / p.sessions > prog.r)) prog = { id: p.id, r: n / p.sessions };
	}
	if (prog) out.push(studyGoal(s, prog.id));
	if (s.pet && !s.pet.board) out.push(petGoal(s)); // 寄养中不主动推荐（钉住的照样留着）
	out.push(paperGoal(s, region), levelGoal(s), achGoal(s, region), visaGoal(s), houseGoal(s, region), shopGoal(s, region), sideGoal(s));
	return out.filter((g): g is Goal => !!g).map((g) => placed(s, region, g));
}

/** 按 id 取一个目标现在的样子：不看它是不是这一类里「最近的」。做不了了或已经达成返回 undefined（区分用 goalState） */
export function goalById(s: PlayerState, region: Region, id: string): Goal | undefined {
	const [kind, a = '', b = ''] = id.split(':');
	let g: Goal | undefined;
	if (kind === 'story') g = storyGoal(s);
	else if (kind === 'promo') g = promoGoal(s, region);
	else if (kind === 'skill') g = isSkill(a) ? skillGoal(s, a, Number(b)) : undefined;
	else if (kind === 'study') g = studyGoal(s, a);
	else if (kind === 'pet') g = petGoal(s, Number(a));
	else if (kind === 'level') g = levelGoal(s);
	else if (kind === 'ach') g = achGoal(s, region, a);
	else if (kind === 'paper') g = paperGoal(s, region, a);
	else if (kind === 'visa') g = visaGoal(s);
	else if (kind === 'house') g = houseGoal(s, region, a);
	else if (kind === 'shop') g = shopGoal(s, region, a, b);
	else if (kind === 'side') g = sideGoal(s, a);
	return g && g.id === id ? placed(s, region, g) : undefined;
}

/**
 * 钉住的目标现在怎么样了：
 * active 还在做；done 真的做到了（页面提示一句并松开）；gone 做不了了（换了工作、宠物不在了、数据里没有了……页面松开，但不说「完成」）
 */
export function goalState(s: PlayerState, region: Region, id: string): 'active' | 'done' | 'gone' {
	if (goalById(s, region, id)) return 'active';
	const [kind, a = '', b = ''] = id.split(':');
	if (kind === 'story') {
		const at = STORY.findIndex((c) => c.id === a);
		if (at < 0) return 'gone';
		const sp = storyProgress(s);
		if (!sp || sp.index > at) return 'done'; // 主线写完了，或者已经到后面的章
		const step = sp.index === at ? sp.steps.find((x) => x.step.id === b) : undefined;
		return step && step.got >= step.need ? 'done' : 'gone';
	}
	if (kind === 'promo' && b.startsWith('raise')) return s.job?.career === a && (s.job.raise ?? 0) >= Number(b.slice(5)) ? 'done' : 'gone';
	if (kind === 'promo') return s.job?.career === a && s.job.level >= Number(b) ? 'done' : 'gone';
	if (kind === 'skill') return isSkill(a) && Number(b) > 0 && s.skills[a] >= Number(b) ? 'done' : 'gone';
	if (kind === 'study') { const p = PROGRAMS.find((x) => x.id === a); return p && s.certs.includes(p.award) ? 'done' : 'gone'; }
	if (kind === 'pet') return s.pet && PET_STAGES.some((x) => x.min === Number(a)) && s.pet.bond >= Number(a) ? 'done' : 'gone';
	if (kind === 'level') return Number(a) > 1 && level(s.respect).lv >= Number(a) ? 'done' : 'gone';
	if (kind === 'ach') return achievements(s, region).some((x) => x.def.id === a && x.done) ? 'done' : 'gone';
	if (kind === 'paper') return papersFor(s).some((p) => p.id === a) && paperDone(s, a) ? 'done' : 'gone';
	if (kind === 'visa') return visaKindNow(s) === 'pr' ? 'done' : 'gone';
	if (kind === 'house') return s.properties.length ? 'done' : 'gone';
	if (kind === 'shop') return s.biz.shop || s.biz.opened ? 'done' : 'gone';
	if (kind === 'side') return s.side.done.includes(a) ? 'done' : 'gone';
	return 'gone';
}

/** 一次给几条 */
export const GOALS_SHOWN = 3;

/**
 * 最近的几个目标：钉住的那条排第一（哪怕它不是那一类里最近的），主线一定在；落地头两周手续排在主线后面；其余按完成度从高到低补满。
 * 同一类不出两条：钉住的那条顶掉同类的候选
 */
export function nextGoals(s: PlayerState, region: Region, pinned = ''): Goal[] {
	const pin = pinned ? goalById(s, region, pinned) : undefined;
	const all = goalCandidates(s, region).filter((g) => !pin || g.kind !== pin.kind);
	const story = all.find((g) => g.kind === 'story');
	const paper = dayOf(s.clock) < PAPER_FIRST_DAYS ? all.find((g) => g.kind === 'paper') : undefined;
	const rest = all.filter((g) => g !== story && g !== paper).sort((a, b) => b.pct - a.pct);
	return [pin, story, paper, ...rest].filter((g): g is Goal => !!g).slice(0, GOALS_SHOWN);
}

// ---------- 钉住的记录：绑在角色上 ----------
/** 存进本机的写法：「角色 id|目标 id」。换了角色，上一个角色钉的不算数 */
export const pinValue = (charId: string, goalId: string) => (goalId ? `${charId}|${goalId}` : '');
/** 读回来：不是这个角色钉的、格式不对的，都当没钉 */
export function pinOf(raw: string | null | undefined, charId: string): string {
	if (!raw) return '';
	const at = raw.indexOf('|');
	return at > 0 && raw.slice(0, at) === charId ? raw.slice(at + 1) : '';
}

// data-goal-loc：这件事在哪做。页面只在「去今天页或出行页」的目标上用它：人不在那里就改去出行页，并选中那个地点
const goAttrs = (g: Goal) => `data-goal-go="${g.go.tab}"${g.go.metab ? ` data-goal-metab="${g.go.metab}"` : ''}${g.go.drawer ? ` data-goal-drawer="${g.go.drawer}"` : ''}${g.go.card ? ` data-goal-card="${g.go.card}"` : ''}${g.place ? ` data-goal-loc="${g.place}"` : ''}`;

/** 今天页的目标卡。进度条在按钮里只是画给眼睛看的（对读屏隐藏），完成度另外写成字 */
export function goalsCard(goals: Goal[], pinned: string, esc: Esc, prev: (id: string, pct: number) => number | undefined = () => undefined): string {
	if (!goals.length) return '';
	const rows = goals.map((g) => {
		const on = g.id === pinned;
		const pinText = on ? '已钉住' : '钉住';
		const was = prev(g.id, g.pct);
		return `<div class="goal${on ? ' pinned' : ''}${was === undefined ? ' fresh' : ''}"><button class="goal-main" ${goAttrs(g)}><span class="goal-lead">${goalMedal(g.kind, g.pct, was)}<span class="goal-tag">${esc(g.tag)}</span></span><span class="goal-body"><b>${esc(g.title)}</b><small>${esc(`完成 ${g.pct}% · ${g.detail}`)}</small><span class="bar" aria-hidden="true"><i style="${growStyle(g.pct, was)}"></i></span></span></button><button class="goal-pin" data-goal-pin="${esc(g.id)}" aria-pressed="${on}" aria-label="${esc(`${pinText}：${g.title}`)}">${pinText}</button></div>`;
	}).join('');
	return `<div class="card goals"><h3>最近的目标</h3><p class="muted">离你最近的几件事。钉住一个，它会一直显示在顶栏。</p>${rows}</div>`;
}

/** 顶栏下沿的追踪条：钉住的那个目标。读屏的名字以看得见的字开头 */
export function trackStrip(g: Goal, esc: Esc): string {
	return `<button class="goal-track" ${goAttrs(g)} aria-label="${esc(`${g.tag} ${g.title} ${g.pct}%，钉住的目标。${g.detail}`)}"><span class="goal-tag">${esc(g.tag)}</span><span class="track-title">${esc(g.title)}</span><span class="track-pct">${g.pct}%</span></button>`;
}
