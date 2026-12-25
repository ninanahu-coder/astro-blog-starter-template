#!/usr/bin/env node
// 事件插图：远程 ComfyUI（Qwen-Image）按 prompts.mjs 的 EVENT_SCENE 出彩色宽图 → 裁成 960×480 → 压成 WebP，写进 public/earth/cgi/ 和清单。
//
//   npm run earth:cgi:events -- --only=w-first-day,w-review [--force] [--dry-run] [--seed=7] [--repack]
//
// 只处理 --only 点名的事件：已经有图的几十个事件是另一套模型出的，不顺手重画。
// 原图（PNG）存在 EARTH_EVENT_RAW（默认 ~/AI/earth-ui-art/raw-events），不进仓库；--repack 只用已有原图重新压缩，不连服务器。
// 出完必须一张张看过再提交：招牌乱码、手指、认得出的地标都要换种子重出（--force --seed=N）。
// 每张图的模型、种子、提示词、哈希记在 event-art.log.json。需要：cloudflared、magick（ImageMagick 7）、cwebp。
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildJobs, STYLE } from './prompts.mjs';
import { base, connect, render, SAMPLER } from './remote.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '../../../public/earth/cgi');
const manifestPath = join(outDir, 'manifest.json');
const logPath = join(here, 'event-art.log.json');
const rawDir = process.env.EARTH_EVENT_RAW || join(homedir(), 'AI/earth-ui-art/raw-events');
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const only = opt('only')?.split(',').filter(Boolean);
if (!only?.length) { console.error('要写 --only=事件id,事件id'); process.exit(2); }

// 画幅：直接出 2:1 时 Qwen 会把同一个画面叠成上下三条，所以按它熟悉的 16:9 出，再裁中间
const SIZE = { w: 1664, h: 928 };
/** 共用的画风句写的是 CGI key art，Qwen 照着画成了卡通，和已有的写实插图放在一起不搭：换成写实摄影的写法 */
/** 句子里的州名会被它写到画面里的牌子和箱子上：去掉，地方特征靠场景描述 */
const PLACE = /, (Western|South) Australia, /;
const QWEN_LEAD = 'one single realistic photograph, wide shot';
/** 场景里写了夜里、清晨、打烊的，不能再写「阳光明亮」，否则酒吧深夜会画成大白天；户外的不能写「灯」，否则矿坑边上会长出台灯 */
const QWEN_LIGHT = (scene) => (/\b(night|dusk|dawn|first light|closing time|sunrise)\b/.test(scene)
	? `${/\b(bar|office|room|shop|corridor|cab|restaurant|venue|pub)\b/.test(scene) ? 'soft warm indoor light' : 'soft twilight glow in the sky'}, clearly readable, gentle contrast with visible detail in the shadows`
	: 'bright warm golden hour sunlight, well lit and airy, gentle contrast with visible detail in the shadows');
// 别写「招牌留白」：写了它就到处立空白广告牌。不要的东西只放进负面词
const QWEN_STYLE = 'natural colours, fine realistic detail, main subject in the middle of the frame, plain clothes without any print, faces turned away or out of frame';
const QWEN_NEGATIVE = 'signboard, billboard, blank sign, poster, whiteboard, banner, text, letters, numbers, watermark, logo, signature, cartoon, illustration, painting, 3d render, plastic skin, oversaturated, underexposed, dark, murky, cold blue tint, collage, split screen, stacked panels, picture frame, extra fingers, deformed hands, extra limbs, lowres, blurry, real person likeness';
const OUT = { w: 960, h: 480, q: 78 };
/** 没给种子时按事件 id 算一个固定的，重跑画面不变 */
const seedOf = (id) => createHash('sha256').update(id).digest().readUInt32BE(0) % 1_000_000;
const sha = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 16);

const all = new Map(buildJobs().filter((j) => j.key.startsWith('event:')).map((j) => [j.key.slice(6), j]));
const unknown = only.filter((id) => !all.has(id));
if (unknown.length) { console.error('没有提示词的事件：' + unknown.join('、')); process.exit(2); }
const jobs = only.map((id) => ({ id, prompt: `${QWEN_LEAD}: ${all.get(id).prompt.replace(PLACE, ', ').replace(STYLE, `${QWEN_LIGHT(all.get(id).prompt.replace(STYLE, ''))}, ${QWEN_STYLE}`)}`, seed: Number(opt('seed') ?? seedOf(id)) }));
if (flag('dry-run')) {
	for (const j of jobs) console.log(`${j.id}  seed=${j.seed}\n  ${j.prompt}\n`);
	process.exit(0);
}

mkdirSync(rawDir, { recursive: true });
const log = existsSync(logPath) ? JSON.parse(readFileSync(logPath, 'utf8')) : { note: '事件插图的生成记录：npm run earth:cgi:events 写入，每个事件只留最后一次', images: {} };
const ckpt = flag('repack') ? '' : await connect();
if (ckpt) console.log(`远程 ${base}，模型 ${ckpt}`);
let failed = 0;
for (const job of jobs) {
	const file = `event-${job.id}.webp`;
	const dest = join(outDir, file);
	const raw = join(rawDir, `${job.id}-s${job.seed}.png`);
	process.stdout.write(`${job.id} … `);
	try {
		if (existsSync(dest) && !flag('force') && !flag('repack')) console.log('已有，跳过');
		else {
			let prompt_id = log.images[job.id]?.prompt_id ?? null;
			if (!flag('repack')) {
				const r = await render({ ...job, ...SIZE, negative: QWEN_NEGATIVE, prefix: `terra_event/${job.id}` }, ckpt);
				writeFileSync(raw, r.png);
				prompt_id = r.prompt_id;
			}
			const tmp = join(tmpdir(), `terra-event-${process.pid}-${job.id}.png`);
			execFileSync('magick', [raw, '-resize', `${OUT.w}x${OUT.h}^`, '-gravity', 'center', '-extent', `${OUT.w}x${OUT.h}`, tmp]);
			execFileSync('cwebp', ['-quiet', '-q', String(OUT.q), '-metadata', 'none', tmp, '-o', dest]);
			rmSync(tmp, { force: true });
			const out = readFileSync(dest);
			log.images[job.id] = {
				file, seed: job.seed, ckpt: ckpt || log.images[job.id]?.ckpt, ...SAMPLER, width: SIZE.w, height: SIZE.h, prompt: job.prompt, negative: QWEN_NEGATIVE,
				raw_sha256: sha(readFileSync(raw)), webp_sha256: sha(out), bytes: out.length, prompt_id, date: new Date().toISOString().slice(0, 10),
			};
			writeFileSync(logPath, JSON.stringify(log, null, 2) + '\n');
			console.log(`完成 ${out.length} B`);
		}
		// 每张出完马上写清单：中途断了，已经出好的不会丢。写之前重读，免得盖掉别处的改动
		const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
		manifest.images[`event:${job.id}`] = `/earth/cgi/${file}`;
		writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
	} catch (e) {
		failed++;
		console.log('失败：' + e.message);
	}
}
console.log(`失败 ${failed} 张。原图在 ${rawDir}`);
// 省流量档用的 1 倍图：原图没换过的它自己会跳过
execFileSync('python3', [fileURLToPath(new URL('../media/cgi-1x.py', import.meta.url))], { stdio: 'inherit' });
process.exit(failed ? 1 : 0);
