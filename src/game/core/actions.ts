// 动作协议：客户端只发送「想做什么」，由服务端调用引擎结算并保存。
// action-parse.ts 的 parseAction 负责把不可信的网络输入校验成 GameAction；这里的 applyAction 把它分发给引擎。
// 事件的正文和选项在这里带上（结算必须有）：页面不要引用这个文件的值，只引用 action-parse.ts。
import '../data/events.ts';
import { watchNature } from './nature.ts';
import { travelOptions, applyJob, seekCare, buyProperty, moveIntoProperty, repayLoan, sellProperty, toggleRentOut, buyFurniture, relaxAtHome, napHome, sellFurniture, buyItem, sellItem, buyVehicle, doExperience, sellVehicle, sleepInVehicle, serviceVehicle, takeCert, takeQuestPhoto, takeCourse, gpsCheckIn, interactNpc, leaveHome, performActivity, quitJob, applyForHome, inspectHome, leaseAction, settleBondClaim, handleScam, resolveEvent, sleepHome, travel, useItem, workShift } from './engine.ts';
import { buyForRecipe, buyGroceries, cookRecipe, cookWithShopping, hostDinner, orderDelivery } from './cooking.ts';
import { refreshWishes, settleWishes } from './wishes.ts';
import { doHobby, goFishing } from './hobbies.ts';
import { settleStory } from './story.ts';
import { claimAchievement, settleSide, wearTitle } from './quests.ts';
import { rollDay } from './recap.ts';
import { actionCats, copyTally, finishTally, tallyCash } from './tally.ts';
import { capState, nextRev } from './character.ts';
import { pruneMoodlets } from './engine.ts';
import type { ActionResult, CoopDef, PlayerState, Region } from './types.ts';
import { resolveCoop, type CoopMember, type CoopResult } from './coop.ts';
import { resolveTrade } from './trade.ts';
import { claimWeekly } from './weekly.ts';
import { buyInsurance } from './insure.ts';
import { venueAction } from './venues.ts';
import { doVolunteer } from './volunteer.ts';
import { doPaper, paperGate } from './paperwork.ts';
import { takeTrip } from './trips.ts';
import { applyAbn, applyTfn, lodgeReturn } from './tax-actions.ts';
import { buyListing, sellToBuyer } from './secondhand.ts';
import { trailStep } from './trails.ts';
import { studyProgram } from './education.ts';
import { buyAsset, sellAsset } from './invest.ts';
import { marketView } from './market.ts';
import { askFlatmateOut, doChore, inviteFlatmate, resolveFlatEvent, setSublet } from './flat-actions.ts';
import { applyCard, buyFurnitureBnpl, buyPropertyWithLoan, buyVehicleWithLoan, carLoanBlocks, cashAdvance, openAccount, personalLoan, repayBank } from './bank.ts';
import { fail } from './engine.ts';
import { closeShop, doGig, getLicense, hireStaff, openShop, restockShop, settleBiz, tendShop } from './business.ts';
import { mindAction, settleMind } from './mind.ts';
import { clubSession, enterRace, joinClub, noteTraining, quitClub, runRace } from './sports.ts';
import { applyOnboard, settleOnboard } from './onboard.ts';
import { claimLive } from './live.ts';
import { blockPlayer, unblockPlayer } from './safety.ts';
import { settleDecay } from './relations.ts';
import { dayOf } from './time.ts';
import { adoptPet, boardPet, dogJoinsRun, petAction, petTravelBlocked } from './pets.ts';
import { applyVisa, settleVisa, takeIelts, visaWorkBlocked } from './immigration.ts';
import type { GameAction } from './action-parse.ts';

export { parseAction, type GameAction, type RentalOp } from './action-parse.ts';

/** 执行一个动作。成功时存档版本号 +1。now 为服务端的现实时间（毫秒），只有真实地点和路线动作用到；不传则这两类不可用 */
export function applyAction(state: PlayerState, region: Region, a: GameAction, now = 0): ActionResult {
	// 新手引导动作（v36）：只改 onboard 字段，不花时间，不算心愿和主线；有待处理事件时也能关提示。没有变化就不加版本号
	if (a.t === 'onboard') {
		const r = applyOnboard(state, a);
		return r.state === state ? r : { ...r, state: { ...r.state, rev: nextRev(state.rev) } };
	}
	const noVisa = visaWorkBlocked(state, a); // 签证过期不能工作（第 43 批）
	if (noVisa) return { ok: false, state, msg: noVisa };
	// 证件和办事：手续没办好的动作在这里拦下（合并 main 后只拦考重型卡车驾照，见 core/paperwork.ts paperGate）
	const gate = paperGate(state, a);
	if (gate) return { ok: false, state, msg: gate };
	let r: ActionResult;
	switch (a.t) {
		case 'travel': {
			const pet = petTravelBlocked(state, a.to, a.mode);
			r = pet ? { ok: false, state, msg: pet + '。' } : travel(state, region, a.to, a.mode);
			break;
		}
		case 'activity': r = performActivity(state, region, a.id); break;
		case 'event': r = resolveEvent(state, region, a.choice); break;
		case 'gps': r = gpsCheckIn(state, region, a.lat, a.lon, a.acc, now); break;
		case 'buy': r = buyItem(state, region, a.item); break;
		case 'use': r = useItem(state, region, a.item); break;
		case 'sell': r = sellItem(state, region, a.item); break;
		case 'npc': r = interactNpc(state, region, a.npc, a.act, a.item); break;
		case 'job': r = a.op === 'apply' ? applyJob(state, region, a.career) : a.op === 'work' ? workShift(state, region) : quitJob(state); break;
		case 'home':
			r = a.op === 'rent' ? applyForHome(state, region, a.home, a.term)
				: a.op === 'sleep' ? sleepHome(state, region)
				: a.op === 'nap' ? napHome(state, region)
				: a.op === 'cook' ? (a.buy && a.recipe ? cookWithShopping(state, region, a.recipe) : cookRecipe(state, region, a.recipe))
				: a.op === 'host' ? (a.buy ? cookWithShopping(state, region, a.recipe, true) : hostDinner(state, region, a.recipe))
				: a.op === 'delivery' ? orderDelivery(state, region)
				: a.op === 'relax' ? relaxAtHome(state, region)
				: leaveHome(state);
			break;
		case 'grocery': r = 'recipe' in a ? buyForRecipe(state, region, a.recipe, a.host) : buyGroceries(state, region, a.id, a.n); break;
		case 'rental':
			r = a.op === 'inspect' ? inspectHome(state, region, a.home)
				: a.op === 'accept' || a.op === 'dispute' ? settleBondClaim(state, region, a.op === 'dispute')
				: a.op === 'scam-pay' || a.op === 'scam-check' ? handleScam(state, region, a.op === 'scam-pay')
				: leaseAction(state, region, a.op);
			break;
		case 'flat':
			r = a.op === 'chore' ? doChore(state, region)
				: a.op === 'invite' ? inviteFlatmate(state, region, a.mate)
				: a.op === 'askout' ? askFlatmateOut(state, a.mate)
				: a.op === 'resolve' ? resolveFlatEvent(state, region, a.choice)
				: setSublet(state, region, a.op === 'sublet');
			break;
		case 'furniture': r = a.op === 'buy' ? buyFurniture(state, region, a.id) : sellFurniture(state, a.slot); break;
		case 'vehicle': {
			// 有车贷时，车是抵押物：卖车、换车（旧车折抵）都要先还清
			const held = a.op === 'buy' || a.op === 'sell' ? carLoanBlocks(state) : undefined;
			r = held ? fail(state, held) : a.op === 'buy' ? buyVehicle(state, region, a.id) : a.op === 'sell' ? sellVehicle(state, region) : a.op === 'service' ? serviceVehicle(state, region) : sleepInVehicle(state, region);
			break;
		}
		case 'bank':
			r = a.op === 'open' ? openAccount(state)
				: a.op === 'card' ? applyCard(state)
				: a.op === 'draw' ? cashAdvance(state, a.amount)
				: a.op === 'loan' ? personalLoan(state, a.amount)
				: a.op === 'carloan' ? (carLoanBlocks(state) ? fail(state, carLoanBlocks(state)!) : buyVehicleWithLoan(state, region, a.id))
				: a.op === 'bnpl' ? buyFurnitureBnpl(state, region, a.id, a.ack)
				: a.op === 'repay' ? repayBank(state, a.kind, a.amount)
				: fail(state, '未知的银行操作。');
			break;
		case 'property':
			r = a.op === 'buy' ? (a.loan ? buyPropertyWithLoan(state, region, a.id) : buyProperty(state, region, a.id, false))
				: a.op === 'sell' ? sellProperty(state, a.id)
				: a.op === 'movein' ? moveIntoProperty(state, a.id)
				: a.op === 'repay' ? repayLoan(state, a.id, a.amount)
				: toggleRentOut(state, a.id);
			break;
		case 'course': r = takeCourse(state, region, a.id); break;
		case 'cert': r = takeCert(state, region, a.id); break;
		case 'study': r = studyProgram(state, region, a.id); break;
		case 'fish': r = goFishing(state, region); break;
		case 'photo': r = takeQuestPhoto(state, region); break;
		case 'hobby': r = doHobby(state, region, a.id); break;
		case 'experience': r = doExperience(state, region, a.id); break;
		case 'nature': r = watchNature(state, region, a.id); break;
		case 'venue':
			r = venueAction(state, region, a, now);
			// GPS 联动：在真实地点跑步时狗跟着去，算遛过（r.state 是引擎新建的对象，可以原地改）
			if (r.ok && !r.collapsed && a.op === 'run') r = { ...r, msg: r.msg + dogJoinsRun(r.state, region) };
			break;
		case 'pet':
			r = a.op === 'adopt' ? adoptPet(state, region, a.kind, a.from, a.name) : a.op === 'board' ? boardPet(state, region, a.days) : petAction(state, region, a.op);
			break;
		case 'asset': r = a.op === 'buy' ? buyAsset(state, region, a.id, a.amount) : sellAsset(state, region, a.id, a.amount); break;
		case 'live': r = claimLive(state, region, a.id, now); break;
		case 'trail': r = trailStep(state, region, a, now); break;
		case 'claim': r = claimAchievement(state, region, a.id); break;
		case 'title': r = wearTitle(state, a.id); break;
		case 'visa': r = a.op === 'ielts' ? takeIelts(state, region) : applyVisa(state, region, a.route); break;
		case 'care': r = seekCare(state, region, a.kind); break;
		case 'insure': r = buyInsurance(state, a.id); break;
		case 'sport':
			r = a.op === 'enter' ? enterRace(state, region, a.id)
				: a.op === 'race' ? runRace(state, region, a.id)
				: a.op === 'join' ? joinClub(state, a.id)
				: a.op === 'club' ? clubSession(state, region)
				: quitClub(state);
			break;
		case 'mind': r = mindAction(state, region, a.op); break;
		case 'swap': r = a.op === 'buy' ? buyListing(state, region, a.id, a.ref, a.how, a.haggle) : sellToBuyer(state, region, a.kind, a.ref, a.buyer, a.verify); break;
		case 'biz':
			r = a.op === 'gig' ? doGig(state, region, a.id)
				: a.op === 'license' ? getLicense(state, region, a.id)
				: a.op === 'open' ? openShop(state, region, a.shop, a.site)
				: a.op === 'restock' ? restockShop(state, region, a.qty)
				: a.op === 'tend' ? tendShop(state, region)
				: a.op === 'close' ? closeShop(state, region)
				: hireStaff(state, region, a.op);
			break;
		case 'tax': r = a.op === 'tfn' ? applyTfn(state) : a.op === 'abn' ? applyAbn(state) : lodgeReturn(state); break;
		case 'volunteer': r = doVolunteer(state, region, a.id, now); break;
		case 'paper': r = doPaper(state, region, a.id); break;
		case 'trip': r = takeTrip(state, region, a.dest, a.days, a.sublet === true); break;
	}
	// resolveEvent 在“待处理事件已失效”时会返回 ok:false 但清掉了 pending，这个修正也要保存
	const changed = r.ok || r.state !== state;
	if (!changed) return r;
	let msg = r.msg;
	if (r.ok) {
		// 成功的动作：结算心愿（r.state 是引擎新建的对象，可以原地改）；途中晕倒不算完成
		if (!r.collapsed) {
			const cashBefore = r.state.cash; // 生涯统计：下面主线、支线、新手引导发的钱记「奖励」
			const done = settleWishes(state, r.state, a);
			if (done.length) msg += ` ✨ 心愿达成：${done.join('、')}`;
			const chapters = settleStory(state, r.state, a);
			if (chapters.length) msg += ` 📖 ${chapters.join('、')}`;
			// 支线放在主线之后：这次动作写完了一章，以这一章为解锁条件的支线马上接下（但这次动作不算进去）
			const sides = settleSide(state, r.state, a);
			if (sides.length) msg += ` 🧩 ${sides.join('、')}`;
			const feats = settleOnboard(r.state);
			if (feats.length) msg += ` 🔓 新出现：${feats.map((f) => f.name).join('、')}`;
			if (r.state.tally && r.state.cash !== cashBefore) {
				r.state.tally = copyTally(r.state.tally); // r.state 可能和旧存档共用 tally 对象，先拷一份再记
				tallyCash(r.state, 'reward', r.state.cash - cashBefore);
			}
			noteTraining(r.state, a); // 日常运动记一次训练（跑步、游泳、健身……，见 core/sports.ts）
		} else refreshWishes(r.state); // 跨日晕倒也要换成新一天的心愿
		pruneMoodlets(r.state);
		// 自己的店结算到昨天（没有店时什么也不做、不消耗随机数）；结算出的钱单独记成「工作与零工」，不算到这次动作头上（合并 main 后）
		const bizCash = r.state.cash;
		// 第二十六轮 U3：按动作开始前的签证结算（结算的都是这次动作之前或途中的日子）：刚续签的这次动作，补结的过期日子照样停业
		msg += settleBiz(r.state, region, state.visa);
		if (r.state.tally && r.state.cash !== bizCash) {
			r.state.tally = copyTally(r.state.tally);
			tallyCash(r.state, 'work', r.state.cash - bizCash);
		}
		settleMind(r.state, dayOf(state.clock)); // 跨过午夜：结算孤独、思乡、压力和低落天数（同一天什么也不做）
		const visaNote = settleVisa(state, r.state, !r.collapsed, a); // 签证：记经验、毕业、到期提醒和过期（第 43 批）；途中晕倒的班不记经验
		if (visaNote) msg += ` ${visaNote}`;
	}
	// 跨过午夜：好久没来往的关系变淡（第 29 批）。按动作开始前后的游戏日结算，失败的动作不推进时间
	const out = capState({ ...settleDecay(r.state, dayOf(state.clock), dayOf(r.state.clock)), rev: nextRev(state.rev) });
	if (r.ok) rollDay(out); // 跨过午夜：把上一天的变化记成「昨天回顾」（晕倒住院也算）；在钳制数值之后记，记号不越过存档上限
	// 生涯统计：收支按类别、出行公里、里程碑、周年小结（career-stats.md）。公里只算真的到了目的地的出行
	if (r.ok) finishTally(state, out, actionCats(a), a.t === 'travel' && out.loc === a.to && state.loc !== a.to ? travelOptions(state, region).find((o) => o.to === a.to && o.mode === a.mode)?.km ?? 0 : 0);
	return { ...r, msg, state: out };
}

/**
 * 共同事件的结算（只由服务端在凑齐人后调用，客户端不能直接发起）：团队检定后，每个人的结果走和 applyAction 一样的收尾
 * ——清理过期心情、钳制数值、版本号加一；跨日时换新心愿；记下当天做过（每种每 COOP_COOLDOWN_DAYS 个游戏日一次）。成员事先由调用方用 coopBlocked 检查过。
 */
export function applyCoop(def: CoopDef, region: Region, members: CoopMember[]): CoopResult {
	const r = resolveCoop(def, region, members);
	const results = r.results.map((x, i) => {
		// 共同事件不算任何心愿，但跨过午夜时要换成新一天的心愿（同一天时 refreshWishes 什么也不做）
		refreshWishes(x.state);
		pruneMoodlets(x.state);
		settleMind(x.state, dayOf(members[i].state.clock));
		const out = capState({ ...settleDecay(x.state, dayOf(members[i].state.clock), dayOf(x.state.clock)), rev: nextRev(members[i].state.rev) });
		rollDay(out);
		finishTally(members[i].state, out, ['social', 'social']);
		return { ...x, state: out };
	});
	return { ...r, results };
}

/**
 * 玩家之间的一次交易（送礼 price=0、二手摊 price>0）。只由服务端在锁住双方存档后调用。
 * 双方各自走 applyAction 一样的收尾：清理心情、钳制数值、版本号加一。失败返回原因字符串。
 */
export function applyTrade(from: PlayerState, to: PlayerState, itemId: string, price: number, day: number, names: { from: string; to: string }): { from: PlayerState; to: PlayerState } | string {
	const r = resolveTrade(from, to, itemId, price, day, names);
	if (typeof r === 'string') return r;
	const fin = (s: PlayerState, prev: PlayerState) => {
		pruneMoodlets(s);
		const out = capState({ ...s, rev: nextRev(prev.rev) });
		finishTally(prev, out, ['social', 'social']);
		return out;
	};
	return { from: fin(r.from, from), to: fin(r.to, to) };
}

/** 领全服周目标的奖励（全服累计数由服务端传入）：和 applyAction 一样的收尾 */
export function applyWeeklyClaim(state: PlayerState, week: number, count: number): ActionResult {
	const r = claimWeekly(state, week, count);
	if (!r.ok) return r;
	pruneMoodlets(r.state);
	const out = capState({ ...r.state, rev: nextRev(state.rev) });
	finishTally(state, out, ['reward', 'reward']);
	return { ...r, state: out };
}

/**
 * 屏蔽 / 解除屏蔽（第 24 批）：只由服务端调用（屏蔽对象由服务端按哈希或留言查实）。和 applyAction 一样版本号加一。
 * 屏蔽名单只影响自己看到什么、谁能给自己送礼，不改游戏数值。
 */
export function applyBlock(state: PlayerState, op: 'block' | 'unblock', p: { hash: string; name: string; avatar: string }, day: number, selfHash?: string): ActionResult {
	const next = op === 'block' ? blockPlayer(state, p, day, selfHash) : unblockPlayer(state, p.hash);
	if (typeof next === 'string') return { ok: false, state, msg: next };
	if (next === state) return { ok: false, state, msg: op === 'block' ? '已经屏蔽过了。' : '没有屏蔽这位玩家。' };
	const msg = op === 'block' ? `已屏蔽${p.name}：看不到对方的聊天、表情、留言和挂单，对方也送不了你东西。` : `已解除对${p.name}的屏蔽。`;
	return { ok: true, state: capState({ ...next, rev: nextRev(state.rev) }), msg };
}

/** 发给客户端的存档：隐去随机数种子，客户端无法预知检定结果 */
export function publicState(state: PlayerState): PlayerState {
	// 两个种子都不能给客户端：知道种子就能推算以后的随机结果和行情。行情改由服务端算好放进 quotes（只到今天）
	// rngKey（v106）是检定和行情的密钥，同样不能给；held 是服务端寄存的未知 id，界面用不到
	return { ...state, seed: 0, marketSeed: 0, rngKey: '', rngDay: 0, held: {}, quotes: marketView(state) };
}
