// assets/js/groupTrade.js
// 共學小組「卡牌交易中心」引擎：
// - 重複卡保護（僅持有 >= 2 張才可上架／交換，永不清空個人最後 1 張圖鑑）
// - 同稀有度公平交換 ＋ 每日完成上限（3 筆）
// - Firebase Transaction 原子搶單／取消防競爭 ＋ 賣方收件匣（Inbox）自動核銷

import { getFirebaseDb } from "./firebaseConfig.js";
import { isTrialMode } from "./accessGate.js";
import {
  getTaipeiTodayKey,
  isUsingLocalSandbox,
  getSandboxRootForTrade,
  saveSandboxRootForTrade,
  pushGroupFeed
} from "./groupStore.js?v=20261208g2";

export const MAX_DAILY_TRADES = 3;
export const ANY_SAME_RARITY_ID = "__ANY_SAME_RARITY__";

function notifySandboxChanged() {
  try {
    window.dispatchEvent(new CustomEvent("chtidiom:sandbox-group-updated"));
  } catch {}
}

function getActor() {
  const snap = window.UserStore?.getState?.() || {};
  const uid = String(snap.userId || "50TEST").trim().toUpperCase();
  const p = snap.profile || {};
  const name = String(p.name || "").trim() || (uid === "50TEST" ? "試用學員" : uid);
  return { uid, name, cards: p.cards || {} };
}

function useSandbox(uid) {
  return isUsingLocalSandbox() || isTrialMode() || !uid || uid === "50TEST" || uid === "GUEST";
}

function generateTradeId() {
  return `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function normalizeCardImg(rawUrl) {
  const url = String(rawUrl || "").trim();
  if (!url) return "";
  const m = url.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/raw\/(.+)$/i);
  return m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}` : url;
}

export function countUserCompletedTradesToday(tradesObj = {}, uid = "") {
  const today = getTaipeiTodayKey();
  const cleanUid = String(uid || "").toUpperCase();
  return Object.values(tradesObj || {}).filter((t) => {
    if (!t || t.status !== "completed") return false;
    const dayKey = t.completedDate || getTaipeiTodayKey(t.completedAt || 0);
    if (dayKey !== today) return false;
    return t.fromUid === cleanUid || t.toUid === cleanUid;
  }).length;
}

/**
 * 上架換卡掛單（先驗證持有 >= 2 張並預扣 1 張進入託管，避免同張重複掛單或回收）
 */
export async function createTradeOffer(groupId, {
  offerCard,
  wantCard = null
} = {}, db = getFirebaseDb()) {
  const actor = getActor();
  const store = window.UserStore;
  if (!groupId || !offerCard?.id) throw new Error("請選擇要拿出來交換的多餘卡牌");
  const curCount = Number(actor.cards?.[offerCard.id] || 0);
  if (curCount < 2) {
    throw new Error(`「${offerCard.name}」目前只有 ${curCount} 張，為保護圖鑑至少須持有 2 張以上才能交換喔！`);
  }

  const offerRarity = String(offerCard.rarity || "N").toUpperCase();
  const wantId = wantCard?.id ? String(wantCard.id) : ANY_SAME_RARITY_ID;
  if (wantId !== ANY_SAME_RARITY_ID) {
    const wantRarity = String(wantCard.rarity || "N").toUpperCase();
    if (wantRarity !== offerRarity) {
      throw new Error(`為維持公平交易，請選擇同稀有度（${offerRarity}）的目標卡牌！`);
    }
    if (wantId === offerCard.id) {
      throw new Error("提供的卡牌與想換的卡牌不能是同一張喔！");
    }
  }

  const tradeId = generateTradeId();
  const tradeObj = {
    id: tradeId,
    status: "open",
    fromUid: actor.uid,
    fromName: actor.name,
    offerCardId: offerCard.id,
    offerCardName: offerCard.name || offerCard.id,
    offerRarity,
    offerImageUrl: normalizeCardImg(offerCard.imageUrl),
    wantCardId: wantId,
    wantCardName: wantId === ANY_SAME_RARITY_ID ? `任一 ${offerRarity} 稀有度卡` : (wantCard.name || wantId),
    wantRarity: offerRarity,
    wantImageUrl: wantId === ANY_SAME_RARITY_ID ? "" : normalizeCardImg(wantCard.imageUrl),
    createdAt: Date.now(),
    toUid: null,
    toName: null,
    deliveredCardId: null,
    deliveredCardName: null,
    completedAt: null,
    completedDate: null,
    settledByFrom: false,
    settledByTo: false
  };

  // 先從本地 UserStore 託管預扣 1 張
  if (store?.updateProfile) {
    let deducted = false;
    await store.updateProfile((p) => {
      p.cards = p.cards || {};
      const cnt = Number(p.cards[offerCard.id] || 0);
      if (cnt >= 2) {
        p.cards[offerCard.id] = cnt - 1;
        deducted = true;
      }
    }, "trade:escrow");
    if (!deducted) {
      throw new Error("卡牌數量不足 2 張，無法上架交換");
    }
  }

  const rollbackEscrow = async () => {
    if (store?.updateProfile) {
      await store.updateProfile((p) => {
        p.cards = p.cards || {};
        p.cards[offerCard.id] = Number(p.cards[offerCard.id] || 0) + 1;
      }, "trade:escrowRollback");
    }
  };

  try {
    if (useSandbox(actor.uid) || !db) {
      const sb = getSandboxRootForTrade();
      const grp = sb.groups[groupId];
      if (!grp) throw new Error("找不到小組資料");
      grp.trades = grp.trades || {};
      grp.trades[tradeId] = tradeObj;
      saveSandboxRootForTrade(sb);
      notifySandboxChanged();
      return tradeObj;
    }

    await db.ref(`groups/${groupId}/trades/${tradeId}`).set(tradeObj);
    return tradeObj;
  } catch (err) {
    await rollbackEscrow();
    throw err;
  }
}

/**
 * 賣方取消仍在架上的掛單（原子鎖定狀態為 cancelled，避免與他人搶單衝突；成功後退回託管卡牌）
 */
export async function cancelTradeOffer(groupId, tradeId, db = getFirebaseDb()) {
  const actor = getActor();
  const store = window.UserStore;
  if (!groupId || !tradeId) return false;

  let offerCardId = "";
  let offerCardName = "";

  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const tr = sb.groups[groupId]?.trades?.[tradeId];
    if (!tr || tr.status !== "open" || tr.fromUid !== actor.uid) {
      throw new Error("此掛單已完成或已取消，無法撤回");
    }
    tr.status = "cancelled";
    tr.cancelledAt = Date.now();
    offerCardId = tr.offerCardId;
    offerCardName = tr.offerCardName;
    saveSandboxRootForTrade(sb);
    notifySandboxChanged();
  } else {
    const ref = db.ref(`groups/${groupId}/trades/${tradeId}`);
    const tx = await ref.transaction((cur) => {
      if (!cur || cur.status !== "open" || cur.fromUid !== actor.uid) return;
      return {
        ...cur,
        status: "cancelled",
        cancelledAt: Date.now()
      };
    });
    if (!tx.committed) {
      throw new Error("此掛單剛剛已被交換或取消，無法撤回");
    }
    const finalVal = tx.snapshot.val();
    offerCardId = finalVal?.offerCardId || "";
    offerCardName = finalVal?.offerCardName || "";
  }

  if (offerCardId && store?.updateProfile) {
    await store.updateProfile((p) => {
      p.cards = p.cards || {};
      p.cards[offerCardId] = Number(p.cards[offerCardId] || 0) + 1;
    }, "trade:cancelled");
  }
  return { offerCardId, offerCardName };
}

/**
 * 買方接受交換（Transaction 原子鎖單，立即更新買方卡牌，並等待賣方收件匣自動核銷）
 */
export async function acceptTradeOffer(groupId, trade, {
  chosenGiveCard = null,
  allTrades = {}
} = {}, db = getFirebaseDb()) {
  const actor = getActor();
  const store = window.UserStore;
  if (!groupId || !trade?.id) throw new Error("找不到交易單");
  if (trade.status !== "open") throw new Error("此交易單已結束");
  if (trade.fromUid === actor.uid) throw new Error("不能跟自己交換卡牌喔！");

  const todayCount = countUserCompletedTradesToday(allTrades, actor.uid);
  if (todayCount >= MAX_DAILY_TRADES) {
    throw new Error(`今日交換次數已達上限（每日最多 ${MAX_DAILY_TRADES} 筆），明天再來換卡吧！`);
  }

  const giveCardId = trade.wantCardId === ANY_SAME_RARITY_ID
    ? String(chosenGiveCard?.id || "")
    : String(trade.wantCardId || "");
  const giveCardName = trade.wantCardId === ANY_SAME_RARITY_ID
    ? String(chosenGiveCard?.name || giveCardId)
    : String(trade.wantCardName || giveCardId);
  const giveRarity = trade.wantCardId === ANY_SAME_RARITY_ID
    ? String(chosenGiveCard?.rarity || "N").toUpperCase()
    : String(trade.wantRarity || "N").toUpperCase();

  if (!giveCardId) throw new Error("請選擇一張你持有多餘數量的同稀有度卡牌來交換");
  if (giveRarity !== String(trade.offerRarity || "N").toUpperCase()) {
    throw new Error(`此掛單需以 ${trade.offerRarity} 稀有度卡牌進行交換`);
  }
  const myHave = Number(actor.cards?.[giveCardId] || 0);
  if (myHave < 2) {
    throw new Error(`你持有的「${giveCardName}」不足 2 張（目前 ${myHave} 張），為保護圖鑑至少須保留 1 張喔！`);
  }

  const now = Date.now();
  const today = getTaipeiTodayKey(now);

  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const tr = sb.groups[groupId]?.trades?.[trade.id];
    if (!tr || tr.status !== "open") throw new Error("手慢一步！這筆掛單剛剛已經被其他隊友換走了。");
    tr.status = "completed";
    tr.toUid = actor.uid;
    tr.toName = actor.name;
    tr.deliveredCardId = giveCardId;
    tr.deliveredCardName = giveCardName;
    tr.completedAt = now;
    tr.completedDate = today;
    tr.settledByTo = true;
    tr.settledByFrom = false;
    saveSandboxRootForTrade(sb);
    notifySandboxChanged();
  } else {
    const ref = db.ref(`groups/${groupId}/trades/${trade.id}`);
    const tx = await ref.transaction((cur) => {
      if (!cur || cur.status !== "open" || cur.fromUid === actor.uid) return;
      return {
        ...cur,
        status: "completed",
        toUid: actor.uid,
        toName: actor.name,
        deliveredCardId: giveCardId,
        deliveredCardName: giveCardName,
        completedAt: now,
        completedDate: today,
        settledByTo: true,
        settledByFrom: false
      };
    });
    if (!tx.committed) {
      throw new Error("手慢一步！這筆掛單剛剛已經被其他隊友換走了。");
    }
  }

  // 原子鎖單成功後，立即更新接受者本地與雲端卡牌庫
  if (store?.updateProfile) {
    await store.updateProfile((p) => {
      p.cards = p.cards || {};
      p.cards[giveCardId] = Math.max(1, Number(p.cards[giveCardId] || 0) - 1);
      p.cards[trade.offerCardId] = Number(p.cards[trade.offerCardId] || 0) + 1;
    }, "trade:completed");
  }

  await pushGroupFeed(groupId, {
    type: "trade_done",
    actorUid: actor.uid,
    actorName: actor.name,
    payload: {
      partnerName: trade.fromName,
      offerCardName: trade.offerCardName,
      deliveredCardName: giveCardName,
      rarity: trade.offerRarity
    }
  }, db);

  return {
    receivedCardId: trade.offerCardId,
    receivedCardName: trade.offerCardName,
    givenCardId: giveCardId,
    givenCardName: giveCardName
  };
}

/**
 * 賣方收件匣（Inbox）自動核銷：檢查所有自己掛單且已被隊友成交的交易，自動入帳換得的卡牌
 */
export async function settleMyCompletedTrades(groupId, tradesObj = {}, db = getFirebaseDb()) {
  const actor = getActor();
  const store = window.UserStore;
  if (!groupId || !tradesObj || typeof tradesObj !== "object") return [];

  const pending = Object.values(tradesObj).filter(
    (t) => t && t.status === "completed" && t.fromUid === actor.uid && !t.settledByFrom && t.deliveredCardId
  );
  if (pending.length === 0) return [];

  const settledList = [];

  for (const tr of pending) {
    let claimed = false;
    if (useSandbox(actor.uid) || !db) {
      const sb = getSandboxRootForTrade();
      const target = sb.groups[groupId]?.trades?.[tr.id];
      if (target && target.status === "completed" && !target.settledByFrom) {
        target.settledByFrom = true;
        target.settledFromAt = Date.now();
        saveSandboxRootForTrade(sb);
        claimed = true;
      }
    } else {
      try {
        const tx = await db.ref(`groups/${groupId}/trades/${tr.id}/settledByFrom`).transaction((cur) => {
          if (cur === true) return;
          return true;
        });
        claimed = Boolean(tx.committed);
      } catch {
        claimed = false;
      }
    }

    if (claimed && store?.updateProfile) {
      await store.updateProfile((p) => {
        p.cards = p.cards || {};
        p.cards[tr.deliveredCardId] = Number(p.cards[tr.deliveredCardId] || 0) + 1;
      }, "trade:inboxSettled");
      settledList.push({
        tradeId: tr.id,
        cardId: tr.deliveredCardId,
        cardName: tr.deliveredCardName || tr.deliveredCardId,
        partnerName: tr.toName || "隊友"
      });
    }
  }

  if (settledList.length > 0 && useSandbox(actor.uid)) {
    notifySandboxChanged();
  }
  return settledList;
}
