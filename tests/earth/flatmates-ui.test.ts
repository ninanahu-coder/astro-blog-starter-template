// 室友界面 v123（docs/earth-game/flatmates.md §14）：顺序、后果预告、人话、确认文字和页面摘要
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { createCharacter } from '../../src/game/core/character.ts';
import { rentHome } from '../../src/game/core/engine.ts';
import { dutyFor, flatCandidates, rentShare } from '../../src/game/core/flatmates.ts';
import { FLAT_EVENTS, FLAT_RULES, FLATMATES } from '../../src/game/data/flatmates.ts';
import { askOutConfirm, choiceHint, eventDaysLeft, flatHtml, flatSummary, traitTags, vibeFace, vibeLabel } from '../../src/game/ui/flatmates.ts';
import { WA } from '../../src/game/data/wa.ts';
import type { PlayerState } from '../../src/game/core/types.ts';
import type { GameAction } from '../../src/game/core/actions.ts';

const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fresh = () => {
	const s = createCharacter({ id: 'test-player', name: '测试', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 42 });
	s.cash = 5000;
	return s;
};
const run = (s: PlayerState, a: GameAction) => {
	const r = applyAction(s, WA, a);
	assert.ok(r.ok, `${JSON.stringify(a)}：${r.msg}`);
	return r;
};
const solo = () => {
	const r = rentHome(fresh(), WA, 'flat');
	assert.ok(r.ok, r.msg);
	return r.state;
};
const withMate = (id?: string) => {
	const s = solo();
	return run(s, { t: 'flat', op: 'invite', mate: id ?? flatCandidates(s)[0].def.id }).state;
};
/** 让这周轮到 / 不轮到你值日（一位室友时值日表是 [你, TA] 轮流） */
const dutyWeek = (s: PlayerState, me: boolean) => {
	const t = structuredClone(s);
	if ((dutyFor(t) === 'me') !== me) {
		t.nextWeek += 7; // 整体挪一周：时钟也跟着走，「还有几天」和「这周做过没有」才对得上
		t.clock += 7 * 1440;
	}
	t.flatshare.chore = -1;
	return t;
};
const ev = (id: string) => FLAT_EVENTS.find((e) => e.id === id)!;
const name = (id: string) => FLATMATES.find((m) => m.id === id)!.name;

test('顺序：要你拿主意的事在最前，然后是卫生和值日、室友、找室友', () => {
	const s = withMate();
	s.flatshare.ev = { id: 'fe-chat', mate: s.flatshare.mates[0].id, day: 0 };
	const html = flatHtml(s, esc);
	const at = (x: string) => {
		const i = html.indexOf(x);
		assert.ok(i >= 0, `缺 ${x}`);
		return i;
	};
	assert.ok(at('data-flat="resolve"') < at('data-flat="chore"'));
	assert.ok(at('data-flat="chore"') < at('data-flat="askout"'));
	assert.ok(at('data-flat="askout"') < at('床位住满了'));
});

test('事件选项：整行按钮，下面写后果；关系只给方向不给分数', () => {
	assert.match(choiceHint(ev('fe-borrow-cash').choices[0]), /借出 \$40/);
	assert.match(choiceHint(ev('fe-borrow-cash').choices[0]), /TA 会很高兴/);
	assert.match(choiceHint(ev('fe-borrow-cash').choices[1]), /TA 会有点不舒服/);
	assert.match(choiceHint(ev('fe-party').choices[0]), /TA 会有点不舒服/, '关系 −3 还算「有点不舒服」');
	assert.match(choiceHint(ev('fe-party').choices[1]), /精力 -12/);
	assert.match(choiceHint(ev('fe-party').choices[1]), /「被室友吵到了」/);
	assert.match(choiceHint(ev('fe-party').choices[1]), /TA 不会在意/);
	assert.match(choiceHint(ev('fe-party').choices[2]), /60 分钟.*社交 \+20/);
	assert.match(choiceHint(ev('fe-bathroom').choices[1]), /TA 会不高兴/);
	assert.match(choiceHint(ev('fe-dishes').choices[0]), /家里干净一点/);
	assert.match(choiceHint(ev('fe-dishes').choices[2]), /家里更乱一点/);
	assert.match(choiceHint(ev('fe-borrow-stuff').choices[1]), /花 \$8/);
	for (const e of FLAT_EVENTS) for (const c of e.choices) assert.doesNotMatch(choiceHint(c), /关系 [+-]?\d/, `${e.id} 不露关系分`);
	const s = withMate();
	s.flatshare.ev = { id: 'fe-borrow-cash', mate: s.flatshare.mates[0].id, day: 0 };
	const html = flatHtml(s, esc);
	assert.match(html, /<button class="row"[^>]*data-flat="resolve" data-flat-choice="0"[^>]*><span class="body">借给 TA \$40<small>借出 \$40/);
	s.cash = 10;
	assert.match(flatHtml(s, esc), /data-flat-choice="0" disabled><span class="body">借给 TA \$40<small>需要 \$40/, '付不起：灰掉并写原因');
});

test('事件还剩几天：写在事件下面；到期那天换说法', () => {
	const s = withMate();
	s.flatshare.ev = { id: 'fe-chat', mate: s.flatshare.mates[0].id, day: 0 };
	assert.equal(eventDaysLeft(s), FLAT_RULES.eventExpireDays);
	assert.match(flatHtml(s, esc), new RegExp(`还有 ${FLAT_RULES.eventExpireDays} 天，不理会的话`));
	s.clock = FLAT_RULES.eventExpireDays * 1440 + 600;
	assert.equal(eventDaysLeft(s), 0);
	assert.match(flatHtml(s, esc), /再不理会就作废了/);
});

test('值日：轮到你又没做时按钮突出、写还有几天；做完换成「已经做过了」，消息说值日完成', () => {
	const mine = dutyWeek(withMate(), true);
	const html = flatHtml(mine, esc);
	assert.match(html, /class="primary" data-flat="chore"/);
	assert.match(html, /这周轮到你值日，还没做（还有 \d 天）/);
	assert.ok(flatSummary(mine).includes('这周轮到你值日'));
	mine.flatshare.clean = 40;
	const r = run(mine, { t: 'flat', op: 'chore' });
	assert.match(r.msg, /家里从「还行」变成「干净」/);
	assert.match(r.msg, /这周的值日完成了/);
	const after = flatHtml(r.state, esc);
	assert.match(after, /已经做过了/);
	assert.doesNotMatch(after, /class="primary" data-flat="chore"/);
	assert.ok(!flatSummary(r.state).includes('这周轮到你值日'));
	// 不轮到你：不突出、不提醒，消息不说值日完成
	const theirs = dutyWeek(withMate(), false);
	assert.doesNotMatch(flatHtml(theirs, esc), /class="primary" data-flat="chore"/);
	assert.ok(!flatSummary(theirs).includes('这周轮到你值日'));
	theirs.flatshare.clean = 80;
	const r2 = run(theirs, { t: 'flat', op: 'chore' });
	assert.doesNotMatch(r2.msg, /值日完成/);
	assert.match(r2.msg, /家里干净（卫生 100）/);
});

test('卫生条：读屏能读到数值；太乱时变红并写后果', () => {
	const s = withMate();
	s.flatshare.clean = 20;
	const html = flatHtml(s, esc);
	assert.match(html, /role="meter" aria-label="家里卫生" aria-valuemin="0" aria-valuemax="100" aria-valuenow="20"><i class="low" style="width:20%">/);
	assert.match(html, /家里乱糟糟/);
	assert.match(html, /睡觉少恢复清洁/);
	s.flatshare.clean = 50;
	assert.match(flatHtml(s, esc), /<i class="mid" style="width:50%">/);
	s.flatshare.clean = 90;
	assert.match(flatHtml(s, esc), /<i class="" style="width:90%">/);
});

test('室友一行：表情和关系的人话、性格标签、欠钱、还有几天搬走', () => {
	assert.deepEqual(traitTags(FLATMATES.find((m) => m.id === 'fm-xiaoyu')!), ['爱干净', '安静']);
	assert.deepEqual(traitTags(FLATMATES.find((m) => m.id === 'fm-ajie')!), ['不爱收拾', '爱热闹', '手头偶尔紧', '热心肠']);
	for (const [v, face, label] of [[60, '😄', '处得很好'], [20, '🙂', '相处不错'], [0, '😐', '还算客气'], [-30, '😬', '有点僵'], [-40, '😤', '快住不下去了']] as const) {
		assert.equal(vibeFace(v), face);
		assert.equal(vibeLabel(v), label);
	}
	const s = withMate('fm-xiaoyu');
	const m = s.flatshare.mates[0];
	m.owes = 40;
	m.out = Math.floor(s.clock / 1440) + 5;
	const html = flatHtml(s, esc);
	assert.match(html, /小雨 <span aria-hidden="true">🙂<\/span>|小雨 <span aria-hidden="true">😐<\/span>/);
	assert.match(html, /还欠你 \$40/);
	assert.match(html, /还有 5 天搬走/);
	assert.match(html, /<span class="pill">爱干净<\/span><span class="pill">安静<\/span>/);
	assert.doesNotMatch(html, /请 TA 搬走/, '定好要走的人不再显示请走按钮');
});

test('找室友：一个人住时默认展开，每人写住进来后的房租，和真请进来后一致；床满了只写一句话', () => {
	const s = solo();
	const html = flatHtml(s, esc);
	assert.match(html, /<details style="margin-top:8px" open>/);
	const c = flatCandidates(s)[0];
	const m = html.match(new RegExp(`data-flat-mate="${c.def.id}"`));
	assert.ok(m);
	const promised = html.match(/住进来后你每周 \$(\d+)（现在 \$(\d+)/);
	assert.ok(promised);
	assert.equal(+promised![2], rentShare(s));
	const after = run(s, { t: 'flat', op: 'invite', mate: c.def.id }).state;
	assert.equal(+promised![1], rentShare(after), '预告的房租和请进来后的一致');
	const full = flatHtml(after, esc);
	assert.match(full, /床位住满了（2\/2）/);
	assert.doesNotMatch(full, /data-flat="invite"/);
});

test('请走确认：写名字、7 天、房租从多少变多少（和 TA 走后实际一致）', () => {
	const s = withMate();
	const id = s.flatshare.mates[0].id;
	const txt = askOutConfirm(s, id);
	assert.match(txt, new RegExp(`请${name(id)}搬走？`));
	assert.match(txt, /7 天后搬走/);
	assert.ok(txt.includes(`从 $${rentShare(s)} 变成 $${rentShare(solo())}`), txt);
	assert.doesNotMatch(txt, /</, '给 confirm() 的纯文本');
});

test('不在住处 / 转租中：只提醒室友有事，不摆选项；转租写清收回多少、马上能住', () => {
	const s = withMate();
	s.flatshare.ev = { id: 'fe-chat', mate: s.flatshare.mates[0].id, day: 0 };
	const away = structuredClone(s);
	away.loc = 'fremantle';
	const html = flatHtml(away, esc);
	assert.match(html, /室友有事找你：厨房里聊两句<small>回到住处才能处理/);
	assert.doesNotMatch(html, /data-flat="resolve"/);
	assert.match(html, /data-flat="sublet"/);
	assert.match(html, /整周收回 \$\d+（你那份的 90%）/);
	assert.equal(flatSummary(away)[0], '室友有事找你（回家处理）');
	const sub = run(away, { t: 'flat', op: 'sublet' }).state;
	sub.loc = s.loc;
	sub.flatshare.ev = { id: 'fe-chat', mate: s.flatshare.mates[0].id, day: 0 }; // 转租时引擎会清掉事件；这里补一条，只看界面说法
	const back = flatHtml(sub, esc);
	assert.match(back, /收回房间后才能处理/);
	assert.match(back, /data-flat="unsublet"/);
	assert.match(back, /收回后马上能住/);
	assert.ok(flatSummary(sub).includes('转租中'));
	const subMine = dutyWeek(sub, true);
	subMine.flatshare.sublet = true;
	assert.ok(!flatSummary(subMine).includes('这周轮到你值日'), '转租时不催值日');
	const part = structuredClone(sub);
	part.flatshare.subFrom = part.nextWeek - 3;
	assert.match(flatHtml(part, esc), /到结算日共转租 3 天/);
	assert.equal(flatSummary(s)[0], '室友有事找你');
	assert.deepEqual(flatSummary(fresh()), []);
});
