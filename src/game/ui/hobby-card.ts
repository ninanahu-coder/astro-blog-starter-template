// 爱好卡和收集册的界面片段（v123 起）：按钮写清楚会做什么，做之前告诉玩家今天第几次、收益打几折、同好在不在，
// 成长页的爱好和收集册带进度条、写明离下一份奖励还差几个。只读派生，不改规则、不加存档字段。
// 规则在 core/hobbies.ts，设计见 docs/earth-game/hobbies.md 第 10 节。页面（earth.astro）和测试共用。
import { gardenStatus, hobbyStatus, palsHere, repeatMult, timesToday, type CollectionView } from '../core/hobbies.ts';
import { dayOf } from '../core/time.ts';
import type { PlayerState } from '../core/types.ts';
import { HOBBY, HOBBIES, type HobbyId } from '../data/hobbies.ts';
import { NPCS } from '../data/npcs.ts';
import { progressRow } from './growth.ts';

type Esc = (v: unknown) => string;

/** 按钮上的动词：说清楚点下去会做什么，不再一律写「去做」 */
export function hobbyVerb(state: PlayerState, id: HobbyId): string {
	switch (id) {
		case 'photo': return '拍一组';
		case 'fishing': return '去钓';
		case 'birding': return '去找鸟';
		case 'garden': {
			const g = gardenStatus(state);
			return g.op === 'plant' ? '播种' : g.op === 'harvest' ? '收获' : g.op === 'water' ? '浇水' : '打理';
		}
		case 'craft': return '动手做';
		case 'music': return '练一会儿';
	}
}

const npcName = (id: string) => NPCS.find((n) => n.id === id)?.name ?? id;

/**
 * 做之前的提示：今天第一次有心流和满熟练度；之后熟练度只给 1、乐趣打折；同好在场写名字。
 * 返回空串表示没什么要提醒的（不会出现：第一次也会写「今天第一次」）。
 */
export function hobbyHint(state: PlayerState, id: HobbyId): string {
	const n = timesToday(state.hobby, id, dayOf(state.clock));
	const parts: string[] = [];
	if (n === 0) parts.push(`今天第一次：熟练度 +${HOBBY.xpFirst}，会进入心流`);
	else {
		const pct = Math.round(repeatMult(n) * 100);
		parts.push(`今天第 ${n + 1} 次：熟练度 +${HOBBY.xpRepeat}，乐趣只有 ${pct}%`);
	}
	const pals = palsHere(state, id);
	if (pals.length) parts.push(`${pals.map(npcName).join('、')}也在，一起做加好感`);
	return parts.join(' · ');
}

/** 当前等级内的进度：[已有, 这一级要多少]；满级返回 null */
export function levelProgress(state: PlayerState, id: HobbyId): { now: number; need: number } | null {
	const st = hobbyStatus(state, id);
	if (st.next === null) return null;
	const floor = HOBBY.levels[st.level - 1] ?? 0;
	const top = HOBBY.levels[st.level];
	return { now: st.xp - floor, need: top - floor };
}

/** 成长页「爱好」卡：每项一条进度条，满级写满级 */
export function hobbyLevelsHtml(state: PlayerState, esc: Esc): string {
	const rows = HOBBIES.map((h) => {
		const st = hobbyStatus(state, h.id);
		const p = levelProgress(state, h.id);
		const head = `${h.icon} ${h.name} · ${st.level} 级${st.name}`;
		return p ? progressRow(`${head} · 再练 ${st.next} 升级`, p.now, p.need, esc) : `<div class="mood-row"><span>${esc(head)}</span><b>满级</b></div>`;
	}).join('');
	return `<div class="card"><h3>爱好</h3>${rows}<p class="muted" style="margin-top:6px">每天第一次做熟练度 +${HOBBY.xpFirst}、进入心流；同一天再做只 +${HOBBY.xpRepeat}，乐趣递减。同好在场时一起做，加好感和社交。</p></div>`;
}

/** 收集册离下一份奖励还差几个；不发奖或已收齐返回空串 */
export function nextRewardText(c: CollectionView, got: readonly string[]): string {
	if (!c.reward || c.total === 0) return '';
	const half = Math.ceil(c.total / 2);
	if (!got.includes(`${c.id}:half`) && c.got < half) return `再收 ${half - c.got} 个拿一半奖励`;
	if (!got.includes(`${c.id}:full`) && c.got < c.total) return `再收 ${c.total - c.got} 个收齐`;
	return '';
}

/** 收集册每一册标题下的进度条（带下一份奖励提示） */
export function collectionBar(c: CollectionView, got: readonly string[], esc: Esc): string {
	const next = nextRewardText(c, got);
	return progressRow(`${c.got}/${c.total}${next ? ' · ' + next : c.got >= c.total ? ' · 已收齐' : ''}`, c.got, c.total, esc);
}
