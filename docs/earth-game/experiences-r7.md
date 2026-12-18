# 体验价格核查第 7 轮（v187，2026-12-18）

v182 把 62 个体验按官网核过以后，还剩 13 项标「估」：当时没采到官网价，是按同类体验定的。这一轮逐项再找。

**做法**：两路各自去找。
- OpenClaw market-intel 按任务书 `openclaw-tasks/experiences-facts-r7.md` 去查。第一次回复在调用工具时被截断，在同一个会话里续问了一次，才拿到 JSONL。
- 多代理工作流：4 组去找，每组再由另一个代理重新打开网页核对。

两路有分歧的、要改价的，Claude 再用 curl 或 headless 浏览器打开页面，原句对上才采用。

## 结果

| id | 旧值 | 新值 | 出处（页面原句） | 谁核过 |
|---|---|---|---|---|
| gloucester-tree | $17 | **$18** | exploreparks.dbca.wa.gov.au/park-entry-fees：“Standard vehicle (12 or fewer occupants) $18.00 per vehicle”，收费公园清单里有 Gloucester National Park；爬树本身不另收 | 两路 + Claude curl |
| beedelup-falls | $0 | **$18** | 同上一页，清单里有 Greater Beedelup National Park；公园页原句：“Standard park entry fees apply for Greater Beedelup National Park.” | 两路 + Claude curl |
| coral-bay-snorkel | $0 | $0（去掉「估」） | exploreparks.dbca.wa.gov.au/site/coral-bay：“No park entry fee Entry to Ningaloo Marine Park is free”。租装备的价格没找到官网 | 工作流 + 核对代理 curl |
| glenelg-beachouse | $30 | **$55**，营业 10–17 点 | thebeachouse.com.au/prices/：不收入场费，按储值卡收费；价目是图片，核对代理读图：“POWER HOUR SUPER MAX 120 MINS $55pp”（另有 100 分钟 $49）。图片 2022 年上传，现在页面仍在用 | 工作流（读图）；Claude curl 核到不收入场费那句 |
| hahndorf-walk | $30 | **$53** | 运营商官网只写时长 “1 hour and 30 minutes”，没写价；$53 来自南澳旅游局的产品页 southaustralia.com（最少 2 人） | 工作流 + 核对代理。是二手来源，下一轮有机会再核 |
| the-cedars | $15 | **$25** | heysen.org.au/tours（headless 渲染）：“Full $25 Concession $22 Under 12 Free”，导览加 $10（“Guided Tour (+$10pp)”，1 小时，每天 11 点、2 点）；游戏取自助参观 $25 | 工作流 + Claude headless |
| barossa-tasting | $20 / 60 分 | $20 / **45 分**，10–16 点 | torbreck.com/products/discovery-tasting：“Cost: $20 per person … Waived on a minimum $40 purchase. Available: 10am to 4pm daily … allow 45 minutes” | 工作流 + Claude curl |
| barossa-market | $15 | **$0**，7–11 点 | barossafarmersmarket.com：“Open Every Saturday 7.30-11.30am”，全页没有入场费 | 两路 + Claude curl |
| shiraz-trail | $30 | **$60** | 步道免费（mclarenvaleandfleurieucoast.com.au：“Entry: Free.”）；sa-ebikes.com.au/hire-tours/hire-prices/：“Weekday Afternoon Hire (4Hours) … Standard eBikes. $60 per Afternoon”（页面注明 “correct as at August 2026”） | 两路 + Claude curl。另一家 Deluxe eBike 半天 $70 |
| darenberg-cube | $20 | $20（去掉「估」），营业 10–16 点 | darenberg.com.au/darenberg-cube/：“From $20 per person Daily 10:30am - 4:30pm” | 两路 + Claude curl。时长官网写约 30 分钟，游戏含逛展馆，保留 90 分钟 |
| deep-creek-walk | $13 | **$14** | parks.sa.gov.au/parks/deep-creek-national-park：“Vehicle entry: $14.40 per vehicle” | 工作流 + Claude curl（OpenClaw 只找到二手来源） |
| remarkable-rocks | $13 | **$15** | parks.sa.gov.au 袋鼠岛通票比价页：“Flinders Chase … One day entry fee $14.90 Adult” | 工作流 + Claude curl |
| geraldton-seal-kayak | $90 | 不变，仍标「估」 | 两路都没找到杰拉尔顿有带队划皮划艇看海狮的团（搜到的都在罗金厄姆） | — |

## 没改的、留给下一轮的

- 杰拉尔顿海狮皮划艇：现实里可能没有这个团。可考虑换成能核到价的体验，比如 Abrolhos Adventures 的快艇绕海豹岩（Rezdy 页面 403，没核到）。
- 汉多夫导览 $53 只在南澳旅游局页面上见到，运营商官网没写价。
- 珊瑚湾浮潜装备租金没找到官网价（游戏不收装备费）。
- 国家公园门票游戏里按「一个人去」收：西澳、深溪都是按一辆车收的，弗林德斯蔡斯按人收。玩家坐公交、走路进园其实可以免票（DBCA：“Entry fees do not apply if you walk or cycle into a park”），游戏暂不区分。
