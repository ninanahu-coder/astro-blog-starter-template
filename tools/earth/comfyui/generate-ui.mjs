#!/usr/bin/env node
// 界面插图（ui-art.mjs）：远程 ComfyUI（Qwen-Image）出灰度雕版画 → 固定调色板上色 → 压成 WebP，写入 public/earth/cgi/。
//
//   npm run earth:cgi:ui -- [--only=banner:grow,empty:bag] [--force] [--dry-run] [--retint]
//
// 远程机在 Cloudflare Access 后面：先 `cloudflared access login https://comfy.fluffyhorde.com`（浏览器登录一次，令牌 7 天）。
// 脚本自己调 `cloudflared access token` 取令牌；也可以用 CF_TOKEN 传。COMFYUI_URL 默认 https://comfy.fluffyhorde.com。
// 原图（PNG）存在 EARTH_UI_RAW（默认 ~/AI/earth-ui-art/raw），不进仓库；--retint 只用已有原图重新上色压缩，不连服务器。
// 每张图的模型、种子、步数、CFG、采样器、提示词和输出哈希追加写进 ui-art.log.json。
// 需要：cloudflared、magick（ImageMagick 7）、cwebp。
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UI_ART, UI_KIND, UI_NEGATIVE, uiFile, uiPrompt } from './ui-art.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '../../../public/earth/cgi');
const manifestPath = join(outDir, 'manifest.json');
const logPath = join(here, 'ui-art.log.json');
const rawDir = process.env.EARTH_UI_RAW || join(homedir(), 'AI/earth-ui-art/raw');
const base = (process.env.COMFYUI_URL || 'https://comfy.fluffyhorde.com').replace(/\/+$/, '');
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',');

/** 采样参数（Qwen-Rapid-AIO 是 8 步蒸馏模型，CFG 1 时负面词不起作用，所以给 1.5） */
const SAMPLER = { steps: 8, cfg: 1.5, sampler_name: 'euler', scheduler: 'simple' };
/** 上色：灰度 0 → 护照深蓝墨，中间调 → 打孔虚线的青灰，白 → 卡纸。和 DESIGN.md 的 --pp-navy / --rule / --stock 一致 */
const PALETTE = ['#15284d', '#4d6a80', '#9db8b0', '#f3f7f5'];

let jobs = UI_ART.map((a) => ({ ...a, prompt: uiPrompt(a), ...UI_KIND[a.kind] }));
if (only) jobs = jobs.filter((j) => only.includes(j.key));
if (flag('dry-run')) {
	for (const j of jobs) console.log(`${j.key}  seed=${j.seed}  ${j.w}×${j.h} → ${j.out.join('×')}\n  ${j.prompt}\n`);
	process.exit(0);
}

const token = () => process.env.CF_TOKEN || execFileSync('cloudflared', ['access', 'token', `--app=${base}`], { encoding: 'utf8' }).trim();
let cookie = '';
const api = async (path, init = {}) => {
	const r = await fetch(base + path, { ...init, headers: { ...(init.headers ?? {}), cookie } });
	if (!r.ok) throw new Error(`${path} ${r.status}: ${(await r.text()).slice(0, 200)}`);
	return r;
};

async function pickCkpt() {
	const list = await (await api('/models/checkpoints')).json();
	const want = process.env.COMFYUI_CKPT;
	const ck = want ? list.find((n) => n === want) : list.filter((n) => /qwen-rapid-aio/i.test(n)).sort().find((n) => !/nsfw/i.test(n)) ?? list.find((n) => /qwen-rapid-aio/i.test(n));
	if (!ck) throw new Error('远程没有 Qwen-Rapid-AIO checkpoint：' + list.join(', '));
	return ck;
}

function graph(job, ckpt) {
	return {
		1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpt } },
		2: { class_type: 'CLIPTextEncode', inputs: { text: job.prompt, clip: ['1', 1] } },
		3: { class_type: 'CLIPTextEncode', inputs: { text: UI_NEGATIVE, clip: ['1', 1] } },
		4: { class_type: 'EmptySD3LatentImage', inputs: { width: job.w, height: job.h, batch_size: 1 } },
		5: { class_type: 'KSampler', inputs: { model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0], seed: job.seed, denoise: 1, ...SAMPLER } },
		6: { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
		7: { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: `terra_ui/${job.key.replace(':', '-')}` } },
	};
}

async function render(job, ckpt) {
	const { prompt_id } = await (await api('/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: graph(job, ckpt), client_id: 'terra-life-ui' }) })).json();
	for (let i = 0; i < 200; i++) {
		await new Promise((r) => setTimeout(r, 3000));
		const entry = (await (await api(`/history/${prompt_id}`)).json())[prompt_id];
		if (!entry) continue;
		if (entry.status?.status_str === 'error') throw new Error('ComfyUI 出错：' + JSON.stringify(entry.status.messages ?? '').slice(0, 300));
		const img = Object.values(entry.outputs ?? {}).flatMap((o) => o.images ?? [])[0];
		if (!img) throw new Error('没有输出图片');
		const q = new URLSearchParams({ filename: img.filename, subfolder: img.subfolder ?? '', type: img.type ?? 'output' });
		return { png: Buffer.from(await (await api(`/api/view?${q}`)).arrayBuffer()), prompt_id };
	}
	throw new Error('等待超时（10 分钟）');
}

/** 灰度原图 → 调色板上色（或转成白底透明蒙版）→ 裁到目标比例 → WebP */
function finish(job, rawPng, dest) {
	const tmp = join(tmpdir(), `terra-ui-${process.pid}-${job.key.replace(':', '-')}.png`);
	const [W, H] = job.out;
	const fit = ['-resize', `${W}x${H}^`, '-gravity', 'center', '-extent', `${W}x${H}`];
	if (job.kind === 'mask') {
		// 白底黑线 → 黑色线条、透明底：页面用 CSS mask，颜色跟着奖章的色相走
		execFileSync('magick', [rawPng, '-colorspace', 'Gray', '-auto-level', '-fuzz', '8%', '-trim', '+repage', ...fit, '-negate', '-level', '15%,85%', '-alpha', 'copy', '-fill', 'black', '-colorize', '100', tmp]);
		execFileSync('cwebp', ['-quiet', '-q', String(job.q), '-alpha_q', '90', '-metadata', 'none', tmp, '-o', dest]);
	} else {
		const clut = ['(', ...PALETTE.map((c) => `xc:${c}`), '+append', '-filter', 'triangle', '-resize', '256x1!', ')'];
		execFileSync('magick', [rawPng, '-colorspace', 'Gray', '-auto-level', '-sigmoidal-contrast', '3x55%', ...fit, ...clut, '-clut', tmp]);
		execFileSync('cwebp', ['-quiet', '-q', String(job.q), '-sharp_yuv', '-metadata', 'none', tmp, '-o', dest]);
	}
}

const sha = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 16);

mkdirSync(rawDir, { recursive: true });
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const log = existsSync(logPath) ? JSON.parse(readFileSync(logPath, 'utf8')) : { note: '界面插图的生成记录：npm run earth:cgi:ui 追加写入，每个 key 只留最后一次', images: {} };
let ckpt = log.ckpt ?? '';
if (!flag('retint')) {
	cookie = `CF_Authorization=${token()}`;
	ckpt = await pickCkpt();
	console.log(`远程 ${base}，模型 ${ckpt}`);
}
let failed = 0;
for (const job of jobs) {
	const file = uiFile(job.key);
	const dest = join(outDir, file);
	const raw = join(rawDir, `${job.key.replace(':', '-')}-s${job.seed}.png`);
	if (existsSync(dest) && !flag('force') && !flag('retint')) { manifest.images[job.key] = `/earth/cgi/${file}`; continue; }
	process.stdout.write(`${job.key} … `);
	try {
		let prompt_id = log.images[job.key]?.prompt_id ?? null;
		if (!flag('retint') || !existsSync(raw)) {
			if (flag('retint')) throw new Error('没有原图，去掉 --retint 重跑');
			const r = await render(job, ckpt);
			writeFileSync(raw, r.png);
			prompt_id = r.prompt_id;
		}
		finish(job, raw, dest);
		const out = readFileSync(dest);
		manifest.images[job.key] = `/earth/cgi/${file}`;
		log.ckpt = ckpt;
		log.images[job.key] = {
			file, seed: job.seed, ckpt, ...SAMPLER, width: job.w, height: job.h, out: job.out, kind: job.kind,
			prompt: job.prompt, negative: UI_NEGATIVE, palette: job.kind === 'mask' ? 'alpha-mask' : PALETTE,
			raw_sha256: sha(readFileSync(raw)), webp_sha256: sha(out), bytes: out.length, prompt_id, server: base, date: new Date().toISOString().slice(0, 10),
		};
		writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
		writeFileSync(logPath, JSON.stringify(log, null, 2) + '\n');
		console.log(`完成 ${out.length} B`);
	} catch (e) {
		failed++;
		console.log('失败：' + e.message);
	}
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`失败 ${failed} 张。原图在 ${rawDir}`);
process.exit(failed ? 1 : 0);
