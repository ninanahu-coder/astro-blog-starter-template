# 任务：地球人生节日事实第二轮采集（只读联网核查）

- 任务 ID：earth-festival-facts-r2-20261213
- 执行角色：batch
- 背景：游戏《地球人生》里有 17 个澳洲真实节日（西澳、南澳）。上一轮已按官方来源改过日期和介绍，下表 28 条还没有人亲自打开官方页面核实，或需要下一届（2026 年底至 2027 年）的日期。你只负责联网查证并报告，不改任何文件。
- 目标项目：/Users/ppa/earth-game-ltips（只读，不需要打开）
- 输入：本任务书
- 前置依赖：无
- 允许写入：无（只读；结果全部写在回复里）
- 允许命令：无
- 禁止修改：任何文件、配置、记忆
- 输出：回复正文里的 JSONL，一行一条，字段见下
- 资源边界：默认 600 秒；不得派工给其他 agent

## 要查的 28 条

A. 上轮没核实的四件事
1. A1 卡尔巴里国家公园（Kalbarri National Park）的门票：DBCA 官方页上一辆车一天多少钱（AUD）？
2. A2 埃克斯茅斯鲸鲨节（Ningaloo Whale Shark Festival）：最后一届是哪一年？有没有改成 Ningaloo Sky Festival？如果有，Sky Festival 最近一届的日期。
3. A3 班伯里西南日本文化节（South West Japanese Festival，Bunbury）的放灯活动（lantern / toro nagashi）：灯笼多少钱、哪天几点放？
4. A4 袋鼠岛赛马嘉年华（Kangaroo Island Racing Carnival）袋鼠岛杯那天的普通门票多少钱？

B. 体验票价（找官方售票页的最低成人普通票价）
5. B1 卡尔古利杯（Kalgoorlie Boulder Cup）当天普通入场票
6. B2 玛格丽特河 Pair'd 美酒美食节里的长午宴（long lunch / long table）一张票
7. B3 阿德莱德边缘艺术节（Adelaide Fringe）一场普通演出的常见票价区间
8. B4 林肯港金枪鱼节（Tunarama Festival）入场费
9. B5 曼哲拉（Mandurah）运河圣诞灯饰游船（Mandurah Cruises Christmas Lights cruise）成人票
10. B6 汉多夫圣诞市集（Hahndorf Christkindlmarkt）是否免费入场
11. B7 弗里曼特尔街头艺术节（Fremantle Street Arts Festival）是否免费

C. 下一届日期（2026 年底或 2027 年那一届；查不到就写最近一届并在 note 里说明）
12. C1 Albany 观鲸季（King George Sound whale season 月份）
13. C2 Coober Pedy Opal Festival
14. C3 Broome Shinju Matsuri（珍珠节）
15. C4 South West Japanese Festival（Bunbury）
16. C5 Kalbarri 野花季（月份）
17. C6 Kalgoorlie Boulder Racing Round（卡尔古利杯赛马周）
18. C7 Geraldton Sunshine Festival
19. C8 Margaret River Pair'd
20. C9 Mandurah 圣诞灯饰（Christmas lights / Lights Trail）
21. C10 Hahndorf Christkindlmarkt
22. C11 Port Lincoln Tunarama
23. C12 Perth Australia Day Skyshow（还办不办、几点开始）
24. C13 Kangaroo Island Racing Carnival
25. C14 Adelaide Fringe
26. C15 Fremantle Street Arts Festival
27. C16 Margaret River Pro（WSL）
28. C17 Ord Valley Muster

## 输出格式（必须照做）

每条一行 JSON：
{"id":"A1","answer":"一句话结论","value":"数字或日期，查不到写 null","source_url":"你实际打开过的官方网址","quote":"页面原文中支持结论的一句（英文原文，≤200 字符）","confidence":"high|medium|low","note":"补充；没打开官方页就写清楚"}

规则：
- 只写你这次真的用 web_fetch 打开过的页面；quote 必须是那页的原文，不能改写。打不开或只在搜索摘要里看到的，confidence 写 low，并在 note 写「仅搜索摘要」。
- 查不到就写 value:null，不要猜。
- 回复会被截断：**每次只交 7 条**，回复正文 ≤6500 字。第一次交 A1–A4、B1–B3；最后一行写 `NEXT B4`。我会在同一会话里让你继续。最后一批交完写 `ROWS_DONE`。

## 验收标准
- 28 条 id 都出现一次。
- 每条 confidence 为 high 的都有 source_url 和原文 quote，主控会用 curl 抽查。
- 没有凭记忆填写的数字。

## 失败处理
打不开的网站跳过并在 note 里说明，不要重复整批。
