// 命令行检查（macOS）：没有 Xcode 也能跑。`swift run earth-smoke`，加 `--live` 会再载入一次线上的游戏页面。
// 两部分：1）纯逻辑：配置、链接去向、震动样式、文件名；2）真的开一个 WKWebView，验证对话框、震动、外链、下载这几条通路。
// 任何一条不对就以非零状态退出。
import AppKit
import EarthKit
import Foundation
import Network
import WebKit

var failures = 0
var checks = 0
@MainActor func check(_ ok: @autoclosure () -> Bool, _ what: String, file: StaticString = #fileID, line: UInt = #line) {
	checks += 1
	if !ok() { failures += 1; print("✖ \(what)  (\(file):\(line))") }
}
@MainActor func eq<T: Equatable>(_ a: T, _ b: T, _ what: String, file: StaticString = #fileID, line: UInt = #line) {
	checks += 1
	if a != b { failures += 1; print("✖ \(what)：得到 \(a)，应为 \(b)  (\(file):\(line))") }
}

// MARK: - 纯逻辑

@MainActor func logicChecks() {
	let c = AppConfig(start: AppConfig.productionStart)!
	eq(c.host, "astro-blog-starter-template.teluoke.workers.dev", "主机名")
	eq(c.scopePath, "/earth/", "范围")
	check(c.appBound, "默认按应用绑定域名")
	// 配置：只认 https、不带账号、端口、参数、片段，路径以 / 结尾
	for bad in ["http://a.example/earth/", "https://a.example/earth", "https://u:p@a.example/earth/", "https://a.example:8443/earth/", "https://a.example/earth/?x=1", "https://a.example/earth/#x", "ftp://a.example/earth/", "", "earth", "https:///earth/"] {
		check(AppConfig(start: bad) == nil, "不该接受的起始地址：\(bad)")
	}
	check(AppConfig(start: " https://A.Example/earth/ ")?.host == "a.example", "主机名转小写、去空白")
	eq(AppConfig.fromInfo(nil), c, "没有 Info.plist 用线上版")
	eq(AppConfig.fromInfo(["EarthStartURL": "javascript:alert(1)"]), c, "写错了用线上版")
	eq(AppConfig.fromInfo(["EarthStartURL": "https://staging.example/earth/", "EarthAppBound": false]).host, "staging.example", "可以改起始地址")
	check(!AppConfig.fromInfo(["EarthAppBound": false]).appBound, "可以关应用绑定")

	// 范围
	let u = { (s: String) in URL(string: s)! }
	for inside in ["https://astro-blog-starter-template.teluoke.workers.dev/earth/", "https://astro-blog-starter-template.teluoke.workers.dev/earth", "https://ASTRO-blog-starter-template.teluoke.workers.dev/earth/gm", "https://astro-blog-starter-template.teluoke.workers.dev/earth/#sync=abc", "https://astro-blog-starter-template.teluoke.workers.dev:443/earth/?a=1"] {
		check(c.inScope(u(inside)), "应在范围内：\(inside)")
	}
	for outside in ["https://astro-blog-starter-template.teluoke.workers.dev/", "https://astro-blog-starter-template.teluoke.workers.dev/earthquake", "https://astro-blog-starter-template.teluoke.workers.dev/blog/earth/", "http://astro-blog-starter-template.teluoke.workers.dev/earth/", "https://evil.example/earth/", "https://astro-blog-starter-template.teluoke.workers.dev.evil.example/earth/", "https://astro-blog-starter-template.teluoke.workers.dev@evil.example/earth/", "https://astro-blog-starter-template.teluoke.workers.dev:8443/earth/", "https://x.astro-blog-starter-template.teluoke.workers.dev/earth/"] {
		check(!c.inScope(u(outside)), "应在范围外：\(outside)")
	}

	// 编码过的分隔符、点段：浏览器实际请求的路径不在 /earth/ 下面
	for outside in ["/earth%2Fx", "/earth/..%2f..%2fother", "/earth/%2e%2e/other", "/earth/../other", "/earth/./x/../../y", "/earth%5Cx", "/EARTH/"] {
		check(!c.inScope(u("https://astro-blog-starter-template.teluoke.workers.dev" + outside)), "应在范围外：\(outside)")
	}
	check(c.inScope(u("https://astro-blog-starter-template.teluoke.workers.dev/earth/cgi/a%20b.webp")), "普通的编码字符不受影响")
	for bad in ["https://a.example/earth/../", "https://a.example/ea%72th/", "https://a.example/a b/"] { check(AppConfig(start: bad) == nil, "起始地址不接受点段和编码：\(bad)") }

	// 服务器出错的响应
	check(LinkPolicy.isServerError(status: 500, mainFrame: true) && LinkPolicy.isServerError(status: 404, mainFrame: true) && LinkPolicy.isServerError(status: 400, mainFrame: true), "主框架 4xx / 5xx 算出错")
	check(!LinkPolicy.isServerError(status: 200, mainFrame: true) && !LinkPolicy.isServerError(status: 304, mainFrame: true) && !LinkPolicy.isServerError(status: 399, mainFrame: true), "2xx / 3xx 不算")
	check(!LinkPolicy.isServerError(status: 500, mainFrame: false), "子框架和子资源出错不管")
	check(!LinkPolicy.isServerError(status: nil, mainFrame: true), "不是 HTTP 响应（blob、data）不管")

	// 失败提示
	let err = { (code: Int) in GameWebController.describe(NSError(domain: NSURLErrorDomain, code: code)) }
	eq(err(NSURLErrorNotConnectedToInternet), "现在没有网络。连上网以后会自动重试。", "没网")
	eq(err(NSURLErrorTimedOut), "连接超时了。网络可能不太稳，再试一次。", "超时")
	eq(err(NSURLErrorCannotFindHost), "连不上服务器。过一会儿再试。", "找不到主机")
	eq(err(NSURLErrorBadServerResponse), "页面没能打开（\(NSURLErrorBadServerResponse)）。再试一次。", "其他错误")
	eq(GameWebController.describe(NSError(domain: "Other", code: NSURLErrorTimedOut)), "页面没能打开（\(NSURLErrorTimedOut)）。再试一次。", "别的错误域不套网络的说法")

	// 链接去向
	let game = u("https://astro-blog-starter-template.teluoke.workers.dev/earth/")
	let other = u("https://www.legislation.gov.au/x")
	let d = { (r: LinkRequest) in LinkPolicy.decide(r, config: c) }
	eq(d(.init(url: game, mainFrame: true)), .allow, "游戏页面留在容器里")
	eq(d(.init(url: other, mainFrame: true)), .external(other), "外站交给系统")
	eq(d(.init(url: u("http://example.com/"), mainFrame: true)), .external(u("http://example.com/")), "http 外站也交给系统，不在容器里开")
	eq(d(.init(url: u("https://astro-blog-starter-template.teluoke.workers.dev/"), mainFrame: true)), .external(u("https://astro-blog-starter-template.teluoke.workers.dev/")), "同站的别的页面也出去")
	eq(d(.init(url: game, mainFrame: false, newWindow: true)), .loadHere(game), "新窗口开游戏页面：改在容器里载入")
	eq(d(.init(url: other, mainFrame: false, newWindow: true)), .external(other), "新窗口开外站：交给系统")
	eq(d(.init(url: u("https://tiles.openfreemap.org/x"), mainFrame: false)), .allow, "子框架的 https 放行")
	eq(d(.init(url: u("http://tiles.example/x"), mainFrame: false)), .cancel, "子框架的 http 不放")
	eq(d(.init(url: u("blob:https://astro-blog-starter-template.teluoke.workers.dev/1234"), mainFrame: true, wantsDownload: true)), .download, "导出存档：blob 下载")
	eq(d(.init(url: u("blob:https://astro-blog-starter-template.teluoke.workers.dev/1234"), mainFrame: true)), .download, "主框架直接开 blob：当下载")
	eq(d(.init(url: u("blob:https://x/1"), mainFrame: false)), .allow, "子框架显示 blob")
	eq(d(.init(url: u("data:text/html,<b>x</b>"), mainFrame: true)), .cancel, "主框架不开 data:")
	eq(d(.init(url: u("data:text/plain,x"), mainFrame: true, wantsDownload: true)), .download, "data: 下载可以")
	eq(d(.init(url: other, mainFrame: true, wantsDownload: true)), .external(other), "外站的下载不接，交给系统")
	eq(d(.init(url: u("https://astro-blog-starter-template.teluoke.workers.dev/earth/media/a.json"), mainFrame: true, wantsDownload: true)), .download, "游戏范围内的文件可以下载")
	eq(d(.init(url: u("about:blank"), mainFrame: true)), .allow, "about:blank")
	eq(d(.init(url: u("about:blank"), mainFrame: false, newWindow: true)), .cancel, "不开空白新窗口")
	eq(d(.init(url: u("mailto:a@example.com"), mainFrame: true)), .external(u("mailto:a@example.com")), "邮件交给系统")
	eq(d(.init(url: u("tel:131114"), mainFrame: false, newWindow: true)), .external(u("tel:131114")), "电话交给系统")
	eq(d(.init(url: u("tel:131114"), mainFrame: false)), .cancel, "子框架不能拉起电话")
	eq(d(.init(url: u("sms:131114"), mainFrame: true)), .external(u("sms:131114")), "短信交给系统")
	eq(d(.init(url: u("sms:131114"), mainFrame: false)), .cancel, "子框架不能拉起短信")
	for s in ["javascript:alert(1)", "file:///etc/passwd", "itms-apps://x", "weixin://x", "earthlife://x", "ftp://a/b"] {
		eq(d(.init(url: u(s), mainFrame: true)), .cancel, "不理：\(s)")
		eq(d(.init(url: u(s), mainFrame: false, newWindow: true)), .cancel, "新窗口也不理：\(s)")
	}
	eq(d(.init(url: nil, mainFrame: true)), .cancel, "没有地址")

	// 震动样式
	eq(Bridge.haptic(fromPattern: 10), .light, "10 毫秒：轻")
	eq(Bridge.haptic(fromPattern: 30), .light, "30 毫秒：轻")
	eq(Bridge.haptic(fromPattern: 31), .medium, "31 毫秒：中")
	eq(Bridge.haptic(fromPattern: [12]), .light, "单段数组")
	eq(Bridge.haptic(fromPattern: [20, 40, 20]), .failure, "震停震：没做成")
	eq(Bridge.haptic(fromPattern: [20, 40]), .light, "震、停：只有一下")
	eq(Bridge.haptic(fromPattern: [0, 40, 20]), .light, "第一段是 0：只有一下")
	eq(Bridge.haptic(fromPattern: Array(repeating: 10, count: 16)), .failure, "16 段：接受")
	for bad: Any? in [0, [Int](), [0, 100], -5, "10", ["10"], [10, "x"], nil, ["a": 1], Double.infinity, Double.nan, 10_001, Array(repeating: 10, count: 17)] {
		check(Bridge.haptic(fromPattern: bad) == nil, "不震：\(String(describing: bad))")
	}
	eq(Bridge.haptic(fromMessage: ["t": "vibrate", "p": [10]]), .light, "消息")
	check(Bridge.haptic(fromMessage: ["t": "other", "p": [10]]) == nil, "别的消息不理")
	check(Bridge.haptic(fromMessage: "vibrate") == nil, "不是字典不理")
	check(Bridge.haptic(fromMessage: ["p": [10]]) == nil, "没有类型不理")

	// 文件名
	eq(LinkPolicy.safeFilename("earth-save-2026-12-03.json"), "earth-save-2026-12-03.json", "正常名字不动")
	eq(LinkPolicy.safeFilename("../../etc/passwd"), "passwd", "去掉路径")
	eq(LinkPolicy.safeFilename("..\\..\\boot.ini"), "boot.ini", "反斜杠路径")
	eq(LinkPolicy.safeFilename(""), "earth-download", "空名字")
	eq(LinkPolicy.safeFilename(".."), "earth-download", "只有点")
	eq(LinkPolicy.safeFilename("/"), "earth-download", "只有斜杠")
	eq(LinkPolicy.safeFilename("a\u{0}b\nc:d.json"), "abcd.json", "去掉控制字符和冒号")
	eq(LinkPolicy.safeFilename("地球人生 分享.png"), "地球人生 分享.png", "中文名字保留")
	let long = LinkPolicy.safeFilename(String(repeating: "长", count: 200) + ".json")
	check(long.count <= 80 && long.hasSuffix(".json"), "太长截断并保留扩展名：\(long.count)")
	check(!LinkPolicy.safeFilename(".hidden").hasPrefix("."), "不产生隐藏文件")
	let longExt = LinkPolicy.safeFilename(String(repeating: "a", count: 90) + "." + String(repeating: "x", count: 20))
	check(longExt.count <= 80 && !longExt.contains("."), "扩展名太长的不当扩展名：\(longExt.count)")

	// 注入的脚本
	let js = Bridge.script(version: "1.2.3'); alert(1); ('")
	check(js.contains("version: '1.2.31'") && !js.contains("alert(1)"), "版本号只留数字和点，注不进脚本")
	check(js.contains("messageHandlers.earthShell"), "通道名")
}

// MARK: - 真的开一个 WKWebView

@MainActor final class ScriptedHost: ShellHost {
	var alerts: [String] = []
	var confirms: [String] = []
	var prompts: [String] = []
	var opened: [URL] = []
	var shared: [URL] = []
	var haptics: [HapticKind] = []
	var confirmAnswer = true
	var promptAnswer: String? = "珀斯"
	func alert(message: String) async { alerts.append(message) }
	func confirm(message: String) async -> Bool { confirms.append(message); return confirmAnswer }
	func prompt(message: String, defaultText: String?) async -> String? { prompts.append("\(message)|\(defaultText ?? "nil")"); return promptAnswer }
	func openExternal(_ url: URL) { opened.append(url) }
	func share(file: URL) { shared.append(file) }
	func haptic(_ kind: HapticKind) { haptics.append(kind) }
}

@MainActor func wait(_ what: String, seconds: Double = 15, until done: () -> Bool) async -> Bool {
	let end = Date().addingTimeInterval(seconds)
	while !done() {
		if Date() > end { failures += 1; checks += 1; print("✖ 等不到：\(what)"); return false }
		try? await Task.sleep(nanoseconds: 30_000_000)
	}
	checks += 1
	return true
}

@MainActor func js(_ web: WKWebView, _ source: String) async -> Any? {
	await withCheckedContinuation { (k: CheckedContinuation<Any?, Never>) in
		web.evaluateJavaScript(source) { value, error in
			if let error { print("  （脚本出错：\(error.localizedDescription)）") }
			k.resume(returning: value)
		}
	}
}

/// 本机的一个小 HTTP 服务：记下收到过几个请求，回一页标题是 taken 的内容。用来确认「不该去的地址」真的没去。
/// 数的是发来了数据的请求，不是连接：WebKit 在决定放不放行之前会先把连接建好（预连接），那不算去了
final class LocalServer: @unchecked Sendable {
	let listener: NWListener
	private let lock = NSLock()
	private var _hits = 0
	var hits: Int { lock.lock(); defer { lock.unlock() }; return _hits }
	var port: UInt16 { listener.port?.rawValue ?? 0 }
	init?() {
		guard let l = try? NWListener(using: .tcp, on: .any) else { return nil }
		listener = l
		l.newConnectionHandler = { [weak self] conn in
			guard let self else { return }
			conn.start(queue: .global())
			conn.receive(minimumIncompleteLength: 1, maximumLength: 8192) { data, _, _, _ in
				guard let data, !data.isEmpty else { conn.cancel(); return }
				self.lock.lock(); self._hits += 1; self.lock.unlock()
				let body = "<!doctype html><title>taken</title>"
				conn.send(content: "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n\(body)".data(using: .utf8), completion: .contentProcessed { _ in conn.cancel() })
			}
		}
		l.start(queue: .global())
	}
}

@MainActor func webChecks() async {
	let config = AppConfig(start: AppConfig.productionStart, appBound: false)!
	let host = ScriptedHost()
	let c = GameWebController(config: config, version: "1.0")
	c.host = host
	eq(c.phase, .loading, "一开始是载入中")
	check(c.webView.configuration.websiteDataStore.isPersistent, "数据仓库是持久的（存档凭证关掉 app 还在）")
	guard let server = LocalServer() else { check(false, "本机小服务起不来"); return }
	_ = await wait("本机小服务就绪", until: { server.port != 0 })
	// 不走网络：用游戏的地址当基准载入一页测试用的内容，来源就是游戏的域名
	let page = """
	<!doctype html><meta charset="utf-8"><title>smoke</title>
	<a id="ext" href="https://www.legislation.gov.au/x" target="_blank" rel="noopener noreferrer">来源</a>
	<a id="same" href="https://example.org/plain">同窗口外链</a>
	<a id="mail" href="mailto:help@example.org">邮件</a>
	<a id="app" href="weixin://dl/scan">别的 app</a>
	<iframe id="f" srcdoc="<script>
		var r = { vib: typeof navigator.vibrate, mark: typeof window.__earthShell, ok: 'x', posted: false };
		try { r.ok = confirm('子框架想弹确认框'); } catch (e) { r.ok = 'threw'; }
		try { window.webkit.messageHandlers.earthShell.postMessage({ t: 'vibrate', p: [10] }); r.posted = true; } catch (e) {}
		parent.postMessage(r, '*');
	</script>"></iframe>
	<script>window.__frame = null; addEventListener('message', function (e) { window.__frame = e.data; });</script>
	"""
	c.webView.loadHTMLString(page, baseURL: config.startURL)
	guard await wait("测试页画出来", until: { c.phase == .ready }) else { return }

	// 子框架：弹不出对话框、震不了，注入的脚本也不进去
	var frame: [String: Any]? = nil
	for _ in 0..<100 { frame = await js(c.webView, "window.__frame") as? [String: Any]; if frame != nil { break }; try? await Task.sleep(nanoseconds: 50_000_000) }
	check(frame != nil, "子框架回话了")
	eq(frame?["ok"] as? Bool, false, "子框架的 confirm 一律当取消")
	eq(host.confirms, [], "子框架的确认框没有传到原生")
	eq(frame?["vib"] as? String, "undefined", "注入的脚本不进子框架")
	eq(frame?["mark"] as? String, "undefined", "子框架里没有标记")
	try? await Task.sleep(nanoseconds: 300_000_000)
	eq(host.haptics, [], "子框架直接发消息也震不了（发没发出去：\(String(describing: frame?["posted"]))）")

	// 注入的脚本
	eq(await js(c.webView, "typeof navigator.vibrate") as? String, "function", "补上了 navigator.vibrate")
	eq(await js(c.webView, "window.__earthShell && window.__earthShell.platform") as? String, "ios", "留了标记")
	eq(await js(c.webView, "navigator.userAgent.indexOf('EarthLifeApp/1.0') >= 0") as? Bool, true, "浏览器标识带 app 名")

	// 震动
	eq(await js(c.webView, "navigator.vibrate(10)") as? Bool, true, "vibrate 返回 true")
	_ = await js(c.webView, "navigator.vibrate([20, 40, 20])")
	_ = await js(c.webView, "navigator.vibrate(0)")
	eq(await js(c.webView, "navigator.vibrate(-1)") as? Bool, false, "负数不震")
	_ = await wait("震动传到原生", until: { host.haptics.count >= 2 })
	try? await Task.sleep(nanoseconds: 200_000_000)
	eq(host.haptics, [.light, .failure], "轻一下、失败两下；0 不震")

	// 对话框：结果真的回到网页
	eq(await js(c.webView, "confirm('确定申请？申请费不退。')") as? Bool, true, "confirm 点确定")
	host.confirmAnswer = false
	eq(await js(c.webView, "confirm('再来一次')") as? Bool, false, "confirm 点取消")
	eq(host.confirms, ["确定申请？申请费不退。", "再来一次"], "确认框的文字原样传到原生")
	eq(await js(c.webView, "prompt('改个名字', '旅人')") as? String, "珀斯", "prompt 的输入回到网页")
	host.promptAnswer = nil
	eq(await js(c.webView, "prompt('再改', '') === null") as? Bool, true, "prompt 取消是 null")
	eq(host.prompts, ["改个名字|旅人", "再改|"], "输入框的提示和默认值")
	_ = await js(c.webView, "alert('知道了'); 1")
	eq(host.alerts, ["知道了"], "alert")

	// 外链：新窗口的交给系统；页面没有离开
	_ = await js(c.webView, "document.getElementById('ext').click()")
	_ = await wait("新窗口外链交给系统", until: { host.opened.count == 1 })
	eq(host.opened.first?.absoluteString, "https://www.legislation.gov.au/x", "交出去的地址")
	_ = await js(c.webView, "document.getElementById('same').click()")
	_ = await wait("同窗口外链交给系统", until: { host.opened.count == 2 })
	_ = await js(c.webView, "document.getElementById('mail').click()")
	_ = await wait("邮件交给系统", until: { host.opened.count == 3 })
	eq(host.opened.last?.scheme, "mailto", "邮件")
	// 别的 app 的协议、脚本自己跳去外站：都不交出去
	_ = await js(c.webView, "document.getElementById('app').click()")
	_ = await js(c.webView, "location.href = 'https://evil.example/steal'; 1")
	// 脚本自己跳去一个真的连得上的外站：既不交给系统，也不在容器里打开（那边一个连接都收不到）
	_ = await js(c.webView, "location.href = 'http://127.0.0.1:\(server.port)/steal'; 1")
	_ = await js(c.webView, "window.open('weixin://dl/scan'); 1")
	try? await Task.sleep(nanoseconds: 600_000_000)
	eq(host.opened.map(\.absoluteString), ["https://www.legislation.gov.au/x", "https://example.org/plain", "mailto:help@example.org"], "交出去的就是这三条，顺序也对；别的 app 的协议、脚本自己发起的外站跳转不交")
	eq(server.hits, 0, "脚本发起的外站跳转没有在容器里载入（那边一个请求都没收到）")
	eq(await js(c.webView, "document.title") as? String, "smoke", "页面没有被带走")
	eq(c.webView.url.map(config.inScope), true, "容器里还是游戏的地址")

	// 下载：导出存档那种写法（Blob + a[download]）
	_ = await js(c.webView, """
	(function () {
		var a = document.createElement('a');
		a.href = URL.createObjectURL(new Blob([JSON.stringify({ hello: '地球人生' })], { type: 'application/json' }));
		a.download = 'earth-save-test.json';
		document.body.appendChild(a); a.click(); a.remove();
	})(); 1
	""")
	if await wait("下载完成并交给分享面板", until: { host.shared.count == 1 }), let f = host.shared.first {
		eq(f.lastPathComponent, "earth-save-test.json", "文件名")
		eq((try? String(contentsOf: f, encoding: .utf8)) ?? "", "{\"hello\":\"地球人生\"}", "文件内容")
		check(f.path.hasPrefix(FileManager.default.temporaryDirectory.path) || f.path.contains("/earth-downloads/"), "放在临时目录：\(f.path)")
		try? FileManager.default.removeItem(at: f.deletingLastPathComponent())
	}
	eq(c.phase, .ready, "下载没有把页面弄成失败")

	// 已经能用时：网络恢复不重载（页面里的标记还在）；点重试才重载，而且不盖回启动画面
	_ = await js(c.webView, "window.__mark = 1")
	c.networkBecameAvailable()
	try? await Task.sleep(nanoseconds: 400_000_000)
	eq(await js(c.webView, "window.__mark") as? Int, 1, "已经能用时网络恢复不重载")
	eq(c.phase, .ready, "还是能用")

	// 没有宿主时：确认框当取消，不卡死
	c.host = nil
	eq(await js(c.webView, "confirm('没人回答')") as? Bool, false, "没有宿主：confirm 当取消")
	eq(await js(c.webView, "prompt('没人回答') === null") as? Bool, true, "没有宿主：prompt 当取消")

	// 载入失败：连不上的地址 → 失败画面；重试会再载入
	let bad = GameWebController(config: AppConfig(start: "https://earth-smoke.invalid/earth/", appBound: false)!)
	bad.start()
	if await wait("连不上时进入失败画面", seconds: 30, until: { if case .failed = bad.phase { return true }; return false }) {
		eq(bad.phase, .failed("连不上服务器。过一会儿再试。"), "失败提示")
		bad.networkBecameAvailable()
		eq(bad.phase, .loading, "网络恢复：自动重试")
		_ = await wait("重试真的又载入了一次（又失败一次）", seconds: 30, until: { if case .failed = bad.phase { return true }; return false })
		// 网页进程连着崩：前 3 次盖回启动画面重载，第 4 次不再重载
		for i in 1...3 {
			bad.webViewWebContentProcessDidTerminate(bad.webView)
			eq(bad.phase, .loading, "第 \(i) 次崩：盖回启动画面重载")
		}
		bad.webViewWebContentProcessDidTerminate(bad.webView)
		eq(bad.phase, .failed("页面意外关掉了。再试一次。"), "第 4 次崩：不再自动重载")
	}

	// 第一次载入就被自己的规则拦下（起始地址被带到游戏范围之外）：进失败画面，不停在启动画面上；那个地址也没去
	let blocked = GameWebController(config: config)
	let before = server.hits
	blocked.webView.load(URLRequest(url: URL(string: "http://127.0.0.1:\(server.port)/elsewhere")!))
	if await wait("第一次载入被拦下时进入失败画面", until: { blocked.phase != .loading }) {
		eq(blocked.phase, .failed("页面没能打开。再试一次。"), "被拦下的提示")
	}
	try? await Task.sleep(nanoseconds: 300_000_000)
	eq(server.hits, before, "被拦下的地址没有去")

	// 对照：这个小服务是连得上的（不然上面两条「没去」什么都没证明）
	let probe = WKWebView(frame: .zero)
	probe.load(URLRequest(url: URL(string: "http://127.0.0.1:\(server.port)/probe")!))
	_ = await wait("对照：不设规则的容器连得上小服务", until: { server.hits > before })

	// 已经在玩的时候一次载入失败（游戏里刷新时断了一下）：不盖掉还能用的页面
	let played = GameWebController(config: AppConfig(start: "https://earth-smoke.invalid/earth/", appBound: false)!)
	played.webView.loadHTMLString("<title>playing</title>", baseURL: played.config.startURL)
	if await wait("第三个测试页画出来", until: { played.phase == .ready }) {
		_ = await js(played.webView, "location.href = '/earth/next'; 1")
		try? await Task.sleep(nanoseconds: 3_000_000_000)
		eq(played.phase, .ready, "画出来以后的载入失败不进失败画面")
		eq(await js(played.webView, "document.title") as? String, "playing", "原来的页面还在")
	}

	// 网页进程崩了以后重载成功：回到能用，计数清零
	let again = GameWebController(config: config)
	again.webView.loadHTMLString("<title>a</title>", baseURL: config.startURL)
	_ = await wait("第二个测试页画出来", until: { again.phase == .ready })
	again.webViewWebContentProcessDidTerminate(again.webView)
	eq(again.phase, .loading, "崩了：盖回启动画面")
}

@MainActor func liveChecks() async {
	let config = AppConfig(start: AppConfig.productionStart, appBound: false)!
	let host = ScriptedHost()
	let c = GameWebController(config: config, version: "1.0")
	c.host = host
	c.start()
	guard await wait("线上页面画出来", seconds: 60, until: { c.phase != .loading }) else { return }
	eq(c.phase, .ready, "线上页面载入成功")
	eq(await js(c.webView, "location.pathname") as? String, "/earth/", "地址")
	eq(await js(c.webView, "typeof navigator.vibrate") as? String, "function", "线上页面里也补上了 vibrate")
	eq(await js(c.webView, "!!document.getElementById('panel')") as? Bool, true, "游戏的界面在")
	eq(await js(c.webView, "(function(){ try { localStorage.setItem('earth.smoke', '1'); var ok = localStorage.getItem('earth.smoke') === '1'; localStorage.removeItem('earth.smoke'); return ok; } catch (e) { return false; } })()") as? Bool, true, "localStorage 可用（存档凭证放在这）")
	let title = await js(c.webView, "document.title") as? String ?? ""
	print("  线上页面标题：\(title)")
}

_ = NSApplication.shared
logicChecks()
print("纯逻辑：\(checks) 项，\(failures) 项不对")
await webChecks()
if CommandLine.arguments.contains("--live") { await liveChecks() }
print("一共 \(checks) 项，\(failures) 项不对")
exit(failures == 0 ? 0 : 1)
