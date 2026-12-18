// 「运动」卡（今天页）：各项准备度、本区域 28 天内的比赛、俱乐部、最近成绩。
// 只拼 HTML，不改存档；所有文字插值经过调用方传入的 esc()。规则见 core/sports.ts。
// v157 体验改版：每场比赛拆成「时间 / 地点 / 距离 / 发令 / 报名费」几块小标签，
// 不能报名、不能参赛的原因直接写在按钮下面（手机上 disabled 按钮的 title 看不到），
// 并给出下一步能点的按钮：这里能练的项目「去练」、不在举办地时「怎么去」。
import type { PlayerState, Region } from '../core/types.ts';
import { activitiesAt, getLocation } from '../core/engine.ts';
import { clubBonusFor, clubRenewBlocked, clubSessionBlocked, clubsAt, entryFee, fmtSecs, formOf, getClub, getRace, getSport, raceOdds, racesSoon, type RaceOffer } from '../core/sports.ts';
import { dateLabel, dayOf, hourOf, hoursLabel } from '../core/time.ts';
import { MEDALS, SPORT_RULES, SPORTS, type SportId } from '../data/sports.ts';
import { progressRow } from './growth.ts';

type Esc = (s: unknown) => string;

const whenLabel = (startsIn: number) => (startsIn === 0 ? '今天' : startsIn === 1 ? '明天' : `${startsIn} 天后`);

/** 今天这一届已经过了发令时段、又没比：错过了（引擎照旧算「今天」，卡片要说清楚） */
// 报了名又因风浪取消的不算错过：点「参赛」退报名费，全天都能点（见 core/sports.ts raceProblem）
const missed = (s: PlayerState, o: RaceOffer) => o.startsIn === 0 && !o.done && hourOf(s.clock) >= o.race.start[1] && !(o.entered && o.raceBlocked?.includes('取消'));

/** 下一场还赶得上的比赛（比过的、今天错过的不算）；地点抽屉的摘要和卡片标题都用它 */
export function nextRace(s: PlayerState, region: Region): RaceOffer | undefined {
	return racesSoon(s, region).find((o) => !o.done && !missed(s, o));
}

/** 卡片 / 抽屉摘要的一句话：下一场比赛是什么、哪天、报没报名 */
export function sportsSummary(s: PlayerState, region: Region): string {
	const o = nextRace(s, region);
	if (!o) return '';
	return `下一场：${o.race.name} · ${whenLabel(o.startsIn)}${o.entered ? '（已报名）' : ''}`;
}

/** 这里现在能做、属于这项运动的活动（「去练」按钮用） */
function trainHere(s: PlayerState, region: Region): Map<SportId, { id: string; name: string; cost: number }> {
	const open = activitiesAt(s, region).filter((x) => !x.blocked);
	const out = new Map<SportId, { id: string; name: string; cost: number }>();
	for (const sp of SPORTS) {
		const hit = open.find((x) => sp.acts.includes(x.act.id));
		if (hit) out.set(sp.id, { id: hit.act.id, name: hit.act.name, cost: Math.max(0, -(hit.act.fx.cash ?? 0)) });
	}
	return out;
}

export function sportsCard(s: PlayerState, region: Region, esc: Esc): string {
	const soon = racesSoon(s, region);
	const clubsHere = clubsAt(s);
	const club = s.sport.club;
	const clubDef = club ? getClub(club.id) : undefined;
	const results = s.sport.results.slice(0, 5);
	const forms = SPORTS.map((sp) => ({ sp, v: Math.round(formOf(s, sp.id)) })).filter((x) => x.v > 0 || s.sport.total[x.sp.id]);
	if (!soon.length && !clubsHere.length && !clubDef && !results.length && !forms.length) return '';
	const today = dayOf(s.clock);
	const locName = (id: string) => getLocation(region, id)?.name ?? id;
	const here = trainHere(s, region);
	const btn = (op: string, id: string, label: string, blocked?: string, cost = 0) => `<button data-sport="${op}" data-sport-id="${esc(id)}" data-cash-cost="${cost}" data-cash-label="${esc(label)}"${blocked ? ` disabled title="${esc(blocked)}"` : ''}>${esc(label)}</button>`;
	const trainBtn = (sport: SportId, label?: string) => {
		const t = here.get(sport);
		return t ? `<button data-act="${esc(t.id)}">${esc(label ?? `去练：${t.name}`)}${t.cost ? ` · $${t.cost}` : ''}</button>` : '';
	};
	const chip = (text: string) => `<span class="chip">${esc(text)}</span>`;
	const hint = (text: string) => (text ? `<p class="muted" style="margin-top:4px">${esc(text)}</p>` : '');

	// ---------- 准备度 ----------
	const trainable = SPORTS.filter((sp) => here.has(sp.id));
	const formHtml = (forms.length
		? `<div class="prog-3">${forms.map(({ sp, v }) => progressRow(`${sp.icon} ${sp.name} ${v}/${SPORT_RULES.formMax}`, v, SPORT_RULES.formMax, esc)).join('')}</div>`
		: '<p>还没开始练。跑步、游泳、健身、冲浪、骑车都会攒准备度，比赛时用得上。</p>')
		+ (trainable.length ? `<p style="margin-top:8px">在${esc(locName(s.loc))}现在能练：</p><div class="inline" style="margin-top:4px">${trainable.map((sp) => trainBtn(sp.id, `${sp.icon} ${here.get(sp.id)!.name}`)).join('')}</div>` : '');

	// ---------- 比赛 ----------
	const raceRows = soon.map((o) => {
		const r = o.race;
		const sp = getSport(r.sport);
		const form = Math.round(formOf(s, r.sport));
		const venues = r.locs.filter((l) => getLocation(region, l));
		const atVenue = r.locs.includes(s.loc);
		const where = venues.length > 1 ? `${venues.slice(0, 2).map(locName).join('、')}${venues.length > 2 ? '等' : ''}` : locName(venues[0] ?? r.locs[0]);
		const lateFee = entryFee(r, 0);
		const chips = [
			`${whenLabel(o.startsIn)}${o.startsIn > 1 ? `（${dateLabel((today + o.startsIn) * 1440)}）` : ''}`,
			`📍 ${where}`,
			r.km ? `${r.km} 公里` : '分轮次打分',
			`发令 ${hoursLabel(r.start)}`,
			r.fee ? `💵 报名费 $${o.fee}${o.startsIn === 0 ? '（现场价）' : ''}` : '💵 免费',
		].map(chip).join('');
		const odds = raceOdds(s, r);
		const gone = missed(s, o);
		const tag = o.done ? '已比过' : gone ? '错过了' : o.entered ? '已报名' : o.startsIn === 0 ? '今天开赛' : '';
		// 下一步：一句人话 + 能点的按钮
		let next = '';
		const buttons: string[] = [];
		if (o.done) next = '这一届已经比过了，成绩在下面。';
		else if (gone) next = `今天 ${hoursLabel(r.start)} 已经发令，这一届错过了。${r.weekday !== undefined ? '下周同一天还有。' : ''}`;
		else if (o.startsIn === 0) {
			if (o.raceBlocked) {
				next = `还不能参赛：${o.raceBlocked}。`;
				if (r.fee > 0 && !o.entered && !o.enterBlocked) next += `现在现场报名 $${o.fee}。`;
			} else next = '一切就绪，现在就能参赛。';
		} else if (r.fee > 0 && !o.entered) {
			next = o.enterBlocked ? `还不能报名：${o.enterBlocked}。` : lateFee > r.fee ? `现在报名 $${r.fee}，比赛当天现场报名要 $${lateFee}。` : `报名 $${r.fee}。`;
		} else if (o.entered) next = `比赛那天 ${hoursLabel(r.start)} 到${where}参赛。`;
		else next = `免费，不用报名，${whenLabel(o.startsIn)} ${hoursLabel(r.start)} 到${where}就能跑。`;
		if (!o.done && !gone) {
			if (r.fee > 0 && !o.entered) buttons.push(btn('enter', r.id, `报名 $${o.fee}`, o.enterBlocked, o.fee));
			if (o.startsIn === 0) buttons.push(btn('race', r.id, '参赛', o.raceBlocked));
			if (!atVenue && venues[0] && o.startsIn <= 1) buttons.push(`<button data-loc="${esc(venues[0])}">怎么去${esc(locName(venues[0]))}</button>`);
			if (form < SPORT_RULES.formMax * 0.6) buttons.push(trainBtn(r.sport));
		}
		const formLine = o.done || gone ? '' : `你的${sp?.name ?? ''}准备度 ${form}/${SPORT_RULES.formMax} · 完赛把握约 ${odds.finish}% · 上领奖台约 ${odds.podium}%`;
		const ref = r.ref ? `参照：${r.ref.name}（${r.ref.date}，${r.ref.status}）` : '';
		const info = `<details style="margin-top:4px"><summary class="muted">赛事资料</summary><p class="muted">${esc(r.desc)}${ref ? `<br>${esc(ref)}` : ''}</p></details>`;
		return `<div class="sport-race" style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line)">
			<div class="row"><span class="ico">${r.icon}</span><span class="body"><b>${esc(r.name)}</b>${tag ? ` <span class="pill${o.entered && !o.done ? ' up' : ''}">${esc(tag)}</span>` : ''}${formLine ? `<small>${esc(formLine)}</small>` : ''}</span></div>
			<div class="inline" style="margin-top:6px;flex-wrap:wrap;gap:4px">${chips}</div>
			${hint(next)}
			${buttons.filter(Boolean).length ? `<div class="inline" style="margin-top:6px">${buttons.join('')}</div>` : ''}
			${info}</div>`;
	}).join('');
	const racesHtml = soon.length ? `<h4 style="margin-top:12px">比赛</h4>${raceRows}` : '';

	// ---------- 俱乐部 ----------
	let clubHtml = '';
	if (clubDef && club) {
		const left = club.until - today;
		const why = clubSessionBlocked(s, region);
		const bonus = clubBonusFor(s, clubDef.sport);
		const trainedToday = club.last === today;
		const renewWhy = clubRenewBlocked(s, clubDef.id) ?? (s.cash < clubDef.fee ? '钱不够' : undefined);
		const state = left <= 0 ? '会费已到期，续费才能上训练课' : left <= 3 ? `会员还剩 ${left} 天，快到期了` : `会员还剩 ${left} 天`;
		clubHtml = `<h4 style="margin-top:12px">俱乐部</h4>
			<div class="row"><span class="ico">${clubDef.icon}</span><span class="body"><b>${esc(clubDef.name)}</b>${trainedToday ? ' <span class="pill up">今天练过</span>' : ''}<small>${esc(`${state} · 训练课 ${hoursLabel(clubDef.meet)} 在${locName(clubDef.loc)}`)}</small></span></div>
			<p class="muted" style="margin-top:4px">队友：${clubDef.mates.map((m) => `${m.icon} ${esc(m.name)}`).join('、')}${bonus ? esc(` · 最近一起练过，${getSport(clubDef.sport)?.name ?? ''}比赛 +${bonus}`) : ''}</p>
			<div class="inline" style="margin-top:6px">${btn('club', clubDef.id, '上训练课', why)}${clubDef.loc === s.loc ? btn('join', clubDef.id, `续费 $${clubDef.fee}`, renewWhy, clubDef.fee) : ''}${why && clubDef.loc !== s.loc ? `<button data-loc="${esc(clubDef.loc)}">怎么去${esc(locName(clubDef.loc))}</button>` : ''}${btn('quit', clubDef.id, '退出')}</div>
			${why && !trainedToday ? hint(`还不能上训练课：${why}`) : ''}${clubDef.loc === s.loc && renewWhy ? hint(`续费：${renewWhy}`) : ''}`;
	}
	const joinable = clubsHere.filter((c) => c.id !== club?.id);
	if (joinable.length) {
		clubHtml += `${clubDef ? '' : '<h4 style="margin-top:12px">俱乐部</h4>'}<p class="muted" style="margin-top:6px">${esc(`${locName(s.loc)}的俱乐部：入会后每天能上一次训练课，和队友一起练，同项目比赛加分。`)}</p>`;
		clubHtml += joinable.map((c) => `<div class="row" style="margin-top:8px"><span class="ico">${c.icon}</span><span class="body">${esc(c.name)} · $${c.fee}/${SPORT_RULES.clubDays} 天<small>${esc(`${getSport(c.sport)?.name ?? ''} · 训练课 ${hoursLabel(c.meet)} · ${c.desc}${clubDef ? ` 加入后会退出${clubDef.name}，原会费不退。` : ''}`)}</small></span>${btn('join', c.id, clubDef ? '换到这家' : '加入', s.cash < c.fee ? `会费 $${c.fee}，钱不够` : undefined, c.fee)}</div>`).join('');
	}

	// ---------- 最近成绩 ----------
	const resHtml = results.length
		? `<h4 style="margin-top:12px">最近成绩</h4>${results.map((x) => {
			const name = getRace(x.race)?.name ?? x.race;
			const pb = x.secs > 0 && s.sport.pb[x.race] === x.secs;
			const detail = x.secs ? `${fmtSecs(x.secs)} · 第 ${x.place.toLocaleString('en-US')} 名` : '未完赛';
			return `<div class="row" style="margin-top:6px"><span class="ico">${MEDALS[x.medal].icon}</span><span class="body">${esc(name)}${pb ? ' <span class="pill up">个人最好</span>' : ''}<small>${esc(`${dateLabel(x.day * 1440)} · ${detail}`)}</small></span></div>`;
		}).join('')}`
		: '';

	const rules = `<details style="margin-top:12px"><summary class="muted">准备度怎么算</summary><p class="muted">${esc(`每练一次加准备度，歇 ${SPORT_RULES.graceDays} 天后每天掉 ${SPORT_RULES.decayPerDay}。比赛时准备度 × ${SPORT_RULES.formWeight} 加进检定分，再加相关技能和俱乐部队友的加成。`)}</p></details>`;
	const summary = sportsSummary(s, region);
	const open = soon.some((o) => o.startsIn === 0 && !o.done && !missed(s, o)) ? ' open' : '';
	return `<details class="card"${open}><summary><h3 style="display:inline">🏅 运动和比赛</h3> <span class="muted">${esc(summary)}</span></summary>
		${formHtml}${racesHtml}${clubHtml}${resHtml}${rules}</details>`;
}
