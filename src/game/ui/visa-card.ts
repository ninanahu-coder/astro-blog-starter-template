// 「我」页的签证卡片（第 43 批；v135 重排成「状态 → 路线进度 → 下一步 → 全部路线」）：纯函数，返回 HTML 字符串，所有插值都过 esc()。页面和测试共用。
import { visaCourse } from '../core/visa.ts';
import { daysLeft, degreeOf, ieltsAt, getVisaKind, routeChecklist, whmAreasAt, whmCounts, whmNeed, whmOf, whmOpen, whmLapseOk, visaAge, visaExperienceDays, visaGrantPreview, visaKindNow, visaOptions, visaPoints, years, type CheckItem, type RouteOffer } from '../core/immigration.ts';
import { dayOf } from '../core/time.ts';
import { getCareer } from '../core/engine.ts';
import { OCCUPATIONS, SELF_EMPLOY_NOTE, VISA_DISCLAIMER, VISA_RULES, VISA_SOURCE, WHM_AREA_LABEL, WHM_RULES, WHM_WORK_AREAS, WHM_WORK_LABEL, type VisaKind, type VisaRoute, type WhmWork } from '../data/visas.ts';
import type { PlayerState, Region } from '../core/types.ts';

export const escHtml = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** 界面用的阈值（只影响显示）：剩这么多天起状态变黄，「下一步」先提醒续签 */
export const VISA_UI = { soonDays: 30 };

/** 「下一步」挑路线的顺序：越靠前越先推荐（离永居越近的越前）；续读硕士只在过期或快到期时才推荐 */
export const ROUTE_PRIORITY: VisaRoute[] = ['ens', 'skilled', 'state', 'regionalPr', 'regional', 'sponsored', 'whm', 'graduate2', 'graduate', 'studentExt', 'student', 'studentWhm'];

/**
 * 申请这条路线会不会丢掉在读的课程（v120）：core/immigration.ts 的 applyVisa 里，除了续读硕士和延期续签，换任何签证都会把 visa.course 清空，
 * 学历拿不到（差一次课也一样）。会丢就返回提醒文字，不会丢返回 undefined。只是提醒，不改规则。
 * 第二十六轮 U2：毕业看课次，不再看结课日；课次上满、学历已经记下的（certs 里有）清掉也不少什么。
 * 不替调用方判断这条路线点不点得了：卡片只在能申请的行上调用。
 */
export function courseLossNote(s: PlayerState, routeId: string): string | undefined {
	if (routeId === 'studentExt') return undefined; // 延期保留原课程和已上的课次
	const c = visaCourse(s);
	if (!c || c.left === 0) return undefined;
	return `现在申请会退学：在读的${s.visa.course!.award === 'master' ? '硕士' : '本科'}作废，拿不到学历（还差 ${c.left} 次课）`;
}

export type VisaTone = 'ok' | 'soon' | 'bad' | 'pr';

/** 状态的颜色档和一句话 */
export function visaStatus(s: PlayerState): { tone: VisaTone; text: string } {
	const kind = visaKindNow(s);
	const left = daysLeft(s);
	if (kind === 'pr') return { tone: 'pr', text: '永久居民' };
	if (kind === 'expired') return { tone: 'bad', text: '已过期' };
	if (left === null) return { tone: 'ok', text: '' };
	if (left <= VISA_RULES.warnDays) return { tone: 'bad', text: left === 0 ? '今天到期' : `${left} 天后到期` };
	return { tone: left <= VISA_UI.soonDays ? 'soon' : 'ok', text: `还剩 ${left} 天` };
}

/** 路线上的四站 */
export const VISA_PATH: { label: string; sub: string; kinds: VisaKind[] }[] = [
	{ label: '学生签', sub: '500', kinds: ['student'] },
	{ label: '毕业生签', sub: '485', kinds: ['graduate', 'graduate2'] },
	{ label: '工作签', sub: '482 / 491', kinds: ['sponsored', 'regional'] },
	{ label: '永居', sub: 'PR', kinds: ['pr'] },
];

export type PathState = 'done' | 'now' | 'skip' | 'todo';

/** 背包客（打工度假签证出身，第二十六轮 U8）的路线：第一年 → 续签 → 工作签 → 永居 */
export const WHM_PATH: { label: string; sub: string; kinds: VisaKind[] }[] = [
	{ label: '打工度假', sub: '462 第一年', kinds: ['whm'] },
	{ label: '续签', sub: '第二、三年', kinds: ['whm'] },
	{ label: '工作签', sub: '482 / 491', kinds: ['sponsored', 'regional'] },
	{ label: '永居', sub: 'PR', kinds: ['pr'] },
];

/** 走的是不是背包客那条路线：拿过打工度假签证、没拿过学生签证 */
const onWhmPath = (s: PlayerState) => (s.visa.had.includes('whm') || s.visa.kind === 'whm') && !s.visa.had.includes('student');

/** 四站各自的状态。done：走过；now：现在在这（过期时停在最后拿过的那一站）；skip：没走这一站就到了后面；todo：还没到 */
export function visaPathSteps(s: PlayerState): { label: string; sub: string; state: PathState }[] {
	const kind = visaKindNow(s);
	if (onWhmPath(s)) {
		// 打工度假两站都是 whm：按第几年分（第二、三年在「续签」）；过期停在最后拿过的那一站
		const y = whmOf(s).year;
		const later = s.visa.had.includes('pr') ? 3 : s.visa.had.some((k) => k === 'sponsored' || k === 'regional') ? 2 : -1;
		const at = kind === 'whm' ? (y >= 2 ? 1 : 0) : kind === 'expired' ? Math.max(later, y >= 2 ? 1 : 0) : Math.max(0, WHM_PATH.findIndex((p, i) => i >= 2 && p.kinds.includes(kind)));
		return WHM_PATH.map((p, i) => ({
			label: p.label, sub: p.sub,
			state: i === at ? 'now' : i > at ? 'todo' : i === 0 || (i === 1 && y >= 2) || (i === 2 && later >= 2) ? 'done' : 'skip',
		}));
	}
	const had = new Set<VisaKind>([...s.visa.had, s.visa.kind]);
	const at = kind === 'expired'
		? VISA_PATH.reduce((best, p, i) => (p.kinds.some((k) => had.has(k)) ? i : best), 0)
		: Math.max(0, VISA_PATH.findIndex((p) => p.kinds.includes(kind)));
	return VISA_PATH.map((p, i) => ({
		label: p.label, sub: p.sub,
		state: i === at ? 'now' : i > at ? 'todo' : p.kinds.some((k) => had.has(k)) ? 'done' : 'skip',
	}));
}

export interface NextStep {
	/** go：现在就能申请；cash：条件够了只差钱；near：离得最近的路线还差几项；done：走完了；none：没有路线可走 */
	kind: 'go' | 'cash' | 'near' | 'done' | 'none';
	route?: RouteOffer;
	/** near 时没满足的条件 */
	missing?: CheckItem[];
	/** 签证快到期或已过期时的一句提醒 */
	urgent?: string;
}

/** 推荐的下一步（纯函数，只看状态，不改规则） */
export function visaNextStep(s: PlayerState, region: Region): NextStep {
	const kind = visaKindNow(s);
	if (kind === 'none') return { kind: 'none' };
	if (kind === 'pr') return { kind: 'done' };
	const left = daysLeft(s);
	const hurry = kind === 'expired' || (left !== null && left <= VISA_UI.soonDays);
	// 打工度假签证（第二十六轮 U8）：续签看指定工作天数，没有「续读硕士」这条退路
	const w = whmOf(s);
	const whmTip = whmOpen(s) && w.year < WHM_RULES.maxYears
		? (w.days >= whmNeed(w.year) ? '指定工作天数够了，可以续签打工度假签证。' : `续签打工度假签证还差 ${whmNeed(w.year) - w.days} 天指定工作（偏远地区的农场、工地等），也可以找雇主担保（482）。`)
		: '趁现在申请下一步。';
	const lapse = whmOpen(s) ? WHM_RULES.lapseDays - (dayOf(s.clock) - w.end) : -1;
	const urgent = kind === 'expired' ? `签证已过期，不能上班和打零工。${lapse >= 0 ? `打工度假签证过期 ${WHM_RULES.lapseDays} 天内还能直接申请雇主担保（482）、偏远地区（491）或读书的学生签证（500），${lapse === 0 ? '今天是最后一天' : `还剩 ${lapse} 天`}。` : '下面列出还能申请的签证；条件都不满足时，只能等以后满足了再申请。'}`
		: hurry ? `签证 ${left === 0 ? '今天' : `${left} 天后`}到期，到期后不能工作。${kind === 'whm' ? whmTip : (visaCourse(s)?.left ?? 0) > 0 ? '课还没上完的话，可以申请延期接着读。' : '趁现在申请下一步，实在来不及可以续读硕士（本科毕业后才能报）。'}` : undefined;
	const rank = (id: VisaRoute) => ROUTE_PRIORITY.indexOf(id);
	const offers = visaOptions(s, region)
		.filter((o) => o.route.id !== 'skilled' || OCCUPATIONS.some((x) => x.skilled)) // 没有职业能走 189 时不推荐它（卡片末尾另有说明）
		.filter((o) => (o.route.id !== 'student' && o.route.id !== 'studentExt' && o.route.id !== 'studentWhm') || hurry) // 续读硕士、延期只在要到期或过期时推荐，平时不把人往回读书引
		// 打工度假签证过期超过宽限的人补不回「过期不到 N 天」这一条：不把他们引到 482 / 491 / 读本科的 500（审查 2aca01ae）
		.filter((o) => whmLapseOk(s) || !(o.route.id === 'studentWhm' || (kind === 'expired' && (o.route.id === 'sponsored' || o.route.id === 'regional'))))
		// 过期后也补不回的：指定工作天数（过期不能上班，攒不起来）、没有课可延期（主控验收补）
		.filter((o) => kind !== 'expired' || !((o.route.id === 'whm' && w.days < whmNeed(w.year)) || (o.route.id === 'studentExt' && (visaCourse(s)?.left ?? 0) === 0)))
		.sort((a, b) => rank(a.route.id) - rank(b.route.id));
	const go = offers.find((o) => !o.blocked);
	if (go) return { kind: 'go', route: go, urgent };
	const scored = offers.map((o) => ({ o, missing: routeChecklist(s, region, o.route.id).filter((c) => !c.ok) }));
	const cash = scored.find((x) => x.missing.length === 0); // 条件都满足、却点不了：只差钱
	if (cash) return { kind: 'cash', route: cash.o, missing: [], urgent };
	const near = [...scored].sort((a, b) => a.missing.length - b.missing.length || rank(a.o.route.id) - rank(b.o.route.id))[0];
	return near ? { kind: 'near', route: near.o, missing: near.missing, urgent } : { kind: 'none', urgent };
}

/** 申请前的确认文字（页面的 confirm 用，一个对话框说清）：费用、批下来后的签证和有效期、会不会退学。路线不存在返回 undefined */
export function visaConfirmText(s: PlayerState, region: Region, routeId: string): string | undefined {
	const offer = visaOptions(s, region).find((o) => o.route.id === routeId);
	const grant = visaGrantPreview(s, region, routeId);
	if (!offer || !grant) return undefined;
	const today = dayOf(s.clock);
	const after = grant.to === 'pr' ? '成为永久居民，不再有到期日' : `${getVisaKind(grant.to).name}，有效到第 ${grant.until + 1} 天（还有 ${grant.until - today} 天）`;
	const loss = courseLossNote(s, routeId);
	return [
		`申请${offer.route.name}（${offer.route.sub}），申请费 $${offer.route.fee}，不退。`,
		`批下来后：${after}。`,
		...(loss ? [`⚠️ ${loss}。`] : []),
		'确定申请？',
	].join('\n\n');
}

const checkList = (items: CheckItem[], esc: (s: unknown) => string) =>
	`<ul class="visa-checks">${items.map((c) => `<li class="${c.ok ? 'ok' : 'no'}"><span class="tick" aria-hidden="true">${c.ok ? '✓' : '✗'}</span>${esc(c.label)}${c.now ? `<small>${esc(c.now)}</small>` : ''}<span class="sr">${c.ok ? '（已满足）' : '（未满足）'}</span></li>`).join('')}</ul>`;

/** 打工度假签证的指定工作进度（第二十六轮 U8）：「8 / 15 天（第 1 年，满了能续第 2 年）」 */
export function whmProgressText(s: PlayerState): string {
	const w = whmOf(s);
	if (w.year >= WHM_RULES.maxYears) return `${w.days} 天（第 ${w.year} 年，已经是最后一年）`;
	const need = whmNeed(w.year);
	return `${Math.min(w.days, need)} / ${need} 天（第 ${w.year} 年，满了能续第 ${w.year + 1} 年）`;
}

/** 这里做哪些工作算指定工作（第二十六轮 U8）：按地点邮编所在的地区说一句 */
export function whmHereText(s: PlayerState, region: Region): string {
	const name = region.locations.find((l) => l.id === s.loc)?.name ?? '这里';
	const areas = whmAreasAt(s.loc);
	const works = (Object.keys(WHM_WORK_AREAS) as WhmWork[]).filter((wk) => whmCounts(wk, s.loc)).map((wk) => WHM_WORK_LABEL[wk]);
	const rule = '指定工作：偏远地区或北澳的农场种养、建筑，北澳或偏僻地区的餐饮旅游；采矿不算（462）。';
	return works.length ? `${rule}${name}（${areas.map((a) => WHM_AREA_LABEL[a]).join('、')}）：${works.join('、')}算。` : `${rule}${name}不在指定地区，在这里上班不算。`;
}

/** 不走签证路线（矿区轮班工、冲浪手）返回空串 */
export function visaCardHtml(s: PlayerState, region: Region, esc: (s: unknown) => string = escHtml): string {
	const kind = visaKindNow(s);
	if (kind === 'none') return '';
	const v = s.visa;
	const def = getVisaKind(kind);
	const st = visaStatus(s);
	const today = dayOf(s.clock);

	// 1. 头：签证名 + 状态；临时签证下面一条有效期（剩下的部分）
	const left = daysLeft(s);
	const span = Math.max(1, v.until - v.since);
	const leftPct = left === null ? 0 : Math.round(Math.min(1, Math.max(0, (v.until - today) / span)) * 100);
	const barTone = st.tone === 'bad' ? 'low' : st.tone === 'soon' ? 'mid' : '';
	const validity = left !== null && kind !== 'expired'
		? `<div class="visa-valid"><div class="bar" role="img" aria-label="签证有效期还剩 ${leftPct}%"><i class="${barTone}" style="width:${leftPct}%"></i></div><small>第 ${v.until + 1} 天到期</small></div>` : '';
	const head = `<div class="visa-head"><span class="visa-ico" aria-hidden="true">${def.icon}</span><span class="visa-title"><b>签证：${esc(def.name)}${def.sub ? `（${esc(def.sub)}）` : ''}</b><small>${esc(def.desc)}</small></span>${st.text ? `<span class="chip visa-chip ${st.tone}">${esc(st.text)}</span>` : ''}</div>${validity}`;

	// 2. 路线进度
	const pathHtml = `<ol class="visa-path" aria-label="签证路线">${visaPathSteps(s).map((p) => `<li class="${p.state}"${p.state === 'now' ? ' aria-current="step"' : ''}><span class="dot" aria-hidden="true">${p.state === 'done' ? '✓' : ''}</span><b>${esc(p.label)}</b><small>${esc(p.sub)}</small><span class="sr">${{ done: '（走过）', now: '（现在）', skip: '（跳过了）', todo: '' }[p.state]}</span></li>`).join('')}</ol>`;

	// 3. 关键数字
	const expRows = OCCUPATIONS.map((o) => ({ title: o.title, days: visaExperienceDays(s, o.career) })).filter((x) => x.days > 0).sort((a, b) => b.days - a.days);
	const shown = expRows.slice(0, 2).map((x) => `${x.title} ${years(x.days)} 年`);
	if (expRows.length > 2) shown.push(`另 ${expRows.length - 2} 个`);
	const vc = visaCourse(s);
	const study = v.course && vc && vc.left > 0 ? `在读${v.course.award === 'master' ? '硕士' : '本科'}，上了 ${vc.done}/${vc.program.sessions} 次课，上满才毕业` : { none: '无', bachelor: '本科', master: '硕士' }[degreeOf(s)];
	const facts: [string, string][] = [
		['年龄', `${visaAge(s)} 岁`],
		['雅思', `${v.ielts || '未考'}`],
		['学历', study],
		['清单职业经验', shown.length ? shown.join('；') : '还没有'],
		...(v.sponsor ? [['担保', `${getCareer(v.sponsor.career)?.name ?? ''} ${years(v.sponsor.days)} 年`] as [string, string]] : []),
		...(kind === 'whm' || (kind === 'expired' && whmOpen(s)) ? [['指定工作', whmProgressText(s)] as [string, string]] : []),
	];
	// 第二十六轮 U9：自雇不计经验、没有自雇移民路线，写在经验旁边（永居以后不用再看）
	const whmHtml = kind === 'whm' ? `<p class="muted visa-whm">${esc(whmHereText(s, region))}</p>` : '';
	const factsHtml = `<dl class="visa-facts">${facts.map(([k, x]) => `<div><dt>${esc(k)}</dt><dd>${esc(x)}</dd></div>`).join('')}</dl>${whmHtml}${kind === 'pr' ? '' : `<p class="muted visa-selfemploy">${esc(SELF_EMPLOY_NOTE)}</p>`}`;

	// 4. 下一步：能申请就给一个主按钮；不能就列出离得最近那条还差什么
	const next = visaNextStep(s, region);
	let nextHtml = '';
	if (next.kind === 'done') nextHtml = `<div class="visa-next done"><b>🎉 签证路线走完了</b><small>永久居民不再有到期日和打工限制。</small></div>`;
	else if (next.route) {
		const r = next.route.route;
		const grant = visaGrantPreview(s, region, r.id);
		const after = grant ? (grant.to === 'pr' ? '批下来就是永久居民' : `批下来有效到第 ${grant.until + 1} 天`) : '';
		// 退学提醒的全文只写在下面「全部路线」那一行和确认框里；这里只点一句，不重复整段
		const lossShort = next.kind === 'go' && courseLossNote(s, r.id) ? '⚠️ 会中断在读的课程，拿不到学历' : '';
		const title = next.kind === 'go' ? `现在可以申请：${r.name}（${r.sub}）` : next.kind === 'cash' ? `条件都够了：${r.name}（${r.sub}）` : `离「${r.name}（${r.sub}）」最近，还差 ${next.missing!.length} 项`;
		const body = next.kind === 'go' ? `<small>${esc(`$${r.fee}${after ? ` · ${after}` : ''}`)}</small>${lossShort ? `<small><span class="warn-text">${esc(lossShort)}</span></small>` : ''}`
			: next.kind === 'cash' ? `<small>${esc(`还差 $${Math.max(0, r.fee - s.cash)} 申请费（要 $${r.fee}）`)}</small>`
				: `<ul class="visa-todo">${next.missing!.map((c) => `<li>${esc(c.label)}${c.now ? `<small>${esc(c.now)}</small>` : ''}${c.hint ? `<em>${esc(c.hint)}</em>` : ''}</li>`).join('')}</ul>`;
		nextHtml = `<div class="visa-next ${next.kind}"><span class="visa-next-label">下一步</span><b>${esc(title)}</b>${body}${next.kind === 'go' ? `<button class="primary" data-visa="${esc(r.id)}">申请 · $${r.fee}</button>` : ''}</div>`;
	}
	const urgentHtml = next.urgent ? `<p class="visa-urgent ${kind === 'expired' ? 'bad' : st.tone}" role="status">${esc(next.urgent)}</p>` : '';

	// 5. 全部路线（能申请的排前面，其余按还差几项排），每条带条件清单
	const offers = visaOptions(s, region);
	// 没有任何职业在 189 清单上时（v111 起），189 不占一行点不了的按钮，改成卡片末尾一句说明；过滤只在界面层，visaOptions 仍返回它
	const o189 = OCCUPATIONS.some((o) => o.skilled) ? undefined : offers.find(({ route }) => route.id === 'skilled');
	const closedHtml = o189 ? `<p class="muted" style="margin-top:8px">${esc(`${o189.route.name}（${o189.route.sub}）：${o189.blocked ?? ''}`)}</p>` : '';
	const rows = offers.filter((o) => o !== o189).map((o) => {
		const checks = routeChecklist(s, region, o.route.id);
		return { o, checks, miss: checks.filter((c) => !c.ok).length };
	}).sort((a, b) => Number(!!a.o.blocked) - Number(!!b.o.blocked) || a.miss - b.miss || ROUTE_PRIORITY.indexOf(a.o.route.id) - ROUTE_PRIORITY.indexOf(b.o.route.id));
	const openN = rows.filter((x) => !x.o.blocked).length;
	const routeRows = rows.map(({ o, checks, miss }) => {
		const { route, blocked, points } = o;
		const loss = blocked ? undefined : courseLossNote(s, route.id); // 点不了的行不提醒：那一行已经在说为什么不能申请
		const summary = blocked ? (miss > 1 ? `还差 ${miss} 项，先要：${blocked}` : blocked) : route.desc;
		return `<div class="row visa-route${blocked ? '' : ' open'}"><span class="body">${esc(route.name)}（${esc(route.sub)}）· $${route.fee}<small>${esc(summary)}${points !== undefined ? ` · ${points} 分` : ''}</small>${loss ? `<small><span class="warn-text">⚠️ ${esc(loss)}</span></small>` : ''}${checkList(checks, esc)}</span><button data-visa="${esc(route.id)}" ${blocked ? 'disabled' : ''}>申请</button></div>`;
	}).join('');
	const allHtml = rows.length ? `<details class="visa-all"><summary>全部路线 · ${openN ? `${openN} 条现在能申请` : `${rows.length} 条，还都不能申请`}</summary>${routeRows}</details>` : '';

	// 6. 雅思：城市里能考；不在城市、又有路线差雅思时，说一声去哪考
	const t = ieltsAt(s, region);
	const needIelts = rows.some(({ checks }) => checks.some((c) => !c.ok && c.label.startsWith('雅思')));
	const cities = region.locations.filter((l) => VISA_RULES.ielts.kinds.includes(l.kind)).map((l) => l.name).slice(0, 3);
	const ieltsHtml = t ? `<div class="row visa-ielts"><span class="body">考雅思 · $${t.fee}<small>${esc(t.blocked ?? `${Math.round(VISA_RULES.ielts.minutes / 60)} 小时，约 ${Math.round(t.chance * 100)}% 的几率涨半分（魅力越高越容易），不会掉分`)}</small></span><button data-visa-ielts ${t.blocked ? 'disabled' : ''}>报名</button></div>`
		: needIelts && cities.length ? `<p class="muted visa-ielts">${esc(`雅思只能在城市考：${cities.join('、')}。`)}</p>` : '';

	// 7. 打分明细（折叠）
	const skilledDays = OCCUPATIONS.filter((o) => o.skilled || o.state || o.regional).reduce((best, o) => Math.max(best, visaExperienceDays(s, o.career)), 0);
	const pts = visaPoints(s, undefined, skilledDays);
	const ptsHtml = kind === 'pr' ? '' : `<details class="visa-points"><summary>技术移民打分：${pts.total} 分（及格 ${VISA_RULES.points.pass}）</summary>${pts.lines.map((l) => `<p class="muted">${esc(l.label)}：+${l.pts}</p>`).join('')}<p class="muted">州政府提名另加：190 +5，491 +15。</p></details>`;

	return `<div class="card visa-card tone-${st.tone}">${head}${pathHtml}${factsHtml}${urgentHtml}${nextHtml}${allHtml}${ieltsHtml}${ptsHtml}${closedHtml}
		<p class="muted visa-disclaimer">${esc(VISA_DISCLAIMER)}真实规定见 <a href="${esc(VISA_SOURCE.url)}" target="_blank" rel="noopener">${esc(VISA_SOURCE.name)}</a>。</p></div>`;
}
