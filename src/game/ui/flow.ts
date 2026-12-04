// 交互顺手（v130）：页面上几处「说清楚现在怎么了、下一步怎么办」的判断，写成纯函数，页面和测试共用。
// 设计和取舍见 docs/earth-game/ux-p4.md。不读 DOM、不读时钟。

/** 顶栏同步点的五种状态。以前用正则猜文字，服务器出错、同步码失效时会显示成绿色「已同步」 */
export type SyncKind = 'pending' | 'ok' | 'offline' | 'error' | 'badkey';

/** 页面里 syncStatus 只有这几种写法（earth.astro 里每处赋值都对得上，tests/earth/flow.test.ts 核对）；认不出的当「同步中」，不当已同步 */
export function syncKindOf(status: string): SyncKind {
	if (status.startsWith('已同步')) return 'ok';
	if (status.startsWith('离线')) return 'offline';
	if (status.startsWith('同步码已失效')) return 'badkey';
	if (status.startsWith('服务器出错') || status.startsWith('同步失败')) return 'error';
	return 'pending';
}

/** 顶栏上显示的字（短）和颜色档 */
export function syncChip(kind: SyncKind): { text: string; tone: 'ok' | 'mid' | 'bad' | 'dim' } {
	switch (kind) {
		case 'ok': return { text: '已同步', tone: 'ok' };
		case 'offline': return { text: '离线', tone: 'dim' };
		case 'error': return { text: '服务器忙', tone: 'mid' };
		case 'badkey': return { text: '同步码失效', tone: 'bad' };
		default: return { text: '同步中', tone: 'dim' };
	}
}

/** 一条提示条的分量：失败原因、带按钮的（去领奖、去设置）比随手的通知重要 */
export interface ToastInfo { bad: boolean; go: boolean; low?: boolean }

/**
 * 新提示来了怎么办：show 立刻换上、wait 等当前这条显示够再出、drop 不出。
 * - 当前没有提示、或已经显示够时间（elapsed ≥ shownMs）：show；
 * - 当前是普通提示：show（后来的盖前面的，照旧）；
 * - 当前是失败原因或带按钮的（去领奖、去设置）、还没显示够：新的失败原因 show（更新的原因更要紧），
 *   随手的通知（聊天、表情、钉目标、每日奖励）drop，其余（成就之类）wait。
 */
export function toastDecision(cur: ToastInfo | null, next: ToastInfo, elapsedMs: number, shownMs: number): 'show' | 'wait' | 'drop' {
	if (!cur || elapsedMs >= shownMs) return 'show';
	if (!(cur.bad || cur.go)) return 'show';
	if (next.low) return 'drop';
	if (next.bad) return 'show';
	return 'wait';
}

/** 玩家在输入框里填的金额 / 天数：取消、填对、填错三种，填错时说清楚 */
export type Parsed = { ok: true; n: number } | { cancel: true } | { err: string };

/**
 * 解析 prompt() 的返回：null 是点了取消（不提示）；去掉 $、逗号（中英文）、空格后必须是正整数。
 * 「1.5k」「两千」这种不猜，提示写数字。min/max 只是前端提示，真正的上下限以服务端为准。
 */
export function parseAmount(raw: string | null, opt: { min?: number; max?: number; what?: string; example?: number } = {}): Parsed {
	if (raw === null) return { cancel: true };
	const s = raw.replace(/[$＄,，\s]/g, '');
	const what = opt.what ?? '金额';
	const eg = opt.example ?? 500;
	if (!s) return { err: `${what}要写数字，比如 ${eg}` };
	if (!/^\d+(\.\d+)?$/.test(s)) return { err: `${what}要写数字，比如 ${eg}（不用写单位）` };
	const n = Math.floor(Number(s));
	const min = opt.min ?? 1;
	if (!Number.isFinite(n) || n < min) return { err: `${what}至少是 ${min}` };
	if (opt.max !== undefined && n > opt.max) return { err: `${what}要在 ${min}–${opt.max} 之间` };
	return { ok: true, n };
}

/** 定位失败的说法（GeolocationPositionError.code：1 没允许、2 拿不到位置、3 超时） */
export function geoErrText(code: number | undefined): string {
	if (code === 1) return '没有定位权限：在手机的系统设置里允许浏览器使用定位，再点一次';
	if (code === 2) return '这会儿拿不到位置，走到开阔的地方或打开 Wi-Fi 再试';
	if (code === 3) return '定位超时了，再点一次试试';
	return '定位没成功，再点一次试试';
}

/** 动作提交等多久算慢：超过这个时间按断网处理，能排队的进排队（同一个动作编号，服务端不会结算两遍） */
export const ACT_TIMEOUT_MS = 12_000;
/** 提交多久还没回来时说一声「网络有点慢」 */
export const SLOW_NOTE_MS = 5_000;

/**
 * 一组按钮下面的一行原因（v130）：按钮禁用时原因以前只写在 title 里，手机上看不到。
 * 去重后用「；」连起来；都没有原因返回空串。插入前一律过 esc。
 */
export function whyLine(reasons: readonly (string | undefined | null | false)[], esc: (s: unknown) => string): string {
	const list = [...new Set(reasons.filter((r): r is string => typeof r === 'string' && r.trim() !== ''))];
	return list.length ? `<small class="muted why">${esc(list.join('；'))}</small>` : '';
}

/**
 * 提示条的等候队（v130）：已经排着同一句的不重复排；超过 cap 条先丢最早的普通提示（失败原因、带按钮的留着），
 * 都是重要的才丢最早的那条。返回新数组，不改原数组。
 */
export function waitPush<T extends { msg: string; bad: boolean; go?: unknown }>(list: readonly T[], item: T, cap: number): T[] {
	if (list.some((w) => w.msg === item.msg)) return [...list];
	const out = [...list, item];
	while (out.length > cap) {
		const i = out.findIndex((w) => !w.bad && !w.go);
		out.splice(i >= 0 ? i : 0, 1);
	}
	return out;
}

/**
 * 几个按钮各自的原因拼成一行（v130）：每条前面写按钮名（「做：缺 2 个鸡蛋」）；两个以上按钮原因都一样时只写一次、不加名字；
 * 和上面已经写过的总原因（shown）一样的不再重复。返回给 whyLine 的字符串列表。
 */
export function labeledWhy(pairs: readonly (readonly [string, string | undefined | null | false])[], shown?: string | null): string[] {
	const live = pairs.filter((p): p is readonly [string, string] => typeof p[1] === 'string' && p[1].trim() !== '' && p[1] !== shown);
	if (!live.length) return [];
	if (pairs.length === 1 || (live.length > 1 && live.every((p) => p[1] === live[0][1]))) return [live[0][1]];
	return live.map(([k, v]) => `${k}：${v}`);
}
