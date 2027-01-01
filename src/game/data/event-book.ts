// 事件目录（P1，docs/earth-game/performance.md）：首屏只带每个事件的标题、图标和触发条件，正文和选项在 events.ts，用到时再加载。
// 引擎和页面都从这里读 EVENTS。events.ts 一加载就把这个数组换成完整的事件（同一个数组，引用它的地方不用重新拿）。
// 服务器结算时一定有正文：core/actions.ts 引用了 events.ts。
// 目录 events-index.json 是生成的，改完事件跑 npm run earth:events（测试会核对，忘了跑会报错）。
import INDEX from './events-index.json' with { type: 'json' };
import type { GameEvent } from '../core/types.ts';

/** 没加载正文时 text 是空串、choices 是空数组 */
export const EVENTS: GameEvent[] = (INDEX as unknown as Omit<GameEvent, 'text' | 'choices'>[]).map((e) => ({ ...e, text: '', choices: [] }));

/** events.ts 加载时调用：换成完整的事件 */
export function fillEvents(full: readonly GameEvent[]): void {
	EVENTS.splice(0, EVENTS.length, ...full);
}

/** 这个事件的正文到了没有（每个事件至少有一个选项，event-rules.ts 会校验） */
export const hasBody = (ev: GameEvent): boolean => ev.choices.length > 0;
