# 同步性与定位机制检查（2026-12-24，main v195）

只读检查：5 个维度各一名检查员，每条问题由另一名复核员读代码尝试反驳。

**v196 已修**：GEO-1（抵达冷却）、GEO-2（全部真实定位查最小误差）、SYNC-1（在线名单按地点和互相关注给，server/presence.ts）、core F1（金枪鱼码头加免费选项，事件校验加组合检查）、S1（去重记录按 25 小时留）。测试 tests/earth/r30-sync-geo.test.ts。

**v199 已修**：GEO-5（南澳接入 60 个打卡点）。同时修了当时没查出来的一条：排行榜的异常线是「一个动作最多新增 3 个打卡点」，而一次定位会把 400 米内的全打上（卡尔古利 6 个），老实打卡也会被挂起 7 天；线改成 6，测试按数据核对（tests/earth/pois.test.ts）。GEO-6（设计文档过时）v196 已改。其余条目未修。

## 存档与多端同步

### S1 [confirmed / medium] 动作去重记录 ops: 由所有设备共用，回复丢失后排队的动作在另一台设备玩 16 个动作后会被再结算一次

- 位置：`src/game/server/world.ts:1001`
- 触发：手机 A 发出 act（op=X），服务器已经结算并记下 X，但回复丢了。12 秒超时后 A 把同一个 X 放进本机排队（earth.astro act → queueUp(a, op, slow)），这时 A 在地铁里一直离线。玩家换到电脑 B 接着玩，B 每个动作（包括被规则拒绝的）都往同一个 ops:<id> 追加一条。B 做满 16 个以后，X 被挤出（slice(-OPS_KEEP)）。A 联网后先 get 拿到最新 rev，再用 X 和最新 rev 补交：查不到 X 记录，rev 又对得上，于是又结算一遍。结果是上班多拿一份工资、用物品多扣一个、出行在 B 的新位置上再走一次。
- 依据：world.ts:67 OPS_KEEP = 16；world.ts:1001-1004 只在最近 16 条里找 op；world.ts:1019 每个带 op 的动作都写进同一个 ops:<id>，不分设备。save-sync.md:109 写的「排队上限 5 个，远小于 16，不会因为记录被挤掉而重复结算」只对单台设备成立。复现（scratchpad/t/ops.test.ts，已跑）：新角色有 2 瓶水，用 op X 喝 1 瓶（剩 1）；再用另外 16 个 op 发 use snack（第一次成功，之后被规则拒绝，但都记进 ops）；最后用 X 和最新 rev 重交，回复 ok:true，没有 dup 标记，水被扣到 0。
- 建议：去重记录按时间留（比如保留 24 小时，和 QUEUE_TTL_MS 一致），不按条数；或者条数上限明显放大，再加上按 op 的过期时间。另外补一条测试：另一个 op 序列写满 16 条后，用原 op 重交仍要得到 dup。
- 复核：world.ts:67 OPS_KEEP=16，1001-1003 只在 ops:<id> 最近 16 条里查 op，1019 每个带 op 的动作（含被拒的）都追加到同一个 ops:<id>，不分设备。A 的排队项沿用原 op（earth.astro 2746 actOnce(it.act, it.op)），补交前 pullCloud 已拿到最新 rev，rev 检查（1005）能通过，于是同一动作再结算一次。save-sync.md:109「排队上限 5 远小于 16」的论证只对单台设备成立。要触发需要回复丢失、A 长时间离线、B 期间做满 16 个动作，概率不高，但会重复发工资、重复扣物品，维持 medium。

### S2 [confirmed / low] 同一浏览器开两个标签页时，离线排队会互相覆盖，排的动作会悄悄丢掉

- 位置：`src/pages/earth.astro:2707`
- 触发：同一部手机开着两个游戏标签页（或安卓上主屏 PWA 和浏览器标签共用 localStorage），都断网。标签 A 排了 2 个动作，earth.queue.v1 = [A1, A2]；标签 B 再排 1 个，B 内存里的 queue 是启动时读的 []，saveQueue 把存储改写成 [B1]。玩家关掉 A，B 联网后只补交 B1，A1、A2 没有任何提示就没了。反过来，A 补交完写入 [] 也会把 B1 抹掉。
- 依据：saveQueue（2707）直接用本标签内存里的 queue 整份覆盖 QUEUE_KEY；loadQueue（2709）只在 begin() 和启动时读一次；全文件 grep 不到 'storage' 事件监听、BroadcastChannel 或 navigator.locks。
- 建议：queueUp 和 flushQueue 前先从存储重新读一遍再合并（按 op 去重），或者监听 storage 事件同步内存里的 queue。
- 复核：saveQueue（2707）用本标签内存里的 queue 整份覆盖 QUEUE_KEY；loadQueue 只在启动和 begin 时读；全文件 grep 不到 storage 事件、BroadcastChannel、navigator.locks。两个标签都离线排队时会互相覆盖。场景少见，low。

### S3 [confirmed / low] 跨过现实午夜后的第一个动作 rev 连跳两次，客户端判成「不是本次动作的结果」，变化、成就提示、护照章和到达提示都不显示

- 位置：`src/game/server/world.ts:981`
- 触发：玩家页面一直开着，跨过珀斯午夜后点第一个动作（比如去一个新地点）。服务器先发每日奖励（claimDaily 把 rev 加 1，生成 live），再在 live 上结算动作（rev 再加 1），返回的是 before.rev+2。客户端判断 state.rev === nextRev(before.rev) 不成立，所以 lastDelta 清空，newAchievements 和成就弹窗、stampsBetween 护照章、factArm 到达提示、音效全部跳过。成就之后还能领，但这次的盖章动画和到达提示就丢了。
- 依据：world.ts:981-982 claim 存在时 live = canon(claim.state)，daily.ts:44 里 rev 已经是 nextRev；world.ts:1009 applyAction(live) 又加一次（actions.ts:443/490/504）。earth.astro:2828 只认 nextRev(before.rev)。
- 建议：回复里带上「动作前的 rev」（比如 baseRev = live.rev），客户端按 nextRev(baseRev) 判断；或者有 claim 时客户端接受 before.rev+2。
- 复核：claimDaily 返回 rev 为 nextRev(prev.rev)（daily.ts:44），world.ts:981-982 live=canon(claim.state)，1009 applyAction(live) 成功后再 nextRev（actions.ts:443/490/504），所以返回的是 before.rev+2。客户端 2828 只认 nextRev(before.rev)，lastDelta、factArm、成就和音效这次都会跳过。只影响一次展示，low。

### S4 [confirmed / low] 手机时钟往回校正超过 1 分钟后，离线排队的动作被悄悄丢掉，不计数也不提示

- 位置：`src/game/ui/queue.ts:88`
- 触发：手机时间比实际快几分钟（手动设过，或者时区或网络时间刚同步）时，断网排了 3 个动作，at 记的是这个偏快的本机时间。之后系统把时钟往回拨了 5 分钟，页面 loadQueue 或 flushQueue 调 parseQueue：at > now + 60s 的条目直接 continue，不算进 expired，所以不会有「已取消」的提示，玩家以为还排着，实际已经没了。
- 依据：queue.ts:88 把 at > now + FUTURE_SLACK_MS 和格式错误放在同一个 continue 分支；只有 now - at > QUEUE_TTL_MS 才 expired++。earth.astro loadQueue 和 flushQueue 只在 expired 不为 0 时提示。
- 建议：未来时间戳改成钳到 now（这是本机自己写的数据，主要防的是时钟漂移），或者至少计入一个计数并提示。
- 复核：queue.ts:88 把 at > now + FUTURE_SLACK_MS 和格式错误放在同一个 continue 分支，没有计入 expired，loadQueue 只在 expired 不为 0 时提示，所以条目被丢掉也没有提示。需要本机时钟往回拨超过 1 分钟才会触发，low。

### S5 [confirmed / low] 链式事件进度（evMem.open、n）不受 held 保护：切到没有该事件的分支后，已解锁的后续故事会被永久清掉

- 位置：`src/game/core/event-rules.ts:179`
- 触发：v193 加了老杰克、米娅、琳达的链式事件。玩家做完第一幕，evMem.open 记下第二幕已解锁。之后正式环境切到 v193 之前的分支（save-sync.md 说正式环境会在分支之间来回切），玩家打开一次页面：cleanEvMem 只留现在数据表里 locked 的事件，第二幕的解锁和 max 计数被清掉并写回。切回 v193 后后续故事不会再出现，要重新触发第一幕才能接上。
- 依据：event-rules.ts:177-179 的 last、n、open 都按当前 EVENTS 过滤；held.ts:14 的 HELD_LISTS 不含 evMem；save-sync.md §4.1.2 列的「没有覆盖的字段」只有车辆、住处、宠物、心愿、职业履历，没有登记 evMem。
- 建议：把 evMem.open 和 n 里不认识的事件 id 寄存进 held（和 lists 同样的上限），或者至少在 save-sync.md §4.1.2 登记这条限制。
- 复核：event-rules.ts:177-179 的 last、n、open 都按当前 EVENTS 过滤（open 只留当前数据表里 locked 的）；held.ts:14 的 HELD_LISTS 没有 evMem；save-sync.md 也 grep 不到 evMem 的限制登记。切到没有这些事件的分支后打开一次页面，解锁记录就会被清掉并写回。分支来回切换的前提是文档自己写的，low。

### S6 [confirmed / low] 扫码换角色时，原角色的离线排队被悄悄清掉

- 位置：`src/pages/earth.astro:6007`
- 触发：角色 A 离线排了动作还没补交，这时扫码打开角色 B 的同步链接并确认替换。fromSyncLink 写入 B 的凭证后 location.reload()；重新载入时 loadQueue → parseQueue 发现 queue.id 不是 B，返回空，saveQueue 用 B 的空队列覆盖。A 的排队动作就没了，确认框里也没提到这一点。
- 依据：earth.astro:6007-6012 只改 CRED_KEY 和 SAVE_KEY，不处理 QUEUE_KEY；loadQueue（2709-2714）里 parseQueue 的 id 不匹配时返回空，之后立刻 saveQueue 覆盖。
- 建议：换角色前队列不为空时，在确认框里说明「有 N 个排队动作会取消」，或者先尝试补交。
- 复核：earth.astro 6007-6012 换角色时只写 CRED_KEY 和 SAVE_KEY 就 reload；重新载入后 loadQueue 里 parseQueue 发现 id 不匹配返回空（queue.ts:73），随即 saveQueue 覆盖，原角色的排队动作就没了，确认框里也没提到这一点。low。

### S7 [plausible / low] flushOnboard 不递增 actGen；每次重试都换新动作编号；遇到 403 时直接丢掉引导动作

- 位置：`src/pages/earth.astro:3335`
- 触发：一是 pullCloud 的 get 先到服务器，随后 flushOnboard 的 onboard 动作也到了，rev 加 1。如果 get 的回复在 flushOnboard 结束（busy 恢复 false）后才到（HTTP/2 下回复乱序），pullCloud 判断 gen === actGen，会采用这份旧存档，显示回退一版，下一个玩家动作就会 409。二是网络异常时引导动作留着，下次用 newOp() 生成的新编号重交，丢失了「服务器已结算、按编号去重」的保护。三是同步码失效时返回 403，没有调用 onBadKey，obPending 被 slice 掉。
- 依据：3328-3343：busy = true，但没有 actGen++（其他 8 处改存档的入口都在 2135/2197/2258/2300/2333/2361/2817/6007 递增）；op: newOp() 写在循环里；没有 status === 403 分支，所以 403 时会执行 obPending.slice(1)。
- 建议：flushOnboard 开头加 actGen++；每个引导动作生成一次 op 并在重试中沿用；403 时调用 onBadKey 并保留 obPending。
- 复核：三点分开看。(1) flushOnboard（3328-3343）确实没有 actGen++。pullCloud 2504 只检查 gen、seq 和 busy，如果 get 的回复在 flushOnboard 结束后才到，会采用旧存档；但这要求先发出的 get 比 onboard 回复晚到，需要回复乱序，后果也只是下一个动作 409 后重新载入，所以判 plausible。(2) 每次重试都用 newOp() 换新编号：读代码属实，但 applyOnboard 没有变化时不加版本号（actions.ts:289），重复提交基本是幂等的，危害很小。(3) 403 没有 onBadKey 分支，会执行 obPending.slice(1)，引导动作被丢掉，这一点属实，影响轻微。

### S8 [confirmed / low] 文档与代码不一致：限流表满时，文档写「对新 IP 回 503」，代码实际是清掉计数最少的一成后照常放行

- 位置：`docs/earth-game/save-sync.md:205`
- 触发：运维或审查方按文档以为 IP 表满了会对新来源回 503。实际上 RateLimiter.evict 会删掉计数最少的 10%（包括正常玩家刚开始的计数），然后放行新 IP，handleSave 里也没有任何 503 分支。行为本身比整表清空安全，但 §3.8 和 §4.1 第 5 条描述的机制和实际不符，以后改代码的人可能按文档写测试或做判断。
- 依据：save-sync.md:205、225 写「清完还满就对新 IP 回 503」；ratelimit.ts:56-62 evict 删掉计数最少的 ceil(maxKeys/10) 条后继续 set；world.ts handleSave（541-597）没有 503。
- 建议：按现在的实现更新 save-sync.md §3.8 和 §4.1 第 5 条。
- 复核：save-sync.md:205 和 §4.1 第 5 条写的是「清完还满就对新 IP 回 503」。ratelimit.ts 的 evict 实际是先清过期的，还满就删掉计数最少的 ceil(maxKeys/10) 条后照常放行；world.ts 里的 503 只出现在在线频道连接数满（289）和存档查询不可用（2010），handleSave 里没有。文档和代码不一致，low。

## 游戏时钟与现实同步

### F1 [plausible / low] 真实地点打卡的工时记进游戏时间的两周，学生签 48 小时上限在现实中约束不住（或者反过来一直卡住）

- 位置：`src/game/core/venues.ts:312`
- 触发：前提：留学生在读签证课程，visaCapped 为真。(a) 绕过：现实里打卡上班 6 次，每次 8 小时，用满这一游戏两周的 48 小时，workMinutesLeft 变成 0，workBlocked（venues.ts:193）拒绝再打上班卡。玩家接着在游戏里连睡几觉，把 state.clock 推进到下一个 fortnightOf，workMinutesLeft 立刻回到 2880，同一个现实日就能再打卡。现实 14 天里能计薪的时长只受 dayMaxMin=8 小时/天限制，最多约 112 小时，远超 48 小时。(b) 反过来：玩家只做现实打卡、不推进游戏时间时，打卡本身每次只把游戏时钟推进实际上班的分钟数，48 小时用满后，现实里过多少天都打不了卡，直到在游戏里把时间推过两周界线。
- 依据：venues.ts:290 的 visaLeft = workMinutesLeft(state) 和 :312 的 logWork(state, minutes, prev.clock) 都按游戏时钟的 fortnightOf(clock)（visa.ts:40，Math.floor(dayOf(clock)/14)）计。可是计薪时长按现实时间算（elapsed = (now - ci.at)/60000），每天上限按 realDayOf(now) 算（:287-288）。同一笔工时，限额用游戏日、计量用现实分钟。loop-audit-r26.md:264 当初登记 D26 时写的是「修复要先设计现实日和游戏两周怎么折算」，v193 只补了 logWork 和 visaBlocked，没有做这个折算。education-career.md:158 还写着「真实打卡上班不计入签证工时」，和现在的代码不一致。另外 :312 的注释说「按开始那一刻所在的两周记」，但 prev.clock 是打下班卡那一刻的游戏时钟，不是现实上班开始的时间。
- 建议：给真实打卡单独记一个按现实日算的两周（例如 Math.floor(realDayOf(now)/14)，存进 realWork）和 48 小时额度，和游戏内上班的两周分开查、分开记；或者先出折算设计交用户拍板。同时更新 education-career.md:158。
- 复核：代码事实成立：venues.ts:193/290 用 workMinutesLeft，它按 fortnightOf(state.clock) 算（visa.ts:86-91）；:312 调 logWork(state, minutes, prev.clock)；计薪分钟和 dayMaxMin 按现实时间和 realDayOf(now) 算（:285-288）。在游戏里睡觉把时钟推过两周界线，workMinutesLeft 就会回到 2880。但这和游戏内上班的口径一样：游戏内也是推进游戏时钟就换一个新的两周，注释也写了要和 visaBlocked 一致。所以这更像折算口径还没设计好（loop-audit-r26 已登记要另行设计），不是 48 小时上限被单独绕开。(b) 说「卡住」，前提是玩家完全不推进游戏时间，正常游玩时到不了这种情况。另外，「按开始那一刻」的注释其实没错：真实打卡期间游戏时钟不走，下班时 applyEffect 才把 minutes 加到游戏时钟上，所以 prev.clock 正是这段游戏内工时开始的时刻。这个子论点不成立。严重性降为 low。

### F2 [confirmed / low] 每日奖励、志愿、打卡计薪等「现实日」一律按珀斯 0 点切分，南澳玩家要到当地 01:30 或 02:30 才换日

- 位置：`src/game/core/daily.ts:16`
- 触发：南澳玩家（areaOf(loc)='sa'）在阿德莱德夏令时 2026-12-25 00:30 打开游戏，这时是 UTC 12-24 14:00、珀斯 12-24 22:00。realDayOf 还是 12-24：每日奖励领不了，志愿卡显示「今天（现实里）已经做满，明天再来」，打卡的 dayMaxMin 也还算前一天的。要等到当地 02:30 才换日；标准时间期间是 01:30。
- 依据：realDayOf = Math.floor((nowMs + DAILY.tzOffsetHours*3_600_000)/86_400_000)，DAILY.tzOffsetHours 固定为 8。volunteer.ts:37/41、venues.ts:190/287、sponsor.ts:69 都直接用它，没有按玩家所在州换算。live.ts 已经有 tzOffsetMin('sa', now)，现成可用。文档（features.md:164、core-design.md:56）只写了「珀斯时间」，没提南澳玩家的换日时刻。
- 建议：如果维持全服统一按珀斯切日，就在南澳玩家看得到的「明天再来」类提示里写明「按珀斯时间 0 点刷新」；如果要按州切分，志愿和打卡这类绑定地点的现实日上限可以改用所在州的 tzOffsetMin。
- 复核：daily.ts:12/16 固定按 UTC+8 切日，volunteer、venues:190/287、sponsor:69 直接用 realDayOf，没有按州换算。南澳玩家要到当地 01:30（夏令时 02:30）才换日。我 grep 了 earth.astro、ui 和 volunteer.ts，玩家看得到的地方都没写「珀斯时间」。全服统一按珀斯切日本身是设计文档写明的选择，问题只在于没有告诉南澳玩家。

### F3 [confirmed / low] 现实活动「N 天后开始」按经过的毫秒向上取整，不是按当地日历天数，开始时刻不在 0 点的活动会多算一天

- 位置：`src/pages/earth.astro:3556`
- 触发：南澳跨年夜活动从 2026-12-31 19:00 开始。在阿德莱德 12-29 18:00 打开今天页，startsInMs = 49 小时，Math.ceil(49/24)=3，显示「3 天后开始」，实际是后天（2 天后）。另一种情况：12-24 10:00 看平安夜（当天 19:00 开始），只差 9 小时，显示「明天前开始」，但活动是今天晚上。
- 依据：const days = Math.ceil(c.startsInMs / 86_400_000); const when = c.active ? '进行中' : days <= 1 ? '明天前开始' : `${days} 天后开始`。这里没有用 localParts(area, now) 把现在和开始时刻折成当地日期再相减。整天活动（T00:00 开始）碰巧算对，晚上 19:00 开始的平安夜、跨年夜会错一天。
- 建议：用 localParts(ev.area, now).date 和 localParts(ev.area, start).date 相减得到当地日历天数，0 天显示「今天 HH:MM 开始」，1 天显示「明天开始」。
- 复核：earth.astro:3555-3556 用 Math.ceil(startsInMs/86_400_000) 算天数，不是按当地日历天数。live-events.ts:74/77/85/88 南澳平安夜、跨年夜从 19:00 开始，例如 12-29 18:00 时差 49 小时，会显示「3 天后开始」，实际是后天。「明天前开始」这个说法对当天晚上的活动字面上不算错，但给的信息不准。只影响显示。

### F4 [confirmed / low] 节日介绍里写的星期和游戏里那天显示的星期对不上

- 位置：`src/game/data/festivals.ts:16`
- 触发：游戏年 112 天正好 16 周，所以节日在游戏里的星期每年固定。阳光节（春 11，1 天）介绍写「十月第一个周日」，游戏顶栏那天显示周四。汉多夫圣诞周末（夏 4 起 2 天）写「周末」，游戏里是周四、周五。袋鼠岛赛马嘉年华（夏 25 起 2 天）介绍写「周四赛马日、周六袋鼠岛杯」，游戏里只覆盖周四、周五，没有周六。卡尔古利杯赛马周（春 11 起 3 天）是周四到周六，对得上，可见作者有意对齐过星期。
- 依据：weekdayOf(clock) = dayOf % 7，游戏第 0 天是周一。用脚本算各节日起始日：sunshine-festival 周四；christkindlmarkt 周四，持续 2 天；ki-racing 周四，持续 2 天。festivals-real-dates.md:20 特意写了卡尔古利杯「周四到周六」。
- 建议：把这三个节日的起始日或天数挪到能覆盖介绍所说星期的位置，并遵守同一天最多两个节日的规则；或者把介绍里的具体星期改成不绑星期的说法。
- 复核：我用脚本按 time.ts 的 weekdayOf 和 SEASON_DAYS=28 算了各节日在游戏里的星期：sunshine-festival 是周四，介绍写「十月第一个周日」；christkindlmarkt 是周四、周五，介绍写周末；ki-racing 是周四、周五，介绍写周六的袋鼠岛杯。还多查出一条：opal-festival 是周四、周五，介绍写「周六主街游行、周日……」。goldfields-cup 是周四到周六，对得上。

### F5 [refuted / low] 建档页入境章日期和导出存档文件名用的是设备本地时区，同一时刻不同设备显示的日期可能不一样

- 位置：`src/pages/earth.astro:5874`
- 触发：设备时区设成 UTC−5 的用户在珀斯时间 12-25 10:00 建档，入境章显示 2026.12.24。导出存档（transfer.ts:46 的 exportName，传入的是设备的 getTimezoneOffset）时，文件名的日期也跟着设备时区走。两处都只影响显示，不影响规则和结算。
- 依据：earth.astro:5874-5875 用 const d = new Date() 加 getFullYear/getMonth/getDate（本地时区），没有用 srvNow()，也没有按区域时区。earth.astro:2594 把 new Date(exportedAt).getTimezoneOffset() 传给 exportName。其他现实时刻的显示都走 fmtRealDateTime，按区域时区（i18n/format.ts:29）。
- 建议：入境章用 srvNow() 加 fmtRealDateTime 或 localParts('wa', …) 的日期；导出文件名按珀斯日期（realDate(realDayOf(exportedAt))）命名，和其他现实日口径一致。
- 复核：导出文件名按设备本地日期是有意的设计：transfer.ts:45 的注释写明「日期按玩家这台设备的当地日期：offsetMin 是 Date#getTimezoneOffset()」，earth.astro:2594 照这个约定传参，不是遗漏。入境章 earth.astro:5874-5875 用设备本地日期，只是建档页的装饰文字，按玩家所在地的「今天」显示也说得通，不涉及规则和结算，算不上缺陷。

### F6 [confirmed / low] 设计文档还写着真实打卡不计签证工时，和 v193 之后的代码不一致

- 位置：`docs/earth-game/education-career.md:158`
- 触发：维护者照着文档改签证或打卡逻辑时，会以为真实打卡不受 48 小时限制，可能删掉 venues.ts:193 和 :290-312 的工时检查，或者重复再加一遍。
- 依据：education-career.md:158 写「真实打卡上班（venues.ts）不计入签证工时……要另外设计」。实际代码在 venues.ts:193 用 workMinutesLeft 拦上班卡，:290 计薪时按签证剩余时长截断，:312 调用 logWork；loop-audit-r26.md:3 也记录了 D26 已在 v193 修完。
- 建议：把 §5.2 这一条改成现状说明：已计入、按游戏两周计，并指向 F1 还没解决的折算问题。
- 复核：education-career.md:158 仍写「真实打卡上班（venues.ts）不计入签证工时」，放在「5.2 没覆盖的【提议·未落地】」下。实际代码 venues.ts:193 拦上班卡，:290 截断计薪时长，:312 调 logWork，已经计入签证工时。文档过期。

## 玩家之间实时同步

### SYNC-1 [confirmed / medium] 在线名单把区域内所有人的名字和当前地点实时发给每个连接，包括没有存档的旁观连接和被屏蔽的人

- 位置：`src/game/server/world.ts:316`
- 触发：不建角色，直接用任意合法格式的 id 连 /api/earth/ws?region=wa（routeEarth 判为旁观连接，同一来源每个区域能开 6 个）。hello 里的 players 带着区域内所有在线玩家的 {哈希, 名字, 头像, 地点}，之后每次 join、move、leave 都整区广播（第 317、341 行）。这样就能对某个具名玩家逐区域记录上线时间和每次换地点。被他屏蔽的人照样收得到这些。页面只显示同地点的人的名字，其他地点只显示人数（earth.astro 第 3053、4343 行），所以发出去的比界面用到的多。
- 依据：roster() 返回 this.sockets 里所有连接的 Presence，没有按地点、是否旁观、是否屏蔽过滤；broadcast() 对区域内所有连接广播 join/move/leave。live-social.md 2.4 写着「任何功能都不能让别人推出你现实中在哪、几点出门」；第 5 条规划里「跨地点看到对方在哪个游戏地点」只对好友开放，但协议现在已经对所有人（包括没有存档的连接）发了这些。屏蔽只靠 mutes 过滤聊天和表情，在线状态不过滤。
- 建议：hello 和 move 只给同地点的连接发完整的 Presence，其他地点只发人数；旁观连接只发人数；屏蔽名单也用来过滤在线状态的广播。
- 复核：world.ts:316 roster() 返回 this.sockets 里所有 Presence，不按地点、旁观或屏蔽过滤。hello（第 317 行）在 guest 判定之后照样发给旁观连接。join、move（verifyMove 第 341 行）、leave（onClose）都走 broadcast()，对全区域所有连接广播，mutes 只在 broadcastAt 和 emote 里用到。routeEarth 对没有存档的 id 只把 known 置为 0，连接照样放行。页面只用别的地点的人数（earth.astro 第 3053 行 counts）和同地点的名单（第 4343 行 here），所以服务端发出去的比界面用到的多。live-social.md 第 11 行和第 42 行（跨地点位置只对好友开放）与现状冲突。严重性维持 medium。

### SYNC-2 [confirmed / low] 不带内容的 coop/trade 提醒可以伪造，放大成同地点所有人的存档请求，吃掉共用出口地址的 90 次/分钟限流

- 位置：`src/game/server/world.ts:405`
- 触发：任何有存档的连接每秒发一次 {t:'coop'} 和 {t:'trade'}（每种每连接 1 秒放行一次，不核对是否真有变化）。同地点每个在线页面收到后，会把 coop list 和 trade list 各合并成最多每 3 秒一次去拉（earth.astro 2117-2119、2190-2193 行），每人约 40 次/分钟，全部打到全服唯一的 @SAVES 实例。同一出口地址后面（宿舍、运营商共享地址）有两三个玩家在这个地点时，后台拉取就把 SAVE_LIMIT=90/分钟用光，他们自己的动作会收到 429「点得太快了」。
- 依据：onMessage case 'coop'/'trade'：只按 hintAt 每连接每种 1 秒限一次，之后 for (const [sock,p] of this.sockets) if (p.loc === me.loc ...) this.send(sock,{t:m.t})。客户端 coopHint/tradeHint 收到就 loadCoop(true)/loadTrade(true)，走 /api/earth/save，计入 saveRate（ipKey 维度，SAVE_LIMIT=90，第 56 行）。服务端不核对提醒是否对应一次真实的挂单或大厅变化。
- 建议：提醒改由 @SAVES 在 coop/trade 成功后通知对应区域实例；或者客户端的 list 请求单独计限流，不占动作名额；或者区域实例对同一地点的提醒做全局节流。
- 复核：world.ts:405-411 的 coop/trade 提醒只按每连接每种 1 秒节流（COOP_HINT_MS），不核对是否真有变化，就转发给同地点所有连接。客户端 coopHint/tradeHint（earth.astro 2117-2119、2190-2193）把两种提醒各合并成约 3 秒一次的 loadCoop(true)/loadTrade(true)，不看当前在哪个标签页，每个页面每分钟约 40 次 /save 请求。这些请求在 handleSave 第 538 行计入 saveRate（按 ipKey，SAVE_LIMIT=90）。攻击者只需有存档、在同一地点。要触发 429，受害者得有两人以上在同一出口地址后面同时在这个地点，影响面窄，降为 low。

### SYNC-3 [confirmed / low] 换地点核对失败后静默丢弃、不重试，频道里的位置一直停在旧地点，聊天发错地方

- 位置：`src/game/server/world.ts:337`
- 触发：玩家行动换了地点，页面发 {t:'move'}。verifyMove 向 @SAVES 查存档位置，用的 knownRate 是每来源 120 次/分钟，和握手共用。查询遇到 429 或实例出错时直接 return，没有回复也没有重试。之后服务端在线状态一直是旧地点，直到断线重连：玩家发的聊天按 me.loc 发给旧地点的人，他收到的也是旧地点的聊天，页面却当作这里的聊天显示；新地点的人在名单里看不到他。
- 依据：verifyMove：if (!res.ok) return; catch {} 全部吞掉，不回 notice，也不记待重试。客户端 adopt() 只在 moved 为真时发一次 move（earth.astro 2486 行），收不到确认，也不会再发；直到 ws 断开、重连握手才按存档位置纠正。
- 建议：核对失败时短暂退避后重试，或回一条 {t:'resync'} 让页面重发；握手和换地点的查询分开限流。
- 复核：verifyMove（world.ts:331-344）遇到 !res.ok（含 knownRate 429）直接 return，异常被 catch {} 吞掉，不回 notice 也不重试。客户端只在 adopt() 里 moved 为真时发一次 move（earth.astro:2486，全文件只有这一处），之后不再发。服务端的 me.loc 会停在旧地点，直到重连。knownRate 和握手共用同一个按来源的名额，只有被限流或 @SAVES 出错时才会触发，所以维持 low。

### SYNC-4 [confirmed / low] 握手不核对存档所在区域：可以连任意区域，出现在那个区域的出生点聊天（v188 第 17 条修复的绕过）

- 位置：`src/game/server/world.ts:305`
- 触发：存档在西澳的玩家用改过的页面连 /api/earth/ws?region=<另一个区域>。routeEarth 把存档里的 loc（西澳某地）写进 loc 参数；区域实例发现它不在本区域的 locs 里，就回退到 region.spawn。结果他作为有名字、能聊天的正式玩家出现在那个区域的出生点，能对那里的人聊天、发表情、发 coop/trade 提醒。
- 依据：fetch 里 me.loc = locs.has(loc) ? loc : region.spawn，没有拒绝「存档位置不在这个区域」的非旁观连接。check-r27.md 第 17 条的目标是「不能在没去过的地方聊天」，只覆盖了同区域内的 loc 参数和 move。
- 建议：非旁观连接的存档 loc 不在本区域时，按旁观处理或直接拒绝；routeEarth 也可以按 areaOf(who.loc) 改写 region。
- 复核：routeEarth（world.ts:1991 起）的 region 由客户端参数决定，只核对它是不是注册过的区域，然后把存档里的 loc 写进 loc 参数。区域实例 fetch（第 305 行）发现 loc 不在本区域的 locs 里，就回退到 region.spawn，没有拒绝或降为旁观。known=1 的连接因此以正式身份出现在别的区域的出生点，能聊天、发表情、发 coop/trade 提醒。move 会经 verifyMove 核对存档位置，但握手这条路没核对。

### SYNC-5 [confirmed / low] 在线频道只凭真实 id 认人，不要 key：拿到 id 就能用对方的名字、头像、哈希在频道里说话

- 位置：`src/game/server/world.ts:287`
- 触发：别人的真实 id 泄露（S-12 提到握手地址可能进 Workers 日志，或者从截图、二维码前半段看到）。攻击者用这个 id 连 /api/earth/ws，routeEarth 查到 known=true，并从存档取出名字和头像，于是以受害者的哈希、名字、头像在线，能聊天、发表情。别人举报、屏蔽的都会是受害者。
- 依据：routeEarth 和 EarthWorld.fetch 只用 ID_RE 校验 id，再按 KNOWN_PATH 查存档是否存在，全程不要 key 也不比对 keyHash。S-12 只评估了「只有 id 读不了档」，没算冒名聊天这个后果。
- 建议：握手前先用 id+key 换一个短期令牌（服务端签发），WS 地址只带哈希和令牌。
- 复核：routeEarth 和 KNOWN_PATH（world.ts:250-266）只用 ID_RE 校验 id，再看存档是否存在，全程不要 key、不比对 keyHash。存档里的名字和头像会被取出来写进握手参数，所以拿到真实 id 就能以对方的哈希、名字、头像连上频道并聊天。security-review.md 的 S-12 已列为已知风险（id 进日志），但只评估了「只有 id 读不了档」，没算冒名在线这个后果，这算 S-12 的延伸后果。前提是 id 先泄露，维持 low。

### SYNC-6 [confirmed / low] 送礼、二手摊、换物挂单和发留言既没有版本号也没有请求编号，回复丢了以后重交会重复挂单，或者误报失败

- 位置：`src/game/server/world.ts:1593`
- 触发：(1) trade gift：挂单成功但回复在路上丢了，tradeOp 的 catch 提示「网络断开了」，玩家再点一次。背包里有 2 件以上时服务端会再挂一张同样的定向单（pending>=inventory 只按件数限），对方能连收两件。sale、swap 同理。(2) notes post 重交时，第一次其实已经贴上，第二次返回 429「今天已经在这里留过言了」，页面当失败处理，字留在框里。
- 依据：handleTrade 的 gift/sale/swap 分支不检查 body.rev，也没有 op/nonce 去重（第 1593、1636 行）。notes post（第 1057 行起）同样没有。act 走 ops:、market 走 mops:，这几条路径没跟上。
- 建议：挂单和发帖带客户端生成的请求编号，服务端按存档记住最近 N 个（照 OPS_KEEP 的做法），重复到达的直接返回当时的结果。
- 复核：handleTrade 的 gift/sale 分支（world.ts:1593-1630）和 swap 分支不读 body.rev，也没有 op/nonce 去重。gift/sale 只靠 pending >= inventory（第 1601-1602 行）限件数，背包有 2 件以上时，重交会再挂一张同样的单。notes post（第 1057 行起）重交时命中「今天已经在这里留过言了」，返回 429 和 ok:false，页面会当作失败。客户端 tradeOp 在网络错误时提示「网络断开了」（earth.astro:2216 一带），玩家会再点一次。只发生在回复丢失之后，维持 low。

### SYNC-7 [confirmed / low] 挂单和大厅在核对同步码之前就被冻结（taking/starting），随便一个格式合法的 id+key 都能让公开的二手摊短时间买不了

- 位置：`src/game/server/world.ts:580`
- 触发：二手摊的 offer id 对同地点的人公开。攻击者用任意合法格式的 id/key（不需要有存档）连续发 trade accept。handleSave 在 handleSaveLocked 核对 keyHash 之前就设 o.taking=true，并把请求排到摊主的存档锁后面。这期间真买家的接单会收到 409「正在处理，稍后再试」，摊主也撤不回。摊主自己有慢请求在排队时，冻结时间更长。starting 也是在鉴权前设的（第 570 行），不过需要知道发起人的真实 id。
- 依据：第 576-583 行：if (o && !o.taking && o.from !== id) { ids.push(o.from); o.taking = true; } 发生在 runLocked 和 handleSaveLocked 鉴权之前，要等 run 结束才 unfreeze。
- 建议：先在锁外快速核对 save:<id> 存在且 keyHash 匹配，或者把冻结挪到 handleSaveLocked 鉴权通过以后（同步检查 taking 后立即设置）。
- 复核：world.ts:576-583 在 runLocked 和 handleSaveLocked 鉴权之前就设了 o.taking=true，冻结要等 run 结束才解除（第 592-596 行），而 run 排在摊主存档锁的后面。这期间真买家接单会命中第 1680 行的 409「正在处理，稍后再试」，摊主撤单命中第 1674 行的 409。攻击者只需要一个格式合法的 id/key 和公开的 offer id。lobby.starting（第 566-571 行）同样设在鉴权之前，但要求 l.host === id，得知道发起人的真实 id。每次冻结时间短，还受 saveRate 90 次/分钟约束，维持 low。

## 现有定位触发机制

### GEO-1 [confirmed / high] 站在两个游戏地点的判定边界上来回挪几十米，就能无限次免费「真实抵达」，刷到达事件、地点小知识、心愿和全服周目标

- 位置：`src/game/core/geo.ts:31`
- 触发：几个地点的判定圆有重叠：珀斯半径 25km 完全盖住弗里曼特尔的 6km 圆（两地中心相距 15.89km），阿德莱德 25km 盖住格雷尔格 10km（相距 9.91km），另外还有 hahndorf、mclaren-vale、rottnest 和珀斯/阿德莱德的重叠。locateInRegion 取半径内最近的中心，所以离弗里曼特尔中心 6km 的那圈、阿德莱德和格雷尔格之间的中垂线，都是住宅区里一条实打实的分界线。玩家在线两侧各站一下（相距约 100m，GPS 漂移本身也够），每发一次 gps，hit.id 就和 state.loc 不同 → arrive()。fixProblem 对 2km 内的移动不查速度（speedFreeKm=2），gps 也没有冷却。每次抵达都会：visited+1（地点小知识/当地人才知道按到访次数逐条解锁，'facts-15' 成就和 story 'places' 也跟着走）、抽一次到达事件、可能遇到野生动物、算一次心愿 travel（wishes.ts:52）、算一次全服周目标 'travel'（world.ts:1014，周目标 week-travel 的 target 才 30）。不花钱、不花游戏时间。
- 依据：我用 npx tsx 本地实测过（没改文件）：backpacker 角色，在珀斯→弗里曼特尔连线上离弗里曼特尔 5.97km 和 6.03km 两个点之间交替发 gps，acc=10，每次间隔 2 分钟。20 次里 19 次成功，抽到 12 个到达事件，visited perth/fremantle 各 10，respect 0→13，cash 600→1080。SA 区在阿德莱德—格雷尔格中点两侧交替，每次间隔 1 秒，10/10 成功，两地小知识各解锁 3 条。代码依据：engine.ts:778-783 只要 hit.id!==state.loc 就 arrive；fix.ts:18 的速度检查有 km>speedFreeKm 这个前提；engine.ts:397 用 gps 抵达照样抽到达事件；arrive() 没有任何冷却。gps-route-design.md 和 real-places.md 都没有把这条列为已知风险。真机不用模拟定位，住在边界附近的普通玩家就会触发。
- 建议：建议几处一起改：① gps 抵达加冷却。例如同一对地点之间切换要隔 N 小时现实时间，或者离开上一个地点后要先离开它的半径 + 一个缓冲（滞回）才算新地点；② locateInRegion 给当前地点加粘性：玩家已经在 A 的半径内，就继续算 A，不按最近中心改判成 B；③ gps 抵达不计周目标和心愿 travel，或者每个现实日只计一次。
- 复核：读代码确认，也在本地复现了（没改项目文件，脚本在 /private/tmp/claude-501/s/643569114629/scratchpad/geo1.ts）。geo.ts:31-38 的 locateInRegion 在所有半径命中的地点里取离中心最近的。珀斯半径 25km，弗里曼特尔 6km，两地中心相距 15.89km，所以离弗里曼特尔中心 5.97km 的点判给 fremantle，6.03km 的点判给 perth。engine.ts:779-781 只要 hit.id!==state.loc 就调用 arrive()，没有冷却，也没有滞回。fix.ts:18 只在 km>speedFreeKm 时才查速度，挪 60 米不会被拦。arrive()（engine.ts:373-404）每次都会 visited+1，gps 也照样抽到达事件（第 397 行），还会遇到野生动物。wishes.ts:52 和 world.ts:1014 都把 a.t==='gps' 且换了地点算作一次 travel。实测：backpacker，每 2 分钟交替发一次 gps，acc=10，20 次里 19 次成功，抽到 13 个到达事件，visited 珀斯、弗里曼特尔各 10 次。限流只在服务端按 IP 计次数，挡不住每几分钟一次的低频刷法。gps-route-design.md 只把 gps「不查精度/速度」列为缺口（这条现在也过时了），没有提边界来回切换。全服周目标也会被单个玩家刷满，影响所有人，维持 high。

### GEO-2 [confirmed / low] 误差<1m 的异常定位只在主要路线里拦，gps 抵达、POI 打卡、真实地点打卡计薪、商户核销都照收 acc=0

- 位置：`src/game/core/fix.ts:13`
- 触发：开发者工具或模拟定位软件常报 accuracy=0。trailStep 在 trails.ts:96 用 TRAIL_RULES.minAccuracyM=1 拒绝；但 fixProblem 只要求 acc>=0（fix.ts:13），venueAction（venues.ts:217）、gpsCheckIn（engine.ts:773）、redeemProblem（sponsor.ts:105）都直接放行 acc=0。拿 OSM 公开坐标加 acc:0，就能远程吃饭、计薪、打卡 POI、刷 gps 抵达。
- 依据：real-places.md:154 已把「定位可以伪造」和 Codex 复现过的 acc:0 列为已知风险，所以这里不按新风险报。但路线已经用一行低成本的检查挡住了 acc:0，另外三处没跟上，防线不一致。actions.ts:153 的 parseAction 也只要求 acc>=0。
- 建议：把 minAccuracyM 挪进 fixProblem（或 FIX_RULES），四处共用。
- 复核：fix.ts:13 只拒绝 acc<0，acc=0 能过。只有 trails.ts:96 额外检查 TRAIL_RULES.minAccuracyM。venueAction（venues.ts:217）、gpsCheckIn（engine.ts:773）、redeemProblem（sponsor.ts:104）都只调用 fixProblem，所以 acc=0 照收。actions.ts:153/165/169 的 parseAction 也是 acc>=0 就放行。伪造定位本身已列为已知风险，这里成立的是几处防线不一致，按 low 计。

### GEO-3 [confirmed / low] 用户选的是 WA/SA 单区，人却在另一个州：gps 只回「不在任何已开放地点附近」，不说是区域不一致

- 位置：`src/game/core/engine.ts:777`
- 触发：存档 region='wa' 的玩家人在阿德莱德（或 region='sa' 的人在珀斯）点「真实定位打卡」。locateInRegion 只搜本区的 locations，返回 null，提示是「你的真实位置不在任何已开放地点附近」。玩家会以为定位坏了或者阿德莱德没开放。trailStep 和 venuesNear 也只看本区（SA 区 pois 为 0，WA 区看不到 SA 的店），附近页是空的，同样没有说明。
- 依据：engine.ts:776-777；trails.ts:76 按 region.locations 过滤；data/wa.ts:19 REGIONS 分成 world/wa/sa 三份。实测 world 有 35 个地点，wa 22 个，sa 13 个。
- 建议：命中失败时再用 REGIONS.world 查一次：命中别的区就提示「你在 XX，当前角色的地图是 YY」。
- 复核：engine.ts:776-777 只在本区 region.locations 里查，没命中就统一回「你的真实位置不在任何已开放地点附近」。grep 了 earth.astro 和 ui/*.ts，没有找到跨区再查一次或提示区域不一致的代码。这是体验问题，属实。

### GEO-4 [confirmed / low] 跨地点边界的真实地点：点店里的动作会先 gps 抵达另一座城市，然后被拒「先用真实定位抵达」，没法恢复

- 位置：`src/pages/earth.astro:5733`
- 触发：sa.venues.json 里的 osm-way-1322008946「Watson and Lew Reserve」(loc=glenelg)，判定半径加误差宽容之后，有一部分落在 locateInRegion 判给 adelaide 的范围里。玩家站在那部分点公园的动作时：venueDo 看到 state.loc!==v.loc，先发 gps，被判抵达阿德莱德；接着 venue 动作在 venues.ts:222 失败，提示「先用真实定位抵达格雷尔格」。人就站在公园里，按提示再定位还是会被判到阿德莱德，一直绕不出去。
- 依据：我写脚本扫了全部 2467 个场所：从中心往外按 0.5 和 1 倍（radiusM+50）、每 15° 一个方向取样，只有这一个场所会跨到 adelaide。WA 有 1 个 POI（wd-q121435824 Mandurah）的 400m 圈有一部分不在任何地点内，影响很小。
- 建议：venueAction 的同城判断改成按场所 loc 放行：人在场所半径内就允许把 state.loc 设为 venue.loc。或者数据侧把边界处的场所 loc 改成按 locateInRegion 的结果对齐，再加一条测试覆盖整个半径。
- 复核：数据核实：Watson and Lew Reserve（osm-way-1322008946，loc=glenelg，park 半径 250m），离格雷尔格中心 4.86km，离阿德莱德中心 5.27km。在半径加 50m 的圆盘里按 10m、10° 取样，1116 个点里有 66 个被 locateInRegion 判给 adelaide（脚本 /private/tmp/claude-501/s/643569114629/scratchpad/geo4.ts）。earth.astro:5733-5737 先发 gps 抵达阿德莱德，然后 venues.ts:222 拒绝，提示「先用真实定位抵达格雷尔格」，这条链路属实。不过「一直绕不出去」说重了：玩家往格雷尔格方向在公园里挪几十米再定位就能恢复，也可以在游戏里正常出行到格雷尔格；游戏位置原本就是 glenelg 的玩家不受影响。只影响一个场所约 6% 的面积，维持 low。

### GEO-5 [confirmed / low] SA 区没有任何 POI，「打卡达人」成就和打卡点卡片对 SA 玩家永远做不成

- 位置：`src/game/data/achievements.ts:14`
- 触发：region='sa' 的角色：REGIONS.sa.pois.length=0，gpsCheckIn 的 POI 循环永远不会命中，checkin-5 永远是 0/5。achievements() 不按区域过滤这条成就，所以它会一直挂着。排行榜 lbStats.places 也按 checkins 算（leaderboard.ts:48），SA 玩家这一项恒为 0。
- 依据：统计结果：wa 128 个 POI，sa 0 个；achievements.ts:89-92 的 goal 只对 all-places 按区域算，checkin-5 的 goal 固定是 5。
- 建议：给 SA 补种子 POI，或者 region 没有 POI 时隐藏/豁免这条成就。
- 复核：本地读数据：sa 区 pois.length=0，wa 区 128 个。state.checkins 只在 engine.ts:786 的 POI 循环里写入。checkin-5 的 goal 固定是 5（achievements.ts:14、goalOf 81-82），也不按区域过滤，SA 玩家永远完成不了。leaderboard.ts:48 的 places 按 checkins 算，SA 玩家恒为 0。

### GEO-6 [confirmed / low] 设计文档还写着「gps 抵达不带精度、不查速度」，和代码对不上

- 位置：`docs/earth-game/gps-route-design.md:55`
- 触发：维护者看 §3 会以为 gps 抵达还能直接瞬移，不会去 GPS_FIX_RULES（1000km/h）里调参。实际上 gpsCheckIn 已经要求 acc（不带就拒绝并提示刷新），并且做 fixProblem 精度和速度检查。
- 依据：gps-route-design.md:55「现有的 gps 抵达动作不带精度、也不查速度」；engine.ts:772-774 已经检查 acc===undefined，并调用 fixProblem(…, GPS_FIX_RULES)。
- 建议：更新文档里的「已知缺口」段落。
- 复核：gps-route-design.md:55 写着 gps 抵达「不带精度、也不查速度」，建议另开任务补上。代码里 engine.ts:772-774 已经要求带 acc，并且用 GPS_FIX_RULES 调 fixProblem，文档过时了。

## 底层引擎逻辑

### F1 [confirmed / medium] 金枪鱼码头事件：风暴天且现金不足 $18 时卡死（所有选项都选不了，其他动作也被挡住）

- 位置：`src/game/data/events-sa.ts:73`
- 触发：第一次到 port-lincoln 时必出签名事件 tuna-port（once）。它只有两个选项：选项 1 要下海（exposed: 'sea'），选项 2 要付 $18。这一天如果是风暴（closesSea，我算过 port-lincoln 一年约 21 天），玩家现金又少于 $18（钱放在储蓄里也一样，resolveEvent 只看现金）：选项 1 被 engine.ts:655 拦下（今天有风暴），选项 2 被 engine.ts:656 拦下（钱不够）。其余动作，包括出行、活动、补觉、远行、卖资产，都因为有待处理事件返回「先处理眼前的事件」。游戏时间推进不了，天气也就不会变，只能等到下一个现实日领每日奖励才可能解开。
- 依据：复现脚本 /private/tmp/claude-501/s/643569114629/scratchpad/tuna.ts：port-lincoln，第 104 天（风暴），cash=10，pending=tuna-port。event 0 →「今天有风暴，下不了海」；event 1 →「需要 $18，钱不够」；activity rest、home nap、travel、trip 全部返回「先处理眼前的事件」。根本原因是 event-rules.ts:307 和 :309 只分别检查「全部要下海」和「全部要花钱」，没有检查组合：每个选项不是要下海就是要花钱。全量 EVENTS 里只有 tuna-port 满足这个组合。
- 建议：二选一。给 tuna-port 加一个不下海也不花钱的选项（例如「看看就走」）。或者在 validateEvents 里加一条组合校验：every(c => c.exposed==='sea' || c.cost!==undefined) 就报错，防止以后再出现同类事件。
- 复核：我跑了复现脚本 /private/tmp/claude-501/s/643569114629/scratchpad/tuna.ts（用 npx tsx 执行，没有修改项目文件），结果成立：port-lincoln 第 104 天 closesSea，cash=10，pending=tuna-port 时，选项 0 被 engine.ts:655 拦下（风暴），选项 1 被 engine.ts:656 拦下（钱不够）；rest、nap、travel、trip 都返回「先处理眼前的事件」。银行取钱（bank.ts:62 等处）和 gpsCheckIn（engine.ts:770）也会先查 pending，所以存款取不出来，事件解不开。能不能触发也确认过：pickArrivalEvent（engine.ts:599-600）在首次到访时必出 once 签名事件，抽池时不按天气过滤 exposed:'sea' 的事件。events-sa.ts:73-77 的 tuna-port 只有两个选项，一个要下海、一个要花 $18。event-rules.ts:307 和 :309 分别检查「全部要下海」和「全部要花钱」，没有覆盖「每个选项不是要下海就是要花钱」这种组合，所以校验放行了它。触发需要风暴天、第一次到访、现金不足 $18 三个条件同时满足，偏少见，但一旦发生就卡死，维持 medium。

### F2 [confirmed / low] 真实定位抵达（gps）不检查宠物出行限制，可以带着没寄养的宠物抵达罗特尼斯岛或跨州

- 位置：`src/game/core/engine.ts:780`
- 触发：applyAction 只对 t:'travel' 调用 petTravelBlocked（actions.ts:299）：宠物不能坐飞机，PET_NO_GO=['rottnest'] 不许带宠物上岛。gpsCheckIn 里直接调用 arrive(state, region, hit.id, 'gps')，没有这项检查。结果是：玩家养着没寄养的宠物，用真实定位在罗特尼斯岛打卡，游戏里宠物也跟着上了岛，状态和规则矛盾。速度上限按坐飞机算，所以跨州时同样能绕开「宠物不能坐飞机」。
- 依据：actions.ts:298-300 的 travel 分支有 petTravelBlocked；case 'gps' 那一行（gpsCheckIn）没有。engine.ts:769-796 的 gpsCheckIn 全文都没有调用 pet 相关检查。pets.ts:92-97 定义了 PET_NO_GO 和 air 限制。
- 建议：在 gpsCheckIn 抵达之前，按 PET_NO_GO 检查 hit.id。是否也要拦跨区域（相当于飞行）的抵达，或改成自动寄养，需要产品决定。
- 复核：engine.ts:769-796 的 gpsCheckIn 抵达前直接调用 arrive(state, region, hit.id, 'gps')，没有调用 petTravelBlocked。宠物检查只在 actions.ts:298-300 的 travel 分支里有。rottnest 是存在的地点（events.ts:13 的 quokka-selfie）。所以玩家养着没寄养的宠物，用真实定位在罗特尼斯岛打卡也能抵达，违反 PET_NO_GO（pets.ts:92-97）。需要更正一处：geo.ts:31 的 locateInRegion 只在当前 region 的地点里找，所以「跨州」这个说法不成立。更准确的说法是：在同一区域内，绕开了按坐飞机距离才会触发的「宠物不能坐飞机」限制。属于状态和规则不一致，不卡档，维持 low。

### F3 [confirmed / low] 晕倒被送去的医院所在地点不记到访（visited 和天气相册都不更新）

- 位置：`src/game/core/engine.ts:152`
- 触发：在 A 地出行途中或做事时晕倒，collapse 直接设置 state.loc = nearestHospital(...)，不经过 arrive()。如果医院所在地点 B 以前没去过，visited[B] 仍然为空：人已经站在 B，地点小知识显示 0 条，相册里也没有 B 的照片；之后离开再回来，才触发「第一次来到」，此时才给声望 +1 和签名事件。依赖 visited 的到访统计在这期间会少算一处。
- 依据：engine.ts:146-161 的 collapse 只修改了 loc、pending、clock、rest 和心情，没有修改 state.visited 和 photos；visited 只在 arrive()（engine.ts:376）里递增。
- 建议：collapse 换地点时，如果 visited[loc] 为空，就补记 visited（至少 visited+1），或明确写入文档说明这是有意设计。
- 复核：engine.ts:146-161 的 collapse 直接设置 state.loc = nearestHospital(...)（engine.ts:152），不经过 arrive()。visited 的递增和天气相册的收录都只在 arrive() 里做（engine.ts:376、380-384），所以医院所在地点如果没去过，visited 和 photos 都不会更新。之后再来，才会按首次到访处理（log、签名事件）。nearestHospital（engine.ts:162-176）会挑最近的 hospital 标签地点，可能不是当前地点，所以条件可达。我在文档里没找到说明这是有意设计的文字。影响只是统计和首访时机，维持 low。

### F4 [confirmed / low] 按揭买房在协议层一律按「自住」口径审批（不计现房租），买完却不会自动搬入

- 位置：`src/game/core/actions.ts:353`
- 触发：一个在租房的玩家贷款买第二套房（不打算搬进去）。applyAction 调用 buyPropertyWithLoan(state, region, a.id) 时没有传 use，默认是 'home'，bankCapacity(s, true) 把现在的房租从已有开销里去掉，还款能力被高估、审批更宽。buyProperty 并不会搬入，玩家可以一直租房，同时持有这笔按「不再交房租」批下来的房贷，之后周结算更容易断供。
- 依据：bank.ts:156 的默认参数是 use='home'，bank.ts:151 在 'home' 时传 dropRent=true；engine.ts:2320-2347 的 buyProperty 不改 state.home。banking.md:151-153 说明了只开放自住口径，以及「先投资获批再搬入」这条反向套利，但没有处理「按自住获批却不搬入」这一边。tests/earth/bank.test.ts:584 钉住了缺省口径。属于部分已文档化的取舍。
- 建议：给玩家的按揭加一个「买后自动搬入」的选项（或强制搬入）。也可以在存档里记下审批用途，周结算时如果发现自住房贷的房没人住，就提醒玩家或按投资口径重新评估。需要用户拍板。
- 复核：actions.ts:353 调用 buyPropertyWithLoan(state, region, a.id) 时没有传 use，bank.ts:156 的默认值是 'home'，bank.ts:151-153 走 bankCapacity(s, true)，审批时不把现在的房租算进开销。买房流程本身不会搬入，搬入是单独的 movein 操作（actions.ts:355），所以「按自住获批，却继续租房」是可达的。banking.md:151-153 只写了反方向的套利（先按投资口径获批再搬入），以及「存档不记录审批用途」这一现状，没有处理本条这个方向，所以只能算部分文档化。这是平衡和设计上的漏洞，不会崩溃也不会卡档，维持 low，需要用户拍板。

## 附：现有定位触发机制清单（检查员原文）

【结论】定位这块的底层大体稳当。距离计算方面，geo.ts:7 是标准的哈弗辛公式（R=6371km，经纬度顺序全仓一致）；trails.ts 的 legProgress 用局部平面近似，按 cos(lat) 修正了经度。服务端一律用服务端时间 now，离线不排队（ui/queue.ts:39 对 gps/venue/trail 都返回 false），存档坐标保留 3 位小数，全仓没有 watchPosition，只在点按钮时 getCurrentPosition 一次（enableHighAccuracy, timeout 10s, maximumAge 0），所以不存在 watchPosition 泄漏和后台耗电问题。权限被拒、超时、不支持、精度差都有对应提示（trail-view.ts:41-58）；客户端精度超过 150m 就先拦下，服务端也会再拒一次。iOS 外壳的 Info.plist 写了 NSLocationWhenInUseUsageDescription。

最严重的是 GEO-1（high）：游戏地点的判定圆有重叠（珀斯盖住弗里曼特尔，阿德莱德盖住格雷尔格等），站在分界线两侧来回挪约 100m，就能无限次免费「真实抵达」。实测 20 次 gps 有 19 次成功：12 个到达事件，现金 +$480，声望 +13；同时刷小知识解锁、心愿和全服周目标。不需要模拟定位。其余 5 条都是 low：acc=0 只在路线里拦（已知风险，但防线不一致）、区域不一致时提示不清、一个跨界公园点不了、SA 没有 POI 导致成就做不成、设计文档过期。

【防作弊现状】精度：超过 150m 拒绝；误差宽容最多算 50m。瞬移：和存档里上次成功的定位比，真实地点和路线 200km/h，gps 抵达 1000km/h；相距 2km 以内不查速度。路线：站间平均速度上限 25km/h，误差 <1m 拒绝。重复打卡：POI 每个只记一次（checkins），路线每站和每段沿途只一次，真实地点按动作冷却，到店事件至少隔 60 分钟，计薪每个现实日最多 480 分钟（按珀斯 UTC+8 零点重置；SA 玩家的日界在当地凌晨约 2:30，影响很小，没单列）。模拟定位慢慢走过去这类伪造挡不住，real-places.md:154 和 gps-route-design.md:53 已列为已知风险，没重复报。

【重复奖励】路线站点里有 4 个直接引用了 POI（seed-elizabeth-quay、seed-freo-markets、seed-freo-prison、seed-kings-park），人到了能拿两份：gps 打卡的声望 +2、娱乐 +15，加上路线站的 fx。附近如果有真实地点，还能再做店里的动作。但这些都是一次性的或有冷却，刷不了，我判断为设计允许，没列成问题。gps 一次可以同时打掉 400m 内的多个 POI（最密的是卡尔古利邮局附近，6 个）。

【测试】只跑了现有测试：node --test tests/earth/gps.test.ts trails.test.ts venues.test.ts，62/62 通过，但它们没覆盖边界来回切换的场景。没有改动任何项目文件；验证脚本都放在 /private/tmp/claude-501/s/643569114629/scratchpad/（flip.ts、flip2.ts 复现 GEO-1，overlap.ts、edge.ts 扫重叠和跨界）。

【目前所有由真实位置触发的机制】
1. 城市级真实抵达（gps 动作）。代码：engine.ts:769 gpsCheckIn；入口是 earth.astro:3858/3984 的 data-gps 按钮 → checkIn()（5805）；venueDo（5733）和 trailDo（5752）在游戏位置不对时也会自动先发一次。触发条件：精度 ≤150m、相对上次定位不超过 1000km/h、坐标落在某地点 radiusKm（6–40km）内取最近、而且和当前 loc 不同。奖励：直接抵达（不花钱不耗时）、visited+1（解锁小知识/当地人提示）、首次到访声望 +1 和首次到访心情、天气相册新照片、节日娱乐 +10、到达事件、野生动物图鉴；还算心愿 travel、全服周目标 travel 和主线「去过 N 地」。
2. POI 实地打卡（同一个 gps 动作）。代码：engine.ts:785-793，数据 wa.pois.json（128 个，全在 WA，SA 为 0）。触发条件：坐标 400m 内、POI 属于这次命中的地点、以前没打过。奖励：每个声望 +2、娱乐 +15；还算「打卡达人」成就、排行榜 places 和主线 checkins 类目标。
3. 真实地点动作（吃饭、训练、自习等）。代码：venues.ts:209 venueAction → simpleOp:229；数据 wa.venues.json 1570 个、sa.venues.json 897 个。触发条件：精度和 200km/h 速度检查通过、离场所不超过 radiusM（50/60/80/120/250）+ min(acc,50)、游戏里也在 venue.loc、动作不在冷却。奖励：按场所类型给需求和技能等效果；40% 概率抽到店事件（两次至少隔 60 分钟）。
4. 实地打卡上班。代码：venues.ts:257 work()。触发条件：同上，再加上职业或零工资格、签证工时、灾害停工检查；上班卡和下班卡要在同一家店，至少待 15 分钟。奖励：按真实时长计薪（单次 ≤480 分钟，每个现实日 ≤480 分钟，算进签证工时）；上满半个班算一个职业班次，可以升职；也可能抽到店事件。
5. 主要路线（trail 动作）。代码：trails.ts:91 trailStep；数据 data/trails.ts（4 条共 16 站）；入口 earth.astro:5752 trailDo。触发条件：按主线章节开放、游戏里在路线所在城市；离下一站 ≤80m+min(acc,50) 算到站；在「上一站→下一站」走廊 150m 内、走了 20–85% 的路，触发沿途事件；站间平均速度 ≤25km/h，误差 ≥1m。奖励：到站 fx 和到站事件、沿途事件；走完整条路线给 $30–60、声望 +2~3、心情「心愿达成」。
6. 商户赞助优惠核销（redeem）。代码：sponsor.ts:97 redeemProblem，服务端 world.ts:1244；入口 earth.astro:5768 redeemDo。触发条件：赞助在生效期、人在店铺判定半径内、通过精度和速度检查；店员输入 6 位 PIN 确认后才向商户计费。奖励：现实中的优惠（同一玩家同一天一个核销码），不改存档。

steps.ts、transport.ts、trips.ts、nature.ts、route-hop.ts、basemap.ts 都不读真实定位，只用游戏地点坐标算距离和画地图。

## 新机制方案（两名设计员 + 评审合并，按推荐顺序）

### 1. 存档变动推送：一台设备落盘，其他设备一两秒内刷新（原设计员 B-1，补 save-sync R7）（sync，工作量 S）

手机上刚做完的事，开着的电脑或另一个标签页一两秒内自动刷新，不用再切前台，也不会撞 409。

- 触发：@SAVES 实例 handleSaveLocked 落盘成功后（world.ts:900 起），照 KICK_PATH 的写法（world.ts:149/269/1222）用 waitUntil 向 areaOf(state.loc) 区域实例发内部 NUDGE_PATH?h&rev&tab；区域实例只给 p.id===h、且标签页号不是发起方的连接推 {t:'saved',rev}；页面收到后 rev 不同就 pullCloud()（earth.astro:2492），500ms 内只拉一次
- 奖励：没有数值奖励。多端同时开时不再显示旧画面，共同事件和交易的结果对方立刻能看到
- 改动：src/game/server/world.ts（落盘后发提醒；区域实例加 NUDGE_PATH 分支，routeEarth 不对外转发）；src/pages/earth.astro（act 请求带每个标签页的随机 tab 号，ws.onmessage 处理 saved）；tests/earth/save-sync.test.ts。PlayerState 不加字段
- 隐私与防作弊：提醒只带 rev，不带存档内容，内容仍凭同步码去 get；h 过 HASH_RE，外部请求打不到这个路径；同一 id 每 2 秒最多提醒一次。没有可刷的收益
- 风险与先修：先修依赖：S3（跨过现实午夜后 rev 连跳两次。推送以 rev 比较为准，不修会多拉一次档，发起端也会继续把结果判成「不是本次动作」）、S1（多设备共用 ops: 去重记录。多端同时在线会更常见，重复结算的窗口会被放大）、S2（同浏览器双标签页的离线排队互相覆盖。推送会鼓励多标签页并用，要先给排队加标签页隔离）。另外要先修 SYNC-1/SYNC-5：提醒走在线频道，频道现在不要 key、旁观连接也能收名单，必须确认只有凭 key 握手的连接才能收到 saved。投递落空时退回现有的回前台拉档，不会出错

### 2. 打卡集章册：城市套章、类别套章、四季章（合并 A-1 打卡集章册和 B-3 四季护照）（geo，工作量 S）

128 个西澳打卡点不再打一个算一个：集齐弗里曼特尔、集齐 5 个遗迹、同一片海滩夏天冬天各来一次，都能盖章，出门有明确的收集目标，老地方也值得再去。

- 触发：服务端 gpsCheckIn（engine.ts:769）命中 POI 后现算。①城市套章：某个 loc 的 POI 全部打完；②类别套章：按 wa.pois.json 实际数量定阈值（heritage 5/15/30，beach 5/10，lookout 全 7 个，museum 5，park 10）；③季节章：已打过的点再次到场时，用服务端 now 和 live.ts localParts 取当地现实月份，南半球四季，这个点这个季节还没有章就盖一枚。现在 engine.ts:784 对已打过的点直接 continue，:792 回「附近暂无新的打卡点」，要改成先判断季节章
- 奖励：套章一次性给声望 +3~5、现金 $20~50；整城集齐给称号（titles.ts），并接成就 metric 'stampSets'。季节章娱乐 +5、声望 +1；一个点集齐四季另加声望 +3，图鉴显示「四季」角标。总量有上限（128 点×4 季），都不能重复领（数值待平衡）
- 改动：新增 src/game/data/stamp-sets.ts（按 loc/category 规则生成，不写死 id）、src/game/core/stamps.ts（纯函数 stampProgress、newSets、realSeasonOf(now)）；engine.ts gpsCheckIn；types.ts 新增 PlayerState.stampSets: string[]、seasonStamps: Record<poiId, number>（4 位掩码）；character.ts 默认值和清洗（只留已知 id，掩码钳到 0..15）；held.ts HELD_LISTS；achievements.ts；earth.astro:3646 打卡点卡片的进度条和套章区；tests/earth/stamps.test.ts、gps.test.ts
- 隐私与防作弊：不新增上传内容；存档只记套章 id 和季节掩码，没有日期和坐标；不上排行榜、不广播。季节按服务端时间算，离线排队仍拒绝
- 风险与先修：先修依赖：GEO-2（gpsCheckIn 收 acc=0 的伪造定位。套章会放大这个收益，必须先接 TRAIL_RULES.minAccuracyM）；GEO-5（SA 区 pois: []，南澳玩家没有这项内容，要先让 OpenClaw 按 real-places.md 采集南澳 POI，否则界面要隐藏，不能显示永远集不满的册子）；F2（clock-sync，现实日按珀斯 0 点切分。季节边界也要按玩家所在州的当地日期算，和 F2 同一个修法）。类别分布很不均（wildlife 只有 1 个），阈值要按实际数量定

### 3. 打卡点类别效果和专属事件（合并 A-4 和 B-4）（geo，工作量 S）

第一次站到弗里曼特尔监狱门口，弹出一段和这栋楼有关的小故事；去海滩真的能放松，去观景台当天摄影任务更好拍。打卡不再只是声望 +2。

- 触发：gpsCheckIn 首次打卡（或方案 2 的季节章）成功后：①按 category 抽一个 weight:0 的事件（仿 pickVenueEvent，engine.ts:619，条件复用 venueMatches，可以写游戏天气 weatherOn、periods、months；重点地点写 poiIds），有就 startEvent；②同时结算类别效果：heritage/museum 解锁史实卡，park/beach 压力下降、心情「海风」，lookout 当天这个游戏地点的摄影任务检定加成。同一类别每个现实日只生效一次
- 奖励：和到店事件同级的小选择题；小额属性和心情效果、史实卡收集，都不直接发钱
- 改动：新增 src/game/data/poi-events.ts（带 poiCats/poiIds，weight 0）、src/game/data/poi-effects.ts；engine.ts 新增 pickPoiEvent 并在 gpsCheckIn 末尾调用；types.ts 的 GameEvent 加 poiCats?、poiIds?，drawable 和普通抽取要排除这两类（照 :560 venueTypes 的写法）；PlayerState 新增 poiCatDay: Record<category, realDay>；character.ts 清洗；earth.astro 打卡结果卡；tests/earth/gps.test.ts、events 测试
- 隐私与防作弊：不新增上传内容；抽签用存档种子，可以复现。每个点首次打卡只有一次，类别效果每天一次，不发钱，伪造的收益很小
- 风险与先修：先修依赖：GEO-2（同上）；core-logic F1（金枪鱼码头事件在风暴天、现金不足 $18 时卡死。新事件也挂在 pending 上，加上天气条件后同类卡死更容易出现，要先修 F1，并给事件加一条测试：任何天气和现金都至少有一个可选选项）；S5（链式事件进度不受 held 保护。如果给重点地点写多步事件链，要先修）；GEO-5（南澳没有 POI）。内容量大，史实必须按维基或官网写，不能编造

### 4. 全服出门周：周目标轮到实地指标（sync，工作量 S）

每隔几周，全服目标换成「大家一起打卡 15 个地点或走完若干段路线」，同一个现实周里各自出门，进度条一起往上涨。

- 触发：weekly.ts goalOfWeek 轮换到新 metric 'checkin'：gps 动作结算后 checkins 长度增加按新增数计；trail 到站成功也计。world.ts:1014 附近现在只认 travel/experience，要加 before/after 比较。可以加一个变体：目标挂在冷门打卡点上，引导大家分散出门（吸收 B-9 地点共同目标的思路，但不新开月度系统）
- 奖励：沿用周目标奖励（现金 40、声望 1）。目标数按小规模试运营每周约 10 名活跃玩家定
- 改动：src/game/core/weekly.ts（WeeklyMetric 加 'checkin'，addWeekly 支持 k>1）；src/game/data/weekly.ts；src/game/server/world.ts:1014 附近；earth.astro 周目标卡；tests/earth/weekly.test.ts。PlayerState 不加字段（个人只记已有的 weekly.n）
- 隐私与防作弊：服务端只累计一个全服总数（week:<序号>），不记谁在哪个点。每个点每人只能打一次，刷不了
- 风险与先修：先修依赖：GEO-1（在两个游戏地点的判定边界上来回挪几十米，能无限次免费「真实抵达」，已经能刷现有周目标。出门周之前必须先修）；GEO-2；S1（回复丢失后排队动作被再结算一次，会让周计数重复加）。不出门、拒绝定位的玩家这一周帮不上忙，所以在轮换里最多占 1/5，并保留「路线、打卡任选其一」

### 5. 节日亲临：现实活动期间人真的在城里（合并 A-3 和 B-5，并实现 live-social §2.3 待做的节日同场加成）（both，工作量 S）

珀斯艺术节期间，游戏里在珀斯能领普通纪念；人真的在珀斯打开定位，能领金色「亲临」纪念；节日里一起做共同事件，团队分多一截。

- 触发：现在 liveBlocked（live.ts:143）只看游戏地点 state.loc。新增：liveStatus(ev, now).active，并且服务端核对 state.fix.at 在 now 前 30 分钟内、locateInRegion(fix) 命中 ev.loc；或者 live 动作带一次坐标，当场判定。公众假期范围是整个州，太宽，亲临档只给有具体城市的活动。同场加成：resolveCoop（coop.ts:84）时，成员都持有这个活动的亲临记录就团队分 +5，由服务端算好再传入，保持纯函数
- 奖励：在 LIVE_REWARD 之上再给娱乐 +10、声望 +2，外加金色徽章，只领一次；节日共同事件团队分 +5（待平衡）。普通纪念保留，金色只多一点
- 改动：src/game/core/live.ts（claimLiveReal、liveRealBlocked，now 和 fix 都从参数传入）；src/game/core/actions.ts:245 live 校验；src/game/core/coop.ts:84；src/game/server/world.ts handleCoop 传入成员的 liveReal；types.ts 新增 PlayerState.liveReal: string[]（上限同 LIVE_MAX，过 LIVE_ID_RE）；character.ts；earth.astro 节日卡「📍 我在现场」按钮（复用 locate()）；tests/earth/live.test.ts、coop.test.ts
- 隐私与防作弊：坐标只在这一次请求里用来判断在哪个城，存档仍只有现有的 3 位小数 fix；别人只看得到金色徽章，看不到时间和位置。live 动作已经不进离线排队（queue.ts:24）。定位要过 fixProblem 加 minAccuracyM
- 风险与先修：先修依赖：GEO-2；F3（clock-sync，「N 天后开始」按毫秒向上取整，会多算一天。亲临按钮的显示时机依赖它）；GEO-3（人在另一个州时只回「不在已开放地点附近」，亲临失败的提示要能说清是区域不一致）；GEO-4（跨地点边界的真实地点会先 gps 抵达另一座城再被拒。活动场馆若在边界附近会复现，要先修）。同场加成要先按屏蔽过滤共同事件大厅（live-social §7 写着还没做）。活动数据只收到 2027-03，要每年更新

### 6. 现实天色与月相：此刻限定章、亲眼所见、现实满月夜（合并 A-6、B-7、A-10、B-6）（both，工作量 M）

真的在日落前后站在凯布尔海滩、在日出时站上观景台，拿一枚只有那个时刻才有的章；今晚珀斯真的是满月，所有人的游戏里都会显示「现实今晚：满月」。

- 触发：①限定章：gps 成功命中 lookout/beach/park 类 POI（包括已经打过的点），用服务端 now 和 POI 的公开坐标（不用玩家坐标）算真实日出、日落 ±40 分钟，夜里在观景台算「夜景」；②亲眼所见：命中 nature def.locs 的游戏地点，并且现实月份、天色、月相都满足 def 的条件，图鉴条目加金边；③现实满月夜：不需要定位，按服务端时间和玩家所在州的当地时间，满月 ±1 天的日落到日出之间，海边地点的月相类现象几率 ×1.5，可以领一次「同一轮月亮」纪念。现在 sky.ts:19、moon.ts:14 都按游戏时钟算，要加一个接受 UTC 毫秒的版本
- 奖励：每个 POI×{日出、日落、夜景} 各一格，首次娱乐 +8、声望 +1，集满 10 格有称号；亲眼所见同一分组满 3 个给声望 +3；满月纪念娱乐 +5，每次满月一次（数值待平衡）
- 改动：src/game/core/sky.ts（新增 sunElevationUtc/realSunTimes 纯函数）；src/game/core/moon.ts（realMoonAge(nowMs)）；新增 src/game/core/skylog.ts；src/game/core/nature.ts（realWindowOk 和可选 realNow 参数，机器人不传，平衡模拟不变）；engine.ts gpsCheckIn；actions.ts；types.ts 新增 PlayerState.skyLog: string[]（'poiId:set'，上限 384，只留已知 POI）、nature.real: string[]、skyNights: number[]（上限 12）；character.ts；earth.astro 天象卡分「游戏里」「现实今晚」两栏，POI 卡显示「今天日落 19:12」（用 srvNow 预览，以服务端结算为准）；tests（拿天文台公布的 2027 年日落和满月时刻逐个核对，误差 ≤3 分钟）
- 隐私与防作弊：时间只用服务端时钟，改手机时间没用；时间窗按 POI 公开坐标算；存档只存章 id 和月相序号。满月夜部分不需要定位，权限被拒照样能玩。每格只领一次
- 风险与先修：先修依赖：F2（clock-sync，现实日按珀斯 0 点切分。这里大量用当地时间，南澳有夏令时，要先把「按州的当地日期」抽成一个共用函数，和 F2 一起修）；GEO-2；F4（节日星期对不上，说明游戏日和现实日的换算已经有错。两栏并列显示时要确认不会再引入同类错）。安全：冬天日出早，偏远观景台天黑不安全，夜景格只给城区观景台，文案要提醒注意安全；不做尖峰石阵、卡瑞吉尼这类荒野的夜间章

### 7. 常客重游：同一个打卡点每个现实日可以回来一次（geo，工作量 S）

家门口的公园、常去的海滩不再打一次就没用了：每天能重游一次，去满 5 天成为这里的「熟客」。

- 触发：已打过的点，人在 400 米内，并且这个点的 lastDay !== 当地现实日 → 算一次重游。只有重游、没有新点时，不再回「附近暂无新的打卡点」（engine.ts:792）。和方案 2 的季节章共用同一段判断
- 奖励：每次娱乐 +5、心情「老地方」；第 3、5、10 天各声望 +1；第 5 天解锁「XX 熟客」小称号，同时只能挂一个。封顶在第 10 天，数值不能比实地吃饭、训练更划算
- 改动：engine.ts gpsCheckIn；types.ts 新增 PlayerState.poiRegular: Record<poiId, {n: number; day: number}>；character.ts 清洗（只留已知 POI，n 钳到 0..999，day 不晚于服务端今天，最多 128 条）；earth.astro 打卡点列表显示「来过 N 天」；tests
- 隐私与防作弊：只存公开地点 id、次数和最后一个现实日，没有时刻和坐标。但这仍然是一份到访记录：只给本人看，不进排行榜、不广播，导出和删号时随存档处理；要在 live-social §2.4 写明「熟客」称号不对外显示地点名，因为家附近的点等于间接暴露住址范围
- 风险与先修：先修依赖：GEO-2；F2（现实日按珀斯 0 点切，南澳玩家当地 01:30 才换日，重游会出现「明明是第二天却不算」）；GEO-1（边界来回挪能刷免费抵达。重游本身按 POI 每天一次，影响不大，但两者叠加会让在边界附近住的人每天白拿抵达事件加重游，修 GEO-1 后再上）

### 8. 同路人足迹：打卡点和路线的匿名人气（合并 A-9 和 B-10）（sync，工作量 M）

打卡点和路线卡上能看到「上周有 7 位旅人走到过这一站」，知道这个世界里还有别人在真的出门；同一周走完同一条路线，还能拿一枚「同路人」章。

- 触发：服务端在 gps 首次打卡、重游、trailStep 到站成功（trails.ts:143）时，按 POI 或站点 × 现实周累加匿名计数（poiwk:<周>:<poiId>、trw:<trailId>:<周>:<站>），用写入排队合并写（照 weekChain）。界面只读上一周或更早的汇总；同一人同一周同一个点只计一次，靠存档去重
- 奖励：人气只做展示，不给奖励。同路人章：同一周已经有 ≥2 人走完这条路线时，走完的人得一枚（娱乐 +5，最多记 20 枚），不发钱
- 改动：src/game/server/world.ts（计数键保留两周，新增只读接口 poiStats）；src/game/core/trails.ts（footprintLabel、companionEarned 纯函数）；types.ts 新增 PlayerState.trailWeek: {w: number, hit: string[]}（上限 40）、trailMates: string[]（上限 20）；character.ts；earth.astro 打卡点卡片和 :4407 附近的路线卡；tests
- 隐私与防作弊：只公开上一周或更早的周累计，不显示今天和本周的实时数，计数少于 3 只显示「少于 3 人」；不记谁，不显示名字。伪造定位刷人气只影响展示，没有奖励
- 风险与先修：先修依赖：S1（排队动作被再结算一次会重复计数。计数在服务端结算路径里，要确认重放时不再累加）；GEO-2。路线现在每条只走一次，「每周重走只计足迹、不发路线奖励」要改 state.trails 的语义，第一版可以只做打卡点人气和首次走完的同路人章，不开放重走。人少时偏远点几乎永远少于 3 人，只在珀斯、弗里曼特尔有体验

### 9. 地点证明 v2：本机匹配地点，只上传地点 id 和 1 公里粗格（新实地玩法的隐私底座）（both，工作量 M）

想去哪里打卡照样去，服务器只知道你到了某个公开景点、大约在哪一公里，不再收到精确坐标。

- 触发：现在 gps/venue/trail 都把原始 lat/lon 发给服务器（earth.astro:5735/5740/5754/5759），服务器取整到 3 位小数存进 fix（fix.ts:30）。这是 gps-route-design §4 记录的现有设计，但不满足这次「精确坐标不上传」的约束。新协议：本机算出命中的地点 id，发 {t:'here', place, cell, acc}，cell 是 0.01° 粗格；服务器检查 place 存在、坐标落在 cell 或相邻 8 格、1≤acc≤150、按格中心推算的速度不超上限，然后记 here={place, at}，10 分钟内有效。上面 2、3、5、6、7、8 号方案可以逐步改用它
- 奖励：本身不发奖励，是所有实地方案共用的到场凭证
- 改动：新增 src/game/core/proof.ts（cellOf、proofProblem、matchPlace 纯函数）；actions.ts 新动作 'here'（不能排队）；engine.ts:769 gpsCheckIn、trails.ts:91 trailStep 改成接受证明；character.ts、types.ts 新增 PlayerState.cellFix、here，旧 fix 保留一个版本后停写（按 save-sync §5）；earth.astro:5701 locate；tests/earth/proof.test.ts，gps/trails 测试重写
- 隐私与防作弊：精确坐标只留在本机内存，上传和存档都只有公开地点 id 和 1 公里粗格。防作弊上的损失：同一公里格里的相邻地点可以不走最后几百米就领到。现在服务端核对 80 米也挡不住伪造（real-places §7：acc:0 加公开坐标就能远程打卡），所以实际损失有限；保留精度、速度、服务端时间、不能排队、每点冷却
- 风险与先修：先修依赖：GEO-2（精度下限要写进 proofProblem）；GEO-1（判定改到本机以后，边界来回挪的问题要在服务端用「同一游戏地点抵达冷却」兜住，不能只靠本机）；F1（clock-sync，真实地点上班计薪按时长给钱，改成粗格后更容易冒领，要么先修 F1 并压低上限，要么上班计薪继续用精确坐标、单独征求用户意见）。路线走廊判定（legProgress ≤150 米）需要精确点，要改成本机判定后上传 legId。这一条改动面大，建议等 2–5 号上线、跑稳以后再做

### 10. 打卡点留言瓶：预设短语，延迟可见（合并 A-8 签名簿和 B-8 留言瓶）（sync，工作量 M）

在弗里曼特尔监狱门口留一个瓶子「这里的导览值得听」，几天后有人真的走到这里时捡到，还能回一个谢谢。

- 触发：这个 POI 在自己的 checkins 里，并且 fix.at 在 now 前 10 分钟内（服务端用存档核对，请求不带坐标）：可以放一个瓶子（约 40 句预设短语加一个表情，不允许自由文字），也可以捡一个别人放的、已经可见的瓶子，同一个瓶子不会捡两次
- 奖励：捡到：娱乐 +4。点谢谢后，放瓶的人下次 get 时收到「你的瓶子被 N 人捡到」，声望 +1，每天最多 +3。双方不加进「常遇见的人」
- 改动：src/game/server/world.ts（新键 bottle:<poiId>，每点上限 12、保留 14 天；btcd:<h> 每日额度；删号、导出照 notes 在 :1135/:1154 的做法）；新增 src/game/core/bottles.ts、src/game/data/bottle-phrases.ts；core/safety.ts 的屏蔽、举报、隐藏同样作用于瓶子；types.ts 新增 PlayerState.bottleGot: string[]（上限 30）、bottleThx: number；character.ts；earth.astro 附近页；tests/earth/bottles.test.ts、safety.test.ts
- 隐私与防作弊：放下后至少 6 小时别人才看得到，只显示「几天前」，作者只显示名字和头像；被屏蔽的人放的瓶子不出现（isBlocked）；预设短语从源头杜绝联系方式和骚扰。每人每天放 2 个、捡 3 个，感谢的声望有日上限，防止小号互刷
- 风险与先修：先修依赖：SYNC-6（送礼、二手摊、留言没有版本号和请求编号，回复丢了重交会重复挂单。瓶子是同一类写入，要先把请求编号机制补上）；SYNC-7（同步码核对前就冻结公开资源。瓶子的「捡」要先验 key 再锁）；SYNC-5（频道只凭 id 认人）；GEO-2。冷门点长期空瓶，可以每个 POI 预置一个写 blurb 的开发者瓶兜底。剔除说明：现场组队加成（A-11，隐私风险最高，未成年人年龄确认未定，要等用户定）、街区收集（A-12，L 工作量、首屏体积、住址暴露）、众包现实天气（B-11，人少时永远凑不够票）、地点月度常客榜（B-12，小镇榜单等于公开住处）、地点共同目标（B-9，并入方案 4 的冷门点变体）暂不推荐；实地专属 NPC（A-7）写作量大，排在方案 3 的内容跑通之后再考虑
