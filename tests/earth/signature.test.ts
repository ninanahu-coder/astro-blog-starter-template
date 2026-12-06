// 签名事件：每个有签名事件的地点，第一次抵达必出，且只出一次
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { createCharacter } from '../../src/game/core/character.ts';
import { eventMatches, getPendingEvent } from '../../src/game/core/engine.ts';
import { EVENTS } from '../../src/game/data/events.ts';
import { WA, WORLD } from '../../src/game/data/wa.ts';

/** gps 动作要服务端时间（没有就当离线拒绝） */
const GPS_NOW = 1_800_000_000_000;

test('签名事件：第一次真实定位抵达必出，选完之后不再出现', () => {
	const sig = EVENTS.filter((e) => e.once && e.locs?.length === 1);
	for (const id of ['pinnacles-dusk', 'lucky-bay-roos', 'albany-whales', 'wave-rock-top']) assert.ok(sig.some((e) => e.id === id), id);
	for (const ev of sig) {
		const loc = WORLD.locations.find((l) => l.id === ev.locs![0])!;
		const s0 = createCharacter({ id: 'sig-' + ev.id, name: '签名', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 11 });
		// 有时间条件的签名事件（登月阶梯：3–10 月满月晴夜，见 docs/earth-game/nature.md）只在条件对的那次首访必出：把抵达时刻放在条件成立的时候
		let clock = s0.clock;
		if (ev.fullMoon || ev.months) {
			for (let t = s0.clock; t < s0.clock + 2 * 112 * 1440; t += 30) if (eventMatches(ev, loc, null, t + 5)) { clock = t; break; }
			assert.ok(clock !== s0.clock, `${ev.id}：两年里找不到条件成立的时刻`);
		}
		const s = { ...s0, clock };
		const r = applyAction(s, WORLD, { t: 'gps', lat: loc.lat, lon: loc.lon, acc: 10 }, GPS_NOW);
		assert.ok(r.ok, `${ev.id}: ${r.msg}`);
		assert.equal(getPendingEvent(r.state)?.id, ev.id, `${loc.name} 第一次抵达应该出「${ev.title}」`);
		// 选最后一个（不花钱、不检定或检定失败也能结算）的选项
		const done = applyAction(r.state, WORLD, { t: 'event', choice: ev.choices.length - 1 });
		assert.ok(done.ok, `${ev.id}: ${done.msg}`);
		assert.ok(done.state.seen.includes(ev.id));
		assert.equal(done.state.pending, null);
	}
});
