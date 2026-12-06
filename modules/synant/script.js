// modules/synant/script.js
// 模式 3：近義／反義成語辨析（精簡設定：取消主題與結構，保留難度、測驗方向、批次複習與 4 種解釋）

import {
  IDIOM_LEVELS,
  getFirebaseDb,
  getLevelMeta,
  speakZhTW,
  escapeHtml
} from "../../assets/js/firebaseConfig.js";
import { isTrialMode } from "../../assets/js/accessGate.js";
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
  renderIdiomDetailCardHtml
} from "../../assets/js/expSelectorUI.js";
import { showQuizResultModal } from "../../assets/js/quizResultModal.js";

const SYNANT_PREFS_PREFIX = "chtidiom_synant_prefs_v1_";

function loadSynAntPrefs(uid) {
  const defaults = {
    level: "ALL",
    mode: "mixed",
    countMode: "10"
  };
  try {
    const raw = localStorage.getItem(`${SYNANT_PREFS_PREFIX}${uid || "50TEST"}`);
    if (!raw) return defaults;
    const p = JSON.parse(raw);
    if (!p || typeof p !== "object") return defaults;
    return {
      level: ["ALL", "Lv1", "Lv2", "Lv3", "Lv4"].includes(p.level) ? p.level : defaults.level,
      mode: ["mixed", "syn", "ant"].includes(p.mode) ? p.mode : defaults.mode,
      countMode: ["10", "20", "wrong"].includes(p.countMode) ? p.countMode : defaults.countMode
    };
  } catch {
    return defaults;
  }
}

function saveSynAntPrefs(uid, prefs) {
  try {
    localStorage.setItem(`${SYNANT_PREFS_PREFIX}${uid || "50TEST"}`, JSON.stringify(prefs));
  } catch {}
}

function splitIdiomsList(raw) {
  return String(raw || "")
    .split(/[、,，;；\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
}

function buildSynAntQuestion(item, mode, allBank) {
  const syns = splitIdiomsList(item.近義成語);
  const ants = splitIdiomsList(item.反義成語);

  let qType = mode;
  if (mode === "mixed") {
    if (syns.length > 0 && ants.length > 0) qType = Math.random() < 0.5 ? "syn" : "ant";
    else if (syns.length > 0) qType = "syn";
    else qType = "ant";
  }

  const targetList = qType === "syn" ? syns : ants;
  const trapList = qType === "syn" ? ants : syns;
  if (targetList.length === 0) return null;

  const correctAnswer = targetList[Math.floor(Math.random() * targetList.length)];
  const forbidden = new Set([item.Cidioms, ...targetList]);
  const distractors = [];

  const trap = trapList.find((t) => !forbidden.has(t));
  if (trap) {
    distractors.push(trap);
    forbidden.add(trap);
  }

  const sameTagOrLevel = allBank
    .filter((x) => x.Cidioms && !forbidden.has(x.Cidioms) && (x.tag1 === item.tag1 || x.Level === item.Level))
    .sort(() => Math.random() - 0.5);

  for (const cand of sameTagOrLevel) {
    if (distractors.length >= 3) break;
    distractors.push(cand.Cidioms);
    forbidden.add(cand.Cidioms);
  }

  if (distractors.length < 3) {
    const rest = allBank.filter((x) => x.Cidioms && !forbidden.has(x.Cidioms)).sort(() => Math.random() - 0.5);
    for (const cand of rest) {
      if (distractors.length >= 3) break;
      distractors.push(cand.Cidioms);
      forbidden.add(cand.Cidioms);
    }
  }

  if (distractors.length < 3) return null;

  return {
    item,
    qType,
    correctAnswer,
    options: [correctAnswer, ...distractors].sort(() => Math.random() - 0.5)
  };
}

export default {
  id: "synant",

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
    let activeExpSource = store?.getDefaultExpSource?.() || "exp1";
    let activeSentenceTier = store?.getDefaultSentenceTier?.() || "low";
    const savedPrefs = loadSynAntPrefs(uid);
    let selectedLevel = savedPrefs.level;
    let selectedMode = savedPrefs.mode;
    let selectedCount = savedPrefs.countMode;

    const persistPrefs = () => {
      saveSynAntPrefs(uid, {
        level: selectedLevel,
        mode: selectedMode,
        countMode: selectedCount
      });
    };

    let questions = [];
    let currentIdx = 0;
    let correctCount = 0;
    let wrongCount = 0;
    let isWrongMode = false;
    let wrongReviewCorrectItems = [];
    let answered = false;
    let selectedVal = null;
    let autoNextTimer = null;
    let roundTestedItems = [];

    const clearAutoNextTimer = () => {
      if (autoNextTimer) {
        clearTimeout(autoNextTimer);
        autoNextTimer = null;
      }
    };

    container.innerHTML = `
      <div class="space-y-4 animate-fade-in">
        <div class="academy-card p-4 flex flex-wrap items-center justify-between gap-3">
          <button type="button" id="sa-back-btn" class="px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs font-bold text-inkText cursor-pointer">
            <i class="fa-solid fa-arrow-left mr-1"></i> 返回測驗大廳
          </button>
          <div class="font-serif font-black text-base text-indigoInk">近義／反義成語辨析</div>
          <div class="flex flex-wrap items-center gap-2 text-xs font-bold">
            ${store?.renderDailyCapPillHtml?.("synant") || ""}
            <span class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700">✓ <span id="sa-ok">0</span></span>
            <span class="px-2.5 py-1 rounded-lg bg-rose-50 text-cinnabar">✗ <span id="sa-err">0</span></span>
          </div>
        </div>

        <div id="sa-config-panel" class="academy-card p-5 sm:p-7 space-y-5">
          <div class="pb-3 border-b border-stone-100">
            <h2 class="font-serif ui-section-title font-black text-indigoInk">近義／反義成語辨析設定</h2>
            <p class="ui-desc text-mutedText mt-0.5">結合近反義詞與同級易混淆選項，精準釐清相似與相反成語的用法</p>
          </div>

          <!-- 三大精簡下拉設定（自動記憶本機預設值） -->
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label for="sa-filter-level" class="block text-xs font-black text-indigoInk mb-1.5">難度分級</label>
              <select id="sa-filter-level" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-inkText cursor-pointer focus:outline-none focus:border-indigoInk">
                <option value="ALL" ${selectedLevel === "ALL" ? "selected" : ""}>全部分級</option>
                ${IDIOM_LEVELS.map((lv) => `<option value="${lv.key}" ${selectedLevel === lv.key ? "selected" : ""}>${lv.label}（${lv.key}）</option>`).join("")}
              </select>
            </div>

            <div>
              <label for="sa-mode-select" class="block text-xs font-black text-indigoInk mb-1.5">測驗方向</label>
              <select id="sa-mode-select" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-inkText cursor-pointer focus:outline-none focus:border-indigoInk">
                <option value="mixed" ${selectedMode === "mixed" ? "selected" : ""}>近義＋反義綜合辨析</option>
                <option value="syn" ${selectedMode === "syn" ? "selected" : ""}>只考「近義成語」</option>
                <option value="ant" ${selectedMode === "ant" ? "selected" : ""}>只考「反義成語」</option>
              </select>
            </div>

            <div>
              <label for="sa-count-select" class="block text-xs font-black text-indigoInk mb-1.5">題數與挑戰模式</label>
              <select id="sa-count-select" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-inkText cursor-pointer focus:outline-none focus:border-indigoInk">
                <option value="10" ${selectedCount === "10" ? "selected" : ""}>10 題精選</option>
                <option value="20" ${selectedCount === "20" ? "selected" : ""}>20 題挑戰</option>
                <option id="sa-count-wrong-opt" value="wrong" ${selectedCount === "wrong" ? "selected" : ""}>📌 錯題複習（0 題）</option>
              </select>
            </div>
          </div>

          <!-- 出題題庫選擇（全系統題庫 或 自訂個人題庫） -->
          <div class="p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
            <div class="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              <label for="sa-library-select" class="font-black text-indigoInk shrink-0">
                <i class="fa-solid fa-layer-group mr-1"></i>出題題庫：
              </label>
              <select id="sa-library-select" class="flex-1 min-w-[200px] max-w-md bg-white border border-indigo-300 rounded-lg px-3 py-2 text-xs sm:text-sm font-bold text-indigoInk cursor-pointer"></select>
            </div>
            <div class="flex items-center justify-between sm:justify-end gap-3 shrink-0">
              <span id="sa-lib-info" class="font-mono text-[11px] font-bold text-indigoInk">--</span>
              <a href="#profile" class="text-xs font-bold text-indigoInk hover:underline shrink-0">
                <i class="fa-solid fa-sliders mr-0.5"></i>題庫設定
              </a>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3">
            <span id="sa-pool-info" class="text-xs font-bold text-amber-900 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-xl">載入中...</span>
            <button type="button" id="sa-start-btn" class="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black text-sm shadow cursor-pointer">
              <i class="fa-solid fa-scale-balanced mr-1.5"></i> 開始測驗
            </button>
          </div>
        </div>

        <div id="sa-quiz-panel" class="hidden academy-card p-5 sm:p-7 space-y-5">
          <div class="flex items-center justify-between pb-3 border-b border-stone-100">
            <span id="sa-progress" class="px-3 py-1 rounded-full bg-amber-600 text-white text-xs font-black">第 1 / 10 題</span>
            <span id="sa-type-pill" class="px-3 py-1 rounded-full text-xs font-black"></span>
          </div>
          <div id="sa-question-area" class="space-y-4"></div>
          <div id="sa-feedback-area" class="hidden space-y-3"></div>
        </div>
      </div>
    `;

    container.querySelector("#sa-back-btn").onclick = () => { window.location.hash = "lobby"; };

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

    const levelSel = container.querySelector("#sa-filter-level");
    const modeSel = container.querySelector("#sa-mode-select");
    const countSel = container.querySelector("#sa-count-select");
    const libSelEl = container.querySelector("#sa-library-select");

    const renderLibrarySelect = () => {
      const options = listQuizLibraryOptions(masteryConfig, fullBank.length);
      libSelEl.innerHTML = options.map((opt) => {
        const prefix = opt.isSystem ? "🌐 " : "📦 ";
        const modeTag = opt.isSystem ? "" : (opt.autoRefill ? "・自動填滿" : "・僅手動");
        return `<option value="${escapeHtml(opt.id)}" ${opt.id === activeQuizLibraryId ? "selected" : ""}>${prefix}${escapeHtml(opt.name)}（${opt.count} 則${modeTag}・門檻 ${opt.threshold} 次）</option>`;
      }).join("");
      activeQuizLibraryId = libSelEl.value || SYSTEM_LIBRARY_ID;
    };

    const getEligibleInfo = () => {
      const mode = modeSel?.value || "mixed";
      const libMeta = getLibraryMeta(masteryConfig, activeQuizLibraryId);
      const filtered = filterIdiomsByCriteria(fullBank, {
        level: levelSel?.value || "ALL"
      });
      const eligibleAll = filtered.filter((it) => {
        const hasSyn = it._indexOnly ? Boolean(it.hasSyn) : splitIdiomsList(it.近義成語).length > 0;
        const hasAnt = it._indexOnly ? Boolean(it.hasAnt) : splitIdiomsList(it.反義成語).length > 0;
        if (mode === "syn") return hasSyn;
        if (mode === "ant") return hasAnt;
        return hasSyn || hasAnt;
      });
      const unmastered = buildQuizPool(eligibleAll, masteryByLibrary, masteryConfig, {
        excludeMastered: true,
        libraryId: libMeta.id
      });
      const allInLib = buildQuizPool(eligibleAll, masteryByLibrary, masteryConfig, {
        excludeMastered: false,
        libraryId: libMeta.id
      });
      return { libMeta, unmastered, allInLib, eligibleAll };
    };

    const getWrongEligible = (mode) => {
      const wrongAll = getWrongPoolIdioms(fullBank, wrongBook, POOL_RECOGNITION, Math.max(200, fullBank.length));
      const eligible = wrongAll.filter((it) => {
        const hasSyn = it._indexOnly ? Boolean(it.hasSyn) : splitIdiomsList(it.近義成語).length > 0;
        const hasAnt = it._indexOnly ? Boolean(it.hasAnt) : splitIdiomsList(it.反義成語).length > 0;
        if (mode === "syn") return hasSyn;
        if (mode === "ant") return hasAnt;
        return hasSyn || hasAnt;
      });
      return { totalWrong: getWrongPoolCount(wrongBook, POOL_RECOGNITION), wrongAll, eligible };
    };

    const refreshInfo = () => {
      const mode = modeSel?.value || "mixed";
      const countVal = countSel?.value || "10";
      const { libMeta, unmastered, allInLib, eligibleAll } = getEligibleInfo();
      const { totalWrong, eligible: wrongEligible } = getWrongEligible(mode);

      container.querySelector("#sa-lib-info").textContent = `門檻 ${libMeta.threshold} 次`;
      const wrongOpt = container.querySelector("#sa-count-wrong-opt");
      if (wrongOpt) {
        wrongOpt.textContent = `📌 錯題複習（${wrongEligible.length} 題）`;
      }

      if (countVal === "wrong") {
        container.querySelector("#sa-pool-info").textContent =
          totalWrong === 0
            ? "認讀錯題本目前無錯題"
            : `認讀錯題本可出題：${wrongEligible.length} 則（認讀錯題共 ${totalWrong} 則，每次最多 10 題）`;
      } else if (libMeta.isSystem) {
        const effective = unmastered.length >= 4 ? unmastered.length : eligibleAll.length;
        container.querySelector("#sa-pool-info").textContent = `全系統題庫具近／反義資料可出題：${effective} 則`;
      } else if (allInLib.length === 0) {
        container.querySelector("#sa-pool-info").textContent = `自訂題庫「${libMeta.name}」具近／反義資料：0 則`;
      } else if (unmastered.length === 0) {
        container.querySelector("#sa-pool-info").textContent = `自訂題庫「${libMeta.name}」${allInLib.length} 則已全數熟練（開考將複習本庫全部）`;
      } else {
        container.querySelector("#sa-pool-info").textContent = `自訂題庫「${libMeta.name}」具近／反義資料：${unmastered.length} / ${allInLib.length} 則待練`;
      }
    };

    levelSel.onchange = () => {
      selectedLevel = levelSel.value || "ALL";
      persistPrefs();
      refreshInfo();
    };
    modeSel.onchange = () => {
      selectedMode = modeSel.value || "mixed";
      persistPrefs();
      refreshInfo();
    };
    countSel.onchange = () => {
      selectedCount = countSel.value || "10";
      persistPrefs();
      refreshInfo();
    };
    libSelEl.onchange = async () => {
      activeQuizLibraryId = libSelEl.value || SYSTEM_LIBRARY_ID;
      masteryConfig.selectedQuizLibraryId = activeQuizLibraryId;
      masteryConfig = await saveMasteryConfig(uid, db, masteryConfig);
      refreshInfo();
    };
    renderLibrarySelect();
    refreshInfo();

    const renderQuestion = (preserveSelection = false) => {
      clearAutoNextTimer();
      const q = questions[currentIdx];
      if (!q) {
        finishQuiz();
        return;
      }
      if (!preserveSelection) {
        answered = false;
        selectedVal = null;
        container.querySelector("#sa-feedback-area").classList.add("hidden");
      }
      container.querySelector("#sa-progress").textContent = `第 ${currentIdx + 1} / ${questions.length} 題`;

      const isSyn = q.qType === "syn";
      const typePill = container.querySelector("#sa-type-pill");
      typePill.textContent = isSyn ? "近義" : "反義";
      typePill.className = `px-3.5 py-1 rounded-full text-sm font-black ${isSyn ? "bg-emerald-600 text-white" : "bg-cinnabar text-white"}`;

      const lvMeta = getLevelMeta(q.item.Level);
      const qArea = container.querySelector("#sa-question-area");
      const labels = ["A", "B", "C", "D"];

      qArea.innerHTML = `
        <div class="p-5 sm:p-6 rounded-2xl bg-paper border border-stone-200 text-center space-y-2.5">
          <div class="flex items-center justify-center gap-2">
            <span class="px-2.5 py-0.5 rounded-md text-xs font-black border ${lvMeta.badgeClass}">${lvMeta.label}</span>
          </div>
          <div class="flex items-center justify-center flex-wrap gap-3">
            <h3 class="font-serif text-3xl sm:text-4xl font-black text-inkText tracking-wider">${escapeHtml(q.item.Cidioms)}</h3>
            <span id="sa-inline-type-badge" class="px-4 py-1.5 rounded-xl text-lg sm:text-xl font-black tracking-widest shadow-sm ${
              isSyn ? "bg-emerald-600 text-white" : "bg-cinnabar text-white"
            }">${isSyn ? "近義" : "反義"}</span>
          </div>
          <div>
            <button type="button" id="sa-speak-btn" class="speak-btn px-3 py-1 rounded-full bg-white border border-stone-300 text-xs font-bold text-indigoInk hover:bg-indigo-50 cursor-pointer">
              <i class="fa-solid fa-volume-high mr-1"></i>朗讀成語
            </button>
          </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          ${q.options.map((opt, idx) => {
            const isSelected = !answered && selectedVal === opt;
            return `
              <div role="button" tabindex="0" data-val="${escapeHtml(opt)}" class="sa-opt-btn text-left p-4 rounded-2xl border-2 transition flex items-center gap-2.5 sm:gap-3 cursor-pointer ${
                isSelected
                  ? "border-amber-600 bg-amber-50/70 ring-2 ring-amber-600/20 shadow-sm"
                  : "border-stone-200 hover:border-amber-600 bg-white hover:bg-amber-50/40"
              }">
                <span class="w-7 h-7 rounded-lg font-black text-sm flex items-center justify-center shrink-0 ${
                  isSelected ? "bg-amber-600 text-white" : "bg-paperDark text-indigoInk"
                }">${labels[idx]}</span>
                ${isSelected ? `
                  <button type="button" id="sa-confirm-opt-btn" class="px-3.5 py-1 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white font-black text-xs sm:text-sm shadow-sm transition flex items-center gap-1 shrink-0 cursor-pointer animate-fade-in">
                    <i class="fa-solid fa-check text-xs"></i>
                    <span>確定</span>
                  </button>
                ` : ""}
                <span class="font-serif text-lg font-black text-inkText">${escapeHtml(opt)}</span>
              </div>
            `;
          }).join("")}
        </div>
      `;

      qArea.querySelector("#sa-speak-btn").onclick = () => speakZhTW(q.item.Cidioms, { zhuyin: q.item.注音, idiom: q.item.Cidioms });

      const submitSelectedAnswer = async () => {
        if (answered || !selectedVal) return;
        answered = true;
        const picked = selectedVal;
        const isCorrect = picked === q.correctAnswer;

        const confirmBtn = qArea.querySelector("#sa-confirm-opt-btn");
        if (confirmBtn) confirmBtn.remove();

        qArea.querySelectorAll(".sa-opt-btn").forEach((b) => {
          b.setAttribute("aria-disabled", "true");
          b.classList.add("pointer-events-none");
          b.classList.remove("border-stone-200", "border-amber-600", "bg-amber-50/70", "ring-2", "ring-amber-600/20");
          const v = b.getAttribute("data-val");
          if (v === q.correctAnswer) b.classList.add("border-emerald-600", "bg-emerald-50");
          else if (v === picked && !isCorrect) b.classList.add("border-cinnabar", "bg-rose-50");
          else b.classList.add("border-stone-200", "opacity-75");
        });

        if (isCorrect) {
          correctCount += 1;
          window.SoundFX?.playCorrect();
          if (isWrongMode) wrongReviewCorrectItems.push(q.item);
        } else {
          wrongCount += 1;
          window.SoundFX?.playWrong();
          await recordWrongIdiom(uid, db, wrongBook, POOL_RECOGNITION, q.item._idKey);
        }

        container.querySelector("#sa-ok").textContent = String(correctCount);
        container.querySelector("#sa-err").textContent = String(wrongCount);

        const res = await recordIdiomAttempt(uid, db, masteryByLibrary, masteryConfig, q.item._idKey, isCorrect, activeQuizLibraryId);
        masteryConfig = res.config;
        roundTestedItems.push({
          item: q.item,
          isCorrect,
          correctTimes: getCorrectCount(res.nextStatus),
          threshold: res.threshold,
          alreadyMastered: isInMasteredBank(res.nextStatus)
        });

        const fb = container.querySelector("#sa-feedback-area");
        const isLast = currentIdx >= questions.length - 1;
        fb.classList.remove("hidden");

        // 答對：顯示簡潔正確提示，自動進入下一題
        if (isCorrect) {
          fb.innerHTML = `
            <div class="p-4 rounded-2xl border-2 border-emerald-500 bg-emerald-50/80 flex items-center justify-between gap-3 animate-fade-in">
              <div class="font-black text-sm sm:text-base text-emerald-800 flex items-center gap-2">
                <i class="fa-solid fa-circle-check text-lg text-emerald-600"></i>
                <span>答對了！「${escapeHtml(q.correctAnswer)}」正是它的${isSyn ? "近義" : "反義"}成語，即將自動進入${isLast ? "結算畫面" : "下一題"}…</span>
              </div>
              <i class="fa-solid fa-spinner fa-spin text-emerald-600 text-sm"></i>
            </div>
          `;
          autoNextTimer = setTimeout(() => {
            autoNextTimer = null;
            if (isLast) finishQuiz();
            else {
              currentIdx += 1;
              renderQuestion();
            }
          }, 750);
          return;
        }

        // 答錯：暫停顯示完整詳解，並提供「下一題」按鈕
        const [enriched] = await fetchIdiomDetailsOnDemand(db, [q.item]);
        q.item = enriched;

        fb.innerHTML = `
          <div class="p-4 rounded-2xl border-2 border-cinnabar bg-rose-50/75 space-y-3 animate-fade-in">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="font-black text-sm sm:text-base text-cinnabar">
                <i class="fa-solid fa-circle-xmark mr-1.5"></i>
                答錯囉！正確${isSyn ? "近義" : "反義"}成語為：【${escapeHtml(q.correctAnswer)}】
              </div>
              <button type="button" id="sa-next-btn-top" class="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black text-xs sm:text-sm shadow cursor-pointer">
                ${isLast ? "查看結算成績" : "下一題"} <i class="fa-solid fa-arrow-right ml-1"></i>
              </button>
            </div>
            <div id="sa-detail-slot"></div>
            <div class="flex justify-end">
              <button type="button" id="sa-next-btn" class="px-6 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black text-sm shadow cursor-pointer">
                ${isLast ? "查看結算成績" : "下一題"} <i class="fa-solid fa-arrow-right ml-1"></i>
              </button>
            </div>
          </div>
        `;

        const renderDetail = () => {
          const slot = fb.querySelector("#sa-detail-slot");
          slot.innerHTML = renderIdiomDetailCardHtml(enriched, activeExpSource, "synant", activeSentenceTier);
          slot.querySelectorAll("[data-speak]").forEach((b) => {
            b.onclick = () => speakZhTW(b.getAttribute("data-speak"), {
              zhuyin: b.getAttribute("data-zhuyin") || enriched.注音,
              idiom: b.getAttribute("data-idiom") || enriched.Cidioms
            });
          });
          slot.querySelectorAll("[data-exp-switch]").forEach((b) => {
            b.onclick = () => {
              activeExpSource = b.getAttribute("data-exp-switch");
              renderDetail();
            };
          });
          slot.querySelectorAll("[data-sen-tier]").forEach((b) => {
            b.onclick = () => {
              activeSentenceTier = b.getAttribute("data-sen-tier");
              renderDetail();
            };
          });
        };
        renderDetail();

        const goNext = () => {
          clearAutoNextTimer();
          if (isLast) finishQuiz();
          else {
            currentIdx += 1;
            renderQuestion();
          }
        };
        fb.querySelector("#sa-next-btn").onclick = goNext;
        fb.querySelector("#sa-next-btn-top").onclick = goNext;
      };

      qArea.querySelectorAll(".sa-opt-btn").forEach((btn) => {
        btn.onclick = () => {
          if (answered) return;
          window.SoundFX?.playTap();
          selectedVal = btn.getAttribute("data-val");
          renderQuestion(true);
        };
      });

      const confirmBtn = qArea.querySelector("#sa-confirm-opt-btn");
      if (confirmBtn) {
        confirmBtn.onclick = (e) => {
          e.stopPropagation();
          submitSelectedAnswer();
        };
      }
    };

    const finishQuiz = async () => {
      const total = correctCount + wrongCount;
      let reward = null;
      if (store && total > 0) {
        reward = await store.recordQuizSession("synant", { correctCount, totalCount: total });
      }

      if (isWrongMode && wrongReviewCorrectItems.length > 0) {
        const toRemove = await showWrongReviewModal(wrongReviewCorrectItems);
        if (toRemove.length > 0) {
          await removeWrongIdioms(uid, db, wrongBook, POOL_RECOGNITION, toRemove);
          window.showToast?.(`已從認讀錯題本移出 ${toRemove.length} 則成語`, "success");
        }
      }

      const libMeta = getLibraryMeta(masteryConfig, activeQuizLibraryId);

      if (total > 0) {
        if (correctCount / total >= 0.8) window.SoundFX?.playVictory();
        else if (reward?.grantedPoints > 0) window.SoundFX?.playCoin();
      }
      showQuizResultModal({
        title: isWrongMode ? "近反義成語錯題複習結算" : `近反義成語辨析結算（${libMeta.name}）`,
        libraryName: libMeta.name,
        correctCount,
        totalCount: total,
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
          container.querySelector("#sa-quiz-panel").classList.add("hidden");
          container.querySelector("#sa-config-panel").classList.remove("hidden");
          renderLibrarySelect();
          refreshInfo();
        }
      });
    };

    container.querySelector("#sa-start-btn").onclick = async () => {
      selectedLevel = levelSel.value || "ALL";
      const mode = modeSel.value || "mixed";
      const countVal = countSel.value || "10";
      selectedMode = mode;
      selectedCount = countVal;
      persistPrefs();
      isWrongMode = countVal === "wrong";
      wrongReviewCorrectItems = [];
      activeQuizLibraryId = libSelEl.value || SYSTEM_LIBRARY_ID;

      questions = [];
      if (isWrongMode) {
        const { totalWrong, eligible: wrongEligible } = getWrongEligible(mode);
        if (totalWrong === 0) {
          window.showToast?.("認讀錯題本目前是空的，太棒了！請選擇其他模式開始練習。", "info");
          return;
        }
        const hydratedWrong = await fetchIdiomBasicsOnDemand(db, wrongEligible.slice(0, 14));
        for (const it of hydratedWrong) {
          if (questions.length >= 10) break;
          const built = buildSynAntQuestion(it, mode, fullBank);
          if (built) questions.push(built);
        }
        if (questions.length === 0) {
          window.showToast?.("認讀錯題本中的成語目前沒有符合此方向的近／反義資料，請改選「近義＋反義綜合辨析」或前往「核心釋義選擇」複習錯題。", "warn");
          return;
        }
      } else {
        const count = Number(countVal) || 10;
        const { libMeta, unmastered, allInLib, eligibleAll } = getEligibleInfo();

        let pool = [];
        if (!libMeta.isSystem) {
          if (unmastered.length > 0) {
            pool = unmastered;
          } else if (allInLib.length > 0) {
            window.showToast?.(`自訂題庫「${libMeta.name}」符合條件的成語皆已熟練！已載入本題庫全部 ${allInLib.length} 則供總複習。`, "info");
            pool = allInLib;
          }
        } else {
          pool = unmastered.length >= 4 ? unmastered : eligibleAll;
        }

        const eligible = [...pool].sort(() => Math.random() - 0.5).slice(0, count + 6);
        const hydratedPool = await fetchIdiomBasicsOnDemand(db, eligible);
        for (const it of hydratedPool) {
          if (questions.length >= count) break;
          const built = buildSynAntQuestion(it, mode, fullBank);
          if (built) questions.push(built);
        }

        if (questions.length === 0) {
          window.showToast?.(
            !libMeta.isSystem
              ? `自訂題庫「${libMeta.name}」內目前沒有具近／反義資料且符合難度的成語，請先至「個人資料 → 題庫設定」補充成語或改選「全部分級」。`
              : "目前難度下沒有可組成近反義題目的成語，請改選「全部分級」。",
            "warn"
          );
          return;
        }
      }

      currentIdx = 0;
      correctCount = 0;
      wrongCount = 0;
      roundTestedItems = [];
      container.querySelector("#sa-ok").textContent = "0";
      container.querySelector("#sa-err").textContent = "0";
      container.querySelector("#sa-config-panel").classList.add("hidden");
      container.querySelector("#sa-quiz-panel").classList.remove("hidden");
      renderQuestion();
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
