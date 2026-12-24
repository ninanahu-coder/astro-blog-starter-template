// 在线名单给每个连接看什么（v196，2026-12-24 同步性检查 SYNC-1）。
// 以前整个区域所有人的名字、头像和当前地点实时发给每个连接，包括没有存档的旁观连接和被屏蔽的人，
// 能对一个具名玩家逐地点记下上线时间和行踪（live-social.md §2.4：任何功能都不能让别人推出你在哪）。
// 现在：
// - 名字、头像、地点只给同一地点的人看；
// - 不在同一地点时，只有互相把对方列为「常遇见的人」（双方客户端各自发来 watch 名单，两边都有才算）才看得到对方在哪；
// - 屏蔽是双向的：我屏蔽了他，或者他屏蔽了我，都互相看不到；
// - 旁观连接（没有存档）只看得到自己和人数；
// - 其他地点一律只给人数（按玩家去重，不含自己）。

export interface Presence {
	id: string;
	name: string;
	avatar: string;
	loc: string;
}

export interface PeerConn {
	p: Presence;
	guest: boolean;
	mutes: ReadonlySet<string>;
	watch: ReadonlySet<string>;
}

export interface PeerView {
	players: Presence[];
	counts: Record<string, number>;
	total: number;
}

export const WATCH_MAX = 50;

/** 按玩家合并多设备连接：在场信息取最后一个连接（和以前的 roster 一致），屏蔽和关注取各连接的并集 */
function byPlayer(conns: readonly PeerConn[]) {
	const out = new Map<string, { p: Presence; guest: boolean; mutes: Set<string>; watch: Set<string> }>();
	for (const c of conns) {
		const cur = out.get(c.p.id);
		if (!cur) {
			out.set(c.p.id, { p: c.p, guest: c.guest, mutes: new Set(c.mutes), watch: c.guest ? new Set() : new Set(c.watch) });
			continue;
		}
		cur.p = c.p;
		cur.guest = cur.guest && c.guest;
		for (const x of c.mutes) cur.mutes.add(x);
		if (!c.guest) for (const x of c.watch) cur.watch.add(x);
	}
	return out;
}

/** 一个连接能看到的在线名单。纯函数：输入是区域里的全部连接和这个连接自己 */
export function peerView(conns: readonly PeerConn[], viewer: PeerConn): PeerView {
	const all = byPlayer(conns);
	const me = all.get(viewer.p.id) ?? { p: viewer.p, guest: viewer.guest, mutes: new Set(viewer.mutes), watch: new Set(viewer.watch) };
	const players: Presence[] = [];
	const counts: Record<string, number> = {};
	for (const [id, o] of all) {
		if (id === viewer.p.id) {
			players.push({ ...viewer.p });
			continue;
		}
		counts[o.p.loc] = (counts[o.p.loc] ?? 0) + 1;
		if (viewer.guest) continue;
		if (me.mutes.has(id) || o.mutes.has(viewer.p.id)) continue;
		const sameLoc = o.p.loc === viewer.p.loc;
		const mutual = !o.guest && me.watch.has(id) && o.watch.has(viewer.p.id);
		if (sameLoc || mutual) players.push({ ...o.p });
	}
	return { players, counts, total: all.size };
}
