// 局部重绘（第 41 批，性能）：页面每次 render() 都会把顶栏、标签栏、地图、面板、弹窗整块重新拼成 HTML。
// 后台同步、在线人数变化、30 秒倒计时刷新时，拼出来的内容常常和上一次一模一样；这时不碰 DOM，
// 省掉整块拆掉重建（重新排版、图片重新解码、焦点和输入框内容丢失）。
// 只和「上一次写进去的字符串」比，不读 el.innerHTML（浏览器序列化回来的写法会变，比不准）。
// 约定：用 setHtml 写的元素，别处不要再直接改它的 innerHTML，否则下一次内容相同的重绘会被误跳过。

export interface HtmlTarget { innerHTML: string }

const last = new WeakMap<HtmlTarget, string>();

/** 内容变了才写入；返回是否真的写了 */
export function setHtml(el: HtmlTarget, html: string): boolean {
	if (last.get(el) === html) return false;
	last.set(el, html);
	el.innerHTML = html;
	return true;
}

// 重画时留住焦点和正在打的字（v130）：面板整块重画会换掉输入框和按钮，焦点掉回 body、没发出去的字也没了。
// 重画前记下焦点元素（有 id 用 id，没有就用它的 data-* 拼选择器）和输入框的内容、光标；重画后找回同一个元素放回去。
export interface FocusLike {
	id?: string;
	tagName?: string;
	dataset?: Record<string, string | undefined>;
	value?: string;
	selectionStart?: number | null;
	selectionEnd?: number | null;
}
export interface FocusSnap { sel: string; value?: string; start?: number | null; end?: number | null }

const attrEsc = (v: string) => v.replace(/["\\]/g, '\\$&');

/** 焦点元素的选择器：id 优先；否则 data-* 全部拼上（和抽屉重画找回焦点的写法一致）；都没有返回空串（找不回就不找） */
export function focusSelector(el: FocusLike): string {
	if (el.id) return `#${el.id.replace(/[^\w-]/g, (c) => '\\' + c)}`;
	const tag = (el.tagName ?? '').toLowerCase();
	const ds = Object.entries(el.dataset ?? {});
	if (!ds.length) return '';
	return tag + ds.map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}="${attrEsc(String(v ?? ''))}"]`).join('');
}

/** 记下焦点：只记 root 里面的；输入框连内容和光标一起记 */
export function snapFocus(active: FocusLike | null | undefined, inside: boolean): FocusSnap | null {
	if (!active || !inside) return null;
	const sel = focusSelector(active);
	if (!sel) return null;
	const typed = /^(input|textarea)$/i.test(active.tagName ?? '') && typeof active.value === 'string';
	return typed ? { sel, value: active.value, start: active.selectionStart ?? null, end: active.selectionEnd ?? null } : { sel };
}

export interface FocusTarget extends FocusLike {
	focus?: (o?: { preventScroll?: boolean }) => void;
	setSelectionRange?: (a: number, b: number) => void;
	disabled?: boolean;
}

/** 放回焦点：找到同一个元素就把字和光标写回去再聚焦；找不到返回 false（调用方决定落到哪） */
export function restoreFocus(find: (sel: string) => FocusTarget | null, snap: FocusSnap | null): boolean {
	if (!snap) return false;
	let el: FocusTarget | null = null;
	try { el = find(snap.sel); } catch { return false; }
	if (!el || el.disabled) return false;
	if (snap.value !== undefined && typeof el.value === 'string' && el.value !== snap.value) el.value = snap.value;
	el.focus?.({ preventScroll: true });
	if (snap.value !== undefined && snap.start != null && snap.end != null) {
		try { el.setSelectionRange?.(snap.start, snap.end); } catch { /* 有的输入框类型不支持选区 */ }
	}
	return true;
}

/** root 里有 id、有字的文字输入框：[id, 字]（v130，重画前记下，点了「发送」焦点不在框里的也留住） */
export function typedValues(root: { querySelectorAll?: (sel: string) => ArrayLike<{ id: string; value: string; type?: string }> }): [string, string][] {
	if (typeof root.querySelectorAll !== 'function') return [];
	return Array.from(root.querySelectorAll('input[id], textarea[id]'))
		.filter((x) => x.value && (!x.type || x.type === 'text' || x.type === 'textarea' || x.type === 'search' || x.type === 'number'))
		.map((x) => [x.id, x.value]);
}

/** 把记下的字写回 root 里同 id 的框：新画的框是空的才写（服务器已经清空过、或者玩家又打了新字的不动） */
export function putTyped(root: { querySelector?: (sel: string) => { value: string } | null }, typed: readonly [string, string][]): void {
	if (typeof root.querySelector !== 'function') return;
	for (const [id, v] of typed) {
		let x: { value: string } | null = null;
		try { x = root.querySelector(`#${id.replace(/[^\w-]/g, (c) => '\\' + c)}`); } catch { continue; }
		if (x && !x.value) x.value = v;
	}
}
