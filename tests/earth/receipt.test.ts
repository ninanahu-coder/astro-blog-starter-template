// 成长单（v122，方向 B 四期）：成长快照怎么记、怎么结转、怎么清洗；收据每一行怎么来
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction } from '../../src/game/core/actions.ts';
import { CAPS, createCharacter, sanitizeState, SKILL_META } from '../../src/game/core/character.ts';
import { activitiesAt } from '../../src/game/core/engine.ts';
import { GROW_CERTS_MAX, GROW_LEVEL_MAX, growOf, parseGrow, rollDay } from '../../src/game/core/recap.ts';
import { level } from '../../src/game/core/attributes.ts';
import { SKILL_KEYS } from '../../src/game/core/types.ts';
import { CAREERS } from '../../src/game/data/careers.ts';
import { CERTS } from '../../src/game/data/certs.ts';
import { PROGRAMS } from '../../src/game/data/education.ts';
import { PET_KINDS } from '../../src/game/data/pets.ts';
import { WA } from '../../src/game/data/wa.ts';
import { marksCrossed, PET_STAGES, skillMarks } from '../../src/game/ui/growth.ts';
import { receiptBody, receiptGains, receiptLines, type ReceiptLine } from '../../src/game/ui/receipt.ts';
import type { GrowMark, PlayerState } from '../../src/game/core/types.ts';

const make = (over: Partial<PlayerState> = {}): PlayerState => ({
	...createCharacter({ id: 'receipt-player', name: '单', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: WA.spawn, seed: 7 }),
	...over,
});
const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const NONE = { cash: 0, respect: 0, places: 0 };
const mark = (over: Partial<GrowMark> = {}): GrowMark => ({ ...growOf(make()), ...over });
const find = (lines: ReceiptLine[], label: string) => lines.find((x) => x.label === label);
const KIND = PET_KINDS[0];

test('开局：有一份今天的快照，和今天的记号同一天；没有上一段的', () => {
	const s = make();
	assert.equal(s.growMark.day, s.dayMark.day);
	assert.deepEqual(s.growMark, growOf(s));
	assert.equal(s.growPrev, null);
	assert.notEqual(s.growMark.skills, s.skills, '快照是一份拷贝，不和存档共用对象');
});

test('growOf：只抄要比较的几项；证书有上限；不带宠物名字', () => {
	const s = make({ pet: { kind: KIND.id, name: '<b>豆豆</b>', from: 'shelter', since: 2, bond: 41.6, fedDay: 2, playDay: -1, walkDay: -1 } as PlayerState['pet'], job: { career: CAREERS[0].id, level: 1, loc: WA.spawn, shifts: 3, good: 1 } as PlayerState['job'], certs: Array.from({ length: GROW_CERTS_MAX + 5 }, (_, i) => `c${i}`) });
	const g = growOf(s);
	assert.deepEqual(g.pet, { kind: KIND.id, since: 2, bond: 41.6 });
	assert.deepEqual(g.job, { career: CAREERS[0].id, level: 1 });
	assert.equal(g.certs.length, GROW_CERTS_MAX);
	assert.ok(!JSON.stringify(g).includes('豆豆'));
	assert.equal(g.part, undefined, '平常记的不带「半路」的标记');
	// 寄存着的证书和工作（这版数据表不认识的）也算进快照；手上有工作时不看寄存的工作
	const held = growOf(make({ certs: ['a'], held: { lists: { certs: ['future-cert', 'a'] }, job: { career: 'future-job', loc: 'x', level: 2 } } }));
	assert.deepEqual(held.certs, ['a', 'future-cert'], '去重');
	assert.deepEqual(held.job, { career: 'future-job', level: 2 });
	assert.deepEqual(growOf(make({ job: s.job, held: { job: { career: 'future-job', loc: 'x', level: 2 } } })).job, { career: CAREERS[0].id, level: 1 });
	assert.equal(growOf(make({ held: { job: { career: 'future-job', loc: 'x' } } })).job, null, '寄存的工作缺职级就不算');
});

test('跨日：今天的快照变成上一段的，再记一份新的；没跨日不动；不改入参', () => {
	const xs = (s: PlayerState) => activitiesAt(s, WA).filter((x) => !x.blocked).sort((a, b) => b.act.minutes - a.act.minutes);
	let s = make();
	s.growMark = { ...growOf(s), skills: { ...s.skills, stamina: s.skills.stamina - 2 }, respect: s.respect + 3 }; // 和现状不一样的一份：重记了就看得出来
	const same = applyAction(s, WA, { t: 'activity', id: xs(s)[0].act.id });
	assert.ok(same.ok, same.msg);
	assert.notDeepEqual(growOf(same.state), s.growMark, '测试前提：快照和现状不一样');
	assert.deepEqual(same.state.growMark, s.growMark, '没跨日不动');
	assert.equal(same.state.growPrev, null);
	s = make();
	s = { ...make(), clock: 23 * 60 + 30, dayMark: { day: 0, at: 0, cash: 600, respect: 0, places: 1 } };
	s.growMark = { ...growOf(s), skills: { ...s.skills, stamina: s.skills.stamina - 2 } }; // 假装今天开始时体能少 2
	const before = structuredClone(s);
	const r = applyAction(s, WA, { t: 'activity', id: xs(s)[0].act.id });
	assert.ok(r.ok && r.state.clock >= 1440, '测试前提：跨过了午夜');
	assert.deepEqual(r.state.growPrev, before.growMark, '上一段的快照就是原来那份');
	assert.deepEqual(r.state.growMark, growOf(r.state), '新的一份是跨日动作结束时的样子');
	assert.equal(r.state.growMark.day, r.state.dayMark.day);
	assert.equal(r.state.growPrev!.day, r.state.yday!.day, '上一段的快照和 yday 同一天');
	assert.deepEqual(s, before, '不改入参');
});

test('跨日：快照和记号不是同一天（在不认识这个字段的代码上跨过日）就不结转，免得把好几天算成一天', () => {
	const s = make({ clock: 5 * 1440 + 60 });
	s.dayMark = { day: 4, at: 4 * 1440 + 5, cash: 0, respect: 0, places: 1 };
	s.growMark = { ...growOf(s), day: 2 };
	assert.equal(rollDay(s), true);
	assert.equal(s.growPrev, null);
	assert.equal(s.growMark.day, 5);
	// 一个动作跨好几天：快照照样结转，和 yday 同一天
	const far = make({ clock: 1440 * 5 + 60 });
	far.dayMark = { day: 1, at: 1440 + 5, cash: 0, respect: 0, places: 1 };
	far.growMark = { ...growOf(far), day: 1 };
	rollDay(far);
	assert.equal(far.growPrev!.day, 1);
	assert.equal(far.yday!.day, 1);
	assert.equal(far.yday!.days, 4);
});

test('parseGrow：结构不对返回 null；数值钳住；不认识的种类、职业、证书去掉；再读一遍不变', () => {
	const ok = mark({ day: 3, respect: 12.5, pet: { kind: KIND.id, since: 1, bond: 50 }, job: { career: CAREERS[0].id, level: 0 }, certs: [CERTS[0].id, PROGRAMS[0].award] });
	assert.deepEqual(parseGrow(ok, CAPS.respect), ok, '好的原样保留');
	assert.deepEqual(parseGrow(JSON.parse(JSON.stringify(ok)), CAPS.respect), ok);
	const bads: unknown[] = [null, undefined, 'x', 3, [], { ...ok, day: -1 }, { ...ok, day: 1.5 }, { ...ok, day: '3' }, { ...ok, day: Infinity }, { ...ok, skills: null }, { ...ok, skills: [] }, { ...ok, skills: { ...ok.skills, stamina: 'x' } }, { ...ok, skills: { ...ok.skills, stamina: NaN } }, { ...ok, respect: undefined }, Object.create(ok), { ...ok, skills: Object.create(ok.skills) }];
	for (const bad of bads) assert.equal(parseGrow(bad, CAPS.respect), null, JSON.stringify(bad));
	const one = { ...ok.skills, stamina: undefined };
	assert.equal(parseGrow({ ...ok, skills: one }, CAPS.respect), null, '少一项能力');
	const wild = parseGrow({ ...ok, skills: { ...ok.skills, stamina: 1e9, strength: -4 }, respect: 1e12, pet: { kind: KIND.id, since: 99.9, bond: 500 }, job: { career: CAREERS[0].id, level: 99.7 }, certs: [CERTS[0].id, CERTS[0].id, 'future-cert', 5, '__proto__', '<b>', '', 'x'.repeat(65)] }, CAPS.respect)!;
	assert.equal(wild.skills.stamina, 100);
	assert.equal(wild.skills.strength, 0);
	assert.equal(wild.respect, CAPS.respect);
	assert.deepEqual(wild.pet, { kind: KIND.id, since: 99, bond: 100 }, '领回家那天取整，但不和快照那天比（快照可以比宠物早）');
	assert.deepEqual(wild.job, { career: CAREERS[0].id, level: CAREERS[0].levels.length - 1 });
	assert.deepEqual(wild.certs, [CERTS[0].id, 'future-cert'], '去重；别的分支才有的 id 留着；写法不对的去掉');
	assert.deepEqual(parseGrow(wild, CAPS.respect), wild, '再读一遍不变');
	// 往下的方向也钳住；职级取整
	const low = parseGrow({ ...ok, respect: -5, pet: { kind: KIND.id, since: -5, bond: -3 }, job: { career: CAREERS[0].id, level: 0.5 } }, CAPS.respect)!;
	assert.deepEqual([low.respect, low.pet, low.job], [0, { kind: KIND.id, since: 0, bond: 0 }, { career: CAREERS[0].id, level: 0 }]);
	assert.equal(parseGrow({ ...ok, pet: { kind: KIND.id, since: 1.5, bond: 5 } }, CAPS.respect)!.pet!.since, 1);
	assert.equal(parseGrow({ ...ok, job: { career: CAREERS[0].id, level: -2 } }, CAPS.respect)!.job!.level, 0);
	// 这版数据表不认识的职业：留着，职级只防离谱的数
	assert.deepEqual(parseGrow({ ...ok, job: { career: 'future-job', level: 500.5 } }, CAPS.respect)!.job, { career: 'future-job', level: GROW_LEVEL_MAX });
	assert.deepEqual(parseGrow({ ...ok, job: { career: 'future-job', level: 3 } }, CAPS.respect)!.job, { career: 'future-job', level: 3 });
	// 「半路补记」的标记：只认 true，别的值不带这个键
	assert.equal(parseGrow({ ...ok, part: true }, CAPS.respect)!.part, true);
	for (const part of [false, 1, 'true', null, {}]) assert.ok(!Object.hasOwn(parseGrow({ ...ok, part }, CAPS.respect)!, 'part'), JSON.stringify(part));
	assert.ok(!Object.hasOwn(parseGrow(Object.assign(Object.create({ part: true }), ok), CAPS.respect)!, 'part'), '继承来的不算');
	for (const pet of [{ kind: 'nope', since: 1, bond: 5 }, { kind: KIND.id, since: 'x', bond: 5 }, { kind: KIND.id, since: 1 }, 'cat', [], Object.create({ kind: KIND.id, since: 1, bond: 5 })]) assert.equal(parseGrow({ ...ok, pet }, CAPS.respect)!.pet, null, JSON.stringify(pet));
	for (const job of [{ career: '<nope>', level: 0 }, { career: 7, level: 0 }, { career: CAREERS[0].id }, { career: CAREERS[0].id, level: NaN }, 'x', Object.create({ career: CAREERS[0].id, level: 0 })]) assert.equal(parseGrow({ ...ok, job }, CAPS.respect)!.job, null, JSON.stringify(job));
	assert.deepEqual(parseGrow({ ...ok, certs: 'x' }, CAPS.respect)!.certs, []);
	assert.deepEqual(parseGrow({ ...ok, certs: Array.from({ length: GROW_CERTS_MAX }, () => CERTS[0].id).concat(CERTS[1].id) }, CAPS.respect)!.certs, [CERTS[0].id], '只看前面那一段');
	assert.deepEqual(parseGrow({ ...ok, certs: Array.from({ length: GROW_CERTS_MAX - 1 }, () => CERTS[0].id).concat(CERTS[1].id) }, CAPS.respect)!.certs, [CERTS[0].id, CERTS[1].id], '上限以内的都看');
});

test('存档清洗：旧存档从现在算起；快照跟着记号走；上一段的对不上 yday 就丢；幂等', () => {
	const base = make({ clock: 3 * 1440 + 100 });
	const old = structuredClone(base) as unknown as Record<string, unknown>;
	delete old.growMark;
	delete old.growPrev;
	delete old.dayMark;
	const a = sanitizeState(old)!;
	assert.deepEqual(a.growMark, growOf(a), '连记号都没有的旧存档：记号和快照都从现在算起，是一份完整的起点');
	assert.equal(a.growMark.day, 3);
	assert.equal(a.growPrev, null);
	// 有记号、没快照（v122 之前的存档，这天已经过了一段）：补记的那份标成半路的；再清洗一遍不变
	const mid = structuredClone(base) as unknown as Record<string, unknown>;
	delete mid.growMark;
	mid.dayMark = { day: 3, at: 3 * 1440 + 20, cash: 1, respect: 0, places: 1 };
	const m1 = sanitizeState(mid)!;
	assert.deepEqual(m1.growMark, { ...growOf(m1), part: true });
	assert.deepEqual(sanitizeState(m1), m1, '幂等');
	// 半路的那份跨日后成了上一段的起点，标记跟着走；新记的一份是完整的
	const next = structuredClone(m1);
	next.clock = 4 * 1440 + 30;
	assert.equal(rollDay(next), true);
	assert.equal(next.growPrev!.part, true);
	assert.equal(next.growMark.part, undefined);
	assert.deepEqual(sanitizeState(next), next);
	const mark3 = { day: 3, at: 3 * 1440 + 20, cash: 1, respect: 0, places: 1 };
	const yOk = { day: 2, days: 1, from: 2 * 1440 + 5, to: 3 * 1440 + 20, cash: -3, respect: 1, places: 1 };
	const gm = { ...growOf(base), day: 3, skills: { ...base.skills, stamina: 11 } };
	const gp = { ...growOf(base), day: 2, skills: { ...base.skills, stamina: 9 } };
	const good = sanitizeState({ ...base, dayMark: mark3, yday: yOk, growMark: gm, growPrev: gp } as never)!;
	assert.deepEqual(good.growMark, gm, '好的原样保留');
	assert.deepEqual(good.growPrev, gp);
	assert.deepEqual(sanitizeState(good), good, '幂等');
	// 今天的快照不是记号那天：从现在算起
	const off = sanitizeState({ ...base, dayMark: mark3, yday: yOk, growMark: { ...gm, day: 2 }, growPrev: gp } as never)!;
	assert.deepEqual(off.growMark, { ...growOf(off), part: true }, '记号是早些时候记的：补记的是半路的');
	assert.equal(off.growMark.day, 3);
	// 上一段的不是 yday 那天、或者 yday 没了：丢掉
	assert.equal(sanitizeState({ ...base, dayMark: mark3, yday: yOk, growMark: gm, growPrev: { ...gp, day: 1 } } as never)!.growPrev, null);
	assert.equal(sanitizeState({ ...base, dayMark: mark3, yday: null, growMark: gm, growPrev: gp } as never)!.growPrev, null);
	// 记号坏了被重置成现在：快照也跟着从现在算起（哪怕它自己的天数碰巧是今天之前的某天）
	const reset = sanitizeState({ ...base, dayMark: { day: 99 }, growMark: { ...gm, day: 99 }, growPrev: gp } as never)!;
	assert.equal(reset.dayMark.day, 3);
	assert.deepEqual(reset.growMark, growOf(reset));
	assert.equal(reset.growPrev, null);
	for (const bad of [null, 'x', [], 7, { day: 3 }, Object.create(gm)]) {
		const b = sanitizeState({ ...base, dayMark: mark3, yday: yOk, growMark: bad, growPrev: bad } as never)!;
		assert.deepEqual(b.growMark, { ...growOf(b), part: true }, JSON.stringify(bad));
		assert.equal(b.growPrev, null);
	}
	// 记号还没换日（比今天早）、宠物是那之后领的：两遍清洗结果一样，收据也认得出是同一只
	const petSave = { ...base, clock: 5 * 1440 + 600, dayMark: { day: 3, at: 3 * 1440 + 20, cash: 1, respect: 0, places: 1 }, pet: { kind: KIND.id, name: '豆豆', from: 'shelter', since: 5, bond: 30, fedDay: 5, playDay: -1, walkDay: -1 } } as Record<string, unknown>;
	delete petSave.growMark;
	const p1 = sanitizeState(petSave)!;
	assert.equal(p1.growMark.pet!.since, 5);
	assert.deepEqual(sanitizeState(p1), p1, '幂等');
	assert.equal(receiptLines(p1.growMark, growOf(p1), NONE, p1.pet).find((x) => x.group === 'pet'), undefined, '不会写成新伙伴');
	// 来回部署：这版数据表不认识的证书和工作寄存在 held，快照里也留着；回到认识它们的代码时不会凭空多出「拿证」
	const away = sanitizeState({ ...base, dayMark: mark3, yday: yOk, certs: [CERTS[0].id, 'future-cert'], growMark: { ...gm, certs: [CERTS[0].id, 'future-cert'], job: { career: 'future-job', level: 1 } }, growPrev: gp } as never)!;
	assert.deepEqual(away.held.lists?.certs, ['future-cert'], '测试前提：存档里那张证书寄存了');
	assert.deepEqual(away.growMark.certs, [CERTS[0].id, 'future-cert']);
	assert.deepEqual(away.growMark.job, { career: 'future-job', level: 1 });
	assert.deepEqual(sanitizeState(away), away);
	assert.deepEqual(receiptLines(away.growMark, growOf(away), NONE).filter((x) => x.group === 'step'), [], '不认识的证书和工作不出行');
	// 在不认识它们的代码上补记的快照，也带着寄存的那张
	const reb = sanitizeState({ ...base, certs: [CERTS[0].id, 'future-cert'], growMark: null } as never)!;
	assert.deepEqual(reb.growMark.certs, [CERTS[0].id, 'future-cert']);
});

test('marksCrossed：只算 from 之后、到 to 为止的门槛；同值合并；不受一条最多画几个的限制', () => {
	for (const k of SKILL_KEYS) {
		const all = marksCrossed(k, 0, 100);
		assert.deepEqual(all.map((m) => m.v), [...all.map((m) => m.v)].sort((a, b) => a - b), `${k} 按值排`);
		assert.equal(new Set(all.map((m) => m.v)).size, all.length, `${k} 同值合并`);
		for (const m of all) {
			assert.ok(!marksCrossed(k, m.v, 100).some((x) => x.v === m.v), '正好在 from 上的不算（早就过了）');
			assert.deepEqual(marksCrossed(k, m.v - 0.1, m.v).map((x) => x.v), [m.v], '正好涨到门槛算过了');
			assert.deepEqual(marksCrossed(k, m.v - 0.2, m.v - 0.1), []);
		}
		assert.deepEqual(marksCrossed(k, 50, 40), [], '往下掉不算');
	}
	// 标签和能力条上的刻度是同一个写法（同值的并在一起、最多写两样）：拿不受个数限制的那一段逐个对
	let merged = 0;
	for (const k of SKILL_KEYS) {
		const all = marksCrossed(k, 0, 100);
		for (const m of all) {
			const onBar = skillMarks(k, m.v - 0.01).find((x) => x.v === m.v);
			assert.ok(onBar, `${k} ${m.v} 在能力条上也有`);
			assert.equal(m.label, onBar.label, `${k} ${m.v}`);
			if (m.label.includes('、')) merged++;
		}
	}
	assert.ok(merged > 0, '测试前提：数据里有同一个值上两样的门槛');
});

test('收据：现金一定有一行；声望、地方有变化才写；缺一份快照只有这三行', () => {
	assert.deepEqual(receiptLines(null, null, NONE), [{ group: 'base', label: '现金', value: '没变', tone: 'flat' }]);
	const lines = receiptLines(null, mark(), { cash: -1234.4, respect: 1.26, places: 2 });
	assert.deepEqual(lines.map((x) => [x.label, x.value, x.tone]), [['现金', '−$1,234', 'down'], ['声望', '+1.3', 'up'], ['新去的地方', '+2', 'up']]);
	assert.equal(find(receiptLines(mark(), null, { cash: 50, respect: -0.5, places: 0 }), '声望')!.value, '−0.5');
	assert.equal(find(receiptLines(null, null, { cash: 50, respect: 0.04, places: 0 }), '声望'), undefined, '四舍五入后是 0 不写');
	assert.equal(find(receiptLines(null, null, { cash: 50, respect: 0, places: 0 }), '现金')!.value, '+$50');
});

test('收据：能力逐项写涨了多少、到了多少；过了门槛的标成台阶并写是哪一个；掉了的照实写', () => {
	const k = SKILL_KEYS.find((x) => marksCrossed(x, 0, 100).length > 0)!;
	const m = marksCrossed(k, 0, 100)[0];
	const a = mark();
	a.skills = { ...a.skills, [k]: m.v - 1.25 };
	const other = SKILL_KEYS.find((x) => x !== k)!;
	a.skills[other] = 30;
	const b = mark({ skills: { ...a.skills, [k]: m.v + 0.5, [other]: 28.96 } });
	const lines = receiptLines(a, b, NONE);
	const up = find(lines, SKILL_META[k].name)!;
	assert.deepEqual([up.group, up.value, up.tone], ['skill', '+1.8', 'gold']);
	assert.equal(up.note, `到 ${m.v + 0.5}，过了 ${m.v} 的门槛：${m.label}`);
	const down = find(lines, SKILL_META[other].name)!;
	assert.deepEqual([down.value, down.tone, down.note], ['−1', 'down', '到 28.9'], '到多少往下取，不四舍五入');
	assert.equal(lines.filter((x) => x.group === 'skill').length, 2, '没变的不写');
	// 没到门槛：只是涨了
	const near = receiptLines(a, mark({ skills: { ...a.skills, [k]: m.v - 0.5 } }), NONE);
	assert.deepEqual([find(near, SKILL_META[k].name)!.tone, find(near, SKILL_META[k].name)!.note], ['up', `到 ${m.v - 0.5}`]);
	// 不到 0.05 的变化不写
	assert.equal(receiptLines(a, mark({ skills: { ...a.skills, [k]: a.skills[k] + 0.04 } }), NONE).length, 1);
	// ……除非正好跨过了门槛：那一行照出，数值写「不到 0.1」
	const tiny = find(receiptLines(mark({ skills: { ...a.skills, [k]: m.v - 0.02 } }), mark({ skills: { ...a.skills, [k]: m.v + 0.02 } }), NONE), SKILL_META[k].name)!;
	assert.deepEqual([tiny.value, tiny.tone, tiny.note], ['不到 0.1', 'gold', `到 ${m.v}，过了 ${m.v} 的门槛：${m.label}`]);
	// 差一点没到门槛：不把 19.96 写成「到 20」
	const short = find(receiptLines(mark({ skills: { ...a.skills, [k]: m.v - 2 } }), mark({ skills: { ...a.skills, [k]: m.v - 0.04 } }), NONE), SKILL_META[k].name)!;
	assert.deepEqual([short.value, short.tone, short.note], ['+2', 'up', `到 ${Math.round((m.v - 0.1) * 10) / 10}`]);
	// 正好到整数：不因为浮点误差少写 0.1
	assert.equal(find(receiptLines(mark({ skills: { ...a.skills, [k]: 0.1 + 0.2 } }), mark({ skills: { ...a.skills, [k]: 0.1 + 0.2 + 0.4 } }), NONE), SKILL_META[k].name)!.note!.split('，')[0], '到 0.7');
	// 千分位和小数点不跟浏览器语言走
	const orig = Number.prototype.toLocaleString;
	Number.prototype.toLocaleString = function (this: number, loc?: Intl.LocalesArgument, o?: Intl.NumberFormatOptions) { return orig.call(this, loc ?? 'de-DE', o); } as never;
	try {
		assert.equal(find(receiptLines(a, mark({ skills: { ...a.skills, [k]: a.skills[k] + 0.5 } }), { cash: 1234, respect: 1.5, places: 0 }), '声望')!.value, '+1.5');
		assert.equal(receiptLines(null, null, { cash: 1234, respect: 0, places: 0 })[0].value, '+$1,234');
	} finally { Number.prototype.toLocaleString = orig; }
	// 一次过了两个门槛：写最高的那个
	const two = marksCrossed(k, 0, 100);
	if (two.length > 1) assert.match(find(receiptLines(mark({ skills: { ...a.skills, [k]: 0 } }), mark({ skills: { ...a.skills, [k]: two[1].v } }), NONE), SKILL_META[k].name)!.note!, new RegExp(`过了 ${two[1].v} 的门槛`));
	assert.deepEqual(receiptLines(a, b, NONE).filter((x) => x.group === 'skill').map((x) => x.label), SKILL_KEYS.filter((x) => x === k || x === other).map((x) => SKILL_META[x].name), '按能力表的先后');
});

test('收据：宠物按种类和领回家那天认；好感涨跌、换了阶段、新来的各一种写法；名字只在对得上时用', () => {
	const pet = (bond: number, since = 1) => ({ kind: KIND.id, since, bond });
	const mine = { kind: KIND.id, since: 1, name: '<豆豆>' };
	const up = receiptLines(mark({ pet: pet(20.4) }), mark({ pet: pet(26.6) }), NONE, mine).find((x) => x.group === 'pet')!;
	assert.deepEqual([up.label, up.value, up.tone, up.note], ['<豆豆>的好感', '+7', 'up', `到 27 · ${PET_STAGES[0].name}`]);
	const stage = receiptLines(mark({ pet: pet(PET_STAGES[1].min - 2) }), mark({ pet: pet(PET_STAGES[1].min + 1) }), NONE, mine).find((x) => x.group === 'pet')!;
	assert.deepEqual([stage.value, stage.tone, stage.note], ['+3', 'gold', `从「${PET_STAGES[0].name}」到「${PET_STAGES[1].name}」`]);
	const down = receiptLines(mark({ pet: pet(PET_STAGES[1].min + 1) }), mark({ pet: pet(PET_STAGES[1].min - 2) }), NONE, mine).find((x) => x.group === 'pet')!;
	assert.deepEqual([down.value, down.tone, down.note], ['−3', 'down', `从「${PET_STAGES[1].name}」到「${PET_STAGES[0].name}」`]);
	assert.equal(receiptLines(mark({ pet: pet(20.4) }), mark({ pet: pet(20.45) }), NONE, mine).find((x) => x.group === 'pet'), undefined, '取整后没变不写');
	// ……除非换了阶段：59.5 → 60 取整后一样，但已经是下一档了
	const edge = receiptLines(mark({ pet: pet(PET_STAGES[2].min - 0.5) }), mark({ pet: pet(PET_STAGES[2].min) }), NONE, mine).find((x) => x.group === 'pet')!;
	assert.deepEqual([edge.value, edge.tone, edge.note], ['不到 1', 'gold', `从「${PET_STAGES[1].name}」到「${PET_STAGES[2].name}」`]);
	const edgeDown = receiptLines(mark({ pet: pet(PET_STAGES[2].min) }), mark({ pet: pet(PET_STAGES[2].min - 0.5) }), NONE, mine).find((x) => x.group === 'pet')!;
	assert.deepEqual([edgeDown.value, edgeDown.tone], ['不到 1', 'down']);
	// 新来的：以前没有，或者换了一只（领回家那天不同）
	for (const before of [null, pet(90, 0)]) assert.deepEqual(receiptLines(mark({ pet: before }), mark({ pet: pet(10) }), NONE, mine).filter((x) => x.group === 'pet').map((x) => [x.label, x.value, x.tone]), [['新伙伴', '<豆豆>', 'gold']]);
	// 现在养的不是快照里那只（或者已经不养了）：写种类名，不借别的宠物的名字
	for (const now of [null, undefined, { ...mine, since: 9 }, { ...mine, kind: 'other' }]) assert.equal(receiptLines(mark({ pet: pet(20) }), mark({ pet: pet(25) }), NONE, now).find((x) => x.group === 'pet')!.label, `${KIND.name}的好感`);
	// 昨天结束时已经没有宠物：不写
	assert.equal(receiptLines(mark({ pet: pet(20) }), mark({ pet: null }), NONE, mine).find((x) => x.group === 'pet'), undefined);
});

test('收据：升级、升职、新工作、毕业、拿证各一行；降级、丢工作、没变的不写', () => {
	let need = 1;
	while (level(need).lv < 2) need++;
	const lv = receiptLines(mark({ respect: need - 1 }), mark({ respect: need }), NONE).find((x) => x.label === '升级')!;
	assert.deepEqual([lv.group, lv.value, lv.tone, lv.note], ['step', 'Lv2', 'gold', `从「${level(need - 1).title}」到「${level(need).title}」`]);
	assert.equal(find(receiptLines(mark({ respect: need }), mark({ respect: need - 1 }), NONE), '升级'), undefined, '掉级不写');
	assert.equal(find(receiptLines(mark({ respect: need }), mark({ respect: need + 0.1 }), NONE), '升级'), undefined);
	const c = CAREERS.find((x) => x.levels.length > 1)!;
	const promo = receiptLines(mark({ job: { career: c.id, level: 0 } }), mark({ job: { career: c.id, level: 1 } }), NONE);
	assert.deepEqual(promo.filter((x) => x.group === 'step').map((x) => [x.label, x.value, x.note, x.tone]), [['升职', c.levels[1].title, c.name, 'gold']]);
	assert.equal(receiptLines(mark({ job: { career: c.id, level: 1 } }), mark({ job: { career: c.id, level: 1 } }), NONE).filter((x) => x.group === 'step').length, 0, '职位没变不写');
	assert.equal(receiptLines(mark({ job: { career: c.id, level: 1 } }), mark({ job: { career: c.id, level: 0 } }), NONE).filter((x) => x.group === 'step').length, 0, '降职不写成升职');
	const other = CAREERS.find((x) => x.id !== c.id)!;
	for (const before of [null, { career: other.id, level: 2 }]) assert.deepEqual(receiptLines(mark({ job: before }), mark({ job: { career: c.id, level: 0 } }), NONE).filter((x) => x.group === 'step').map((x) => [x.label, x.value, x.note]), [['新工作', c.levels[0].title, c.name]]);
	assert.equal(receiptLines(mark({ job: { career: c.id, level: 1 } }), mark({ job: null }), NONE).filter((x) => x.group === 'step').length, 0, '没了工作不写');
	const got = receiptLines(mark({ certs: [CERTS[0].id] }), mark({ certs: [CERTS[0].id, CERTS[1].id, PROGRAMS[0].award] }), NONE).filter((x) => x.group === 'step');
	assert.deepEqual(got.map((x) => [x.label, x.value, x.tone]), [['拿证', CERTS[1].name, 'gold'], ['毕业', PROGRAMS[0].name, 'gold']]);
	// 别的分支才有的证书（这个版本叫不出名字）：不写这一行，免得右边一栏是空的
	assert.deepEqual(receiptLines(mark(), mark({ certs: ['future-cert'] }), NONE).filter((x) => x.group === 'step'), []);
	// 顺序：现金声望地方 → 能力 → 陪伴 → 台阶
	const all = receiptLines(mark({ respect: need - 1, pet: null }), mark({ respect: need, pet: { kind: KIND.id, since: 0, bond: 5 }, skills: { ...mark().skills, [SKILL_KEYS[0]]: mark().skills[SKILL_KEYS[0]] + 1 }, certs: [CERTS[0].id] }), { cash: 1, respect: 1, places: 1 });
	assert.deepEqual([...new Set(all.map((x) => x.group))], ['base', 'skill', 'pet', 'step']);
});

test('收据正文：分组有小标题；合计只数长进；没有明细时说明从今天起记；文字都转义', () => {
	const lines: ReceiptLine[] = [
		{ group: 'base', label: '现金', value: '+$5', tone: 'up' },
		{ group: 'base', label: '声望', value: '+1', tone: 'up' },
		{ group: 'base', label: '新去的地方', value: '+2', tone: 'up' },
		{ group: 'skill', label: '体能', value: '+1.2', note: '到 <31>', tone: 'gold' },
		{ group: 'skill', label: '力量', value: '−1', tone: 'down' },
		{ group: 'pet', label: '<b>豆豆</b>的好感', value: '+3', tone: 'up' },
		{ group: 'step', label: '拿证', value: '"急救"', tone: 'gold' },
	];
	assert.equal(receiptGains(lines), 4, '声望、体能、宠物、拿证；现金、地方、掉了的不算');
	assert.equal(receiptGains([{ group: 'base', label: '声望', value: '−1', tone: 'down' }]), 0);
	const html = receiptBody(lines, true, esc);
	assert.equal(html.match(/<ul class="rc-list">/g)!.length, 4);
	assert.equal(html.match(/<\/ul>/g)!.length, 4, '每一组都收了尾');
	assert.deepEqual([...html.matchAll(/<h4 class="rc-group">([^<]+)<\/h4>/g)].map((m) => m[1]), ['能力', '陪伴', '台阶'], '现金那一组没有小标题');
	assert.equal(html.match(/<li class="rc-row /g)!.length, lines.length);
	assert.match(html, /<li class="rc-row gold"><span class="rc-k">体能<small>到 &#60;31&#62;<\/small><\/span><span class="rc-v">\+1\.2<\/span><\/li>/);
	assert.match(html, /<li class="rc-row down"><span class="rc-k">力量<\/span><span class="rc-v">−1<\/span><\/li>/, '没有小字就不出 small');
	assert.ok(!html.includes('<b>豆豆') && !html.includes('"急救"'), '名字和证书名都转义');
	assert.match(html, /<p class="rc-total on">合计 4 项有长进<\/p>$/);
	assert.match(receiptBody(lines.slice(0, 1), true, esc), /<p class="rc-total">这段日子没有记到长进。<\/p>$/);
	assert.match(receiptBody(lines.slice(0, 2), false, esc), /<p class="rc-total">能力、宠物和台阶的明细从今天开始记，下一张成长单上就有。<\/p>$/, '没有快照：不写合计');
	assert.equal(receiptBody([], true, esc), '<p class="rc-total">这段日子没有记到长进。</p>');
	assert.match(receiptBody(lines, true, esc, '只从<更新>后记起'), /<p class="rc-total on">合计 4 项有长进<\/p><p class="muted">只从&#60;更新&#62;后记起<\/p>$/, '补的那一句放在合计后面，转义');
});

test('真的玩一天：跨日后收据上的能力差，等于两份快照的差，也等于存档里实际涨的', () => {
	let s = make();
	const start = structuredClone(s);
	for (let i = 0; i < 60 && s.dayMark.day === start.dayMark.day; i++) {
		const xs = activitiesAt(s, WA).filter((x) => !x.blocked);
		const pick = xs.find((x) => Object.keys(x.act.fx.skills ?? {}).length) ?? xs[0];
		const r = pick ? applyAction(s, WA, { t: 'activity', id: pick.act.id }) : applyAction(s, WA, { t: 'wait', minutes: 120 } as never);
		if (r.state.pending) { const c = applyAction(r.state, WA, { t: 'choice', index: 0 } as never); s = c.ok ? c.state : r.state; } else s = r.state;
		if (!r.ok && !pick) break;
	}
	assert.ok(s.dayMark.day > start.dayMark.day, '测试前提：玩到了第二天');
	assert.deepEqual(s.growPrev, start.growMark);
	const lines = receiptLines(s.growPrev, s.growMark, s.yday!, s.pet);
	for (const k of SKILL_KEYS) {
		const d = Math.round((s.growMark.skills[k] - start.skills[k]) * 10) / 10;
		const line = find(lines, SKILL_META[k].name);
		if (d) assert.equal(line?.value, `${d > 0 ? '+' : '−'}${Math.abs(d)}`, k);
		else assert.equal(line, undefined, k);
	}
	assert.deepEqual(sanitizeState(s), s, '玩出来的存档是规范形式');
});
