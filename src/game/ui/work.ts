// 上班这条线的界面文字（第三十一轮，docs/earth-game/work-events.md）：工作卡上「表现好的几率」、到顶后的谈薪进度、加班选项的小签。
// 只读存档、拼 HTML；所有插值都过调用方传入的 esc()。几率和结算用的是同一个函数（core/work.ts 的 shiftOdds）。
import { GOOD_BONUS, PAY_REVIEW, SHIFT_FORM } from '../data/careers.ts';
import { SKILL_META } from '../core/character.ts';
import { careerPay, certBonus, getCareer, promotionStatus } from '../core/engine.ts';
import { overtimeOf, raiseRate, raisesOf, reviewLeft, shiftOdds } from '../core/work.ts';
import type { EventChoice, GameEvent, PlayerState } from '../core/types.ts';
import { progressRow } from './growth.ts';

type Esc = (v: unknown) => string;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const signed = (name: string, n: number) => (n ? `${name} ${n > 0 ? '+' : '−'}${Math.abs(n)}` : '');

/** 「每班 $189（含证书 +15%、加薪 +4%）」 */
export function payText(s: PlayerState, careerId: string, level: number): string {
	const extra = [certBonus(s, careerId) ? `证书 +${pct(certBonus(s, careerId))}` : '', raiseRate(s, careerId) ? `加薪 +${pct(raiseRate(s, careerId))}` : ''].filter(Boolean);
	return `每班 $${careerPay(s, careerId, level)}${extra.length ? `（含${extra.join('、')}）` : ''}`;
}

/**
 * 应聘列表：现在去应聘会按哪一级录用、每班多少钱。和 engine.ts 的 applyJob 一致：做过的职业按以前做到的最高一级录用；
 * 谈成的加薪只跟着现在这份工作，换个城市应聘同一个职业也从头谈，所以工资里不含
 */
export function offerText(s: PlayerState, careerId: string): { title: string; pay: string } {
	const level = Math.max(s.careerLevels[careerId] ?? 0, s.job?.career === careerId ? s.job.level : 0);
	const levels = getCareer(careerId)!.levels;
	const top = levels.length - 1;
	return { title: levels[level].title, pay: `每班 $${careerPay({ ...s, job: null }, careerId, level)}${level < top ? `，最高可升到${levels[top].title}` : '，已是最高职位'}` };
}

/** 身体拖后腿时，先做什么能补回来；没拖后腿为空串 */
export function formTip(s: PlayerState): string {
	const todo = [s.needs.energy < 40 ? '睡一觉' : '', s.needs.hunger < SHIFT_FORM.hungryBelow ? '吃点东西' : '', s.health < 90 ? '把身体养好' : ''].filter(Boolean);
	return todo.length ? `${todo.join('、')}，几率会更高` : '';
}

/** 工作卡「上班」下面那行：现在去上班，表现好的几率和拆开的各项 */
export function shiftOddsHtml(s: PlayerState, esc: Esc): string {
	const c = s.job ? getCareer(s.job.career) : undefined;
	if (!s.job || !c) return '';
	const o = shiftOdds(s, c.skill, s.job.level);
	const parts = [`${SKILL_META[c.skill].name} ${o.skill}`, signed('特质', o.trait), signed('装备', o.item), signed('心情', o.mood), signed('身体', o.form)].filter(Boolean).join(' · ');
	const use = promotionStatus(s) ? '，攒够了能升职' : reviewLeft(s) !== null ? '，攒够了能谈加薪' : '';
	const tip = o.form < 0 ? formTip(s) : '';
	return `<p class="muted" style="margin-top:4px">${esc(`表现好的几率约 ${pct(o.p)}（奖金 +${pct(GOOD_BONUS)}${use}）：${parts}${tip ? `。${tip}` : ''}`)}</p>`;
}

/** 做到最高职位以后：谈成几次、离下次谈薪还差几个表现好的班 */
export function reviewHtml(s: PlayerState, esc: Esc): string {
	const got = raisesOf(s);
	const left = reviewLeft(s);
	const sum = got ? `，谈成过 ${got} 次加薪（每班 +${pct(got * PAY_REVIEW.step)}）` : '';
	if (left === null) return `<p>${esc(`已是最高职位${sum}${got ? '，加到头了' : ''}。`)}</p>`;
	const now = Math.max(0, PAY_REVIEW.good - left);
	return `<p>${esc(`已是最高职位${sum}。${left ? `再有 ${left} 个表现好的班，老板会找你谈薪。` : '下个班上完，老板会找你谈薪。'}`)}</p><div class="prog-3">${progressRow(`离谈薪 ${now}/${PAY_REVIEW.good}`, now, PAY_REVIEW.good, esc)}</div>`;
}

/** 谈薪弹窗里的说明：选哪一项都算谈过一次。不是谈薪的事为空串 */
export const reviewNote = (ev: GameEvent): string => (ev.shift?.review ? `选哪一项都算谈过一次：再攒 ${PAY_REVIEW.good} 个表现好的班，老板才会再找你谈。` : '');

/** 辞职、跳槽的确认框里补的一句：谈成的加薪带不走。没谈成过为空串 */
export function raiseLost(s: PlayerState): string {
	const n = raisesOf(s);
	return n ? `\n谈成的 ${n} 次加薪（每班 +${pct(n * PAY_REVIEW.step)}）也没有了，以后回来要重新谈。` : '';
}

/** 「表现好」的班次在动作前后多了还是少了（同一份工作、同一职级）；没变、升了职、换了工作为 null */
export function goodDelta(a: PlayerState, b: PlayerState): { text: string; up: boolean } | null {
	if (!a.job || !b.job || a.job.career !== b.job.career || a.job.loc !== b.job.loc || a.job.level !== b.job.level || b.job.shifts < a.job.shifts) return null;
	const d = b.job.good - a.job.good;
	return d ? { text: `表现好 ${d > 0 ? '+' : '−'}${Math.abs(d)} 班`, up: d > 0 } : null;
}

/** 选项上的加班小签：加几个小时、大约拿多少（没扣税）。选了一定会加班的才写 */
export function overtimePill(s: PlayerState, c: EventChoice, esc: Esc): string {
	const min = c.ok.job?.overtime;
	const ot = min ? overtimeOf(s, min, careerPay) : null;
	return ot ? `<span class="pill">${esc(`加班 ${Math.round(ot.minutes / 6) / 10} 小时 · 加班费 $${ot.pay}`)}</span>` : '';
}
