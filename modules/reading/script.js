// modules/reading/script.js
// 模式 4：成語閱讀測驗（對齊新版 CHTidiom_Reading 9 欄架構：組別 / level / 1~5 / 文章 / 分級文章）
// - 方案 A 極簡索引＋單篇按需載入（不整包下載文章）
// - 雙版本切換（分級文章／標準文章）、5選5／8選5 選詞填充、滿分 5/5 記錄完成、交卷原地批改＋成語詳解彈窗＋一鍵續玩

import {
  IDIOM_LEVELS,
  getFirebaseDb,
  getLevelMeta,
  resolveIdiomExplanation,
  speakZhTW,
  escapeHtml
} from "../../assets/js/firebaseConfig.js";
import { getAccessLimits, openUpgradeGate } from "../../assets/js/accessGate.js";
import {
  loadSharedIdiomBank,
  fetchIdiomBasicsOnDemand,
  fetchIdiomDetailsOnDemand
} from "../../assets/js/idiomMastery.js";
import {
  loadReadingIndex,
  fetchReadingPassageById,
  loadReadingProgress,
  recordReadingAttempt,
  isPassageCompleted,
  isPassageImperfect,
  getPassageBestScore,
  buildPassageBlanks
} from "../../assets/js/readingStore.js";
import {
  renderIdiomDetailCardHtml
} from "../../assets/js/expSelectorUI.js";

const READING_PREFS_PREFIX = "chtidiom_reading_prefs_v1_";

function loadReadingPrefs(uid) {
  const defaults = {
    level: "ALL",
    variant: "graded",
    bankSize: 8,
    playMode: "new"
  };
  try {
    const raw = localStorage.getItem(`${READING_PREFS_PREFIX}${uid || "50TEST"}`);
    if (!raw) return defaults;
    const p = JSON.parse(raw);
    if (!p || typeof p !== "object") return defaults;
    return {
      level: ["ALL", "Lv1", "Lv2", "Lv3", "Lv4"].includes(p.level) ? p.level : defaults.level,
      variant: ["graded", "article"].includes(p.variant) ? p.variant : defaults.variant,
      bankSize: Number(p.bankSize) === 5 ? 5 : 8,
      playMode: ["new", "imperfect", "pick"].includes(p.playMode) ? p.playMode : defaults.playMode
    };
  } catch {
    return defaults;
  }
}

function saveReadingPrefs(uid, prefs) {
  try {
    localStorage.setItem(`${READING_PREFS_PREFIX}${uid || "50TEST"}`, JSON.stringify(prefs));
  } catch {}
}

const VARIANT_META = {
  graded: { key: "graded", label: "分級文章", desc: "依難度調整生活／進階語境" },
  article: { key: "article", label: "標準文章", desc: "通用敘事短文" }
};

export default {
  id: "reading",

  init: async function (container) {
    const db = getFirebaseDb();
    const store = window.UserStore;
    const limits = getAccessLimits();
    const uid = store?.getState?.()?.userId || "50TEST";

    let readingIndex = [];
    let progressMap = {};
    let fullBank = [];
    let idiomByText = new Map();

    // 設定狀態（自動記憶本機預設值）
    const savedPrefs = loadReadingPrefs(uid);
    let activeLevel = savedPrefs.level;
    let activeVariant = savedPrefs.variant;  // "graded" | "article"
    let bankSize = savedPrefs.bankSize;      // 8 (8選5) | 5 (5選5)
    let playMode = savedPrefs.playMode;      // "new" | "imperfect" | "pick"

    const persistPrefs = () => {
      saveReadingPrefs(uid, {
        level: activeLevel,
        variant: activeVariant,
        bankSize,
        playMode
      });
    };

    // 作答狀態
    let currentIndexEntry = null;
    let currentPassage = null;
    let currentVariant = "graded";
    let parsedBlanks = null;       // { segments, blanks, fullText }
    let wordBank = [];             // [{ id, text, used }]
    let filledAnswers = [];        // [{ text, wordId } | null]
    let activeBlankIdx = 0;
    let graded = false;
    let activeExpSource = store?.getDefaultExpSource?.() || "exp1";
    let activeSentenceTier = store?.getDefaultSentenceTier?.() || "low";

    container.innerHTML = `
      <div class="space-y-4 animate-fade-in">
        <!-- 頂部列 -->
        <div class="academy-card p-4 flex flex-wrap items-center justify-between gap-3">
          <button type="button" id="r-back-btn" class="px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs font-bold text-inkText cursor-pointer">
            <i class="fa-solid fa-arrow-left mr-1"></i> 返回測驗大廳
          </button>
          <div class="font-serif font-black text-base text-indigoInk">成語閱讀測驗</div>
          <div class="flex flex-wrap items-center gap-2">
            ${store?.renderDailyCapPillHtml?.("reading") || ""}
            <span id="r-top-progress-pill" class="px-3 py-1 rounded-full bg-rose-50 text-cinnabar border border-rose-200 text-xs font-bold">載入中...</span>
          </div>
        </div>

        <!-- 設定面板（對齊核心釋義／克漏字／近反義風格） -->
        <div id="r-config-panel" class="academy-card p-5 sm:p-7 space-y-5">
          <div class="pb-3 border-b border-stone-100">
            <h2 class="font-serif ui-section-title font-black text-indigoInk">成語閱讀測驗設定</h2>
            <p class="ui-desc text-mutedText mt-0.5">每回合精讀 1 篇短文、完成 5 格成語填空；滿分 5/5 即標記完成，未滿分自動保留於待複習池</p>
          </div>

          ${limits.isTrial ? `
            <div class="p-3 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-between gap-2 text-xs text-amber-950">
              <span><i class="fa-solid fa-lock text-amber-600 mr-1"></i> 試用模式開放體驗 ${limits.readingLimit} 組跨版本閱讀短文，輸入序號即可解鎖全部閱讀短文！</span>
              <button type="button" id="r-upgrade-btn" class="px-3 py-1 rounded-lg bg-cinnabar text-white font-black shrink-0 cursor-pointer">輸入序號</button>
            </div>
          ` : ""}

          <!-- 四大精簡下拉設定（自動記憶本機預設值） -->
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label for="r-filter-level" class="block text-xs font-black text-indigoInk mb-1.5">難度分級</label>
              <select id="r-filter-level" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-inkText cursor-pointer focus:outline-none focus:border-indigoInk">
                <option value="ALL" ${activeLevel === "ALL" ? "selected" : ""}>全部分級</option>
                ${IDIOM_LEVELS.map((lv) => `<option value="${lv.key}" ${activeLevel === lv.key ? "selected" : ""}>${lv.label}（${lv.key}）</option>`).join("")}
              </select>
            </div>

            <div>
              <label for="r-variant-select" class="block text-xs font-black text-indigoInk mb-1.5">文章版本</label>
              <select id="r-variant-select" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-inkText cursor-pointer focus:outline-none focus:border-indigoInk">
                <option value="graded" ${activeVariant === "graded" ? "selected" : ""}>📘 分級文章</option>
                <option value="article" ${activeVariant === "article" ? "selected" : ""}>📖 標準文章</option>
              </select>
            </div>

            <div>
              <label for="r-banksize-select" class="block text-xs font-black text-indigoInk mb-1.5">選詞庫難度</label>
              <select id="r-banksize-select" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-inkText cursor-pointer focus:outline-none focus:border-indigoInk">
                <option value="8" ${bankSize === 8 ? "selected" : ""}>🎯 8 選 5（含干擾）</option>
                <option value="5" ${bankSize === 5 ? "selected" : ""}>🌱 5 選 5（無干擾）</option>
              </select>
            </div>

            <div>
              <label for="r-mode-select" class="block text-xs font-black text-indigoInk mb-1.5">出題方式</label>
              <select id="r-mode-select" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-inkText cursor-pointer focus:outline-none focus:border-indigoInk">
                <option value="new" ${playMode === "new" ? "selected" : ""}>✨ 新篇挑戰（優先未滿分）</option>
                <option id="r-mode-imperfect-opt" value="imperfect" ${playMode === "imperfect" ? "selected" : ""}>📌 複習未滿分（0 篇）</option>
                <option value="pick" ${playMode === "pick" ? "selected" : ""}>📚 挑選指定組別</option>
              </select>
            </div>
          </div>

          <div id="r-picker-slot" class="hidden p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-200 flex flex-col sm:flex-row sm:items-center gap-2.5 text-xs">
            <label for="r-group-select" class="font-black text-indigoInk shrink-0">
              <i class="fa-solid fa-book-bookmark mr-1"></i>選擇篇目組別：
            </label>
            <select id="r-group-select" class="flex-1 bg-white border border-indigo-300 rounded-lg px-3 py-2 text-xs sm:text-sm font-bold text-inkText cursor-pointer"></select>
          </div>

          <!-- 各級完成進度概覽 -->
          <div id="r-level-progress-bar" class="grid grid-cols-2 sm:grid-cols-4 gap-2"></div>

          <!-- 底部操作列 -->
          <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span id="r-pool-info" class="text-xs font-bold text-cinnabar bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-xl">載入篇目中...</span>
            <button type="button" id="r-start-btn" class="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white font-black text-sm shadow transition cursor-pointer">
              <i class="fa-solid fa-book-open-reader mr-1.5"></i> 開始測驗
            </button>
          </div>
        </div>

        <!-- 閱讀作答與原地批改區 -->
        <div id="r-quiz-panel" class="hidden academy-card p-5 sm:p-7 space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-100">
            <button type="button" id="r-to-config-btn" class="px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-xs font-bold text-inkText cursor-pointer">
              <i class="fa-solid fa-sliders mr-1"></i> 返回設定
            </button>
            <div class="flex flex-wrap items-center gap-1.5">
              <span id="r-quiz-group-badge" class="px-2.5 py-1 rounded-full bg-indigoInk text-white text-xs font-black"></span>
              <span id="r-quiz-level-badge" class="px-2.5 py-1 rounded-full text-xs font-black border"></span>
              <span id="r-quiz-variant-badge" class="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-black"></span>
            </div>
            <button type="button" id="r-speak-essay" class="speak-btn px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigoInk text-xs font-bold cursor-pointer">
              <i class="fa-solid fa-volume-high mr-1"></i>朗讀短文
            </button>
          </div>

          <div id="r-essay-box" class="p-5 sm:p-6 rounded-2xl bg-paper border border-stone-200"></div>
          <div id="r-wordbank-box" class="space-y-4"></div>
          <div id="r-review-box" class="hidden space-y-4"></div>
        </div>
      </div>
    `;

    container.querySelector("#r-back-btn").onclick = () => { window.location.hash = "lobby"; };
    const upBtn = container.querySelector("#r-upgrade-btn");
    if (upBtn) upBtn.onclick = () => openUpgradeGate();

    const showConfigPanel = () => {
      try { window.speechSynthesis?.cancel(); } catch {}
      container.querySelector("#r-quiz-panel").classList.add("hidden");
      container.querySelector("#r-config-panel").classList.remove("hidden");
      refreshConfigUI();
    };
    container.querySelector("#r-to-config-btn").onclick = showConfigPanel;

    // 平行載入：極簡閱讀索引、獨立閱讀進度、成語索引（供 8 選 5 干擾詞與考後成語詳解連動）
    const [idxList, prog, bank] = await Promise.all([
      loadReadingIndex(db, { trialOnly: limits.isTrial, readingLimit: limits.readingLimit }),
      loadReadingProgress(uid, db),
      loadSharedIdiomBank(db, { trialOnly: limits.isTrial })
    ]);
    readingIndex = idxList;
    progressMap = prog;
    fullBank = bank;
    idiomByText = new Map(fullBank.map((it) => [it.Cidioms, it]));

    const getFilteredIndex = () =>
      activeLevel === "ALL"
        ? readingIndex
        : readingIndex.filter((x) => x.level === activeLevel);

    const refreshConfigUI = () => {
      const filtered = getFilteredIndex();
      const totalAll = readingIndex.length;
      const doneAll = readingIndex.filter((x) => isPassageCompleted(progressMap, x.groupId, activeVariant)).length;
      const doneFiltered = filtered.filter((x) => isPassageCompleted(progressMap, x.groupId, activeVariant)).length;
      const imperfectList = filtered.filter((x) => isPassageImperfect(progressMap, x.groupId, activeVariant));
      const vLabel = VARIANT_META[activeVariant]?.label || "分級文章";

      container.querySelector("#r-top-progress-pill").textContent = `${vLabel}・已滿分 ${doneAll} / ${totalAll} 篇`;
      const impOpt = container.querySelector("#r-mode-imperfect-opt");
      if (impOpt) impOpt.textContent = `📌 複習未滿分（${imperfectList.length} 篇）`;

      // 各級進度小卡
      const lvBar = container.querySelector("#r-level-progress-bar");
      lvBar.innerHTML = IDIOM_LEVELS.map((lv) => {
        const sub = readingIndex.filter((x) => x.level === lv.key);
        const subDone = sub.filter((x) => isPassageCompleted(progressMap, x.groupId, activeVariant)).length;
        const pct = sub.length > 0 ? Math.round((subDone / sub.length) * 100) : 0;
        return `
          <div class="p-2.5 rounded-xl bg-paper border border-stone-200 text-xs">
            <div class="flex items-center justify-between font-black">
              <span class="text-indigoInk">${lv.label}(${lv.key})</span>
              <span class="font-mono text-[11px] text-mutedText">${subDone}/${sub.length}</span>
            </div>
            <div class="w-full h-1.5 rounded-full bg-stone-200 mt-1.5 overflow-hidden">
              <div class="h-full ${lv.barClass}" style="width:${pct}%"></div>
            </div>
          </div>
        `;
      }).join("");

      // 指定組別下拉
      const pickerSlot = container.querySelector("#r-picker-slot");
      const groupSel = container.querySelector("#r-group-select");
      pickerSlot.classList.toggle("hidden", playMode !== "pick");
      if (playMode === "pick") {
        const prevVal = groupSel.value;
        groupSel.innerHTML = filtered.length > 0
          ? filtered.map((entry) => {
              const lv = getLevelMeta(entry.level);
              const best = getPassageBestScore(progressMap, entry.groupId, activeVariant);
              const statusTxt = best
                ? (best.completed ? "✓ 滿分" : `最高 ${best.best}/${best.total}`)
                : "未作答";
              return `<option value="${escapeHtml(entry.groupId)}">第 ${entry.groupNo} 組（${lv.label} ${entry.level}・${statusTxt}）</option>`;
            }).join("")
          : `<option value="">此難度暫無篇目</option>`;
        if (prevVal && filtered.some((x) => x.groupId === prevVal)) {
          groupSel.value = prevVal;
        }
      }

      // 底部資訊
      const poolInfo = container.querySelector("#r-pool-info");
      if (playMode === "imperfect") {
        poolInfo.textContent = imperfectList.length > 0
          ? `${vLabel}・待複習未滿分篇目：${imperfectList.length} 篇`
          : `${vLabel}・目前沒有未滿分篇目`;
      } else if (filtered.length === 0) {
        poolInfo.textContent = "目前難度暫無可用篇目，請改選「全部分級」";
      } else {
        const remaining = filtered.length - doneFiltered;
        poolInfo.textContent = remaining > 0
          ? `${vLabel}・可挑戰新篇：${remaining} 篇（已滿分 ${doneFiltered} / ${filtered.length}）`
          : `${vLabel}・此難度 ${filtered.length} 篇已全數滿分！（開考將隨機複習）`;
      }
    };

    const rLevelSel = container.querySelector("#r-filter-level");
    const rVariantSel = container.querySelector("#r-variant-select");
    const rBankSel = container.querySelector("#r-banksize-select");
    const rModeSel = container.querySelector("#r-mode-select");

    rLevelSel.onchange = () => {
      activeLevel = rLevelSel.value || "ALL";
      persistPrefs();
      refreshConfigUI();
    };
    rVariantSel.onchange = () => {
      activeVariant = rVariantSel.value === "article" ? "article" : "graded";
      persistPrefs();
      refreshConfigUI();
    };
    rBankSel.onchange = () => {
      bankSize = Number(rBankSel.value) === 5 ? 5 : 8;
      persistPrefs();
    };
    rModeSel.onchange = () => {
      playMode = rModeSel.value || "new";
      persistPrefs();
      refreshConfigUI();
    };
    refreshConfigUI();

    // ==================== 放大完整成語詳解視窗（考後點成語開啟） ====================
    const openIdiomDetailModal = async (idiomText) => {
      const baseMatch = idiomByText.get(idiomText);
      if (!baseMatch) {
        window.showToast?.(`「${idiomText}」目前尚未收錄於成語圖鑑中`, "info");
        return;
      }
      const [enriched] = await fetchIdiomDetailsOnDemand(db, [baseMatch]);

      document.getElementById("r-idiom-detail-modal")?.remove();
      const overlay = document.createElement("div");
      overlay.id = "r-idiom-detail-modal";
      overlay.className = "fixed inset-0 z-50 bg-inkText/65 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in";

      let modalExp = activeExpSource;
      let modalSen = activeSentenceTier;

      const renderModal = () => {
        overlay.innerHTML = `
          <div class="bg-white rounded-3xl max-w-2xl w-full max-h-[88vh] overflow-y-auto p-5 sm:p-6 shadow-2xl border-2 border-indigoInk/20 space-y-4" onclick="event.stopPropagation()">
            <div class="flex items-center justify-between gap-2 pb-2 border-b border-stone-100">
              <div class="font-serif font-black text-lg text-indigoInk">成語完整詳解・${escapeHtml(enriched.Cidioms)}</div>
              <button type="button" id="r-modal-close" class="w-9 h-9 rounded-xl bg-stone-100 hover:bg-stone-200 text-inkText font-black cursor-pointer">✕</button>
            </div>
            <div id="r-modal-card-slot">${renderIdiomDetailCardHtml(enriched, modalExp, "reading", modalSen)}</div>
            <div class="flex justify-end">
              <button type="button" id="r-modal-ok" class="px-6 py-2.5 rounded-xl bg-indigoInk hover:bg-indigoLight text-white text-sm font-black cursor-pointer">關閉詳解</button>
            </div>
          </div>
        `;
        overlay.querySelector("#r-modal-close").onclick = () => overlay.remove();
        overlay.querySelector("#r-modal-ok").onclick = () => overlay.remove();
        overlay.querySelectorAll("[data-speak]").forEach((b) => {
          b.onclick = () => speakZhTW(b.getAttribute("data-speak"), {
            zhuyin: b.getAttribute("data-zhuyin") || enriched.注音,
            idiom: b.getAttribute("data-idiom") || enriched.Cidioms
          });
        });
        overlay.querySelectorAll("[data-exp-switch]").forEach((b) => {
          b.onclick = () => {
            modalExp = b.getAttribute("data-exp-switch");
            activeExpSource = modalExp;
            renderModal();
          };
        });
        overlay.querySelectorAll("[data-sen-tier]").forEach((b) => {
          b.onclick = () => {
            modalSen = b.getAttribute("data-sen-tier");
            activeSentenceTier = modalSen;
            renderModal();
          };
        });
      };

      overlay.onclick = () => overlay.remove();
      renderModal();
      document.body.appendChild(overlay);
      speakZhTW(enriched.Cidioms, { zhuyin: enriched.注音, idiom: enriched.Cidioms, silentIfMuted: true });
    };

    // ==================== 挑選下一篇待考篇目 ====================
    const pickEntryByMode = (excludeGroupId = null) => {
      const filtered = getFilteredIndex();
      if (filtered.length === 0) return null;

      if (playMode === "pick") {
        const selId = container.querySelector("#r-group-select")?.value;
        return filtered.find((x) => x.groupId === selId) || filtered[0];
      }

      if (playMode === "imperfect") {
        const list = filtered.filter((x) => isPassageImperfect(progressMap, x.groupId, activeVariant));
        if (list.length === 0) return null;
        const nonSelf = excludeGroupId && list.length > 1 ? list.filter((x) => x.groupId !== excludeGroupId) : list;
        return nonSelf[Math.floor(Math.random() * nonSelf.length)];
      }

      // 新篇挑戰：優先從「尚未滿分」池抽；全滿分時隨機複習
      const unfinished = filtered.filter((x) => !isPassageCompleted(progressMap, x.groupId, activeVariant));
      const pool = unfinished.length > 0 ? unfinished : filtered;
      const nonSelf = excludeGroupId && pool.length > 1 ? pool.filter((x) => x.groupId !== excludeGroupId) : pool;
      return nonSelf[Math.floor(Math.random() * nonSelf.length)];
    };

    // ==================== 建立選詞庫（5 選 5 或 8 選 5） ====================
    const buildWordBank = (blanks, level) => {
      const answerWords = blanks.map((b) => b.answer);
      const usedSet = new Set(answerWords);
      const distractors = [];
      const needDistractors = bankSize > 5 ? Math.max(0, bankSize - answerWords.length) : 0;

      if (needDistractors > 0) {
        const sameLv = fullBank
          .filter((it) => it.Cidioms && it.Level === level && !usedSet.has(it.Cidioms))
          .sort(() => Math.random() - 0.5);
        for (const it of sameLv) {
          if (distractors.length >= needDistractors) break;
          distractors.push(it.Cidioms);
          usedSet.add(it.Cidioms);
        }
        if (distractors.length < needDistractors) {
          const anyLv = fullBank
            .filter((it) => it.Cidioms && !usedSet.has(it.Cidioms))
            .sort(() => Math.random() - 0.5);
          for (const it of anyLv) {
            if (distractors.length >= needDistractors) break;
            distractors.push(it.Cidioms);
            usedSet.add(it.Cidioms);
          }
        }
      }

      return [...answerWords, ...distractors]
        .sort(() => Math.random() - 0.5)
        .map((text, idx) => ({ id: idx, text, used: false }));
    };

    // ==================== 開啟並渲染指定篇目 ====================
    const openPassage = async (indexEntry, variant = activeVariant) => {
      if (!indexEntry) return;
      const passage = await fetchReadingPassageById(db, indexEntry);
      if (!passage) {
        window.showToast?.("無法載入此閱讀篇目，請確認網路或稍後再試。", "error");
        return;
      }

      // 若指定版本為空，自動改用另一版本
      let useVariant = variant;
      let rawText = useVariant === "article" ? passage.article : passage.gradedArticle;
      if (!rawText) {
        useVariant = useVariant === "article" ? "graded" : "article";
        rawText = useVariant === "article" ? passage.article : passage.gradedArticle;
      }

      const built = buildPassageBlanks(rawText, passage.idioms);
      if (built.blanks.length === 0) {
        window.showToast?.("此篇目暫無可挖空的成語，已略過。", "warn");
        return;
      }

      currentIndexEntry = indexEntry;
      currentPassage = passage;
      currentVariant = useVariant;
      parsedBlanks = built;
      wordBank = buildWordBank(built.blanks, passage.level);
      filledAnswers = built.blanks.map(() => null);
      activeBlankIdx = 0;
      graded = false;

      const lvMeta = getLevelMeta(passage.level);
      container.querySelector("#r-quiz-group-badge").textContent = `第 ${passage.groupNo} 組`;
      const lvBadge = container.querySelector("#r-quiz-level-badge");
      lvBadge.textContent = `${lvMeta.label}(${passage.level})`;
      lvBadge.className = `px-2.5 py-1 rounded-full text-xs font-black border ${lvMeta.badgeClass}`;
      container.querySelector("#r-quiz-variant-badge").textContent = VARIANT_META[useVariant].label;

      container.querySelector("#r-config-panel").classList.add("hidden");
      container.querySelector("#r-quiz-panel").classList.remove("hidden");
      container.querySelector("#r-review-box").classList.add("hidden");
      container.querySelector("#r-wordbank-box").classList.remove("hidden");

      container.querySelector("#r-speak-essay").onclick = () => {
        if (graded) {
          speakZhTW(parsedBlanks.fullText);
        } else {
          const spoken = parsedBlanks.segments
            .map((seg) => (seg.type === "text" ? seg.text : `第${seg.num}格`))
            .join("");
          speakZhTW(spoken);
        }
      };

      renderInteractiveQuiz();
    };

    const renderInteractiveQuiz = () => {
      const essayBox = container.querySelector("#r-essay-box");
      const wbBox = container.querySelector("#r-wordbank-box");

      // 1. 渲染文章與可點擊空格
      const htmlParts = parsedBlanks.segments.map((seg) => {
        if (seg.type === "text") return escapeHtml(seg.text);
        const filled = filledAnswers[seg.blankIdx];
        const isActive = seg.blankIdx === activeBlankIdx;

        if (filled) {
          return `<button type="button" data-blank-idx="${seg.blankIdx}" title="點擊可退回詞庫" class="inline-flex items-center gap-1 px-2.5 py-0.5 mx-1 my-0.5 rounded-xl border-2 font-serif font-black text-base sm:text-lg align-baseline transition cursor-pointer ${
            isActive
              ? "bg-indigoInk text-white border-cinnabar ring-2 ring-cinnabar/30 shadow-sm"
              : "bg-indigoInk text-white border-indigoInk hover:bg-indigoLight shadow-sm"
          }"><span class="text-[11px] font-sans opacity-80">(${seg.num})</span><span>${escapeHtml(filled.text)}</span></button>`;
        }

        return `<button type="button" data-blank-idx="${seg.blankIdx}" class="inline-flex items-center justify-center min-w-[78px] px-3 py-0.5 mx-1 my-0.5 rounded-xl border-2 border-dashed font-black text-sm sm:text-base align-baseline transition cursor-pointer ${
          isActive
            ? "bg-amber-100 border-cinnabar text-cinnabar ring-2 ring-cinnabar/25 shadow-sm"
            : "bg-white border-stone-300 text-mutedText hover:border-indigoInk hover:text-indigoInk"
        }">（ ${seg.num} ）</button>`;
      }).join("");

      essayBox.innerHTML = `
        <div class="ui-reading-text text-inkText whitespace-pre-line font-medium">${htmlParts}</div>
      `;

      // 2. 渲染固定位置選詞庫（已用原地變灰不動）
      const filledCount = filledAnswers.filter(Boolean).length;
      const totalBlanks = parsedBlanks.blanks.length;

      wbBox.innerHTML = `
        <div class="space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="font-black text-indigoInk">
              <i class="fa-solid fa-hand-pointer mr-1 text-cinnabar"></i>
              點選成語填入亮框空格（共 ${wordBank.length} 選 ${totalBlanks}，點擊已填空格可退回）
            </span>
            <span class="font-mono font-bold text-mutedText">已填 ${filledCount} / ${totalBlanks} 格</span>
          </div>
          <div id="r-wordbank-grid" class="grid ${wordBank.length <= 5 ? "grid-cols-2 sm:grid-cols-5" : "grid-cols-2 sm:grid-cols-4"} gap-2.5">
            ${wordBank.map((w) => `
              <button type="button" data-word-id="${w.id}" ${w.used ? "disabled" : ""} class="px-3 py-3 rounded-2xl border-2 font-serif text-base sm:text-lg font-black text-center transition ${
                w.used
                  ? "bg-stone-100 border-stone-200 text-stone-300 cursor-not-allowed"
                  : "bg-white border-stone-300 hover:border-indigoInk hover:bg-indigo-50/40 text-inkText shadow-sm cursor-pointer"
              }">${escapeHtml(w.text)}</button>
            `).join("")}
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button type="button" id="r-clear-btn" class="px-5 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs sm:text-sm font-bold text-inkText cursor-pointer">
            全部清空
          </button>
          <button type="button" id="r-submit-btn" class="px-8 py-3 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white font-black text-sm shadow cursor-pointer">
            <i class="fa-solid fa-check-double mr-1.5"></i> 交卷批改
          </button>
        </div>
      `;

      // 點擊文章空格：若已填則退回並聚焦該格；若空則聚焦該格
      essayBox.querySelectorAll("[data-blank-idx]").forEach((btn) => {
        btn.onclick = () => {
          if (graded) return;
          const idx = Number(btn.getAttribute("data-blank-idx"));
          const prev = filledAnswers[idx];
          if (prev) {
            window.SoundFX?.playFlip();
            const w = wordBank.find((x) => x.id === prev.wordId);
            if (w) w.used = false;
            filledAnswers[idx] = null;
          } else {
            window.SoundFX?.playTap();
          }
          activeBlankIdx = idx;
          renderInteractiveQuiz();
        };
      });

      // 點擊選詞庫成語卡：填入目前焦點格（若焦點格已填則找第一個空格）
      wbBox.querySelectorAll("[data-word-id]").forEach((btn) => {
        btn.onclick = () => {
          if (graded) return;
          const wid = Number(btn.getAttribute("data-word-id"));
          const word = wordBank.find((x) => x.id === wid);
          if (!word || word.used) return;

          let targetIdx = activeBlankIdx;
          if (targetIdx < 0 || targetIdx >= filledAnswers.length || filledAnswers[targetIdx]) {
            targetIdx = filledAnswers.findIndex((x) => !x);
          }
          if (targetIdx < 0) return;

          window.SoundFX?.playTap();
          word.used = true;
          filledAnswers[targetIdx] = { text: word.text, wordId: word.id };

          // 自動移至下一個空格
          const nextEmpty = filledAnswers.findIndex((x, i) => !x && i > targetIdx);
          const wrapEmpty = nextEmpty >= 0 ? nextEmpty : filledAnswers.findIndex((x) => !x);
          activeBlankIdx = wrapEmpty >= 0 ? wrapEmpty : targetIdx;
          renderInteractiveQuiz();
        };
      });

      wbBox.querySelector("#r-clear-btn").onclick = () => {
        if (graded) return;
        window.SoundFX?.playFlip();
        filledAnswers = parsedBlanks.blanks.map(() => null);
        wordBank.forEach((w) => { w.used = false; });
        activeBlankIdx = 0;
        renderInteractiveQuiz();
      };

      wbBox.querySelector("#r-submit-btn").onclick = () => gradeCurrentPassage();
    };

    // ==================== 交卷原地批改＋成語詳解卡＋無縫續玩 ====================
    const gradeCurrentPassage = async () => {
      if (graded) return;
      const missingIdx = filledAnswers.findIndex((x) => !x);
      if (missingIdx >= 0) {
        activeBlankIdx = missingIdx;
        renderInteractiveQuiz();
        window.showToast?.(`還有第 (${missingIdx + 1}) 格尚未填入成語喔！`, "warn");
        return;
      }

      graded = true;
      let okCount = 0;
      const results = parsedBlanks.blanks.map((b, idx) => {
        const userAns = filledAnswers[idx]?.text || "";
        const isCorrect = userAns === b.answer;
        if (isCorrect) okCount += 1;
        return { ...b, userAns, isCorrect };
      });

      const total = parsedBlanks.blanks.length;
      const isFullMarks = okCount >= total;
      if (isFullMarks) window.SoundFX?.playVictory();
      else if (okCount > 0) window.SoundFX?.playCoin();
      else window.SoundFX?.playWrong();

      // 1. 記錄閱讀獨立進度 & 計算積點
      const [progEntry, reward] = await Promise.all([
        recordReadingAttempt(uid, db, progressMap, currentPassage.groupId, currentVariant, okCount, total),
        store
          ? store.recordQuizSession("reading", {
              correctCount: okCount,
              totalCount: total,
              level: currentPassage.level
            })
          : Promise.resolve(null)
      ]);

      // 更新頂部進度徽章
      const doneAll = readingIndex.filter((x) => isPassageCompleted(progressMap, x.groupId, activeVariant)).length;
      container.querySelector("#r-top-progress-pill").textContent =
        `${VARIANT_META[activeVariant].label}・已滿分 ${doneAll} / ${readingIndex.length} 篇`;

      // 2. 文章原地批改標色
      const essayBox = container.querySelector("#r-essay-box");
      const gradedHtml = parsedBlanks.segments.map((seg) => {
        if (seg.type === "text") return escapeHtml(seg.text);
        const r = results[seg.blankIdx];
        if (r.isCorrect) {
          return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 mx-1 my-0.5 rounded-xl bg-emerald-100 border-2 border-emerald-500 text-emerald-900 font-serif font-black text-base sm:text-lg align-baseline">
            <i class="fa-solid fa-check text-xs text-emerald-600"></i>
            <span>${escapeHtml(r.answer)}</span>
          </span>`;
        }
        return `<span class="inline-flex items-center flex-wrap gap-1 px-2.5 py-0.5 mx-1 my-0.5 rounded-xl bg-rose-50 border-2 border-cinnabar text-cinnabar font-serif font-black text-sm sm:text-base align-baseline">
          <span class="line-through opacity-75">${escapeHtml(r.userAns)}</span>
          <i class="fa-solid fa-arrow-right text-[11px]"></i>
          <span class="text-emerald-800 bg-emerald-100 px-1.5 rounded">${escapeHtml(r.answer)}</span>
        </span>`;
      }).join("");

      essayBox.innerHTML = `
        <div class="ui-reading-text text-inkText whitespace-pre-line font-medium">${gradedHtml}</div>
      `;

      // 隱藏選詞庫、顯示批改與成語詳解區
      container.querySelector("#r-wordbank-box").classList.add("hidden");
      const reviewBox = container.querySelector("#r-review-box");
      reviewBox.classList.remove("hidden");

      // 按需單筆抓這 5 則成語的基本釋義與注音（不整庫載入）
      const matchedItems = results.map((r) => idiomByText.get(r.answer)).filter(Boolean);
      const hydratedList = await fetchIdiomBasicsOnDemand(db, matchedItems);
      const hydratedMap = new Map(hydratedList.map((it) => [it.Cidioms, it]));

      const otherVariant = currentVariant === "graded" ? "article" : "graded";
      const hasOtherVariant = Boolean(otherVariant === "article" ? currentPassage.article : currentPassage.gradedArticle);
      const otherVariantLabel = VARIANT_META[otherVariant].label;

      const earnedNow = reward ? (reward.earnedTodayAfter ?? (reward.alreadyEarnedToday + reward.grantedPoints)) : 0;
      const capNow = reward ? reward.dailyCap : 120;
      const ptsBadge = reward
        ? (reward.grantedPoints > 0
            ? `<span class="px-3 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-xs sm:text-sm font-black">+${reward.grantedPoints} 點（今日 ${earnedNow}/${capNow}${reward.capped ? "・已達上限" : ""}）</span>`
            : !reward.passedAccuracy
              ? `<span class="px-3 py-1 rounded-full bg-stone-100 text-mutedText text-xs font-bold">需達 ${reward.minAccuracy}% 正確率才給點（今日 ${earnedNow}/${capNow}）</span>`
              : (reward.capped || (capNow > 0 && earnedNow >= capNow))
                ? `<span class="px-3 py-1 rounded-full bg-rose-50 border border-rose-200 text-cinnabar text-xs font-bold">已達今日點數上限（${earnedNow}/${capNow}）</span>`
                : `<span class="px-3 py-1 rounded-full bg-stone-100 text-mutedText text-xs font-bold">+0 點（今日 ${earnedNow}/${capNow}）</span>`)
        : "";

      reviewBox.innerHTML = `
        <!-- 成績結算橫幅 -->
        <div class="p-4 sm:p-5 rounded-2xl border-2 flex flex-wrap items-center justify-between gap-3 ${
          isFullMarks
            ? "bg-emerald-50/90 border-emerald-500 text-emerald-900"
            : "bg-amber-50/90 border-amber-400 text-amber-950"
        }">
          <div class="space-y-0.5">
            <div class="font-serif font-black text-lg sm:text-xl flex items-center gap-2">
              <span>${isFullMarks ? "🎉 滿分通關！" : "📝 批改完成！"}</span>
              <span>答對 ${okCount} / ${total} 格</span>
            </div>
            <p class="text-xs font-bold opacity-85">
              ${isFullMarks
                ? "本篇已標記為滿分完成，之後新篇挑戰將優先出未完成篇目！"
                : `目前本篇最高紀錄 ${progEntry.best} / ${progEntry.total} 格，尚未滿分，已保留於「📌 複習未滿分篇目」清單。`}
            </p>
          </div>
          <div class="flex items-center gap-2">${ptsBadge}</div>
        </div>

        <!-- 本篇成語快速複習與詳解列 -->
        <div class="space-y-2.5">
          <div class="flex items-center justify-between">
            <h4 class="font-serif font-black text-base text-indigoInk">本篇成語複習（點擊「詳解」看完整解釋與例句）</h4>
          </div>
          <div class="grid grid-cols-1 gap-2.5">
            ${results.map((r) => {
              const info = hydratedMap.get(r.answer);
              const expText = info ? resolveIdiomExplanation(info, activeExpSource).text : "";
              return `
                <div class="p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                  r.isCorrect ? "bg-emerald-50/40 border-emerald-200" : "bg-rose-50/50 border-rose-200"
                }">
                  <div class="min-w-0 space-y-1 flex-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="px-2 py-0.5 rounded-md text-xs font-black ${
                        r.isCorrect ? "bg-emerald-600 text-white" : "bg-cinnabar text-white"
                      }">(${r.num}) ${r.isCorrect ? "✓ 正確" : "✗ 答錯"}</span>
                      <span class="font-serif font-black text-lg text-indigoInk">${escapeHtml(r.answer)}</span>
                      ${info?.注音 ? `<span class="text-xs font-bold text-mutedText">${escapeHtml(info.注音)}</span>` : ""}
                      ${!r.isCorrect ? `<span class="text-xs font-bold text-cinnabar">（你選：${escapeHtml(r.userAns)}）</span>` : ""}
                    </div>
                    ${expText ? `<p class="text-xs sm:text-sm text-inkText/90 leading-relaxed">${escapeHtml(expText)}</p>` : ""}
                  </div>
                  <div class="flex items-center gap-2 shrink-0">
                    <button type="button" data-rev-speak="${escapeHtml(r.answer)}" data-rev-zy="${escapeHtml(info?.注音 || "")}" class="speak-btn px-3 py-1.5 rounded-xl bg-white border border-stone-300 hover:bg-indigo-50 text-indigoInk text-xs font-bold cursor-pointer">
                      <i class="fa-solid fa-volume-high mr-1"></i>發音
                    </button>
                    ${info ? `
                      <button type="button" data-rev-detail="${escapeHtml(r.answer)}" class="px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-xs font-black cursor-pointer">
                        <i class="fa-solid fa-magnifying-glass-plus mr-1"></i>詳解
                      </button>
                    ` : ""}
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        </div>

        <!-- 底部無縫續玩操作列 -->
        <div class="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-stone-100">
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" id="r-back-config-btn" class="px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs sm:text-sm font-bold text-inkText cursor-pointer">
              返回設定
            </button>
            <button type="button" id="r-retry-btn" class="px-4 py-2.5 rounded-xl bg-white border border-stone-300 hover:bg-stone-50 text-xs sm:text-sm font-bold text-inkText cursor-pointer">
              <i class="fa-solid fa-rotate-right mr-1"></i>重做本篇
            </button>
            ${hasOtherVariant ? `
              <button type="button" id="r-switch-variant-btn" class="px-4 py-2.5 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-xs sm:text-sm font-black cursor-pointer">
                <i class="fa-solid fa-shuffle mr-1"></i>同組換「${otherVariantLabel}」
              </button>
            ` : ""}
          </div>
          <button type="button" id="r-next-passage-btn" class="px-6 py-3 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white font-black text-sm shadow cursor-pointer">
            下一篇 <i class="fa-solid fa-arrow-right ml-1"></i>
          </button>
        </div>
      `;

      reviewBox.querySelectorAll("[data-rev-speak]").forEach((b) => {
        b.onclick = () => speakZhTW(b.getAttribute("data-rev-speak"), {
          zhuyin: b.getAttribute("data-rev-zy"),
          idiom: b.getAttribute("data-rev-speak")
        });
      });
      reviewBox.querySelectorAll("[data-rev-detail]").forEach((b) => {
        b.onclick = () => openIdiomDetailModal(b.getAttribute("data-rev-detail"));
      });
      reviewBox.querySelector("#r-back-config-btn").onclick = showConfigPanel;
      reviewBox.querySelector("#r-retry-btn").onclick = () => openPassage(currentIndexEntry, currentVariant);
      const swBtn = reviewBox.querySelector("#r-switch-variant-btn");
      if (swBtn) {
        swBtn.onclick = () => openPassage(currentIndexEntry, otherVariant);
      }
      reviewBox.querySelector("#r-next-passage-btn").onclick = () => {
        const nextEntry = pickEntryByMode(currentPassage.groupId);
        if (!nextEntry) {
          window.showToast?.("此篩選條件下已無其他待練篇目！", "info");
          showConfigPanel();
          return;
        }
        openPassage(nextEntry, activeVariant);
      };
    };

    // 開始測驗按鈕
    container.querySelector("#r-start-btn").onclick = () => {
      const entry = pickEntryByMode();
      if (!entry) {
        window.showToast?.(
          playMode === "imperfect"
            ? "目前沒有未滿分的篇目，太棒了！請選擇「✨ 新篇挑戰」開始練習。"
            : "目前難度暫無可用篇目，請改選「全部分級」。",
          "info"
        );
        return;
      }
      openPassage(entry, activeVariant);
    };
  },

  destroy: function () {
    document.getElementById("r-idiom-detail-modal")?.remove();
    try { window.speechSynthesis?.cancel(); } catch {}
  }
};
