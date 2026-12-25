// 远程 ComfyUI（Qwen-Image，在 Cloudflare Access 后面）的公用部分：取令牌、选模型、提交、等结果、下载原图。
// generate-ui.mjs（界面插图）和 generate-events.mjs（事件插图）共用。
// 先 `cloudflared access login https://comfy.fluffyhorde.com`（浏览器登录一次，令牌 7 天）；也可以用 CF_TOKEN 传令牌。
import { execFileSync } from 'node:child_process';

export const base = (process.env.COMFYUI_URL || 'https://comfy.fluffyhorde.com').replace(/\/+$/, '');
/** 采样参数（Qwen-Rapid-AIO 是 8 步蒸馏模型，CFG 1 时负面词不起作用，所以给 1.5） */
export const SAMPLER = { steps: 8, cfg: 1.5, sampler_name: 'euler', scheduler: 'simple' };

const token = () => process.env.CF_TOKEN || execFileSync('cloudflared', ['access', 'token', `--app=${base}`], { encoding: 'utf8' }).trim();
let cookie = '';
const api = async (path, init = {}) => {
	const r = await fetch(base + path, { ...init, headers: { ...(init.headers ?? {}), cookie } });
	if (!r.ok) throw new Error(`${path} ${r.status}: ${(await r.text()).slice(0, 200)}`);
	return r;
};

/** 登录并挑模型；返回 checkpoint 文件名 */
export async function connect() {
	cookie = `CF_Authorization=${token()}`;
	const list = await (await api('/models/checkpoints')).json();
	const want = process.env.COMFYUI_CKPT;
	const ck = want ? list.find((n) => n === want) : list.filter((n) => /qwen-rapid-aio/i.test(n)).sort().find((n) => !/nsfw/i.test(n)) ?? list.find((n) => /qwen-rapid-aio/i.test(n));
	if (!ck) throw new Error('远程没有 Qwen-Rapid-AIO checkpoint：' + list.join(', '));
	return ck;
}

/** job：{ prompt, negative, w, h, seed, prefix } */
function graph(job, ckpt) {
	return {
		1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpt } },
		2: { class_type: 'CLIPTextEncode', inputs: { text: job.prompt, clip: ['1', 1] } },
		3: { class_type: 'CLIPTextEncode', inputs: { text: job.negative, clip: ['1', 1] } },
		4: { class_type: 'EmptySD3LatentImage', inputs: { width: job.w, height: job.h, batch_size: 1 } },
		5: { class_type: 'KSampler', inputs: { model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0], seed: job.seed, denoise: 1, ...SAMPLER } },
		6: { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
		7: { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: job.prefix } },
	};
}

/** 提交一张，等它出完，返回原图 */
export async function render(job, ckpt) {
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
