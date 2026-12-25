// 第一批链式事件（第二十九轮，docs/earth-game/event-engine.md §9）：三位老 NPC 各一条 2–3 幕的短链。
// 写法：第一幕是普通事件（要和这位 NPC 有点交情才出现，一周最多一次，不限总次数：限了次数，拒绝几次第二幕就永远解不开），某个结果 unlocks 第二幕（带检定的选项成功、失败都解锁）；第二幕写 locked，解锁后到了那个地方、时段对了就优先出现，过期作废；
// 同一场景的下一幕用 then 接（then 的目标 weight 写 0，不会被随机抽到）。
// 一起做完事，交情也跟着涨（结果里的 rel，第三十一轮 D21）。
// 效果数值都【待平衡】；文案是原创的，人物沿用游戏自己的 NPC（data/npcs.ts）。
import type { GameEvent } from '../core/types.ts';

export const CHAIN_EVENTS: GameEvent[] = [
	// ---- 弗里曼特尔：老杰克的蟹笼 ----
	{
		id: 'chain-jack-net', title: '码头补网', icon: '🎣', locs: ['fremantle'], periods: ['dawn', 'day'], weight: 2, cooldown: 168,
		need: { rel: [{ npc: 'jack', min: 10 }] },
		text: '老杰克坐在码头的缆桩上补网，网中间破了一个脸盆大的洞。他看见你，把另一只梭子递了过来。',
		choices: [
			{
				label: '蹲下帮他补网', check: { skill: 'survival', dc: 25 },
				ok: { text: '你学着他的手法一格一格收紧，洞补上了。他拍拍网：「过两天一早我要出海拉蟹笼，缺个帮手，来不来？」', fx: { minutes: 40, needs: { social: 10 }, skills: { survival: 1 } }, unlocks: ['chain-jack-boat'], rel: { npc: 'jack', n: 3 } },
				fail: { text: '你越补越乱，他笑着把梭子拿了回去，不过还是说：「手笨没关系，过两天一早来帮我拉笼子。」', fx: { minutes: 40, needs: { social: 8 } }, unlocks: ['chain-jack-boat'], rel: { npc: 'jack', n: 2 } },
			},
			{ label: '打个招呼就走', ok: { text: '他冲你点点头，又低头干活了。', fx: { minutes: 5, needs: { social: 3 } } } },
		],
	},
	{
		id: 'chain-jack-boat', title: '天亮前出海', icon: '🦀', locs: ['fremantle'], periods: ['dawn'], weather: ['sunny', 'cloudy', 'hot', 'cold', 'rain'], weight: 0, locked: true, unlockDays: 7,
		text: '天还没亮，老杰克的小船已经发动了。他朝你招手：「上来吧，今天风不大。」',
		choices: [
			{
				label: '上船帮他拉蟹笼', exposed: 'sea', check: { skill: 'stamina', dc: 30 },
				ok: { text: '笼子一个接一个拉上来，挑出够尺寸的蓝花蟹，小的放回海里。回港后他分了你一份卖蟹的钱。', fx: { minutes: 180, cash: 40, needs: { energy: -20, fun: 25 }, skills: { stamina: 1 } }, then: 'chain-jack-tale', rel: { npc: 'jack', n: 4 } },
				fail: { text: '船一晃一晃，你一上午都靠在船边吹风。老杰克递给你一瓶水，回港路上还是讲起了往事。', fx: { minutes: 180, needs: { energy: -25, fun: 5 } }, then: 'chain-jack-tale', rel: { npc: 'jack', n: 3 } },
			},
			{ label: '晕船，在码头帮他卸货', ok: { text: '你在码头接住他扔上来的笼子，搬了一上午。他塞给你一点零钱：「下回再试试出海。」', fx: { minutes: 60, cash: 15, needs: { energy: -10, social: 10 } }, rel: { npc: 'jack', n: 3 } } },
		],
	},
	{
		id: 'chain-jack-tale', title: '回港路上', icon: '⚓', locs: ['fremantle'], weight: 0,
		text: '回港时太阳刚出来。老杰克点了根烟，说他年轻时也是坐了一个多月的船才到这里，第一份工就是在这个码头上剖鱼。',
		choices: [
			{ label: '认真听他讲完', ok: { text: '他讲了第一条自己的船、一场差点回不来的风暴，最后说：「人在哪儿扎下根，哪儿就是家。」', fx: { minutes: 30, respect: 1, needs: { social: 15, fun: 10 } }, rel: { npc: 'jack', n: 3 } } },
			{ label: '问他怎么学会看天气', ok: { text: '他指着天边的云教你看风向：「云往这边压，下午就别出海。」', fx: { minutes: 30, needs: { social: 10 }, skills: { survival: 1 } }, rel: { npc: 'jack', n: 2 } } },
		],
	},
	// ---- 珀斯：米娅的拉花比赛 ----
	{
		id: 'chain-mia-flyer', title: '拉花比赛的海报', icon: '☕', locs: ['perth'], periods: ['day'], weight: 2, cooldown: 168,
		need: { rel: [{ npc: 'mia', min: 10 }] },
		text: '米娅在咖啡馆门口贴海报：过几天城里有个拉花比赛，她报了名，可是缺个帮手递奶缸、跟评委讲解。',
		choices: [
			{ label: '答应周末去帮她', ok: { text: '她高兴得把海报贴歪了：「那说好了，比赛那天白天来城里找我！」', fx: { minutes: 15, needs: { social: 12 } }, unlocks: ['chain-mia-contest'], rel: { npc: 'mia', n: 3 } } },
			{ label: '说那几天没空', ok: { text: '她说没关系，下次店里有活动再叫你。', fx: { minutes: 5, needs: { social: 3 } } } },
		],
	},
	{
		id: 'chain-mia-contest', title: '拉花比赛', icon: '🏆', locs: ['perth'], periods: ['day'], weight: 0, locked: true, unlockDays: 10,
		text: '比赛现场挤满了人，蒸汽声此起彼伏。米娅深吸一口气，把奶缸塞到你手里：「轮到我们了。」',
		choices: [
			{
				label: '上台帮她讲解作品', check: { skill: 'charisma', dc: 35 },
				ok: { text: '你把她那杯天鹅拉花讲得头头是道，评委频频点头。米娅拿了第三名，下台时一把抱住你。', fx: { minutes: 120, respect: 2, needs: { social: 20, fun: 20 } }, rel: { npc: 'mia', n: 6 } },
				fail: { text: '你一紧张把讲稿忘了大半，好在米娅的拉花够漂亮，评委还是给了不错的分数。', fx: { minutes: 120, needs: { social: 12, fun: 10 } }, rel: { npc: 'mia', n: 4 } },
			},
			{ label: '在台下给她加油', ok: { text: '你在台下喊得最大声，米娅冲你比了个手势。没拿到名次，但她说下次还要来。', fx: { minutes: 120, needs: { social: 12, fun: 15 } }, rel: { npc: 'mia', n: 3 } } },
		],
	},
	// ---- 罗特内斯特岛：琳达的调查 ----
	{
		id: 'chain-linda-feed', title: '有人在喂短尾矮袋鼠', icon: '🌿', locs: ['rottnest'], periods: ['day'], weight: 2, cooldown: 168,
		need: { rel: [{ npc: 'linda', min: 10 }] },
		text: '路边几个游客正拿面包喂短尾矮袋鼠。琳达远远看见了，皱着眉朝那边走去，回头示意你一起。',
		choices: [
			{
				label: '帮琳达劝他们', check: { skill: 'charisma', dc: 30 },
				ok: { text: '你解释面包会让它们生病，游客不好意思地收起了袋子。琳达说：「下周一早我们做数量调查，缺人手，你来吗？」', fx: { minutes: 20, respect: 1, needs: { social: 10 } }, unlocks: ['chain-linda-survey'], rel: { npc: 'linda', n: 3 } },
				fail: { text: '游客不太听劝，最后是琳达亮出护林员证件才收手。她叹口气：「谢谢你帮腔。下周一早我们做数量调查，你也来吧。」', fx: { minutes: 20, needs: { social: 6 } }, unlocks: ['chain-linda-survey'], rel: { npc: 'linda', n: 2 } },
			},
			{ label: '站远一点看着', ok: { text: '琳达一个人过去处理了。你记住了：这里的动物不能喂。', fx: { minutes: 10, needs: { fun: 2 } } } },
		],
	},
	{
		id: 'chain-linda-survey', title: '清晨数袋鼠', icon: '📋', locs: ['rottnest'], periods: ['dawn', 'day'], weight: 0, locked: true, unlockDays: 14, animal: 'quokka',
		text: '天刚亮，琳达发给你一块记录板。你们沿着湖边的步道慢慢走，每看到一只短尾矮袋鼠就记一笔。',
		choices: [
			{
				label: '跟着她数、记位置', check: { skill: 'survival', dc: 30 },
				ok: { text: '你眼尖，灌木下面藏着的几只也没漏掉。琳达看了看记录板：「比上个月多了，今年雨水好。」', fx: { minutes: 150, respect: 2, needs: { fun: 20, energy: -10 }, skills: { survival: 1 } }, rel: { npc: 'linda', n: 5 } },
				fail: { text: '你数着数着就乱了，琳达笑着帮你核了一遍。早晨的湖边很安静，你也看了个够。', fx: { minutes: 150, needs: { fun: 15, energy: -10 } }, rel: { npc: 'linda', n: 4 } },
			},
		],
	},
];
