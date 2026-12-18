// 体验改造 P1 的静态门禁（docs/earth-game/ux-p1.md）：进游戏后的界面字号不小于 12px。
// 例外：开场入境卡（另有设计语言）、地图和印章里的 SVG 文字（随画面缩放）、读屏跳过的装饰性英文小标签。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const PAGE = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
const EXEMPT = /^\s*(\.bp-|\.ac-|#map\b|[^{]*stamp|#hud \.plate \.en|\.next \.lbl i)/;

test('进游戏后的 CSS 字号都不小于 12px', () => {
	const bad = PAGE.split('\n').filter((l) => l.includes('{') && /font(-size)?:\s*(\d{3}\s+|italic\s+|bold\s+)*([0-9]|1[01])(\.\d+)?px/.test(l) && !EXEMPT.test(l));
	assert.deepEqual(bad.map((l) => l.trim().slice(0, 80)), []);
});

test('模板里没有用行内样式写小于 12px 的字', () => {
	assert.deepEqual([...PAGE.matchAll(/style="[^"]*font-size:\s*([0-9]|1[01])(\.\d+)?px/g)].map((m) => m[0]), []);
});

// 下面几条来自多角度复核（2026-11-21）：行为在测试用的假页面里测不到（视频、滚动、真实焦点），只能守住代码
test('复核修正：抽屉里的地点短片也接上播放；同一个抽屉重画时放回滚动位置和焦点', () => {
	assert.match(PAGE, /querySelectorAll<HTMLVideoElement>\('#panel video\.loc-clip, #modal \.drawer video\.loc-clip'\)/);
	assert.match(PAGE, /if \(sh\) sh\.scrollTop = prevTop;/);
	assert.match(PAGE, /if \(f && !f\.hasAttribute\('disabled'\)(?: && !f\.closest\('details:not\(\[open\]\)'\))?\) f\.focus\(\{ preventScroll: true \}\);/); // 合并运动分支后：焦点不落到合上的折叠卡里
	assert.match(PAGE, /if \(openDetails\.length\) modal\.querySelectorAll<HTMLDetailsElement>\('\.drawer-body details(?::not\(\[data-open-key\]\))?'\)\.forEach\(\(d, i\) => \{ if \(openDetails\[i\]\) d\.open = true; \}\);/, '同一个抽屉重画时展开的折叠卡保持展开'); // v134：带 data-open-key 的（换手墙）按 key 放回，不算在序号里
	assert.match(PAGE, /wireClips\(prevClip\);\n\t*return;\n\t*\}/, '抽屉画完接上短片');
});

test('复核修正：减少动态效果时不显示飘字；事件结果页开着时 Esc、点遮罩不关后面的抽屉', () => {
	assert.match(PAGE, /html\.calm \.ring-delta, html\.calm \.cash-delta \{ display: none; \}/);
	assert.match(PAGE, /if \(drawer && (?:!lbAsk && )?!eventResult && !\(state && getPendingEvent\(state\)\)\) \{ closeDrawer\(\); return; \}/); // 合并排行榜后多了「上榜提示盖着时不关」
	assert.match(PAGE, /if \(drawer && (?:!lbAsk && )?!eventResult && (?:!stampQueue\.length && )?e\.target === \$\('modal'\)/); // v116：结算卡盖着时也不关
	assert.match(PAGE, /if \(stampQueue\.length && !eventResult\) \{ stampQueue\.shift\(\); render\(\); return; \}[^\n]*\n(?:\s*if \(csPreview && !eventResult[^\n]*\n)?\s*if \(drawer && /, 'Esc 先收结算卡，再轮到抽屉（中间可以有 v124 分享图预览那一行）');
});

test('复核修正：「刚才」的环变化只给今天页用一次，换页、后台同步换存档时清掉', () => {
	assert.match(PAGE, /if \(tab !== 'place'\) ringFx = \{\};/);
	assert.match(PAGE, /lastDelta = \[\]; ringFx = \{\}; cashFx = 0;/);
});

test('复核修正：顶栏英文地名对读屏隐藏（字号豁免的前提）', () => {
	assert.match(PAGE, /<span class="en" lang="en" aria-hidden="true">/);
});

test('复核修正：摘要数字——自己的房不算在售，「做事」算上在车里睡', () => {
	assert.match(PAGE, /props\.some\(\(x\) => !x\.owned\) \? `\$\{props\.filter\(\(x\) => !x\.owned\)\.length\} 套房出售`/);
	assert.match(PAGE, /`现在能做 \$\{openActs\.length \+ \(vanHtml \? 1 : 0\)\} 项/);
	assert.match(PAGE, /节日专属体验在「在这里 · 体验和爱好」里。/);
});

test('v114 页面修正（读源码）：两组 .quick 分开、换页点地点回顶部、禁用原因写出来、文案指对地方', () => {
	// 今天页的快捷动作和聊天短语以前同叫 .quick，后写的把前面的网格盖掉
	assert.equal(PAGE.match(/^\s*\.quick \{/gm)?.length, 1, '.quick 只定义一次');
	assert.match(PAGE, /^\s*\.quick \{ display: grid;/m);
	assert.equal(PAGE.match(/class="quick"/g)?.length, 1, '只有今天页用 .quick');
	assert.equal(PAGE.match(/class="quick-chat"/g)?.length, 2, '聊天短语和举报理由用 .quick-chat');
	assert.match(PAGE, /\.quick-chat \{ display: flex;/);
	// 同地点玩家行：按钮组独占一行
	assert.match(PAGE, /\.emotes \{ flex: 1 1 100%; display: flex; flex-wrap: wrap;/);
	assert.match(PAGE, /<div class="row" style="flex-wrap:wrap"><span class="ico">\$\{esc\(p\.avatar\)\}/);
	// 点地点：换了页才回顶部
	const locBranch = PAGE.slice(PAGE.indexOf('else if (d.loc) {'), PAGE.indexOf('else if (d.choice) {'));
	assert.match(locBranch, /if \(tab !== from\) \{\s*window\.scrollTo\(\{ top: 0 \}\);/);
	// 禁用原因
	// v145 租房界面：租约每条待办做不了时，原因写在同一行（取代 v114 的 leaseWhy 汇总行）
	assert.match(PAGE, /const why = t\.op \? leaseBlocked\(s, t\.op\) : undefined;/);
	assert.match(PAGE, /\$\{why \? `<span class="muted">（\$\{esc\(why\)\}）<\/span>` : ''\}/);
	assert.match(PAGE, /现在卖不了：\$\{esc\(sellWhy\)\}/);
	// 文案
	assert.ok(!PAGE.includes('「角色」页'));
	assert.ok(!PAGE.includes('我 · 同步'));
	// v139：已买房产改成「去资产页」按钮直接跳过去
	assert.ok(PAGE.includes('已是你的房产：搬进去、出租、还贷都在资产页。'));
	assert.match(PAGE, /<button data-tab="me" data-metab-go="assets">去资产页<\/button>/);
});
