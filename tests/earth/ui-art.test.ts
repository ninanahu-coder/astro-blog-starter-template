// 界面插图（12-23，远程 ComfyUI 雕版画）：每张都有生成记录（种子、模型、参数）、尺寸和体积合规、页面接好、按需加载。
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { UI_ART, UI_KIND, UI_NEGATIVE, uiFile } from '../../tools/earth/comfyui/ui-art.mjs';

const dir = new URL('../../public/earth/cgi/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8')) as { images: Record<string, string> };
const log = JSON.parse(readFileSync(new URL('../../tools/earth/comfyui/ui-art.log.json', import.meta.url), 'utf8')) as { images: Record<string, Record<string, unknown>> };
const art = UI_ART as { key: string; kind: keyof typeof UI_KIND; seed: number; scene: string }[];

function webpSize(buf: Buffer) {
	const kind = buf.toString('ascii', 12, 16);
	if (kind === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
	if (kind === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
	if (kind === 'VP8L') { const b = buf.readUInt32LE(21); return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 }; }
	throw new Error('不是 WebP：' + kind);
}

test('界面插图：种子各不相同，提示词不写真人、品牌和地标', () => {
	assert.equal(new Set(art.map((a) => a.seed)).size, art.length, '种子重复');
	assert.equal(new Set(art.map((a) => a.key)).size, art.length, 'key 重复');
	for (const a of art) assert.doesNotMatch(a.scene, /\b(logo|brand|Kings Park|Opera House|portrait|face)\b/i, a.key);
	// 负面词中英双语都要有「文字」和「标志」
	assert.match(UI_NEGATIVE, /文字/); assert.match(UI_NEGATIVE, /\btext\b/); assert.match(UI_NEGATIVE, /标志/); assert.match(UI_NEGATIVE, /\blogo\b/);
});

test('界面插图：每张都在清单里、尺寸对、够小，并有生成记录（种子、模型、步数、CFG、哈希）', () => {
	for (const a of art) {
		const url = manifest.images[a.key];
		assert.equal(url, `/earth/cgi/${uiFile(a.key)}`, `${a.key} 不在清单里`);
		const file = new URL(uiFile(a.key), dir);
		assert.ok(existsSync(file), `${a.key} 没有图`);
		const [W, H] = UI_KIND[a.kind].out;
		assert.deepEqual(webpSize(readFileSync(file)), { w: W, h: H }, a.key);
		assert.ok(statSync(file).size < (a.kind === 'mask' ? 30_000 : 80_000), `${a.key} 太大：${statSync(file).size}`);
		const rec = log.images[a.key];
		assert.ok(rec, `${a.key} 没有生成记录`);
		assert.equal(rec.seed, a.seed, `${a.key} 记录的种子和任务表不一致`);
		for (const f of ['ckpt', 'steps', 'cfg', 'sampler_name', 'scheduler', 'width', 'height', 'prompt', 'negative', 'raw_sha256', 'webp_sha256']) assert.ok(rec[f] !== undefined && rec[f] !== '', `${a.key} 记录缺 ${f}`);
		assert.match(String(rec.ckpt), /qwen/i, `${a.key} 不是 Qwen 出的`);
	}
});

test('界面插图（页面）：横幅、空状态接好，图片按需加载，深色主题反相，奖章底纹用蒙版', () => {
	const src = readFileSync(new URL('../../src/pages/earth.astro', import.meta.url), 'utf8');
	assert.match(src, /return \(meTab === 'overview' \? banner\('banner:me'\) : ''\) \+ head/, '我 · 概况的横幅');
	assert.match(src, /bankCardHtml\(s, esc, bankForm, weeklyCosts\(s\)\.rent, emptyArt\('empty:bank'\)\)/, '没开户的银行插图');
	assert.match(src, /careerHtml\(state!, [^\n]*emptyArt\('empty:story'\)\)/, '没有里程碑的插图');
	assert.match(src, /\$\{rows \|\| emptyArt\('empty:board'\) \+ /, '留言板空状态插图');
	assert.match(src, /<div class="banner"><img src="\$\{esc\(cgi\[key\]\)\}" alt="" loading="lazy" \/>/, '横幅按需加载、地址转义');
	assert.match(src, /<div class="empty-art"><img src="\$\{esc\(cgi\[key\]\)\}" alt="" loading="lazy" \/>/, '空状态按需加载、地址转义');
	assert.match(src, /\.banner img, \.empty-art img \{ filter: invert\(1\) hue-rotate\(180deg\)/, '深色主题反相');
	assert.match(src, /\.medal::before \{[^}]*mask: url\('\/earth\/cgi\/ui-rosette\.webp'\)/, '奖章底纹');
	assert.equal(manifest.images['ui:rosette'], '/earth/cgi/ui-rosette.webp', 'CSS 写死的底纹地址要和清单一致');
	const bank = readFileSync(new URL('../../src/game/ui/bank.ts', import.meta.url), 'utf8');
	assert.match(bank, /<h3>🏦 银行<\/h3>\$\{art\}<p>还没有银行账户/);
	const career = readFileSync(new URL('../../src/game/ui/career.ts', import.meta.url), 'utf8');
	assert.match(career, /: `\$\{art\}<p class="cs-empty">还没有里程碑/);
});
