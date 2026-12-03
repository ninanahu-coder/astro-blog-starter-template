import Combine
import Foundation
import WebKit

/// 网页容器要原生帮忙做的事。iOS 上由 app 用 UIKit 实现；命令行检查里用一个照脚本回答的假实现
@MainActor
public protocol ShellHost: AnyObject {
	/// 网页的 `alert()`
	func alert(message: String) async
	/// 网页的 `confirm()`（申请签证、退租、删号这些要确认的事）
	func confirm(message: String) async -> Bool
	/// 网页的 `prompt()`（改名、填同步码）；取消返回 nil
	func prompt(message: String, defaultText: String?) async -> String?
	/// 交给系统打开（Safari、邮件、电话）
	func openExternal(_ url: URL)
	/// 网页导出了一个文件（存档、分享图）：弹系统分享面板，让玩家存到「文件」或发出去
	func share(file: URL)
	func haptic(_ kind: HapticKind)
}

/// 网页容器现在的样子
public enum WebPhase: Equatable, Sendable {
	/// 第一次载入还没画出来：盖着启动画面
	case loading
	case ready
	/// 第一次载入失败（没网、服务器不通）：显示重试
	case failed(String)
}

/// 「地球人生」的网页容器：建 WKWebView、决定每次跳转去哪、接住网页的对话框、下载和震动。
/// 不读也不改网页里的存档：存档凭证在网页自己的 localStorage 里，这里只保证它用的是会留在设备上的数据仓库
@MainActor
public final class GameWebController: NSObject, ObservableObject {
	@Published public private(set) var phase: WebPhase = .loading

	public let config: AppConfig
	public weak var host: ShellHost?
	public let webView: WKWebView

	/// 页面画出来过没有：画出来以后的载入失败（比如后台切回来时断了一下）不盖掉已经能用的页面
	private var everLoaded = false
	/// 下载到哪了
	private var downloads: [ObjectIdentifier: URL] = [:]
	/// 网页进程连着崩：最多自动重载几次，免得死循环
	private var crashReloads = 0
	private static let maxCrashReloads = 3
	/// 导出的文件临时放这
	static var downloadsDir: URL { FileManager.default.temporaryDirectory.appendingPathComponent("earth-downloads", isDirectory: true) }

	public init(config: AppConfig, version: String = "1.0", userAgentName: String = "EarthLifeApp") {
		self.config = config
		let cfg = WKWebViewConfiguration()
		// 存档凭证在网页的 localStorage：必须用持久的数据仓库，否则关掉 app 角色就没了
		cfg.websiteDataStore = .default()
		cfg.applicationNameForUserAgent = "\(userAgentName)/\(version)"
		// 地点短片和音效：页面自己控制什么时候播，不要求再点一下
		cfg.mediaTypesRequiringUserActionForPlayback = []
		cfg.limitsNavigationsToAppBoundDomains = config.appBound
		#if os(iOS)
		cfg.allowsInlineMediaPlayback = true
		cfg.dataDetectorTypes = []
		#endif
		let proxy = MessageProxy()
		cfg.userContentController.add(proxy, name: Bridge.handlerName)
		cfg.userContentController.addUserScript(WKUserScript(source: Bridge.script(version: version), injectionTime: .atDocumentStart, forMainFrameOnly: true))
		webView = WKWebView(frame: .zero, configuration: cfg)
		super.init()
		proxy.target = self
		webView.navigationDelegate = self
		webView.uiDelegate = self
		webView.allowsBackForwardNavigationGestures = false
		webView.allowsLinkPreview = false
		#if DEBUG
		if #available(iOS 16.4, macOS 13.3, *) { webView.isInspectable = true }
		#endif
	}

	/// 载入游戏。已经能用时不重复载入
	public func start() {
		guard webView.url == nil, !webView.isLoading else { return }
		// 上次没清掉的导出文件（分享面板开着时 app 被关掉）：这时不可能有进行中的下载
		try? FileManager.default.removeItem(at: Self.downloadsDir)
		phase = .loading
		webView.load(URLRequest(url: config.startURL))
	}

	/// 失败后重试
	public func retry() {
		phase = everLoaded ? .ready : .loading
		if webView.url == nil { webView.load(URLRequest(url: config.startURL)) } else { webView.reload() }
	}

	/// 网络恢复了：只有停在失败画面时才自动重试
	public func networkBecameAvailable() {
		if case .failed = phase { retry() }
	}

	// MARK: - 内部

	fileprivate func failed(_ error: Error) {
		let e = error as NSError
		// 被新的跳转顶掉、或者改成下载了：不是真的失败
		if e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }
		if e.domain == "WebKitErrorDomain" && e.code == 102 { return }
		guard !everLoaded else { return }
		phase = .failed(Self.describe(e))
	}

	public static func describe(_ e: NSError) -> String {
		if e.domain == NSURLErrorDomain {
			switch e.code {
			case NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost, NSURLErrorDataNotAllowed, NSURLErrorInternationalRoamingOff:
				return "现在没有网络。连上网以后会自动重试。"
			case NSURLErrorTimedOut:
				return "连接超时了。网络可能不太稳，再试一次。"
			case NSURLErrorCannotFindHost, NSURLErrorCannotConnectToHost, NSURLErrorDNSLookupFailed:
				return "连不上服务器。过一会儿再试。"
			default: break
			}
		}
		return "页面没能打开（\(e.code)）。再试一次。"
	}

	fileprivate func handle(message body: Any?, frame: WKFrameInfo) {
		// 只认游戏页面主框架发来的
		guard trusted(frame) else { return }
		if let kind = Bridge.haptic(fromMessage: body) { host?.haptic(kind) }
	}

	private func request(for action: WKNavigationAction) -> LinkRequest {
		LinkRequest(url: action.request.url, mainFrame: action.targetFrame?.isMainFrame ?? false, newWindow: action.targetFrame == nil, wantsDownload: action.shouldPerformDownload)
	}

	/// 游戏页面的主框架：https、游戏的主机、默认端口。对话框和震动消息只认它，别的框架弹不出对话框、也震不了
	private func trusted(_ frame: WKFrameInfo) -> Bool {
		let o = frame.securityOrigin
		return frame.isMainFrame && o.protocol == "https" && o.host.lowercased() == config.host && (o.port == 0 || o.port == 443)
	}

	/// 第一次载入的主框架跳转被自己的规则拦下了（比如起始地址被重定向到游戏范围之外）：不会再有别的回调来改状态，
	/// 这里直接进失败画面，不然启动画面会一直转
	private func firstLoadBlocked(_ action: WKNavigationAction) {
		if !everLoaded, action.targetFrame?.isMainFrame == true, action.navigationType == .other { phase = .failed("页面没能打开。再试一次。") }
	}
}

// MARK: - 跳转

extension GameWebController: WKNavigationDelegate {
	public func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
		switch LinkPolicy.decide(request(for: navigationAction), config: config) {
		case .allow:
			decisionHandler(.allow)
		case .download:
			decisionHandler(.download)
		case .loadHere(let url):
			decisionHandler(.cancel)
			webView.load(URLRequest(url: url))
		case .external(let url):
			decisionHandler(.cancel)
			// 只有用户点出来的才交给系统：页面自己跳的（脚本、重定向）不拉起别的 app
			if navigationAction.navigationType == .linkActivated || navigationAction.targetFrame == nil { host?.openExternal(url) }
			firstLoadBlocked(navigationAction)
		case .cancel:
			decisionHandler(.cancel)
			firstLoadBlocked(navigationAction)
		}
	}

	public func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
		// 服务器出错：不把错误页画出来。页面还没画出来过就进重试画面；已经在玩的保留原来的页面
		if LinkPolicy.isServerError(status: (navigationResponse.response as? HTTPURLResponse)?.statusCode, mainFrame: navigationResponse.isForMainFrame) {
			decisionHandler(.cancel)
			// 取消后回调的是「载入被中断」（102），failed() 会当成不是真的失败：所以在这里自己改状态
			if !everLoaded { phase = .failed("服务器暂时打不开。过一会儿再试。") }
			return
		}
		// 显示不了的类型（比如直接点开一个 json 文件）：游戏范围内的当下载，别的不理
		if navigationResponse.isForMainFrame, !navigationResponse.canShowMIMEType {
			let inside = navigationResponse.response.url.map(config.inScope) ?? false
			decisionHandler(inside ? .download : .cancel)
			return
		}
		decisionHandler(.allow)
	}

	public func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
		download.delegate = self
	}

	public func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
		download.delegate = self
	}

	public func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
		everLoaded = true
		crashReloads = 0
		phase = .ready
	}

	public func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
		failed(error)
	}

	public func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
		failed(error)
	}

	public func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
		// 系统内存紧张时会杀掉网页进程，留下一张白页：重新载入（存档在服务器和 localStorage，不会丢）
		guard crashReloads < Self.maxCrashReloads else {
			everLoaded = false
			phase = .failed("页面意外关掉了。再试一次。")
			return
		}
		crashReloads += 1
		// 原来的页面已经没了：盖回启动画面再重载。重载失败会进重试画面，网络恢复时自己再试（不改的话会停在一张空白页上）
		everLoaded = false
		phase = .loading
		if webView.url == nil { webView.load(URLRequest(url: config.startURL)) } else { webView.reload() }
	}
}

// MARK: - 对话框和新窗口

extension GameWebController: WKUIDelegate {
	// 这三个的 completionHandler 必须恰好调一次，不调的话 WebKit 会直接抛异常

	public func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
		guard trusted(frame), let host else { completionHandler(); return }
		Task { @MainActor in
			await host.alert(message: message)
			completionHandler()
		}
	}

	public func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
		// 没法问的时候一律当「取消」：确认框后面都是花钱、退租、删号这样的事
		guard trusted(frame), let host else { completionHandler(false); return }
		Task { @MainActor in
			completionHandler(await host.confirm(message: message))
		}
	}

	public func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
		guard trusted(frame), let host else { completionHandler(nil); return }
		Task { @MainActor in
			completionHandler(await host.prompt(message: prompt, defaultText: defaultText))
		}
	}

	public func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
		// 不开第二个窗口。正常情况下 decidePolicyFor 已经处理过新窗口的跳转，这里是兜底
		switch LinkPolicy.decide(request(for: navigationAction), config: config) {
		case .loadHere(let url): webView.load(URLRequest(url: url))
		case .external(let url): host?.openExternal(url)
		default: break
		}
		return nil
	}

	@available(iOS 15.0, macOS 12.0, *)
	public func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
		// 游戏不用相机和麦克风
		decisionHandler(.deny)
	}
}

// MARK: - 下载（导出存档、分享图）

extension GameWebController: WKDownloadDelegate {
	public func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
		// 每次下载放进自己的临时目录：WebKit 不覆盖已有的文件，同名会失败
		let dir = Self.downloadsDir.appendingPathComponent(UUID().uuidString, isDirectory: true)
		do { try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true) } catch { completionHandler(nil); return }
		let dest = dir.appendingPathComponent(LinkPolicy.safeFilename(suggestedFilename), isDirectory: false)
		downloads[ObjectIdentifier(download)] = dest
		completionHandler(dest)
	}

	public func downloadDidFinish(_ download: WKDownload) {
		guard let dest = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
		// 没人接手就删掉，不把存档留在临时目录里
		if let host { host.share(file: dest) } else { try? FileManager.default.removeItem(at: dest.deletingLastPathComponent()) }
	}

	public func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
		if let dest = downloads.removeValue(forKey: ObjectIdentifier(download)) {
			try? FileManager.default.removeItem(at: dest.deletingLastPathComponent())
		}
	}
}

// MARK: - 网页发来的消息

/// 消息通道会强引用它的处理者：隔一层弱引用，免得控制器永远放不掉
private final class MessageProxy: NSObject, WKScriptMessageHandler {
	weak var target: GameWebController?

	func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
		let body = message.body
		let frame = message.frameInfo
		MainActor.assumeIsolated { target?.handle(message: body, frame: frame) }
	}
}
