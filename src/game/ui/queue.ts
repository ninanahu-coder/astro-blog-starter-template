// 离线排队（第 33 轮）：断网时点的动作先记在本机，联网后按顺序交给服务器结算。服务器仍然是唯一裁判：
// 补交时每个动作照常用最新存档版本提交，哪个没通过（钱不够、出了事件要先处理、时间不对……）就停下，后面的全部取消并告诉玩家。
// 只排「自己一个人、不看真实位置和真实时间、不是大笔买卖」的动作；看真实位置的、跟别的玩家有关的、买房买车这类大决定不排。

import { parseAction, type GameAction } from '../core/action-parse.ts';

export const QUEUE_KEY = 'earth.queue.v1';
/** 最多排几个：断网时连点一串，补交时前面一个失败后面全取消，排太多没意义 */
export const QUEUE_MAX = 5;
/** 排队超过这么久（现实时间）就不再补交：一天前点的事，现在的情况多半已经变了 */
export const QUEUE_TTL_MS = 24 * 60 * 60 * 1000;
/** 现实时间戳允许比现在超前这么多（手机时钟不准） */
const FUTURE_SLACK_MS = 60_000;
const LABEL_MAX = 40;

/** 动作编号：发出前生成，排队时一起存下，重交沿用同一个（服务器按它去重，见 world.ts 的 act） */
export interface Queued { act: GameAction; at: number; label: string; op: string }
/** 动作编号的格式（和服务器一致） */
export const isOpId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9]{8,32}$/.test(v);
/** 生成动作编号：16 位十六进制。bytes 由页面用 crypto.getRandomValues 给 */
export const opId = (bytes: Uint8Array) => [...bytes.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** 能不能排队 */
export function queueable(a: GameAction): boolean {
	switch (a.t) {
		case 'activity':
		case 'use':
		case 'travel':
		case 'fish':
		case 'photo':
			return true;
		case 'home':
			return a.op === 'sleep' || a.op === 'nap' || a.op === 'relax' || (a.op === 'cook' && !a.buy); // 买齐再做要花钱买菜，在线确认
		case 'job':
			return a.op === 'work';
		case 'npc':
			return a.act === 'chat' || a.act === 'help';
		default:
			return false; // gps / venue 看真实位置；event 要先看服务器出了什么事件；买卖、租房、课程等大决定要在线确认
	}
}

/** 名字查表（页面传进来：活动、地点、物品、NPC 的显示名） */
export interface Names { activity(id: string): string | undefined; loc(id: string): string | undefined; item(id: string): string | undefined; npc(id: string): string | undefined }

/** 排队列表里显示的一句话 */
export function actLabel(a: GameAction, n: Names): string {
	switch (a.t) {
		case 'activity': return n.activity(a.id) ?? '做一件事';
		case 'use': return `用${n.item(a.item) ?? '物品'}`;
		case 'travel': return `去${n.loc(a.to) ?? '别处'}`;
		case 'fish': return '钓鱼';
		case 'photo': return '拍照';
		case 'home': return ({ sleep: '在家睡觉', nap: '在家补觉', cook: '在家做饭', relax: '在家休息' } as Record<string, string>)[a.op] ?? '在家';
		case 'job': return '上班';
		case 'npc': return `${a.act === 'help' ? '帮' : '找'}${n.npc(a.npc) ?? '熟人'}${a.act === 'help' ? '个忙' : '聊天'}`;
		default: return '动作';
	}
}

/** 加一个；排满或这个动作不能排时返回 null（原列表不变） */
export function enqueue(q: Queued[], a: GameAction, label: string, now: number, op: string): Queued[] | null {
	if (!queueable(a) || q.length >= QUEUE_MAX || !isOpId(op)) return null;
	return [...q, { act: a, at: now, label: label.slice(0, LABEL_MAX), op }];
}

/**
 * 从本机存储读出排队列表（不可信）：必须是这个角色的；每个动作重新过一遍网络输入校验和排队白名单；
 * 时间戳在未来或已经过期的丢掉。expired 是因为过期丢掉的个数（要告诉玩家）。
 */
export function parseQueue(raw: string | null, id: string, now: number): { items: Queued[]; expired: number } {
	let o: unknown = null;
	try { o = raw ? JSON.parse(raw) : null; } catch {}
	if (!o || typeof o !== 'object' || Array.isArray(o) || !Object.hasOwn(o, 'id') || (o as { id: unknown }).id !== id) return { items: [], expired: 0 };
	const list = Object.hasOwn(o, 'items') ? (o as { items: unknown }).items : null;
	if (!Array.isArray(list)) return { items: [], expired: 0 };
	const items: Queued[] = [];
	let expired = 0;
	// 最多看前 50 条（坏数据再长也不多花时间），留下前 5 个合法的
	for (const it of list.slice(0, 50)) {
		if (items.length >= QUEUE_MAX) break;
		if (!it || typeof it !== 'object' || Array.isArray(it)) continue;
		const own = (k: string) => (Object.hasOwn(it, k) ? (it as Record<string, unknown>)[k] : undefined);
		const act = parseAction(own('act'));
		const at = own('at');
		const label = own('label');
		const op = own('op');
		if (!act || !queueable(act) || !isOpId(op) || typeof at !== 'number' || !Number.isFinite(at) || at > now + FUTURE_SLACK_MS) continue;
		if (now - at > QUEUE_TTL_MS) { expired++; continue; }
		items.push({ act, at, label: typeof label === 'string' && label ? label.slice(0, LABEL_MAX) : '动作', op });
	}
	return { items, expired };
}

// ---------- 服务器出错（回了 5xx 而且不是 JSON：发版瞬间、存储抖动、边缘节点的错误页）----------
// 以前这种回复和断网分不开：动作进排队，补交时又是同样的错，队头一直留着，别的动作最长被挡 24 小时。
// 现在单独归一类：直接点的动作不排队；补交遇到它先留着（多半是瞬时的，同一个编号重交不会做两遍），
// 同一个队头隔开时间交了几次、拖了几分钟还是出错才放弃。
export const SRV_ERR_MSG = '服务器出错了，过一会儿再试';
/** 同一个排队动作遇到服务器出错，最多留着再交这么多次，再出错（且已拖够久）才放弃 */
export const SRV_ERR_MAX = 2;
/** 上次出错后这么久之内不再补交、也不计数：发版瞬间连点几下不会把次数耗光 */
export const SRV_ERR_GAP_MS = 30_000;
/** 从第一次出错算起至少拖这么久才放弃 */
export const SRV_ERR_GIVE_UP_MS = 120_000;
export class SrvError extends Error {
	status: number;
	constructor(status: number) { super('srv'); this.status = status; }
}
/** 读回复：只有「状态 ≥500 且读不成 JSON」算服务器出错；别的读不成（断流、wifi 登录页）原样抛出，照旧按离线处理 */
export async function readReply(res: { status: number; json(): Promise<unknown> }): Promise<any> {
	try { return await res.json(); }
	catch (e) { throw res.status >= 500 ? new SrvError(res.status) : e; }
}
/** 队头连续遇到服务器出错的记录（只在内存里，刷新页面重置） */
export interface SrvErr { op: string; n: number; first: number; last: number }
export const SRV_ERR_NONE: SrvErr = { op: '', n: 0, first: 0, last: 0 };
/** 这个队头刚出过错，还没到再试的时候（时钟往回拨了就不等） */
export const srvErrWait = (s: SrvErr, op: string, now: number) => s.n > 0 && s.op === op && now >= s.last && now - s.last < SRV_ERR_GAP_MS;

export interface FlushStep {
	queue: Queued[]; srvErr: SrvErr; retriedOp: string;
	/** 这一轮补交到此为止 */
	stop: boolean;
	/** 队头留着的原因（没留就是 null） */
	why: 'offline' | 'error' | null;
	done: number; retried: number; cancelled: number; failed?: { label: string; msg: string };
}
/**
 * 补交时队头拿到一次结果后怎么办（页面的 flushQueue 只管发请求和套用这里的返回值）：
 * skip / offline 留着下次；conflict 第一次用同一个编号重交；ok 去掉队头接着交；
 * error 见上面的说明；其余（fail、第二次 conflict、放弃的 error）去掉队头并取消后面全部。
 */
export function flushStep(queue: Queued[], r: { kind: string; msg?: string }, ctx: { srvErr: SrvErr; retriedOp: string }, now: number): FlushStep {
	const it = queue[0];
	const keep: FlushStep = { queue, srvErr: ctx.srvErr, retriedOp: ctx.retriedOp, stop: true, why: null, done: 0, retried: 0, cancelled: 0 };
	if (!it || r.kind === 'skip') return keep;
	if (r.kind === 'offline') return { ...keep, why: 'offline' };
	if (r.kind === 'error') {
		const p = ctx.srvErr;
		const same = p.n > 0 && p.op === it.op;
		const e: SrvErr = { op: it.op, n: same ? p.n + 1 : 1, first: same && now >= p.first ? p.first : now, last: now };
		if (e.n <= SRV_ERR_MAX || now - e.first < SRV_ERR_GIVE_UP_MS) return { ...keep, srvErr: e, why: 'error' };
	}
	// 版本冲突：冲突的回复已经带回最新存档，用同一个动作编号按新版本重交一次；同一个动作再冲突才算没通过
	if (r.kind === 'conflict' && ctx.retriedOp !== it.op) return { ...keep, stop: false, retriedOp: it.op, retried: 1 };
	const rest = queue.slice(1);
	if (r.kind === 'ok') return { ...keep, queue: rest, srvErr: SRV_ERR_NONE, stop: false, done: 1 };
	return { ...keep, queue: [], srvErr: SRV_ERR_NONE, failed: { label: it.label, msg: r.msg ?? '' }, cancelled: rest.length };
}

export const queueJson = (id: string, items: Queued[]) => JSON.stringify({ id, items });

/** 补交结束后的一句话：交了几个；哪个没通过、为什么；后面取消了几个 */
export function flushSummary(r: { done: number; failed?: { label: string; msg: string }; cancelled: number; expired: number; retried?: number }): string {
	const parts: string[] = [];
	if (r.done) parts.push(`补交了 ${r.done} 个排队的动作`);
	// 补交途中另一台设备也动过存档：按最新进度重交了（第 50 批），告诉玩家结果可能和离线时预想的不一样
	if (r.retried) parts.push(`期间另一台设备也有操作，${r.retried} 个已按最新进度重交`);
	if (r.failed) parts.push(`「${r.failed.label}」没成功：${r.failed.msg || '服务器没通过'}`);
	if (r.cancelled) parts.push(`后面 ${r.cancelled} 个已取消`);
	if (r.expired) parts.push(`${r.expired} 个排队超过一天，已取消`);
	return parts.join('；');
}
