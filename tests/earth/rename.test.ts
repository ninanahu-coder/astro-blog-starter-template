// 改名（v112）：只对名字过不了现行起名规则的玩家开放一次。见 core/character.ts renamePlayer、server/world.ts action 'rename'
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkedName, createCharacter, nameNeedsFix, renamePlayer } from '../../src/game/core/character.ts';
import { EarthWorld } from '../../src/game/server/world.ts';

const hashOf = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 12);
const BAD = '小明13800138'; // 带 8 位数字（名字最多 12 个字）：v107 起过不了起名规则，在线频道显示成「旅人」
const base = (name: string) => ({ ...createCharacter({ id: 'rename-x', name: '甲', avatar: '🧑', origin: 'student', traits: [], region: 'wa', spawn: 'perth', seed: 1 }), name });

test('renamePlayer：只有名字不合规的能改；新名字过严格规则；不改入参；改完就不能再改', () => {
	assert.equal(checkedName(BAD), '', '前置：这个老名字确实过不了现行规则');
	assert.equal(nameNeedsFix(BAD), true);
	assert.equal(nameNeedsFix('阿甲'), false);
	const ok = base('阿甲');
	const no = renamePlayer(ok, '阿乙');
	assert.equal(no.ok, false);
	assert.equal(no.state, ok, '名字合规的不能改，原样返回');
	const s = base(BAD);
	for (const bad of [undefined, null, 5, '', '   ', 'vx:abc_123', 'wx 13900001111', 'x'.repeat(200), '​​']) {
		const r = renamePlayer(s, bad);
		assert.equal(r.ok, false, JSON.stringify(bad));
		assert.equal(r.state.name, BAD);
	}
	const r = renamePlayer(s, ' 小明 ');
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.name, '小明');
	assert.equal(s.name, BAD, '不改入参');
	assert.notEqual(r.state.rev, s.rev, '改名涨版本号：另一台设备拿着旧版本号会被判冲突');
	assert.deepEqual({ ...r.state, name: BAD, rev: s.rev }, s, '只动了名字和版本号');
	assert.equal(renamePlayer(r.state, '小红').ok, false, '改完名字合规了，不能再改');
});

test('起名检查幂等：夹一个会被清洗掉的符号、或靠截断，都不能把账号网址拼进名字；改名结果一定合规', () => {
	// 这些原文单看都过得了检测，清洗（删 < > & " ' 和空白、截到 12 个字）后才拼成账号或网址
	const sneaky = ['vx<:abc123', 'vx&:abc123', 'v"x:abc12345', "qq':12345", 'qq":12345', 't.<me/abc', 'ww<w.abc', 'h"ttp://ab', 'abcdefgh.community'];
	const s = base(BAD);
	for (const raw of sneaky) {
		const got = checkedName(raw);
		assert.ok(got === '' || checkedName(got) === got, `${raw} → ${got}：被接受的名字再判一遍必须仍被接受`);
		const r = renamePlayer(s, raw);
		assert.ok(!r.ok || !nameNeedsFix(r.state.name), `${raw}：改名要么被拒，要么结果合规`);
	}
	assert.equal(checkedName('vx<:abc123'), '', '前置：这类原文确实会被拒（否则上面是空转）');
	assert.equal(renamePlayer(s, 'vx<:abc123').ok, false);
	// 正常名字不受影响，带这些符号的普通名字照常清洗后通过
	for (const [raw, want] of [['小明', '小明'], [' 阿 甲 ', '阿甲'], ['Tom & Jerry', 'TomJerry'], ['<b>小红</b>', 'b小红/b'], ['阿乙😀', '阿乙😀']] as const) {
		assert.equal(checkedName(raw), want, raw);
		assert.equal(checkedName(checkedName(raw)), want, `${raw} 幂等`);
	}
});

function world() {
	const data = new Map<string, any>();
	const storage = {
		get: async (k: string) => (data.has(k) ? structuredClone(data.get(k)) : undefined),
		put: async (k: string | Record<string, unknown>, v?: unknown) => { if (typeof k === 'string') data.set(k, structuredClone(v)); else for (const [kk, vv] of Object.entries(k)) data.set(kk, structuredClone(vv)); },
		delete: async (k: string | string[]) => { for (const kk of Array.isArray(k) ? k : [k]) data.delete(kk); return true; },
		list: async (o?: { prefix?: string }) => new Map([...data].filter(([k]) => !o?.prefix || k.startsWith(o.prefix)).map(([k, v]) => [k, structuredClone(v)])),
	};
	const w = new EarthWorld({ storage } as never, {});
	const call = async (body: Record<string, unknown>) => {
		const res = await w.fetch(new Request('https://example.test/api/earth/save', { method: 'POST', body: JSON.stringify(body) }));
		return { status: res.status, data: (await res.json()) as any };
	};
	return { w, data, call };
}
const profile = (name: string) => ({ name, avatar: '🧑', origin: 'student', traits: [] });
const P = (n: string) => ({ id: `rename-player-${n}`, key: n.repeat(24) });

test('服务端 rename：名字合规的被拒；版本不对 409；改名后存档、各地点留言、榜单一起换；别人的留言不动；只能改一次', async () => {
	const { call, data } = world();
	const A = P('a'), B = P('b');
	await call({ action: 'create', ...A, profile: profile('阿甲') });
	await call({ action: 'create', ...B, profile: profile('阿乙') });
	assert.ok((await call({ action: 'notes', op: 'post', ...A, text: '日落很美' })).data.ok);
	assert.ok((await call({ action: 'notes', op: 'post', ...B, text: '海风很大' })).data.ok);
	const rev0 = (await call({ action: 'get', ...A })).data.state.rev;
	// 名字合规：不能改
	const no = await call({ action: 'rename', ...A, rev: rev0, name: '新名字' });
	assert.equal(no.status, 400);
	assert.equal(no.data.state.name, '阿甲');
	// 把 A 变成 v107 之前起的老名字（建档现在会拦，只能直接改存储来模拟存量存档），留言上也是这个名字
	const rec = data.get('save:' + A.id);
	rec.state.name = BAD;
	data.set('save:' + A.id, rec);
	// 榜单记录里也是老名字（榜单随落盘更新，这里和存档一起造）
	const rk = [...data.keys()].find((k) => k.startsWith('rank:') && JSON.stringify(data.get(k)).includes('阿甲'))!;
	assert.ok(rk, '前置：A 有榜单记录');
	data.set(rk, JSON.parse(JSON.stringify(data.get(rk)).replaceAll('阿甲', BAD)));
	assert.ok(JSON.stringify(data.get(rk)).includes(BAD));
	data.set('notes:perth', data.get('notes:perth').map((n: any) => (n.author === hashOf(A.id) ? { ...n, name: BAD } : n)));
	data.set('notes:fremantle', [{ id: 'n-old-1', author: hashOf(A.id), name: BAD, avatar: '🧑', text: '另一个地点的旧留言', at: 1, day: 1 }]);
	// 交易所里他挂着的一件拍品、别人挂的一件
	const lot = (id: string, seller: string, sellerName: string) => ({ id, kind: 'fixed', seller, sellerHash: hashOf(seller), sellerName, sellerAvatar: '🧑', item: 'coffee', price: 5, bid: 0, bidder: null, bidderHash: '', at: Date.now(), endsAt: Date.now() + 86_400_000, extends: 0 });
	data.set('lot:L1', lot('L1', A.id, BAD));
	data.set('lot:L2', lot('L2', B.id, '阿乙'));
	const fresh = world2(data); // 换一个实例：不带内存里的留言缓存，和线上重启后读盘一样
	const cur = (await fresh.call({ action: 'get', ...A })).data.state;
	assert.equal(cur.name, BAD, '读档不改老名字');
	assert.equal((await fresh.call({ action: 'rename', ...A, rev: cur.rev + 5, name: '小明' })).status, 409);
	for (const bad of ['', 'vx:abc_123', 'x'.repeat(300), 42]) {
		const r = await fresh.call({ action: 'rename', ...A, rev: cur.rev, name: bad });
		assert.equal(r.status, 400, JSON.stringify(bad));
		assert.equal(r.data.state.name, BAD);
	}
	assert.equal(data.get('notes:fremantle')[0].name, BAD, '被拒的改名不动留言');
	const done = await fresh.call({ action: 'rename', ...A, rev: cur.rev, name: '小明' });
	assert.ok(done.data.ok, done.data.msg);
	assert.equal(done.data.state.name, '小明');
	assert.equal(data.get('save:' + A.id).state.name, '小明', '落盘了');
	const mineNotes = [...data.get('notes:perth'), ...data.get('notes:fremantle')].filter((n: any) => n.author === hashOf(A.id));
	assert.equal(mineNotes.length, 2);
	assert.ok(mineNotes.every((n: any) => n.name === '小明'), '各地点留言上的旧名字都换了');
	assert.equal(data.get('notes:perth').find((n: any) => n.author === hashOf(B.id)).name, '阿乙', '别人的留言不动');
	assert.equal(JSON.stringify([...data.entries()].filter(([k]) => k.startsWith('notes:') || k.startsWith('rank:') || k.startsWith('save:' + A.id))).includes('13800138'), false, '存档、留言、榜单里都没有旧名字了');
	assert.ok(JSON.stringify(data.get(rk)).includes('小明') && !JSON.stringify(data.get(rk)).includes(BAD), '榜单记录换成新名字');
	assert.equal(data.get('lot:L1').sellerName, '小明', '交易所拍品上的卖家名字也换了');
	// 同一个实例里再看交易所：内存里的拍品表也换了（不只是落盘）
	const mk = JSON.stringify((await fresh.call({ action: 'market', op: 'list', ...B })).data);
	assert.ok(mk.includes('小明') && !mk.includes(BAD), '交易所列表里卖家是新名字');
	assert.equal(data.get('lot:L2').sellerName, '阿乙', '别人的拍品不动');
	assert.deepEqual({ ...data.get('lot:L1'), sellerName: BAD }, { ...lot('L1', A.id, BAD), at: data.get('lot:L1').at, endsAt: data.get('lot:L1').endsAt }, '拍品只动了卖家名字');
	// 页面读到的留言也是新名字（内存缓存跟着改了）
	const listed = (await fresh.call({ action: 'notes', op: 'list', ...B })).data.notes;
	assert.ok(listed.some((n: any) => n.name === '小明') && !listed.some((n: any) => n.name === BAD));
	// 只能改一次
	const again = await fresh.call({ action: 'rename', ...A, rev: done.data.state.rev, name: '小红' });
	assert.equal(again.status, 400);
	assert.equal(data.get('save:' + A.id).state.name, '小明');
});

function world2(data: Map<string, any>) {
	const storage = {
		get: async (k: string) => (data.has(k) ? structuredClone(data.get(k)) : undefined),
		put: async (k: string | Record<string, unknown>, v?: unknown) => { if (typeof k === 'string') data.set(k, structuredClone(v)); else for (const [kk, vv] of Object.entries(k)) data.set(kk, structuredClone(vv)); },
		delete: async (k: string | string[]) => { for (const kk of Array.isArray(k) ? k : [k]) data.delete(kk); return true; },
		list: async (o?: { prefix?: string }) => new Map([...data].filter(([k]) => !o?.prefix || k.startsWith(o.prefix)).map(([k, v]) => [k, structuredClone(v)])),
	};
	const w = new EarthWorld({ storage } as never, {});
	const call = async (body: Record<string, unknown>) => {
		const res = await w.fetch(new Request('https://example.test/api/earth/save', { method: 'POST', body: JSON.stringify(body) }));
		return { status: res.status, data: (await res.json()) as any };
	};
	return { w, call };
}

test('服务端 rename：改名逃不掉屏蔽（按 id 哈希认人）', async () => {
	const { call, data } = world();
	const A = P('c'), B = P('d');
	await call({ action: 'create', ...A, profile: profile('阿丙') });
	await call({ action: 'create', ...B, profile: profile('阿丁') });
	const rec = data.get('save:' + A.id);
	rec.state.name = BAD;
	data.set('save:' + A.id, rec);
	await call({ action: 'notes', op: 'post', ...A, text: '日落很美' });
	const brev = (await call({ action: 'get', ...B })).data.state.rev;
	assert.ok((await call({ action: 'safety', op: 'block', ...B, peer: hashOf(A.id), rev: brev })).data.ok);
	assert.equal((await call({ action: 'notes', op: 'list', ...B })).data.notes.length, 0);
	const arev = (await call({ action: 'get', ...A })).data.state.rev;
	assert.ok((await call({ action: 'rename', ...A, rev: arev, name: '换个马甲' })).data.ok);
	assert.equal((await call({ action: 'notes', op: 'list', ...B })).data.notes.length, 0, '改名后仍然被屏蔽');
	assert.ok(hashOf(A.id) in (await call({ action: 'get', ...B })).data.state.blocked);
});

test('页面接线：只有名字不合规才显示改名入口；提交走 rename 动作并带版本号；成功后在线频道重连', () => {
	const page = readFileSync('src/pages/earth.astro', 'utf8');
	assert.match(page, /nameNeedsFix\(s\.name\) \? `[^`]*data-rename="1"/, '入口只在名字不合规时渲染');
	const i = page.indexOf('async function renameMe(');
	const seg = page.slice(i, page.indexOf('async function safetyOp(', i));
	assert.ok(i > 0 && seg.length > 100);
	assert.match(seg, /action: 'rename', id: cred\.id, key: cred\.key, rev: state\.rev, name/);
	assert.match(seg, /if \(ok && ws\) \{/, '只有改名成功才重连');
	assert.match(page, /closest<HTMLElement>\('[^']*\[data-rename\][^']*'\)/, '点击委托的选择器里有 [data-rename]，不然按钮点了没反应');
	assert.ok(seg.indexOf('ws = null') > 0 && seg.indexOf('ws = null') < seg.indexOf('old.close()') && seg.indexOf('old.close()') < seg.indexOf('connect()'), '先置空再关再连：不走断线重连的等待');
	const j = page.indexOf('else if (d.rename) {');
	const click = page.slice(j, page.indexOf('else if (d.emote && d.to) {', j));
	assert.ok(click.indexOf('nameProblem(') > 0 && click.indexOf('nameProblem(') < click.indexOf('renameMe('), '先在本地过一遍起名规则再提交');
});
