// 职业证书课：花钱花时间考一张证，之后这份职业每个班的工资按比例上涨（游戏内上班和真实打卡都算）。
// 证书跟人走，换工作、辞职都不丢；同一张证只考一次。加薪比例是游戏设定。
// v183 起价格、时长按西澳 / 南澳培训机构官网核过（矿山入职证没找到西澳的官网价，没改），出处见 docs/earth-game/fees-r5.md。
import type { CertDef } from '../core/types.ts';

export const CERTS: CertDef[] = [
	{ id: 'rsa', name: 'RSA 酒水服务证', career: 'bartender', price: 99, minutes: 240, payBonus: 0.15, where: { kinds: ['city', 'port', 'town'] }, hours: [9, 17], desc: '负责任地售酒：识别醉酒、拒绝售卖、查验证件。现场上课 4 小时。' },
	{ id: 'barista-cert', name: '咖啡师认证课', career: 'barista', price: 149, minutes: 300, payBonus: 0.15, where: { kinds: ['city', 'port'] }, hours: [8, 15], desc: '萃取、打奶、拉花，连带食品卫生单元，上 5 小时，结业有证书。' },
	{ id: 'bronze-medallion', name: '铜牌救生证', career: 'lifeguard', price: 219, minutes: 480, payBonus: 0.15, where: { tags: ['beach'] }, hours: [7, 10], desc: '海上救援、心肺复苏、急救，考核在海里进行。现实分两天共 14 小时，游戏里压成一天。' },
	{ id: 'wilderness-first-aid', name: '野外急救证', career: 'guide', price: 199, minutes: 300, payBonus: 0.15, where: { kinds: ['city', 'park'] }, hours: [8, 12], desc: '远离医院时怎么处理骨折、中暑、蛇咬。先在网上学理论，再来上 5 小时实操。' },
	{ id: 'mine-induction', name: '矿山安全入职证', career: 'miner', price: 350, minutes: 480, payBonus: 0.15, where: { kinds: ['mining', 'city'] }, hours: [7, 11], desc: '矿区安全规程、个人防护、紧急撤离。' },
	{ id: 'hr-licence', name: '重型卡车驾照', career: 'trucker', price: 1290, minutes: 480, payBonus: 0.15, where: { kinds: ['city', 'mining'] }, hours: [7, 11], desc: '驾校一天的培训加考核，过了换 HR 级驾照，能开大型单体货车。' },
	// 第 33 批新增：既是入行门槛（careers.ts 的 req.certs），也给对口职业加薪
	{ id: 'white-card', name: 'White Card 建筑安全卡', career: 'builder', price: 89, minutes: 240, payBonus: 0.1, where: { kinds: ['city', 'town', 'mining'] }, hours: [7, 13], desc: '工地入场资格（CPCWHS1001），现场上 4 小时，不能网上考。' },
	{ id: 'first-aid', name: '急救证（HLTAID011）', career: 'carer', price: 180, minutes: 480, payBonus: 0.1, where: { kinds: ['city', 'town'] }, hours: [8, 10], desc: '心肺复苏、止血，护理业入行门槛。课前先做网上预习，课堂一整天。' },
	{ id: 'tractor-ticket', name: '农机操作证', career: 'farmhand', price: 389, minutes: 480, payBonus: 0.15, where: { kinds: ['outback', 'town'], tags: ['wine'] }, hours: [7, 10], desc: '拖拉机的检查、挂农具、安全驾驶。现实连上两天，游戏里压成一天。' },
];
