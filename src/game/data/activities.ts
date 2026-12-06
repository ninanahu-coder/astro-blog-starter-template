// 地点互动：生活需求（吃/睡/洗/玩/聊）+ 能力成长 + 赚钱。数值集中在这里便于调参。
import type { Activity, LocationKind } from '../core/types.ts';

/** 有饭馆的城镇类地点（第二十六轮 U13）：城市、港口、小镇、海边小镇、矿区、岛 */
export const TOWN_KINDS: readonly LocationKind[] = ['city', 'port', 'town', 'coast', 'mining', 'island'];
/** 能露营的地点（第二十六轮 U13）：国家公园、内陆、海岸 */
export const CAMP_KINDS: readonly LocationKind[] = ['park', 'outback', 'coast'];
/** 在外面吃饭的活动（心愿「在外面吃顿好的」、主线「在外面吃一顿饭」都认） */
export const MEAL_ACTS = ['eat', 'eat-roadhouse'] as const;

export const ACTIVITIES: Activity[] = [
	// 第二十六轮 U13（loop-audit-r26.md D30）：「吃顿饭」只在城镇类地点（TOWN_KINDS）、营业时段；偏远的国家公园和内陆改去更贵的公路餐馆。
	// 营业时段和公路餐馆的价钱都是待平衡（交 Codex）。夜里饭馆关门时：便利店的能量棒、自己做饭；野外随时能「野外找吃的」
	{ id: 'eat', name: '吃顿饭', icon: '🍽️', kinds: [...TOWN_KINDS], hours: [6, 22], minutes: 40, fx: { moodlet: 'well-fed', cash: -18, needs: { hunger: 55, fun: 4 } }, requires: { cash: 18 }, desc: '填饱肚子。镇上的饭馆早 6 点到晚 10 点营业。' },
	{ id: 'eat-roadhouse', name: '公路餐馆吃饭', icon: '🍔', kinds: ['outback', 'park'], hours: [5, 22], minutes: 50, fx: { moodlet: 'well-fed', cash: -28, needs: { hunger: 55, fun: 2 } }, requires: { cash: 28 }, desc: '荒郊野外只有加油站边上的公路餐馆（roadhouse），汉堡薯条，比镇上贵。早 5 点到晚 10 点。' },
	{ id: 'forage', name: '野外找吃的', icon: '🌿', kinds: ['outback', 'park'], minutes: 90, fx: { needs: { hunger: 25, hygiene: -8 }, skills: { survival: 2 } }, desc: '不花钱，靠生存技巧。' },
	{ id: 'sleep-motel', name: '住旅馆', icon: '🛏️', bed: 'motel', kinds: ['city', 'port', 'town', 'coast', 'mining', 'island'], minutes: 480, fx: { asleep: true, moodlet: 'great-sleep', cash: -90, health: 15, needs: { energy: 100, hygiene: 40 } }, requires: { cash: 90 }, desc: '睡个整觉，顺便洗澡。' },
	// 第二十六轮 U13：露营只在国家公园、内陆和海岸（CAMP_KINDS），城里不能露营。城里没钱住旅馆时去救助中心过夜（免费，睡得比露营差、没有星空的好心情）
	{ id: 'sleep-camp', name: '露营过夜', icon: '⛺', bed: 'camp', kinds: [...CAMP_KINDS], minutes: 480, fx: { asleep: true, moodlet: 'camp-calm', health: 5, needs: { energy: 70, hygiene: -15, fun: 5 }, skills: { survival: 1.5 } }, desc: '免费。睡得不算舒服，但醒来看见满天星星，心里很静。' },
	{ id: 'sleep-shelter', name: '救助中心过夜', icon: '🛏️', bed: 'shelter', kinds: ['city', 'port', 'town', 'mining', 'island'], minutes: 480, fx: { asleep: true, moodlet: 'shelter-relief', health: 3, needs: { energy: 60, hygiene: 10 } }, desc: '免费。社区救助中心的过夜床位，大通铺睡不踏实，好歹能洗个澡。' },
	{ id: 'shower', name: '洗澡', icon: '🚿', kinds: ['city', 'port', 'town', 'coast', 'mining', 'island'], minutes: 20, fx: { cash: -5, needs: { hygiene: 80 } }, requires: { cash: 5 }, desc: '公共淋浴。' },
	{ id: 'swim', name: '下海游泳', icon: '🏊', tags: ['beach'], exposed: 'sea', minutes: 60, fx: { needs: { fun: 25, hygiene: 15, energy: -12 }, skills: { swimming: 2, stamina: 1 } }, desc: '海水清澈见底。' },
	{ id: 'snorkel', name: '浮潜', icon: '🤿', tags: ['reef'], exposed: 'sea', minutes: 120, fx: { moodlet: 'good-time', cash: -45, needs: { fun: 45, energy: -18 }, skills: { swimming: 3 }, respect: 1 }, requires: { cash: 45, skill: { swimming: 15 } }, hours: [7, 16], desc: '珊瑚礁浮潜，需要一点水性。' },
	{ id: 'surf', name: '冲浪', icon: '🏄', tags: ['surf'], exposed: 'sea', minutes: 120, fx: { moodlet: 'good-time', needs: { fun: 40, energy: -25 }, skills: { stamina: 2.5, swimming: 1.5 }, respect: 1 }, requires: { skill: { swimming: 20 } }, hours: [5, 19], desc: '世界级浪点。' },
	{ id: 'storm-watch', name: '看风暴', icon: '🌊', tags: ['beach'], weather: ['storm'], minutes: 60, fx: { needs: { fun: 25, energy: -5 }, skills: { survival: 1 } }, desc: '找个安全的高处，看巨浪一排排拍上岸。只在风暴天有。' },
	{ id: 'sunrise', name: '看日出', icon: '🌅', tags: ['beach'], weather: ['sunny', 'cloudy', 'hot', 'cold'], hours: [5, 8], minutes: 45, fx: { needs: { fun: 20, energy: -3 } }, desc: '早起一点，在海边看天一点点亮起来。只在不下雨的清晨（5 点到 8 点）。' },
	{ id: 'stargaze', name: '看星星', icon: '🌌', kinds: ['outback', 'park'], weather: ['sunny', 'cloudy', 'hot', 'cold'], hours: [20, 2], minutes: 90, fx: { needs: { fun: 30, energy: -8 }, skills: { survival: 1 } }, desc: '离城市够远，银河清清楚楚。只在没下雨的夜里（20 点到凌晨 2 点）。' },
	{ id: 'gym', name: '健身', icon: '🏋️', tags: ['gym'], minutes: 90, fx: { cash: -12, needs: { energy: -20, hygiene: -15, fun: 5 }, skills: { strength: 3, stamina: 1.5 } }, requires: { cash: 12 }, hours: [5, 23], desc: '练力量。' },
	// 运动（第 43 批，见 docs/earth-game/sports.md）：跑步、骑车两项日常运动，算进训练准备度。数值待平衡
	{ id: 'jog', name: '跑步', icon: '🏃', kinds: ['city', 'town', 'coast', 'port', 'park', 'island'], minutes: 45, hours: [5, 21], fx: { needs: { energy: -15, hygiene: -10, fun: 8 }, skills: { stamina: 1.5, strength: 0.3 } }, desc: '沿着河边或海边跑几公里，不花钱。' },
	{ id: 'cycle', name: '骑车', icon: '🚴', kinds: ['city', 'town', 'coast', 'port', 'park'], minutes: 90, hours: [5, 20], fx: { cash: -10, needs: { energy: -18, hygiene: -8, fun: 15 }, skills: { stamina: 1.5, strength: 1 } }, requires: { cash: 10 }, desc: '租一辆共享单车沿自行车道骑一圈。' },
	{ id: 'hike', name: '徒步探索', icon: '🥾', kinds: ['park', 'outback', 'coast', 'island'], minutes: 180, fx: { needs: { fun: 30, energy: -25, hygiene: -12 }, skills: { stamina: 2.5, survival: 2 }, respect: 1 }, desc: '用脚丈量这片土地。' },
	{ id: 'pub', name: '去酒吧坐坐', icon: '🍺', tags: ['pub'], minutes: 120, fx: { moodlet: 'good-time', cash: -30, needs: { social: 50, fun: 25, energy: -8 }, skills: { charisma: 2 } }, requires: { cash: 30 }, hours: [11, 24], desc: '和本地人聊聊。' },
	{ id: 'busk', name: '街头表演', icon: '🎸', kinds: ['city', 'port'], minutes: 120, fx: { cash: 35, needs: { social: 20, energy: -12 }, skills: { charisma: 2.5 } }, hours: [9, 21], desc: '赚点零钱，练练胆子。' },
	// 第 25 批（经济设计）：三种零工按「对口职业入门时薪 × 1.25 临时工加给」定价（core/economy.ts 的 casualPay，测试会核对），待平衡。
	// 原值：咖啡店 $110 / 4 小时、矿场 $520 / 10 小时（比矿工职业入门 $300 还高）、农场 $150 / 6 小时
	{ id: 'work-cafe', name: '咖啡店打工', icon: '☕', kinds: ['city', 'port', 'town', 'coast'], minutes: 240, fx: { cash: 100, needs: { energy: -22, fun: -12, social: 10 }, skills: { charisma: 1 } }, hours: [6, 18], desc: '时薪稳定的零工。' },
	{ id: 'work-mine', name: '矿场轮班', icon: '⛏️', kinds: ['mining'], minutes: 600, fx: { cash: 375, needs: { energy: -55, fun: -25, hygiene: -35 }, skills: { strength: 2, stamina: 1.5 } }, requires: { skill: { strength: 20 } }, desc: '又脏又累，但真赚钱。' },
	{ id: 'work-farm', name: '农场采摘', icon: '🍇', tags: ['wine'], minutes: 360, fx: { cash: 188, needs: { energy: -35, hygiene: -20 }, skills: { stamina: 2, strength: 1 } }, hours: [6, 16], desc: '背包客的经典零工。' },
	{ id: 'wine', name: '酒庄品酒', icon: '🍷', tags: ['wine'], minutes: 90, fx: { moodlet: 'good-time', cash: -40, needs: { fun: 35, social: 20 } }, requires: { cash: 40 }, hours: [10, 17], desc: '慢下来。' },
	{ id: 'market', name: '逛市集', icon: '🧺', tags: ['market'], minutes: 60, fx: { cash: -15, needs: { fun: 20, social: 15, hunger: 15 }, skills: { street: 1 } }, requires: { cash: 15 }, hours: [8, 14], desc: '砍价是一门手艺。' },
	{ id: 'clinic', name: '看医生', icon: '🏥', tags: ['hospital'], minutes: 60, fx: { cash: -80, health: 60 }, requires: { cash: 80 }, hours: [8, 20], desc: '恢复健康。' },
	{ id: 'charity-meal', name: '慈善午餐', icon: '🥣', kinds: ['city', 'port', 'town'], hours: [12, 13], minutes: 60, fx: { needs: { hunger: 50, social: 5, fun: -5 } }, desc: '教会和社区中心的免费午饭，只在中午开放。' },
	{ id: 'charity-dinner', name: '慈善晚餐', icon: '🍲', kinds: ['city', 'port', 'town'], hours: [18, 19], minutes: 60, fx: { needs: { hunger: 50, social: 5, fun: -5 } }, desc: '社区厨房的免费晚饭，傍晚开放。' },
	{ id: 'recycle', name: '捡空瓶换押金', icon: '♻️', minutes: 120, fx: { cash: 8, needs: { energy: -8, hygiene: -10, fun: -6 } }, desc: '哪里都能做，挣得最少。身无分文时凑路费用。' },
	{ id: 'rest', name: '歇一会儿', icon: '☕', minutes: 60, fx: { needs: { energy: 4 } }, desc: '找个阴凉地方坐一小时，等上班或等店开门。' },
	// 第 43 批：法庭判的社区服务，只有欠着小时时能做（core/law.ts）；做了不给钱、不涨能力
	{ id: 'community-service', name: '社区服务', icon: '🧹', kinds: ['city', 'town'], minutes: 240, fx: { needs: { energy: -15, fun: -5 } }, hours: [8, 16], desc: '法庭判的社区服务，每次 4 小时。' },
	{ id: 'lay-low', name: '低调几天', icon: '🕶️', minutes: 300, fx: { heat: -40, needs: { fun: -10, social: -10 } }, desc: '让麻烦值降下来。' },
];
