# 签证路线：设计与第一版（第 43 批，2026-11-20）

> **以官方为准、游戏简化，不是移民建议。** 本文和游戏里的签证规则只是把澳大利亚内政部（Home Affairs，immi.homeaffairs.gov.au）公开的规定压缩成玩法，
> 时间、费用、几率都是游戏自定的；真实申请请看 Home Affairs 官网或咨询注册移民代理（MARA）。

分支 `claude/earth-visa`，从 main `4f9c9e5` 开出；2026-11-21 合并 main `9029ca1`，更新日志改为 v70。合并时做的事见第 11 节。

## 0. 一句话

留学生出身开局持**学生签证（500）**在读本科；毕业后走 **485 毕业生签证** 过渡，再从三条路里选一条拿 **PR**：
雇主担保（482 → 186）、技术移民打分（189 / 190）、偏远地区（491 → 191）。签证会到期，到期前提醒，过期不能工作，可以续读硕士重新拿学生签。

## 1. 现状和新提议

| 内容 | 状态 | 在哪 |
| --- | --- | --- |
| 留学生出身（`origin: 'student'`）：现金 $1,200、二手车、魅力 30 | **现状**（main） | `core/character.ts` 的 `ORIGINS` |
| 留学生和别的出身打工没区别，没有签证概念 | **现状**（main） | — |
| 学生签证工时 48 小时 / 14 天，只在「在读学历课程」时限制 | **已在 main**（education-career，用户 11-20 已定「在读才限」；合并后改成「持学生签证并且在读」，见 §3.7） | 那边的 `core/visa.ts`、`data/education.ts` 的 `VISA` |
| 学历课程（报名、上课、毕业拿学历） | **已在 main**：同上 | 那边的 `core/education.ts` |
| 签证状态、到期、续签、485 / 482 / 186 / 189 / 190 / 491 / 191、技术移民打分、雅思、偏远地区类别 | **本批新提议，已落地第一版** | 本文第 3–6 节 |
| 工时限制和本批签证状态联动 | **合并 main 时落地** | 第 3.7 节 |
| 职业清单、费用、时间换算、几率 | **本批新数值，全部待平衡** | `data/visas.ts` |

本批**没有**改工时限制：main 上没有「在读」的概念，在这里加 48 小时上限要么永远限制留学生（违背用户 11-20 的决定），要么重复实现 education-career 的逻辑。合并方案见第 3.7 节。

## 2. 现实规则和出处

Home Affairs 网站对自动抓取一律返回 403（education-career 分支也遇到过），本批**没能读到官方页面原文**。下表的「核对状态」如实标注：
「官方搜索摘要」= 搜索引擎返回的 immi.homeaffairs.gov.au 页面摘要；「第三方」= 移民代理、教育机构的转述，至少两家一致。

| 规则 | 现实（简化） | 出处 | 核对状态 |
| --- | --- | --- | --- |
| 学生签证工时 | 课程在读期间每两周最多 48 小时（2023-07-01 起），假期不限；研究型硕士和博士不限 | [Home Affairs：Work restrictions for student visa holders](https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/student-500/temporary-relaxation-of-working-hours-for-student-visa-holders)、[条件 8105](https://immi.homeaffairs.gov.au/help-text/conditions/Pages/8105.aspx) | 官方搜索摘要（8105 帮助页还写旧的 40 小时，已过时） |
| 485 年龄 | 申请时 35 岁以下（研究型硕士、博士和港澳 BNO 护照 50 岁以下），2024-07-01 起 | [Home Affairs：Temporary Graduate visa 485](https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/temporary-graduate-485)；第三方：visaenvoy、IDP | 第三方 |
| 485 时长 | 学士、授课型硕士最多 2 年，博士最多 3 年 | 同上；第三方：studyimmigration、australianmigrationlawyers | 第三方 |
| 485 申请时限 | 课程完成后 6 个月内、且过去 6 个月内持过学生签证 | 同上 | 第三方 |
| 485 英语 | 雅思 6.5（2024 年起） | 同上 | **未核实**：本批搜索没有找到原文，游戏先用 6.5 |
| 第二次 485 | 在偏远地区读书、生活的毕业生：第二类地区多 1 年、第三类多 2 年；持签期间要继续住在偏远地区 | [Home Affairs：Regional migration](https://immi.homeaffairs.gov.au/visas/working-in-australia/regional-migration) | 官方搜索摘要 |
| 地区类别 | 第一类（悉尼、墨尔本、布里斯班）没有偏远地区优惠；第二类含珀斯、阿德莱德；其余为第三类。按邮编划：珀斯 6000–6038、6050–6083、6090–6182、6208–6211、6214、6556–6558；阿德莱德 5000–5171、5173–5174、5231–5235、5240–5252、5351、5950–5960 | [Home Affairs：Designated regional area postcodes](https://immi.homeaffairs.gov.au/visas/working-in-australia/skill-occupation-list/regional-postcodes) | 官方搜索摘要 |
| 技术移民打分 | 及格 65 分；年龄 18–24 25 分、25–32 30 分、33–39 25 分、40–44 15 分，45 岁起不能申请；英语 proficient 10、superior 20；澳洲本行经验 1–2 年 5、3–4 年 10、5–7 年 15、8 年以上 20；学士/硕士 15；澳洲学习 5；偏远地区学习 5；单身 10；190 州提名 5；491 提名 15 | [Home Affairs：189 points table](https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/skilled-independent-189/points-table) | 官方搜索摘要（及格线 65）+ 第三方逐项 |
| 482 Skills in Demand（核心技能类） | 雇主担保；至少 1 年相关工作经验；2024-12-07 起取代 TSS；工资门槛 2026-07-01 起 AUD 79,423 | [Home Affairs：Core Skills stream](https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/skills-in-demand-visa-subclass-482/core-skills-stream)、[Salary requirements](https://immi.homeaffairs.gov.au/visas/employing-and-sponsoring-someone/sponsoring-workers/nominating-a-position/salary-requirements) | 官方搜索摘要；经验年限页较旧；**英语分数未核实** |
| 186 过渡类（TRT） | 持 482 为担保雇主工作满 2 年转永居；45 岁以下；英语 competent | [Home Affairs：Salary requirements](https://immi.homeaffairs.gov.au/visas/employing-and-sponsoring-someone/sponsoring-workers/nominating-a-position/salary-requirements)（提到 TRT 两年经验） | 官方搜索摘要（两年）；年龄、英语为第三方 |
| 491 → 191 | 491 是州或亲属提名的偏远地区临时签证（5 年）；持 491 满 3 年、提交 3 个收入年度的报税结果可申请 191 永居 | [Home Affairs：Permanent Residence (Skilled Regional) 191](https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/skilled-regional-191/regional-provisional) | 第三方；**191 的收入门槛各家说法冲突**（有说 $53,900，有说目前没有立法门槛），游戏不写金额 |
| 学生签证延期（第二十六轮 U2，2026-12-06 查证） | 课程读不完、签证会在结课前到期时，向学校要新的 CoE，再递一份新的 500 申请（没有单独的「延期签证」）；学校建议到期前至少 8 周递 | [Curtin](https://www.curtin.edu.au/study/help-support/app/answers/detail/a-id/3164/)、[Monash：Extending your stay](https://www.monash.edu/students/support/international/visa/extend)、[Deakin](https://www.deakin.edu.au/students/study-support/international/compliance-visas/visas/how-to-apply-for-a-visa-extension) | 高校页面（搜索摘要），三家一致；Home Affairs 原文**未读到**（403） |
| 学生签证申请费（同上） | 2025-07-01 起 AUD 2,000；多家报道 2026-07-01 起 AUD 2,500（ELICOS 等 AUD 2,050） | [议会预算办公室 PBO 成本测算](https://www.pbo.gov.au/sites/default/files/2025-06/PBO-ECR-2025-1891-Increasing%20student%20visa%20fees.pdf)；2026 年的数字只有第三方（如 [ICEF Monitor](https://monitor.icef.com/2026/07/surprise-hike-in-international-student-visa-application-fees-a-direct-hit-to-australias-competitiveness/)） | 2026 年数字**未核实**；游戏价不按它换算（见 §3.9） |
| 商业创新签证 188 关闭（第二十六轮 U9，2026-12-06 查证） | 商业创新、投资者、重大投资者、创业者四类必须在 2024-07-31 前递交，之后不再接受新申请；已递交的按旧规定审；现有持有人的延期类和 888 永居照常 | [legislation.gov.au F2024L00900 解释性说明](https://legislation.gov.au/F2024L00900/asmade/2024-07-18/es/original/pdf)（已读原文）；[Home Affairs：BIIP closure and refunds](https://immi.homeaffairs.gov.au/visas/getting-a-visa/biip-closure-and-refunds)（403，只有搜索摘要，日期一致） | 已读原文（立法说明） |

游戏里的职业对应（第 3.5 节）**不是**真实的职业清单，只是用来演示「要在清单职业里攒经验」这条规则。

## 3. 游戏化设计

### 3.1 时间换算（待平衡）

现实里从学生签到 PR 少则三四年、多则七八年；按真实比例，玩家几百个游戏日都走不完。所以引入「签证年」：

- `VISA_RULES.daysPerYear = 60`：1 签证年 = 60 游戏日。所有签证有效期、工作经验、年龄都按它换算。
- 年龄：`age0`（开局 22 岁，待平衡）+ 过了几个签证年。
- 经验：上了一天清单职业的班记 1 天（每个游戏日最多 1 天），满 60 天算 1 年。

### 3.2 状态和路线

```mermaid
stateDiagram-v2
    [*] --> student: 留学生开局（在读本科）
    student --> graduate: 485（毕业、≤35 岁、雅思 6.5）
    graduate --> graduate2: 第二次 485（珀斯/阿德莱德 +1 年，其他 +2 年）
    student --> sponsored: 482
    graduate --> sponsored: 482
    graduate2 --> sponsored: 482
    sponsored --> sponsored: 换清单职业后由新雇主重新担保
    sponsored --> pr: 186（担保下满 2 年）
    student --> pr: 189 / 190（打分 ≥ 65）
    graduate --> pr: 189 / 190
    graduate2 --> pr: 189 / 190
    sponsored --> pr: 189 / 190
    student --> regional: 491（打分 + 15）
    graduate --> regional: 491
    graduate2 --> regional: 491
    sponsored --> regional: 491
    regional --> pr: 191（满 3 年、一半日子在做清单职业）
    student --> expired: 过了到期日
    graduate --> expired
    graduate2 --> expired
    sponsored --> expired
    regional --> expired
    expired --> student: 续读硕士
    student --> student: 本科毕业后续读硕士
    graduate --> student: 续读硕士
```

矿区轮班工、冲浪手的 `kind` 是 `'none'`：不走签证路线，没有任何限制，界面不显示签证卡片。
背包客第二十六轮 U8 起持打工度假签证 `whm`（462），见 §3.11：`whm → whm`（续第二、三年）、`whm → sponsored`（482）、`whm → regional`（491）、`whm → expired`，过期后还能凭指定工作续签；`whm / 刚过期（≤ 28 天）→ sponsored / regional / student（studentWhm，读本科）`。

### 3.3 每一步的条件（游戏版）

「经验」指清单职业经验（第 3.5 节）。费用都是游戏价、待平衡。批准是当场的（游戏简化：现实要排队审理、可能拒签，打分类还要等邀请）。

游戏价在第十轮平衡（balance.md）全部减半：一张两年期 485 在游戏里只有 120 天，原价占这段时间收入的比例远高于现实。

| 路线 | 从哪些状态 | 学历 | 年龄 | 雅思 | 经验 | 其他 | 有效期 | 游戏价 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 续读学生签（500） | 学生签（已毕业）、485、第二次 485、过期 | 至少本科毕业 | — | — | — | 现在的签证课程上满了课次（第二十六轮 U2） | 硕士课程 120 天 + 15 天；要上满硕士 20 次课才毕业 | $1,200（含首期学费押金；第十轮减半） |
| 延期学生签（500，第二十六轮 U2） | 学生签、过期 | — | — | — | — | 签证课程还没上满；签证 30 天内到期或已过期 | 结课日推到 max(今天, 原结课日) + 剩下课次 × 2 天，签证再加 15 天；已上的课次保留 | $600（待平衡） |
| 485 | 学生签 | 已毕业（签证课程上满课次） | ≤ 35 | ≥ 6.5 | — | 只能拿一次 | 2 年（120 天） | $650 |
| 第二次 485 | 485 | — | ≤ 35 | — | — | 只能一次；西澳、南澳全境都是偏远地区，所以都满足「在偏远地区读书生活」 | 原到期日 + 1 年（第二类）/ 2 年（第三类） | $650 |
| 482 | 学生签、485、第二次 485、482 | — | — | ≥ 5 | 当前申请职业 ≥ 1 年 | 现在这份工作在担保职业里、等级够；换职业重新担保并清零担保年限 | 4 年（240 天） | $750 |
| 186 | 482 | — | < 45 | ≥ 6 | — | 担保下工作满 2 年（担保的那个职业上班的天数） | 永久 | $1,300 |
| 189 | 学生签、485、第二次 485、482 | — | < 45 | ≥ 6 | ≥ 1 年 | 技术移民清单职业；打分 ≥ 65 | 永久 | $1,300 |
| 190 | 同 189 | — | < 45 | ≥ 6 | ≥ 1 年 | 同 189，打分 + 5 | 永久 | $1,300 |
| 491 | 同 189 | — | < 45 | ≥ 6 | 申请职业 ≥ 1 年 | 技术移民职业，或游戏合并的 WA / SA 州担保偏远清单职业；打分 + 15 | 5 年（300 天） | $1,100 |
| 191 | 491 | — | — | — | — | 持 491 满 3 年（180 天），期间至少一半的日子上过清单职业的班（代替现实的收入门槛；和打分经验是同一个计数，非清单职业的班不算） | 永久 | $1,300 |

经验要 1 年，是游戏用来代替现实「职业评估」（skills assessment）的门槛。
雅思现实里每次重考分数可高可低；游戏里每次有几率涨半分，**不会掉分**（几率 = 0.35 + 魅力 / 200，最多 0.8；$200（第十轮由 $400 减半），3 小时，只在城市考）。

### 3.4 技术移民打分

和第 2 节的现实表一致；游戏里没有伴侣系统，一律按单身 10 分。没有博士、没有职业年（Professional Year）、没有社区语言（NAATI CCL），这几项不计。

刚毕业的留学生（23 岁、雅思 6、本科、没经验）：年龄 25 + 学历 15 + 澳洲学习 5 + 偏远地区学习 5 + 单身 10 = **60 分**，
加 1 年经验 65 分。南澳州提名的官方最低门槛也是 65；游戏比现实宽松之处在于没有邀请竞争、州担保名额和审理等待，而不是 65 这个及格线本身。

### 3.5 职业对应（游戏简化，待平衡）

现实里要看 Home Affairs 的技术移民职业清单、WA / SA 各自的州担保清单和 482 的 Core Skills Occupation List，还要做职业评估。游戏用一个 `regional` 布尔值合并两州清单，不表示任一州的官方完整清单：

| 职业 | 到哪一级才算 | 对应 | 189 / 190 | 491 | 482 / 186 |
| --- | --- | --- | --- | --- | --- |
| 咖啡店 `barista` | 店长（2） | 咖啡馆经理 | 190 | ✓ | ✓ |
| 酒吧 `bartender` | 最高一级（2） | 酒吧经理 | — | — | ✓ |
| 海滩救生队 `lifeguard` | 救生队长（2） | 水上安全主管 | — | — | ✓ |
| 旅游公司 `guide` | 探险领队（2） | 旅游团领队 | — | — | ✓ |
| 矿业公司 `miner` | 设备操作员（1） | 矿山设备操作员 | — | — | ✓ |
| 货运公司 `trucker` | 第 2 级（1） | 重型卡车司机 | — | — | ✓ |
| 农场 `farmhand` | 第 3 级（2） | 农场主管 | — | ✓ | ✓ |
| 建筑工 `builder` | 熟练工（1） | 建筑工长 | — | ✓ | ✓ |
| 养老护理 `carer` | 护理员（1） | 养老护理员 | — | — | ✓ |
| IT 支持 `it-support` | 服务台专员（0） | ICT 支持工程师 | 190 | ✓ | ✓ |

WA / SA 口径（v111 起）：没有职业走 189；咖啡、IT 走 190；IT、咖啡、农场、建筑能走 491；导游、矿工、酒吧、救生、卡车和护理只走 482→186。各州官方清单会变化，发布前应重新核对。

**核实记录（2026-11-28）：** SA 官方完整职业页确认 141111 Cafe or Restaurant Manager 可走 Skilled Employment in SA / Outer Regional 的 491，141311 Hotel or Motel Manager 可走 491；两者在现有页面均未开放 190。423111 Aged or Disabled Carer、733111 Truck Driver (General)、452413 Lifeguard、141211 Licensed Club Manager 均不在该页。WA 官方 2026 年 11 月邀请轮次只证明 141111、141311 当轮在 WASMOL Schedule 2 获邀，不能据此拆分 190 / 491；WA 职业搜索对包括 141111 在内的查询均返回 0 条，因此 423111 等职业的 WA 列入状态记为“无法核实”，不写成在列或不在列。ANZSCO 没有独立的“酒吧经理”；141211 最接近但 SA 不在列，141311 是酒店 / 汽车旅馆经理，不对应游戏里的酒吧职业。

**核实记录（2026-11-30，WA 完整清单）：** WA 职业搜索要勾上筛选项才出结果，上次查询返回 0 条是这个原因。WA 页面「Download CSV」在勾选全部四个 Stream 时返回完整清单：669 行，384 个 ANZSCO 代码，每行都有 190 / 491 两列。地址是 `https://migration.wa.gov.au/v2_occupation_search/occupation-search?_format=csv`，四个参数为 `field_v2_stream_target_id[11595|6424|6412|6416]`。结果如下（「—」表示 WA 清单没有这个代码）：

| 游戏职业 | 最接近的 ANZSCO | WA 190 | WA 491 | SA（11-28 存档） | 游戏现在 |
| --- | --- | --- | --- | --- | --- |
| 咖啡 `barista` | 141111 Cafe or Restaurant Manager | ✓（Schedule 2） | ✓ | 491 | 只有 491 |
| 酒吧 `bartender` | 141411 Licensed Club Manager | — | — | — | 只有 482 |
| 救生 `lifeguard` | 452414 Lifeguard（原写 452413，那是骑师；按名字查两州都没有） | — | — | — | 只有 482 |
| 导游 `guide` | 451412 Tour Guide | — | — | — | **189/190 和 491 都开** |
| 矿工 `miner` | 7122 钻探工 / 7211–7219 机械操作员 | — | — | — | **189/190 和 491 都开** |
| 卡车 `trucker` | 733111 Truck Driver (General) | — | — | — | 只有 482 |
| 农场 `farmhand` | 1212–1214 各类农场主（ANZSCO 没有独立的“农场主管”） | 多数 —，只有 121321 家禽 ✓ | ✓（Schedule 2 / Graduate） | — | **189/190 和 491 都开** |
| 建筑 `builder` | 133112 Project Builder | — | ✓（Schedule 2） | 491 | **189/190 和 491 都开** |
| 护理 `carer` | 423111 Aged or Disabled Carer | — | — | — | 只有 482 |
| IT `it-support` | 263212 ICT Support Engineer / 313199 | ✓ | ✓ | 190、491 | 189/190 和 491 都开 |

更正：以前文档里把 Licensed Club Manager 写成 141211，这个代码不对。141211 是 Caravan Park and Camping Ground Manager（WA 只在 Graduate 里给 491）。Licensed Club Manager 是 141411，WA、SA 都没有。结论不变：酒吧保持只走 482。

和现实对不上的有四个职业：导游、矿工两州都没有；农场、建筑在两州都只给 491，不给 190。2026-11-30 用户决定收紧，v110 已改：导游、矿工 `skilled` 和 `regional` 都改成 false，只走 482→186；农场、建筑 `skilled` 改成 false，保留 491。游戏把 189 和 190 合成一个 `skilled` 标记，联邦 189 清单（Home Affairs 网站对脚本返回 403）没有核对，这里按两州清单一起收紧。上表已按新标记更新。

v110 模拟对照（相对 v105 参考输出）：默认、长线、风险、转行、基线全部逐字节一致。签证四组（focus / legacy 各两个种子批次）和矩阵组只有 `mx-guide-student`、`mx-miner-student`、`mx-farmhand-student`、`mx-builder-student` 四条变化，其余路线一致：

| 路线 | v105 拿永居（中位天） | v110 focus | v110 legacy | 签证费中位 |
| --- | --- | --- | --- | --- |
| 导游 | 167 | 311（482→186） | 311（482→186） | $2,500 → $3,250 |
| 矿工 | 125–126 | 269–270（482→186） | 269–270（482→186） | $2,500 → $3,250 |
| 农场 | 128–129 | 271–274（482→186） | 308–309（491→191，$3,600） | $2,500 → $3,250 / $3,600 |
| 建筑 | 120–121 | 265（482→186） | 300–301（491→191，$3,600） | $2,500 → $3,250 / $3,600 |

四条路线仍然 100 局全部拿到永居，晕倒、收房、签证过期天数都没有增加；第 365 天身家中位变化不到 ±0.5%。矩阵组 180 天内签证花费少了一点，身家中位高 $460–930。教育组只有 `edu-builder-perth-student-*` 四条变化，身家中位变化在 ±2% 以内，晕倒、收房不变。住房组一致。

**核实记录（2026-12-01，联邦清单）：** Home Affairs 网站对脚本返回 403，改从 legislation.gov.au 的 API 取法规原文（`api.prod.legislation.gov.au/v1/documents/find(titleid='<ID>',asatspecification='Latest',type='Primary',format='Epub',…)`）：

- 189 / 190 / 491 用的职业清单：LIN 19/051（F2019L00278），2026-03-28 汇编版。长期清单（MLTSSL，212 个）能走 189、190、491；短期清单（STSOL，215 个）只能走 190、491；偏远清单（ROL，77 个）只能走 491。
- 482 核心技能清单（CSOL）：LIN 24/089（F2024L01620），2025-11-07 汇编版，456 个职业。

| 游戏职业 | 最接近的 ANZSCO | 联邦 189/190/491 清单 | 482 CSOL | 游戏现在（v110） |
| --- | --- | --- | --- | --- |
| 咖啡 `barista` | 141111 | STSOL（190、491） | 不在列 | 491、482 |
| 酒吧 `bartender` | 141411 | 都不在 | **在列** | 482 |
| 救生 `lifeguard` | 452414 | 都不在 | 不在列 | 482 |
| 导游 `guide` | 451412 | 都不在 | **在列** | 482 |
| 矿工 `miner` | 7122 / 7211–7219 | 都不在 | 不在列 | 482 |
| 卡车 `trucker` | 733111 | 都不在 | 不在列 | 482 |
| 农场 `farmhand` | 1213 / 1214 各类农场主 | ROL（491），家禽 121321 在 STSOL | 奶牛、山羊、养猪等在列，肉牛、混养不在 | 491、482 |
| 建筑 `builder` | 133112 Project Builder | ROL（491）；133111 施工项目经理在 MLTSSL | **在列** | 491、482 |
| 护理 `carer` | 423111 | 都不在 | 不在列 | 482 |
| IT `it-support` | 263212 / 313199 | STSOL（190、491） | 313199 在列 | **189**、190、491、482 |

结论：

1. v110 对农场、建筑的收紧和联邦清单一致（都只在 ROL）。
2. **IT 现实里不能走 189**，游戏还开着。游戏的 10 个职业没有一个在 MLTSSL 上，按现实游戏里没有人能走 189。
3. 咖啡在联邦 STSOL、WA 也给 190，游戏没开 190。原因是 `skilled` 一个标记同时管 189 和 190，开了 190 就会连带开 189。
4. 救生、矿工、卡车、护理、咖啡不在 482 核心技能清单上。现实里这几行要靠劳工协议或地区移民协议（DAMA，例如 WA 金矿区、SA 的协议）担保。游戏把这些简化成普通 482，本次不改。

第 2、3 点要把 `skilled` 拆成 189 和 190 两个标记才能改准。2026-12-01 用户决定拆开，v111 已改：`OccupationDef` 新增 `state`（190），`skilled` 只管 189，491 只看 `regional`。现在 10 个职业的 `skilled` 都是 false；咖啡、IT 是 `state: true`。190 和 491 一样按两州合并：咖啡在 WA 有 190、SA 没有，游戏两州都开。

v111 模拟对照（相对 v110 输出）：转行四组逐字节一致，基线没有变化。其余各组只有咖啡相关路线和 IT 签证路线变化：

- 咖啡留学生拿永居从第 257 天（482→186）/ 第 294 天（491→191）提前到第 114 天（毕业后直接走 190），签证费中位 $2,900 / $3,250 → $2,150，100% 拿到永居。
- IT 改走 190：拿永居天数和费用不变（106 / 104 天，$2,150）。
- 默认 180 天组 20 条咖啡相关路线（含奶茶店、爱好线）：身家中位低 0.3–2.7%，原因是 190 的 $1,300 申请费在 180 天内付掉了；现金、晕倒、收房不变。`hobby-all` 低现金天数 0.03 → 0.13。`balance-report.md` 已随之更新。
- 365 天的长线、风险、住房、教育组的咖啡路线：身家中位高 0.5–1.2%。

### 3.6 偏远地区

- 西澳、南澳全境都是 designated regional area（没有第一类），所以本游戏的所有留学生都满足「在偏远地区读书」，打分都有偏远地区学习 5 分，
  第二次 485 也都能申请——区别只在**多 1 年还是 2 年**。
- 第二类 / 第三类按**申请时所在的地点**判断（现实按住址邮编）。`data/visas.ts` 的 `CATEGORY2_POSTCODES` 列出落在第二类邮编范围的游戏地点：
  珀斯 6000、弗里曼特尔 6160、罗特尼斯岛 6161、曼杜拉 6210、阿德莱德 5000、格莱内尔格 5045、麦克拉伦谷 5171、汉多夫 5245。没列的都按第三类。
  各地点的邮编是按镇区填的，**待逐个核对**；测试会检查每个邮编都落在官方的第二类范围里。
- 491 → 191 现实要求一直住在偏远地区；西澳、南澳全境都算，游戏不另外检查。

### 3.7 学生签证打工工时（和 education-career 的合并方案）

现实：在读期间每两周 48 小时（条件 8105）。education-career 分支已实现「留学生**在读学历课程**时限 48 小时 / 14 天」（用户 11-20 已定）。
本批**没有**在 main 上再实现一遍。两个分支合并后，建议改成：

```ts
// core/visa.ts（education-career）
export const visaCapped = (state) => state.origin === VISA.origin && inSession(state);
// 合并后（提议）：只有持学生签证时才限；485、482、PR 之后不限
export const visaCapped = (state) => state.visa.kind === 'student' && inSession(state);
```

另外两边的「学历」要统一：本批用 `visa.course`（开局在读本科，到期自动毕业；续读硕士同理），education-career 用 `PROGRAMS` 和 `certs` 里的学历 id。
合并时可以让 `visa.degree` 取两者较高的，或者让续读学生签改成「报名一门学历课程」。这是设计决定，留给合并时定。

### 3.8 签证到期和续签

- 每个动作结算后（`applyAction` 收尾，`settleVisa`）：上了一天清单职业的班就记经验（上班途中晕倒、班没上完的不记经验也不记担保天数，毕业和到期照常结算）；签证课程上满课次那次动作毕业（第二十六轮 U2 起；以前是结课日当天自动毕业）；到期前 7 天提醒一次（课没上完时提醒里说可以申请延期）；过了到期日改为 `expired`。
- 过期判定不等结算：`visaKindNow` 按当前游戏日算，所以过期后的第一个动作就会被拦。
- 副业与小生意合并后：副业和自己看店也算工作——签证过期不能做，学生签证在读期间算进 48 小时（`core/business.ts` `workRules`）。
- 过期后不能：应聘、上班（`job` 的 apply / work）、雇佣性质的零工（`work-cafe`、`work-mine`、`work-farm`）、真实地点打卡上班（`venue` 的 work）。街头表演、捡瓶子之类照常。
- 过期后的出路：课没上完的申请延期（$600，接着读）；读完了的重新申请学生签证（续读硕士，$1,200）。现实中逾期滞留会被遣返并可能被禁止入境，界面和日志都写明了。
- 共同事件、玩家交易不走 `applyAction`，不在那里结算签证；下一个普通动作会补上（经验看 `workDay` 有没有涨，这两条路径都不写 `workDay`，不会漏记）。例外是上班途中晕倒：`workShift` 在晕倒前就写了 `workDay`（当天不能再上班），`applyAction` 给 `settleVisa` 传 `worked = false`，这一天不记经验，之后也不会补记。

### 3.9 签证课程绑定学历课程（第二十六轮 U2，用户 2026-12-06 选 A）

起因（loop-audit-r26.md D5）：签证课程原来是计时器，开局第 90 天自动把本科写进学历，不上课也拿本科；主动去读 `PROGRAMS` 的本科反而进入「在读」、被 48 小时上限卡住，教育线被反向激励。续读硕士同样只要等 120 天。

现在的规则：

- **绑定**：`visa.course.award` 是 `bachelor` 就绑定 `PROGRAMS` 的 `bachelor`（20 次课，第二十六轮平衡由 30 改 20），`master` 绑定新加的 `master`（授课型硕士，14 次课，由 20 改 14，要先有本科）。`core/visa.ts` 的 `visaCourse()` 给出绑定的课程和进度（`certs` 里已经有这个学历时算 0 次没上）。
- **毕业**：上满课次（`studyProgram` 最后一次课（本科第 20 次、硕士第 14 次）把学历记进 `certs`），同一个动作的 `settleVisa` 把 `visa.degree` 改成对应学历、清掉 `visa.course`、提示「🎓 本科毕业了！」。`course.end` 只是预计结课日，学生签证跟着它走（到期日 = 结课日 + 15 天），到了这天不再自动毕业。
- **学费、报名**：签证课程的学费在申请学生签证时交过（游戏简化），每次课按 `VISA_COURSE.fee`（初始 0，待平衡）收；拿到学生签证就算被录取，不再查前置学历（老存档的留学生开局没有英语证书也不会卡住）。别的出身上同一门课照原价、照查前置。
- **学期内**：持学生签证、签证课程还没上满的整段时间都算学期内，受每两周 48 小时限制（`visaCapped` 里加 `visaCourseOpen`）；毕业后在 15 天尾巴里算假期，不限；换成 485、482、永居后不限。别的学历课程原来的「上过、没上完、14 天内上过课」照旧。
- **没上完怎么办**（现实口径见 §2：向学校要新的 CoE、重新递 500）：签证 30 天内到期、或已经过期时，可以申请「延期：再申请学生签证读完课程」（路线 `studentExt`，$600）。结课日推到 max(今天, 原结课日) + 剩下课次 × 2 天，签证 = 新结课日 + 15 天；已上的课次保留，不算退学。续读硕士（`student`）在签证课程没上满时不能申请。
- **毕业条件的两处**：`routeUnmet` 和 `routeChecklist` 里「现在的课程读完」「已经毕业」都改成看课次（还差 N 次课），新路线 `studentExt` 两边各有对应的两条（有没上完的签证课程；到期前 30 天内或已过期），`visa.test.ts` 的随机对应性测试覆盖在读本科、续读硕士、过期在读几种状态。
- **转签提醒**（v120 的 `courseLossNote`）：改成「还差 N 次课」；延期续签不提醒（保留课程）。
- **硕士进 `certs`**：硕士现在是一门学历课程，毕业记进 `certs`；`degreeOf` 也认 `certs` 里的 `master`。证件夹不再单独补一张「硕士学位（签证课程）」。
- **机器人**（`tools/earth/balance/sim.ts`）：留学生机器人在签证步骤里，人在开课城市、课没上完、精力 > 40 时上一次签证课程；签证顺序在 485 和续读之间加了 `studentExt`。`--edu` 多一条 `edu-it-support-free-master`。

旧存档迁移（`core/visa-save.ts` `bindVisaCourse`，按 save-sync.md §5.1 加新字段，没改 `SAVE_VERSION`、没改 `visa.course` 的形状）：

- 新顶层字段 `visaCourseEnd`：绑定时记下的结课日（= `visa.course.end`），没有签证课程为 −1。
- 清洗时 `visaCourseEnd` 和 `visa.course.end` 对不上（旧存档没有这个字段；或在旧代码上开了一门新课程）就迁移一次：按课程已过的时间折算课次（向上取整），和学历课程里已经上过的取较大的；折算满了当场毕业（记学历）；没满时结课日只往后推到「剩下课次 × 2 天」够用为止，签证到期日跟着推，不提前。
- 计时器时代已经发下来的学历不动；只记在 `visa.degree` 的硕士补进 `certs`。幂等（第二次清洗对得上，不再折算），有测试。

待平衡（交 Codex）：`VISA_COURSE.fee`（0）、`master` 课程的次数 20 / 每次 $90 / 声望 10、`VISA_RULES.extend`（windowDays 30、daysPerSession 2）、`studentExt` 游戏价 $600。

### 3.10 自雇不计签证经验（第二十六轮 U9，用户 2026-12-06 选 A：只加提示，不开路线）

- 规则不变：签证经验只在正式工作（清单职业、到够级别）上班时记，副业和开店都不算（`settleVisa`）。现实里商业创新签证 188 已于 2024-07-31 停止接受新申请（§2），游戏不开自雇或商业移民路线。
- 提示（`data/visas.ts` `SELF_EMPLOY_NOTE`）：持临时签证或签证过期的人，在「副业与生意」卡片顶上一行（`ui/business.ts` `selfEmployHtml`）、开店确认框末尾、签证卡的关键数字下面都能看到；本地人（不走签证）和永居不显示。
- 简化：现实里技术移民打分的「澳洲工作经验」在一些情况下认自雇（在提名职业上自己经营），本批没有逐条核对，游戏统一按「不算」处理。

### 3.11 背包客的打工度假签证（第二十六轮 U8 / D36，用户 2026-12-06 选 A）

修 D36：以前背包客的税按打工度假（WHM）算，签证却是 `none`。现在背包客开局就持打工度假签证，税率跟着签证走。

**护照和签证类别**：游戏里的背包客按中国护照算（`data/sleep.ts`：从 UTC+8 的华语地区飞来），所以是 462（Work and Holiday），不是 417。

**现实规则（2026-12-06 查证）**

| 规则 | 现实 | 来源和核对状态 |
| --- | --- | --- |
| 指定工作的行业和地区 | 种养、建筑：北澳或偏远地区；餐饮旅游：北澳、偏僻和极偏僻地区（及 4406、4416、4498、7215）；渔业、林业：北澳；救灾：受灾地区。**采矿对 462 不算**（417 才算） | Migration (Specified work and areas for subclass 462 visas) Instrument (LIN 22/013) 2022，2025-04-05 汇编版 F2025C00412 https://www.legislation.gov.au/F2022L00272/2025-04-05/2025-04-05/text/original/pdf ，**读到原文**（附表 1 的西澳、南澳邮编照抄进 `WHM_AREA_POSTCODES`） |
| 天数 | 第二签 88 天（约 3 个月），第三签 179 天（约 6 个月）；2027-03-01 起第二签改 120 天（2027-02-28 前递交的仍按 88 天），并改成先登记再邀请 | Home Affairs 2026-11 新闻 https://www.homeaffairs.gov.au/News-subsite/Pages/2026-Nov/working-holiday-maker-visa-application-rules-are-changing.aspx ，对抓取返回 403，**只读到搜索摘要，未读原文**；88 天、要在上一张签证有效期内做完、要有工资单：australia.com 旅游局「Getting a second year Work and Holiday visa」页，读到原文 |
| 中国护照的额外要求 | 首签抽签（每年 5,000 个名额，第三方转述）；两年以上大学学历；英语证明（functional English） | 澳大利亚驻华使馆 462 材料清单（2026-03-31 版）https://china.embassy.gov.au/files/bjng/Checklist-462-Work-and-Holiday-China%20as%20at%2031%20Mar%202026_EN.pdf ，读到原文；抽签页 https://china.embassy.gov.au/bjng/WHV2026-27EN.html |
| 年龄 | 申请时 18–30 岁 | Home Affairs 462 页面对抓取返回 403，**未核实**；按最保守的 30 岁实现 |
| 同一雇主 6 个月 | 条件 8547：同一雇主最多 6 个月（北澳部分行业、关键行业有例外） | Home Affairs「6 month work limitation」页 https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/work-holiday-462/6-month-work-limitation ，只读到搜索摘要 |
| 税 | WHM 税率只适用于持 417 / 462 的人 | ATO「Tax rates – working holiday makers」，见 `data/tax.ts` |

**游戏版**

- 有效期：一个签证年（`daysPerYear` = 60 游戏日）。最多三年（`WHM_RULES.maxYears`）。
- 指定工作（`data/visas.ts`）：职业 `farmhand` = 种养、`builder` = 建筑、`barista` / `bartender` / `guide` = 餐饮旅游；零工 `work-farm` = 种养、`work-cafe` = 餐饮旅游。采矿、卡车、救生、护理、IT 不算。
- 地点类别：每个地点按所在镇区填一个邮编（`WHM_POSTCODES`，尖峰石阵按瑟万提斯、波浪岩按海登、猴子米亚按德纳姆、卡瑞吉尼按汤姆普赖斯、巴罗萨按塔南达、袋鼠岛按金斯科特、弗林德斯山脉按霍克，待逐个核对），再按 LIN 22/013 附表 1 的邮编范围算类别（`whmAreasAt`）：

| 类别 | 游戏地点 |
| --- | --- |
| 北澳 | 猴子米亚、埃克斯茅斯、卡瑞吉尼、黑德兰港、布鲁姆、库努纳拉、珊瑚湾（这些也在偏远地区范围） |
| 偏远地区 | 西澳 6200–6799 等：尖峰石阵、班伯里、玛格丽特河、奥尔巴尼、埃斯佩兰斯、波浪岩、卡尔古利、杰拉尔顿、卡尔巴里、曼杜拉、巴瑟尔顿、彭伯顿和上面的北澳地点；南澳全部邮编（含阿德莱德） |
| 偏僻地区 | 罗特尼斯岛（6161）、埃斯佩兰斯、波浪岩、卡尔巴里；南澳的袋鼠岛、林肯港、库伯佩迪、锡杜纳 |
| 都不算 | 珀斯、弗里曼特尔 |

  所以：农场、工地在偏远地区或北澳算；餐馆、旅店、导游只在北澳或偏僻地区算（玛格丽特河的导游不算，布鲁姆的算）。
- 计天（`settleVisa`）：持打工度假签证时，上完一个班（职业的班或真实地点打卡算班次）或做完一次指定零工，看动作开始时所在的地点，算指定工作就记一天；同一游戏日只记一天（`whm.last`）；途中晕倒不记；做满时提示一次。
- 续签（路线 `whm`，游戏价 $320）：最近一张签证是打工度假签证（持有中或刚过期、没换别的签证）、不满三年、年龄 ≤ 30、这张签证期间指定工作满 `need[year − 1]` 天（第一年 15 天、第二年 30 天）。签证还没到期就续，新的一年接在旧签证后面（`max(今天, 旧到期日) + 60`）；过期后续签从今天起算。指定工作天数换新签证后从零算。
- 转别的签证：`sponsored`（482）、`regional`（491）的 `from` 加了 `whm`，条件不变（482 要清单职业 1 年经验、雅思 5；背包客开局雅思 4.5，要去城市考一次）。换成别的签证后 `whm.end = −1`，不能再回头续打工度假签证。
- 税（`core/tax.ts` `taxStatusOf`）：居民身份先看签证——持 `whm` 按 WHM，持别的临时签证或永居按税务居民，`none` 或过期按出身（背包客过期仍按 WHM，和以前一样，最保守）。整年按报税那天的身份算（游戏简化，现实按事实判定）。
- 医疗：不变，背包客仍是自费（`coverOf` 对 `whm` 给 `none`）。
- 界面（`ui/visa-card.ts`）：背包客的路线进度是「打工度假（第一年）→ 续签（第二、三年）→ 工作签 → 永居」；关键数字多一行「指定工作 8 / 15 天（第 1 年，满了能续第 2 年）」；下面一句说明这里做什么算（`whmHereText`）；快到期时提醒还差几天指定工作；「下一步」的推荐顺序里续签排在 482 后面。
- 机器人（`sim.ts`）：持打工度假签证、天数不够时，在当地有指定零工就顺手做一次（不专门搬去偏远地区）；482 只差雅思时在城市顺路考。

**简化和不做的**

- 同一雇主 6 个月（条件 8547）不实现：游戏里一个职业就是一个雇主，60 天的签证年里 6 个月 = 30 天，限制会让大多数背包客在第二年中途被迫换工，需要先做换雇主的玩法；记在待定。
- 不模拟首签抽签、学历和英语证明（开局已经持签）、第二签「不能少于 3 个月」的跨度要求、工资单和 super、2027-03-01 的 120 天新规和登记邀请流程（游戏按 2026-12 的 88 天折算）。
- 渔业、林业、救灾工作游戏里没有对应职业。

**待平衡（交 Codex）**：`WHM_RULES.need`（15 / 30，按 88 / 179 天 ÷ 365 × 60 折算）、`maxAge`（30）、`startAge`（24）、`startIelts`（4.5）、`migrateMinDays`（30）、续签游戏价 $320（现实收费以 Home Affairs 为准；按其他路线减半的口径定）。

**旧存档**（`core/visa-save.ts` `bindWhm`）：没有 `whm` 字段、签证还是 `none` 的背包客迁移成打工度假第一年。不知道老玩家什么时候「落地」，按第 0 天落地折算：还剩 `60 − 今天` 天，至少 30 天（`migrateMinDays`），不会一迁移就过期；以前做的农场活不补记（当时没有按地点记录）。来回部署（旧代码把 `kind: 'whm'` 当坏数据换成 `none`、`whm` 字段原样带回）时按 `whm.end` 恢复。幂等，有测试。

#### 3.11.x 签证到期后的出路（2026-12-06 用户选「按推荐做」）

U8 第一版审查（240 天 × 20 种子）发现：背包客过期后攒不到指定工作天数，482 / 491 又不能从 expired 申请，student 要本科学历，**过期等于永久失去工作权**（5 种背包客策略 100/100 期末都是 expired）。改为：

- 持 `whm`，或 `expired` 且最近一张是打工度假签证（`whmOpen`）、过期不到 `WHM_RULES.lapseDays`（28 天，待平衡）时（`whmLapseOk()`），可以申请：
  - `sponsored`（482）、`regional`（491）：两条路线的 `from` 加了 `expired`，`routeUnmet` 对 expired 额外要求 `whmLapseOk`（原因「签证过期后只有打工度假签证过期不到 28 天才能直接申请这一类」）；`routeChecklist` 同步加一项「持打工度假签证，或它过期不到 28 天」。留学生、482 等别的签证过期时这两行不列出来。
  - 新路线 `studentWhm`（500，$800；第二十六轮平衡由 $1,200 降到 $800，见 balance.md 第二十六轮 P2）：没本科的报本科（`startCourseDays`，绑定 PROGRAMS 的 bachelor），有本科的报硕士；已有硕士的不能这样申请（没有更高的课程，以前会批一门课次为 0 的硕士课程、当场毕业，等于白拿学生签证再接 485）；签证跟课程走，学期内受 48 小时 / 两周上限。只有 `whmOpen` 的人看得到这一行（背包客转 482 后 482 过期，`whm.end = −1`，不列 482 / 491 / studentWhm 这几行）；「下一步」不把过了宽限的人引到这三条路线。
- 过期提示说实话：宽限内写「还剩 N 天」，过了宽限写「条件都不满足时，只能等以后满足了再申请」，不再写「申请任何一条都能恢复」。
- 现实依据：打工度假签证持有人可以在境内申请学生签证（500）和雇主担保（482）；签证过期后的境内申请受 Schedule 3 限制，现实里通常只有很短的窗口——游戏用 28 天宽限近似，**未逐条核实**，属于游戏简化。
- 模拟器：`stepVisa` 的顺序末尾加 `studentWhm`，持 whm 的机器人在到期前 3 天内、续签不了时报本科。240 天 × 20 种子（`--only=drifter,farmhand,guide,it-support-backpacker,idle`）：农场工、导游期末 20/20 持学生签、过期 0 天（第一版是第 180 天断签）；珀斯 IT 背包客 7/20 拿到 PR，13/20 仍过期（平均 117 天，机器人没给 $1,200 申请费留钱）；打零工的背包客 20/20 仍过期（现金长期在 $500 以下，付不起申请费）。机器人存钱策略、申请费和宽限天数交 Codex。

## 4. 存档字段（按 save-sync.md §5）

新字段 `visa: VisaState`（`core/types.ts`），名字合规、各分支没有重名（查过全部 33 个工作区的 `types.ts`）。

| 子字段 | 含义 |
| --- | --- |
| `kind` | `none` / `student` / `graduate` / `graduate2` / `sponsored` / `regional` / `pr` / `expired` |
| `until` | 到期的游戏日（含当天）；none / pr / expired 为 −1 |
| `since` | 当前签证批下来的游戏日 |
| `age0` | 第 0 天的年龄 |
| `ielts` | 雅思 0–9，半分一档 |
| `degree`、`course` | 最高学历；正在读的签证课程（预计结课日、毕业拿什么）。第二十六轮 U2 起要上满绑定的学历课程才毕业，结课日只决定签证到期 |
| `exp`、`occ` | 所有清单职业经验总天数；最近算经验的职业（191 的工作比例继续用总数） |
| `sponsor` | 482 的担保职业和在担保下上班的天数 |
| `expAt` | 当前签证批下来时的 `exp`（191 用） |
| `had`、`warned` | 拿过哪些签证；这张签证提醒过没有 |

- 新建角色：`newVisa(origin, day)`；非留学生为 `none`。
- 清洗：`sanitizeState` 里加一行 `visa: cleanVisa(...)`（`core/visa-save.ts`）。**旧存档没有 `visa`**：留学生按「今天」补一张开局学生签（不会一读档就过期），其他出身补 `none`。
  坏值钳到范围、职业 id 按已知清单过滤、`had` 去重限 16 条、`expAt ≤ exp`，幂等，有测试。
- 大小：序列化约 250 字节。没改 `SAVE_VERSION`、没有删字段。

顶层另有 `whm: { year, days, last, end }`（第二十六轮 U8，见 §3.11）：最近一张打工度假签证是第几年（0–3）、这张签证期间做了几天指定工作（0–999）、最近记天的游戏日、这张签证的到期日（换成别的签证后为 −1）。新建角色 `newWhm`，清洗和迁移 `bindWhm`。约 50 字节，名字查过没有重名。`visa.kind` 多了 `'whm'`：不认识它的旧代码会把它当坏数据换成 `none`，回到新代码时按 `whm.end` 恢复。

顶层另有 `visaCourseEnd: number`（第二十六轮 U2，见 §3.9）：签证课程绑定学历课程时记下的结课日，没有为 −1；清洗时对不上就迁移一次。

顶层另有 `visaExp: Record<string, number>`，按职业保存经验。189 / 190 / 491 会选择符合该路线且经验最多的职业；482 只认当前担保职业。旧档缺字段时，清洗器把既有 `visa.exp` 全部记到 `visa.occ`，不会追溯削弱资格；坏键和值会过滤、钳制，重复清洗幂等。该字段不含秘密，照常进入 `publicState()`。

## 5. 动作和界面

- 新动作（只能在线，不进离线排队）：`{ t: 'visa', op: 'apply', route }`、`{ t: 'visa', op: 'ielts' }`。`parseAction` 只认 `VISA_ROUTES` 里的路线 id。
- 「我 · 概览」在档案下面加一张签证卡片（`ui/visa-card.ts` 的 `visaCardHtml`，纯函数，所有插值经过 `esc()`）：
  状态和到期天数、年龄、雅思、学历或在读、经验、担保进度；打分明细（折叠）；能申请的路线，每条写缺什么或说明；城市里显示考雅思；
  底部写「以官方为准、游戏简化，不是移民建议」和 Home Affairs 链接。申请前弹确认（申请费不退）。
- **转签提醒（v120）**：`applyVisa` 里除了续读硕士，换任何签证都会把 `visa.course` 清空，在读的学历拿不到（差一天毕业也一样）。规则不变；`ui/visa-card.ts` 的 `courseLossNote` 在能申请的那一行用红字写「现在申请会退学：在读的本科作废，拿不到学历（还差 N 天毕业）」，确认框里再说一遍。点不了的行不提醒；本科已经另外读出来（`certs` 里有 `bachelor`）的人不提醒，因为清掉签证课程不少什么。到了毕业日课程还挂着（合作动作跨过午夜不结算签证，毕业没发）时照样提醒，文字改成「今天毕业，还没结算；先做一件别的事再来申请」。起因：v119 留学生开局带英语后入职早 10 天，模拟里两成 IT 留学生在毕业前一两天转了雇主担保，本科作废，升不到 IT 主管（要本科），永居从第 94 天左右推迟到第 236 天左右。
- **卡片重排（v135）**：只改界面，规则和数值没动。从上到下：
  1. 头：签证名和描述，右边一枚状态牌（`visaStatus`：剩 > 30 天绿、≤ 30 天黄、≤ `warnDays` 天和过期红、PR 蓝），下面一条有效期进度（剩下的比例）。30 天是界面阈值 `VISA_UI.soonDays`，不影响规则。
  2. 路线进度（`visaPathSteps`）：学生签 500 → 毕业生签 485 → 工作签 482/491 → 永居。按 `visa.had` 标走过 / 现在 / 跳过 / 还没到；过期时停在最后拿过的那一站。
  3. 关键数字：年龄、雅思、学历或在读、清单职业经验（前两个）、担保。
  4. 快到期（≤ 30 天）或过期时一句提醒。
  5. 「下一步」（`visaNextStep`）：能申请的路线里按 `ROUTE_PRIORITY`（离永居越近越先：186 > 189 > 190 > 191 > 491 > 482 > 第二次 485 > 485 > 续读）挑一条，给主按钮和「批下来有效到第 N 天」；
     都不能申请时：条件都满足只差钱的单独说差多少；否则挑没满足条件最少的那条，列出全部没满足的条件、现在的数和怎么补。续读硕士只在过期或 30 天内到期时推荐。
     189 在没有职业能走时不推荐（和卡片末尾的说明一致）。在读时能申请，框里只点一句「会中断在读的课程」，整句 v120 提醒在下面那一行和确认框里。
  6. 全部路线（折叠）：能申请的排前面，再按还差几项排；每条带条件清单 `routeChecklist`（✓ / ✗，屏幕阅读器读「已满足 / 未满足」）。
  7. 雅思：在城市给报名按钮；不在城市、又有路线差雅思时，写明哪几个城市能考。
  8. 打分明细（折叠）、189 说明、免责声明，和以前一样。
- `core/immigration.ts` 新增两个纯函数给界面用：`routeChecklist`（一条路线的全部条件，和 `routeUnmet` 同一套数值；约定「全部打勾 ⇔ `routeUnmet` 为空」，测试用 400 个状态 × 全部路线核对）、
  `visaGrantPreview`（批下来是什么签证、有效到哪天，和 `applyVisa` 共用 `grantedUntil`；测试拿它和真的申请结果比）。
- 申请确认（v135）：原来是「钱不够时的确认」+「确定申请？申请费不退」两个对话框，改成钱不够时照旧先问，再弹一个 `visaConfirmText`：申请费多少、不退；批下来是什么签证、有效到第几天（PR 写不再有到期日）；会退学时整句提醒。
- 首屏体积（v135）：本批 +10.8KB（gzip +3.2KB）；合并 v134 后首屏实测 990,912 字节、gzip 322,327，`tests/earth/bundle.test.ts` 上限按约定调到实测 + 3KB / + 1KB。
- `earth.astro` 只改了 5 处：一行 import、`card.visa`、概览的卡片顺序、点击选择器、两行点击处理。

## 6. 代码位置

| 文件 | 内容 |
| --- | --- |
| `src/game/data/visas.ts`（新） | `VISA_KINDS`、`VISA_ROUTES`、`VISA_RULES`、`POINTS`、`OCCUPATIONS`、`CATEGORY2_POSTCODES` / `CATEGORY2_RANGES`、`VISA_GIGS`、出处和免责声明 |
| `src/game/core/immigration.ts`（新） | 纯函数：`visaAge`、`daysLeft`、`visaKindNow`、`canWork`、`regionalCategory`、`occupationFor`、`visaPoints`、`routeUnmet`、`visaOptions`、`applyVisa`、`ieltsAt`、`takeIelts`、`visaWorkBlocked`、`settleVisa`。单向依赖 engine |
| `src/game/core/visa-save.ts`（新） | `newVisa`、`cleanVisa`（只依赖数据表，character.ts 用，避免循环引用） |
| `src/game/ui/visa-card.ts`（新） | 签证卡片 HTML；v135 起还有 `visaStatus`、`visaPathSteps`、`visaNextStep`、`visaConfirmText` |
| `src/game/core/types.ts` | `VisaState`、`PlayerState.visa` |
| `src/game/core/character.ts` | `createCharacter` 一行、`sanitizeState` 一行 |
| `src/game/core/actions.ts` | `GameAction` 两种、`parseAction` 一段、`applyAction` 开头查过期、分发一行、收尾 `settleVisa` |
| `src/pages/earth.astro` | 见第 5 节 |
| `src/game/data/changelog.ts` | v43 |
| `tools/earth/balance/sim.ts` | 留学生机器人的签证策略 `stepVisa`、报告新增「签证路线」一节 |
| `tests/earth/visa.test.ts`（新） | 15 条，见第 7 节 |
| `tests/earth/fuzz.test.ts` | 随机合法动作里加签证两种 |

engine.ts **没改**。

## 7. 测试和变异检查

`tests/earth/visa.test.ts` 15 条：数据自洽（路线、职业对应、打分年龄段连续、零工 id 存在）；地区类别（表里的邮编都在官方第二类范围里）；
开局；存档（旧存档补字段不立刻过期、各种坏值、幂等）；打分（各档边界）；毕业、提醒、过期、过期后各种工作被拦、续读；
485（年龄 35/36 边界、雅思、只能一次、时长）；第二次 485（第二类 +1 年、第三类 +2 年）；482 → 186（等级、经验、担保天数、同日不重复记）；
学徒不算经验；打分类（清单、45 岁边界、60 分不及格、190 刚好及格）；491 → 191；雅思（城市、交钱、不掉分、几率不是 100%）；
动作协议；卡片转义（用标记函数代替 `esc` 检查每条路线名都经过它）。

变异检查：脚本对 `immigration.ts`、`visa-save.ts`、`actions.ts`、`visa-card.ts` 逐个打 25 个变异（边界 ±1、去掉条件、换分支、去掉 esc、去掉过期拦截等），
每个变异单独跑 `tests/earth/visa.test.ts`，然后还原。第一轮 17/25 被抓住；针对 8 个漏网的补了边界测试后 **25/25 被抓住**。
变异打在源文件上，不是生成物。脚本没放进仓库（一次性），变异清单见本批提交说明。

## 8. 模拟结果（`npm run earth:sim -- --days=180 --runs=100`）

对照：main `4f9c9e5`（另建的临时 worktree）和本分支，同样 180 天 × 每种策略 100 个种子。

**只有留学生出身的 5 条策略变了，其余 6 条（救生员、矿工、两种背包客、对照组、农场工）逐字不变**（非留学生出身 `kind = 'none'`，签证代码什么都不做）。

| 策略（留学生出身） | 日均净收入 main → 本分支 | 期末净资产（中位） | 买房（中位天数） | 第 7/30/60 天现金、心情、升职、晕倒 |
| --- | --- | --- | --- | --- |
| 咖啡店上班族 | $71 → $52 | $28,067 → $24,011 | 第 89 → 100 天 | 不变 |
| 酒保 | $84 → $63 | $30,525 → $26,520 | 第 84 → 87 天 | 不变 |
| 咖啡店 + 共同事件：理想搭档 | $95 → $73 | $33,252 → $29,100 | 第 76 → 79 天 | 不变 |
| 咖啡店 + 共同事件：疲惫搭档 | $94 → $72 | $32,997 → $28,791 | 第 76 → 80 天 | 不变 |
| 咖啡店 + 共同事件：一半时候没人 | $94 → $72 | $32,915 → $28,762 | 第 76 → 80 天 | 不变 |

签证路线一节（本分支新增）：

| 策略 | 期末签证 | 拿到 PR | 过期天数/人 | 雅思次数/人 |
| --- | --- | --- | --- | --- |
| 咖啡店上班族 | 491 × 100 | 0 | 0.0 | 1.4 |
| 酒保 | 491 × 100 | 0 | 0.0 | 1.4 |
| 咖啡店 + 共同事件（三种） | 491 × 100 | 0 | 0.0 | 1.4 |

解读：

- 收入流水里多了一项「visa」每人每天约 −$23（180 天合计约 $4,100；雅思平均 1.4 次 ≈ $560，其余是 485 / 491 等申请费，报告没有按路线拆），这就是日均净收入少 $19–22、买房晚 3–11 天的原因。
  工资收入（job-work +228/天）基本不变，签证本身没有影响上班。
- 没有机器人过期：贪心策略在毕业前后补雅思、按顺序申请，期末 100% 持 491——咖啡店长 / 酒吧经理攒满 60 天经验就够 491（打分 60 + 经验 5 + 提名 15 = 80）。
  这印证了第 3.4 节「491 偏松」——**待平衡**。
- 180 天内没人拿到 PR：191 要持 491 满 180 天，最早也要第 300 天以后。
- 机器人策略（`stepVisa`）是贪心的，真实玩家可能不考雅思、不申请，签证就会在第 105 天过期、不能上班；模拟只说明「会申请的人」的情况。
- 原始报告没有进仓库（`balance-report.md` 是另一套参数生成的，本批没覆盖它）。

### 8.2 首屏体积

`npm run check` 通过。按 `bundle.test.ts` 同样的算法（esbuild 压缩后、首屏静态依赖）：main 392,679 字节（gzip 122,561）→ 本分支 408,499 字节（gzip 127,707），
**+15.8 KB（gzip +5.1 KB）**，在临时上限 560 KB / 175 KB 内。增量主要是 `data/visas.ts` 的中文说明和 `immigration.ts`：
`actions.ts`（页面经离线排队引用它）静态引用了 `immigration.ts`，所以签证代码进首屏。要压的话可以把签证卡片和规则说明改成打开「我」页时再加载（和更新日志一样），本批没做。

## 9. 和其他分支

| 分支 | 关系 | 合并时要做的 |
| --- | --- | --- |
| `claude/earth-education-career` | 都有「签证」：那边是工时（`core/visa.ts`、`data/education.ts` 的 `VISA`、`VISA_GIGS`），这边是身份路线（`core/immigration.ts`、`data/visas.ts`）。文件名不冲突，但两边都有叫 `VISA_GIGS` 的常量（不同文件，内容相同） | 第 3.7 节：`visaCapped` 加 `visa.kind === 'student'`；学历统一；`OCCUPATIONS` 补 builder / carer / it-support；两个 `VISA_GIGS` 合成一个 |
| `claude/earth-economy` | 零工改对口时薪、`GIG_CAREER` | `VISA_GIGS` 可以改成 `Object.keys(GIG_CAREER)` |
| `claude/earth-onboarding` | 新手引导 | 留学生的引导可以加一步「看看签证卡片」，本批没碰 |
| `claude/earth-i18n` | 多语言 | 签证名和说明都在 `data/visas.ts`，合并后要进翻译表；签证类别号（500、485……）不翻 |
| `claude/earth-quests` | 任务 | 可以加「拿到 485」「拿到 PR」任务，本批没碰 |
| 全部 | `changelog.ts` 顶部、`actions.ts` 的 `GameAction` 和 `applyAction`、`character.ts` 的 `sanitizeState` 都是多分支同改的地方 | 各加一行，按顺序合 |

首屏体积：见第 8.2 节。

## 10. 待定和待平衡

1. **时间换算** `daysPerYear = 60`：决定了 485 有 120 天、拿 PR 最快要多久。
2. **491 邀请竞争未模拟**：65 是最低门槛；游戏没做邀请分、名额和等待时间，见第 3.4 节。
3. **职业对应表**：哪些职业、哪一级算清单职业，纯游戏设定。
4. **费用**：$200–$1,300（第十轮减半，原 $400–$2,600），相对每班 $120–$470 的工资。
5. **雅思几率**：0.35 + 魅力 / 200。
6. **过期的后果**：现在只是不能工作，没有遣返或罚款；要不要加麻烦值、限期离境，是设计决定。
7. **其他出身**：背包客第二十六轮 U8 起持打工度假签证（462），见 §3.11；矿区轮班工、冲浪手仍是本地人。
8. 482 的担保：持 482 换到另一份清单职业后，可以花 $750 由新雇主重新担保，担保年限清零；同一职业不能重复申请。现实的雇主 id 和离职后找新担保的期限仍未模拟。

## 11. 不做的事

- 不给任何真实申请建议，不写真实收费（现实收费以 Home Affairs 的收费页为准）。
- 不模拟审理时间、拒签、邀请轮次、州担保名额、体检、无犯罪、配偶副申。
- 不改 engine.ts，不改其他分支的文件。

## 11. 合并 main（2026-11-21，`9029ca1`）时做的

- **工时和签证联动（§3.7 落地）**：`core/visa.ts` 的 `visaCapped` 改成「持学生签证（`visaKindNow === 'student'`）并且在读学历课程」，拿到 485、482、永居后不再限；老存档没有签证记录时按出身判断。
- **签证状态判断挪进 `core/visa.ts`**：`isTemporary`、`daysLeft`、`visaKindNow`、`canWork` 原来在 `core/immigration.ts`，engine 的上班、零工判断也要用（`immigration.ts` 依赖 engine，放那里会循环引用）。`immigration.ts` 转出，原来的导入路径照用。
- **签证过期时界面提前置灰**：`visaBlocked()`（上班 `shiftBlocked`、雇佣零工 `blockedReason`）和真实地点 `workBlocked` 先查签证，原来只在提交动作时才报错。
- **过期后照样能打下班卡**：签证有效时打的上班卡，过期后打下班卡不挡，不然卡会一直挂着。
- **`VISA_GIGS` 只留一份**：`data/visas.ts` 转出 `data/education.ts` 的清单。
- **学历两边同步**（本批原来留作合并时定）：签证课程毕业时把 `bachelor` 记进 `certs`（main 的「系统管理员」这类职业要求看它）；打分和申请资格用 `degreeOf()`，取签证课程学历和 `certs` 里学位的较高者。硕士在 main 没有对应的学历课程，仍只记在 `visa.degree`。
- **职业对应补上 main 的三个持证职业**（§9 原本就列为合并时要做）：建筑工（熟练工起算，能走打分和担保）、护工（护理员起算，只能走担保）、IT 支持（服务台专员起算，能走打分和担保）。取值是游戏设定，待平衡。测试要求每个职业都明确决定算不算签证经验。
- **老存档补签证的年龄**：按「补签证那天 22 岁」倒推，不会因为游戏已经过了几百天一读档就超龄。
- **模拟**：签证进了平衡工具的系统开关（`--off=visa`）。
- **没做**：真实打卡上班不计入学生签证工时（main 原来就是这样，`education-career.md` §5.2 列为提议）；法律分支的定罪签证提示仍按出身判断，不影响申请。
