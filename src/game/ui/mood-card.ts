// 「我」页的心情卡（v146 起从 earth.astro 搬出来）：纯函数，返回 HTML 字符串，所有插值都过 esc()。页面和测试共用。
// 设计见 docs/earth-game/mood.md §8。原则：先告诉玩家「现在怎么样、差多少」，再给一键能做的事；不吓人、不催促。
import { activeMoodlets, moodBreakdown, moodTier, type ActiveMoodlet } from '../core/attributes.ts';
import { hasConfidant, HELP_LINES, lowSpell, MIND, MIND_ACTS, mindBlocked, mindMoodlet, mindOutcome, mindSignals, moodletName, pressureSources, type MindSignal } from '../core/mind.ts';
import { MIND_SIGNALS, MIND_TIPS, type MindKey, type MindOp } from '../data/mind.ts';
import { MOODLETS } from '../data/moodlets.ts';
import type { PlayerState } from '../core/types.ts';
import { lu } from './lu.ts';

export const escHtml = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
type Esc = (s: unknown) => string;

/** 心情档的分界（和 moodTier 一致）：低落 < 25 ≤ 一般 < 50 ≤ 愉快 < 85 ≤ 亢奋 */
export const MOOD_STOPS = [25, 50, 85] as const;

/** 离下一档还差多少；已经在最高档返回 null */
export function nextTier(m: number): { need: number; name: string; check: number } | null {
	const stop = MOOD_STOPS.find((x) => m < x);
	if (stop === undefined) return null;
	const t = moodTier(stop);
	return { need: stop - m, name: t.name, check: t.check };
}

/** 剩余时间的说法：两小时以上按小时，以下按分钟 */
export const leftLabel = (min: number) => (min >= 120 ? `${Math.round(min / 60)} 小时` : `${Math.max(1, Math.round(min))} 分钟`);

/** 心情条：0–100 分四段，指针在当前值；读屏念一句完整的话 */
export function moodGauge(m: number): string {
	const v = Math.max(0, Math.min(100, Math.round(m)));
	const tier = moodTier(v);
	const nt = nextTier(v);
	const aria = `心情 ${v}，${tier.name}。${nt ? `再加 ${nt.need} 到${nt.name}` : '已经是最高一档'}`;
	const segs = [0, ...MOOD_STOPS, 100].slice(0, -1).map((from, i, a) => {
		const to = i + 1 < a.length ? a[i + 1] : 100;
		return `<i class="mg-seg mg-${i}" style="width:${to - from}%"></i>`;
	}).join('');
	return `<div class="mood-gauge" role="img" aria-label="${aria}"><div class="mg-track">${segs}<b class="mg-pin" style="left:${v}%"></b></div><div class="mg-scale" aria-hidden="true"><span>低落</span><span>一般</span><span>愉快</span><span>亢奋</span></div></div>`;
}

/**
 * 一个调节动作的按钮：花多久、心情加多少、化解哪种心事都写在按钮上；做不了时（待处理事件、今天聊过了）直接灰掉并说明。
 * 「找人聊聊」（第二十六轮 U12）另写「每天一次」，没有熟人时写明只缓解压力
 */
export function mindButton(s: PlayerState, op: MindOp, esc: Esc = escHtml, primary = false): string {
	const a = MIND_ACTS[op];
	const out = mindOutcome(s, op);
	const def = MOODLETS.find((d) => d.id === out.moodlet);
	const helps = (def?.relieves ?? []).map((id) => MOODLETS.find((d) => d.id === id)?.name ?? id);
	const talk = op === 'talk' ? (hasConfidant(s) ? ' · 每天一次' : ' · 每天一次 · 还没有熟人，只能缓解压力') : '';
	const sub = `${a.minutes} 分钟 · 心情 +${def?.value ?? 0}${helps.length ? ` · 化解${helps.join('、')}` : ''}${talk}`;
	const why = mindBlocked(s, op);
	const off = why ? ` disabled title="${esc(why)}"` : '';
	return `<button class="mind-btn${primary ? ' primary' : ''}" data-mind="${esc(op)}"${off}><span>${a.icon} ${esc(a.name)}</span><small>${esc(why && op === 'talk' && !s.pending ? why : sub)}</small></button>`;
}

/** 每种心事一键能做的事（第一个是推荐的） */
const REMEDY: Record<MindKey, { ops: MindOp[]; place?: string }> = {
	homesick: { ops: ['call'] },
	lonely: { ops: ['talk'], place: '看看这里有谁可以聊' },
	stressed: { ops: ['talk'] },
};

export type WorryState = 'on' | 'soon' | 'guarded' | 'calm';
/** 心事的四种状态：现在有 / 明天可能会有 / 被好心情挡住 / 没事 */
export function worryState(x: MindSignal): WorryState {
	if (x.active) return 'on';
	if (x.relievedBy) return 'guarded';
	return x.score >= x.trigger ? 'soon' : 'calm';
}

function worryRow(s: PlayerState, x: MindSignal, actives: ActiveMoodlet[], esc: Esc): string {
	const md = mindMoodlet(x.key);
	const st = worryState(x);
	const guard = x.relievedBy ? actives.find((a) => a.def.id === x.relievedBy) : undefined;
	const why = x.key === 'stressed' ? pressureSources(s).map((p) => p.label) : [];
	const label: Record<WorryState, string> = {
		on: `现在有 · 心情 ${md.value}`,
		soon: '再这样下去，明天可能会有',
		guarded: `被「${moodletName(x.relievedBy ?? '')}」挡住了${guard ? `，还剩 ${leftLabel(guard.minutesLeft)}` : ''}`,
		calm: '没事',
	};
	const showHelp = st === 'on' || st === 'soon';
	const r = REMEDY[x.key];
	const acts = showHelp
		? `<div class="worry-acts">${r.ops.map((op, i) => mindButton(s, op, esc, i === 0 && st === 'on' && (x.key !== 'lonely' || hasConfidant(s)))).join('')}${r.place ? `<button class="mind-btn" data-tab="place"><span>${esc(r.place)}</span><small>今天页 · 和本地人聊天、帮忙</small></button>` : ''}</div>`
		: '';
	return `<div class="worry ${st}"><div class="worry-head"><span class="worry-name">${md.icon} ${esc(md.name)}</span><span class="worry-tag">${esc(label[st])}</span></div>${why.length && st !== 'calm' ? `<small class="worry-why">原因：${esc(why.join('、'))}</small>` : ''}${showHelp ? `<small class="worry-tip">${esc(MIND_TIPS[x.key])}</small>` : ''}${acts}</div>`;
}

/** 现实求助渠道：电话、短信做成能直接点的链接，平时收起，低谷期展开 */
export function helpHtml(open: boolean, esc: Esc = escHtml): string {
	const items = HELP_LINES.map((h) => {
		const links = [
			...(h.tel ?? []).map((n) => `<a class="help-call" href="tel:${esc(n.replace(/\s/g, ''))}">打 ${esc(n)}</a>`),
			...(h.sms ? [`<a class="help-call" href="sms:${esc(h.sms.replace(/\s/g, ''))}">发短信 ${esc(h.sms)}</a>`] : []),
		].join('');
		return `<li><b>${esc(h.name)}</b><span class="help-desc">${esc(h.desc)}</span>${links ? `<span class="help-links">${links}</span>` : ''}<small>来源：<a href="${esc(h.url)}" target="_blank" rel="noopener noreferrer">${esc(new URL(h.url).hostname)}</a></small></li>`;
	}).join('');
	return `<details class="help"${open ? ' open' : ''}><summary>${lu('life-buoy')}现实中也觉得撑不住？</summary><p>游戏里的心情只是数字。现实里如果一直低落、焦虑，可以找下面的服务聊聊，也可以找学校的辅导服务（counselling）或家庭医生（GP）。</p><ul>${items}</ul></details>`;
}

/** 整张心情卡 */
export function moodCardHtml(s: PlayerState, esc: Esc = escHtml): string {
	const mb = moodBreakdown(s);
	const m = mb.total;
	const tier = moodTier(m);
	const nt = nextTier(m);
	const sig = mindSignals(s);
	const actives = activeMoodlets(s);
	const spell = lowSpell(s);
	const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
	const rows = [
		`<div class="mood-row"><span>生活需求<small>最低的一项会拉低整体</small></span><b>${mb.needs}</b></div>`,
		mb.traits ? `<div class="mood-row"><span>性格特质</span><b class="${mb.traits > 0 ? 'up' : 'down'}">${sign(mb.traits)}</b></div>` : '',
		mb.home ? `<div class="mood-row"><span>住处</span><b class="up">+${mb.home}</b></div>` : '',
		...mb.moodlets.map((x) => `<div class="mood-row"><span>${x.def.icon} ${esc(x.def.name)}<small>还剩 ${leftLabel(x.minutesLeft)}</small></span><b class="${x.def.value > 0 ? 'up' : 'down'}">${sign(x.def.value)}</b></div>`),
	].join('');
	const worried = sig.filter((x) => worryState(x) === 'on').length;
	const lead = spell
		? `<div class="mood-lead low"><b>已经连续 ${s.mind.low} 天心情低落了。</b><span>不用一下子全好起来。先吃饱、睡好，再挑一件下面的小事做。</span></div>`
		: worried
			? `<div class="mood-lead"><b>有 ${worried} 件心事压着。</b><span>下面每一件都有一键能做的事。</span></div>`
			: '';
	const order = [...sig].sort((a, b) => ['on', 'soon', 'guarded', 'calm'].indexOf(worryState(a)) - ['on', 'soon', 'guarded', 'calm'].indexOf(worryState(b)));
	const allCalm = order.every((x) => worryState(x) === 'calm');
	// 心事行里已经有按钮（现在有 / 明天可能有）就不在下面再放一遍
	const rowHasActs = order.some((x) => ['on', 'soon'].includes(worryState(x)));
	return `<div class="card mood-card" id="mood-card"><h3>${lu('heart')}心情 ${m} · ${esc(tier.name)}<span class="mood-check">检定 ${tier.check >= 0 ? '+' : '−'}${Math.abs(tier.check)}</span></h3>
		${moodGauge(m)}
		<p class="mood-next">${nt ? `再 +${nt.need} 到「${esc(nt.name)}」，检定 ${nt.check >= 0 ? '+' : '−'}${Math.abs(nt.check)}` : '状态正好，保持住就行'}</p>
		${lead}
		<h4 class="mood-sub">心事<small>每天过了午夜看一次</small></h4>
		${allCalm ? `<p class="worry-calm">${lu('circle-check')}孤单、想家、压力都没有。</p>` : order.map((x) => worryRow(s, x, actives, esc)).join('')}
		<details class="mood-why"${mb.moodlets.length ? '' : ' open'}><summary>心情 ${m} 是怎么来的</summary><div>${rows}</div>${mb.moodlets.length ? '' : '<p>好好吃一顿、睡个好觉、完成心愿、去新地方，都会留下几小时到几天的好心情。</p>'}</details>
		${rowHasActs ? '' : `<div class="worry-acts quiet">${(Object.keys(MIND_ACTS) as MindOp[]).map((op) => mindButton(s, op, esc)).join('')}</div>`}
		${helpHtml(spell, esc)}
	</div>`;
}

/** 顶栏心情签：档位颜色 + 有心事时的小圆点 + 读屏念的一整句 */
export function moodChip(s: PlayerState, m: number): { cls: string; text: string; aria: string; dot: boolean } {
	const tier = moodTier(m);
	const on = mindSignals(s).filter((x) => x.active).map((x) => mindMoodlet(x.key).name);
	const cls = m < MOOD_STOPS[0] ? ' low' : m < MOOD_STOPS[1] ? ' mid' : '';
	const aria = `心情 ${tier.name} ${m}${on.length ? `，有心事：${on.join('、')}` : ''}。点开看心情的来源${on.length ? '和缓解办法' : ''}`;
	return { cls, text: `心情 ${tier.name} ${m}`, aria, dot: on.length > 0 };
}

/** 这个动作之后新冒出来的心事（动作前没有、动作后生效的） */
export function newWorries(before: PlayerState, after: PlayerState): MindKey[] {
	const had = new Set(activeMoodlets(before).map((a) => a.def.id));
	const now = new Set(activeMoodlets(after).map((a) => a.def.id));
	return MIND_SIGNALS.filter((d) => now.has(d.moodlet) && !had.has(d.moodlet)).map((d) => d.key);
}

/** 新心事的轻提示（只是一句话，不弹窗）：说清是什么、去哪里缓解 */
export function worryNudge(keys: MindKey[]): string {
	if (!keys.length) return '';
	const names = keys.map((k) => `${mindMoodlet(k).icon} ${mindMoodlet(k).name}`).join('、');
	return `${names}。点顶上的心情签，有一键能做的缓解办法`;
}

/** 新的一天低落天数刚到门槛（第一次进入低谷期）：页面据此温和地提醒一次 */
export const enteredLowSpell = (before: PlayerState, after: PlayerState) => after.mind.low >= MIND.helpAfter && before.mind.low < MIND.helpAfter;
