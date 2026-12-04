import Foundation

/// 震动的样子。网页版用 `navigator.vibrate`：做成了轻震一下，没做成震两下（iPhone 的浏览器没有这个接口，外壳补上）
public enum HapticKind: Equatable, Sendable {
	/// 轻点一下（做成了、切换开关）
	case light
	/// 稍重的一下
	case medium
	/// 连着两下：没做成
	case failure
}

public enum Bridge {
	/// 注入网页的消息通道名
	public static let handlerName = "earthShell"
	/// 一次震动样式最多看几段
	static let maxSegments = 16

	/// 把 `navigator.vibrate` 的参数（毫秒，或「震、停、震……」的数组）换成原生的震动样式。
	/// 0、空数组（取消震动）和看不懂的东西返回 nil
	public static func haptic(fromPattern raw: Any?) -> HapticKind? {
		let nums: [Double]
		if let n = raw as? NSNumber { nums = [n.doubleValue] }
		else if let a = raw as? [Any] {
			guard a.count <= maxSegments else { return nil }
			var out: [Double] = []
			for x in a { guard let n = x as? NSNumber else { return nil }; out.append(n.doubleValue) }
			nums = out
		} else { return nil }
		guard nums.allSatisfy({ $0.isFinite && $0 >= 0 && $0 <= 10_000 }) else { return nil }
		// 偶数位是震，奇数位是停
		let buzzes = nums.enumerated().filter { $0.offset % 2 == 0 && $0.element > 0 }.map(\.element)
		guard let first = buzzes.first else { return nil }
		if buzzes.count >= 2 { return .failure }
		return first <= 30 ? .light : .medium
	}

	/// 网页发来的消息里取出震动样式：`{ t: "vibrate", p: [..] }`
	public static func haptic(fromMessage body: Any?) -> HapticKind? {
		guard let d = body as? [String: Any], d["t"] as? String == "vibrate" else { return nil }
		return haptic(fromPattern: d["p"])
	}

	/// 在网页开始载入时注入的脚本（只进主框架）：
	/// - 留一个 `window.__earthShell` 标记，网页以后想知道自己在 app 里可以看它
	/// - 补上 `navigator.vibrate`，把样式发给原生去震
	/// 不读、不改网页的任何数据
	public static func script(version: String) -> String {
		let v = version.unicodeScalars.filter { ($0.value >= 0x30 && $0.value <= 0x39) || $0 == "." }.map(String.init).joined()
		return """
		(function () {
			if (window.__earthShell) return;
			var h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.\(handlerName);
			if (!h) return;
			try { Object.defineProperty(window, '__earthShell', { value: Object.freeze({ platform: 'ios', version: '\(v)' }) }); } catch (e) {}
			var vibrate = function (p) {
				try {
					var list = Array.isArray(p) ? p.slice(0, \(maxSegments)) : [p];
					for (var i = 0; i < list.length; i++) { list[i] = Number(list[i]); if (!isFinite(list[i]) || list[i] < 0) return false; }
					h.postMessage({ t: 'vibrate', p: list });
					return true;
				} catch (e) { return false; }
			};
			try { Object.defineProperty(Navigator.prototype, 'vibrate', { configurable: true, writable: true, value: vibrate }); } catch (e) {}
		})();
		"""
	}
}
