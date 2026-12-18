# 地球人生 iOS 外壳

一个原生的 iPhone app，里面是一个全屏的网页容器（WKWebView），载入线上的游戏 `/earth/`。游戏的界面和规则都在网页里、由服务器结算，所以改游戏不用重新上架；app 只补网页做不了或做不好的那几件事。

**现状（2026-12-18）：工程在 Xcode 27.2 上编译通过（模拟器 Debug 和真机 Release 两种配置，没有错误和警告）。2026-12-18 在 iPhone 18 Pro 模拟器（iOS 27.2）里把下面「核对清单」逐项点了一遍：建角色、确认框取消、导出存档存到「文件」、应用内 Safari 打开站外链接再回来、关掉重开角色还在、出行页真实地图，都正常。** 还没核对的：断网冷启动（模拟器和本机共用网络，没断网测）、震动和真机。不依赖 UIKit 的那一半（`EarthKit`）另有命令行检查，见下面「没有 Xcode 也能跑的检查」。

## 原生补了什么

| 事 | 网页里是什么 | 外壳怎么接 |
| --- | --- | --- |
| 确认框、输入框 | `confirm()` 28 处（申请签证、退租、删号……）、`prompt()` 6 处 | 系统样式的对话框。WKWebView 默认不显示这些，不接的话点了没反应 |
| 震动 | `navigator.vibrate`，iPhone 的浏览器没有这个接口 | 开始载入时注入一小段脚本补上，转成系统震动：做成了轻一下，没做成是「出错」那种两下 |
| 导出存档、分享图 | `Blob` + `a[download]` | 接成下载，存到临时目录后弹系统分享面板（可以存到「文件」），关掉面板后删临时文件 |
| 资料来源、法规原文 | `target="_blank"` 的外链 | 在 app 里用 Safari 打开，点「完成」回到游戏 |
| 断网、服务器出错 | 网页自己会排队补交 | 第一次载入就失败、或服务器返回 4xx / 5xx 时显示重试画面，不把错误页画出来；网络恢复自动重试 |
| 后台被回收 | 系统内存紧张时杀掉网页进程，留下白页 | 盖回启动画面重新载入；连着 3 次都不行就停在重试画面 |
| 冷启动 | 白屏到画出来 | 启动画面（底色和游戏一样）一直盖到网页画出来 |
| 离线缓存 | Service Worker | 靠 Info.plist 的 `WKAppBoundDomains`：WKWebView 里只有「应用绑定域名」能用 Service Worker |
| 本人到场打卡 | `navigator.geolocation` | Info.plist 写了定位用途说明，系统会问一次 |

存档凭证在网页自己的 `localStorage` 里，外壳不读不改，只保证用的是留在设备上的数据仓库（卸载 app 会清掉，换手机靠游戏里的同步码）。

## 链接去哪（`EarthKit/Sources/EarthKit/LinkPolicy.swift`）

- 游戏范围内（同一个域名、`/earth/` 下面）的页面留在容器里；用新窗口打开的改成在容器里载入。
- 别的 http(s) 地址一律交给 Safari，包括同一个域名下的其他页面。只有用户点出来的才交；脚本自己跳的不理。
- `mailto:`、`tel:`、`sms:` 交给系统。
- `javascript:`、`file:`、别的 app 的协议都不理：网页里的链接不能用来拉起别的 app。
- 下载只认网页自己生成的 `blob:` / `data:` 和游戏范围内的文件。

## 目录

```
ios/
  project.yml              XcodeGen 的工程描述
  EarthLife.xcodeproj/     生成好的工程（已提交，可以直接打开）
  EarthLife/
    App/EarthLifeApp.swift 入口、网络监视
    App/RootView.swift     唯一的一屏：网页容器 + 启动画面 / 重试画面
    App/IOSHost.swift      对话框、应用内 Safari、分享面板、震动
    Resources/             Info.plist、图标、启动画面的颜色和标志、隐私清单
  EarthKit/                Swift 包：不依赖 UIKit 的部分
    Sources/EarthKit/      配置、链接去向、震动样式、网页容器和它的各个代理
    Sources/earth-smoke/   命令行检查
```

## 第一次在 Xcode 里跑

1. 装 Xcode 16 或更新的版本（App Store；提交的工程文件是 Xcode 16 的格式，更早的打不开），装完执行一次：

   ```bash
   sudo xcode-select -s /Applications/Xcode.app
   ```

2. 打开 `ios/EarthLife.xcodeproj`，在 Signing & Capabilities 里选自己的 Team，把 Bundle Identifier（现在是占位的 `dev.teluoke.earthlife`）改成自己的。
3. 选一个 iPhone 模拟器，运行。
4. 2026-12-04 在 Xcode 27.2 上编译通过；换别的 Xcode 版本如果报错，最可能出在 `EarthLife/App/` 的三个文件里。

核对清单（2026-12-18 在 iPhone 18 Pro 模拟器、iOS 27.2 上点过的标「通过」）：

- 通过：刘海和底部横条没有挡住顶栏和标签栏；填入境卡、建角色正常。启动画面到游戏画面之间闪不闪白，截图分辨不出来，没算进去。
- 通过：「我 · 设置 · 删除账号」弹出系统对话框，标题是「地球人生」，点「取消」后角色和设置页都没变。
- 真机才能测：设置里开着「震动」时，做成一件事手机轻震（模拟器没有震动）。
- 通过：「我 · 设置」里导出存档，弹出系统分享面板（文件 earth-save-日期.json，7 KB），「存储到文件」后文件确实出现在模拟器的「我的 iPhone」里，内容是存档 JSON，不含同步码。
- 通过：点出行页地图右下角的 OpenStreetMap 署名链接，用应用内 Safari 打开 openstreetmap.org，点左上角完成回到游戏，出行页原样还在。
- 没测：开飞行模式冷启动。模拟器和这台 Mac 共用网络，断网会断掉整台电脑，这次没做；要在真机上开飞行模式测。
- 通过：用命令行把 app 杀掉再启动，角色、钱和性格都还在。
- 通过：出行页的真实地图（WebGL）能显示，路线虚线和珀斯标记都在。

这次核对顺带发现的两处网页问题已在 v186 修掉：设置里「震动」的说明原来一律写「iPhone 不会震」，现在按这个浏览器有没有震动接口来写（app 里外壳补上了接口，就不再说不支持）；导出文件名的日期原来按 UTC 取，现在按设备当地日期。

如果一打开就是重试画面、而 Safari 里打得开游戏，先怀疑「应用绑定域名」：把 Info.plist 的 `EarthAppBound` 改成 `NO` 再试。能打开就说明是它的问题。代价不只是 Service Worker 不可用：只要 Info.plist 里还留着 `WKAppBoundDomains`，注入脚本和消息通道也会被系统拒绝，震动会一起失效，这不是另一个故障。要长期关掉应用绑定，得把 `WKAppBoundDomains` 整个键也删掉。

## 换域名

三处要一起改，`tests/earth/ios-shell.test.ts` 会核对它们是不是同一个：

- `EarthLife/Resources/Info.plist` 的 `EarthStartURL`
- 同一个文件里 `WKAppBoundDomains` 的那一项
- `EarthKit/Sources/EarthKit/AppConfig.swift` 的 `productionStart`

## 没有 Xcode 也能跑的检查

只要有命令行工具（`xcode-select --install`）：

```bash
npm run ios:check
```

它在 macOS 上编译 `EarthKit`，然后跑 `earth-smoke`：

- 纯逻辑 125 项：起始地址的校验、哪些地址算游戏里面（含编码过的分隔符和点段）、每种链接去哪、服务器出错的响应、失败提示、震动样式、下载文件名。
- 真的开一个 WKWebView（不显示窗口），用游戏的域名当来源载入一页测试内容，验证：注入的脚本补上了 `navigator.vibrate` 并传到原生；`confirm` / `prompt` / `alert` 的结果回到网页；外链交给系统而页面没被带走；别的 app 的协议和脚本自己发起的外站跳转不交出去；`Blob` 下载落到文件并交给分享；连不上时进入失败画面、网络恢复自动重试且真的重新载入；子框架弹不出对话框、震不了；第一次载入被规则拦下时进失败画面；网页进程连着崩时前 3 次重载、第 4 次停下；数据仓库是持久的。「没去不该去的地址」用本机的一个小 HTTP 服务核对：它一个请求都没收到。
- 加 `-- --live` 再载入一次线上的游戏页面，确认能画出来、`localStorage` 可用。

这些检查跑的是 macOS 上的 WebKit，和 iOS 的同源但不是同一个：它能证明代理的写法和判断是对的，证明不了 iOS 上的界面、安全区、应用绑定域名、Service Worker、定位授权和震动。

检查没覆盖到的：服务器返回 4xx / 5xx 时进重试画面（只核对了判断函数，没有真的造一个出错的 https 响应）；显示不了的文件类型当下载；新窗口打开游戏内链接改在容器里载入（只核对了判断）；下载文件名的清洗在容器里确实被调用。

## 上架前还要做的

- 开发者账号、Team、正式的 Bundle Identifier。
- App Store 审核对「只是包了一个网页」的 app 有要求（4.2 最低功能）：现在的原生部分偏少，可能需要再加原生功能（比如到场打卡的本地通知、桌面小组件）。
- 扫二维码同步现在会打开 Safari 而不是 app。要让它直接进 app，得在域名上放 `apple-app-site-association` 并在工程里加 Associated Domains，需要 Team ID。
- 隐私清单声明了四类数据：精确位置（到场打卡时发给服务器）、角色 id、游戏存档、可关掉的使用统计；不追踪。这是按代码推的，上架时要对着服务端实际保存的东西再核一遍，App Store 的隐私问卷照同样的口径填。
- 没有做 iPad 版式：工程只面向 iPhone，竖屏。
