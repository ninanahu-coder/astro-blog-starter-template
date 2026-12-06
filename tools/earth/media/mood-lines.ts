// 心情招呼台词（data/npc-behavior.ts NPC_LINES）展开成每位 NPC 可能说到的每一句，写进 voices.json 的 moods，再由 generate-voice.mjs 生成语音。
// 用法：node tools/earth/media/mood-lines.ts（改了 NPC_LINES、NPC_TEMPER、节日或天气名后重跑；--check 只核对不写）
// 展开规则和 core/npc-behavior.ts npcMood 一致：天气台词只在这位 NPC 对这种天气有反应、且方向和心情一致时说；节日台词只展开 TA 会去的地点（常驻地 + 日程）上的节日。
import { readFileSync, writeFileSync } from 'node:fs';
import { FESTIVALS } from '../../../src/game/data/festivals.ts';
import { NPC_LINES, NPC_TEMPER } from '../../../src/game/data/npc-behavior.ts';
import { NPCS } from '../../../src/game/data/npcs.ts';
import { WEATHERS } from '../../../src/game/data/weather.ts';
import { moodVoiceKey } from '../../../src/game/ui/media.ts';

const FILE = new URL('voices.json', import.meta.url);
const v = JSON.parse(readFileSync(FILE, 'utf8'));
const voiceOf = new Map<string, string>(v.lines.map((l: { npc: string; voice: string }) => [l.npc, l.voice]));

/** 只改念法、不改字幕：按录音键覆盖送给 TTS 的文本。语音识别核对时两个模型都听错、重录也没好的才写在这里（<#秒#> 是 MiniMax 的停顿标记） */
const SAY: Record<string, string> = {
	'ayla-m8kyub9': '来凑<#0.1#>袋鼠岛<#0.2#>赛马嘉年华的热闹？',
	'ayla-maemhsf': '袋鼠岛<#0.2#>赛马嘉年华！今天谁都别想让我板着脸。',
	'ayla-mxnod8k': '袋鼠岛<#0.2#>赛马嘉年华这几天，人比平时多一倍。',
	'yuki-m1mhpewq': '这么热的天气，真烦人。',
};

/** 语气：好心情开心；一般平静；心情不好时天气和「别惹我」是烦躁，累和孤单是低落 */
function emotion(level: string, cause: string, text: string): string {
	if (level === 'great' || level === 'good') return 'happy';
	if (level === 'meh') return cause === 'weather' ? 'angry' : 'calm';
	return cause === 'weather' || /别惹我|火/.test(text) ? 'angry' : 'sad';
}

export function moodLines() {
	const out: { key: string; npc: string; voice: string; text: string; say?: string; emotion: string; level: string; cause: string }[] = [];
	for (const npc of NPCS) {
		const temper = NPC_TEMPER[npc.id]?.weather ?? {};
		const locs = new Set([npc.loc, ...(npc.schedule ?? []).map((s) => s.loc)]);
		const fests = FESTIVALS.filter((f) => locs.has(f.loc));
		const seen = new Set<string>();
		for (const [level, table] of Object.entries(NPC_LINES)) {
			const good = level === 'great' || level === 'good';
			for (const [cause, lines] of Object.entries(table) as [string, string[]][]) {
				for (const raw of lines) {
					let shown: string[] = [raw];
					if (raw.includes('{weather}')) shown = WEATHERS.filter((w) => (temper[w.id] ?? 0) * (good ? 1 : -1) > 0).map((w) => raw.replaceAll('{weather}', w.name));
					else if (cause === 'weather' && !Object.values(temper).some((x) => x * (good ? 1 : -1) > 0)) shown = [];
					if (raw.includes('{festival}')) shown = fests.map((f) => raw.replaceAll('{festival}', f.name));
					else if (cause === 'festival' && (!good || !fests.length)) shown = [];
					if (raw.includes('{place}')) throw new Error(`还没支持 {place}：${raw}`);
					for (const line of shown) {
						const key = moodVoiceKey(npc.id, line);
						if (seen.has(key)) continue;
						seen.add(key);
						const text = line.replace(/^「|」$/g, '');
						out.push({ key, npc: npc.id, voice: voiceOf.get(npc.id)!, text, ...(SAY[key] ? { say: SAY[key] } : {}), emotion: emotion(level, cause, text), level, cause });
					}
				}
			}
		}
	}
	return out;
}

const moods = moodLines();
for (const k of Object.keys(SAY)) if (!moods.some((m) => m.key === k)) throw new Error(`SAY 里的 ${k} 已经不在台词表里`);
if (process.argv.includes('--check')) {
	const same = JSON.stringify(moods) === JSON.stringify(v.moods ?? []);
	console.log(same ? `moods 一致：${moods.length} 条` : 'moods 和台词表不一致，重跑 node tools/earth/media/mood-lines.ts');
	process.exit(same ? 0 : 1);
}
v.moods = moods;
writeFileSync(FILE, JSON.stringify(v, null, '\t') + '\n');
console.log(`moods：${moods.length} 条，${new Set(moods.map((m) => m.npc)).size} 位 NPC，${moods.reduce((s, m) => s + m.text.length, 0)} 字`);
