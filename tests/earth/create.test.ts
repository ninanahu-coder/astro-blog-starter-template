// 入境卡交互规则（v126）：性格换选、出身简介、本机草稿
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validTraits } from '../../src/game/core/attributes.ts';
import { AVATARS, ORIGINS } from '../../src/game/core/character.ts';
import { originBrief, parseDraft, toggleTrait, traitSwapNote } from '../../src/game/ui/create.ts';
import { MAX_TRAITS, TRAITS } from '../../src/game/data/traits.ts';

test('性格：勾、取消、勾满后换掉最早的', () => {
	assert.deepEqual(toggleTrait([], 'athletic'), ['athletic']);
	assert.deepEqual(toggleTrait(['athletic'], 'frugal'), ['athletic', 'frugal']);
	assert.deepEqual(toggleTrait(['athletic', 'frugal'], 'athletic'), ['frugal'], '已勾的再点是取消');
	assert.deepEqual(toggleTrait(['athletic', 'frugal'], 'tough'), ['frugal', 'tough'], '勾满了换掉最早勾的');
	assert.deepEqual(toggleTrait(['athletic'], 'nope'), ['athletic'], '不认识的不动');
});

test('性格：相反的直接换掉相反那一项，不管先后', () => {
	// 前提：数据里确实有这两对互斥
	assert.ok(TRAITS.find((t) => t.id === 'charming')!.conflicts!.includes('loner'));
	assert.ok(TRAITS.find((t) => t.id === 'daredevil')!.conflicts!.includes('lawful'));
	assert.deepEqual(toggleTrait(['charming'], 'loner'), ['loner'], '没勾满时也是替换，不是并存');
	assert.deepEqual(toggleTrait(['frugal', 'charming'], 'loner'), ['frugal', 'loner'], '换掉的是相反那一项，不是最早那一项');
	assert.equal(traitSwapNote(['frugal', 'charming'], 'loner'), '会换掉「自来熟」');
	assert.equal(traitSwapNote(['frugal', 'charming'], 'tough'), '会换掉「精打细算」');
	assert.equal(traitSwapNote(['frugal'], 'tough'), '', '直接加上时不写');
	assert.equal(traitSwapNote(['frugal'], 'frugal'), '', '取消时不写');
});

test('性格：任意点击顺序都得到合法组合，且一个都不会被永久灰掉', () => {
	const ids = TRAITS.map((t) => t.id);
	let picked: string[] = [];
	for (let i = 0; i < 400; i++) {
		const id = ids[(i * 7 + (i >> 2)) % ids.length];
		picked = toggleTrait(picked, id);
		assert.ok(validTraits(picked, MAX_TRAITS), `第 ${i} 次后 ${picked} 合法`);
	}
	// 勾满两项时，点任何一项都会让它被勾上（取消的除外）
	for (const id of ids) {
		const next = toggleTrait(['athletic', 'neat'], id);
		if (id === 'athletic' || id === 'neat') continue;
		assert.ok(next.includes(id), `${id} 点了就能勾上`);
		assert.equal(next.length, MAX_TRAITS);
	}
});

test('出身简介：定位、对口职业名、推荐性格名', () => {
	for (const o of ORIGINS) {
		const b = originBrief(o);
		assert.equal(b.role, o.role);
		assert.ok(b.jobs.length > 0, `${o.id} 有对口职业名`);
		assert.equal(b.jobs.split(' · ').length, o.careers.length, `${o.id} 每个职业 id 都找到了名字`);
		assert.deepEqual(b.suggestIds, o.suggestTraits);
		assert.equal(b.suggest.split(' + ').length, MAX_TRAITS);
	}
	const student = originBrief(ORIGINS.find((o) => o.id === 'student')!);
	assert.equal(student.suggest, '自来熟 + 爱干净');
});

test('草稿：逐字段校验，坏数据回到默认', () => {
	assert.equal(parseDraft(null), null);
	assert.equal(parseDraft('{bad'), null);
	assert.equal(parseDraft('"x"'), null);
	assert.deepEqual(parseDraft(JSON.stringify({ name: '小王', avatar: AVATARS[2], origin: 'surfer', traits: ['waterborn', 'tough'] })), { name: '小王', avatar: AVATARS[2], origin: 'surfer', traits: ['waterborn', 'tough'] });
	const bad = parseDraft(JSON.stringify({ name: 5, avatar: '<b>', origin: 'king', traits: ['charming', 'loner'] }))!;
	assert.deepEqual(bad, { name: '', avatar: AVATARS[0], origin: ORIGINS[0].id, traits: [] }, '非法组合整组丢掉');
	assert.equal(parseDraft(JSON.stringify({ name: 'x'.repeat(100) }))!.name.length, 40);
});
