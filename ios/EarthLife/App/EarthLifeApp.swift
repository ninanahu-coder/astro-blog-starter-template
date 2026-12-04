import EarthKit
import Network
import SwiftUI

/// 「地球人生」iOS 外壳：一个全屏的网页容器载入线上的游戏，原生补上启动画面、对话框、震动、分享和断网重试。
/// 游戏的界面和规则都在网页里（服务器结算），改游戏不用重新上架。
@main
struct EarthLifeApp: App {
	@StateObject private var model = AppModel()

	var body: some Scene {
		WindowGroup {
			RootView(web: model.web)
				.onAppear { model.start() }
		}
	}
}

/// app 活着的时候一直在的东西：网页容器、原生宿主、网络监视
@MainActor
final class AppModel: ObservableObject {
	let web: GameWebController
	private let host = IOSHost()
	private let monitor = NWPathMonitor()
	private var started = false

	init() {
		let info = Bundle.main.infoDictionary
		let version = (info?["CFBundleShortVersionString"] as? String) ?? "1.0"
		web = GameWebController(config: AppConfig.fromInfo(info), version: version)
		web.host = host
	}

	func start() {
		guard !started else { return }
		started = true
		web.start()
		// 断网时停在重试画面；网络一恢复就自己再试，不用玩家点
		monitor.pathUpdateHandler = { [weak self] path in
			guard path.status == .satisfied else { return }
			Task { @MainActor in self?.web.networkBecameAvailable() }
		}
		monitor.start(queue: DispatchQueue(label: "earth.network"))
	}

	deinit { monitor.cancel() }
}
