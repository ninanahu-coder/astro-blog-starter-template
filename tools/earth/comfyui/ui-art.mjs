// 界面插图（2026-12-23）：页头横幅、空状态插图、奖章底纹。用远程 ComfyUI（Qwen-Image）出灰度雕版画，
// 再用固定调色板上色（generate-ui.mjs），所以整套颜色一致，深色主题由 CSS 反相。
//
// 画风沿用 DESIGN.md 的「入境卡」世界：护照签证页上那种细线凹版雕刻插画，淡色印在卡纸上，
// 不画人脸、不写字、不画任何真实标志。地点只写「普通澳洲」，不画地标。
//
// 每项的种子写死在这里（可复现）；实际用过的模型、步数、CFG、采样器和输出文件哈希记在 ui-art.log.json。

/** 雕版画风：放在提示词最前面（Qwen 对开头的画风/景别句最服从） */
export const UI_STYLE = '黑白细线凹版雕刻插画，像护照内页和老邮票上的风景版画，细密平行线和交叉线排线表现明暗，大面积留白，线条干净，中性灰调，纸面平整，画面里没有任何文字、字母、数字、签名、印章文字或标志。monochrome fine-line intaglio engraving illustration in the style of a passport visa page vignette, delicate hatching and cross-hatching, generous white space, clean linework';

/** 负面词：中英双语（Qwen 只写英文等于没写） */
export const UI_NEGATIVE = '文字，汉字，字母，数字，签名，水印，标志，徽标，商标，品牌，招牌字，印章文字，人脸，真人，儿童，卡通，可爱，Q版，彩色，渐变，照片，写实照片，3D渲染，模糊，低质量，边框，相框。text, letters, words, numbers, typography, caption, signature, watermark, logo, emblem, brand, trademark, signage text, stamp text, human face, portrait, real person, child, cartoon, cute, chibi, colourful, gradient, photograph, photorealistic, 3d render, blurry, low quality, frame, border';

/**
 * 任务表。kind：wide = 页头横幅（1536×640 → 960×320）；empty = 空状态（1536×768 → 640×320）；mask = 奖章底纹（1024² → 192²，转成透明蒙版）。
 * seed 固定；改画面就换 seed 并重跑 --force --only=<key>。
 */
export const UI_ART = [
	// banner:grow 试过「桌上的旅行手账」（种子 2312001、2312031），Qwen 总画成摆在桌上的一张画，改成风景
	{ key: 'banner:grow', kind: 'wide', seed: 2312041, scene: '前景草地里长出一株桉树幼苗，旁边一根老木栅栏柱，中景是起伏的牧场和一条小土路，远处一排高大的桉树和低缓的山丘。a young eucalyptus sapling growing from the grass in the foreground beside an old timber fence post, rolling paddocks and a small dirt track in the middle ground, a row of tall gum trees and low hills in the distance' },
	{ key: 'banner:social', kind: 'wide', seed: 2312032, scene: '河边草地上一张野餐桌，桌上两只杯子和一篮面包，大桉树的树荫，远处河面上有一条小帆船，没有人。a picnic table on a riverside lawn with two cups and a bread basket under a large gum tree, a small sailboat on the river beyond, no people' },
	{ key: 'banner:near', kind: 'wide', seed: 2312003, scene: '澳洲小镇的主街，两边是带铁皮雨棚和木柱回廊的老式店铺，店面上没有招牌字，街边停着一辆自行车，路旁有桉树。an Australian country town main street with old verandah shopfronts on timber posts and corrugated iron awnings, blank shopfronts without signs, a bicycle by the kerb, gum trees' },
	{ key: 'banner:me', kind: 'wide', seed: 2312004, scene: '窗边的书桌上放着一串钥匙、一个折好的纸质地图、一只登山水壶和一盆小多肉，窗外是郊区的屋顶和一棵蓝花楹。a desk by a window with a bunch of house keys, a folded paper map, a drink bottle and a small succulent pot, suburban rooftops and a jacaranda tree outside the window' },
	{ key: 'empty:bag', kind: 'empty', seed: 2312011, scene: '一只空的帆布背包敞着口放在木地板上，旁边一双系好鞋带的帆布鞋。an empty open canvas backpack on timber floorboards beside a pair of laced canvas shoes' },
	{ key: 'empty:rels', kind: 'empty', seed: 2312012, scene: '木头回廊上两把面对面的空椅子，中间一张小圆桌上放着两只茶杯，栏杆外是花园。two empty chairs facing each other on a timber verandah, a small round table with two teacups between them, a garden beyond the railing' },
	{ key: 'empty:estate', kind: 'empty', seed: 2312013, scene: '一块长着草的空地，中间一棵桉树，前面一扇小木门和一段矮栅栏，远处有几栋平房。an empty grassy suburban block with a single gum tree, a small timber garden gate and a low picket fence, a few bungalows in the distance' },
	{ key: 'empty:bank', kind: 'empty', seed: 2312014, scene: '桌上一只打开的空皮夹，旁边一只空的储蓄罐和几枚散放的光面硬币，硬币上没有图案。an empty open leather wallet on a table beside an empty piggy bank and a few plain blank coins' },
	{ key: 'empty:story', kind: 'empty', seed: 2312015, scene: '一条土路蜿蜒穿过草原伸向远方的山丘，路边立着一根空白的木头路标柱，天边有几只飞鸟。a dirt road winding through grassland toward distant hills, a blank wooden waymarker post by the road, a few birds in the sky' },
	{ key: 'empty:board', kind: 'empty', seed: 2312016, scene: '墙上一块空的软木公告板，上面只有几枚图钉和一张空白卡片，旁边窗台上一盆绿植。an empty cork noticeboard on a wall with only a few pins and one blank card, a potted plant on the windowsill beside it' },
	{ key: 'ui:rosette', kind: 'mask', seed: 2312021, scene: '正中一个圆形的钞票防伪玫瑰花饰，由许多细密的同心波浪线和花瓣状扭索纹组成，纯白背景，左右对称，四周留白。a single circular guilloche rosette like a banknote security pattern, many fine concentric wavy lines forming petal shapes, perfectly centred and symmetrical on a pure white background, empty margins', style: '黑白细线扭索纹图案，矢量感，线条极细均匀。monochrome fine-line guilloche pattern, vector-like, very thin even lines, no shading' },
];

/** 各类的出图和压缩尺寸 */
export const UI_KIND = {
	// 横幅出 1536×640 再裁中间：直接出 3:1 时 Qwen 常把画面拼成左右两联
	wide: { w: 1536, h: 640, out: [960, 320], q: 72, compose: '单幅连续的横向全景画面，一整张图，不是拼图，不分栏，不分成左右两联；插画满版出血铺满整个画面，不是放在桌上或墙上的一张画，没有画框、纸边和桌面背景。one single continuous full-bleed panoramic scene filling the whole canvas, not a diptych, not a framed print lying on a table, no picture frame, no paper edges' },
	empty: { w: 1536, h: 768, out: [640, 320], q: 72, compose: '单幅画面，主体在正中，一整张图，插画满版出血铺满画面，没有画框和纸边。one single full-bleed scene, subject centred, not a diptych, no picture frame, no paper edges' },
	mask: { w: 1024, h: 1024, out: [192, 192], q: 80 },
};

/** 完整提示词：画风句在最前（Qwen 对开头的画风/景别句最服从），再写构图要求和画面 */
export const uiPrompt = (a) => [a.style ?? UI_STYLE, UI_KIND[a.kind].compose, a.scene].filter(Boolean).join('。');

export const uiFile = (key) => (key.startsWith('ui:') ? `${key.replace(':', '-')}.webp` : `ui-${key.replace(':', '-')}.webp`);

/** 给 prompts.mjs 的 buildJobs 用：和 GPT 图同一张清单，但标 engine，gpti 脚本会跳过 */
export function uiJobs() {
	return UI_ART.map((a) => ({
		key: a.key,
		file: uiFile(a.key).replace(/\.webp$/, '.png'),
		prompt: uiPrompt(a),
		width: UI_KIND[a.kind].out[0],
		engine: 'comfy-qwen',
		kind: a.kind,
		seed: a.seed,
	}));
}
