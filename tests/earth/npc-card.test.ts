// 「这里的人」卡片（v123）：按钮写代价和原因、送礼排序和讨厌确认、简介折叠、下次在这里
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCharacter } from '../../src/game/core/character.ts';
import { giftReaction, nextPresent, npcPresent, npcsAt, type NpcAvailability } from '../../src/game/core/engine.ts';
import { leaveOn, sickOn, slotMatches } from '../../src/game/core/npc-behavior.ts';
import { YEAR_DAYS } from '../../src/game/core/time.ts';
import type { PlayerState, Relation } from '../../src/game/core/types.ts';
import { NPCS } from '../../src/game/data/npcs.ts';
import { NPC_ACT_COST } from '../../src/game/data/relations.ts';
import { WA } from '../../src/game/data/wa.ts';
import { durLabel, giftOptions, heardSayKeys, newSayKeys, nextTier, npcAbsentHtml, npcCardHtml, whenLabel } from '../../src/game/ui/npc-card.ts';
import { confideLine } from '../../src/game/core/relations.ts';
import { CONFIDE_LINES, CONFIDE_PER_NPC } from '../../src/game/data/npc-confidants.ts';

const esc = (v: unknown) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const mia = NPCS.find((n) => n.id === 'mia')!;
const at = (day: number, hour: number) => day * 1440 + hour * 60;
const usual = (id: string, d: number) => {
	const n = NPCS.find((x) => x.id === id)!;
	const c = d * 1440;
	return !sickOn(n, c) && !leaveOn(id, c) && !(n.schedule ?? []).some((sl) => (sl.weather || sl.festival) && slotMatches(n, sl, c));
};
// 米娅照常在珀斯的一个周二上午
const DAY = (() => { for (let d = 1; d < YEAR_DAYS; d++) if (d % 7 === 1 && usual('mia', d)) return d; throw new Error('no day'); })();
const base = (): PlayerState => ({ ...createCharacter({ id: 'card', name: '测', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 3 }), loc: 'perth', clock: at(DAY, 10) });
const miaAt = (s: PlayerState): NpcAvailability => npcsAt(s, WA).find((a) => a.npc.id === 'mia')!;
const card = (s: PlayerState, a = miaAt(s)) => npcCardHtml(s, a, { esc, portrait: '<i class="portrait"></i>', greet: '' });
/** 某个互动按钮的整段 HTML */
const btn = (html: string, act: string) => html.match(new RegExp(`<button data-npc="mia" data-npc-act="${act}"[^>]*>.*?</button>`))?.[0] ?? '';

test('小工具：时长、下一档、什么时候', () => {
	assert.equal(durLabel(30), '30 分钟');
	assert.equal(durLabel(120), '2 小时');
	assert.equal(durLabel(90), '1.5 小时');
	assert.deepEqual(nextTier(34), { min: 60, name: '好友' });
	assert.deepEqual(nextTier(-5), { min: 0, name: '陌生人' });
	assert.equal(nextTier(95), undefined);
	const from = at(1, 9) + 20; // 周二 9:20
	assert.equal(whenLabel(from, from), '现在');
	assert.equal(whenLabel(from, at(1, 15)), '今天 15:00');
	assert.equal(whenLabel(from, at(2, 7)), '明天 7:00');
	assert.equal(whenLabel(from, at(5, 10)), '周六 10:00（4 天后）');
});

test('下次在这里：在场返回此刻，否则是下一个整点；一周都不来返回 undefined', () => {
	const s = base();
	assert.ok(npcPresent(mia, 'perth', s.clock));
	assert.equal(nextPresent(mia, 'perth', s.clock), s.clock);
	// 收工后：下一次是第二天开工的整点，且那一刻确实在场、前一小时不在
	const evening = at(DAY, 20) + 15;
	const nx = nextPresent(mia, 'perth', evening)!;
	assert.ok(nx > evening && nx % 60 === 0);
	assert.ok(npcPresent(mia, 'perth', nx) && !npcPresent(mia, 'perth', nx - 60));
	assert.equal(nextPresent(mia, 'esperance', evening), undefined, '米娅不去埃斯佩兰斯');
	assert.equal(nextPresent(mia, 'perth', evening, 0), undefined, '只找 0 天');
});

test('按钮：第二行写要花的时间；用掉了或做不了时写原因并禁用', () => {
	const s = base();
	const html = card(s);
	assert.match(btn(html, 'chat'), /💬 聊天<\/span><small>30 分钟<\/small>/);
	assert.ok(!/disabled/.test(btn(html, 'chat')));
	assert.match(btn(html, 'help'), new RegExp(`2 小时 · 精力 −${NPC_ACT_COST.helpEnergy}`));
	// 聊过、太累
	const used = { ...s, needs: { ...s.needs, energy: NPC_ACT_COST.helpMinEnergy - 1 }, relations: { mia: { score: 20, last: { chat: DAY }, seen: [10], known: [] } } };
	const h2 = card(used);
	assert.match(btn(h2, 'chat'), /disabled><span>💬 聊天<\/span><small>今天聊过了<\/small>/);
	assert.match(btn(h2, 'help'), /disabled>.*太累了，先歇一会儿/);
	assert.ok(!/今天已经做过了/.test(h2), '不再用笼统的说法');
});

test('送礼：按已知喜好排序；已知讨厌的要确认；今天送过了只写一句；有已知喜欢的东西时默认展开', () => {
	const ids = ['coffee', 'water', 'snack', 'firstaid'];
	const inv = Object.fromEntries(ids.map((id) => [id, 2]));
	const known = ['coffee', 'water', 'snack'];
	const s = { ...base(), inventory: inv, relations: { mia: { score: 20, last: {}, seen: [10], known } } };
	const order = giftOptions(s, mia).map((g) => g.id);
	const rank = (id: string) => {
		const r = known.includes(id) ? giftReaction(mia, id) : 'unknown';
		return { love: 0, like: 1, unknown: 2, neutral: 3, dislike: 4 }[r];
	};
	assert.deepEqual(order, [...ids].sort((a, b) => rank(a) - rank(b)), '排序');
	assert.equal(giftOptions(s, mia).find((g) => g.id === 'firstaid')!.known, undefined, '没送过的不显示反应');
	const html = card(s);
	const dislikes = known.filter((id) => giftReaction(mia, id) === 'dislike');
	assert.ok(dislikes.length, '测试数据里有米娅讨厌的东西');
	for (const id of dislikes) assert.match(html, new RegExp(`data-npc-item="${id}" data-npc-warn="[^"]+还是要送吗？" class="warn"`), `${id} 要确认`);
	for (const id of known.filter((x) => giftReaction(mia, x) !== 'dislike')) assert.ok(!new RegExp(`data-npc-item="${id}" data-npc-warn`).test(html), `${id} 不用确认`);
	assert.match(html, /<details class="npc-gifts" open>/, '有已知喜欢的就展开');
	assert.match(html, /data-npc-item="water"[^>]*><span>💧 饮用水 ×2<\/span>/, '写数量');
	assert.match(card({ ...s, inventory: { water: 1 } }), /<span>💧 饮用水<\/span>/, '只有一件不写 ×1');
	// 什么都不知道时折叠，提示送过一次就知道
	const fresh = card({ ...s, relations: {} });
	assert.match(fresh, /<details class="npc-gifts"><summary>🎁 送礼 · 送过一次就知道 TA 喜不喜欢/);
	// 今天送过了
	const sent = card({ ...s, relations: { mia: { score: 20, last: { gift: DAY }, seen: [10], known } } });
	assert.match(sent, /🎁 今天送过了，明天再来。/);
	assert.ok(!/data-npc-act="gift"/.test(sent));
	// 背包空：没有送礼区
	assert.ok(!/npc-gifts|🎁/.test(card({ ...s, inventory: {} })));
});

test('简介：第一次见面直接显示，认识以后收进「关于 TA」；关系目标写还差多少', () => {
	const s = base();
	const first = card(s);
	assert.match(first, new RegExp(`<p class="muted">${esc(mia.bio)}</p>`));
	assert.ok(!/npc-bio/.test(first));
	const known = card({ ...s, relations: { mia: { score: 34, last: {}, seen: [10, 30], known: [] } } });
	assert.match(known, /<details class="npc-bio"><summary class="muted">关于米娅<\/summary>/);
	assert.match(known, /再 \+26 有新故事（好友）/, '下一段故事在 60');
	const all = card({ ...s, relations: { mia: { score: 95, last: {}, seen: mia.stories.map((x) => x.at), known: [] } } });
	assert.ok(!/npc-goal/.test(all), '挚友、故事都看完了不再写目标');
});

test('托你帮忙：排在最前、用主色；东西不够时写原因；知己按钮；变淡提示', () => {
	const s = base();
	const a = miaAt(s);
	const favor = { npc: 'mia', item: 'water', qty: 2, ask: '帮我带两瓶水<好吗>', thanks: '', fx: {} };
	const ok = card(s, { ...a, favor, blocked: { ...a.blocked, favor: undefined } } as NpcAvailability);
	assert.ok(ok.indexOf('data-npc-act="favor"') < ok.indexOf('data-npc-act="chat"'), '帮忙带东西排第一');
	assert.match(ok, /data-npc-act="favor" class="primary">/);
	assert.match(ok, /🙋 帮我带两瓶水&lt;好吗&gt;/, '请求文案转义');
	const short = card(s, { ...a, favor, blocked: { ...a.blocked, favor: '需要 2 件饮用水' } } as NpcAvailability);
	assert.match(short, /data-npc-act="favor" disabled>.*<small>需要 2 件饮用水<\/small>/);
	const bonded = card(s, { ...a, confidant: true, fading: true, blocked: { ...a.blocked, unbond: undefined } } as NpcAvailability);
	assert.match(bonded, /🫶 知己 ·/);
	assert.match(bonded, /data-npc-act="unbond"><span>解除知己<\/span><\/button>/);
	assert.match(bonded, /关系在慢慢变淡/);
});

test('转义：NPC 名字、简介、台词里的 HTML 字符都转义', () => {
	const s = base();
	const a = miaAt(s);
	const evil = { ...a, npc: { ...a.npc, name: '<b>米</b>', role: '<i>', bio: '<script>x</script>' }, mood: { ...a.mood, line: '「<img src=x>」' } } as NpcAvailability;
	const html = npcCardHtml(s, evil, { esc, portrait: '', greet: '' });
	assert.ok(!/<script>|<img src=x>|<b>米<\/b>|<i>/.test(html), html);
	assert.match(html, /&lt;script&gt;/);
});

test('不在场的一行：请假、在路上、今天去了别处、已经走了，都写下次在这里', () => {
	// 年假：找米娅年假的第一天，珀斯那一行写「今天＋假期说明」
	const leaveDay = (() => { for (let d = 0; d < YEAR_DAYS; d++) if (leaveOn('mia', d * 1440)) return d; throw new Error('no leave'); })();
	const s = { ...base(), clock: at(leaveDay, 10) };
	const row = npcAbsentHtml(s, WA, mia, esc);
	const note = leaveOn('mia', s.clock)!.note;
	assert.ok(row.includes(`米娅<small>咖啡师 · 今天${esc(note)}</small>`), row);
	assert.match(row, /<small>下次在这里<\/small><b>[^<]+天后）<\/b>/, '假期过后才回来');
	// 收工后
	const after = npcAbsentHtml({ ...base(), clock: at(DAY, 20) }, WA, mia, esc);
	assert.match(after, /今天已经走了/);
	assert.match(after, /<b>明天 \d+:00<\/b>/);
	// 认识的人带关系档
	const rel = npcAbsentHtml({ ...base(), clock: at(DAY, 20), relations: { mia: { score: 35, last: {}, seen: [10, 30], known: [] } } }, WA, mia, esc);
	assert.match(rel, /咖啡师 · 朋友 ·/);
	// 转义
	const evil = npcAbsentHtml({ ...base(), clock: at(DAY, 20) }, WA, { ...mia, name: '<b>x', role: '<i>y' }, esc);
	assert.ok(!/<b>x|<i>y/.test(evil) && /&lt;b&gt;x/.test(evil) && /&lt;i&gt;y/.test(evil), evil);
	// 去了别处：周六去岛上，在珀斯看是「今天在罗特尼斯岛」或在路上
	const sat = (() => { for (let d = DAY; d < DAY + YEAR_DAYS; d++) if (d % 7 === 5 && usual('mia', d)) return d; throw new Error('no sat'); })();
	const elsewhere = npcAbsentHtml({ ...base(), clock: at(sat, 12) }, WA, mia, esc);
	assert.match(elsewhere, /今天在罗特尼斯岛|正在去/);
	const onTheWay = npcAbsentHtml({ ...base(), clock: at(sat, 9) + 30 }, WA, mia, esc);
	assert.match(onTheWay, /正在去[^<]+的路上/);
});

test('页面接线：卡片和不在场一行都用 ui/npc-card.ts；送讨厌的东西前弹确认', async () => {
	const { readFileSync } = await import('node:fs');
	const src = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.match(src, /people\.map\(\(a\) => npcCardHtml\(s, a, /);
	assert.match(src, /absent\.map\(\(\{ n \}\) => npcAbsentHtml\(s, region, n, esc\)\)/);
	// 确认在真正发送动作之前
	const warn = src.indexOf('else if (d.npc && d.npcWarn && !confirm(d.npcWarn)) return;');
	const send = src.indexOf("else if (d.npc && d.npcAct) {");
	assert.ok(warn > 0 && send > warn, '先确认再发送');
});

test('剧情 / 近况配音（v166）：新解锁的剧情和新听到的近况给出 key，近况轮换和 confideLine 一致', () => {
	const rel = (o: Partial<Relation>): Relation => ({ score: 0, last: {}, seen: [], known: [], ...o });
	assert.deepEqual(newSayKeys('mia', rel({ seen: [10] }), rel({ seen: [10, 30, 60] })), ['mia-s30', 'mia-s60']);
	assert.deepEqual(newSayKeys('mia', undefined, rel({ seen: [10] })), ['mia-s10']);
	assert.deepEqual(newSayKeys('mia', rel({ seen: [10] }), rel({ seen: [10] })), []);
	assert.deepEqual(newSayKeys('mia', rel({}), undefined), []);
	for (const day of [0, 3, 7, 8, 15, 40]) {
		const keys = newSayKeys('mia', rel({ bond: 0 }), rel({ bond: 0, told: day }));
		assert.equal(keys.length, 1);
		const i = Number(keys[0].split('-c')[1]);
		assert.equal(CONFIDE_LINES.mia[i], confideLine('mia', day), `第 ${day} 天的近况 key 对不上`);
	}
	for (const [id, lines] of Object.entries(CONFIDE_LINES)) assert.equal(lines.length, CONFIDE_PER_NPC, `${id} 的近况段数和 CONFIDE_PER_NPC 不一致`);
	assert.deepEqual(newSayKeys('mia', rel({ bond: 0, told: 5 }), rel({ bond: 0, told: 5 })), [], '没有新讲近况');
	assert.deepEqual(heardSayKeys('mia', rel({ seen: [30, 10] })), ['mia-s10', 'mia-s30']);
	assert.deepEqual(heardSayKeys('mia', rel({ seen: [10], told: 3 })), ['mia-s10'], '解除知己后不列近况');
	assert.equal(heardSayKeys('mia', rel({ seen: [], bond: 0, told: 3 })).length, 1);
});

test('NPC 卡「说过的话」：有配音才列，折叠，文字转义；不传语音清单就不显示', () => {
	const s = base();	s.relations.mia = { score: 35, last: {}, seen: [10, 30], known: [] };
	const a = miaAt(s);
	const voice = { 'mia-s10': { src: '/earth/media/voice/mia-s10.mp3', text: '<b>那杯</b>' }, 'mia-s30': { src: '/earth/media/voice/mia-s30.mp3', text: '新豆子' } };
	const html = npcCardHtml(s, a, { esc, portrait: '', greet: '', voice });
	assert.match(html, /<details class="npc-memo"><summary class="muted">米娅说过的话（2）<\/summary>/);
	assert.match(html, /data-voice="mia-s10"/);
	assert.match(html, /&lt;b&gt;那杯&lt;\/b&gt;/);
	assert.doesNotMatch(npcCardHtml(s, a, { esc, portrait: '', greet: '', voice: {} }), /npc-memo/);
	assert.doesNotMatch(card(s, a), /npc-memo/);
});

test('心情招呼旁的「听」：清单里有这句的语音才出按钮', async () => {
	const { moodVoiceKey } = await import('../../src/game/ui/media.ts');
	const s = base();
	const a = miaAt(s);
	const key = moodVoiceKey('mia', a.mood.line);
	const html = npcCardHtml(s, a, { esc, portrait: '', greet: '', voice: { [key]: { src: `/earth/media/voice/${key}.mp3`, text: 'x' } } });
	assert.match(html, new RegExp(`class="mood-say" data-voice="${key}"`));
	assert.doesNotMatch(npcCardHtml(s, a, { esc, portrait: '', greet: '', voice: {} }), /mood-say/);
});
