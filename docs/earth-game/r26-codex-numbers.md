# 第二十六轮 U1–U14 落地后交 Codex 的数值问题（2026-12-06）

> **2026-12-07 已答复**：Codex 结论和实跑数据见 `balance.md`「第二十六轮：U1–U14 上线后的数值」。已实施的 A：本科 30→20、硕士 20→14 次；`studentWhm` $1,200→$800；救助中心过夜 +2 心情 / 12 小时；模拟器机器人策略修正。其余初始值全部保持；C6 心事频率等模拟器有「找人聊聊」策略后再测。

用户 2026-12-06 拍板 U1–U14 全按 A 方案，已上线 v159–v165。按项目规则 Claude 不下平衡结论：下面的数值都是初始值，代码旁标了「待平衡（交 Codex）」，请 Codex 跑模拟给出推荐。设计和依据见 loop-audit-r26.md 各 U 条目和对应设计文档。

## 一、最要紧的三个问题

1. **留学生收入大跌（U2）**：签证课程改成上满课次才毕业，整段课程都受学生签证 48 小时 / 两周上限。60 天基线里留学生出身的上班族日均净收入跌了 60–85 美元（见下表），IT 支持心情 −16.7。现实里课程假期不限工时，游戏没有假期，比现实更紧。请判断：课次、每次课间隔、是否加课程假期（假期不限工时）、`VISA_COURSE.fee`。
2. **背包客断签（U8）**：240 天 × 20 种子，农场工、导游已不再断签；珀斯 IT 背包客 13/20、打零工背包客 20/20 仍过期，原因是付不起 $1,200 学生签申请费 / 机器人不存钱。请判断 `WHM_RULES.lapseDays`（28）、`studentWhm` 申请费、续签所需天数 `need [15, 30]`，以及机器人的存钱策略。
3. **城里不能露营（U13）**：三种打零工背包客心情 −7 到 −10（拿不到露营好心情）。要不要补偿（比如救助中心给一个小心情），请做 A/B。

## 二、60 天基线的变化（netPerDay 日均净收入、mood 平均心情；基线已随本批规则重写）

| 策略 | 指标 | 旧 | 新 | 变化 |
|---|---|---|---|---|
| barista | netPerDay | 87.6733 | 21.8717 | −65.8016 |
| barista | mood | 61.715 | 60.8439 | −0.8711 |
| lifeguard | netPerDay | 66.2717 | 69.6442 | +3.3725 |
| lifeguard | mood | 68.8305 | 68.3118 | −0.5187 |
| miner | netPerDay | 100.26 | 105.94 | +5.6800 |
| miner | mood | 65.1949 | 64.8933 | −0.3016 |
| drifter | netPerDay | -6.61 | -5.1083 | +1.5017 |
| drifter | mood | 53.2774 | 50.5347 | −2.7427 |
| drifter-safe | netPerDay | 1.8317 | 2.1617 | +0.3300 |
| drifter-safe | mood | 61.3478 | 52.0365 | −9.3113 |
| drifter-roam-safe | netPerDay | 17.9442 | 18.75 | +0.8058 |
| drifter-roam-safe | mood | 59.9368 | 52.2646 | −7.6722 |
| barista-vol | netPerDay | 79.3217 | 15.335 | −63.9867 |
| barista-vol | mood | 62.3286 | 58.871 | −3.4576 |
| drifter-vol | netPerDay | -3.5708 | -4.5192 | −0.9484 |
| drifter-vol | mood | 63.1602 | 53.7357 | −9.4245 |
| idle | netPerDay | -9.9725 | -9.935 | +0.0375 |
| idle | mood | 42.9298 | 40.1452 | −2.7846 |
| bartender | netPerDay | 107.9425 | 45.8383 | −62.1042 |
| bartender | mood | 66.2176 | 57.9237 | −8.2939 |
| farmhand | netPerDay | 47.8008 | 45.4942 | −2.3066 |
| farmhand | mood | 61.4211 | 58.9418 | −2.4793 |
| farmhand-fifo | netPerDay | 107.1233 | 107.9742 | +0.8509 |
| farmhand-fifo | mood | 65.4927 | 65.2113 | −0.2814 |
| guide | netPerDay | 78.6192 | 65.42 | −13.1992 |
| guide | mood | 65.0673 | 61.611 | −3.4563 |
| trucker | netPerDay | 53.7967 | 58.2925 | +4.4958 |
| trucker | mood | 48.4578 | 48.307 | −0.1508 |
| builder | netPerDay | 40.9758 | 35.5567 | −5.4191 |
| builder | mood | 62.8801 | 63.4545 | +0.5744 |
| carer | netPerDay | 106.5083 | 21.8325 | −84.6758 |
| carer | mood | 59.9286 | 52.9599 | −6.9687 |
| it-support | netPerDay | 59.9608 | -0.1117 | −60.0725 |
| it-support | mood | 54.7506 | 38.0801 | −16.6705 |
| it-support-backpacker | netPerDay | 4.2633 | 0.5375 | −3.7258 |
| it-support-backpacker | mood | 41.5686 | 36 | −5.5686 |
| barista-coop | netPerDay | 88.71 | 33.9967 | −54.7133 |
| barista-coop | mood | 63.7943 | 61.0037 | −2.7906 |
| barista-coop-tired | netPerDay | 88.0533 | 30.2683 | −57.7850 |
| barista-coop-tired | mood | 64.1038 | 61.4728 | −2.6310 |
| barista-runner | netPerDay | 72.9225 | 19.3425 | −53.5800 |
| barista-runner | mood | 62.87 | 60.3767 | −2.4933 |
| barista-savings | netPerDay | 33.045 | 14.2942 | −18.7508 |
| barista-savings | mood | 62.6651 | 59.141 | −3.5241 |
| barista-index | netPerDay | 33.045 | 14.2942 | −18.7508 |
| barista-index | mood | 62.6651 | 59.141 | −3.5241 |
| barista-coin | netPerDay | 33.045 | 14.2942 | −18.7508 |
| barista-coin | mood | 62.6651 | 59.141 | −3.5241 |
| barista-coop-sparse | netPerDay | 86.1592 | 27.58 | −58.5792 |
| barista-coop-sparse | mood | 63.8423 | 60.8789 | −2.9634 |
| side-gig | netPerDay | 89.2375 | 29.4525 | −59.7850 |
| side-gig | mood | 63.3653 | 60.8107 | −2.5546 |
| barista-side | netPerDay | 104.3633 | 42.2825 | −62.0808 |
| barista-side | mood | 53.9111 | 52.633 | −1.2781 |
| shop-milktea | netPerDay | 88.8633 | 34.55 | −54.3133 |
| shop-milktea | mood | 54.8309 | 53.004 | −1.8269 |
| shop-repair | netPerDay | 88.8633 | 34.55 | −54.3133 |
| shop-repair | mood | 54.8309 | 53.004 | −1.8269 |
| hobby-light | netPerDay | 72.79 | 16.3208 | −56.4692 |
| hobby-light | mood | 63.0979 | 59.2073 | −3.8906 |
| hobby-all | netPerDay | 48.5042 | 12.0775 | −36.4267 |
| hobby-all | mood | 63.626 | 54.5627 | −9.0633 |
| barista-gift-love | netPerDay | 82.585 | 28.4958 | −54.0892 |
| barista-gift-love | mood | 65.4778 | 62.4579 | −3.0199 |
| barista-gift-cheap | netPerDay | 80.4925 | 22.9508 | −57.5417 |
| barista-gift-cheap | mood | 65.5801 | 60.8471 | −4.7330 |
| barista-perk-only | netPerDay | 76.2208 | 19.2317 | −56.9891 |
| barista-perk-only | mood | 64.1812 | 59.7488 | −4.4324 |
| barista-esperance | netPerDay | 72.2525 | 26.9625 | −45.2900 |
| barista-esperance | mood | 53.883 | 51.4245 | −2.4585 |
| barista-nan-gift-love | netPerDay | 72.0925 | 25.9967 | −46.0958 |
| barista-nan-gift-love | mood | 59.1341 | 56.3183 | −2.8158 |
| barista-nan-gift-cheap | netPerDay | 72.0658 | 26.4892 | −45.5766 |
| barista-nan-gift-cheap | mood | 59.5411 | 57.2801 | −2.2610 |
| barista-nan-perk-only | netPerDay | 68.6117 | 27.3017 | −41.3100 |
| barista-nan-perk-only | mood | 57.6478 | 55.6091 | −2.0387 |
| miner-coober-dugout | netPerDay | 39.1842 | 24.1392 | −15.0450 |
| miner-coober-dugout | mood | 66.058 | 65.1631 | −0.8949 |

## 三、各组的初始数值（实现方原样列出）

## story

- src/game/data/story.ts 第三章 roots 奖励：$300、声望 +6、wish-done。约等于第二章 $150、+4 往上一档；量级不超过几天的正常收入。
- src/game/data/story.ts 第四章 home-ground 奖励：$800、声望 +10。长线收尾章，比第三章高一档。
- 第三章 cert n:1：来了以后至少新拿到 1 张证书或学历。最便宜的 White Card 只要 $35，作为入门门槛。
- 第三章 career level:1：任一职业做到第二级。升职门槛是 25/30/40 声望，这一级是第一个月内大致能到的。
- 第三章 side-n 2、第四章 side-n 3：现在支线一共 4 条，留 1 条余量，因为琳达那条要去罗特尼斯岛。
- 第三章 friend score 60：第二章是 30，第三章翻倍。
- 第四章 cert n:2：再多 1 张，可以是学历课程。
- src/game/ui/goals.ts VISA_STAGE_PCT：expired 5、student 20、graduate 40、graduate2 45、sponsored/regional 60。只用来给「最近的目标」排先后，按签证路线的阶段估的。
- goals 买房目标的完成度 = 现金 / 首付；开店目标的完成度 = 现金 / (装修 + 押金)。这是展示用的口径，不是数值规则。

## edu

- src/game/data/education.ts VISA_COURSE.fee = 0：签证课程每次的学费。理由是申请学生签证时已经交过（游戏简化）；如果每次收原价 $80，留学生开局 $1,200 撑不起 30 次课。
- src/game/data/education.ts PROGRAMS 新增 master：20 次课、每次 240 分钟、学费 $90/次（非签证课程才收）、声望 10、魅力 +0.6、街头 +0.6、需要先有 bachelor、只在城市开课。20 次是为了在 masterCourseDays=120 天里每天一次能上完，比例和本科（30 次/90 天）差不多。
- src/game/data/visas.ts VISA_RULES.extend.windowDays = 30：签证到期前多少天内才能申请延期。现实建议到期前至少 8 周递；游戏取 30 天，和界面「快到期」变黄（VISA_UI.soonDays）是同一档。
- src/game/data/visas.ts VISA_RULES.extend.daysPerSession = 2：延期和旧存档迁移补时间时，按剩下的每次课给几天。每天最多上一次课，给 2 天是为上班、生病留余地。
- src/game/data/visas.ts VISA_ROUTES studentExt fee = $600：延期学生签证的游戏价。现实申请费 AUD 2,000 起（2026-07 起第三方报道 AUD 2,500），游戏价已整体减半，延期不含学费押金，所以取续读硕士 $1,200 的一半。
- src/game/core/visa-save.ts bindVisaCourse：旧存档按已过时间折算课次时向上取整（Math.ceil），原则是不让老玩家吃亏；用的是 startCourseDays=90 和 masterCourseDays=120，这两个值没改。
- tools/earth/balance/sim.ts stepVisa：机器人精力大于 40 时才上签证课程。这是机器人策略的阈值，不是游戏规则。

## edu（WHM）

- src/game/data/visas.ts WHM_RULES.need = [15, 30]：续第二年、第三年要做的指定工作天数。按现实 88 天、179 天 ÷ 365 × 60（daysPerYear）折算：14.5 取 15，29.4 取 30。
- WHM_RULES.maxYears = 3：现实最多三张。
- WHM_RULES.maxAge = 30：现实申请时 18–30 岁（未核实），取最保守值。
- WHM_RULES.startAge = 24：背包客开局年龄，游戏自定。
- WHM_RULES.startIelts = 4.5：现实中国护照要 functional English，约等于雅思 4.5。482 要 5 分，所以背包客转 482 前要考一次。
- WHM_RULES.migrateMinDays = 30：老存档迁移时至少剩的有效天数，和签证卡「快到期」变黄的 30 天同一档。
- VISA_ROUTES whm 续签游戏价 $320：按其他路线游戏价减半的口径定（现实收费以 Home Affairs 为准，没有引用）。
- VISA_KINDS whm.years = 1：一个签证年，60 游戏日。
- tools/earth/balance/sim.ts 打工度假零工的「快到期」阈值：剩余天数 ≤ (还差天数 × 2 + 5) 时先做零工再上班。这是机器人行为参数，不是游戏规则。

## money

- BANK.collectAfterWeeks = 4（src/game/data/credit.ts）：违约后等几周才开始从储蓄强制扣还。现实里要先拿到法院判决才能扣账户，游戏省掉打官司，用 4 周（约 1 个月）代替。
- BANK.collectDues = 4（src/game/data/credit.ts）：每笔违约欠款每周最多强制扣几期的量（信用卡按最低还款、贷款按每周还款、先买后付按每期金额）。定 4 期约等于一个月的还款，让储蓄逐步还债，不一次扣空。
- RENTAL.arrearsGrace = 2（src/game/data/rental.ts）：欠租宽限几次结算。第一次付不起之后，还有 2 次结算（约 14 天）的机会，对应西澳 Form 1B 给 7 天补交、再走法院收房的时间。任务给的范围是 1–2 期，取了上限。
- RENTAL.markDays = 336（src/game/data/rental.ts）：被收房记录多少天后不再影响申请。按真实规则（西澳 RTA s82K 数据库保留 3 年）× 112 天（游戏一年）换算，游戏里是否太长请评估。
- RENTAL.wearUnreported = 3（已有的数，含义变了）：现在是退房时唯一会扣押金的损坏来源（每个不报修的结算周 +3），正常损耗 wearWeek = 1 不再扣。玩家退房能拿回的押金会变多，请复核这个数。

## estate

- src/game/core/estate.ts ESTATE.surcharge = 0.07：外国买家附加费比例，照搬西澳、南澳官方 7%，按游戏房价直接算（河景公寓 $70,000 → $4,900）。在游戏里收多少待平衡。
- src/game/core/estate.ts ESTATE.tempMinDown = 0.2：临时签证按揭最低首付，对应贷款中介网站常见的 80% 贷款成数封顶（未核实官方）。正好等于贷款保险门槛，所以临时签证不收贷款保险。河景公寓首付从 $7,000 变成 $14,000。
- src/game/core/estate.ts ESTATE.priceScale = 5：游戏房价约为现实的 1/5（data/properties.ts 的约定），FIRB 申请费按现实价位查官方表后除以它。结果：游戏价 $15,000 以上、$200,000 以内的房 → $3,120；$220,000 海边木屋 → $6,260。
- src/game/core/estate.ts ESTATE.firbFees：FIRB 2026-27 官方费率（低于 $75k 为 $4,600；$100 万以下 $15,600；$200 万以下 $31,300；$300 万以下 $62,600；再往上按每多 100 万 +$31,300 估）。数字是官方的，是否在游戏里全额折算待平衡。
- src/game/data/properties.ts isNew 分布：8 套里 3 套新房（perth-apartment、margaret-townhouse、glenelg-unit），让珀斯、西南、南澳的留学生各有一套能买。这个分布决定临时签证能在哪买房，待平衡。
- 合计门槛对比（河景公寓贷款买）：本地 $7,000；临时签证 $14,000 + $4,900 + $3,120 = $22,020，约 3.1 倍。请 Codex 评估这对留学生买房时间和永居回报的影响。
- U3 停业日照付固定开销（租金 + 工资 + 12% 养老金 + 2% 工伤保险），口碑 -1，沿用关门日子的现有数值，没有新加数值。

## disaster

- src/game/data/insurance.ts DISASTER_LOSS.cyclone = { chance 0.35, contents $1500, carShare 0.2 }：气旋以风损为主，几率最高、单次最小；没有真实出处，是拍的初值
- src/game/data/insurance.ts DISASTER_LOSS.flood = { chance 0.25, contents $2000, carShare 0.4 }：洪水泡车损失大，所以车的比例高
- src/game/data/insurance.ts DISASTER_LOSS.bushfire = { chance 0.2, contents $3000, carShare 0.5 }：山火局部、几率低，但烧到了损失最重
- src/game/data/insurance.ts car-comp.disasterWait = 3、contents.disasterWait = 3（从投保那天算）：现实常见 72 小时，约等于 3 个游戏日；个别洪水条款 14 天，没采用
- src/game/core/disaster-loss.ts DISASTER_CATCHUP_MAX = 366：离线补算的上限，和 incidentsFor 的一年上限一致（属于防护参数，可以不调）
- 参考频率（用 emergencyStarts 统计约 400 天）：黑德兰港约 12 场可报案灾害，布鲁姆和库努纳拉各 8 场，卡里吉尼 7 场，珀斯 0 场。按现在的几率，没保险的黑德兰港住户一年大约损失 $5–8k，要不要压低交 Codex 评估

## rep

- src/game/data/perks.ts PERK_TIERS.rentOdds（租房申请成功率加成）：Lv1 0、Lv2 +0.02、Lv3 +0.03、Lv4 +0.05、Lv5 +0.07、Lv6 +0.08、Lv7 起 +0.10。理由：一份好的退租记录是 +0.05、最多 +0.15，声望加成定得比它小一档、每档能看出差别，封顶 0.10，不盖过收入和存款两项。
- src/game/data/perks.ts PERK_TIERS.regular（熟客折扣）：Lv4 3%、Lv5 5%、Lv6 6%、Lv7 起 8%。理由：要小而可见；最高 8%，加上特质折扣后买价仍远高于二手店 40% 的回收价，防刷不变量不受影响。
- src/game/data/perks.ts REGULAR_VISITS = 5：到访 5 次算常去的地方。理由：住处和工作地很快能到，别处要特意常去。
- src/game/data/experiences.ts margaret-dinner minLevel 4：Lv4 要 50 声望，D14 插桩约第 45–60 天能到。这是中期目标，代价是 60 天模拟里 guide 和 farmhand 去不了。
- src/game/data/experiences.ts bungle-flight minLevel 5：Lv5 要 90 声望。balance-report 里各策略期末声望中位数 58–82，属于后期目标，是否太远请评估。

## life

- src/game/data/activities.ts eat 营业时段 hours [6, 22]：常见饭馆、外卖大致早餐到晚上十点；夜里另有便利店能量棒和野外找吃的兜底
- src/game/data/activities.ts eat-roadhouse $28、50 分钟、饱食 +55、娱乐 +2、早 5 点到晚 10 点：比镇上 $18 贵约五成，体现偏远加价；早开是照顾长途司机
- src/game/data/activities.ts sleep-shelter 精力 +60、健康 +3、清洁 +10、免费、没有心情；src/game/data/sleep.ts BED.shelter 0.78：要比露营（精力 +70、床 0.8、有星空的好心情）差，避免城里的免费床比野外露营还好
- src/game/data/moodlets.ts vented「倾诉了一下」+2，持续 12 小时，只缓解压力：是 talked-it-out（+4，持续 24 小时）的一半
- src/game/data/mind.ts TALK.mateVibe 30：和 NPC 的朋友门槛 MIND.friendScore 取同一个数
- src/game/data/pets.ts PET.playFloor 0.5：好感 0 时陪玩拿一半效果，好感 100 拿满
- src/game/data/pets.ts PET.unfedPlay 0.6：当天没喂，陪玩效果再打六折，并且不给 pet-cuddle
- src/game/data/pets.ts PET.companyBond 60：沿用旧文档里「好感 ≥60 给常驻小心情」提议的门槛
- src/game/data/pets.ts PET.companyRelief 0.15：和一位朋友的 MIND.friendRelief 一样大
- src/game/data/moodlets.ts pet-cuddle 的 relieves 从孤单+压力改成只缓解压力：不是数值调整，但会影响孤单出现的频率，请一起看
- C6（mood.md §9 第 4 问）：「找人聊聊」冷却加熟人条件之后，三种心事的出现频率需要 A/B；模拟器机器人仍然不会用找人聊聊

## 四、审查留下、需要再定的设计取舍（不是数值，交主控 / 用户）

- 第四章硬性要求「开过店」，不做生意的玩家会卡住（U1）。
- 违约催收只扣高息储蓄、不扣现金（U4）。
- 只付得起这周、补不上欠租的，也算用掉一次宽限（U5）。
- 普通续读硕士路线：已有硕士的人申请会当场「毕业」白拿学生签证（U2 之前就有；直接拦会让已有硕士、签证过期的留学生无路可走，暂不拦）。
- 灾害只算住处里的东西和车，自有房屋建筑损失没做（U10）。
