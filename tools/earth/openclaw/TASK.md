# OpenClaw 采集任务：西澳、南澳 POI

> 这份文件是给 OpenClaw 代理的任务说明（可直接作为 skill / 任务提示词使用）。
> 产物是**纯数据 JSON**，不改游戏代码；合并由 `npm run earth:pois` 完成，Codex 负责审查合并后的 PR。

## 目标

为 `src/game/data/wa-base.ts`、`sa-base.ts` 里的每个游戏地点采集 4–15 个值得“实地打卡”的兴趣点（POI）。一个区域一个文件，一批不超过 120 个。

## 允许的数据源（只用开放许可的数据）

| 来源 | 用途 | 许可 | 备注 |
| --- | --- | --- | --- |
| OpenStreetMap（Overpass API） | 坐标、类别 | ODbL | 必须保留署名；`source: "osm"`，id 用 `osm-<type>-<id>` |
| Wikidata（SPARQL） | 中英文名、地标 | CC0 | `source: "wikidata"`，id 用 `wd-<qid 小写>` |

不要抓取：Google Maps、TripAdvisor、点评类网站、任何需要登录或条款禁止抓取的站点；不要采集个人信息、私人住宅、原住民禁入的圣地。

## 步骤

1. 读取 `src/game/data/<区域>-base.ts`，拿到每个地点的 `id / lat / lon / radiusKm`。
2. 对每个地点，在其 `radiusKm` 范围内查询 OSM：`tourism=attraction|viewpoint|museum`、`natural=beach`、`leisure=park`、`historic=*`、`amenity=marketplace|pub`。
3. 只保留有名字、且公众可进入的条目；按知名度（有 wikidata/wikipedia 标签优先）挑 4–15 个，凑不满就少给，不拿查不到依据的充数。
4. 坐标写人真正能站到的地方：观景台、入口、停车场、游客中心。打卡只认 400 米以内，大公园和湖用中心点的话，人在停车场打不上（2026-12-25 南澳批次核出 10 处，已经上线的西澳又核出 20 处）。只看“附近有没有路、有没有停车场”会漏：海滩、峡谷、湿地要看主停车场、厕所、观景台是不是都在 350 米内，坐标常常落在没人去的那一段。停车场的位置对照官网的描述，OSM 上步道口不一定就是停车场。Wikidata 和官方地名册给的常常是范围中心，有的只精确到分（经纬度都落在整分上，导入会报错）。地方大的，简介里写一句打卡点在哪儿。
5. 名字写成 `中文名 English Name`；没有通行中文名的按英语译音表音译，英文名不能省（玩家要拿它对路牌）。英文拼写和曾用名对一遍官方地名册（西澳是 Landgate 的 GEONOMA）：南希海滩就是红崖海滩 1980 年改名前的名字，当成两个地方收进来过。
6. 写不出依据的内容不写进简介（≤40 字）；查不到这个名字的地方不收，只有一条新加的 OSM 记录、没有别的来源的也不收。博物馆、影院这类有门的，到官网查有没有长期闭馆，闭馆的不收。
7. 按 `poi.schema.json` 输出到 `tools/earth/openclaw/inbox/<区域>-<日期>.json`（如 `sa-2026-12-25.json`），同名 `.meta.txt` 写来源、许可、查询日期和每条的依据链接。
8. 运行 `npm run earth:pois -- --dry-run`，校验通过后再运行不带 `--dry-run` 的版本，并提交 PR。

### 改已经上线的点

- 挪位置、改名字：id 不变，玩家打过的记录跟着 id 走。写进新批次，把旧批次里那条删掉，一个点只写在一个批次里。种子点不在批次里，直接改 `wa.pois.json`；实地路线（`src/game/data/trails.ts`）用到同一处的，坐标一起改。
- 去掉：旧批次和 `<区域>.pois.json` 里一起删。打过的人打卡数会少 1 个（记录寄存在存档里，以后加回来还认），所以尽量在同一处换一个真能到的。
- 改完到 `tests/earth/pois.test.ts` 的 `VISITOR_SPOTS` 里补上停车场、入口这些真实站位。

## 第二项任务：核实节日与体验里的真实信息

`src/game/data/festivals.ts` 和 `src/game/data/experiences.ts` 里写到的节日、地标和活动是 Claude Code 凭常识写的占位内容，需要核实。

1. 对每个节日：查它是否真实存在、在哪个地点、大致在一年中的什么时候（南半球季节）、通常持续几天。
2. 对每个体验：查对应的地标或活动是否真实存在、是否在所写的地点。
3. 只用开放许可或官方公开来源（Wikidata、Wikipedia、地方政府和旅游局官网），每条记下来源链接。
4. 输出到 `tools/earth/openclaw/inbox/facts-<日期>.json`，格式：

   ```json
   { "kind": "festival", "id": "pearl-festival", "exists": true, "loc": "broome", "season": "winter", "approxDay": 18, "days": 9, "sources": ["https://..."], "note": "实际持续约 9 天" }
   ```

   `kind` 为 `festival` 或 `experience`；查不到就写 `"exists": null` 并说明。
5. 不要直接改 `festivals.ts`、`experiences.ts`：Codex 会对照分析，Claude Code 按结论修改。

## 验收

- `npm run earth:pois` 无报错（文件名和 region 一致、id 和许可跟来源对得上、坐标落在所属地点半径内、四周 400 米整圈归本镇、id 不重复）。
- `npm test` 通过。
- PR 描述里写明数据源、查询时间、条目数。

## 第三项任务：真实地点（餐馆、健身房、公园……）

游戏的「附近」页让玩家本人走到真实的店里就能在游戏里吃饭、训练、打卡上班。需要采集这些地点的坐标。

> 已有确定性采集脚本：`npm run earth:fetch-venues -- --locs=<地点id,...> --km=<半径>`，它按下面的规则查 Overpass 并写出 inbox 批次。珀斯、弗里曼特尔已于 2026-11-13 采集。新增地点时优先跑脚本，不要手抄坐标。

类型定义在 `src/game/data/venues.ts` 的 `VENUE_TYPES`（每种都写了对应的 OSM 标签）。

1. **只用 OpenStreetMap（Overpass API）**。不要用 Google Maps / Google Places、点评网站或任何商业地图的数据：许可不允许缓存和再分发。
2. 先做珀斯（`perth`）和弗里曼特尔（`fremantle`），在地点中心 5 公里内查询：
   - `amenity=restaurant` → `restaurant`；`amenity=fast_food` → `fast-food`；`amenity=cafe` → `cafe`；`amenity=pub` 或 `amenity=bar` → `pub`
   - `leisure=fitness_centre` → `gym`；`leisure=sports_centre` → `sports-centre`；`leisure=swimming_pool` 且 `access` 不是 `private` → `pool`
   - `leisure=park` → `park`（只要有名字的）；`amenity=library` → `library`；`shop=supermarket` → `supermarket`
   - `amenity=clinic` / `amenity=doctors` / `amenity=hospital` → `clinic`
3. 只保留有 `name` 的条目。`way` / `relation` 用中心点坐标（Overpass 的 `out center`）。
4. 每种类型每个地点最多 40 条，按有 `wikidata`、`website`、`opening_hours` 标签的优先。
5. `id` 写成 `osm-<node|way|relation>-<数字>`，`source` 写 `osm`，`name` 照 OSM 原文（不要翻译、不要加中文）。
6. `tier`（档次 1–4）可选：只有 OSM 上有明确依据时才写（如快餐连锁写 1），没有依据就不写，用类型默认值。
7. 输出到 `tools/earth/openclaw/inbox/venues-<日期>.json`：

   ```json
   { "region": "wa", "venues": [ { "id": "osm-node-123", "loc": "perth", "name": "…", "lat": -31.95, "lon": 115.86, "type": "cafe", "source": "osm" } ] }
   ```

8. 运行 `npm run earth:venues -- --dry-run`，通过后再运行不带 `--dry-run` 的版本。PR 描述里写明查询语句、查询时间、每种类型的条数。

不要采集：私人住宅、家庭日托、宗教场所和学校；诊所只要机构名，不要医生个人的名字。
