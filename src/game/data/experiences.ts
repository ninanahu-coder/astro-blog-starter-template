// 收费体验：绑定地点，第一次体验进收藏册并加声望；重复只给心情。
// 集齐一个片区的全部体验获得称号。
import type { ExperienceDef } from '../core/types.ts';

/**
 * 片区以前版本的体验清单。旧存档没有 areas 字段时，按现在的清单或任何一个旧清单集齐过都算已获得称号，
 * 这样加了新体验以后，老玩家的称号不会掉，补齐新体验也不会再领一次奖励。以后给片区加体验时，把加之前的清单补在这里。
 */
export const AREA_HISTORY: Record<string, string[][]> = {
	perth: [['rottnest-cycle', 'prison-night', 'swan-cruise']],
	southwest: [['margaret-dinner', 'albany-whales', 'lucky-bay']],
	midwest: [['pinnacles-stars', 'kalbarri-skywalk', 'monkey-mia-feed']],
	goldfields: [['super-pit-tour', 'wave-rock-dawn']],
	north: [['whale-shark-swim', 'karijini-canyon', 'broome-camels', 'bungle-flight']],
	festival: [['fest-wildflower-walk', 'fest-race-day', 'fest-skyshow', 'fest-surf-final', 'fest-lantern-walk'], ['fest-wildflower-walk', 'fest-race-day', 'fest-skyshow', 'fest-surf-final', 'fest-long-table', 'fest-street-show', 'fest-ocean-cinema', 'fest-whale-watch', 'fest-lantern-walk']],
};

export const AREAS: Record<string, { name: string; title: string }> = {
	perth: { name: '珀斯周边', title: '珀斯通' },
	southwest: { name: '西南海岸', title: '西南漫游者' },
	midwest: { name: '中西部', title: '珊瑚海岸旅人' },
	goldfields: { name: '金矿区', title: '淘金客' },
	north: { name: '西北与金伯利', title: '北方探险家' },
	'sa-city': { name: '阿德莱德与山谷', title: '酒谷常客' },
	'sa-coast': { name: '弗勒里厄与南部海岸', title: '南大洋旅人' },
	'sa-outback': { name: '内陆与艾尔半岛', title: '内陆行者' },
	festival: { name: '节日', title: '节日达人' },
};

export const EXPERIENCES: ExperienceDef[] = [
	{ id: 'rottnest-cycle', name: '环岛骑行', loc: 'rottnest', area: 'perth', price: 60, minutes: 180, respect: 3, fx: { needs: { fun: 30, energy: -15 }, skills: { stamina: 1 } }, desc: '租一辆单车，绕岛一圈，见 20 个海湾。' },
	{ id: 'prison-night', name: '老监狱夜游', loc: 'fremantle', area: 'perth', price: 45, minutes: 90, respect: 3, hours: [18, 22], fx: { needs: { fun: 28, social: 8 } }, desc: '打着手电走过 19 世纪的牢房。' },
	{ id: 'swan-cruise', name: '天鹅河日落游船', loc: 'perth', area: 'perth', price: 80, minutes: 120, respect: 3, hours: [16, 20], exposed: 'sea', fx: { needs: { fun: 30, social: 15 } }, desc: '看着城市天际线被夕阳点亮。' },
	{ id: 'margaret-dinner', name: '酒庄晚宴', loc: 'margaret-river', area: 'southwest', price: 180, minutes: 180, respect: 4, hours: [17, 22], vipLevel: 4 /* 待平衡（交 Codex） */, fx: { needs: { fun: 40, social: 25, hunger: 60 } }, desc: '葡萄园里的长桌晚餐，七道菜配七款酒。' },
	{ id: 'albany-whales', name: '观鲸船', loc: 'albany', area: 'southwest', price: 110, minutes: 180, respect: 4, hours: [8, 15], exposed: 'sea', fx: { needs: { fun: 38 } }, desc: '座头鲸在船边跃出水面。' },
	{ id: 'lucky-bay', name: '幸运湾四驱一日游', loc: 'esperance', area: 'southwest', price: 90, minutes: 300, respect: 4, hours: [8, 12], fx: { needs: { fun: 35, energy: -10 } }, desc: '开上白沙滩，和袋鼠一起晒太阳。' },
	{ id: 'pinnacles-stars', name: '尖峰石阵观星', loc: 'pinnacles', area: 'midwest', price: 70, minutes: 150, respect: 4, hours: [19, 24], fx: { needs: { fun: 35 } }, desc: '没有光污染的银河，石柱在星光下像一片森林。' },
	{ id: 'kalbarri-skywalk', name: '峡谷天空步道', loc: 'kalbarri', area: 'midwest', price: 20, minutes: 90, respect: 3, hours: [6, 18], fx: { needs: { fun: 25 } }, desc: '悬在百米峡谷上方的透明步道。' },
	{ id: 'monkey-mia-feed', name: '海豚喂食志愿者', loc: 'monkey-mia', area: 'midwest', price: 30, minutes: 120, respect: 4, hours: [7, 11], fx: { needs: { fun: 30, social: 10 } }, desc: '在护林员指导下给野生海豚喂鱼。' },
	{ id: 'super-pit-tour', name: '超级矿坑参观', loc: 'kalgoorlie', area: 'goldfields', price: 40, minutes: 120, respect: 3, hours: [9, 16], fx: { needs: { fun: 22 } }, desc: '坐巴士下到坑底，看 200 吨的矿车。' },
	{ id: 'wave-rock-dawn', name: '波浪岩日出', loc: 'wave-rock', area: 'goldfields', price: 15, minutes: 90, respect: 3, hours: [5, 8], fx: { needs: { fun: 28 } }, desc: '晨光一点点爬上花岗岩的浪尖。' },
	{ id: 'whale-shark-swim', name: '与鲸鲨同游', loc: 'exmouth', area: 'north', price: 400, minutes: 480, respect: 8, hours: [7, 10], exposed: 'sea', fx: { needs: { fun: 55, energy: -25 }, skills: { swimming: 2 } }, desc: '宁格鲁礁外，和地球上最大的鱼并肩游。' },
	{ id: 'karijini-canyon', name: '峡谷探险', loc: 'karijini', area: 'north', price: 150, minutes: 360, respect: 6, hours: [7, 11], fx: { needs: { fun: 45, energy: -30 }, skills: { stamina: 2, survival: 1 } }, desc: '攀岩、溯溪、跳进天然泳池。' },
	{ id: 'broome-camels', name: '骆驼骑行看日落', loc: 'broome', area: 'north', price: 120, minutes: 90, respect: 4, hours: [16, 19], fx: { needs: { fun: 35 } }, desc: '凯布尔海滩上的经典驼队剪影。' },
	{ id: 'bungle-flight', name: '邦格尔邦格尔观光飞行', loc: 'kununurra', area: 'north', price: 550, minutes: 240, respect: 8, vipLevel: 5 /* 待平衡（交 Codex） */, hours: [6, 14], fx: { needs: { fun: 55 } }, desc: '从空中看蜂巢一样的橙黑条纹圆顶。' },
	// 第 2 轮实地采集（2026-12-07，OpenClaw market-intel 采集 + Claude 核对来源页，原始数据 tools/earth/openclaw/inbox/things-to-do-*-2026-12-07.json）。
	// 价格标「估」的是没采到官网价、按同类体验定的游戏价（待核）；其余是 2026 年官网价。
	{ id: 'bunbury-dolphin-cruise', name: '海豚生态游船', loc: 'bunbury', area: 'southwest', price: 65, minutes: 90, respect: 3, hours: [9, 15], exposed: 'sea', fx: { needs: { fun: 30 } }, desc: '在库姆班纳湾的平静海面上看野生宽吻海豚觅食、打闹，船长一路讲解。' },
	{ id: 'bunbury-dolphin-zone', name: '浅水区看海豚', loc: 'bunbury', area: 'southwest', price: 0, minutes: 60, respect: 3, hours: [8, 15], fx: { needs: { fun: 20 } }, desc: '站在海滩浅水里等野生海豚游进湾，有志愿者看着：不能摸、不能喂、不能一起游。' },
	{ id: 'geraldton-seal-kayak', name: '划皮划艇去海豹岩', loc: 'geraldton', area: 'midwest', price: 90 /* 估 */, minutes: 150, respect: 4, hours: [8, 14], exposed: 'sea', fx: { needs: { fun: 32, energy: -12 }, skills: { stamina: 1 } }, desc: '跟着向导从海滨出发划到海豹岩，看海狮趴在礁石上晒太阳。' },
	{ id: 'chapman-fishing', name: '鱼塘钓鲈鱼', loc: 'geraldton', area: 'midwest', price: 30 /* 估 */, minutes: 120, respect: 3, hours: [8, 17], fx: { needs: { fun: 22 } }, desc: '杰拉尔顿北边的持牌钓鱼园，场地借钓具，钓银鲈和淡水螯虾。' },
	{ id: 'hedland-harbour-tour', name: '港口游船', loc: 'port-hedland', area: 'north', price: 80, minutes: 120, respect: 4, hours: [8, 16], exposed: 'sea', fx: { needs: { fun: 28 } }, desc: '先在海员中心听讲解，再坐小艇绕着日夜不停的铁矿出口港，从巨型矿砂船旁边经过。' },
	{ id: 'hedland-tower', name: '港口塔楼参观', loc: 'port-hedland', area: 'north', price: 50, minutes: 60, respect: 3, hours: [9, 15], fx: { needs: { fun: 18 } }, desc: '登上船舶交通管制塔楼的五层观景室，看拖轮把大船引进港。' },
	{ id: 'mandurah-dolphin-cruise', name: '运河海豚游船', loc: 'mandurah', area: 'perth', price: 45 /* 估 */, minutes: 75, respect: 3, hours: [9, 16], exposed: 'sea', fx: { needs: { fun: 28 } }, desc: '从市中心码头出发，在运河和河口里找野生宽吻海豚。' },
	{ id: 'mandurah-jetski', name: '水上摩托生态线', loc: 'mandurah', area: 'perth', price: 160 /* 估 */, minutes: 60, respect: 4, hours: [9, 16], exposed: 'sea', fx: { needs: { fun: 40, energy: -10 } }, desc: '跟着向导骑水上摩托穿过皮尔-哈维河口，一路看鸟看海豚。' },
	{ id: 'busselton-observatory', name: '栈桥水下观测站', loc: 'busselton', area: 'southwest', price: 42, minutes: 105, respect: 4, hours: [9, 16], fx: { needs: { fun: 32 } }, desc: '坐小火车走完 1.8 公里的栈桥，再下到海面以下 8 米，隔着玻璃看珊瑚和鱼群。' },
	{ id: 'ngilgi-cave', name: '恩吉尔吉溶洞', loc: 'busselton', area: 'southwest', price: 25 /* 估 */, minutes: 60, respect: 3, hours: [9, 16], fx: { needs: { fun: 22 } }, desc: '下到石灰岩溶洞里，看钟乳石和石笋。' },
	{ id: 'gloucester-tree', name: '攀爬格洛斯特树', loc: 'pemberton', area: 'southwest', price: 17 /* 估 */, minutes: 60, respect: 4, hours: [8, 17], fx: { needs: { fun: 30, energy: -10 }, skills: { stamina: 1 } }, desc: '踩着钉在树干上的钢钉爬上 61 米高的卡里树，到 37 米高的瞭望台看整片森林。' },
	{ id: 'beedelup-falls', name: '比德卢普瀑布步道', loc: 'pemberton', area: 'southwest', price: 0 /* 估 */, minutes: 90, respect: 3, hours: [7, 17], fx: { needs: { fun: 20 } }, desc: '沿卡里林里的步道走到瀑布边的吊桥。' },
	{ id: 'coral-bay-snorkel', name: '比尔斯湾浮潜', loc: 'coral-bay', area: 'north', price: 0 /* 估 */, minutes: 120, respect: 4, hours: [8, 16], exposed: 'sea', fx: { needs: { fun: 32, energy: -8 }, skills: { swimming: 1 } }, desc: '从沙滩直接走进海里，几步就是珊瑚礁，蝠鲼和礁鱼就在脚下。' },
	{ id: 'coral-bay-glass-boat', name: '玻璃底船看礁', loc: 'coral-bay', area: 'north', price: 50 /* 估 */, minutes: 90, respect: 3, hours: [9, 15], exposed: 'sea', fx: { needs: { fun: 30 } }, desc: '坐玻璃底船出海，不下水也能看礁鱼和海龟。' },
	{ id: 'rottnest-bayseeker', name: '环岛解说巴士', loc: 'rottnest', area: 'perth', price: 59, minutes: 105, respect: 3, hours: [9, 15], fx: { needs: { fun: 22 } }, desc: '坐带讲解的巴士绕岛一圈，在灯塔和几个海湾停下来拍照。' },
	{ id: 'pinnacles-drive', name: '石阵自驾环线', loc: 'pinnacles', area: 'midwest', price: 17, minutes: 60, respect: 3, hours: [8, 17], fx: { needs: { fun: 22 } }, desc: '开车走 4.5 公里的单行沙路，从成千上万根石灰岩柱中间穿过。' },
	{ id: 'great-ocean-drive', name: '大洋公路一日游', loc: 'esperance', area: 'southwest', price: 179, minutes: 210, respect: 4, hours: [9, 13], fx: { needs: { fun: 38, social: 10 } }, desc: '跟团沿海岸线兜风，停幸运湾的沙滩，最后在海边的精酿酒厂歇脚。' },
	{ id: 'hippos-yawn', name: '河马哈欠步道', loc: 'wave-rock', area: 'goldfields', price: 12, minutes: 60, respect: 3, hours: [6, 18], fx: { needs: { fun: 18 } }, desc: '绕着波浪岩走一公里，到一块张着大嘴的花岗岩「河马哈欠」。' },
	{ id: 'hamelin-stromatolites', name: '哈默林池叠层石', loc: 'monkey-mia', area: 'midwest', price: 0, minutes: 60, respect: 3, hours: [7, 18], fx: { needs: { fun: 18 } }, desc: '走木栈道看浅水里的叠层石，地球上最古老、至今还活着的生命形态之一。' },
	{ id: 'karijini-night-sky', name: '峡谷观星团', loc: 'karijini', area: 'north', price: 59, minutes: 90, respect: 4, hours: [19, 23], fx: { needs: { fun: 32 } }, desc: '在远离灯光的红土高原上，用望远镜看行星和南天星座。' },
	{ id: 'lake-argyle-cruise', name: '阿盖尔湖游船', loc: 'kununurra', area: 'north', price: 150 /* 估 */, minutes: 240, respect: 5, hours: [7, 16], exposed: 'sea', fx: { needs: { fun: 40 } }, desc: '在澳洲最大的人工湖上航行，看红色山崖、岩袋鼠和淡水鳄。' },
	{ id: 'sa-museum', name: '南澳博物馆', loc: 'adelaide', area: 'sa-city', price: 0, minutes: 120, respect: 3, hours: [10, 17], fx: { needs: { fun: 20 } }, desc: '北台地上的老博物馆，看巨型鱿鱼标本、恐龙化石和原住民文化展厅。' },
	{ id: 'adelaide-botanic', name: '植物园和老温室', loc: 'adelaide', area: 'sa-city', price: 0, minutes: 90, respect: 3, hours: [7, 17], fx: { needs: { fun: 18 } }, desc: '在植物园里慢慢走，进维多利亚时代的老玻璃温室看睡莲。' },
	{ id: 'glenelg-beachouse', name: '海滨游乐屋', loc: 'glenelg', area: 'sa-city', price: 30 /* 估 */, minutes: 120, respect: 3, hours: [10, 20], fx: { needs: { fun: 30, social: 5 } }, desc: '海边的老游乐场：室内水滑道、碰碰车、迷你高尔夫和两层街机。' },
	{ id: 'dolphin-sanctuary-kayak', name: '红树林划艇看海豚', loc: 'glenelg', area: 'sa-city', price: 60 /* 估 */, minutes: 120, respect: 4, hours: [8, 16], exposed: 'sea', fx: { needs: { fun: 30, energy: -10 }, skills: { stamina: 1 } }, desc: '在海豚保护区的红树林和潮滩之间划皮划艇，运气好有海豚跟在旁边。' },
	{ id: 'hahndorf-walk', name: '德式小镇历史导览', loc: 'hahndorf', area: 'sa-city', price: 30 /* 估 */, minutes: 90, respect: 3, hours: [10, 16], fx: { needs: { fun: 20 } }, desc: '跟着住在镇上的向导走老街，听普鲁士移民建镇的故事，看半木结构老房子。' },
	{ id: 'the-cedars', name: '画家海森故居', loc: 'hahndorf', area: 'sa-city', price: 15 /* 估 */, minutes: 60, respect: 3, hours: [10, 16], fx: { needs: { fun: 18 } }, desc: '参观风景画家汉斯·海森的老屋、画室和花园。' },
	{ id: 'barossa-tasting', name: '酒窖门品酒', loc: 'barossa', area: 'sa-city', price: 20 /* 估 */, minutes: 60, respect: 3, hours: [10, 17], fx: { needs: { fun: 25, social: 10 } }, desc: '在酒庄的酒窖门前坐下，从起泡酒一路尝到起泡设拉子。' },
	{ id: 'barossa-market', name: '巴罗萨农夫市集', loc: 'barossa', area: 'sa-city', price: 15 /* 估 */, minutes: 90, respect: 3, hours: [7, 12], fx: { needs: { fun: 15, social: 10, hunger: 25 } }, desc: '周六早上的农夫市集，买本地面包、果酱和刚出炉的德式香肠卷。' },
	{ id: 'shiraz-trail', name: '设拉子步道骑行', loc: 'mclaren-vale', area: 'sa-city', price: 30 /* 估 */, minutes: 120, respect: 3, hours: [8, 17], fx: { needs: { fun: 25, energy: -10 }, skills: { stamina: 1 } }, desc: '租辆单车沿废弃铁路改的 8 公里平缓步道穿过葡萄园。' },
	{ id: 'darenberg-cube', name: '魔方酒庄品酒', loc: 'mclaren-vale', area: 'sa-city', price: 20 /* 估 */, minutes: 90, respect: 3, hours: [10, 17], fx: { needs: { fun: 28 } }, desc: '在一座像魔方一样的玻璃酒庄里品酒，顺便逛楼里的「另类现实」小展馆。' },
	{ id: 'seal-island-cruise', name: '海豹岛游船', loc: 'victor-harbor', area: 'sa-coast', price: 55, minutes: 45, respect: 3, hours: [10, 15], exposed: 'sea', fx: { needs: { fun: 28 } }, desc: '从花岗岩岛出海，看海狮在岩石滩上晒太阳，偶尔有海豚跟船。' },
	{ id: 'granite-island-walk', name: '花岗岩岛环岛步道', loc: 'victor-harbor', area: 'sa-coast', price: 0, minutes: 60, respect: 3, hours: [7, 18], fx: { needs: { fun: 18 } }, desc: '走过堤道登上花岗岩岛，沿环岛步道看海鸟和大块圆石。' },
	{ id: 'deep-creek-walk', name: '深溪海崖徒步', loc: 'cape-jervis', area: 'sa-coast', price: 13 /* 估 */, minutes: 180, respect: 4, hours: [7, 16], fx: { needs: { fun: 25, energy: -15 }, skills: { survival: 1 } }, desc: '在深溪国家公园的海崖上走一段，看南大洋拍打石滩，路边有灰袋鼠。' },
	{ id: 'cape-jervis-fishing', name: '包船出海钓鱼', loc: 'cape-jervis', area: 'sa-coast', price: 150 /* 估 */, minutes: 300, respect: 4, hours: [6, 14], exposed: 'sea', fx: { needs: { fun: 35, energy: -10 } }, desc: '跟着包船出海，钓鲷鱼和乔治王鳕鱼。' },
	{ id: 'seal-bay-boardwalk', name: '海豹湾木栈道', loc: 'kangaroo-island', area: 'sa-coast', price: 21, minutes: 45, respect: 4, hours: [9, 16], fx: { needs: { fun: 28 } }, desc: '沿木栈道走下沙丘，看野生澳洲海狮在沙滩上睡觉。' },
	{ id: 'remarkable-rocks', name: '奇石和海拱', loc: 'kangaroo-island', area: 'sa-coast', price: 13 /* 估 */, minutes: 180, respect: 4, hours: [8, 17], fx: { needs: { fun: 32 } }, desc: '在弗林德斯蔡斯国家公园看风化成怪样子的巨石，再去海拱下看海狗。' },
	{ id: 'blue-lake-walk', name: '蓝湖环湖步道', loc: 'mount-gambier', area: 'sa-coast', price: 0, minutes: 75, respect: 3, hours: [7, 18], fx: { needs: { fun: 22 } }, desc: '绕着火山口湖走 3.6 公里，夏天湖水会变成很深的钴蓝色。' },
	{ id: 'umpherston-sinkhole', name: '天坑花园', loc: 'mount-gambier', area: 'sa-coast', price: 0, minutes: 45, respect: 3, hours: [7, 20], fx: { needs: { fun: 20 } }, desc: '走进一个塌陷的石灰岩天坑，坑底是蕨类和藤蔓的下沉花园。' },
	{ id: 'shark-cage-dive', name: '大白鲨笼潜', loc: 'port-lincoln', area: 'sa-outback', price: 550 /* 估 */, minutes: 480, respect: 8, hours: [6, 9], exposed: 'sea', fx: { needs: { fun: 55, energy: -20 } }, desc: '坐船去海王星群岛，在铁笼里看大白鲨从眼前游过。不用潜水证。' },
	{ id: 'sea-lion-swim', name: '与海狮同游', loc: 'port-lincoln', area: 'sa-outback', price: 150 /* 估 */, minutes: 180, respect: 5, hours: [8, 14], exposed: 'sea', fx: { needs: { fun: 42, energy: -12 }, skills: { swimming: 1 } }, desc: '跳进海里，好奇的野生海狮会围着你转圈。' },
	{ id: 'opal-mine-tour', name: '欧泊矿洞导览', loc: 'coober-pedy', area: 'sa-outback', price: 40, minutes: 90, respect: 3, hours: [10, 15], fx: { needs: { fun: 24 } }, desc: '戴上矿工头盔下到老矿道，用紫外灯照出岩壁里的欧泊。' },
	{ id: 'umoona-museum', name: '地下博物馆', loc: 'coober-pedy', area: 'sa-outback', price: 0, minutes: 60, respect: 3, hours: [8, 17], fx: { needs: { fun: 18 } }, desc: '免费逛一座挖在地下的博物馆，看欧泊怎么形成、小镇的人怎么住在地底。' },
	{ id: 'wangara-lookout', name: '环山观景台', loc: 'flinders-ranges', area: 'sa-outback', price: 0, minutes: 120, respect: 4, hours: [7, 16], fx: { needs: { fun: 28, energy: -15 }, skills: { stamina: 1 } }, desc: '走进威尔佩纳环山，往返两小时爬到观景台，看一整圈山脊围成的盆地。' },
	{ id: 'blinman-mine', name: '布林曼地下铜矿', loc: 'flinders-ranges', area: 'sa-outback', price: 35 /* 估 */, minutes: 60, respect: 3, hours: [10, 15], fx: { needs: { fun: 22 } }, desc: '下到 1860 年代的老铜矿里，看当年的矿工怎么挖铜。' },
	{ id: 'oyster-deck', name: '海上蚝台', loc: 'ceduna', area: 'sa-outback', price: 120, minutes: 120, respect: 4, hours: [9, 15], exposed: 'sea', fx: { needs: { fun: 38, hunger: 30 } }, desc: '坐驳船去 3 公里外的养蚝场，跟蚝农学开蚝，在海上平台吃半打生蚝。' },
	{ id: 'ceduna-jetty', name: '老栈桥看日落', loc: 'ceduna', area: 'sa-outback', price: 0, minutes: 60, respect: 3, hours: [17, 20], fx: { needs: { fun: 18 } }, desc: '走上老栈桥，看钓鱼的人收竿，太阳落进海湾。' },
	// 节日专属：只在对应节日期间开放（data/festivals.ts）
	{ id: 'fest-wildflower-walk', name: '野花节导览徒步', loc: 'kalbarri', area: 'festival', festival: 'wildflower', price: 25, minutes: 180, respect: 5, hours: [7, 16], fx: { needs: { fun: 40, energy: -12 }, skills: { survival: 1 } }, desc: '植物学家带队，认识二十种只在这里开的花。' },
	{ id: 'fest-race-day', name: '赛马日', loc: 'kalgoorlie', area: 'festival', festival: 'goldfields-cup', price: 60, minutes: 240, respect: 5, hours: [11, 18], fx: { needs: { fun: 40, social: 30 } }, desc: '看台、礼帽和冰镇香槟。' },
	{ id: 'fest-skyshow', name: '河岸烟火', loc: 'perth', area: 'festival', festival: 'skyshow', price: 0, minutes: 180, respect: 5, hours: [18, 23], fx: { needs: { fun: 45, social: 25 } }, desc: '带块野餐垫，等第一朵烟火升起来。' },
	{ id: 'fest-surf-final', name: '大师赛决赛日', loc: 'margaret-river', area: 'festival', festival: 'surf-pro', price: 40, minutes: 240, respect: 5, hours: [7, 16], fx: { needs: { fun: 42, social: 15 } }, desc: '站在悬崖上看世界冠军冲三米高的浪。' },
	{ id: 'fest-long-table', name: '酒庄长桌宴', loc: 'margaret-river', area: 'festival', festival: 'gourmet-escape', price: 70, minutes: 180, respect: 5, hours: [12, 20], fx: { needs: { fun: 38, social: 30, hunger: 60 } }, desc: '和陌生人挨着坐，一道道本地菜吃到太阳下山。' },
	{ id: 'fest-street-show', name: '老街看杂耍', loc: 'fremantle', area: 'festival', festival: 'street-arts', price: 0, minutes: 150, respect: 5, hours: [10, 21], fx: { needs: { fun: 42, social: 20 } }, desc: '往帽子里扔几个硬币，看他们把火把抛到三米高。' },
	{ id: 'fest-ocean-cinema', name: '海边露天电影', loc: 'exmouth', area: 'festival', festival: 'whale-shark', price: 15, minutes: 150, respect: 5, hours: [18, 23], fx: { needs: { fun: 40, social: 20 } }, desc: '躺在沙地上看纪录片，银幕后面就是海。' },
	{ id: 'fest-whale-watch', name: '捕鲸站观鲸', loc: 'albany', area: 'festival', festival: 'whale-season', price: 0, minutes: 180, respect: 5, hours: [8, 16], fx: { needs: { fun: 42, social: 15 } }, desc: '站在当年的瞭望台上，看鲸鱼一次次喷出水柱。' },
	{ id: 'fest-lantern-walk', name: '花车游行', loc: 'broome', area: 'festival', festival: 'pearl-festival', price: 0, minutes: 150, respect: 5, hours: [17, 22], fx: { needs: { fun: 42, social: 25 } }, desc: '跟着巨龙 Sammy 和一辆辆花车穿过唐人街。' },
	// 第 2 轮节日（2026-12-07 采集）的专属体验
	{ id: 'fest-lantern-float', name: '放河灯', loc: 'bunbury', area: 'festival', festival: 'south-west-japan', price: 0, minutes: 120, respect: 5, hours: [17, 21], fx: { needs: { fun: 40, social: 20 } }, desc: '把写了愿望的纸灯放进水里，看它们一盏盏漂远。' },
	{ id: 'fest-lights-cruise', name: '圣诞灯饰游船', loc: 'mandurah', area: 'festival', festival: 'christmas-lights', price: 45, minutes: 60, respect: 5, hours: [19, 23], exposed: 'sea', fx: { needs: { fun: 40, social: 15 } }, desc: '坐船慢慢穿过发光的运河，每家的灯都不一样。' },
	{ id: 'fest-sunshine-market', name: '阳光节夜市', loc: 'geraldton', area: 'festival', festival: 'sunshine-festival', price: 0, minutes: 180, respect: 5, hours: [16, 22], fx: { needs: { fun: 38, social: 25 } }, desc: '吃一圈夜市摊，等草地上的乐队开唱。' },
	{ id: 'fest-fringe-show', name: '看一场边缘艺术节演出', loc: 'adelaide', area: 'festival', festival: 'adelaide-fringe', price: 35, minutes: 120, respect: 5, hours: [18, 23], fx: { needs: { fun: 45, social: 15 } }, desc: '挑一顶帐篷钻进去，看一场你完全不知道会是什么的演出。' },
	{ id: 'fest-christmas-market', name: '逛圣诞市集', loc: 'hahndorf', area: 'festival', festival: 'christkindlmarkt', price: 0, minutes: 120, respect: 5, hours: [10, 21], fx: { needs: { fun: 36, social: 15, hunger: 20 } }, desc: '买一块姜饼，一摊一摊看过去。' },
	{ id: 'fest-tuna-toss', name: '看扔金枪鱼比赛', loc: 'port-lincoln', area: 'festival', festival: 'tunarama', price: 10, minutes: 120, respect: 5, hours: [10, 18], fx: { needs: { fun: 42, social: 20 } }, desc: '选手抡着整条（仿真）金枪鱼转圈扔出去，看谁扔得远。' },
	{ id: 'fest-opal-night', name: '欧泊节地下夜市', loc: 'coober-pedy', area: 'festival', festival: 'opal-festival', price: 0, minutes: 150, respect: 5, hours: [17, 22], fx: { needs: { fun: 40, social: 20 } }, desc: '在地下教堂和防空洞一样的地底空间里逛欧泊摊。' },
	{ id: 'fest-kimberley-moon', name: '金伯利月光音乐会', loc: 'kununurra', area: 'festival', festival: 'ord-valley-muster', price: 90, minutes: 240, respect: 5, hours: [17, 23], fx: { needs: { fun: 48, social: 25 } }, desc: '带块野餐垫坐在湖边草地上，月亮从山后升起来时乐队开唱。' },
	{ id: 'fest-ki-race-day', name: '乡村赛马日', loc: 'kangaroo-island', area: 'festival', festival: 'ki-racing', price: 30, minutes: 240, respect: 5, hours: [11, 18], fx: { needs: { fun: 40, social: 30 } }, desc: '戴顶帽子，挑一匹马喊到嗓子哑。' },
	{ id: 'fest-weekender-gig', name: '岩石下的音乐会', loc: 'wave-rock', area: 'festival', festival: 'wave-rock-weekender', price: 80, minutes: 240, respect: 5, hours: [15, 23], fx: { needs: { fun: 45, social: 20 } }, desc: '在花岗岩巨浪脚下听乐队一支接一支地演。' },
];

/** 重复体验只给心情的比例 */
export const REPEAT_FUN_SHARE = 0.5;
