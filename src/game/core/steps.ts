// 主线和支线共用的目标判定（第 28 批从 core/story.ts 抽出来）。纯函数，不用随机数。
// 目标分两种：状态目标（看存档现在的样子）和动作目标（这次动作算不算一次，规则同心愿）。
import { noVisaRoute, stepText, type StoryCheck, type StoryStep } from '../data/story.ts';
import type { GameAction } from './actions.ts';
import type { PlayerState } from './types.ts';
import { wishMatches } from './wishes.ts';
import { ORIGIN_CERTS } from '../data/origin-certs.ts';
import { paperDone } from './paperwork.ts';
import { visaKindNow } from './visa.ts';
import { SIDE_QUESTS, type SideQuest } from '../data/quests.ts';

export const stepNeed = (step: StoryStep): number => step.n ?? 1;

/** 来了以后新拿到的证书和学历（出身自带的不算，比如留学生带来的英语成绩） */
export const earnedCerts = (state: PlayerState): number => {
	const start = ORIGIN_CERTS[state.origin] ?? [];
	return state.certs.filter((c) => !start.includes(c)).length;
};

export { noVisaRoute, stepText };

/** 状态条件现在是否成立 */
export function checkMet(state: PlayerState, c: StoryCheck): boolean {
	switch (c.t) {
		case 'visited': return (state.visited[c.loc] ?? 0) > 0;
		case 'places': return Object.keys(state.visited).length >= c.n;
		case 'job': return !!state.job;
		case 'home': return !!state.home;
		case 'cash': return state.cash >= c.n;
		case 'friend': return Object.values(state.relations).some((r) => r.score >= c.score);
		case 'npc': return (state.relations[c.npc]?.score ?? 0) >= c.score;
		case 'chapter': return state.story.ch >= c.n;
		case 'side': return state.side.done.includes(c.id);
		case 'checkins': return state.checkins.length >= c.n;
		case 'dex': return state.dex.length >= c.n;
		case 'fishKinds': return Object.keys(state.fish).length >= c.n;
		case 'visa': {
			if (noVisaRoute(state)) return c.alt ? checkMet(state, c.alt) : true;
			const now = visaKindNow(state);
			return c.kinds.includes(now) || c.kinds.some((k) => state.visa.had.includes(k));
		}
		case 'property': return state.properties.length >= c.n;
		case 'cert': return (c.id === undefined || state.certs.includes(c.id)) && (c.n === undefined || earnedCerts(state) >= c.n);
		case 'shop': return !!state.biz?.shop || !!state.biz?.opened;
		case 'side-n': return state.side.done.length >= c.n;
		case 'career': return Math.max(state.job?.level ?? -1, ...Object.values(state.careerLevels ?? {})) >= c.level;
		case 'paper': return paperDone(state, c.id);
	}
}

/** 这次动作算不算这个动作目标的一次 */
export function stepActMatches(step: StoryStep, a: GameAction, before: PlayerState, after: PlayerState): boolean {
	if (!step.act) return false;
	if (step.at) {
		// 限定地点：真实地点动作不算（真实地点和游戏地点不是一回事），动作开始时得在这个地点
		if (a.t === 'venue' || before.loc !== step.at) return false;
	}
	return wishMatches({ id: step.id, text: step.text, done: step.act, venue: step.at ? undefined : step.venue }, a, before, after);
}

/**
 * 按这次动作推进一组目标，返回新的进度表（不改入参）。
 * countActs=false 时只看状态目标：比如支线刚在这次动作里解锁，这个动作不算进支线。
 */
export function advanceSteps(steps: StoryStep[], done: Record<string, number>, before: PlayerState, after: PlayerState, a: GameAction, countActs: boolean): Record<string, number> {
	const out = { ...done };
	for (const step of steps) {
		const got = out[step.id] ?? 0;
		const need = stepNeed(step);
		if (got >= need) continue;
		let next = got;
		if (step.state && checkMet(after, step.state)) next = need;
		else if (countActs && stepActMatches(step, a, before, after)) next = got + 1;
		if (next !== got) out[step.id] = Math.min(need, next);
	}
	return out;
}

export const stepsDone = (steps: StoryStep[], done: Record<string, number>): boolean => steps.every((s) => (done[s.id] ?? 0) >= stepNeed(s));

/** 进行中的支线：已经接下、还没做完的里面做得最多的（并列按数据表里的先后）；id 只看这一条。给「下一步」目标和回流卡片共用（第二十九轮 A12） */
export function activeSide(s: PlayerState, id?: string, quests: SideQuest[] = SIDE_QUESTS): { id: string; title: string; r: number; next: string } | undefined {
	let best: { id: string; title: string; r: number; next: string } | undefined;
	for (const q of quests) {
		if (id && q.id !== id) continue;
		if (s.side.done.includes(q.id) || !q.unlock.every((c) => checkMet(s, c))) continue;
		const cur = s.side.cur[q.id] ?? {};
		const rows = q.steps.map((st) => ({ st, got: Math.min(stepNeed(st), st.state && checkMet(s, st.state) ? stepNeed(st) : cur[st.id] ?? 0) }));
		const left = rows.find((x) => x.got < stepNeed(x.st));
		const r = rows.filter((x) => x.got >= stepNeed(x.st)).length / Math.max(1, q.steps.length);
		if (!best || r > best.r) best = { id: q.id, title: q.title, r, next: left ? `下一步：${stepText(s, left.st)}${stepNeed(left.st) > 1 ? `（${left.got}/${stepNeed(left.st)}）` : ''}` : '马上完成' };
	}
	return best;
}
