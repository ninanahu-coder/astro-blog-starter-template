// 签证路线（第 43 批提议，设计见 docs/earth-game/visa.md）。
// 真实政策出处：澳大利亚内政部 Home Affairs（immi.homeaffairs.gov.au）。本表是游戏简化版：
// 以官方为准、游戏简化，不构成移民建议。数值凡是游戏自定的（时间换算、费用、几率）一律「待平衡」。
// 各条现实依据和核对状态（哪些读到原文、哪些只有转述）见 visa.md 第 2 节。

/** 持有的签证状态。'none'：不在签证系统里（矿区轮班工、冲浪手按本地人）。背包客第二十六轮 U8 起持打工度假签证 'whm'（462） */
export type VisaKind = 'none' | 'whm' | 'student' | 'graduate' | 'graduate2' | 'sponsored' | 'regional' | 'pr' | 'expired';

/** 申请的路线。几条 PR 路线结果相同，条件不同 */
export type VisaRoute = 'whm' | 'student' | 'studentExt' | 'studentWhm' | 'graduate' | 'graduate2' | 'sponsored' | 'ens' | 'skilled' | 'state' | 'regional' | 'regionalPr';

export interface VisaKindDef {
	id: VisaKind;
	/** 现实签证类别号；none / expired 没有 */
	sub: string;
	name: string;
	icon: string;
	/** 一句话说明，界面上显示 */
	desc: string;
	/** 有效期，单位：签证年（× VISA_RULES.daysPerYear 换成游戏日）。0 = 不按年算（学生签跟课程走、PR 永久） */
	years: number;
}

export const VISA_KINDS: VisaKindDef[] = [
	{ id: 'none', sub: '', name: '不需要签证', icon: '🪪', desc: '这个出身不走签证路线。', years: 0 },
	{ id: 'whm', sub: '462', name: '打工度假签证', icon: '🎒', desc: '一年一签，可以打工。在偏远地区做满指定工作的天数，可以续第二年、第三年；也可以找雇主担保（482）或州担保偏远地区签证（491）。', years: 1 },
	{ id: 'student', sub: '500', name: '学生签证', icon: '🎓', desc: '读书期间可以兼职；课程结束后签证再留一小段时间。', years: 0 },
	{ id: 'graduate', sub: '485', name: '毕业生工作签证', icon: '📜', desc: '毕业后全职工作的过渡签证，攒经验、考英语、找担保。', years: 2 },
	{ id: 'graduate2', sub: '485', name: '第二次毕业生签证（偏远地区）', icon: '🏞️', desc: '在偏远地区读书、生活过的毕业生多留一段时间，要继续住在偏远地区。', years: 0 },
	{ id: 'sponsored', sub: '482', name: '雇主担保工作签证（Skills in Demand）', icon: '🧑‍💼', desc: '跟着担保雇主做本行；做满两年可以转雇主担保永居。', years: 4 },
	{ id: 'regional', sub: '491', name: '偏远地区技术移民临时签证', icon: '🌾', desc: '西澳或南澳州政府提名，在偏远地区住满三年、其中一半的日子做清单职业的工作，可以转永居。', years: 5 },
	{ id: 'pr', sub: 'PR', name: '永久居民', icon: '🏡', desc: '不再有签证到期和打工限制。', years: 0 },
	{ id: 'expired', sub: '', name: '签证已过期', icon: '⛔', desc: '不能工作。课没上完可以申请延期接着读；游戏里也可以重新申请学生签证接着留下（现实中逾期滞留会被遣返，并可能被禁止入境）。', years: 0 },
];

export interface VisaRouteDef {
	id: VisaRoute;
	sub: string;
	name: string;
	/** 批下来以后变成哪种状态 */
	to: VisaKind;
	/** 从哪些状态可以申请 */
	from: VisaKind[];
	/** 游戏价（含学费押金等），待平衡；现实收费见 Home Affairs 的签证收费页 */
	fee: number;
	desc: string;
}

export const VISA_ROUTES: VisaRouteDef[] = [
	// 第二十六轮 U8：背包客的打工度假签证（462）续签。条件见 WHM_RULES 和 visa.md §3.11
	{ id: 'whm', sub: '462', name: '续签打工度假签证（第二、三年）', to: 'whm', from: ['whm', 'expired'], fee: 320, desc: '在偏远地区做满指定工作的天数后续一年；签证还没到期就申请的，新的一年接在旧签证后面。' },
	{ id: 'student', sub: '500', name: '续读：再申请学生签证', to: 'student', from: ['student', 'graduate', 'graduate2', 'expired'], fee: 1200, desc: '报一个两年的硕士课程（本科毕业后才能报），签证跟着新课程走。费用含首期学费押金。' },
	// 第二十六轮 U2：签证课程要上满课次才毕业，到期前没上完可以再申请一份学生签证接着读（现实：向学校要新的 CoE、重新递 500，见 visa.md §2）
	{ id: 'studentExt', sub: '500', name: '延期：再申请学生签证读完课程', to: 'student', from: ['student', 'expired'], fee: 600, desc: '课还没上完、签证快到期（或已过期）时申请，按剩下的课次延长课程和签证；已上的课次保留。' },
	{ id: 'graduate', sub: '485', name: '毕业生工作签证', to: 'graduate', from: ['student'], fee: 650, desc: '毕业后申请，不限工时。' },
	{ id: 'graduate2', sub: '485', name: '第二次毕业生签证', to: 'graduate2', from: ['graduate'], fee: 650, desc: '在偏远地区读书生活过才有；在珀斯、阿德莱德多 1 年，其他偏远地区多 2 年。' },
	// 第二十六轮 U8 出路：打工度假签证到期后 WHM_RULES.lapseDays 天内，482 / 491 / 读本科的 500 还能直接申请（routeUnmet 里限定只给刚过期的打工度假签证持有人），免得背包客断签后再也没有路
	{ id: 'studentWhm', sub: '500', name: '申请学生签证读本科', to: 'student', from: ['whm', 'expired'], fee: 1200, desc: '持打工度假签证（或它过期不到 28 天）时报一个本科课程（已有本科就报硕士），签证跟着课程走，学期内每两周最多工作 48 小时。费用含首期学费押金。' },
	{ id: 'sponsored', sub: '482', name: '雇主担保工作签证', to: 'sponsored', from: ['student', 'graduate', 'graduate2', 'sponsored', 'whm', 'expired'], fee: 750, desc: '现在的雇主为你担保。持 482 换到新的清单职业时，可以由新雇主重新担保。' },
	{ id: 'ens', sub: '186', name: '雇主担保永居（过渡类）', to: 'pr', from: ['sponsored'], fee: 1300, desc: '为担保雇主做满两年后，雇主提名你转永居。' },
	{ id: 'skilled', sub: '189', name: '独立技术移民', to: 'pr', from: ['student', 'graduate', 'graduate2', 'sponsored'], fee: 1300, desc: '按打分，不需要提名。' },
	{ id: 'state', sub: '190', name: '州担保技术移民', to: 'pr', from: ['student', 'graduate', 'graduate2', 'sponsored'], fee: 1300, desc: '西澳或南澳州政府提名，加 5 分。' },
	{ id: 'regional', sub: '491', name: '偏远地区技术移民临时签证', to: 'regional', from: ['student', 'graduate', 'graduate2', 'sponsored', 'whm', 'expired'], fee: 1100, desc: '州政府提名到偏远地区，加 15 分；先拿 5 年临时签证。' },
	{ id: 'regionalPr', sub: '191', name: '偏远地区永居', to: 'pr', from: ['regional'], fee: 1300, desc: '持 491 在偏远地区住满 3 年、期间有一半的日子在做清单职业的工作。' },
];

/** 游戏规则数值。标「现实」的来自 Home Affairs（简化）；其余是游戏自定，全部待平衡 */
export const VISA_RULES = {
	/** 一个「签证年」= 多少游戏日。待平衡：现实年太长，按真实比例玩家一辈子拿不到 PR */
	daysPerYear: 60,
	/** 留学生开局年龄（待平衡）；之后每过一个签证年长一岁 */
	startAge: 22,
	/** 开局的雅思总分（待平衡；现实学生签证本身也有英语要求，分数随课程而定） */
	startIelts: 6,
	/** 开局时本科还剩多少游戏日（待平衡，约 1.5 签证年） */
	startCourseDays: 90,
	/** 续读的硕士课程多少游戏日（待平衡；现实授课型硕士多为 1.5–2 年） */
	masterCourseDays: 120,
	/** 课程结束后学生签证还剩多少游戏日（待平衡；现实一般比课程结束晚几个月） */
	courseTailDays: 15,
	/**
	 * 第二十六轮 U2 延期续签（studentExt）。待平衡（交 Codex）：
	 * windowDays：签证到期前多少天内才能申请延期（现实建议到期前至少 8 周递，游戏取 30 天，和界面「快到期」变黄同一档）；
	 * daysPerSession：按剩下的课次每次给几天（每天最多上一次课，给 2 天留出上班、生病的余地）。
	 * 旧存档迁移（visa-save.ts bindVisaCourse）补时间也用 daysPerSession。
	 */
	extend: { windowDays: 30, daysPerSession: 2 },
	/** 到期前几天提醒一次（待平衡） */
	warnDays: 7,
	/** 485：现实年龄上限 35 岁（不含研究型硕士、博士）；雅思 6.5 为第三方转述、未读到官方原文 */
	graduate: { maxAge: 35, minIelts: 6.5 },
	/** 第二次 485：现实里第二类地区（珀斯、阿德莱德）多 1 年，第三类多 2 年 */
	graduate2: { cat2Years: 1, cat3Years: 2 },
	/** 482 核心技能类：现实要求至少 1 年相关工作经验；雅思 5.0 为游戏取值，未核对官方原文 */
	sponsored: { minIelts: 5, minExpYears: 1 },
	/** 186 过渡类：现实为担保下工作满 2 年、45 岁以下、英语达 competent（雅思 6） */
	ens: { maxAge: 45, minIelts: 6, sponsorYears: 2 },
	/** 打分类（189/190/491）：现实及格线 65 分、受邀时 45 岁以下、英语 competent；游戏里要求本行经验至少 1 年代替职业评估（待平衡） */
	points: { pass: 65, maxAge: 45, minIelts: 6, minExpYears: 1 },
	/** 191：现实为持 491 满 3 年；收入门槛官方说法本批未核实，游戏用「至少一半的日子在做清单职业的工作」代替（待平衡；和打分用的经验是同一个计数，非清单职业的班不算） */
	regionalPr: { years: 3, workShare: 0.5 },
	/** 考雅思（游戏价和几率，待平衡）：每次有 chance 的几率涨半分，chance = base + 魅力 / charismaDiv，最多 max */
	ielts: { fee: 200, minutes: 180, base: 0.35, charismaDiv: 200, max: 0.8, kinds: ['city'] as string[] },
};

/** 打分表（现实，按 Home Affairs 189 打分表；第三方逐项核对，官方页面本批 403 未读到原文） */
export const POINTS = {
	/** [最小年龄, 最大年龄, 分] */
	age: [[18, 24, 25], [25, 32, 30], [33, 39, 25], [40, 44, 15]] as [number, number, number][],
	/** [雅思至少, 分]：superior 8、proficient 7、competent 6 */
	english: [[8, 20], [7, 10], [6, 0]] as [number, number][],
	/** [澳洲本行工作至少几年, 分] */
	ausExp: [[8, 20], [5, 15], [3, 10], [1, 5]] as [number, number][],
	/** 学历：本科、硕士都是 15（博士 20，游戏里没有） */
	degree: { none: 0, bachelor: 15, master: 15 } as Record<string, number>,
	/** 在澳洲读满两年 */
	ausStudy: 5,
	/** 在偏远地区读书生活（西澳、南澳全境都是 designated regional area） */
	regionalStudy: 5,
	/** 单身申请（游戏里没有伴侣系统，按单身算） */
	single: 10,
	/** 州政府提名：190 加 5，491 加 15 */
	nomination: { state: 5, regional: 15 } as Record<string, number>,
};

/**
 * 职业对应的「移民职业」（游戏简化，**不代表真实职业清单**）。
 * 现实里是 Home Affairs 的技术移民职业清单（MLTSSL 等）和担保用的 Core Skills Occupation List，需要职业评估；
 * 这里只按游戏里的职业和等级粗略对应，用来演示「要在清单职业里攒经验」这条规则。待平衡。
 * skilled：能走 189（联邦 MLTSSL）；state：能被州担保走 190；regional：能被西澳 / 南澳州担保走 491；sponsor：能被雇主担保（482/186）。minLevel：到这一级才算本行经验。
 * v111 起 189 和 190 分开（原来一个 skilled 管两条）：按 LIN 19/051 2026-03-28 汇编版，游戏的 10 个职业没有一个在 MLTSSL 上，所以 skilled 全是 false（见 visa.md §3.5 2026-12-01）。
 * regional 是两州合并后的游戏简化标记：WA / SA 现实清单不同，不代表任一州的官方完整清单。
 */
export interface OccupationDef {
	career: string;
	title: string;
	minLevel: number;
	skilled: boolean;
	state: boolean;
	regional: boolean;
	sponsor: boolean;
}

export const OCCUPATIONS: OccupationDef[] = [
	{ career: 'barista', title: '咖啡馆经理', minLevel: 2, skilled: false, state: true, regional: true, sponsor: true }, // 141111：联邦 STSOL（190、491）；WA 190 / 491 都在列、SA 只有 491（v111 起开 190）
	{ career: 'bartender', title: '酒吧经理', minLevel: 2, skilled: false, state: false, regional: false, sponsor: true }, // ANZSCO 无独立“酒吧经理”；最接近的 141411 Licensed Club Manager 在 WA、SA 都不在列；141311 酒店经理两州都有，但不对应本职业
	{ career: 'lifeguard', title: '水上安全主管', minLevel: 2, skilled: false, state: false, regional: false, sponsor: true },
	{ career: 'guide', title: '旅游团领队', minLevel: 2, skilled: false, state: false, regional: false, sponsor: true }, // 451412 Tour Guide：WA、SA 都不在列（2026-11-30 核实，v110 起只走 482→186）
	{ career: 'miner', title: '矿山设备操作员', minLevel: 1, skilled: false, state: false, regional: false, sponsor: true }, // 钻探工 / 机械操作员（7122、7211–7219）：WA、SA 都不在列（2026-11-30 核实，v110 起只走 482→186）
	{ career: 'trucker', title: '重型卡车司机', minLevel: 1, skilled: false, state: false, regional: false, sponsor: true }, // WA / SA 游戏中改走雇主担保；SA 现实可见 DAMA 路径
	{ career: 'farmhand', title: '农场主管', minLevel: 2, skilled: false, state: false, regional: true, sponsor: true }, // 各类农场主（1212–1214）：WA 491 在列、190 基本不在列；SA 不在列（2026-11-30，v110 起不走 189/190）
	// 合并 main 时补上 main 的三个持证职业（visa.md §9 原本就列为合并时要做）。等级和能走哪条路是游戏取值，待平衡
	{ career: 'builder', title: '建筑工长', minLevel: 1, skilled: false, state: false, regional: true, sponsor: true }, // 133112 Project Builder：WA、SA 都只给 491（2026-11-30，v110 起不走 189/190）
	{ career: 'carer', title: '养老护理员', minLevel: 1, skilled: false, state: false, regional: false, sponsor: true }, // 423111：WA、SA 都不在列（2026-11-30 核实），保留 482→186 路
	{ career: 'it-support', title: 'ICT 支持工程师', minLevel: 0, skilled: false, state: true, regional: true, sponsor: true }, // 263212 / 313199：联邦 STSOL（190、491），不在 MLTSSL（v111 起不走 189）；WA、SA 都给 190、491
];

/**
 * 地区类别（现实：Home Affairs「Designated regional area postcodes」按邮编分三类；西澳、南澳没有第一类）。
 * 第二类（Cities and Major Regional Centres）：珀斯 6000–6038、6050–6083、6090–6182、6208–6211、6214、6556–6558；
 * 阿德莱德 5000–5171、5173–5174、5231–5235、5240–5252、5351、5950–5960。其余西澳、南澳邮编都是第三类。
 * 下表是游戏地点里落在第二类邮编范围的那些（地点 → 邮编；邮编按地点所在镇区填写，待逐个核对），没列的都按第三类。
 */
export const CATEGORY2_POSTCODES: Record<string, number> = {
	perth: 6000, fremantle: 6160, rottnest: 6161, mandurah: 6210,
	adelaide: 5000, glenelg: 5045, 'mclaren-vale': 5171, hahndorf: 5245,
};

/** 第二类邮编范围（同上，用来自检上表） */
export const CATEGORY2_RANGES: [number, number][] = [
	[6000, 6038], [6050, 6083], [6090, 6182], [6208, 6211], [6214, 6214], [6556, 6558],
	[5000, 5171], [5173, 5174], [5231, 5235], [5240, 5252], [5351, 5351], [5950, 5960],
];

/** 签证过期时不能做的零工（雇佣性质；街头表演不算）。和学生签证工时用同一份清单（data/education.ts），合并时去掉了重复的定义 */
export { VISA_GIGS } from './education.ts';

/** 页面上显示的出处和免责声明 */
export const VISA_SOURCE = { name: 'Home Affairs', url: 'https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing' };
export const VISA_DISCLAIMER = '以官方为准、游戏简化，不是移民建议。';

/**
 * 第二十六轮 U9（按 A：只加提示，不开路线）：签证经验只在正式工作（清单职业、到够级别）上班时记，副业和开店都不算；游戏里也没有自雇或商业移民路线。
 * 现实：商业创新与投资签证（188）的商业创新、投资者、重大投资者、创业者四类，2024-07-31 起不再接受新申请
 * （legislation.gov.au F2024L00900 解释性说明，2026-12-06 查证；Home Affairs「BIIP closure and refunds」页对抓取返回 403，只读到搜索摘要）。
 */
export const SELF_EMPLOY_NOTE = '自雇（副业、开店）不计签证工作经验，游戏里也没有自雇移民路线（现实中商业创新签证 188 已于 2024 年 7 月 31 日停止接受新申请）。要攒移民经验，得保留一份清单职业的正式工作。';

// ---------- 打工度假签证（第二十六轮 U8，用户 2026-12-06 选 A；设计和出处见 visa.md §3.11） ----------
// 游戏里的背包客按中国护照算（data/sleep.ts：从 UTC+8 的华语地区飞来），持 462（Work and Holiday），不是 417。
// 现实出处（2026-12-06 查证）：
// - 指定工作的行业和地区：Migration (Specified work and areas for subclass 462 visas) Instrument (LIN 22/013) 2022，
//   2025-04-05 汇编版 F2025C00412 https://www.legislation.gov.au/F2022L00272/2025-04-05/2025-04-05/text/original/pdf（读到原文）。
// - 天数：第二签 88 天（约 3 个月）、第三签 179 天（约 6 个月）；2027-03-01 起第二签改为 120 天，2027-02-28 前递交的仍按 88 天。
//   Home Affairs 2026-11 新闻「Working holiday maker visa application rules are changing」https://www.homeaffairs.gov.au/News-subsite/Pages/2026-Nov/working-holiday-maker-visa-application-rules-are-changing.aspx
//   （页面对抓取返回 403，只读到搜索摘要，未读原文）；88 天、要在第一签有效期内做完、要有工资单和 super：australia.com 旅游局页面（读到原文）。
// - 中国护照：首签抽签（每年 5,000 个名额，第三方转述）、两年以上大学学历、英语证明：澳大利亚驻华使馆 462 材料清单（2026-03-31 版，读到原文）
//   https://china.embassy.gov.au/files/bjng/Checklist-462-Work-and-Holiday-China%20as%20at%2031%20Mar%202026_EN.pdf
// - 年龄 18–30（申请时）：Home Affairs 462 页面对抓取返回 403，**未核实**；游戏按最保守的 30 岁实现。
// - 同一雇主最多 6 个月（条件 8547）：Home Affairs「6 month work limitation」页面（只读到搜索摘要）。游戏**不实现**（见 visa.md §3.11）。
// - 采矿只对 417 算指定工作，462 不算（上面 LIN 22/013 里没有采矿）。

/** 指定工作的种类：现实 LIN 22/013 第 5–7 条里游戏有对应职业的三种（渔业、林业、救灾工作游戏里没有） */
export type WhmWork = 'cultivation' | 'construction' | 'hospitality';

/** 地区类别（LIN 22/013 附表 1）：north 北澳、regional 偏远地区、remote 偏僻和极偏僻地区 */
export type WhmArea = 'north' | 'regional' | 'remote';

export const WHM_WORK_LABEL: Record<WhmWork, string> = { cultivation: '农场种养', construction: '建筑', hospitality: '餐饮旅游' };
export const WHM_AREA_LABEL: Record<WhmArea, string> = { north: '北澳', regional: '偏远地区', remote: '偏僻地区' };

/** 每种指定工作要在哪些地区做才算（LIN 22/013：种养和建筑在北澳或偏远地区；餐饮旅游只在北澳或偏僻地区） */
export const WHM_WORK_AREAS: Record<WhmWork, WhmArea[]> = {
	cultivation: ['north', 'regional'],
	construction: ['north', 'regional'],
	hospitality: ['north', 'remote'],
};

/**
 * 哪些职业、零工算哪种指定工作（游戏对应，待核对）。
 * 采矿（miner、work-mine）对 462 不算；卡车司机、救生员、护理、IT 都不在 LIN 22/013 的行业里。
 */
export const WHM_CAREER_WORK: Record<string, WhmWork> = { farmhand: 'cultivation', builder: 'construction', barista: 'hospitality', bartender: 'hospitality', guide: 'hospitality' };
export const WHM_ACTIVITY_WORK: Record<string, WhmWork> = { 'work-farm': 'cultivation', 'work-cafe': 'hospitality' };

/**
 * 游戏地点 → 邮编（按地点所在镇区填写：尖峰石阵按瑟万提斯、波浪岩按海登、猴子米亚按德纳姆、卡瑞吉尼按汤姆普赖斯、巴罗萨按塔南达、
 * 袋鼠岛按金斯科特、弗林德斯山脉按霍克；待逐个核对）。没列的地点不算任何地区。
 */
export const WHM_POSTCODES: Record<string, number> = {
	perth: 6000, fremantle: 6160, rottnest: 6161, pinnacles: 6511, bunbury: 6230, 'margaret-river': 6285, albany: 6330, esperance: 6450,
	'wave-rock': 6359, kalgoorlie: 6430, geraldton: 6530, kalbarri: 6536, 'monkey-mia': 6537, exmouth: 6707, karijini: 6751,
	'port-hedland': 6721, broome: 6725, kununurra: 6743, mandurah: 6210, busselton: 6280, pemberton: 6260, 'coral-bay': 6701,
	adelaide: 5000, glenelg: 5045, hahndorf: 5245, barossa: 5352, 'mclaren-vale': 5171, 'victor-harbor': 5211, 'cape-jervis': 5204,
	'kangaroo-island': 5223, 'port-lincoln': 5606, 'coober-pedy': 5723, 'flinders-ranges': 5434, 'mount-gambier': 5290, ceduna: 5690,
};

const r = (...xs: (number | [number, number])[]): [number, number][] => xs.map((x) => (typeof x === 'number' ? [x, x] : x));

/** LIN 22/013 附表 1 里西澳、南澳的邮编（原文照抄；南澳不在北澳范围，偏远地区是南澳全部邮编） */
export const WHM_AREA_POSTCODES: Record<WhmArea, [number, number][]> = {
	north: r(872, 6537, 6642, 6646, 6701, 6705, 6707, [6710, 6714], 6716, 6718, [6720, 6722], 6725, 6726, 6728, 6740, 6743, 6751, 6753, 6754, 6758, 6760, 6762, 6765, 6770),
	regional: r([6041, 6044], [6055, 6056], 6069, 6076, [6083, 6084], 6111, [6121, 6126], [6200, 6799], [5000, 5999]),
	remote: r(
		6161, [6335, 6338], 6341, 6343, 6346, 6348, [6350, 6353], [6355, 6359], 6361, 6363, 6365, [6367, 6369], 6373, 6375, 6385, 6386,
		[6418, 6429], 6431, 6434, [6436, 6438], 6440, 6443, [6445, 6448], 6450, 6452, [6466, 6468], 6470, 6472, 6473, [6475, 6477],
		6479, 6480, 6484, [6487, 6490], 6515, [6517, 6519], 6536, 6605, 6606, 6608, 6609, [6612, 6614], 6616, 6620, 6623, 6625, 6627,
		6628, [6630, 6632], 6635, [6638, 6640], 6731, 6733, 6798, 6799,
		[5220, 5223], [5302, 5304], 5440, 5576, 5577, 5582, 5583, [5602, 5607], 5611, [5630, 5633], [5640, 5642], [5650, 5655], 5660,
		5661, 5670, 5671, 5680, 5690, 5713, 5715, 5717, 5719, 5720, [5722, 5725], [5730, 5734],
	),
};

/**
 * 打工度假签证的游戏数值。待平衡（交 Codex）：
 * - need：续第二年 / 第三年要在当前这张签证期间做满几天指定工作。现实 88 天 / 179 天（一年 365 天），按 daysPerYear 折算
 *   88 ÷ 365 × 60 ≈ 14.5 → 15、179 ÷ 365 × 60 ≈ 29.4 → 30。每个游戏日最多记 1 天（现实也是按天数算，满一天全职班算一天）。
 * - maxYears：现实最多三张（第三张要第二张期间做满 6 个月）。
 * - maxAge：现实申请时 18–30 岁（未核实，按最保守的 30）。
 * - startAge：背包客开局年龄（游戏自定），startIelts：开局雅思（现实中国护照要「functional English」，约雅思 4.5，游戏自定）。
 * - migrateMinDays：老存档迁移时，背包客至少还剩这么多天（见 visa-save.ts bindWhm）。
 */
export const WHM_RULES = { need: [15, 30], maxYears: 3, maxAge: 30, startAge: 24, startIelts: 4.5, migrateMinDays: 30, lapseDays: 28 /* 打工度假签证过期后多少天内还能直接申请 482 / 491 / 500（游戏宽限，待平衡，交 Codex）；见 visa.md §3.11 */ };
