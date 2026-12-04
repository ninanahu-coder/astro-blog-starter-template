import Foundation

/// 一次跳转该怎么处理
public enum LinkDecision: Equatable, Sendable {
	/// 就在这个网页容器里打开
	case allow
	/// 不在容器里打开，改在容器里载入这个地址（新窗口打开的游戏内链接）
	case loadHere(URL)
	/// 交给系统（Safari、邮件、电话）
	case external(URL)
	/// 当成文件下载（导出存档、分享图）
	case download
	/// 不理
	case cancel
}

/// 一次跳转的要点（从 WKNavigationAction 里取出来，方便单独检查）
public struct LinkRequest: Equatable, Sendable {
	public var url: URL?
	/// 目标是主框架。新窗口（target=_blank、window.open）没有目标框架，这时填 false 并把 `newWindow` 设为 true
	public var mainFrame: Bool
	public var newWindow: Bool
	/// 网页要求下载（a[download]）
	public var wantsDownload: Bool

	public init(url: URL?, mainFrame: Bool, newWindow: Bool = false, wantsDownload: Bool = false) {
		self.url = url
		self.mainFrame = mainFrame
		self.newWindow = newWindow
		self.wantsDownload = wantsDownload
	}
}

public enum LinkPolicy {
	/// 交给系统打开的非网页协议
	static let systemSchemes: Set<String> = ["mailto", "tel", "sms"]

	/// 规则：
	/// - 游戏范围内的 https 页面留在容器里；新窗口打开的改成在容器里载入
	/// - 别的 http(s) 地址（资料来源、法规原文、站内的其他页面）一律交给 Safari
	/// - 下载只认网页自己生成的 blob / data，和游戏范围内的文件
	/// - javascript:、file:、别的 app 的协议都不理：网页里的链接不能用来拉起别的 app
	public static func decide(_ r: LinkRequest, config: AppConfig) -> LinkDecision {
		guard let url = r.url, let scheme = url.scheme?.lowercased() else { return .cancel }

		if scheme == "blob" || scheme == "data" {
			if r.wantsDownload { return .download }
			// 子框架里显示 blob / data 没问题；主框架或新窗口直接打开它只可能是在下载
			if !r.mainFrame && !r.newWindow { return .allow }
			return scheme == "blob" ? .download : .cancel
		}
		if scheme == "about" {
			// about:blank、about:srcdoc 只给子框架和页面自己用
			return r.newWindow ? .cancel : .allow
		}
		if scheme == "https" || scheme == "http" {
			let inside = scheme == "https" && config.inScope(url)
			if r.wantsDownload { return inside ? .download : .external(url) }
			if r.newWindow { return inside ? .loadHere(url) : .external(url) }
			if r.mainFrame { return inside ? .allow : .external(url) }
			// 子框架：只放行 https（页面本身没有内嵌框架，留着是为了不把第三方组件弄坏）
			return scheme == "https" ? .allow : .cancel
		}
		if systemSchemes.contains(scheme) {
			// 只在用户点了主框架或新窗口的链接时交给系统；子框架不行
			return r.mainFrame || r.newWindow ? .external(url) : .cancel
		}
		return .cancel
	}

	/// 主框架收到的响应是不是服务器出错（4xx / 5xx）：是的话不显示那张错误页，改成重试画面。
	/// 不拦的话 WebKit 会把带正文的错误页当普通页面画出来，全屏、没有刷新，玩家只能杀掉 app
	public static func isServerError(status: Int?, mainFrame: Bool) -> Bool {
		guard mainFrame, let status else { return false }
		return status >= 400
	}

	/// 下载下来的文件叫什么：只留文件名本身，去掉路径和控制字符，太长就截断，空的给个默认名
	public static func safeFilename(_ suggested: String) -> String {
		let last = suggested.replacingOccurrences(of: "\\", with: "/").split(separator: "/").last.map(String.init) ?? ""
		let cleaned = String(last.unicodeScalars.filter { $0.value >= 0x20 && $0.value != 0x7F && $0 != ":" }.map(Character.init))
			.trimmingCharacters(in: CharacterSet(charactersIn: ". ").union(.whitespacesAndNewlines))
		if cleaned.isEmpty { return "earth-download" }
		if cleaned.count <= 80 { return cleaned }
		let ext = (cleaned as NSString).pathExtension
		let stem = String((cleaned as NSString).deletingPathExtension.prefix(60))
		return ext.isEmpty || ext.count > 10 ? stem : stem + "." + ext
	}
}
