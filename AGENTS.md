# AGENTS.md

本仓库是 Astro + Cloudflare Workers 站点。`/earth` 是在线人生模拟游戏「地球人生」，说明见 `docs/earth-game/README.md`。

## 分工

| 角色 | 负责 | 不做 |
| --- | --- | --- |
| **OpenClaw** | 采集数据：POI、地点资料、节日和体验涉及的真实信息。任务书 `tools/earth/openclaw/TASK.md` | 不改代码 |
| **Codex** | 检查和分析：审查 PR、跑数值模拟并写平衡分析、分析 OpenClaw 的数据。任务书 `docs/earth-game/codex-tasks.md` | 不写游戏逻辑和前端；调参只提建议，不直接改数值 |
| **Claude Code** | 逻辑和前端：`src/game/`、`src/pages/earth.astro`、服务端、测试；按 Codex 的分析报告实施调参 | 不手写大批量数据；不自己下平衡分析结论 |

## 常用命令

- `npm test` —— 游戏引擎与数据测试（Node ≥ 22.18，原生跑 TypeScript）
- `npm run check` —— 构建 + `tsc` + `wrangler deploy --dry-run`
- `npm run preview` —— 本地带 Durable Object 运行
- `npm run earth:pois -- --dry-run` —— 校验 POI 数据
- `npm run earth:fetch-venues` —— 从 OpenStreetMap 采集真实地点到 `tools/earth/openclaw/inbox/`
- `npm run earth:venues -- --dry-run` —— 校验真实地点数据（餐馆、健身房……，见 `docs/earth-game/real-places.md`）
- `npm run ios:check` —— iOS 外壳（`ios/`，说明见 `ios/README.md`）不依赖 UIKit 的那一半：在 macOS 上编译并跑检查，只要命令行工具，不要 Xcode；加 `-- --live` 再载入一次线上页面
- `npm run earth:sim` —— 数值平衡模拟（改了工资、房租、衰减、成长等数值后跑一遍，对比 `docs/earth-game/balance-report.md`）
- `npm run earth:sim -- --ab=events --format=csv` —— 关掉某个系统做 A/B、导出；`npm run earth:tuning` —— 列出所有「待平衡」数值；`npm run earth:baseline` —— 和回归基线比，改了数值用 `-- --update` 重写基线并一起提交；`npm run earth:gm` —— 本地沙盒存档的 GM 命令（`npm run dev` 时另有 `/earth/gm` 页，生产构建里没有）。说明见 `docs/earth-game/balance-tools.md`

## 代码约定

- `src/game/core/` 必须保持纯函数：不引用 DOM、`fetch`、`Date.now()`、`Math.random()`（随机数只能来自 `state.seed`）。
- 相对导入写完整的 `.ts` 扩展名（Node 直接执行测试需要）。
- 新玩法内容优先加数据（`src/game/data/`），不要在引擎里写针对某个地点或事件的特例。
- 界面文案用简体中文。
- 给 `PlayerState` 加字段、改存档格式，按 `docs/earth-game/save-sync.md` §5 的规范（字段名规则、`cleanXxx`、不改已有字段形状、`SAVE_VERSION` 和迁移）。

## Review guidelines

审查 PR 时重点看下面这些，按严重程度排序：

1. **不可信输入**：任何来自网络、`localStorage`、URL 参数、WebSocket 的数据，在使用或落盘前必须经过 `sanitizeState()` 或等价校验；插入 HTML 的字符串必须经过 `esc()`。
2. **凭证**：同步码的 `key`、玩家真实 `id` 不得出现在广播消息、日志或 URL 里（WebSocket 握手的 `id` 参数除外，广播时只用其哈希）。仓库里不得出现任何密钥、令牌、内网地址。
3. **Durable Object**：新增或改名 DO 类必须同步 `wrangler.json` 的 migrations 和 `astro.config.mjs` 的 `namedExports`；消息处理要有大小上限和限流。
4. **权威结算**：游戏状态只能由服务端调用 `applyAction()`（或共同事件凑齐人后的 `applyCoop()`、玩家之间交易的 `applyTrade()`）改变；不得新增让客户端直接写存档的接口；发给客户端的存档必须经过 `publicState()`。
5. **规则引擎**：动作函数不得修改入参；数值必须钳制在合法范围；有 `pending` 事件时不允许出行或互动；改动要有对应测试。
6. **数据文件**：`wa.pois.json`、`wa.venues.json` 的条目必须有 `source`，来源只能是 OSM / Wikidata / seed；不接受抓取自商业地图或点评网站的数据。事件和互动文案不得使用现有游戏的专有名称、角色或台词。
7. **素材**：`public/earth/cgi/` 里的图片必须能在 `manifest.json` 中找到对应项；单张不超过 1 MB。
8. 不要因为纯格式问题或个人风格偏好提意见。
