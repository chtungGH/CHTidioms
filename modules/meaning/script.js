// modules/meaning/script.js
// 模式 1：核心釋義選擇（精簡設定：保留難度、測驗方向、批次複習、4種解釋；測驗中支援機動一鍵切換簡單版與依注音發音）

import {
  IDIOM_LEVELS,
  getFirebaseDb,
  getLevelMeta,
  resolveIdiomExplanation,
  speakZhTW,
  escapeHtml
} from "../../assets/js/firebaseConfig.js";
import { isTrialMode, openUpgradeGate } from "../../assets/js/accessGate.js";
import {
  SYSTEM_LIBRARY_ID,
  loadSharedIdiomBank,
  loadIdiomMasteryState,
  fetchIdiomBasicsOnDemand,
  fetchIdiomDetailsOnDemand,
  sanitizeCustomLibraries,
  saveMasteryConfig,
  getLibraryMeta,
  listQuizLibraryOptions,
  buildQuizPool,
  recordIdiomAttempt,
  setIdiomExcluded,
  confirmCommitMasteredModal,
  commitIdiomsToMasteredBank,
  getCorrectCount,
  isInMasteredBank,
  filterIdiomsByCriteria
} from "../../assets/js/idiomMastery.js";
import {
  POOL_RECOGNITION,
  loadWrongBook,
  recordWrongIdiom,
  removeWrongIdioms,
  getWrongPoolCount,
  getWrongPoolIdioms,
  showWrongReviewModal
} from "../../assets/js/wrongBook.js";
import {
  renderExpSourceSelectHtml,
  renderSimpleExpToggleHtml,
  renderIdiomDetailCardHtml
} from "../../assets/js/expSelectorUI.js";
import { showQuizResultModal } from "../../assets/js/quizResultModal.js";

const MEANING_PREFS_PREFIX = "chtidiom_meaning_prefs_v1_";

function loadMeaningPrefs(uid, fallbackExp = "exp1") {
  const defaults = {
    level: "ALL",
    expSource: fallbackExp || "exp1",
    direction: "idiom-exp",
    countMode: "10"
  };
  try {
    const raw = localStorage.getItem(`${MEANING_PREFS_PREFIX}${uid || "50TEST"}`);
    if (!raw) return defaults;
    const p = JSON.parse(raw);
    if (!p || typeof p !== "object") return defaults;
    return {
      level: ["ALL", "Lv1", "Lv2", "Lv3", "Lv4"].includes(p.level) ? p.level : defaults.level,
      expSource: ["exp1", "exp2", "exp3", "exp4"].includes(p.expSource) ? p.expSource : defaults.expSource,
      direction: ["idiom-exp", "exp-idiom"].includes(p.direction) ? p.direction : defaults.direction,
      countMode: ["10", "20", "infinite", "wrong"].includes(p.countMode) ? p.countMode : defaults.countMode
    };
  } catch {
    return defaults;
  }
}

function saveMeaningPrefs(uid, prefs) {
  try {
    localStorage.setItem(`${MEANING_PREFS_PREFIX}${uid || "50TEST"}`, JSON.stringify(prefs));
  } catch {}
}

export default {
  id: "meaning",

  init: async function (container) {
    const db = getFirebaseDb();
    const store = window.UserStore;
    const trial = isTrialMode();
    const uid = store?.getState?.()?.userId || "50TEST";

    let fullBank = [];
    let masteryByLibrary = {};
    let masteryConfig = null;
    let activeQuizLibraryId = SYSTEM_LIBRARY_ID;
    let wrongBook = null;
    const savedPrefs = loadMeaningPrefs(uid, store?.getDefaultExpSource?.() || "exp1");
    let selectedLevel = savedPrefs.level;
    let currentExpSource = savedPrefs.expSource;
    let prevNonSimpleExp = currentExpSource === "exp1" ? "exp2" : currentExpSource;
    let direction = savedPrefs.direction; // "idiom-exp" | "exp-idiom"
    let countMode = savedPrefs.countMode; // "10" | "20" | "infinite" | "wrong"
    let activeSentenceTier = store?.getDefaultSentenceTier?.() || "low";

    const persistPrefs = () => {
      saveMeaningPrefs(uid, {
        level: selectedLevel,
        expSource: currentExpSource,
        direction,
        countMode
      });
    };

    let quizList = [];
    let currentIdx = 0;
    let correctCount = 0;
    let wrongCount = 0;
    let lives = 3;
    let isInfinite = false;
    let isWrongMode = false;
    let answered = false;
    let selectedOptId = null;
    let autoNextTimer = null;
    let currentOptions = [];
    let wrongReviewCorrectItems = [];
    let roundTestedItems = [];

    const clearAutoNextTimer = () => {
      if (autoNextTimer) {
        clearTimeout(autoNextTimer);
        autoNextTimer = null;
      }
    };

    container.innerHTML = `
      <div class="space-y-4 animate-fade-in">
        <!-- 頂部控制列 -->
        <div class="academy-card p-4 flex flex-wrap items-center justify-between gap-3">
          <button type="button" id="m-back-btn" class="px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs font-bold text-inkText cursor-pointer">
            <i class="fa-solid fa-arrow-left mr-1"></i> 返回測驗大廳
          </button>
          <div class="font-serif font-black text-base text-indigoInk" id="m-header-title">核心釋義選擇・載入題庫中...</div>
          <div class="flex flex-wrap items-center gap-2 text-xs font-bold">
            ${store?.renderDailyCapPillHtml?.("meaning") || ""}
            <span id="m-lives" class="hidden text-base tracking-widest">❤️❤️❤️</span>
            <span class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700">✓ <span id="m-stat-ok">0</span></span>
            <span class="px-2.5 py-1 rounded-lg bg-rose-50 text-cinnabar">✗ <span id="m-stat-err">0</span></span>
          </div>
        </div>

        <!-- 精簡設定面板（4 欄對齊下拉＋本機自動記憶） -->
        <div id="m-config-panel" class="academy-card p-5 sm:p-7 space-y-5">
          <div class="pb-3 border-b border-stone-100">
            <h2 class="font-serif ui-section-title font-black text-indigoInk">核心釋義選擇設定</h2>
            <p class="ui-desc text-mutedText mt-0.5">選擇難度、解釋版本、測驗方向與題數即可開練，測驗中可隨時一鍵切換淺白解釋</p>
          </div>

          ${trial ? `
            <div class="p-3 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-between gap-2 text-xs text-amber-950">
              <span><i class="fa-solid fa-lock text-amber-600 mr-1"></i> 試用模式開放固定 50 則涵蓋初～高級精選成語；開通序號可解鎖完整題庫。</span>
              <button type="button" id="m-upgrade-btn" class="px-3 py-1 rounded-lg bg-cinnabar text-white font-black shrink-0 cursor-pointer">輸入序號</button>
            </div>
          ` : ""}

          <!-- 四大精簡下拉設定（自動記憶本機預設值） -->
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label for="m-filter-level" class="block text-xs font-black text-indigoInk mb-1.5">難度分級</label>
              <select id="m-filter-level" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-inkText cursor-pointer focus:outline-none focus:border-indigoInk">
                <option value="ALL" ${selectedLevel === "ALL" ? "selected" : ""}>全部分級</option>
                ${IDIOM_LEVELS.map((lv) => `<option value="${lv.key}" ${selectedLevel === lv.key ? "selected" : ""}>${lv.label}（${lv.key}）</option>`).join("")}
              </select>
            </div>

            <div>
              <label for="m-exp-select" class="block text-xs font-black text-indigoInk mb-1.5">解釋版本</label>
              ${renderExpSourceSelectHtml("m-exp-select", currentExpSource, { className: "w-full bg-paper border border-stone-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-inkText cursor-pointer focus:outline-none focus:border-indigoInk" })}
            </div>

            <div>
              <label for="m-dir-select" class="block text-xs font-black text-indigoInk mb-1.5">測驗方向</label>
              <select id="m-dir-select" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-inkText cursor-pointer focus:outline-none focus:border-indigoInk">
                <option value="idiom-exp" ${direction === "idiom-exp" ? "selected" : ""}>看成語（含注音）→ 選釋義</option>
                <option value="exp-idiom" ${direction === "exp-idiom" ? "selected" : ""}>看釋義 → 選對應成語</option>
              </select>
            </div>

            <div>
              <label for="m-count-select" class="block text-xs font-black text-indigoInk mb-1.5">題數與挑戰模式</label>
              <select id="m-count-select" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-inkText cursor-pointer focus:outline-none focus:border-indigoInk">
                <option value="10" ${countMode === "10" ? "selected" : ""}>10 題特訓</option>
                <option value="20" ${countMode === "20" ? "selected" : ""}>20 題挑戰</option>
                <option value="infinite" ${countMode === "infinite" ? "selected" : ""}>❤️ 無限三條命</option>
                <option id="m-count-wrong-opt" value="wrong" ${countMode === "wrong" ? "selected" : ""}>📌 錯題複習（0 題）</option>
              </select>
            </div>
          </div>

          <!-- 出題題庫選擇（全系統題庫 或 自訂個人題庫） -->
          <div class="p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
            <div class="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              <label for="m-library-select" class="font-black text-indigoInk shrink-0">
                <i class="fa-solid fa-layer-group mr-1"></i>出題題庫：
              </label>
              <select id="m-library-select" class="flex-1 min-w-[200px] max-w-md bg-white border border-indigo-300 rounded-lg px-3 py-2 text-xs sm:text-sm font-bold text-indigoInk cursor-pointer"></select>
            </div>
            <div class="flex items-center justify-between sm:justify-end gap-3 shrink-0">
              <span id="m-lib-info" class="font-mono text-[11px] font-bold text-indigoInk">--</span>
              <a href="#profile" class="text-xs font-bold text-indigoInk hover:underline shrink-0">
                <i class="fa-solid fa-sliders mr-0.5"></i>題庫設定
              </a>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3 pt-2">
            <span id="m-pool-count" class="text-xs font-bold text-indigoInk bg-indigo-50 px-3 py-1.5 rounded-xl border border-indigo-200">
              可出題：載入中...
            </span>
            <button type="button" id="m-start-btn" class="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-indigoInk hover:bg-indigoLight text-white font-black text-sm shadow transition cursor-pointer">
              <i class="fa-solid fa-play mr-1.5"></i> 開始測驗
            </button>
          </div>
        </div>

        <!-- 測驗進行區 -->
        <div id="m-quiz-panel" class="hidden academy-card p-5 sm:p-7 space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-100">
            <span id="m-progress-badge" class="px-3 py-1 rounded-full bg-indigoInk text-white text-xs font-black">第 1 / 10 題</span>
            <div class="flex flex-wrap items-center gap-2">
              <span id="m-simple-toggle-slot">${renderSimpleExpToggleHtml("m-simple-toggle", currentExpSource, prevNonSimpleExp)}</span>
            </div>
          </div>

          <div id="m-question-area" class="space-y-4"></div>
          <div id="m-feedback-area" class="hidden space-y-3"></div>
        </div>
      </div>
    `;

    container.querySelector("#m-back-btn").onclick = () => { window.location.hash = "lobby"; };
    const upBtn = container.querySelector("#m-upgrade-btn");
    if (upBtn) upBtn.onclick = () => openUpgradeGate();

    const levelSel = container.querySelector("#m-filter-level");
    const expSelect = container.querySelector("#m-exp-select");
    const dirSel = container.querySelector("#m-dir-select");
    const countSel = container.querySelector("#m-count-select");

    const bindSimpleToggleBtn = () => {
      const slot = container.querySelector("#m-simple-toggle-slot");
      if (!slot) return;
      slot.innerHTML = renderSimpleExpToggleHtml("m-simple-toggle", currentExpSource, prevNonSimpleExp);
      const btn = slot.querySelector("#m-simple-toggle");
      if (btn) {
        btn.onclick = () => {
          const next = currentExpSource === "exp1" ? prevNonSimpleExp : "exp1";
          syncExpSource(next);
        };
      }
    };

    const syncExpSource = (nextKey) => {
      if (nextKey !== "exp1") prevNonSimpleExp = nextKey;
      currentExpSource = nextKey;
      if (expSelect) expSelect.value = nextKey;
      persistPrefs();
      bindSimpleToggleBtn();
      if (!container.querySelector("#m-quiz-panel").classList.contains("hidden")) {
        if (answered) renderFeedbackCard(quizList[currentIdx], null);
        else renderCurrentQuestion(true);
      }
    };
    expSelect.onchange = () => syncExpSource(expSelect.value);
    dirSel.onchange = () => {
      direction = dirSel.value || "idiom-exp";
      persistPrefs();
    };
    countSel.onchange = () => {
      countMode = countSel.value || "10";
      persistPrefs();
    };
    bindSimpleToggleBtn();

    const [bank, mState, wBook] = await Promise.all([
      loadSharedIdiomBank(db, { trialOnly: trial }),
      loadIdiomMasteryState(uid, db),
      loadWrongBook(uid, db)
    ]);

    fullBank = bank;
    masteryByLibrary = mState.masteryByLibrary;
    masteryConfig = sanitizeCustomLibraries(fullBank, mState.config, masteryByLibrary);
    activeQuizLibraryId = masteryConfig.selectedQuizLibraryId || SYSTEM_LIBRARY_ID;
    wrongBook = wBook;
    await saveMasteryConfig(uid, db, masteryConfig);

    container.querySelector("#m-header-title").textContent = "核心釋義選擇";

    const getCurrentLevel = () => container.querySelector("#m-filter-level")?.value || "ALL";
    const libSelEl = container.querySelector("#m-library-select");

    const renderLibrarySelect = () => {
      const options = listQuizLibraryOptions(masteryConfig, fullBank.length);
      libSelEl.innerHTML = options.map((opt) => {
        const prefix = opt.isSystem ? "🌐 " : "📦 ";
        const modeTag = opt.isSystem ? "" : (opt.autoRefill ? "・自動填滿" : "・僅手動");
        return `<option value="${escapeHtml(opt.id)}" ${opt.id === activeQuizLibraryId ? "selected" : ""}>${prefix}${escapeHtml(opt.name)}（${opt.count} 則${modeTag}・門檻 ${opt.threshold} 次）</option>`;
      }).join("");
      activeQuizLibraryId = libSelEl.value || SYSTEM_LIBRARY_ID;
    };

    const refreshCounts = () => {
      const filtered = filterIdiomsByCriteria(fullBank, { level: getCurrentLevel() });
      const libMeta = getLibraryMeta(masteryConfig, activeQuizLibraryId);
      const unmasteredPool = buildQuizPool(filtered, masteryByLibrary, masteryConfig, {
        excludeMastered: true,
        libraryId: libMeta.id
      });
      const allInLib = buildQuizPool(filtered, masteryByLibrary, masteryConfig, {
        excludeMastered: false,
        libraryId: libMeta.id
      });
      const wrongCnt = getWrongPoolCount(wrongBook, POOL_RECOGNITION);

      if (libMeta.isSystem) {
        const effectiveCount = unmasteredPool.length >= 4 ? unmasteredPool.length : filtered.length;
        container.querySelector("#m-pool-count").textContent = `全系統題庫符合難度：${filtered.length} 則（未熟練可出題 ${effectiveCount} 則）`;
      } else if (allInLib.length === 0) {
        container.querySelector("#m-pool-count").textContent = `自訂題庫「${libMeta.name}」目前符合難度：0 則（請至題庫設定加入成語）`;
      } else if (unmasteredPool.length === 0) {
        container.querySelector("#m-pool-count").textContent = `自訂題庫「${libMeta.name}」${allInLib.length} 則已全數熟練（開考將複習本庫全部成語）`;
      } else {
        container.querySelector("#m-pool-count").textContent = `自訂題庫「${libMeta.name}」符合難度：${unmasteredPool.length} / ${allInLib.length} 則待練`;
      }
      container.querySelector("#m-lib-info").textContent = `門檻 ${libMeta.threshold} 次`;
      const wrongOpt = container.querySelector("#m-count-wrong-opt");
      if (wrongOpt) wrongOpt.textContent = `📌 錯題複習（${wrongCnt} 題）`;
    };

    levelSel.onchange = () => {
      selectedLevel = levelSel.value || "ALL";
      persistPrefs();
      refreshCounts();
    };
    libSelEl.onchange = async () => {
      activeQuizLibraryId = libSelEl.value || SYSTEM_LIBRARY_ID;
      masteryConfig.selectedQuizLibraryId = activeQuizLibraryId;
      masteryConfig = await saveMasteryConfig(uid, db, masteryConfig);
      refreshCounts();
    };
    renderLibrarySelect();
    refreshCounts();

    let lastAnswerWasCorrect = false;

    const renderFeedbackCard = (item, wasCorrect) => {
      if (wasCorrect !== null) lastAnswerWasCorrect = wasCorrect;
      const fb = container.querySelector("#m-feedback-area");
      const isLast = !isInfinite && currentIdx >= quizList.length - 1;
      const isDead = isInfinite && lives <= 0;

      fb.classList.remove("hidden");

      // 答對時顯示簡潔正確提示（隨後自動跳下一題）
      if (lastAnswerWasCorrect) {
        fb.innerHTML = `
          <div class="p-4 rounded-2xl border-2 border-emerald-500 bg-emerald-50/80 flex items-center justify-between gap-3 animate-fade-in">
            <div class="font-black text-sm sm:text-base text-emerald-800 flex items-center gap-2">
              <i class="fa-solid fa-circle-check text-lg text-emerald-600"></i>
              <span>答對了！【${escapeHtml(item.Cidioms)}】即將自動進入${isLast ? "結算畫面" : "下一題"}…</span>
            </div>
            <i class="fa-solid fa-spinner fa-spin text-emerald-600 text-sm"></i>
          </div>
        `;
        return;
      }

      // 答錯時暫停：下方出現完整解釋，旁邊附「下一題」按鈕
      fb.innerHTML = `
        <div class="p-4 rounded-2xl border-2 border-cinnabar bg-rose-50/75 space-y-3 animate-fade-in">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="font-black text-sm sm:text-base text-cinnabar">
              <i class="fa-solid fa-circle-xmark mr-1.5"></i>
              答錯囉！正確成語為：【${escapeHtml(item.Cidioms)}】
            </div>
            <div class="flex items-center gap-2">
              <button type="button" id="m-exclude-this-btn" class="px-2.5 py-1.5 rounded-lg bg-white border border-stone-300 text-[11px] font-bold text-mutedText hover:text-indigoInk cursor-pointer">
                <i class="fa-solid fa-ban mr-1"></i>略過
              </button>
              <button type="button" id="m-next-btn-top" class="px-5 py-2 rounded-xl bg-indigoInk hover:bg-indigoLight text-white font-black text-xs sm:text-sm shadow cursor-pointer">
                ${isDead || isLast ? "查看結算成績" : "下一題"} <i class="fa-solid fa-arrow-right ml-1"></i>
              </button>
            </div>
          </div>

          <div id="m-detail-card-slot">${renderIdiomDetailCardHtml(item, currentExpSource, "meaning", activeSentenceTier)}</div>

          <div class="flex justify-end">
            <button type="button" id="m-next-btn" class="px-6 py-2.5 rounded-xl bg-indigoInk hover:bg-indigoLight text-white font-black text-sm shadow cursor-pointer">
              ${isDead || isLast ? "查看結算成績" : "下一題"} <i class="fa-solid fa-arrow-right ml-1"></i>
            </button>
          </div>
        </div>
      `;

      bindDetailCardInteractions(fb, item);
      fb.querySelector("#m-exclude-this-btn").onclick = async () => {
        const libMeta = getLibraryMeta(masteryConfig, activeQuizLibraryId);
        const ok = await confirmCommitMasteredModal([item.Cidioms], libMeta.name);
        if (!ok) return;
        await setIdiomExcluded(uid, db, masteryByLibrary, item._idKey, true, libMeta.id);
        window.showToast?.(`已將「${item.Cidioms}」納入「${libMeta.name}」熟練名單（後面考題不會再出現）`, "info");
      };
      const goNext = () => {
        clearAutoNextTimer();
        if (isDead || isLast) finishQuiz();
        else {
          currentIdx += 1;
          renderCurrentQuestion();
        }
      };
      fb.querySelector("#m-next-btn").onclick = goNext;
      fb.querySelector("#m-next-btn-top").onclick = goNext;
    };

    const bindDetailCardInteractions = (rootEl, item) => {
      rootEl.querySelectorAll("[data-speak]").forEach((btn) => {
        btn.onclick = () => {
          speakZhTW(btn.getAttribute("data-speak"), {
            zhuyin: btn.getAttribute("data-zhuyin") || item.注音,
            idiom: btn.getAttribute("data-idiom") || item.Cidioms
          });
        };
      });
      rootEl.querySelectorAll("[data-exp-switch]").forEach((btn) => {
        btn.onclick = () => {
          const next = btn.getAttribute("data-exp-switch");
          if (next !== "exp1") prevNonSimpleExp = next;
          currentExpSource = next;
          if (expSelect) expSelect.value = currentExpSource;
          bindSimpleToggleBtn();
          const slot = rootEl.querySelector("#m-detail-card-slot");
          if (slot) {
            slot.innerHTML = renderIdiomDetailCardHtml(item, currentExpSource, "meaning", activeSentenceTier);
            bindDetailCardInteractions(rootEl, item);
          }
        };
      });
      rootEl.querySelectorAll("[data-sen-tier]").forEach((btn) => {
        btn.onclick = () => {
          activeSentenceTier = btn.getAttribute("data-sen-tier");
          const slot = rootEl.querySelector("#m-detail-card-slot");
          if (slot) {
            slot.innerHTML = renderIdiomDetailCardHtml(item, currentExpSource, "meaning", activeSentenceTier);
            bindDetailCardInteractions(rootEl, item);
          }
        };
      });
    };

    const renderCurrentQuestion = async (preserveOptions = false) => {
      clearAutoNextTimer();
      let item = quizList[currentIdx];
      if (!item) {
        finishQuiz();
        return;
      }
      const needsDetails = currentExpSource === "exp3" || currentExpSource === "exp4";
      if (!preserveOptions) {
        answered = false;
        selectedOptId = null;
        container.querySelector("#m-feedback-area").classList.add("hidden");
        const distractors = fullBank
          .filter((x) => x._idKey !== item._idKey)
          .sort(() => Math.random() - 0.5)
          .slice(0, 3);
        const rawOpts = [item, ...distractors].sort(() => Math.random() - 0.5);
        currentOptions = needsDetails
          ? await fetchIdiomDetailsOnDemand(db, rawOpts)
          : await fetchIdiomBasicsOnDemand(db, rawOpts);
      } else {
        currentOptions = needsDetails
          ? await fetchIdiomDetailsOnDemand(db, currentOptions)
          : await fetchIdiomBasicsOnDemand(db, currentOptions);
      }
      const hydratedSelf = currentOptions.find((o) => o._idKey === item._idKey);
      if (hydratedSelf) {
        item = hydratedSelf;
        quizList[currentIdx] = hydratedSelf;
      }

      container.querySelector("#m-progress-badge").textContent = isInfinite
        ? `無限挑戰・第 ${currentIdx + 1} 題`
        : `第 ${currentIdx + 1} / ${quizList.length} 題`;

      const lvMeta = getLevelMeta(item.Level);
      const qExp = resolveIdiomExplanation(item, currentExpSource);
      const qArea = container.querySelector("#m-question-area");

      let promptHtml = "";
      if (direction === "idiom-exp") {
        promptHtml = `
          <div class="p-6 rounded-2xl bg-paper border border-stone-200 text-center space-y-2">
            <div class="flex justify-center flex-wrap gap-1.5">
              <span class="px-2.5 py-0.5 rounded-md text-xs font-black border ${lvMeta.badgeClass}">${lvMeta.label}</span>
            </div>
            <p class="text-sm font-bold text-indigoInk tracking-widest">${escapeHtml(item.注音)}</p>
            <h3 class="font-serif text-3xl sm:text-4xl font-black text-inkText tracking-wider">${escapeHtml(item.Cidioms)}</h3>
            <div class="pt-1">
              <button type="button" id="m-prompt-speak" class="speak-btn inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-stone-300 text-xs font-bold text-indigoInk hover:bg-indigo-50 cursor-pointer">
                <i class="fa-solid fa-volume-high"></i> 朗讀成語
              </button>
            </div>
            <p class="text-xs text-mutedText pt-2">請選出最符合此成語的釋義（${escapeHtml(qExp.meta.shortLabel)}）：</p>
          </div>
        `;
      } else {
        promptHtml = `
          <div class="p-6 rounded-2xl bg-paper border border-stone-200 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="px-2.5 py-0.5 rounded-md text-xs font-black border ${lvMeta.badgeClass}">${lvMeta.label}</span>
                <span class="text-xs font-bold text-mutedText">${escapeHtml(qExp.meta.label)}</span>
              </div>
              ${currentExpSource !== "exp1" ? `
                <button type="button" id="m-q-quick-simple" class="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 text-[11px] font-black cursor-pointer">
                  <i class="fa-solid fa-lightbulb mr-1"></i>看不太懂？切換淺白解釋
                </button>
              ` : ""}
            </div>
            <p class="text-base sm:text-lg font-bold text-inkText leading-relaxed whitespace-pre-line">${escapeHtml(qExp.text)}</p>
            <p class="text-xs text-mutedText">請選出對應上述釋義的成語：</p>
          </div>
        `;
      }

      const labels = ["A", "B", "C", "D"];
      const optsHtml = currentOptions.map((opt, idx) => {
        const optExp = resolveIdiomExplanation(opt, currentExpSource);
        const text = direction === "idiom-exp"
          ? optExp.text
          : opt.Cidioms;
        const isSelected = !answered && selectedOptId === opt._idKey;
        return `
          <div role="button" tabindex="0" data-opt-id="${escapeHtml(opt._idKey)}" class="m-opt-btn w-full text-left p-4 rounded-2xl border-2 transition flex items-start gap-2.5 sm:gap-3 cursor-pointer ${
            isSelected
              ? "border-indigoInk bg-indigo-50/70 ring-2 ring-indigoInk/20 shadow-sm"
              : "border-stone-200 hover:border-indigoInk bg-white hover:bg-indigo-50/40"
          }">
            <span class="w-7 h-7 rounded-lg font-black text-sm flex items-center justify-center shrink-0 mt-0.5 ${
              isSelected ? "bg-indigoInk text-white" : "bg-paperDark text-indigoInk"
            }">${labels[idx]}</span>
            ${isSelected ? `
              <button type="button" id="m-confirm-opt-btn" class="px-3.5 py-1 mt-0.5 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white font-black text-xs sm:text-sm shadow-sm transition flex items-center gap-1 shrink-0 cursor-pointer animate-fade-in">
                <i class="fa-solid fa-check text-xs"></i>
                <span>確定</span>
              </button>
            ` : ""}
            <span class="text-sm sm:text-base font-bold text-inkText leading-snug line-clamp-4 flex-1">${escapeHtml(text)}</span>
          </div>
        `;
      }).join("");

      qArea.innerHTML = `${promptHtml}<div class="grid grid-cols-1 gap-2.5">${optsHtml}</div>`;

      const spBtn = qArea.querySelector("#m-prompt-speak");
      if (spBtn) spBtn.onclick = () => speakZhTW(item.Cidioms, { zhuyin: item.注音, idiom: item.Cidioms });

      const quickSimpleBtn = qArea.querySelector("#m-q-quick-simple");
      if (quickSimpleBtn) quickSimpleBtn.onclick = () => syncExpSource("exp1");

      const submitSelectedAnswer = async () => {
        if (answered || !selectedOptId) return;
        answered = true;
        const pickedId = selectedOptId;
        const isCorrect = pickedId === item._idKey;

        // 隱藏「確定」按鈕，並以綠／紅框標示正誤
        const confirmBtn = qArea.querySelector("#m-confirm-opt-btn");
        if (confirmBtn) confirmBtn.remove();

        qArea.querySelectorAll(".m-opt-btn").forEach((b) => {
          b.setAttribute("aria-disabled", "true");
          b.classList.add("pointer-events-none");
          b.classList.remove("border-stone-200", "border-indigoInk", "bg-indigo-50/70", "ring-2", "ring-indigoInk/20");
          const bId = b.getAttribute("data-opt-id");
          if (bId === item._idKey) {
            b.classList.add("border-emerald-600", "bg-emerald-50");
          } else if (bId === pickedId && !isCorrect) {
            b.classList.add("border-cinnabar", "bg-rose-50");
          } else {
            b.classList.add("border-stone-200", "opacity-75");
          }
        });

        if (isCorrect) {
          correctCount += 1;
          window.SoundFX?.playCorrect();
          if (isWrongMode) wrongReviewCorrectItems.push(item);
        } else {
          wrongCount += 1;
          window.SoundFX?.playWrong();
          if (isInfinite) {
            lives = Math.max(0, lives - 1);
            container.querySelector("#m-lives").textContent = "❤️".repeat(lives) + "🖤".repeat(3 - lives);
          }
          await recordWrongIdiom(uid, db, wrongBook, POOL_RECOGNITION, item._idKey);
        }

        container.querySelector("#m-stat-ok").textContent = String(correctCount);
        container.querySelector("#m-stat-err").textContent = String(wrongCount);

        const attemptRes = await recordIdiomAttempt(uid, db, masteryByLibrary, masteryConfig, item._idKey, isCorrect, activeQuizLibraryId);
        masteryConfig = attemptRes.config;
        roundTestedItems.push({
          item,
          isCorrect,
          correctTimes: getCorrectCount(attemptRes.nextStatus),
          threshold: attemptRes.threshold,
          alreadyMastered: isInMasteredBank(attemptRes.nextStatus)
        });

        if (isCorrect) {
          renderFeedbackCard(item, true);
          const isLast = !isInfinite && currentIdx >= quizList.length - 1;
          autoNextTimer = setTimeout(() => {
            autoNextTimer = null;
            if (isLast) finishQuiz();
            else {
              currentIdx += 1;
              renderCurrentQuestion();
            }
          }, 750);
        } else {
          const [enriched] = await fetchIdiomDetailsOnDemand(db, [item]);
          quizList[currentIdx] = enriched;
          renderFeedbackCard(enriched, false);
        }
      };

      qArea.querySelectorAll(".m-opt-btn").forEach((btn) => {
        btn.onclick = () => {
          if (answered) return;
          window.SoundFX?.playTap();
          selectedOptId = btn.getAttribute("data-opt-id");
          renderCurrentQuestion(true);
        };
      });

      const confirmBtn = qArea.querySelector("#m-confirm-opt-btn");
      if (confirmBtn) {
        confirmBtn.onclick = (e) => {
          e.stopPropagation();
          submitSelectedAnswer();
        };
      }
    };

    const finishQuiz = async () => {
      const totalAnswered = correctCount + wrongCount;
      let reward = null;
      if (store && totalAnswered > 0) {
        reward = await store.recordQuizSession("meaning", { correctCount, totalCount: totalAnswered });
      }

      if (isWrongMode && wrongReviewCorrectItems.length > 0) {
        const toRemove = await showWrongReviewModal(wrongReviewCorrectItems);
        if (toRemove.length > 0) {
          await removeWrongIdioms(uid, db, wrongBook, POOL_RECOGNITION, toRemove);
          window.showToast?.(`已從認讀錯題本移出 ${toRemove.length} 則成語`, "success");
        }
      }

      const libMeta = getLibraryMeta(masteryConfig, activeQuizLibraryId);

      if (totalAnswered > 0) {
        if (correctCount / totalAnswered >= 0.8) window.SoundFX?.playVictory();
        else if (reward?.grantedPoints > 0) window.SoundFX?.playCoin();
      }
      showQuizResultModal({
        title: `核心釋義特訓結算（${libMeta.name}）`,
        libraryName: libMeta.name,
        correctCount,
        totalCount: totalAnswered,
        reward,
        testedItems: roundTestedItems,
        onCommitMastered: async (selectedIds) => {
          const added = await commitIdiomsToMasteredBank(uid, db, masteryByLibrary, selectedIds, libMeta.id);
          if (!libMeta.isSystem && libMeta.autoRefill) {
            masteryConfig = sanitizeCustomLibraries(fullBank, masteryConfig, masteryByLibrary);
            await saveMasteryConfig(uid, db, masteryConfig);
          }
          if (added > 0) {
            window.showToast?.(
              !libMeta.isSystem && libMeta.autoRefill
                ? `已將 ${added} 則成語納入「${libMeta.name}」熟練名單，並已自動補進新成語！`
                : `已將 ${added} 則成語納入「${libMeta.name}」熟練名單（後續測驗不再出題）！`,
              "success"
            );
          }
        },
        onRetry: () => {
          container.querySelector("#m-quiz-panel").classList.add("hidden");
          container.querySelector("#m-config-panel").classList.remove("hidden");
          renderLibrarySelect();
          refreshCounts();
        }
      });
    };

    container.querySelector("#m-start-btn").onclick = async () => {
      selectedLevel = levelSel.value || "ALL";
      direction = dirSel.value || "idiom-exp";
      countMode = countSel.value || "10";
      const countVal = countMode;
      activeQuizLibraryId = libSelEl.value || SYSTEM_LIBRARY_ID;
      persistPrefs();
      const libMeta = getLibraryMeta(masteryConfig, activeQuizLibraryId);

      isInfinite = countVal === "infinite";
      isWrongMode = countVal === "wrong";
      correctCount = 0;
      wrongCount = 0;
      lives = 3;
      currentIdx = 0;
      wrongReviewCorrectItems = [];
      roundTestedItems = [];

      let selected = [];
      if (isWrongMode) {
        selected = getWrongPoolIdioms(fullBank, wrongBook, POOL_RECOGNITION, 10);
        if (selected.length === 0) {
          window.showToast?.("認讀錯題本目前是空的，太棒了！請選擇其他模式開始練習。", "info");
          return;
        }
      } else {
        const filtered = filterIdiomsByCriteria(fullBank, { level: getCurrentLevel() });
        let pool = buildQuizPool(filtered, masteryByLibrary, masteryConfig, {
          excludeMastered: true,
          libraryId: libMeta.id
        });
        if (!libMeta.isSystem) {
          if (pool.length === 0) {
            const allInLib = buildQuizPool(filtered, masteryByLibrary, masteryConfig, {
              excludeMastered: false,
              libraryId: libMeta.id
            });
            if (allInLib.length === 0) {
              window.showToast?.(`自訂題庫「${libMeta.name}」目前沒有符合此難度的成語，請先至「個人資料 → 題庫設定」搜尋加入成語，或改選「全部分級」。`, "warn");
              return;
            }
            window.showToast?.(`自訂題庫「${libMeta.name}」符合難度的成語皆已熟練！已載入本題庫全部 ${allInLib.length} 則成語供總複習。`, "info");
            pool = allInLib;
          }
        } else {
          if (pool.length < 4) {
            pool = buildQuizPool(filtered, masteryByLibrary, masteryConfig, {
              excludeMastered: false,
              libraryId: SYSTEM_LIBRARY_ID
            });
          }
          if (pool.length < 4) {
            window.showToast?.("目前難度可出題成語不足 4 則，請改選「全部分級」。", "warn");
            return;
          }
        }
        const limit = isInfinite ? pool.length : Number(countVal) || 10;
        selected = pool.slice(0, limit);
      }

      const needsDetailsAtStart = currentExpSource === "exp3" || currentExpSource === "exp4";
      quizList = needsDetailsAtStart
        ? await fetchIdiomDetailsOnDemand(db, selected)
        : await fetchIdiomBasicsOnDemand(db, selected);

      container.querySelector("#m-stat-ok").textContent = "0";
      container.querySelector("#m-stat-err").textContent = "0";
      const livesEl = container.querySelector("#m-lives");
      livesEl.classList.toggle("hidden", !isInfinite);
      livesEl.textContent = "❤️❤️❤️";

      container.querySelector("#m-config-panel").classList.add("hidden");
      container.querySelector("#m-quiz-panel").classList.remove("hidden");
      renderCurrentQuestion();
    };
    this._cleanup = () => {
      clearAutoNextTimer();
    };
  },

  destroy: function () {
    if (typeof this._cleanup === "function") {
      this._cleanup();
      this._cleanup = null;
    }
    try { window.speechSynthesis?.cancel(); } catch {}
  }
};
