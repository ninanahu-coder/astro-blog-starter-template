// 第二十六轮体检 U12–U14（docs/earth-game/loop-audit-r26.md，用户 2026-12-06 选 A）：
// U12「找人聊聊」每天一次、没熟人只缓解压力；U13 吃饭和露营的地点限制、任何地点都吃得上饭；U14 宠物陪玩随好感和喂食缩放、高好感减独居的孤单。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { activeMoodlets } from '../../src/game/core/attributes.ts';
import { cleanTalkDay, createCharacter, sanitizeState } from '../../src/game/core/character.ts';
import { activitiesAt, getLocation } from '../../src/game/core/engine.ts';
import { foodNow } from '../../src/game/core/food.ts';
import { hasConfidant, mindScores } from '../../src/game/core/mind.ts';
import { livesAlone, petAction, petCompany, petStatus, playScale } from '../../src/game/core/pets.ts';
import { ACTIVITIES, CAMP_KINDS, MEAL_ACTS, TOWN_KINDS } from '../../src/game/data/activities.ts';
import { MIND, TALK } from '../../src/game/data/mind.ts';
import { MOODLETS } from '../../src/game/data/moodlets.ts';
import { PET, getPetKind } from '../../src/game/data/pets.ts';
import { SIDE_QUESTS } from '../../src/game/data/quests.ts';
import { STORY } from '../../src/game/data/story.ts';
import { WISHES } from '../../src/game/data/wishes.ts';
import { WA, WORLD } from '../../src/game/data/wa.ts';
import { mindButton } from '../../src/game/ui/mood-card.ts';
import type { Flatmate, Pet, PlayerState } from '../../src/game/core/types.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const make = (over: Partial<PlayerState> = {}, origin = 'student'): PlayerState => ({
	...createCharacter({ id: 'r26-life', name: '测', avatar: '🧑', origin, region: 'wa', spawn: WA.spawn, seed: 11 }),
	needs: { hunger: 90, energy: 90, hygiene: 90, fun: 60, social: 60 },
	loc: 'perth', cash: 500, clock: at(10, 10), nextWeek: 99999, mind: { day: 10, low: 0 },
	...over,
});
const ids = (s: PlayerState) => activeMoodlets(s).map((m) => m.def.id).sort();
const friend = (score: number) => ({ score, last: {}, seen: [], known: [] });
const mate = (vibe: number): Flatmate => ({ id: 'lena', vibe, since: 0, owes: 0 });
const worried = (over: Partial<PlayerState> = {}) => {
	const s = make(over);
	s.moodlets = [{ id: 'lonely', until: at(20, 10) }, { id: 'homesick', until: at(20, 10) }, { id: 'stressed', until: at(20, 10) }];
	return s;
};
const talk = (s: PlayerState) => applyAction(s, WA, { t: 'mind', op: 'talk' });

// ---------- U12 ----------

test('U12 找人聊聊：没有熟人只能倾诉一下，只化解压力，孤单和想家还在', () => {
	const s = worried();
	assert.equal(hasConfidant(s), false);
	const r = talk(s);
	assert.ok(r.ok, r.msg);
	assert.deepEqual(ids(r.state), ['homesick', 'lonely', TALK.alone.moodlet]);
	assert.deepEqual(MOODLETS.find((m) => m.id === TALK.alone.moodlet)?.relieves, ['stressed']);
	assert.match(r.msg, /倾诉社区/);
});

test('U12 找人聊聊：有熟人（好感够的 NPC，或关系好的室友）三种心事都化解', () => {
	const npc = talk(worried({ relations: { mia: friend(MIND.friendScore) } }));
	assert.ok(npc.ok, npc.msg);
	assert.deepEqual(ids(npc.state), ['talked-it-out']);
	const flat = (vibe: number, sublet = false) => worried({ flatshare: { ...make().flatshare, mates: [mate(vibe)], sublet } });
	assert.equal(hasConfidant(flat(TALK.mateVibe)), true, '室友关系到门槛算熟人');
	assert.deepEqual(ids(talk(flat(TALK.mateVibe)).state), ['talked-it-out']);
	assert.equal(hasConfidant(flat(TALK.mateVibe - 1)), false, '关系差一点不算');
	assert.equal(hasConfidant(flat(80, true)), false, '房间转租出去了，室友不在身边');
	assert.equal(hasConfidant(worried({ relations: { mia: friend(MIND.friendScore - 1) } })), false, 'NPC 好感差一点不算');
});

test('U12 找人聊聊：每个游戏日一次，第二天才能再聊；按钮写明每天一次，聊过就灰掉', () => {
	const s = make({ relations: { mia: friend(50) } });
	const first = talk(s);
	assert.ok(first.ok, first.msg);
	assert.equal(first.state.talkDay, 10);
	const again = talk(first.state);
	assert.equal(again.ok, false);
	assert.match(again.msg, /今天已经找人聊过了/);
	assert.match(mindButton(first.state, 'talk'), /disabled title="今天已经找人聊过了，明天再聊"/);
	assert.match(mindButton(s, 'talk'), /每天一次/);
	assert.doesNotMatch(mindButton(s, 'talk'), /disabled/);
	const tomorrow = talk({ ...first.state, clock: at(9, 11) });
	assert.ok(tomorrow.ok, tomorrow.msg);
	// 打视频不受影响
	assert.ok(applyAction(first.state, WA, { t: 'mind', op: 'call' }).ok);
});

test('U12 存档：talkDay 新角色 −1；旧存档缺字段时按身上今天的聊天心情推断；坏值钳住；幂等', () => {
	assert.equal(createCharacter({ id: 'x', name: 'x', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 1 }).talkDay, -1);
	const old = structuredClone(make()) as Partial<PlayerState>;
	delete old.talkDay;
	assert.equal(sanitizeState(old)!.talkDay, -1, '没聊过');
	const talked = structuredClone(talk(make()).state) as Partial<PlayerState>;
	delete talked.talkDay;
	assert.equal(sanitizeState(talked)!.talkDay, 10, '身上有今天刚得的「倾诉了一下」：升级后当天不能再聊');
	const clock = at(10, 10);
	for (const bad of [null, 'x', NaN, Infinity, -5, [], {}]) assert.equal(cleanTalkDay(bad, clock, []), -1, String(bad));
	assert.equal(cleanTalkDay(1e9, clock, []), 10, '将来的日子按今天');
	assert.equal(cleanTalkDay(7.9, clock, []), 7);
	// 昨天聊的、今天还没过期的心情不算今天
	assert.equal(cleanTalkDay(undefined, clock, [{ id: 'talked-it-out', until: at(9, 10) + 60 }]), -1);
	const a = sanitizeState(make({ talkDay: 9 }))!;
	assert.deepEqual(sanitizeState(a), a, '幂等');
});

// ---------- U13 ----------

test('U13 吃顿饭只在城镇类地点、营业时段；偏远的公园和内陆是更贵的公路餐馆', () => {
	const eat = ACTIVITIES.find((a) => a.id === 'eat')!;
	const road = ACTIVITIES.find((a) => a.id === 'eat-roadhouse')!;
	assert.deepEqual([...eat.kinds!].sort(), [...TOWN_KINDS].sort());
	assert.ok((road.requires?.cash ?? 0) > (eat.requires?.cash ?? 0), '公路餐馆比镇上贵');
	assert.ok(-(road.fx.cash ?? 0) > -(eat.fx.cash ?? 0));
	for (const loc of WORLD.locations) {
		const day = activitiesAt(make({ loc: loc.id, clock: at(12, 10) }), WORLD);
		const meal = day.filter((x) => (MEAL_ACTS as readonly string[]).includes(x.act.id)).map((x) => x.act.id);
		assert.deepEqual(meal, [TOWN_KINDS.includes(loc.kind) ? 'eat' : 'eat-roadhouse'], `${loc.id}（${loc.kind}）中午有且只有一种在外面吃饭的地方`);
	}
	const night = activitiesAt(make({ clock: at(23, 10) }), WA).find((x) => x.act.id === 'eat')!;
	assert.match(night.blocked ?? '', /营业时间/);
	assert.equal(applyAction(make({ clock: at(3, 10) }), WA, { t: 'activity', id: 'eat' }).ok, false, '半夜饭馆关门');
	assert.equal(applyAction(make({ loc: 'pinnacles', clock: at(12, 10) }), WA, { t: 'activity', id: 'eat' }).ok, false, '国家公园里没有饭馆');
	const r = applyAction(make({ loc: 'pinnacles', clock: at(12, 10), needs: { hunger: 20, energy: 90, hygiene: 90, fun: 60, social: 60 } }), WA, { t: 'activity', id: 'eat-roadhouse' });
	assert.ok(r.ok, r.msg);
	assert.equal(r.state.cash, 500 + (road.fx.cash ?? 0));
	assert.ok(r.state.needs.hunger > 60);
});

test('U13 心愿、周任务、主线「在外面吃饭」都认公路餐馆', () => {
	const steps = [
		...WISHES.filter((w) => w.done.t === 'activity' && w.done.ids.includes('eat')).map((w) => w.done),
		...SIDE_QUESTS.flatMap((q) => q.steps).map((x) => x.act).filter((a) => a?.t === 'activity' && a.ids.includes('eat')),
		...STORY.flatMap((c) => c.steps).map((g) => g.act).filter((a) => a?.t === 'activity' && a.ids.includes('eat')),
	] as { ids: string[] }[];
	assert.ok(steps.length >= 3);
	for (const s of steps) for (const id of MEAL_ACTS) assert.ok(s.ids.includes(id), `${s.ids.join(',')} 缺 ${id}`);
});

test('U13 露营只限国家公园、内陆、海岸；城里去救助中心过夜，每个地点都有不花钱的过夜办法', () => {
	const camp = ACTIVITIES.find((a) => a.id === 'sleep-camp')!;
	assert.deepEqual([...camp.kinds!].sort(), [...CAMP_KINDS].sort());
	assert.deepEqual([...CAMP_KINDS].sort(), ['coast', 'outback', 'park']);
	const perth = applyAction(make({ clock: at(22, 10) }), WA, { t: 'activity', id: 'sleep-camp' });
	assert.equal(perth.ok, false, '珀斯不能露营');
	const shelter = applyAction(make({ clock: at(22, 10), needs: { hunger: 90, energy: 20, hygiene: 50, fun: 60, social: 60 } }), WA, { t: 'activity', id: 'sleep-shelter' });
	assert.ok(shelter.ok, shelter.msg);
	assert.equal(shelter.state.cash, 500, '救助中心免费');
	assert.ok(!ids(shelter.state).includes('camp-calm'), '没有星空下醒来的好心情');
	assert.ok(ids(shelter.state).includes('shelter-relief'), '有一晚安稳去处的小幅补偿');
	const coast = applyAction(make({ loc: 'albany', clock: at(22, 10) }), WA, { t: 'activity', id: 'sleep-camp' });
	assert.ok(coast.ok, coast.msg);
	const shelterAct = ACTIVITIES.find((a) => a.id === 'sleep-shelter')!;
	const campMood = MOODLETS.find((m) => m.id === 'camp-calm')!;
	const shelterMood = MOODLETS.find((m) => m.id === 'shelter-relief')!;
	assert.ok(shelterMood.value < campMood.value && shelterMood.hours < campMood.hours, '救助中心心情不能胜过野外露营');
	assert.ok((shelterAct.fx.needs?.energy ?? 0) < (camp.fx.needs?.energy ?? 0), '救助中心床仍比露营差');
	for (const loc of WORLD.locations) {
		const free = activitiesAt(make({ loc: loc.id, clock: at(22, 10) }), WORLD).filter((x) => x.act.bed && !x.act.requires?.cash).map((x) => x.act.id);
		assert.ok(free.length >= 1, `${loc.id} 要有不花钱的过夜办法`);
		assert.equal(free.includes('sleep-camp'), CAMP_KINDS.includes(loc.kind), `${loc.id}（${loc.kind}）露营`);
	}
});

test('U13 不卡死：每个地点、每个钟点，身上有 $50 都能马上吃上东西（饭馆、公路餐馆、野外找吃的、便利店）', () => {
	const misses: string[] = [];
	for (const loc of WORLD.locations) {
		for (let h = 0; h < 24; h++) {
			const s = make({ loc: loc.id, cash: 50, inventory: {}, clock: at(h, 10) });
			const way = foodNow(s, WORLD);
			if (!way || way.kind === 'wait') misses.push(`${loc.id}@${h}:${way?.kind ?? '无'}`);
		}
	}
	assert.deepEqual(misses, []);
	// 饭馆关门时先吃包里的，再去商店买
	const late = make({ clock: at(23, 10), inventory: { snack: 1 } });
	assert.equal(foodNow(late, WA)?.kind, 'use');
	const buy = foodNow({ ...late, inventory: {} }, WA);
	assert.equal(buy?.kind, 'buy');
	// 一分钱没有的半夜城里：还能捡空瓶换押金（哪里都能做）凑钱
	const broke = make({ clock: at(23, 10), cash: 0, inventory: {} });
	assert.equal(foodNow(broke, WA)?.kind, 'wait', '只剩等饭馆开门');
	assert.ok(activitiesAt(broke, WA).some((x) => x.act.id === 'recycle' && !x.blocked));
});

test('U13 复核：夜里饭馆关门时不把饮用水、电解质冲剂当饭推荐', () => {
	const late = make({ clock: at(23, 10), cash: 50, inventory: { water: 3, electrolyte: 2 } });
	const way = foodNow(late, WA);
	assert.equal(way?.kind, 'buy', '包里只有喝的：去便利店买能量棒');
	assert.equal(way?.kind === 'buy' && way.item.id, 'snack');
	assert.equal(foodNow({ ...late, cash: 0 }, WA)?.kind, 'wait', '没钱又只有水：等饭馆开门，不推荐喝水充饥');
});

test('U13 不卡死：在每个地点从晚上 10 点起只靠就地的吃饭和过夜办法过三天，不会饿晕', () => {
	for (const loc of WORLD.locations) {
		let s = make({ loc: loc.id, cash: 300, inventory: {}, clock: at(22, 10), needs: { hunger: 40, energy: 40, hygiene: 60, fun: 60, social: 60 } });
		const end = s.clock + 3 * 1440;
		let guard = 0;
		while (s.clock < end && guard++ < 400) {
			s = { ...s, pending: null };
			let a: Parameters<typeof applyAction>[2] | null = null;
			if (s.needs.hunger < 50) {
				const way = foodNow(s, WORLD);
				if (way?.kind === 'activity') a = { t: 'activity', id: way.act.id };
				else if (way?.kind === 'use') a = { t: 'use', item: way.item.id };
				else if (way?.kind === 'buy') a = { t: 'buy', item: way.item.id };
			}
			if (!a && s.needs.energy < 40) {
				const bed = activitiesAt(s, WORLD).find((x) => x.act.bed && !x.act.requires?.cash && !x.blocked);
				if (bed) a = { t: 'activity', id: bed.act.id };
			}
			const r = applyAction(s, WORLD, a ?? { t: 'activity', id: 'rest' });
			assert.ok(r.ok || a, `${loc.id}：${r.msg}`);
			s = r.ok ? r.state : applyAction(s, WORLD, { t: 'activity', id: 'rest' }).state;
			assert.ok(!ids(s).includes('collapsed'), `${loc.id} 第 ${Math.floor(s.clock / 1440)} 天 ${Math.floor((s.clock % 1440) / 60)} 点饿晕了`);
			assert.equal(s.loc, loc.id, `${loc.id}：一直待在原地`);
		}
	}
});

// ---------- U14 ----------

const cat = (over: Partial<Pet> = {}): Pet => ({ kind: 'cat', name: '咪咪', from: 'shelter', since: 0, bond: 50, fedDay: 10, playDay: -1, walkDay: -1, vetDay: 10, board: null, ...over });
const owner = (p: Pet, over: Partial<PlayerState> = {}) => make({ home: { type: 'flat', loc: 'perth', furniture: {} }, pet: p, needs: { hunger: 90, energy: 90, hygiene: 90, fun: 20, social: 20 }, ...over });

test('U14 陪玩效果随好感和今天喂没喂缩放：好感 0 拿一半、100 拿满；没喂再打折、不给心情', () => {
	assert.equal(playScale(owner(cat({ bond: 0 })), cat({ bond: 0 })), PET.playFloor);
	assert.equal(playScale(owner(cat({ bond: 100 })), cat({ bond: 100 })), 1);
	assert.equal(playScale(owner(cat({ bond: 100, fedDay: 9 })), cat({ bond: 100, fedDay: 9 })), PET.unfedPlay);
	const base = getPetKind('cat')!.play.needs!.fun!;
	const fun = (p: Pet) => {
		const r = petAction(owner(p), WA, 'play');
		assert.ok(r.ok, r.msg);
		return { gain: r.state.needs.fun - 20, moodlets: ids(r.state), msg: r.msg };
	};
	const high = fun(cat({ bond: 100 }));
	const low = fun(cat({ bond: 0 }));
	const hungry = fun(cat({ bond: 100, fedDay: 9 }));
	// 30 分钟里娱乐本身还会往下掉一点（三次一样多），加回来再比
	const decay = base - high.gain;
	assert.ok(decay >= 0 && decay < 2, `好感满拿满额：${high.gain}`);
	assert.ok(Math.abs((low.gain + decay) - Math.round(base * PET.playFloor)) < 0.01, `好感 0 拿一半：${low.gain}`);
	assert.ok(Math.abs((hungry.gain + decay) - Math.round(base * PET.unfedPlay)) < 0.01, `没喂打折：${hungry.gain}`);
	assert.ok(high.moodlets.includes('pet-cuddle'));
	assert.ok(!hungry.moodlets.includes('pet-cuddle'), '没喂不给「陪宠物玩了一会儿」');
	assert.match(hungry.msg, /先喂它/);
});

test('U14 高好感 + 独居：孤单分数减一截；有室友、寄养、没住处、好感不够都没有', () => {
	const lonelyNeeds = { hunger: 90, energy: 90, hygiene: 90, fun: 60, social: 5 };
	const score = (s: PlayerState) => mindScores(s).lonely;
	const alone = owner(cat({ bond: PET.companyBond }), { needs: lonelyNeeds });
	assert.equal(livesAlone(alone), true);
	assert.equal(petCompany(alone), PET.companyRelief);
	const none = owner(cat({ bond: PET.companyBond - 1 }), { needs: lonelyNeeds });
	assert.equal(petCompany(none), 0);
	assert.ok(Math.abs(score(none) - score(alone) - PET.companyRelief) < 0.011, `${score(none)} − ${score(alone)}`);
	assert.equal(petCompany(owner(cat({ bond: 90 }), { flatshare: { ...make().flatshare, mates: [mate(0)] } })), 0, '有室友不算独居');
	assert.equal(petCompany(owner(cat({ bond: 90, board: { loc: 'perth', until: 12 } }))), 0, '寄养中不在身边');
	assert.equal(petCompany(owner(cat({ bond: 90 }), { home: null })), 0, '没住处');
	assert.equal(petStatus(alone, WA)!.company, true);
	assert.equal(petStatus(none, WA)!.company, false);
});

test('U14 仍然不惩罚：几十天没喂没陪，宠物还在，照样能喂能玩，只是好感掉到 0', () => {
	const p = cat({ bond: 40, fedDay: 0, since: 0 });
	const s = owner(p, { clock: at(10, 60) });
	const fed = petAction(s, WA, 'feed');
	assert.ok(fed.ok, fed.msg);
	assert.ok(fed.state.pet, '宠物还在');
	assert.ok(fed.state.pet!.bond >= 0);
	const play = petAction(fed.state, WA, 'play');
	assert.ok(play.ok, play.msg);
	assert.ok(play.state.health >= s.health, '不掉健康');
	assert.ok(getLocation(WA, 'perth'));
});
