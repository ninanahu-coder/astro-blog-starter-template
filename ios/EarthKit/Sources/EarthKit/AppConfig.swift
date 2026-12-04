import Foundation

/// 外壳载入哪个网页、哪些地址算「游戏里面」。
/// 只接受 https；`scopePath` 以 `/` 结尾（和网页版 manifest 的 scope 一样是 `/earth/`）。
public struct AppConfig: Equatable, Sendable {
	/// 打开 app 时载入的地址
	public let startURL: URL
	/// 小写的主机名
	public let host: String
	/// 游戏的路径范围，以 `/` 开头和结尾
	public let scopePath: String
	/// 是否按「应用绑定域名」运行（Info.plist 的 WKAppBoundDomains）。iOS 上开着 Service Worker 才可用；macOS 上的命令行检查关掉
	public let appBound: Bool

	public init?(start: String, appBound: Bool = true) {
		guard let comps = URLComponents(string: start.trimmingCharacters(in: .whitespacesAndNewlines)),
			comps.scheme?.lowercased() == "https",
			let host = comps.host?.lowercased(), !host.isEmpty,
			comps.user == nil, comps.password == nil,
			comps.port == nil || comps.port == 443,
			comps.path.hasPrefix("/"), comps.path.hasSuffix("/"), comps.path == comps.percentEncodedPath, !comps.path.contains(".."),
			comps.query == nil, comps.fragment == nil,
			let url = comps.url
		else { return nil }
		self.startURL = url
		self.host = host
		self.scopePath = comps.path
		self.appBound = appBound
	}

	/// 线上版：和 Info.plist 的 WKAppBoundDomains 里那个域名必须是同一个
	public static let productionStart = "https://astro-blog-starter-template.teluoke.workers.dev/earth/"

	/// 从 Info.plist 读（键 `EarthStartURL`、`EarthAppBound`）；没写或写错了用线上版
	public static func fromInfo(_ info: [String: Any]?) -> AppConfig {
		let bound = (info?["EarthAppBound"] as? Bool) ?? true
		if let s = info?["EarthStartURL"] as? String, let c = AppConfig(start: s, appBound: bound) { return c }
		return AppConfig(start: productionStart, appBound: bound)!
	}

	/// 这个地址是不是游戏里面的页面：https、同一个主机、路径在范围内（`/earth` 本身也算）
	public func inScope(_ url: URL) -> Bool {
		guard let comps = URLComponents(url: url, resolvingAgainstBaseURL: true),
			comps.scheme?.lowercased() == "https",
			comps.host?.lowercased() == host,
			comps.user == nil, comps.password == nil,
			comps.port == nil || comps.port == 443
		else { return false }
		// 用没解码的路径比：浏览器不把 %2F 当分隔符，/earth%2Fx 和 /earth/..%2Fother 实际不在 /earth/ 下面。
		// 带编码过的分隔符、反斜杠、点段的一律不算（正常的游戏地址里没有这些）
		let path = comps.percentEncodedPath
		let lower = path.lowercased()
		if lower.contains("%2f") || lower.contains("%5c") || lower.contains("%2e") || path.contains("\\") { return false }
		if path.split(separator: "/", omittingEmptySubsequences: false).contains(where: { $0 == ".." || $0 == "." }) { return false }
		return path.hasPrefix(scopePath) || path + "/" == scopePath
	}
}
