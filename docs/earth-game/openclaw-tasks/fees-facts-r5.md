# 任务：地球人生证书、技能课、办证费用核查（只读联网）

- 任务 ID：earth-fees-facts-r5-20261216
- 执行角色：batch
- 背景：游戏《地球人生》设在西澳（WA）和南澳（SA）。玩家可以花钱考职业证书、上技能课、办手机卡和换驾照。下面这些价格和时长大多是当初估的，没有出处。这一轮对照现实（2026 年）逐条核对。
- 目标项目：/Users/ppa/earth-game-ltips（只读，不需要打开）
- 输入：本任务书
- 允许写入：无（结果写在回复里）
- 允许命令：无
- 禁止修改：任何文件、配置、记忆
- 资源边界：默认 900 秒；不得派工给其他 agent

## 要核的条目（id | 游戏名 | 游戏价 | 游戏时长 | 说明）

### 职业证书（一次性课程费，成人一人，澳元）
- rsa | RSA 酒水服务证 | $120 | 4 小时 | WA 或 SA 的 Responsible Service of Alcohol 课程（WA 是 SITHFAB021，SA 走 Consumer and Business Services 认可的课程）
- barista-cert | 咖啡师认证课 | $180 | 4 小时 | SITHFAB025 Prepare and serve espresso coffee
- bronze-medallion | 铜牌救生证 | $260 | 6 小时 | Royal Life Saving / Surf Life Saving 的 Bronze Medallion 商业课
- wilderness-first-aid | 野外急救证 | $300 | 8 小时 | Remote / wilderness first aid（HLTAID013）
- mine-induction | 矿山安全入职证 | $350 | 8 小时 | 西澳矿山通用入职（Standard 11 / MARCSTA 等）
- hr-licence | 重型卡车驾照 | $600 | 8 小时 | WA/SA 从 C 升 HR 的培训+考试总费用（驾校报价）
- white-card | White Card 建筑安全卡 | $35 | 7.5 小时 | CPCWHS1001
- first-aid | 急救证（HLTAID011） | $145 | 8 小时 | Provide First Aid
- tractor-ticket | 农机操作证 | $220 | 6 小时 | 拖拉机 / 农机安全操作短课（如 AHCMOM213 等）

### 技能课（单次课价，澳元）
- driving-school | 驾校课程 | 单节约 $40 | 2 小时 | 珀斯/阿德莱德驾校一节课常见价和时长
- surf-school | 冲浪学校 | 单节约 $35 | 2 小时 | 团体冲浪课
- personal-trainer | 健身私教 | 单节约 $40 | 1.5 小时 | 一对一私教一节
- run-club | 跑团训练 | 约 $15 | 1 小时 | 收费跑团或公园跑团
- bushcraft | 野外生存课 | 约 $45 | 4 小时 | 半日 bushcraft 课
（技能课游戏里价格会随能力上涨，这里只要「入门一节」的现实价。）

### 办证费用
- phone | 办手机卡 | $10 | 预付 SIM 卡起步价（Telstra/Optus/Vodafone 等）
- transit-sa | 买 metroCARD | $5 | Adelaide Metro 普通（regular）metroCARD 卡费
- licence-theory | 换驾照：材料+理论考试 | $60 | WA DoT 和 SA 换海外驾照（非认可国家）的申请费 + 理论考试费
- licence | 换驾照：路考 | $80 | WA PDA 费、SA practical driving test 费
- licence-issue | 驾照发证费 | 游戏里没有 | WA / SA 发一年或五年驾照的费用（只报数，不要求游戏有）

### 上轮遗留（顺带核）
- mandurah-dolphin-cruise | 曼杜拉运河海豚游船 | $45 | 75 分钟 | 现实运营商、成人价、时长
- seal-bay | 袋鼠岛海豹湾 | — | 现实成人导览价
- park-entry-wa | 西澳国家公园门票 | — | DBCA 一日票按车收多少，有没有按人的价（步行、巴士乘客）
- super-pit-tour | 卡尔古利超级矿坑参观 | $40 | 2 小时 | 现在还有没有收费参观团，还是只有免费观景台 / 每月一次的免费团

## 要求
1. 每条都要去运营方或政府的官方页面找，给出能直接打开的网址。找不到就写「没找到」，不要估。
2. 一个条目如果有多家，报 1–3 家常见的，各写价和时长。
3. 先说结论再说来源，不写长解释。
4. 回复用 JSONL，每条一行，字段：
   {"id":..., "found": true/false, "price": 数字或null, "price_text":"页面原文里的价格那句（英文原句）", "minutes": 数字或null, "duration_text":"页面原文那句", "provider":"运营方", "url":"...", "region":"WA/SA", "note":"一句中文备注"}
   同一个 id 多家就多行。
5. 回复太长写不完时，最后一行写 {"remaining":[还没写的 id]}，我会接着要。
