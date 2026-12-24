// 屏蔽与举报（第 24 批）：纯函数规则、服务端的屏蔽 / 举报 / 自动隐藏 / 送礼拦截、在线频道的屏蔽和联系方式过滤
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { addReport, BLOCK_MAX, blockPlayer, EMOTE_CLIENT_PAD_MS, EMOTE_PAIR_MS, emoteGate, isBlocked, REPORT_HIDE_BY, REPORT_KEEP, REPORT_WINDOW_DAYS, REPORTS_PER_DAY, reportHidden, unblockPlayer, type ReportRec } from '../../src/game/core/safety.ts';
import { contactError } from '../../src/game/core/notes.ts';
import { createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { EarthWorld } from '../../src/game/server/world.ts';
import { WA, WORLD } from '../../src/game/data/wa.ts';
import { saleRange } from '../../src/game/core/trade.ts';

const hashOf = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 12);
const base = () => createCharacter({ id: 'safety-x', name: '甲', avatar: '🧑', origin: 'student', traits: [], region: 'wa', spawn: 'perth', seed: 1 });

test('屏蔽名单：加、去重、解除；不改入参；不能屏蔽自己；坏哈希不收；有上限', () => {
	const s = base();
	const h = 'abcdef012345';
	const b = blockPlayer(s, { hash: h, name: '乙', avatar: '😀' }, 100) as ReturnType<typeof base>;
	assert.ok(isBlocked(b, h));
	assert.ok(!isBlocked(s, h), '入参没被改');
	assert.equal(blockPlayer(b, { hash: h, name: '乙', avatar: '😀' }, 101), b, '重复屏蔽什么也不变');
	assert.equal(typeof blockPlayer(s, { hash: h, name: '乙', avatar: '' }, 1, h), 'string', '不能屏蔽自己');
	assert.equal(typeof blockPlayer(s, { hash: 'XYZ', name: '乙', avatar: '' }, 1), 'string');
	assert.ok(!isBlocked(unblockPlayer(b, h), h));
	assert.ok(isBlocked(b, h), '解除也不改入参');
	let full = s;
	for (let i = 0; i < BLOCK_MAX; i++) full = blockPlayer(full, { hash: i.toString(16).padStart(12, '0'), name: 'x', avatar: '' }, 1) as typeof s;
	assert.equal(Object.keys(full.blocked).length, BLOCK_MAX);
	assert.match(blockPlayer(full, { hash: 'ffffffffffff', name: 'x', avatar: '' }, 1) as string, /最多/);
	// 存档校验：坏键、超量丢掉，名字头像清洗
	const raw = { ...s, blocked: { ...full.blocked, ffffffffffff: { name: 'y', avatar: '', day: 1 }, bad: { name: 'z' }, abcdef012345: { name: '<b>', avatar: '<img>', day: 'x' } } };
	const clean = sanitizeState(raw, new Set(WORLD.locations.map((l) => l.id)))!;
	assert.ok(Object.keys(clean.blocked).length <= BLOCK_MAX);
	assert.ok(!('bad' in clean.blocked));
	for (const v of Object.values(clean.blocked)) assert.ok(!/[<>]/.test(v.name + v.avatar));
});

test('举报：同一人同一天对同一人只算一次；原话截断；最近 7 天 3 个不同的人举报才隐藏（窗口边界）', () => {
	const r = (by: string, day: number): ReportRec => ({ by, reason: 'spam', ctx: 'note', day, quote: 'x'.repeat(500) });
	const one = addReport([], r('aaaaaaaaaaaa', 100)) as ReportRec[];
	assert.equal(one[0].quote.length, 120);
	assert.equal(typeof addReport(one, r('aaaaaaaaaaaa', 100)), 'string', '同一天重复举报');
	assert.equal((addReport(one, r('aaaaaaaaaaaa', 101)) as ReportRec[]).length, 2, '第二天可以再报');
	assert.equal(REPORT_HIDE_BY, 3);
	const today = 200;
	const edge = today - REPORT_WINDOW_DAYS + 1; // 窗口里最早的一天
	const two = [r('aaaaaaaaaaaa', edge), r('bbbbbbbbbbbb', today), r('bbbbbbbbbbbb', today - 1)];
	assert.equal(reportHidden(two, today), false, '两个人举报三次也不隐藏');
	assert.equal(reportHidden([...two, r('cccccccccccc', today)], today), true, '第三个人');
	assert.equal(reportHidden([r('aaaaaaaaaaaa', edge - 1), two[1], r('cccccccccccc', today)], today), false, '窗口外的那次不算');
	assert.equal(reportHidden([r('aaaaaaaaaaaa', edge), two[1], r('cccccccccccc', today)], today), true, '窗口最早一天算');
	assert.equal(reportHidden(undefined, today), false);
});

test('举报：只有留言举报计入自动隐藏；举报人本身或聊天的照常记录但不计入', () => {
	const today = 200;
	const r = (by: string, ctx: ReportRec['ctx'], day = today): ReportRec => ({ by, reason: 'spam', ctx, day, quote: '' });
	const A = 'aaaaaaaaaaaa', B = 'bbbbbbbbbbbb', C = 'cccccccccccc';
	assert.equal(reportHidden([r(A, 'player'), r(B, 'chat'), r(C, 'player')], today), false, '3 个人都只举报了人或聊天');
	assert.equal(reportHidden([r(A, 'note'), r(B, 'note'), r(C, 'player')], today), false, '2 条留言举报加 1 条举报人');
	assert.equal(reportHidden([r(A, 'note'), r(B, 'note'), r(C, 'note')], today), true, '3 条留言举报');
	assert.equal(reportHidden([r(A, 'note'), r(B, 'note'), { ...r(C, 'note'), ctx: undefined } as never], today), false, '缺 ctx 的脏记录不计入');
});

test('举报记录上限：非留言举报挤不掉留言举报；全是留言举报时才丢最旧的留言举报', () => {
	const today = 200;
	const h = (i: number) => i.toString(16).padStart(12, '0');
	const r = (by: string, ctx: ReportRec['ctx'], day = today): ReportRec => ({ by, reason: 'spam', ctx, day, quote: '' });
	let list: ReportRec[] = [];
	for (let i = 0; i < 3; i++) list = addReport(list, r(h(i), 'note')) as ReportRec[];
	// 刷屏的人用小号往自己名下灌「举报这个人」，想把那 3 条留言举报挤出去
	for (let i = 3; i < REPORT_KEEP + 30; i++) list = addReport(list, r(h(i), i % 2 ? 'player' : 'chat')) as ReportRec[];
	assert.equal(list.length, REPORT_KEEP);
	assert.deepEqual(list.filter((x) => x.ctx === 'note').map((x) => x.by), [h(0), h(1), h(2)], '3 条留言举报都还在');
	assert.equal(reportHidden(list, today), true);
	assert.equal(list.at(-1)!.by, h(REPORT_KEEP + 29), '非留言举报之间仍是丢最旧的、留最新的');
	// 全是留言举报：丢最旧的留言举报
	let notes: ReportRec[] = [];
	for (let i = 0; i < REPORT_KEEP + 2; i++) notes = addReport(notes, r(h(i), 'note')) as ReportRec[];
	assert.equal(notes.length, REPORT_KEEP);
	assert.equal(notes[0].by, h(2));
	assert.equal(notes.at(-1)!.by, h(REPORT_KEEP + 1));
	// 列表已满且全是窗口内的留言举报：新来的举报一定留下（否则回了「举报收到了」却没落盘），挤掉最旧的一条留言举报
	const full = addReport(notes, r(h(999), 'player')) as ReportRec[];
	assert.equal(full.length, REPORT_KEEP);
	assert.equal(full.at(-1)!.by, h(999));
	assert.equal(full[0].by, h(3));
	assert.equal(typeof addReport(full, r(h(999), 'chat')), 'string', '同人同日去重仍然有效');
	// 已出统计窗口的旧记录先丢（不分 ctx）：很久以前的留言举报不能永久占满名额
	let old: ReportRec[] = [];
	for (let i = 0; i < REPORT_KEEP; i++) old = addReport(old, r(h(i), 'note', today - 300)) as ReportRec[];
	old = addReport(old, r(h(500), 'player', today - 1)) as ReportRec[];
	const kept = addReport(old, r(h(501), 'chat')) as ReportRec[];
	assert.equal(kept.length, REPORT_KEEP);
	assert.deepEqual(kept.slice(-2).map((x) => x.by), [h(500), h(501)], '丢的是出窗口的旧留言举报，不是窗口内的非留言举报');
	assert.equal(kept[0].by, h(2));
	// 窗口边界：窗口里最早一天的留言举报还在计数，不能当成出窗口先丢；再早一天的才是
	const edge = (day: number) => {
		const l: ReportRec[] = [];
		for (let i = 0; i < REPORT_KEEP - 1; i++) l.push(r(h(i), 'note', day));
		l.push(r(h(600), 'player', today - 1));
		return addReport(l, r(h(601), 'chat')) as ReportRec[];
	};
	assert.equal(edge(today - REPORT_WINDOW_DAYS + 1).some((x) => x.by === h(600)), false, '窗口内最早一天：丢的是非留言举报');
	assert.equal(edge(today - REPORT_WINDOW_DAYS).some((x) => x.by === h(600)), true, '刚出窗口：丢的是那天的留言举报');
});

test('联系方式检测：聊天和留言共用；坐标、电话、网址不能发，正常的话照发', () => {
	for (const bad of ['我在 -31.9505, 115.8605', '坐标 -34.93,138.60', '0412 345 678', 'wa.me/123', '加我 wx: abc12345']) assert.ok(contactError(bad), bad);
	for (const ok of ['一起去海边吗', '我在珀斯，下午 3:30 出发', '门票 $45']) assert.equal(contactError(ok), undefined, ok);
});

function world() {
	const data = new Map<string, any>();
	const storage = {
		get: async (k: string) => (data.has(k) ? structuredClone(data.get(k)) : undefined),
		put: async (k: string | Record<string, unknown>, v?: unknown) => { if (typeof k === 'string') data.set(k, structuredClone(v)); else for (const [kk, vv] of Object.entries(k)) data.set(kk, structuredClone(vv)); },
		list: async () => new Map(),
	};
	const w = new EarthWorld({ storage } as never, {});
	const call = async (body: Record<string, unknown>) => {
		const res = await w.fetch(new Request('https://example.test/api/earth/save', { method: 'POST', body: JSON.stringify(body) }));
		return { status: res.status, data: (await res.json()) as any };
	};
	return { w, data, call };
}
const profile = (name: string) => ({ name, avatar: '🧑', origin: 'student', traits: [] });
const P = (n: string) => ({ id: `safety-player-${n}`, key: n.repeat(24) });
async function rev(call: ReturnType<typeof world>['call'], who: { id: string; key: string }) {
	return (await call({ action: 'get', ...who })).data.state.rev;
}

test('服务端：屏蔽在线的人，看不到他的留言；解除后又能看到；不能屏蔽自己；版本不对返回 409', async () => {
	const { call } = world();
	const A = P('a'), B = P('b');
	await call({ action: 'create', ...A, profile: profile('阿甲') });
	await call({ action: 'create', ...B, profile: profile('阿乙') });
	assert.ok((await call({ action: 'notes', op: 'post', ...B, text: '日落很美' })).data.ok);
	assert.equal((await call({ action: 'notes', op: 'list', ...A })).data.notes.length, 1);
	assert.equal((await call({ action: 'safety', op: 'block', ...A, peer: hashOf(B.id), rev: 999 })).status, 409);
	assert.equal((await call({ action: 'safety', op: 'block', ...A, peer: hashOf(A.id), rev: await rev(call, A) })).status, 400);
	assert.equal((await call({ action: 'safety', op: 'block', ...A, peer: 'ffffffffffff', rev: await rev(call, A) })).status, 404, '不存在的玩家');
	const blk = await call({ action: 'safety', op: 'block', ...A, peer: hashOf(B.id), rev: await rev(call, A) });
	assert.ok(blk.data.ok, blk.data.msg);
	assert.equal(blk.data.state.blocked[hashOf(B.id)].name, '阿乙', '名字由服务端从存档取');
	assert.equal(JSON.stringify(blk.data).includes(B.id), false, '对方的真实 id 不出服务端');
	assert.equal((await call({ action: 'notes', op: 'list', ...A })).data.notes.length, 0, '屏蔽后看不到');
	assert.equal((await call({ action: 'notes', op: 'list', ...B })).data.notes.length, 1, '自己的照常看得到');
	const un = await call({ action: 'safety', op: 'unblock', ...A, hash: hashOf(B.id), rev: blk.data.state.rev });
	assert.ok(un.data.ok);
	assert.equal((await call({ action: 'notes', op: 'list', ...A })).data.notes.length, 1);
});

test('服务端：举报留言顺手屏蔽；3 个不同的人举报后这人的留言对其他人也隐藏；每人每天最多举报 5 次', async () => {
	const { call, data } = world();
	const bad = P('z');
	await call({ action: 'create', ...bad, profile: profile('捣乱的') });
	const note = (await call({ action: 'notes', op: 'post', ...bad, text: '来玩呀来玩呀' })).data.notes[0].id;
	const reporters = ['c', 'd', 'e'].map(P);
	const bystander = P('f');
	for (const r of [...reporters, bystander]) await call({ action: 'create', ...r, profile: profile('路人') });
	assert.equal((await call({ action: 'safety', op: 'report', ...reporters[0], note, reason: 'nope', rev: await rev(call, reporters[0]) })).status, 400, '原因必须在列表里');
	for (const [i, r] of reporters.entries()) {
		const res = await call({ action: 'safety', op: 'report', ...r, note, reason: 'spam', rev: await rev(call, r) });
		assert.ok(res.data.ok, res.data.msg);
		assert.ok(isBlocked(res.data.state, hashOf(bad.id)), '举报的人顺手屏蔽了');
		const seen = (await call({ action: 'notes', op: 'list', ...bystander })).data.notes.length;
		assert.equal(seen, i < 2 ? 1 : 0, `第 ${i + 1} 个举报后旁观者${i < 2 ? '还能' : '看不到'}`);
	}
	assert.equal((await call({ action: 'notes', op: 'list', ...bad })).data.notes.length, 1, '本人看得到自己的（不知道被隐藏）');
	const rec = data.get('report:' + hashOf(bad.id));
	assert.equal(rec.length, 3);
	assert.equal(rec[0].quote, '来玩呀来玩呀', '留言原话由服务端取');
	assert.equal(JSON.stringify(rec).includes(reporters[0].id), false, '举报记录里没有真实 id');
	// 每天最多 5 次
	const spammer = P('g');
	await call({ action: 'create', ...spammer, profile: profile('爱举报') });
	const targets = ['h', 'i', 'j', 'k', 'l', 'm'].map(P);
	for (const t of targets) await call({ action: 'create', ...t, profile: profile('谁') });
	const results = [];
	for (const t of targets) results.push((await call({ action: 'safety', op: 'report', ...spammer, peer: hashOf(t.id), reason: 'other', rev: await rev(call, spammer) })).status);
	assert.deepEqual(results, [200, 200, 200, 200, 200, 429].slice(0, REPORTS_PER_DAY + 1));
});

test('服务端：3 个人只举报人或聊天（不针对留言），举报照收、照样屏蔽、记录落盘，但对方的留言不隐藏', async () => {
	const { call, data } = world();
	const target = P('z');
	await call({ action: 'create', ...target, profile: profile('被盯上的') });
	assert.ok((await call({ action: 'notes', op: 'post', ...target, text: '今天天气不错' })).data.ok);
	const reporters = ['c', 'd', 'e'].map(P);
	const bystander = P('f');
	for (const r of [...reporters, bystander]) await call({ action: 'create', ...r, profile: profile('路人') });
	for (const [i, r] of reporters.entries()) {
		const res = await call({ action: 'safety', op: 'report', ...r, peer: hashOf(target.id), reason: 'spam', ...(i === 1 ? { quote: '他说了句话' } : {}), rev: await rev(call, r) });
		assert.ok(res.data.ok, res.data.msg);
		assert.ok(isBlocked(res.data.state, hashOf(target.id)), '举报的人顺手屏蔽了');
	}
	assert.equal((await call({ action: 'notes', op: 'list', ...bystander })).data.notes.length, 1, '旁观者仍看得到');
	const rec = data.get('report:' + hashOf(target.id));
	assert.deepEqual(rec.map((x: ReportRec) => x.ctx), ['player', 'chat', 'player'], '记录照常落盘');
});

test('服务端：对方屏蔽了我，送不了礼；我屏蔽的人的二手摊我看不到', async () => {
	const { call, data } = world();
	const A = P('n'), B = P('o');
	await call({ action: 'create', ...A, profile: profile('送礼的') });
	await call({ action: 'create', ...B, profile: profile('收礼的') });
	data.get('save:' + A.id).state.inventory = { snack: 3 };
	const gift = { action: 'trade', op: 'gift', ...A, to: hashOf(B.id), item: 'snack' };
	const first = await call(gift);
	assert.ok(first.data.ok, first.data.msg);
	await call({ action: 'trade', op: 'cancel', ...A, offer: first.data.offers[0].id });
	const sale = await call({ action: 'trade', op: 'sale', ...A, item: 'snack', price: saleRange('snack')!.min });
	assert.ok(sale.data.ok, sale.data.msg);
	assert.equal((await call({ action: 'trade', op: 'list', ...B })).data.offers.length, 1, '屏蔽前 B 看得到 A 的摊');
	const blk = await call({ action: 'safety', op: 'block', ...B, peer: hashOf(A.id), rev: await rev(call, B) });
	assert.ok(blk.data.ok, blk.data.msg);
	const no = await call(gift);
	assert.equal(no.data.ok, false);
	assert.match(no.data.msg, /收不到/);
	assert.equal((await call({ action: 'trade', op: 'list', ...B })).data.offers.length, 0, '屏蔽的人的挂单看不到');
	assert.equal((await call({ action: 'trade', op: 'list', ...A })).data.offers.length, 1, 'A 自己的摊照常在');
	const un = await call({ action: 'safety', op: 'unblock', ...B, hash: hashOf(A.id), rev: blk.data.state.rev });
	assert.ok(un.data.ok);
	assert.equal((await call({ action: 'trade', op: 'list', ...B })).data.offers.length, 1, '解除后又看得到');
});

// ---- 二手摊 / 定向单接单时双向查屏蔽，屏蔽时撤掉双方之间的定向单 ----
const invOf = (data: Map<string, any>, who: { id: string }) => data.get('save:' + who.id).state.inventory;
const mineCount = async (call: ReturnType<typeof world>['call'], who: { id: string; key: string }) =>
	(await call({ action: 'trade', op: 'list', ...who })).data.offers.filter((o: any) => o.mine).length;

test('服务端：卖家屏蔽了我，他的二手摊我买不下、也不进他的「常遇见的人」，摊还在；解除后能买；我屏蔽了卖家同样买不了', async () => {
	const { call, data } = world();
	const A = P('n'), B = P('o'), C = P('p');
	await call({ action: 'create', ...A, profile: profile('摊主') });
	await call({ action: 'create', ...B, profile: profile('买家') });
	await call({ action: 'create', ...C, profile: profile('路人') });
	invOf(data, A).snack = 3;
	const b0 = invOf(data, B).snack ?? 0;
	const blk = await call({ action: 'safety', op: 'block', ...A, peer: hashOf(B.id), rev: await rev(call, A) });
	assert.ok(blk.data.ok, blk.data.msg);
	const price = saleRange('snack')!.min;
	const sale = await call({ action: 'trade', op: 'sale', ...A, item: 'snack', price });
	assert.ok(sale.data.ok, sale.data.msg);
	const oid = sale.data.offers[0].id;
	assert.equal((await call({ action: 'trade', op: 'list', ...B })).data.offers.length, 1, 'B 仍看得到这张单（只是买不了）');
	const no = await call({ action: 'trade', op: 'accept', ...B, offer: oid, rev: await rev(call, B) });
	assert.equal(no.data.ok, false);
	assert.equal(no.status, 400);
	assert.match(no.data.msg, /买不了/);
	assert.equal(invOf(data, A).snack, 3, '东西没卖出去');
	assert.equal(invOf(data, B).snack ?? 0, b0, 'B 没拿到');
	assert.ok(!Object.hasOwn(data.get('save:' + A.id).state.met ?? {}, hashOf(B.id)), 'B 没进 A 的常遇见的人');
	assert.equal(await mineCount(call, A), 1, '二手摊不删单，别人还能买');
	// 对照：解除屏蔽后同一张单能买，说明上面拦住它的只有屏蔽（不是钱、地点、次数）
	const un = await call({ action: 'safety', op: 'unblock', ...A, hash: hashOf(B.id), rev: await rev(call, A) });
	assert.ok(un.data.ok, un.data.msg);
	const yes = await call({ action: 'trade', op: 'accept', ...B, offer: oid, rev: await rev(call, B) });
	assert.ok(yes.data.ok, yes.data.msg);
	assert.equal(invOf(data, A).snack, 2);
	assert.equal(invOf(data, B).snack, b0 + 1);
	// 反方向：C 屏蔽了 A，再拿着单号去买 A 的摊
	const sale2 = await call({ action: 'trade', op: 'sale', ...A, item: 'snack', price });
	assert.ok(sale2.data.ok, sale2.data.msg);
	const oid2 = sale2.data.offers.find((o: any) => o.mine).id;
	assert.ok((await call({ action: 'safety', op: 'block', ...C, peer: hashOf(A.id), rev: await rev(call, C) })).data.ok);
	const no2 = await call({ action: 'trade', op: 'accept', ...C, offer: oid2, rev: await rev(call, C) });
	assert.equal(no2.data.ok, false);
	assert.match(no2.data.msg, /买不了/);
	assert.equal(no2.data.msg, no.data.msg, '两个方向同一句话，看不出是谁屏蔽了谁');
	assert.equal(invOf(data, A).snack, 2);
	assert.equal(await mineCount(call, A), 1, '摊还在');
});

test('服务端：礼物挂出后出现屏蔽关系（任一方向），收件人收不下，这张定向单被撤掉', async () => {
	// 屏蔽接口本身会撤掉双方之间的定向单（见下一条），这里直接往存档里写屏蔽名单，单独检验接单时的那道检查
	for (const dir of ['发起人屏蔽收件人', '收件人屏蔽发起人'] as const) {
		const { call, data } = world();
		const A = P('n'), B = P('o');
		await call({ action: 'create', ...A, profile: profile('送礼的') });
		await call({ action: 'create', ...B, profile: profile('收礼的') });
		invOf(data, A).snack = 2;
		const b0 = invOf(data, B).snack ?? 0;
		const gift = await call({ action: 'trade', op: 'gift', ...A, to: hashOf(B.id), item: 'snack' });
		assert.ok(gift.data.ok, gift.data.msg);
		const oid = gift.data.offers[0].id;
		const [who, other] = dir === '发起人屏蔽收件人' ? [A, B] : [B, A];
		data.get('save:' + who.id).state.blocked = { [hashOf(other.id)]: { name: 'x', avatar: '🧑', day: 1 } };
		const no = await call({ action: 'trade', op: 'accept', ...B, offer: oid, rev: await rev(call, B) });
		assert.equal(no.data.ok, false, dir);
		assert.equal(no.status, 400, dir);
		assert.match(no.data.msg, /收不了/, dir);
		assert.equal(invOf(data, A).snack, 2, dir);
		assert.equal(invOf(data, B).snack ?? 0, b0, dir);
		assert.equal(await mineCount(call, A), 0, `${dir}：定向单撤掉，不再占名额`);
	}
});

test('服务端：换物请求发出后出现屏蔽关系（任一方向），对方同意不了，东西不动，这张单被撤掉；没有屏蔽时同一张单换得成', async () => {
	// 换物也是定向单，和送礼走同一道接单检查；夹具同 market-server.test.ts 的 body()。屏蔽名单直接写进存档，绕开屏蔽接口的撤单
	for (const dir of ['对照：没有屏蔽', '发起人屏蔽收件人', '收件人屏蔽发起人'] as const) {
		const { call, data } = world();
		const A = P('n'), B = P('o');
		await call({ action: 'create', ...A, profile: profile('想换的') });
		await call({ action: 'create', ...B, profile: profile('被问的') });
		invOf(data, A).snack = 2;
		invOf(data, B).swag = 1;
		const [aSwag, bSnack] = [invOf(data, A).swag ?? 0, invOf(data, B).snack ?? 0];
		const sent = await call({ action: 'trade', op: 'swap', ...A, to: hashOf(B.id), give: { items: [{ item: 'snack', n: 1 }] }, want: { items: [{ item: 'swag', n: 1 }] } });
		assert.ok(sent.data.ok, sent.data.msg);
		const mine = sent.data.offers.filter((o: any) => o.mine);
		assert.deepEqual(mine.map((o: any) => o.kind), ['swap'], '前置条件：挂上的是换物单');
		const oid = mine[0].id;
		if (dir !== '对照：没有屏蔽') {
			const [who, other] = dir === '发起人屏蔽收件人' ? [A, B] : [B, A];
			data.get('save:' + who.id).state.blocked = { [hashOf(other.id)]: { name: 'x', avatar: '🧑', day: 1 } };
		}
		const res = await call({ action: 'trade', op: 'accept', ...B, offer: oid, rev: await rev(call, B) });
		if (dir === '对照：没有屏蔽') {
			// 同一套夹具不加屏蔽就换得成：下面两个方向被拒只能是因为屏蔽
			assert.ok(res.data.ok, res.data.msg);
			assert.equal(invOf(data, A).snack, 1);
			assert.equal(invOf(data, A).swag, aSwag + 1);
			assert.equal(invOf(data, B).snack, bSnack + 1);
			assert.equal(invOf(data, B).swag ?? 0, 0);
			continue;
		}
		assert.equal(res.data.ok, false, dir);
		assert.equal(res.status, 400, dir);
		assert.match(res.data.msg, /收不了/, dir);
		assert.equal(invOf(data, A).snack, 2, dir);
		assert.equal(invOf(data, A).swag ?? 0, aSwag, dir);
		assert.equal(invOf(data, B).snack ?? 0, bSnack, dir);
		assert.equal(invOf(data, B).swag, 1, dir);
		assert.equal(await mineCount(call, A), 0, `${dir}：换物单撤掉，不再占名额`);
		assert.equal((await call({ action: 'trade', op: 'accept', ...B, offer: oid, rev: await rev(call, B) })).status, 404, `${dir}：单子确实不在了`);
	}
});

test('服务端：屏蔽时撤掉双方之间的定向单（对方发给我的、我发给对方的），别人发给我的和我摆的摊不动', async () => {
	const { call, data } = world();
	const A = P('n'), B = P('o'), C = P('p'), D = P('q');
	for (const [who, name] of [[A, '阿甲'], [B, '阿乙'], [C, '阿丙'], [D, '阿丁']] as const) await call({ action: 'create', ...who, profile: profile(name) });
	for (const who of [A, B, C, D]) invOf(data, who).snack = 3;
	const giftTo = (from: typeof A, to: typeof A) => call({ action: 'trade', op: 'gift', ...from, to: hashOf(to.id), item: 'snack' });
	// 换物单（纯物品互换，不带钱，不受新号限制）：给 1 个能量棒，要对方 1 个能量棒
	const swapTo = (from: typeof A, to: typeof A) => call({ action: 'trade', op: 'swap', ...from, to: hashOf(to.id), give: { items: [{ item: 'snack', n: 1 }] }, want: { items: [{ item: 'snack', n: 1 }] } });
	// B 送 1 份礼物、发 1 张换物单，D 发 1 张换物单，把 A 的 3 份待收名额占满（送礼和换物合用这个名额）
	for (const send of [() => giftTo(B, A), () => swapTo(B, A), () => swapTo(D, A)]) { const g = await send(); assert.ok(g.data.ok, g.data.msg); }
	const full = await giftTo(C, A);
	assert.equal(full.data.ok, false);
	assert.match(full.data.msg, /没收/, '前置条件：名额确实满了');
	const fullSwap = await swapTo(C, A);
	assert.equal(fullSwap.data.ok, false);
	assert.match(fullSwap.data.msg, /没处理/, '前置条件：换物单也占同一个名额');
	// A 自己也挂着（每人最多 3 件）：给 B 的一份礼物、给 B 的一张换物单、一个二手摊
	for (const send of [() => giftTo(A, B), () => swapTo(A, B)]) { const g = await send(); assert.ok(g.data.ok, g.data.msg); }
	assert.ok((await call({ action: 'trade', op: 'sale', ...A, item: 'snack', price: saleRange('snack')!.min })).data.ok);
	const mineOf = async (who: typeof A) => (await call({ action: 'trade', op: 'list', ...who })).data.offers.filter((o: any) => o.mine).map((o: any) => `${o.kind}:${o.toName}`).sort();
	assert.deepEqual(await mineOf(A), ['gift:阿乙', 'sale:', 'swap:阿乙'], '前置条件：A 挂着礼物、换物、二手摊各一');
	assert.deepEqual(await mineOf(B), ['gift:阿甲', 'swap:阿甲'], '前置条件：B 发给 A 的礼物和换物单都挂着');
	// 第三人 D 也给 B 送了一份：A 屏蔽 B 不该动别人发给 B 的
	{ const g = await giftTo(D, B); assert.ok(g.data.ok, g.data.msg); }
	const blk = await call({ action: 'safety', op: 'block', ...A, peer: hashOf(B.id), rev: await rev(call, A) });
	assert.ok(blk.data.ok, blk.data.msg);
	assert.deepEqual(await mineOf(B), [], 'B 发给 A 的礼物和换物单都撤掉了');
	assert.deepEqual(await mineOf(D), ['gift:阿乙', 'swap:阿甲'], 'D 发给 A 的换物单、发给 B 的礼物都还在');
	assert.deepEqual(await mineOf(A), ['sale:'], 'A 发给 B 的礼物和换物单撤掉，二手摊还在');
	// 名额正好放出 2 个（B 的两张），D 那张还占着 1 个
	for (const send of [() => giftTo(C, A), () => swapTo(C, A)]) { const again = await send(); assert.ok(again.data.ok, `名额放出来了：${again.data.msg}`); }
	const stillFull = await giftTo(C, A);
	assert.equal(stillFull.data.ok, false);
	assert.match(stillFull.data.msg, /没收/, 'D 发给 A 的换物单还占着 1 个名额');
	assert.equal(invOf(data, B).snack, 3, '撤单不动背包');
});

test('服务端：收件人正在收下时发起人屏蔽了他，这张单不被屏蔽接口撤走，由接单检查拒绝并撤单', async () => {
	const { call, data } = world();
	const A = P('n'), B = P('o');
	await call({ action: 'create', ...A, profile: profile('送礼的') });
	await call({ action: 'create', ...B, profile: profile('收礼的') });
	invOf(data, A).snack = 1;
	const gift = await call({ action: 'trade', op: 'gift', ...A, to: hashOf(B.id), item: 'snack' });
	assert.ok(gift.data.ok, gift.data.msg);
	const [ra, rb] = [await rev(call, A), await rev(call, B)];
	// 两个请求同时到：屏蔽先排上 A 的存档锁，接单到达时把挂单冻结（taking），再排在屏蔽后面
	const [blk, acc] = await Promise.all([
		call({ action: 'safety', op: 'block', ...A, peer: hashOf(B.id), rev: ra }),
		call({ action: 'trade', op: 'accept', ...B, offer: gift.data.offers[0].id, rev: rb }),
	]);
	assert.ok(blk.data.ok, blk.data.msg);
	assert.equal(acc.data.ok, false);
	assert.equal(acc.status, 400, '不是 404：冻结中的单没有被屏蔽接口删掉');
	assert.match(acc.data.msg, /收不了/);
	assert.equal(invOf(data, A).snack, 1);
	assert.equal(await mineCount(call, A), 0);
});

test('在线频道：屏蔽了谁就收不到他的聊天和表情；带联系方式的聊天不转发、只告诉发的人', () => {
	const w = new EarthWorld({ storage: {} } as never, {}) as any;
	const box = (loc: string) => ({ got: [] as any[], loc, send(m: string) { this.got.push(JSON.parse(m)); } });
	const a = box('perth'), b = box('perth'), c = box('perth');
	w.sockets.set(a, { id: 'aaaaaaaaaaaa', name: 'A', avatar: '🧑', loc: 'perth' });
	w.sockets.set(b, { id: 'bbbbbbbbbbbb', name: 'B', avatar: '🧑', loc: 'perth' });
	w.sockets.set(c, { id: 'cccccccccccc', name: 'C', avatar: '🧑', loc: 'perth' });
	const locs = new Set(WA.locations.map((l) => l.id));
	w.onMessage(b, JSON.stringify({ t: 'mute', ids: ['aaaaaaaaaaaa', 'not-a-hash'] }), locs);
	w.onMessage(a, JSON.stringify({ t: 'chat', text: '大家好' }), locs);
	// v196：改屏蔽名单后服务端会给有变化的连接发一份在线名单（peers），这里只看聊天和表情
	const talk = (x: { got: any[] }) => x.got.filter((m) => m.t === 'chat' || m.t === 'emote');
	assert.equal(talk(b).length, 0, 'B 屏蔽了 A');
	assert.equal(c.got.filter((m) => m.t === 'chat').length, 1, 'C 照常收到');
	w.onMessage(a, JSON.stringify({ t: 'emote', to: 'bbbbbbbbbbbb', kind: '👋' }), locs);
	assert.equal(talk(b).length, 0, '表情也收不到');
	w.onMessage(a, JSON.stringify({ t: 'emote', to: 'cccccccccccc', kind: '👋' }), locs);
	assert.equal(c.got.filter((m) => m.t === 'emote').length, 1);
	const before = c.got.length;
	w.onMessage(a, JSON.stringify({ t: 'chat', text: '我在 -31.9505, 115.8605 来找我' }), locs);
	assert.equal(c.got.length, before, '坐标不转发');
	assert.equal(a.got.at(-1).t, 'notice');
	w.onMessage(b, JSON.stringify({ t: 'mute', ids: [] }), locs);
	w.onMessage(a, JSON.stringify({ t: 'chat', text: '又见面了' }), locs);
	assert.equal(b.got.filter((m) => m.t === 'chat').length, 1, '解除后又能收到');
});

test('v112 在线频道：游客发表情不转发、回一句说明，也不占别人的冷却', () => {
	const w = new EarthWorld({ storage: {} } as never, {}) as any;
	const box = () => ({ got: [] as any[], send(m: string) { this.got.push(JSON.parse(m)); } });
	const g = box(), a = box(), b = box();
	w.sockets.set(g, { id: 'gggggggggggg'.replace(/g/g, 'd'), name: '旅人', avatar: '🧑', loc: 'perth' });
	w.sockets.set(a, { id: 'aaaaaaaaaaaa', name: 'A', avatar: '🧑', loc: 'perth' });
	w.sockets.set(b, { id: 'bbbbbbbbbbbb', name: 'B', avatar: '🧑', loc: 'perth' });
	w.guests.add(g);
	const locs = new Set(WA.locations.map((l) => l.id));
	w.onMessage(g, JSON.stringify({ t: 'emote', to: 'bbbbbbbbbbbb', kind: '👋' }), locs);
	assert.equal(b.got.length, 0, '游客的表情不转发');
	assert.deepEqual(g.got.map((m) => m.t), ['notice'], '游客自己收到一句说明');
	assert.match(g.got[0].msg, /先创建角色/);
	assert.ok(!/B|bbbbbbbbbbbb/.test(g.got[0].msg), '说明里不透露对方的信息');
	// 目标不存在时说明一样：不能用来探测谁在线
	w.onMessage(g, JSON.stringify({ t: 'emote', to: 'ffffffffffff', kind: '👋' }), locs);
	assert.deepEqual(g.got[1], g.got[0]);
	// 游客那两次没占冷却：同一来源的真实玩家紧接着发，照常送达
	w.onMessage(a, JSON.stringify({ t: 'emote', to: 'bbbbbbbbbbbb', kind: '👋' }), locs);
	assert.equal(b.got.filter((m) => m.t === 'emote').length, 1);
});

test('v112 表情本地冷却 emoteGate：同一个人 5.5 秒内只放一个；不同的人互不影响；不改入参；时钟回拨不卡死', () => {
	const t0 = 1_000_000;
	const a = emoteGate({}, 'aaaaaaaaaaaa', t0);
	assert.equal(a.ok, true);
	assert.deepEqual({ ...a.last }, { aaaaaaaaaaaa: t0 });
	// 冷却内（含服务端的 5 秒整和页面多等的 0.5 秒之内）不放
	for (const dt of [0, 1, EMOTE_PAIR_MS, EMOTE_PAIR_MS + EMOTE_CLIENT_PAD_MS - 1]) {
		const b = emoteGate(a.last, 'aaaaaaaaaaaa', t0 + dt);
		assert.equal(b.ok, false, `+${dt}ms`);
		assert.equal(b.last.aaaaaaaaaaaa, t0, '被拦的那次不刷新冷却');
	}
	const c = emoteGate(a.last, 'aaaaaaaaaaaa', t0 + EMOTE_PAIR_MS + EMOTE_CLIENT_PAD_MS);
	assert.equal(c.ok, true, '到点放行');
	assert.equal(c.last.aaaaaaaaaaaa, t0 + EMOTE_PAIR_MS + EMOTE_CLIENT_PAD_MS);
	// 页面等的时间必须比服务端长，否则卡着点发仍会被丢
	assert.ok(EMOTE_CLIENT_PAD_MS > 0);
	// 另一个人不受影响；过期的记录顺手清掉
	const d = emoteGate(a.last, 'bbbbbbbbbbbb', t0 + 1);
	assert.equal(d.ok, true);
	assert.deepEqual(Object.keys(d.last).sort(), ['aaaaaaaaaaaa', 'bbbbbbbbbbbb']);
	const e = emoteGate(d.last, 'cccccccccccc', t0 + 60_000);
	assert.deepEqual(Object.keys(e.last), ['cccccccccccc'], '过期的记录不留');
	// 不改入参
	const frozen = Object.freeze({ aaaaaaaaaaaa: t0 });
	emoteGate(frozen, 'aaaaaaaaaaaa', t0 + 10);
	emoteGate(frozen, 'bbbbbbbbbbbb', t0 + 10);
	assert.deepEqual(frozen, { aaaaaaaaaaaa: t0 });
	// 时钟往回拨：当作已过冷却
	assert.equal(emoteGate(a.last, 'aaaaaaaaaaaa', t0 - 1).ok, true);
	// 怪键不抛异常
	assert.equal(emoteGate({}, '__proto__', t0).ok, true);
});

test('v112 表情接线：页面先看连接、再过本地冷却，通过了才发送并提示成功；服务端对游客回一句说明', () => {
	const page = readFileSync('src/pages/earth.astro', 'utf8');
	const i = page.indexOf('else if (d.emote && d.to) {');
	const j = page.indexOf("else if ('qr' in d)", i);
	assert.ok(i > 0 && j > i);
	const seg = page.slice(i, j);
	const gate = seg.indexOf('emoteGate('), send = seg.indexOf('ws.send('), okToast = seg.indexOf('你向对方');
	assert.ok(seg.indexOf('readyState') >= 0 && seg.indexOf('readyState') < gate, '先看连接：没连上不占冷却');
	assert.ok(gate > 0 && gate < send && send < okToast, '过了冷却才发送，发了才提示成功');
	assert.equal(seg.split('你向对方').length, 2, '成功提示只有一处');
	assert.match(seg, /稍等一下再发/);
	assert.match(seg, /emoteLast = g\.last;/, '过闸后要把冷却记下来');
	assert.match(seg, /if \(!g\.ok\) toast\([^)]*\);\s*else \{ ws\.send\(/, '被冷却拦下不发送');
	const world = readFileSync('src/game/server/world.ts', 'utf8');
	const k = world.indexOf("case 'emote':");
	const block = world.slice(k, world.indexOf('break;', k));
	assert.match(block, /this\.guests\.has\(ws\)[^\n]*t: 'notice'/, '游客发表情有回话');
	assert.doesNotMatch(world, /const EMOTE_PAIR_MS/, '冷却时长只在 safety.ts 定义一处');
});
