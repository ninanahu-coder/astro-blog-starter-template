# 任务：地球人生宠物、看病、日用品价格核查（只读联网）

- 任务 ID：earth-prices-facts-r6-20261217
- 执行角色：batch
- 背景：游戏《地球人生》设在西澳（WA）和南澳（SA）。下面这些价格都是当初按直觉定的，没有出处。这一轮对照现实（2026 年，优先珀斯，其次阿德莱德）逐条核对。
- 目标项目：/Users/ppa/earth-game-ltips（只读，不需要打开）
- 输入：本任务书
- 允许写入：无（结果写在回复里）
- 允许命令：无
- 禁止修改：任何文件、配置、记忆
- 资源边界：默认 900 秒；不得派工给其他 agent

## 要核的条目（id | 说明 | 游戏现值，澳元）

### 宠物（狗 dog / 猫 cat / 虎皮鹦鹉 budgie）
- dog-adopt | 救助站领养一只成年狗的领养费（RSPCA WA、Shenton Park Dogs' Refuge、Animal Welfare League SA 等） | $350
- dog-buy | 从登记繁育者买一只小狗的常见价 | $1,500
- dog-register | 珀斯市政府狗登记费（绝育犬一年；如 City of Perth / City of Stirling），SA 用 Dogs and Cats Online 年费 | $50
- dog-food | 一只中型狗一天的干粮花费（按超市一袋狗粮价格和每天用量折算） | $4/天
- dog-vet | 一次年度体检 + 疫苗（C5 或同类）的兽医收费 | $120
- dog-board | 珀斯狗寄养一晚 | $45
- cat-adopt | 救助站领养成年猫 | $180
- cat-buy | 登记繁育者买小猫 | $900
- cat-register | 珀斯市政府猫登记费（绝育猫一年） | $20
- cat-food | 一只猫一天的猫粮 | $3/天
- cat-vet | 猫年度体检 + 疫苗（F3） | $100
- cat-board | 珀斯猫寄养一晚 | $30
- budgie-adopt | 领养 / 救助虎皮鹦鹉 | $40
- budgie-buy | 宠物店买一只虎皮鹦鹉 | $60
- budgie-food | 一只鹦鹉一天的鸟食 | $1/天
- budgie-vet | 鸟类兽医一次常规检查 | $70
- budgie-board | 鸟寄养一天 | $15

### 看病（自费价，没有 Medicare 的人）
- gp | 珀斯不 bulk bill 的诊所，GP 标准门诊（Level B）私费 | $85
- pharmacy | 药房买一盒常见非处方感冒药（如 Codral / 扑热息痛）| $15
- rx | 一张处方药（非 PBS 或海外学生按私价）常见价 | $40
- ed | 西澳公立医院急诊，非 Medicare 病人（ineligible / 海外学生）自费一次的收费（WA Health 的 fee schedule） | $650

### 日用品（珀斯超市 / 户外店 / 药房零售价）
- water | 一瓶 600ml 矿泉水 | $3
- snack | 一根能量棒 | $6
- coffee | 一杯外带咖啡（flat white 普通杯） | $5
- vitamins | 一瓶复合维生素（Swisse / Blackmores 常规装） | $18
- firstaid | 一个家用急救包 | $35
- flynet | 防蝇网帽 | $12
- swag | 单人澳式帆布睡袋（swag） | $120
- jerrycan | 20 升备用油桶 | $45
- raincoat | 轻便雨衣 / 雨披 | $25
- umbrella | 折叠伞 | $15
- sunhat | 宽檐帽 | $18
- sunscreen | 一支 SPF50 防晒霜（Cancer Council 等常规装） | $12
- drybag | 防水袋（10–20 升） | $22
- electrolyte | 电解质冲剂一包（Hydralyte 等）| $4
- rod | 入门鱼竿（含渔轮套装） | $40
- ukulele | 入门尤克里里 | $90
- emergency-kit | 家庭应急包（停电、山火季用的那种） | $60
- surfboard | 一块入门软板冲浪板 | $350
- biscuits | 一包巧克力夹心饼干（Tim Tam 原味） | $6
- flowers | 一束超市鲜花 | $15

## 要求
1. 每条去官方或零售商页面找（RSPCA、市政府、WA Health、Coles、Woolworths、Chemist Warehouse、BCF、Bunnings、Kmart、Anaconda 等），给能直接打开的网址。找不到就写「没找到」，不要估。
2. 一个条目可以报 1–3 家。
3. 回复用 JSONL，每条一行：
   {"id":..., "found": true/false, "price": 数字或null, "price_text":"页面原文里的价格那句（英文原句）", "unit":"一次 / 一年 / 一天 / 一件", "provider":"商家或机构", "url":"...", "region":"WA/SA/全国", "note":"一句中文备注"}
4. 回复太长写不完时，最后一行写 {"remaining":[还没写的 id]}，我会接着要。
