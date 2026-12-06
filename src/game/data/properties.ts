// 可购买的房产：每套绑定一个地点，全服不限量但每人每套只能买一次。
// 价格约为真实房价的 1/5（西澳为准，南澳照搬西澳同档）。
// isNew：新建、没人住过的房（第二十六轮 U7）。持临时签证只能买新房（联邦禁止外国人买已有住宅），8 套里 3 套新房：城里的新公寓楼和镇上新建联排，老矿工房、百年联排、青石屋、地下屋、海边木屋是二手。分布待平衡（交 Codex）
// 租金与物业费按 finance.ts 的收益上限（年化 ≤ 4%）设定，测试会检查。
import type { PropertyDef } from '../core/types.ts';

export const PROPERTIES: PropertyDef[] = [
	{ id: 'kal-cottage', name: '矿工小屋', loc: 'kalgoorlie', homeType: 'flat', price: 55000, weekly: 22, rentIncome: 82, desc: '铁皮屋顶的老矿工房，前廊能看到矿坑的灯。' },
	// 河景公寓（和阿德莱德青石小屋同档）平衡第十一轮 90000 / 36 / 135 → 70000 / 28 / 105：首付门槛下降，收益率不变（balance.md 第十一轮）
	{ id: 'perth-apartment', name: '河景公寓', loc: 'perth', homeType: 'flat', price: 70000, priceWas: 90000, weekly: 28, rentIncome: 105, isNew: true, desc: '市中心新落成大楼里的一居室，阳台对着天鹅河，没人住过。' },
	{ id: 'freo-terrace', name: '石灰岩联排', loc: 'fremantle', homeType: 'beach', price: 140000, weekly: 56, rentIncome: 210, desc: '老港口的百年联排，走路到海滩和市集。' },
	{ id: 'margaret-townhouse', name: '镇中心联排', loc: 'margaret-river', homeType: 'flat', price: 100000, weekly: 40, rentIncome: 150, isNew: true, desc: '主街后面新建的两层联排，走路到超市和咖啡街，后院能晾冲浪服。' },
	{ id: 'margaret-beach-house', name: '海边木屋', loc: 'margaret-river', homeType: 'beach', price: 220000, weekly: 88, rentIncome: 330, desc: '浪点后面的木屋，露台上能听到潮声。' },
	// 第 45 轮（南澳）：价格、物业费、租金照搬西澳同档的房子（阿德莱德 = 珀斯公寓，格莱内尔格 = 弗里曼特尔联排，库伯佩迪 = 卡尔古利小屋），待平衡
	{ id: 'adelaide-villa', name: '青石小屋', loc: 'adelaide', homeType: 'flat', price: 70000, priceWas: 90000, weekly: 28, rentIncome: 105, desc: '阿德莱德老城区的青石平房，前廊有铸铁花边。' },
	{ id: 'glenelg-unit', name: '海滨公寓', loc: 'glenelg', homeType: 'beach', price: 140000, weekly: 56, rentIncome: 210, isNew: true, desc: '新落成的公寓楼，离码头和电车站都是几步路，傍晚能看海上日落。' },
	{ id: 'coober-dugout', name: '地下屋', loc: 'coober-pedy', homeType: 'dugout', price: 55000, weekly: 22, rentIncome: 82, desc: '老矿工凿出来的地下屋，有三个房间和一条通风井。' },
];
