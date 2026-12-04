// 法律记录的界面（v123）：记录卡、「下一步」的法律建议、出行卡提醒。只读派生，不改规则
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCharacter } from '../../src/game/core/character.ts';
import { HEAT_CHECK_AT, travelOptions } from '../../src/game/core/engine.ts';
import { emptyLaw } from '../../src/game/core/law.ts';
import { VITALS } from '../../src/game/core/vitals.ts';
import { COMMUNITY_SERVICE, DEMERITS, DRINK } from '../../src/game/data/law.ts';
import { WORLD } from '../../src/game/data/wa.ts';
import { CS_URGENT_DAYS, hoursToCool, lawCardHtml, lawNextStep, lawTravelNote, lawView, nextPointsExpiry, waitLabel } from '../../src/game/ui/law-card.ts';
import type { LawRecord, PlayerState } from '../../src/game/core/types.ts';

const DAY = 1440;
const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const at = (hour: number, day = 10) => day * DAY + hour * 60;
const make = (over: Partial<PlayerState> = {}, law: Partial<LawRecord> = {}): PlayerState => {
	const base = createCharacter({ id: 'law-ui', name: '测', avatar: '🧑', origin: 'student', region: 'wa', spawn: 'perth', seed: 5 });
	return { ...base, loc: 'perth', clock: at(10), cash: 3000, nextWeek: 14, needs: { hunger: 90, energy: 90, hygiene: 90, fun: 90, social: 90 }, ...over, law: { ...emptyLaw(), ...law } };
};

test('小工具：等待时间的写法、冷却到盘查线以下要几小时', () => {
	assert.equal(waitLabel(150), '2 小时 30 分');
	assert.equal(waitLabel(120), '2 小时');
	assert.equal(waitLabel(0.2), '1 分钟', '不足 1 分按 1 分');
	assert.equal(waitLabel(45), '45 分钟');
	assert.equal(hoursToCool(59.9, HEAT_CHECK_AT), 0, '已经在线下');
	assert.equal(hoursToCool(60, HEAT_CHECK_AT), 1, '正好在线上也要等');
	assert.equal(hoursToCool(70, HEAT_CHECK_AT), Math.ceil(10.01 / VITALS.heatCoolPerHour));
});

test('没有任何记录：卡片不显示、「下一步」不提、出行卡没有提醒', () => {
	const s = make();
	assert.equal(lawView(s, WORLD).clean, true);
	assert.equal(lawCardHtml(s, WORLD, esc), '');
	assert.equal(lawNextStep(s, WORLD), null);
	const road = travelOptions(s, WORLD).find((o) => o.mode === 'road')!;
	assert.equal(lawTravelNote(s, road.to, road, [road], esc), '');
	assert.equal(lawView(make({ heat: 19 }), WORLD).clean, true, '不到 1 星不算');
});

test('麻烦值到盘查线：卡片和「下一步」都说会被盘查、要等多久，给「低调几天」按钮', () => {
	const s = make({ heat: 70 });
	const v = lawView(s, WORLD);
	assert.ok(v.checked && v.layLowHere);
	assert.equal(v.coolHours, hoursToCool(70, HEAT_CHECK_AT));
	const card = lawCardHtml(s, WORLD, esc);
	assert.match(card, /会被警察拦下盘查/);
	assert.match(card, new RegExp(`约 ${v.coolHours} 小时`));
	assert.match(card, /data-act="lay-low"/);
	const step = lawNextStep(s, WORLD)!;
	assert.equal(step.level, 'urgent');
	assert.equal(step.attr, 'data-act="lay-low"');
	// 正好在盘查线上也算（和引擎 heat >= HEAT_CHECK_AT 一致）
	assert.equal(lawView(make({ heat: HEAT_CHECK_AT }), WORLD).checked, true);
	assert.equal(lawNextStep(make({ heat: HEAT_CHECK_AT }), WORLD)?.title, '麻烦值太高');
	assert.equal(lawView(make({ heat: HEAT_CHECK_AT - 0.01 }), WORLD).checked, false);
	// 没到盘查线：只说会慢慢降，不给按钮，「下一步」不提
	const mild = make({ heat: 30 });
	assert.match(lawCardHtml(mild, WORLD, esc), /慢慢降/);
	assert.doesNotMatch(lawCardHtml(mild, WORLD, esc), /data-act/);
	assert.equal(lawNextStep(mild, WORLD), null);
});

test('社区服务：快到期且这里能做 → 急事、直接做；不在营业时间 → 指去出行；不急时排在后面', () => {
	const today = 10;
	const urgent = make({}, { cs: 8, csDue: today + CS_URGENT_DAYS });
	const v = lawView(urgent, WORLD);
	assert.ok(v.csHere);
	assert.equal(v.csVisits, 2);
	assert.equal(v.csDaysLeft, CS_URGENT_DAYS);
	const step = lawNextStep(urgent, WORLD)!;
	assert.deepEqual([step.level, step.attr], ['urgent', `data-act="${COMMUNITY_SERVICE.activity}"`]);
	assert.match(lawCardHtml(urgent, WORLD, esc), new RegExp(`第 ${today + CS_URGENT_DAYS + 1} 天前做完（还剩 ${CS_URGENT_DAYS} 天）`));

	const night = make({ clock: at(20) }, { cs: 8, csDue: today + 1 });
	assert.equal(lawView(night, WORLD).csHere, false, '晚上不能做');
	const ns = lawNextStep(night, WORLD)!;
	assert.deepEqual([ns.level, ns.attr], ['urgent', 'data-tab="go"']);
	assert.match(lawCardHtml(night, WORLD, esc), /data-tab="go"/);

	const later = make({}, { cs: 8, csDue: today + 20 });
	assert.equal(lawNextStep(later, WORLD)!.level, 'soft');
	assert.equal(lawNextStep(make({ clock: at(20) }, { cs: 8, csDue: today + 20 }), WORLD), null, '不急又做不了：不提');

	const overdue = make({}, { cs: 4, csDue: today - 2 });
	assert.match(lawCardHtml(overdue, WORLD, esc), /已逾期 2 天/);
	assert.match(lawCardHtml(make({}, { cs: 4, csDue: today }), WORLD, esc), /今天截止/);
});

test('盘查和社区服务都急时，先提快到期的社区服务', () => {
	const s = make({ heat: 80 }, { cs: 4, csDue: 11 });
	assert.equal(lawNextStep(s, WORLD)!.title, '社区服务快到期');
});

test('欠款、停驾、扣分、定罪各写清期限和怎么办', () => {
	const owe = make({ cash: 100 }, { owed: 500 });
	const c1 = lawCardHtml(owe, WORLD, esc);
	assert.match(c1, /没交的罚款 \$500/);
	assert.match(c1, /第 15 天周结算时自动补交/);
	assert.match(c1, /手上只有 \$100/);
	assert.match(lawCardHtml(make({ cash: 900 }, { owed: 500 }), WORLD, esc), /手上的钱够/);

	const ban = make({}, { ban: at(10) + 5 * DAY });
	assert.match(lawCardHtml(ban, WORLD, esc), /驾照暂停，还剩 5 天/);
	assert.match(lawCardHtml(ban, WORLD, esc), /到第 16 天恢复/);

	const t0 = at(10, 4);
	const pts = make({}, { hist: [{ t: t0, id: 'speed-mid', n: 2 }, { t: at(10, 8), id: 'speed-mid', n: 2 }, { t: at(10, 9), id: 'parking', n: 0 }] });
	assert.deepEqual(nextPointsExpiry(pts), { day: 4 + DEMERITS.windowDays, pts: 2 });
	const c3 = lawCardHtml(pts, WORLD, esc);
	assert.match(c3, /驾照扣分 4\/12/);
	assert.match(c3, new RegExp(`第 ${4 + DEMERITS.windowDays + 1} 天过期`));
	assert.match(c3, /width:33%/);
	// 3 年前的分不算，也不报它过期
	const old = make({ clock: t0 + DEMERITS.windowDays * DAY + 60 }, { hist: [{ t: t0, id: 'speed-mid', n: 2 }] });
	assert.equal(nextPointsExpiry(old), null);

	const rec = make({}, { record: 1 });
	assert.match(lawCardHtml(rec, WORLD, esc), /法庭定罪 1 次/);
	assert.ok(lawView(rec, WORLD).visa, '留学生有签证提示');
	assert.match(lawCardHtml(rec, WORLD, esc), /签证/);
	assert.doesNotMatch(lawCardHtml(make({ origin: 'fifo' }, { record: 1 }), WORLD, esc), /签证/);
});

test('出行卡：喝过酒选自己开车 → 写明还要等多久，有别的走法就给一键切换；酒醒后的到达不提醒', () => {
	const s = make({}, { drank: at(10) - 60 });
	const ways = travelOptions(s, WORLD);
	const road = ways.find((o) => o.mode === 'road' && o.available)!;
	const note = lawTravelNote(s, road.to, road, ways.filter((o) => o.to === road.to), esc);
	const wait = DRINK.windowMin - 60 - road.minutes;
	assert.ok(wait > 0, '珀斯最近的公路目的地，到达时还在窗口里');
	assert.match(note, /刚喝过酒/);
	assert.match(note, new RegExp(`再等 ${waitLabel(wait)} 出发`));
	// 自造一条能切换的走法，检查按钮带着目的地和走法
	const alt = { ...road, mode: 'transit' as const, label: '公交', available: true };
	const sw = lawTravelNote(s, road.to, { ...road, minutes: 10 }, [road, alt], esc);
	assert.match(sw, /data-dmode="transit" data-dest="/);
	assert.match(sw, /改公交/);
	// 走得久、到达时已经过了窗口：不提醒
	assert.equal(lawTravelNote(s, road.to, { ...road, minutes: DRINK.windowMin }, [road], esc), '');
	// 没车（坐大巴）：不提醒
	assert.equal(lawTravelNote(make({ vehicle: 'none' }, { drank: at(10) - 60 }), road.to, road, [road], esc), '');
});

test('出行卡：停驾写哪天恢复；麻烦值到盘查线写到了会被盘查', () => {
	const ban = make({}, { ban: at(10) + 3 * DAY });
	const road = travelOptions(ban, WORLD)[0];
	assert.match(lawTravelNote(ban, road.to, road, [road], esc), /还剩 3 天，第 14 天恢复/);
	const hot = make({ heat: HEAT_CHECK_AT });
	assert.match(lawTravelNote(hot, road.to, road, [road], esc), /会被警察拦下盘查/);
});
