// 成长页重排和地图路标（v121，方向 B 三期）：证件夹、收藏总览、钉住的目标在哪做。只读派生，不改规则
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCharacter } from '../../src/game/core/character.ts';
import { getLocation, matches } from '../../src/game/core/engine.ts';
import { ACTIVITIES } from '../../src/game/data/activities.ts';
import { CAREERS } from '../../src/game/data/careers.ts';
import { CERTS } from '../../src/game/data/certs.ts';
import { PROGRAMS } from '../../src/game/data/education.ts';
import { STORY } from '../../src/game/data/story.ts';
import { WORLD } from '../../src/game/data/wa.ts';
import { pinClass, pinHtml, pinLabel, type Pin } from '../../src/game/ui/basemap.ts';
import { goalById, goalCandidates, goalPlace, goalsCard, trackStrip } from '../../src/game/ui/goals.ts';
import { flagStrip, GROW_TABS, isGrowTab, shelfCard, shelfTotal, walletCard, walletEntries } from '../../src/game/ui/wallet.ts';
import type { PlayerState } from '../../src/game/core/types.ts';

const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const make = (over: Partial<PlayerState> = {}): PlayerState => ({ ...createCharacter({ id: 'wallet-player', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: 'perth', seed: 7 }), loc: 'perth', ...over });

test('证件夹：数据表里每张学历和证书各一张，拿到的排前面；「用在哪」和职位门槛是同一份数据', () => {
	const s = make({ certs: ['rsa', 'cert4-it'] });
	const all = walletEntries(s, WORLD);
	const ids = all.map((e) => e.id);
	assert.equal(new Set(ids).size, ids.length, '不重复');
	for (const c of CERTS) assert.ok(ids.includes(c.id), `缺证书 ${c.id}`);
	for (const p of PROGRAMS) assert.ok(ids.includes(p.award), `缺学历 ${p.award}`);
	assert.equal(ids.length, new Set([...CERTS.map((c) => c.id), ...PROGRAMS.map((p) => p.award)]).size, '每张学历、证书正好一张');
	// 拿到的在前，而且就是 certs 里那两张
	assert.deepEqual(all.filter((e) => e.held).map((e) => e.id).sort(), ['cert4-it', 'rsa']);
	assert.ok(all.slice(0, 2).every((e) => e.held) && all.slice(2).every((e) => !e.held));
	for (const e of all) {
		// 要它的职位：逐个和 careers.ts 对
		const jobs = CAREERS.flatMap((c) => c.levels.filter((lv) => lv.req?.certs?.includes(e.id)).map((lv) => `${c.name}·${lv.title}`));
		const courses = PROGRAMS.filter((q) => q.needs?.includes(e.id)).map((q) => `报读${q.name}`);
		const cert = CERTS.find((c) => c.id === e.id && e.kind === 'cert');
		const career = cert && CAREERS.find((c) => c.id === cert.career);
		const bonus = cert && career && cert.payBonus > 0 ? [`${career.name}每班工资 +${Math.round(cert.payBonus * 100)}%`] : [];
		const points = e.id === 'master' && !jobs.length && !courses.length && s.visa.kind !== 'none' ? ['移民打分的学历分'] : []; // 第二十六轮 U2：硕士只用在移民打分
		assert.deepEqual(e.opens, [...jobs, ...courses, ...bonus, ...points], `${e.id}：不多不少`);
		assert.equal(e.held ? e.how : e.how.length > 0, e.held ? '' : true, `${e.id}：拿到的不写怎么拿，没拿到的要写`);
	}
	const it = all.find((e) => e.id === 'cert4-it')!;
	assert.equal(it.kind, 'degree');
	assert.ok(it.opens.some((x) => x.endsWith('服务台专员')));
	const rsa = all.find((e) => e.id === 'rsa')!;
	const def = CERTS.find((c) => c.id === 'rsa')!;
	assert.equal(rsa.kind, 'cert');
	assert.ok(rsa.opens.includes(`${CAREERS.find((c) => c.id === def.career)!.name}每班工资 +${Math.round(def.payBonus * 100)}%`));
	// 前置关系两头都写：三级证书那张写「要先有急救证」，急救证那张写「报读三级证书」
	const needy = PROGRAMS.find((p) => p.needs?.some((id) => CERTS.some((c) => c.id === id)))!;
	assert.ok(needy, '前提：数据里有要先持证才能报的课');
	const pre = needy.needs!.find((id) => CERTS.some((c) => c.id === id))!;
	assert.ok(all.find((e) => e.id === pre)!.opens.includes(`报读${needy.name}`));
	assert.ok(all.find((e) => e.id === needy.award)!.how.includes('要先有'));
});

test('证件夹「怎么拿」：价钱和次数来自数据表；地点是真的能考的地方；在读的写进度；要先有前置的写出来', () => {
	const s = make({ certs: [], study: { 'cert4-it': { n: 4, day: 2 } } });
	const by = Object.fromEntries(walletEntries(s, WORLD).map((e) => [e.id, e]));
	const wc = CERTS.find((c) => c.id === 'white-card')!;
	assert.ok(by['white-card'].how.startsWith(`$${wc.price}，${Math.round((wc.minutes / 60) * 10) / 10} 小时`), by['white-card'].how);
	const places = WORLD.locations.filter((l) => matches(wc.where, l)).map((l) => l.name);
	assert.ok(places.length > 0);
	const named = /在(.+?)(?:等地)?考$/.exec(by['white-card'].how)![1].split('、');
	for (const n of named) assert.ok(places.includes(n), `${n} 考不了 White Card`);
	assert.ok(named.length <= 3);
	assert.equal(by['white-card'].how.includes('等地'), places.length > 3);
	const p = PROGRAMS.find((x) => x.id === 'cert4-it')!;
	assert.ok(by['cert4-it'].how.startsWith(`在读，已上 4/${p.sessions} 次课`), by['cert4-it'].how);
	// 没开始读的：次数和学费；有前置的写「要先有」
	for (const q of PROGRAMS) {
		if (q.id === 'cert4-it') continue;
		assert.ok(by[q.award].how.startsWith(`${q.sessions} 次课，每次 $${q.fee}`), by[q.award].how);
		assert.equal(by[q.award].how.includes('要先有'), !!q.needs?.length, q.id);
	}
	// 上超了也不写成 16/15
	const over = walletEntries(make({ certs: [], study: { 'cert4-it': { n: p.sessions + 3, day: 2 } } }), WORLD).find((e) => e.id === 'cert4-it')!;
	assert.ok(over.how.includes(`${p.sessions}/${p.sessions}`));
});

test('证件夹：留学生签证课程在读写上了几次课、上满才毕业（第二十六轮 U2）；硕士是一门学历课程，拿到看 certs', () => {
	const base = make();
	const bachelor = PROGRAMS.find((p) => p.id === 'bachelor')!;
	const master = PROGRAMS.find((p) => p.id === 'master')!;
	const reading = make({ visa: { ...base.visa, course: { end: 90, award: 'bachelor' } }, study: { bachelor: { n: 7, day: 3 } } });
	const b = walletEntries(reading, WORLD).find((e) => e.id === 'bachelor')!;
	assert.equal(b.held, false);
	assert.match(b.how, new RegExp(`^签证课程在读，已上 7/${bachelor.sessions} 次课，上满才毕业（学费已含在签证里） · 在.+上课$`));
	const m1 = walletEntries(make({ certs: ['bachelor'], visa: { ...base.visa, degree: 'bachelor', course: { end: 200, award: 'master' } } }), WORLD).find((e) => e.id === 'master')!;
	assert.equal(m1.held, false);
	assert.match(m1.how, new RegExp(`^签证课程在读，已上 0/${master.sessions} 次课`));
	const m2 = walletEntries(make({ certs: ['bachelor', 'master'], visa: { ...base.visa, degree: 'master', course: null } }), WORLD).find((e) => e.id === 'master')!;
	assert.deepEqual([m2.held, m2.how], [true, '']);
});

test('证件夹卡片：标题写 拿到/总数；一张都没有时没拿到的直接展开；每个名字都转义', () => {
	const none = walletCard(walletEntries(make({ certs: [] }), WORLD), esc);
	const total = walletEntries(make(), WORLD).length;
	assert.match(none, new RegExp(`<h3>证件夹 0/${total}</h3>`));
	assert.match(none, /<details class="wallet-more" open>/);
	assert.ok(none.includes('手里还没有学历和证书'));
	const some = walletCard(walletEntries(make({ certs: ['rsa'] }), WORLD), esc);
	assert.match(some, new RegExp(`<h3>证件夹 1/${total}</h3>`));
	assert.match(some, new RegExp(`<details class="wallet-more"><summary>还没拿到的 ${total - 1} 张</summary>`));
	assert.equal((some.match(/class="wallet-item held"/g) ?? []).length, 1);
	assert.equal((some.match(/class="wallet-item"/g) ?? []).length, total - 1);
	assert.equal((some.match(/（已持有）/g) ?? []).length, 1);
	const evil = walletCard([{ id: 'x', name: '<img src=x onerror=1>', kind: 'cert', held: true, opens: ['<b>a</b>'], how: '' }, { id: 'y', name: 'y', kind: 'degree', held: false, opens: [], how: '"><script>' }], esc);
	assert.ok(!/<img|<b>a|<script/.test(evil), '名字、用途、怎么拿都过 esc');
	const full = walletCard([{ id: 'x', name: 'x', kind: 'cert', held: true, opens: [], how: '' }], esc);
	assert.ok(!full.includes('<details'), '全拿到了就没有折叠');
});

test('收藏总览：合计是各格相加，超出的按上限算；收齐的格子有标记；没有条目的类不除零', () => {
	const tiles = [{ id: 'a', icon: '🎣', name: '鱼', got: 3, total: 12 }, { id: 'b', icon: '🐦', name: '<鸟>', got: 9, total: 8 }, { id: 'c', icon: '🌱', name: '空', got: 0, total: 0 }];
	assert.deepEqual(shelfTotal(tiles), { got: 11, total: 20, pct: 55 });
	assert.deepEqual(shelfTotal([]), { got: 0, total: 0, pct: 0 });
	assert.equal(shelfTotal([{ id: 'a', icon: '', name: '', got: 199, total: 200 }]).pct, 99, '差一个不写成 100%');
	const html = shelfCard(tiles, esc);
	assert.match(html, /<h3>收藏 11\/20<\/h3>/);
	assert.ok(html.includes('一共收了 55%'));
	assert.equal((html.match(/class="shelf-cell/g) ?? []).length, 3);
	assert.equal((html.match(/class="shelf-cell full"/g) ?? []).length, 1);
	assert.ok(html.includes('<span class="shelf-n">8/8</span>'), '超出的写成 8/8');
	assert.ok(!html.includes('<鸟>') && html.includes('&#60;鸟&#62;'));
	assert.ok(html.includes('<span class="shelf-n">0/0</span>') && !html.includes('NaN'));
});

test('成长页分页名：只认三个', () => {
	assert.deepEqual([...GROW_TABS], ['profile', 'wallet', 'shelf']);
	for (const t of GROW_TABS) assert.ok(isGrowTab(t));
	for (const bad of ['', 'me', '__proto__', 'constructor', undefined, null, 1]) assert.ok(!isGrowTab(bad), String(bad));
});

test('目标在哪做：升职是上班的地方；学业是最近的能上课的地方（人在能上课的地方就是这里）；等级、成就、宠物没有固定地点', () => {
	const job = { career: 'barista', loc: 'fremantle', level: 0, shifts: 6, good: 4, lastDay: 3 };
	const s = make({ job, respect: 18, study: { 'english-class': { n: 4, day: 2 } }, pet: { kind: 'dog', name: '豆豆', from: 'shelter', since: 0, bond: 52, fedDay: 0, playDay: -1, walkDay: -1, vetDay: 0, board: null } });
	const by = Object.fromEntries(goalCandidates(s, WORLD).map((g) => [g.kind, g]));
	assert.equal(by.promo.place, 'fremantle');
	const eng = PROGRAMS.find((p) => p.id === 'english-class')!;
	assert.ok(matches(eng.where, getLocation(WORLD, 'perth')!), '前提：珀斯能上英语班');
	assert.equal(by.study.place, 'perth', '人就在能上课的地方');
	for (const k of ['level', 'pet'] as const) assert.equal(by[k].place, undefined, k);
	if (by.ach) assert.equal(by.ach.place, undefined);
	// 换到一个上不了课的地方：指到别处，而且那里真的能上
	const far = WORLD.locations.find((l) => !matches(eng.where, l))!;
	const away = goalById({ ...s, loc: far.id }, WORLD, 'study:english-class')!;
	assert.ok(away.place && away.place !== far.id);
	assert.ok(matches(eng.where, getLocation(WORLD, away.place!)!));
	// 最近：没有别的能上课的地方比它更近（直线）
	const d = (id: string) => { const l = getLocation(WORLD, id)!; return (l.lon - far.lon) ** 2 + (l.lat - far.lat) ** 2; };
	for (const l of WORLD.locations) if (matches(eng.where, l)) assert.ok(d(away.place!) <= d(l.id), `${l.id} 更近`);
	// goalPlace 和目标上带的是同一个；没工作了就没有
	assert.equal(goalPlace(s, WORLD, by.promo), 'fremantle');
	assert.equal(goalPlace({ ...s, job: null }, WORLD, by.promo), undefined);
	assert.equal(goalPlace({ ...s, job: { ...job, loc: 'nowhere' } }, WORLD, by.promo), undefined, '存档里的地点不认识：不带');
});

test('目标在哪做：能力看现在够得上门槛的互动里涨得最多的 3 个——有哪儿都能做的就不带地点，否则是能练的地方', () => {
	const s = make();
	type K = keyof PlayerState['skills'];
	const topFor = (k: K) => ACTIVITIES.filter((x) => (x.fx.skills?.[k] ?? 0) > 0 && !Object.entries(x.requires?.skill ?? {}).some(([q, v]) => (v ?? 0) > s.skills[q as K])).sort((x, y) => (y.fx.skills![k] ?? 0) - (x.fx.skills![k] ?? 0)).slice(0, 3);
	let withPlace = 0, without = 0;
	// 每项能力都算一遍：带了地点的，那里一定能练；不带的，是因为有哪儿都能做的互动
	for (const k of Object.keys(s.skills) as K[]) {
		const g = goalById(s, WORLD, `skill:${k}:${Math.ceil(s.skills[k]) + 10}`)!;
		assert.ok(g, k);
		const top = topFor(k);
		const anywhere = top.some((x) => !x.kinds?.length && !x.tags?.length);
		if (anywhere || !top.length) { assert.equal(g.place, undefined, k); without++; }
		else { assert.ok(g.place, k); assert.ok(top.some((x) => matches({ kinds: x.kinds, tags: x.tags }, getLocation(WORLD, g.place!)!)), `${k} → ${g.place}`); withPlace++; }
	}
	assert.ok(withPlace > 0, '至少有一项能力带地点（否则这条测试什么都没验）');
	// 主线：数据里带 at 的步骤，at 都是真的地点（否则路标画不出来）
	for (const c of STORY) for (const st of c.steps) if (st.at) assert.ok(getLocation(WORLD, st.at), `${c.id}:${st.id} 的 at 不是地点`);
});

test('目标在哪做：自己还够不上门槛的互动不算——力量不到 20 时不会被指到矿区（矿场轮班要力量 20 才能做）', () => {
	const mine = ACTIVITIES.find((a) => a.id === 'work-mine')!;
	assert.ok((mine.fx.skills?.strength ?? 0) > 0 && (mine.requires?.skill?.strength ?? 0) === 20, '前提：矿场轮班涨力量、要力量 20');
	const kal = getLocation(WORLD, 'kalgoorlie')!;
	assert.equal(kal.kind, 'mining');
	const weak = make({ loc: 'kalgoorlie', skills: { ...make().skills, strength: 12 } });
	const g = goalById(weak, WORLD, 'skill:strength:20')!;
	// 能练的：现在够得上门槛的互动里涨得最多的 3 个
	const can = ACTIVITIES.filter((a) => (a.fx.skills?.strength ?? 0) > 0 && !Object.entries(a.requires?.skill ?? {}).some(([k, v]) => (v ?? 0) > weak.skills[k as keyof PlayerState['skills']]));
	assert.ok(!can.includes(mine));
	const top = [...can].sort((a, b) => (b.fx.skills!.strength ?? 0) - (a.fx.skills!.strength ?? 0)).slice(0, 3);
	const okAt = (id: string) => top.some((a) => matches({ kinds: a.kinds, tags: a.tags }, getLocation(WORLD, id)!));
	assert.ok(!okAt('kalgoorlie'), '前提：卡尔古利现在练不了力量');
	assert.ok(g.place && g.place !== 'kalgoorlie', `不能说「在这里就能做」：${g.place}`);
	assert.ok(okAt(g.place!), '指到的地方真的能练');
	// 最近：没有别的能练的地方更近
	const d = (id: string) => { const l = getLocation(WORLD, id)!; return (l.lon - kal.lon) ** 2 + (l.lat - kal.lat) ** 2; };
	for (const l of WORLD.locations) if (okAt(l.id)) assert.ok(d(g.place!) <= d(l.id), `${l.id} 更近`);
	// 力量够了以后矿区就算数了
	const strong = make({ loc: 'kalgoorlie', skills: { ...make().skills, strength: 25 } });
	const g2 = goalById(strong, WORLD, 'skill:strength:40');
	if (g2) assert.equal(g2.place, 'kalgoorlie', '够得上门槛：这里就能练');
});

test('目标在哪做：主线看「第一条没做完的步骤」限定的地点；地点不认识就不带', () => {
	// 第一章的第一步已经做完：当前步骤不是第一步，取错了能看出来
	const ch = STORY[0];
	const base = make();
	const s = make({ story: { ...base.story, ch: 0, done: { ...base.story.done, [ch.steps[0].id]: ch.steps[0].n ?? 1 } } });
	const story = () => goalCandidates(s, WORLD).find((g) => g.kind === 'story')!;
	const stepId = story().id.split(':')[2];
	const at = ch.steps.findIndex((st) => st.id === stepId);
	assert.ok(at >= 1, `前提：当前步骤不是第一步（实际第 ${at + 1} 步）`);
	const saved = ch.steps.map((st) => st.at);
	try {
		// 数据里现在没有带 at 的步骤：临时给当前步骤和别的步骤各设一个，看取的是哪一个
		assert.equal(story().place, undefined);
		ch.steps.forEach((st, i) => { st.at = i === at ? 'fremantle' : 'broome'; });
		assert.equal(story().place, 'fremantle', '取当前那一步的，不是第一步或别的步骤的');
		assert.equal(goalById(s, WORLD, story().id)!.place, 'fremantle');
		ch.steps[at].at = 'nowhere';
		assert.equal(story().place, undefined, '不认识的地点不带');
	} finally {
		ch.steps.forEach((st, i) => { if (saved[i] === undefined) delete st.at; else st.at = saved[i]; });
	}
	assert.equal(story().place, undefined);
});

test('目标按钮带上地点；地图标记：样式类、小旗（读屏跳过）、读屏的那句；出口上说「在那边」', () => {
	const job = { career: 'barista', loc: 'fremantle', level: 0, shifts: 6, good: 4, lastDay: 3 };
	const s = make({ job });
	const g = goalById(s, WORLD, 'promo:barista:1')!;
	assert.match(trackStrip(g, esc), /data-goal-go="go" data-goal-loc="fremantle"/);
	assert.match(goalsCard([g], '', esc), /data-goal-go="go" data-goal-loc="fremantle"/);
	const lv = goalById(s, WORLD, goalCandidates(s, WORLD).find((x) => x.kind === 'level')!.id)!;
	assert.ok(!trackStrip(lv, esc).includes('data-goal-loc'), '没有固定地点的不带');
	const pin = (over: Partial<Pin> = {}): Pin => ({ id: 'perth', name: '珀斯', lon: 115.86, lat: -31.95, here: false, visited: true, selected: false, wx: '☀️', count: 0, ...over });
	assert.equal(pinClass(pin({ goal: true })), 'pin goal');
	assert.equal(pinClass(pin({ goal: true, selected: true, visited: false })), 'pin new sel goal');
	assert.equal(pinClass(pin()), 'pin');
	assert.ok(pinHtml(pin({ goal: true })).includes('<span class="pin-flag" aria-hidden="true">🚩</span>'));
	assert.ok(!pinHtml(pin()).includes('pin-flag'));
	assert.equal(pinLabel(pin({ goal: true, here: true })), '珀斯（你在这里），钉住的目标在这里做');
	assert.equal(pinLabel(pin()), '珀斯');
	const ex = pin({ name: '阿德莱德', exit: { mode: 'air', area: '南澳大利亚', end: true }, goal: true });
	assert.equal(pinClass(ex), 'pin exit end goal');
	assert.equal(pinLabel(ex), '去阿德莱德（南澳大利亚）的航线，钉住的目标在那边');
	assert.ok(pinHtml(ex).includes('pin-flag'));
});

test('地图下面那一行：在别处写地点（跨区域加区域名）和「看怎么去」；人就在那里写「在这里就能做」；都转义', () => {
	const a = flagStrip('升到<店长>', 'fremantle', '弗里曼特尔', '', false, esc);
	assert.match(a, /^<button class="goal-flag" data-loc="fremantle">/);
	assert.ok(a.includes('钉住的目标「升到&#60;店长&#62;」在弗里曼特尔<') && a.includes('看怎么去'));
	assert.ok(flagStrip('x', 'adelaide', '阿德莱德', '南澳大利亚', false, esc).includes('在阿德莱德（南澳大利亚）'));
	const here = flagStrip('x', 'perth', '珀斯', '', true, esc);
	assert.ok(here.includes('在这里就能做') && here.includes('回今天页') && !here.includes('看怎么去'));
	assert.ok(!flagStrip('x', '"><i>', 'n', '', false, esc).includes('"><i>'));
});
