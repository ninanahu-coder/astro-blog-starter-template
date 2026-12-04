// 成长单（v122，方向 B 四期）：把「昨天回顾」排成一张收据，逐行写这段日子长了什么；成长页另有一张「今天到现在」。
// 只读：比较存档里的两份成长快照（core/recap.ts 的 growPrev / growMark），不改任何规则。
// 设计见 docs/earth-game/growth-ui-design.md 第 10 节。
import { level } from '../core/attributes.ts';
import { SKILL_META } from '../core/character.ts';
import { getCareer } from '../core/engine.ts';
import { SKILL_KEYS } from '../core/types.ts';
import { CERTS } from '../data/certs.ts';
import { PROGRAMS } from '../data/education.ts';
import { getPetKind } from '../data/pets.ts';
import { marksCrossed, petStage } from './growth.ts';
import type { GrowMark } from '../core/types.ts';

type Esc = (v: unknown) => string;

export type ReceiptGroup = 'base' | 'skill' | 'pet' | 'step';
export interface ReceiptLine {
	group: ReceiptGroup;
	label: string;
	/** 右边那一栏：+1.2、−$40、Lv3 */
	value: string;
	/** 小字：现在到多少、过了哪个门槛 */
	note?: string;
	/** up 涨了；down 掉了；gold 到了一个台阶；flat 没变 */
	tone: 'up' | 'down' | 'gold' | 'flat';
}

/** 这段日子的现金、声望、新去的地方（存档 yday 里的三个数，或者今天到现在的差） */
export interface ReceiptTotals { cash: number; respect: number; places: number }

const GROUP_NAME: Record<ReceiptGroup, string> = { base: '', skill: '能力', pet: '陪伴', step: '台阶' };
const r1 = (n: number) => Math.round(n * 10) / 10;
/** 往下取到一位小数：写「到多少」用，不把还没到的门槛写成到了（19.96 写 19.9，不写 20） */
const f1 = (n: number) => Math.floor(n * 10 + 1e-9) / 10;
// 千分位固定用英文写法：跟着浏览器语言走的话，小数点在有的语言里会变成逗号
const signed = (d: number, unit = '') => `${d > 0 ? '+' : '−'}${unit}${Math.abs(d).toLocaleString('en-US')}`;
const samePet = (x: GrowMark['pet'], y: { kind: string; since: number } | null | undefined) => !!x && !!y && x.kind === y.kind && x.since === y.since;

/**
 * 收据上的每一行。a：这段日子开始时的快照；b：结束时的。缺一份（旧存档头一天）就只有现金、声望、地方三行。
 * 调用方负责：a 是半路补记的（a.part）而总数是整段的，就别把 a 传进来——不然声望写的是整天的、升级却只看后半天。
 * pet：现在养着的宠物，只用来取名字（快照里不记名字）；对不上就写种类名。
 */
export function receiptLines(a: GrowMark | null, b: GrowMark | null, t: ReceiptTotals, pet?: { kind: string; since: number; name: string } | null): ReceiptLine[] {
	const out: ReceiptLine[] = [];
	const cash = Math.round(t.cash);
	out.push({ group: 'base', label: '现金', value: cash ? signed(cash, '$') : '没变', tone: cash > 0 ? 'up' : cash < 0 ? 'down' : 'flat' });
	const rep = r1(t.respect);
	if (rep) out.push({ group: 'base', label: '声望', value: signed(rep), tone: rep > 0 ? 'up' : 'down' });
	if (t.places > 0) out.push({ group: 'base', label: '新去的地方', value: `+${Math.floor(t.places)}`, tone: 'up' });
	if (!a || !b) return out;

	for (const k of SKILL_KEYS) {
		const d = r1(b.skills[k] - a.skills[k]);
		// 过没过门槛看原始值：涨得不到 0.05 也可能正好跨过去，那一行照样要出
		const top = marksCrossed(k, a.skills[k], b.skills[k]).at(-1);
		if (!d && !top) continue;
		out.push({
			group: 'skill', label: SKILL_META[k].name, value: d ? signed(d) : '不到 0.1',
			note: `到 ${f1(b.skills[k])}${top ? `，过了 ${top.v} 的门槛：${top.label}` : ''}`,
			tone: top ? 'gold' : d > 0 ? 'up' : 'down',
		});
	}

	if (b.pet) {
		const name = samePet(b.pet, pet) ? pet!.name : getPetKind(b.pet.kind)?.name ?? '宠物';
		if (samePet(a.pet, b.pet)) {
			const d = Math.round(b.pet.bond) - Math.round(a.pet!.bond);
			const sa = petStage(a.pet!.bond), sb = petStage(b.pet.bond);
			// 换了阶段看原始值：取整后没变（59.5 → 60）也要出这一行
			if (d || sb.index !== sa.index) out.push({ group: 'pet', label: `${name}的好感`, value: d ? signed(d) : '不到 1', note: sb.index !== sa.index ? `从「${sa.name}」到「${sb.name}」` : `到 ${Math.round(b.pet.bond)} · ${sb.name}`, tone: sb.index > sa.index ? 'gold' : sb.index < sa.index || d < 0 ? 'down' : 'up' });
		} else out.push({ group: 'pet', label: '新伙伴', value: name, tone: 'gold' });
	}

	const la = level(a.respect), lb = level(b.respect);
	if (lb.lv > la.lv) out.push({ group: 'step', label: '升级', value: `Lv${lb.lv}`, note: `从「${la.title}」到「${lb.title}」`, tone: 'gold' });
	if (b.job) {
		const c = getCareer(b.job.career);
		const title = c?.levels[b.job.level]?.title;
		if (c && title) {
			if (a.job?.career === b.job.career) {
				if (b.job.level > a.job.level) out.push({ group: 'step', label: '升职', value: title, note: c.name, tone: 'gold' });
			} else out.push({ group: 'step', label: '新工作', value: title, note: c.name, tone: 'gold' });
		}
	}
	for (const id of b.certs) {
		if (a.certs.includes(id)) continue;
		const prog = PROGRAMS.find((p) => p.award === id);
		const name = prog?.name ?? CERTS.find((c) => c.id === id)?.name;
		if (name) out.push({ group: 'step', label: prog ? '毕业' : '拿证', value: name, tone: 'gold' });
	}
	return out;
}

/** 有几项长进：能力、陪伴、台阶里涨了的，加上涨了的声望。现金和地方不算 */
export const receiptGains = (lines: ReceiptLine[]): number => lines.filter((x) => (x.tone === 'up' || x.tone === 'gold') && (x.group !== 'base' || x.label === '声望')).length;

/** 收据的正文：分组的行 + 合计。detailed：有没有两份快照（没有时说明明细从今天起记）；tail：合计后面补的一句（今天到现在那张卡在半路补记时用） */
export function receiptBody(lines: ReceiptLine[], detailed: boolean, esc: Esc, tail = ''): string {
	let html = '';
	let group: ReceiptGroup | '' = '';
	for (const x of lines) {
		if (x.group !== group) {
			if (group !== '') html += '</ul>';
			group = x.group;
			html += `${GROUP_NAME[group] ? `<h4 class="rc-group">${GROUP_NAME[group]}</h4>` : ''}<ul class="rc-list">`;
		}
		html += `<li class="rc-row ${x.tone}"><span class="rc-k">${esc(x.label)}${x.note ? `<small>${esc(x.note)}</small>` : ''}</span><span class="rc-v">${esc(x.value)}</span></li>`;
	}
	if (group !== '') html += '</ul>';
	const n = receiptGains(lines);
	const total = !detailed ? '能力、宠物和台阶的明细从今天开始记，下一张成长单上就有。' : n ? `合计 ${n} 项有长进` : '这段日子没有记到长进。';
	return `${html}<p class="rc-total${detailed && n ? ' on' : ''}">${total}</p>${tail ? `<p class="muted">${esc(tail)}</p>` : ''}`;
}
