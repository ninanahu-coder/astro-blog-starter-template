// 主线剧情：按章推进，每章几个小目标，全部做到就结算本章、进入下一章。
// 目标分两种：
//   - 状态目标（state）：看存档现在的样子判断，例如「有一份工作」「去过弗里曼特尔」，做到的那一刻记下，之后丢了也不收回；
//   - 动作目标（act）：用和心愿一样的 WishDone 描述「哪种动作算一次」，n 次才算完成。
// 判定统一在 core/story.ts，不写针对单个目标的代码。奖励待平衡。
import type { Effect, WishDone, VenueOp } from '../core/types.ts';
import type { VisaKind } from './visas.ts';

export type StoryCheck =
	| { t: 'visited'; loc: string }
	| { t: 'places'; n: number } // 去过的地点数（含出生地）
	| { t: 'job' }
	| { t: 'home' }
	| { t: 'cash'; n: number }
	| { t: 'friend'; score: number } // 至少一位 NPC 好感达到 score
	// 以下供支线解锁和支线目标用（第 28 批）
	| { t: 'npc'; npc: string; score: number } // 指定 NPC 好感达到 score
	| { t: 'chapter'; n: number } // 主线已写完前 n 章
	| { t: 'side'; id: string } // 已完成某条支线
	| { t: 'checkins'; n: number } // 本人到场打卡过 n 个打卡点
	| { t: 'dex'; n: number } // 图鉴记下 n 种动物
	| { t: 'fishKinds'; n: number } // 钓到过 n 种鱼
	// 以下是第三、四章用的长线状态（第二十六轮 U1，quests-design.md §2.1）
	// 签证：现在持有、或拿到过 kinds 里的任一种。不在签证系统里的出身（kind 'none'：背包客、矿工、冲浪手等）看 alt，没写 alt 就算已达成
	| { t: 'visa'; kinds: VisaKind[]; alt?: StoryCheck }
	| { t: 'property'; n: number } // 名下有 n 套房
	| { t: 'cert'; n?: number; id?: string } // 持有某张证书或学历（id）；或者来了以后新拿到 n 张（出身自带的不算，见 data/origin-certs.ts）
	| { t: 'shop' } // 开着一家自己的店（开过、现在关了也算：biz.opened）
	| { t: 'side-n'; n: number } // 完成过 n 条支线
	| { t: 'career'; level: number } // 任一职业做到第 level 级（0 起，1 = 第二级）
	| { t: 'paper'; id: string }; // 落地清单里这件事办好了

export interface StoryStep {
	id: string;
	text: string;
	state?: StoryCheck;
	act?: WishDone;
	venue?: VenueOp[]; // 在真实地点做这些事也算一次（同心愿）
	n?: number; // 动作目标要做几次，默认 1
	at?: string; // 动作目标限定在这个游戏地点做（动作开始时人在这里）；带 at 的目标不接受真实地点
	/** 不在签证系统里的出身（visa.kind 'none'）看到的说法：签证类目标给他们换成等价的事，或者写明自动完成 */
	noVisa?: string;
}

export interface StoryChapter {
	id: string;
	title: string;
	intro: string;
	outro: string;
	steps: StoryStep[];
	reward: Effect; // 只用 cash、respect、moodlet（待平衡）
}

/** 不在签证系统里（非留学生出身，或老存档没有签证记录）。放在数据文件里：新手引导的回流卡片也要用，不拉进整套判定代码 */
export const noVisaRoute = (state: { visa?: { kind: VisaKind } }): boolean => (state.visa?.kind ?? 'none') === 'none';

/** 界面上显示的目标文字：不走签证的出身看 noVisa 那一句 */
export const stepText = (state: { visa?: { kind: VisaKind } }, step: StoryStep): string => (step.noVisa && step.state?.t === 'visa' && noVisaRoute(state) ? step.noVisa : step.text);

export const STORY: StoryChapter[] = [
	{
		id: 'first-week',
		title: '第一章 · 落地珀斯的头一周',
		intro: '飞机落地，口袋里的钱撑不了太久。先在这座城市里站稳脚：吃一顿热饭，认识几个人，出去走走。',
		outro: '一周下来，珀斯不再是地图上的一个点。你知道哪家咖啡便宜，也有人会在街上跟你打招呼了。',
		steps: [
			{ id: 'meal', text: '在外面吃一顿饭', act: { t: 'activity', ids: ['eat', 'eat-roadhouse', 'market'] }, venue: ['meal'] },
			{ id: 'chat', text: '和当地人聊聊天', act: { t: 'npc', acts: ['chat'] }, n: 2 },
			{ id: 'buy', text: '买一样用得上的东西', act: { t: 'buy' }, venue: ['groceries'] },
			{ id: 'freo', text: '坐车去弗里曼特尔看看', state: { t: 'visited', loc: 'fremantle' } },
			{ id: 'places', text: '去过 3 个地方', state: { t: 'places', n: 3 } },
		],
		reward: { cash: 50, respect: 2, moodlet: 'wish-done' },
	},
	{
		id: 'steady',
		title: '第二章 · 找到稳定工作和住处',
		intro: '新鲜感过去，账单来了。找份能长期做的工作，租个自己的地方，攒下第一笔应急钱。',
		outro: '有了钥匙，有了排班表，也有了一个会在你加班时帮你留一份晚饭的人。这座城市开始像家了。',
		steps: [
			{ id: 'job', text: '找到一份工作', state: { t: 'job' } },
			{ id: 'shifts', text: '上 5 个班', act: { t: 'job' }, venue: ['work'], n: 5 },
			{ id: 'home', text: '租下一个住处', state: { t: 'home' } },
			{ id: 'sleep', text: '在自己的住处睡一觉', act: { t: 'home', ops: ['sleep'] } },
			{ id: 'savings', text: '手上攒到 $500', state: { t: 'cash', n: 500 } },
			{ id: 'friend', text: '和一位当地人好感到 30', state: { t: 'friend', score: 30 } },
		],
		reward: { cash: 150, respect: 4, moodlet: 'wish-done' },
	},
	// 第三、四章（第二十六轮 U1，用户 2026-12-06 选 A）：目标全是状态条件，只看存档现在的样子，进了这章、条件已经满足的在下一次动作后自动打勾。
	// 每个出身都走得通：签证类目标对不走签证的出身换成等价的事（第三章：办好税号）或自动完成（第四章：本来就能长期留下）。
	// 门槛和奖励全部待平衡（交 Codex），见 quests-design.md §2.1。
	{
		id: 'roots',
		title: '第三章 · 在这里扎下根',
		intro: '日子转起来了，但临时的东西总会到期：签证、合同、手里那点积蓄。把身份办稳，把本事练成一张纸，在一行里站住脚。',
		outro: '你不再是刚落地的新人。同事会找你顶班，熟人会给你介绍活儿，信箱里寄来的也不只是账单。',
		steps: [
			{ id: 'visa-work', text: '拿到能全职工作的签证（485、482、491）或永居', state: { t: 'visa', kinds: ['graduate', 'graduate2', 'sponsored', 'regional', 'pr'], alt: { t: 'paper', id: 'tfn' } }, noVisa: '把税号（TFN）办下来，按本地的规矩报税' },
			{ id: 'cert', text: '考下一张职业证书或读完一门课', state: { t: 'cert', n: 1 } }, // 待平衡（交 Codex）：张数
			{ id: 'career', text: '把一份职业做到第二级', state: { t: 'career', level: 1 } }, // 待平衡（交 Codex）：级数
			{ id: 'sides', text: '完成 2 条支线', state: { t: 'side-n', n: 2 } }, // 待平衡（交 Codex）：条数（现在一共 4 条）
			{ id: 'close-friend', text: '和一位当地人好感到 60', state: { t: 'friend', score: 60 } }, // 待平衡（交 Codex）：好感
		],
		reward: { cash: 300, respect: 6, moodlet: 'wish-done' }, // 待平衡（交 Codex）
	},
	{
		id: 'home-ground',
		title: '第四章 · 把这里当成家', // 不写「西澳」：住在南澳（阿德莱德等）的玩家也走这一章
		intro: '这座城市已经认得你了。接下来的事都要花上好几个月：长期留下来的身份，一套写着你名字的房子，一门自己的生意。',
		outro: '房贷还有好多年，店里的账也要天天看。但每天回到的地方是自己的，门口的路你闭着眼都能走。这里成了你的家。',
		steps: [
			{ id: 'pr', text: '拿到永久居留（PR）', state: { t: 'visa', kinds: ['pr'] }, noVisa: '你本来就能长期留下（这一步自动完成）' },
			{ id: 'house', text: '买下一套自己的房子', state: { t: 'property', n: 1 } },
			{ id: 'shop', text: '开一家自己的店', state: { t: 'shop' } },
			{ id: 'certs', text: '来了以后拿到 2 张证书或学历', state: { t: 'cert', n: 2 } }, // 待平衡（交 Codex）：张数
			{ id: 'sides', text: '完成 3 条支线', state: { t: 'side-n', n: 3 } }, // 待平衡（交 Codex）：条数
		],
		reward: { cash: 800, respect: 10, moodlet: 'wish-done' }, // 待平衡（交 Codex）
	},
];
