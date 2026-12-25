// 下班前的事（第三十一轮，docs/earth-game/work-events.md）：只在上完一个班之后抽（core/engine.ts 的 pickShiftEvent），到达城镇、真实地点都不会出现。
// 写法：shift 写职业、等级（都不写就是哪份工作都可能遇到）；结果里可以写 job（表现、加班、谈薪）和 rel（NPC 关系）。
// 说的都是「收工前后」的事：文案不写死钟点，别写和班次时间对不上的「早高峰」「天黑了」「午饭」（同一份工作的收工时间能差好几个小时）。
// 做到最高职位的玩家自己就是店长、工长、队长、主管：能在那一级遇到的事，别写这些称呼（测试会查）。
// 效果数值都【待平衡】；文案是原创的。涉及现实规定的几条，依据写在设计文档第 1 节。
import type { GameEvent } from '../core/types.ts';
import { WEATHERS } from './weather.ts';

/** 同一件事两周内不再出现（游戏小时） */
const TWO_WEEKS = 336;
/** 会被问要不要加班的职业：司机和矿工一班已经 10 小时，不再往上加 */
const OVERTIME_JOBS = ['barista', 'lifeguard', 'guide', 'bartender', 'farmhand', 'builder', 'carer', 'it-support'];
/** 天天和客人打交道的职业 */
const FRONT_JOBS = ['barista', 'bartender', 'guide', 'lifeguard'];
/** 海里还会有人的天气（风暴天海滩没人下水） */
const SEA_OPEN = WEATHERS.filter((w) => !w.closesSea).map((w) => w.id);

export const WORK_EVENTS: GameEvent[] = [
	// ---------- 到时候必出：第一个班、谈薪 ----------
	{
		id: 'w-first-day', title: '第一个班上完了', icon: '👋', shift: { first: true }, weight: 0, cooldown: TWO_WEEKS,
		text: '带你的同事指了指储物柜、急救箱和逃生门，问：「还有什么想知道的？」',
		choices: [
			{ label: '问清楚工时怎么记、工资怎么算', ok: { text: '原来每次发薪都会给工资单，工时、时薪、扣了多少税都写在上面。你把第一张存进了手机。', fx: { minutes: 10, skills: { street: 1 } } } },
			{
				label: '把大家的名字都记一遍', check: { skill: 'charisma', dc: 30 },
				ok: { text: '一圈下来全叫对了，有人当场约你周五一起吃饭。', fx: { minutes: 15, needs: { social: 14 }, moodlet: 'warm-moment' } },
				fail: { text: '叫错了两个，大家笑成一团，反倒熟得更快。', fx: { minutes: 15, needs: { social: 8, fun: 4 } } },
			},
			{ label: '先回去歇着', ok: { text: '比想象中累。回去的路上，你把今天学的又过了一遍。', fx: { needs: { energy: 4 } } } },
		],
	},
	{
		id: 'w-review', title: '老板约你谈谈', icon: '📈', shift: { review: true }, weight: 0,
		text: '老板把你叫到一边：「你这段时间一直很稳。坐下聊聊？」',
		choices: [
			{
				label: '摆出做成的事，要求加薪', check: { skill: 'charisma', dc: 50 },
				ok: { text: '你一条条说清楚：哪几天缺人是你顶的，哪些活是你理顺的。老板听完点了头。', fx: { minutes: 20 }, job: { raise: true } },
				fail: { text: '老板说今年预算紧，过阵子再谈。你把今天没说清楚的地方记了下来。', fx: { minutes: 20, needs: { fun: -4 }, skills: { charisma: 1 } } },
			},
			{ label: '不谈钱，要半天清闲', ok: { text: '老板爽快地答应了，让你把剩下的活交给别人，坐着歇了好一会儿。', fx: { minutes: 10, needs: { energy: 15, fun: 12 } } } },
			{ label: '说现在这样就挺好', ok: { text: '老板拍了拍你的肩膀，顺口在别人面前夸了你两句。', fx: { minutes: 10, respect: 1, needs: { social: 5 } } } },
		],
	},

	// ---------- 哪份工作都可能遇到 ----------
	{
		id: 'w-overtime', title: '能多留一会儿吗', icon: '⏱️', shift: { careers: OVERTIME_JOBS }, weight: 3, cooldown: 168, need: { min: { energy: 15 } },
		text: '接班的同事临时请了病假。电话打到你这儿：「能不能多留一会儿？按加班算钱。」',
		choices: [
			{ label: '留两个小时', ok: { text: '你把接班同事的活顶了下来，电话那头松了一口气。', fx: { needs: { energy: -10, fun: -5 } }, job: { overtime: 120 } } },
			{ label: '最多一个小时', ok: { text: '你撑到下一个人赶来，交接完就走了。', fx: { needs: { energy: -5, fun: -2 } }, job: { overtime: 60 } } },
			{ label: '今天不行', ok: { text: '对方说理解，转头去打下一个电话。', fx: {} } },
		],
	},
	{
		id: 'w-swap', title: '能不能换个班', icon: '🗓️', shift: {}, weight: 2, cooldown: TWO_WEEKS,
		text: '同事拿着排班表来找你：孩子的学校有表演，想跟你换个班。',
		choices: [
			{ label: '换给对方', ok: { text: '对方连声道谢：「下回你有事，直接找我。」', fx: { respect: 1, needs: { social: 8, fun: -4 } } } },
			{ label: '说那天自己也有事', ok: { text: '对方说没关系，又去问下一个人了。', fx: { needs: { social: -2 } } } },
			{
				label: '帮着一起找人', check: { skill: 'charisma', dc: 35 },
				ok: { text: '问到第三个人就成了，两边都没耽误。', fx: { minutes: 15, respect: 1, needs: { social: 10 } } },
				fail: { text: '问了一圈都没空，最后只好重新排了一遍班。', fx: { minutes: 15, needs: { social: 4 } } },
			},
		],
	},
	{
		id: 'w-payslip', title: '工资单对不上', icon: '🧾', shift: {}, weight: 2, cooldown: TWO_WEEKS,
		text: '你翻了翻最近一张工资单，有个班少记了一个小时。',
		choices: [
			{ label: '拿着自己记的工时去对', ok: { text: '管工资的人翻出打卡记录，当场改了过来，一分没少。', fx: { minutes: 15, skills: { street: 1 } } } },
			{
				label: '约上几个同事一起核对', check: { skill: 'charisma', dc: 35 },
				ok: { text: '一对才发现不止你一个人少了。系统设置改过来以后，大家都补上了。', fx: { minutes: 30, respect: 2, needs: { social: 8 } } },
				fail: { text: '别人的都没问题，只有你的要改。好在也改过来了。', fx: { minutes: 30, needs: { social: 3 } } },
			},
			{ label: '算了，就一个小时', ok: { text: '你没吭声，心里却一直惦记着那点钱。', fx: { needs: { fun: -4 } }, job: { wageHours: -1 } } },
		],
	},
	{
		id: 'w-hazard', title: '没人管的隐患', icon: '⚠️', shift: {}, weight: 2, cooldown: TWO_WEEKS,
		text: '过道边有根电线破了皮，大家都绕着走，谁也没去报。',
		choices: [
			{ label: '拦起来，再写张隐患单', ok: { text: '你找了把椅子挡住，拍照报了上去。没两天线就换了，旁边还留着你写的提醒。', fx: { minutes: 15, respect: 1 }, job: { good: 1 } } },
			{
				label: '也绕着走', risk: 0.2,
				ok: { text: '今天没人出事。走的时候你又回头看了一眼。', fx: {} },
				fail: { text: '收拾东西时你自己绊了一下，手肘擦破一大块。', fx: { health: -4, needs: { fun: -6 } } },
			},
		],
	},
	{
		id: 'w-scold', title: '当众挨了一顿说', icon: '😬', shift: { levels: [0, 1] }, weight: 2, cooldown: TWO_WEEKS,
		text: '主管当着一屋子人说你动作太慢，声音不小。',
		choices: [
			{
				label: '等人散了，单独找主管谈', check: { skill: 'charisma', dc: 40 },
				ok: { text: '你说清楚了今天卡在哪一步。主管愣了一下：「是我没安排好，以后有事私下说。」', fx: { minutes: 10, respect: 1, needs: { fun: 3 } }, job: { good: 1 } },
				fail: { text: '话没谈拢，主管还是那句「快一点」。', fx: { minutes: 10, needs: { fun: -6 } } },
			},
			{ label: '忍一忍，先把活干完', ok: { text: '你闷头干到收工，一路上都在想这件事。', fx: { needs: { fun: -8 } } } },
			{
				label: '当场顶回去', risk: 0.5,
				ok: { text: '屋里安静了几秒。主管没再说什么，走开了。', fx: { needs: { fun: 3, social: -3 } } },
				fail: { text: '两个人都上了火，被同事劝开。主管在本子上记了一笔。', fx: { needs: { fun: -6, social: -5 }, moodlet: 'stressed' }, job: { good: -1 } },
			},
		],
	},
	{
		id: 'w-cake', title: '休息室里的蛋糕', icon: '🍰', shift: {}, weight: 2, cooldown: TWO_WEEKS,
		text: '休息室的桌上摆着蛋糕。有位同事今天过生日，大家正在凑份子。',
		choices: [
			{ label: '凑 $10，一起唱首歌', cost: 10, ok: { text: '歌唱得七零八落，过生日的人笑个不停，切给你一大块。', fx: { minutes: 15, needs: { hunger: 12, social: 12, fun: 8 } } } },
			{ label: '说声生日快乐', ok: { text: '对方还是塞给你一小块，说见者有份。', fx: { needs: { hunger: 5, social: 5 } } } },
		],
	},
	{
		id: 'w-sneeze', title: '带病上班的同事', icon: '🤒', shift: {}, seasons: ['autumn', 'winter'], weight: 2, cooldown: TWO_WEEKS,
		text: '旁边的同事一边打喷嚏一边干活，说自己是临时工，不上班就没有钱。',
		choices: [
			{ label: '劝对方早点走，剩下的你收尾', ok: { text: '你多干了半个小时。晚上收到一条很长的消息，最后一句是谢谢。', fx: { minutes: 30, respect: 1, needs: { energy: -6, social: 8 } } } },
			{ label: '离远一点，勤洗手', ok: { text: '你一天洗了十几次手，手都皱了，话也没说上几句。', fx: { needs: { hygiene: 4, social: -2 } } } },
			{
				label: '没当回事', risk: 0.3,
				ok: { text: '什么事也没有。', fx: {} },
				fail: { text: '还没到家，你的嗓子也开始不对劲了。', fx: { health: -2, illness: 'cold', needs: { energy: -5 } } },
			},
		],
	},
	{
		id: 'w-firstaid', title: '下班后的急救课', icon: '⛑️', shift: {}, hours: [10, 21], weight: 1, cooldown: TWO_WEEKS * 2,
		text: '公司请了急救员来教心肺复苏，下班后一个小时，自愿参加。',
		choices: [
			{ label: '留下来学', ok: { text: '你按着假人的胸口数到三十，胳膊都酸了，还学会了除颤仪怎么用。', fx: { minutes: 60, respect: 1, needs: { energy: -4 }, skills: { survival: 1 } } } },
			{ label: '改天再说', ok: { text: '你走到门口，还能听见里面在数「二十八、二十九、三十」。', fx: {} } },
		],
	},
	{
		id: 'w-note', title: '客人留的纸条', icon: '💬', shift: { careers: FRONT_JOBS }, weight: 2, cooldown: TWO_WEEKS,
		text: '同事递给你一张纸条，是今天的一位客人留下的：「谢谢你这么有耐心。」',
		choices: [
			{ label: '贴在休息室的墙上', ok: { text: '好几个人凑过来看。你有点不好意思，又有点高兴。', fx: { needs: { fun: 6, social: 6 }, moodlet: 'warm-moment' } } },
			{ label: '夹进钱包里', ok: { text: '哪天又累又烦的时候，可以拿出来看看。', fx: { needs: { fun: 10 } } } },
		],
	},
	{
		id: 'w-tips', title: '小费罐满了', icon: '💵', shift: { careers: ['barista', 'bartender'] }, weight: 2, cooldown: TWO_WEEKS,
		text: '小费罐攒了大半罐，今天该分了。',
		choices: [
			{ label: '按班次平分', ok: { text: '你分到一小把硬币和一张皱巴巴的纸币。', fx: { cash: 12, needs: { social: 4 } } } },
			{
				label: '提议拿去买点心', check: { skill: 'charisma', dc: 25 },
				ok: { text: '大家都说好。一盒点心摆在后厨，几分钟就空了。', fx: { minutes: 15, needs: { hunger: 10, social: 10, fun: 6 } } },
				fail: { text: '有人更想要现金，最后还是分了。', fx: { cash: 12 } },
			},
		],
	},
	{
		id: 'w-wallet', title: '捡到一个钱包', icon: '🪪', shift: { careers: FRONT_JOBS }, weight: 1, cooldown: TWO_WEEKS * 2,
		text: '收工打扫时，你在角落里捡到一个钱包。里面有证件，还有两张五十块。',
		choices: [
			{ label: '按失物登记，锁好', ok: { text: '你叫来一位同事，当面点了钱、写好登记单，一起锁进抽屉。', fx: { minutes: 10, respect: 1 }, unlocks: ['w-wallet-owner'] } },
			{
				label: '照着证件上的名字找找看', check: { skill: 'street', dc: 25 },
				ok: { text: '你在网上找到了同名的人，发了条消息过去。十分钟后对方就回了电话。', fx: { minutes: 20, respect: 1, skills: { street: 0.5 } }, unlocks: ['w-wallet-owner'] },
				fail: { text: '同名的人太多，你最后还是按失物登记，锁进了抽屉。', fx: { minutes: 30, respect: 1 }, unlocks: ['w-wallet-owner'] },
			},
			{ label: '放回原处，当没看见', ok: { text: '你把它推回墙角，锁门走了。路上又想起那张证件照，心里不大踏实。', fx: { needs: { fun: -5 } } } },
		],
	},
	{
		id: 'w-wallet-owner', title: '钱包的主人来了', icon: '🤝', shift: { careers: FRONT_JOBS }, weight: 0, locked: true, unlockDays: 21,
		text: '失主特地等到你收工，手里拎着一盒点心：「证件要是真丢了，补办得跑好几趟。」',
		choices: [
			{ label: '收下，拆开分给大家', ok: { text: '一盒点心很快就空了，连平时不吃甜的那位都拿了一块。', fx: { minutes: 15, respect: 1, needs: { hunger: 10, social: 12 } } } },
			{ label: '坐下来聊一会儿', ok: { text: '聊起来才知道，你们都是搬过好几次家的人。临走时对方留了电话。', fx: { minutes: 30, needs: { social: 16, fun: 5 }, moodlet: 'warm-moment' } } },
		],
	},
	// 带人以后才有的事
	{
		id: 'w-newbie', title: '跟不上的新人', icon: '🤝', shift: { levels: [1, 2] }, weight: 3, cooldown: TWO_WEEKS,
		text: '新来的同事跟不上节奏，手忙脚乱，眼圈都红了。',
		choices: [
			{
				label: '放慢速度，带着做一遍', check: { skill: 'charisma', dc: 35 },
				ok: { text: '第二遍就上手了。下班时新人在门口等着，跟你说了三次谢谢。', fx: { minutes: 20, respect: 1, needs: { social: 10, energy: -4 }, skills: { charisma: 1 } } },
				fail: { text: '你讲得太快，对方还是一脸茫然。你把步骤写在纸上，贴在了旁边。', fx: { minutes: 20, needs: { social: 5, energy: -4 } } },
			},
			{ label: '先替对方做完', ok: { text: '活是赶出来了，新人站在旁边，一句话也没说。', fx: { minutes: 15, needs: { energy: -8 } }, job: { good: 1 } } },
			{ label: '商量换个轻一点的岗位', ok: { text: '新人换到了轻一点的岗位，先练两周再说。', fx: { minutes: 5 } } },
		],
	},
	{
		id: 'w-roster', title: '明天还缺一个人', icon: '📋', shift: { levels: [2] }, weight: 3, cooldown: TWO_WEEKS,
		text: '明天的班还空着一个位置。你在群里问了一圈，没人接话。',
		choices: [
			{
				label: '一个个打电话问', check: { skill: 'charisma', dc: 45 },
				ok: { text: '第四个电话通了，对方说正好想多挣一点。', fx: { minutes: 20, respect: 1 }, job: { good: 1 } },
				fail: { text: '电话打完还是没人，你只好把两个岗位并成一个。', fx: { minutes: 30, needs: { fun: -5 } } },
			},
			{ label: '把活拆开，分给在岗的人', ok: { text: '每个人多干一点，总算排平了。有人嘟囔了两句。', fx: { minutes: 15, needs: { social: -4 } } } },
			{ label: '自己多顶一块', ok: { text: '你把自己的名字填了进去，闹钟往前拨了一个小时。', fx: { respect: 1, needs: { energy: -8, fun: -4 } } } },
		],
	},
	{
		id: 'w-complaint', title: '一封长长的投诉信', icon: '✉️', shift: { levels: [2] }, weight: 2, cooldown: TWO_WEEKS,
		text: '有人写来一封长长的投诉信，点名说的是你手下刚来一个月的新人。',
		choices: [
			{ label: '先听新人怎么说', ok: { text: '原来那天有人临时没来，新人一个人顶了两个岗。你回信道了歉，也把排班改了。', fx: { minutes: 30, respect: 1, needs: { social: 6, energy: -4 } }, job: { good: 1 } } },
			{
				label: '马上打电话道歉', check: { skill: 'charisma', dc: 45 },
				ok: { text: '对方没想到真有人回电话，说到最后反倒夸起你们来。', fx: { minutes: 20, respect: 2, skills: { charisma: 1 } } },
				fail: { text: '对方越说越气，你举着电话听了二十多分钟。', fx: { minutes: 25, needs: { fun: -8 } } },
			},
			{ label: '转给总部处理', ok: { text: '总部回了一封格式信，事情算是过去了。', fx: { needs: { fun: -2 } } } },
		],
	},

	// ---------- 咖啡店 ----------
	{
		id: 'w-barista-machine', title: '咖啡机漏水', icon: '☕', shift: { careers: ['barista'] }, weight: 3, cooldown: TWO_WEEKS,
		text: '离收工还有一会儿，咖啡机底下开始往外渗水，排队的还有六七个人。',
		choices: [
			{ label: '断电，打电话叫维修', ok: { text: '你关了电，贴上「稍等」。维修的人换了个垫圈，少卖了几杯，没人受伤。', fx: { minutes: 20, respect: 1 }, job: { good: 1 } } },
			{
				label: '改卖冰滴和瓶装饮料', check: { skill: 'charisma', dc: 35 },
				ok: { text: '你举着牌子招呼客人，居然卖得更快。', fx: { respect: 1, needs: { fun: 5 }, skills: { charisma: 1 } } },
				fail: { text: '客人看了看表，走了一半。', fx: { needs: { fun: -4 } } },
			},
			{
				label: '垫块毛巾接着做', risk: 0.4,
				ok: { text: '总算撑到了收工，毛巾拧出半桶水。', fx: { needs: { energy: -4 } } },
				fail: { text: '水流到了插座边，跳了闸，整间店黑了十分钟。', fx: { needs: { fun: -6 } }, job: { good: -1 } },
			},
		],
	},
	{
		id: 'w-barista-nuts', title: '蛋糕里有坚果吗', icon: '🥜', shift: { careers: ['barista'] }, weight: 3, cooldown: TWO_WEEKS,
		text: '客人指着柜台里的蛋糕，说自己对坚果过敏。蛋糕是外面送来的，标签不在手边。',
		choices: [
			{ label: '去后厨找出标签再回答', ok: { text: '标签上写着「可能含微量坚果」。客人松了口气，换了一份水果。', fx: { minutes: 5, respect: 1 }, job: { good: 1 } } },
			{ label: '说自己不确定，建议别点', ok: { text: '客人谢谢你说实话，只点了杯咖啡。', fx: { needs: { social: 4 } } } },
			{
				label: '说应该没有吧', risk: 0.35,
				ok: { text: '客人吃完没事。你后来看到标签，后背一阵发凉。', fx: { needs: { fun: -5 } } },
				fail: { text: '客人的嘴唇很快肿了起来，自己打了随身带的肾上腺素笔，救护车把人接走了。', fx: { minutes: 30, respect: -3, moodlet: 'stressed' }, job: { good: -1 } },
			},
		],
	},

	// ---------- 海滩救生队 ----------
	{
		id: 'w-guard-rip', title: '被离岸流带走的人', icon: '🌊', shift: { careers: ['lifeguard'] }, weather: SEA_OPEN, weight: 3, cooldown: TWO_WEEKS,
		text: '红黄旗外面，两个人被离岸流往外带，正拼命往回游。',
		choices: [
			{ label: '吹哨打手势，呼叫救生艇', ok: { text: '他们看懂了：别逆着游，举起一只手，仰面浮着。没几分钟，救生艇就到了。', fx: { respect: 2, needs: { energy: -4 } }, job: { good: 1 } } },
			{
				label: '抱上救生板下水', exposed: 'sea', check: { skill: 'swimming', dc: 50 },
				ok: { text: '你让他们抓住板子，顺着岸边的方向游出急流，再带回沙滩。岸上响起一片掌声。', fx: { respect: 3, needs: { energy: -14, fun: 8 }, skills: { swimming: 1 } }, job: { good: 1 } },
				fail: { text: '浪太大，你自己也呛了几口水，最后是队友开着救生艇把你们一起接了回来。', fx: { health: -4, respect: 1, needs: { energy: -18 } } },
			},
		],
	},
	{
		id: 'w-guard-shark', title: '无人机上的影子', icon: '🦈', shift: { careers: ['lifeguard'] }, weather: SEA_OPEN, weight: 3, cooldown: TWO_WEEKS,
		text: '无人机拍到三百米外有一条很长的影子，正慢慢往海滩这边来。水里还有十几个人。',
		choices: [
			{
				label: '拉警报，马上清场', check: { skill: 'charisma', dc: 30 },
				ok: { text: '不到五分钟，水里的人全上了岸。影子在浅滩外绕了一圈，游走了。', fx: { respect: 2 }, job: { good: 1 } },
				fail: { text: '有几个人没听见，你沿着水边跑了两趟，才把他们喊上来。', fx: { respect: 1, needs: { energy: -8 } } },
			},
			{
				label: '先看清楚是什么', risk: 0.35,
				ok: { text: '画面拉近，是一群海豚。你还是把时间和位置记进了当天的日志。', fx: { needs: { fun: 6 } } },
				fail: { text: '真是鲨鱼。清场晚了两分钟，事后全队坐下来复盘了很久。', fx: { respect: -1, needs: { fun: -8 } }, job: { good: -1 } },
			},
		],
	},

	// ---------- 旅游公司 ----------
	{
		id: 'w-guide-count', title: '少了一个人', icon: '🎒', shift: { careers: ['guide'] }, weight: 3, cooldown: TWO_WEEKS,
		text: '上车前点人数，少了一位。手机没有信号，天色也不早了。',
		choices: [
			{ label: '用卫星电话报给公司', ok: { text: '公司联系了护林员，二十分钟后在停车场另一头找到了人。', fx: { minutes: 25, respect: 1 }, job: { good: 1 } } },
			{
				label: '大家在车边等，你沿原路找', check: { skill: 'survival', dc: 40 },
				ok: { text: '你在第二个岔路口听见了哨子声，对方只是拐错了弯。', fx: { minutes: 45, respect: 2, needs: { energy: -8 }, skills: { survival: 1 } }, job: { good: 1 } },
				fail: { text: '你找了一大圈。回来时，那位客人已经坐在车里吃饼干了。', fx: { minutes: 60, needs: { energy: -12, fun: -3 } } },
			},
		],
	},
	{
		id: 'w-guide-heat', title: '还走不走环线', icon: '🌡️', shift: { careers: ['guide'] }, weather: ['hot'], weight: 4, cooldown: TWO_WEEKS,
		text: '行程上还有一段三公里的环线，可太阳正毒，已经有人说头晕了。',
		choices: [
			{ label: '改走树荫下的短线', ok: { text: '有两位客人嘀咕没看到最高的那块石头，但每个人都好好的。', fx: { respect: 1 }, job: { good: 1 } } },
			{
				label: '按原计划走完', risk: 0.4,
				ok: { text: '大家咬着牙走完了，照片拍得很漂亮，你的水壶也见了底。', fx: { minutes: 60, needs: { energy: -14, fun: 6 } } },
				fail: { text: '有位客人中了暑。你把人扶到阴凉处，往身上浇水扇风，等了很久才等到救护车。', fx: { minutes: 90, respect: -2, needs: { energy: -16 }, moodlet: 'stressed' }, job: { good: -1 } },
			},
		],
	},

	// ---------- 矿业公司 ----------
	{
		id: 'w-miner-belt', title: '传送带的怪声', icon: '⛏️', shift: { careers: ['miner'] }, weight: 3, cooldown: TWO_WEEKS,
		text: '三号传送带发出一种以前没听过的刮擦声，大家正在赶产量。',
		choices: [
			{ label: '停机，挂牌上锁再查', ok: { text: '托辊的轴承已经烫得冒烟，再转下去就要起火。第二天的班前会上，有人当着大家的面谢了你。', fx: { minutes: 20, respect: 2 }, job: { good: 1 } } },
			{
				label: '先记下来，继续转', risk: 0.35,
				ok: { text: '皮带一直转到了交班，下一班的人接手去查了。', fx: {} },
				fail: { text: '半小时后皮带断了，整条线停了好几个小时。', fx: { minutes: 30, needs: { energy: -6, fun: -6 } }, job: { good: -1 } },
			},
		],
	},
	{
		id: 'w-miner-birthday', title: '错过的生日饭', icon: '📱', shift: { careers: ['miner'] }, weight: 3, cooldown: TWO_WEEKS,
		text: '收工才看到手机上的视频：家里人围着一桌菜过生日，给你留了个空位。',
		choices: [
			{ label: '走到信号好的坡上打回去', ok: { text: '视频卡了好几次。你隔着屏幕，跟大家一起吹了蜡烛。', fx: { minutes: 30, needs: { energy: -3, social: 12 }, moodlet: 'called-home' } } },
			{ label: '录一段话发过去', ok: { text: '你录了三遍，最后还是发了笑场的那一遍。', fx: { minutes: 10, needs: { social: 7 } } } },
			{ label: '太累了，先睡', ok: { text: '你把手机扣在枕头边，翻了好一会儿才睡着。', fx: { needs: { energy: 5, fun: -6, social: -4 } } } },
		],
	},

	// ---------- 货运公司 ----------
	{
		id: 'w-truck-tired', title: '眼皮往下掉', icon: '😴', shift: { careers: ['trucker'] }, weight: 3, cooldown: TWO_WEEKS,
		text: '离终点还有一百多公里，眼皮开始往下掉。再往前两公里有个休息区。',
		choices: [
			{ label: '停下来睡二十分钟', ok: { text: '闹钟响了两遍你才醒。灌了半瓶水，继续上路，晚到了一会儿。', fx: { minutes: 30, needs: { energy: 8 } } } },
			{
				label: '打给调度，改交货时间', check: { skill: 'charisma', dc: 30 },
				ok: { text: '调度说安全要紧，把卸货往后推了一个小时。', fx: { minutes: 45, needs: { energy: 12 } }, job: { good: 1 } },
				fail: { text: '调度不太高兴，不过还是同意你先歇一会儿。', fx: { minutes: 30, needs: { energy: 6, fun: -3 } } },
			},
			{
				label: '开窗，放大音乐接着开', risk: 0.35,
				ok: { text: '车是开到了，下车时你的腿都是软的。', fx: { needs: { energy: -6 } } },
				fail: { text: '你打了个盹，右边的轮子压上了路肩的碎石，惊出一身汗。', fx: { health: -3, needs: { fun: -8 }, moodlet: 'stressed' }, job: { good: -1 } },
			},
		],
	},
	{
		id: 'w-truck-cattle', title: '路中间的牛', icon: '🛣️', shift: { careers: ['trucker'] }, weight: 3, cooldown: TWO_WEEKS,
		text: '后半夜，在一段没有围栏的路上，车灯里突然出现三头牛，就站在路中间。',
		choices: [
			{
				label: '稳住方向，踩刹车', check: { skill: 'driving', dc: 45 },
				ok: { text: '车停在了二十米外。牛慢吞吞地走开，你的手心全是汗。', fx: { respect: 1, skills: { driving: 1 } }, job: { good: 1 } },
				fail: { text: '保险杠蹭到了一头，牛跑了，车灯碎了一个。你把位置报给了牧场。', fx: { minutes: 40, needs: { fun: -6 } } },
			},
			{
				label: '猛打方向躲开', risk: 0.5,
				ok: { text: '拖挂晃了两下，总算没翻。你在路边坐了好一会儿。', fx: { minutes: 20, needs: { fun: -5, energy: -5 } } },
				fail: { text: '拖挂甩了出去，整辆车斜在路边的沟里。你的肩膀被安全带勒青了一大片。', fx: { minutes: 120, health: -8, needs: { fun: -8 } }, job: { good: -1 } },
			},
		],
	},

	// ---------- 酒吧 ----------
	{
		id: 'w-bar-lastdrink', title: '「再来最后一杯」', icon: '🍺', shift: { careers: ['bartender'] }, weight: 3, cooldown: TWO_WEEKS,
		text: '一位熟客说话已经大舌头了，还把空杯子往前推：「再来最后一杯。」',
		choices: [
			{
				label: '递上一杯水，帮忙叫车', check: { skill: 'charisma', dc: 35 },
				ok: { text: '对方嘟囔了几句，还是坐上了车。下次再来的时候，专门跟你说了声谢谢。', fx: { minutes: 10, respect: 2 }, job: { good: 1 } },
				fail: { text: '对方拍了桌子，最后是保安把人劝走的。', fx: { minutes: 15, respect: 1, needs: { fun: -6 } } },
			},
			{ label: '叫同事来一起说', ok: { text: '同事说得很直接：不能再卖了。你在旁边默默记下了这句话怎么讲。', fx: { minutes: 5, skills: { street: 0.5 } } } },
			{
				label: '倒上，反正是最后一杯', risk: 0.35,
				ok: { text: '对方摇摇晃晃地走了。你一晚上没踏实。', fx: { needs: { fun: -5 } } },
				fail: { text: '正好碰上来检查执照的人。酒不能卖给已经喝醉的人，你和酒吧都要接受调查。', fx: { respect: -3, heat: 8, moodlet: 'stressed' }, job: { good: -1 } },
			},
		],
	},
	{
		id: 'w-bar-id', title: '证件忘在车里', icon: '🪪', shift: { careers: ['bartender'] }, weight: 3, cooldown: TWO_WEEKS,
		text: '两位看着很年轻的客人点了鸡尾酒，说证件忘在车里了。',
		choices: [
			{ label: '请他们去拿，看过再卖', ok: { text: '一个拿来了驾照，刚满十八；另一个再也没回来。', fx: { minutes: 5, respect: 1 }, job: { good: 1 } } },
			{ label: '推荐两杯无酒精的', ok: { text: '他们嘴上说没意思，喝完又各要了一杯。', fx: { needs: { social: 6, fun: 3 } } } },
			{
				label: '看着像成年，卖了', risk: 0.4,
				ok: { text: '他们喝完就走了。你一晚上都在看门口。', fx: { needs: { fun: -4 } } },
				fail: { text: '其中一个才十六岁，家长第二天就打来了电话。', fx: { respect: -3, heat: 8, needs: { fun: -6 } }, job: { good: -1 } },
			},
		],
	},

	// ---------- 农场 ----------
	{
		id: 'w-farm-piece', title: '按筐算钱吗', icon: '🍇', shift: { careers: ['farmhand'], levels: [0, 1] }, seasons: ['summer', 'autumn'], weight: 3, cooldown: TWO_WEEKS,
		text: '工头说这周可以改成按筐算钱：「手快的人挣得多。」',
		choices: [
			{ label: '先问：摘得慢有没有保底', ok: { text: '工头说有，按筐算也不能低于保底的时薪，每天的工时和筐数都要记下来。你心里有数了。', fx: { minutes: 5, needs: { fun: 3 }, skills: { street: 1 } } } },
			{
				label: '行，今天就冲一把', check: { skill: 'stamina', dc: 45 },
				ok: { text: '你一刻没停手，比按时薪多挣了一截。', fx: { needs: { energy: -12 }, skills: { stamina: 1 } }, job: { wageHours: 1.5 } },
				fail: { text: '果子又小又难摘，最后拿的还是保底，胳膊倒是酸了两天。', fx: { needs: { energy: -12 }, moodlet: 'sore' } },
			},
			{ label: '还是按时薪踏实', ok: { text: '你照着自己的节奏干，一排一排往前走。', fx: {} } },
		],
	},
	{
		id: 'w-farm-snake', title: '筐底下有条蛇', icon: '⚠️', shift: { careers: ['farmhand'] }, seasons: ['spring', 'summer', 'autumn'], weight: 3, cooldown: TWO_WEEKS,
		text: '你掀开一只空筐，底下盘着一条褐色的蛇，正抬着头看你。',
		choices: [
			{ label: '慢慢退开，叫大家离远点', ok: { text: '蛇自己钻进了草丛。你打电话叫了抓蛇的人，那一排先不进人。', fx: { minutes: 15, respect: 1 }, job: { good: 1 } } },
			{
				label: '找根棍子把它挑开', risk: 0.3,
				ok: { text: '它扭了几下溜走了。旁边的老工人直摇头：「下回别逞能。」', fx: { needs: { fun: -2 } } },
				fail: { text: '它一口咬在你的小腿上。大家让你躺着别动，给整条腿缠上加压绷带，叫了救护车。医院隔几个小时抽一次血，观察到第二天才放你走。', fx: { minutes: 720, asleep: true, health: -9, needs: { fun: -10 } } },
			},
		],
	},

	// ---------- 建筑工地 ----------
	{
		id: 'w-build-harness', title: '没系安全带的工友', icon: '⛑️', shift: { careers: ['builder'] }, weight: 3, cooldown: TWO_WEEKS,
		text: '一位工友图省事，没系安全带就上了屋面。',
		choices: [
			{
				label: '把人喊下来，递上安全带', check: { skill: 'charisma', dc: 30 },
				ok: { text: '对方骂骂咧咧地系上了。没过多久脚下一滑，是绳子把人拽住的。', fx: { respect: 3, needs: { social: 6 } }, job: { good: 1 } },
				fail: { text: '对方装作没听见。你叫来安全员，工地停下来重新讲了一遍安全。', fx: { minutes: 30, respect: 1, needs: { social: -4 } } },
			},
			{
				label: '当没看见', risk: 0.25,
				ok: { text: '今天没出事。你一整天都在往上看。', fx: { needs: { fun: -6 } } },
				fail: { text: '人从屋檐边滑了下来，摔断了手腕。第二天，安全检查员就到了工地。', fx: { respect: -3, needs: { fun: -8 }, moodlet: 'stressed' }, job: { good: -1 } },
			},
		],
	},
	{
		id: 'w-build-dig', title: '底下有没有管线', icon: '🔌', shift: { careers: ['builder'] }, weight: 3, cooldown: TWO_WEEKS,
		text: '今天得把沟先挖出来。地下有没有管线，没人说得清。',
		choices: [
			{ label: '先查地下管线图再动手', ok: { text: '图上标着一根燃气管，就在你要下铲的地方往左半米。', fx: { minutes: 30, respect: 2 }, job: { good: 1 } } },
			{
				label: '慢慢挖，留点神', check: { skill: 'street', dc: 35 },
				ok: { text: '挖到一半，你看见土里露出一截警示带，赶紧停了手。', fx: { needs: { energy: -8 }, skills: { street: 0.5 } } },
				fail: { text: '铲子碰断了一根通信线，整条街都断了网。', fx: { minutes: 60, respect: -2, needs: { fun: -6 } }, job: { good: -1 } },
			},
		],
	},

	// ---------- 养老院 ----------
	{
		id: 'w-care-meal', title: '没动过的饭菜', icon: '🍜', shift: { careers: ['carer'] }, weight: 3, cooldown: TWO_WEEKS,
		text: '一位老人把饭推到一边，说没胃口。记录上写着，昨天也没怎么吃。',
		choices: [
			{
				label: '坐下来陪着慢慢吃', check: { skill: 'charisma', dc: 35 },
				ok: { text: '聊起年轻时在农场给一大家子做饭的事，一碗汤不知不觉见了底。', fx: { minutes: 20, respect: 1, needs: { social: 12 } }, job: { good: 1 } },
				fail: { text: '只吃了几口。你把情况写进了交班记录。', fx: { minutes: 20, needs: { social: 6 } } },
			},
			{ label: '记下来，马上告诉护士', ok: { text: '护士查了查，是新换的药影响胃口，当天就联系了医生。', fx: { minutes: 10, respect: 2 } } },
			{
				label: '先收走，去忙别的', risk: 0.4,
				ok: { text: '接班的同事后来端了碗汤过去，老人喝了大半碗。', fx: { needs: { energy: 3, fun: -3 } } },
				fail: { text: '后来老人头晕，差点摔倒。大家查起来，你才想起没写记录。', fx: { needs: { fun: -8 } }, job: { good: -1 } },
			},
		],
	},
	{
		id: 'w-care-fall', title: '坐在地上的老人', icon: '🩺', shift: { careers: ['carer'] }, weight: 3, cooldown: TWO_WEEKS,
		text: '走廊里有位老人坐在地上，说自己没事，伸着手让你拉一把。',
		choices: [
			{ label: '先别动，按铃叫护士', ok: { text: '护士检查过，才用移位机把人扶起来。髋部有点肿，送去拍了片。', fx: { minutes: 25, respect: 2 }, job: { good: 1 } } },
			{
				label: '自己把人扶起来', check: { skill: 'strength', dc: 50 },
				ok: { text: '人扶起来了，看着没事。护士听说后还是提醒你：下次先叫人。', fx: { needs: { energy: -6 } } },
				fail: { text: '你腰上一酸，差点两个人一起倒下去。', fx: { health: -3, needs: { energy: -6 }, moodlet: 'sore' }, job: { good: -1 } },
			},
		],
	},

	// ---------- IT 公司 ----------
	{
		id: 'w-it-outage', title: '全公司都登不上', icon: '🔧', shift: { careers: ['it-support'] }, weight: 3, cooldown: TWO_WEEKS,
		text: '离下班还有十分钟，全公司突然都登不上系统，电话一个接一个。',
		choices: [
			{
				label: '先发通知，再一项项排查', check: { skill: 'street', dc: 45 },
				ok: { text: '是一张证书过期了。你二十分钟换好，群里一片感谢。', fx: { minutes: 20, respect: 2, skills: { street: 1 } }, job: { good: 1 } },
				fail: { text: '折腾到最后，才发现是供应商那边的故障。好在你隔一阵就发一次进度，没人催你。', fx: { needs: { energy: -8, fun: -4 } }, job: { overtime: 60 } },
			},
			{
				label: '把服务器全重启一遍', risk: 0.5,
				ok: { text: '居然好了，没人知道为什么，包括你。', fx: { minutes: 15, needs: { fun: 4 } } },
				fail: { text: '重启之后，起不来的东西更多了。供应商远程弄到很晚。', fx: { minutes: 120, needs: { energy: -10, fun: -8 } }, job: { good: -1 } },
			},
		],
	},
	{
		id: 'w-it-gift', title: '「老板」要买礼品卡', icon: '✉️', shift: { careers: ['it-support'] }, weight: 3, cooldown: TWO_WEEKS,
		text: '财务转来一封「老板」的邮件：马上买十张礼品卡，把卡号发过去，先别声张。',
		choices: [
			{ label: '先给老板打个电话核实', ok: { text: '老板正在开会，根本没发过。你拦下那个地址，又给全公司发了条提醒。', fx: { minutes: 15, respect: 2 }, job: { good: 1 } } },
			{
				label: '看看发件地址再说', check: { skill: 'street', dc: 35 },
				ok: { text: '域名里多了一个字母。你截了图，做成一页小教程。', fx: { minutes: 20, respect: 1, skills: { street: 1 } } },
				fail: { text: '你看着挺像真的，好在财务自己先打了电话。', fx: { needs: { fun: -5 } } },
			},
		],
	},

	// ---------- 和认识的人一起上班（rel：会改变和这位 NPC 的关系） ----------
	{
		id: 'w-npc-mia', title: '同行来尝一杯', icon: '☕', shift: { careers: ['barista'], npc: 'mia' }, locs: ['perth'], weight: 3, cooldown: TWO_WEEKS,
		text: '米娅路过你们店，往吧台边一靠：「听说你在这儿上班。让我尝尝你拉的花？」',
		choices: [
			{
				label: '做一杯最拿手的给她', check: { skill: 'charisma', dc: 35 },
				ok: { text: '她盯着杯子看了半天：「叶子挺像样的，手腕再松一点就更好了。」', fx: { minutes: 15, needs: { social: 10 }, skills: { charisma: 1 } }, rel: { npc: 'mia', n: 4 } },
				fail: { text: '奶泡打粗了。她还是喝完了：「我头一个月比这还难看。」', fx: { minutes: 15, needs: { social: 8 } }, rel: { npc: 'mia', n: 2 } },
			},
			{ label: '跟她吐槽今天最难缠的客人', ok: { text: '你们越说越起劲，她临走时扔下一句：「下次来我店里，换我讲。」', fx: { minutes: 20, needs: { social: 14, fun: 6 } }, rel: { npc: 'mia', n: 3 } } },
		],
	},
	{
		id: 'w-npc-bill', title: '交班时的比尔', icon: '⛏️', shift: { careers: ['miner'], npc: 'bill' }, locs: ['kalgoorlie'], weight: 3, cooldown: TWO_WEEKS,
		text: '更衣室门口，比尔正要去老酒吧，冲你晃了晃手里的纸袋：「刚出炉的肉派，多买了一个。」',
		choices: [
			{ label: '坐下来跟他一起吃', ok: { text: '他一边吃一边讲，哪条巷道的顶板爱掉渣，哪台车的刹车偏软。', fx: { minutes: 20, needs: { hunger: 22, social: 10 } }, rel: { npc: 'bill', n: 4 } } },
			{ label: '谢过他，带走路上吃', ok: { text: '他摆摆手：「趁热。」', fx: { needs: { hunger: 20 } }, rel: { npc: 'bill', n: 1 } } },
		],
	},
	{
		id: 'w-npc-dave', title: '戴夫的车停在旁边', icon: '🛣️', shift: { careers: ['trucker'], npc: 'dave' }, locs: ['port-hedland'], weight: 3, cooldown: TWO_WEEKS,
		text: '卸完货，戴夫的车正好停在旁边。他摇下车窗：「往南那段在修路，听我说两句再走。」',
		choices: [
			{ label: '听他把那段路讲完', ok: { text: '哪里限速、哪里只剩一条道、哪里能掉头，他记得比导航还清楚。', fx: { minutes: 20, needs: { social: 6 }, skills: { driving: 1 } }, rel: { npc: 'dave', n: 3 } } },
			{ label: '和他换着讲路上的怪事', ok: { text: '他讲了一只追着车跑了两公里的鸸鹋，你差点笑岔了气。', fx: { minutes: 30, needs: { social: 12, fun: 8 } }, rel: { npc: 'dave', n: 4 } } },
		],
	},
	{
		id: 'w-npc-ruby', title: '两个团碰上了', icon: '🎒', shift: { careers: ['guide'], npc: 'ruby' }, locs: ['karijini'], weight: 3, cooldown: TWO_WEEKS,
		text: '步道口，你的团和鲁比的团碰上了。她看了看天：「下面的水潭今天水位不低。」',
		choices: [
			{ label: '请她教你怎么看水位', ok: { text: '她指给你看岩壁上那道颜色深一点的线：「水过了这里，就别往下带人。」', fx: { minutes: 15, needs: { social: 6 }, skills: { survival: 1 } }, rel: { npc: 'ruby', n: 3 } } },
			{
				label: '提议两个团一起走', check: { skill: 'charisma', dc: 35 },
				ok: { text: '她在前面带路，你在后面压队，一个人也没落下。', fx: { minutes: 40, respect: 1, needs: { social: 12 } }, rel: { npc: 'ruby', n: 5 } },
				fail: { text: '两边的客人走得快慢差太多，走到一半又分开了。她笑着说：「下次先对对速度。」', fx: { minutes: 40, needs: { social: 6 } }, rel: { npc: 'ruby', n: 2 } },
			},
		],
	},
	{
		id: 'w-npc-mack', title: '麦克来借人手', icon: '🤝', shift: { careers: ['farmhand'], npc: 'mack' }, locs: ['kununurra'], seasons: ['spring', 'summer'], weight: 3, cooldown: TWO_WEEKS,
		text: '麦克开着皮卡停在地头：「我那边还剩半车芒果没装完，搭把手？」',
		choices: [
			{ label: '去帮他装完', ok: { text: '最后一筐码上车，他从里面挑了两个最熟的塞给你。', fx: { minutes: 45, needs: { energy: -8, hunger: 10, social: 8 }, skills: { strength: 0.5 } }, rel: { npc: 'mack', n: 5 } } },
			{ label: '今天真的干不动了', ok: { text: '他笑着挥挥手：「那就回去躺着，芒果跑不了。」', fx: { needs: { energy: 3 } }, rel: { npc: 'mack', n: 1 } } },
		],
	},
];
