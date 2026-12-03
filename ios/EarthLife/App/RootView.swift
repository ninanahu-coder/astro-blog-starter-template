import EarthKit
import SwiftUI
import WebKit

/// 整个 app 只有这一屏：网页容器铺满（刘海和底部横条由网页自己用 safe-area 留白），上面按情况盖启动画面或重试画面
struct RootView: View {
	@ObservedObject var web: GameWebController
	@Environment(\.accessibilityReduceMotion) private var reduceMotion

	var body: some View {
		ZStack {
			Color("LaunchBackground").ignoresSafeArea()
			GameWebView(webView: web.webView)
				.ignoresSafeArea()
				// 没画出来之前不让读屏和手指碰到空白的网页
				.opacity(web.phase == .ready ? 1 : 0)
				.accessibilityHidden(web.phase != .ready)
			switch web.phase {
			case .loading:
				LaunchOverlay()
					.transition(.opacity)
			case .failed(let message):
				FailedView(message: message) { web.retry() }
					.transition(.opacity)
			case .ready:
				EmptyView()
			}
		}
		.animation(reduceMotion ? nil : .easeOut(duration: 0.25), value: web.phase)
	}
}

/// 把 WKWebView 放进 SwiftUI。网页容器由 GameWebController 建好并一直持有，这里只负责摆进去
struct GameWebView: UIViewRepresentable {
	let webView: WKWebView

	func makeUIView(context: Context) -> WKWebView {
		let bg = UIColor(named: "LaunchBackground") ?? .systemBackground
		// 网页用 viewport-fit=cover 自己处理安全区：不让系统再加一层内边距
		webView.scrollView.contentInsetAdjustmentBehavior = .never
		// 网页画出来之前、以及拉过头露出来的地方，都是和游戏一样的底色，不闪白
		webView.isOpaque = false
		webView.backgroundColor = bg
		webView.scrollView.backgroundColor = bg
		webView.underPageBackgroundColor = bg
		return webView
	}

	func updateUIView(_ uiView: WKWebView, context: Context) {}
}

/// 和系统启动画面一样的样子，多一个转圈：冷启动到网页画出来之间不换画面
private struct LaunchOverlay: View {
	var body: some View {
		VStack(spacing: 20) {
			Image("LaunchLogo")
				.resizable()
				.frame(width: 120, height: 120)
				.accessibilityHidden(true)
			ProgressView()
				.accessibilityLabel("正在打开地球人生")
		}
		.frame(maxWidth: .infinity, maxHeight: .infinity)
		.background(Color("LaunchBackground").ignoresSafeArea())
	}
}

/// 第一次载入失败：说清楚怎么了，给一个重试。网络恢复时会自己再试
private struct FailedView: View {
	let message: String
	let retry: () -> Void

	var body: some View {
		VStack(spacing: 16) {
			Image("LaunchLogo")
				.resizable()
				.frame(width: 88, height: 88)
				.accessibilityHidden(true)
			Text("打不开地球人生")
				.font(.title3.weight(.semibold))
			Text(message)
				.font(.body)
				.foregroundStyle(.secondary)
				.multilineTextAlignment(.center)
			Button("再试一次", action: retry)
				.buttonStyle(.borderedProminent)
				.controlSize(.large)
				.padding(.top, 4)
		}
		.padding(32)
		.frame(maxWidth: .infinity, maxHeight: .infinity)
		.background(Color("LaunchBackground").ignoresSafeArea())
	}
}
