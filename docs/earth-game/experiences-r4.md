# 常设体验第四轮核查与新体验（v182，2026-12-14）

## 怎么做的

- OpenClaw（market-intel）两条线：
  - 核查：62 个常设体验逐条查现实里的运营商、票价、时长、时段、季节和介绍里的说法。任务书 `openclaw-tasks/exp-facts-r4.md`，原始结果 `exp-facts-r4.jsonl`（62 行）。
  - 新候选：35 个地点各找 1 个游戏里还没有的真实体验。任务书 `openclaw-tasks/exp-new-r4.md`，原始结果 `exp-new-r4.jsonl`（35 行）。
- 回复按批次续接：同一会话里点名下一批的 id，每批落盘，不靠 NEXT 自动往下（第一次两个续跑脚本同时往一个会话发，丢过一批，已重交）。
- Claude 用 curl 或命令行无头浏览器打开来源页，搜原文核对。只改原文对上的；对不上的不改。

## 改了的（来源页原文已核）

| 体验 | 改动 | 来源 |
|---|---|---|
| 环岛骑行 | $60→$38（成人单车一天） | rottnestexpress.com.au bike-hire |
| 老监狱夜游 | $45→$30 | fremantleprison.com.au torchlight-tour（1 小时 30 分） |
| 天鹅河游船 | 改名「天鹅河观光游船」，$80→$69，120→165 分钟，白天 9–15 点；配图重画 | captaincookcruises.com.au（2 小时 45 分往返弗里曼特尔） |
| 观鲸船 | $110→$130，只在 5–10 月 | kinggeorgesoundsafari.com.au |
| 幸运湾四驱 | $90→$199，300→240 分钟 | touresperance.com |
| 邦格尔飞行 | $550→$599，240→120 分钟，6–15 点 | kimberleyexperiences.com.au |
| 玻璃底船看礁 | $50→$75，90→60 分钟 | ningaloocoralbay.com（2026/4–2027/3 价） |
| 哈梅林池叠层石 | 介绍改为栈道重建、从采石场看 | australiascoralcoast.com |
| 鱼塘钓鲈鱼 | $30→$12，9–16 点 | chapmanvalleyfishingpark.com.au |
| 水上摩托 | $160→$195（每台），10–16 点 | stagwatersports.com.au |
| 恩吉尔吉溶洞 | $25→$32，60→90 分钟 | capesfoundation.org.au（Allow 1.5 hours） |
| 阿盖尔湖游船 | $150→$170，390 分钟（含 70 公里接送），12–14 点出发 | kimberleyexperiences.com.au |
| 红树林划艇 | $60→$79，120→180 分钟 | dolphinsanctuarykayaktours.com.au |
| 包船钓鱼 | $150→$400，480 分钟，4–8 点出发 | seawolffishingcharterssa.com |
| 大白鲨笼潜 | $550→$630 | prodive.com.au |
| 与海狮同游 | $150→$265，300 分钟，9 月–次年 6 月 | prodive.com.au（September to June） |
| 布林曼铜矿 | $35→$40 | heritageblinmanmine.com.au |
| 卡瑞吉尼峡谷 | $150→$335，4–10 月 | westozactive（All of our tours run from April to October） |
| 与鲸鲨同游 | 只在 3–8 月 | exploreparks.dbca.wa.gov.au 宁格鲁页（between March and August） |
| 峡谷天空步道 | 介绍去掉「透明」 | DBCA 卡尔巴里页 |
| 欧泊矿洞 | 介绍去掉「紫外灯」「矿工头盔」（官网没写） | umoonaopalmine.com.au |

## 没改的

- 按车收的国家公园门票（波浪岩 $10、格洛斯特树、比德卢普瀑布、深溪、环山观景台等）：游戏按人收，口径不同，暂不动。
- 曼杜拉海豚船 $39、袋鼠岛海豹湾 $12.40：来源页没搜到原文。
- 杰拉尔顿海豹划艇：OpenClaw 没找到这个产品（exists=no），没删，待下一轮。
- 超级矿坑参观：公开的是汉南斯北矿区每月第三个周日的免费团，和游戏的写法差得多，待单独处理。
- 其余 low/medium 且只有搜索摘要的条目。

## 新开的 11 个（来源页原文已核）

罗特尼斯岛潜水船 $195（perthscuba.com）、曼杜拉出海拉龙虾笼 $379（mandurahcruises.com.au）、班伯里野生动物园 $20（bunbury.wa.gov.au）、猛禽飞行表演 $26（capesfoundation.org.au）、勒谢什群岛游船 $155（esperancecruises.com.au）、迪克哈托格岛一日游 $324（islandlifeadventures.com.au）、宁格鲁玻璃底船 $111（glassbottomboat.com.au）、威利溪珍珠养殖场 $169（kimberleyboatcruises.com.au）、克莱兰野生动物园 $36（clelandwildlifepark.sa.gov.au，$35.80）、维克多港快艇看海狮 $85（thebigduck.com.au）、恩格尔布雷希特溶洞 $22（southaustralia.com）。

没采用的候选：珀斯钟楼（价格只在搜索摘要）、海事博物馆和杰拉尔顿博物馆（页面要 JS，没取到原文）、卡尔巴里观鲸 $68、黑德兰海龟（页面没搜到原文）、袋鼠岛凯利山溶洞（价格页没搜到）、格莱内尔格圣诞游行（一年一次）、库努纳拉候选和已有阿盖尔湖游船重复、L32–L35 OpenClaw 对错了地点。

## 季节限定（新功能）

`ExperienceDef.months`：现实里几月到几月才有，可跨年。游戏日按 `monthOfDay` 换算成现实月份；不在季节时卡片写「季节限定，每年 X–Y 月才有」，按钮变灰。测试在 `tests/earth/calendar.test.ts`。
