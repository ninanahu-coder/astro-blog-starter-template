# 任务：地球人生 13 项「估价」体验的现实价格核查（只读联网）

- 任务 ID：earth-experiences-facts-r7-20261218
- 执行角色：batch
- 背景：游戏《地球人生》设在西澳（WA）和南澳（SA）。下面 13 项体验当初没采到官网价，是按同类体验估的。这一轮对照 2026 年现实逐条核对。
- 目标项目：/Users/ppa/earth-game-ltips（只读，不需要打开）
- 输入：本任务书
- 允许写入：无（结果写在回复里）
- 允许命令：无
- 禁止修改：任何文件、配置、记忆
- 资源边界：默认 900 秒；不得派工给其他 agent

## 要核的条目（id | 说明 | 游戏现值，澳元，一个成人）

- geraldton-seal-kayak | 杰拉尔顿（Geraldton, WA）向导带队划皮划艇去看海狮 / 海豹岩的团（成人价、时长） | $90，150 分钟
- gloucester-tree | 彭伯顿（Pemberton, WA）Gloucester National Park 的格洛斯特树：爬树本身收不收费；进公园要不要 DBCA 的车辆门票（一天一辆车多少钱） | $17
- beedelup-falls | 彭伯顿 Greater Beedelup National Park 的比德卢普瀑布步道：要不要公园门票 | $0
- coral-bay-snorkel | 珊瑚湾（Coral Bay, WA）Bills Bay 从沙滩下水浮潜：收不收费；租一套浮潜装备一天多少钱 | $0
- glenelg-beachouse | 阿德莱德 Glenelg 的 The Beachouse 游乐屋：水滑道 / 通票的价格 | $30，120 分钟
- hahndorf-walk | 汉多夫（Hahndorf, SA）有向导的历史步行导览（成人价、时长） | $30，90 分钟
- the-cedars | 汉多夫 The Cedars（Hans Heysen 故居）参观门票（成人价、导览时长） | $15，60 分钟
- barossa-tasting | 巴罗萨谷（Barossa Valley, SA）酒庄 cellar door 标准品酒费（如 Seppeltsfield、Penfolds Barossa、Jacob's Creek 等，写清是哪家、可否买酒抵扣） | $20，60 分钟
- barossa-market | 巴罗萨农夫市集（Barossa Farmers Market, Angaston）：入场收不收费、开放时间（星期几、几点到几点） | $15，周六 7:30–11:30 左右
- shiraz-trail | 麦克拉伦谷（McLaren Vale, SA）Shiraz Trail 骑行：步道免费吗；当地租自行车半天多少钱（写清商家） | $30，120 分钟
- darenberg-cube | 麦克拉伦谷 d'Arenberg Cube 品酒 / 参观的标准价（最基础的那档） | $20，90 分钟
- deep-creek-walk | 南澳 Deep Creek Conservation Park（Cape Jervis 附近）：门票（一辆车一天或一人一天，National Parks SA） | $13
- remarkable-rocks | 袋鼠岛 Flinders Chase National Park（Remarkable Rocks、Admirals Arch）：入园门票（成人一天，National Parks SA） | $13

## 要求
1. 每条去官方页面找（运营商官网、DBCA Parks and Wildlife / parks.dpaw.wa.gov.au、National Parks and Wildlife Service SA / parks.sa.gov.au、酒庄官网、市集官网等），给能直接打开的网址。找不到就写「没找到」，不要估。
2. 一个条目可以报 1–3 家。
3. 回复用 JSONL，每条一行：
   {"id":..., "found": true/false, "price": 数字或null, "price_text":"页面原文里的价格那句（英文原句）", "unit":"一人 / 一辆车一天 / 半天 / 一次", "minutes": 时长分钟数或 null, "hours":"开放时间原文或 null", "provider":"商家或机构", "url":"...", "region":"WA/SA", "note":"一句中文备注"}
4. 回复太长写不完时，最后一行写 {"remaining":[还没写的 id]}，我会接着要。
