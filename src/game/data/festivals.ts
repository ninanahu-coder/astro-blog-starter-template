// 节日：每年固定日期在固定地点举行，持续 days 天。
// 节日期间当地开放专属体验（见 experiences.ts 里带 festival 字段的条目）。
import type { FestivalDef } from '../core/types.ts';

export const FESTIVALS: FestivalDef[] = [
	// v179（2026-12-12）：逐个按官方来源核对现实日期，见 docs/earth-game/festivals-real-dates.md。
	// 折算同 core/sky.ts：春 9–11 月、夏 12–2 月、秋 3–5 月、冬 6–8 月，季内按比例；天数按现实长度约 3.25 天折 1 天，单日活动 1 天、多日至少 2 天、最多 6 天。
	// 同一天最多两个节日；跨季的只有珍珠节和阿德莱德边缘艺术节（现实里就跨月）。
	{ id: 'whale-season', name: '观鲸季开始', loc: 'albany', season: 'winter', day: 1, days: 3, desc: '六月到十月是西澳的观鲸季，鲸鱼游进乔治王湾，很多天不用望远镜在岸边就能看到。' },
	{ id: 'opal-festival', name: '欧泊节', loc: 'coober-pedy', season: 'winter', day: 4, days: 2, desc: '沙漠小镇一年一度的欧泊节：周六主街游行、拔河和烟火，周日在地下酒店吃早餐，还能自己去筛欧泊。' },
	// 珍珠节（Shinju Matsuri）：官网 2025 年 8/23–9/7、2027 年 8/27–9/12，每年 17 天；折成冬季第 26 天起 5 天（约 8/23–9/7，跨进春季）
	{ id: 'pearl-festival', name: '珍珠节', loc: 'broome', season: 'winter', day: 26, days: 5, desc: '冬末到初春热闹十几天：唐人街花车游行、巨龙 Sammy，傍晚在海滩放水灯，庆祝采珠人平安上岸。' },
	{ id: 'south-west-japan', name: '西南日本文化节', loc: 'bunbury', season: 'spring', day: 2, days: 4, desc: '九月里两周的日本文化节：太鼓、茶道和书法工作坊；最后一个周末两件大事：周六傍晚在海湾放灯，周日皇后花园办祭典日。' },
	{ id: 'wildflower', name: '野花季', loc: 'kalbarri', season: 'spring', day: 5, days: 5, desc: '七到十月是卡尔巴里的野花季，八九月开得最盛：国家公园里八百多种野花，峡谷和海崖上有蜘蛛兰、班克木和烟灌木。' },
	{ id: 'goldfields-cup', name: '卡尔古利杯赛马周', loc: 'kalgoorlie', season: 'spring', day: 11, days: 3, desc: '十月初的赛马周：周四汉南斯让磅赛，周六卡尔古利杯和奖金一百万的金马鞍赛。金矿区从 1896 年就开始赛马。' },
	{ id: 'sunshine-festival', name: '阳光节', loc: 'geraldton', season: 'spring', day: 11, days: 1, desc: '十月第一个周日，西澳办得最久的地方节（1959 年起）：市中心花车游行、宠物装扮游行，一整天的摊位和本地乐队。' },
	{ id: 'gourmet-escape', name: '玛格丽特河美酒美食节', loc: 'margaret-river', season: 'spring', day: 25, days: 2, desc: '十一月下旬的 Pair\'d 美酒美食节，以酒为主角：四道菜的长午宴、海滩边的海鲜派对，还有在溶洞里听的地下音乐会。' },
	{ id: 'christmas-lights', name: '运河圣诞灯饰', loc: 'mandurah', season: 'summer', day: 1, days: 6, desc: '十二月到一月初，运河边的人家在屋前挂满彩灯，比谁家的最好看；市中心还有一条免费的圣诞灯光步道。' },
	{ id: 'christkindlmarkt', name: '汉多夫圣诞周末', loc: 'hahndorf', season: 'summer', day: 4, days: 2, desc: '十二月中的一个周末，德式小镇的主街店铺开到晚上；Alec Johnston 公园连办三晚圣诞设计市集，一百四十多个南澳摊位，门票三块。' },
	{ id: 'tunarama', name: '金枪鱼节', loc: 'port-lincoln', season: 'summer', day: 15, days: 2, desc: '一月中林肯港的海边节：岸边的扔金枪鱼决赛、街头游行，还有海鲜试吃和烹饪示范。' },
	{ id: 'skyshow', name: '天鹅河烟火夜', loc: 'perth', season: 'summer', day: 18, days: 1, desc: '澳大利亚国庆日（1 月 26 日）晚上八点半，天鹅河上空一起放无人机灯光和烟火；下午朗利公园有家庭游乐区。' },
	{ id: 'ki-racing', name: '袋鼠岛赛马嘉年华', loc: 'kangaroo-island', season: 'summer', day: 25, days: 2, desc: '二月中岛上的乡村赛马：周四是轻松的赛马日，周六跑袋鼠岛杯，场边有时装比赛和长午宴。' },
	{ id: 'adelaide-fringe', name: '阿德莱德边缘艺术节', loc: 'adelaide', season: 'summer', day: 26, days: 6, desc: '全澳最大的艺术节：二月中到三月中的一个月里，全城一千五百多场喜剧、戏剧和卡巴莱，散在五百多个场地，连酒吧和俱乐部都变成了剧场。' },
	{ id: 'street-arts', name: '街头艺术节', loc: 'fremantle', season: 'autumn', day: 12, days: 2, desc: '每年复活节长周末，街头剧场、马戏和杂耍占满咖啡街、滨海公园和渔船港，比人还高的巨型木偶在街上巡游。' },
	{ id: 'surf-pro', name: '冲浪大师赛', loc: 'margaret-river', season: 'autumn', day: 15, days: 3, desc: '四月中的世界冲浪联赛分站：十一天的比赛窗口，每天早上看浪况决定比不比，主浪点和 The Box 都会用上。' },
	{ id: 'ord-valley-muster', name: '奥德谷集会', loc: 'kununurra', season: 'autumn', day: 23, days: 3, desc: '五月中东金伯利的十天集会：骑牛赛、星空下的原住民科罗博里舞、公园喜剧，最后一个周六在奥德河边开月光音乐会。' },
];
