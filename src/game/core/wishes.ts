// 短期心愿的生成与完成判定。随机数来自 state.seed。
import { WISH_REWARD, WISHES, WISHES_PER_DAY } from '../data/wishes.ts';
import type { GameAction } from './actions.ts';
import { clamp100 } from './character.ts';
import { addLog, addMoodlet, rngRoll } from './engine.ts';
import { dayOf } from './time.ts';
import type { PlayerState, WishDef } from './types.ts';

export const getWish = (id: string): WishDef | undefined => WISHES.find((w) => w.id === id);

function eligible(state: PlayerState, w: WishDef): boolean {
	if (w.needs === 'job') return !!state.job;
	if (w.needs === 'home') return !!state.home;
	return true;
}

/** 进入新的一天时换一批心愿。原地修改传入的 state，调用方负责先复制 */
export function refreshWishes(state: PlayerState): boolean {
	const today = dayOf(state.clock);
	if (state.wishDay === today) return false;
	const pool = WISHES.filter((w) => eligible(state, w));
	const picked: string[] = [];
	while (picked.length < WISHES_PER_DAY && pool.length) {
		const i = Math.floor(rngRoll(state) * pool.length);
		picked.push(pool.splice(i, 1)[0].id);
	}
	state.wishes = picked;
	state.wishDay = today;
	return true;
}

const fishCount = (s: PlayerState) => Object.values(s.fish).reduce((a, b) => a + b, 0);

/** 这个动作是否满足某个心愿 */
export function wishMatches(w: WishDef, a: GameAction, before: PlayerState, after: PlayerState): boolean {
	if (a.t === 'venue') {
		if (!w.venue?.includes(a.op)) return false;
		// 上班：只有下班结算时实际算了一个班次才算，打上班卡、清卡、零工都不算。看 workDay 而不是 shifts：升职会把 shifts 清零
		return a.op !== 'work' || after.workDay !== before.workDay;
	}
	const d = w.done;
	switch (d.t) {
		case 'activity': return a.t === 'activity' && d.ids.includes(a.id);
		case 'npc': return a.t === 'npc' && d.acts.includes(a.act) && (!d.npc || a.npc === d.npc);
		case 'job': return a.t === 'job' && a.op === 'work';
		case 'home': return a.t === 'home' && d.ops.includes(a.op);
		case 'course': return a.t === 'course' || a.t === 'study'; // 学历课也算上课（v117：页面上两种按钮都叫「上课」）
		case 'experience': return a.t === 'experience';
		// 第二十六轮 A4：在超市买食材（grocery）也算「买东西」——主线「买一样用得上的东西」、支线「自己采购一次」都指向超市，
		// 以前只认小卖部的 buy，进了超市买菜反而不算。要真花了钱才算（买 0 件、全缺货不算）
		case 'buy': return a.t === 'buy' || (a.t === 'furniture' && a.op === 'buy') || (a.t === 'grocery' && after.cash < before.cash);
		// 真实定位抵达要算了到访才算（冷却内只换位置，GEO-1）
		case 'travel': return (a.t === 'travel' || (a.t === 'gps' && (after.visited[after.loc] ?? 0) > (before.visited[after.loc] ?? 0))) && after.loc !== before.loc;
		case 'newplace': return Object.keys(after.visited).length > Object.keys(before.visited).length;
		// v188：天气相册多一张（到一个地方赶上没拍过的天气）、完成一个摄影任务、摄影爱好在没拍过的地方出了作品，都算「拍一张没拍过的照片」
		case 'photo': return after.photos.length > before.photos.length || after.photoQuest > before.photoQuest
			|| Object.keys(after.hobby.works).length > Object.keys(before.hobby.works).length;
		case 'fish': return a.t === 'fish' && fishCount(after) > fishCount(before);
	}
}

/**
 * 成功的动作之后调用：结算达成的心愿，并在进入新的一天时换新。
 * 返回达成的心愿文字。原地修改 after。
 */
export function settleWishes(before: PlayerState, after: PlayerState, a: GameAction): string[] {
	const done: string[] = [];
	// 先按动作开始那天的心愿结算，再换新：跨午夜的动作也算数
	for (const id of [...after.wishes]) {
		const w = getWish(id);
		if (!w || !wishMatches(w, a, before, after)) continue;
		after.wishes = after.wishes.filter((x) => x !== id);
		after.needs.fun = clamp100(after.needs.fun + WISH_REWARD.fun);
		after.respect += WISH_REWARD.respect;
		addMoodlet(after, 'wish-done');
		addLog(after, `心愿达成：${w.text}。`);
		done.push(w.text);
	}
	refreshWishes(after);
	return done;
}
