// 交互顺手（v130）：ui/flow.ts、ui/route-hop.ts、dom.ts 焦点留存的单测，和页面接线的静态核对。见 docs/earth-game/ux-p4.md。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACT_TIMEOUT_MS, geoErrText, parseAmount, SLOW_NOTE_MS, syncChip, syncKindOf, toastDecision, waitPush, labeledWhy, whyLine } from '../../src/game/ui/flow.ts';
import { hopsTo, nextHop } from '../../src/game/ui/route-hop.ts';
import { focusSelector, putTyped, restoreFocus, snapFocus, typedValues } from '../../src/game/ui/dom.ts';
import { SRV_ERR_MSG } from '../../src/game/ui/queue.ts';
import { WORLD_BASE } from '../../src/game/data/areas-base.ts';
import { travelOptions } from '../../src/game/core/engine.ts';
import { createCharacter } from '../../src/game/core/character.ts';

const PAGE = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const body = (from: string, to: string) => { const a = PAGE.indexOf(from); const b = PAGE.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return PAGE.slice(a, b); };

test('同步点：页面里 syncStatus 的每一种写法都对得上一个状态，服务器出错和同步码失效不再显示「已同步」', () => {
	const literals = [...PAGE.matchAll(/syncStatus = ([^;]+);/g)].map((m) => m[1]);
	assert.ok(literals.length >= 10, `只找到 ${literals.length} 处赋值`);
	const kinds = new Set<string>();
	for (const expr of literals) {
		// 每处赋值的开头字面量（或 SRV_ERR_MSG）决定状态；不认识的写法要先在 syncKindOf 里登记
		const head = expr.includes('SRV_ERR_MSG') && !expr.startsWith("'") && !expr.startsWith('`') ? SRV_ERR_MSG : (expr.match(/^['`]([^'`$]*)/)?.[1] ?? expr.match(/\? ['`]([^'`$]*)/)?.[1] ?? '');
		assert.ok(head, `认不出的写法：${expr}`);
		const k = syncKindOf(head);
		kinds.add(k);
		if (/^已同步/.test(head)) assert.equal(k, 'ok', expr);
		else assert.notEqual(k, 'ok', `${expr} 不该显示成已同步`);
	}
	for (const k of ['ok', 'offline', 'error', 'badkey', 'pending']) assert.ok(kinds.has(k), `页面里应该有 ${k} 状态`);
	assert.equal(syncKindOf(SRV_ERR_MSG), 'error');
	assert.equal(syncKindOf('同步码已失效：在「我 · 设置」输入新的同步码'), 'badkey');
	assert.equal(syncKindOf('乱写的'), 'pending', '认不出的当同步中，不当已同步');
	assert.deepEqual(syncChip('error'), { text: '服务器忙', tone: 'mid' });
	assert.deepEqual(syncChip('badkey'), { text: '同步码失效', tone: 'bad' });
	assert.doesNotMatch(PAGE, /const online = !\/失败\|离线\|未同步\//, '不再用正则猜');
	assert.match(body('function renderHud()', 'const cf = Math.round(cashFx)'), /sk === 'badkey'\s*\n?\s*\? `<button class="sync-dot tone-bad" data-tab="me" data-metab-go="sync"/, '同步码失效能点去设置');
});

test('提示条先后：失败原因和带按钮的提示没显示够时，随手通知丢掉、成就等一会儿、新的失败原因换上', () => {
	const bad = { bad: true, go: false }, go = { bad: false, go: true }, plain = { bad: false, go: false };
	const chat = { bad: false, go: false, low: true };
	assert.equal(toastDecision(null, chat, 0, 0), 'show');
	assert.equal(toastDecision(bad, chat, 500, 3000), 'drop', '聊天不盖失败原因');
	assert.equal(toastDecision(go, chat, 500, 3000), 'drop', '聊天不盖「去领奖」');
	assert.equal(toastDecision(bad, go, 500, 3000), 'wait', '成就等失败原因显示完');
	assert.equal(toastDecision(bad, bad, 500, 3000), 'show', '新的失败原因换上');
	assert.equal(toastDecision(plain, chat, 500, 3000), 'show', '普通提示照旧后来的盖前面的');
	assert.equal(toastDecision(bad, chat, 3000, 3000), 'show', '显示够了随便盖');
	// 页面接线：随手通知都标了 low；提示条本身不挡点击，按钮能点
	for (const s of ["toast(`${m.name}: ${m.text}`, false, undefined, true)", "toast(`${m.name} 向你 ${m.kind}`, false, undefined, true)", "toast('🎁 ' + note, false, undefined, true)"]) assert.ok(PAGE.includes(s), s);
	// 服务器 notice 都是「没发出去：…」：当失败原因显示（不能被丢），聊天的字放回输入框
	const notice = body("else if (m.t === 'notice') {", 'return;\n\t\t\t\t\t}');
	assert.match(notice, /toast\(m\.msg, true\);/);
	assert.match(notice, /if \(chatSent && box && !box\.value\) box\.value = chatSent;/);
	// 等候排成小队：同一句不重复；挤不下先丢普通的，成就「去领奖」、失败原因留着
	const ach = { msg: '🏅 成就', bad: false, go: true }, p1 = { msg: '买了', bad: false }, p2 = { msg: '吃了', bad: false }, p3 = { msg: '睡了', bad: false };
	assert.deepEqual(waitPush([ach], p1, 3), [ach, p1]);
	assert.deepEqual(waitPush([ach, p1], p1, 3), [ach, p1], '同一句不重复排');
	assert.deepEqual(waitPush([ach, p1, p2], p3, 3), [ach, p2, p3], '挤不下丢最早的普通提示，成就留着');
	const tb = body('function toast(msg: string', 'function toastMs(');
	assert.match(tb, /toastWait = waitPush\(toastWait, \{ msg, bad, go, low \}, 3\);/);
	assert.match(tb, /if \(bad \|\| go\) toastWait = toastWait\.filter\(\(w\) => w\.bad \|\| w\.go\);/, '新的失败原因上屏：排着的旧普通提示（「正在定位…」）丢掉');
	assert.match(tb, /function hideToast\(\) \{[\s\S]*toastCur = null;[\s\S]*const w = toastWait\.shift\(\);/);
	assert.match(PAGE, /if \(t\.classList\.contains\('toast-go'\)\) hideToast\(\);/, '点了提示条上的按钮也复位，后面的提示不被当成还在屏上');
	assert.match(PAGE, /#toast \{ pointer-events: none;/);
	assert.match(PAGE, /#toast \.toast-go \{ pointer-events: auto;/);
	assert.match(body('function toast(msg: string', 'function toastMs('), /const how = toastDecision\(toastCur, next,/);
});

test('数字输入：取消不提示；「1,000」「$500」能认；「两千」「1.5k」、0、超范围说清楚', () => {
	assert.deepEqual(parseAmount(null), { cancel: true });
	assert.deepEqual(parseAmount('1,000'), { ok: true, n: 1000 });
	assert.deepEqual(parseAmount(' $500 '), { ok: true, n: 500 });
	assert.deepEqual(parseAmount('１,２'.replace(/[１２]/g, (c) => String(c.charCodeAt(0) - 0xff10))), { ok: true, n: 12 });
	assert.deepEqual(parseAmount('300'), { ok: true, n: 300 });
	assert.deepEqual(parseAmount('12.9'), { ok: true, n: 12 });
	for (const bad of ['', '两千', '1.5k', 'abc', '-5']) assert.ok('err' in parseAmount(bad), bad);
	assert.match((parseAmount('0') as { err: string }).err, /至少是 1/);
	assert.match((parseAmount('10', { max: 7, what: '寄养天数', example: 3 }) as { err: string }).err, /寄养天数要在 1–7 之间/);
	// 页面：寄养、提前还房贷、理财、银行都走 parseAmount，写错有提示
	assert.equal((PAGE.match(/parseAmount\(prompt\(/g) ?? []).length, 4);
	assert.match(PAGE, /const ask = \(q: string, def: number\) => \{ const r = parseAmount\(prompt\(q, String\(def\)\)\); if \('err' in r\) toast\(r\.err, true\);/);
	assert.doesNotMatch(PAGE, /if \(!Number\.isInteger\(days\) \|\| days < 1 \|\| days > PET\.boardMaxDays\) return;/);
});

test('定位失败分三种说法；文案修整：失败兜底、同步失败空原因、限流', () => {
	assert.match(geoErrText(1), /允许浏览器使用定位/);
	assert.match(geoErrText(2), /拿不到位置/);
	assert.match(geoErrText(3), /超时/);
	assert.match(geoErrText(undefined), /没成功/);
	assert.equal((PAGE.match(/toast\(geoErrText\(err\?\.code\), true\)/g) ?? []).length, 2);
	assert.doesNotMatch(PAGE, /无法获取定位，请检查定位权限/);
	assert.doesNotMatch(PAGE, /'操作失败'/);
	assert.match(PAGE, /'同步失败：这次没成功，稍后会自动再试'/);
	const world = readFileSync(new URL('../../src/game/server/world.ts', import.meta.url), 'utf8');
	assert.match(world, /msg: '点得太快了，歇几秒再点'/);
	assert.doesNotMatch(world, /'操作太频繁'/);
});

test('禁用原因看得见：whyLine 去重、转义；厨房、我的店写在按钮下面，车贷、先买后付、挂单价写在按钮里', () => {
	assert.equal(whyLine([undefined, '', false, null], esc), '');
	assert.equal(whyLine(['需要 $40', '需要 $40', '<b>'], esc), '<small class="muted why">需要 $40；&#60;b&#62;</small>');
	const kitchen = readFileSync(new URL('../../src/game/ui/kitchen.ts', import.meta.url), 'utf8');
	assert.match(kitchen, /\$\{whyLine\(labeledWhy\(\[\['做', cookBlocked\(s, r\.id, region\)\], \['请客', hostBlocked\(s, r\.id, region\)\]\], quick\), esc\)\}/);
	const biz = readFileSync(new URL('../../src/game/ui/business.ts', import.meta.url), 'utf8');
	assert.match(biz, /\['辞退', shop\.staff > 0 \? can\.fire : undefined\]/, '没有店员是常态，不当原因写');
	// 每条原因标上是哪个按钮的；都一样（比如都要到店里）只写一次；上面已经写过的总原因不重复
	assert.deepEqual(labeledWhy([['做', '缺 2 个鸡蛋'], ['请客', '今天请过了']]), ['做：缺 2 个鸡蛋', '请客：今天请过了']);
	assert.deepEqual(labeledWhy([['做', undefined], ['请客', '今天请过了']]), ['请客：今天请过了']);
	assert.deepEqual(labeledWhy([['进货', '要到店里'], ['看店', '要到店里'], ['雇人', '要到店里']]), ['要到店里']);
	assert.deepEqual(labeledWhy([['做', '要在住处'], ['请客', '要在住处']], '要在住处'), []);
	assert.deepEqual(labeledWhy([['做', '要在住处'], ['请客', '今天请过了']], '要在住处'), ['请客：今天请过了']);
	const bank = readFileSync(new URL('../../src/game/ui/bank.ts', import.meta.url), 'utf8');
	assert.equal((bank.match(/\$\{why \? `<small class="why"> · \$\{esc\(why\)\}<\/small>` : ''\}/g) ?? []).length, 2);
	const market = readFileSync(new URL('../../src/game/ui/market.ts', import.meta.url), 'utf8');
	assert.match(market, /<small> \$\{why \? esc\(why\) : `挂单费 \$\$\{fee\}`\}<\/small>/);
	assert.match(PAGE, /small\.muted\.why \{ display: block;/);
});

test('没有直达：按跳数找下一站，只在现在能走的邻站里挑；页面给出那一段的出发按钮', () => {
	const R = WORLD_BASE.routes;
	assert.equal(hopsTo(R, 'margaret-river').get('margaret-river'), 0);
	const nb = (id: string) => [...new Set(R.filter((r) => r.a === id || r.b === id).map((r) => (r.a === id ? r.b : r.a)))];
	assert.ok(!nb('perth').includes('margaret-river'), '前提：珀斯没有直达玛格丽特河');
	const hop = nextHop(R, 'perth', 'margaret-river', nb('perth'))!;
	assert.ok(hop && nb('perth').includes(hop), '下一站是珀斯的邻站');
	assert.equal(hopsTo(R, 'margaret-river').get(hop), hopsTo(R, 'margaret-river').get('perth')! - 1, '下一站离目的地更近一跳');
	// 那一站走不了：换一条更近的；都走不了就没有
	const others = nb('perth').filter((x) => x !== hop);
	const alt = nextHop(R, 'perth', 'margaret-river', others);
	assert.ok(alt === undefined || (alt !== hop && hopsTo(R, 'margaret-river').get(alt)! < hopsTo(R, 'margaret-river').get('perth')!));
	assert.equal(nextHop(R, 'perth', 'margaret-river', []), undefined);
	assert.equal(nextHop(R, 'perth', 'perth', nb('perth')), undefined);
	assert.equal(nextHop(R, 'perth', 'nowhere', nb('perth')), undefined);
	// 跨区：去汉多夫先到阿德莱德
	assert.equal(nextHop(R, 'perth', 'hahndorf', nb('perth')), 'adelaide');
	// 用游戏里真实的出行选项：新角色在珀斯，可用方式能到下一站
	const s = { ...createCharacter({ id: 'flow-test', name: '顺手', avatar: '🧑', origin: 'backpacker', traits: [], region: 'wa', spawn: 'perth', seed: 7 }), cash: 5000 };
	const usable = travelOptions({ ...s, loc: 'perth' }, WORLD_BASE).filter((o) => o.available).map((o) => o.to);
	assert.ok(nextHop(R, 'perth', 'margaret-river', usable));
	// 只在走得了的路线上量：没车的新角色去卡里吉尼不被引去埃克斯茅斯（那边只剩越野土路），走黑德兰港
	const pUse = [...new Set(travelOptions({ ...s, loc: 'perth' }, WORLD_BASE).filter((o) => o.available).map((o) => o.to))];
	assert.equal(s.vehicle, 'none', '前提：新角色没车');
	assert.equal(nextHop(R, 'perth', 'karijini', pUse), 'exmouth', '前提：只看路线图会引去埃克斯茅斯');
	assert.equal(nextHop(R.filter((r) => r.mode !== 'track'), 'perth', 'karijini', pUse), 'port-hedland');
	const via = body('function viaHtml(', 'function panelGo()');
	assert.match(via, /const routes = region\.routes\.filter\(\(r\) => \(r\.mode !== 'track' \|\| track\) && petOk\(r\)\);/);
	assert.match(via, /const hop = nextHop\(routes, s\.loc, dest\.id, usable\);/);
	assert.match(via, /const left = hopsTo\(routes, dest\.id\)\.get\(hop\)/);
	assert.match(via, /先寄养/);
	assert.match(via, /得有四驱或露营车/);
	assert.match(via, /\$\{waysHtml\(s, hop, opts\.filter\(\(o\) => o\.to === hop\)\)\}/);
	assert.match(PAGE, /\$\{ways\.length \? waysHtml\(s, dest\.id, ways\) : viaHtml\(s, dest, opts\)\}/);
});

test('重画留住焦点和字：有 id 用 id，没有就拼 data-*；输入框把字和光标写回；找不到不硬放', () => {
	assert.equal(focusSelector({ id: 'note-input', tagName: 'INPUT' }), '#note-input');
	assert.equal(focusSelector({ tagName: 'BUTTON', dataset: { act: 'eat', drawerClose: 'foot' } }), 'button[data-act="eat"][data-drawer-close="foot"]');
	assert.equal(focusSelector({ tagName: 'DIV', dataset: {} }), '');
	assert.equal(snapFocus({ id: 'x', tagName: 'INPUT' }, false), null, '不在面板里的不记');
	const snap = snapFocus({ id: 'chat-input', tagName: 'INPUT', value: '你好呀', selectionStart: 2, selectionEnd: 3 }, true)!;
	assert.deepEqual(snap, { sel: '#chat-input', value: '你好呀', start: 2, end: 3 });
	const fresh = { value: '', focused: 0, sel: [0, 0], focus() { this.focused++; }, setSelectionRange(a: number, b: number) { this.sel = [a, b]; } };
	assert.equal(restoreFocus((q) => (q === '#chat-input' ? fresh : null), snap), true);
	assert.deepEqual([fresh.value, fresh.focused, fresh.sel], ['你好呀', 1, [2, 3]]);
	assert.equal(restoreFocus(() => null, snap), false);
	assert.equal(restoreFocus(() => ({ disabled: true, focus() { throw new Error('不该聚焦禁用的'); } }), snapFocus({ tagName: 'BUTTON', dataset: { act: 'eat' } }, true)), false);
	assert.equal(restoreFocus(() => { throw new Error('坏选择器'); }, snap), false);
	// 页面接线：面板重画前记、重画后放；没焦点的输入框也留字；聊天只在看着底部时跟到最新
	const rp = body('function renderPanel()', 'let eventResult');
	assert.match(rp, /const keep = snapFocus\(ae,/);
	assert.match(rp, /if \(wrote && keep && !restoreFocus\(/);
	assert.match(rp, /const typed = typedValues\(panelEl\);[\s\S]*if \(wrote\) putTyped\(panelEl, typed\);/);
	// 抽屉（留言框在「附近」抽屉里）重画也留字、按 id 找回焦点
	const rm = body("const key = 'drawer:' + drawer;", 'modalShown = key;');
	assert.match(rm, /const typedD = same \? typedValues\(modal\) : \[\];/);
	assert.match(rm, /putTyped\(modal, typedD\);/);
	assert.match(rm, /if \(keepD && restoreFocus\(/);
	// typedValues / putTyped：只记有字的文字框；只写回新画出来是空的框
	const boxes = [{ id: 'note-input', value: '写了一半', type: 'text' }, { id: 'cb', value: 'on', type: 'checkbox' }, { id: 'empty', value: '', type: 'text' }];
	assert.deepEqual(typedValues({ querySelectorAll: () => boxes }), [['note-input', '写了一半']]);
	const fresh2: Record<string, { value: string }> = { '#note-input': { value: '' }, '#chat-input': { value: '新打的' } };
	putTyped({ querySelector: (q) => fresh2[q] ?? null }, [['note-input', '写了一半'], ['chat-input', '旧的'], ['gone', 'x']]);
	assert.deepEqual([fresh2['#note-input'].value, fresh2['#chat-input'].value], ['写了一半', '新打的']);
	assert.match(rp, /chat\.scrollTop = chatStick \? chat\.scrollHeight : chatTop;/);
});

test('提交：动作请求 12 秒超时按断网处理、5 秒说一声慢、忙的时候点了有回应；排队卡说实话并自己重交', () => {
	assert.equal(ACT_TIMEOUT_MS, 12_000);
	assert.equal(SLOW_NOTE_MS, 5_000);
	const api = body('async function api(body: unknown', 'function adopt(');
	assert.match(api, /new AbortController\(\)/);
	assert.match(api, /window\.setTimeout\(\(\) => ctl\.abort\(\), timeoutMs\)/);
	assert.match(api, /finally \{ clearTimeout\(killer\); \}/);
	assert.match(PAGE, /await api\(\{ action: 'act', id: cred\.id, key: cred\.key, rev: before\.rev, act: a, op \}, ACT_TIMEOUT_MS\)/);
	assert.equal((PAGE.match(/ACT_TIMEOUT_MS\)/g) ?? []).length, 1, '只有动作提交带超时（读档、留言、行情不排队）');
	const act = body('async function act(a: GameAction)', 'type Sent =');
	assert.match(act, /if \(busy \|\| flushing \|\| syncing\) \{ toast\([^;]*'上一件事还在提交，稍等一下', false, undefined, true\); return null; \}/, '忙时提示是低优先级：屏幕上有失败原因时不盖它');
	assert.match(act, /if \(r\.kind === 'offline' && r\.slow && !queueable\(a\)\)/);
	assert.match(body('function busyOn()', 'function busyOff()'), /slowTimer = window\.setTimeout\(\(\) => toast\('网络有点慢，还在等服务器回话…', false, undefined, true\), SLOW_NOTE_MS\);/);
	assert.match(body('function busyOff()', '// ----------'), /clearTimeout\(slowTimer\);/);
	const flush = body('async function flushQueue()', 'function queueCard()');
	assert.match(flush, /if \(queue\.length && flushStop === 'error'\) armFlushRetry\(SRV_ERR_GAP_MS \+ 500\);/);
	assert.match(flush, /else if \(queue\.length && flushStop === 'offline' && navigator\.onLine !== false\) armFlushRetry\(FLUSH_SLOW_RETRY_MS\);/, '服务器慢、超时进队的也会自己再交');
	// 到点正忙：过几秒再看，不是跳过就不交了
	assert.match(body('function armFlushRetry(', 'function queueCard()'), /if \(busy \|\| flushing \|\| syncing\) \{ armFlushRetry\(3000\); return; \}/);
	// 超时进队：提示「服务器没回话」、顶栏不写离线；不能排队的过两秒拉存档对齐
	assert.match(body('function queueUp(', 'async function flushQueue()'), /if \(slow\) \{ flushStop = 'offline'; armFlushRetry\(FLUSH_SLOW_RETRY_MS\); \}/);
	assert.match(act, /return queueUp\(a, op, !!r\.slow\);/);
	assert.match(act, /window\.setTimeout\(\(\) => \{ if \(!busy && !syncing\) void pullCloud\(\); \}, 2000\)/);
	assert.match(PAGE, /syncStatus = slow \? '同步失败：服务器没回话，稍后自动再试' : '离线：可以查看，联网后才能行动';/);
	assert.match(body('function queueCard()', 'async function act('), /flushStop === 'error'[\s\S]*服务器忙，约半分钟后自动再交/);
	assert.match(PAGE, /else if \('queueClear' in d\) \{ if \(!confirm\(`取消排队的 \$\{queue\.length\} 个动作？[^\n]*flushStop = null; srvErr = SRV_ERR_NONE;/, '取消后清掉停下的原因，下次断网不会写成服务器忙');
});

test('流程：附近页触发的事件选完留在原页；页内选择层出现后滚过去；抽屉底部有「收起」、不带着背后页面滚', () => {
	const choice = body('else if (d.choice) {', "else if ('resultClose' in d)");
	assert.match(choice, /if \(tab === 'go'\) tab = 'place';/);
	assert.doesNotMatch(choice, /\n\t*tab = 'place';\n/);
	for (const sel of [`revealPick('[data-trade="pickcancel"]')`, `revealPick('[data-swap="cancel"]')`, `revealPick('[data-mkt="pickcancel"]')`, `revealPick('[data-report="cancel"]')`]) assert.ok(PAGE.includes(sel), sel);
	assert.match(PAGE, /<button class="drawer-foot" data-drawer-close="foot">收起<\/button>/);
	assert.match(PAGE, /#modal, #modal \.sheet \{ overscroll-behavior: contain; \}/);
	assert.match(body('function closeDrawer()', '$(\'modal\').addEventListener'), /back\.focus\?\.\(\{ preventScroll: true \}\)/);
});
