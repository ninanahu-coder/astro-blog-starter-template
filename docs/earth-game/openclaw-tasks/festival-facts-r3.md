# 任务：地球人生节日文案第三轮核查（只读联网）

- 任务 ID：earth-festival-facts-r3-20261213
- 执行角色：batch
- 背景：游戏《地球人生》里 17 个澳洲真实节日的日期和票价已核过（见第二轮）。这一轮核**介绍文字里的每一个具体说法**：下面 18 组说法，逐条判断现实里（2026 年这届或 2027 已公布的节目）是否属实。
- 目标项目：/Users/ppa/earth-game-ltips（只读，不需要打开）
- 输入：本任务书
- 允许写入：无（结果写在回复里）
- 允许命令：无
- 禁止修改：任何文件、配置、记忆
- 资源边界：默认 600 秒；不得派工给其他 agent

## 要核的说法（每组一个 id，组内每个说法都要给结论）

- D1 布鲁姆珍珠节 Shinju Matsuri：①花车游行穿过唐人街，有一条叫 Sammy 的巨龙；②放水灯（Floating Lanterns）在海滩上、傍晚进行——具体在哪个海滩/地点？
- D2 班伯里西南日本文化节：①放灯和祭典日现在是否在同一个周末（周六放灯、周日 Matsuri Day）；②装饰灯笼在哪个花园进行；③灯笼单价（官网、City of Bunbury、Facebook、TryBooking 任一官方渠道）
- D3 玛格丽特河 Pair'd 2026 节目里：①有没有海滩边的海鲜派对；②有没有在溶洞（cave）里吃饭听歌剧/音乐的活动；名字各是什么
- D4 袋鼠岛赛马嘉年华：①有没有 Fashions on the Field（时装比赛）；②有没有长午宴（long lunch）；③杯日普通门票价格
- D5 林肯港金枪鱼节：①扔金枪鱼（Tuna Toss）决赛在海边草地；②街头游行；③海鲜试吃、烹饪示范
- D6 库伯佩迪欧泊节：①周六主街游行；②拔河；③烟火；④周日在地下酒店吃早餐；⑤游客可以自己去筛欧泊（noodling）
- D7 弗里曼特尔街头艺术节：①演出地点包括 Cappuccino Strip（South Terrace）、Esplanade Park、Fishing Boat Harbour；②有踩高跷或巨型木偶从人群上方走过；③有火焰表演
- D8 奥德谷集会：①Kimberley Moon Experience 2027 年成人票价；②是否在奥德河边；③骑牛赛（rodeo/bull ride）是否属于集会节目
- D9 曼哲拉圣诞灯饰：运河边住户挂灯，有没有「评比/比赛」（例如 Christmas Lights Competition）
- D10 杰拉尔顿阳光节：①1959 年起；②有宠物装扮游行；③本地乐队演出
- D11 卡尔巴里野花：①国家公园里野花种数（官方说多少种）；②有蜘蛛兰、班克木、烟灌木；③Bigurda 步道上能见到「egg and bacon」和「one-sided bottlebrush」；④有 21 种只在这里有的植物（endemic）
- D12 奥尔巴尼观鲸：Ellen Cove 的木栈道（boardwalk）能岸上看鲸
- D13 珀斯国庆日：下午朗利公园（Langley Park）有家庭游乐区
- D14 卡尔古利杯：杯日有玫瑰园（Rose Garden）区域放 DJ 音乐；杯日几点开门、几点结束
- D15 玛格丽特河冲浪赛：观众在 Surfers Point 观赛区看主浪点（Main Break）
- D16 阿德莱德边缘艺术节：①一届有上千场演出（官方数字）；②酒吧、咖啡馆也做场地
- D17 汉多夫：设计市集那几天主街店铺延长营业
- D18 曼哲拉圣诞灯饰游船：开船时间（几点到几点之间有班次）

## 输出格式（必须照做）

每组一行 JSON：
{"id":"D1","verdict":[{"claim":"①","result":"true|false|unclear","detail":"一句话"}],"source_url":"实际打开过的官方网址（多个用空格隔开）","quote":"支持结论的原文一句（英文，≤200 字符）","confidence":"high|medium|low","note":"补充；没打开官方页就写清楚"}

规则：
- 只写这次真的用 web_fetch 打开过的页面；quote 必须是那页的原文，不能改写。只在搜索摘要里看到的，写 unclear 或 confidence low，note 写「仅搜索摘要」。
- 找不到证据就写 unclear，不要猜，也不要凭记忆。
- 回复会被截断：**每次只交 6 组**，回复正文 ≤6500 字。第一次交 D1–D6；末行写 `NEXT D7`。我会在同一会话里让你继续。最后一批交完写 `ROWS_DONE`。

## 验收标准
- 18 组 id 都出现一次，每组的每个说法都有结论。
- high 的条目有 source_url 和原文 quote，主控会用 curl 抽查。
