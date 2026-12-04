// iOS 外壳（ios/，说明见 ios/README.md）和网页版要对得上的几处。这里只读文件核对，不编译 Swift：
// Swift 那边的检查是 `npm run ios:check`（要 macOS 的命令行工具，CI 上没有）
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const plist = read('ios/EarthLife/Resources/Info.plist');
/** 取 Info.plist 里某个键后面的那个值（字符串，或数组里的字符串） */
const str = (key: string) => new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist)?.[1];
const arr = (key: string) => [...(new RegExp(`<key>${key}</key>\\s*<array>([\\s\\S]*?)</array>`).exec(plist)?.[1] ?? '').matchAll(/<string>([^<]*)<\/string>/g)].map((m) => m[1]);

test('iOS 外壳：起始地址、应用绑定域名、代码里的线上地址是同一个，而且就是网页版的范围', () => {
	const start = str('EarthStartURL')!;
	const u = new URL(start);
	assert.equal(u.protocol, 'https:');
	const manifest = JSON.parse(read('public/earth/manifest.webmanifest'));
	assert.equal(u.pathname, manifest.scope, '起始路径 = 网页版 manifest 的 scope');
	assert.equal(u.pathname, manifest.start_url);
	assert.deepEqual(arr('WKAppBoundDomains'), [u.hostname], '应用绑定域名只有游戏那一个，而且和起始地址同一个主机（不一样的话页面打不开）');
	const cfg = read('ios/EarthKit/Sources/EarthKit/AppConfig.swift');
	assert.equal(/public static let productionStart = "([^"]+)"/.exec(cfg)?.[1], start, 'AppConfig.productionStart');
	assert.match(plist, /<key>EarthAppBound<\/key>\s*<true\/>/);
});

test('iOS 外壳：网页用到的能力，外壳都接了——确认框和输入框、震动、下载、定位说明', () => {
	const page = read('src/pages/earth.astro');
	const web = read('ios/EarthKit/Sources/EarthKit/GameWebController.swift');
	const bridge = read('ios/EarthKit/Sources/EarthKit/Bridge.swift');
	// 网页还在用这些：哪天不用了这条会提醒可以删外壳里对应的部分；用着就必须有人接
	assert.ok((page.match(/\bconfirm\(/g) ?? []).length > 0 && web.includes('runJavaScriptConfirmPanelWithMessage'), 'confirm()');
	assert.ok((page.match(/\bprompt\(/g) ?? []).length > 0 && web.includes('runJavaScriptTextInputPanelWithPrompt'), 'prompt()');
	assert.ok(web.includes('runJavaScriptAlertPanelWithMessage'));
	assert.match(page, /vibrate\?\.\(p\)/, '网页用可选调用的 navigator.vibrate：外壳补上它就会震');
	assert.match(bridge, /Object\.defineProperty\(Navigator\.prototype, 'vibrate'/);
	assert.match(page, /a\.download = /, '导出走 a[download]');
	assert.ok(web.includes('WKDownloadDelegate') && web.includes('shouldPerformDownload'));
	assert.ok(page.includes('geolocation'));
	assert.ok((str('NSLocationWhenInUseUsageDescription') ?? '').length >= 10, '用了定位就要有用途说明，否则系统直接拒绝');
	// 没用到的权限不声明
	for (const k of ['NSCameraUsageDescription', 'NSMicrophoneUsageDescription', 'NSLocationAlwaysAndWhenInUseUsageDescription', 'NSUserTrackingUsageDescription']) assert.ok(!plist.includes(k), `不该声明 ${k}`);
	assert.ok(!/getUserMedia/.test(page), '网页不用相机和麦克风（用了的话外壳现在是一律拒绝）');
});

test('iOS 外壳：启动画面的底色和网页一样；图标和标志都在；工程里有每个源文件', () => {
	const page = read('src/pages/earth.astro');
	const color = JSON.parse(read('ios/EarthLife/Resources/Assets.xcassets/LaunchBackground.colorset/Contents.json'));
	const hex = (c: { color: { components: Record<string, string> } }) => '#' + ['red', 'green', 'blue'].map((k) => c.color.components[k].replace('0x', '').toLowerCase()).join('');
	const light = /<meta name="theme-color" content="(#[0-9a-f]{6})" media="\(prefers-color-scheme: light\)"/.exec(page)![1];
	const dark = /<meta name="theme-color" content="(#[0-9a-f]{6})" media="\(prefers-color-scheme: dark\)"/.exec(page)![1];
	assert.equal(hex(color.colors[0]), light, '浅色底');
	assert.equal(hex(color.colors[1]), dark, '深色底');
	assert.equal(color.colors[1].appearances[0].value, 'dark');
	assert.equal(str('UIColorName'), 'LaunchBackground');
	assert.equal(str('UIImageName'), 'LaunchLogo');
	const dir = (p: string) => readdirSync(new URL('../../' + p, import.meta.url));
	for (const [d, c] of [['AppIcon.appiconset', 'images'], ['LaunchLogo.imageset', 'images']] as const) {
		const j = JSON.parse(read(`ios/EarthLife/Resources/Assets.xcassets/${d}/Contents.json`));
		for (const im of j[c]) if (im.filename) assert.ok(dir(`ios/EarthLife/Resources/Assets.xcassets/${d}`).includes(im.filename), `${d} 缺 ${im.filename}`);
	}
	const proj = read('ios/EarthLife.xcodeproj/project.pbxproj');
	for (const f of dir('ios/EarthLife/App')) assert.ok(proj.includes(`/* ${f} in Sources */`), `工程里没有 ${f}：加了文件要重新跑 xcodegen`);
	for (const f of ['Assets.xcassets in Resources', 'PrivacyInfo.xcprivacy in Resources', 'EarthKit in Frameworks']) assert.ok(proj.includes(f), `工程缺 ${f}`);
	assert.ok(!proj.includes('Info.plist in Resources'), 'Info.plist 不当资源拷进去');
	assert.match(proj, /IPHONEOS_DEPLOYMENT_TARGET = 16\.0;/);
	assert.match(read('ios/EarthKit/Package.swift'), /\.iOS\(\.v16\)/, '包和工程的最低系统版本一致');
});
