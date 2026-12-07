// 节日：每年固定日期在固定地点举行，持续 days 天。
// 节日期间当地开放专属体验（见 experiences.ts 里带 festival 字段的条目）。
import type { FestivalDef } from '../core/types.ts';

export const FESTIVALS: FestivalDef[] = [
	{ id: 'wildflower', name: '野花节', loc: 'kalbarri', season: 'spring', day: 10, days: 3, desc: '峡谷和海崖上铺满野花，镇上摆起花市。' },
	{ id: 'goldfields-cup', name: '金矿杯赛马周', loc: 'kalgoorlie', season: 'spring', day: 20, days: 3, desc: '全矿区的人都换上礼帽，挤进赛马场。' },
	{ id: 'skyshow', name: '天鹅河烟火夜', loc: 'perth', season: 'summer', day: 14, days: 2, desc: '半个城市的人坐在河岸等天黑。' },
	{ id: 'surf-pro', name: '冲浪大师赛', loc: 'margaret-river', season: 'autumn', day: 8, days: 4, desc: '世界各地的冲浪手来挑战主浪点。' },
	// 珍珠节（Shinju Matsuri）：官网 2025 年 8/23–9/7、2027 年 8/27–9/12，每年 17 天；折成冬季第 26 天起 5 天（约 8/23–9/7，跨进春季）
	{ id: 'pearl-festival', name: '珍珠节', loc: 'broome', season: 'winter', day: 26, days: 5, desc: '冬末到初春热闹十几天：唐人街花车游行、巨龙 Sammy，傍晚在海滩放水灯，庆祝采珠人平安上岸。' },
	{ id: 'gourmet-escape', name: '美食季', loc: 'margaret-river', season: 'spring', day: 25, days: 3, desc: '酒庄的草坪上搭起长桌，厨师们拿本地的龙虾和松露比手艺。' },
	{ id: 'street-arts', name: '街头艺术节', loc: 'fremantle', season: 'autumn', day: 12, days: 4, desc: '杂耍、默剧和踩高跷的人占满了老街，路边随时有人表演。' },
	{ id: 'whale-shark', name: '鲸鲨节', loc: 'exmouth', season: 'autumn', day: 22, days: 3, desc: '鲸鲨回到宁格鲁礁，镇上办起海洋讲座和露天电影。' },
	{ id: 'whale-season', name: '观鲸季开幕', loc: 'albany', season: 'winter', day: 5, days: 3, desc: '座头鲸北上经过海湾，观鲸船和海边瞭望台这几天格外热闹。' },
	// 第 2 轮（2026-12-07）：OpenClaw 采集的真实年度节日，月份按南半球季节折成游戏季内日子；天数压缩到 2–6 天
	{ id: 'south-west-japan', name: '西南日本文化节', loc: 'bunbury', season: 'spring', day: 2, days: 4, desc: '皇后花园里挂满灯笼：太鼓、和服试穿、日本小吃摊，最后一晚放河灯。' },
	{ id: 'christmas-lights', name: '运河圣诞灯饰', loc: 'mandurah', season: 'summer', day: 1, days: 4, desc: '运河两岸两百多户人家挂满彩灯，整条水道亮成一片。' },
	{ id: 'sunshine-festival', name: '阳光节', loc: 'geraldton', season: 'spring', day: 10, days: 2, desc: '全城的社区节：花车游行、草地音乐会和夜市。' },
	{ id: 'adelaide-fringe', name: '阿德莱德边缘艺术节', loc: 'adelaide', season: 'summer', day: 20, days: 6, desc: '全澳最大的边缘艺术节：一个月里全城上百个场地都有小剧场、街头和喜剧。' },
	{ id: 'christkindlmarkt', name: '汉多夫圣诞市集', loc: 'hahndorf', season: 'summer', day: 3, days: 2, desc: '德式小镇上的圣诞市集：手工摊、姜饼和热红酒。' },
	{ id: 'tunarama', name: '金枪鱼节', loc: 'port-lincoln', season: 'summer', day: 17, days: 2, desc: '林肯港的海边节：扔金枪鱼比赛、现场音乐和海滩烟花。' },
	{ id: 'opal-festival', name: '欧泊节', loc: 'coober-pedy', season: 'winter', day: 4, days: 2, desc: '沙漠小镇一年一度的欧泊节：欧泊摊、展览和地下派对。' },
	{ id: 'ord-valley-muster', name: '奥德谷集会', loc: 'kununurra', season: 'autumn', day: 22, days: 4, desc: '东金伯利最大的节：音乐、喜剧、骑牛赛和原住民文化演出，压轴是湖边的星空音乐会。' },
	{ id: 'ki-racing', name: '袋鼠岛赛马嘉年华', loc: 'kangaroo-island', season: 'summer', day: 23, days: 2, desc: '岛上的乡村赛马：时装比赛、本地美食和一整天的比赛。' },
	{ id: 'wave-rock-weekender', name: '波浪岩音乐周末', loc: 'wave-rock', season: 'spring', day: 8, days: 2, desc: '波浪岩旁的长周末音乐节：露营、乐队和露天电影。' },
];
