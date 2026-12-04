// swift-tools-version:5.9
// 「地球人生」iOS 外壳里不依赖 UIKit 的部分：配置、链接去向、震动样式、网页容器的各个代理。
// 放成一个包有两个原因：iOS 工程直接引用它；没有 Xcode 的机器上也能用命令行在 macOS 上编译、跑检查（见 ../README.md）。
import PackageDescription

let package = Package(
	name: "EarthKit",
	platforms: [.iOS(.v16), .macOS(.v13)],
	products: [
		.library(name: "EarthKit", targets: ["EarthKit"]),
	],
	targets: [
		.target(name: "EarthKit"),
		// 命令行检查：纯逻辑的用例 + 真的开一个 WKWebView 验证代理（只在 macOS 上跑，不进 iOS 工程）
		.executableTarget(name: "earth-smoke", dependencies: ["EarthKit"]),
	]
)
