// 第 125 批：做不了的下一步（ui/handoff.ts）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCharacter, ORIGINS } from '../../src/game/core/character.ts';
import { activitiesAt, careersAt, certsAt, coursesAt, experiencesAt, homesAt, shopAt } from '../../src/game/core/engine.ts';
import { programsAt } from '../../src/game/core/education.ts';
import type { PlayerState } from '../../src/game/core/types.ts';
import { weatherOn } from '../../src/game/core/weather.ts';
import { WORLD } from '../../src/game/data/wa.ts';
import { handoffFor, handoffHtml, nearestPlace } from '../../src/game/ui/handoff.ts';

const make = (over: Partial<PlayerState> = {}): PlayerState => ({ ...createCharacter({ id: 'handoff', name: '测', avatar: '🧑', origin: 'backpacker', region: 'wa', spawn: 'perth', seed: 7 }), loc: 'perth', ...over });
const at = (day: number, h: number, m = 0) => day * 1440 + h * 60 + m;
const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 页面上会接下一步的几处列表，在各种出身、地点、钟点、存款下实际给出的「做不了」原因 */
function realReasons(): Set<string> {
	const out = new Set<string>();
	for (const o of ORIGINS) {
		const base = createCharacter({ id: 'h-' + o.id, name: '测', avatar: '🧑', origin: o.id, region: 'wa', spawn: 'perth', seed: 3 });
		for (const loc of WORLD.locations) for (const h of [3, 7, 12, 21]) for (const cash of [5, 400]) {
			const s = { ...base, loc: loc.id, clock: at(3, h), cash };
			const lists = [activitiesAt(s, WORLD), shopAt(s, WORLD), careersAt(s, WORLD), homesAt(s, WORLD), coursesAt(s, WORLD), certsAt(s, WORLD), experiencesAt(s, WORLD), programsAt(s, WORLD)];
			for (const list of lists) for (const x of list as { blocked?: string }[]) if (x.blocked) out.add(x.blocked);
		}
	}
	return out;
}

/** 认不出、原样显示的原因（数字换成 N）。core 里改了某种原因的写法，这里会多出一条，提醒把 handoff.ts 的白名单一起改 */
const UNHANDLED = new Set([
	'要有能睡人的车（比如露营车）才能住营地',
	'只给在这里上班的矿业公司员工',
	'没有要做的社区服务',
	'已经毕业',
	'声望需达到 N',
	'季节限定，每年 N–N 月才有', // v182：只能等到季节，没有能做的下一步
	'只在周六开', // v188：按星期开的体验，只能等到那天
	'只在周二、周三、周四、周五、周六、周日开',
	'今天下雨，看不清天空，改天再来', // v188：看星星、看日出
]);

test('白名单：真实的「做不了」原因里，能认的都给出下一步；认不出的只有登记过的几种', () => {
	const reasons = realReasons();
	assert.ok(reasons.size > 20, `原因太少（${reasons.size}），取样没跑到`);
	const s = make({ cash: 5, clock: at(3, 3) });
	const unknown = new Set<string>();
	let handled = 0;
	for (const r of reasons) {
		const h = handoffFor(r, { ...s, cash: 0 }, WORLD);
		if (h) { handled++; assert.ok(h.note.length > 0, r); }
		else unknown.add(r.replace(/\d+/g, 'N'));
	}
	for (const u of unknown) assert.ok(UNHANDLED.has(u), `认不出的新原因：${u}`);
	assert.ok(handled > 30, `只认出 ${handled} 条`);
	// 前提：几种主要写法都真的出现过（不然上面的检查等于没查）
	for (const re of [/^营业时间 /, /^上课时间 /, /^需要 \$/, /^首期租金 /, /需达到 \d+$/, /^需要急救证/, /^需要先拿到/]) assert.ok([...reasons].some((r) => re.test(r)), `没取到 ${re}`);
});

test('时间：开门前说还要多久、几点；已经关门说明天几点；上课说「开课」', () => {
	assert.equal(handoffFor('营业时间 8:00–17:00', make({ clock: at(2, 7) }), WORLD)?.note, '约 1 小时后开门（8:00）');
	assert.equal(handoffFor('营业时间 8:00–17:00', make({ clock: at(2, 7, 35) }), WORLD)?.note, '25 分钟后开门');
	assert.equal(handoffFor('营业时间 8:00–17:00', make({ clock: at(2, 3) }), WORLD)?.note, '约 5 小时后开门（8:00）');
	assert.equal(handoffFor('营业时间 8:00–17:00', make({ clock: at(2, 18) }), WORLD)?.note, '明天 8:00 开门');
	assert.equal(handoffFor('上课时间 9:00–16:00', make({ clock: at(2, 20) }), WORLD)?.note, '明天 9:00 开课');
	assert.equal(handoffFor('开放时间 10:00–15:00', make({ clock: at(2, 9) }), WORLD)?.note, '约 1 小时后开门（10:00）');
	assert.equal(handoffFor('营业时间 8:00–17:00', make({ clock: at(2, 7) }), WORLD)?.go, undefined, '等就行，不给按钮');
});

test('钱：算出还差多少（含租房的首期、预收和押金）；钱其实够时不多说', () => {
	assert.equal(handoffFor('需要 $40', make({ cash: 25 }), WORLD)?.note, '还差 $15');
	assert.equal(handoffFor('需要 $1,200', make({ cash: 200 }), WORLD)?.note, '还差 $1,000');
	assert.equal(handoffFor('需要 $40', make({ cash: 40 }), WORLD), null);
	assert.equal(handoffFor('需要 $40', make({ cash: 39.5 }), WORLD)?.note, '还差 $1', '零头往上取整');
	assert.equal(handoffFor('首期租金 $300 + 预收下周房租 $300 + 押金 $1,200', make({ cash: 800 }), WORLD)?.note, '还差 $1,000');
	assert.equal(handoffFor('首期租金 $300', make({ cash: 100 }), WORLD)?.note, '还差 $200');
	assert.equal(handoffFor('还差 $300', make(), WORLD), null, '车行的「还差」本身就是差额，旁边另有车贷按钮');
});

test('能力：说现在多少、还差多少；有课的地方就在这里就开「学习」抽屉，不在就去最近的那一处', () => {
	const perth = handoffFor('游泳需达到 30', make({ loc: 'perth' }), WORLD)!;
	const swim = Math.floor(make().skills.swimming);
	assert.ok(swim < 30, '前提：开局游泳不到 30');
	assert.match(perth.note, new RegExp(`^游泳现在 ${swim}，还差 ${30 - swim}；冲浪学校能练（这里就有）$`));
	assert.deepEqual(perth.go, { label: '去上课', drawer: 'study', feature: 'study' });
	const kal = handoffFor('游泳需达到 30', make({ loc: 'kalgoorlie' }), WORLD)!;
	const near = nearestPlace(make({ loc: 'kalgoorlie' }), WORLD, { tags: ['surf', 'beach'] })!;
	assert.notEqual(near.id, 'kalgoorlie');
	assert.match(kal.note, new RegExp(`最近在${near.name}`));
	assert.deepEqual(kal.go, { label: `去${near.name}`, loc: near.id, feature: 'study' });
	// 能力其实已经够了（原因是旧的）：不补话
	assert.equal(handoffFor(`游泳需达到 ${swim}`, make(), WORLD), null);
	assert.ok(handoffFor(`游泳需达到 ${swim + 1}`, make(), WORLD)?.note.includes('还差 1'));
	assert.equal(handoffFor('魔法需达到 20', make(), WORLD), null, '不认识的能力名原样显示');
});

test('证书和学历：说在哪能考、多少钱；就在这里就开「学习」抽屉，不在就去出行页选中那里', () => {
	const here = handoffFor('需要急救证（HLTAID011）', make({ loc: 'perth' }), WORLD)!;
	assert.equal(here.note, '这里就能考（$180，一次考完）');
	assert.deepEqual(here.go, { label: '去考证', drawer: 'study', feature: 'study' });
	const far = handoffFor('需要农机操作证', make({ loc: 'perth' }), WORLD)!;
	assert.match(far.note, /^最近在.+能考（\$389，一次考完）$/);
	assert.notEqual(far.go?.loc, 'perth');
	assert.equal(far.go?.label, `去${WORLD.locations.find((l) => l.id === far.go?.loc)?.name}`);
	const prog = handoffFor('需要先拿到英语强化班', make({ loc: 'perth' }), WORLD)!;
	assert.match(prog.note, /能上（10 次 × \$25）$/);
	assert.equal(prog.go?.label.startsWith('去'), true);
	assert.equal(handoffFor('需要一张神秘卡', make(), WORLD), null);
});

test('风暴：说明天的天气，明天还是风暴就说过两天', () => {
	let calm = -1, twice = -1;
	for (let d = 0; d < 500 && (calm < 0 || twice < 0); d++) {
		const tomorrow = weatherOn('perth', d + 1);
		if (!tomorrow.closesSea && calm < 0) calm = d;
		if (tomorrow.closesSea && twice < 0) twice = d;
	}
	assert.ok(calm >= 0 && twice >= 0);
	const t = weatherOn('perth', calm + 1);
	assert.equal(handoffFor('今天有风暴，海上的活动取消了', make({ clock: at(calm, 10) }), WORLD)?.note, `明天${t.icon}${t.name}，可以再来`);
	assert.equal(handoffFor('今天有风暴，海上的活动取消了', make({ clock: at(twice, 10) }), WORLD)?.note, '明天还是风暴，过两天再看');
});

test('画出来：说明经过转义；按钮复用目标卡的跳转；已经在要去的抽屉里就不画按钮', () => {
	assert.equal(handoffHtml(null, esc), '');
	assert.equal(handoffHtml({ note: '<b>' }, esc), '<div class="fix"><span>&lt;b&gt;</span></div>');
	const drawer = { note: 'x', go: { label: '去考证', drawer: 'study', feature: 'study' } };
	assert.match(handoffHtml(drawer, esc, 'work'), /<button class="fix-go" data-goal-go="place" data-goal-drawer="study">去考证<\/button>/);
	assert.doesNotMatch(handoffHtml(drawer, esc, 'study'), /<button/);
	const loc = { note: 'x', go: { label: '去"奥尔巴尼"', loc: 'a"b', feature: 'study' } };
	assert.equal(handoffHtml(loc, esc), '<div class="fix"><span>x</span><button class="fix-go" data-goal-go="go" data-goal-loc="a&quot;b">去&quot;奥尔巴尼&quot;</button></div>');
});

test('接线：页面在八处列表后面接了下一步，按钮在新手引导收着「学习」时不画；点击走目标卡的跳转', () => {
	const page = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.match(page, /import \{ handoffFor, handoffHtml \} from '\.\.\/game\/ui\/handoff\.ts';/);
	for (const g of ['do', 'work', 'home', 'fun', 'study']) assert.ok(page.includes(`\${fx(blocked, '${g}')}`), g);
	assert.equal(page.split("fx(blocked, 'study')").length - 1, 3, '证书、学历、课程三处');
	// v149：证书被落地手续挡住时，落地清单那行已经说了原因，下一步就不再重复
	assert.ok(page.includes("paperGate(s, { t: 'cert', id: cert.id }) === blocked ? '' : fx(blocked, 'study')"), '证书行被手续挡住时不重复');
	assert.ok(page.includes('${fxNote(blocked)}'), '商店只补一句话');
	assert.ok(page.includes('!featureShown(s, h.go.feature)'));
	assert.ok(page.includes("closest<HTMLElement>('[data-tab]") && /\[data-goal-go\]/.test(page), '点击委托里有 data-goal-go');
	assert.match(page, /\.fix-go \{[^}]*min-height: 44px/, '按钮点击区不小于 44px（ux-p1）');
});

test('灾害关了户外活动（v143）：指去最近、能直达、今天没有预警的地方；都有预警时说等恢复', async () => {
	const { warningsOn, activityClosed, evacuationTarget } = await import('../../src/game/core/disasters.ts');
	const { travelOptions } = await import('../../src/game/core/engine.ts');
	let checked = 0;
	for (let day = 0; day < 400 && checked < 40; day++) for (const l of WORLD.locations) {
		const why = activityClosed(l, day, 'hike');
		if (!why) continue;
		for (const cash of [5000, 0]) {
		const s = make({ loc: l.id, clock: at(day, 10), cash, vehicle: 'none' });
		const h = handoffFor(why, s, WORLD);
		assert.ok(h, `认得：${why}`);
		const ok = new Set(travelOptions(s, WORLD).filter((o) => o.available).map((o) => o.to));
		if (h!.go) {
			assert.ok(h!.go.loc && ok.has(h!.go.loc), '只指能直达的地方');
			assert.ok(!warningsOn(WORLD.locations.find((x) => x.id === h!.go!.loc)!, day).some((w) => w.level >= 2), '那边今天没有预警');
			assert.equal(h!.go.feature, undefined, '出行页一直在，不受新手引导收着');
			assert.match(handoffHtml(h, esc, 'do'), /data-goal-go="go" data-goal-loc="/);
		} else {
			assert.equal(evacuationTarget(WORLD, l, day, ok), null);
			assert.match(h!.note, /等恢复/);
		}
		}
		checked++;
	}
	assert.ok(checked > 0, '扫描范围内没遇到户外关闭');
	const src = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.match(src, /h\?\.go\?\.feature && !featureShown\(s, h\.go\.feature\)/, '没写 feature 的按钮照画');
});
