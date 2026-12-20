// assets/js/groupTrade.js
// 共學小組「卡牌互助中心」引擎（直接送卡 ＋ 自由交換）：
// - 重複卡保護（僅持有 >= 2 張才可送人或交換，永不清空個人最後 1 張圖鑑）
// - 支援「🎁 直接送給隊友 1 張」（每日上限 5 張）與「🤝 上架交換」（每日上限 3 筆，不限稀有度）
// - Firebase Transaction 原子搶單／領取防競爭 ＋ 收件匣（Inbox）自動核銷入庫

import { getFirebaseDb } from "./firebaseConfig.js";
import { isTrialMode } from "./accessGate.js";
import { isSecretCardId } from "./cardRules.js";
import {
  getTaipeiTodayKey,
  isUsingLocalSandbox,
  getSandboxRootForTrade,
  saveSandboxRootForTrade,
  pushGroupFeed,
  updateMemberWishlist
} from "./groupStore.js?v=20261209c";

function assertNotSecretCard(card, cardsMeta = null) {
  if (!card) return;
  if (card.isSecret === true || String(card.rarity || "").trim().toUpperCase() === "SP") {
    throw new Error(`「${card.name || card.id}」為終極隱藏卡，僅限本人集滿 12 張親自抽卡獲得，不可贈送或交換！`);
  }
  if (cardsMeta && isSecretCardId(card.id, cardsMeta)) {
    throw new Error(`「${card.name || card.id}」為終極隱藏卡，僅限本人集滿 12 張親自抽卡獲得，不可贈送或交換！`);
  }
}

export const MAX_DAILY_TRADES = 3;
export const MAX_DAILY_GIFTS = 5;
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

function generateGiftId() {
  return `gf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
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

export function countUserGiftsSentToday(giftsObj = {}, uid = "") {
  const today = getTaipeiTodayKey();
  const cleanUid = String(uid || "").toUpperCase();
  return Object.values(giftsObj || {}).filter((g) => {
    if (!g || g.fromUid !== cleanUid) return false;
    const dayKey = g.createdDate || getTaipeiTodayKey(g.createdAt || 0);
    return dayKey === today;
  }).length;
}

// ==================== 🎁 直接送出 1 張多餘卡給隊友 ====================
export async function sendDirectCardGift(groupId, {
  card,
  targetUid,
  targetName,
  allGifts = {},
  cardsMeta = null
} = {}, db = getFirebaseDb()) {
  const actor = getActor();
  const store = window.UserStore;
  if (!groupId || !card?.id) throw new Error("請選擇要送出的重複卡牌");
  assertNotSecretCard(card, cardsMeta);
  const cleanTargetUid = String(targetUid || "").trim().toUpperCase();
  if (!cleanTargetUid || cleanTargetUid === actor.uid) {
    throw new Error("請選擇一位同組隊友來贈送卡牌");
  }

  const sentToday = countUserGiftsSentToday(allGifts, actor.uid);
  if (sentToday >= MAX_DAILY_GIFTS) {
    throw new Error(`今日贈卡次數已達上限（每日最多送 ${MAX_DAILY_GIFTS} 張），明天再繼續分享吧！`);
  }

  const curCount = Number(actor.cards?.[card.id] || 0);
  if (curCount < 2) {
    throw new Error(`「${card.name}」目前只有 ${curCount} 張，為保護圖鑑至少須持有 2 張以上才能送人喔！`);
  }

  const now = Date.now();
  const giftId = generateGiftId();
  const giftObj = {
    id: giftId,
    status: "pending",
    fromUid: actor.uid,
    fromName: actor.name,
    toUid: cleanTargetUid,
    toName: String(targetName || cleanTargetUid).trim(),
    cardId: card.id,
    cardName: card.name || card.id,
    cardCategory: card.category || "精選",
    cardImageUrl: normalizeCardImg(card.imageUrl),
    createdAt: now,
    createdDate: getTaipeiTodayKey(now),
    claimedAt: null
  };

  if (store?.updateProfile) {
    let deducted = false;
    await store.updateProfile((p) => {
      p.cards = p.cards || {};
      const cnt = Number(p.cards[card.id] || 0);
      if (cnt >= 2) {
        p.cards[card.id] = cnt - 1;
        deducted = true;
      }
    }, "gift:sent");
    if (!deducted) throw new Error("卡牌數量不足 2 張，無法送出");
  }

  const rollback = async () => {
    if (store?.updateProfile) {
      await store.updateProfile((p) => {
        p.cards = p.cards || {};
        p.cards[card.id] = Number(p.cards[card.id] || 0) + 1;
      }, "gift:rollback");
    }
  };

  try {
    if (useSandbox(actor.uid) || !db) {
      const sb = getSandboxRootForTrade();
      const grp = sb.groups[groupId];
      if (!grp) throw new Error("找不到小組資料");
      grp.gifts = grp.gifts || {};
      grp.gifts[giftId] = giftObj;
      // 若為單機模擬隊友，自動將該卡從對方許願移除以呈現圓夢效果
      if (grp.members?.[cleanTargetUid]?.wishlist) {
        grp.members[cleanTargetUid].wishlist = grp.members[cleanTargetUid].wishlist.filter((id) => id !== card.id);
      }
      saveSandboxRootForTrade(sb);
      notifySandboxChanged();
    } else {
      await db.ref(`groups/${groupId}/gifts/${giftId}`).set(giftObj);
    }

    await pushGroupFeed(groupId, {
      type: "card_gift",
      actorUid: actor.uid,
      actorName: actor.name,
      payload: {
        targetUid: cleanTargetUid,
        targetName: giftObj.toName,
        cardId: card.id,
        cardName: giftObj.cardName,
        category: giftObj.cardCategory
      }
    }, db);

    return giftObj;
  } catch (err) {
    await rollback();
    throw err;
  }
}

/**
 * 自動領取隊友直接送來的待領卡牌（收件匣原子核銷＋自動移出已圓夢的許願卡）
 */
export async function claimMyPendingGifts(groupId, giftsObj = {}, myWishlist = [], db = getFirebaseDb()) {
  const actor = getActor();
  const store = window.UserStore;
  if (!groupId || !giftsObj || typeof giftsObj !== "object") return [];

  const pending = Object.values(giftsObj).filter(
    (g) => g && g.status === "pending" && g.toUid === actor.uid && g.cardId
  );
  if (pending.length === 0) return [];

  const claimedList = [];
  let nextWishlist = Array.isArray(myWishlist) ? [...myWishlist] : [];
  let wishlistChanged = false;

  for (const gf of pending) {
    let ok = false;
    if (useSandbox(actor.uid) || !db) {
      const sb = getSandboxRootForTrade();
      const target = sb.groups[groupId]?.gifts?.[gf.id];
      if (target && target.status === "pending") {
        target.status = "claimed";
        target.claimedAt = Date.now();
        saveSandboxRootForTrade(sb);
        ok = true;
      }
    } else {
      try {
        const tx = await db.ref(`groups/${groupId}/gifts/${gf.id}`).transaction((cur) => {
          if (!cur || cur.status !== "pending") return;
          return { ...cur, status: "claimed", claimedAt: Date.now() };
        });
        ok = Boolean(tx.committed);
      } catch {
        ok = false;
      }
    }

    if (ok && store?.updateProfile) {
      await store.updateProfile((p) => {
        p.cards = p.cards || {};
        p.cards[gf.cardId] = Number(p.cards[gf.cardId] || 0) + 1;
      }, "gift:claimed");
      if (nextWishlist.includes(gf.cardId)) {
        nextWishlist = nextWishlist.filter((id) => id !== gf.cardId);
        wishlistChanged = true;
      }
      claimedList.push({
        giftId: gf.id,
        cardId: gf.cardId,
        cardName: gf.cardName || gf.cardId,
        fromName: gf.fromName || "隊友"
      });
    }
  }

  if (wishlistChanged) {
    await updateMemberWishlist(groupId, nextWishlist, db).catch(() => {});
  }
  if (claimedList.length > 0 && useSandbox(actor.uid)) {
    notifySandboxChanged();
  }
  return claimedList;
}

// ==================== 🤝 上架換卡掛單（不限稀有度，自由公平交換） ====================
export async function createTradeOffer(groupId, {
  offerCard,
  wantCard = null,
  cardsMeta = null
} = {}, db = getFirebaseDb()) {
  const actor = getActor();
  const store = window.UserStore;
  if (!groupId || !offerCard?.id) throw new Error("請選擇要拿出來交換的多餘卡牌");
  assertNotSecretCard(offerCard, cardsMeta);
  if (wantCard) assertNotSecretCard(wantCard, cardsMeta);
  const curCount = Number(actor.cards?.[offerCard.id] || 0);
  if (curCount < 2) {
    throw new Error(`「${offerCard.name}」目前只有 ${curCount} 張，為保護圖鑑至少須持有 2 張以上才能交換喔！`);
  }

  const offerRarity = String(offerCard.rarity || "N").toUpperCase();
  const offerCategory = String(offerCard.category || "精選").trim();
  const wantId = wantCard?.id ? String(wantCard.id) : ANY_SAME_RARITY_ID;
  if (wantId !== ANY_SAME_RARITY_ID && wantId === offerCard.id) {
    throw new Error("提供的卡牌與想換的卡牌不能是同一張喔！");
  }

  const tradeId = generateTradeId();
  const tradeObj = {
    id: tradeId,
    status: "open",
    fromUid: actor.uid,
    fromName: actor.name,
    offerCardId: offerCard.id,
    offerCardName: offerCard.name || offerCard.id,
    offerCategory,
    offerRarity,
    offerImageUrl: normalizeCardImg(offerCard.imageUrl),
    wantCardId: wantId,
    wantCardName: wantId === ANY_SAME_RARITY_ID ? "任一張重複卡（不指定）" : (wantCard.name || wantId),
    wantCategory: wantId === ANY_SAME_RARITY_ID ? "不限系列" : String(wantCard.category || "精選").trim(),
    wantRarity: wantId === ANY_SAME_RARITY_ID ? "ANY" : String(wantCard.rarity || "N").toUpperCase(),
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

export async function acceptTradeOffer(groupId, trade, {
  chosenGiveCard = null,
  allTrades = {},
  cardsMeta = null
} = {}, db = getFirebaseDb()) {
  const actor = getActor();
  const store = window.UserStore;
  if (!groupId || !trade?.id) throw new Error("找不到交易單");
  if (trade.status !== "open") throw new Error("此交易單已結束");
  if (trade.fromUid === actor.uid) throw new Error("不能跟自己交換卡牌喔！");
  if (chosenGiveCard) assertNotSecretCard(chosenGiveCard, cardsMeta);
  if (cardsMeta && isSecretCardId(trade.offerCardId, cardsMeta)) {
    throw new Error("終極隱藏卡不可進行交換！");
  }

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

  if (!giveCardId) throw new Error("請選擇一張你持有多餘數量的卡牌來交換");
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
      category: trade.offerCategory || ""
    }
  }, db);

  return {
    receivedCardId: trade.offerCardId,
    receivedCardName: trade.offerCardName,
    givenCardId: giveCardId,
    givenCardName: giveCardName
  };
}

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
