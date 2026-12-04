// 离线排队（第 33 轮）：白名单、上限、本机数据当不可信输入清洗、过期、提示文字
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GameAction } from '../../src/game/core/actions.ts';
import { readFileSync } from 'node:fs';
import { actLabel, enqueue, flushStep, flushSummary, isOpId, opId, parseQueue, QUEUE_MAX, QUEUE_TTL_MS, queueable, queueJson, readReply, SRV_ERR_GAP_MS, SRV_ERR_GIVE_UP_MS, SRV_ERR_MAX, SRV_ERR_MSG, SRV_ERR_NONE, SrvError, srvErrWait, type Queued, type SrvErr } from '../../src/game/ui/queue.ts';

const names = { activity: (id: string) => (id === 'jog' ? '晨跑' : undefined), loc: (id: string) => (id === 'perth' ? '珀斯' : undefined), item: () => '雨衣', npc: () => '米娅' };
const NOW = 1_800_000_000_000;
const OP = '0123456789abcdef';

test('白名单：一个人做的日常动作能排；看真实位置、看事件、大笔买卖不排', () => {
	const yes: GameAction[] = [{ t: 'activity', id: 'jog' }, { t: 'use', item: 'x' }, { t: 'travel', to: 'perth', mode: 'road' }, { t: 'fish' }, { t: 'photo' }, { t: 'home', op: 'sleep' }, { t: 'job', op: 'work' }, { t: 'npc', npc: 'mia', act: 'chat' }];
	const no: GameAction[] = [{ t: 'gps', lat: 0, lon: 0 }, { t: 'event', choice: 0 }, { t: 'buy', item: 'x' }, { t: 'home', op: 'rent', home: 'x' }, { t: 'job', op: 'quit' }, { t: 'npc', npc: 'mia', act: 'gift', item: 'x' }, { t: 'property', op: 'buy', id: 'x', loan: true }, { t: 'vehicle', op: 'sell' }, { t: 'course', id: 'x' }, { t: 'venue', venue: 'x', op: 'eat' as never, lat: 0, lon: 0, acc: 5 }];
	for (const a of yes) assert.equal(queueable(a), true, JSON.stringify(a));
	for (const a of no) assert.equal(queueable(a), false, JSON.stringify(a));
});

test('排队：最多 5 个，不能排的返回 null，原列表不变', () => {
	let q = enqueue([], { t: 'activity', id: 'jog' }, '晨跑', NOW, OP)!;
	assert.equal(q.length, 1);
	assert.equal(enqueue(q, { t: 'gps', lat: 0, lon: 0 }, 'x', NOW, OP), null);
	for (let i = 1; i < QUEUE_MAX; i++) q = enqueue(q, { t: 'fish' }, '钓鱼', NOW, OP)!;
	assert.equal(q.length, QUEUE_MAX);
	assert.equal(enqueue(q, { t: 'fish' }, '钓鱼', NOW, OP), null, '排满了');
	assert.equal(enqueue([], { t: 'fish' }, 'x'.repeat(100), NOW, OP)![0].label.length, 40, '名字截短');
});

test('读本机：只认这个角色的；动作重新校验；未来的、坏的丢掉，过期的计数', () => {
	const good = { act: { t: 'activity', id: 'jog' }, at: NOW - 1000, label: '晨跑', op: OP };
	assert.deepEqual(parseQueue(queueJson('p1', [good as never]), 'p1', NOW).items, [good]);
	assert.deepEqual(parseQueue(queueJson('p1', [good as never]), 'p2', NOW).items, [], '别的角色的不认');
	for (const raw of [null, '', '{', '[]', '"x"', JSON.stringify({ id: 'p1' }), JSON.stringify({ id: 'p1', items: {} }), JSON.stringify(Object.create({ id: 'p1', items: [good] }))]) {
		assert.deepEqual(parseQueue(raw, 'p1', NOW).items, [], String(raw));
	}
	const mixed = [
		good,
		{ ...good, act: { t: 'gps', lat: 0, lon: 0 } }, // 不在白名单
		{ ...good, act: { t: 'activity', id: '<script>' } }, // 网络输入校验不过
		{ ...good, at: NOW + 3_600_000 }, // 未来
		{ ...good, at: 'x' },
		{ ...good, at: NOW - QUEUE_TTL_MS - 1 }, // 过期
		{ ...good, label: 42 }, // 名字坏了用默认
		{ ...good, op: undefined }, // 没有动作编号：补交时服务器没法去重，丢掉
		{ ...good, op: 'X<1>' },
		null, [], 'junk',
	];
	const r = parseQueue(JSON.stringify({ id: 'p1', items: mixed }), 'p1', NOW);
	assert.equal(r.expired, 1);
	assert.deepEqual(r.items.map((i) => i.label), ['晨跑', '动作']);
	// 存了超过上限的也只读前 5 个
	assert.equal(parseQueue(queueJson('p1', Array(9).fill(good)), 'p1', NOW).items.length, QUEUE_MAX);
});

test('名字和汇总', () => {
	assert.equal(actLabel({ t: 'activity', id: 'jog' }, names), '晨跑');
	assert.equal(actLabel({ t: 'activity', id: 'nope' }, names), '做一件事');
	assert.equal(actLabel({ t: 'travel', to: 'perth', mode: 'road' }, names), '去珀斯');
	assert.equal(actLabel({ t: 'npc', npc: 'mia', act: 'help' }, names), '帮米娅个忙');
	assert.equal(actLabel({ t: 'home', op: 'sleep' }, names), '在家睡觉');
	assert.equal(flushSummary({ done: 2, cancelled: 0, expired: 0 }), '补交了 2 个排队的动作');
	assert.equal(flushSummary({ done: 1, failed: { label: '晨跑', msg: '太累了' }, cancelled: 2, expired: 1 }), '补交了 1 个排队的动作；「晨跑」没成功：太累了；后面 2 个已取消；1 个排队超过一天，已取消');
	assert.equal(flushSummary({ done: 0, cancelled: 0, expired: 0 }), '');
});

test('动作编号：随机字节变成 16 位十六进制；格式不对的排不进去（第 7 批审查问题 1）', () => {
	assert.equal(opId(new Uint8Array([0, 1, 2, 254, 255, 16, 32, 64, 9])), '000102feff102040');
	assert.ok(isOpId(opId(new Uint8Array(8))));
	for (const bad of [undefined, '', 'short', 'A'.repeat(16), 'x'.repeat(33), 42, '0123456789abcde!']) assert.equal(isOpId(bad), false, String(bad));
	assert.equal(enqueue([], { t: 'fish' }, '钓鱼', NOW, 'bad'), null);
	assert.equal(enqueue([], { t: 'fish' }, '钓鱼', NOW, OP)![0].op, OP, '排队时记下编号');
});

// ---------- 服务器出错（5xx 且不是 JSON）不再当成离线 ----------
const badJson = async () => { throw new SyntaxError('x'); };

test('读回复：只有 5xx 且读不成 JSON 才算服务器出错', async () => {
	await assert.rejects(readReply({ status: 500, json: badJson }), (e: unknown) => e instanceof SrvError && e.status === 500);
	await assert.rejects(readReply({ status: 503, json: badJson }), (e: unknown) => e instanceof SrvError && e.status === 503);
	// 断流、车站 wifi 登录页（200 + HTML）：照旧按离线，原样抛出
	await assert.rejects(readReply({ status: 200, json: badJson }), (e: unknown) => e instanceof SyntaxError && !(e instanceof SrvError));
	await assert.rejects(readReply({ status: 404, json: badJson }), (e: unknown) => !(e instanceof SrvError));
	// 本来就是 JSON 的 500（比如存档损坏）：原样返回，走页面现有的 !data.ok
	assert.deepEqual(await readReply({ status: 500, json: async () => ({ ok: false, corrupt: true }) }), { ok: false, corrupt: true });
});

const qOf = (...ops: string[]): Queued[] => ops.map((op, i) => ({ act: { t: 'fish' }, at: NOW, label: `动作${i + 1}`, op }));
const OP2 = 'fedcba9876543210';
/** 和页面 flushQueue 的循环同一个形状：每一轮喂一批结果，按 flushStep 的返回值走；返回这一轮之后的队列、计数和汇总 */
function run(queue: Queued[], srvErr: SrvErr, now: number, kinds: string[]) {
	let retriedOp = '', done = 0, retried = 0, cancelled = 0, sent = 0;
	let failed: { label: string; msg: string } | undefined;
	let why: string | null = null;
	while (queue.length) {
		if (srvErrWait(srvErr, queue[0].op, now)) { why = 'error'; break; }
		const kind = kinds[sent++] ?? 'ok';
		const s = flushStep(queue, { kind, msg: kind === 'error' ? SRV_ERR_MSG : kind === 'fail' ? '钱不够' : '' }, { srvErr, retriedOp }, now);
		queue = s.queue; srvErr = s.srvErr; retriedOp = s.retriedOp; why = s.why;
		done += s.done; retried += s.retried; cancelled += s.cancelled;
		if (s.failed) failed = s.failed;
		if (s.stop) break;
	}
	return { queue, srvErr, why, done, retried, cancelled, failed, sent };
}

test('补交一步：原有规则不变（断网留着、冲突重交一次、成功接着交、失败取消后面）', () => {
	const q = qOf(OP, OP2, 'aaaaaaaaaaaaaaaa');
	let r = run(q, SRV_ERR_NONE, NOW, ['offline']);
	assert.deepEqual([r.queue.length, r.why, r.done, r.failed], [3, 'offline', 0, undefined]);
	r = run(q, SRV_ERR_NONE, NOW, ['skip']);
	assert.deepEqual([r.queue.length, r.why], [3, null]);
	r = run(q, SRV_ERR_NONE, NOW, ['ok', 'ok', 'ok']);
	assert.deepEqual([r.queue.length, r.done, r.cancelled, r.why], [0, 3, 0, null]);
	r = run(q, SRV_ERR_NONE, NOW, ['ok', 'fail']);
	assert.deepEqual([r.queue.length, r.done, r.cancelled, r.failed], [0, 1, 1, { label: '动作2', msg: '钱不够' }]);
	// 冲突：同一个编号重交一次就过；连着冲突两次才算没通过
	r = run(q, SRV_ERR_NONE, NOW, ['conflict', 'ok', 'ok', 'ok']);
	assert.deepEqual([r.done, r.retried, r.sent, r.failed], [3, 1, 4, undefined]);
	r = run(q, SRV_ERR_NONE, NOW, ['conflict', 'conflict']);
	assert.deepEqual([r.queue.length, r.retried, r.cancelled, r.failed?.label], [0, 1, 2, '动作1']);
	assert.equal(flushStep([], { kind: 'ok' }, { srvErr: SRV_ERR_NONE, retriedOp: '' }, NOW).stop, true, '空队列不出错');
});

test('补交遇到服务器出错：先留着；刚出过错不再发；隔开时间出错满次数且拖够久才放弃', () => {
	const q = qOf(OP, OP2);
	// 第一次：留着，不取消，记一次
	let r = run(q, SRV_ERR_NONE, NOW, ['error']);
	assert.deepEqual([r.queue, r.why, r.failed, r.cancelled, r.sent], [q, 'error', undefined, 0, 1]);
	assert.deepEqual(r.srvErr, { op: OP, n: 1, first: NOW, last: NOW });
	// 30 秒内再触发多少次都不发请求、不计数（发版瞬间连点不会丢排队）
	for (const dt of [0, 1000, SRV_ERR_GAP_MS - 1]) {
		const w = run(r.queue, r.srvErr, NOW + dt, ['error']);
		assert.deepEqual([w.sent, w.why, w.queue.length, w.srvErr], [0, 'error', 2, r.srvErr], `dt=${dt}`);
	}
	// 服务器恢复了：同一个编号补交成功，计数清零，后面的接着交
	const okAfter = run(r.queue, r.srvErr, NOW + SRV_ERR_GAP_MS, ['ok', 'ok']);
	assert.deepEqual([okAfter.done, okAfter.queue.length, okAfter.srvErr, okAfter.why], [2, 0, SRV_ERR_NONE, null]);
	// 一直出错：隔够 30 秒各再交一次，第 3 次时还没拖够久，继续留着
	let t = NOW;
	for (let i = 2; i <= SRV_ERR_MAX + 1; i++) {
		t += SRV_ERR_GAP_MS;
		r = run(r.queue, r.srvErr, t, ['error']);
		assert.deepEqual([r.sent, r.srvErr.n, r.srvErr.first, r.queue.length, r.why], [1, i, NOW, 2, 'error'], `第 ${i} 次`);
	}
	assert.ok(t - NOW < SRV_ERR_GIVE_UP_MS);
	// 次数够了、也拖够久了：放弃队头，后面取消，说清原因；计数清零
	r = run(r.queue, r.srvErr, NOW + SRV_ERR_GIVE_UP_MS, ['error']);
	assert.deepEqual([r.queue, r.cancelled, r.failed, r.srvErr, r.why], [[], 1, { label: '动作1', msg: SRV_ERR_MSG }, SRV_ERR_NONE, null]);
	assert.equal(flushSummary({ done: r.done, failed: r.failed, cancelled: r.cancelled, expired: 0 }), `「动作1」没成功：${SRV_ERR_MSG}；后面 1 个已取消`);
});

test('服务器出错的计数：拖得久但次数不够不放弃；有界；换了队头重新计；时钟回拨不卡住', () => {
	const q = qOf(OP, OP2);
	// 只出过 1 次错，隔了一小时再出错：这是第 2 次，不放弃
	let r = run(q, { op: OP, n: 1, first: NOW, last: NOW }, NOW + 3_600_000, ['error']);
	assert.deepEqual([r.queue.length, r.srvErr.n, r.why], [2, 2, 'error']);
	// 一直出错、每 30 秒触发一次：有限次请求内一定放弃（不会像以前那样挡 24 小时）
	let s = { queue: q, srvErr: SRV_ERR_NONE as SrvErr };
	let sent = 0, t = NOW;
	for (; s.queue.length && sent < 50; t += SRV_ERR_GAP_MS) { const x = run(s.queue, s.srvErr, t, ['error']); sent += x.sent; s = x; }
	assert.equal(s.queue.length, 0);
	assert.equal(sent, Math.max(SRV_ERR_MAX + 1, SRV_ERR_GIVE_UP_MS / SRV_ERR_GAP_MS + 1));
	// 记录是别的动作的（玩家清空后重排）：不等待，从 1 重新计
	const other = { op: 'bbbbbbbbbbbbbbbb', n: 9, first: NOW - 9_000_000, last: NOW };
	assert.equal(srvErrWait(other, OP, NOW + 1), false);
	r = run(q, other, NOW + 1, ['error']);
	assert.deepEqual([r.queue.length, r.srvErr], [2, { op: OP, n: 1, first: NOW + 1, last: NOW + 1 }]);
	// 时钟往回拨：不等待；首次出错时间改记现在，不会因为算出负数永远不放弃
	const past = NOW - 5_000_000;
	assert.equal(srvErrWait({ op: OP, n: 1, first: NOW, last: NOW }, OP, past), false);
	r = run(q, { op: OP, n: 5, first: NOW, last: NOW }, past, ['error']);
	assert.deepEqual([r.queue.length, r.srvErr.first], [2, past]);
	r = run(r.queue, r.srvErr, past + SRV_ERR_GIVE_UP_MS, ['error']);
	assert.equal(r.queue.length, 0);
	assert.equal(srvErrWait(SRV_ERR_NONE, '', NOW), false);
});

test('页面接线：读回复、动作出错分类、补交循环都走 ui/queue.ts', () => {
	const src = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	const body = (from: string, to: string) => { const a = src.indexOf(from); const b = src.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return src.slice(a, b); };
	const api = body('async function api(body: unknown)', 'function adopt(');
	assert.ok(api.includes('await readReply(res)') && !api.includes('res.json()'), 'api() 用 readReply 读回复');
	const once = body('async function actOnce(', 'function ringChanges(');
	const i = once.indexOf('e instanceof SrvError'), j = once.indexOf("return { kind: 'error', msg: SRV_ERR_MSG }"), k = once.indexOf("return { kind: 'offline' }");
	assert.ok(i >= 0 && i < j && j < k, 'actOnce 先分出服务器出错，再按离线处理');
	const flush = body('async function flushQueue()', 'function queueCard()');
	// 循环里不再自己判断结果种类：全部交给 flushStep，返回值逐项套用
	for (const need of ["if (srvErrWait(srvErr, it.op, Date.now())) { flushStop = 'error'; break; }", 'flushStep(queue, r, { srvErr, retriedOp }, Date.now())', 'queue = s.queue;', 'srvErr = s.srvErr;', 'retriedOp = s.retriedOp;', 'flushStop = s.why;', 'done += s.done;', 'retried += s.retried;', 'cancelled += s.cancelled;', 'if (s.failed) failed = s.failed;', 'if (s.stop) break;'])
		assert.ok(flush.includes(need), need);
	assert.ok(!/r\.kind/.test(flush), 'flushQueue 里不该再有 r.kind 分支');
	assert.ok(flush.indexOf('srvErrWait(') < flush.indexOf('await actOnce('), '先看要不要等，再发请求');
	const act = body('async function act(a: GameAction)', 'type Sent =');
	const e1 = act.indexOf("flushStop === 'error'"), e2 = act.indexOf('queueUp(a, op)');
	assert.ok(e1 >= 0 && e1 < e2 && !/kind === 'error'\) return queueUp/.test(act), '服务器出错时新动作不排队');
});
