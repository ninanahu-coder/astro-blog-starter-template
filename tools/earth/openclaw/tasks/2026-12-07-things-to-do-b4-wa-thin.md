# 任务：采集「b4-wa-thin」批地点的真实本地体验和年度节日（地球人生游戏数据）

- 任务 ID：earth-ttd-20261207-b4-wa-thin
- 执行角色：batch
- 背景：「地球人生」是以西澳 / 南澳真实地点为舞台的生活模拟游戏。下面这些地点在游戏里几乎没有可玩的本地活动。要采集**真实存在、现在仍在运营**的本地体验和每年固定举办的节日 / 活动，游戏会据此加玩法。只要事实，不要写游戏设定。
- 目标项目：/Users/ppa/earth-game（你不需要读写它）
- 输入：下面的地点清单（游戏 id、中文名、英文名）
  - rottnest 罗特尼斯岛 Rottnest Island (WA)，已有：环岛骑行
  - pinnacles 尖峰石阵 The Pinnacles / Cervantes (WA)，已有：观星
  - esperance 埃斯佩兰斯 Esperance (WA)，已有：幸运湾四驱一日游
  - wave-rock 波浪岩 Wave Rock / Hyden (WA)，已有：日出
  - monkey-mia 猴子米亚 Monkey Mia / Shark Bay (WA)，已有：海豚喂食
  - karijini 卡瑞吉尼 Karijini (WA)，已有：峡谷探险
  - kununurra 库努纳拉 Kununurra (WA)，已有：邦格尔邦格尔观光飞行
- 前置依赖：无
- 允许写入：无（结果只放在最终回复里）
- 允许命令：无；只用网页搜索 / 读网页
- 禁止修改：任何文件、配置
- 资源边界：网络调用合计不超过 40 次；每个地点最多 6 次。查不到就写 null，不要编。

## 每个地点要什么

1. **体验 experiences：2–4 个**。玩家花钱或花时间去做的具体活动（游船、导览、潜水、骑行、品酒、观景步道、博物馆、野生动物、温泉等）。每个写：
   - `name_en`：官方英文名；`name_zh`：只有通行中文译名时才写，否则 null（不要自己音译）
   - `what`：一句中文，玩家实际做什么
   - `operator`：运营方或场所名
   - `price_aud`：成人常规价（数字），免费写 0，查不到写 null；`price_note`：价格口径（如「2026 官网」「起价」）
   - `minutes`：大约时长（分钟），查不到 null
   - `hours`：开放时段，如 "09:00-17:00"、"日落"；`season`：只在某些月份有就写月份（如 "6-10月"），全年写 "全年"
   - `outdoor_sea`：true 如果要出海 / 下水（风暴天做不了）
   - `source_url`：**官方或运营方页面**，或州旅游局（westernaustralia.com / southaustralia.com）、地方政府页面
2. **节日 / 年度活动 festivals：0–2 个**。每年固定在这个地点办、游客能参加的。每个写 `name_en`、`name_zh`（同上规则）、`what`（一句中文）、`months`（如 "3月"）、`typical_start`（如「3 月第一个周末」）、`days`、`last_held`（最近一届日期，查不到 null）、`source_url`。
3. **当地特色 local：1–3 条短事实**（中文一句一条），游戏里可用作 NPC 闲聊或地点介绍，例如当地特产、标志性动物、历史。每条带 `source_url`。

## 规则

- 只写你在来源页面上看到的；价格、日期、时长看不到就 null。不要用常识补。
- 已停业、已停办（最近一届早于 2024 年）的不要列；不确定就在 `note` 写明。
- 不要列需要登录、仅限会员或原住民禁入的地方。
- 来源不要用 TripAdvisor、点评网站、个人博客；优先官方。

## 输出（最终回复里，放在两行 ```json 和 ``` 之间，合法 JSON，不要尾逗号）

```json
{"batch":"b4-wa-thin","checked_on":"2026-12-07","locations":[{"id":"<游戏 id>","experiences":[{"name_en":"","name_zh":null,"what":"","operator":"","price_aud":null,"price_note":"","minutes":null,"hours":"","season":"全年","outdoor_sea":false,"source_url":"","note":""}],"festivals":[{"name_en":"","name_zh":null,"what":"","months":"","typical_start":"","days":null,"last_held":null,"source_url":""}],"local":[{"fact":"","source_url":""}]}]}
```

- 验收标准：每个地点至少 2 个体验，每条都有 source_url；查不到的字段是 null 而不是猜的值。
- 失败处理：网络调用用完或某地点查不到时，交回已完成的地点，状态写 partial，列出没完成的地点。
- 返回要求：遵循 HANDOFF.md 的简短结果格式，JSON 放在最后。
