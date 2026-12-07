// 到达时的小知识提示（玩法见 docs/earth-game/things-to-do-r2.md「当地人才知道」）：
// 小知识按到访次数解锁（core/engine.ts placeFacts：第 n 次来解锁第 n 条）；「当地人才知道」按到访次数加闲聊听来的条数解锁（localTipCount）。
// 这次会话里此刻所在地点的到访次数涨了、正好解锁了新的一条，弹一句；两组都有新的时先弹「当地人才知道」，小知识在卡里看得到。
// 闲聊听来的不弹：聊天结果里已经写了那一条。
// 不存本机：基线是内存里记的「上次看到的到访次数」。刚打开页面、换了存档时只记基线不弹，免得一打开就把旧的弹一遍。
import { localTipCount } from '../core/engine.ts';
import type { PlayerState } from '../core/types.ts';
import { FACTS, LOCAL_TIPS, type PlaceFact } from '../data/facts.ts';

export interface FactBase { id: string; visited: Record<string, number>; tipsHeard?: Record<string, number> }
export interface FactToast { loc: string; index: number; fact: PlaceFact; total: number; local: boolean }

/** 记下当前存档的到访次数，作为下次比较的基线 */
export const factBase = (s: PlayerState): FactBase => ({ id: s.id, visited: { ...s.visited }, tipsHeard: { ...s.tipsHeard } });

/**
 * 和基线比：此刻所在地点的到访次数涨了、新解锁的那条存在，返回它；否则 null。
 * 基线为空或属于别的存档时返回 null（调用方随后用 factBase 重记基线）。
 */
export function newFact(base: FactBase | null, s: PlayerState): FactToast | null {
	if (!base || base.id !== s.id) return null;
	const n = s.visited[s.loc] ?? 0;
	if (n <= (base.visited[s.loc] ?? 0)) return null;
	// 当地人才知道：这次到访让解锁条数涨了（之前听人讲过的不算新的），弹刚解锁的那条
	const tips = LOCAL_TIPS[s.loc] ?? [];
	const now = localTipCount(s, s.loc);
	if (now > localTipCount({ ...s, visited: base.visited, tipsHeard: base.tipsHeard ?? {} }, s.loc)) return { loc: s.loc, index: now - 1, fact: tips[now - 1], total: tips.length, local: true };
	const facts = FACTS[s.loc] ?? [];
	const fact = facts[n - 1];
	return fact ? { loc: s.loc, index: n - 1, fact, total: facts.length, local: false } : null;
}

export const factToastText = (t: FactToast, locName: string) =>
	`📖 ${t.local ? '当地人才知道' : '小知识'} · ${locName}（${t.index + 1}/${t.total}）：${t.fact.text}`;
