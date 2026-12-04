// 今天页健康卡（v135）：推荐下一步、流程条、病程进度、价钱拆分、最近能看病的地方、就医后的提示。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { createCharacter } from '../../src/game/core/character.ts';
import { careAt } from '../../src/game/core/engine.ts';
import { coverOf, currentIllness, startIllness } from '../../src/game/core/health.ts';
import { afterCareLine, careSteps, healthCardHtml, healthView, nearestCare, recommendCare, savedMinutes, spanLabel, whenLabel } from '../../src/game/ui/health-card.ts';
import { REAL_FEES } from '../../src/game/data/health.ts';
import { WA } from '../../src/game/data/wa.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const mins = (m: number) => (m >= 60 ? `${m / 60} 小时` : `${m} 分钟`);
const make = (over: Partial<PlayerState> = {}, origin = 'fifo'): PlayerState => ({
	...createCharacter({ id: 'care-card', name: '测', avatar: '🧑', origin, region: 'wa', spawn: WA.spawn, seed: 3 }),
	cash: 800,
	...over,
});
const sick = (id: string, over: Partial<PlayerState> = {}, origin = 'fifo') => {
	const s = structuredClone(make({ clock: at(10, 2), ...over }, origin));
	startIllness(s, id);
	return s;
};
const view = (s: PlayerState) => {
	const offers = careAt(s, WA);
	return healthView(s, offers, currentIllness(s), coverOf(s), offers.length ? null : nearestCare(WA, s.loc));
};
const tipOf = (s: PlayerState) => recommendCare(s, careAt(s, WA), currentIllness(s)?.def ?? null);
const go = (s: PlayerState, kind: 'gp' | 'pharmacy' | 'ed') => {
	const r = applyAction(s, WA, { t: 'care', kind });
	assert.ok(r.ok, r.msg);
	return r.state;
};

test('时间说法：分钟 / 小时 / 天，和「今天 / 明天 / 第几天几点」', () => {
	assert.equal(spanLabel(40), '40 分钟');
	assert.equal(spanLabel(180), '3 小时');
	assert.equal(spanLabel(30 * 60), '1 天 6 小时');
	assert.equal(spanLabel(48 * 60), '2 天');
	assert.equal(spanLabel(-5), '0 分钟');
	assert.equal(whenLabel(at(18, 2), at(10, 2)), '今天 18 点');
	assert.equal(whenLabel(at(9, 3), at(10, 2)), '明天 9 点');
	assert.equal(whenLabel(at(9, 4), at(10, 2)), '后天 9 点');
	assert.equal(whenLabel(at(9, 6), at(10, 2)), '第 7 天 9 点');
});

test('推荐下一步：流感先 GP（急）→ 有处方先取药（急）→ 都做了就休养；热衰竭先急诊；感冒去药房；肠胃炎挑最便宜的有效就医', () => {
	const flu = sick('flu');
	assert.deepEqual([tipOf(flu)?.kind, tipOf(flu)?.urgent], ['gp', true]);
	const afterGp = go(flu, 'gp');
	assert.equal(afterGp.illness!.rx, true);
	assert.deepEqual([tipOf(afterGp)?.kind, tipOf(afterGp)?.urgent], ['pharmacy', true]);
	const afterRx = go(afterGp, 'pharmacy');
	assert.equal(tipOf(afterRx), null, '流感吃上药之后不再推荐急诊或重复看病');

	assert.deepEqual([tipOf(sick('heat'))?.kind, tipOf(sick('heat'))?.urgent], ['ed', true]);
	const cold = tipOf(sick('cold'));
	assert.deepEqual([cold?.kind, cold?.urgent], ['pharmacy', false], '感冒看医生没用，去药房缓解');
	assert.equal(tipOf(go(sick('cold'), 'pharmacy')), null);
	const gastro = tipOf(sick('gastro'));
	assert.equal(gastro?.kind, 'pharmacy', '三种都 ×0.7 时挑最便宜的');
	assert.equal(tipOf(sick('sprain'))?.kind, 'gp', '扭伤不是重症，不推荐急诊');

	// 推荐只在能做的里挑：夜里 GP 关门，流感没有处方可取 → 不推荐 GP
	const night = sick('flu', { clock: at(23, 2) });
	assert.notEqual(tipOf(night)?.kind, 'gp');
	// 处方过了 48 小时：不再催取药
	const late = structuredClone(afterGp);
	late.clock = late.illness!.since + 49 * 60;
	if (late.illness!.until > late.clock) assert.notEqual(tipOf(late)?.urgent, true);
	// 没病只是健康低：GP，不急
	assert.deepEqual([tipOf(make({ clock: at(10, 2), health: 50 }))?.kind, tipOf(make({ clock: at(10, 2), health: 50 }))?.urgent], ['gp', false]);
});

test('流程条：流感 看医生 → 取药 → 休养，做过的打勾、处方在手标出来、过了 48 小时写明；感冒第一步是买药', () => {
	const flu = sick('flu');
	const st = (s: PlayerState) => careSteps(s, currentIllness(s)!.def).map((x) => `${x.label}:${x.state}`);
	assert.deepEqual(st(flu), ['看医生:now', '取药:todo', '休养:todo']);
	const g = go(flu, 'gp');
	assert.deepEqual(st(g), ['看医生:done', '取药:now', '休养:todo']);
	assert.equal(careSteps(g, currentIllness(g)!.def)[1].note, '处方在手');
	assert.deepEqual(st(go(g, 'pharmacy')), ['看医生:done', '取药:done', '休养:now']);
	const late = sick('flu');
	late.clock = late.illness!.since + 49 * 60;
	const steps = careSteps(late, currentIllness(late)!.def);
	assert.equal(steps[1].state, 'skip');
	assert.match(steps[1].note!, /48 小时/);
	assert.deepEqual(st(sick('cold')), ['买药缓解:now', '休养:todo']);
	assert.deepEqual(st(go(sick('cold'), 'pharmacy')), ['买药缓解:done', '休养:now']);
	assert.deepEqual(st(sick('sprain')), ['看医生:now', '休养:todo']);
});

test('健康卡视图：没病且健康 ≥70 不显示；推荐行排第一；价钱拆成「标价 − 报销 = 自付」；能早多少小时好', () => {
	assert.equal(view(make({ clock: at(10, 2) })), null);
	assert.ok(view(make({ clock: at(10, 2), health: 60 })));
	const v = view(sick('flu'))!;
	assert.equal(v.title, '生病了：流感');
	assert.equal(v.rows[0].id, 'gp');
	assert.equal(v.rows[0].recommended, true);
	assert.equal(v.rows.filter((r) => r.recommended).length, 1);
	assert.equal(view(sick('heat'))!.rows[0].id, 'ed', '推荐的急诊排到最前');
	assert.equal(view(go(sick('flu'), 'gp'))!.rows[0].id, 'pharmacy', '推荐的取药排到最前');
	assert.equal(v.rows[0].price, `标价 $85 − Medicare $${REAL_FEES.mbsGp.toFixed(2)} = 自付 $${Math.round(85 - REAL_FEES.mbsGp)}`);
	assert.equal(view(sick('flu', {}, 'backpacker'))!.rows.find((r) => r.id === 'gp')!.price, '自付 $85');
	assert.deepEqual(v.illness!.blocks, ['剧烈运动', '下海', '上班']);
	assert.equal(v.illness!.pct, 0);
	assert.match(v.illness!.left, /5 天/);
	// 价钱和倍率不在效果行里重复
	for (const r of v.rows) assert.doesNotMatch(r.effect, /自付|剩余病程 ×|MBS 收费标准报销/);
	// 肠胃炎的药房：能早好多少小时，和 savedMinutes 一致
	const g = sick('gastro');
	const ph = careAt(g, WA).find((x) => x.care.id === 'pharmacy')!;
	const saved = savedMinutes(g, ph.out);
	assert.ok(saved >= 60);
	assert.match(view(g)!.rows.find((r) => r.id === 'pharmacy')!.effect, new RegExp(`大约早 ${spanLabel(saved)}好`));
	// 过了一半病程，进度条也过半
	const half = sick('gastro');
	half.clock += 1440;
	assert.equal(view(half)!.illness!.pct, 50);
});

test('这里看不了病：给最近能看 GP 或急诊的地方，按钮跳到出行页；能看病时不给', () => {
	const wild = WA.locations.find((l) => !['city', 'port', 'town', 'coast', 'mining', 'island'].includes(l.kind) && !l.tags.includes('hospital'))!;
	const s = sick('flu', { loc: wild.id });
	const v = view(s)!;
	assert.equal(v.rows.length, 0);
	assert.ok(v.nearest);
	assert.notEqual(v.nearest!.id, wild.id);
	const html = healthCardHtml(v, esc, mins);
	assert.match(html, new RegExp(`data-loc="${v.nearest!.id}"`));
	assert.match(html, /最近能看病的是/);
	const here = sick('flu');
	const fake = { id: 'x', name: 'X', km: 1 };
	assert.equal(healthView(here, careAt(here, WA), currentIllness(here), coverOf(here), fake)!.nearest, null, '这里能看病就不给最近');
	assert.equal(nearestCare(WA, 'no-such-place'), null);
});

test('HTML：插值都转义；推荐行带标记和读屏说明；禁用行写原因；收费说明收在折叠里', () => {
	const v = view(sick('flu'))!;
	v.illness!.name = '<img src=x onerror=alert(1)>';
	v.illness!.desc = '"><script>';
	v.cover.name = '<u>';
	const html = healthCardHtml(v, esc, mins);
	assert.doesNotMatch(html, /<img|<script|<u>/);
	assert.match(html, /&#60;u&#62;/);
	assert.match(html, /class="row care-rec" data-care="gp"/);
	assert.match(html, /aria-label="[^"]*推荐"/);
	assert.match(html, /<details class="care-cover">/);
	assert.match(html, /要紧：/);
	const night = view(sick('flu', { clock: at(23, 2) }))!;
	const nh = healthCardHtml(night, esc, mins);
	assert.match(nh, /data-care="gp"[^>]*disabled/);
	assert.match(nh, /营业时间/);
	// 什么都做过了：给「好好休息」
	const done = go(go(sick('flu'), 'gp'), 'pharmacy');
	assert.match(healthCardHtml(view(done)!, esc, mins), /好好吃饭睡觉/);
});

test('就医后的一句话：处方拿到了、病能早多久好、下一步做什么', () => {
	const flu = sick('flu');
	const g = go(flu, 'gp');
	const line = afterCareLine(flu, g, tipOf(g));
	assert.match(line, /拿到处方了/);
	assert.match(line, /下一步：.*取药/);
	const rx = go(g, 'pharmacy');
	const line2 = afterCareLine(g, rx, tipOf(rx));
	assert.match(line2, /病能早 .+好/);
	assert.match(line2, /还要约 .+好好休息/);
	assert.equal(afterCareLine(make(), make({ health: 80 }), null), '', '没病：不加话');
});
