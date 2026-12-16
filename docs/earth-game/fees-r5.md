# 第五轮：证书、技能课、换驾照费用核查（v183）

日期：2026-12-16

## 做法

- 两路独立采集同一份清单（[任务书](openclaw-tasks/fees-facts-r5.md)）：
  - OpenClaw `market-intel`，原始结果在 [fees-facts-r5.jsonl](openclaw-tasks/fees-facts-r5.jsonl)。
  - Claude 工作流：5 组研究，每组再由另一个代理重新打开网址，确认引文在页面上。
- 只采用「页面上看到原文」的数。两边不一致、或来源不在西澳 / 南澳的，主控再打开来源核对。
- 价格口径：主角是刚来的新移民 / 留学生，用商业价、非会员价，不用 TAFE 州政府补贴价。

## 改了什么

| 条目 | 原来 | 现在 | 来源（页面原文） |
|---|---|---|---|
| RSA 酒水服务证 | $120 / 4h | $99 / 4h | Skills Training College Adelaide：Course Price $99 … Course Duration 4 Hours |
| 咖啡师认证课 | $180 / 4h | $149 / 5h | Skills Training College Adelaide：$149 (5 hours)，含 SITXFSA005 |
| 铜牌救生证 | $260 / 6h | $219 / 8h | shop.royallifesavingwa.com.au：Bronze Medallion $219，14 hours over two days（游戏压成一天） |
| 野外急救证 | $300 / 8h | $199 / 5h | First Aid Pro Perth：$199，网上理论 + 5 小时实操 |
| 重型卡车驾照 | $600 | $1,290 | Highway Truck Training Perth 2026 价表 HR 一天含考核 $1,290；OpenClaw 另报 Win Win Truck Training $1,290 |
| White Card | $35 / 7.5h | $89 / 4h | Skills Training College Perth：From $89* (Perth Weekdays)，4 Hours，Face-To-Face (No Online) |
| 急救证 HLTAID011 | $145 | $180 | St John WA：Provide First Aid - 1 Day $180 |
| 农机操作证 | $220 / 6h | $389 / 8h | South Regional TAFE：Commercial / Internationals $388.60，两天（游戏压成一天） |
| 驾校课程 | $40 / 2h | $85 / 1h | AUS Driving School Perth：自动挡 1 小时 $85 |
| 冲浪学校 | $35 / 2h | $55 / 1.5h | Go Surf Perth：Single lesson (1.5 hours): $55（主控 curl 核过） |
| 健身私教 | $40 / 1.5h | $85 / 1h | Curtin 非会员 $100、Adelaide Aquatic Centre 非会员 $78（1 小时），取中间 |
| 换驾照：材料 + 理论 | $60 | $86 | WA DoT：transfer application $63.50 + CTT $22.40 = $85.90 |
| 换驾照：路考 | $80 | $121 | WA DoT：Practical Driving Assessment $120.50 |
| 曼杜拉运河海豚游船 | $45（估）/ 9–16 时 | $44 / 10–15 时 | Mandurah Cruises：Adults $44，1 hour to 1 hour 15 minutes，10am–3pm 发船（主控 headless 核过） |
| 超级矿坑参观 | $40 / 2h | $70 / 1.5h | Kalgoorlie Tours & Charters：$70 ADULTS；沿运输道走、私人观景台（主控 curl 核过） |

技能课每节涨的能力不变（都是 6）。先试过按课时缩成 4 / 5，结果模拟里有一名建筑工留学生签证过期 260 天，就改了回来（见文末）。

## 没改的

- **矿山入职证**：OpenClaw 给的两家（Civil Trans Training、OHSA）都在昆士兰。搜索摘要里有珀斯的 Pinnacle Safety 两天 $665，但网站拦截，主控没看到原文。
- **野外生存课**：OpenClaw 给的 $170 是新州的课；西澳只找到 2025 年 10 月、已过期的三天课 $855。
- **metroCARD 卡价 $5**：两边都报 $5，但官网主控打不开（curl 返回空页），说明文字不改。
- **跑团 $15**：Cockburn ARC 跑团非会员每次 $15（八周套票折算），和游戏一致。
- **手机卡 $10**：Coles Mobile 等 $10 起；Telstra 现在是 $2 SIM 卡另加最低 $15 充值。游戏不变。
- **西澳国家公园门票**：一日票 $17 按车收（12 人以内），大巴超过 12 人每人 $8，步行、骑车免费。游戏按人收 $17，独自开车时一致，没改。
- **袋鼠岛海豹湾**：现在只开木栈道自助游，成人 $20.70，约 30 分钟。游戏里还没有，留作候选。

## 和「工资约八折」的关系，对平衡的影响

`education-career.md` 第 2 节当初把 White Card、急救证按现实价的约 0.8 倍定价，和工资口径对齐。这一轮跟体验、交通、节日一样改用现实价。工资仍是八折，所以考证、上课回本会慢一些。

`sim.ts --visa --days=365 --runs=10`，十部门留学生，改前（main v182）→ 改后：

| 路线 | 拿到永居 | 482 担保中位日 | 186 永居中位日 |
|---|---|---|---|
| 卡车司机 | 10/10 → 9/10 | 173 → 195 | 319 → 338 |
| 建筑工 | 10/10 → 10/10 | 157 → 171 | 302 → 317 |
| 矿工 | 10/10 → 10/10 | 163 → 165 | 307 → 306 |
| 救生员 | 10/10 → 10/10 | 134 → 132 | 274 → 275 |
| 其余六个 | 不变 | 不变 | 不变 |

没有人签证过期（失权天数仍为 0）。

测试改动：
- `balance-tools.test.ts` 的「雅思不顺续读后仍会毕业」换成矿工路线：卡车司机 40 个种子里已经没有走「续读」的了。
- 卡车司机种子 1 仍在 365 天内拿到永居。
