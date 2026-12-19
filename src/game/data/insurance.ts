// 保险（第一版，数值全部「待平衡」）。设计和来源见 docs/earth-game/insurance.md。
// 保费按真实年保费 ÷ 365 × 保期天数取整；真实数字的出处写在每一项的 source 里，没查到的写「未查」。
import { YEAR_DAYS } from '../core/time.ts';
import type { LossKind } from '../core/types.ts';

export interface PolicyDef {
	id: string;
	name: string;
	icon: string;
	desc: string;
	/** 一次买多少个游戏日；到期前续保从原到期日往后接，不重新等待 */
	days: number;
	/** 一期保费（元，待平衡）。0 表示不能单独买（CTP 随车辆费用交） */
	premium: number;
	/** 每次理赔自付的免赔额（元，待平衡） */
	excess: number;
	/** 赔哪些损失 */
	covers: LossKind[];
	/** 新买的保单过几个游戏日才生效（防止看到风暴预报再买）；续保不等 */
	wait: number;
	/** 要有车 / 有住处才能买 */
	needs?: 'vehicle' | 'home';
	/** 强制险：不能单独买，已含在车辆的每周费用里（只用于界面说明） */
	compulsory?: boolean;
	/** 这些损失最多赔到车的当前价值（自己的车）；赔别人的（tpp）不受这个限制 */
	capByCar?: LossKind[];
	/**
	 * 灾害等待期（第二十六轮 U10）：从投保那天算起，这么多天内开始的自然灾害（气旋、山火、洪水）不赔。
	 * 现实里新保单头 72 小时不保山火、风暴（含气旋）、洪水，有的洪水等 14 天；按到期前续保不重新等。
	 * 和 wait 的关系：投保日 = from − wait；灾害从 max(from, 投保日 + disasterWait) 起才赔。
	 */
	disasterWait?: number;
	source: string;
}

export const POLICIES: PolicyDef[] = [
	{
		id: 'ctp', name: '强制第三者人身险（CTP）', icon: '🪪', compulsory: true, days: 0, premium: 0, excess: 0, covers: [], wait: 0, needs: 'vehicle',
		desc: '随车辆注册（rego）强制交，只赔车祸里别人的人身伤害，不赔任何车和东西。游戏里已含在车辆每周费用中。',
		source: '西澳 MII 2026/27 轿车 $520.50（不含 GST，含税约 $629.81）；南澳 2025/26 都市私家车最低 $262.07',
	},
	{
		id: 'car-tpp', name: '第三方财产险', icon: '🚘', days: 28, premium: 40, excess: 800, covers: ['tpp'], wait: 0, needs: 'vehicle',
		desc: '撞了别人的车或东西由保险赔；自己的车不赔。',
		source: 'Finder 调研的第三方财产险平均年保费 $522；免赔额未查，暂按全险的数',
	},
	{
		id: 'car-comp', name: '车辆全险', icon: '🛡️', days: 28, premium: 156, excess: 800, covers: ['tpp', 'collision', 'car-theft', 'car-storm', 'car-hazard'], wait: 2, disasterWait: 3, needs: 'vehicle', capByCar: ['collision', 'car-theft', 'car-storm', 'car-hazard'], // disasterWait 待平衡（交 Codex）
		desc: '自己的车撞坏、被撬、被冰雹砸，或遇上气旋、山火、洪水也赔（最多赔到车值多少钱），也包含第三方财产。新买的头 3 天开始的自然灾害不赔。机械故障和抛锚不赔。',
		source: 'Canstar 2025 西澳全险平均年保费 $2,032；Canstar 报价用的免赔额 $800–$1,000；灾害等待期：常见新保单头 72 小时不保山火、风暴（含气旋）、洪水（insurance.md §11）',
	},
	{
		id: 'contents', name: '租客财产险', icon: '🏠', days: 28, premium: 21, excess: 500, covers: ['contents-theft', 'contents-storm', 'contents-hazard'], wait: 2, disasterWait: 3, needs: 'home', // disasterWait 待平衡（交 Codex）
		desc: '住处的东西被偷、被风暴泡坏，或遇上气旋、山火、洪水由保险赔。新买的头 3 天开始的自然灾害不赔。',
		source: 'CHOICE：西澳家财险最便宜的平均年保费 $273；免赔额未查；灾害等待期：Moneysmart 列「投保不到 72 小时的山火」为常见除外，AAMI、Suncorp 新保单头 72 小时不保山火、风暴、洪水（insurance.md §11）',
	},
	{
		id: 'travel', name: '国内旅行险', icon: '🧳', days: 7, premium: 90, excess: 250, covers: ['luggage'], wait: 0,
		desc: '一周有效：路上行李被偷、托运丢失由保险赔。不管看病（看病的保障跟签证走，见健康卡）。',
		source: 'CHOICE：国内旅行险单人 7 天平均 $90（2025-10-31 更新）；免赔额未查',
	},
];

export const getPolicy = (id: string): PolicyDef | undefined => POLICIES.find((p) => p.id === id);

/** 损失种类的中文名（日志、界面用） */
export const LOSS_LABEL: Record<LossKind, string> = {
	collision: '自己的车撞坏',
	tpp: '赔别人的车和财物',
	'car-theft': '车被撬被偷',
	'car-storm': '车被风暴砸坏',
	'contents-theft': '住处被盗',
	'contents-storm': '住处被风暴泡坏',
	luggage: '行李丢失',
	'car-hazard': '车在自然灾害中受损',
	'contents-hazard': '住处的东西在自然灾害中受损',
};

/** 只由灾害结算产生、不出现在事件里的损失种类 */
export const DISASTER_LOSS_KINDS: readonly LossKind[] = ['car-hazard', 'contents-hazard'];

/**
 * 自然灾害的财产损失（第二十六轮 U10，数值全部待平衡，交 Codex）：
 * 住处或车所在地点「开始」一场紧急警告时，每样财产按 chance 受损；住处的东西损失 contents 元，车损失当前车值 × carShare。
 * 没有真实出处：真实灾区也不是家家受损，这里按「游戏里一年几场、受损的约占几成」拍的初值。
 */
export const DISASTER_LOSS: Record<'cyclone' | 'bushfire' | 'flood', { chance: number; contents: number; carShare: number }> = {
	cyclone: { chance: 0.35, contents: 1500, carShare: 0.2 }, // 待平衡（交 Codex）
	flood: { chance: 0.25, contents: 2000, carShare: 0.4 }, // 待平衡（交 Codex）
	bushfire: { chance: 0.2, contents: 3000, carShare: 0.5 }, // 待平衡（交 Codex）
};

/**
 * 理赔记录影响下一期保费（待平衡）：最近 CLAIM_WINDOW 天内每出险一次，续保保费 +perClaim，最多 +max。
 * 真实保险公司出险后会调高保费（无赔款优待取消），具体幅度各家不同、未查。
 */
export const CLAIM_LOADING = { perClaim: 0.2, max: 0.6 };
export const CLAIM_WINDOW = YEAR_DAYS; // 第二十八轮 A8：「近一年」按游戏年（以前写死 365 天，约 3.3 个游戏年）。待平衡
/** 每张保单最多记几条理赔日期（存档上限） */
export const CLAIMS_MAX = 10;
/** 保单到期日最多能续到今天之后多少天（存档上限，也防止一次刷满几年） */
export const COVER_AHEAD_MAX = 400;
