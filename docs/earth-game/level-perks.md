# 声望等级加成（第二十六轮体检 U11，方案 A）

> 2026-12-06 · 分支 `claude/earth-u11-rep`。来源：`loop-audit-r26.md` 的 D14（声望过 40 以后没有规则用途）、U11（用户拍板 A）。

## 1. 问题

声望唯一的规则门槛是升职（最高 40），等级 `level()` 只用于显示。第 45–60 天以后，成就、心愿、周目标、比赛、志愿、开店给的声望全部白给。

## 2. 做法：`levelPerks(state)`

新增 `src/game/core/perks.ts`（纯函数，不改入参），按声望等级 `level(respect).lv` 给三类机制加成。每档数值在 `src/game/data/perks.ts` 的 `PERK_TIERS`，**全部是初始值，待平衡（交 Codex）**。没写的等级沿用下面最近的一档（`tierAt()`）。

| 等级 | 声望起点 | 租房申请成功率 | 熟客折扣 | 解锁体验 |
| --- | --- | --- | --- | --- |
| Lv1 新来的 | 0 | — | — | — |
| Lv2 过客 | 10 | +2% | — | — |
| Lv3 常客 | 25 | +3% | — | — |
| Lv4 熟面孔 | 50 | +5% | 3% | 酒庄晚宴（margaret-dinner） |
| Lv5 本地通 | 90 | +7% | 5% | 邦格尔邦格尔观光飞行（bungle-flight） |
| Lv6 老资格 | 150 | +8% | 6% | — |
| Lv7 传说中的人及以上 | 240 | +10% | 8% | — |

### 2.1 租房申请评分

- `OddsInput` 加可选的 `standing`（不写按 0，旧调用不变）；`applyOdds()` 把它加进成功率，照样钳在 0.05–0.95。
- 引擎的 `oddsInput()` 填 `levelPerks(state).rentOdds`。看房时的档位、递申请的掷点、页面上的「希望很大/有希望…」都走同一个数。
- `oddsFactors()` 在加分因素里列「在本地小有名气（声望等级）」。
- 现实对应（游戏抽象，不是法定加分项）：南澳 Form A1 申请表允许申请人交「适合入住」（suitability）类材料，每类最多 2 份，也可以主动多交 —— https://www.sa.gov.au/topics/housing/renting-and-letting/renting-privately/start-of-tenancy/Choosing-a-tenant 、https://www.cbs.sa.gov.au/campaigns/rental-reforms （查证 2026-12-06）。游戏把「在本地有人认识你、能给你作保」抽象成声望等级的一个小加分。西澳：Consumer Protection 说房东可以让申请人填标准申请表（Form 18），用申请表评估选谁，并且必须平等、公正对待所有申请人 —— https://www.consumerprotection.wa.gov.au/consumer-protection/rent-bidding-applications-and-option-fees （查证 2026-12-06）。该页没有提到个人推荐人；Form 18 表内各栏（PDF 无法提取文字）**未核实**。所以西澳没有「声望/本地人脉」这一法定加分项，按最保守口径实现：加分小（最多 +10%），不改任何法定流程（押金上限、预付上限照旧）。南澳不能问押金历史、搬家原因等，游戏也不看这些。

### 2.2 熟客折扣

- 常去的地方 = `state.visited[loc] ≥ REGULAR_VISITS`（5 次，待平衡）。用的是已有的到访计数，不加存档字段。
- `regularDiscount(state, loc = state.loc)`：等级给了折扣、又是常去的地方才有，否则 0。
- 接入：`shop.ts` 的 `buyPrice()`（商店物品，乘在特质折扣、打折贴之后）和 `cooking.ts` 的 `groceryPrice()`（超市食材）。四舍五入、至少 $1 不变。
- 防刷不变量照旧：二手店回收价是标价的 40%，最高折扣 8%，买价仍远高于回收价（`shop.test.ts` 的不变量测试继续过）。
- 商店卡在有折扣时写一行「你是这里的熟客：东西便宜 N%」。

### 2.3 限等级体验

- `ExperienceDef` 加可选的 `minLevel`。现在只有两项：酒庄晚宴 Lv4、邦格尔邦格尔观光飞行 Lv5（待平衡）。
- `experiencesAt()` 的 `blocked` 先看等级（`expLevelBlocked()`，写「位子先留给熟人：声望到 LvN「称号」才接待」），再看营业时间、风暴、钱。`doExperience()` 走同一个 `blocked`，所以服务端也挡。
- 这是游戏设定，不对应现实规则（现实里这两项付钱就能订）。挑这两项的理由：价格高、在偏远或高端地点，放在中后期当目标不挡新手。没选与鲸鲨同游等出海项目，免得和风暴取消的规则叠在一起。
- 收藏册里还没体验、等级又不够的项目后面标「（LvN 起）」（`expLevelTag()`），免得大老远开到库努纳拉才发现不接待。
- 「做不了的下一步」（`ui/handoff.ts`）认这条原因，补一句「声望还差 N；成长页能看到各级的优待」。
- 片区称号（集齐某片区所有体验）因此要等级够才能拿全：西南海岸要 Lv4，西北与金伯利要 Lv5。

## 3. 界面

- 成长页「资料」分页，等级卡下面一张「声望加成」卡（`ui/growth.ts` 的 `perkCard()`）：这一级有哪些加成；下一个有新加成的等级（`nextPerkStep()`）、还差多少声望、会多出什么。最高档写「更高的等级不再加新的优待」。
- 升级结算卡（`stampsBetween()`）在升到有新加成的一级时加一句「新加成：…」。

## 4. 测试

`tests/earth/r26-rep.test.ts`：档位数据单调、各档生效和边界（正好在升级点/差半点）、等级钳 1–10、不改入参、租房成功率与因素、熟客折扣的两个条件（等级、到访次数）和接入的价钱、限等级体验挡住与放行、加成卡与结算卡文案、handoff 认原因。

## 5. 待平衡（交 Codex）

- `PERK_TIERS` 每档的 `rentOdds`、`regular`。
- `REGULAR_VISITS = 5`。
- 体验门槛 `margaret-dinner` Lv4、`bungle-flight` Lv5。
- 看点：期末声望中位数 58–82（balance-report），大多数策略停在 Lv4；Lv5 以上的加成只有刷声望的玩家拿得到，是否太远由 Codex 判断。
