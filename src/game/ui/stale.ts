// 页面比服务端旧的兜底（save4）：服务器发来的存档里有这版页面不认识的事件或地点。
// 服务端回复前已用自己的数据表清洗过，回复里的 pending 和 loc 一定是服务端认识的；
// 页面不认识，只能是页面旧（反过来页面新、服务端旧不会误报：服务端先把自己不认识的清掉了）。

/**
 * 判断页面是不是比服务端旧。raw 是服务器发来的原始存档，clean 是本页清洗后的结果。
 * - 'event'：有待处理事件但这版页面不认识，被清成了 null。服务端仍拦着所有动作，页面上出不了事件卡，玩家卡住
 * - 'loc'：所在地点这版页面不认识（清洗时挪回了出生点），不拦动作
 * - null：没发现旧；坏数据（eventId 不是字符串、空串）不算旧页面
 */
export function pageStale(raw: unknown, clean: { pending: unknown } | null, knownLocs: ReadonlySet<string>): 'event' | 'loc' | null {
	if (!clean || !raw || typeof raw !== 'object') return null;
	const r = raw as { pending?: unknown; loc?: unknown };
	const ev = r.pending && typeof r.pending === 'object' ? (r.pending as { eventId?: unknown }).eventId : undefined;
	if (typeof ev === 'string' && ev && clean.pending === null) return 'event';
	return typeof r.loc === 'string' && !!r.loc && !knownLocs.has(r.loc) ? 'loc' : null;
}

/** 「游戏更新了」提示卡（画在事件弹窗里）。blocked：卡在不认识的事件上，什么都做不了 */
export function staleHtml(blocked: boolean): string {
	return `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="ev-title"><div class="ev-hero"><h2 id="ev-title">游戏更新了</h2></div>
		<div class="ev-body"><p>这个页面还是旧版本，${blocked ? '有新内容显示不出来，现在做不了事' : '有新地点显示不出来'}。进度都存在服务器上，刷新不会丢。</p>
		<button class="primary" data-stale-reload>刷新页面</button> <button data-stale-later>稍后</button></div></div>`;
}
