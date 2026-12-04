// 名字和聊天的清洗（npc2）：不可见字符、文字倒转符、空白名字；起名入口的联系方式检测（窄规则，不误伤正常名字）；
// 聊天里用零宽字符、变体选择符、组合符拆开的号码和网址照拦。
// 不可见字符一律用码位拼（U(0x200b)），文件里不贴字面的不可见字符。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkedName, cleanName, createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { cleanChat, cleanNote, contactError, DISPLAY_STRIP_RANGES, hasVisible, nameContactError, stripForDetect, stripForDisplay } from '../../src/game/core/notes.ts';
import { adoptPet } from '../../src/game/core/pets.ts';
import { EarthWorld } from '../../src/game/server/world.ts';
import { getPetKind } from '../../src/game/data/pets.ts';
import { WA } from '../../src/game/data/wa.ts';

const U = (...cps: number[]) => String.fromCodePoint(...cps);
/** 在每两个字之间夹一个码位 */
const split = (s: string, ...cps: number[]) => [...s].join(U(...cps));
const ZWSP = 0x200b, ZWNJ = 0x200c, ZWJ = 0x200d, RLO = 0x202e, WJ = 0x2060, VS16 = 0xfe0f, CGJ = 0x34f, KEYCAP = 0x20e3, TAG_SPACE = 0xe0020, ACUTE = 0x301;
const TECH = U(0x1f469, ZWJ, 0x1f4bb); // 组合表情「女程序员」
const RAINBOW = U(0x1f3f3, VS16, ZWJ, 0x1f308); // 彩虹旗

// 起名入口要拦的写法
const BAD_NAMES = ['0412345678', 'vx:abcde123', '微信号abc', 'a@b', 'Tom.com', 'www.abc', 'QQ：12345', U(0xff10, 0xff14, 0xff11, 0xff12, 0xff13, 0xff14, 0xff15, 0xff16) /* 全角数字 */,
	'http://a', 'wa.me/6141', 't.me/abc', 'ins:abc', 'wechat=abc12', 'abc.com.au', '张三19950101'];
// 不能误伤的正常名字（前六个会被聊天用的 contactError 判成联系方式，所以名字不能直接套用它）
const OK_NAMES = ['Ignacio', 'Linebacker', 'igloohouse', 'wxpython', 'tgirl2000', 'Mr.Me', '小明2026', '旅人', 'GM', 'barista', 'mate',
	'Craig:)', 'Big:D', 'Online:)', 'Deadline:', 'Line:)', 'Big=Boss', 'Deadline:now', 'Mr.Top', 'J.Link', 'x.com', TECH, RAINBOW];

test('展示清洗的字符表：表里每个码位都去掉；零宽连接符和表情变体选择符留着；文件里没有字面的不可见字符', () => {
	let n = 0;
	for (const [a, b] of DISPLAY_STRIP_RANGES) {
		for (let cp = a; cp <= b; cp++, n++) assert.equal(stripForDisplay('a' + U(cp) + 'b'), 'ab', 'U+' + cp.toString(16));
	}
	assert.equal(n, 32 + 33 + 1 + 1 + 2 + 5 + 4 + 1 + 1 + 6 + 1 + 2 + 1 + 1 + 1 + 1 + 1, '表的大小变了要同步改这里和文档');
	// 必须在表里的：软连字符、文字倒转符、零宽空格、词连接符、BOM、韩文填充符、盲文空白
	for (const cp of [0x07, 0x7f, 0xad, 0x61c, 0x115f, 0x1160, 0x180e, ZWSP, 0x200e, 0x200f, 0x202a, RLO, WJ, 0x2066, 0x2069, 0x2800, 0x3164, 0xfeff, 0xffa0]) {
		assert.equal(stripForDisplay(U(cp)), '', 'U+' + cp.toString(16));
	}
	for (const cp of [ZWNJ, ZWJ, VS16]) assert.equal(stripForDisplay('a' + U(cp) + 'b'), 'a' + U(cp) + 'b', '保留 U+' + cp.toString(16));
	assert.equal(stripForDisplay(TECH), TECH);
	assert.equal(stripForDisplay(RAINBOW), RAINBOW);
	// 检测副本：这些全部去掉
	for (const cp of [ZWSP, ZWNJ, ZWJ, RLO, WJ, VS16, CGJ, KEYCAP, TAG_SPACE, ACUTE, 0xad, 0x2800, 0x3164, 0x07]) assert.equal(stripForDetect('a' + U(cp) + 'b'), 'ab', 'U+' + cp.toString(16));
	assert.equal(stripForDetect('a\nb'), 'a\nb', '换行留着：contactError 靠空白分词');
	const src = readFileSync(new URL('../../src/game/core/notes.ts', import.meta.url), 'utf8');
	const literal = [...src].filter((ch) => { const cp = ch.codePointAt(0)!; return cp !== 9 && cp !== 10 && (stripForDisplay(ch) === '' || cp === ZWJ || cp === ZWNJ || (cp >= 0xfe00 && cp <= 0xfe0f)); });
	assert.deepEqual(literal.map((ch) => 'U+' + ch.codePointAt(0)!.toString(16)), [], 'notes.ts 里不该有字面的不可见字符');
});

test('cleanName：去不可见字符和文字倒转符；全是看不见的字符算空；组合表情不拆；幂等', () => {
	assert.equal(cleanName('ab' + U(RLO) + 'cd'), 'abcd');
	assert.equal(cleanName('小' + U(ZWSP) + '明'), '小明');
	assert.equal(cleanName('a' + U(0xad) + 'b' + U(0xfeff) + 'c' + U(0x07)), 'abc');
	for (const blank of [U(0x3164, 0x3164), U(0x2800, 0x2800), U(0x115f), U(0xffa0), U(ZWJ, ZWJ), U(VS16), U(ZWNJ, CGJ), U(ZWSP) + ' ' + U(RLO), U(TAG_SPACE, TAG_SPACE)]) {
		assert.equal(cleanName(blank), '', '空白名字 ' + [...blank].map((c) => c.codePointAt(0)!.toString(16)).join(' '));
	}
	assert.equal(cleanName(TECH), TECH, '组合表情名字不拆');
	assert.equal(cleanName(RAINBOW), RAINBOW);
	assert.equal(cleanName('<b>阿 明</b>"'), 'b阿明/b', '原有的过滤不变');
	assert.equal(cleanName('一二三四五六七八九十一二三四'), '一二三四五六七八九十一二');
	for (const x of [...BAD_NAMES, ...OK_NAMES, 'ab' + U(RLO) + 'cd', U(0x3164), TECH + TECH + TECH + TECH]) {
		assert.equal(cleanName(cleanName(x)), cleanName(x), '幂等 ' + x);
		assert.equal(checkedName(checkedName(x)), checkedName(x), '幂等 ' + x);
	}
});

test('起名入口 checkedName：电话、网址、@、平台名加账号都不行；拆开、超长截断也绕不过；正常名字不误伤', () => {
	for (const bad of BAD_NAMES) assert.equal(checkedName(bad), '', bad);
	// 用不可见字符、变体选择符、组合符、键帽、空白把号码拆开
	for (const cp of [ZWSP, ZWNJ, ZWJ, WJ, VS16, CGJ, TAG_SPACE, ACUTE, 0x20]) assert.equal(checkedName(split('0412345678', cp)), '', '夹 U+' + cp.toString(16));
	assert.equal(checkedName(split('041234', VS16, KEYCAP) + U(VS16, KEYCAP)), '', '键帽数字');
	assert.equal(checkedName(split('www.abc', ZWJ)), '');
	assert.equal(checkedName('v' + U(ZWSP) + 'x:abcde123'), '');
	// 先判定再截断：截到 12 位后只剩 4 个数字，也不放行
	assert.equal(checkedName('abcdefgh0412345678'), '');
	assert.equal(cleanName('abcdefgh0412345678'), 'abcdefgh0412', '展示清洗本身不查联系方式');
	for (const ok of OK_NAMES) assert.equal(checkedName(ok), ok, ok);
	assert.equal(checkedName('ab' + U(RLO) + 'cd'), 'abcd');
	assert.equal(checkedName(undefined), '');
	assert.equal(nameContactError(''), false);
	// 窄规则比 contactError 窄：这几个正常名字 contactError 会拦（有人图省事把名字换成 contactError 时这条会红）
	for (const ok of ['Ignacio', 'Linebacker', 'igloohouse', 'wxpython', 'tgirl2000', 'Mr.Me']) assert.equal(nameContactError(ok), false, ok);
});

test('建档过联系方式检测；读档只做展示清洗，不改老玩家的名字', () => {
	const make = (name: string) => createCharacter({ id: 'name-player', name, avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 7 });
	// 读档：带号码的老名字留着（没有改名入口，改了回不来）；不可见字符洗掉；全是不可见字符的回退
	const reload = (name: string) => sanitizeState({ ...structuredClone(make('阿明')), name })!.name;
	assert.equal(reload('张三19950101'), '张三19950101');
	assert.equal(reload('Ignacio'), 'Ignacio');
	assert.equal(reload('阿' + U(RLO) + '明' + U(ZWSP)), '阿明');
	assert.equal(reload(U(0x3164, 0x2800)), '旅人');
	assert.equal(reload(TECH), TECH);
	// createCharacter 本身只做展示清洗（服务端建档在它前面过 checkedName，见下一条）
	assert.equal(make(U(0x2800)).name, '旅人');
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

test('服务端建档：带联系方式的名字变成「旅人」，正常名字和组合表情名字原样', async () => {
	const { call } = world();
	const mk = async (n: number, name: string) => (await call({ action: 'create', id: `name-chat-player-${n}`, key: String(n).repeat(24), profile: { name, avatar: '🧑', origin: 'student', traits: [] } })).data;
	const bad = await mk(1, '0412345678');
	assert.ok(bad.ok, bad.msg);
	assert.equal(bad.state.name, '旅人');
	assert.equal((await mk(2, split('vx:abcde123', ZWSP))).state.name, '旅人');
	assert.equal((await mk(3, 'abcdefgh0412345678')).state.name, '旅人', '超长截断绕不过');
	assert.equal((await mk(4, 'Ignacio')).state.name, 'Ignacio');
	assert.equal((await mk(5, TECH)).state.name, TECH);
	assert.equal((await mk(6, '阿' + U(RLO) + '明')).state.name, '阿明');
});

test('握手：在线频道的名字过 checkedName（没有 WebSocket 夹具，只能钉源码）', () => {
	const src = readFileSync(new URL('../../src/game/server/world.ts', import.meta.url), 'utf8');
	assert.match(src, /name: guest \? '旅人' : checkedName\(url\.searchParams\.get\('name'\)\) \|\| '旅人'/);
	assert.match(src, /name: checkedName\(prof\.name\)/);
});

test('宠物起名：带联系方式的名字换成默认名；读档不改老宠物名', () => {
	const s = {
		...createCharacter({ id: 'name-pet-player', name: '宠', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 5 }),
		needs: { hunger: 90, energy: 90, hygiene: 90, fun: 50, social: 50 }, clock: 600, cash: 5000, home: { type: 'flat', loc: 'perth', furniture: {} },
	};
	const dog = getPetKind('dog')!;
	const named = (name?: string) => { const r = adoptPet(s as never, WA, 'dog', 'shelter', name); assert.ok(r.ok, r.msg); return r.state.pet!.name; };
	assert.equal(named('旺财'), '旺财');
	const fallback = named();
	assert.ok(dog.names.includes(fallback));
	for (const bad of ['0412345678', 'vx:abcde123', split('0412345678', ZWSP), 'wa.me/6141', U(0x3164)]) assert.equal(named(bad), fallback, bad);
	assert.equal(named('Ignacio'), 'Ignacio');
	assert.equal(named('旺' + U(RLO) + '财'), '旺财');
	// 读档：老宠物名只做展示清洗
	const saved = structuredClone(adoptPet(s as never, WA, 'dog', 'shelter', '旺财').state);
	saved.pet!.name = '豆豆19950101';
	assert.equal(sanitizeState(saved)!.pet!.name, '豆豆19950101');
});

test('contactError：用零宽字符、变体选择符、组合符、键帽、标签字符拆开的号码和网址照拦', () => {
	for (const cp of [ZWSP, ZWNJ, ZWJ, WJ, VS16, CGJ, TAG_SPACE, ACUTE, 0xad, 0x2800]) {
		assert.ok(contactError(split('0412345678', cp)), '号码夹 U+' + cp.toString(16));
		assert.ok(contactError(split('www.abc', cp)), '网址夹 U+' + cp.toString(16));
	}
	assert.ok(contactError('0' + U(ZWSP) + '4' + U(ZWSP) + '1' + U(ZWSP) + '2 345 678'));
	assert.ok(contactError(split('0412345', VS16, KEYCAP) + U(VS16, KEYCAP)), '键帽数字');
	assert.ok(contactError('加我 w' + U(WJ) + 'x: abc12345'));
	assert.ok(contactError('w' + U(CGJ) + 'w' + U(CGJ) + 'w.abc.c' + U(CGJ) + 'om'));
	// 正常内容不受影响（含带表情、带重音字母的）
	for (const ok of ['一起去海边吗', '我在珀斯，下午 3:30 出发', '门票 $45', '今天写代码 ' + TECH, RAINBOW + ' 游行在周六', 'café 的咖啡不错', '2026-11-17 日落很美']) assert.equal(contactError(ok), undefined, ok);
});

test('cleanChat：去文字倒转符和零宽空格；组合表情不拆；空消息丢掉；拆开的号码不发；截长', () => {
	assert.deepEqual(cleanChat('a' + U(RLO) + 'b' + U(ZWSP) + 'c' + U(0x07), 120), { text: 'abc' });
	assert.deepEqual(cleanChat('  大家好  ', 120), { text: '大家好' });
	assert.deepEqual(cleanChat(TECH + ' 上班了 ' + RAINBOW, 120), { text: TECH + ' 上班了 ' + RAINBOW }, '组合表情原样转发');
	for (const blank of ['', '   ', U(ZWJ), U(VS16, ZWJ), U(0x3164, 0x2800), U(RLO, ZWSP), undefined, null]) assert.deepEqual(cleanChat(blank, 120), { text: '' });
	for (const bad of [split('0412345678', ZWJ), split('0412345678', VS16), split('www.abc', ZWNJ), '0412 345 678', 'wa.me/123']) {
		const r = cleanChat(bad, 120);
		assert.ok('error' in r && /^聊天里不能带/.test(r.error), bad);
	}
	assert.deepEqual(cleanChat('好'.repeat(200), 120), { text: '好'.repeat(120) });
	assert.equal(hasVisible(U(ZWJ, VS16) + ' '), false);
	assert.equal(hasVisible(TECH), true);
});

test('留言板共用同一套：倒转符照去，组合表情不拆，全是不可见字符的不收', () => {
	assert.deepEqual(cleanNote('a' + U(RLO) + 'b' + U(0x07) + 'c'), { text: 'abc' });
	assert.deepEqual(cleanNote('日落真美 ' + RAINBOW), { text: '日落真美 ' + RAINBOW });
	assert.ok('error' in cleanNote(U(ZWJ, VS16)));
	assert.ok('error' in cleanNote(U(0x3164) + ' ' + U(0x2800)));
	assert.ok('error' in cleanNote('电话 ' + split('0412345678', ZWJ)));
});

test('在线频道：聊天走 cleanChat——倒转符去掉后转发，组合表情原样，拆开的号码不转发只告诉发的人，空白消息不转发', () => {
	const w = new EarthWorld({ storage: {} } as never, {}) as any;
	const box = () => ({ got: [] as any[], send(m: string) { this.got.push(JSON.parse(m)); } });
	const a = box(), b = box();
	w.sockets.set(a, { id: 'aaaaaaaaaaaa', name: 'A', avatar: '🧑', loc: 'perth' });
	w.sockets.set(b, { id: 'bbbbbbbbbbbb', name: 'B', avatar: '🧑', loc: 'perth' });
	const locs = new Set(WA.locations.map((l) => l.id));
	const say = (text: string) => w.onMessage(a, JSON.stringify({ t: 'chat', text }), locs);
	const chats = () => b.got.filter((m) => m.t === 'chat').map((m) => m.text);
	say('你' + U(RLO) + '好' + U(ZWSP) + U(0xfeff));
	assert.deepEqual(chats(), ['你好']);
	say(TECH);
	assert.deepEqual(chats(), ['你好', TECH]);
	say(split('0412345678', ZWJ));
	say(split('0412345678', VS16));
	say(split('www.abc', ZWSP));
	assert.equal(chats().length, 2, '拆开的号码、网址不转发');
	assert.equal(a.got.filter((m) => m.t === 'notice' && /没发出去：聊天里不能带/.test(m.msg)).length, 3);
	const notices = a.got.length;
	say(U(ZWJ, VS16));
	say(U(0x3164));
	assert.equal(chats().length, 2, '空白消息不转发');
	assert.equal(a.got.length, notices, '也不提示');
});

test('宽松档只放开数字个数这一条，而且握手不用它（握手的名字是客户端自己填的）', () => {
	for (const ok of ['张三19950101', 'user123456']) {
		assert.equal(checkedName(ok), '', '严格档不收 ' + ok);
		assert.equal(checkedName(ok, false), ok, '宽松档照常显示 ' + ok);
	}
	for (const bad of ['a@b.co', 'www.abc.com', 'wx:abc12345', 't.me/abc']) assert.equal(checkedName(bad, false), '', bad);
	// 握手那一行不能带 false：否则有存档的人自己拼连接地址，就能顶着电话号码出现在频道里
	const src = readFileSync(new URL('../../src/game/server/world.ts', import.meta.url), 'utf8');
	assert.doesNotMatch(src, /checkedName\([^)]*,\s*false\)/);
	for (const tel of ['0412345678', '13800138000', 'QQ1234567890']) assert.equal(checkedName(tel), '', tel);
});

test('起名检测不会被超长输入拖慢（正则不做平方级回溯），超长的整体拒绝', () => {
	// 直接测判定函数：checkedName 另有长度上限挡在前面，测它看不出正则有没有退化
	for (const s of ['a'.repeat(48000), 'line'.repeat(12000), 'ab.c'.repeat(12000)]) {
		const t0 = performance.now();
		nameContactError(s);
		assert.ok(performance.now() - t0 < 200, `判定 ${s.slice(0, 8)}… 用了 ${Math.round(performance.now() - t0)}ms`);
	}
	assert.equal(checkedName('小' + 'a'.repeat(200)), '');
	assert.equal(checkedName('阿'.repeat(12)), '阿'.repeat(12));
});

test('不显示字形的符号（对象替换符、音乐空符头）不算可见字', () => {
	for (const cp of [0xfffc, 0x1d159]) {
		assert.equal(cleanName(String.fromCodePoint(cp).repeat(3)), '', cp.toString(16));
		assert.deepEqual(cleanChat(String.fromCodePoint(cp), 80), { text: '' });
		// 检测侧另有一张表（INVISIBLE_FILLERS），上面两条走不到它
		const c = String.fromCodePoint(cp);
		assert.equal(hasVisible(c), false, cp.toString(16));
		assert.equal(stripForDetect('a' + c + 'b'), 'ab');
		assert.equal(nameContactError('www' + c + '.abc' + c + '.com'), true);
	}
});
