// 没有直达时先去哪（v144）：目的地卡以前只写「需要先到别处中转」，玩家只能自己猜。
// 从目的地倒着按路线跳数（BFS）量出每个地点离它几跳，在「现在就能出发」的邻站里挑离目的地最近的。
// 只看路线连不连、出发这一段能不能走；后面几段到了再算（天气、宠物、钱到时候可能变）。
// 纯函数：不读时钟、不改存档。平衡模拟（tools/earth/balance/sim.ts 的 nextHop）不改，免得模拟基线变。
import type { Route } from '../core/types.ts';

/** 每个能到 dest 的地点离 dest 几跳（dest 自己是 0） */
export function hopsTo(routes: readonly Pick<Route, 'a' | 'b'>[], dest: string): Map<string, number> {
	const dist = new Map<string, number>([[dest, 0]]);
	const queue = [dest];
	while (queue.length) {
		const at = queue.shift()!;
		const d = dist.get(at)!;
		for (const r of routes) {
			const nb = r.a === at ? r.b : r.b === at ? r.a : null;
			if (nb && !dist.has(nb)) { dist.set(nb, d + 1); queue.push(nb); }
		}
	}
	return dist;
}

/**
 * 从 from 去 dest 的下一站：usable 里（现在有能走的出行方式的邻站）离 dest 跳数最少的那个；
 * 同样近的取 usable 里靠前的。from 就是 dest、到不了、或没有能走的邻站：undefined。
 */
export function nextHop(routes: readonly Pick<Route, 'a' | 'b'>[], from: string, dest: string, usable: readonly string[]): string | undefined {
	if (from === dest) return undefined;
	const dist = hopsTo(routes, dest);
	if (!dist.has(from)) return undefined;
	let best: string | undefined;
	let bestD = Infinity;
	for (const id of usable) {
		const d = dist.get(id);
		if (d !== undefined && d < bestD && d < dist.get(from)!) { best = id; bestD = d; }
	}
	return best;
}
