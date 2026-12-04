// 成长看得见（v116，方向 B 一期）：能力门槛刻度、宠物阶段、节点结算卡、变化小签、日期戳。都是只读派生，不改规则
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCharacter } from '../../src/game/core/character.ts';
import { level } from '../../src/game/core/attributes.ts';
import { careerPay } from '../../src/game/core/engine.ts';
import { ACTIVITIES } from '../../src/game/data/activities.ts';
import { RACES } from '../../src/game/data/sports.ts';
import { SKILL_KEYS } from '../../src/game/core/types.ts';
import { CAREERS } from '../../src/game/data/careers.ts';
import { WA } from '../../src/game/data/wa.ts';
import { dailyStrip, growthDelta, nextSkillMark, PET_STAGES, petStage, petStageBar, progressRow, SKILL_MARKS_MAX, skillBar, skillMarks, stampsBetween, stampSheet } from '../../src/game/ui/growth.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const make = (over: Partial<PlayerState> = {}): PlayerState => ({ ...createCharacter({ id: 'grow-player', name: '测', avatar: '🧑', origin: 'student', region: 'wa', spawn: WA.spawn, seed: 7 }), ...over });
const pet = (bond: number) => ({ kind: 'dog', name: '豆豆', from: 'shelter' as const, since: 0, bond, fedDay: 0, playDay: -1, walkDay: -1, vetDay: 0, board: null });

test('能力刻度：从职位、活动、比赛的门槛反算，按值排、同值合并、每条最多 4 个，优先留接下来要过的', () => {
	// 游泳：救生员要 40（data/careers.ts），浮潜 15、冲浪 20（data/activities.ts）
	const swim = skillMarks('swimming', 0);
	assert.ok(swim.length > 0 && swim.length <= SKILL_MARKS_MAX);
	assert.deepEqual([...swim].sort((a, b) => a.v - b.v), swim, '按门槛从低到高');
	assert.equal(new Set(swim.map((m) => m.v)).size, swim.length, '同一个值只画一个刻度');
	assert.ok(swim.every((m) => !m.passed));
	const all = new Set<number>();
	for (const c of CAREERS) for (const lv of c.levels) if (lv.req?.skills?.swimming) all.add(lv.req.skills.swimming);
	assert.ok([...all].some((v) => skillMarks('swimming', 0).concat(skillMarks('swimming', 99)).some((m) => m.v === v)), '职位门槛进了刻度');
	// 过了的标 passed；下一个是最小的没过的
	const mid = skillMarks('swimming', 20);
	assert.ok(mid.some((m) => m.passed) && mid.some((m) => !m.passed));
	const next = nextSkillMark('swimming', 20)!;
	assert.ok(next.v > 20);
	assert.ok(mid.filter((m) => !m.passed).every((m) => m.v >= next.v));
	assert.equal(nextSkillMark('swimming', 100), undefined, '都过了就没有下一个');
	// 刚好到门槛算过了
	assert.equal(skillMarks('swimming', next.v).find((m) => m.v === next.v)!.passed, true);
	assert.equal(skillMarks('swimming', next.v - 0.1).find((m) => m.v === next.v)!.passed, false);
	// 窗口滑动：和 skillMarks 分开，另从数据表算出全部门槛，逐个取值核对
	const table = (k: (typeof SKILL_KEYS)[number]) => {
		const vs = new Set<number>();
		for (const c of CAREERS) for (const lv of c.levels) if (lv.req?.skills?.[k]) vs.add(lv.req.skills[k]!);
		for (const act of ACTIVITIES) if (act.requires?.skill?.[k]) vs.add(act.requires.skill[k]!);
		for (const r of RACES) if (r.requires?.[k]) vs.add(r.requires[k]!);
		return [...vs].sort((x, y) => x - y);
	};
	let slid = 0;
	for (const k of SKILL_KEYS) {
		const full = table(k);
		for (let cur = 0; cur <= 100; cur += 0.5) {
			const got = skillMarks(k, cur).map((m) => m.v);
			const ahead = full.filter((v) => v > cur);
			let want = full;
			if (full.length > SKILL_MARKS_MAX) {
				if (!ahead.length) want = full.slice(-SKILL_MARKS_MAX);
				else {
					const from = Math.max(0, Math.min(full.indexOf(ahead[0]) - 1, full.length - SKILL_MARKS_MAX));
					want = full.slice(from, from + SKILL_MARKS_MAX);
				}
			}
			assert.deepEqual(got, want, `${k} ${cur}`);
			if (ahead.length) assert.equal(nextSkillMark(k, cur)!.v, ahead[0], `${k} ${cur}：最近的没过的门槛一定在`);
			if (full.length > SKILL_MARKS_MAX && got[0] !== full[0]) slid++;
		}
	}
	assert.ok(slid > 0, '至少有一项能力的门槛多于 4 个、窗口真的滑动过（不然上面等于没测截取）');
	for (const k of SKILL_KEYS) for (const cur of [0, 30, 60, 100]) {
		const ms = skillMarks(k, cur);
		assert.ok(ms.length <= SKILL_MARKS_MAX, `${k} ${cur}`);
		for (const m of ms) assert.ok(m.v > 0 && m.v <= 100 && m.label.length > 0);
		// 有没过的门槛时，留下的刻度里一定有离得最近的那个
		const ahead = ms.filter((m) => !m.passed);
		if (ahead.length) assert.equal(nextSkillMark(k, cur)!.v, Math.min(...ahead.map((m) => m.v)));
	}
});

test('能力条：进度、刻度位置、「下一个：还差 N」，读屏能念到下一个门槛；名字转义', () => {
	const next = nextSkillMark('swimming', 12.3)!;
	const html = skillBar('swimming', 12.3, esc);
	assert.match(html, /role="progressbar"[^>]*aria-valuenow="12"/);
	assert.match(html, /<i style="width:12\.3%"><\/i>/);
	assert.ok(html.includes(`<i class="tick next" style="left:${next.v}%"`), '下一个刻度高亮');
	assert.ok(html.includes(`下一个：${next.v} · `) && html.includes(`还差 ${Math.round((next.v - 12.3) * 10) / 10}`));
	assert.match(html, /aria-label="游泳 12\/100，下一个门槛 \d+：/);
	assert.match(skillBar('swimming', 100, esc), /门槛都过了/);
	assert.ok(skillBar('swimming', 100, esc).includes('class="tick done"'));
	assert.ok(!skillBar('swimming', 100, esc).includes('tick next'));
	assert.match(skillBar('swimming', 250, esc), /width:100%/, '超出范围钳住');
});

test('宠物阶段：四段，边界值归到上一段的起点；条上当前格按段内进度填，满档不写「还差」', () => {
	assert.deepEqual(PET_STAGES.map((s) => s.min), [0, 30, 60, 85]);
	assert.equal(petStage(0).index, 0);
	assert.equal(petStage(29.9).index, 0);
	assert.equal(petStage(30).index, 1);
	assert.equal(petStage(59).index, 1);
	assert.equal(petStage(60).index, 2);
	assert.equal(petStage(85).index, 3);
	assert.equal(petStage(100).next, null);
	assert.equal(petStage(45).pct, 50);
	assert.equal(petStage(30).pct, 0);
	const bar = petStageBar(45, esc);
	assert.equal((bar.match(/seg-cell/g) ?? []).length, 4);
	assert.match(bar, /seg-cell full/);
	assert.match(bar, /seg-cell cur" style="--fill:50%"/);
	assert.match(bar, /role="progressbar"[^>]*aria-valuenow="45"/);
	assert.match(bar, /熟悉了 · 离「很亲你」还差 15/);
	assert.match(petStageBar(92, esc), /形影不离 · 已经是最亲的一档/);
	assert.match(petStageBar(59.2, esc), /还差 1/, '不足 1 也写 1，不写 0');
});

test('进度条小片段：数值钳在 0 到上限之间，max 为 0 不除零', () => {
	assert.match(progressRow('上班 3/8', 3, 8, esc), /aria-valuemax="8" aria-valuenow="3"><i style="width:38%"/);
	assert.match(progressRow('x', 99, 8, esc), /aria-valuenow="8"><i style="width:100%"/);
	assert.match(progressRow('x', -3, 8, esc), /aria-valuenow="0"><i style="width:0%"/);
	assert.match(progressRow('x', 1, 0, esc), /aria-valuemax="1"/);
	assert.ok(progressRow('<b>', 1, 2, esc).includes('&#60;b&#62;'));
});

test('节点结算卡：只有跨过台阶才出——升级、升职、毕业、拿证、宠物更亲；平常的涨跌不出', () => {
	const a = make({ respect: 9 });
	assert.deepEqual(stampsBetween(a, a), []);
	assert.deepEqual(stampsBetween(a, { ...a, respect: 9.5, cash: a.cash + 500 }), [], '没跨级不出');
	// 升级
	const up = stampsBetween(a, { ...a, respect: 10 });
	assert.equal(up.length, 1);
	assert.equal(up[0].kind, 'level');
	assert.equal(up[0].title, `Lv2 ${level(10).title}`);
	assert.match(up[0].next, /下一级还差 15 声望/);
	assert.equal(stampsBetween(make({ respect: 700 }), make({ respect: 720 }))[0].next, '', '满级没有下一级');
	// 升职：同一家、级别涨了
	const job = { career: 'barista', loc: 'perth', level: 0, shifts: 8, good: 5, lastDay: 3 };
	const cafe = CAREERS.find((c) => c.id === 'barista')!;
	const promo = stampsBetween(make({ job }), make({ job: { ...job, level: 1, shifts: 0, good: 0 } }));
	assert.equal(promo.length, 1);
	assert.equal(promo[0].kind, 'promo');
	assert.ok(promo[0].title.includes(cafe.levels[1].title));
	assert.ok(promo[0].got.includes(`$${cafe.levels[0].pay} → $${cafe.levels[1].pay}`));
	assert.ok(promo[0].next.includes(cafe.levels[2].title));
	// 有加薪的证书：卡上的工资和页面「工作」那一行同一个数（careerPay），不是数据表里的底薪
	const bar = CAREERS.find((c) => c.id === 'bartender')!;
	const bj = { ...job, career: 'bartender' };
	const withCert = make({ certs: ['rsa'], job: { ...bj, level: 1 } });
	const pc = stampsBetween(make({ certs: ['rsa'], job: bj }), withCert)[0];
	assert.ok(careerPay(withCert, 'bartender', 1) > bar.levels[1].pay, '前提：RSA 给酒吧加薪');
	assert.ok(pc.got.includes(`→ $${careerPay(withCert, 'bartender', 1)}。`), pc.got);
	assert.ok(!pc.got.includes(`→ $${bar.levels[1].pay}。`));
	assert.ok(pc.next.includes(`每班 $${careerPay(withCert, 'bartender', 2)}`), pc.next);
	assert.deepEqual(stampsBetween(make({ job }), make({ job: { ...job, career: 'bartender', level: 1 } })), [], '换了一家不算升职');
	assert.deepEqual(stampsBetween(make({ job: null }), make({ job })), [], '入职不出卡');
	assert.deepEqual(stampsBetween(make({ job: { ...job, level: 1 } }), make({ job })), [], '级别往下掉不出卡');
	assert.deepEqual(stampsBetween(make({ respect: 12 }), make({ respect: 8 })), [], '声望掉级不出卡');
	const top = cafe.levels.length - 1;
	assert.match(stampsBetween(make({ job: { ...job, level: top - 1 } }), make({ job: { ...job, level: top } }))[0].next, /最高职位/);
	// 学历和证书
	const grad = stampsBetween(make({ certs: [] }), make({ certs: ['english'] }));
	assert.equal(grad[0].kind, 'grad');
	assert.equal(grad[0].stamp, '毕业');
	const cert = stampsBetween(make({ certs: ['english'] }), make({ certs: ['english', 'rsa'] }));
	assert.equal(cert.length, 1);
	assert.equal(cert[0].kind, 'cert');
	// 宠物：跨档才出，同一只才比
	assert.deepEqual(stampsBetween(make({ pet: pet(40) }), make({ pet: pet(55) })), []);
	const closer = stampsBetween(make({ pet: pet(58) }), make({ pet: pet(61) }));
	assert.equal(closer[0].kind, 'pet');
	assert.match(closer[0].got, /从「熟悉了」变成「很亲你」/);
	assert.deepEqual(stampsBetween(make({ pet: pet(61) }), make({ pet: pet(40) })), [], '变淡了不出卡');
	assert.deepEqual(stampsBetween(make({ pet: pet(10) }), make({ pet: { ...pet(90), name: '另一只' } })), [], '换了一只不比');
	// 一次跨了两样：都出，升级排前面
	const both = stampsBetween(make({ respect: 9, certs: [] }), make({ respect: 12, certs: ['english'] }));
	assert.deepEqual(both.map((c) => c.kind), ['level', 'grad']);
});

test('结算卡弹窗：有标题、章、收下；排着队时多一个「全部收下」；内容转义', () => {
	const card = { kind: 'level' as const, stamp: '升级', title: 'Lv2 <x>', got: '得到 & 这个', next: '还差 3' };
	const one = stampSheet(card, 0, true, esc);
	assert.match(one, /role="dialog" aria-modal="true" aria-labelledby="stamp-title"/);
	assert.match(one, /<span class="ev-stamp fresh">升级<\/span>/);
	assert.ok(one.includes('Lv2 &#60;x&#62;') && one.includes('得到 &#38; 这个'));
	assert.match(one, /data-stamp-ok="one">收下/);
	assert.ok(!one.includes('data-stamp-ok="all"'));
	const more = stampSheet(card, 2, false, esc);
	assert.match(more, /data-stamp-ok="all"[^>]*>全部收下（还有 2 张）/);
	assert.ok(!more.includes('ev-stamp fresh'), '看过的不再重放盖章动画');
	assert.ok(!stampSheet({ ...card, next: '' }, 0, true, esc).includes('class="muted"'));
});

test('变化小签补的两项：宠物好感、人际关系；没变不写，最多 4 条', () => {
	const name = (id: string) => ({ a: '阿明', b: '小周' })[id] ?? id;
	const rel = (score: number) => ({ score, last: {}, seen: [], known: [] });
	const a = make({ pet: pet(40), relations: { a: rel(10) } });
	assert.deepEqual(growthDelta(a, a, name), []);
	const b = make({ pet: pet(44), relations: { a: rel(7), b: rel(5) } });
	assert.deepEqual(growthDelta(a, b, name), [{ text: '豆豆好感 +4', up: true }, { text: '小周 +5', up: true }, { text: '阿明 −3', up: false }], '宠物在前；关系里涨的排前面');
	// 跨天时一排老朋友各 −1，不能把今天聊的那位挤掉
	const ids = ['n1', 'n2', 'n3', 'n4', 'n5'];
	const old = Object.fromEntries(ids.map((id) => [id, rel(40)]));
	const faded = Object.fromEntries(ids.map((id) => [id, rel(39)]));
	const late = growthDelta(make({ relations: { ...old, b: rel(10) } }), make({ relations: { ...faded, b: rel(13) } }), name);
	assert.equal(late[0].text, '小周 +3');
	assert.equal(late.length, 4);
	const big = growthDelta(make({ relations: { a: rel(10), b: rel(10) } }), make({ relations: { a: rel(11), b: rel(16) } }), name);
	assert.deepEqual(big.map((x) => x.text), ['小周 +6', '阿明 +1'], '同是涨的，变化大的在前');
	const many = make({ relations: Object.fromEntries(Array.from({ length: 9 }, (_, i) => ['n' + i, rel(3)])) });
	assert.equal(growthDelta(make(), many, name).length, 4);
});

test('每日奖励的日期戳：今天那格单独标出，过了的盖上，写明今天领了什么、明天能领多少', () => {
	const html = dailyStrip(3, 7, '每日奖励 $50（连续 3 天）', { cash: 60, full: false }, esc);
	assert.equal((html.match(/class="dstamp[ "]/g) ?? []).length, 7);
	assert.equal((html.match(/dstamp on/g) ?? []).length, 3);
	assert.equal((html.match(/dstamp on today/g) ?? []).length, 1);
	assert.match(html, /aria-label="连续登录这一轮 7 天里到了第 3 天"/);
	assert.match(html, /<b>每日奖励 \$50（连续 3 天）<\/b> · 明天接着来能领 \$60。/);
	assert.match(html, /data-daily-ok="1">知道了/);
	assert.match(dailyStrip(6, 7, 'x', { cash: 240, full: true }, esc), /满一轮的大礼/);
	// 第 8 天是新一轮的第 1 天；第 14 天是第 7 格
	assert.equal((dailyStrip(8, 7, 'x', { cash: 40, full: false }, esc).match(/dstamp on/g) ?? []).length, 1);
	assert.equal((dailyStrip(14, 7, 'x', { cash: 30, full: false }, esc).match(/dstamp on/g) ?? []).length, 7);
	assert.equal((dailyStrip(0, 7, 'x', { cash: 40, full: false }, esc).match(/dstamp on/g) ?? []).length, 1, '0 天按第 1 格');
});
