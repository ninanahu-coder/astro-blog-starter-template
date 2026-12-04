// v138：住处、车、房产之间的衔接提示（src/game/ui/homecar.ts）。只读派生，不改规则。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCharacter } from '../../src/game/core/character.ts';
import { breakdownChance, dealerAt, getLocation, matches, rentHome } from '../../src/game/core/engine.ts';
import { weatherOn } from '../../src/game/core/weather.ts';
import { GARAGE } from '../../src/game/data/vehicles.ts';
import { WA } from '../../src/game/data/wa.ts';
import { carValueNote, dealerBill, homeCarNudge, nearestGarage, roadNote, serviceNote } from '../../src/game/ui/homecar.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const at = (hour: number, day = 0) => day * 1440 + hour * 60;
const make = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'homecar-ui', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 123 }),
	...over,
});
const dayWith = (loc: string, ok: (d: number) => boolean) => {
	for (let d = 0; d < 3000; d++) if (ok(d)) return d;
	throw new Error(`${loc} 找不到这样的日子`);
};
/** 不是修车厂的地点（没有 city/port/town/mining 类型） */
const noGarage = WA.locations.find((l) => !matches(GARAGE.where, l))!;

test('车行账单：车价 + 印花税 − 折抵 = 要付，付完剩多少；剩得少标出来', () => {
	const rich = make({ cash: 20000, clock: at(10) });
	const car = dealerAt(rich, WA).find((o) => o.vehicle.id === 'car')!;
	const b = dealerBill(rich, car);
	assert.match(b.text, /^车价 \$4,500 \+ 印花税 \$\d+，要付 \$[\d,]+；付完剩 \$[\d,]+$/);
	assert.equal(b.text.includes('折抵'), false, '没有旧车不写折抵');
	assert.equal(b.tight, false);
	const tight = { ...rich, cash: car.net + 50 };
	const t = dealerBill(tight, car);
	assert.equal(t.tight, true);
	assert.match(t.text, /付完剩 \$50，不到一周开销加应急钱/);
	const broke = dealerBill({ ...rich, cash: 10 }, car);
	assert.equal(broke.text.includes('付完剩'), false, '买不起时不算剩多少');
	// 有旧车：写出折抵
	const owner = make({ cash: 20000, clock: at(10), vehicle: 'car', car: { km: 50000, since: 0 } });
	const wd = dealerAt(owner, WA).find((o) => o.vehicle.id === '4wd')!;
	assert.match(dealerBill(owner, wd).text, /− 旧车折抵 \$2,250，要付/);
	assert.deepEqual(owner.car, { km: 50000, since: 0 }, '不改入参');
});

test('车值多少：按里程说明折旧', () => {
	const s = make({ vehicle: 'car', car: { km: 50000, since: 0 } });
	const n = carValueNote(s);
	assert.match(n, /开了 50,000 公里，现在能折抵 \$2,250（没开过时 \$2,700）/);
	assert.match(n, /每多开 1 万公里少 \$90，最低 \$1,350/);
	assert.equal(carValueNote(make()), '', '没车不写');
	assert.equal(carValueNote(make({ vehicle: 'car' })).includes('没开过时'), false, '新车不写对比');
});

test('车况：没到保养里程写还能开多少；超了写抛锚几率', () => {
	assert.match(serviceNote(make({ vehicle: 'car', car: { km: 1000, since: 1000 } })), /再开 4,000 公里该保养/);
	const due = make({ vehicle: 'car', car: { km: 9000, since: 9000 } });
	assert.match(serviceNote(due), new RegExp(`有 ${Math.round(breakdownChance(due) * 100)}% 几率抛锚`));
	assert.equal(serviceNote(make()), '');
});

test('最近的修车厂：这里有就是这里；没有就找直线最近的；没车为 null', () => {
	assert.equal(nearestGarage(make({ vehicle: 'car' }), WA)?.id, 'perth');
	const far = nearestGarage(make({ vehicle: 'car', loc: noGarage.id }), WA)!;
	assert.notEqual(far.id, noGarage.id);
	assert.ok(matches(GARAGE.where, getLocation(WA, far.id)!));
	assert.ok(far.km > 0);
	assert.equal(nearestGarage(make({ loc: noGarage.id }), WA), null);
});

test('路况一句话：小雨、风暴写影响，明天要封路提前说，平常为空', () => {
	const rain = dayWith('perth', (d) => weatherOn('perth', d).id === 'rain' && !weatherOn('perth', d + 1).road?.trackClosed);
	assert.equal(roadNote('perth', rain), '今天这里小雨：公路多花 10% 时间，土路多花 30%；航班照常。');
	const storm = dayWith('perth', (d) => weatherOn('perth', d).id === 'storm');
	assert.match(roadNote('perth', storm), /风暴：公路多花 25% 时间，土路封闭，渡轮停航；航班照常/);
	const before = dayWith('perth', (d) => !weatherOn('perth', d).road && weatherOn('perth', d + 1).id === 'storm');
	assert.match(roadNote('perth', before), /^明天这里风暴，土路会封、渡轮停航，要走趁今天。$/);
	const calm = dayWith('perth', (d) => !weatherOn('perth', d).road && !weatherOn('perth', d + 1).road);
	assert.equal(roadNote('perth', calm), '');
	// 今天已经封路了，明天还封，不再重复「要走趁今天」
	const twice = dayWith('perth', (d) => !!weatherOn('perth', d).road?.trackClosed && !!weatherOn('perth', d + 1).road?.trackClosed);
	assert.equal(roadNote('perth', twice).includes('明天'), false);
});

test('下一步：车该保养了且这里修车厂开着 → 直接给保养按钮（要紧，safety 也给）', () => {
	const s = make({ cash: 2000, clock: at(10), vehicle: 'car', car: { km: 9000, since: 9000 } });
	const n = homeCarNudge(s, WA, true)!;
	assert.equal(n.attr, 'data-veh="service"');
	assert.match(n.btn, /保养 · \$\d+/);
	assert.equal(homeCarNudge({ ...s, car: { km: 9000, since: 100 } }, WA, true), null, '没到里程不提');
	assert.equal(homeCarNudge({ ...s, vehicle: 'none' }, WA, false), null, '没车不提');
});

test('下一步：这里没修车厂 → 指路去最近的；修车厂关门 → 打开车和房产抽屉；都只在非 safety 时', () => {
	const away = make({ cash: 2000, clock: at(10), loc: noGarage.id, vehicle: 'car', car: { km: 9000, since: 9000 } });
	assert.equal(homeCarNudge(away, WA, true), null);
	const n = homeCarNudge(away, WA, false)!;
	assert.equal(n.attr, `data-loc="${nearestGarage(away, WA)!.id}"`);
	const closed = make({ cash: 2000, clock: at(20), vehicle: 'car', car: { km: 9000, since: 9000 } });
	assert.equal(homeCarNudge(closed, WA, true), null);
	assert.equal(homeCarNudge(closed, WA, false)!.attr, 'data-drawer="garage"');
});

test('下一步：买了房没住没出租 → 去资产页；出租中或自住不提', () => {
	const prop = { id: 'perth-apartment', loan: 0, rented: false, missed: 0 };
	const s = make({ cash: 500, properties: [prop] });
	const n = homeCarNudge(s, WA, false)!;
	assert.equal(n.attr, 'data-tab="me" data-metab-go="assets"');
	assert.match(n.title, /空着$/);
	assert.equal(homeCarNudge(s, WA, true), null, '不算要紧事');
	assert.equal(homeCarNudge({ ...s, properties: [{ ...prop, rented: true }] }, WA, false), null);
	const lived = rentHome(make({ cash: 5000, clock: at(9) }), WA, 'room').state;
	assert.ok(lived.home);
	assert.equal(homeCarNudge({ ...lived, cash: 300, properties: [prop], home: { ...lived.home!, owned: prop.id } }, WA, false), null, '自住不提');
});

test('下一步：住处一件家具都没有、钱够 → 打开住处抽屉；钱不够不催', () => {
	const housed = rentHome(make({ cash: 5000, clock: at(9) }), WA, 'room').state;
	assert.ok(housed.home);
	const n = homeCarNudge(housed, WA, false)!;
	assert.equal(n.attr, 'data-drawer="home"');
	assert.match(n.text, /最便宜的.+只要 \$\d+/);
	assert.equal(homeCarNudge({ ...housed, cash: 300 }, WA, false), null);
	assert.equal(homeCarNudge({ ...housed, home: { ...housed.home!, furniture: { bed: 'x' } } }, WA, false), null, '有一件就不催');
	assert.equal(homeCarNudge({ ...housed, loc: noGarage.id }, WA, false), null, '不在住处不催');
});
