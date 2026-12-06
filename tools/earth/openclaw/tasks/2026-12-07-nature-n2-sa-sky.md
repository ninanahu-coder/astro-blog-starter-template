# 任务：核实「n2-sa-sky」批自然现象的真实时间和条件（地球人生游戏数据）

- 任务 ID：earth-nature-20261207-n2-sa-sky
- 执行角色：batch
- 背景：「地球人生」是以西澳 / 南澳真实地点为舞台的生活模拟游戏，要加「自然现象」玩法：某些现象只在特定月份、时段、月相、潮汐、天气下出现，玩家要算好时间赶去看。需要**真实、有出处**的事实，游戏会据此定出现规则。只要事实，不要写游戏设定。
- 目标项目：/Users/ppa/earth-game（你不需要读写它）
- 前置依赖：无
- 允许写入：无（结果只放在最终回复里）
- 允许命令：无；只用网页搜索 / 读网页
- 禁止修改：任何文件、配置
- 资源边界：网络调用合计不超过 40 次；每个现象最多 4 次。查不到就写 null，不要编。

## 要核实的现象（候选，可能有错，以来源为准）

- whales-victor-harbor：南露脊鲸 victor-harbor（Encounter Bay）约 6–9 月
- whales-head-of-bight：大澳大利亚湾鲸鱼观景台南露脊鲸 ceduna 附近 约 6–10 月
- blue-lake：蓝湖 Blue Lake 每年变成钴蓝色 mount-gambier 约 11–3 月
- pink-lake-macdonnell：麦克唐奈湖粉色湖（Penong，近 ceduna）
- dark-sky-flinders：弗林德斯山脉 / 内陆暗夜星空、银河 flinders-ranges、coober-pedy；银河核心最佳月份
- milky-way-core：南半球银河核心（银心）可见月份和最佳月份（全澳通用，bom 或天文台/大学来源）
- aurora-australis：南极光在南澳南岸、袋鼠岛 kangaroo-island、mount-gambier、西澳 albany、esperance 能否看到、多常见、哪些月份更常见
- eta-aquariids：宝瓶座 η 流星雨在澳洲的可见时间和每小时流量（南半球）
- geminids：双子座流星雨在澳洲的可见时间
- cuttlefish：巨型澳洲乌贼聚集（Whyalla / Point Lowly）5–8 月（注意：游戏地点里没有 Whyalla，看最近的是否 port-lincoln，否则写明）
- seal-pups-ki：袋鼠岛海狮湾 Seal Bay 澳洲海狮幼崽（约每 17–18 个月一次繁殖季）kangaroo-island
- penguins-granite-island：维克港格拉尼特岛小企鹅 victor-harbor 现状（是否还能看到）
- tuna-sardine / 其他：林肯港 port-lincoln 附近的季节性海洋现象

另外：在下列游戏地点附近，如果还有**每年固定出现、游客能去看**的自然现象没列在上面，最多补 4 个（同样格式、同样要出处）：adelaide glenelg hahndorf barossa mclaren-vale victor-harbor cape-jervis kangaroo-island port-lincoln coober-pedy flinders-ranges mount-gambier ceduna

## 每个现象要什么

- `id`：用上面给的 id；补充的自己起英文短横线 id
- `name_en`、`name_zh`（有通行中文名才写，否则 null）
- `exists`：true / false（不存在、已消失、太罕见到游客碰不上就 false，并在 note 说明）
- `game_locs`：在哪些游戏地点（只能用上面列的游戏 id）能看
- `months`：出现的月份数组（数字，如 [3,4,5]）；`peak_months`：最佳月份
- `time_of_day`：如 "日落后 1 小时内"、"夜里"、"清晨"、"全天"
- `moon`：和月相有关就写 "full"（满月前后）/ "dark"（无月或新月前后）/ "after_full_7_10"（满月后 7–10 晚）等，无关写 null；`moon_window_days`：满月前后几天能看
- `tide`：要求退潮 / 低潮就写，比如 "大潮低潮低于 X 米"；无关 null
- `weather`：需要晴天 / 无云 / 雨后等
- `frequency`：每年都有 / 偶尔（大约多少年一次或一年几次）
- `what`：一句中文，人到现场能看到什么
- `how_to_watch`：一句中文，在哪里、怎么看（免费 / 要坐船 / 要导览）
- `source_url`：官方或州旅游局、国家公园、气象局（bom.gov.au）、博物馆、大学页面；不要点评网站、个人博客
- `note`

## 规则

- 只写来源页面上看到的；看不到就 null。月份、月相窗口不要用常识补。
- 来源和候选说法不一致时以来源为准，并在 note 写清候选哪里错了。

## 输出（最终回复里，放在两行 ```json 和 ``` 之间，合法 JSON，不要尾逗号）

```json
{"batch":"n2-sa-sky","checked_on":"2026-12-07","phenomena":[{"id":"","name_en":"","name_zh":null,"exists":true,"game_locs":[],"months":[],"peak_months":[],"time_of_day":"","moon":null,"moon_window_days":null,"tide":null,"weather":"","frequency":"","what":"","how_to_watch":"","source_url":"","note":""}]}
```

- 验收标准：每个候选都有结论（exists true/false），true 的都有 source_url 和 months。
- 失败处理：网络调用用完时交回已完成的，状态写 partial，列出没完成的。
- 返回要求：遵循 HANDOFF.md 的简短结果格式，JSON 放在最后。
