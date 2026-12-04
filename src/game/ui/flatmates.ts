// 住处卡片里的「室友」一块：只拼 HTML，不改状态。所有插值经过页面传进来的 esc()。
// v123 体验改版：要你拿主意的事放最前面，按钮写清代价和后果，数字换成人话；规则不变（docs/earth-game/flatmates.md §14）。
import { activeMates, avgVibe, choreDone, dutyFor, flatAuto, flatBeds, flatCandidates, flatChoiceBlocked, flatText, getFlatEvent, getFlatmate, newMate, rentShare, subletDays, subletIncome } from '../core/flatmates.ts';
import { choreBlocked, subletBlocked } from '../core/flat-actions.ts';
import { FLAT_RULES, type FlatChoice, type FlatmateDef } from '../data/flatmates.ts';
import { MOODLETS } from '../data/moodlets.ts';
import { NEED_META } from '../core/character.ts';
import { dayOf } from '../core/time.ts';
import type { Flatmate, PlayerState } from '../core/types.ts';

type Esc = (v: unknown) => string;

/** 关系分数的一句话 */
export function vibeLabel(v: number): string {
	return v >= 60 ? '处得很好' : v >= 20 ? '相处不错' : v > -20 ? '还算客气' : v > FLAT_RULES.leaveBelow ? '有点僵' : '快住不下去了';
}

/** 关系分数的表情（和 vibeLabel 同一套分档） */
export function vibeFace(v: number): string {
	return v >= 60 ? '😄' : v >= 20 ? '🙂' : v > -20 ? '😐' : v > FLAT_RULES.leaveBelow ? '😬' : '😤';
}

/** 卫生的一句话 */
export const cleanLabel = (c: number) => (c >= 70 ? '干净' : c >= FLAT_RULES.messyBelow ? '还行' : '乱糟糟');

/** 性格标签：只写有特点的维度，一般的不写 */
export function traitTags(def: FlatmateDef): string[] {
	return [
		def.tidy === 2 ? '爱干净' : def.tidy === 0 ? '不爱收拾' : '',
		def.noise === 2 ? '爱热闹' : def.noise === 0 ? '安静' : '',
		def.borrow === 2 ? '常借东西' : def.borrow === 1 ? '手头偶尔紧' : '',
		def.warm === 2 ? '热心肠' : def.warm === 0 ? '话不多' : '',
	].filter(Boolean);
}

const pills = (tags: string[], esc: Esc) => (tags.length ? `<span class="pills" style="margin-top:4px">${tags.map((t) => `<span class="pill">${esc(t)}</span>`).join('')}</span>` : '');

/** 换一份室友名单时你那份房租（用浅拷贝现算，和结算同一个函数） */
const shareWith = (s: PlayerState, mates: Flatmate[]) => rentShare({ ...s, flatshare: { ...s.flatshare, mates } });

/** 事件还剩几天作废（0 表示下次睡觉或结算就作废） */
export function eventDaysLeft(s: PlayerState): number {
	const ev = s.flatshare.ev;
	return ev ? Math.max(0, ev.day + FLAT_RULES.eventExpireDays - dayOf(s.clock)) : 0;
}

/** 事件选项的后果预告：花多少时间和钱、需求和家里卫生怎么变、TA 高不高兴。关系只给方向，不给分数 */
export function choiceHint(c: FlatChoice): string {
	const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);
	const parts: string[] = [];
	if (c.minutes) parts.push(`${c.minutes} 分钟`);
	if (c.cost) parts.push(`花 $${c.cost}`);
	if (c.lend) parts.push(`借出 $${c.lend}，结算日看 TA 还不还`);
	for (const [k, v] of Object.entries(c.needs ?? {})) if (v) parts.push(`${NEED_META[k]?.name ?? k} ${sign(v)}`);
	if (c.clean) parts.push(c.clean > 0 ? `家里干净一点` : `家里更乱一点`);
	const mood = c.moodlet && MOODLETS.find((m) => m.id === c.moodlet);
	if (mood) parts.push(`「${mood.name}」`);
	parts.push(c.vibe >= 5 ? 'TA 会很高兴' : c.vibe > 0 ? 'TA 会高兴一点' : c.vibe <= -4 ? 'TA 会不高兴' : c.vibe < 0 ? 'TA 会有点不舒服' : 'TA 不会在意');
	return parts.join(' · ');
}

/** 请室友搬走前的确认文字：写清是谁、哪天走、关系和房租怎么变 */
export function askOutConfirm(s: PlayerState, mateId: string): string {
	const def = getFlatmate(mateId);
	const name = def?.name ?? '这位室友';
	const now = rentShare(s);
	const after = shareWith(s, s.flatshare.mates.filter((m) => m.id !== mateId));
	return `请${name}搬走？\nTA 会在 7 天后搬走，你们的关系会变差。\nTA 走后你每周那份房租从 $${now} 变成 $${after}。`;
}

/** 「在这里 · 住处」那一行的摘要：要你处理的排前面。不含名字，页面直接拼接 */
export function flatSummary(s: PlayerState): string[] {
	if (!s.home || s.home.owned) return [];
	const here = s.home.loc === s.loc;
	const f = s.flatshare;
	const mates = activeMates(s);
	return [
		f.ev ? (here && !f.sublet ? '室友有事找你' : '室友有事找你（回家处理）') : '',
		mates.length && !f.sublet && dutyFor(s) === 'me' && !choreDone(s) ? '这周轮到你值日' : '',
		mates.length ? `${mates.length} 位室友` : '',
		f.sublet ? '转租中' : '',
	].filter(Boolean);
}

/** 待处理的室友事件：放在最前面；选项写成整行按钮，下面一行是后果 */
function eventBlock(s: PlayerState, esc: Esc, here: boolean): string {
	const f = s.flatshare;
	const ev = f.ev && getFlatEvent(f.ev.id);
	if (!f.ev || !ev) return '';
	const mate = f.ev.mate;
	const left = eventDaysLeft(s);
	const when = left > 0 ? `还有 ${left} 天，不理会的话 TA 会有点不高兴` : '再不理会就作废了，TA 会有点不高兴';
	if (!here) return `<div class="row" style="margin-top:8px"><span class="ico" aria-hidden="true">${esc(ev.icon)}</span><span class="body">室友有事找你：${esc(ev.title)}<small>${esc(`${f.sublet ? '收回房间后才能处理' : '回到住处才能处理'} · ${when}`)}</small></span></div>`;
	const btns = ev.choices.map((c, i) => {
		const why = flatChoiceBlocked(s, c);
		return `<button class="row" style="margin-top:6px" data-flat="resolve" data-flat-choice="${i}" ${why ? 'disabled' : ''}><span class="body">${esc(flatText(c.label, mate))}<small>${esc(why ?? choiceHint(c))}</small></span></button>`;
	}).join('');
	return `<div style="margin-top:10px" role="group" aria-label="${esc(`室友的事：${ev.title}`)}"><p><b>${esc(ev.icon)} ${esc(ev.title)}</b> ${esc(flatText(ev.text, mate))}</p>${btns}<p class="muted" style="margin-top:4px">${esc(when)}。</p></div>`;
}

/** 家里卫生和值日 */
function choreBlock(s: PlayerState, esc: Esc): string {
	const f = s.flatshare;
	const duty = dutyFor(s);
	const daysLeft = Math.max(0, s.nextWeek - dayOf(s.clock));
	const mine = duty === 'me';
	const done = choreDone(s);
	const dutyText = mine
		? done ? '这周轮到你值日，已经做过了' : `这周轮到你值日，还没做（${daysLeft ? `还有 ${daysLeft} 天` : '今天结算'}）；不做室友们会有意见`
		: `这周轮到${getFlatmate(duty)?.name ?? '室友'}值日`;
	const why = choreBlocked(s);
	const level = f.clean < FLAT_RULES.messyBelow ? 'low' : f.clean < 70 ? 'mid' : '';
	const messy = f.clean < FLAT_RULES.messyBelow ? ' · 太乱了：睡觉少恢复清洁，心情也差一点' : '';
	const btnNote = why === '家里已经很干净了' ? '' : why ? `<p style="margin-top:4px">${esc(why)}</p>` : '';
	return `<div class="row" style="margin-top:8px"><span class="ico" aria-hidden="true">🧹</span><span class="body">家里${esc(cleanLabel(f.clean))}
		<span class="bar" style="display:block" role="meter" aria-label="家里卫生" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${f.clean}"><i class="${level}" style="width:${f.clean}%"></i></span>
		<small>${esc(dutyText + messy)}</small><small>${esc(`做一次家务：${FLAT_RULES.choreMinutes} 分钟，精力 ${FLAT_RULES.choreEnergy}，卫生 +${FLAT_RULES.choreClean}`)}</small></span>
		<button ${mine && !done && !why ? 'class="primary" ' : ''}data-flat="chore" ${why ? 'disabled' : ''}>做家务</button></div>${btnNote}`;
}

/** 一位室友 */
function mateRow(s: PlayerState, m: Flatmate, esc: Esc): string {
	const def = getFlatmate(m.id);
	if (!def) return '';
	const today = dayOf(s.clock);
	const leaving = m.out !== undefined ? (m.out - today > 0 ? `还有 ${m.out - today} 天搬走` : '这两天就搬走') : '';
	const note = [`${vibeLabel(m.vibe)}`, m.owes ? `还欠你 $${m.owes}` : '', leaving].filter(Boolean).join(' · ');
	const askOut = !flatAuto(s) && m.out === undefined ? `<button data-flat="askout" data-flat-mate="${esc(m.id)}" aria-label="${esc(`请${def.name}搬走`)}">请 TA 搬走</button>` : '';
	return `<div class="row" style="margin-top:8px"><span class="ico" aria-hidden="true">${esc(def.avatar)}</span><span class="body">${esc(def.name)} <span aria-hidden="true">${vibeFace(m.vibe)}</span><small>${esc(note)}</small>${pills(traitTags(def), esc)}<small>${esc(def.bio)}</small></span>${askOut}</div>`;
}

/** 找室友：床满了只写一句话，不摆一排灰按钮；有空床时每个人写清性格和住进来后的房租 */
function findBlock(s: PlayerState, esc: Esc): string {
	const cands = flatCandidates(s);
	if (!cands.length) return '';
	const mates = s.flatshare.mates;
	const beds = flatBeds(s);
	if (mates.length + 1 >= beds) return `<p class="muted" style="margin-top:8px">${esc(`床位住满了（${beds}/${beds}）。有人搬走后可以再找室友。`)}</p>`;
	const now = rentShare(s);
	const rows = cands.map(({ def, blocked }) => {
		const after = shareWith(s, [...mates, newMate(def.id, dayOf(s.clock))]);
		const money = `住进来后你每周 $${after}（现在 $${now}，水电网也一起分）`;
		return `<div class="row" style="margin-top:8px"><span class="ico" aria-hidden="true">${esc(def.avatar)}</span><span class="body">${esc(def.name)}${pills(traitTags(def), esc)}<small>${esc(def.bio)}</small><small>${esc(blocked ?? money)}</small></span><button data-flat="invite" data-flat-mate="${esc(def.id)}" ${blocked ? 'disabled' : ''}>请 TA 住进来</button></div>`;
	}).join('');
	return `<details style="margin-top:8px"${mates.length ? '' : ' open'}><summary class="muted">${esc(`找室友 · 这周有 ${cands.length} 个人来看房 · 见面 ${FLAT_RULES.inviteMinutes} 分钟`)}</summary>${rows}<p class="muted" style="margin-top:6px">${esc('合不来可以提前一周请 TA 搬走。')}</p></details>`;
}

/**
 * 住处卡片里的室友区块。人在住处时：室友的事 → 卫生和值日 → 室友 → 找室友；不在住处或转租中时：室友的事（只提醒）+ 转租 / 收回。
 * 没有租的住处、或住处不支持合租且人在家时返回空串。
 */
export function flatHtml(s: PlayerState, esc: Esc): string {
	if (!s.home || s.home.owned) return '';
	const f = s.flatshare;
	const here = s.home.loc === s.loc && !f.sublet;
	if (!here) return eventBlock(s, esc, false) + subletRow(s, esc);
	if (flatBeds(s) <= 1) return '';
	const mates = activeMates(s);
	const share = rentShare(s);
	const head = flatAuto(s)
		? `合租房间：室友由房东安排，你付自己那间的房租 $${share}/周`
		: mates.length ? `你当二房东，房租和水电网（$${FLAT_RULES.billsWeek[s.home.type] ?? 0}/周）按人头分，你那份 $${share}/周` : `最多住 ${flatBeds(s)} 人。找个室友，房租和水电网按人头分`;
	const parts = [`<p style="margin-top:12px"><b>🏠 室友</b> <span class="muted">${esc(head)}</span></p>`, eventBlock(s, esc, true)];
	if (mates.length) {
		parts.push(choreBlock(s, esc));
		parts.push(`<p class="muted" style="margin-top:8px">${esc(`大家${vibeLabel(avgVibe(s))}${avgVibe(s) >= FLAT_RULES.harmonyAbove ? '，回家睡觉心情好' : ''}`)}</p>`);
		for (const m of mates) parts.push(mateRow(s, m, esc));
	}
	parts.push(findBlock(s, esc));
	return parts.join('');
}

/** 转租 / 收回：写清这周收回多少、自己还掏多少、收回后马上能住 */
function subletRow(s: PlayerState, esc: Esc): string {
	const on = s.flatshare.sublet;
	const why = subletBlocked(s, !on);
	if (why) return '';
	const share = rentShare(s);
	const full = Math.round(share * FLAT_RULES.subletRate);
	const text = on
		? `这周到结算日共转租 ${subletDays(s)} 天，结算时收回约 $${subletIncome(s)}（整周 $${full}）。转租期间不能回去住；收回后马上能住`
		: `出远门时把房间短期转租出去：整周收回 $${full}（你那份的 ${Math.round(FLAT_RULES.subletRate * 100)}%），按实际天数算；回来随时收回`;
	return `<div class="row" style="margin-top:8px"><span class="ico" aria-hidden="true">🔁</span><span class="body">${on ? '房间转租中' : '出远门？'}<small>${esc(text)}</small></span><button data-flat="${on ? 'unsublet' : 'sublet'}">${on ? '收回房间' : '转租'}</button></div>`;
}
