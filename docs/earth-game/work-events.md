# 上班这条线：下班前的事、身体状态、谈薪（第三十一轮，v198 起）

> 起因：第二十六轮循环审计（[loop-audit-r26.md](loop-audit-r26.md)）留下的四条。
> D8（高）：在一个城市上班、不出城的人，180 天遇到 0 个事件；D16：身体状态几乎不影响上班；
> D21：事件改不了 NPC 关系；D25：职业大约第 60 天到顶。顺带补 D9（银行不认生意收入）。
> 数值全部【待平衡（交 Codex）】，集中在 `data/careers.ts` 末尾和 `data/credit.ts`。

## 1. 下班前的事（D8）

- `GameEvent` 加 `shift` 字段。写了它的事件**只在上完一个班之后抽**，到达城镇、真实地点都不会抽到。
  - `careers` / `levels`：只在这些职业、这些等级（0 起）；不写就是哪份工作都可能遇到。
  - `npc`：收工那一刻这位 NPC 就在你上班的城镇才会碰到（`npc-behavior.ts` 的 `npcWhere`：在店里或下了班都算；在路上、出差、休假、生病不算）。看的是那一刻，不是那天日历上的安排：夜班清晨收工时，昨晚跑长途的戴夫可能还没回来。
  - `first`：刚入职那一级的第一个班必出（升职后班次从 0 重数，不算）；`review`：谈薪，到时候必出。这两种 `weight` 写 0，不进随机池。
  - 还能写 `locs`、`seasons`、`periods`、`hours`、`weather`、`need`、`cooldown`、`max`、`locked`，规则和别的事件一样（时间按下班那一刻）。
- 抽取（`engine.ts` 的 `pickShiftEvent`）：第一个班 → 谈薪 → 解锁了的后续 → 按 `SHIFT_EVENT_CHANCE`（0.25）随机。升职的那一班不再叠别的事。
- 真实地点打卡上班算成一个班次时，出「第一个班」「谈薪」和已经解锁的后续；随机的那份仍由真实地点事件负责，不会一次来两件。
- 「第一个班」有两周冷却：两周内换来换去只出第一次，不能靠跳槽反复拿。
- 解锁了还没出现的上班后续，辞职、跳槽、换城市、请假太久丢了工作时一起作废（`leaveJob`）；今天页写的是「在现在这份工作上完一个班时」。
- 内容在 `data/work-events.ts`，共 42 个：必出 2 个、通用 15 个（含一条两幕的短链）、10 个职业各 2 个、和 NPC 一起上班的 5 个。每份工作每个等级都有 10–16 个能随机遇到的（季节、天气、钟点另算）。

### 结果里的新字段

| 字段 | 作用 |
| --- | --- |
| `job.good` | 「表现好」的班次多记或少记一次，范围是 0 到已上班次。多记之后当场看够不够升职 |
| `job.overtime` | 加班分钟数：按平时时薪 × 1.5 发，照样预扣税、进报税、算进学生签证工时，生涯统计里算工作收入。签证工时不够时，这种事件不会出现 |
| `job.wageHours` | 这一班多拿或少拿几个小时的工资（−4 到 4，不为 0）：按现在职位的时薪算，税一起多扣少扣；不另外花时间。工资单少记一个小时、按筐算多挣的一截用它，不写死金额 |
| `job.raise` | 谈薪成功，工资加一档 |
| `rel` | 和某位 NPC 的关系加减（D21）。算一次来往，关系不会马上开始变淡；到了剧情门槛，下次见面时触发 |

### 写法约定

- 违规、危险的选项（写了 `risk` 的）做成了也**没有好处**：不给钱、不加能力和声望、不多记表现好，省下的只是时间。这是全项目的规矩，`tests/earth/law.test.ts` 会查。
- 能在最高职位遇到的事，不写「主管」「工长」「队长」这类称呼：那时玩家自己就是（店长、救生队长、探险领队、班组长、车队长、酒吧经理、农场主管、工长、护理组长、IT 主管）。
- 文案不写死钟点；同一份工作的收工时间能差好几个小时。海滩上有人下水的事不在风暴天出。

### 文案里的现实依据

| 事件 | 写进文案的说法 | 来源 |
| --- | --- | --- |
| `w-overtime` | 加班按 1.5 倍 | Hospitality Industry (General) Award 2020（MA000009）第 28.4 条：周一到周五头两个小时 150%，再往后和周末 200%。各行业的裁定略有不同，游戏统一按 1.5 倍 |
| `w-farm-piece` | 按筐算也不能低于保底时薪，每天的工时和筐数要记下来 | Horticulture Award 2020（MA000028）第 15.2(f)、15.2(j) 条 |
| `w-first-day`、`w-payslip` | 每次发薪都给工资单，写明工时、时薪、扣税 | australianunions.org.au 的 Payslips 资料页（发薪后一个工作日内给） |
| `w-guard-rip` | 别逆着游，举手，仰面浮着；顺着岸边的方向游出急流 | healthdirect.gov.au，Beach safety |
| `w-firstaid` | 按压 30 次一组 | [healthdirect.gov.au，How to perform CPR](https://www.healthdirect.gov.au/how-to-perform-cpr)（30 次按压、2 次人工呼吸） |
| `w-barista-nuts` | 肾上腺素笔、叫救护车 | [healthdirect.gov.au，Anaphylaxis](https://www.healthdirect.gov.au/anaphylaxis) |
| `w-guide-heat` | 扶到阴凉处，浇水扇风，叫救护车 | [healthdirect.gov.au，Heatstroke](https://www.healthdirect.gov.au/heatstroke) |
| `w-care-fall` | 先别拉起来，查过有没有受伤再用设备扶 | [nhs.uk，Falls](https://www.nhs.uk/conditions/falls/) |
| `w-sneeze` | 临时工一般没有带薪病假 | [australianunions.org.au，Casual work](https://www.australianunions.org.au/factsheet/casual/) |
| `w-miner-belt` | 停机，挂牌上锁再检修 | [ccohs.ca，Lockout/Tag out](https://www.ccohs.ca/oshanswers/hsprograms/lockout.html) |
| `w-farm-snake` | 躺着别动、整条腿缠加压绷带、叫救护车；医院隔几个小时抽血，观察到第二天 | healthdirect.gov.au，Snake bites；观察时间按[墨尔本皇家儿童医院的临床指南](https://www.rch.org.au/clinicalguide/guideline_index/snakebite/)（至少 12 小时，儿童，维州） |
| `w-build-dig` | 动土前先查地下管线图 | byda.com.au（Before You Dig Australia） |
| `w-bar-id` | 不能把酒卖给未满 18 岁的人 | [alcoholthinkagain.com.au，Alcohol and the law](https://alcoholthinkagain.com.au/alcohol-and-our-community/alcohol-and-the-law)（西澳） |

没查到原文、所以没写进文案的：清场时挂什么颜色的旗、违规卖酒罚多少钱。

写进了文案、但这次没能打开原文核对的（网站拒绝自动读取）：酒不能卖给已经喝醉的人（`w-bar-lastdrink`）、托辊轴承过热会起火（`w-miner-belt`）。都是行业常识，下次有人核对时补上出处。

## 2. 身体状态影响表现（D16）

上班表现原来只看能力、特质、装备、心情。现在再扣一项「状态」：

```
状态 = −(1 − 健康系数 × 疲劳系数) × 40 − （饱食低于 25 时 6）
```

- 两个系数就是 `formulas.ts` 的 `efficiency()` 里的 `health`、`fatigue`；心情那一项已经在检定分里，不重复算。
- 健康满、精力 40 以上、没饿着：不扣。健康 60 扣 6；精力 20 扣 10；两样都很差时扣到 20 左右，表现好的几率少三成多。
- 工作卡上直接写「表现好的几率约 58%」和拆开的各项，吃饱睡好值多少看得见。

## 3. 到顶以后谈薪（D25）

- 做到最高职位后，每多 `PAY_REVIEW.good`（20）个表现好的班，老板约一次谈话（`w-review`）。
- 谈成：每班工资 +2%，最多 5 次（+10%）。没谈成：再攒 20 个。也可以不谈钱，要半天清闲。选哪一项都算谈过一次，弹窗里写明。
- 跟着这份工作走：辞职、换职业、换城市就没了，职级照旧保留。辞职和跳槽的确认框会写明。
- `careerPay()` 里只对**现在这份工作**生效，所以银行收入、租房申请、报税都会跟着变。
- 老存档：早就到顶、攒了几百个好班次的人，更新后第一个班就会谈一次，之后照常每 20 个一次，不会连着谈 5 次。
- 给 Codex：谈薪是难度 50 的魅力检定。咖啡店、酒吧、养老院升到最高职位本来就要魅力 45–50，谈薪几乎必成；其他职业魅力不高的人大约三分之一到一半。要不要按职业换检定的能力，由平衡分析定。

## 4. 银行认生意收入（D9）

- 店铺有 14 天账以后，按这些天的平均净额（营业额 − 固定开销 − GST − 进货成本）算每周收入，打六折（`BANK.bizShade`）计入还款能力；这时固定开销不再另算一遍。
- 账是亏的：全额算进开销。不满 14 天：和以前一样，只算固定开销。

## 5. 存档

- 顶层加一个字段 `payTalk`：`null` 或 `{ career, loc, raise, good, shifts }`——在哪份工作上谈成过几次、上次谈的时候有几个好班次、上了几个班。只有和现在这份工作对得上才算数（`core/work.ts` 的 `talkOf`）。
- 放顶层、不放进 `job`：线上会在版本之间切换，不认识的**顶层**字段会原样带着（[save-sync.md](save-sync.md) §5 的 `carryUnknown`），嵌在 `job` 里的不会，切一次就把谈成的加薪弄丢了。
- 旧存档没有这个字段，清洗后是 `null`；工作寄存（`held.ts`）期间记录留着，工作回来了照样对得上。
- `Relation.last` 加 `event`（最近一次因为事件来往的日子）。
- 没改格式版本，也没改已有字段的形状。

## 6. 这次没做的

- D19 住处出险仍只在回到家所在城镇时抽；D23 季节性工资和招工；D33 爱好成果接进别的系统。
- 事件正文现在随首屏一起下载，42 条约 50 KB（未压缩）。按需加载是 [performance.md](performance.md) 里登记的 P1，另做。

## 7. 插图

42 张都由远程 ComfyUI（Qwen-Rapid-AIO）出：`npm run earth:cgi:events -- --only=<事件 id>`，场景写在 `tools/earth/comfyui/prompts.mjs` 的 `EVENT_SCENE`，
参数、种子和哈希记在 `tools/earth/comfyui/event-art.log.json`。出完要一张张看过，招牌乱码、手指不对、内容和事件对不上的换种子重出。

## 8. 测试

`tests/earth/r31-work.test.ts`：数据自洽、写法校验、什么时候出、加班和签证工时、表现边界、关系、身体状态（和引擎结算逐次对照）、谈薪、存档、真实地点打卡、银行、界面。
页面上的几处（工资写进弹窗、谈薪说明、辞职确认、真实地点打下班卡）在 `tests/earth/ui.test.ts`。
改坏点 95 处（规则、内容和页面里各改错一处再跑），一处等价改动除外，其余全部被抓到。
