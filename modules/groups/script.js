// modules/groups/script.js
// 共學小組獨立模組（零侵入主站、受雙層 Feature Flag 保護、嚴格禁止自由打字聊天）
// 包含：建組／6碼邀請碼加入、即時動態播報＋組長公告、本週／本月雙榜與互送加油、
// 全組共同目標集氣領獎、每日同卷挑戰、老師發布小組試題庫＋內建測驗器、小組共同錯題榜（特訓＋A4列印）、
// 卡牌交易中心（重複卡保護＋許願池＋收件匣核銷）與老師成果匯出（CSV＋A4列印）

import {
  DB_PATHS,
  escapeHtml,
  getFirebaseDb,
  getLevelMeta,
  resolveIdiomExplanation,
  getSentencesByTier,
  speakZhTW
} from "../../assets/js/firebaseConfig.js";
import { isTrialMode, openUpgradeGate } from "../../assets/js/accessGate.js";
import { fetchVersionedData } from "../../assets/js/localCache.js";
import { getHeroBannerUrl } from "../../assets/js/themes.js?v=20261208g";
import {
  MAX_BATCH_GROUPS,
  MAX_ITEMS_PER_BATCH,
  loadSharedIdiomBank,
  fetchIdiomDetailsOnDemand,
  parseBulkIdiomText,
  loadIdiomMasteryState,
  isDefaultCustomBatch,
  createBatchGroup,
  deleteBatchGroup,
  addIdiomsBulkToActiveBatch,
  saveMasteryConfig
} from "../../assets/js/idiomMastery.js";
import { printIdiomListA4 } from "../../assets/js/printSheet.js";
import {
  CHEER_PRESETS,
  FEED_REACTION_PRESETS,
  GROUP_LEVEL_OPTIONS,
  getGroupLevelOptionLabel,
  filterBankByGroupLevel,
  getTaipeiTodayKey,
  getTaipeiWeekKey,
  getTaipeiMonthKey,
  pickDailyChallengeIdioms,
  isUsingLocalSandbox,
  getSandboxNoticeReason,
  setLocalSandboxMode,
  getSandboxPreviewRole,
  setSandboxPreviewRole,
  getCachedGroupsFeatureState,
  canUserCreateGroup,
  canUserManageGroups,
  getMemberRoleLabel,
  syncMyMemberProfileInGroup,
  getMaxGroupsForCurrentUser,
  autoJoinDefaultInviteIfNeeded,
  seedDemoSandboxTeammates,
  loadUserGroupIds,
  loadGroupSnapshot,
  subscribeGroup,
  createGroup,
  joinGroupByInviteCode,
  leaveGroup,
  removeGroupMember,
  resetGroupInviteCode,
  saveLeaderAnnouncement,
  deleteLeaderAnnouncement,
  toggleFeedReaction,
  updateWeeklyGoal,
  claimWeeklyGoalReward,
  sendPeerCheer,
  claimPendingCheerPoints,
  saveDailyChallengeConfig,
  publishGroupLibraryPack,
  deleteGroupLibraryPack,
  publishGroupQuiz,
  deleteGroupQuiz,
  submitGroupQuizResult,
  submitDailyChallengeResult,
  syncQuizStatsToGroup,
  updateMemberWishlist
} from "../../assets/js/groupStore.js?v=20261209c";
import {
  MAX_DAILY_TRADES,
  MAX_DAILY_GIFTS,
  ANY_SAME_RARITY_ID,
  normalizeCardImg,
  countUserCompletedTradesToday,
  countUserGiftsSentToday,
  sendDirectCardGift,
  claimMyPendingGifts,
  createTradeOffer,
  cancelTradeOffer,
  acceptTradeOffer,
  settleMyCompletedTrades
} from "../../assets/js/groupTrade.js?v=20261209c";
import { exportGroupCsv, printGroupReportA4 } from "../../assets/js/groupReport.js?v=20261209c";
import { buildSecretCardIdSet } from "../../assets/js/cardRules.js";
import { mountCoopWordSearchView } from "./coopWordSearchView.js";
import { mountCoopCrosswordView } from "./coopCrosswordView.js";
import { mountCoopClozeRaceView } from "./coopClozeRaceView.js";

const DEFAULT_AVATAR = "./assets/img/storybook/mascot-avatar.jpg";
const ACTIVE_GROUP_STORAGE_KEY = "chtidiom_active_group_id";

const SUB_TABS = [
  { key: "overview", label: "總覽與播報", icon: "fa-bullhorn" },
  { key: "ranking", label: "排行榜與加油", icon: "fa-trophy" },
  { key: "quizzes", label: "同卷・任務與題庫", icon: "fa-clipboard-check" },
  { key: "coop_games", label: "合作成語遊戲", icon: "fa-gamepad" },
  { key: "wrong", label: "小組錯題榜", icon: "fa-book-medical" },
  { key: "trade", label: "卡牌互助中心", icon: "fa-gift" }
];

const COOP_GAME_TABS = [
  { key: "wordsearch", label: "🔍 情境字海克漏字", sub: "看例句／解釋在字海搶答成語" },
  { key: "clozerace", label: "⚡ 情境克漏字搶答", sub: "全組同題競爭搶答" },
  { key: "crossword", label: "✏️ 合作縱橫填字", sub: "免輪流平行填字・交叉助攻" }
];

const FALLBACK_CARDS = {
  A01: { id: "A01", category: "典藏系列", name: "文豪・青龍書生", rarity: "SSR", imageUrl: "" },
  A02: { id: "A02", category: "典藏系列", name: "文豪・朱雀詞客", rarity: "SR", imageUrl: "" },
  A03: { id: "A03", category: "典藏系列", name: "文豪・白虎策士", rarity: "R", imageUrl: "" },
  A04: { id: "A04", category: "典藏系列", name: "文豪・玄武學士", rarity: "N", imageUrl: "" }
};

function rarityBadgeCls(rarity) {
  const r = String(rarity || "N").toUpperCase();
  if (r === "SSR") return "bg-amber-400 text-indigoInk";
  if (r === "SR") return "bg-purple-200 text-purple-900";
  if (r === "R") return "bg-sky-200 text-sky-900";
  return "bg-stone-200 text-stone-800";
}

function formatRelativeTime(ts) {
  const diff = Math.max(0, Date.now() - Number(ts || 0));
  const min = Math.floor(diff / 60000);
  if (min < 1) return "剛剛";
  if (min < 60) return `${min} 分鐘前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小時前`;
  const day = Math.floor(hr / 24);
  return `${day} 天前`;
}

function normalizeAvatar(url) {
  const u = normalizeCardImg(url);
  return u || DEFAULT_AVATAR;
}

function renderFeedDescription(ev) {
  const name = `<strong>${escapeHtml(ev.actorName || ev.actorUid || "組員")}</strong>`;
  const p = ev.payload || {};
  switch (ev.type) {
    case "group_created":
      return `🎉 ${name} 建立了共學小組「<strong>${escapeHtml(p.groupName || "")}</strong>」！`;
    case "member_joined":
      return `👋 ${name} 加入了本小組，一起來衝刺成語吧！`;
    case "rare_card":
      return `✨ ${name} 抽中了 <span class="px-1.5 py-0.5 rounded text-[11px] font-black ${rarityBadgeCls(p.rarity)}">${escapeHtml(p.rarity)}</span> 卡牌「<strong>${escapeHtml(p.cardName || "")}</strong>」！`;
    case "secret_card":
      return `🎆 奇蹟降臨！${name} 抽到了「<strong>${escapeHtml(p.category || "")}</strong>」系列的終極隱藏卡「<strong class="text-amber-700">${escapeHtml(p.cardName || "")}</strong>」！`;
    case "quiz_published":
      return `📘 老師／組長 ${name} 發布了新試題庫「<strong>${escapeHtml(p.title || "")}</strong>」（共 ${Number(p.count || 0)} 題）！`;
    case "pack_shared":
      return `📦 老師／組長 ${name} 發送了共享題庫「<strong>${escapeHtml(p.title || "")}</strong>」（共 ${Number(p.count || 0)} 則），快去一鍵匯入個人自訂題庫！`;
    case "quiz_done":
      return `🏆 ${name} 完成小組試題庫「<strong>${escapeHtml(p.title || "")}</strong>」，獲得 <strong class="text-cinnabar">${Number(p.score || 0)} 分</strong>！`;
    case "daily_done":
      return `⚡ ${name} 完成今日全組同卷挑戰：答對 <strong>${Number(p.correct || 0)}/${Number(p.total || 10)}</strong> 題！`;
    case "trade_done":
      return `🤝 ${name} 與 <strong>${escapeHtml(p.partnerName || "隊友")}</strong> 完成卡牌交換（${escapeHtml(p.deliveredCardName || "")} ⇄ ${escapeHtml(p.offerCardName || "")}）！`;
    case "card_gift":
      return `🎁 ${name} 直接送給 <strong>${escapeHtml(p.targetName || "隊友")}</strong> 1 張「<strong>${escapeHtml(p.cardName || "")}</strong>」！`;
    case "peer_cheer":
      return `${escapeHtml(p.icon || "📣")} ${name} 送給 <strong>${escapeHtml(p.targetName || "隊友")}</strong> 一句加油：「${escapeHtml(p.text || "")}」`;
    case "goal_reached":
      return `🎊 太棒了！在 ${name} 的助攻下，全組達成「本週共同目標 ${Number(p.target || 0)} 題」，大家快領獎勵！`;
    default:
      return `📌 ${name} 完成了新的學習紀錄！`;
  }
}

export default {
  id: "groups",
  _unsubGroup: null,
  _unsubStore: null,
  _autoNextTimer: null,
  _unmountCoopGame: null,

  init: async function (container) {
    const db = getFirebaseDb();
    const store = window.UserStore;
    const selfMod = this;
    let activeCoopGame = "wordsearch";
    let mountedCoopKey = "";
    const unmountCoopGame = () => {
      if (typeof selfMod._unmountCoopGame === "function") {
        try { selfMod._unmountCoopGame(); } catch {}
        selfMod._unmountCoopGame = null;
      }
      mountedCoopKey = "";
    };

    let fullBank = [];
    let idiomMap = new Map();
    let cardsMeta = { ...FALLBACK_CARDS };
    let myPersonalBatches = [];

    let myGroupIds = [];
    let groupMetaCache = {};
    let activeGroupId = "";
    let activeGroupData = null;
    let activeTab = "overview";
    let rankPeriod = "weekly"; // "weekly" | "monthly"
    let rankSort = "answered"; // "answered" | "points" | "accuracy"
    let showJoinCreatePanel = false;
    let showPublishQuizForm = false;
    let showSharePackForm = false;
    let selectedQuizIdForInspect = null;
    let openReactionPickerEventId = null;
    let cheerTarget = null; // { uid, name }
    let prefillWantCardId = "";
    let draftQuizTitle = "";
    let draftQuizMode = "meaning";
    let draftQuizLevel = "ALL";
    let draftQuizRandCount = 10;
    let draftQuizDue = "";
    let draftQuizSelectedIds = [];
    let draftPackTitle = "";
    let draftPackNote = "";
    let draftPackLevel = "ALL";
    let draftPackSelectedIds = [];

    // 內建小組挑戰測驗狀態（每日同卷／小組試題庫／小組錯題特訓共用，一律不計時）
    let activeSession = null;

    const getUid = () => String(store?.getState?.()?.userId || "50TEST").trim().toUpperCase();
    const getProfile = () => store?.getState?.()?.profile || {};
    const canCreateNewGroup = () => Boolean(canUserCreateGroup());
    const canManageGroup = () => Boolean(canUserManageGroups());
    const isLeader = () => Boolean(canManageGroup() && activeGroupData);

    const clearGroupSubscription = () => {
      if (typeof this._unsubGroup === "function") {
        this._unsubGroup();
        this._unsubGroup = null;
      }
    };

    const clearAutoNextTimer = () => {
      if (this._autoNextTimer) {
        clearTimeout(this._autoNextTimer);
        this._autoNextTimer = null;
      }
    };

    // 基礎題庫與卡牌圖鑑載入（供每日同卷、小考出題、錯題榜、交易中心使用）
    const loadSupportingCatalogs = async () => {
      try {
        fullBank = await loadSharedIdiomBank(db);
        idiomMap = new Map();
        fullBank.forEach((it) => {
          if (it?._idKey) idiomMap.set(it._idKey, it);
        });
      } catch {}

      try {
        const raw = db
          ? await fetchVersionedData(db, {
              cacheKey: "cards_meta_v1",
              versionKey: "cards",
              fetcher: async () => {
                const snap = await db.ref(DB_PATHS.CARDS_META).once("value");
                return snap.exists() && snap.val() ? snap.val() : null;
              }
            })
          : null;
        if (raw && typeof raw === "object" && Object.keys(raw).length > 0) {
          const secretIdSet = buildSecretCardIdSet(raw);
          const norm = {};
          Object.entries(raw).forEach(([k, v]) => {
            if (!v || typeof v !== "object") return;
            const cid = String(v.id || k).trim();
            norm[cid] = {
              id: cid,
              category: String(v.category || "綜合").trim(),
              name: String(v.name || v.cardname || cid).trim(),
              rarity: String(v.rarity || "N").toUpperCase(),
              isSecret: secretIdSet.has(cid),
              imageUrl: normalizeCardImg(v.imageUrl || "")
            };
          });
          if (Object.keys(norm).length > 0) cardsMeta = norm;
        }
      } catch {}

      try {
        const st = await loadIdiomMasteryState(getUid(), db);
        myPersonalBatches = Array.isArray(st?.config?.batches) ? st.config.batches : [];
      } catch {
        myPersonalBatches = [];
      }
    };

    /**
     * 當學員個人自訂題庫已滿 10 組時，彈出友善選擇視窗（合併現有題庫／取代舊題庫／前往管理題庫）
     */
    const openLibraryFullImportModal = ({ uid, cfg, cleanName, validIds }) => {
      document.getElementById("cht-grp-lib-full-modal")?.remove();
      const batches = Array.isArray(cfg?.batches) ? cfg.batches : [];

      const modal = document.createElement("div");
      modal.id = "cht-grp-lib-full-modal";
      modal.className = "fixed inset-0 z-[135] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-fade-in";
      modal.innerHTML = `
        <div class="w-full max-w-lg rounded-3xl bg-[#FBF6EC] border-2 border-amber-300 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
          <div class="px-5 py-4 bg-white border-b border-stone-200 flex items-start justify-between gap-3">
            <div>
              <div class="text-xs font-black text-amber-800 flex items-center gap-1.5">
                <i class="fa-solid fa-layer-group"></i> 個人自訂題庫已達上限（${batches.length} / ${MAX_BATCH_GROUPS} 組）
              </div>
              <h3 class="font-serif font-black text-lg text-indigoInk mt-0.5">
                要如何匯入「${escapeHtml(cleanName)}」（${validIds.length} 則）？
              </h3>
              <p class="text-xs text-mutedText mt-0.5">
                可直接「合併加入」或「取代」下方任一組舊題庫，或前往個人資料整理題庫。
              </p>
            </div>
            <button type="button" id="grp-lib-full-close" class="w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center cursor-pointer shrink-0">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <div class="p-4 overflow-y-auto space-y-2 flex-1">
            ${batches.map((b) => {
              const isDef = isDefaultCustomBatch(cfg, b.id);
              const curLen = Array.isArray(b.ids) ? b.ids.length : 0;
              const isCapFull = curLen >= MAX_ITEMS_PER_BATCH;
              return `
                <div class="rounded-2xl bg-white border border-[#E5D9C4] p-3 flex flex-wrap items-center justify-between gap-2">
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <strong class="text-sm font-black text-indigoInk truncate">${escapeHtml(b.name || "自訂題庫")}</strong>
                      ${isDef ? `<span class="px-1.5 py-0.5 rounded bg-stone-100 border border-stone-200 text-[10px] font-black text-mutedText">預設</span>` : ""}
                    </div>
                    <div class="text-[11px] font-bold ${isCapFull ? "text-cinnabar" : "text-mutedText"} mt-0.5">
                      目前 ${curLen} / ${MAX_ITEMS_PER_BATCH} 則成語${isCapFull ? "（已滿）" : ""}
                    </div>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0">
                    <button type="button" data-lib-merge="${escapeHtml(b.id)}" ${isCapFull ? "disabled" : ""} class="px-2.5 py-1.5 rounded-xl text-xs font-black border transition ${
                      isCapFull
                        ? "bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed"
                        : "bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-900 cursor-pointer"
                    }">
                      ➕ 合併加入
                    </button>
                    ${!isDef ? `
                      <button type="button" data-lib-replace="${escapeHtml(b.id)}" class="px-2.5 py-1.5 rounded-xl text-xs font-black bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 transition cursor-pointer">
                        🔄 取代這組
                      </button>
                    ` : ""}
                  </div>
                </div>
              `;
            }).join("")}
          </div>

          <div class="px-5 py-3.5 bg-white border-t border-stone-200 flex flex-wrap items-center justify-between gap-2">
            <button type="button" id="grp-lib-full-goto-profile" class="px-4 py-2 rounded-xl bg-indigoInk hover:opacity-95 text-white text-xs font-black cursor-pointer">
              <i class="fa-solid fa-folder-open mr-1"></i>前往「個人資料」管理題庫
            </button>
            <button type="button" id="grp-lib-full-cancel" class="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-indigoInk text-xs font-bold cursor-pointer">
              先不匯入
            </button>
          </div>
        </div>
      `;

      const closeModal = () => modal.remove();
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal();
      });
      modal.querySelector("#grp-lib-full-close")?.addEventListener("click", closeModal);
      modal.querySelector("#grp-lib-full-cancel")?.addEventListener("click", closeModal);
      modal.querySelector("#grp-lib-full-goto-profile")?.addEventListener("click", () => {
        closeModal();
        window.location.hash = "profile";
      });

      // 合併加入指定現有題庫
      modal.querySelectorAll("[data-lib-merge]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const targetId = btn.getAttribute("data-lib-merge");
          const target = batches.find((x) => x.id === targetId);
          if (!target) return;
          try {
            const added = addIdiomsBulkToActiveBatch(fullBank, {}, cfg, validIds, target.id);
            await saveMasteryConfig(uid, db, added.config);
            myPersonalBatches = added.config.batches || [];
            closeModal();
            window.SoundFX?.playVictory?.();
            const fullHint = added.skippedFullIds?.length > 0
              ? `（另有 ${added.skippedFullIds.length} 則因單庫 100 則上限未加入）`
              : "";
            window.showToast?.(
              `📥 已合併至「${target.name}」（新增 ${added.addedIds.length} 則成語）${fullHint}！`,
              "success"
            );
            renderPage();
          } catch (err) {
            window.showToast?.(err?.message || "合併題庫失敗", "error");
          }
        });
      });

      // 取代指定舊題庫（刪舊建新並匯入）
      modal.querySelectorAll("[data-lib-replace]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const targetId = btn.getAttribute("data-lib-replace");
          const target = batches.find((x) => x.id === targetId);
          if (!target) return;
          if (!window.confirm(`確定要用「${cleanName}」取代舊題庫「${target.name}」（原本 ${target.ids?.length || 0} 則）嗎？`)) return;
          try {
            const delRes = deleteBatchGroup(cfg, target.id);
            if (!delRes.ok) {
              window.showToast?.("預設題庫受保護無法取代，請改選其他題庫或使用「合併加入」。", "warn");
              return;
            }
            const created = createBatchGroup(delRes.config, { name: cleanName });
            if (!created.ok) {
              window.showToast?.("建立新題庫失敗，請稍後再試。", "error");
              return;
            }
            const added = addIdiomsBulkToActiveBatch(fullBank, {}, created.config, validIds, created.batch.id);
            await saveMasteryConfig(uid, db, added.config);
            myPersonalBatches = added.config.batches || [];
            closeModal();
            window.SoundFX?.playVictory?.();
            window.showToast?.(
              `🔄 已用「${cleanName}」（${added.addedIds.length} 則成語）取代「${target.name}」！現在去測驗大廳就能直接練習囉！`,
              "success"
            );
            renderPage();
          } catch (err) {
            window.showToast?.(err?.message || "取代題庫失敗", "error");
          }
        });
      });

      document.body.appendChild(modal);
    };

    /**
     * 將小組共享題庫或老師任務一鍵匯入學員自己的「個人自訂題庫」
     */
    const importIdiomsToMyCustomLibrary = async (packTitle, idiomIds = []) => {
      const uid = getUid();
      const validIds = [...new Set((idiomIds || []).filter((id) => idiomMap.has(id)))].slice(0, MAX_ITEMS_PER_BATCH);
      if (validIds.length === 0) {
        window.showToast?.("此題庫內沒有可匯入的成語資料", "warn");
        return;
      }
      try {
        const st = await loadIdiomMasteryState(uid, db);
        let cfg = st.config;
        const cleanName = String(packTitle || "小組共享題庫").trim().slice(0, 24);
        let targetBatch = (cfg.batches || []).find((b) => b.name === cleanName);

        if (!targetBatch) {
          const created = createBatchGroup(cfg, { name: cleanName });
          if (!created.ok) {
            openLibraryFullImportModal({ uid, cfg, cleanName, validIds });
            return;
          }
          cfg = created.config;
          targetBatch = created.batch;
        }

        const added = addIdiomsBulkToActiveBatch(fullBank, {}, cfg, validIds, targetBatch.id);
        cfg = added.config;
        await saveMasteryConfig(uid, db, cfg);
        myPersonalBatches = cfg.batches || [];
        window.SoundFX?.playVictory?.();
        window.showToast?.(
          `📥 已匯入「${cleanName}」（新增 ${added.addedIds.length} 則成語）到你的個人自訂題庫！現在去測驗大廳各單元就能直接選這組題庫練習囉！`,
          "success"
        );
      } catch (err) {
        window.showToast?.(err?.message || "匯入自訂題庫失敗", "error");
      }
    };

    const refreshGroupList = async (preferredId = "") => {
      const autoRes = await autoJoinDefaultInviteIfNeeded(db).catch(() => null);
      if (autoRes?.groupId) {
        window.showToast?.(`🎉 已依帳號預設邀請碼自動加入小組「${autoRes.group?.meta?.name || ""}」！`, "success");
        if (!preferredId) preferredId = autoRes.groupId;
      }
      const uid = getUid();
      myGroupIds = await loadUserGroupIds(uid, db);
      groupMetaCache = {};
      await Promise.all(myGroupIds.map(async (gid) => {
        const g = await loadGroupSnapshot(gid, db);
        if (g?.meta) groupMetaCache[gid] = g.meta;
      }));
      myGroupIds = myGroupIds.filter((gid) => Boolean(groupMetaCache[gid]));

      let saved = "";
      try { saved = localStorage.getItem(ACTIVE_GROUP_STORAGE_KEY) || ""; } catch {}
      const pick = preferredId && myGroupIds.includes(preferredId)
        ? preferredId
        : saved && myGroupIds.includes(saved)
          ? saved
          : (myGroupIds[0] || "");

      attachActiveGroup(pick);
    };

    const attachActiveGroup = (groupId) => {
      clearGroupSubscription();
      activeGroupId = groupId || "";
      activeGroupData = null;
      selectedQuizIdForInspect = null;
      if (activeGroupId) {
        try { localStorage.setItem(ACTIVE_GROUP_STORAGE_KEY, activeGroupId); } catch {}
        syncMyMemberProfileInGroup(activeGroupId, db).catch(() => {});
        this._unsubGroup = subscribeGroup(activeGroupId, async (data) => {
          activeGroupData = data;
          if (data?.meta) groupMetaCache[activeGroupId] = data.meta;
          // 自動核銷：1) 隊友送來的加油點數  2) 卡牌交易中心已成交的賣方收件匣
          if (data) {
            try {
              const cheerDelta = await claimPendingCheerPoints(activeGroupId, db);
              if (cheerDelta > 0) {
                window.showToast?.(`📣 收到隊友的加油打氣！已自動入帳 +${cheerDelta} 點！`, "success");
              }
            } catch {}
            try {
              const settled = await settleMyCompletedTrades(activeGroupId, data.trades || {}, db);
              if (settled.length > 0) {
                const names = settled.map((s) => `「${s.cardName}」`).join("、");
                window.showToast?.(`🃏 卡牌交易完成！已自動領取 ${names} 放入你的圖鑑！`, "success");
              }
            } catch {}
            try {
              const myWl = data.members?.[getUid()]?.wishlist || [];
              const claimedGifts = await claimMyPendingGifts(activeGroupId, data.gifts || {}, myWl, db);
              if (claimedGifts.length > 0) {
                const summary = claimedGifts.map((g) => `${g.fromName} 送的「${g.cardName}」`).join("、");
                window.SoundFX?.playVictory?.();
                window.showToast?.(`🎁 收到隊友送卡！已自動領取 ${summary} 放進你的圖鑑！`, "success");
              }
            } catch {}
          }
          renderPage();
        }, db);
      } else {
        renderPage();
      }
    };

    // ==================== 內建小組挑戰測驗器（零侵入既有測驗模組） ====================
    const startGroupQuizSession = async ({
      kind = "quiz", // "daily" | "quiz" | "wrong"
      quizId = "",
      title = "小組挑戰",
      mode = "meaning", // "meaning" | "cloze" | "mixed"
      idiomIds = [],
      dateKey = getTaipeiTodayKey()
    }) => {
      const baseItems = idiomIds.map((id) => idiomMap.get(id)).filter(Boolean);
      if (baseItems.length < 4) {
        window.showToast?.("可用題目不足 4 則，無法開啟小組挑戰！", "warn");
        return;
      }

      window.showToast?.("正在載入題目詳解與例句...", "info");
      let enriched = baseItems;
      try {
        enriched = await fetchIdiomDetailsOnDemand(db, baseItems);
      } catch {}

      const expKey = store?.getDefaultExpSource?.() || "exp1";
      const senTier = store?.getDefaultSentenceTier?.() || "low";
      const distractorPool = fullBank.length >= 12 ? fullBank : enriched;

      const questions = enriched.map((item, idx) => {
        const useCloze = mode === "cloze" || (mode === "mixed" && idx % 2 === 1);
        let promptType = "meaning";
        let promptText = resolveIdiomExplanation(item, expKey).text;

        if (useCloze) {
          const senRes = getSentencesByTier(item, senTier);
          const matchingSen = (senRes.list || []).find((s) => s.includes(item.Cidioms));
          if (matchingSen) {
            promptType = "cloze";
            promptText = matchingSen.replaceAll(item.Cidioms, "＿＿＿＿");
          }
        }

        // 挑 3 個干擾項（優先同級別）
        const others = distractorPool.filter((x) => x._idKey !== item._idKey && x.Cidioms !== item.Cidioms);
        const sameLv = others.filter((x) => x.Level === item.Level);
        const src = sameLv.length >= 3 ? sameLv : others;
        const shuffled = [...src].sort(() => Math.random() - 0.5).slice(0, 3);
        const options = [item, ...shuffled].sort(() => Math.random() - 0.5).map((opt) => ({
          idKey: opt._idKey,
          idiom: opt.Cidioms,
          zhuyin: opt.注音 || ""
        }));

        return {
          item,
          promptType,
          promptText,
          options,
          pendingId: null,
          selectedId: null,
          isCorrect: null
        };
      });

      clearAutoNextTimer();
      activeSession = {
        kind,
        quizId,
        title,
        mode,
        dateKey,
        questions,
        currentIndex: 0,
        startedAt: Date.now(),
        finished: false,
        summary: null
      };

      renderPage();
      container.querySelector("#grp-quiz-stage")?.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    const finishGroupQuizSession = async () => {
      if (!activeSession || activeSession.finished) return;
      activeSession.finished = true;
      const totalCount = activeSession.questions.length;
      const correctCount = activeSession.questions.filter((q) => q.isCorrect).length;
      const durationSec = Math.max(1, Math.round((Date.now() - activeSession.startedAt) / 1000));
      const wrongIds = activeSession.questions
        .filter((q) => !q.isCorrect)
        .map((q) => q.item._idKey)
        .filter(Boolean);

      let grantedPoints = 0;
      try {
        const modKey = activeSession.mode === "cloze" ? "cloze" : "meaning";
        const rew = await store?.recordQuizSession?.(modKey, {
          correctCount,
          totalCount,
          level: "Lv1"
        });
        grantedPoints = Number(rew?.grantedPoints || 0);
      } catch {}

      let officialFlag = false;
      try {
        if (activeSession.kind === "daily") {
          const r = await submitDailyChallengeResult(activeGroupId, {
            dateKey: activeSession.dateKey,
            correctCount,
            totalCount,
            wrongIds,
            earnedPoints: grantedPoints
          }, db);
          officialFlag = Boolean(r?.isFirstOfficial);
        } else if (activeSession.kind === "quiz" && activeSession.quizId) {
          await submitGroupQuizResult(activeGroupId, activeSession.quizId, {
            title: activeSession.title,
            correctCount,
            totalCount,
            durationSec,
            wrongIds,
            earnedPoints: grantedPoints
          }, db);
        } else {
          await syncQuizStatsToGroup(activeGroupId, {
            correctCount,
            totalCount,
            earnedPoints: grantedPoints,
            wrongIds
          }, db);
        }
      } catch {}

      activeSession.summary = {
        correctCount,
        totalCount,
        score: Math.round((correctCount / totalCount) * 100),
        durationSec,
        grantedPoints,
        wrongCount: wrongIds.length,
        officialFlag
      };
      window.SoundFX?.playVictory?.();
      renderPage();
    };

    // ==================== 畫面渲染 ====================
    const renderHeroHtml = () => {
      const grpName = activeGroupData?.meta?.name || "共學小組・文豪書社";
      const grpDesc = activeGroupData?.meta?.desc || "跟同學一起揪團衝週榜、月榜、每日同卷、互送加油與安全交換重複卡牌！";
      const memberCount = Object.keys(activeGroupData?.members || {}).length;
      const inviteCode = activeGroupData?.meta?.inviteCode || "";

      return `
        <section class="hero-banner-wrap relative overflow-hidden rounded-[26px] border border-[#E2D5BE] bg-[#FBF6EC] min-h-[256px] sm:h-[296px] sm:min-h-[296px]">
          <img
            src="${getHeroBannerUrl("groups")}"
            data-hero-page="groups"
            alt="共學小組主橫幅"
            class="hero-banner-art absolute inset-0 w-full h-full object-cover object-right pointer-events-none"
          />
          <div class="hero-banner-scrim absolute inset-0 pointer-events-none" style="background:linear-gradient(90deg,rgba(251,246,236,0.96) 0%,rgba(251,246,236,0.89) 44%,rgba(251,246,236,0.16) 68%,rgba(251,246,236,0) 100%);"></div>

          <div class="relative z-10 h-full px-6 py-6 sm:px-9 sm:py-7 flex flex-col justify-center max-w-2xl">
            <div class="flex flex-wrap items-center gap-2 mb-2.5">
              <span class="seal-stamp px-2.5 py-0.5 text-[11px]">共學書社</span>
              ${activeGroupData ? `
                <button type="button" id="grp-jump-members-btn" class="text-xs font-black px-2.5 py-0.5 rounded-full bg-white/85 hover:bg-white border border-[#E2D5BE] text-indigoInk cursor-pointer transition" title="查看小組成員清單">
                  <i class="fa-solid fa-users mr-1 text-jade"></i>${memberCount} 位夥伴
                </button>
                ${inviteCode ? `
                  <button type="button" id="grp-copy-invite-top" class="text-xs font-mono font-black px-2.5 py-0.5 rounded-full bg-amber-100/90 hover:bg-amber-200 border border-amber-300 text-amber-950 cursor-pointer transition" title="點擊複製 6 碼邀請碼">
                    邀請碼：${escapeHtml(inviteCode)} <i class="fa-regular fa-copy ml-1"></i>
                  </button>
                ` : ""}
              ` : `
                <span class="text-xs font-bold px-2.5 py-0.5 rounded-full bg-white/85 border border-[#E2D5BE] text-mutedText">
                  自主揪團・老師帶班・無聊天最安心
                </span>
              `}
            </div>

            <h1 class="font-serif font-black text-2xl sm:text-[32px] text-indigoInk leading-tight tracking-wide">
              ${escapeHtml(grpName)}
            </h1>
            <p class="mt-2 text-xs sm:text-sm text-mutedText leading-relaxed max-w-lg line-clamp-2">
              ${escapeHtml(grpDesc)}
            </p>

            <div class="mt-4 flex flex-wrap items-center gap-2">
              ${myGroupIds.length > 0 ? myGroupIds.map((gid) => {
                const m = groupMetaCache[gid] || { name: gid };
                const isAct = gid === activeGroupId;
                return `
                  <button type="button" data-switch-group="${escapeHtml(gid)}" class="px-3 py-1.5 rounded-xl text-xs font-black border transition cursor-pointer ${
                    isAct
                      ? "bg-indigoInk text-white border-indigoInk shadow-sm"
                      : "bg-white/90 hover:bg-white text-indigoInk border-[#DFD2BC]"
                  }">
                    ${escapeHtml(m.name)}
                  </button>
                `;
              }).join("") : ""}
              ${myGroupIds.length < getMaxGroupsForCurrentUser() ? `
                <button type="button" id="grp-toggle-join-create" class="px-3 py-1.5 rounded-xl text-xs font-black bg-cinnabar hover:bg-cinnabarHover text-white shadow-sm btn-storybook cursor-pointer">
                  <i class="fa-solid fa-plus mr-1"></i>${canCreateNewGroup() ? (myGroupIds.length > 0 ? "加入／新建小組" : "建立或加入小組") : "輸入邀請碼加入小組"}
                </button>
              ` : ""}
            </div>
          </div>
        </section>
      `;
    };

    const renderTrialOrSandboxNotice = () => {
      const banners = [];
      if (isTrialMode() && !isUsingLocalSandbox()) {
        banners.push(`
          <div class="academy-card p-5 border-amber-300 bg-amber-50/75 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div class="space-y-1">
              <div class="font-serif font-black text-base text-indigoInk flex items-center gap-2">
                <i class="fa-solid fa-lock text-amber-600"></i> 雲端共學小組為正式授權帳號專屬功能
              </div>
              <p class="text-xs sm:text-sm text-mutedText leading-relaxed">
                為保護組員排行公平性與卡牌交易安全，真實雲端小組僅限授權序號使用。您也可以先開啟「單機模擬體驗」搶先試玩所有小組功能！
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2 shrink-0">
              <button type="button" id="grp-open-login-btn" class="px-4 py-2 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white text-xs font-black btn-storybook cursor-pointer">
                <i class="fa-solid fa-key mr-1"></i>序號開通登入
              </button>
              <button type="button" id="grp-enable-sandbox-btn" class="px-4 py-2 rounded-xl bg-white hover:bg-amber-100 border border-amber-400 text-amber-950 text-xs font-black cursor-pointer">
                <i class="fa-solid fa-flask mr-1"></i>單機模擬體驗
              </button>
            </div>
          </div>
        `);
      } else if (isUsingLocalSandbox()) {
        const reason = getSandboxNoticeReason() || "目前為單機模擬體驗模式（資料暫存於本機瀏覽器，不影響正式雲端資料）。";
        const previewRole = getSandboxPreviewRole();
        const memCount = Object.keys(activeGroupData?.members || {}).length;
        banners.push(`
          <div class="rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs font-bold text-amber-950">
            <span><i class="fa-solid fa-flask text-amber-700 mr-1.5"></i>${escapeHtml(reason)}</span>
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-[11px] font-black text-amber-900">預覽身分：</span>
              <button type="button" data-sandbox-role="admin" class="px-2.5 py-1 rounded-lg border text-[11px] font-black cursor-pointer ${
                previewRole === "admin" ? "bg-indigoInk text-white border-indigoInk" : "bg-white text-indigoInk border-amber-300"
              }">👑 管理人</button>
              <button type="button" data-sandbox-role="teacher" class="px-2.5 py-1 rounded-lg border text-[11px] font-black cursor-pointer ${
                previewRole === "teacher" ? "bg-indigoInk text-white border-indigoInk" : "bg-white text-indigoInk border-amber-300"
              }">👩‍🏫 老師</button>
              <button type="button" data-sandbox-role="student" class="px-2.5 py-1 rounded-lg border text-[11px] font-black cursor-pointer ${
                previewRole === "student" ? "bg-indigoInk text-white border-indigoInk" : "bg-white text-indigoInk border-amber-300"
              }">🎒 已購學生</button>
              <button type="button" data-sandbox-role="locked" class="px-2.5 py-1 rounded-lg border text-[11px] font-black cursor-pointer ${
                previewRole === "locked" ? "bg-stone-600 text-white border-stone-600" : "bg-white text-stone-600 border-stone-300"
              }">🔒 未購灰顯</button>
              ${activeGroupData && memCount <= 1 ? `
                <button type="button" id="grp-seed-teammates-btn" class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black cursor-pointer">
                  🤖 加入 2 位模擬隊友
                </button>
              ` : ""}
              ${!isTrialMode() ? `<button type="button" id="grp-retry-cloud-btn" class="px-2.5 py-1 rounded-lg bg-white border border-amber-400 hover:bg-amber-100 text-[11px] font-black cursor-pointer">重試連線雲端</button>` : ""}
            </div>
          </div>
        `);
      }
      return banners.join("");
    };

    const renderJoinCreatePanel = () => {
      const allowCreate = canCreateNewGroup();
      return `
      <div class="grid grid-cols-1 ${allowCreate ? "md:grid-cols-2" : "max-w-xl mx-auto"} gap-5 animate-fade-in">
        <!-- 加入小組 -->
        <div class="academy-card p-6 space-y-4">
          <div class="flex items-center gap-2.5">
            <span class="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center text-lg">
              <i class="fa-solid fa-ticket"></i>
            </span>
            <div>
              <h2 class="font-serif font-black text-lg text-indigoInk">輸入邀請碼加入小組</h2>
              <p class="text-xs text-mutedText">向老師或管理人取得 6 碼邀請碼即可立刻加入共學</p>
            </div>
          </div>
          <div class="flex gap-2">
            <input id="grp-join-code-input" type="text" maxlength="8" placeholder="請輸入老師提供的 6 碼邀請碼" class="flex-1 px-3.5 py-2.5 rounded-xl border-2 border-stone-200 focus:border-indigoInk outline-none font-mono font-black text-base uppercase tracking-widest bg-white" />
            <button type="button" id="grp-join-submit-btn" class="px-5 py-2.5 rounded-xl bg-jade hover:opacity-95 text-white text-sm font-black btn-storybook cursor-pointer shrink-0">
              加入小組
            </button>
          </div>
          ${!allowCreate ? `<p class="text-[11px] text-mutedText font-bold">※ 建立小組由管理人統一從後台管理，學生僅須輸入邀請碼加入即可。</p>` : ""}
        </div>

        ${allowCreate ? `
        <!-- 建立小組（僅資料庫授權之管理人可見） -->
        <div class="academy-card p-6 space-y-4">
          <div class="flex items-center gap-2.5">
            <span class="w-10 h-10 rounded-xl bg-rose-100 text-cinnabar flex items-center justify-center text-lg">
              <i class="fa-solid fa-flag"></i>
            </span>
            <div>
              <h2 class="font-serif font-black text-lg text-indigoInk">建立新的共學小組（管理人限定）</h2>
              <p class="text-xs text-mutedText">建立者自動成為管理人，可重設邀請碼、發布小組題庫與匯出成果</p>
            </div>
          </div>
          <div class="space-y-2.5">
            <input id="grp-create-name" type="text" maxlength="24" placeholder="小組名稱（例：五年三班成語衝刺團）" class="w-full px-3.5 py-2 rounded-xl border border-stone-300 focus:border-indigoInk outline-none text-sm font-bold bg-white" />
            <input id="grp-create-desc" type="text" maxlength="80" placeholder="小組宣言（例：每天一起做每日同卷、互相加油拿滿分！）" class="w-full px-3.5 py-2 rounded-xl border border-stone-300 focus:border-indigoInk outline-none text-xs font-medium bg-white" />
            <input id="grp-create-invite" type="text" maxlength="8" value="${escapeHtml(getCachedGroupsFeatureState().defaultInviteCode || "")}" placeholder="指定邀請碼（選填 4~8 碼英數，留空自動隨機產生）" class="w-full px-3.5 py-2 rounded-xl border border-stone-300 focus:border-indigoInk outline-none font-mono font-bold text-xs uppercase tracking-wider bg-white" />
            <div class="grid grid-cols-2 gap-2.5">
              <label class="text-xs font-bold text-mutedText block">
                本週全組答對目標（題）
                <input id="grp-create-goal" type="number" min="30" max="2000" value="200" class="mt-1 w-full px-3 py-1.5 rounded-xl border border-stone-300 text-sm font-black text-indigoInk bg-white" />
              </label>
              <label class="text-xs font-bold text-mutedText block">
                達標全員獎勵（點）
                <input id="grp-create-reward" type="number" min="10" max="100" value="50" class="mt-1 w-full px-3 py-1.5 rounded-xl border border-stone-300 text-sm font-black text-indigoInk bg-white" />
              </label>
            </div>
            <button type="button" id="grp-create-submit-btn" class="w-full py-2.5 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white text-sm font-black btn-storybook cursor-pointer">
              <i class="fa-solid fa-sparkles mr-1"></i>立即建立並產生邀請碼
            </button>
          </div>
        </div>
        ` : ""}
      </div>
      `;
    };

    // ---------- 內建挑戰測驗器畫面 ----------
    const renderActiveQuizStage = () => {
      if (!activeSession) return "";
      if (activeSession.finished && activeSession.summary) {
        const s = activeSession.summary;
        return `
          <div id="grp-quiz-stage" class="academy-card p-6 sm:p-8 border-2 border-amber-300 space-y-5 animate-fade-in">
            <div class="text-center space-y-2">
              <div class="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-amber-100 text-amber-600 text-3xl">
                <i class="fa-solid fa-trophy"></i>
              </div>
              <h2 class="font-serif font-black text-2xl text-indigoInk">${escapeHtml(activeSession.title)} — 挑戰完成！</h2>
              <p class="text-xs sm:text-sm text-mutedText">
                ${activeSession.kind === "daily"
                  ? (s.officialFlag ? "已寫入今日全組同卷正式排行！" : "本次為練習複習，已保留今日首次正式紀錄。")
                  : "成績已自動同步至小組週榜、月榜與共同目標進度！"}
              </p>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
              <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-3.5">
                <div class="text-xs font-bold text-mutedText">答對題數</div>
                <div class="text-2xl font-black text-indigoInk mt-1">${s.correctCount} / ${s.totalCount}</div>
              </div>
              <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-3.5">
                <div class="text-xs font-bold text-mutedText">本次分數</div>
                <div class="text-2xl font-black text-cinnabar mt-1">${s.score} 分</div>
              </div>
              <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-3.5">
                <div class="text-xs font-bold text-mutedText">獲得點數</div>
                <div class="text-2xl font-black text-jade mt-1">+${s.grantedPoints} 點</div>
              </div>
            </div>

            <div class="flex justify-center">
              <button type="button" id="grp-quiz-close-btn" class="px-6 py-2.5 rounded-xl bg-indigoInk text-white text-sm font-black btn-storybook cursor-pointer">
                返回小組畫面
              </button>
            </div>
          </div>
        `;
      }

      const q = activeSession.questions[activeSession.currentIndex];
      const answered = q.selectedId !== null;
      const pct = Math.round(((activeSession.currentIndex + (answered ? 1 : 0)) / activeSession.questions.length) * 100);
      const letters = ["A", "B", "C", "D"];

      return `
        <div id="grp-quiz-stage" class="academy-card p-5 sm:p-7 border-2 border-indigoInk/25 space-y-5 animate-fade-in">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-200">
            <div>
              <span class="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[11px] font-black mr-1.5">
                ${activeSession.kind === "daily" ? "每日同卷" : activeSession.kind === "wrong" ? "全組錯題特訓" : "小組試題庫"}
              </span>
              <strong class="font-serif font-black text-base sm:text-lg text-indigoInk">${escapeHtml(activeSession.title)}</strong>
            </div>
            <div class="flex items-center gap-3 text-xs font-black">
              <span class="text-indigoInk">第 ${activeSession.currentIndex + 1} / ${activeSession.questions.length} 題</span>
              <span class="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">${activeSession.kind === "daily" ? "不計時・每日限一次" : "不計時作答"}</span>
              <button type="button" id="grp-quiz-abort-btn" class="text-mutedText hover:text-cinnabar cursor-pointer">離開</button>
            </div>
          </div>

          <div class="w-full h-2 rounded-full bg-stone-200 overflow-hidden">
            <div class="h-full bg-cinnabar transition-all duration-300" style="width:${pct}%"></div>
          </div>

          <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-5 space-y-2">
            <div class="text-xs font-black text-mutedText">
              ${q.promptType === "cloze" ? "請選出最適合填入空格的成語：" : "請依下方釋義選出正確的成語："}
            </div>
            <p class="text-base sm:text-lg font-bold text-indigoInk leading-relaxed">${escapeHtml(q.promptText)}</p>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            ${q.options.map((opt, idx) => {
              const isPending = !answered && q.pendingId === opt.idKey;
              let cls = "bg-white hover:bg-amber-50/70 border-stone-200 text-indigoInk";
              let badgeCls = "bg-stone-100 text-indigoInk";
              if (answered) {
                if (opt.idKey === q.item._idKey) {
                  cls = "bg-emerald-50 border-emerald-500 text-emerald-900";
                  badgeCls = "bg-emerald-600 text-white";
                } else if (opt.idKey === q.selectedId) {
                  cls = "bg-rose-50 border-rose-500 text-rose-900";
                  badgeCls = "bg-rose-600 text-white";
                } else {
                  cls = "bg-stone-50 border-stone-200 text-stone-400";
                  badgeCls = "bg-stone-200 text-stone-500";
                }
              } else if (isPending) {
                cls = "bg-indigo-50/80 border-indigoInk ring-2 ring-indigoInk/20 text-indigoInk";
                badgeCls = "bg-indigoInk text-white";
              }
              return `
                <div role="button" tabindex="${answered ? "-1" : "0"}" data-grp-opt="${escapeHtml(opt.idKey)}" class="w-full p-3.5 sm:p-4 rounded-2xl border-2 text-left transition flex items-center gap-2.5 sm:gap-3 ${answered ? "cursor-default" : "cursor-pointer"} ${cls}">
                  <span class="w-7 h-7 rounded-lg flex items-center justify-center text-sm font-black shrink-0 ${badgeCls}">${letters[idx] || idx + 1}</span>
                  ${isPending ? `
                    <button type="button" id="grp-confirm-opt-btn" class="px-3.5 py-1 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white font-black text-xs sm:text-sm shadow-sm flex items-center gap-1 shrink-0 cursor-pointer transition active:scale-95 animate-fade-in">
                      <i class="fa-solid fa-check text-xs"></i><span>確定</span>
                    </button>
                  ` : ""}
                  <div class="min-w-0 flex-1">
                    <div class="font-serif font-black text-lg leading-snug">${escapeHtml(opt.idiom)}</div>
                    ${answered && opt.zhuyin ? `<div class="text-xs opacity-75 mt-0.5">${escapeHtml(opt.zhuyin)}</div>` : ""}
                  </div>
                </div>
              `;
            }).join("")}
          </div>

          ${answered ? `
            <div class="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-stone-200">
              <div class="flex items-center gap-2 text-sm font-black ${q.isCorrect ? "text-emerald-700" : "text-rose-700"}">
                <i class="fa-solid ${q.isCorrect ? "fa-circle-check" : "fa-circle-xmark"}"></i>
                <span>${q.isCorrect
                  ? (activeSession.currentIndex + 1 >= activeSession.questions.length ? "答對了！即將結算成績..." : "答對了！太棒了！即將自動進入下一題...")
                  : `正確答案是「${escapeHtml(q.item.Cidioms)}」`}</span>
                ${!q.isCorrect ? `
                  <button type="button" id="grp-quiz-speak-btn" class="ml-1 px-2.5 py-1 rounded-lg bg-white border border-stone-300 text-indigoInk text-xs font-bold cursor-pointer">
                    <i class="fa-solid fa-volume-high mr-1"></i>朗讀
                  </button>
                ` : ""}
              </div>
              ${!q.isCorrect ? `
                <button type="button" id="grp-quiz-next-btn" class="px-5 py-2 rounded-xl bg-cinnabar text-white text-sm font-black btn-storybook cursor-pointer">
                  ${activeSession.currentIndex + 1 >= activeSession.questions.length ? "看結算成績" : "下一題"} <i class="fa-solid fa-arrow-right ml-1"></i>
                </button>
              ` : ""}
            </div>
          ` : ""}
        </div>
      `;
    };

    // ---------- 子頁籤 1：總覽、公告、共同目標與即時播報 ----------
    const renderOverviewTab = () => {
      const uid = getUid();
      const wkKey = getTaipeiWeekKey();
      const wk = activeGroupData.stats?.weekly?.[wkKey] || { totalCorrect: 0, goalTarget: 200, goalRewardPts: 50, goalClaimed: {}, byMember: {} };
      const totalCorrect = Number(wk.totalCorrect || 0);
      const goalTarget = Math.max(30, Number(wk.goalTarget || 200));
      const goalRewardPts = Math.max(10, Number(wk.goalRewardPts || 50));
      const pct = Math.min(100, Math.round((totalCorrect / goalTarget) * 100));
      const reached = totalCorrect >= goalTarget;
      const alreadyClaimed = Boolean(wk.goalClaimed?.[uid]);
      const myContrib = Number(wk.byMember?.[uid]?.answered || 0);
      const members = activeGroupData.members || {};

      const announcements = Array.isArray(activeGroupData.meta?.announcements) ? activeGroupData.meta.announcements : [];
      const feedList = Object.entries(activeGroupData.feed || {})
        .map(([id, ev]) => ({ id, ...ev }))
        .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
        .slice(0, 30);

      const topContribs = Object.entries(wk.byMember || {})
        .map(([muid, st]) => ({
          uid: muid,
          name: members[muid]?.name || muid,
          correct: Number(st?.correct || 0)
        }))
        .filter((x) => x.correct > 0)
        .sort((a, b) => b.correct - a.correct)
        .slice(0, 5);

      const roleRankOrder = (role) => {
        const lbl = getMemberRoleLabel(role);
        if (lbl === "管理人") return 0;
        if (lbl === "老師") return 1;
        return 2;
      };
      const sortedMembers = Object.values(members).sort((a, b) => {
        const ro = roleRankOrder(a.role) - roleRankOrder(b.role);
        if (ro !== 0) return ro;
        return Number(a.joinedAt || 0) - Number(b.joinedAt || 0);
      });
      const formatJoinedShort = (ts) => {
        const n = Number(ts || 0);
        if (!n) return "";
        const d = new Date(n);
        return `${d.getMonth() + 1}/${d.getDate()} 加入`;
      };

      return `
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <!-- 左側：組長公告 + 本週全組共同目標 -->
          <div class="lg:col-span-5 space-y-5">
            <!-- 組長置頂公告 -->
            <div class="academy-card p-5 space-y-3">
              <div class="flex items-center justify-between gap-2">
                <h2 class="font-serif font-black text-base sm:text-lg text-indigoInk flex items-center gap-2">
                  <i class="fa-solid fa-thumbtack text-cinnabar"></i> 老師／組長公告
                </h2>
                <span class="text-[11px] font-bold text-mutedText">純公告・無自由聊天</span>
              </div>
              ${announcements.length > 0 ? `
                <div class="space-y-2">
                  ${announcements.map((a) => `
                    <div class="rounded-xl bg-[#FAF6EE] border border-[#E5D9C4] p-3 text-xs sm:text-sm text-indigoInk flex items-start justify-between gap-2">
                      <span class="leading-relaxed font-bold">${escapeHtml(a.text)}</span>
                      ${isLeader() ? `<button type="button" data-del-ann="${escapeHtml(a.id)}" class="text-stone-400 hover:text-cinnabar shrink-0 cursor-pointer" title="刪除公告"><i class="fa-solid fa-xmark"></i></button>` : ""}
                    </div>
                  `).join("")}
                </div>
              ` : `<p class="text-xs text-mutedText">目前尚無公告。</p>`}
              ${isLeader() ? `
                <div class="flex gap-2 pt-1">
                  <input id="grp-ann-input" type="text" maxlength="120" placeholder="發布新公告（最多 120 字）..." class="flex-1 px-3 py-2 rounded-xl border border-stone-300 text-xs font-bold bg-white outline-none focus:border-indigoInk" />
                  <button type="button" id="grp-ann-submit" class="px-3.5 py-2 rounded-xl bg-indigoInk text-white text-xs font-black cursor-pointer shrink-0">發布</button>
                </div>
              ` : ""}
            </div>

            <!-- 全組共同目標集氣條 -->
            <div class="academy-card p-5 space-y-4">
              <div class="flex items-center justify-between gap-2">
                <div>
                  <h2 class="font-serif font-black text-base sm:text-lg text-indigoInk flex items-center gap-2">
                    <i class="fa-solid fa-fire text-amber-500"></i> 本週全組共同目標
                  </h2>
                  <p class="text-[11px] text-mutedText font-bold">${escapeHtml(wkKey)}・達標全員可領 +${goalRewardPts} 點</p>
                </div>
                <span class="px-2.5 py-1 rounded-full text-xs font-black ${reached ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}">
                  ${pct}%
                </span>
              </div>

              <div class="space-y-1.5">
                <div class="flex justify-between text-xs font-black text-indigoInk">
                  <span>全組累計答對：${totalCorrect} 題</span>
                  <span>目標：${goalTarget} 題</span>
                </div>
                <div class="w-full h-3.5 rounded-full bg-stone-200 overflow-hidden">
                  <div class="h-full transition-all duration-500 rounded-full ${reached ? "bg-emerald-500" : "bg-gradient-to-r from-amber-400 to-cinnabar"}" style="width:${pct}%"></div>
                </div>
              </div>

              ${topContribs.length > 0 ? `
                <div class="space-y-1.5 pt-1">
                  <div class="text-[11px] font-black text-mutedText">本週集氣主力</div>
                  <div class="flex flex-wrap gap-1.5">
                    ${topContribs.map((c) => `
                      <span class="px-2.5 py-1 rounded-full bg-[#FAF6EE] border border-[#E5D9C4] text-[11px] font-bold text-indigoInk">
                        ${escapeHtml(c.name)} <strong class="text-cinnabar">${c.correct}題</strong>
                      </span>
                    `).join("")}
                  </div>
                </div>
              ` : ""}

              ${reached ? `
                <button type="button" id="grp-claim-goal-btn" ${alreadyClaimed ? "disabled" : ""} class="w-full py-2.5 rounded-xl text-xs sm:text-sm font-black transition cursor-pointer ${
                  alreadyClaimed
                    ? "bg-stone-200 text-stone-500 cursor-not-allowed"
                    : "bg-emerald-600 hover:bg-emerald-700 text-white btn-storybook shadow"
                }">
                  ${alreadyClaimed ? "✅ 本週全組獎勵已領取" : `🎁 目標達成！立即領取全組獎勵 (+${goalRewardPts} 點)`}
                </button>
              ` : `
                <div class="text-xs text-mutedText font-bold bg-[#FAF6EE] rounded-xl px-3 py-2 border border-[#E5D9C4]">
                  你本週已貢獻 <strong class="text-indigoInk">${myContrib}</strong> 題；快去做測驗或每日同卷幫大家集氣！
                </div>
              `}

              ${isLeader() ? `
                <details class="pt-2 border-t border-stone-200 text-xs">
                  <summary class="font-black text-mutedText hover:text-indigoInk cursor-pointer">⚙️ 老師／組長調整本週目標</summary>
                  <div class="grid grid-cols-2 gap-2 mt-2.5">
                    <label class="font-bold text-mutedText">目標題數
                      <input id="grp-goal-target-edit" type="number" min="30" max="2000" value="${goalTarget}" class="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-stone-300 font-black text-indigoInk bg-white" />
                    </label>
                    <label class="font-bold text-mutedText">獎勵點數
                      <input id="grp-goal-reward-edit" type="number" min="10" max="100" value="${goalRewardPts}" class="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-stone-300 font-black text-indigoInk bg-white" />
                    </label>
                  </div>
                  <button type="button" id="grp-goal-save-btn" class="mt-2 w-full py-1.5 rounded-lg bg-indigoInk text-white font-black cursor-pointer">儲存新目標</button>
                </details>
              ` : ""}
            </div>

            <!-- 組長管理與匯出工具列 -->
            <div class="academy-card p-5 space-y-3">
              <div class="font-serif font-black text-sm text-indigoInk flex items-center gap-2">
                <i class="fa-solid fa-sliders text-jade"></i> 小組管理與成果匯出
              </div>
              ${isLeader() ? `
                <div class="grid grid-cols-2 gap-2">
                  <button type="button" id="grp-export-csv-btn" class="py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-black cursor-pointer">
                    <i class="fa-solid fa-file-csv mr-1"></i>匯出 CSV 成績
                  </button>
                  <button type="button" id="grp-print-report-btn" class="py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-black cursor-pointer">
                    <i class="fa-solid fa-print mr-1"></i>列印 A4 成果表
                  </button>
                </div>
              ` : ""}
              ${canCreateNewGroup() ? `
                <button type="button" id="grp-reset-invite-btn" class="w-full py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-300 text-indigoInk text-xs font-bold cursor-pointer">
                  <i class="fa-solid fa-rotate mr-1"></i>重設 6 碼邀請碼
                </button>
              ` : ""}
              <button type="button" id="grp-leave-btn" class="w-full py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 text-xs font-bold cursor-pointer">
                <i class="fa-solid fa-right-from-bracket mr-1"></i>退出此小組
              </button>
            </div>
          </div>

          <!-- 右側：即時動態播報牆 + 小組成員清單 -->
          <div class="lg:col-span-7 space-y-5">
            <div class="academy-card p-5 space-y-4">
              <div class="flex items-center justify-between gap-2 pb-2 border-b border-stone-200">
                <div>
                  <h2 class="font-serif font-black text-base sm:text-lg text-indigoInk flex items-center gap-2">
                    <i class="fa-solid fa-tower-broadcast text-cinnabar"></i> 即時學習動態播報
                  </h2>
                  <p class="text-[11px] text-mutedText">自動播報抽中稀有卡、小考高分、每日同卷、換卡成交與隊友加油</p>
                </div>
                <span class="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-black">
                  ● 即時同步
                </span>
              </div>

              ${feedList.length === 0 ? `
                <div class="py-10 text-center text-mutedText text-sm font-bold">
                  目前尚無動態，快去完成今日同卷或抽一張卡搶頭香吧！
                </div>
              ` : `
                <div class="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                  ${feedList.map((ev) => {
                    const cheersMap = ev.cheers || {};
                    const counts = {};
                    Object.values(cheersMap).forEach((k) => { counts[k] = (counts[k] || 0) + 1; });
                    const myKey = cheersMap[uid] || "";
                    const activeReacts = FEED_REACTION_PRESETS.filter((r) => (counts[r.key] || 0) > 0);
                    const pickerOpen = openReactionPickerEventId === ev.id;
                    return `
                      <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] px-3.5 py-2.5 space-y-1.5">
                        <div class="flex items-start justify-between gap-2">
                          <div class="text-xs sm:text-sm text-indigoInk leading-relaxed">${renderFeedDescription(ev)}</div>
                          <div class="flex items-center gap-1.5 shrink-0">
                            <span class="text-[11px] text-mutedText">${formatRelativeTime(ev.createdAt)}</span>
                            <button type="button" data-toggle-react-picker="${escapeHtml(ev.id)}" class="w-6 h-6 rounded-full border flex items-center justify-center text-xs transition cursor-pointer ${
                              pickerOpen
                                ? "bg-amber-100 border-amber-400 text-amber-900"
                                : "bg-white/90 hover:bg-amber-50 border-stone-200 text-stone-400 hover:text-indigoInk"
                            }" title="加上表情符號">
                              <i class="fa-regular fa-face-smile"></i>
                            </button>
                          </div>
                        </div>
                        ${(activeReacts.length > 0 || pickerOpen) ? `
                          <div class="flex flex-wrap items-center gap-1">
                            ${activeReacts.map((r) => {
                              const cnt = counts[r.key] || 0;
                              const active = myKey === r.key;
                              return `
                                <button type="button" data-feed-react="${escapeHtml(ev.id)}" data-react-key="${r.key}" title="${escapeHtml(r.label)}" class="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-xs font-bold border transition cursor-pointer ${
                                  active
                                    ? "bg-amber-100 border-amber-400 text-amber-950"
                                    : "bg-white hover:bg-stone-100 border-stone-200 text-indigoInk"
                                }">
                                  <span>${r.icon}</span><span class="text-[11px] font-black">${cnt}</span>
                                </button>
                              `;
                            }).join("")}
                            ${pickerOpen ? `
                              <div class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-white border border-amber-300 shadow-sm animate-fade-in">
                                ${FEED_REACTION_PRESETS.map((r) => `
                                  <button type="button" data-feed-react="${escapeHtml(ev.id)}" data-react-key="${r.key}" title="${escapeHtml(r.label)}" class="w-6 h-6 rounded-full flex items-center justify-center text-sm hover:scale-110 transition cursor-pointer ${
                                    myKey === r.key ? "bg-amber-100" : "hover:bg-stone-100"
                                  }">${r.icon}</button>
                                `).join("")}
                              </div>
                            ` : ""}
                          </div>
                        ` : ""}
                      </div>
                    `;
                  }).join("")}
                </div>
              `}
            </div>

            <!-- 小組成員清單 -->
            <div id="grp-members-card" class="academy-card p-5 space-y-3.5">
              <div class="flex items-center justify-between gap-2 pb-2 border-b border-stone-200">
                <div>
                  <h2 class="font-serif font-black text-base sm:text-lg text-indigoInk flex items-center gap-2">
                    <i class="fa-solid fa-users text-jade"></i> 小組成員清單
                  </h2>
                  <p class="text-[11px] text-mutedText">依管理人、老師與組員排列，一眼查看所有共學夥伴</p>
                </div>
                <span class="px-2.5 py-1 rounded-full bg-[#FAF6EE] border border-[#E5D9C4] text-indigoInk text-xs font-black">
                  共 ${sortedMembers.length} / 30 人
                </span>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
                ${sortedMembers.map((m) => {
                  const isMe = m.uid === uid;
                  const roleLabel = getMemberRoleLabel(m.role);
                  const roleBadge = roleLabel === "管理人"
                    ? `<span class="px-1.5 py-0.5 rounded bg-indigoInk text-white text-[10px] font-black">管理人</span>`
                    : roleLabel === "老師"
                      ? `<span class="px-1.5 py-0.5 rounded bg-jade text-white text-[10px] font-black">老師</span>`
                      : `<span class="px-1.5 py-0.5 rounded bg-stone-200 text-stone-700 text-[10px] font-bold">組員</span>`;
                  const wkAnswered = Number(wk.byMember?.[m.uid]?.answered || 0);
                  const joinedStr = formatJoinedShort(m.joinedAt);
                  const canKickTarget = isLeader() && !isMe && (canCreateNewGroup() || roleLabel !== "管理人");
                  return `
                    <div class="rounded-2xl border px-3 py-2.5 flex items-center justify-between gap-2.5 ${
                      isMe ? "bg-amber-50/75 border-amber-300" : "bg-[#FAF6EE] border-[#E5D9C4]"
                    }">
                      <div class="flex items-center gap-2.5 min-w-0">
                        <img src="${escapeHtml(normalizeAvatar(m.avatarUrl))}" alt="${escapeHtml(m.name || m.uid)}" onerror="this.src='${DEFAULT_AVATAR}'" class="w-9 h-9 rounded-full object-cover border border-amber-300 shrink-0" />
                        <div class="min-w-0">
                          <div class="flex items-center gap-1 flex-wrap">
                            <strong class="text-xs sm:text-sm font-black text-indigoInk truncate">${escapeHtml(m.name || m.uid)}</strong>
                            ${roleBadge}
                            ${isMe ? `<span class="px-1.5 py-0.5 rounded bg-cinnabar text-white text-[10px] font-black">我</span>` : ""}
                          </div>
                          <div class="text-[11px] text-mutedText font-bold mt-0.5">
                            本週 <strong class="text-indigoInk">${wkAnswered}</strong> 題${joinedStr ? ` ｜ ${escapeHtml(joinedStr)}` : ""}
                          </div>
                        </div>
                      </div>
                      ${canKickTarget ? `
                        <button type="button" data-kick-member="${escapeHtml(m.uid)}" data-kick-name="${escapeHtml(m.name || m.uid)}" class="px-2 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-stone-200 text-stone-400 hover:text-rose-700 text-xs cursor-pointer shrink-0" title="移出組員">
                          <i class="fa-solid fa-user-minus"></i>
                        </button>
                      ` : ""}
                    </div>
                  `;
                }).join("")}
              </div>
            </div>
          </div>
        </div>
      `;
    };

    // ---------- 子頁籤 2：週排名／月排名與互送加油 ----------
    const renderRankingTab = () => {
      const uid = getUid();
      const wkKey = getTaipeiWeekKey();
      const moKey = getTaipeiMonthKey();
      const today = getTaipeiTodayKey();
      const bucket = rankPeriod === "monthly"
        ? (activeGroupData.stats?.monthly?.[moKey]?.byMember || {})
        : (activeGroupData.stats?.weekly?.[wkKey]?.byMember || {});

      const myCheerDay = activeGroupData.cheers?.[today]?.[uid] || { sentTo: {}, receivedFrom: {} };
      const sentMap = myCheerDay.sentTo || {};
      const sentCount = Object.keys(sentMap).length;
      const recvCount = Object.keys(myCheerDay.receivedFrom || {}).length;

      const rows = Object.values(activeGroupData.members || {}).map((m) => {
        const st = bucket[m.uid] || {};
        const answered = Number(st.answered || 0);
        const correct = Number(st.correct || 0);
        const points = Number(st.points || 0);
        const accuracy = answered > 0 ? Math.round((correct / answered) * 100) : 0;
        return { ...m, answered, correct, points, accuracy };
      });

      rows.sort((a, b) => {
        if (rankSort === "points") return (b.points - a.points) || (b.answered - a.answered);
        if (rankSort === "accuracy") {
          const qa = a.answered >= 10 ? a.accuracy : -1;
          const qb = b.answered >= 10 ? b.accuracy : -1;
          return (qb - qa) || (b.answered - a.answered);
        }
        return (b.answered - a.answered) || (b.correct - a.correct);
      });

      return `
        <div class="space-y-5">
          <!-- 互送加油狀態列 -->
          <div class="academy-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div class="space-y-0.5">
              <div class="font-serif font-black text-base text-indigoInk flex items-center gap-2">
                <i class="fa-solid fa-hands-clapping text-cinnabar"></i> 每日互送加油賺點數
              </div>
              <p class="text-xs text-mutedText">
                送隊友一句加油：<strong>你 +2 點、對方 +3 點</strong>（每人每日可送 3 次，收受每日上限 15 點）
              </p>
            </div>
            <div class="flex items-center gap-2 text-xs font-black">
              <span class="px-3 py-1.5 rounded-full bg-amber-100 text-amber-950">今日已送：${sentCount} / 3</span>
              <span class="px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-900">今日收到：${recvCount} 次</span>
            </div>
          </div>

          ${cheerTarget ? `
            <div class="academy-card p-4 border-2 border-amber-400 bg-amber-50/75 space-y-3 animate-fade-in">
              <div class="flex items-center justify-between">
                <div class="font-serif font-black text-sm text-indigoInk">
                  📣 選一句加油卡送給「${escapeHtml(cheerTarget.name)}」（你 +2 點、他 +3 點）：
                </div>
                <button type="button" id="grp-cheer-cancel" class="text-xs font-bold text-mutedText hover:text-cinnabar cursor-pointer">取消</button>
              </div>
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                ${CHEER_PRESETS.map((p) => `
                  <button type="button" data-cheer-preset="${p.key}" class="p-2.5 rounded-xl bg-white hover:bg-amber-100 border border-amber-300 text-xs font-black text-indigoInk cursor-pointer transition text-left">
                    ${p.icon} ${escapeHtml(p.label)}
                  </button>
                `).join("")}
              </div>
            </div>
          ` : ""}

          <!-- 排行榜本體 -->
          <div class="academy-card p-5 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-stone-200">
              <div class="flex items-center gap-2">
                <button type="button" data-rank-period="weekly" class="px-4 py-2 rounded-xl text-xs sm:text-sm font-black border cursor-pointer transition ${
                  rankPeriod === "weekly" ? "bg-indigoInk text-white border-indigoInk" : "bg-white text-indigoInk border-stone-300"
                }">
                  本週排名（${escapeHtml(wkKey)}）
                </button>
                <button type="button" data-rank-period="monthly" class="px-4 py-2 rounded-xl text-xs sm:text-sm font-black border cursor-pointer transition ${
                  rankPeriod === "monthly" ? "bg-indigoInk text-white border-indigoInk" : "bg-white text-indigoInk border-stone-300"
                }">
                  本月排名（${escapeHtml(moKey)}）
                </button>
              </div>

              <div class="flex items-center gap-1.5 text-xs">
                ${[
                  { k: "answered", l: "答題數" },
                  { k: "points", l: "點數" },
                  { k: "accuracy", l: "正確率(≥10題)" }
                ].map((s) => `
                  <button type="button" data-rank-sort="${s.k}" class="px-3 py-1.5 rounded-lg font-black border cursor-pointer ${
                    rankSort === s.k ? "bg-cinnabar text-white border-cinnabar" : "bg-[#FAF6EE] text-mutedText border-[#E5D9C4]"
                  }">${s.l}</button>
                `).join("")}
              </div>
            </div>

            <div class="space-y-2.5">
              ${rows.map((m, idx) => {
                const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `#${idx + 1}`;
                const isMe = m.uid === uid;
                const alreadySent = Boolean(sentMap[m.uid]);
                const roleLabel = getMemberRoleLabel(m.role);
                const roleBadge = roleLabel === "管理人"
                  ? `<span class="px-1.5 py-0.5 rounded bg-indigoInk text-white text-[10px] font-black">管理人</span>`
                  : roleLabel === "老師"
                    ? `<span class="px-1.5 py-0.5 rounded bg-jade text-white text-[10px] font-black">老師</span>`
                    : "";
                return `
                  <div class="rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                    isMe ? "bg-amber-50/75 border-amber-300" : "bg-[#FAF6EE] border-[#E5D9C4]"
                  }">
                    <div class="flex items-center gap-3 min-w-0">
                      <span class="w-8 text-center font-black text-base shrink-0">${medal}</span>
                      <img src="${escapeHtml(normalizeAvatar(m.avatarUrl))}" alt="${escapeHtml(m.name)}" onerror="this.src='${DEFAULT_AVATAR}'" class="w-10 h-10 rounded-full object-cover border border-amber-300 shrink-0" />
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <strong class="text-sm font-black text-indigoInk truncate">${escapeHtml(m.name || m.uid)}</strong>
                          ${roleBadge}
                          ${isMe ? `<span class="px-1.5 py-0.5 rounded bg-cinnabar text-white text-[10px] font-black">我</span>` : ""}
                        </div>
                        <div class="text-xs text-mutedText font-bold mt-0.5">
                          答題 <strong>${m.answered}</strong> 題 ｜ 正確率 <strong>${m.accuracy}%</strong> ｜ 點數 <strong class="text-cinnabar">${m.points}</strong>
                        </div>
                      </div>
                    </div>

                    <div class="flex items-center gap-2 shrink-0">
                      ${!isMe ? `
                        <button type="button" data-open-cheer="${escapeHtml(m.uid)}" data-cheer-name="${escapeHtml(m.name || m.uid)}" ${alreadySent || sentCount >= 3 ? "disabled" : ""} class="px-3.5 py-1.5 rounded-xl text-xs font-black border transition cursor-pointer ${
                          alreadySent
                            ? "bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed"
                            : sentCount >= 3
                              ? "bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed"
                              : "bg-amber-100 hover:bg-amber-200 border-amber-400 text-amber-950 shadow-sm"
                        }">
                          ${alreadySent ? "✅ 今日已加油" : "📣 送加油 (+2/+3點)"}
                        </button>
                      ` : ""}
                      ${isLeader() && !isMe ? `
                        <button type="button" data-kick-member="${escapeHtml(m.uid)}" data-kick-name="${escapeHtml(m.name || m.uid)}" class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-stone-200 text-stone-400 hover:text-rose-700 text-xs cursor-pointer" title="移出組員">
                          <i class="fa-solid fa-user-minus"></i>
                        </button>
                      ` : ""}
                    </div>
                  </div>
                `;
              }).join("")}
            </div>

            ${rows.length <= 1 ? `
              <div class="rounded-2xl border border-dashed border-amber-300 bg-amber-50/60 p-4 flex flex-wrap items-center justify-between gap-3 text-xs font-bold text-amber-950">
                <span>💡 目前小組只有你 1 位成員（不能送加油給自己）；有其他隊友加入後，每位隊友右側都會出現「<strong>📣 送加油 (+2/+3點)</strong>」按鈕！</span>
                ${isUsingLocalSandbox() ? `
                  <button type="button" id="grp-seed-teammates-rank-btn" class="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer shrink-0">
                    🤖 加入 2 位模擬隊友測試送加油
                  </button>
                ` : ""}
              </div>
            ` : ""}
          </div>
        </div>
      `;
    };

    // ---------- 子頁籤 3：每日同卷、老師小考任務與共享題庫發送 ----------
    const renderQuizzesTab = () => {
      const uid = getUid();
      const today = getTaipeiTodayKey();
      const dailyResults = Object.values(activeGroupData.dailyChallenge?.[today]?.results || {})
        .sort((a, b) => (Number(b.correct || 0) - Number(a.correct || 0)) || (Number(a.submittedAt || 0) - Number(b.submittedAt || 0)));
      const myDaily = activeGroupData.dailyChallenge?.[today]?.results?.[uid];
      const members = activeGroupData.members || {};
      const memberCount = Object.keys(members).length;

      const quizzes = Object.values(activeGroupData.quizzes || {})
        .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
      const sharedPacks = Object.values(activeGroupData.sharedPacks || {})
        .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));

      const dailyCfg = activeGroupData.meta?.dailyConfig || {
        level: "ALL",
        source: "system",
        mode: "mixed",
        count: 10
      };
      const dailyLevelLabel = getGroupLevelOptionLabel(dailyCfg.level || "ALL");
      const dailyModeLabel = dailyCfg.mode === "cloze" ? "情境克漏字" : dailyCfg.mode === "meaning" ? "核心釋義" : "綜合題型";
      const dailyCount = [5, 10, 15].includes(Number(dailyCfg.count)) ? Number(dailyCfg.count) : 10;
      let dailySourceLabel = "全系統題庫";
      if (String(dailyCfg.source || "").startsWith("quiz:")) {
        const qid = String(dailyCfg.source).slice(5);
        const qMatch = activeGroupData.quizzes?.[qid];
        if (qMatch) dailySourceLabel = `小考：${qMatch.title}`;
      } else if (String(dailyCfg.source || "").startsWith("pack:")) {
        const pid = String(dailyCfg.source).slice(5);
        const pMatch = activeGroupData.sharedPacks?.[pid];
        if (pMatch) dailySourceLabel = `共享題庫：${pMatch.title}`;
      }

      const batchesWithItems = (myPersonalBatches || []).filter((b) => Array.isArray(b.ids) && b.ids.length > 0);

      return `
        <div class="space-y-5">
          <!-- 第一區：每日同卷挑戰（不計時、每日嚴格限考 1 次、老師可設難度／題庫／題型／題數） -->
          <div class="academy-card p-5 sm:p-6 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-950 text-xs font-black">不計時・每日限考一次</span>
                  <span class="px-2.5 py-0.5 rounded-full bg-white border border-stone-200 text-indigoInk text-xs font-black">${escapeHtml(dailySourceLabel)}</span>
                  <span class="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-black">${escapeHtml(dailyLevelLabel)}</span>
                  <span class="px-2.5 py-0.5 rounded-full bg-stone-100 text-mutedText text-xs font-bold">${dailyModeLabel}・${dailyCount} 題</span>
                  <span class="text-xs font-mono font-bold text-mutedText">${escapeHtml(today)}</span>
                </div>
                <h2 class="font-serif font-black text-lg sm:text-xl text-indigoInk mt-1.5">
                  ⚡ 今日全組每日同卷挑戰（${dailyCount} 題）
                </h2>
                <p class="text-xs text-mutedText mt-0.5">今天全組抽到一模一樣的 ${dailyCount} 則成語，靜心作答不計時，每人每日僅限挑戰一次！</p>
              </div>
              <button type="button" id="grp-start-daily-btn" ${myDaily ? "disabled" : ""} class="px-5 py-2.5 rounded-xl text-sm font-black shrink-0 ${
                myDaily
                  ? "bg-stone-200 text-stone-500 cursor-not-allowed"
                  : "bg-cinnabar hover:bg-cinnabarHover text-white btn-storybook cursor-pointer"
              }">
                ${myDaily ? `✅ 今日已完成（${myDaily.correct}/${myDaily.total} 題）` : `<i class="fa-solid fa-bolt mr-1"></i>開始今日同卷`}
              </button>
            </div>

            ${isLeader() ? `
              <details class="rounded-2xl border border-stone-200 bg-[#FAF6EE] px-4 py-3 text-xs">
                <summary class="font-black text-indigoInk cursor-pointer">⚙️ 老師／組長設定每日同卷（難度・題庫來源・題型・題數）</summary>
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 mt-3">
                  <label class="font-bold text-mutedText block">
                    題庫來源
                    <select id="grp-daily-cfg-source" class="mt-1 w-full px-2.5 py-1.5 rounded-xl border border-stone-300 bg-white font-bold text-indigoInk">
                      <option value="system" ${dailyCfg.source === "system" ? "selected" : ""}>全系統題庫（依難度抽題）</option>
                      ${sharedPacks.filter((p) => (p.idiomIds || []).length >= 4).map((p) => `
                        <option value="pack:${escapeHtml(p.id)}" ${dailyCfg.source === `pack:${p.id}` ? "selected" : ""}>共享題庫：${escapeHtml(p.title)}（${(p.idiomIds || []).length}則）</option>
                      `).join("")}
                      ${quizzes.filter((q) => (q.idiomIds || []).length >= 4).map((q) => `
                        <option value="quiz:${escapeHtml(q.id)}" ${dailyCfg.source === `quiz:${q.id}` ? "selected" : ""}>小考題庫：${escapeHtml(q.title)}（${(q.idiomIds || []).length}則）</option>
                      `).join("")}
                    </select>
                  </label>
                  <label class="font-bold text-mutedText block">
                    難度範圍（全系統時生效）
                    <select id="grp-daily-cfg-level" class="mt-1 w-full px-2.5 py-1.5 rounded-xl border border-stone-300 bg-white font-bold text-indigoInk">
                      ${GROUP_LEVEL_OPTIONS.map((o) => `
                        <option value="${o.key}" ${dailyCfg.level === o.key ? "selected" : ""}>${escapeHtml(o.label)}</option>
                      `).join("")}
                    </select>
                  </label>
                  <label class="font-bold text-mutedText block">
                    出題題型
                    <select id="grp-daily-cfg-mode" class="mt-1 w-full px-2.5 py-1.5 rounded-xl border border-stone-300 bg-white font-bold text-indigoInk">
                      <option value="mixed" ${dailyCfg.mode === "mixed" ? "selected" : ""}>綜合題型（釋義＋克漏字）</option>
                      <option value="meaning" ${dailyCfg.mode === "meaning" ? "selected" : ""}>核心釋義選擇</option>
                      <option value="cloze" ${dailyCfg.mode === "cloze" ? "selected" : ""}>情境例句克漏字</option>
                    </select>
                  </label>
                  <label class="font-bold text-mutedText block">
                    每日題數
                    <select id="grp-daily-cfg-count" class="mt-1 w-full px-2.5 py-1.5 rounded-xl border border-stone-300 bg-white font-bold text-indigoInk">
                      ${[5, 10, 15].map((n) => `<option value="${n}" ${dailyCount === n ? "selected" : ""}>${n} 題</option>`).join("")}
                    </select>
                  </label>
                </div>
                <button type="button" id="grp-daily-cfg-save" class="mt-3 px-4 py-1.5 rounded-xl bg-indigoInk text-white text-xs font-black cursor-pointer">
                  儲存每日同卷設定
                </button>
              </details>
            ` : ""}

            ${dailyResults.length === 0 ? `
              <div class="rounded-xl bg-[#FAF6EE] border border-[#E5D9C4] p-4 text-xs font-bold text-mutedText text-center">
                今天還沒有人完賽，快來搶下今日第一名寶座！
              </div>
            ` : `
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                ${dailyResults.map((r, idx) => {
                  const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `#${idx + 1}`;
                  return `
                    <div class="rounded-xl border p-3 flex items-center justify-between gap-2 ${
                      r.uid === uid ? "bg-amber-50 border-amber-300" : "bg-[#FAF6EE] border-[#E5D9C4]"
                    }">
                      <div class="flex items-center gap-2 min-w-0">
                        <span class="font-black text-sm">${medal}</span>
                        <strong class="text-xs sm:text-sm font-black text-indigoInk truncate">${escapeHtml(r.name || r.uid)}</strong>
                      </div>
                      <span class="text-xs font-black text-cinnabar shrink-0">答對 ${r.correct}/${r.total} 題</span>
                    </div>
                  `;
                }).join("")}
              </div>
            `}
          </div>

          <!-- 第二區：老師／組長發布小組任務／小考（支援選難度、從自訂題庫帶入、批次貼上） -->
          <div class="academy-card p-5 sm:p-6 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 class="font-serif font-black text-lg sm:text-xl text-indigoInk flex items-center gap-2">
                  <i class="fa-solid fa-clipboard-list text-jade"></i> 小組試題庫／小考任務
                </h2>
                <p class="text-xs text-mutedText mt-0.5">老師可依難度抽題、帶入個人自訂題庫或批次貼上 4～30 則成語發布給全組挑戰</p>
              </div>
              ${isLeader() ? `
                <button type="button" id="grp-toggle-publish-quiz" class="px-4 py-2 rounded-xl bg-jade hover:opacity-95 text-white text-xs sm:text-sm font-black btn-storybook cursor-pointer">
                  <i class="fa-solid fa-plus mr-1"></i>${showPublishQuizForm ? "收合出題表單" : "發布小考任務"}
                </button>
              ` : ""}
            </div>

            ${isLeader() && showPublishQuizForm ? `
              <div class="rounded-2xl border-2 border-emerald-300 bg-emerald-50/45 p-4 sm:p-5 space-y-3.5 animate-fade-in">
                <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <input id="grp-qz-title" type="text" maxlength="32" value="${escapeHtml(draftQuizTitle)}" placeholder="任務名稱（例：第五課成語小考）" class="px-3 py-2 rounded-xl border border-stone-300 text-xs sm:text-sm font-bold bg-white" />
                  <select id="grp-qz-level" class="px-3 py-2 rounded-xl border border-stone-300 text-xs sm:text-sm font-bold bg-white text-indigoInk">
                    ${GROUP_LEVEL_OPTIONS.map((o) => `
                      <option value="${o.key}" ${draftQuizLevel === o.key ? "selected" : ""}>難度：${escapeHtml(o.label)}</option>
                    `).join("")}
                  </select>
                  <select id="grp-qz-mode" class="px-3 py-2 rounded-xl border border-stone-300 text-xs sm:text-sm font-bold bg-white text-indigoInk">
                    <option value="meaning" ${draftQuizMode === "meaning" ? "selected" : ""}>核心釋義選擇（看意思選成語）</option>
                    <option value="cloze" ${draftQuizMode === "cloze" ? "selected" : ""}>情境例句克漏字（看例句選成語）</option>
                    <option value="mixed" ${draftQuizMode === "mixed" ? "selected" : ""}>綜合題型（釋義＋克漏字交錯）</option>
                  </select>
                  <input id="grp-qz-due" type="date" value="${escapeHtml(draftQuizDue)}" class="px-3 py-2 rounded-xl border border-stone-300 text-xs sm:text-sm font-bold bg-white text-indigoInk" />
                </div>

                <!-- 選題方式 1：依所選難度隨機抽題 或 帶入老師個人自訂題庫 -->
                <div class="flex flex-wrap items-center gap-2 pt-1">
                  <select id="grp-qz-rand-count" class="px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-black text-indigoInk">
                    ${[5, 10, 15, 20].map((n) => `<option value="${n}" ${Number(draftQuizRandCount) === n ? "selected" : ""}>抽 ${n} 題</option>`).join("")}
                  </select>
                  <button type="button" id="grp-qz-random10-btn" class="px-3 py-1.5 rounded-lg bg-white hover:bg-amber-50 border border-stone-300 text-xs font-black text-indigoInk cursor-pointer">
                    🎲 依上方難度隨機抽題
                  </button>
                  ${batchesWithItems.length > 0 ? `
                    <select id="grp-qz-from-batch-sel" class="px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-bold text-indigoInk max-w-[180px]">
                      ${batchesWithItems.map((b) => `<option value="${escapeHtml(b.id)}">我的題庫：${escapeHtml(b.name)}（${b.ids.length}則）</option>`).join("")}
                    </select>
                    <button type="button" id="grp-qz-from-batch-btn" class="px-3 py-1.5 rounded-lg bg-white hover:bg-emerald-50 border border-emerald-300 text-xs font-black text-emerald-800 cursor-pointer">
                      📂 帶入此自訂題庫
                    </button>
                  ` : ""}
                </div>

                <!-- 選題方式 2：批次貼上成語清單 -->
                <div class="space-y-1.5">
                  <label class="text-xs font-black text-indigoInk block">批次貼上成語清單（與個人自訂題庫「批次輸入」相同：支援換行、頓號或整段作業文字自動抓取）：</label>
                  <div class="flex gap-2">
                    <textarea id="grp-qz-paste" rows="2" placeholder="直接貼上成語清單（例：一刀兩斷、一五一十、畫龍點睛、狐假虎威）..." class="flex-1 px-3 py-2 rounded-xl border border-stone-300 text-xs font-bold bg-white"></textarea>
                    <button type="button" id="grp-qz-parse-btn" class="px-3.5 py-2 rounded-xl bg-indigoInk text-white text-xs font-black cursor-pointer shrink-0">批次比對加入</button>
                  </div>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-xs font-bold text-mutedText">目前入選：<strong class="text-emerald-800">${draftQuizSelectedIds.length}</strong> / 30 則（至少 4 則）</span>
                  ${draftQuizSelectedIds.length > 0 ? `<button type="button" id="grp-qz-clear-draft" class="text-xs font-bold text-rose-700 hover:underline cursor-pointer">清空重選</button>` : ""}
                </div>

                ${draftQuizSelectedIds.length > 0 ? `
                  <div class="flex flex-wrap gap-1.5">
                    ${draftQuizSelectedIds.map((idKey) => {
                      const rec = idiomMap.get(idKey);
                      return `
                        <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-emerald-300 text-xs font-black text-indigoInk">
                          ${escapeHtml(rec?.Cidioms || idKey)}
                          <button type="button" data-remove-draft-idiom="${escapeHtml(idKey)}" class="text-stone-400 hover:text-rose-600 cursor-pointer">×</button>
                        </span>
                      `;
                    }).join("")}
                  </div>
                ` : ""}

                <button type="button" id="grp-qz-publish-submit" class="w-full py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-black btn-storybook cursor-pointer">
                  <i class="fa-solid fa-paper-plane mr-1"></i>確認發布小考任務給全組
                </button>
              </div>
            ` : ""}

            ${quizzes.length === 0 ? `
              <div class="rounded-xl bg-[#FAF6EE] border border-[#E5D9C4] p-6 text-center text-xs sm:text-sm font-bold text-mutedText">
                老師／組長尚未發布小組小考任務，可以先玩上方的「每日同卷挑戰」喔！
              </div>
            ` : `
              <div class="space-y-3">
                ${quizzes.map((q) => {
                  const resMap = q.results || {};
                  const doneCnt = Object.keys(resMap).length;
                  const myRes = resMap[uid];
                  const modeLabel = q.mode === "cloze" ? "情境克漏字" : q.mode === "mixed" ? "綜合題型" : "核心釋義";
                  const inspecting = selectedQuizIdForInspect === q.id;
                  return `
                    <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-4 space-y-3">
                      <div class="flex flex-wrap items-center justify-between gap-3">
                        <div class="space-y-1">
                          <div class="flex flex-wrap items-center gap-1.5">
                            <strong class="font-serif font-black text-base text-indigoInk">${escapeHtml(q.title)}</strong>
                            ${q.levelLabel ? `<span class="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-900">${escapeHtml(q.levelLabel)}</span>` : ""}
                            <span class="px-2 py-0.5 rounded bg-white border border-stone-200 text-[11px] font-bold text-mutedText">${modeLabel}・${(q.idiomIds || []).length} 題</span>
                            ${q.dueDate ? `<span class="text-[11px] font-bold text-amber-800">截止：${escapeHtml(q.dueDate)}</span>` : ""}
                          </div>
                          <div class="text-xs font-bold text-mutedText">
                            全組完成進度：<strong>${doneCnt} / ${memberCount} 人</strong>
                            ${myRes ? ` ｜ <span class="text-emerald-700">你已完成・最高 ${myRes.bestScore} 分</span>` : ` ｜ <span class="text-cinnabar">尚未挑戰</span>`}
                          </div>
                        </div>

                        <div class="flex flex-wrap items-center gap-2">
                          <button type="button" data-start-group-quiz="${escapeHtml(q.id)}" class="px-4 py-2 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white text-xs font-black btn-storybook cursor-pointer">
                            ${myRes ? "再次挑戰" : "開始挑戰"}
                          </button>
                          <button type="button" data-import-quiz-lib="${escapeHtml(q.id)}" class="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-black cursor-pointer" title="匯入到你的個人自訂題庫，在測驗大廳各單元皆可練習">
                            📥 匯入自訂題庫
                          </button>
                          <button type="button" data-inspect-group-quiz="${escapeHtml(q.id)}" class="px-3 py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-300 text-indigoInk text-xs font-black cursor-pointer">
                            ${inspecting ? "收合名單" : "作答名單"}
                          </button>
                          ${isLeader() ? `
                            <button type="button" data-delete-group-quiz="${escapeHtml(q.id)}" class="px-2.5 py-2 rounded-xl bg-white hover:bg-rose-50 border border-stone-200 text-stone-400 hover:text-rose-700 text-xs cursor-pointer" title="刪除試題庫">
                              <i class="fa-solid fa-trash-can"></i>
                            </button>
                          ` : ""}
                        </div>
                      </div>

                      ${inspecting ? `
                        <div class="pt-3 border-t border-[#E5D9C4] grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          ${Object.values(members).map((m) => {
                            const r = resMap[m.uid];
                            return `
                              <div class="rounded-xl px-3 py-2 bg-white border border-stone-200 flex items-center justify-between">
                                <span class="font-black text-indigoInk">${escapeHtml(m.name || m.uid)}</span>
                                ${r
                                  ? `<span class="font-bold text-emerald-700">最高 ${r.bestScore} 分（作答 ${r.attempts} 次）</span>`
                                  : `<span class="font-bold text-stone-400">尚未作答</span>`}
                              </div>
                            `;
                          }).join("")}
                        </div>
                      ` : ""}
                    </div>
                  `;
                }).join("")}
              </div>
            `}
          </div>

          <!-- 第三區：📦 老師發送共享題庫給全組（學生一鍵匯入自己的「個人自訂題庫」） -->
          <div class="academy-card p-5 sm:p-6 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 class="font-serif font-black text-lg sm:text-xl text-indigoInk flex items-center gap-2">
                  <i class="fa-solid fa-box-open text-amber-600"></i> 老師發送的小組共享題庫
                </h2>
                <p class="text-xs text-mutedText mt-0.5">老師可把整理好的成語題庫（最多 100 則）一次發送給全組，組員點一下即可匯入「個人自訂題庫」到各單元練習！</p>
              </div>
              ${isLeader() ? `
                <button type="button" id="grp-toggle-share-pack" class="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-black btn-storybook cursor-pointer">
                  <i class="fa-solid fa-share-from-square mr-1"></i>${showSharePackForm ? "收合發送題庫" : "發送題庫給全組"}
                </button>
              ` : ""}
            </div>

            ${isLeader() && showSharePackForm ? `
              <div class="rounded-2xl border-2 border-amber-300 bg-amber-50/50 p-4 sm:p-5 space-y-3 animate-fade-in">
                ${batchesWithItems.length > 0 ? `
                  <div class="rounded-xl bg-white border border-amber-200 p-3 flex flex-wrap items-center justify-between gap-2">
                    <span class="text-xs font-black text-indigoInk">⚡ 最快做法：直接把你已建好的「個人自訂題庫」發送給全組</span>
                    <div class="flex flex-wrap items-center gap-2">
                      <select id="grp-pack-direct-batch-sel" class="px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-bold text-indigoInk">
                        ${batchesWithItems.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}（${b.ids.length} 則）</option>`).join("")}
                      </select>
                      <button type="button" id="grp-pack-direct-send-btn" class="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer">
                        📦 直接發送這組題庫
                      </button>
                    </div>
                  </div>
                ` : ""}

                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input id="grp-pack-title" type="text" maxlength="24" value="${escapeHtml(draftPackTitle)}" placeholder="共享題庫名稱（例：期中考必考 30 則）" class="px-3 py-2 rounded-xl border border-stone-300 text-xs sm:text-sm font-bold bg-white" />
                  <select id="grp-pack-level" class="px-3 py-2 rounded-xl border border-stone-300 text-xs sm:text-sm font-bold bg-white text-indigoInk">
                    ${GROUP_LEVEL_OPTIONS.map((o) => `
                      <option value="${o.key}" ${draftPackLevel === o.key ? "selected" : ""}>難度標籤：${escapeHtml(o.label)}</option>
                    `).join("")}
                  </select>
                  <input id="grp-pack-note" type="text" maxlength="80" value="${escapeHtml(draftPackNote)}" placeholder="給同學的練習說明（選填）" class="px-3 py-2 rounded-xl border border-stone-300 text-xs font-bold bg-white" />
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <button type="button" id="grp-pack-rand20-btn" class="px-3 py-1.5 rounded-lg bg-white hover:bg-amber-100 border border-stone-300 text-xs font-black text-indigoInk cursor-pointer">
                    🎲 依難度隨機抽 20 則
                  </button>
                  <span class="text-xs font-bold text-mutedText">已選：<strong class="text-amber-900">${draftPackSelectedIds.length}</strong> / 100 則</span>
                  ${draftPackSelectedIds.length > 0 ? `<button type="button" id="grp-pack-clear-btn" class="text-xs font-bold text-rose-700 hover:underline cursor-pointer">清空</button>` : ""}
                </div>

                <div class="flex gap-2">
                  <textarea id="grp-pack-paste" rows="2" placeholder="批次貼上成語清單（最多 100 則，可用換行、頓號或整段貼上）..." class="flex-1 px-3 py-2 rounded-xl border border-stone-300 text-xs font-bold bg-white"></textarea>
                  <button type="button" id="grp-pack-parse-btn" class="px-3.5 py-2 rounded-xl bg-indigoInk text-white text-xs font-black cursor-pointer shrink-0">批次比對加入</button>
                </div>

                ${draftPackSelectedIds.length > 0 ? `
                  <div class="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    ${draftPackSelectedIds.map((idKey) => {
                      const rec = idiomMap.get(idKey);
                      return `
                        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-amber-300 text-[11px] font-black text-indigoInk">
                          ${escapeHtml(rec?.Cidioms || idKey)}
                          <button type="button" data-remove-pack-idiom="${escapeHtml(idKey)}" class="text-stone-400 hover:text-rose-600 cursor-pointer">×</button>
                        </span>
                      `;
                    }).join("")}
                  </div>
                ` : ""}

                <button type="button" id="grp-pack-submit-btn" class="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-black btn-storybook cursor-pointer">
                  <i class="fa-solid fa-box-open mr-1"></i>確認發送共享題庫給全組
                </button>
              </div>
            ` : ""}

            ${sharedPacks.length === 0 ? `
              <div class="rounded-xl bg-[#FAF6EE] border border-[#E5D9C4] p-5 text-center text-xs font-bold text-mutedText">
                目前尚無老師發送的共享題庫（您也可以直接點上方小考任務旁的「📥 匯入自訂題庫」帶走練習）。
              </div>
            ` : `
              <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                ${sharedPacks.map((pk) => `
                  <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-4 space-y-2.5 flex flex-col justify-between">
                    <div class="space-y-1">
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <strong class="font-serif font-black text-base text-indigoInk">📦 ${escapeHtml(pk.title)}</strong>
                        <span class="px-2 py-0.5 rounded bg-white border border-stone-200 text-[11px] font-black text-amber-900">${(pk.idiomIds || []).length} 則成語</span>
                      </div>
                      <div class="flex flex-wrap items-center gap-1.5 text-[11px] text-mutedText font-bold">
                        <span class="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-900">${escapeHtml(pk.levelLabel || "全部難度")}</span>
                        <span>發送者：${escapeHtml(pk.createdByName || pk.createdBy)}</span>
                      </div>
                      ${pk.note ? `<p class="text-xs text-mutedText">${escapeHtml(pk.note)}</p>` : ""}
                    </div>
                    <div class="flex flex-wrap items-center gap-2 pt-1">
                      <button type="button" data-import-shared-pack="${escapeHtml(pk.id)}" class="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black btn-storybook cursor-pointer">
                        📥 一鍵匯入我的自訂題庫
                      </button>
                      <button type="button" data-print-shared-pack="${escapeHtml(pk.id)}" class="py-2 px-3 rounded-xl bg-white hover:bg-amber-50 border border-stone-300 text-indigoInk text-xs font-black cursor-pointer" title="列印純成語 A4 清單">
                        🖨️ A4 清單
                      </button>
                      ${isLeader() ? `
                        <button type="button" data-delete-shared-pack="${escapeHtml(pk.id)}" class="py-2 px-2.5 rounded-xl bg-white hover:bg-rose-50 border border-stone-200 text-stone-400 hover:text-rose-700 text-xs cursor-pointer" title="刪除共享題庫">
                          <i class="fa-solid fa-trash-can"></i>
                        </button>
                      ` : ""}
                    </div>
                  </div>
                `).join("")}
              </div>
            `}
          </div>
        </div>
      `;
    };

    // ---------- 子頁籤 4：小組共同錯題榜 ----------
    const renderWrongTab = () => {
      const wkKey = getTaipeiWeekKey();
      const moKey = getTaipeiMonthKey();
      const wkWrong = activeGroupData.stats?.weekly?.[wkKey]?.wrongCounts || {};
      const moWrong = activeGroupData.stats?.monthly?.[moKey]?.wrongCounts || {};

      // 合併本週與本月，優先顯示本週，若本週為空則顯示本月
      const sourceMap = Object.keys(wkWrong).length > 0 ? wkWrong : moWrong;
      const scopeLabel = Object.keys(wkWrong).length > 0 ? `本週（${wkKey}）` : `本月（${moKey}）`;

      const topWrong = Object.entries(sourceMap)
        .map(([idKey, cnt]) => {
          const item = idiomMap.get(idKey);
          return item ? { idKey, cnt: Number(cnt || 0), item } : null;
        })
        .filter((x) => x && x.cnt > 0)
        .sort((a, b) => b.cnt - a.cnt)
        .slice(0, 10);

      return `
        <div class="academy-card p-5 sm:p-6 space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 class="font-serif font-black text-lg sm:text-xl text-indigoInk flex items-center gap-2">
                <i class="fa-solid fa-book-medical text-cinnabar"></i> 小組共同錯題榜 Top 10
              </h2>
              <p class="text-xs text-mutedText mt-0.5">彙整全組 ${escapeHtml(scopeLabel)} 最常答錯的成語，一鍵全組特訓或印成 A4 紙本檢核清單</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" id="grp-wrong-drill-btn" ${topWrong.length < 4 ? "disabled" : ""} class="px-4 py-2 rounded-xl text-xs sm:text-sm font-black btn-storybook cursor-pointer ${
                topWrong.length < 4 ? "bg-stone-200 text-stone-400 cursor-not-allowed" : "bg-cinnabar hover:bg-cinnabarHover text-white"
              }">
                <i class="fa-solid fa-fire mr-1"></i>全組弱點特訓
              </button>
              <button type="button" id="grp-wrong-print-btn" ${topWrong.length === 0 ? "disabled" : ""} class="px-4 py-2 rounded-xl text-xs sm:text-sm font-black border cursor-pointer ${
                topWrong.length === 0 ? "bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed" : "bg-white hover:bg-amber-50 border-stone-300 text-indigoInk"
              }">
                <i class="fa-solid fa-print mr-1"></i>列印小組 A4 複習單
              </button>
            </div>
          </div>

          ${topWrong.length === 0 ? `
            <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] py-12 text-center text-sm font-bold text-mutedText">
              目前全組還沒有累積錯題紀錄，大家太厲害了！完成每日同卷或小組試題庫後會自動統計。
            </div>
          ` : `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              ${topWrong.map((entry, idx) => {
                const lv = getLevelMeta(entry.item.Level);
                return `
                  <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-4 flex items-center justify-between gap-3">
                    <div class="flex items-center gap-3 min-w-0">
                      <span class="w-7 h-7 rounded-lg bg-rose-100 text-rose-800 font-black text-xs flex items-center justify-center shrink-0">${idx + 1}</span>
                      <div class="min-w-0">
                        <div class="flex items-center gap-2">
                          <strong class="font-serif font-black text-base text-indigoInk">${escapeHtml(entry.item.Cidioms)}</strong>
                          <span class="px-1.5 py-0.5 rounded text-[10px] font-black border ${lv.badgeClass}">${escapeHtml(lv.label)}</span>
                        </div>
                        <div class="text-xs text-mutedText mt-0.5">${escapeHtml(entry.item.注音 || "")}</div>
                      </div>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                      <span class="px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 text-xs font-black">錯 ${entry.cnt} 次</span>
                      <button type="button" data-speak-idiom="${escapeHtml(entry.item.Cidioms)}" class="w-8 h-8 rounded-lg bg-white hover:bg-amber-50 border border-stone-200 text-indigoInk cursor-pointer" title="朗讀成語">
                        <i class="fa-solid fa-volume-high text-xs"></i>
                      </button>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          `}
        </div>
      `;
    };

    // ---------- 子頁籤 5：卡牌互助中心（許願池＋直接送卡＋自由交換） ----------
    const renderTradeTab = () => {
      const uid = getUid();
      const myCards = getProfile().cards || {};
      const allCards = Object.values(cardsMeta).filter((c) => c && !c.isSecret);
      const duplicateCards = allCards.filter((c) => Number(myCards[c.id] || 0) >= 2);
      const unownedCards = allCards.filter((c) => Number(myCards[c.id] || 0) === 0);

      const tradesObj = activeGroupData.trades || {};
      const giftsObj = activeGroupData.gifts || {};
      const todayTradeUsed = countUserCompletedTradesToday(tradesObj, uid);
      const todayGiftUsed = countUserGiftsSentToday(giftsObj, uid);
      const openTrades = Object.values(tradesObj)
        .filter((t) => t && t.status === "open")
        .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));

      // 合併近期送卡與成交紀錄
      const historyItems = [
        ...Object.values(giftsObj)
          .filter((g) => g && g.cardId)
          .map((g) => ({
            ts: Number(g.createdAt || 0),
            html: `🎁 <strong>${escapeHtml(g.fromName || g.fromUid)}</strong> 直接送給 <strong>${escapeHtml(g.toName || g.toUid)}</strong> 1 張「<strong>${escapeHtml(g.cardName || cardsMeta[g.cardId]?.name || g.cardId)}</strong>」${g.status === "pending" ? "（待對方領取）" : "（已領取）"}`
          })),
        ...Object.values(tradesObj)
          .filter((t) => t && t.status === "completed")
          .map((t) => ({
            ts: Number(t.completedAt || 0),
            html: `🤝 <strong>${escapeHtml(t.fromName)}</strong>（${escapeHtml(t.offerCardName)}）⇄ <strong>${escapeHtml(t.toName)}</strong>（${escapeHtml(t.deliveredCardName)}）`
          }))
      ]
        .sort((a, b) => b.ts - a.ts)
        .slice(0, 10);

      const members = Object.values(activeGroupData.members || {});
      const teammates = members.filter((m) => m.uid !== uid);
      const myMember = activeGroupData.members?.[uid] || {};
      const myWishlist = (Array.isArray(myMember.wishlist) ? myMember.wishlist : []).filter((cid) => !cardsMeta[cid]?.isSecret);

      return `
        <div class="space-y-5">
          <!-- 安全規則說明列 -->
          <div class="academy-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div class="space-y-0.5">
              <div class="font-serif font-black text-base text-indigoInk flex items-center gap-2">
                <i class="fa-solid fa-gift text-cinnabar"></i> 卡牌互助中心（送卡・換卡・許願）
              </div>
              <p class="text-xs text-mutedText">
                所有「<strong>持有 ≥ 2 張</strong>」的重複卡都可<strong>直接送給隊友</strong>或<strong>自由交換</strong>，永遠為你保留最後 1 張圖鑑！
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900 text-xs font-black">
                今日已送卡：${todayGiftUsed} / ${MAX_DAILY_GIFTS}
              </span>
              <span class="px-2.5 py-1 rounded-full bg-amber-100 text-amber-950 text-xs font-black">
                今日已換卡：${todayTradeUsed} / ${MAX_DAILY_TRADES}
              </span>
              <button type="button" id="grp-goto-cards-btn" class="px-3 py-1.5 rounded-xl bg-white hover:bg-amber-50 border border-stone-300 text-indigoInk text-xs font-black cursor-pointer">
                🃏 去卡牌圖鑑直接「送人／交換／許願」→
              </button>
            </div>
          </div>

          <!-- 第一區：全組缺卡許願池（放最上方，最直覺！點一下直接彈窗送出或交換） -->
          <div class="academy-card p-5 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 class="font-serif font-black text-base text-indigoInk flex items-center gap-2">
                  <i class="fa-solid fa-wand-magic-sparkles text-amber-500"></i> 全組缺卡許願池（看到有重複卡可直接送他！）
                </h3>
                <p class="text-xs text-mutedText">許願你最想要的 3 張卡；有重複卡的隊友點一下就能直接送你或跟你換！</p>
              </div>
              ${unownedCards.length > 0 && myWishlist.length < 3 ? `
                <div class="flex gap-1.5">
                  <select id="grp-wish-add-sel" class="px-2.5 py-1.5 rounded-xl border border-stone-300 text-xs font-bold bg-white max-w-[220px]">
                    ${unownedCards.filter((c) => !myWishlist.includes(c.id)).map((c) => `
                      <option value="${escapeHtml(c.id)}">[${escapeHtml(c.category)}] ${escapeHtml(c.name)}</option>
                    `).join("")}
                  </select>
                  <button type="button" id="grp-wish-add-btn" class="px-3 py-1.5 rounded-xl bg-indigoInk text-white text-xs font-black cursor-pointer">＋許願</button>
                </div>
              ` : ""}
            </div>

            <div class="space-y-2.5">
              ${members.map((m) => {
                const wl = Array.isArray(m.wishlist) ? m.wishlist : [];
                if (wl.length === 0 && m.uid !== uid) return "";
                return `
                  <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-3.5 space-y-2">
                    <div class="text-xs font-black text-indigoInk">${escapeHtml(m.name || m.uid)} 的許願清單：</div>
                    <div class="flex flex-wrap items-center gap-2">
                      ${wl.length === 0 ? `<span class="text-xs text-mutedText">尚未許願（也可以去「卡牌圖鑑」未獲得卡片下方點「🌟 許願這張卡」）</span>` : wl.map((cid) => {
                        const c = cardsMeta[cid] || { id: cid, name: cid, category: "精選", imageUrl: "" };
                        const myCnt = Number(myCards[cid] || 0);
                        const iHaveExtra = m.uid !== uid && myCnt >= 2;
                        return `
                          <div class="inline-flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-white border ${iHaveExtra ? "border-emerald-400 ring-2 ring-emerald-200/80 shadow-sm" : "border-stone-200"} text-xs font-bold text-indigoInk">
                            ${c.imageUrl ? `<img src="${escapeHtml(c.imageUrl)}" alt="${escapeHtml(c.name)}" onerror="this.style.display='none'" class="w-7 h-9 rounded object-cover shrink-0 border border-stone-200" />` : ""}
                            <div>
                              <div class="text-[10px] font-bold text-mutedText leading-none">${escapeHtml(c.category)}</div>
                              <div class="font-black text-indigoInk leading-tight mt-0.5">${escapeHtml(c.name)}</div>
                            </div>
                            ${iHaveExtra ? `
                              <button type="button" data-help-wish-card="${escapeHtml(cid)}" data-help-target-uid="${escapeHtml(m.uid)}" data-help-target-name="${escapeHtml(m.name || m.uid)}" class="ml-1 px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black cursor-pointer transition">
                                🎁 送他 / 交換
                              </button>
                            ` : ""}
                            ${m.uid === uid ? `<button type="button" data-remove-wish="${escapeHtml(cid)}" class="text-stone-400 hover:text-rose-600 cursor-pointer ml-0.5" title="取消許願">×</button>` : ""}
                          </div>
                        `;
                      }).join("")}
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          </div>

          <!-- 第二區：我有重複卡 → 快速送給隊友或上架交換 -->
          <div class="academy-card p-5 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="font-serif font-black text-base text-indigoInk flex items-center gap-2">
                <i class="fa-solid fa-hand-holding-heart text-cinnabar"></i> 我的重複卡（可送人或上架交換）
              </h3>
              <span class="text-xs font-bold text-mutedText">目前有 <strong>${duplicateCards.length}</strong> 種重複卡（≥ 2 張）</span>
            </div>
            ${duplicateCards.length === 0 ? `
              <div class="rounded-xl bg-[#FAF6EE] border border-[#E5D9C4] p-4 text-xs font-bold text-mutedText">
                你目前還沒有「持有 ≥ 2 張」的重複卡牌；去「卡牌圖鑑」抽到重複卡後，就能在這裡或圖鑑中直接送給隊友或交換囉！
              </div>
            ` : `
              <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                ${duplicateCards.map((c) => `
                  <button type="button" data-open-my-dupe="${escapeHtml(c.id)}" class="rounded-2xl bg-[#FAF6EE] hover:bg-amber-50 border border-[#E5D9C4] hover:border-amber-400 p-2.5 text-left transition cursor-pointer flex items-center gap-2.5">
                    ${c.imageUrl ? `<img src="${escapeHtml(c.imageUrl)}" alt="${escapeHtml(c.name)}" onerror="this.style.display='none'" class="w-10 h-13 rounded-lg object-cover border border-stone-200 shrink-0" />` : ""}
                    <div class="min-w-0 flex-1">
                      <div class="text-[10px] font-bold text-mutedText truncate">${escapeHtml(c.category)}</div>
                      <div class="text-xs font-black text-indigoInk truncate">${escapeHtml(c.name)}</div>
                      <div class="text-[11px] font-black text-emerald-700 mt-0.5">×${Number(myCards[c.id] || 0)}・點此送／換</div>
                    </div>
                  </button>
                `).join("")}
              </div>
            `}
          </div>

          <!-- 第三區：目前交換掛單牆 -->
          <div class="academy-card p-5 space-y-4">
            <h3 class="font-serif font-black text-base text-indigoInk flex items-center gap-2">
              <i class="fa-solid fa-repeat text-jade"></i> 目前交換掛單（${openTrades.length} 筆）
            </h3>
            ${openTrades.length === 0 ? `
              <div class="rounded-xl bg-[#FAF6EE] border border-[#E5D9C4] py-6 text-center text-xs font-bold text-mutedText">
                目前沒有進行中的換卡掛單；點擊上方任一張重複卡就能選擇「🎁 直接送人」或「🤝 上架交換」！
              </div>
            ` : `
              <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                ${openTrades.map((tr) => {
                  const isMine = tr.fromUid === uid;
                  const isAny = tr.wantCardId === ANY_SAME_RARITY_ID;
                  const matchingMyDupes = duplicateCards.filter((c) => c.id !== tr.offerCardId);
                  const canDirectAccept = !isMine && !isAny && Number(myCards[tr.wantCardId] || 0) >= 2;
                  const canAnyAccept = !isMine && isAny && matchingMyDupes.length > 0;
                  const offerCat = tr.offerCategory || cardsMeta[tr.offerCardId]?.category || "精選";
                  const offerName = cardsMeta[tr.offerCardId]?.name || tr.offerCardName || tr.offerCardId;
                  const wantName = isAny ? "任一張重複卡（不指定）" : (cardsMeta[tr.wantCardId]?.name || tr.wantCardName || tr.wantCardId);
                  return `
                    <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-4 space-y-3">
                      <div class="flex items-center justify-between gap-2 text-xs">
                        <span class="font-black text-indigoInk">${escapeHtml(tr.fromName || tr.fromUid)} 提供交換</span>
                        <span class="px-2 py-0.5 rounded bg-white border border-stone-200 font-black text-[10px] text-mutedText">${escapeHtml(offerCat)}系列</span>
                      </div>

                      <div class="grid grid-cols-11 items-center gap-1 sm:gap-2 text-center">
                        <div class="col-span-5 rounded-xl bg-white border border-stone-200 p-2">
                          ${tr.offerImageUrl ? `<img src="${escapeHtml(tr.offerImageUrl)}" alt="${escapeHtml(offerName)}" onerror="this.style.display='none'" class="w-14 h-20 object-cover rounded-lg mx-auto mb-1.5" />` : ""}
                          <div class="text-[11px] font-black text-indigoInk truncate">${escapeHtml(offerName)}</div>
                          <div class="text-[10px] text-mutedText">對方提供</div>
                        </div>
                        <div class="col-span-1 text-cinnabar font-black">⇄</div>
                        <div class="col-span-5 rounded-xl bg-white border border-stone-200 p-2">
                          ${tr.wantImageUrl ? `<img src="${escapeHtml(tr.wantImageUrl)}" alt="${escapeHtml(wantName)}" onerror="this.style.display='none'" class="w-14 h-20 object-cover rounded-lg mx-auto mb-1.5" />` : `<div class="w-14 h-20 rounded-lg bg-stone-100 mx-auto mb-1.5 flex items-center justify-center text-stone-400"><i class="fa-solid fa-shuffle text-lg"></i></div>`}
                          <div class="text-[11px] font-black text-indigoInk truncate">${escapeHtml(wantName)}</div>
                          <div class="text-[10px] text-mutedText">想換卡牌</div>
                        </div>
                      </div>

                      ${isMine ? `
                        <button type="button" data-cancel-trade="${escapeHtml(tr.id)}" class="w-full py-2 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-xs font-black cursor-pointer">
                          撤回掛單並退回卡牌
                        </button>
                      ` : isAny ? `
                        <div class="flex gap-2">
                          <select data-any-pick="${escapeHtml(tr.id)}" class="flex-1 px-2.5 py-1.5 rounded-xl border border-stone-300 text-xs font-bold bg-white">
                            ${matchingMyDupes.length > 0
                              ? matchingMyDupes.map((c) => `<option value="${escapeHtml(c.id)}">[${escapeHtml(c.category)}] ${escapeHtml(c.name)} (×${myCards[c.id]})</option>`).join("")
                              : `<option value="">你目前沒有 ≥ 2 張的重複卡</option>`}
                          </select>
                          <button type="button" data-accept-trade="${escapeHtml(tr.id)}" ${!canAnyAccept || todayTradeUsed >= MAX_DAILY_TRADES ? "disabled" : ""} class="px-3.5 py-1.5 rounded-xl text-xs font-black shrink-0 cursor-pointer ${
                            canAnyAccept && todayTradeUsed < MAX_DAILY_TRADES ? "bg-emerald-600 hover:bg-emerald-700 text-white" : "bg-stone-200 text-stone-400 cursor-not-allowed"
                          }">
                            🤝 交換
                          </button>
                        </div>
                      ` : `
                        <button type="button" data-accept-trade="${escapeHtml(tr.id)}" ${!canDirectAccept || todayTradeUsed >= MAX_DAILY_TRADES ? "disabled" : ""} class="w-full py-2 rounded-xl text-xs font-black cursor-pointer ${
                          canDirectAccept && todayTradeUsed < MAX_DAILY_TRADES
                            ? "bg-emerald-600 hover:bg-emerald-700 text-white btn-storybook"
                            : "bg-stone-200 text-stone-400 cursor-not-allowed"
                        }">
                          ${todayTradeUsed >= MAX_DAILY_TRADES
                            ? "今日交換次數已達上限"
                            : canDirectAccept
                              ? `🤝 用我的「${escapeHtml(wantName)}」立即交換`
                              : `需持有 ≥ 2 張「${escapeHtml(wantName)}」才可換`}
                        </button>
                      `}
                    </div>
                  `;
                }).join("")}
              </div>
            `}
          </div>

          ${historyItems.length > 0 ? `
            <div class="academy-card p-5 space-y-2.5">
              <h3 class="font-serif font-black text-sm text-indigoInk">📜 近期送卡與換卡紀錄</h3>
              <div class="space-y-1.5 text-xs text-mutedText">
                ${historyItems.map((h) => `
                  <div class="flex items-center justify-between gap-2 border-b border-stone-100 pb-1.5">
                    <span>${h.html}</span>
                    <span class="shrink-0">${formatRelativeTime(h.ts)}</span>
                  </div>
                `).join("")}
              </div>
            </div>
          ` : ""}
        </div>
      `;
    };

    /**
     * 超直覺二選一彈窗：點隊友許願卡「🎁 送他 / 交換」或點自己重複卡時就地跳出，不用捲動頁面！
     */
    const openCardActionModal = ({ card, targetMember = null } = {}) => {
      if (!card || !activeGroupData) return;
      if (card.isSecret) {
        window.showToast?.("終極隱藏卡不可贈送或交換！", "warn");
        return;
      }
      const uid = getUid();
      const myCards = getProfile().cards || {};
      const cnt = Number(myCards[card.id] || 0);
      if (cnt < 2) {
        window.showToast?.(`「${card.name}」目前只有 ${cnt} 張，至少須持有 2 張以上才能送人或交換喔！`, "warn");
        return;
      }

      document.getElementById("cht-grp-card-action-modal")?.remove();
      const teammates = Object.values(activeGroupData.members || {}).filter((m) => m.uid !== uid);
      const allCardsSorted = Object.values(cardsMeta)
        .filter((c) => c.id !== card.id && !c.isSecret)
        .sort((a, b) => Number(myCards[a.id] || 0) - Number(myCards[b.id] || 0));

      const modal = document.createElement("div");
      modal.id = "cht-grp-card-action-modal";
      modal.className = "fixed inset-0 z-[140] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-fade-in";
      modal.innerHTML = `
        <div class="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[#FFFDF9] rounded-3xl border-2 border-amber-300 shadow-2xl p-5 sm:p-6 space-y-4 my-auto">
          <div class="flex items-start justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              ${card.imageUrl ? `<img src="${escapeHtml(card.imageUrl)}" alt="${escapeHtml(card.name)}" onerror="this.style.display='none'" class="w-12 h-16 rounded-xl object-cover border border-amber-300 shrink-0" />` : ""}
              <div class="min-w-0">
                <span class="px-2 py-0.5 rounded bg-amber-100 text-amber-950 text-[10px] font-black">${escapeHtml(card.category || "精選")}系列・目前 ×${cnt}</span>
                <h3 class="font-serif font-black text-lg text-indigoInk truncate mt-0.5">${escapeHtml(card.name)}</h3>
                <p class="text-[11px] text-mutedText">送出或交換 1 張後，圖鑑仍會為你保留 ${cnt - 1} 張！</p>
              </div>
            </div>
            <button type="button" id="gcm-close" class="w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 text-mutedText flex items-center justify-center cursor-pointer shrink-0">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <!-- 方式一：🎁 直接送出 1 張（最直覺！） -->
          <div class="rounded-2xl bg-emerald-50/70 border-2 border-emerald-300 p-4 space-y-2.5">
            <div class="font-serif font-black text-sm text-emerald-900 flex items-center gap-1.5">
              <span>🎁 方式一：直接免費送給隊友 1 張（最簡單！）</span>
            </div>
            ${teammates.length === 0 ? `
              <p class="text-xs text-mutedText font-bold">目前小組內還沒有其他隊友可以贈送。</p>
            ` : `
              ${targetMember ? `
                <p class="text-xs text-emerald-900 font-bold">
                  「<strong>${escapeHtml(targetMember.name)}</strong>」正在許願這張卡！點下方按鈕立即送給他：
                </p>
                <button type="button" id="gcm-gift-submit" data-gift-uid="${escapeHtml(targetMember.uid)}" data-gift-name="${escapeHtml(targetMember.name)}" class="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black btn-storybook cursor-pointer">
                  🎁 直接送給 ${escapeHtml(targetMember.name)} 1 張
                </button>
              ` : `
                <div class="flex gap-2">
                  <select id="gcm-gift-target-sel" class="flex-1 px-3 py-2 rounded-xl border border-emerald-300 text-xs font-bold bg-white">
                    ${teammates.map((m) => {
                      const wished = Array.isArray(m.wishlist) && m.wishlist.includes(card.id);
                      return `<option value="${escapeHtml(m.uid)}" data-name="${escapeHtml(m.name || m.uid)}">${escapeHtml(m.name || m.uid)}${wished ? "（🌟 他正在許願這張！）" : ""}</option>`;
                    }).join("")}
                  </select>
                  <button type="button" id="gcm-gift-submit" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black btn-storybook cursor-pointer shrink-0">
                    🎁 送出 1 張
                  </button>
                </div>
              `}
            `}
          </div>

          <!-- 方式二：🤝 上架交換一張卡 -->
          <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-4 space-y-2.5">
            <div class="font-serif font-black text-sm text-indigoInk">🤝 方式二：上架到交易板跟大家交換</div>
            <label class="block text-xs font-bold text-mutedText space-y-1">
              <span>我想換取的卡牌：</span>
              <select id="gcm-trade-want-sel" class="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs font-bold bg-white text-indigoInk">
                <option value="${ANY_SAME_RARITY_ID}">✨ 任一張重複卡（不指定，最快成交！）</option>
                ${allCardsSorted.map((c) => {
                  const own = Number(myCards[c.id] || 0);
                  return `<option value="${escapeHtml(c.id)}">[${escapeHtml(c.category)}] ${escapeHtml(c.name)}${own === 0 ? "（我缺這張!）" : `（已有×${own}）`}</option>`;
                }).join("")}
              </select>
            </label>
            <button type="button" id="gcm-trade-submit" class="w-full py-2 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white text-xs sm:text-sm font-black btn-storybook cursor-pointer">
              🤝 上架到交換掛單牆
            </button>
          </div>
        </div>
      `;

      modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.remove();
      });
      modal.querySelector("#gcm-close").onclick = () => modal.remove();

      modal.querySelector("#gcm-gift-submit")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        let tUid = btn.getAttribute("data-gift-uid") || "";
        let tName = btn.getAttribute("data-gift-name") || "";
        if (!tUid) {
          const sel = modal.querySelector("#gcm-gift-target-sel");
          tUid = sel?.value || "";
          tName = sel?.selectedOptions?.[0]?.getAttribute("data-name") || tUid;
        }
        try {
          await sendDirectCardGift(activeGroupId, {
            card,
            targetUid: tUid,
            targetName: tName,
            allGifts: activeGroupData?.gifts || {},
            cardsMeta
          }, db);
          modal.remove();
          window.SoundFX?.playVictory?.();
          window.showToast?.(`🎁 已直接送出 1 張「${card.name}」給「${tName}」！對方登入就會自動收到！`, "success");
          renderPage();
        } catch (err) {
          window.showToast?.(err?.message || "送卡失敗", "warn");
        }
      });

      modal.querySelector("#gcm-trade-submit")?.addEventListener("click", async () => {
        const wantId = modal.querySelector("#gcm-trade-want-sel")?.value || ANY_SAME_RARITY_ID;
        try {
          await createTradeOffer(activeGroupId, {
            offerCard: card,
            wantCard: wantId === ANY_SAME_RARITY_ID ? null : cardsMeta[wantId],
            cardsMeta
          }, db);
          modal.remove();
          window.SoundFX?.playCorrect?.();
          window.showToast?.(`🤝 已將「${card.name}」上架至交換掛單牆！`, "success");
          renderPage();
        } catch (err) {
          window.showToast?.(err?.message || "上架交換失敗", "warn");
        }
      });

      document.body.appendChild(modal);
    };

    const renderCoopGamesTab = () => {
      return `
        <div class="space-y-4">
          <div class="academy-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="font-serif font-black text-base text-indigoInk flex items-center gap-2">
                <i class="fa-solid fa-gamepad text-cinnabar"></i> 合作成語遊戲室
              </h3>
              <p class="text-xs text-mutedText mt-0.5">全組即時連線一起玩！先完成成語且正確的人搶先得分（+3 點），通關全組還有額外獎勵。</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              ${COOP_GAME_TABS.map((gt) => {
                const isAct = activeCoopGame === gt.key;
                return `
                  <button type="button" data-coop-game="${gt.key}" class="grp-coop-game-btn px-3.5 py-2 rounded-xl text-xs font-black border transition cursor-pointer ${
                    isAct
                      ? "bg-indigoInk text-white border-indigoInk shadow-sm"
                      : "bg-white hover:bg-[#FAF6EE] text-indigoInk border-[#DFD2BC]"
                  }">
                    <div>${gt.label}</div>
                    <div class="text-[10px] font-bold ${isAct ? "text-amber-200" : "text-mutedText"}">${gt.sub}</div>
                  </button>
                `;
              }).join("")}
            </div>
          </div>
          <div id="grp-coop-game-slot"></div>
        </div>
      `;
    };

    const renderPage = () => {
      const canUseWorkspace = !isTrialMode() || isUsingLocalSandbox();
      const showOnboarding = canUseWorkspace && (!activeGroupData || showJoinCreatePanel);
      const nextCoopKey = `${activeGroupId}::${activeCoopGame}::${canManageGroup() ? "M" : "S"}::${getUid()}`;
      if (!activeSession && canUseWorkspace && activeGroupData && activeTab === "coop_games" && mountedCoopKey === nextCoopKey && container.querySelector("#grp-coop-game-slot")) {
        return;
      }
      unmountCoopGame();

      let tabBody = "";
      if (canUseWorkspace && activeGroupData) {
        if (activeTab === "overview") tabBody = renderOverviewTab();
        else if (activeTab === "ranking") tabBody = renderRankingTab();
        else if (activeTab === "quizzes") tabBody = renderQuizzesTab();
        else if (activeTab === "coop_games") tabBody = renderCoopGamesTab();
        else if (activeTab === "wrong") tabBody = renderWrongTab();
        else if (activeTab === "trade") tabBody = renderTradeTab();
      }

      container.innerHTML = `
        <div class="space-y-5 animate-fade-in">
          ${renderHeroHtml()}
          ${renderTrialOrSandboxNotice()}
          ${showOnboarding ? renderJoinCreatePanel() : ""}
          ${activeSession ? renderActiveQuizStage() : ""}

          ${canUseWorkspace && activeGroupData ? `
            <!-- 小組五大功能子頁籤 -->
            <div class="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              ${SUB_TABS.map((t) => {
                const isAct = t.key === activeTab;
                return `
                  <button type="button" data-grp-tab="${t.key}" class="px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-black border whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 shrink-0 ${
                    isAct
                      ? "bg-indigoInk text-white border-indigoInk shadow-sm"
                      : "bg-white hover:bg-[#FAF6EE] text-indigoInk border-[#DFD2BC]"
                  }">
                    <i class="fa-solid ${t.icon}"></i>
                    <span>${t.label}</span>
                  </button>
                `;
              }).join("")}
            </div>

            ${tabBody}
          ` : ""}
        </div>
      `;

      bindEvents();
    };

    const syncWantCardDropdown = () => {
      const offerSel = container.querySelector("#grp-trade-offer-sel");
      const wantSel = container.querySelector("#grp-trade-want-sel");
      if (!offerSel || !wantSel) return;
      const offerId = offerSel.value;
      const offerCard = cardsMeta[offerId];
      const rar = String(offerCard?.rarity || "N").toUpperCase();
      const myCards = getProfile().cards || {};
      const sameRarity = Object.values(cardsMeta)
        .filter((c) => c.rarity === rar && c.id !== offerId)
        .sort((a, b) => Number(myCards[a.id] || 0) - Number(myCards[b.id] || 0));

      wantSel.innerHTML = [
        `<option value="${ANY_SAME_RARITY_ID}">✨ 任一 ${escapeHtml(rar)} 稀有度卡（不指定）</option>`,
        ...sameRarity.map((c) => {
          const own = Number(myCards[c.id] || 0);
          return `<option value="${escapeHtml(c.id)}" ${prefillWantCardId === c.id ? "selected" : ""}>[${escapeHtml(c.rarity)}] ${escapeHtml(c.name)}${own === 0 ? "（我缺這張!）" : `（已有×${own}）`}</option>`;
        })
      ].join("");
    };

    const bindEvents = () => {
      // 試用門檻與單機模擬按鈕
      container.querySelector("#grp-open-login-btn")?.addEventListener("click", () => {
        openUpgradeGate?.("group_feature");
      });
      container.querySelector("#grp-enable-sandbox-btn")?.addEventListener("click", async () => {
        setLocalSandboxMode(true, "已開啟單機模擬體驗模式：所有小組功能皆可完整試玩（僅儲存在本機瀏覽器）。");
        await refreshGroupList();
      });
      container.querySelector("#grp-retry-cloud-btn")?.addEventListener("click", async () => {
        setLocalSandboxMode(false, "");
        await refreshGroupList();
      });
      container.querySelectorAll("[data-sandbox-role]").forEach((btn) => {
        btn.onclick = async () => {
          const nextRole = btn.getAttribute("data-sandbox-role") || "admin";
          setSandboxPreviewRole(nextRole);
          showPublishQuizForm = false;
          if (typeof window.refreshGroupNavState === "function") {
            await window.refreshGroupNavState();
          }
          if (nextRole === "locked") {
            window.showToast?.("已切換為「🔒 未購買灰顯狀態」：導覽列共學小組變為灰色鎖定，點擊可看加購介紹！", "info");
            window.location.hash = "home";
            return;
          }
          if (activeGroupId) {
            await syncMyMemberProfileInGroup(activeGroupId, db).catch(() => {});
          }
          const roleToast = nextRole === "student"
            ? "🎒 已購學生（限加 1 群、無建組與管理按鈕）"
            : nextRole === "teacher"
              ? "👩‍🏫 老師（不可開新群、不可重設邀請碼、可管理小組與出題）"
              : "👑 管理人（可建立新群＋重設邀請碼＋完整管理權限）";
          window.showToast?.(`已切換預覽視角：${roleToast}`, "info");
          renderPage();
        };
      });
      const triggerSeedTeammates = () => {
        if (!activeGroupId) return;
        const ok = seedDemoSandboxTeammates(activeGroupId, cardsMeta);
        if (ok) {
          window.showToast?.("🤖 已加入 2 位模擬隊友（林小美、陳小華）與示範掛單，現在可以試玩排行榜、送加油與換卡囉！", "success");
        }
      };
      container.querySelector("#grp-seed-teammates-btn")?.addEventListener("click", triggerSeedTeammates);
      container.querySelector("#grp-seed-teammates-rank-btn")?.addEventListener("click", triggerSeedTeammates);
      container.querySelector("#grp-goto-cards-btn")?.addEventListener("click", () => {
        window.location.hash = "cards";
      });

      // 點擊 Hero「X 位夥伴」直接跳至小組成員清單
      container.querySelector("#grp-jump-members-btn")?.addEventListener("click", () => {
        if (activeTab !== "overview") {
          activeTab = "overview";
          renderPage();
        }
        container.querySelector("#grp-members-card")?.scrollIntoView({ behavior: "smooth", block: "center" });
      });

      // 複製邀請碼
      container.querySelector("#grp-copy-invite-top")?.addEventListener("click", async () => {
        const code = activeGroupData?.meta?.inviteCode || "";
        if (!code) return;
        try {
          await navigator.clipboard.writeText(code);
          window.showToast?.(`已複製小組邀請碼：${code}`, "success");
        } catch {
          window.showToast?.(`小組邀請碼：${code}`, "info");
        }
      });

      // 切換小組與開關新建/加入面板
      container.querySelectorAll("[data-switch-group]").forEach((btn) => {
        btn.onclick = () => {
          showJoinCreatePanel = false;
          attachActiveGroup(btn.getAttribute("data-switch-group"));
        };
      });
      container.querySelector("#grp-toggle-join-create")?.addEventListener("click", () => {
        showJoinCreatePanel = !showJoinCreatePanel;
        renderPage();
      });

      // 加入小組
      container.querySelector("#grp-join-submit-btn")?.addEventListener("click", async () => {
        const inp = container.querySelector("#grp-join-code-input");
        try {
          const res = await joinGroupByInviteCode(inp?.value || "", db);
          showJoinCreatePanel = false;
          window.showToast?.(`成功加入小組「${res.group?.meta?.name || ""}」！`, "success");
          await refreshGroupList(res.groupId);
        } catch (err) {
          window.showToast?.(err?.message || "加入失敗", "error");
        }
      });

      // 建立小組
      container.querySelector("#grp-create-submit-btn")?.addEventListener("click", async () => {
        try {
          const res = await createGroup({
            name: container.querySelector("#grp-create-name")?.value,
            desc: container.querySelector("#grp-create-desc")?.value,
            customInviteCode: container.querySelector("#grp-create-invite")?.value,
            weeklyGoalTarget: container.querySelector("#grp-create-goal")?.value,
            weeklyGoalRewardPts: container.querySelector("#grp-create-reward")?.value
          }, db);
          showJoinCreatePanel = false;
          window.showToast?.(`小組建立成功！邀請碼：${res.inviteCode}`, "success");
          await refreshGroupList(res.groupId);
        } catch (err) {
          window.showToast?.(err?.message || "建立小組失敗", "error");
        }
      });

      // 子頁籤切換
      container.querySelectorAll("[data-grp-tab]").forEach((btn) => {
        btn.onclick = () => {
          window.SoundFX?.playTap?.();
          activeTab = btn.getAttribute("data-grp-tab") || "overview";
          renderPage();
        };
      });

      // 內建挑戰測驗器事件（先選取、選項旁出現「確定」按鈕再送出）
      container.querySelectorAll("[data-grp-opt]").forEach((optEl) => {
        optEl.onclick = (e) => {
          if (e.target.closest("#grp-confirm-opt-btn")) return;
          if (!activeSession || activeSession.finished) return;
          const q = activeSession.questions[activeSession.currentIndex];
          if (q.selectedId !== null) return;
          const picked = optEl.getAttribute("data-grp-opt");
          if (q.pendingId === picked) return;
          q.pendingId = picked;
          window.SoundFX?.playTap?.();
          renderPage();
        };
      });
      container.querySelector("#grp-confirm-opt-btn")?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!activeSession || activeSession.finished) return;
        const q = activeSession.questions[activeSession.currentIndex];
        if (q.selectedId !== null || !q.pendingId) return;
        q.selectedId = q.pendingId;
        q.isCorrect = q.selectedId === q.item._idKey;
        if (q.isCorrect) {
          window.SoundFX?.playCorrect?.();
          renderPage();
          clearAutoNextTimer();
          this._autoNextTimer = setTimeout(async () => {
            this._autoNextTimer = null;
            if (!activeSession || activeSession.finished) return;
            if (activeSession.currentIndex + 1 >= activeSession.questions.length) {
              await finishGroupQuizSession();
            } else {
              activeSession.currentIndex += 1;
              renderPage();
            }
          }, 750);
        } else {
          window.SoundFX?.playWrong?.();
          renderPage();
        }
      });
      container.querySelector("#grp-quiz-speak-btn")?.addEventListener("click", () => {
        const q = activeSession?.questions?.[activeSession.currentIndex];
        if (q?.item?.Cidioms) speakZhTW(q.item.Cidioms);
      });
      container.querySelector("#grp-quiz-next-btn")?.addEventListener("click", async () => {
        clearAutoNextTimer();
        if (!activeSession) return;
        if (activeSession.currentIndex + 1 >= activeSession.questions.length) {
          await finishGroupQuizSession();
        } else {
          activeSession.currentIndex += 1;
          renderPage();
        }
      });
      container.querySelector("#grp-quiz-abort-btn")?.addEventListener("click", () => {
        clearAutoNextTimer();
        activeSession = null;
        renderPage();
      });
      container.querySelector("#grp-quiz-close-btn")?.addEventListener("click", () => {
        clearAutoNextTimer();
        activeSession = null;
        renderPage();
      });

      // 公告管理
      container.querySelector("#grp-ann-submit")?.addEventListener("click", async () => {
        const inp = container.querySelector("#grp-ann-input");
        try {
          await saveLeaderAnnouncement(activeGroupId, inp?.value || "", db);
          window.showToast?.("已發布置頂公告！", "success");
        } catch (err) {
          window.showToast?.(err?.message || "發布公告失敗", "error");
        }
      });
      container.querySelectorAll("[data-del-ann]").forEach((btn) => {
        btn.onclick = async () => {
          await deleteLeaderAnnouncement(activeGroupId, btn.getAttribute("data-del-ann"), db);
        };
      });

      // 動態表情符號反應（LINE 風格：點笑臉展開、點表情即堆疊並收合）
      container.querySelectorAll("[data-toggle-react-picker]").forEach((btn) => {
        btn.onclick = () => {
          window.SoundFX?.playTap?.();
          const eid = btn.getAttribute("data-toggle-react-picker");
          openReactionPickerEventId = openReactionPickerEventId === eid ? null : eid;
          renderPage();
        };
      });
      container.querySelectorAll("[data-feed-react]").forEach((btn) => {
        btn.onclick = async () => {
          window.SoundFX?.playTap?.();
          openReactionPickerEventId = null;
          await toggleFeedReaction(activeGroupId, btn.getAttribute("data-feed-react"), btn.getAttribute("data-react-key"), db);
          renderPage();
        };
      });

      // 共同目標設定與領獎
      container.querySelector("#grp-goal-save-btn")?.addEventListener("click", async () => {
        try {
          await updateWeeklyGoal(activeGroupId, {
            goalTarget: container.querySelector("#grp-goal-target-edit")?.value,
            goalRewardPts: container.querySelector("#grp-goal-reward-edit")?.value
          }, db);
          window.showToast?.("已更新本週全組共同目標！", "success");
        } catch (err) {
          window.showToast?.(err?.message || "更新目標失敗", "error");
        }
      });
      container.querySelector("#grp-claim-goal-btn")?.addEventListener("click", async () => {
        try {
          const { rewardPts } = await claimWeeklyGoalReward(activeGroupId, db);
          window.SoundFX?.playVictory?.();
          window.showToast?.(`🎉 領取成功！獲得全組達標獎勵 +${rewardPts} 點！`, "success");
        } catch (err) {
          window.showToast?.(err?.message || "無法領取獎勵", "warn");
        }
      });

      // 管理與匯出
      container.querySelector("#grp-export-csv-btn")?.addEventListener("click", () => {
        exportGroupCsv({ group: activeGroupData });
        window.showToast?.("已匯出小組學習成果 CSV 檔！", "success");
      });
      container.querySelector("#grp-print-report-btn")?.addEventListener("click", () => {
        printGroupReportA4({ group: activeGroupData, idiomMap });
      });
      container.querySelector("#grp-reset-invite-btn")?.addEventListener("click", async () => {
        if (!window.confirm("確定要重設邀請碼嗎？舊邀請碼將會立即失效。")) return;
        try {
          const code = await resetGroupInviteCode(activeGroupId, db);
          window.showToast?.(`已產生新邀請碼：${code}`, "success");
        } catch (err) {
          window.showToast?.(err?.message || "重設失敗", "error");
        }
      });
      container.querySelector("#grp-leave-btn")?.addEventListener("click", async () => {
        if (!window.confirm(`確定要退出「${activeGroupData?.meta?.name || "此小組"}」嗎？`)) return;
        await leaveGroup(activeGroupId, db);
        window.showToast?.("已退出小組", "info");
        await refreshGroupList();
      });

      // 排行榜切換與加油
      container.querySelectorAll("[data-rank-period]").forEach((btn) => {
        btn.onclick = () => {
          rankPeriod = btn.getAttribute("data-rank-period") || "weekly";
          renderPage();
        };
      });
      container.querySelectorAll("[data-rank-sort]").forEach((btn) => {
        btn.onclick = () => {
          rankSort = btn.getAttribute("data-rank-sort") || "answered";
          renderPage();
        };
      });
      container.querySelectorAll("[data-open-cheer]").forEach((btn) => {
        btn.onclick = () => {
          cheerTarget = {
            uid: btn.getAttribute("data-open-cheer"),
            name: btn.getAttribute("data-cheer-name")
          };
          renderPage();
        };
      });
      container.querySelector("#grp-cheer-cancel")?.addEventListener("click", () => {
        cheerTarget = null;
        renderPage();
      });
      container.querySelectorAll("[data-cheer-preset]").forEach((btn) => {
        btn.onclick = async () => {
          if (!cheerTarget) return;
          try {
            const res = await sendPeerCheer(activeGroupId, cheerTarget.uid, cheerTarget.name, btn.getAttribute("data-cheer-preset"), db);
            window.SoundFX?.playCorrect?.();
            window.showToast?.(`📣 已送加油給「${cheerTarget.name}」！你獲得 +${res.senderPts} 點，對方將獲得 +${res.receiverPts} 點！`, "success");
            cheerTarget = null;
            renderPage();
          } catch (err) {
            window.showToast?.(err?.message || "送出加油失敗", "warn");
          }
        };
      });
      container.querySelectorAll("[data-kick-member]").forEach((btn) => {
        btn.onclick = async () => {
          const tuid = btn.getAttribute("data-kick-member");
          const tname = btn.getAttribute("data-kick-name");
          if (!window.confirm(`確定要將「${tname}」移出小組嗎？`)) return;
          try {
            await removeGroupMember(activeGroupId, tuid, db);
            window.showToast?.(`已移出成員「${tname}」`, "info");
          } catch (err) {
            window.showToast?.(err?.message || "移出失敗", "error");
          }
        };
      });

      // 每日同卷與小組試題庫（不計時、每日嚴格限考 1 次、依老師設定之難度／題庫／題型／題數）
      container.querySelector("#grp-daily-cfg-save")?.addEventListener("click", async () => {
        try {
          await saveDailyChallengeConfig(activeGroupId, {
            source: container.querySelector("#grp-daily-cfg-source")?.value || "system",
            level: container.querySelector("#grp-daily-cfg-level")?.value || "ALL",
            mode: container.querySelector("#grp-daily-cfg-mode")?.value || "mixed",
            count: Number(container.querySelector("#grp-daily-cfg-count")?.value || 10)
          }, db);
          window.showToast?.("已更新全組每日同卷設定！", "success");
        } catch (err) {
          window.showToast?.(err?.message || "儲存設定失敗", "warn");
        }
      });

      container.querySelector("#grp-start-daily-btn")?.addEventListener("click", async () => {
        const today = getTaipeiTodayKey();
        const alreadyDone = Boolean(activeGroupData?.dailyChallenge?.[today]?.results?.[getUid()]);
        if (alreadyDone) {
          window.showToast?.("今天的每日同卷挑戰你已經完成囉！每人每日限考一次，明天再來衝榜！", "info");
          return;
        }
        const dailyCfg = activeGroupData?.meta?.dailyConfig || { level: "ALL", source: "system", mode: "mixed", count: 10 };
        let sourceIds = null;
        if (String(dailyCfg.source || "").startsWith("quiz:")) {
          sourceIds = activeGroupData?.quizzes?.[String(dailyCfg.source).slice(5)]?.idiomIds || null;
        } else if (String(dailyCfg.source || "").startsWith("pack:")) {
          sourceIds = activeGroupData?.sharedPacks?.[String(dailyCfg.source).slice(5)]?.idiomIds || null;
        }
        const picked = pickDailyChallengeIdioms(fullBank, activeGroupId, today, {
          count: Number(dailyCfg.count || 10),
          level: dailyCfg.level || "ALL",
          sourceKey: dailyCfg.source || "system",
          sourceIds
        });
        await startGroupQuizSession({
          kind: "daily",
          title: `今日每日同卷（${today}）`,
          mode: dailyCfg.mode || "mixed",
          idiomIds: picked.map((x) => x._idKey),
          dateKey: today
        });
      });

      const snapshotDraftQuizFields = () => {
        const t = container.querySelector("#grp-qz-title");
        const l = container.querySelector("#grp-qz-level");
        const m = container.querySelector("#grp-qz-mode");
        const d = container.querySelector("#grp-qz-due");
        const rc = container.querySelector("#grp-qz-rand-count");
        if (t) draftQuizTitle = t.value;
        if (l) draftQuizLevel = l.value;
        if (m) draftQuizMode = m.value;
        if (d) draftQuizDue = d.value;
        if (rc) draftQuizRandCount = Number(rc.value || 10);
      };
      container.querySelector("#grp-qz-title")?.addEventListener("input", snapshotDraftQuizFields);
      container.querySelector("#grp-qz-level")?.addEventListener("change", snapshotDraftQuizFields);
      container.querySelector("#grp-qz-mode")?.addEventListener("change", snapshotDraftQuizFields);
      container.querySelector("#grp-qz-due")?.addEventListener("change", snapshotDraftQuizFields);
      container.querySelector("#grp-qz-rand-count")?.addEventListener("change", snapshotDraftQuizFields);

      container.querySelector("#grp-toggle-publish-quiz")?.addEventListener("click", () => {
        showPublishQuizForm = !showPublishQuizForm;
        renderPage();
      });
      container.querySelector("#grp-qz-parse-btn")?.addEventListener("click", () => {
        snapshotDraftQuizFields();
        const raw = container.querySelector("#grp-qz-paste")?.value || "";
        const { matchedItems, unmatchedEntries } = parseBulkIdiomText(fullBank, raw);
        const set = new Set(draftQuizSelectedIds);
        matchedItems.forEach((it) => {
          if (set.size < 30 && it._idKey) set.add(it._idKey);
        });
        draftQuizSelectedIds = [...set];
        const msg = unmatchedEntries.length > 0
          ? `已批次比對加入 ${matchedItems.length} 則成語（另有 ${unmatchedEntries.length} 筆未收錄）`
          : `已成功批次比對加入 ${matchedItems.length} 則成語！`;
        window.showToast?.(msg, matchedItems.length > 0 ? "success" : "warn");
        renderPage();
      });
      container.querySelector("#grp-qz-random10-btn")?.addEventListener("click", () => {
        snapshotDraftQuizFields();
        const levelPool = filterBankByGroupLevel(fullBank, draftQuizLevel);
        const cnt = Math.max(4, Math.min(30, Number(draftQuizRandCount || 10)));
        const pool = [...levelPool].sort(() => Math.random() - 0.5).slice(0, cnt);
        draftQuizSelectedIds = pool.map((x) => x._idKey).filter(Boolean);
        window.showToast?.(`已從「${getGroupLevelOptionLabel(draftQuizLevel)}」隨機抽出 ${draftQuizSelectedIds.length} 題！`, "info");
        renderPage();
      });
      container.querySelector("#grp-qz-from-batch-btn")?.addEventListener("click", () => {
        snapshotDraftQuizFields();
        const bid = container.querySelector("#grp-qz-from-batch-sel")?.value;
        const batch = myPersonalBatches.find((b) => b.id === bid);
        if (!batch || !Array.isArray(batch.ids) || batch.ids.length === 0) return;
        const set = new Set(draftQuizSelectedIds);
        batch.ids.forEach((id) => {
          if (set.size < 30 && idiomMap.has(id)) set.add(id);
        });
        draftQuizSelectedIds = [...set];
        if (!draftQuizTitle) draftQuizTitle = batch.name;
        window.showToast?.(`已從自訂題庫「${batch.name}」帶入成語（目前共 ${draftQuizSelectedIds.length} 則）！`, "success");
        renderPage();
      });
      container.querySelector("#grp-qz-clear-draft")?.addEventListener("click", () => {
        snapshotDraftQuizFields();
        draftQuizSelectedIds = [];
        renderPage();
      });
      container.querySelectorAll("[data-remove-draft-idiom]").forEach((btn) => {
        btn.onclick = () => {
          snapshotDraftQuizFields();
          const k = btn.getAttribute("data-remove-draft-idiom");
          draftQuizSelectedIds = draftQuizSelectedIds.filter((x) => x !== k);
          renderPage();
        };
      });
      container.querySelector("#grp-qz-publish-submit")?.addEventListener("click", async () => {
        snapshotDraftQuizFields();
        try {
          await publishGroupQuiz(activeGroupId, {
            title: draftQuizTitle,
            levelKey: draftQuizLevel,
            mode: draftQuizMode,
            dueDate: draftQuizDue,
            idiomIds: draftQuizSelectedIds
          }, db);
          draftQuizTitle = "";
          draftQuizMode = "meaning";
          draftQuizLevel = "ALL";
          draftQuizDue = "";
          draftQuizSelectedIds = [];
          showPublishQuizForm = false;
          window.showToast?.("小組小考任務已發布給全組挑戰！", "success");
          renderPage();
        } catch (err) {
          window.showToast?.(err?.message || "發布失敗", "warn");
        }
      });
      container.querySelectorAll("[data-import-quiz-lib]").forEach((btn) => {
        btn.onclick = async () => {
          const qid = btn.getAttribute("data-import-quiz-lib");
          const qz = activeGroupData?.quizzes?.[qid];
          if (!qz) return;
          await importIdiomsToMyCustomLibrary(qz.title, qz.idiomIds || []);
        };
      });

      // 📦 老師發送共享題庫給全組
      const snapshotDraftPackFields = () => {
        const t = container.querySelector("#grp-pack-title");
        const l = container.querySelector("#grp-pack-level");
        const n = container.querySelector("#grp-pack-note");
        if (t) draftPackTitle = t.value;
        if (l) draftPackLevel = l.value;
        if (n) draftPackNote = n.value;
      };
      container.querySelector("#grp-pack-title")?.addEventListener("input", snapshotDraftPackFields);
      container.querySelector("#grp-pack-level")?.addEventListener("change", snapshotDraftPackFields);
      container.querySelector("#grp-pack-note")?.addEventListener("input", snapshotDraftPackFields);

      container.querySelector("#grp-toggle-share-pack")?.addEventListener("click", () => {
        showSharePackForm = !showSharePackForm;
        renderPage();
      });
      container.querySelector("#grp-pack-direct-send-btn")?.addEventListener("click", async () => {
        const bid = container.querySelector("#grp-pack-direct-batch-sel")?.value;
        const batch = myPersonalBatches.find((b) => b.id === bid);
        if (!batch || !Array.isArray(batch.ids) || batch.ids.length === 0) return;
        try {
          await publishGroupLibraryPack(activeGroupId, {
            title: batch.name,
            levelKey: "ALL",
            idiomIds: batch.ids,
            note: "由老師自訂題庫直接發送給全組練習"
          }, db);
          showSharePackForm = false;
          window.showToast?.(`📦 已將「${batch.name}」（${batch.ids.length} 則）發送給全組！`, "success");
          renderPage();
        } catch (err) {
          window.showToast?.(err?.message || "發送失敗", "warn");
        }
      });
      container.querySelector("#grp-pack-rand20-btn")?.addEventListener("click", () => {
        snapshotDraftPackFields();
        const levelPool = filterBankByGroupLevel(fullBank, draftPackLevel);
        const pool = [...levelPool].sort(() => Math.random() - 0.5).slice(0, 20);
        draftPackSelectedIds = pool.map((x) => x._idKey).filter(Boolean);
        window.showToast?.(`已從「${getGroupLevelOptionLabel(draftPackLevel)}」隨機抽出 ${draftPackSelectedIds.length} 則成語！`, "info");
        renderPage();
      });
      container.querySelector("#grp-pack-parse-btn")?.addEventListener("click", () => {
        snapshotDraftPackFields();
        const raw = container.querySelector("#grp-pack-paste")?.value || "";
        const { matchedItems, unmatchedEntries } = parseBulkIdiomText(fullBank, raw);
        const set = new Set(draftPackSelectedIds);
        matchedItems.forEach((it) => {
          if (set.size < 100 && it._idKey) set.add(it._idKey);
        });
        draftPackSelectedIds = [...set];
        const msg = unmatchedEntries.length > 0
          ? `已批次比對加入 ${matchedItems.length} 則（另有 ${unmatchedEntries.length} 筆未收錄）`
          : `已批次比對加入 ${matchedItems.length} 則成語！`;
        window.showToast?.(msg, matchedItems.length > 0 ? "success" : "warn");
        renderPage();
      });
      container.querySelector("#grp-pack-clear-btn")?.addEventListener("click", () => {
        snapshotDraftPackFields();
        draftPackSelectedIds = [];
        renderPage();
      });
      container.querySelectorAll("[data-remove-pack-idiom]").forEach((btn) => {
        btn.onclick = () => {
          snapshotDraftPackFields();
          const k = btn.getAttribute("data-remove-pack-idiom");
          draftPackSelectedIds = draftPackSelectedIds.filter((x) => x !== k);
          renderPage();
        };
      });
      container.querySelector("#grp-pack-submit-btn")?.addEventListener("click", async () => {
        snapshotDraftPackFields();
        try {
          await publishGroupLibraryPack(activeGroupId, {
            title: draftPackTitle,
            levelKey: draftPackLevel,
            idiomIds: draftPackSelectedIds,
            note: draftPackNote
          }, db);
          draftPackTitle = "";
          draftPackNote = "";
          draftPackLevel = "ALL";
          draftPackSelectedIds = [];
          showSharePackForm = false;
          window.showToast?.("📦 共享題庫已發送給全組！組員現在可一鍵匯入個人自訂題庫！", "success");
          renderPage();
        } catch (err) {
          window.showToast?.(err?.message || "發送共享題庫失敗", "warn");
        }
      });
      container.querySelectorAll("[data-import-shared-pack]").forEach((btn) => {
        btn.onclick = async () => {
          const pid = btn.getAttribute("data-import-shared-pack");
          const pk = activeGroupData?.sharedPacks?.[pid];
          if (!pk) return;
          await importIdiomsToMyCustomLibrary(pk.title, pk.idiomIds || []);
        };
      });
      container.querySelectorAll("[data-print-shared-pack]").forEach((btn) => {
        btn.onclick = () => {
          const pid = btn.getAttribute("data-print-shared-pack");
          const pk = activeGroupData?.sharedPacks?.[pid];
          if (!pk) return;
          const items = (pk.idiomIds || [])
            .map((id) => idiomMap.get(id))
            .filter(Boolean)
            .map((rec) => ({
              idiom: rec.Cidioms,
              levelLabel: getLevelMeta(rec.Level).label,
              statusText: ""
            }));
          printIdiomListA4({
            title: `${pk.title}・小組共享成語清單`,
            subtitle: "純成語檢核清單（不含解釋與例句）",
            userId: getProfile().name || getUid(),
            items
          });
        };
      });
      container.querySelectorAll("[data-delete-shared-pack]").forEach((btn) => {
        btn.onclick = async () => {
          if (!window.confirm("確定要刪除此份共享題庫嗎？")) return;
          await deleteGroupLibraryPack(activeGroupId, btn.getAttribute("data-delete-shared-pack"), db);
          window.showToast?.("已刪除共享題庫", "info");
        };
      });
      container.querySelectorAll("[data-start-group-quiz]").forEach((btn) => {
        btn.onclick = async () => {
          const qid = btn.getAttribute("data-start-group-quiz");
          const qz = activeGroupData?.quizzes?.[qid];
          if (!qz) return;
          await startGroupQuizSession({
            kind: "quiz",
            quizId: qz.id,
            title: qz.title,
            mode: qz.mode || "meaning",
            idiomIds: qz.idiomIds || []
          });
        };
      });
      container.querySelectorAll("[data-inspect-group-quiz]").forEach((btn) => {
        btn.onclick = () => {
          const qid = btn.getAttribute("data-inspect-group-quiz");
          selectedQuizIdForInspect = selectedQuizIdForInspect === qid ? null : qid;
          renderPage();
        };
      });
      container.querySelectorAll("[data-delete-group-quiz]").forEach((btn) => {
        btn.onclick = async () => {
          if (!window.confirm("確定要刪除此份小組試題庫嗎？")) return;
          await deleteGroupQuiz(activeGroupId, btn.getAttribute("data-delete-group-quiz"), db);
          window.showToast?.("已刪除小組試題庫", "info");
        };
      });

      // 小組錯題榜
      container.querySelectorAll("[data-speak-idiom]").forEach((btn) => {
        btn.onclick = () => speakZhTW(btn.getAttribute("data-speak-idiom") || "");
      });
      container.querySelector("#grp-wrong-drill-btn")?.addEventListener("click", async () => {
        const wkKey = getTaipeiWeekKey();
        const moKey = getTaipeiMonthKey();
        const wkWrong = activeGroupData?.stats?.weekly?.[wkKey]?.wrongCounts || {};
        const src = Object.keys(wkWrong).length > 0 ? wkWrong : (activeGroupData?.stats?.monthly?.[moKey]?.wrongCounts || {});
        const ids = Object.entries(src)
          .sort((a, b) => Number(b[1] || 0) - Number(a[1] || 0))
          .slice(0, 10)
          .map(([k]) => k);
        await startGroupQuizSession({
          kind: "wrong",
          title: "全組高頻錯題弱點特訓",
          mode: "meaning",
          idiomIds: ids
        });
      });
      container.querySelector("#grp-wrong-print-btn")?.addEventListener("click", () => {
        const wkKey = getTaipeiWeekKey();
        const moKey = getTaipeiMonthKey();
        const wkWrong = activeGroupData?.stats?.weekly?.[wkKey]?.wrongCounts || {};
        const src = Object.keys(wkWrong).length > 0 ? wkWrong : (activeGroupData?.stats?.monthly?.[moKey]?.wrongCounts || {});
        const items = Object.entries(src)
          .map(([idKey, cnt]) => {
            const rec = idiomMap.get(idKey);
            if (!rec) return null;
            return {
              idiom: rec.Cidioms,
              levelLabel: getLevelMeta(rec.Level).label,
              statusText: `全組錯 ${cnt} 次`
            };
          })
          .filter(Boolean)
          .sort((a, b) => Number(b.statusText.replace(/\D/g, "")) - Number(a.statusText.replace(/\D/g, "")))
          .slice(0, 20);
        printIdiomListA4({
          title: `${activeGroupData?.meta?.name || "共學小組"}・全組高頻錯題複習單`,
          subtitle: "純成語檢核清單（不含解釋與例句）",
          userId: getProfile().name || getUid(),
          items
        });
      });

      // 合作成語遊戲室
      if (activeTab === "coop_games" && activeGroupData) {
        container.querySelectorAll(".grp-coop-game-btn").forEach((btn) => {
          btn.onclick = () => {
            const nextGame = btn.getAttribute("data-coop-game");
            if (!nextGame || nextGame === activeCoopGame) return;
            activeCoopGame = nextGame;
            renderPage();
          };
        });
        const gameSlot = container.querySelector("#grp-coop-game-slot");
        if (gameSlot) {
          mountedCoopKey = `${activeGroupId}::${activeCoopGame}::${canManageGroup() ? "M" : "S"}::${getUid()}`;
          if (activeCoopGame === "wordsearch") {
            selfMod._unmountCoopGame = mountCoopWordSearchView(gameSlot, {
              groupId: activeGroupId,
              canManage: canManageGroup(),
              uid: getUid(),
              idiomBank: fullBank,
              db
            });
          } else if (activeCoopGame === "clozerace") {
            selfMod._unmountCoopGame = mountCoopClozeRaceView(gameSlot, {
              groupId: activeGroupId,
              canManage: canManageGroup(),
              uid: getUid(),
              idiomBank: fullBank,
              sharedPacks: activeGroupData?.sharedPacks || {},
              db
            });
          } else {
            selfMod._unmountCoopGame = mountCoopCrosswordView(gameSlot, {
              groupId: activeGroupId,
              canManage: canManageGroup(),
              uid: getUid(),
              idiomBank: fullBank,
              db
            });
          }
        }
      }

      // 卡牌互助中心事件
      if (activeTab === "trade") {
        container.querySelectorAll("[data-help-wish-card]").forEach((btn) => {
          btn.onclick = () => {
            const cid = btn.getAttribute("data-help-wish-card");
            const tUid = btn.getAttribute("data-help-target-uid");
            const tName = btn.getAttribute("data-help-target-name");
            const card = cardsMeta[cid] || { id: cid, name: cid, category: "精選", imageUrl: "" };
            openCardActionModal({ card, targetMember: { uid: tUid, name: tName } });
          };
        });

        container.querySelectorAll("[data-open-my-dupe]").forEach((btn) => {
          btn.onclick = () => {
            const cid = btn.getAttribute("data-open-my-dupe");
            const card = cardsMeta[cid];
            if (card) openCardActionModal({ card, targetMember: null });
          };
        });

        container.querySelectorAll("[data-cancel-trade]").forEach((btn) => {
          btn.onclick = async () => {
            try {
              const res = await cancelTradeOffer(activeGroupId, btn.getAttribute("data-cancel-trade"), db);
              window.showToast?.(`已撤回掛單，退回「${res.offerCardName}」×1 到你的圖鑑！`, "info");
              renderPage();
            } catch (err) {
              window.showToast?.(err?.message || "撤回失敗", "warn");
            }
          };
        });

        container.querySelectorAll("[data-accept-trade]").forEach((btn) => {
          btn.onclick = async () => {
            const tid = btn.getAttribute("data-accept-trade");
            const tr = activeGroupData?.trades?.[tid];
            if (!tr) return;
            const anySel = container.querySelector(`[data-any-pick="${tid}"]`);
            const chosenCard = anySel ? cardsMeta[anySel.value] : null;
            try {
              const res = await acceptTradeOffer(activeGroupId, tr, {
                chosenGiveCard: chosenCard,
                allTrades: activeGroupData?.trades || {},
                cardsMeta
              }, db);
              window.SoundFX?.playVictory?.();
              window.showToast?.(`🤝 交換成功！獲得「${res.receivedCardName}」×1！`, "success");
              renderPage();
            } catch (err) {
              window.showToast?.(err?.message || "交換失敗", "warn");
            }
          };
        });

        container.querySelector("#grp-wish-add-btn")?.addEventListener("click", async () => {
          const cid = container.querySelector("#grp-wish-add-sel")?.value;
          if (!cid) return;
          const uid = getUid();
          const cur = Array.isArray(activeGroupData?.members?.[uid]?.wishlist) ? activeGroupData.members[uid].wishlist : [];
          await updateMemberWishlist(activeGroupId, [...cur, cid], db);
          window.showToast?.(`🌟 已將「${cardsMeta[cid]?.name || cid}」加入你的缺卡許願池！`, "success");
        });

        container.querySelectorAll("[data-remove-wish]").forEach((btn) => {
          btn.onclick = async () => {
            const cid = btn.getAttribute("data-remove-wish");
            const uid = getUid();
            const cur = Array.isArray(activeGroupData?.members?.[uid]?.wishlist) ? activeGroupData.members[uid].wishlist : [];
            await updateMemberWishlist(activeGroupId, cur.filter((x) => x !== cid), db);
          };
        });
      }
    };

    // 初次載入
    container.innerHTML = `
      <div class="flex flex-col items-center justify-center py-20 text-mutedText">
        <div class="w-10 h-10 border-4 border-stone-200 border-t-indigoInk rounded-full animate-spin mb-3"></div>
        <p class="text-sm font-bold">共學小組載入中...</p>
      </div>
    `;

    await loadSupportingCatalogs();
    await refreshGroupList();

    if (store?.subscribe) {
      this._unsubStore = store.subscribe((ev) => {
        if (["user:switched", "profile:synced"].includes(ev)) {
          refreshGroupList();
        }
      });
    }
  },

  destroy: function () {
    document.getElementById("cht-grp-card-action-modal")?.remove();
    document.getElementById("cht-grp-lib-full-modal")?.remove();
    if (typeof this._unmountCoopGame === "function") {
      try { this._unmountCoopGame(); } catch {}
      this._unmountCoopGame = null;
    }
    if (typeof this._unsubGroup === "function") {
      this._unsubGroup();
      this._unsubGroup = null;
    }
    if (typeof this._unsubStore === "function") {
      this._unsubStore();
      this._unsubStore = null;
    }
    if (this._autoNextTimer) {
      clearTimeout(this._autoNextTimer);
      this._autoNextTimer = null;
    }
  }
};
