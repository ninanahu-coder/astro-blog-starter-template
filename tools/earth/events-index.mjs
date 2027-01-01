#!/usr/bin/env node
// 从 src/game/data/events.ts 生成首屏用的事件目录 events-index.json：去掉正文和选项，其余原样、顺序不变。
// 用法：npm run earth:events（加 --check 只核对，不一致时退出码 1）
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EVENTS } from '../../src/game/data/events.ts';

const OUT = fileURLToPath(new URL('../../src/game/data/events-index.json', import.meta.url));
export const indexText = (events) => `[\n${events.map(({ text, choices, ...meta }) => '\t' + JSON.stringify(meta)).join(',\n')}\n]\n`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const next = indexText(EVENTS);
	const same = readFileSync(OUT, 'utf8') === next;
	if (process.argv.includes('--check')) {
		console.log(same ? `事件目录是最新的（${EVENTS.length} 条）` : '事件目录和 events.ts 对不上：跑 npm run earth:events');
		process.exitCode = same ? 0 : 1;
	} else {
		if (!same) writeFileSync(OUT, next);
		console.log(same ? `没有变化（${EVENTS.length} 条）` : `已更新事件目录（${EVENTS.length} 条）`);
	}
}
