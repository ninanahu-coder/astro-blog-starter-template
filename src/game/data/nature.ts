// 自然现象（2026-12-07 起）：只在特定月份、时段、月相、潮汐、天气下出现的真实自然现象。玩家要算好日子赶到当地去看，第一次看到收进「自然图鉴」。
// 月份、时段、月相、潮汐条件按出处核过（出处见 source；采集和核对过程见 docs/earth-game/nature.md）。
// 体验数值（耗时、开心、声望、出现几率）是游戏设定，待 Codex 平衡；月份按南半球现实月份写，游戏日按 sky.ts 的对应折算。
import type { Hours } from '../core/types.ts';
import type { PeriodId } from '../core/time.ts';

export type NatureGroup = 'sky' | 'sea' | 'land';
export const NATURE_GROUPS: Record<NatureGroup, { name: string; icon: string }> = {
	sky: { name: '天空', icon: '🌌' },
	sea: { name: '海洋', icon: '🐋' },
	land: { name: '大地', icon: '🌼' },
};

export interface NatureDef {
	id: string;
	name: string;
	icon: string;
	group: NatureGroup;
	/** 能看到的游戏地点 */
	locs: string[];
	/** 现实月份（1–12）；和 doy 二选一 */
	months?: number[];
	/** 现实一年中的第几天（0 = 1 月 1 日）区间，含两端；起点大于终点表示跨年。流星雨这种只有几天的用它 */
	doy?: [number, number];
	/** 天色（按当地真实日出日落，sky.ts 的 skyPhase） */
	sky?: PeriodId[];
	/** 当地时钟的小时窗口 [开, 关)，和 sky 同时写时两个都要满足 */
	hours?: Hours;
	/** 月相：full 满月夜；dark 没有月光干扰；[a, b] 月龄（天）区间 */
	moon?: 'full' | 'dark' | 'not-full' | [number, number];
	/** 潮位低于这个高度（米，相对平均海面）时才露出来 */
	tideBelow?: number;
	/** 只在这些天气下看得到 */
	weather?: string[];
	/** 季节里也不是天天有：每个地点每天按这个几率出现（按地点和日子定，所有人一样） */
	chance?: number;
	/** 几率按整片天空算：同一晚所有地点一起有或一起没有（极光） */
	sharedChance?: boolean;
	/** 要花的钱（跟夜航船、门票）；不写就是免费 */
	price?: number;
	minutes: number;
	/** 开心值（第一次全额，以后 REPEAT_SHARE） */
	fun: number;
	/** 第一次看到的声望 */
	respect: number;
	desc: string;
	/** 在哪看、怎么看（界面上的说明） */
	how: string;
	source: string;
	/**
	 * 当地人才知道：从「好玩的事 第 2 轮」的本地常识里挑出和这个现象有关的（tools/earth/openclaw/inbox/things-to-do-*-2026-12-07.json），
	 * 主控逐条打开出处核对过原文。loc 写了就只在那个地点的卡片上显示
	 */
	local?: { text: string; source: string; loc?: string }[];
}

/** 看过的再去看，开心值打几折（待平衡） */
export const NATURE_REPEAT_SHARE = 0.4;
/** 一组集齐的额外声望（待平衡） */
export const NATURE_SET_BONUS = 6;

const CLEAR = ['sunny', 'hot', 'cold'];
const NOT_STORM = ['sunny', 'cloudy', 'hot', 'cold', 'rain'];
const SUNNY = ['sunny', 'hot'];
/** 暗夜观星地：远离城镇灯光的国家公园、内陆和岛（州旅游局观星指南、AstroTourismWA） */
const DARK_SKY = ['pinnacles', 'wave-rock', 'karijini', 'kalbarri', 'coober-pedy', 'flinders-ranges', 'kangaroo-island', 'ceduna'];

export const NATURE: NatureDef[] = [
	// ---------- 天空 ----------
	{
		id: 'staircase-moon', name: '登月阶梯', icon: '🌕', group: 'sky', locs: ['broome'], months: [3, 4, 5, 6, 7, 8, 9, 10], moon: 'full', sky: ['dusk', 'night'], hours: [17, 22], weather: CLEAR,
		minutes: 90, fun: 40, respect: 5,
		desc: '满月从罗巴克湾退潮后的泥滩上升起，月光在水洼和湿沙上铺成一级级发亮的台阶。',
		how: '3–10 月每个满月前后只有两三晚；傍晚去镇海滩（Town Beach）等月亮升起。免费。',
		source: 'https://www.visitbroome.com.au/info/staircase-to-the-moon-dates',
	},
	{
		id: 'milky-way', name: '银河季', icon: '🌌', group: 'sky', locs: DARK_SKY, months: [4, 5, 6, 7, 8, 9, 10], moon: 'dark', sky: ['night'], weather: CLEAR,
		minutes: 90, fun: 35, respect: 4,
		desc: '银河的拱从东南方升起横过头顶，6–8 月午夜时银心高悬在正南。',
		how: '4–10 月没月亮的晴夜，到远离城镇灯光的地方抬头看。双筒望远镜就够了。',
		source: 'https://astrotourismwa.com.au/milky-way-galaxy/',
	},
	{
		id: 'aurora', name: '南极光', icon: '🌈', group: 'sky', locs: ['albany', 'esperance', 'kangaroo-island', 'port-lincoln', 'mount-gambier', 'ceduna'], months: [3, 4, 5, 6, 7, 8, 9], moon: 'not-full', sky: ['night'], weather: CLEAR, chance: 0.1, sharedChance: true,
		minutes: 60, fun: 50, respect: 8,
		desc: '南边的天空泛起绿色和红色的光幕。要有很强的地磁暴，一年碰不上几次。',
		how: '晴朗没有满月的夜里，找朝南、没有灯光的海岸。现实里要看气象局太空天气的极光预警。',
		source: 'https://www.sws.bom.gov.au/Aurora/1/1',
	},
	{
		id: 'eta-aquariids', name: '宝瓶座 η 流星雨', icon: '🌟', group: 'sky', locs: DARK_SKY, doy: [120, 130], hours: [3, 6], sky: ['night'], weather: CLEAR,
		minutes: 90, fun: 35, respect: 5,
		desc: '黎明前划过的快流星，常拖着久久不散的尾迹。南半球看得比北半球好。',
		how: '5 月初高峰前后几晚，凌晨三点后到没灯光的地方躺下，朝东北方的低空看。',
		source: 'https://www.imo.net/calendar/',
	},
	{
		id: 'geminids', name: '双子座流星雨', icon: '⭐', group: 'sky', locs: DARK_SKY, doy: [342, 350], hours: [23, 3], sky: ['night'], weather: CLEAR,
		minutes: 90, fun: 35, respect: 5,
		desc: '一年里最强的流星雨，流星慢、颜色亮，偶尔有火流星。在南半球只有午夜前后看得到。',
		how: '12 月中高峰前后几晚，熬到半夜，朝北边的双子座方向看。',
		source: 'https://www.imo.net/calendar/',
	},
	// ---------- 海洋 ----------
	{
		id: 'whales-albany', name: '奥尔巴尼的鲸鱼', icon: '🐋', group: 'sea', locs: ['albany'], months: [6, 7, 8, 9, 10], sky: ['day'], weather: NOT_STORM, chance: 0.6,
		minutes: 60, fun: 30, respect: 3,
		desc: '座头鲸和南露脊鲸路过乔治王湾，不少日子从岸上就能看到喷水和翻起的尾鳍。',
		how: '6–10 月白天，沿埃伦湾木栈道或海边观景点看，不用坐船。',
		source: 'https://www.amazingalbany.com.au/plan-your-visit/explore-discover/whale-season.aspx',
	},
	{
		id: 'whales-perth', name: '罗特尼斯岛外的座头鲸', icon: '🐳', group: 'sea', locs: ['rottnest'], months: [8, 9, 10, 11, 12], sky: ['day'], weather: NOT_STORM, chance: 0.4,
		minutes: 60, fun: 28, respect: 3,
		desc: '冬春两季座头鲸经过珀斯外海，罗特尼斯岛周围最常见，偶尔跃出水面、拍打尾鳍。',
		how: '8–12 月白天，在岛上的海边盯着海面，运气好能看到；岛上没有专门的观鲸团。',
		source: 'https://www.rottnestisland.com/see-do/wildlife-nature/whale-watching',
	},
	{
		id: 'whales-victor-harbor', name: '邂逅湾的南露脊鲸', icon: '🐋', group: 'sea', locs: ['victor-harbor'], months: [6, 7, 8, 9], sky: ['day'], weather: NOT_STORM, chance: 0.6,
		minutes: 60, fun: 30, respect: 3,
		desc: '南露脊鲸母子游进邂逅湾的浅水区，离岸很近。',
		how: '6–9 月白天，带上双筒望远镜，沿海边步道和断崖（The Bluff）一带的观景点看。',
		source: 'https://southaustralia.com/guides/whale-watching-in-south-australia',
		local: [
			{ text: '当地观鲸船说：鲸鱼季是 6–9 月，7、8 月最稳；每年游进来的鲸数量差别很大，船上也不保证看得到。', source: 'https://www.thebigduck.com.au/southern-ocean-adventure' },
			{ text: '这里的南露脊鲸比东海岸常见的座头鲸大得多，但露出水面的动作少得多。这家观鲸船说，他们离鲸最近也保持 300 米。', source: 'https://www.thebigduck.com.au/southern-ocean-adventure' },
		],
	},
	{
		id: 'whales-head-of-bight', name: '大湾头的鲸群', icon: '🐋', group: 'sea', locs: ['ceduna'], months: [6, 7, 8, 9, 10], hours: [8, 17], sky: ['day'], weather: NOT_STORM, price: 20,
		minutes: 240, fun: 45, respect: 5,
		desc: '南露脊鲸最重要的繁殖地之一：崖下的浅滩上母鲸带着幼鲸，旺季能同时看到上百头。',
		how: '6–10 月观景台开放时（8–17 点），从塞杜纳往西开车大约三个小时；门票约 $20。',
		source: 'https://headofbight.com.au/about-head-of-bight/visitor-information',
	},
	{
		id: 'turtle-nesting', name: '海龟上岸产卵', icon: '🐢', group: 'sea', locs: ['exmouth', 'coral-bay'], months: [12, 1, 2, 3], sky: ['night'], weather: NOT_STORM, chance: 0.6,
		minutes: 90, fun: 40, respect: 5,
		desc: '雌龟夜里爬上沙滩挖坑产卵；大约两个月后，小海龟破壳摇摇晃晃爬向海。',
		how: '12–3 月夜里，跟护林员的讲解团去朱拉比海龟中心一带。不照光、压低身子、离海龟 15 米。',
		source: 'https://www.australiascoralcoast.com/see-do/marine-interactions/sea-turtles',
	},
	{
		id: 'coral-spawning', name: '珊瑚产卵', icon: '🐠', group: 'sea', locs: ['exmouth', 'coral-bay'], months: [3, 4], moon: [21.5, 25], sky: ['night'], weather: NOT_STORM, price: 120,
		minutes: 150, fun: 50, respect: 8,
		desc: '上百种珊瑚在同一夜一起放出卵和精子，海面浮起一片粉紫色的卵雾，像水下的烟火。',
		how: '3、4 月满月后大约一周多的那一两晚，跟夜航船出海（游戏估价 $120）。',
		source: 'https://www.westernaustralia.com/us/plan-my-trip/planning-tools/travel-stories/ningaloo-reef-coral-spawning',
	},
	{
		id: 'salmon-run', name: '鲑鱼洄游', icon: '🐟', group: 'sea', locs: ['esperance', 'albany', 'margaret-river'], months: [3, 4], sky: ['dawn', 'day'], weather: NOT_STORM, chance: 0.6,
		minutes: 60, fun: 25, respect: 3,
		desc: '成群的澳洲鲑鱼沿南岸往西游去产卵，浪里黑压压一片，岸边站满了钓鱼的人。',
		how: '3、4 月清晨和白天，去海滩看鱼群。真去礁石上钓鱼要穿救生衣。',
		source: 'https://www.wa.gov.au/government/media-statements/McGowan%20Labor%20Government/WA-salmon-boosts-our-economy-and-delivers-great-autumn-fishing-20200224',
	},
	// ---------- 大地 ----------
	{
		id: 'wildflowers-midwest', name: '中西部野花季', icon: '🌼', group: 'land', locs: ['kalbarri', 'geraldton', 'pinnacles'], months: [7, 8, 9, 10], sky: ['day'], weather: NOT_STORM,
		minutes: 90, fun: 32, respect: 3,
		desc: '荒野上铺开黄、白、粉色的永生花，峡谷边开着蜘蛛兰，石阵周围是蓝色的小百合。',
		how: '7–10 月白天开车去国家公园和保护区。花期每年随冬天的雨量变。',
		source: 'https://www.australiascoralcoast.com/see-do/wildflowers',
	},
	{
		id: 'wildflowers-esperance', name: '勒格朗角的春花', icon: '🌺', group: 'land', locs: ['esperance'], months: [9, 10, 11], sky: ['day'], weather: NOT_STORM,
		minutes: 60, fun: 25, respect: 2,
		desc: '勒格朗角一带的灌丛和路边成片开花，是埃斯佩兰斯春天的风景。',
		how: '9–11 月白天开车沿国家公园的路走。',
		source: 'https://www.visitesperance.com/faq/will-i-see-kangaroos-on-the-beach-cape-le-grand/',
		local: [
			{ text: '埃斯佩兰斯一带长着 29 种山龙眼（banksia），多数在 9 月到次年 1 月开花；春天 Neds Corner Road 和 Cascade Road 两边开得特别好。', source: 'https://www.visitesperance.com/attractions/wildflowers/' },
			{ text: '只长在这段海岸的艳丽山龙眼（Banksia speciosa），1801 年由植物学家罗伯特·布朗在幸运湾第一次采到。', source: 'https://www.visitesperance.com/attractions/wildflowers/' },
		],
	},
	{
		id: 'pink-lake-hutt', name: '赫特潟湖的粉色', icon: '🏞️', group: 'land', locs: ['kalbarri', 'geraldton'], hours: [10, 14], sky: ['day'], weather: SUNNY,
		minutes: 90, fun: 28, respect: 3,
		desc: '七十平方公里的潟湖被盐藻染成泡泡糖粉，有时偏淡紫甚至发红。',
		how: '全年都粉，晴天上午 10 点到下午 2 点最鲜艳；从格雷戈里港路的观景点走到湖边。不能下水。',
		source: 'https://www.australiascoralcoast.com/destinations/kalbarri-surrounds/pink-lake',
	},
	{
		id: 'pink-lake-macdonnell', name: '麦克唐奈湖的粉蓝两色', icon: '🏞️', group: 'land', locs: ['ceduna'], months: [12, 1, 2], sky: ['day'], weather: SUNNY,
		minutes: 120, fun: 30, respect: 3,
		desc: '堤道一边的湖水是照片一样的粉红，另一边还是蓝的。',
		how: '夏天（12–2 月）晴天最粉；从塞杜纳往西到佩农，再走一段土路上堤道。',
		source: 'https://southaustralia.com/guides/south-australia-s-pink-lake-bucket-list',
	},
	{
		id: 'blue-lake', name: '蓝湖变蓝', icon: '💧', group: 'land', locs: ['mount-gambier'], months: [12, 1, 2], sky: ['day'],
		minutes: 45, fun: 25, respect: 3,
		desc: '整个火山口湖从冬天的灰蓝变成耀眼的钴蓝，到夏末才慢慢暗下去。',
		how: '12 月到 2 月底最蓝（11 月底开始变色）；环湖的观景台全天免费开放。湖是饮用水水库，不能游泳。',
		source: 'https://www.abc.net.au/news/2025-11-23/why-is-mount-gambier-blue-lake-so-blue/106031572',
		local: [{ text: '大约 4000 年前，火山活动把浅层地下水烧成蒸汽，炸出几个火山口（maar）；火山口灌满地下水成了四个湖，如今只有蓝湖和山谷湖还有水。', source: 'https://www.environment.sa.gov.au/goodliving/posts/2025/07/mt-gambier-state-heritage-areas' }],
	},
	{
		id: 'dinosaur-footprints', name: '恐龙脚印', icon: '🐾', group: 'land', locs: ['broome'], tideBelow: -3, sky: ['dawn', 'day', 'dusk'],
		minutes: 60, fun: 28, respect: 4,
		desc: '甘索姆角红色砂岩下的岩面上，一串三趾恐龙脚印化石，平时泡在海水里。',
		how: '只有潮水退得很低的时候才露出来，查好潮汐趁白天去。免费。',
		source: 'https://www.visitbroome.com.au/info/staircase-to-the-moon-dates',
	},
];
