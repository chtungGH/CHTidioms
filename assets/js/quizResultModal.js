// assets/js/quizResultModal.js
// 書院古風測驗結算彈窗（含成績、積點與「本回合練習成語彙整＋確認納入熟練庫」勾選確認機制）

import { escapeHtml, getLevelMeta } from "./firebaseConfig.js";
import { confirmCommitMasteredModal } from "./idiomMastery.js";

/**
 * 顯示測驗結算與熟練庫確認彈窗
 * @param {object} opts
 * @param {Array<{item:object, isCorrect:boolean, correctTimes:number, threshold:number, alreadyMastered?:boolean}>} [opts.testedItems]
 * @param {(selectedIdKeys:string[])=>Promise<void>|void} [opts.onCommitMastered]
 */
export function showQuizResultModal({
  title = "特訓結算",
  libraryName = "全系統題庫",
  correctCount = 0,
  totalCount = 0,
  reward = null,
  extraNote = "",
  testedItems = [],
  onCommitMastered = null,
  onRetry = null,
  onBackLobby = null
} = {}) {
  const existing = document.getElementById("chtidiom-result-modal");
  if (existing) existing.remove();

  const accuracy = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
  const granted = reward?.grantedPoints ?? 0;

  // 去重保留最後一次作答狀態
  const dedupMap = new Map();
  (testedItems || []).forEach((entry) => {
    if (entry?.item?._idKey) dedupMap.set(entry.item._idKey, entry);
  });
  const reviewList = [...dedupMap.values()];
  const hasReviewList = reviewList.length > 0 && typeof onCommitMastered === "function";

  const earnedTodayAfter = reward ? (reward.earnedTodayAfter ?? ((reward.alreadyEarnedToday || 0) + granted)) : null;
  let badgeHtml = "";
  if (reward) {
    if (!reward.passedAccuracy && reward.minAccuracy > 0) {
      badgeHtml = `<div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-bold">
        <i class="fa-solid fa-circle-info mr-1"></i> 正確率須達 ${reward.minAccuracy}% 方可獲得本單元積點（本次 ${accuracy}%），本單元今日已得 ${earnedTodayAfter} / ${reward.dailyCap} 點。
      </div>`;
    } else if (reward.capped || (reward.dailyCap > 0 && earnedTodayAfter >= reward.dailyCap)) {
      badgeHtml = `<div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-cinnabar font-bold">
        <i class="fa-solid fa-shield-halved mr-1"></i> 本單元今日積點已達上限（${earnedTodayAfter} / ${reward.dailyCap} 點），本次入帳 +${granted} 點。
      </div>`;
    } else if (reward.dailyCap > 0) {
      badgeHtml = `<div class="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-900 font-bold">
        <i class="fa-solid fa-coins text-amber-500 mr-1"></i> 本單元今日已得 ${earnedTodayAfter} / ${reward.dailyCap} 點（尚可再賺 ${Math.max(0, reward.dailyCap - earnedTodayAfter)} 點）
      </div>`;
    }
  }

  const readyCount = reviewList.filter((e) => !e.alreadyMastered && e.correctTimes >= e.threshold).length;

  const reviewSectionHtml = hasReviewList ? `
    <div class="text-left space-y-2.5 my-4 p-3.5 sm:p-4 rounded-2xl bg-paper border-2 border-indigoInk/15">
      <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-200">
        <div>
          <div class="text-xs sm:text-sm font-black text-indigoInk flex items-center gap-1.5">
            <i class="fa-solid fa-clipboard-check text-emerald-700"></i>
            <span>本回合彙整・納入「${escapeHtml(libraryName)}」熟練名單（共 ${reviewList.length} 則）</span>
          </div>
          <p class="text-[11px] text-mutedText mt-0.5">
            已達本題庫熟練門檻者已自動預先勾選（可取消）；亦可手動勾選已經會的成語，確認後本題庫後續不再出題。
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-1.5 text-[11px] font-black">
          <button type="button" id="qrm-sel-all" class="px-2.5 py-1 rounded-lg bg-white border border-stone-300 hover:border-indigoInk text-indigoInk cursor-pointer">全選</button>
          <button type="button" id="qrm-sel-none" class="px-2.5 py-1 rounded-lg bg-white border border-stone-300 hover:border-cinnabar text-mutedText hover:text-cinnabar cursor-pointer">全取消</button>
          <button type="button" id="qrm-sel-ready" class="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 cursor-pointer">僅選已達熟練 (${readyCount})</button>
        </div>
      </div>

      <div id="qrm-review-list" class="space-y-1.5 max-h-60 overflow-y-auto pr-1">
        ${reviewList.map((entry) => {
          const it = entry.item;
          const lv = getLevelMeta(it.Level);
          const reached = !entry.alreadyMastered && entry.correctTimes >= entry.threshold;
          const defaultChecked = reached;
          return `
            <label class="flex items-center justify-between gap-2.5 p-2.5 rounded-xl border transition ${
              entry.alreadyMastered
                ? "bg-stone-100 border-stone-200 opacity-70"
                : reached
                  ? "bg-emerald-50/80 border-emerald-300 hover:border-emerald-500 cursor-pointer"
                  : "bg-white border-stone-200 hover:border-indigoInk/50 cursor-pointer"
            }">
              <div class="flex items-center gap-2 min-w-0">
                <span class="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                  entry.isCorrect ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-cinnabar"
                }">
                  <i class="fa-solid ${entry.isCorrect ? "fa-check" : "fa-xmark"}"></i>
                </span>
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="font-serif font-black text-sm text-inkText">${escapeHtml(it.Cidioms)}</span>
                    <span class="px-1.5 py-0.5 rounded text-[10px] font-black border ${lv.badgeClass}">${lv.label}</span>
                    ${entry.alreadyMastered
                      ? `<span class="px-1.5 py-0.5 rounded bg-stone-200 text-stone-600 text-[10px] font-bold">已在熟練庫</span>`
                      : reached
                        ? `<span class="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-black">✨ 已達 ${entry.correctTimes}/${entry.threshold} 次・即將納入</span>`
                        : `<span class="text-[11px] font-bold text-mutedText">已正確 ${entry.correctTimes}/${entry.threshold} 次</span>`}
                  </div>
                </div>
              </div>

              ${entry.alreadyMastered ? `
                <span class="text-[11px] font-bold text-stone-400 shrink-0">已熟練</span>
              ` : `
                <span class="flex items-center gap-1.5 shrink-0 text-xs font-black ${reached ? "text-emerald-800" : "text-indigoInk"}">
                  <input
                    type="checkbox"
                    class="qrm-master-cb w-4 h-4 accent-emerald-700 cursor-pointer"
                    data-idkey="${escapeHtml(it._idKey)}"
                    data-ready="${reached ? "1" : "0"}"
                    ${defaultChecked ? "checked" : ""}
                  />
                  <span>納入熟練庫</span>
                </span>
              `}
            </label>
          `;
        }).join("")}
      </div>

      <div id="qrm-checked-summary" class="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs font-black text-amber-950 flex items-center justify-between gap-2">
        <span><i class="fa-solid fa-layer-group text-amber-600 mr-1"></i>目前勾選納入本題庫熟練名單：<strong id="qrm-checked-count" class="text-cinnabar">${readyCount}</strong> 則</span>
        <span class="text-[11px] font-bold text-amber-800">確認離開後套用至「${escapeHtml(libraryName)}」</span>
      </div>
    </div>
  ` : "";

  const overlay = document.createElement("div");
  overlay.id = "chtidiom-result-modal";
  overlay.className = "fixed inset-0 z-[72] bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto";
  overlay.innerHTML = `
    <div class="bg-white rounded-3xl ${hasReviewList ? "max-w-xl" : "max-w-md"} w-full p-5 sm:p-7 shadow-2xl border-2 border-amber-400/70 text-center animate-fade-in my-auto max-h-[92vh] overflow-y-auto">
      <div class="w-14 h-14 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center text-2xl mx-auto mb-2.5 shadow-sm">
        <i class="fa-solid ${accuracy >= 80 ? "fa-trophy" : accuracy >= 60 ? "fa-award" : "fa-book-open"}"></i>
      </div>
      <h3 class="font-serif text-xl sm:text-2xl font-black text-indigoInk">${escapeHtml(title)}</h3>

      <div class="grid grid-cols-3 gap-2.5 my-4">
        <div class="p-3 rounded-2xl bg-paper border border-stone-200">
          <div class="text-[11px] font-bold text-mutedText">答對題數</div>
          <div class="text-xl font-black text-emerald-700 mt-0.5">${correctCount} / ${totalCount}</div>
        </div>
        <div class="p-3 rounded-2xl bg-paper border border-stone-200">
          <div class="text-[11px] font-bold text-mutedText">正確率</div>
          <div class="text-xl font-black text-indigoInk mt-0.5">${accuracy}%</div>
        </div>
        <div class="p-3 rounded-2xl bg-amber-50 border border-amber-200">
          <div class="text-[11px] font-bold text-amber-800">獲得點數</div>
          <div class="text-xl font-black text-amber-600 mt-0.5">+${granted}</div>
        </div>
      </div>

      ${(badgeHtml || extraNote) ? `
        <div class="space-y-2 mb-3 text-left">
          ${badgeHtml}
          ${extraNote ? `<div class="p-3 rounded-xl bg-paper border border-stone-200 text-xs text-mutedText">${escapeHtml(extraNote)}</div>` : ""}
        </div>
      ` : ""}

      ${reviewSectionHtml}

      <div class="flex flex-col sm:flex-row gap-2.5 pt-1">
        <button type="button" id="qrm-lobby-btn" class="flex-1 py-3 rounded-xl bg-stone-100 hover:bg-stone-200 text-inkText font-bold text-sm cursor-pointer">
          ${hasReviewList ? "確認勾選並返回大廳" : "返回大廳"}
        </button>
        <button type="button" id="qrm-retry-btn" class="flex-1 py-3 rounded-xl bg-indigoInk hover:bg-indigoLight text-white font-black text-sm shadow cursor-pointer">
          ${hasReviewList ? "確認勾選並再挑戰一輪" : "再挑戰一輪"}
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const getCheckedIds = () =>
    [...overlay.querySelectorAll(".qrm-master-cb:checked")].map((cb) => cb.getAttribute("data-idkey")).filter(Boolean);

  const updateCheckedCount = () => {
    const cntEl = overlay.querySelector("#qrm-checked-count");
    if (cntEl) cntEl.textContent = String(getCheckedIds().length);
  };

  if (hasReviewList) {
    overlay.querySelectorAll(".qrm-master-cb").forEach((cb) => {
      cb.onchange = updateCheckedCount;
    });
    overlay.querySelector("#qrm-sel-all").onclick = () => {
      overlay.querySelectorAll(".qrm-master-cb").forEach((cb) => { cb.checked = true; });
      updateCheckedCount();
    };
    overlay.querySelector("#qrm-sel-none").onclick = () => {
      overlay.querySelectorAll(".qrm-master-cb").forEach((cb) => { cb.checked = false; });
      updateCheckedCount();
    };
    overlay.querySelector("#qrm-sel-ready").onclick = () => {
      overlay.querySelectorAll(".qrm-master-cb").forEach((cb) => {
        cb.checked = cb.getAttribute("data-ready") === "1";
      });
      updateCheckedCount();
    };
  }

  let committing = false;
  const finalizeAndRun = async (nextAction) => {
    if (committing) return;
    if (hasReviewList) {
      const picked = getCheckedIds();
      if (picked.length > 0) {
        const pickedNames = picked.map((id) => dedupMap.get(id)?.item?.Cidioms || id);
        const ok = await confirmCommitMasteredModal(pickedNames, libraryName);
        if (!ok) return;
      }
      committing = true;
      try {
        await onCommitMastered(picked);
      } finally {
        overlay.remove();
        if (typeof nextAction === "function") nextAction();
      }
      return;
    }
    committing = true;
    overlay.remove();
    if (typeof nextAction === "function") nextAction();
  };

  overlay.querySelector("#qrm-lobby-btn").onclick = () => {
    finalizeAndRun(() => {
      if (typeof onBackLobby === "function") onBackLobby();
      else window.location.hash = "lobby";
    });
  };
  overlay.querySelector("#qrm-retry-btn").onclick = () => {
    finalizeAndRun(() => {
      if (typeof onRetry === "function") onRetry();
    });
  };
}
