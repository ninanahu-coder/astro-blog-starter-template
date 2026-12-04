// 首屏体积（第 34、35 轮）：页面脚本按浏览器那样分包打包，检查首屏那一块里没有只在某些页面才用的大文件，
// 并给首屏体积设上限（超了说明有大东西被静态导入进来了）。真实地点、地图库、二维码库都只能动态加载。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { WA } from '../../src/game/data/wa.ts';
import { getRegionBase, WA_BASE } from '../../src/game/data/wa-base.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
/**
 * 首屏脚本（esbuild 压缩后）的上限。首屏 = 入口 + 它静态 import 的分块（递归），动态 import() 的不算。
 * 历史：第 34 轮拆完约 327KB（Vite 实际构建约 259KB）；第 8、9 批长到约 374KB，上限 400KB。
 *
 * 第 41 批，用户 2026-11-20 选定「方案甲：两步走」（docs/earth-game/performance.md §3）：
 * 1. 现在是**临时值**：各分支全部合并期间，上限 = 合并后预计 540KB + 3% ≈ 560KB（gzip 175KB）。
 *    合并的人合完最后一个分支后重量一次（node tools/earth/bundle-report.mjs），把这两个数改成「实测 + 3%」。
 *    不要再「取各分支里最大的那个上限」：增量是相加的。
 * 2. 合并结束后做 P1（事件正文按需加载）+ P3（NPC 对话、小知识按需加载），再把上限降到 450KB、gzip 140KB。
 * 第 24 批（现实节日、公众假期的日期数据和时区规则约 7KB，屏蔽举报界面约 6KB）：本分支量法与 main 相同，合并时并入上面的临时上限。
 * 第 29 批（NPC 帮个小忙 17 条文案、关系变淡）正常长到约 401KB，上限提到 420KB。
 * 第 28 批（任务总览、支线、成就领奖、称号）约 +30KB，合并时并入上面的临时上限。
 * 真实地点约 87KB，打回首屏照样会超。
 * v36 新手引导（引导数据、纯函数、便签和回流卡片）约 +13KB，合并时并入下面的临时上限。
 * v22 主要路线（路线数据、到站和沿途事件、「附近」页的路线卡）约 +18KB，合并时并入下面的临时上限。
 * v31（宠物与野生动物）：宠物规则、数据、图鉴新动物和更新日志 +19.5KB（392.7KB → 412.2KB），上限提到 415KB。别的分支也加首屏内容时合并后要重测。
 * v32 公交、火车、步行（线路表、3 个事件、更新日志）让首屏到了约 400.6KB，上限提到 420KB（和 v22 主要路线分支同一个数）。
 * 第 25 批（经济、理财）：main 的 e429bcd 是 392,671 字节，理财（行情、存档字段、理财卡）加了约 7.6KB 到 400,250，上限提到 410KB。
 * 试过把理财卡改成按需加载，只省 600 字节（卡片和首屏共用几乎所有代码），不值得。
 * 同时改成「首屏 = 入口 + 它静态 import 的所有分块」：只量入口的话，按需加载会把共用代码挪进静态分块，数字变小但首屏并没变小。
 * 第二批（2026-11-21 起，用户定「每个分支按需上调」）：每合一个分支，gzip 上限调到「实际 + 1KB」，在 PR 里写明涨了多少。
 *   - 事件引擎：main fdd7b44 是 174,944 字节，规则层（event-rules.ts）加了约 3.3KB 到 178,259，上限 175,000 → 179,300。
 *   - 法律：违章表、法律规则、3 个交通事件、档案卡和出行提醒，gzip 178,259 → 181,601（+3.3KB），上限 179,300 → 182,600；
 *     未压缩 568,058 字节超过 560,000，同样按「实际 + 3KB」调到 571,100。
 *   - 玩家交易：交易所卡片、面交选择器（ui/market.ts）、交易规则，gzip 181,646 → 185,660（+4.0KB），上限 182,600 → 186,700；
 *     未压缩 568,167 → 582,106，上限 571,100 → 585,100。
 *   - 签证路线：签证规则和数据（含偏远地区邮编表）、移民打分、签证卡片，gzip 185,814 → 190,759（+4.9KB），上限 186,700 → 191,800；
 *     未压缩 582,723 → 598,580，上限 585,100 → 601,600。
 *   - 世界事件：六个宏观指标、新闻文案、世界经济卡，gzip 190,990 → 194,352（+3.4KB），上限 191,800 → 195,500；
 *     未压缩 599,223 → 610,177，上限 601,600 → 613,400。
 *   - 排行榜：榜单卡片、上榜设置和一次性上榜提示（ui/board.ts）、榜单规则，gzip 194,352 → 196,313（+2.0KB），上限 195,500 → 197,300；
 *     未压缩 610,177 → 616,064，上限 613,400 → 618,900。
 *   - 自然灾害：灾害规则和数据（山火、洪水、气旋、热浪、停电）、预警行和顶栏标签，gzip 196,313 → 199,858（+3.5KB），上限 197,300 → 200,800；
 *     未压缩 616,064 → 626,692，上限 618,900 → 629,400。
 *   - NPC 行为：休假、病假、天气日程、移动、心情和招呼台词（core/npc-behavior.ts、data/npc-behavior.ts），gzip 199,871 → 202,906（+3.0KB），上限 200,800 → 203,900；
 *     未压缩 626,730 → 635,977，上限 629,400 → 639,000。
 *   - 健康和看病：病种和就医数据、发病和病程规则（core/health.ts）、今天页健康卡，gzip 202,910 → 206,915（+4.0KB），上限 203,900 → 207,900；
 *     未压缩 635,977 → 646,621，上限 639,000 → 649,500。
 *   - 生涯统计：记账（core/tally.ts）、里程碑数据、「我 · 生涯」样式（生涯页本身按需加载），gzip 206,915 → 209,857（+2.9KB），上限 207,900 → 210,800；
 *     未压缩 646,621 → 654,024，上限 649,500 → 656,800。
 *   - 做饭：食材和食谱数据（data/cooking.ts）、做饭规则（core/cooking.ts）、住处厨房和超市卡（ui/kitchen.ts），gzip 209,857 → 214,893（+5.0KB），上限 210,800 → 215,900；
 *     未压缩 654,024 → 668,516，上限 656,800 → 671,300。
 *   - 保险：保单数据、理赔规则（core/insurance.ts）、6 个出险事件、「我 · 资产」保险卡（ui/insurance.ts），gzip 214,893 → 218,125（+3.2KB），上限 215,900 → 219,200；
 *     未压缩 668,516 → 679,227，上限 671,300 → 682,300。
 *   - 运动和比赛：运动、比赛、俱乐部数据表（data/sports.ts，比赛说明和真实赛事参照占大头）、规则（core/sports.ts）、「体验和爱好」里的运动卡（ui/sports-card.ts），
 *     gzip 218,125 → 226,455（+8.3KB），上限 219,200 → 227,500；未压缩 679,227 → 705,247，上限 682,300 → 708,300。
 *   - 爱好与收集：六个爱好和收集册（core/hobbies.ts、data/hobbies.ts）、钓鱼规定表（data/fish-rules.ts）、爱好卡、成长页的爱好和收集册卡，
 *     gzip 226,455 → 234,134（+7.7KB），上限 227,500 → 235,200；未压缩 705,247 → 730,787，上限 708,300 → 733,800。
 *   - 心情与心理健康：三种心事的规则和数据（core/mind.ts、data/mind.ts）、心情卡里的心事和求助渠道，gzip 234,134 → 237,032（+2.9KB），上限 235,200 → 238,100；
 *     未压缩 730,787 → 739,160，上限 733,800 → 742,200。
 *   - 租房市场：看房申请、租约、涨租、维修、押金纠纷、骗租（core/rental.ts、data/rental.ts）和住处卡的租约部分，gzip 237,032 → 241,044（+4.0KB），上限 238,100 → 242,100；
 *     未压缩 739,160 → 749,742，上限 742,200 → 752,800。
 *   - 二手市场「邻里换手墙」：挂单、买家、骗局规则和数据（core/secondhand.ts、data/secondhand.ts）、「买东西」里的换手墙卡（ui/secondhand.ts），gzip 241,044 → 245,782（+4.7KB），上限 242,100 → 246,800；
 *     未压缩 749,742 → 764,132，上限 752,800 → 767,200。
 *   - 副业与小生意：证照、五种副业、开店规则和数据（core/business.ts、data/business.ts、core/business-save.ts）、「工作」抽屉里的生意卡（ui/business.ts），
 *     gzip 245,782 → 251,705（+5.9KB），上限 246,800 → 252,800；未压缩 764,132 → 781,478，上限 767,200 → 784,500。
 *   - 税务：税率、LITO、Medicare 税和 ATO 来源（data/tax.ts）、预扣和报税规则（core/tax.ts、core/tax-actions.ts）、「我 · 资产」里的税务卡（ui/tax.ts），
 *     gzip 251,705 → 254,586（+2.9KB），上限 252,800 → 255,600；未压缩 781,478 → 789,048，上限 784,500 → 792,100。
 *   - 志愿者与社区声望：七项志愿、真实组织、社区信誉和推荐信（core/volunteer.ts、core/respect.ts、data/volunteer.ts）、「体验和爱好」里的志愿卡，
 *     gzip 254,586 → 258,311（+3.7KB），上限 255,600 → 259,400；未压缩 789,048 → 800,433，上限 792,100 → 803,500。
 *   - 银行、信用分和贷款：信用分、审批、每周结算（core/credit.ts、core/bank.ts、data/credit.ts）、「我 · 资产」的银行卡和车行、房产、家具上的贷款按钮（ui/bank.ts），
 *     gzip 258,311 → 264,165（+5.9KB），上限 259,400 → 265,100；未压缩 800,433 → 817,949，上限 803,500 → 820,700。
 *   - 室友与合租：室友人设、事件和规则（core/flatmates.ts、core/flat-actions.ts、data/flatmates.ts）、住处卡里的室友区块（ui/flatmates.ts），
 *     gzip 264,165 → 269,284（+5.1KB），上限 265,100 → 270,200；未压缩 817,949 → 833,263，上限 820,700 → 835,500。
 *   - 时间和睡眠：睡眠质量、睡眠债、补觉（core/sleep.ts、data/sleep.ts）、今日日程（core/schedule.ts）和今天页的日程卡，
 *     gzip 269,284 → 271,552（+2.3KB），上限 270,200 → 272,600；未压缩 833,263 → 838,705，上限 835,500 → 840,900。
 *   - 跨州旅行和回国探亲：目的地、真实航线票价和出处、行李、回来的事件（core/trips.ts、data/trips.ts、data/trip-events.ts）、出行页的旅行和自驾游卡片，
 *     gzip 271,552 → 276,440（+4.9KB），上限 272,600 → 277,500；未压缩 838,705 → 853,524，上限 840,900 → 856,600。
 *   - 证件和办事「落地清单」：办事项数据、现实流程摘要和官方来源（data/paperwork.ts）、规则（core/paperwork.ts、core/paper-clean.ts）、「在这里」的清单抽屉，
 *     gzip 276,440 → 282,814（+6.4KB），上限 277,500 → 283,900；未压缩 853,524 → 875,048，上限 856,600 → 878,100。
 *   - 第十九轮职业履历：同职业换城 / 回聘保留最高职级，未压缩 877,996 → 878,302（+306B），gzip 283,790 → 283,870（+80B）；
 *     按本文件约定留余量，上限调到 881,400 / 284,900。
 */
export const FIRST_SCREEN_MAX = 1_094_100; // v157 运动卡体验改版——比赛一眼看清，下一步直接点：合并 v156 的 main 后实测 1,091,089，按约定留 3KB。此前： v156 事件选完看得更明白：合并 v155 的 main 后实测 1,086,758，按约定留 3KB。此前： v155 身体会先打招呼——饿、累多久见底，做之前就知道：合并 v154 的 main 后实测 1,085,318，按约定留 3KB。此前： v154 法律记录更好懂：合并 v153 的 main 后实测 1,082,757，按约定留 3KB。此前： v153 副业和开店更好上手：合并 v152 的 main 后实测 1,075,912，按约定留 3KB。此前： v152 银行不再弹小框：在原地展开，先看清再确认：合并 v151 的 main 后实测 1,069,631，按约定留 3KB。此前： v152 银行不再弹小框：在原地展开，先看清再确认：合并 v151 的 main 后实测 1,069,631，按约定留 3KB。此前： v151 GM 沙盒页交互优化：合并 v150 的 main 后实测 1,056,919，按约定留 3KB。此前： v150 租房一步步带着走：该做什么、能不能成、要花多少：合并 v149 的 main 后实测 1,056,919，按约定留 3KB。此前： v149 落地清单会告诉你下一件该办什么、去哪办：合并 v148 的 main 后实测 1,050,720，按约定留 3KB。此前： v148 世界经济第 2 期界面——先说对你的影响：合并 v147 的 main 后实测 1,046,387，按约定留 3KB。此前： v147 心情卡改版：看得懂、点得到：合并 v146 的 main 后实测 1,039,757，按约定留 3KB。此前： v146 跨州旅行和回国探亲——先选去哪，再看账单：合并 v145 的 main 后实测 1,035,650，按约定留 3KB。此前： v145 交易所和面交更好上手：合并 v144 的 main 后实测 1,031,971，按约定留 3KB。此前： v144 交互顺手（ui/flow.ts、ui/route-hop.ts、提交超时和自动重交、同步点五种状态、重画留住焦点和输入、提示条先后和等候队、中转只算走得了的路）：合并 v143 的 main 后实测 1,025,532 → 1,033,373（+7.8KB），按约定留 3KB。此前： v143 灾害预警体验（按预报哪天恢复、明天的预警、撤离按钮、顶栏标签能点、户外暂停接「下一步」）：合并 v142 的 main 后实测 1,022,349 → 1,025,532（+3.2KB），按约定留 3KB。此前： v142 换手墙改版（挂单分组折叠、每条砍价、交接说明、风险确认 wallConfirm、.wall-* 样式，本批约 +5.7KB）：合并 v141 的 main 后实测 1,022,349，按约定留 3KB。此前： v141 生病时的健康卡（推荐下一步、流程条、价钱拆分，新模块 ui/health-card.ts）：合并 v140 的 main 后实测 1,016,683（本批约 +7.1KB），按约定留 3KB。此前： v139 车和住处的衔接（账单行、折旧、保养、路况、下一步提示，新模块 ui/homecar.ts，本批约 +5.0KB）：合并 v138 的 main 后实测 1,007,367，按约定留 3KB。此前： v138 车和住处的衔接（账单行、折旧、保养、路况、下一步提示，新模块 ui/homecar.ts）：实测 1,000,097（v137 的 main）→ 1,005,105（+5.0KB），按约定留 3KB。此前： v137 室友卡改版（选项后果、性格标签、房租预览，ui/flatmates.ts）：合并 v136 后实测 1,000,097（本批约 +5.1KB），按约定留 3KB。此前： v136 保险卡二期（保单状态、到期提醒、事件选项保险标签，ui/insurance.ts）：合并 v135 的 main 后实测 994,985（本批约 +4.1KB），按约定留 3KB。此前： v135 签证卡重排（条件清单 routeChecklist、批下来预览、下一步、路线进度、确认文字）：本批 +10.8KB，合并 v134 后实测 990,912，按约定留 3KB。此前： v134 四十处体验修正：合并 v133 的 main 后实测 980,052（本批约 +11.5KB），按约定留 3KB。此前： v133 志愿者卡界面（新模块 ui/volunteer-card.ts：折叠、多久以后开始、进度条、附近别处）：实测 965,411（v132 的 main）→ 968,451（+3.0KB），按约定留 3KB。此前： v132 路线下一站和定位失败说明（新模块 ui/trail-view.ts）：实测 958,519 → 965,411（+6.9KB），按约定留 3KB。此前： v130 厨房更顺手（买齐并做、推荐菜、菜谱分组，ui/kitchen.ts 和 core/cooking.ts）：实测 951,212（v129 的 main）→ 958,519（+7.3KB），按约定留 3KB。此前： v129 税务交互（今天页税务提示 taxNudge、税务卡重排、报税确认文案，ui/tax.ts）：实测 947,085（v128 的 main）→ 951,212（+4.1KB），按约定留 3KB。此前： v128 页面之间的衔接（切标签记位置、系统返回关抽屉、慢了才压暗、提示条带按钮）：实测 946,061（v127 的 main）→ 947,085（+1.0KB），按约定留 3KB。此前： v126 入境卡交互（新模块 ui/create.ts：性格换选、出身简介、草稿）：实测 940,350 → 943,340（+3.0KB），按约定留 3KB。此前： v125 做不了的下一步（新模块 ui/handoff.ts，带进证书、课程、学历表和天气）：实测 937,180（v124 的 main）→ 940,350（+3.2KB），按约定留 3KB。此前： v122 成长单（成长快照的记法和清洗、收据的每一行，新模块 ui/receipt.ts）：实测 928,382 → 934,258（+5.9KB），按约定留 3KB。此前： v121 成长页三个分页、证件夹、收藏总览、地图路标（新模块 ui/wallet.ts）：实测 920,680 → 928,382（+7.7KB），按约定留 3KB。此前： v120 转签提醒：实测 920,017 → 920,680（+0.7KB），按约定留 3KB。此前： v119 公式第一批（疾病、利率、出身）：实测 917,369 → 920,017（+2.6KB），按约定留 3KB。此前： v118 最近的目标（新模块 ui/goals.ts）：实测 910,236 → 917,369（+7.1KB），按约定留 3KB。此前： v117 十处规则修正：实测 909,373 → 910,236（+0.9KB），按约定留 3KB。此前： v116 成长看得见（能力刻度、阶段条、盖章结算卡、日期戳，新模块 ui/growth.ts）：实测 900,967 → 909,373（+8.4KB），按约定留 3KB。此前： v115 乔迁 / 领养好心情的间隔：实测 900,352 → 900,967（+0.6KB），按约定留 3KB。此前： v114 一批规则、联机和页面的修正（含 v113 界面图标）：实测 899,609 → 900,352（+0.7KB），按约定留 3KB。此前： v112 改名入口和几处小修正（改名卡片、表情冷却 emoteGate、189 说明行）：实测 897,097 → 899,609（+2.5KB），按约定留 3KB。此前： v107 一批小修正（旧页面提示 ui/stale.ts、服务器出错分类 ui/queue.ts、起名检测 core/notes.ts、储蓄补扣）：实测 892,784 → 897,097（+4.3KB），按约定留 3KB。此前： v106 检查修复（随机数密钥 core/prf.ts、未知 id 寄存 core/held.ts、事件校验、在线频道重连退避）：实测 889,449 → 892,784（+3.3KB），按本文件约定留 3KB
/** 首屏 gzip 后的上限（玩家实际下载的量），临时值，见上 */
export const FIRST_SCREEN_GZIP_MAX = 359_400; // v157 合并 v156 的 main 后实测 358,387，按约定留 1KB。此前： v156 合并 v155 的 main 后实测 357,062，按约定留 1KB。此前： v155 合并 v154 的 main 后实测 356,478，按约定留 1KB。此前： v154 合并 v153 的 main 后实测 355,440，按约定留 1KB。此前： v153 合并 v152 的 main 后实测 353,341，按约定留 1KB。此前： v152 合并 v151 的 main 后实测 351,275，按约定留 1KB。此前： v152 合并 v151 的 main 后实测 351,275，按约定留 1KB。此前： v151 合并 v150 的 main 后实测 347,435，按约定留 1KB。此前： v150 合并 v149 的 main 后实测 347,437，按约定留 1KB。此前： v149 合并 v148 的 main 后实测 345,368，按约定留 1KB。此前： v148 合并 v147 的 main 后实测 344,075，按约定留 1KB。此前： v147 合并 v146 的 main 后实测 341,667，按约定留 1KB。此前： v146 合并 v145 的 main 后实测 340,185，按约定留 1KB。此前： v145 合并 v144 的 main 后实测 338,929，按约定留 1KB。此前： v144 实测 333,865（v143 的 main）→ 336,722（+2.9KB），按约定留 1KB。此前： v143 实测 332,841（v142 的 main）→ 333,865（+1.0KB），按约定留 1KB。此前： v142 合并 v141 的 main 后实测 332,841（本批约 +1.8KB），按约定留 1KB。此前： v141 合并 v140 的 main 后实测 330,975（本批约 +2.6KB），按约定留 1KB。此前： v140 合并 v139 的 main 后实测 328,448（NPC 卡片模块约 +1.1KB），按约定留 1KB。此前： v139 合并 v138 的 main 后实测 327,392（本批约 +1.6KB），按约定留 1KB。此前： v138 实测 325,017（v137 的 main）→ 326,596（+1.6KB），按约定留 1KB。此前： v137 合并 v136 后实测 325,017（本批约 +1.5KB），按约定留 1KB。此前： v136 合并 v135 的 main 后实测 323,482（本批约 +1.2KB），按约定留 1KB。此前： v135 本批 +3.2KB，合并 v134 后实测 322,327，按约定留 1KB。此前： v134 合并 v133 的 main 后实测 319,083（本批约 +3.6KB），按约定留 1KB。此前： v133 实测 314,436 → 315,479（+1.0KB），按约定留 1KB。此前： v132 实测 312,059 → 314,436（+2.4KB），按约定留 1KB。此前： v130 实测 309,773（v129 的 main）→ 312,059（+2.3KB），按约定留 1KB。此前： v129 实测 308,413（v128 的 main）→ 309,773（+1.4KB），按约定留 1KB。此前： v128 实测 307,902 → 308,411（+0.5KB），按约定留 1KB。此前： v126 实测 305,844 → 306,919（+1.1KB），按约定留 1KB。此前： v125 实测 304,549（v124 的 main，已超过旧上限 304,500）→ 305,843（+1.3KB），按约定留 1KB。此前： v122 实测 301,226 → 303,411（+2.2KB），按约定留 1KB。此前： v121 实测 298,727 → 301,226（+2.5KB），按约定留 1KB。此前： v120 实测 298,516 → 298,727（+0.2KB），按约定留 1KB。此前： v119 实测 297,956 → 298,516（+0.6KB），按约定留 1KB。此前： v118 实测 295,186 → 297,956（+2.8KB），按约定留 1KB。此前： v117 实测 294,887 → 295,186（+0.3KB），按约定留 1KB。此前： v116 实测 291,861 → 294,887（+3.0KB），按约定留 1KB。此前： v115 实测 291,653 → 291,861（+0.2KB），按约定留 1KB。此前： v114 实测 291,446 → 291,653（+0.2KB），按约定留 1KB。此前： v112 实测 290,768 → 291,446（+0.7KB），按约定留 1KB。此前： v107 实测 289,063 → 290,768（+1.7KB），按约定留 1KB。此前： v106 实测 287,811 → 289,063（+1.3KB），按约定留 1KB

async function split() {
	const astro = readFileSync(join(ROOT, 'src/pages/earth.astro'), 'utf8');
	const start = astro.indexOf('<script>') + '<script>'.length;
	const end = astro.indexOf('</script>', start);
	const dir = mkdtempSync(join(tmpdir(), 'earth-bundle-'));
	try {
		const out = await build({
			stdin: { contents: astro.slice(start, end), resolveDir: join(ROOT, 'src/pages'), loader: 'ts', sourcefile: 'earth-page.ts' },
			bundle: true, splitting: true, format: 'esm', minify: true, outdir: dir, write: false, metafile: true, logLevel: 'silent',
			loader: { '.css': 'empty' },
			// worker 文件按 URL 引用（Vite 的 ?url），这里只关心它不进首屏
			external: ['*?url'],
		});
		const outputs = out.metafile.outputs;
		const base = (p: string) => p.split(/[\\/]/).pop()!;
		const files = new Map(out.outputFiles.map((f) => [base(f.path), f.contents]));
		// 页面脚本本身的入口名是 earth-page.ts（见上面的 sourcefile）；按需加载的模块（更新日志、emoji 查找表……）在元数据里也标了 entryPoint，不能拿第一个当入口（输出顺序会变）
		const entryName = Object.keys(outputs).find((k) => outputs[k].entryPoint?.endsWith('earth-page.ts'))!;
		const first = new Set([entryName]);
		for (const name of first) for (const i of outputs[name].imports) if (i.kind === 'import-statement' && outputs[i.path]) first.add(i.path);
		const names = [...first];
		return {
			outputs,
			first: names,
			inputs: names.flatMap((n) => Object.keys(outputs[n].inputs)),
			bytes: names.reduce((s, n) => s + outputs[n].bytes, 0),
			gzip: names.reduce((s, n) => s + gzipSync(files.get(base(n))!).length, 0),
		};
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test('首屏脚本不含真实地点、地图库、二维码库、更新日志，体积在上限内', async () => {
	const { outputs, first, inputs, bytes, gzip } = await split();
	// 更新日志（第 41 批）：每批都变长，打开「我」页才加载；环境音和背景音乐的合成器（v37）只在玩家打开时才加载
	for (const heavy of ['wa.venues.json', 'sa.venues.json', 'node_modules/maplibre-gl', 'node_modules/qrcode-generator', 'src/game/data/changelog.ts', 'src/game/ui/ambient.ts', 'src/game/data/emoji-set.ts']) {
		assert.ok(!inputs.some((i) => i.includes(heavy)), `${heavy} 被打进了首屏`);
		assert.ok(Object.entries(outputs).some(([k, o]) => !first.includes(k) && Object.keys(o.inputs).some((i) => i.includes(heavy))), `${heavy} 应该在单独的包里`);
	}
	assert.ok(bytes < FIRST_SCREEN_MAX, `首屏脚本 ${bytes} 字节，超过上限 ${FIRST_SCREEN_MAX}`);
	assert.ok(gzip < FIRST_SCREEN_GZIP_MAX, `首屏脚本 gzip 后 ${gzip} 字节，超过上限 ${FIRST_SCREEN_GZIP_MAX}`);
});

test('首屏版区域和完整区域只差真实地点', () => {
	assert.deepEqual(WA_BASE.venues, []);
	assert.ok(WA.venues.length > 0);
	assert.deepEqual({ ...WA, venues: [] }, WA_BASE);
	assert.equal(getRegionBase('wa'), WA_BASE);
	for (const bad of ['constructor', '__proto__', 'toString', 'sa', 1]) assert.equal(getRegionBase(bad), undefined);
});
