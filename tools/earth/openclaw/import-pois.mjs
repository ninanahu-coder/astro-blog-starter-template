#!/usr/bin/env node
// 校验 OpenClaw 采集的打卡点批次，按区域合并进 src/game/data/<区域>.pois.json（wa、sa……）。
// 用法：npm run earth:pois [-- --dry-run]
// 输入：tools/earth/openclaw/inbox/<区域>-<日期>.json（格式见 poi.schema.json；命名见 TASK.md。inbox 里 venues-*、facts-*、nature-*、things-to-do-*、sa-locations-* 是别的脚本、数据来源注释和测试在读的原始数据，这里不碰）
// 文件名的区域、批次里写的 region、每条所在的地点三者要一致。任何一条不合格，整批不写入。
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPoi, isPoiBatchFile, isStrayPoiBatch, poiBatchRegion } from './checks.mjs';
import { AREAS, areaOf } from '../../../src/game/data/areas-base.ts';

const here = dirname(fileURLToPath(import.meta.url));
const inbox = join(here, 'inbox');
const dataDir = join(here, '../../../src/game/data');
const dryRun = process.argv.includes('--dry-run');

/** 每个区域一份：现有数据 + 这次的新数据 */
const regions = new Map();
for (const { id } of AREAS) {
	const file = join(dataDir, `${id}.pois.json`);
	const doc = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { region: id, generatedBy: 'openclaw', attribution: '© OpenStreetMap contributors (ODbL) / Wikidata (CC0)', pois: [] };
	regions.set(id, { file, doc, byId: new Map(doc.pois.map((p) => [p.id, p])), touched: false });
}
const all = existsSync(inbox) ? readdirSync(inbox).filter((f) => f.endsWith('.json')).sort() : [];
const files = all.filter(isPoiBatchFile);
if (!files.length) console.log(`inbox 里没有 <区域>-<日期>.json 打卡点批次（${inbox}）。只校验现有数据。`);

let errors = 0, added = 0, updated = 0;
const bad = (msg) => { errors++; console.error(`✗ ${msg}`); };
const check = (p, region) => checkPoi(p) ?? (areaOf(p.loc)?.id !== region ? `地点 ${p.loc} 不属于区域 ${region}` : null);
for (const [id, r] of regions) for (const p of r.doc.pois) {
	const err = check(p, id);
	if (err) bad(`现有数据 ${id} ${p?.id ?? '?'}: ${err}`);
}
for (const f of all) {
	let doc = null;
	try { doc = JSON.parse(readFileSync(join(inbox, f), 'utf8')); } catch { /* 批次的解析错误下面报；别的原始数据这里不管 */ }
	if (isStrayPoiBatch(f, doc)) bad(`${f}: 里面是打卡点，文件名要写成 <区域>-<日期>.json（如 sa-2026-12-25.json），不然不会导入`);
}
for (const f of files) {
	let batch;
	try {
		batch = JSON.parse(readFileSync(join(inbox, f), 'utf8'));
	} catch (e) {
		bad(`${f}: JSON 解析失败 ${e.message}`); continue;
	}
	const region = poiBatchRegion(f);
	if (batch?.region !== region || !Array.isArray(batch.pois)) { bad(`${f}: region 必须和文件名一致（${region}）且含 pois 数组`); continue; }
	const r = regions.get(region);
	const seen = new Set();
	for (const p of batch.pois) {
		const err = check(p, region) ?? (seen.has(p.id) ? '同一批里 id 重复' : null);
		if (err) { bad(`${f} ${p?.id ?? '?'}: ${err}`); continue; }
		seen.add(p.id);
		r.byId.has(p.id) ? updated++ : added++;
		r.byId.set(p.id, p);
		r.touched = true;
	}
}

if (errors) {
	console.error(`\n${errors} 处错误，未写入。`);
	process.exit(1);
}
console.log(`校验通过：新增 ${added}，更新 ${updated}。`);
for (const [id, r] of regions) {
	console.log(`${id}：合计 ${r.byId.size} 个打卡点。`);
	if (dryRun || !r.touched) continue;
	writeFileSync(r.file, JSON.stringify({ ...r.doc, pois: [...r.byId.values()].sort((a, b) => a.loc.localeCompare(b.loc) || a.id.localeCompare(b.id)) }, null, 2) + '\n');
	console.log(`已写入 ${r.file}`);
}
