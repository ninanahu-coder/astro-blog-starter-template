// 地点留言板的文字规则（纯函数）：服务端发帖前检查，界面用同一套提示。
// 只留一句短话：去掉控制字符和多余空白，不许带网址、联系方式（长串数字、@ 账号），防止拿来打广告或泄露隐私。

export const NOTE_MAX = 60;
export const NOTES_PER_LOC = 20; // 每个地点只留最近 20 条
export const NOTES_PER_DAY = 3; // 每人每个现实日最多留 3 条，同一个地点一天一条
export const NOTES_LOC_DAY = 10; // 每个地点每个现实日最多新增 10 条，防止一批新号把留言板刷掉

/**
 * 展示用清洗（名字、聊天、留言共用）：去掉控制符、软连字符、零宽空格、文字方向控制符、看不见的填充符。
 * 故意保留 U+200C / U+200D（零宽连接符：组合表情、波斯语等文字要用）和 U+FE0F（表情变体选择符）：
 * 它们拆不开检测，因为检测用的是 stripForDetect 的副本；全是这类字符的「空白」内容由 hasVisible 拦。
 * 码位写成数字表再拼正则，文件里不出现字面的不可见字符，测试按表逐个核对。
 */
export const DISPLAY_STRIP_RANGES: [number, number][] = [
	[0x00, 0x1f], [0x7f, 0x9f], // 控制符
	[0xad, 0xad], // 软连字符
	[0x61c, 0x61c], [0x200e, 0x200f], [0x202a, 0x202e], [0x2066, 0x2069], // 文字方向控制符
	[0x180e, 0x180e], [0x200b, 0x200b], [0x2060, 0x2065], [0xfeff, 0xfeff], // 零宽空格类
	[0x115f, 0x1160], [0x2800, 0x2800], [0x3164, 0x3164], [0xffa0, 0xffa0], [0xfffc, 0xfffc], [0x1d159, 0x1d159], // 看不见的填充符（韩文填充符、盲文空白、对象替换符、音乐空符头）
];
const INVISIBLE_FILLERS: [number, number][] = [[0x115f, 0x1160], [0x2800, 0x2800], [0x3164, 0x3164], [0xffa0, 0xffa0], [0xfffc, 0xfffc], [0x1d159, 0x1d159]];
const classOf = (ranges: [number, number][]) => ranges.map(([a, b]) => `\\u{${a.toString(16)}}-\\u{${b.toString(16)}}`).join('');
const DISPLAY_STRIP = new RegExp(`[${classOf(DISPLAY_STRIP_RANGES)}]`, 'gu');
export function stripForDisplay(s: string): string {
	return s.replace(DISPLAY_STRIP, '');
}

/**
 * 检测用副本：全角转半角、带重音的字母拆开（NFKD）后，去掉所有格式符（Cf：零宽、方向控制、标签字符）、组合符（Mn / Me：含键帽 U+20E3、
 * 组合用字形连接符 U+034F）、变体选择符、看不见的填充符和非空白控制符。只用来判断，不拿去展示。
 */
const DETECT_STRIP = new RegExp(`[\\p{Cf}\\p{Mn}\\p{Me}${classOf([[0x00, 0x08], [0x0e, 0x1f], [0x7f, 0x9f], [0xfe00, 0xfe0f], [0xe0000, 0xe007f], [0xe0100, 0xe01ef], ...INVISIBLE_FILLERS])}]`, 'gu');
export function stripForDetect(s: string): string {
	// 用 NFKD 而不是 NFKC：NFKC 会把「w + 组合重音」合成一个带重音的字母，组合符就删不掉了；NFKD 拆开后一并去掉
	return s.normalize('NFKD').replace(DETECT_STRIP, '');
}

/** 去掉不可见字符和空白后还有没有能看见的字（防止用零宽连接符、变体选择符拼出空白名字、空白消息） */
export function hasVisible(s: string): boolean {
	return stripForDetect(s).replace(/\s/g, '') !== '';
}

/**
 * 在线频道的聊天清洗：去不可见字符、去首尾空白、截长，再过联系方式检测。
 * 空消息返回 { text: '' }（调用方直接丢弃），不合规返回 { error }。
 */
export function cleanChat(raw: unknown, max: number): { text: string } | { error: string } {
	const text = stripForDisplay(String(raw ?? '')).trim().slice(0, max);
	if (!hasVisible(text)) return { text: '' };
	const why = contactError(text);
	return why ? { error: '聊天里' + why } : { text };
}

/**
 * 名字专用的联系方式检测（比 contactError 窄）：contactError 会把 Ignacio、Linebacker、wxpython、Mr.Me 这类正常名字判成联系方式，
 * 名字不能直接套用。入参是没截断的原始名字（先判定再截断，防止靠超长把号码截掉一半蒙混过去）。
 * 已知不拦：「vxabcde123」这种平台名和账号之间没有分隔符的写法、用连字符分隔的写法——靠屏蔽和举报兜底。
 */
export function nameContactError(name: string, strict = true): boolean {
	const p = stripForDetect(name).toLowerCase().replace(/\s/g, '');
	// 数字一共 6 个以上（名字最多 12 个字，放 6 个数字基本就是号码；「小明2026」放行）
	// strict=false（在线频道握手，面对的是改不了名的存量名字）跳过这条：「张三19950101」「user123456」这类生日、编号式名字很常见
	if (strict && (p.match(/\p{Nd}/gu)?.length ?? 0) >= 6) return true;
	if (p.includes('@')) return true;
	// 量词写成恰好 {2} / {3} 而不是 {2,} / {3,}：正则没有锚点，两种写法判定相同，但后者在一长串字母数字上是平方级回溯
	// 网址：http、www.、带斜杠的域名（t.me/、wa.me/）、常见后缀。后缀前要有 2–3 个以上字母数字，「Mr.Top」「J.Link」「x.com」不算；不含 .me，「Mr.Me」不算
	if (/https?[:/]|www\.|[a-z0-9]\.[a-z]{2,6}\/|[a-z0-9]{2}\.(com|net|org|cn)(?![a-z])|[a-z0-9]{3}\.(au|io|xyz|top|link)(?![a-z])/.test(p)) return true;
	// 平台名 + 冒号 / 等号 + 像账号的一串：平台名左边不能是字母（「Craig:)」「Online:)」不算），冒号后要有 3 个以上字母数字（「Line:)」不算）
	if (/(?<![a-z])(微信|wechat|weixin|vx|wx|qq|whatsapp|telegram|电报|tg|ig|ins|instagram|line)(号|id)?[:：=][a-z0-9_-]{3,}/.test(p)) return true;
	return /(微信|qq|电报)号/.test(p);
}

/** 清洗留言：合格返回 { text }，否则返回 { error } */
export function cleanNote(raw: unknown): { text: string } | { error: string } {
	const text = stripForDisplay(String(raw ?? '').replace(/\s+/g, ' ')) // 换行、制表符先变成空格，再去不可见字符
		.replace(/ {2,}/g, ' ')
		.trim();
	if (!hasVisible(text)) return { error: '写点什么再留言。' };
	if ([...text].length > NOTE_MAX) return { error: `最多 ${NOTE_MAX} 个字。` };
	const why = contactError(text);
	if (why) return { error: '留言里' + why };
	return { text };
}

/**
 * 网址和联系方式检测（留言板和在线频道共用，第 24 批从 cleanNote 拆出）：有问题返回原因，没问题返回 undefined。
 * 坐标（如 -31.95, 115.86）去掉分隔符后是长串数字，也会被当成联系方式拦下：聊天里不能发真实位置。
 */
export function contactError(text: string): string | undefined {
	// 检测用的副本：全角转半角（NFKC）、小写；合法的日期、钟点、金额先拿掉（不然「2026-11-17」「09:00-17:00」「$1,234.56」去掉分隔符后像电话），
	// 再去掉空白和常见分隔符，防止「h t t p」「0412.345.678」这类绕过
	// 不可见字符、变体选择符、组合符、键帽也在副本里去掉：展示文本要给表情留着它们，但不能靠它们把号码、网址拆开
	const plain = stripForDetect(text).toLowerCase();
	// 只在没有联系方式语境、豁免的格式不超过 2 处时才豁免（「电话 2026-11-17」「$412 $345 $678」这类拼出来的号码照拦）
	const exempt = [
		/(19|20)\d{2}\s*[-/.年]\s*(0?[1-9]|1[0-2])\s*[-/.月]\s*(0?[1-9]|[12]\d|3[01])(?!\d)日?/g, // 日期
		/(?<!\d)([01]?\d|2[0-3])\s*[:：]\s*[0-5]\d(?!\d)/g, // 钟点
		/[$¥]\s*([1-9]\d{0,2}(,\d{3})?|[1-9]\d{0,3})(\.\d{1,2})?(?![\d,])/g, // 金额：$1,234.56、$1234.56，最多到六位
	];
	const contactCue = /电话|手机|联系|号码|致电|打给|call|tel|phone|mobile|whatsapp|微信|加我|\+\s*\d/.test(plain);
	const hits = exempt.reduce((n, re) => n + (plain.match(re)?.length ?? 0), 0);
	const kept = contactCue || hits > 2 ? plain : exempt.reduce((s, re) => s.replace(re, ' '), plain);
	const squeezed = kept.replace(/[\s.\-_·•,，。、:：/\\|()（）\[\]【】$¥+]+/g, '');
	if (/https?|www|\.(com|net|org|au|cn|io|me|xyz|top|link)\b/.test(plain) || /[a-z]{3,}(com|net|org|cn|xyz)$/.test(squeezed) || /https?|www/.test(squeezed)) return '不能带网址。';
	// 联系方式：长串数字、@ 账号、平台名后面跟着像账号的一串字母数字（「微信真的很好用」「QQ音乐」这种普通说法不拦）
	if (/\p{Nd}{6,}/u.test(squeezed) || /@[\p{L}\p{N}]/u.test(plain) || /(?<![a-z])(微信|vx|wx|qq|whatsapp|telegram|电报|tg|ig|instagram|line)\s*(号|id)?\s*[:：]?\s*[a-z0-9_-]{5,}/u.test(plain)) return '不能带电话、账号这类联系方式。';
	return undefined;
}
