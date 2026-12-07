// NPC 闲聊讲「当地人才知道」（core/engine.ts npcTip / localTipCount，存档字段 tipsHeard）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanTipsHeard, createCharacter, LOCAL_TIPS_MAX, sanitizeState } from '../../src/game/core/character.ts';
import { interactNpc, localTipCount, localTips, npcsAt, npcTip } from '../../src/game/core/engine.ts';
import type { PlayerState } from '../../src/game/core/types.ts';
import { FACTS, LOCAL_TIPS } from '../../src/game/data/facts.ts';
import { NPCS } from '../../src/game/data/npcs.ts';
import { getRegion, WA, WORLD } from '../../src/game/data/wa.ts';
import { factBase, newFact } from '../../src/game/ui/fact-toast.ts';

const SA = getRegion('sa')!;
const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const base = createCharacter({ id: 'tips-1', name: '测', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 3 });
const make = (o: Partial<PlayerState>): PlayerState => ({ ...structuredClone(base), ...o });
const npc = (id: string) => NPCS.find((n) => n.id === id)!;
const smooth = (o: Partial<PlayerState>) => make({ ...o, skills: { ...base.skills, charisma: 100 } }); // 魅力满，检定必过

test('每个地点的当地人才知道不超过存档校验的上限', () => {
	for (const list of Object.values(LOCAL_TIPS)) assert.ok(list.length <= LOCAL_TIPS_MAX);
});

test('存档 tipsHeard：新角色为空；旧存档缺字段、各种坏值都不抛错；钳到 1–3；不认识的地点去掉；幂等', () => {
	assert.deepEqual(base.tipsHeard, {});
	const locs = new Set(WORLD.locations.map((l) => l.id));
	for (const bad of [undefined, null, 'x', 3, [], [1, 2], NaN, { __proto__: { bunbury: 2 } }]) assert.deepEqual(cleanTipsHeard(bad, locs), {});
	assert.deepEqual(cleanTipsHeard({ bunbury: 2.7, geraldton: 99, adelaide: 0, pemberton: -1, esperance: '1', nowhere: 1, 'monkey-mia': Infinity }, locs), { bunbury: 2, geraldton: 3 });
	const raw = JSON.parse(JSON.stringify({ ...base, tipsHeard: { bunbury: 1, nowhere: 2 } }));
	const once = sanitizeState(raw, locs)!;
	assert.deepEqual(once.tipsHeard, { bunbury: 1 });
	assert.deepEqual(sanitizeState(JSON.parse(JSON.stringify(once)), locs), once, '幂等');
	const old = JSON.parse(JSON.stringify(base));
	delete old.tipsHeard;
	assert.deepEqual(sanitizeState(old, locs)!.tipsHeard, {}, '旧存档');
});

test('解锁条数 = 到访次数 + 听来的条数，不超过总条数', () => {
	assert.equal(localTipCount(make({ visited: {}, tipsHeard: { bunbury: 1 } }), 'bunbury'), 1);
	assert.equal(localTipCount(make({ visited: { bunbury: 1 }, tipsHeard: { bunbury: 1 } }), 'bunbury'), 2);
	assert.equal(localTipCount(make({ visited: { bunbury: 2 }, tipsHeard: { bunbury: 3 } }), 'bunbury'), 3);
	assert.deepEqual(localTips(make({ visited: {}, tipsHeard: { bunbury: 2 } }), 'bunbury').map((t) => t.unlocked), [true, true, false]);
	assert.equal(localTipCount(make({ tipsHeard: { kalgoorlie: 2 } }), 'kalgoorlie'), 0, '没有当地常识的地点');
});

test('NPC 讲哪条：先讲此地，再讲 TA 常驻的地方，再轮到这张地图上别处；全解锁了不讲', () => {
	const rosa = npc('rosa');
	assert.equal(rosa.loc, 'bunbury');
	// 在杰拉尔顿碰到罗莎：先讲杰拉尔顿
	const g = npcTip(make({ loc: 'geraldton', visited: { geraldton: 1 } }), WA, rosa, 0)!;
	assert.deepEqual([g.loc, g.index, g.total], ['geraldton', 1, 3]);
	assert.equal(g.fact, LOCAL_TIPS.geraldton[1]);
	// 杰拉尔顿都解锁了：讲罗莎常驻的班伯里
	const b = npcTip(make({ loc: 'geraldton', visited: { geraldton: 3 } }), WA, rosa, 0)!;
	assert.deepEqual([b.loc, b.index], ['bunbury', 0]);
	// 米娅在珀斯（常驻地）：先讲珀斯的下一条（第 1 次到访已解锁第 1 条）
	const mia = npc('mia');
	const here = npcTip(make({ loc: 'perth' }), WA, mia, 0)!;
	assert.deepEqual([here.loc, here.index], ['perth', 1]);
	// 珀斯都解锁了：轮到西澳别处，同一天结果一样，换天会换地方
	const s = make({ loc: 'perth', tipsHeard: { perth: 2 } });
	const picks = new Set<string>();
	for (let d = 0; d < 40; d++) {
		const t = npcTip(s, WA, mia, d)!;
		assert.deepEqual(npcTip(s, WA, mia, d), t);
		assert.ok(WA.locations.some((l) => l.id === t.loc), `${t.loc} 在西澳地图上`);
		assert.equal(t.index, 0);
		picks.add(t.loc);
	}
	assert.ok(picks.size >= 5, `轮换到多个地方（${picks.size}）`);
	// 南澳地图只讲南澳的
	for (let d = 0; d < 20; d++) assert.ok(SA.locations.some((l) => l.id === npcTip(make({ loc: 'adelaide', visited: { adelaide: 9 } }), SA, mia, d)!.loc));
	// 西澳全都解锁了
	const all = Object.fromEntries(Object.entries(LOCAL_TIPS).map(([k, v]) => [k, v.length]));
	assert.equal(npcTip(make({ loc: 'perth', tipsHeard: all }), WA, mia, 0), undefined);
});

test('闲聊：聊得投机时讲一条并记下，寒暄几句不讲；当天解锁、卡片算解锁', () => {
	const s = smooth({ clock: at(9, 1), tipsHeard: { perth: 2 } }); // 珀斯的都解锁了，米娅讲别处的
	assert.deepEqual(npcsAt(s, WA).map((a) => a.npc.id), ['mia']);
	const r = interactNpc(s, WA, 'mia', 'chat');
	assert.ok(r.ok, r.msg);
	assert.match(r.msg, /聊得很投机/);
	const added = Object.entries(r.state.tipsHeard).filter(([k]) => k !== 'perth');
	assert.equal(added.length, 1);
	const [loc, n] = added[0];
	assert.equal(n, 1);
	assert.equal(r.state.tipsHeard.perth, 2);
	const name = WA.locations.find((l) => l.id === loc)!.name;
	assert.ok(r.msg.includes(`【当地人才知道 · ${name}（1/${LOCAL_TIPS[loc].length}）】听米娅说：${LOCAL_TIPS[loc][0].text}`), r.msg);
	assert.equal(localTips(r.state, loc)[0].unlocked, true);
	assert.deepEqual(s.tipsHeard, { perth: 2 }, '不改入参');
	assert.ok(r.state.journal.some((l) => l.text.includes(LOCAL_TIPS[loc][0].text)), '记进日志');
	// 寒暄：魅力 0，找一天检定没过的
	let plain = 0;
	for (let d = 1; d < 30; d++) {
		const p = interactNpc(make({ clock: at(9, d), seed: d, skills: { ...base.skills, charisma: 0 } }), WA, 'mia', 'chat');
		if (!p.ok || !/寒暄/.test(p.msg)) continue;
		plain++;
		assert.deepEqual(p.state.tipsHeard, {});
		assert.doesNotMatch(p.msg, /当地人才知道/);
	}
	assert.ok(plain >= 1, '找到了寒暄的一天');
});

test('在班伯里和罗莎聊：讲班伯里的下一条；聊完再到访，弹的是再往后一条', () => {
	let s = smooth({ loc: 'bunbury', visited: { perth: 1, bunbury: 1 } });
	let day = 0;
	while (!npcsAt({ ...s, clock: at(10, day) }, WA).some((a) => a.npc.id === 'rosa')) day++;
	s = { ...s, clock: at(10, day) };
	const r = interactNpc(s, WA, 'rosa', 'chat');
	assert.ok(r.ok, r.msg);
	assert.deepEqual(r.state.tipsHeard, { bunbury: 1 });
	assert.ok(r.msg.includes(LOCAL_TIPS.bunbury[1].text), '第 1 条到访已解锁，讲第 2 条');
	// 第二天再聊：已经听过一条，再讲下一条，累加
	let d2 = day + 1;
	while (!npcsAt({ ...r.state, clock: at(10, d2) }, WA).some((a) => a.npc.id === 'rosa')) d2++;
	const r2 = interactNpc({ ...r.state, clock: at(10, d2) }, WA, 'rosa', 'chat');
	assert.ok(r2.ok, r2.msg);
	assert.deepEqual(r2.state.tipsHeard, { bunbury: 2 });
	assert.ok(r2.msg.includes(LOCAL_TIPS.bunbury[2].text));
	// 基线里的听来条数要按基线算：基线没听过，这一版听了两条又到访一次，新解锁到第 3 条（不能拿这一版的听来条数当基线）
	const t0 = newFact({ id: s.id, visited: { perth: 1, bunbury: 1 }, tipsHeard: {} }, { ...s, visited: { perth: 1, bunbury: 2 }, tipsHeard: { bunbury: 2 } })!;
	assert.deepEqual([t0.local, t0.index], [true, 2]);
	// 聊天本身不弹到达提示（到访次数没涨）
	assert.equal(newFact(factBase(s), r.state), null);
	// 再来一次班伯里：解锁第 3 条
	const before = factBase(r.state);
	const again = { ...r.state, visited: { ...r.state.visited, bunbury: 2 } };
	const t = newFact(before, again)!;
	assert.deepEqual([t.local, t.index], [true, 2]);
	// 当地常识都听完了再来：弹小知识
	const done = { ...again, tipsHeard: { bunbury: 3 } };
	const t2 = newFact({ ...factBase(done), visited: { ...done.visited, bunbury: 1 } }, done)!;
	assert.deepEqual([t2.local, t2.index], [false, 1]);
	assert.equal(t2.fact, FACTS.bunbury[1]);
});

test('知己讲近况时一定讲一条：不看检定、先讲 TA 常驻的地方；一次聊天最多一条；没到期不讲', () => {
	// 顺序：知己先讲常驻地，再讲此地
	const rosa = npc('rosa');
	const h = npcTip(make({ loc: 'geraldton', visited: { geraldton: 1 } }), WA, rosa, 0, true)!;
	assert.deepEqual([h.loc, h.index], ['bunbury', 0]);
	const h2 = npcTip(make({ loc: 'geraldton', visited: { geraldton: 1 }, tipsHeard: { bunbury: 3 } }), WA, rosa, 0, true)!;
	assert.deepEqual([h2.loc, h2.index], ['geraldton', 1], '常驻地讲完了讲此地');
	// 米娅是知己、魅力 0：每次都寒暄，到期那次照样讲一条
	let d = 1;
	while (!npcsAt(make({ clock: at(10, d) }), WA).some((a) => a.npc.id === 'mia')) d++;
	const bestie = { score: 95, last: { chat: d - 1 }, seen: [10, 30, 60, 90], known: [], bond: d - 10 };
	let plainConfide = 0;
	for (let seed = 1; seed < 40 && !plainConfide; seed++) {
		const s = make({ loc: 'perth', tipsHeard: { perth: 2 }, clock: at(10, d), seed, skills: { ...base.skills, charisma: 0 }, relations: { mia: structuredClone(bestie) } });
		const r = interactNpc(s, WA, 'mia', 'chat');
		assert.ok(r.ok, r.msg);
		assert.match(r.msg, /【近况】/);
		if (!/寒暄/.test(r.msg)) continue;
		plainConfide++;
		const heard = Object.entries(r.state.tipsHeard).filter(([k]) => k !== 'perth');
		assert.equal(heard.length, 1);
		assert.equal(heard[0][1], 1);
		assert.ok(r.msg.includes(`米娅还悄悄告诉你：${LOCAL_TIPS[heard[0][0]][0].text}`), r.msg);
		// 没到下一期：寒暄不讲
		let d2 = d + 1;
		while (!npcsAt({ ...r.state, clock: at(10, d2) }, WA).some((a) => a.npc.id === 'mia')) d2++;
		assert.ok(d2 - d < 7, '下一次见面还没到下一期');
		let plainLater = 0;
		for (let s2 = 1; s2 < 60 && !plainLater; s2++) {
			const r2 = interactNpc({ ...r.state, clock: at(10, d2), seed: s2 }, WA, 'mia', 'chat');
			assert.ok(r2.ok, r2.msg);
			assert.doesNotMatch(r2.msg, /【近况】/);
			if (!/寒暄/.test(r2.msg)) continue;
			plainLater++;
			assert.deepEqual(r2.state.tipsHeard, r.state.tipsHeard, '知己没到期、只寒暄：不讲');
		}
		assert.equal(plainLater, 1, '找到了没到期又只寒暄的一次');
	}
	assert.equal(plainConfide, 1, '找到了寒暄却讲近况的一次');
	// 聊得投机又讲近况：只讲一条
	const g = interactNpc(smooth({ loc: 'perth', clock: at(10, d), relations: { mia: structuredClone(bestie) } }), WA, 'mia', 'chat');
	assert.match(g.msg, /聊得很投机/);
	assert.match(g.msg, /【近况】/);
	assert.equal(Object.values(g.state.tipsHeard).reduce((a, b) => a + b, 0), 1);
	assert.equal(g.msg.split('【当地人才知道').length - 1, 1);
	assert.match(g.msg, /米娅还悄悄告诉你/);
	// 不是知己：寒暄不讲（上面「闲聊」那条测过），投机时说「听米娅说」
	const n = interactNpc(smooth({ loc: 'perth', clock: at(10, d), relations: { mia: { ...structuredClone(bestie), bond: undefined } } }), WA, 'mia', 'chat');
	assert.doesNotMatch(n.msg, /【近况】|悄悄告诉你/);
	assert.match(n.msg, /听米娅说/);
});

test('知己讲近况先讲常驻地：周日在玛格丽特河碰到罗莎，知己讲班伯里，平常讲玛格丽特河', () => {
	assert.ok(LOCAL_TIPS['margaret-river']?.length && LOCAL_TIPS.bunbury?.length);
	let d = 1;
	while (!npcsAt(make({ loc: 'margaret-river', clock: at(11, d) }), WA).some((a) => a.npc.id === 'rosa')) d++;
	const rel = { score: 95, last: { chat: d - 1 }, seen: [10, 30, 60, 90], known: [], bond: d - 10 };
	const s = smooth({ loc: 'margaret-river', visited: { perth: 1, 'margaret-river': 1 }, clock: at(11, d), relations: { rosa: rel } });
	const c = interactNpc(s, WA, 'rosa', 'chat');
	assert.match(c.msg, /【近况】/);
	assert.deepEqual(c.state.tipsHeard, { bunbury: 1 }, '知己先讲班伯里');
	assert.ok(c.msg.includes(`罗莎还悄悄告诉你：${LOCAL_TIPS.bunbury[0].text}`));
	const g = interactNpc({ ...s, relations: { rosa: { ...rel, bond: undefined } } }, WA, 'rosa', 'chat');
	assert.deepEqual(g.state.tipsHeard, { 'margaret-river': 1 }, '平常先讲此地');
	assert.ok(g.msg.includes(`听罗莎说：${LOCAL_TIPS['margaret-river'][1].text}`), '第 1 条到访已解锁，讲第 2 条');
});
