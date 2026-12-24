// 2026-12-24 同步性与定位检查的五处修复（docs/earth-game/audit-sync-geo-20261224.md）：
// GEO-1 判定圈边界来回挪刷免费抵达；GEO-2 误差 0 米的定位只在路线里拦；SYNC-1 在线名单全区广播名字和地点；
// core F1 金枪鱼码头风暴天没钱卡死；S1 动作编号去重记录多设备共用、只记 16 条
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { cleanGpsArr, createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { validateEvents } from '../../src/game/core/event-rules.ts';
import { fixProblem, FIX_BAD_ACC_MSG } from '../../src/game/core/fix.ts';
import { haversineKm } from '../../src/game/core/geo.ts';
import { wishMatches } from '../../src/game/core/wishes.ts';
import { EVENTS } from '../../src/game/data/events.ts';
import { GPS_FIX_RULES, VENUE_TYPES } from '../../src/game/data/venues.ts';
import { venueAction } from '../../src/game/core/venues.ts';
import { WA } from '../../src/game/data/wa.ts';
import { WISHES } from '../../src/game/data/wishes.ts';
import { peerView, type PeerConn } from '../../src/game/server/presence.ts';
import { EarthWorld } from '../../src/game/server/world.ts';
import type { GameEvent, PlayerState } from '../../src/game/core/types.ts';

const T = 1_800_000_000_000;
const MIN = 60_000;
const HOUR = 3_600_000;
const loc = (id: string) => WA.locations.find((l) => l.id === id)!;
const fresh = (): PlayerState => createCharacter({ id: 'r30-geo', name: '定位', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: 'perth', seed: 4 });
const settle = (s: PlayerState) => {
	while (s.pending) s = applyAction(s, WA, { t: 'event', choice: 0 }).state;
	return s;
};

/** 珀斯—弗里曼特尔连线上、弗里曼特尔判定圈边界内外各一点（相距约 60 米） */
function edgePoints() {
	const per = loc('perth'), fre = loc('fremantle');
	const at = (km: number) => {
		const d = haversineKm(fre.lat, fre.lon, per.lat, per.lon);
		const f = km / d;
		return { lat: fre.lat + (per.lat - fre.lat) * f, lon: fre.lon + (per.lon - fre.lon) * f };
	};
	return { inside: at(fre.radiusKm - 0.03), outside: at(fre.radiusKm + 0.03) };
}

test('GEO-1：边界两侧来回挪，冷却内只换位置，不算到访、不抽到达事件、不算出行心愿；冷却过了照常算', () => {
	const { inside, outside } = edgePoints();
	const wish = WISHES.find((w) => w.done.t === 'travel')!;
	let s = fresh();
	let t = T;
	const go = (p: { lat: number; lon: number }) => {
		t += 3 * MIN;
		const before = s;
		const r = applyAction(s, WA, { t: 'gps', lat: p.lat, lon: p.lon, acc: 10 }, t);
		assert.ok(r.ok, r.msg);
		s = settle(r.state);
		return { before, r };
	};
	// 第一次进弗里曼特尔：算到访
	let x = go(inside);
	assert.equal(s.loc, 'fremantle');
	assert.equal(s.visited.fremantle, 1);
	assert.equal(s.gpsArr.fremantle, t);
	assert.ok(wishMatches(wish, { t: 'gps', lat: inside.lat, lon: inside.lon, acc: 10 }, x.before, x.r.state));
	// 回珀斯：珀斯还没用定位到过，算一次
	x = go(outside);
	assert.equal(s.loc, 'perth');
	const perthVisits = s.visited.perth;
	// 之后来回挪：位置跟着换，到访次数、事件、心愿都不动
	for (let i = 0; i < 10; i++) {
		x = go(i % 2 ? outside : inside);
		assert.equal(s.loc, i % 2 ? 'perth' : 'fremantle');
		assert.equal(x.r.state.pending, null, '冷却内不抽到达事件');
		assert.match(x.r.msg, /不算到访/);
		assert.ok(!wishMatches(wish, { t: 'gps', lat: 0, lon: 0, acc: 10 }, x.before, x.r.state), '冷却内不算出行心愿');
	}
	assert.equal(s.visited.fremantle, 1);
	assert.equal(s.visited.perth, perthVisits);
	// 6 小时后再来：算到访
	t += GPS_FIX_RULES.arriveCooldownMin * MIN;
	x = go(s.loc === 'perth' ? inside : outside);
	assert.match(x.r.msg, /真实抵达/);
	// 冷却记录只留冷却期内的
	assert.ok(Object.values(s.gpsArr).every((v) => t - v < GPS_FIX_RULES.arriveCooldownMin * MIN));
});

test('GEO-1：走路出行不受定位冷却影响；冷却内用定位回来时打卡点照常能打', () => {
	const { inside, outside } = edgePoints();
	let s = fresh();
	s = settle(applyAction(s, WA, { t: 'gps', lat: inside.lat, lon: inside.lon, acc: 10 }, T).state);
	s = settle(applyAction(s, WA, { t: 'gps', lat: outside.lat, lon: outside.lon, acc: 10 }, T + 3 * MIN).state);
	const n = s.visited.fremantle;
	const walk = applyAction(s, WA, { t: 'travel', to: 'fremantle', mode: 'bus' } as never, T + 6 * MIN);
	if (walk.ok) assert.equal(walk.state.visited.fremantle, n + 1, '花钱花时间的出行照常算到访');
	// 冷却内回到弗里曼特尔监狱门口：位置换了，打卡点照常打
	const prison = WA.pois.find((p) => p.loc === 'fremantle' && !s.checkins.includes(p.id))!;
	const r = applyAction(s, WA, { t: 'gps', lat: prison.lat, lon: prison.lon, acc: 10 }, T + 9 * MIN);
	assert.ok(r.ok, r.msg);
	assert.ok(r.state.checkins.includes(prison.id));
	assert.equal(r.state.visited.fremantle, n);
});

test('cleanGpsArr：旧存档没有给空；坏值、未知地点、未来时间丢掉；最多 40 条；幂等', () => {
	const known = new Set(WA.locations.map((l) => l.id));
	assert.deepEqual(cleanGpsArr(undefined, known, T), {});
	for (const bad of [null, 1, 'x', [], [['perth', 1]]]) assert.deepEqual(cleanGpsArr(bad, known, T), {});
	const raw = { perth: T - HOUR, fremantle: 'x', nowhere: T, broome: T + 10 * MIN, albany: -1, rottnest: NaN, bunbury: T - 5.5, __proto__: { perth: 1 } };
	assert.deepEqual(cleanGpsArr(raw, known, T), { bunbury: T - 6, perth: T - HOUR });
	const many: Record<string, number> = {};
	for (let i = 0; i < 60; i++) many['loc-' + i] = T - i;
	const capped = cleanGpsArr(many, undefined, T);
	assert.equal(Object.keys(capped).length, 40);
	assert.ok(!('loc-59' in capped), '留最近的');
	assert.deepEqual(cleanGpsArr(capped, undefined, T), capped);
	// 经过 sanitizeState：旧存档缺字段给空、两次结果一样
	const s = fresh() as any;
	delete s.gpsArr;
	const once = sanitizeState(s, known, { now: T })!;
	assert.deepEqual(once.gpsArr, {});
	assert.deepEqual(sanitizeState({ ...once, gpsArr: { perth: T + HOUR, nowhere: T, fremantle: T - 1.5 } }, known, { now: T })!.gpsArr, { fremantle: T - 2 }, 'sanitizeState 走 cleanGpsArr');
	once.gpsArr = { perth: T - HOUR, fremantle: T - 2 * HOUR };
	const a = sanitizeState(once, known, { now: T })!;
	assert.deepEqual(sanitizeState(a, known, { now: T }), a);
});

test('GEO-2：误差小于 1 米的定位，城市抵达、真实地点、商户核销共用的检查一律拒绝', () => {
	const s = fresh();
	const fre = loc('fremantle');
	assert.equal(fixProblem(s, fre.lat, fre.lon, 0, T), FIX_BAD_ACC_MSG);
	assert.equal(fixProblem(s, fre.lat, fre.lon, 0.5, T, GPS_FIX_RULES), FIX_BAD_ACC_MSG);
	assert.equal(fixProblem(s, fre.lat, fre.lon, 1, T), undefined);
	const r = applyAction(s, WA, { t: 'gps', lat: fre.lat, lon: fre.lon, acc: 0 }, T);
	assert.equal(r.ok, false);
	assert.equal(r.msg, FIX_BAD_ACC_MSG);
	assert.equal(r.state, s);
	const v = WA.venues.find((x) => x.loc === 'perth' && VENUE_TYPES.find((t) => t.id === x.type)?.ops.includes('meal'))!;
	assert.ok(v, '珀斯有能吃饭的真实地点');
	assert.equal(venueAction(s, WA, { venue: v.id, op: 'meal', lat: v.lat, lon: v.lon, acc: 0 }, T).msg, FIX_BAD_ACC_MSG);
	assert.notEqual(venueAction(s, WA, { venue: v.id, op: 'meal', lat: v.lat, lon: v.lon, acc: 5 }, T).msg, FIX_BAD_ACC_MSG);
});

const conn = (id: string, loc: string, extra: Partial<PeerConn> = {}): PeerConn => ({ p: { id, name: id.toUpperCase(), avatar: '🧑', loc }, guest: false, mutes: new Set(), watch: new Set(), ...extra });

test('SYNC-1 peerView：名字和地点只给同地点的人；别处只给人数；旁观只看到自己和人数', () => {
	const a = conn('aaaaaaaaaaaa', 'perth'), b = conn('bbbbbbbbbbbb', 'perth'), c = conn('cccccccccccc', 'broome'), g = conn('dddddddddddd', 'perth', { guest: true });
	const all = [a, b, c, g];
	const va = peerView(all, a);
	assert.deepEqual(va.players.map((p) => p.id).sort(), ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'dddddddddddd']);
	assert.deepEqual(va.counts, { perth: 2, broome: 1 });
	assert.equal(va.total, 4);
	assert.ok(!JSON.stringify(va).includes('CCCCCCCCCCCC'), '别处的人名字不外发');
	const vg = peerView(all, g);
	assert.deepEqual(vg.players.map((p) => p.id), ['dddddddddddd'], '旁观连接只看到自己');
	assert.deepEqual(vg.counts, { perth: 2, broome: 1 });
	// 同一玩家多设备：只算一次，位置取最后一个连接
	const a2 = conn('aaaaaaaaaaaa', 'broome');
	const vb = peerView([a, b, a2], b);
	assert.equal(vb.total, 2);
	assert.deepEqual(vb.players.map((p) => p.id), ['bbbbbbbbbbbb'], 'A 最新的连接在布鲁姆');
	assert.deepEqual(vb.counts, { broome: 1 });
});

test('SYNC-1 peerView：屏蔽双向生效；互相关注才看得到对方在别处，单方面关注不行', () => {
	const a = conn('aaaaaaaaaaaa', 'perth', { watch: new Set(['cccccccccccc']) });
	const b = conn('bbbbbbbbbbbb', 'perth', { mutes: new Set(['aaaaaaaaaaaa']) });
	const c = conn('cccccccccccc', 'broome', { watch: new Set(['aaaaaaaaaaaa']) });
	const d = conn('dddddddddddd', 'broome');
	const all = [a, b, c, d];
	assert.ok(!peerView(all, b).players.some((p) => p.id === 'aaaaaaaaaaaa'), 'B 屏蔽了 A，看不到 A');
	assert.ok(!peerView(all, a).players.some((p) => p.id === 'bbbbbbbbbbbb'), 'B 屏蔽了 A，A 也看不到 B');
	assert.ok(peerView(all, a).players.some((p) => p.id === 'cccccccccccc' && p.loc === 'broome'), '互相关注');
	assert.ok(peerView(all, c).players.some((p) => p.id === 'aaaaaaaaaaaa' && p.loc === 'perth'));
	const oneSided = conn('dddddddddddd', 'broome');
	const a3 = conn('aaaaaaaaaaaa', 'perth', { watch: new Set(['dddddddddddd']) });
	assert.ok(!peerView([a3, oneSided], a3).players.some((p) => p.id === 'dddddddddddd'), '单方面关注看不到');
	// 旁观连接的关注不算
	const gw = conn('eeeeeeeeeeee', 'broome', { guest: true, watch: new Set(['aaaaaaaaaaaa']) });
	const a4 = conn('aaaaaaaaaaaa', 'perth', { watch: new Set(['eeeeeeeeeeee']) });
	assert.ok(!peerView([a4, gw], a4).players.some((p) => p.id === 'eeeeeeeeeeee'));
});

test('SYNC-1 服务端：改屏蔽、关注后只给名单有变化的连接发 peers；不再整区广播 join/move/leave', () => {
	const w = new EarthWorld({ storage: {} } as never, {}) as any;
	const box = () => ({ got: [] as any[], send(m: string) { this.got.push(JSON.parse(m)); } });
	const a = box(), b = box(), c = box();
	w.sockets.set(a, { id: 'aaaaaaaaaaaa', name: 'A', avatar: '🧑', loc: 'perth' });
	w.sockets.set(b, { id: 'bbbbbbbbbbbb', name: 'B', avatar: '🧑', loc: 'perth' });
	w.sockets.set(c, { id: 'cccccccccccc', name: 'C', avatar: '🧑', loc: 'broome' });
	const locs = new Set(WA.locations.map((l) => l.id));
	w.onMessage(a, JSON.stringify({ t: 'watch', ids: ['cccccccccccc'] }), locs);
	for (const x of [a, b, c]) assert.ok(x.got.every((m: any) => m.t === 'peers'), '只有 peers');
	const lastOf = (x: { got: any[] }) => x.got.filter((m) => m.t === 'peers').at(-1);
	assert.ok(!JSON.stringify(c.got).includes('"A"'), 'C 没关注 A：看不到 A 的名字');
	assert.ok(!JSON.stringify(lastOf(a)).includes('"C"'));
	w.onMessage(c, JSON.stringify({ t: 'watch', ids: ['aaaaaaaaaaaa', 'bad'] }), locs);
	assert.ok(lastOf(a).players.some((p: any) => p.name === 'C' && p.loc === 'broome'), '互相关注后 A 看得到 C 在布鲁姆');
	assert.ok(lastOf(c).players.some((p: any) => p.name === 'A'));
	assert.ok(!JSON.stringify(c.got).includes('"B"'), 'C 始终看不到 B');
	const nb = b.got.length;
	w.onMessage(c, JSON.stringify({ t: 'watch', ids: ['aaaaaaaaaaaa'] }), locs);
	assert.equal(b.got.length, nb, '名单没变不重发');
	w.onClose(c);
	assert.deepEqual(lastOf(a).counts, { perth: 1 });
	assert.ok(!lastOf(a).players.some((p: any) => p.name === 'C'));
});

test('core F1：金枪鱼码头有不下海也不花钱的选项；事件校验拦「每个选项不是下海就是花钱」', () => {
	const tuna = EVENTS.find((e) => e.id === 'tuna-port')!;
	assert.ok(tuna.choices.some((c) => c.exposed !== 'sea' && c.cost === undefined));
	assert.deepEqual(validateEvents(EVENTS), []);
	const bad: GameEvent = { ...tuna, id: 'tuna-bad', choices: tuna.choices.slice(0, 2) };
	assert.ok(validateEvents([...EVENTS, bad]).some((m) => m.includes('tuna-bad') && /不是要下海就是要花钱/.test(m)));
	const allSea: GameEvent = { ...tuna, id: 'tuna-sea', choices: [tuna.choices[0]] };
	const msgs = validateEvents([...EVENTS, allSea]).filter((m) => m.includes('tuna-sea'));
	assert.equal(msgs.length, 1, '全部下海只报一条');
});

function makeWorld() {
	const data = new Map<string, any>();
	const storage = {
		get: async (k: string) => (data.has(k) ? structuredClone(data.get(k)) : undefined),
		put: async (k: string | Record<string, unknown>, v?: unknown) => {
			if (typeof k === 'string') data.set(k, structuredClone(v));
			else for (const [kk, vv] of Object.entries(k)) data.set(kk, structuredClone(vv));
		},
		list: async ({ prefix = '' }: { prefix?: string } = {}) => new Map([...data].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, structuredClone(v)])),
	};
	const world = new EarthWorld({ storage } as never, {});
	const call = async (body: Record<string, unknown>) => {
		const res = await world.fetch(new Request('https://example.test/api/earth/save', { method: 'POST', body: JSON.stringify(body) }));
		return { status: res.status, data: (await res.json()) as any };
	};
	return { data, call };
}
const ID = 'r30syncgeo000000000000';
const cred = { id: ID, key: 'k'.repeat(32) };
const profile = { name: '去重', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: 'perth' };

test('S1：另一台设备做了 60 个动作后，原编号重交仍判为重复；超过 25 小时的记录和过多的记录会清掉', async () => {
	const w = makeWorld();
	const created = await w.call({ action: 'create', ...cred, profile });
	assert.ok(created.data.ok, created.data.msg);
	let rev = created.data.state.rev;
	const X = 'xxxxxxxxxxxxxxxx';
	const first = await w.call({ action: 'act', ...cred, rev, act: { t: 'activity', id: 'rest' }, op: X });
	assert.ok(first.data.ok, first.data.msg);
	rev = first.data.state.rev;
	for (let i = 0; i < 60; i++) rev = (await w.call({ action: 'act', ...cred, rev, act: { t: 'use', item: 'no-such-item' }, op: 'yyyyyyyyyyyy' + String(i).padStart(4, '0') })).data.state?.rev ?? rev;
	const again = await w.call({ action: 'act', ...cred, rev, act: { t: 'activity', id: 'rest' }, op: X });
	assert.equal(again.data.dup, true, '60 个动作以后仍认得原编号');
	assert.equal(w.data.get('save:' + ID).state.rev, rev, '没有再结算');
	// 过期和条数上限：塞进 26 小时前的记录和没有时间的旧记录
	const now = Date.now();
	const stale = Array.from({ length: 200 }, (_, i) => ({ op: 'zzzzzzzzzzzz' + String(i).padStart(4, '0'), ok: true, msg: '旧', ...(i < 100 ? { at: now - 26 * HOUR } : {}) }));
	w.data.set('ops:' + ID, stale);
	await w.call({ action: 'act', ...cred, rev, act: { t: 'activity', id: 'rest' }, op: 'wwwwwwwwwwwwwwww' });
	const ops = w.data.get('ops:' + ID);
	assert.ok(ops.length <= 160);
	assert.ok(!ops.some((o: any) => o.at !== undefined && now - o.at > 25 * HOUR), '过期的清掉');
	assert.equal(ops.at(-1).op, 'wwwwwwwwwwwwwwww');
	// 只有最近 16 条留原文；更早的命中时回通用提示
	assert.ok(ops.slice(0, -16).every((o: any) => o.msg === ''));
	assert.ok(ops.slice(-16).every((o: any) => o.msg !== '' || o.op.startsWith('zzz')));
});

test('S1 复审：60 个动作之前的编号重交仍判重复、回通用提示；时间在未来的记录（时钟回拨）不丢；最多 1000 条', async () => {
	const w = makeWorld();
	const C = { id: 'r30opsreview0000000000', key: 'o'.repeat(32) };
	let rev = (await w.call({ action: 'create', ...C, profile })).data.state.rev;
	const X = 'xxxxxxxxxxxx0001';
	rev = (await w.call({ action: 'act', ...C, rev, act: { t: 'activity', id: 'rest' }, op: X })).data.state.rev;
	for (let i = 0; i < 40; i++) rev = (await w.call({ action: 'act', ...C, rev, act: { t: 'use', item: 'no-such-item' }, op: 'yyyyyyyyyyyy' + String(i).padStart(4, '0') })).data.state?.rev ?? rev;
	const again = await w.call({ action: 'act', ...C, rev, act: { t: 'activity', id: 'rest' }, op: X });
	assert.equal(again.data.dup, true);
	assert.equal(again.data.ok, true);
	assert.match(again.data.msg, /处理过/);
	const now = Date.now();
	const many = Array.from({ length: 1200 }, (_, i) => ({ op: 'qqqqqqqqqqqq' + String(i).padStart(4, '0'), ok: true, msg: '', at: now - 1000 }));
	many.push({ op: 'futurefuture0001', ok: false, msg: '被拒', at: now + 2 * HOUR });
	w.data.set('ops:' + C.id, many);
	const fut = await w.call({ action: 'act', ...C, rev, act: { t: 'activity', id: 'rest' }, op: 'futurefuture0001' });
	assert.equal(fut.data.dup, true, '时钟回拨后刚记下的编号照样认得');
	assert.equal(fut.data.msg, '被拒');
	await w.call({ action: 'act', ...C, rev, act: { t: 'activity', id: 'rest' }, op: 'vvvvvvvvvvvvvvvv' });
	const ops = w.data.get('ops:' + C.id);
	assert.equal(ops.length, 1000);
	assert.ok(JSON.stringify(ops).length < 100 * 1024, '单个存储值不超过 100 KB');
});

test('复审：重复的屏蔽/关注名单、旁观连接的关注不触发重算；旧页面收 hello 快照；屏蔽双向挡聊天', () => {
	const w = new EarthWorld({ storage: {} } as never, {}) as any;
	const box = () => ({ got: [] as any[], send(m: string) { this.got.push(JSON.parse(m)); } });
	const a = box(), b = box(), g = box(), old = box();
	w.sockets.set(a, { id: 'aaaaaaaaaaaa', name: 'A', avatar: '🧑', loc: 'perth' });
	w.sockets.set(b, { id: 'bbbbbbbbbbbb', name: 'B', avatar: '🧑', loc: 'perth' });
	w.sockets.set(g, { id: 'dddddddddddd', name: '旅人', avatar: '🧑', loc: 'perth' });
	w.sockets.set(old, { id: 'eeeeeeeeeeee', name: 'E', avatar: '🧑', loc: 'perth' });
	w.guests.add(g);
	w.legacy.add(old);
	const locs = new Set(WA.locations.map((l) => l.id));
	w.pushPeers(); // 先给每个连接发一份（真实握手时 hello 就是这一份），之后只看增量
	for (const x of [a, b, g, old]) x.got.length = 0;
	let n = 0;
	const orig = w.pushPeers.bind(w);
	w.pushPeers = () => { n++; orig(); };
	w.onMessage(a, JSON.stringify({ t: 'mute', ids: [] }), locs);
	w.onMessage(a, JSON.stringify({ t: 'watch', ids: [] }), locs);
	w.onMessage(g, JSON.stringify({ t: 'watch', ids: ['aaaaaaaaaaaa'] }), locs);
	w.onMessage(a, JSON.stringify({ t: 'watch', ids: 'x' }), locs);
	assert.equal(n, 0, '没变化的名单不重算');
	w.onMessage(a, JSON.stringify({ t: 'mute', ids: ['bbbbbbbbbbbb'] }), locs);
	assert.equal(n, 1);
	assert.equal(g.got.length, 0, 'A 屏蔽 B 不改旁观者看到的名单：不给他重发');
	w.onMessage(a, JSON.stringify({ t: 'mute', ids: ['bbbbbbbbbbbb'] }), locs);
	assert.equal(n, 1, '同一份屏蔽名单再发不重算');
	// 旧页面拿到的是 hello 快照，不是 peers
	w.onMessage(b, JSON.stringify({ t: 'mute', ids: ['eeeeeeeeeeee'] }), locs);
	assert.ok(old.got.length > 0 && old.got.every((m: any) => m.t === 'hello'));
	assert.ok(b.got.some((m: any) => m.t === 'peers'), '新页面拿到 peers');
	assert.ok(!old.got.at(-1).players.some((p: any) => p.id === 'bbbbbbbbbbbb'), '旧页面拿到的快照也按屏蔽筛过');
	// A 屏蔽了 B：A 说话 B 收不到，B 说话 A 也收不到
	const chats = (x: { got: any[] }) => x.got.filter((m) => m.t === 'chat').length;
	w.onMessage(a, JSON.stringify({ t: 'chat', text: '大家好' }), locs);
	assert.equal(chats(b), 0, '屏蔽双向：被屏蔽的人收不到屏蔽他的人说话');
	assert.equal(chats(old), 1);
	w.onMessage(b, JSON.stringify({ t: 'chat', text: '你好' }), locs);
	assert.equal(a.got.filter((m: any) => m.t === 'chat' && m.id === 'bbbbbbbbbbbb').length, 0, 'A 屏蔽了 B，收不到 B 说话（自己说的话会回给自己）');
});

test('复审：页面只把一起做过 3 次以上事的人发进关注名单', async () => {
	const { readFileSync } = await import('node:fs');
	const { WATCH_MIN_MET } = await import('../../src/game/core/social.ts');
	assert.equal(WATCH_MIN_MET, 3);
	const page = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.ok(page.includes('metList(state).filter((m) => m.n >= WATCH_MIN_MET)'));
	assert.ok(page.includes("pv: '2'"), '新页面握手带 pv=2');
});

test('GEO-1 服务端：全服周目标「出行」只数算了到访的定位抵达，冷却内来回挪不加', async (t) => {
	const { goalOfWeek, weekOf } = await import('../../src/game/core/weekly.ts');
	const { realDayOf } = await import('../../src/game/core/daily.ts');
	let now = 1_900_000_000_000;
	while (goalOfWeek(weekOf(realDayOf(now))).metric !== 'travel') now += 86_400_000;
	now += 3 * HOUR; // 不贴着周界
	t.mock.method(Date, 'now', () => now);
	const w = makeWorld();
	const C = { id: 'r30weeklygps000000000', key: 'g'.repeat(32) };
	let st = (await w.call({ action: 'create', ...C, profile })).data.state;
	const { inside, outside } = edgePoints();
	const step = async (p: { lat: number; lon: number }) => {
		now += 3 * MIN;
		const r = await w.call({ action: 'act', ...C, rev: st.rev, act: { t: 'gps', lat: p.lat, lon: p.lon, acc: 10 }, op: 'g' + String(now).slice(-15) });
		assert.ok(r.data.ok, r.data.msg);
		st = r.data.state;
		while (st.pending) {
			now += MIN;
			st = (await w.call({ action: 'act', ...C, rev: st.rev, act: { t: 'event', choice: 0 } })).data.state;
		}
	};
	const week = weekOf(realDayOf(now));
	await step(inside);
	await step(outside);
	const counted = w.data.get('week:' + week);
	assert.equal(counted, 2, '两次算到访的抵达各算一次');
	for (let i = 0; i < 6; i++) await step(i % 2 ? outside : inside);
	assert.equal(w.data.get('week:' + week), counted, '冷却内来回挪不加');
});
