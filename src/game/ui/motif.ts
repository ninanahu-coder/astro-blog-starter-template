// 任务和能力的图形（12-18 本地优化）：线条图标 + 进度圆环 + 涨了多少，代替单一的文字和 emoji。
// 纯函数：只拼 HTML 字符串，动画全在 CSS 里（尊重「减少动态效果」）。上一次看到的数值由页面传进来比较，不进存档。
import type { SkillKey } from '../core/types.ts';
import type { LucideName } from './lucide-sprite.ts';
import { lu } from './lu.ts';

/** 每项能力的图标和色相（HSL 的 H；浅色、深色主题都用同一套明度，见页面 CSS 的 .medal） */
export const SKILL_MOTIF: Record<SkillKey, { icon: LucideName; hue: number }> = {
	stamina: { icon: 'footprints', hue: 150 },
	strength: { icon: 'dumbbell', hue: 12 },
	driving: { icon: 'car', hue: 215 },
	swimming: { icon: 'waves', hue: 190 },
	charisma: { icon: 'smile', hue: 330 },
	survival: { icon: 'compass', hue: 95 },
	street: { icon: 'dices', hue: 265 },
};

/** 目标（任务）每一类的图标和色相 */
export const GOAL_MOTIF: Record<string, { icon: LucideName; hue: number }> = {
	story: { icon: 'book-open', hue: 35 },
	promo: { icon: 'briefcase-business', hue: 215 },
	skill: { icon: 'target', hue: 150 },
	study: { icon: 'graduation-cap', hue: 265 },
	pet: { icon: 'paw-print', hue: 20 },
	level: { icon: 'star', hue: 45 },
	ach: { icon: 'award', hue: 45 },
	paper: { icon: 'file-text', hue: 200 },
	visa: { icon: 'id-card', hue: 190 },
	house: { icon: 'house', hue: 12 },
	shop: { icon: 'store', hue: 330 },
	side: { icon: 'map', hue: 95 },
};
const FALLBACK = { icon: 'target' as LucideName, hue: 215 };

/** 任务卡（成长页）每一行的图标：按类别，收集类按是哪一种 */
const QUEST_ICON: Record<string, LucideName> = { main: 'book-open', side: 'map', daily: 'sparkles', ach: 'trophy', 'photo-quest': 'camera', dex: 'binoculars', fish: 'fish', album: 'ticket' };
const QUEST_HUE: Record<string, number> = { main: 35, side: 95, daily: 330, collect: 190, ach: 45 };

/** 任务行的奖章：外圈是完成度（got/need），没解锁的画锁、不画进度 */
export function questMedal(q: { kind: string; id: string; got: number; need: number; locked?: boolean }, prev?: number): string {
	const pct = q.need > 0 ? (q.got / q.need) * 100 : 0;
	if (q.locked) return medal('lock', 220, 0, undefined, 'qm locked');
	return medal(QUEST_ICON[q.id] ?? QUEST_ICON[q.kind] ?? 'target', QUEST_HUE[q.kind] ?? 215, pct, prev, 'qm');
}

/** 健康和五项需求的线条图标（需求环、顶栏小条用；文字名字照旧写在旁边） */
export const NEED_ICON: Record<string, LucideName> = { health: 'heart', hunger: 'utensils', energy: 'zap', hygiene: 'shower-head', fun: 'party-popper', social: 'message-circle' };
export const needIcon = (key: string) => lu(NEED_ICON[key] ?? 'circle', 'need-ico');

const clampPct = (v: number) => Math.max(0, Math.min(100, Number.isFinite(v) ? v : 0));
const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * 圆形奖章：外圈是进度（0–100），中间是图标。from 给了且比现在小，圆环从 from 长到现在（只在数值变了时动）。
 * 装饰性：读屏跳过，数值由旁边的文字或进度条负责。
 */
export function medal(icon: LucideName, hue: number, pct: number, from?: number, cls = ''): string {
	const p = clampPct(pct);
	const grow = from !== undefined && clampPct(from) < p;
	const f = grow ? clampPct(from!) : p;
	return `<span class="medal${cls ? ' ' + cls : ''}${grow ? ' grow' : ''}" style="--hue:${hue};--p:${r1(p)};--f:${r1(f)}" aria-hidden="true"><svg viewBox="0 0 36 36" focusable="false"><circle class="m-track" cx="18" cy="18" r="16" pathLength="100"/><circle class="m-fill" cx="18" cy="18" r="16" pathLength="100" stroke-dasharray="${r1(p)} 100"/></svg>${lu(icon)}</span>`;
}

/** 能力行左边的奖章；prev 是上一次看到的数值（没看到过就不动） */
export function skillMedal(k: SkillKey, cur: number, prev?: number): string {
	const m = SKILL_MOTIF[k] ?? FALLBACK;
	return medal(m.icon, m.hue, cur, prev, 'sk');
}

/** 能力比上次涨了多少（只报涨的，≥0.1 才算；读屏跳过，进度条的数值已经说了） */
export function gainChip(cur: number, prev?: number): string {
	if (prev === undefined || !Number.isFinite(prev)) return '';
	const d = r1(cur - prev);
	return d >= 0.1 ? `<span class="gain-chip" aria-hidden="true">+${d}</span>` : '';
}

/** 目标行左边的奖章 */
export function goalMedal(kind: string, pct: number, prev?: number): string {
	const m = GOAL_MOTIF[kind] ?? FALLBACK;
	return medal(m.icon, m.hue, pct, prev, 'gl');
}

/** 横向进度条里那根 <i> 的 style：从上次的百分比长到现在（变了才动） */
export function growStyle(pct: number, prev?: number): string {
	const p = clampPct(pct);
	return prev !== undefined && clampPct(prev) < p ? `width:${r1(p)}%;--from:${r1(clampPct(prev))}%` : `width:${r1(p)}%`;
}

/**
 * 记住这次显示的数值，下次比较用（页面内存里一份，不进存档）。换了角色就清空，免得拿别人的数值当起点。
 */
export class SeenValues {
	private owner = '';
	private vals = new Map<string, { base: number | undefined; now: number; at: number }>();
	/** hold：数值变了以后，这么多毫秒内重画仍按原来的起点算（别的原因重画不会把「+N」立刻抹掉）；clock 测试里换成假的 */
	private hold: number;
	private clock: () => number;
	constructor(hold = 2500, clock: () => number = () => Date.now()) {
		this.hold = hold;
		this.clock = clock;
	}
	/** 取「上次」的值（起点）并记下这次的值 */
	swap(owner: string, key: string, now: number): number | undefined {
		if (owner !== this.owner) { this.owner = owner; this.vals.clear(); }
		const t = this.clock();
		const rec = this.vals.get(key);
		if (!rec) { this.vals.set(key, { base: undefined, now, at: t }); return undefined; }
		if (rec.now === now) {
			// 没变：窗口内还用原来的起点（动画、小签保留），过了窗口起点追上现在
			if (t - rec.at <= this.hold) return rec.base;
			rec.base = now;
			return now;
		}
		// 变了：起点是变之前的值
		const base = rec.now;
		this.vals.set(key, { base, now, at: t });
		return base;
	}
}
