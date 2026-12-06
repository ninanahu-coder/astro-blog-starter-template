// 「这里的人」卡片（v123）：在场 NPC 的互动卡、不在场 NPC 的一行。只拼 HTML，不改状态；所有插值经过页面传进来的 esc()。
// 手机为主：不能做的原因直接写在按钮上（悬停提示在手机上看不到），每个按钮写清要花多少时间；
// 送礼按 TA 的喜好排好序，已知讨厌的东西送之前要确认；不在场的人写「下次什么时候在这里」。
import { getItem } from '../core/attributes.ts';
import { GIFT_LABEL, getLocation, giftReaction, nextPresent, npcStatus, relationTier, type NpcAvailability } from '../core/engine.ts';
import { npcWhere } from '../core/npc-behavior.ts';
import { dayOf, hourOf, hoursLabel, WEEKDAYS, weekdayOf } from '../core/time.ts';
import type { GiftReaction, NpcDef, PlayerState, Region, Relation } from '../core/types.ts';
import { confideSlot } from '../core/relations.ts';
import { moodVoiceBtn, moodVoiceKey, sayHtml, type VoiceLine } from './media.ts';
import { NPC_MOOD_ICON, NPC_MOOD_NAME } from '../data/npc-behavior.ts';
import { CONFIDANT, NPC_ACT_COST, RELATION_TIERS } from '../data/relations.ts';

type Esc = (v: unknown) => string;

/** 分钟数写成「30 分钟」「2 小时」「1.5 小时」 */
export function durLabel(min: number): string {
	if (min < 60) return `${min} 分钟`;
	const h = Math.round((min / 60) * 10) / 10;
	return `${h} 小时`;
}

/** 下一档关系：名字和门槛；已经是最高档返回 undefined */
export function nextTier(score: number): { name: string; min: number } | undefined {
	return RELATION_TIERS.find((t) => t.min > score);
}

/** 从 from 看 at 是什么时候：「现在」「今天 15:00」「明天 7:00」「周六 10:00（3 天后）」 */
export function whenLabel(from: number, at: number): string {
	if (at <= from) return '现在';
	const diff = dayOf(at) - dayOf(from);
	const hm = `${hourOf(at)}:00`;
	if (diff === 0) return `今天 ${hm}`;
	if (diff === 1) return `明天 ${hm}`;
	return `${WEEKDAYS[weekdayOf(at)]} ${hm}（${diff} 天后）`;
}

export interface GiftOption {
	id: string;
	count: number;
	/** 送过才知道的反应；没送过是 undefined */
	known?: GiftReaction;
}

/** 背包里能送的东西，按「已知最爱 > 已知喜欢 > 还不知道 > 已知一般 > 已知讨厌」排，同档按背包里的顺序 */
export function giftOptions(s: PlayerState, npc: NpcDef): GiftOption[] {
	const rank: Record<string, number> = { love: 0, like: 1, unknown: 2, neutral: 3, dislike: 4 };
	const known = s.relations[npc.id]?.known ?? [];
	return Object.keys(s.inventory)
		.filter((id) => s.inventory[id] > 0 && getItem(id))
		.map((id) => ({ id, count: s.inventory[id], known: known.includes(id) ? giftReaction(npc, id) : undefined }))
		.map((g, i) => ({ g, i }))
		.sort((a, b) => rank[a.g.known ?? 'unknown'] - rank[b.g.known ?? 'unknown'] || a.i - b.i)
		.map(({ g }) => g);
}

/** 一个互动按钮：第一行是动作，第二行小字是代价；不能做时第二行换成原因 */
function actBtn(esc: Esc, npcId: string, act: string, label: string, meta: string, why: string | undefined, extra = ''): string {
	const sub = why ?? meta;
	return `<button data-npc="${esc(npcId)}" data-npc-act="${esc(act)}"${extra}${why ? ' disabled' : ''}><span>${label}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</button>`;
}

export interface NpcCardOpts {
	esc: Esc;
	/** 立绘 HTML（页面的 portrait()，已经是安全的 HTML） */
	portrait: string;
	/** 打招呼语音按钮 HTML（页面的 greetHtml()，已经转义过），没有时传空串 */
	greet: string;
	/** 媒体清单里的语音（按 key 查剧情 / 近况配音）；不传就不显示「说过的话」 */
	voice?: Record<string, VoiceLine>;
}

/** 刚才这次互动新听到的话（剧情新解锁、知己新讲了近况）对应的语音 key，按发生顺序 */
export function newSayKeys(npcId: string, before: Relation | undefined, after: Relation | undefined): string[] {
	if (!after) return [];
	const keys = after.seen.filter((at) => !before?.seen.includes(at)).map((at) => `${npcId}-s${at}`);
	if (after.told !== undefined && after.told !== before?.told) {
		keys.push(`${npcId}-c${confideSlot(after.told)}`);
	}
	return keys;
}

/** 已经听过的话：解锁过的剧情 + 最近一次的知己近况（每段只存了最后一次听的日子） */
export function heardSayKeys(npcId: string, rel: Relation): string[] {
	const keys = [...rel.seen].sort((a, b) => a - b).map((at) => `${npcId}-s${at}`);
	if (rel.bond !== undefined && rel.told !== undefined) {
		keys.push(`${npcId}-c${confideSlot(rel.told)}`);
	}
	return keys;
}

/** 「TA 说过的话」：折叠起来，展开后每句带「听」按钮；没有配音的不列 */
function memoHtml(esc: Esc, npc: NpcDef, rel: Relation, voice: Record<string, VoiceLine> | undefined): string {
	if (!voice) return '';
	const rows = heardSayKeys(npc.id, rel).map((k) => sayHtml(esc, k, npc.name, voice[k])).filter(Boolean);
	return rows.length ? `<details class="npc-memo"><summary class="muted">${esc(npc.name)}说过的话（${rows.length}）</summary>${rows.join('')}</details>` : '';
}

/** 在场 NPC 的互动卡 */
export function npcCardHtml(s: PlayerState, a: NpcAvailability, o: NpcCardOpts): string {
	const { esc } = o;
	const { npc, rel, tier, blocked, nextStory, favor, fading, confidant, mood } = a;
	const score = Math.round(rel.score);
	const width = Math.max(0, Math.min(100, score));
	// 关系下一步：先说新故事（更具体），没有了再说下一档
	const up = nextTier(rel.score);
	const goal = nextStory !== undefined
		? `再 +${Math.max(1, Math.ceil(nextStory - rel.score))} 有新故事（${relationTier(nextStory)}）`
		: up ? `再 +${Math.max(1, Math.ceil(up.min - rel.score))} 到「${up.name}」` : '';
	const head = `<div class="npc-head">${o.portrait}<div class="npc-name"><b>${esc(npc.name)}</b><small>${esc(npc.role)}</small></div>
		<div class="npc-rel"><small>${confidant ? '🫶 知己' : esc(tier)} · ${score}/100</small><div class="bar" role="progressbar" aria-label="和${esc(npc.name)}的关系" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${score}"><i style="width:${width}%"></i></div>${goal ? `<small class="npc-goal">${esc(goal)}</small>` : ''}</div></div>`;
	const bubble = `<p class="bubble"><span class="npc-mood" title="${esc(NPC_MOOD_NAME[mood.level])}" aria-label="${esc(NPC_MOOD_NAME[mood.level])}">${NPC_MOOD_ICON[mood.level]}</span> ${esc(mood.line)}${moodVoiceBtn(esc, moodVoiceKey(npc.id, mood.line), npc.name, o.voice?.[moodVoiceKey(npc.id, mood.line)])}</p>${o.greet}`;
	// 第一次见面直接写简介；认识以后收进「关于 TA」，不每次占地方
	const firstMeet = rel.score < 10 && !rel.seen.length;
	const bio = firstMeet ? `<p class="muted">${esc(npc.bio)}</p>` : `<details class="npc-bio"><summary class="muted">关于${esc(npc.name)}</summary><p class="muted">${esc(npc.bio)}</p></details>`;
	const ask = favor ? `<p class="bubble">🙋 ${esc(favor.ask)}</p>` : '';
	const fade = fading ? `<p class="muted">好久没来往了，关系在慢慢变淡。聊聊天就能留住。</p>` : '';
	// 按钮：托你帮忙且东西够时排最前、用主色；其余按 聊天 → 帮忙 → 专属 → 知己
	const btns: string[] = [];
	if (favor) {
		const it = getItem(favor.item);
		btns.push(actBtn(esc, npc.id, 'favor', `🙋 帮忙带 ${it?.icon ?? ''} ${esc(it?.name ?? '')} ×${favor.qty}`, `交给${npc.name}`, blocked.favor, blocked.favor ? '' : ' class="primary"'));
	}
	btns.push(actBtn(esc, npc.id, 'chat', '💬 聊天', durLabel(NPC_ACT_COST.chat), blocked.chat));
	btns.push(actBtn(esc, npc.id, 'help', '🤝 帮忙', `${durLabel(NPC_ACT_COST.help)} · 精力 −${NPC_ACT_COST.helpEnergy}`, blocked.help));
	if (npc.perk) btns.push(actBtn(esc, npc.id, 'perk', `✨ ${esc(npc.perk.name)}`, npc.perk.fx.minutes ? durLabel(npc.perk.fx.minutes) : '', blocked.perk));
	if ('bond' in blocked) btns.push(actBtn(esc, npc.id, 'bond', '🫶 结为知己', durLabel(CONFIDANT.minutes), blocked.bond));
	if (confidant) btns.push(actBtn(esc, npc.id, 'unbond', '解除知己', '', undefined));
	const gifts = giftHtml(s, a, esc);
	return `<div class="npc-talk">${head}${bubble}${ask}${fade}<div class="inline talk-choices">${btns.join('')}</div>${gifts}${memoHtml(esc, npc, rel, o.voice)}${bio}</div>`;
}

/** 送礼区：今天送过了只写一句；否则折叠列出背包，最合适的排前面。已知讨厌的带确认文案 */
function giftHtml(s: PlayerState, a: NpcAvailability, esc: Esc): string {
	const opts = giftOptions(s, a.npc);
	if (!opts.length) return '';
	if (a.blocked.gift) return `<p class="muted">🎁 ${esc(a.blocked.gift)}，明天再来。</p>`;
	const best = opts.find((g) => g.known === 'love' || g.known === 'like');
	const label = (g: GiftOption) => (g.known ? GIFT_LABEL[g.known] : '还不知道');
	const rows = opts.map((g) => {
		const it = getItem(g.id)!;
		const warn = g.known === 'dislike' ? ` data-npc-warn="${esc(`${a.npc.name}不喜欢${it.name}，送了关系会变差。还是要送吗？`)}"` : '';
		return `<button data-npc="${esc(a.npc.id)}" data-npc-act="gift" data-npc-item="${esc(g.id)}"${warn}${g.known === 'dislike' ? ' class="warn"' : ''}><span>${it.icon} ${esc(it.name)}${g.count > 1 ? ` ×${g.count}` : ''}</span><small>${esc(label(g))}</small></button>`;
	}).join('');
	const hint = best ? `${getItem(best.id)!.name}是 TA ${GIFT_LABEL[best.known!]}的` : '送过一次就知道 TA 喜不喜欢';
	return `<details class="npc-gifts"${best ? ' open' : ''}><summary>🎁 送礼 · ${esc(hint)}</summary><div class="inline talk-choices">${rows}</div></details>`;
}

/** 不在场的 NPC 一行：现在在干什么，下次什么时候在这里 */
export function npcAbsentHtml(s: PlayerState, region: Region, n: NpcDef, esc: Esc): string {
	const { plan, state } = npcStatus(n, s.clock);
	const here = s.loc;
	const placeName = (id: string) => getLocation(region, id)?.name ?? '';
	let now: string;
	if (state === 'away' || plan.away) now = `今天${plan.note ?? '不在'}`;
	else {
		const w = npcWhere(n, s.clock, region);
		if (w.kind === 'travel' && w.to) now = `正在去${placeName(w.to)}的路上`;
		else if (plan.loc !== here) now = `今天在${placeName(plan.loc)}${plan.note ? `，${plan.note}` : ''}`;
		else if (state === 'after') now = '今天已经走了';
		else now = `今天 ${hoursLabel(plan.hours)} 在这里${plan.note ? `，${plan.note}` : ''}`;
	}
	const next = nextPresent(n, here, s.clock);
	const when = next === undefined ? '这周不来这里' : whenLabel(s.clock, next);
	const rel = s.relations[n.id];
	const tag = rel ? ` · ${relationTier(rel.score)}` : '';
	return `<div class="row npc-away"><span class="body">${esc(n.name)}<small>${esc(n.role)}${esc(tag)} · ${esc(now)}</small></span><span class="meta"><small>下次在这里</small><b>${esc(when)}</b></span></div>`;
}
