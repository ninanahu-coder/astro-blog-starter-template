// 身体提示（src/game/ui/body.ts）：把隐藏属性翻成一句话。数值待平衡，测试按 vitals 的公式算期望值。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCharacter } from '../../src/game/core/character.ts';
import { performActivity } from '../../src/game/core/engine.ts';
import { energyCap, VITALS } from '../../src/game/core/vitals.ts';
import { WA } from '../../src/game/data/wa.ts';
import { ACTIVITIES } from '../../src/game/data/activities.ts';
import { aboutLabel, actBodyWarn, BODY_SOON, bodyForecast, ringExtra, runOut, sleepFillText } from '../../src/game/ui/body.ts';
import type { Needs, PlayerState, Skills } from '../../src/game/core/types.ts';

const make = (needs: Partial<Needs> = {}, extra: Partial<PlayerState> = {}, skills: Partial<Skills> = {}): PlayerState => {
	const s = createCharacter({ id: 'body-ui', name: '测', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 3 });
	return { ...s, ...extra, needs: { ...s.needs, ...needs }, skills: { ...s.skills, ...skills } };
};
const act = (id: string) => ACTIVITIES.find((a) => a.id === id)!;
const calm = { fun: 80, social: 80 };

test('aboutLabel：半小时取整，不到一小时按 5 分钟', () => {
	assert.equal(aboutLabel(42), '约 40 分钟');
	assert.equal(aboutLabel(2), '约 5 分钟');
	assert.equal(aboutLabel(100), '约 1.5 小时');
	assert.equal(aboutLabel(120), '约 2 小时');
});

test('bodyForecast：快见底才提醒，见底了说会掉健康；最多两句', () => {
	assert.deepEqual(bodyForecast(make({ hunger: 90, energy: 90, ...calm }, { health: 100 })), []);
	const soon = bodyForecast(make({ hunger: 7, energy: 90, ...calm }, { health: 100 }));
	assert.equal(soon.length, 1);
	assert.match(soon[0], /饱食约 1\.5 小时后见底/); // 7 / 0.07 = 100 分钟
	const left = runOut(make({ hunger: 7, ...calm })).hunger;
	assert.ok(left <= BODY_SOON);
	assert.match(bodyForecast(make({ hunger: 90, energy: 0, ...calm }))[0], new RegExp(`精力见底了，健康每小时掉 ${VITALS.starvePerHour}`));
	assert.equal(bodyForecast(make({ hunger: 0, energy: 0, fun: 0, social: 0 })).length, 2);
});

test('bodyForecast：身心紧绷说是无聊还是孤单；吃饱睡足说健康在回', () => {
	assert.match(bodyForecast(make({ hunger: 90, energy: 90, fun: 10, social: 80 }, { health: 100 }))[0], /太无聊，身心紧绷/);
	assert.match(bodyForecast(make({ hunger: 90, energy: 90, fun: 80, social: 10 }, { health: 100 }))[0], /太孤单/);
	assert.match(bodyForecast(make({ hunger: 90, energy: 90, ...calm }, { health: 60 }))[0], /健康在慢慢回升$/);
	assert.deepEqual(bodyForecast(make({ hunger: 40, energy: 90, ...calm }, { health: 60 })), [], '饱食不到门槛不回');
	const vit = make({ hunger: 90, energy: 90, ...calm }, { health: 60, moodlets: [{ id: 'vitamins', until: 10_000_000 }] as PlayerState['moodlets'] });
	assert.match(bodyForecast(vit)[0], /维生素加快中/);
});

test('actBodyWarn：期间见底、做完见底、做完很低，和引擎结算对得上', () => {
	const recycle = act('recycle'); // 120 分钟，精力 −8
	assert.equal(actBodyWarn(make({ hunger: 90, energy: 90, ...calm }), recycle.fx, recycle.minutes), '');
	assert.match(actBodyWarn(make({ hunger: 5, energy: 90, ...calm }), recycle.fx, recycle.minutes), /饿到见底/);
	assert.match(actBodyWarn(make({ hunger: 0, energy: 90, ...calm }), recycle.fx, recycle.minutes), /已经见底/);
	// 精力 14：两小时掉 6，再 −8×体力消耗 → 做完见底附近
	const tired = make({ hunger: 90, energy: 14, ...calm });
	const w = actBodyWarn(tired, recycle.fx, recycle.minutes);
	assert.match(w, /做完精力/);
	const r = performActivity(tired, WA, 'recycle');
	assert.ok(r.ok);
	const m = w.match(/只剩 (\d+)/);
	if (m) assert.equal(Number(m[1]), Math.round(r.state.needs.energy), '估算和引擎一致');
	else assert.ok(r.state.needs.energy <= 0.5);
});

test('actBodyWarn：精力消耗按体质算，体质好的人剩得多，数字和引擎一致', () => {
	const recycle = act('recycle');
	for (const sk of [{ stamina: 5, strength: 5, swimming: 5 }, { stamina: 100, strength: 100, swimming: 100 }]) {
		const s = make({ hunger: 90, energy: 15, ...calm }, {}, sk);
		const m = actBodyWarn(s, recycle.fx, recycle.minutes).match(/只剩 (\d+)/);
		assert.ok(m, '应提示只剩');
		const r = performActivity(s, WA, 'recycle');
		assert.ok(r.ok);
		assert.equal(Number(m![1]), Math.round(r.state.needs.energy));
	}
});

test('actBodyWarn：睡觉只看饱食，精力低不算见底', () => {
	const camp = act('sleep-camp');
	assert.equal(actBodyWarn(make({ hunger: 90, energy: 0, ...calm }), camp.fx, camp.minutes), '');
	assert.match(actBodyWarn(make({ hunger: 10, energy: 50, ...calm }), camp.fx, camp.minutes), /饿到见底/); // 睡着 0.035/分钟，约 286 分钟见底
});

test('sleepFillText / ringExtra：精力上限不到 100 时写出来', () => {
	const weak = make({}, {}, { stamina: 5, strength: 5, swimming: 5 });
	const fit = make({}, {}, { stamina: 100, strength: 100, swimming: 100 });
	assert.equal(sleepFillText(fit), '能回满');
	assert.equal(sleepFillText(weak), `能回到精力上限 ${Math.round(energyCap(weak))}`);
	assert.equal(ringExtra(weak, 'energy'), `，上限 ${Math.round(energyCap(weak))}`);
	assert.equal(ringExtra(fit, 'energy'), '');
	assert.equal(ringExtra(weak, 'hunger'), '');
});
