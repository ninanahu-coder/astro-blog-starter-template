// 月相（自然现象玩法）：按「游戏日 → 现实日子」的同一套对应（sky.ts 的 realDayOfYear）连续数现实天数，再按朔望月 29.53 天算月龄。
// 游戏一天约等于现实 3.25 天，所以一个朔望月在游戏里约 9 天：满月夜大约每 9 天一次、一般一晚（满月判定窗口 3.4 天，偶尔连着两晚），新月前后约两晚。
// 纯函数：不读时钟、不用随机数；所有玩家看到的一样。只给自然现象判定和天象卡片用，不改动别的规则。
import { dateOf } from './time.ts';
import { realDayFrac } from './sky.ts';

export const SYNODIC = 29.530588;
/** 现实 9 月 1 日 0 点的月龄。游戏第 1 天按季内中点折算（realDayFrac 带半天偏移），所以开局那天实际月龄约 4.6；第 4 个游戏日就是第一个满月夜，玩家很快能碰到一次 */
const MOON_AGE_AT_START = 3;
/** 游戏年从春季（9 月 1 日，一年中第 243 天）起 */
const YEAR_START_DOY = 243;

/** 从开局那天起数的现实天数（带小数，同一游戏日内不变） */
export function realSerial(clock: number): number {
	const d = dateOf(clock);
	return (d.year - 1) * 365 + ((realDayFrac(clock) - YEAR_START_DOY + 365) % 365);
}

/** 月龄（天，0 ≤ x < 29.53）：0 是新月，约 14.77 是满月 */
export function moonAge(clock: number): number {
	const x = (realSerial(clock) + MOON_AGE_AT_START) % SYNODIC;
	return x < 0 ? x + SYNODIC : x;
}

/** 满月判定的半宽（天）。游戏一天跨现实约 3.2–3.3 天，取 1.7 保证每个朔望月至少有一个满月夜 */
export const FULL_HALF_WIDTH = 1.7;
/** 暗夜：月龄离满月超过这个天数，月亮要么很细、要么半夜后才升起，不影响看星星 */
export const DARK_FROM_FULL = 9;

export type MoonPhaseId = 'new' | 'waxing-crescent' | 'first-quarter' | 'waxing-gibbous' | 'full' | 'waning-gibbous' | 'last-quarter' | 'waning-crescent';
export interface MoonPhase { id: MoonPhaseId; name: string; icon: string; age: number; full: boolean; dark: boolean }

// 图标只分满月和其他（扁平 emoji 小图里只有这两个；南半球亮面方向本来也和 emoji 相反）
const PHASES: [MoonPhaseId, string, string][] = [
	['new', '新月', '🌙'], ['waxing-crescent', '蛾眉月', '🌙'], ['first-quarter', '上弦月', '🌙'], ['waxing-gibbous', '盈凸月', '🌙'],
	['full', '满月', '🌕'], ['waning-gibbous', '亏凸月', '🌙'], ['last-quarter', '下弦月', '🌙'], ['waning-crescent', '残月', '🌙'],
];

export function moonPhase(clock: number): MoonPhase {
	const age = moonAge(clock);
	const fromFull = Math.abs(age - SYNODIC / 2);
	const full = fromFull <= FULL_HALF_WIDTH;
	const dark = fromFull >= DARK_FROM_FULL;
	// 满月单独判（和自然现象的判定一致），其余按月龄八等分
	const i = full ? 4 : Math.floor(((age + SYNODIC / 16) % SYNODIC) / (SYNODIC / 8));
	const [id, name, icon] = PHASES[full ? 4 : i === 4 ? (age < SYNODIC / 2 ? 3 : 5) : i];
	return { id, name, icon, age, full, dark };
}

/** 从今天起往后数，下一个满月夜还有几天（今天就是满月返回 0）；最多看 40 天 */
export function daysToFullMoon(clock: number): number {
	for (let k = 0; k <= 40; k++) if (moonPhase(clock + k * 1440).full) return k;
	return -1;
}
