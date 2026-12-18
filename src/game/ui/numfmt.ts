// 声望这类可能带 .5 的数（平衡分析第九轮后共同事件声望是 0.5）：保留一位小数，整数不带「.0」
export function fmtHalf(n: number): string {
	const r = Math.round(n * 10) / 10;
	return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/** 钱数：负数把负号放在 $ 前面（−$3,200，不是 $-3,200），数字固定按英文千分位，不随设备语言变（v188） */
export function fmtMoney(n: number): string {
	const v = Math.round(Number.isFinite(n) ? n : 0);
	return `${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US')}`;
}
