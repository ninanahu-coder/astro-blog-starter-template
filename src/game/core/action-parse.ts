// 动作协议的前半：把不可信的输入校验成 GameAction。页面（离线排队）和服务器都用；
// 结算在 actions.ts（只有服务器用，带着全部事件正文），页面只引用这个文件，才不会把正文打进首屏。
import { GROCER_BATCH_MAX } from '../data/cooking.ts';
import { HOBBY_IDS, type HobbyId } from '../data/hobbies.ts';
import { TITLE_RE } from './titles.ts';
import type { NpcAction, TravelMode, VenueOp } from './types.ts';
import { SWAP_GOODS, type SwapKind } from '../data/secondhand.ts';
import { VENUE_OPS } from '../data/venues.ts';
import { DEBT_KINDS, type DebtKind } from '../data/credit.ts';
import { MIND_ACTS, type MindOp } from '../data/mind.ts';
import { CARE, type CareKind } from '../data/health.ts';
import { parseOnboardOp, type OnboardOp } from './onboard.ts';
import { LIVE_ID_RE } from './live.ts';
import { PET_OPS, type PetOp } from './pets.ts';
import { PET, PET_KINDS } from '../data/pets.ts';
import { VISA_ROUTES } from '../data/visas.ts';

/** 银行动作金额的上限（远高于任何产品额度，只防坏输入） */
const BANK_AMOUNT_MAX = 1e6;

export type GameAction =
	| { t: 'travel'; to: string; mode: TravelMode }
	| { t: 'tax'; op: 'tfn' | 'abn' | 'lodge' } // 税务：申请 TFN、注册 ABN、申报上一财年
	| { t: 'activity'; id: string }
	| { t: 'event'; choice: number }
	| { t: 'gps'; lat: number; lon: number; acc?: number } // acc：定位精度（米）；旧客户端不带，服务端会拒绝并提示刷新
	| { t: 'buy'; item: string }
	| { t: 'use'; item: string }
	| { t: 'sell'; item: string }
	| { t: 'npc'; npc: string; act: NpcAction; item?: string }
	| { t: 'job'; op: 'apply'; career: string }
	| { t: 'job'; op: 'work' | 'quit' }
	| { t: 'home'; op: 'rent'; home: string; term?: 'fixed' | 'periodic' } // 递申请（营地直接租）；term 不写为固定期限
	| { t: 'home'; op: 'sleep' | 'nap' | 'leave' | 'relax' | 'delivery' } // nap：在家补觉（时间和睡眠）
	| { t: 'home'; op: 'cook'; recipe?: string; buy?: true } // 不带 recipe：随手做一顿（旧客户端）；buy：缺的食材先一趟买齐再做
	| { t: 'home'; op: 'host'; recipe: string; buy?: true }
	| { t: 'grocery'; id: string; n: number }
	| { t: 'grocery'; recipe: string; host?: true } // 按菜一趟买齐缺的食材（host：按请客一桌的量）
	| { t: 'rental'; op: 'inspect'; home: string } // 租房市场：看房
	| { t: 'rental'; op: RentalOp }
	| { t: 'flat'; op: 'chore' | 'sublet' | 'unsublet' }
	| { t: 'flat'; op: 'invite' | 'askout'; mate: string }
	| { t: 'flat'; op: 'resolve'; choice: number }
	| { t: 'furniture'; op: 'buy'; id: string }
	| { t: 'furniture'; op: 'sell'; slot: string }
	| { t: 'property'; op: 'buy'; id: string; loan: boolean }
	| { t: 'property'; op: 'sell' | 'movein' | 'rentout'; id: string }
	| { t: 'property'; op: 'repay'; id: string; amount: number }
	| { t: 'bank'; op: 'open' | 'card' }
	| { t: 'bank'; op: 'draw' | 'loan'; amount: number }
	| { t: 'bank'; op: 'carloan'; id: string }
	| { t: 'bank'; op: 'bnpl'; id: string; ack: true } // ack：玩家确认看过风险提示，不带就不受理
	| { t: 'bank'; op: 'repay'; kind: DebtKind; amount: number }
	| { t: 'vehicle'; op: 'buy'; id: string }
	| { t: 'vehicle'; op: 'sell' | 'sleep' | 'service' }
	| { t: 'course'; id: string }
	| { t: 'cert'; id: string }
	| { t: 'study'; id: string }
	| { t: 'fish' }
	| { t: 'photo' }
	| { t: 'hobby'; id: HobbyId }
	| { t: 'experience'; id: string }
	| { t: 'nature'; id: string } // 看自然现象（core/nature.ts）
	| { t: 'claim'; id: string } // 领成就奖励（第 28 批）
	| { t: 'title'; id: string } // 佩戴称号，'' 为摘下
	| { t: 'live'; id: string }
	| { t: 'asset'; op: 'buy' | 'sell'; id: string; amount: number }
	| { t: 'venue'; venue: string; op: VenueOp; lat: number; lon: number; acc: number }
	| { t: 'pet'; op: 'adopt'; kind: string; from: 'shelter' | 'breeder'; name?: string }
	| { t: 'pet'; op: 'board'; days: number }
	| { t: 'pet'; op: PetOp }
	| { t: 'trail'; lat: number; lon: number; acc: number }
	| ({ t: 'onboard' } & OnboardOp)
	| { t: 'visa'; op: 'apply'; route: string }
	| { t: 'visa'; op: 'ielts' }
	| { t: 'care'; kind: CareKind } // 看病（健康系统第 1 版）
	| { t: 'insure'; id: string } // 买 / 续保险（第 43 批）
	| { t: 'sport'; op: 'enter' | 'race' | 'join'; id: string }
	| { t: 'sport'; op: 'club' | 'quit' } // 运动和比赛（第 43 批）
	| { t: 'mind'; op: MindOp } // 主动调节心情：给家里打视频、找人聊聊（第 43 批）
	| { t: 'swap'; op: 'buy'; id: string; ref: string; how: 'pickup' | 'prepay'; haggle: boolean } // 二手市场：买一条挂单（价格、骗局由服务端算）
	| { t: 'swap'; op: 'sell'; kind: SwapKind; ref: string; buyer: number; verify: boolean } // 二手市场：卖给第 buyer 个买家；verify＝等钱到账再交货
	| { t: 'biz'; op: 'gig' | 'license'; id: string }
	| { t: 'biz'; op: 'open'; shop: string; site: string }
	| { t: 'biz'; op: 'restock'; qty: number }
	| { t: 'biz'; op: 'hire' | 'fire' | 'tend' | 'close' } // 副业与小生意（第 43 批）
	| { t: 'volunteer'; id: string } // 志愿者（第 43 批）
	| { t: 'paper'; id: string } // 证件和办事（落地清单，core/paperwork.ts）
	| { t: 'trip'; dest: string; days: number; sublet?: boolean }; // 离开地图的旅行（跨州、回国），见 core/trips.ts；sublet：一起转租（第二十八轮 A15）

/** 租房市场：交入住检查报告、报修、续约、接受或申诉押金扣款、骗租广告（转钱 / 核实） */
export type RentalOp = 'report' | 'repair' | 'renew' | 'accept' | 'dispute' | 'scam-pay' | 'scam-check';
const RENTAL_OPS: RentalOp[] = ['report', 'repair', 'renew', 'accept', 'dispute', 'scam-pay', 'scam-check'];

const MODES: TravelMode[] = ['road', 'track', 'ferry', 'air', 'transit', 'rail', 'walk'];
const NPC_ACTS: NpcAction[] = ['chat', 'gift', 'help', 'perk', 'favor', 'bond', 'unbond'];
const ID = /^[a-z0-9-]{1,40}$/;

const str = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 校验网络输入；格式不对返回 null（只查形状，合不合规则由引擎判断） */
export function parseAction(raw: unknown): GameAction | null {
	if (!raw || typeof raw !== 'object') return null;
	const a = raw as Record<string, unknown>;
	switch (a.t) {
		case 'travel':
			return str(a.to) && MODES.includes(a.mode as TravelMode) ? { t: 'travel', to: a.to, mode: a.mode as TravelMode } : null;
		case 'activity':
			return str(a.id) ? { t: 'activity', id: a.id } : null;
		case 'event':
			return Number.isInteger(a.choice) && (a.choice as number) >= 0 && (a.choice as number) < 10 ? { t: 'event', choice: a.choice as number } : null;
		case 'gps':
			if (!finite(a.lat) || !finite(a.lon) || Math.abs(a.lat) > 90 || Math.abs(a.lon) > 180) return null;
			if (a.acc === undefined) return { t: 'gps', lat: a.lat, lon: a.lon }; // 旧客户端：交给 gpsCheckIn 提示刷新
			return finite(a.acc) && a.acc >= 0 && a.acc <= 1e6 ? { t: 'gps', lat: a.lat, lon: a.lon, acc: a.acc } : null;
		case 'buy':
		case 'use':
		case 'sell':
			return str(a.item) ? { t: a.t, item: a.item } : null;
		case 'npc':
			if (!str(a.npc) || !NPC_ACTS.includes(a.act as NpcAction)) return null;
			if (a.item === undefined) return { t: 'npc', npc: a.npc, act: a.act as NpcAction };
			return a.act === 'gift' && str(a.item) ? { t: 'npc', npc: a.npc, act: 'gift', item: a.item } : null;
		case 'care':
			return CARE.some((c) => c.id === a.kind) ? { t: 'care', kind: a.kind as CareKind } : null;
		case 'venue':
			return str(a.venue) && VENUE_OPS.some((o) => o.id === a.op) && finite(a.lat) && finite(a.lon) && finite(a.acc) && Math.abs(a.lat) <= 90 && Math.abs(a.lon) <= 180 && a.acc >= 0 && a.acc <= 10000
				? { t: 'venue', venue: a.venue, op: a.op as VenueOp, lat: a.lat, lon: a.lon, acc: a.acc }
				: null;
		case 'trail':
			return finite(a.lat) && finite(a.lon) && finite(a.acc) && Math.abs(a.lat) <= 90 && Math.abs(a.lon) <= 180 && a.acc >= 0 && a.acc <= 10000
				? { t: 'trail', lat: a.lat, lon: a.lon, acc: a.acc }
				: null;
		case 'job':
			if (a.op === 'apply') return str(a.career) ? { t: 'job', op: 'apply', career: a.career } : null;
			return a.op === 'work' || a.op === 'quit' ? { t: 'job', op: a.op } : null;
		case 'home':
			if (a.op === 'rent') {
				if (!str(a.home) || (a.term !== undefined && a.term !== 'fixed' && a.term !== 'periodic')) return null;
				return a.term ? { t: 'home', op: 'rent', home: a.home, term: a.term } : { t: 'home', op: 'rent', home: a.home };
			}
			if (a.buy !== undefined && a.buy !== true) return null;
			if (a.op === 'cook') {
				if (a.recipe === undefined) return a.buy ? null : { t: 'home', op: 'cook' };
				if (!str(a.recipe)) return null;
				return a.buy ? { t: 'home', op: 'cook', recipe: a.recipe, buy: true } : { t: 'home', op: 'cook', recipe: a.recipe };
			}
			if (a.op === 'host') return !str(a.recipe) ? null : a.buy ? { t: 'home', op: 'host', recipe: a.recipe, buy: true } : { t: 'home', op: 'host', recipe: a.recipe };
			return a.op === 'sleep' || a.op === 'nap' || a.op === 'leave' || a.op === 'relax' || a.op === 'delivery' ? { t: 'home', op: a.op } : null;
		case 'grocery':
			if (a.recipe !== undefined) {
				if (!str(a.recipe) || a.id !== undefined || (a.host !== undefined && a.host !== true)) return null;
				return a.host ? { t: 'grocery', recipe: a.recipe, host: true } : { t: 'grocery', recipe: a.recipe };
			}
			return str(a.id) && Number.isInteger(a.n) && (a.n as number) >= 1 && (a.n as number) <= GROCER_BATCH_MAX ? { t: 'grocery', id: a.id, n: a.n as number } : null;
		case 'rental':
			if (a.op === 'inspect') return str(a.home) ? { t: 'rental', op: 'inspect', home: a.home } : null;
			return RENTAL_OPS.includes(a.op as RentalOp) ? { t: 'rental', op: a.op as RentalOp } : null;
		case 'flat':
			if (a.op === 'invite' || a.op === 'askout') return str(a.mate) ? { t: 'flat', op: a.op, mate: a.mate } : null;
			if (a.op === 'resolve') return Number.isInteger(a.choice) && (a.choice as number) >= 0 && (a.choice as number) < 10 ? { t: 'flat', op: 'resolve', choice: a.choice as number } : null;
			return a.op === 'chore' || a.op === 'sublet' || a.op === 'unsublet' ? { t: 'flat', op: a.op } : null;
		case 'furniture':
			if (a.op === 'buy') return str(a.id) ? { t: 'furniture', op: 'buy', id: a.id } : null;
			return a.op === 'sell' && str(a.slot) ? { t: 'furniture', op: 'sell', slot: a.slot } : null;
		case 'vehicle':
			if (a.op === 'buy') return str(a.id) ? { t: 'vehicle', op: 'buy', id: a.id } : null;
			return a.op === 'sell' || a.op === 'sleep' || a.op === 'service' ? { t: 'vehicle', op: a.op } : null;
		case 'fish':
		case 'photo':
			return { t: a.t };
		case 'hobby':
			return HOBBY_IDS.includes(a.id as HobbyId) && a.id !== 'fishing' ? { t: 'hobby', id: a.id as HobbyId } : null;
		case 'course':
		case 'cert':
		case 'study':
		case 'experience':
		case 'nature':
		case 'paper':
		case 'volunteer':
		case 'insure':
			return str(a.id) ? { t: a.t, id: a.id } : null;
		case 'trip':
			return str(a.dest) && Number.isInteger(a.days) && (a.days as number) >= 1 && (a.days as number) <= 60 ? { t: 'trip', dest: a.dest, days: a.days as number, ...(a.sublet === true ? { sublet: true } : {}) } : null;
		case 'bank': {
			// 金额：正整数、有上限；利率、额度、期数都不收客户端的，由服务端按规则算
			const amount = finite(a.amount) && a.amount >= 1 && a.amount <= BANK_AMOUNT_MAX ? Math.floor(a.amount) : null;
			if (a.op === 'open' || a.op === 'card') return { t: 'bank', op: a.op };
			if (a.op === 'draw' || a.op === 'loan') return amount ? { t: 'bank', op: a.op, amount } : null;
			if (a.op === 'carloan') return str(a.id) ? { t: 'bank', op: 'carloan', id: a.id } : null;
			if (a.op === 'bnpl') return str(a.id) && a.ack === true ? { t: 'bank', op: 'bnpl', id: a.id, ack: true } : null;
			if (a.op === 'repay') return amount && DEBT_KINDS.includes(a.kind as DebtKind) ? { t: 'bank', op: 'repay', kind: a.kind as DebtKind, amount } : null;
			return null;
		}
		case 'swap':
			// 只收形状合法的字段；客户端发来的价格等多余字段一律丢掉
			if (a.op === 'buy') return str(a.id) && str(a.ref) && (a.how === 'pickup' || a.how === 'prepay') ? { t: 'swap', op: 'buy', id: a.id, ref: a.ref, how: a.how, haggle: a.haggle === true } : null;
			if (a.op !== 'sell' || !str(a.ref) || !SWAP_GOODS.some((g) => g.kind === a.kind && g.ref === a.ref)) return null;
			return Number.isInteger(a.buyer) && (a.buyer as number) >= 0 && (a.buyer as number) < 10 ? { t: 'swap', op: 'sell', kind: a.kind as SwapKind, ref: a.ref, buyer: a.buyer as number, verify: a.verify === true } : null;
		case 'sport':
			if (a.op === 'enter' || a.op === 'race' || a.op === 'join') return str(a.id) ? { t: 'sport', op: a.op, id: a.id } : null;
			return a.op === 'club' || a.op === 'quit' ? { t: 'sport', op: a.op } : null;
		case 'claim':
			return str(a.id) ? { t: 'claim', id: a.id } : null;
		case 'title':
			return a.id === '' || (typeof a.id === 'string' && TITLE_RE.test(a.id)) ? { t: 'title', id: a.id as string } : null;
		case 'live':
			return typeof a.id === 'string' && LIVE_ID_RE.test(a.id) ? { t: 'live', id: a.id } : null;
		case 'pet':
			if (a.op === 'adopt') {
				if (!PET_KINDS.some((k) => k.id === a.kind) || (a.from !== 'shelter' && a.from !== 'breeder')) return null;
				if (a.name === undefined) return { t: 'pet', op: 'adopt', kind: a.kind as string, from: a.from };
				// 名字是玩家输入：只查类型和长度，过滤和截断由引擎（cleanName）做
				return typeof a.name === 'string' && a.name.length <= 40 ? { t: 'pet', op: 'adopt', kind: a.kind as string, from: a.from, name: a.name } : null;
			}
			if (a.op === 'board') return Number.isInteger(a.days) && (a.days as number) >= 1 && (a.days as number) <= PET.boardMaxDays ? { t: 'pet', op: 'board', days: a.days as number } : null;
			return PET_OPS.includes(a.op as PetOp) ? { t: 'pet', op: a.op as PetOp } : null;
		case 'visa':
			if (a.op === 'ielts') return { t: 'visa', op: 'ielts' };
			return a.op === 'apply' && typeof a.route === 'string' && VISA_ROUTES.some((r) => r.id === a.route) ? { t: 'visa', op: 'apply', route: a.route } : null;
		case 'property':
			if (!str(a.id)) return null;
			if (a.op === 'buy') return { t: 'property', op: 'buy', id: a.id, loan: a.loan === true };
			if (a.op === 'repay') return finite(a.amount) && a.amount > 0 && a.amount <= 1e9 ? { t: 'property', op: 'repay', id: a.id, amount: Math.floor(a.amount) } : null;
			return a.op === 'sell' || a.op === 'movein' || a.op === 'rentout' ? { t: 'property', op: a.op, id: a.id } : null;
		case 'tax':
			return a.op === 'tfn' || a.op === 'abn' || a.op === 'lodge' ? { t: 'tax', op: a.op } : null;
		case 'biz':
			if (a.op === 'gig' || a.op === 'license') return str(a.id) ? { t: 'biz', op: a.op, id: a.id } : null;
			if (a.op === 'open') return str(a.shop) && str(a.site) ? { t: 'biz', op: 'open', shop: a.shop, site: a.site } : null;
			if (a.op === 'restock') return Number.isInteger(a.qty) && (a.qty as number) >= 1 && (a.qty as number) <= 1000 ? { t: 'biz', op: 'restock', qty: a.qty as number } : null;
			return a.op === 'hire' || a.op === 'fire' || a.op === 'tend' || a.op === 'close' ? { t: 'biz', op: a.op } : null;
		case 'mind':
			return typeof a.op === 'string' && Object.hasOwn(MIND_ACTS, a.op) ? { t: 'mind', op: a.op as MindOp } : null;
		case 'onboard': {
			const o = parseOnboardOp(a);
			return o ? { t: 'onboard', ...o } : null;
		}
		case 'asset':
			return str(a.id) && (a.op === 'buy' || a.op === 'sell') && finite(a.amount) && a.amount > 0 && a.amount <= 1e9 ? { t: 'asset', op: a.op, id: a.id, amount: a.amount } : null;
		default:
			return null;
	}
}
