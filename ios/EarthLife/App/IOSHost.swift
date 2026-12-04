import EarthKit
import SafariServices
import UIKit

/// 网页容器要原生做的事，在 iPhone 上怎么做：系统样式的对话框、应用内的 Safari、系统分享面板、震动
@MainActor
final class IOSHost: ShellHost {
	private let appName = "地球人生"

	// MARK: 对话框

	func alert(message: String) async {
		guard let from = presenter() else { return }
		await withCheckedContinuation { (k: CheckedContinuation<Void, Never>) in
			let a = UIAlertController(title: appName, message: message, preferredStyle: .alert)
			a.addAction(UIAlertAction(title: "知道了", style: .default) { _ in k.resume() })
			from.present(a, animated: true)
		}
	}

	func confirm(message: String) async -> Bool {
		// 弹不出来就当取消：确认框后面都是花钱、退租、删号这样的事
		guard let from = presenter() else { return false }
		return await withCheckedContinuation { (k: CheckedContinuation<Bool, Never>) in
			let a = UIAlertController(title: appName, message: message, preferredStyle: .alert)
			a.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in k.resume(returning: false) })
			a.addAction(UIAlertAction(title: "确定", style: .default) { _ in k.resume(returning: true) })
			from.present(a, animated: true)
		}
	}

	func prompt(message: String, defaultText: String?) async -> String? {
		guard let from = presenter() else { return nil }
		return await withCheckedContinuation { (k: CheckedContinuation<String?, Never>) in
			let a = UIAlertController(title: appName, message: message, preferredStyle: .alert)
			a.addTextField { field in
				field.text = defaultText
				field.clearButtonMode = .whileEditing
				field.autocorrectionType = .no
			}
			a.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in k.resume(returning: nil) })
			a.addAction(UIAlertAction(title: "确定", style: .default) { [weak a] _ in k.resume(returning: a?.textFields?.first?.text ?? "") })
			from.present(a, animated: true)
		}
	}

	// MARK: 外链

	func openExternal(_ url: URL) {
		let scheme = url.scheme?.lowercased()
		if scheme == "https" || scheme == "http" {
			// 资料来源、法规原文：在 app 里用 Safari 打开，看完点「完成」就回到游戏
			guard let from = presenter() else { UIApplication.shared.open(url); return }
			let safari = SFSafariViewController(url: url)
			safari.dismissButtonStyle = .done
			from.present(safari, animated: true)
		} else {
			UIApplication.shared.open(url)
		}
	}

	// MARK: 导出的文件

	func share(file: URL) { share(file: file, attempt: 0) }

	/// 下载是异步完成的：这时屏幕上可能正好有对话框（网页紧接着弹的提示、系统的定位询问）。等它关了再弹，不把刚导出的文件丢掉
	private func share(file: URL, attempt: Int) {
		let cleanup = { _ = try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
		guard let from = presenter() else {
			guard attempt < 20 else { cleanup(); return }
			DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
				if let self { self.share(file: file, attempt: attempt + 1) } else { cleanup() }
			}
			return
		}
		let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
		// 分享面板关掉后把临时文件删了（存到「文件」的是另一份）
		sheet.completionWithItemsHandler = { _, _, _, _ in cleanup() }
		// iPad 上分享面板是气泡，必须说明从哪冒出来
		if let pop = sheet.popoverPresentationController {
			pop.sourceView = from.view
			pop.sourceRect = CGRect(x: from.view.bounds.midX, y: from.view.bounds.midY, width: 0, height: 0)
			pop.permittedArrowDirections = []
		}
		from.present(sheet, animated: true)
	}

	// MARK: 震动

	func haptic(_ kind: HapticKind) {
		switch kind {
		case .light: UIImpactFeedbackGenerator(style: .light).impactOccurred()
		case .medium: UIImpactFeedbackGenerator(style: .medium).impactOccurred()
		case .failure: UINotificationFeedbackGenerator().notificationOccurred(.error)
		}
	}

	// MARK: 从哪弹

	/// 最上面那个能弹东西的界面。已经有对话框开着（玩家连点了两下）时返回 nil，调用方按「取消」处理
	private func presenter() -> UIViewController? {
		let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
		let scene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
		guard var top = scene?.keyWindow?.rootViewController ?? scene?.windows.first?.rootViewController else { return nil }
		while let next = top.presentedViewController {
			if next.isBeingDismissed { break }
			if next is UIAlertController { return nil }
			top = next
		}
		return top
	}
}
