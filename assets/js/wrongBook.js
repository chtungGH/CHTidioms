// assets/js/wrongBook.js
// 雙池雲端錯題記憶引擎（認讀辨析 recognition ／ 情境克漏字 cloze）＋ 考後訂正勾選彈窗
// 僅記錄 _idKey、count 與 lastWrongAt，不將成語原文或例句寫入 localStorage

import {
  DB_PATHS,
  escapeHtml,
  getFirebaseDb,
  getLevelMeta,
  speakZhTW
} from "./firebaseConfig.js";
import { isTrialMode } from "./accessGate.js";
import {
  loadSharedIdiomBank,
  fetchIdiomBasicsOnDemand,
  fetchIdiomDetailsOnDemand
} from "./idiomMastery.js";
import { renderIdiomDetailCardHtml } from "./expSelectorUI.js";
import { printIdiomListA4 } from "./printSheet.js";

export const POOL_RECOGNITION = "recognition"; // 核心釋義、近反義、分類測驗
export const POOL_CLOZE = "cloze";             // 情境例句克漏字

const WRONG_BOOK_STORAGE_PREFIX = "chtidiom_wrong_book_";
const sessionWrongBookByUid = new Map();

function isLocalOnlyUser(uid) {
  return !uid || uid === "GUEST" || uid === "50TEST";
}

function normalizePoolMap(rawPool) {
  const out = {};
  if (!rawPool || typeof rawPool !== "object") return out;
  Object.keys(rawPool).forEach((idKey) => {
    const item = rawPool[idKey];
    if (!item) return;
    if (typeof item === "number") {
      if (item > 0) out[idKey] = { count: item, lastWrongAt: 0 };
    } else if (typeof item === "object") {
      out[idKey] = {
        count: Math.max(1, Number(item.count || 1)),
        lastWrongAt: Number(item.lastWrongAt || 0)
      };
    }
  });
  return out;
}

export function createEmptyWrongBook() {
  return {
    [POOL_RECOGNITION]: {},
    [POOL_CLOZE]: {}
  };
}

function normalizeWrongBook(raw) {
  return {
    [POOL_RECOGNITION]: normalizePoolMap(raw?.[POOL_RECOGNITION]),
    [POOL_CLOZE]: normalizePoolMap(raw?.[POOL_CLOZE])
  };
}

export function getCachedWrongBook(uid) {
  if (!uid) return createEmptyWrongBook();
  try {
    const raw = localStorage.getItem(`${WRONG_BOOK_STORAGE_PREFIX}${uid}`);
    return raw ? normalizeWrongBook(JSON.parse(raw)) : createEmptyWrongBook();
  } catch {
    return createEmptyWrongBook();
  }
}

export function saveCachedWrongBook(uid, book) {
  if (!uid) return;
  try {
    localStorage.setItem(`${WRONG_BOOK_STORAGE_PREFIX}${uid}`, JSON.stringify(normalizeWrongBook(book)));
  } catch {}
}

export async function loadWrongBook(uid, db = getFirebaseDb(), options = {}) {
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  const { forceRefresh = false } = options || {};

  if (!forceRefresh && sessionWrongBookByUid.has(cleanUid)) {
    return sessionWrongBookByUid.get(cleanUid);
  }

  let book = getCachedWrongBook(cleanUid);

  if (!db || isLocalOnlyUser(cleanUid)) {
    sessionWrongBookByUid.set(cleanUid, book);
    return book;
  }

  try {
    const snap = await db.ref(`${DB_PATHS.USERS}/${cleanUid}/wrongBook`).once("value");
    if (snap.exists() && snap.val()) {
      book = normalizeWrongBook(snap.val());
      saveCachedWrongBook(cleanUid, book);
    }
  } catch (err) {
    console.warn("[WrongBook] load remote failed:", err);
  }
  sessionWrongBookByUid.set(cleanUid, book);
  return book;
}

async function writePoolPatch(uid, db, pool, patch) {
  if (!db || isLocalOnlyUser(uid) || !patch || Object.keys(patch).length === 0) return;
  await db.ref(`${DB_PATHS.USERS}/${uid}/wrongBook/${pool}`).update(patch).catch(() => {});
}

export async function recordWrongIdiom(uid, db, book, pool, idKey) {
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  if (!book[pool]) book[pool] = {};
  const prev = book[pool][idKey]?.count || 0;
  const entry = { count: prev + 1, lastWrongAt: Date.now() };
  book[pool][idKey] = entry;
  saveCachedWrongBook(cleanUid, book);
  await writePoolPatch(cleanUid, db, pool, { [idKey]: entry });
  return book;
}

export async function removeWrongIdioms(uid, db, book, pool, idKeys = []) {
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  if (!book[pool] || idKeys.length === 0) return book;
  const patch = {};
  idKeys.forEach((k) => {
    delete book[pool][k];
    patch[k] = null;
  });
  saveCachedWrongBook(cleanUid, book);
  await writePoolPatch(cleanUid, db, pool, patch);
  return book;
}

export function getWrongPoolCount(book, pool) {
  return Object.keys(book?.[pool] || {}).length;
}

export function getTotalWrongCount(book) {
  return getWrongPoolCount(book, POOL_RECOGNITION) + getWrongPoolCount(book, POOL_CLOZE);
}

export function getWrongPoolIdioms(idiomList = [], book = {}, pool = POOL_RECOGNITION, maxCount = 10) {
  const map = book?.[pool] || {};
  const ids = Object.keys(map);
  if (ids.length === 0) return [];
  const byId = new Map(idiomList.map((it) => [it._idKey, it]));

  return ids
    .map((id) => ({ item: byId.get(id), meta: map[id] }))
    .filter((e) => Boolean(e.item))
    .sort((a, b) => (b.meta.count - a.meta.count) || (b.meta.lastWrongAt - a.meta.lastWrongAt))
    .slice(0, maxCount)
    .map((e) => e.item);
}

/**
 * 錯題本考後訂正彈窗：讓學生勾選「已真正弄懂的成語」移出錯題本
 */
export function showWrongReviewModal(correctItems = []) {
  return new Promise((resolve) => {
    if (!Array.isArray(correctItems) || correctItems.length === 0) {
      resolve([]);
      return;
    }

    const overlay = document.createElement("div");
    overlay.className = "fixed inset-0 z-[75] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto";
    overlay.innerHTML = `
      <div class="bg-white rounded-3xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 shadow-2xl border-2 border-amber-300 my-auto animate-fade-in">
        <div class="flex items-center gap-2.5 mb-2">
          <div class="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center text-lg">
            <i class="fa-solid fa-clipboard-check"></i>
          </div>
          <div>
            <h3 class="font-serif font-black text-lg text-indigoInk">錯題複習完成・勾選移出錯題本</h3>
            <p class="text-xs text-mutedText">以下成語本次已答對，請勾選已徹底掌握的成語移出錯題本：</p>
          </div>
        </div>

        <div class="max-h-60 overflow-y-auto my-4 space-y-2 pr-1">
          ${correctItems.map((it) => `
            <label class="flex items-center gap-3 p-3 rounded-xl bg-paper border border-stone-200 hover:border-emerald-500 cursor-pointer">
              <input type="checkbox" class="wrong-clear-cb w-4 h-4 accent-emerald-600" value="${escapeHtml(it._idKey)}" checked />
              <div class="min-w-0">
                <div class="font-serif font-black text-indigoInk text-base">${escapeHtml(it.Cidioms)}</div>
              </div>
            </label>
          `).join("")}
        </div>

        <div class="flex gap-2">
          <button type="button" id="wr-skip-btn" class="flex-1 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-inkText text-xs font-bold cursor-pointer">
            全部保留繼續複習
          </button>
          <button type="button" id="wr-confirm-btn" class="flex-1 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-black cursor-pointer">
            移出已勾選成語
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    overlay.querySelector("#wr-skip-btn").onclick = () => {
      overlay.remove();
      resolve([]);
    };
    overlay.querySelector("#wr-confirm-btn").onclick = () => {
      const checked = [...overlay.querySelectorAll(".wrong-clear-cb:checked")].map((el) => el.value);
      overlay.remove();
      resolve(checked);
    };
  });
}

/**
 * 開啟「我的錯題本清單」彈窗（分頁切換：認讀錯題 ／ 填空錯題）
 * 支援檢視成語清單、錯題次數、發音朗讀、展開完整四級詳解、手動移出與一鍵前往對應測驗複習
 */
export async function openWrongBookModal({
  uid = window.UserStore?.getState?.()?.userId || "50TEST",
  db = getFirebaseDb(),
  initialPool = null,
  bank = null,
  onChanged = null
} = {}) {
  const existing = document.getElementById("chtidiom-wrong-book-modal");
  if (existing) existing.remove();

  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  const store = window.UserStore;
  const trial = isTrialMode();

  const overlay = document.createElement("div");
  overlay.id = "chtidiom-wrong-book-modal";
  overlay.className = "fixed inset-0 z-[80] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto";
  overlay.innerHTML = `
    <div class="bg-[#FFFDF9] border-[1.5px] border-[#DFD2BC] rounded-3xl max-w-2xl w-full max-h-[88vh] flex flex-col shadow-2xl overflow-hidden animate-fade-in my-auto" onclick="event.stopPropagation()">
      <!-- 頂部標題列 -->
      <div class="px-5 sm:px-6 py-4 bg-[#FAF4E8] border-b border-[#E5D9C4] flex items-center justify-between gap-3 shrink-0">
        <div class="flex items-center gap-3 min-w-0">
          <span class="w-10 h-10 rounded-2xl bg-rose-100 text-cinnabar flex items-center justify-center text-lg shrink-0">
            <i class="fa-solid fa-book-medical"></i>
          </span>
          <div class="min-w-0">
            <h2 class="font-serif font-black text-lg sm:text-xl text-indigoInk leading-tight">我的錯題本清單</h2>
            <p class="text-xs text-mutedText mt-0.5">點擊成語可展開完整詳解與分級例句，或手動移出已掌握的成語</p>
          </div>
        </div>
        <button type="button" id="wb-modal-close" class="w-9 h-9 rounded-full bg-white hover:bg-stone-100 border border-[#DFD2BC] text-mutedText flex items-center justify-center cursor-pointer shrink-0" aria-label="關閉錯題本">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <!-- 雙池分頁切換列：認讀錯題 / 填空錯題 -->
      <div class="px-5 sm:px-6 pt-3.5 pb-2 bg-[#FFFDF9] border-b border-[#EFE6D6] shrink-0 space-y-2">
        <div class="grid grid-cols-2 gap-2">
          <button type="button" id="wb-tab-rec" class="py-2.5 px-3 rounded-xl border-2 text-xs sm:text-sm font-black transition flex items-center justify-center gap-2 cursor-pointer">
            <i class="fa-solid fa-book-open-reader"></i>
            <span>認讀錯題</span>
            <span id="wb-cnt-rec" class="px-2 py-0.5 rounded-full text-[11px] font-black">0</span>
          </button>
          <button type="button" id="wb-tab-cloze" class="py-2.5 px-3 rounded-xl border-2 text-xs sm:text-sm font-black transition flex items-center justify-center gap-2 cursor-pointer">
            <i class="fa-solid fa-pen-to-square"></i>
            <span>填空錯題</span>
            <span id="wb-cnt-cloze" class="px-2 py-0.5 rounded-full text-[11px] font-black">0</span>
          </button>
        </div>
        <p id="wb-pool-hint" class="text-xs text-mutedText"></p>
      </div>

      <!-- 錯題清單滾動區 -->
      <div id="wb-list-body" class="flex-1 overflow-y-auto px-5 sm:px-6 py-4 space-y-3">
        <div class="py-12 text-center text-mutedText text-sm font-bold">
          <i class="fa-solid fa-spinner fa-spin mr-1.5 text-cinnabar"></i>正在載入錯題本...
        </div>
      </div>

      <!-- 底部快速前往複習列 -->
      <div id="wb-footer-bar" class="px-5 sm:px-6 py-3.5 bg-[#FAF4E8] border-t border-[#E5D9C4] flex flex-wrap items-center justify-between gap-2 shrink-0"></div>
    </div>
  `;

  const closeModal = () => {
    overlay.remove();
    document.removeEventListener("keydown", onEsc);
  };
  const onEsc = (e) => {
    if (e.key === "Escape") closeModal();
  };
  overlay.onclick = closeModal;
  overlay.querySelector("#wb-modal-close").onclick = closeModal;
  document.addEventListener("keydown", onEsc);
  document.body.appendChild(overlay);

  let [fullBank, book] = await Promise.all([
    Array.isArray(bank) && bank.length > 0 ? Promise.resolve(bank) : loadSharedIdiomBank(db, { trialOnly: trial }),
    loadWrongBook(cleanUid, db)
  ]);

  if (!document.body.contains(overlay)) return;

  const byId = new Map((fullBank || []).map((it) => [it._idKey, it]));
  const recCntInit = getWrongPoolCount(book, POOL_RECOGNITION);
  const clozeCntInit = getWrongPoolCount(book, POOL_CLOZE);

  let activePool = initialPool === POOL_CLOZE || initialPool === POOL_RECOGNITION
    ? initialPool
    : (recCntInit === 0 && clozeCntInit > 0 ? POOL_CLOZE : POOL_RECOGNITION);

  let expandedIdKey = null;
  let detailExpKey = store?.getDefaultExpSource?.() || "exp1";
  let detailSenTier = store?.getDefaultSentenceTier?.() || "low";

  const tabRecBtn = overlay.querySelector("#wb-tab-rec");
  const tabClozeBtn = overlay.querySelector("#wb-tab-cloze");
  const cntRecEl = overlay.querySelector("#wb-cnt-rec");
  const cntClozeEl = overlay.querySelector("#wb-cnt-cloze");
  const hintEl = overlay.querySelector("#wb-pool-hint");
  const listEl = overlay.querySelector("#wb-list-body");
  const footerEl = overlay.querySelector("#wb-footer-bar");

  const getEntriesForPool = (pool) => {
    const map = book?.[pool] || {};
    return Object.keys(map)
      .map((idKey) => ({
        idKey,
        item: byId.get(idKey) || null,
        meta: map[idKey] || { count: 1, lastWrongAt: 0 }
      }))
      .sort((a, b) => (b.meta.count - a.meta.count) || (b.meta.lastWrongAt - a.meta.lastWrongAt));
  };

  const renderModal = () => {
    const recCnt = getWrongPoolCount(book, POOL_RECOGNITION);
    const clozeCnt = getWrongPoolCount(book, POOL_CLOZE);
    cntRecEl.textContent = String(recCnt);
    cntClozeEl.textContent = String(clozeCnt);

    const isRec = activePool === POOL_RECOGNITION;
    tabRecBtn.className = `py-2.5 px-3 rounded-xl border-2 text-xs sm:text-sm font-black transition flex items-center justify-center gap-2 cursor-pointer ${
      isRec
        ? "bg-cinnabar text-white border-cinnabar shadow-sm"
        : "bg-[#FAF5EB] hover:bg-[#F3EADC] text-indigoInk border-[#E5D9C4]"
    }`;
    cntRecEl.className = `px-2 py-0.5 rounded-full text-[11px] font-black ${
      isRec ? "bg-white/25 text-white" : "bg-rose-100 text-cinnabar"
    }`;

    tabClozeBtn.className = `py-2.5 px-3 rounded-xl border-2 text-xs sm:text-sm font-black transition flex items-center justify-center gap-2 cursor-pointer ${
      !isRec
        ? "bg-amber-600 text-white border-amber-600 shadow-sm"
        : "bg-[#FAF5EB] hover:bg-[#F3EADC] text-indigoInk border-[#E5D9C4]"
    }`;
    cntClozeEl.className = `px-2 py-0.5 rounded-full text-[11px] font-black ${
      !isRec ? "bg-white/25 text-white" : "bg-amber-100 text-amber-800"
    }`;

    hintEl.textContent = isRec
      ? "收錄「核心釋義選擇」與「近義／反義成語辨析」答錯的成語，強化語意與詞義辨析。"
      : "收錄「情境例句克漏字」答錯的成語，強化語境應用與寫字拼詞能力。";

    const entries = getEntriesForPool(activePool);

    if (entries.length === 0) {
      listEl.innerHTML = `
        <div class="py-12 px-4 text-center rounded-2xl bg-[#FAF5EB] border border-dashed border-[#DFD2BC] space-y-2">
          <div class="w-12 h-12 rounded-full bg-emerald-100 text-jade flex items-center justify-center text-xl mx-auto">
            <i class="fa-solid fa-check"></i>
          </div>
          <div class="font-serif font-black text-base text-indigoInk">
            ${isRec ? "目前沒有「認讀錯題」" : "目前沒有「填空錯題」"}
          </div>
          <p class="text-xs text-mutedText">太棒了！作答時若有答錯的成語，系統會自動收錄到這裡方便隨時複習。</p>
        </div>
      `;
    } else {
      listEl.innerHTML = entries.map(({ idKey, item, meta }) => {
        const isExpanded = expandedIdKey === idKey;
        const lv = item ? getLevelMeta(item.Level) : null;
        const title = item ? item.Cidioms : idKey;
        return `
          <div class="rounded-2xl bg-white border border-[#E5D9C4] overflow-hidden shadow-sm">
            <div class="p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
              <div class="flex flex-wrap items-center gap-2 min-w-0">
                <span class="font-serif font-black text-base sm:text-lg text-indigoInk">${escapeHtml(title)}</span>
                ${lv ? `<span class="px-2 py-0.5 rounded-md text-[11px] font-black border ${lv.badgeClass}">${lv.label}</span>` : ""}
                <span class="px-2 py-0.5 rounded-full text-[11px] font-black bg-rose-50 text-cinnabar border border-rose-200">
                  錯 ${meta.count} 次
                </span>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                ${item ? `
                  <button
                    type="button"
                    data-wb-key="${escapeHtml(idKey)}"
                    data-wb-speak="${escapeHtml(item.Cidioms)}"
                    data-wb-zhuyin="${escapeHtml(item.注音 || "")}"
                    class="speak-btn w-8 h-8 rounded-xl bg-[#FAF5EB] hover:bg-amber-100 border border-[#E5D9C4] text-indigoInk flex items-center justify-center cursor-pointer"
                    title="朗讀成語"
                  >
                    <i class="fa-solid fa-volume-high text-xs"></i>
                  </button>
                  <button
                    type="button"
                    data-wb-expand="${escapeHtml(idKey)}"
                    class="px-3 py-1.5 rounded-xl border text-xs font-black transition cursor-pointer ${
                      isExpanded
                        ? "bg-indigoInk text-white border-indigoInk"
                        : "bg-[#FAF5EB] hover:bg-[#F2E9D8] text-indigoInk border-[#DFD2BC]"
                    }"
                  >
                    <i class="fa-solid ${isExpanded ? "fa-chevron-up" : "fa-book-open"} mr-1"></i>${isExpanded ? "收合詳解" : "查看詳解"}
                  </button>
                ` : `<span class="text-[11px] text-mutedText">（目前題庫未含此則）</span>`}
                <button
                  type="button"
                  data-wb-remove="${escapeHtml(idKey)}"
                  class="px-2.5 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-cinnabar text-xs font-bold transition cursor-pointer"
                  title="從錯題本移出"
                >
                  <i class="fa-solid fa-trash-can mr-1"></i>移出
                </button>
              </div>
            </div>
            ${isExpanded && item ? `
              <div id="wb-detail-slot" class="px-3.5 sm:px-4 pb-4 pt-1 border-t border-[#F2E9D8] bg-[#FCF9F3]">
                <div class="py-4 text-center text-xs text-mutedText font-bold">
                  <i class="fa-solid fa-spinner fa-spin mr-1"></i>載入詳解中...
                </div>
              </div>
            ` : ""}
          </div>
        `;
      }).join("");

      // 綁定列表按鈕事件
      listEl.querySelectorAll("[data-wb-speak]").forEach((btn) => {
        btn.onclick = async () => {
          const key = btn.getAttribute("data-wb-key");
          let item = key ? byId.get(key) : null;
          if (item && item._indexOnly) {
            try {
              const [hydrated] = await fetchIdiomBasicsOnDemand(db, [item]);
              if (hydrated) {
                item = hydrated;
                byId.set(key, hydrated);
              }
            } catch {}
          }
          speakZhTW(item?.Cidioms || btn.getAttribute("data-wb-speak"), {
            idiom: item?.Cidioms || btn.getAttribute("data-wb-speak"),
            zhuyin: item?.注音 || btn.getAttribute("data-wb-zhuyin") || ""
          });
        };
      });

      listEl.querySelectorAll("[data-wb-expand]").forEach((btn) => {
        btn.onclick = () => {
          window.SoundFX?.playTap?.();
          const key = btn.getAttribute("data-wb-expand");
          expandedIdKey = expandedIdKey === key ? null : key;
          renderModal();
        };
      });

      listEl.querySelectorAll("[data-wb-remove]").forEach((btn) => {
        btn.onclick = async () => {
          const key = btn.getAttribute("data-wb-remove");
          const item = byId.get(key);
          await removeWrongIdioms(cleanUid, db, book, activePool, [key]);
          if (expandedIdKey === key) expandedIdKey = null;
          window.SoundFX?.playFlip?.();
          window.showToast?.(
            `已從${isRec ? "認讀錯題" : "填空錯題"}移出「${item?.Cidioms || key}」`,
            "success"
          );
          if (typeof onChanged === "function") onChanged(book);
          renderModal();
        };
      });

      // 若有展開中的成語，按需載入基本解釋與完整詳解並接收回傳的完整物件進行渲染
      if (expandedIdKey && byId.has(expandedIdKey)) {
        const targetItem = byId.get(expandedIdKey);
        const slot = listEl.querySelector("#wb-detail-slot");
        if (slot && targetItem) {
          fetchIdiomDetailsOnDemand(db, [targetItem]).then(([enriched]) => {
            const fullItem = enriched || targetItem;
            if (fullItem?._idKey) byId.set(fullItem._idKey, fullItem);
            if (!document.body.contains(slot) || expandedIdKey !== fullItem._idKey) return;
            const renderDetailBox = () => {
              slot.innerHTML = renderIdiomDetailCardHtml(fullItem, detailExpKey, "wbdetail", detailSenTier);
              slot.querySelectorAll("[data-exp-switch]").forEach((b) => {
                b.onclick = () => {
                  window.SoundFX?.playTap?.();
                  detailExpKey = b.getAttribute("data-exp-switch");
                  renderDetailBox();
                };
              });
              slot.querySelectorAll("[data-sen-tier]").forEach((b) => {
                b.onclick = () => {
                  window.SoundFX?.playTap?.();
                  detailSenTier = b.getAttribute("data-sen-tier");
                  renderDetailBox();
                };
              });
              slot.querySelectorAll("[data-speak]").forEach((b) => {
                b.onclick = () => {
                  speakZhTW(b.getAttribute("data-speak"), {
                    idiom: b.getAttribute("data-idiom") || fullItem.Cidioms,
                    zhuyin: b.getAttribute("data-zhuyin") || fullItem.注音 || ""
                  });
                };
              });
            };
            renderDetailBox();
          }).catch((err) => {
            console.warn("[WrongBook] load detail failed:", err);
            if (document.body.contains(slot)) {
              slot.innerHTML = `<div class="py-3 text-center text-xs font-bold text-cinnabar">載入詳解失敗，請確認網路連線後重試。</div>`;
            }
          });
        }
      }
    }

    // 底部操作列（含「認讀＋填空合併列印 A4 清單」按鈕＋對應測驗入口）
    const totalWrongCnt = recCnt + clozeCnt;
    const printBtnHtml = totalWrongCnt > 0
      ? `
        <button type="button" id="wb-print-btn" class="px-3.5 py-2 rounded-xl bg-white hover:bg-[#F3EADC] border border-[#D8C9AE] text-indigoInk text-xs font-black cursor-pointer transition" title="將認讀錯題與填空錯題合併輸出為 A4 紙本成語清單（不含解釋與例句）">
          <i class="fa-solid fa-print mr-1 text-cinnabar"></i>列印 A4 清單
        </button>
      `
      : "";

    if (isRec) {
      footerEl.innerHTML = `
        <span class="text-xs text-mutedText font-bold">
          ${recCnt > 0 ? `認讀錯題 ${recCnt} 則（錯題本總計 ${totalWrongCnt} 則）` : "認讀錯題本已清空！"}
        </span>
        <div class="flex flex-wrap items-center gap-2">
          ${printBtnHtml}
          <button type="button" data-wb-go="meaning" class="px-3.5 py-2 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white text-xs font-black cursor-pointer btn-storybook">
            <i class="fa-solid fa-spell-check mr-1"></i>去練核心釋義
          </button>
          <button type="button" data-wb-go="synant" class="px-3.5 py-2 rounded-xl bg-[#36618A] hover:brightness-105 text-white text-xs font-black cursor-pointer btn-storybook">
            <i class="fa-solid fa-scale-balanced mr-1"></i>去練近反義辨析
          </button>
        </div>
      `;
    } else {
      footerEl.innerHTML = `
        <span class="text-xs text-mutedText font-bold">
          ${clozeCnt > 0 ? `填空錯題 ${clozeCnt} 則（錯題本總計 ${totalWrongCnt} 則）` : "填空錯題本已清空！"}
        </span>
        <div class="flex flex-wrap items-center gap-2">
          ${printBtnHtml}
          <button type="button" data-wb-go="cloze" class="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black cursor-pointer btn-storybook">
            <i class="fa-solid fa-pen-to-square mr-1"></i>去練情境克漏字
          </button>
        </div>
      `;
    }

    const printBtn = footerEl.querySelector("#wb-print-btn");
    if (printBtn) {
      printBtn.onclick = () => {
        window.SoundFX?.playTap?.();
        const recEntries = getEntriesForPool(POOL_RECOGNITION).filter((e) => Boolean(e.item));
        const clozeEntries = getEntriesForPool(POOL_CLOZE).filter((e) => Boolean(e.item));
        if (recEntries.length === 0 && clozeEntries.length === 0) {
          window.showToast?.("目前錯題本中沒有可對應目前題庫的成語可供列印！", "warn");
          return;
        }
        const mapToPrintItems = (list) => list.map(({ item, meta }) => ({
          idiom: item.Cidioms,
          levelLabel: getLevelMeta(item.Level).label,
          statusText: `錯 ${meta.count} 次`
        }));
        printIdiomListA4({
          title: "我的錯題本・成語清單",
          subtitle: `認讀錯題 ${recEntries.length} 則・填空錯題 ${clozeEntries.length} 則（不含解釋與例句）`,
          userId: cleanUid,
          sections: [
            { heading: "認讀錯題（核心釋義 ／ 近反義辨析）", items: mapToPrintItems(recEntries) },
            { heading: "填空錯題（情境例句克漏字）", items: mapToPrintItems(clozeEntries) }
          ]
        });
      };
    }

    footerEl.querySelectorAll("[data-wb-go]").forEach((btn) => {
      btn.onclick = () => {
        const target = btn.getAttribute("data-wb-go");
        closeModal();
        if (target) window.location.hash = target;
      };
    });
  };

  tabRecBtn.onclick = () => {
    window.SoundFX?.playTap?.();
    activePool = POOL_RECOGNITION;
    expandedIdKey = null;
    renderModal();
  };
  tabClozeBtn.onclick = () => {
    window.SoundFX?.playTap?.();
    activePool = POOL_CLOZE;
    expandedIdKey = null;
    renderModal();
  };

  renderModal();
}
