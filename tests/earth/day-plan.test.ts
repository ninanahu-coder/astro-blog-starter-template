// v127：今日日程的界面判断（摘要、每行的下一步、自动展开、会错过上班的确认、顶栏熬夜提示）
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCharacter } from '../../src/game/core/character.ts';
import { agenda, shiftConflict, timeConflict } from '../../src/game/core/schedule.ts';
import { SLEEP } from '../../src/game/data/sleep.ts';
import { WA } from '../../src/game/data/wa.ts';
import { agendaAction, agendaSummary, agendaUrgent, lateNote, missShiftConfirm, SHIFT_SOON_MIN, sleepDue, SLEEP_SOON_MIN } from '../../src/game/ui/day-plan.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const make = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'plan-player', name: '测', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 3 }),
	...over,
});
// 第 1 天 07:00 醒（开局），咖啡店 6–11 点开工，工作在珀斯
const job = { career: 'barista', loc: 'perth', level: 0, shifts: 0, good: 0, lastDay: -1 } as PlayerState['job'];
const hired = (over: Partial<PlayerState> = {}) => make({ job, ...over });
const home = (loc = 'perth') => ({ type: 'room', loc, furniture: {} }) as PlayerState['home'];
const row = (s: PlayerState, kind: 'work' | 'sleep') => agenda(s, WA).find((i) => i.kind === kind)!;

test('上班那一行：在工作地点能开工给「上班」，不在给「去上班的地方」，上完或错过不给按钮', () => {
	const now = hired({ clock: at(8) });
	assert.deepEqual(agendaAction(row(now, 'work'), now), { label: '上班', data: { job: 'work' } });
	const away = hired({ clock: at(8), loc: 'fremantle' });
	assert.deepEqual(agendaAction(row(away, 'work'), away), { label: '去上班的地方', data: { loc: 'perth' } });
	const early = hired({ clock: at(5), loc: 'fremantle' });
	assert.deepEqual(agendaAction(row(early, 'work'), early)?.data, { loc: 'perth' }, '还没到点也可以先过去');
	assert.equal(agendaAction(row(hired({ clock: at(5) }), 'work'), hired({ clock: at(5) })), undefined, '人在这里、还没到点：不给按钮');
	const done = hired({ clock: at(8), job: { ...job!, lastDay: 0 } });
	assert.equal(agendaAction(row(done, 'work'), done), undefined);
	const missed = hired({ clock: at(13) });
	assert.equal(agendaAction(row(missed, 'work'), missed), undefined);
});

test('睡觉那一行：不困不给；在家夜里整觉、白天欠觉补觉；睡车；回住处；转租出去不让回家睡', () => {
	const fresh = make({ clock: at(10) });
	assert.equal(sleepDue(fresh), false);
	assert.equal(agendaAction(row(fresh, 'sleep'), fresh), undefined);
	// 7 点醒，21:30 离熬夜还剩 1.5 小时（< 2 小时）
	const evening = make({ clock: at(21.5), home: home() });
	assert.equal(sleepDue(evening), true);
	assert.deepEqual(agendaAction(row(evening, 'sleep'), evening), { label: '回家睡觉', data: { home: 'sleep' } });
	const dayDebt = make({ clock: at(14), home: home(), rest: { wake: at(13), debt: 3 } });
	assert.deepEqual(agendaAction(row(dayDebt, 'sleep'), dayDebt)?.data, { home: 'nap' });
	const owl = make({ clock: at(2, 1), home: home() });
	assert.deepEqual(agendaAction(row(owl, 'sleep'), owl)?.data, { home: 'sleep' }, '熬夜了就整觉');
	const van = make({ clock: at(23), vehicle: 'campervan' });
	assert.deepEqual(agendaAction(row(van, 'sleep'), van)?.data, { veh: 'sleep' });
	const far = make({ clock: at(23), home: home('fremantle') });
	assert.deepEqual(agendaAction(row(far, 'sleep'), far), { label: '回住处', data: { loc: 'fremantle' } });
	const homeless = make({ clock: at(23) });
	assert.equal(agendaAction(row(homeless, 'sleep'), homeless), undefined);
	const sublet = make({ clock: at(23), home: home(), flatshare: { ...make().flatshare, sublet: true } as PlayerState['flatshare'] });
	assert.notDeepEqual(agendaAction(row(sublet, 'sleep'), sublet)?.data, { home: 'sleep' });
	// 边界：离熬夜正好 2 小时算该睡，多 1 分钟不算
	assert.equal(sleepDue(make({ clock: at(23) - SLEEP_SOON_MIN })), true);
	assert.equal(sleepDue(make({ clock: at(23) - SLEEP_SOON_MIN - 1 })), false);
});

test('折叠摘要：上班进度 + 醒了多久 / 在熬夜 / 欠觉', () => {
	const s = hired({ clock: at(8) });
	assert.equal(agendaSummary(agenda(s, WA), s), '现在能开工 · 醒了 1 小时');
	const later = hired({ clock: at(5) });
	assert.match(agendaSummary(agenda(later, WA), later), /^6:00–11:00 开工 · /);
	const done = hired({ clock: at(12), job: { ...job!, lastDay: 0 } });
	assert.match(agendaSummary(agenda(done, WA), done), /^今天的班上完了/);
	assert.match(agendaSummary(agenda(hired({ clock: at(13) }), WA), hired({ clock: at(13) })), /^今天的班错过了/);
	const owl = make({ clock: at(1, 1), rest: { wake: at(7), debt: 2 } });
	assert.equal(agendaSummary(agenda(owl, WA), owl), `在熬夜 · 欠觉 ${2 + 2} 小时`);
});

test('自动展开：现在能开工、一小时内开工、熬夜、欠觉多；平常不展开', () => {
	assert.equal(agendaUrgent(hired({ clock: at(8) })), true);
	assert.equal(agendaUrgent(hired({ clock: at(6) - SHIFT_SOON_MIN })), true, '正好提前一小时');
	assert.equal(agendaUrgent(hired({ clock: at(6) - SHIFT_SOON_MIN - 1, rest: { wake: at(4), debt: 0 } })), false, '提前一小时零一分不展开');
	assert.equal(agendaUrgent(hired({ clock: at(13) })), false, '错过了不再催');
	assert.equal(agendaUrgent(make({ clock: at(10) })), false);
	assert.equal(agendaUrgent(make({ clock: at(23.5) })), true, '7 点醒到 23:30 已经在熬');
	assert.equal(agendaUrgent(make({ clock: at(10), rest: { wake: at(9), debt: SLEEP.debtMoodletAt } })), true);
	assert.equal(agendaUrgent(make({ clock: at(10), rest: { wake: at(9), debt: SLEEP.debtMoodletAt - 0.1 } })), false);
});

test('会错过上班的二次确认：只看上班，熬夜不弹；文案写清多久、几点', () => {
	const s = hired({ clock: at(9) });
	assert.equal(missShiftConfirm(s, 119, '冲浪'), undefined);
	assert.equal(missShiftConfirm(s, 120, '冲浪'), '冲浪要 2 小时，做完就过了 11:00，赶不上今天咖啡店的班。仍要继续吗？');
	assert.equal(missShiftConfirm(hired({ clock: at(9), job: { ...job!, lastDay: 0 } }), 600, '冲浪'), undefined, '上过了');
	assert.equal(missShiftConfirm(make({ clock: at(22.5) }), 600, '看夜景'), undefined, '没工作、只是熬夜：不弹');
	// timeConflict 仍然两条都写（列表里的提醒），shiftConflict 只写上班
	const both = hired({ clock: at(9), rest: { wake: at(9) - 15 * 60, debt: 0 } });
	assert.match(timeConflict(both, 120)!, /咖啡店.*；做完就开始熬夜了/);
	assert.equal(shiftConflict(both, 120), '做完就过了 11:00，赶不上今天咖啡店的班');
	assert.equal(shiftConflict(both, 0), undefined);
});

test('顶栏熬夜提示：没熬不显示；熬夜写醒了多久，凌晨再补「该睡了」', () => {
	assert.equal(lateNote(make({ clock: at(22) })), '');
	assert.equal(lateNote(make({ clock: at(23.5) })), '熬夜中，已醒 16.5 小时');
	assert.equal(lateNote(make({ clock: at(2, 1) })), '熬夜中，已醒 19 小时，该睡了');
	assert.equal(lateNote(make({ clock: at(5, 1) })), '熬夜中，已醒 22 小时');
});
