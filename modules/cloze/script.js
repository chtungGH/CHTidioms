// modules/cloze/script.js
// 模式 2：情境例句克漏字
// - 精簡設定：取消主題、結構、排除；保留難度、分級例句（低年級/中高年級/教育部/混合）、挖空提示、作答方式、批次複習、4種解釋
// - 支援依資料庫注音精準發音與詳解機動切換簡單版

import {
  IDIOM_LEVELS,
  getFirebaseDb,
  getLevelMeta,
  getSentenceTierMeta,
  getSentencesByTier,
  speakZhTW,
  escapeHtml
} from "../../assets/js/firebaseConfig.js";
import { isTrialMode, openUpgradeGate } from "../../assets/js/accessGate.js";
import {
  SYSTEM_LIBRARY_ID,
  loadSharedIdiomBank,
  loadIdiomMasteryState,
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
  POOL_CLOZE,
  loadWrongBook,
  recordWrongIdiom,
  removeWrongIdioms,
  getWrongPoolCount,
  getWrongPoolIdioms,
  showWrongReviewModal
} from "../../assets/js/wrongBook.js";
import {
  renderSentenceTierSelectHtml,
  renderIdiomDetailCardHtml
} from "../../assets/js/expSelectorUI.js";

const CLOZE_PREFS_PREFIX = "chtidiom_cloze_prefs_v1_";

function loadClozePrefs(uid, fallbackTier = "low") {
  const defaults = {
    level: "ALL",
    sentenceTier: fallbackTier || "low",
    hintMode: "none",
    countMode: "10",
    answerMode: "tiles"
  };
  try {
    const raw = localStorage.getItem(`${CLOZE_PREFS_PREFIX}${uid || "50TEST"}`);
    if (!raw) return defaults;
    const p = JSON.parse(raw);
    if (!p || typeof p !== "object") return defaults;
    return {
      level: ["ALL", "Lv1", "Lv2", "Lv3", "Lv4"].includes(p.level) ? p.level : defaults.level,
      sentenceTier: ["all", "low", "mid", "edu"].includes(p.sentenceTier) ? p.sentenceTier : defaults.sentenceTier,
      hintMode: ["none", "first", "pos13"].includes(p.hintMode) ? p.hintMode : defaults.hintMode,
      countMode: ["10", "20", "infinite", "wrong"].includes(p.countMode) ? p.countMode : defaults.countMode,
      answerMode: ["tiles", "type"].includes(p.answerMode) ? p.answerMode : defaults.answerMode
    };
  } catch {
    return defaults;
  }
}

function saveClozePrefs(uid, prefs) {
  try {
    localStorage.setItem(`${CLOZE_PREFS_PREFIX}${uid || "50TEST"}`, JSON.stringify(prefs));
  } catch {}
}
import { showQuizResultModal } from "../../assets/js/quizResultModal.js";

function buildHintPattern(idiom, hintMode) {
  const chars = [...String(idiom || "")];
  if (chars.length !== 4) return chars.map(() => "＿").join("");
  if (hintMode === "first") return `${chars[0]} ＿ ＿ ＿`;
  if (hintMode === "pos13") return `${chars[0]} ＿ ${chars[2]} ＿`;
  return "＿ ＿ ＿ ＿";
}

function pickSentenceForIdiom(item, tier = "low") {
  const res = getSentencesByTier(item, tier);
  const exactPool = res.list.filter((s) => s && s.includes(item.Cidioms));
  if (exactPool.length > 0) {
    return {
      text: exactPool[Math.floor(Math.random() * exactPool.length)],
      usedTier: res.usedTier
    };
  }
  if (res.list.length > 0) {
    return {
      text: res.list[Math.floor(Math.random() * res.list.length)],
      usedTier: res.usedTier
    };
  }
  return {
    text: `請根據語意，填入符合「${item.exp1 || item.exp2 || ""}」意思的成語：（${item.Cidioms}）。`,
    usedTier: tier
  };
}

export default {
  id: "cloze",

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
    const savedPrefs = loadClozePrefs(uid, store?.getDefaultSentenceTier?.() || "low");
    let selectedLevel = savedPrefs.level;
    let sentenceTier = savedPrefs.sentenceTier;
    let hintMode = savedPrefs.hintMode;       // "none" | "first" | "pos13"
    let countMode = savedPrefs.countMode;     // "10" | "20" | "infinite" | "wrong"
    let answerMode = savedPrefs.answerMode;   // "tiles" | "type"

    const persistPrefs = () => {
      saveClozePrefs(uid, {
        level: selectedLevel,
        sentenceTier,
        hintMode,
        countMode,
        answerMode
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
    let wrongReviewCorrectItems = [];
    let roundTestedItems = [];

    let currentSentence = "";
    let currentSentenceTierUsed = sentenceTier;
    let selectedTileSlots = [];
    let tilePool = [];
    let autoNextTimer = null;

    const clearAutoNextTimer = () => {
      if (autoNextTimer) {
        clearTimeout(autoNextTimer);
        autoNextTimer = null;
      }
    };

    container.innerHTML = `
      <div class="space-y-4 animate-fade-in">
        <div class="academy-card p-4 flex flex-wrap items-center justify-between gap-3">
          <button type="button" id="c-back-btn" class="px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs font-bold text-inkText cursor-pointer">
            <i class="fa-solid fa-arrow-left mr-1"></i> 返回測驗大廳
          </button>
          <div class="font-serif font-black text-base text-indigoInk">情境例句克漏字</div>
          <div class="flex flex-wrap items-center gap-2 text-xs font-bold">
            ${store?.renderDailyCapPillHtml?.("cloze") || ""}
            <span id="c-lives" class="hidden text-base tracking-widest">❤️❤️❤️</span>
            <span class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700">✓ <span id="c-stat-ok">0</span></span>
            <span class="px-2.5 py-1 rounded-lg bg-rose-50 text-cinnabar">✗ <span id="c-stat-err">0</span></span>
          </div>
        </div>

        <!-- 精簡設定面板（無主題、無結構、無排除；含分級例句與解釋來源） -->
        <div id="c-config-panel" class="academy-card p-5 sm:p-7 space-y-5">
          <div class="pb-3 border-b border-stone-100">
            <h2 class="font-serif ui-section-title font-black text-indigoInk">情境例句克漏字設定</h2>
            <p class="ui-desc text-mutedText mt-0.5">支援三級例句切換，測驗中可隨時切換點選字塊或手動輸入</p>
          </div>

          ${trial ? `
            <div class="p-3 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-between gap-2 text-xs text-amber-950">
              <span><i class="fa-solid fa-lock text-amber-600 mr-1"></i> 試用模式開放固定 50 則跨級成語例句。</span>
              <button type="button" id="c-upgrade-btn" class="px-3 py-1 rounded-lg bg-cinnabar text-white font-black shrink-0 cursor-pointer">輸入序號</button>
            </div>
          ` : ""}

          <!-- 四大精簡下拉設定（自動記憶本機預設值） -->
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label for="c-filter-level" class="block text-xs font-black text-indigoInk mb-1.5">難度分級</label>
              <select id="c-filter-level" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-inkText cursor-pointer focus:outline-none focus:border-indigoInk">
                <option value="ALL" ${selectedLevel === "ALL" ? "selected" : ""}>全部分級</option>
                ${IDIOM_LEVELS.map((lv) => `<option value="${lv.key}" ${selectedLevel === lv.key ? "selected" : ""}>${lv.label}（${lv.key}）</option>`).join("")}
              </select>
            </div>

            <div>
              <label for="c-sen-tier-select" class="block text-xs font-black text-indigoInk mb-1.5">例句分級</label>
              ${renderSentenceTierSelectHtml("c-sen-tier-select", sentenceTier, { includeAll: true, className: "w-full bg-paper border border-stone-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-inkText cursor-pointer focus:outline-none focus:border-indigoInk" })}
            </div>

            <div>
              <label for="c-hint-select" class="block text-xs font-black text-indigoInk mb-1.5">提示方式</label>
              <select id="c-hint-select" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-inkText cursor-pointer focus:outline-none focus:border-indigoInk">
                <option value="none" ${hintMode === "none" ? "selected" : ""}>都不出現（＿＿＿＿）</option>
                <option value="first" ${hintMode === "first" ? "selected" : ""}>出現首字（一＿＿＿）</option>
                <option value="pos13" ${hintMode === "pos13" ? "selected" : ""}>出現兩字（一＿百＿）</option>
              </select>
            </div>

            <div>
              <label for="c-count-select" class="block text-xs font-black text-indigoInk mb-1.5">題數與挑戰模式</label>
              <select id="c-count-select" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-bold text-inkText cursor-pointer focus:outline-none focus:border-indigoInk">
                <option value="10" ${countMode === "10" ? "selected" : ""}>10 題練習</option>
                <option value="20" ${countMode === "20" ? "selected" : ""}>20 題練習</option>
                <option value="infinite" ${countMode === "infinite" ? "selected" : ""}>❤️ 三條命無限挑戰</option>
                <option id="c-count-wrong-opt" value="wrong" ${countMode === "wrong" ? "selected" : ""}>📌 錯題複習（0 題）</option>
              </select>
            </div>
          </div>

          <!-- 出題題庫選擇（全系統題庫 或 自訂個人題庫） -->
          <div class="p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
            <div class="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              <label for="c-library-select" class="font-black text-indigoInk shrink-0">
                <i class="fa-solid fa-layer-group mr-1"></i>出題題庫：
              </label>
              <select id="c-library-select" class="flex-1 min-w-[200px] max-w-md bg-white border border-indigo-300 rounded-lg px-3 py-2 text-xs sm:text-sm font-bold text-indigoInk cursor-pointer"></select>
            </div>
            <div class="flex items-center justify-between sm:justify-end gap-3 shrink-0">
              <span id="c-lib-info" class="font-mono text-[11px] font-bold text-indigoInk">--</span>
              <a href="#profile" class="text-xs font-bold text-indigoInk hover:underline shrink-0">
                <i class="fa-solid fa-sliders mr-0.5"></i>題庫設定
              </a>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span id="c-pool-count" class="text-xs font-bold text-emerald-800 bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-200">載入中...</span>
            <button type="button" id="c-start-btn" class="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-black text-sm shadow transition cursor-pointer">
              <i class="fa-solid fa-pen-nib mr-1.5"></i> 開始測驗
            </button>
          </div>
        </div>

        <!-- 測驗進行區 -->
        <div id="c-quiz-panel" class="hidden academy-card p-5 sm:p-7 space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-100">
            <span id="c-progress-badge" class="px-3 py-1 rounded-full bg-emerald-700 text-white text-xs font-black">第 1 / 10 題</span>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              ${renderSentenceTierSelectHtml("c-live-tier", sentenceTier, { includeAll: true })}
              <select id="c-live-hint" class="bg-paper border border-stone-300 rounded-lg px-2.5 py-1.5 font-bold text-inkText cursor-pointer">
                <option value="none">提示：都不出現</option>
                <option value="first">提示：出現首字</option>
                <option value="pos13">提示：出現兩字</option>
              </select>
              <select id="c-live-mode" class="bg-paper border border-stone-300 rounded-lg px-2.5 py-1.5 font-bold text-inkText cursor-pointer">
                <option value="tiles">作答：點選字塊</option>
                <option value="type">作答：打字輸入</option>
              </select>
            </div>
          </div>

          <div id="c-question-area" class="space-y-4"></div>
          <div id="c-feedback-area" class="hidden space-y-3"></div>
        </div>
      </div>
    `;

    container.querySelector("#c-back-btn").onclick = () => { window.location.hash = "lobby"; };
    const upBtn = container.querySelector("#c-upgrade-btn");
    if (upBtn) upBtn.onclick = () => openUpgradeGate();

    const levelSel = container.querySelector("#c-filter-level");
    const tierSel = container.querySelector("#c-sen-tier-select");
    const hintSel = container.querySelector("#c-hint-select");
    const countSel = container.querySelector("#c-count-select");
    const liveTierSel = container.querySelector("#c-live-tier");

    tierSel.onchange = () => {
      sentenceTier = tierSel.value;
      if (liveTierSel) liveTierSel.value = sentenceTier;
      persistPrefs();
    };
    liveTierSel.onchange = () => {
      sentenceTier = liveTierSel.value;
      if (tierSel) tierSel.value = sentenceTier;
      persistPrefs();
      if (!answered && quizList[currentIdx]) {
        const picked = pickSentenceForIdiom(quizList[currentIdx], sentenceTier);
        currentSentence = picked.text;
        currentSentenceTierUsed = picked.usedTier;
        renderCurrentQuestion(true);
      }
    };
    hintSel.onchange = () => {
      hintMode = hintSel.value || "none";
      persistPrefs();
    };
    countSel.onchange = () => {
      countMode = countSel.value || "10";
      persistPrefs();
    };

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

    const getLevel = () => levelSel?.value || "ALL";
    const libSelEl = container.querySelector("#c-library-select");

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
      const filtered = filterIdiomsByCriteria(fullBank, { level: getLevel() });
      const libMeta = getLibraryMeta(masteryConfig, activeQuizLibraryId);
      const unmasteredPool = buildQuizPool(filtered, masteryByLibrary, masteryConfig, {
        excludeMastered: true,
        libraryId: libMeta.id
      });
      const allInLib = buildQuizPool(filtered, masteryByLibrary, masteryConfig, {
        excludeMastered: false,
        libraryId: libMeta.id
      });

      container.querySelector("#c-lib-info").textContent = `門檻 ${libMeta.threshold} 次`;
      if (libMeta.isSystem) {
        const effective = unmasteredPool.length >= 4 ? unmasteredPool.length : filtered.length;
        container.querySelector("#c-pool-count").textContent = `全系統題庫符合難度：${filtered.length} 則（未熟練可出題 ${effective} 則）`;
      } else if (allInLib.length === 0) {
        container.querySelector("#c-pool-count").textContent = `自訂題庫「${libMeta.name}」目前符合難度：0 則（請至題庫設定加入成語）`;
      } else if (unmasteredPool.length === 0) {
        container.querySelector("#c-pool-count").textContent = `自訂題庫「${libMeta.name}」${allInLib.length} 則已全數熟練（開考將複習本庫全部成語）`;
      } else {
        container.querySelector("#c-pool-count").textContent = `自訂題庫「${libMeta.name}」符合難度：${unmasteredPool.length} / ${allInLib.length} 則待練`;
      }
      const wrongOpt = container.querySelector("#c-count-wrong-opt");
      if (wrongOpt) wrongOpt.textContent = `📌 錯題複習（${getWrongPoolCount(wrongBook, POOL_CLOZE)} 題）`;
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

    const liveHintSel = container.querySelector("#c-live-hint");
    const liveModeSel = container.querySelector("#c-live-mode");
    liveHintSel.onchange = () => {
      hintMode = liveHintSel.value;
      if (hintSel) hintSel.value = hintMode;
      persistPrefs();
      if (!answered) renderCurrentQuestion(true);
    };
    liveModeSel.onchange = () => {
      answerMode = liveModeSel.value;
      persistPrefs();
      if (!answered) renderCurrentQuestion(true);
    };

    const FALLBACK_NOISE_CHARS = [
      "風", "雨", "山", "水", "天", "地", "人", "心", "明", "月",
      "春", "秋", "花", "木", "龍", "虎", "金", "石", "千", "萬",
      "高", "遠", "清", "和", "道", "德", "文", "武", "光", "影"
    ];
    const TOTAL_TILE_COUNT = 20;

    /**
     * 每題只建立一次固定 20 字候選盤（4 個正解字 ＋ 16 個不重複干擾字），
     * 答題過程中切換提示方式絕不重新洗牌，位置完全不動。
     */
    const buildFixedTilePool = (item) => {
      const targetChars = [...String(item.Cidioms || "").trim()];
      const targetSet = new Set(targetChars);
      const neededNoise = Math.max(0, TOTAL_TILE_COUNT - targetChars.length);
      const noiseSet = new Set();

      const others = fullBank
        .filter((x) => x._idKey !== item._idKey && x.Cidioms)
        .sort(() => Math.random() - 0.5);

      for (const o of others) {
        if (noiseSet.size >= neededNoise) break;
        for (const ch of [...o.Cidioms]) {
          if (noiseSet.size >= neededNoise) break;
          if (ch && !targetSet.has(ch) && !noiseSet.has(ch)) {
            noiseSet.add(ch);
          }
        }
      }
      for (const ch of FALLBACK_NOISE_CHARS) {
        if (noiseSet.size >= neededNoise) break;
        if (!targetSet.has(ch) && !noiseSet.has(ch)) {
          noiseSet.add(ch);
        }
      }

      const rawEntries = [
        ...targetChars.map((ch, slotIdx) => ({ ch, targetSlotIdx: slotIdx })),
        ...[...noiseSet].map((ch) => ({ ch, targetSlotIdx: -1 }))
      ].sort(() => Math.random() - 0.5);

      tilePool = rawEntries.map((entry, idx) => ({
        id: idx,
        ch: entry.ch,
        targetSlotIdx: entry.targetSlotIdx,
        used: false,
        lockedByHint: false
      }));
      selectedTileSlots = targetChars.map(() => ({ ch: "", locked: false, tileId: null }));
    };

    /**
     * 依目前 hintMode 同步上方字格與下方固定 20 字盤狀態：
     * 已提示的字格鎖定，下方對應字塊留在原地直接變灰（lockedByHint = true），其餘字塊位置不變。
     */
    const syncTileSlotsWithHint = (item) => {
      const targetChars = [...String(item.Cidioms || "").trim()];
      const prevSlots = selectedTileSlots.length === targetChars.length ? selectedTileSlots : [];

      const isSlotLocked = (i) =>
        (hintMode === "first" && i === 0) ||
        (hintMode === "pos13" && (i === 0 || i === 2));

      tilePool.forEach((t) => {
        t.used = false;
        t.lockedByHint = false;
      });

      const nextSlots = targetChars.map((ch, i) => {
        if (!isSlotLocked(i)) return { ch: "", locked: false, tileId: null };
        let tile = tilePool.find((t) => t.targetSlotIdx === i && !t.used);
        if (!tile) tile = tilePool.find((t) => t.ch === ch && !t.used);
        if (tile) {
          tile.used = true;
          tile.lockedByHint = true;
        }
        return { ch, locked: true, tileId: tile ? tile.id : null };
      });

      // 保留使用者在非提示格已填入且未與新提示衝突的字塊
      for (let i = 0; i < nextSlots.length; i++) {
        if (nextSlots[i].locked) continue;
        const prev = prevSlots[i];
        if (prev && !prev.locked && prev.ch && prev.tileId !== null && prev.tileId !== undefined) {
          const tile = tilePool.find((t) => t.id === prev.tileId);
          if (tile && !tile.used) {
            tile.used = true;
            nextSlots[i] = { ch: tile.ch, locked: false, tileId: tile.id };
          }
        }
      }

      selectedTileSlots = nextSlots;
    };

    const handleJudge = async (item, userAnswer) => {
      if (answered) return;
      answered = true;
      const cleanUser = String(userAnswer || "").trim();
      const isCorrect = cleanUser === item.Cidioms;

      if (isCorrect) {
        correctCount += 1;
        window.SoundFX?.playCorrect();
        if (isWrongMode) wrongReviewCorrectItems.push(item);
      } else {
        wrongCount += 1;
        window.SoundFX?.playWrong();
        if (isInfinite) {
          lives = Math.max(0, lives - 1);
          container.querySelector("#c-lives").textContent = "❤️".repeat(lives) + "🖤".repeat(3 - lives);
        }
        await recordWrongIdiom(uid, db, wrongBook, POOL_CLOZE, item._idKey);
      }

      container.querySelector("#c-stat-ok").textContent = String(correctCount);
      container.querySelector("#c-stat-err").textContent = String(wrongCount);

      const res = await recordIdiomAttempt(uid, db, masteryByLibrary, masteryConfig, item._idKey, isCorrect, activeQuizLibraryId);
      masteryConfig = res.config;
      roundTestedItems.push({
        item,
        isCorrect,
        correctTimes: getCorrectCount(res.nextStatus),
        threshold: res.threshold,
        alreadyMastered: isInMasteredBank(res.nextStatus)
      });

      const fb = container.querySelector("#c-feedback-area");
      const isLast = !isInfinite && currentIdx >= quizList.length - 1;
      const isDead = isInfinite && lives <= 0;

      fb.classList.remove("hidden");

      // 答對時顯示簡潔正確提示，隨即自動進入下一題
      if (isCorrect) {
        fb.innerHTML = `
          <div class="p-4 rounded-2xl border-2 border-emerald-500 bg-emerald-50/80 flex items-center justify-between gap-3 animate-fade-in">
            <div class="font-black text-sm sm:text-base text-emerald-800 flex items-center gap-2">
              <i class="fa-solid fa-circle-check text-lg text-emerald-600"></i>
              <span>答對了！【${escapeHtml(item.Cidioms)}】即將自動進入${isLast ? "結算畫面" : "下一題"}…</span>
            </div>
            <i class="fa-solid fa-spinner fa-spin text-emerald-600 text-sm"></i>
          </div>
        `;
        clearAutoNextTimer();
        autoNextTimer = setTimeout(() => {
          autoNextTimer = null;
          if (isLast) finishQuiz();
          else {
            currentIdx += 1;
            renderCurrentQuestion(false);
          }
        }, 750);
        return;
      }

      // 答錯時暫停：下方出現完整例句與成語詳解，旁邊附「下一題」按鈕
      let detailSenTier = sentenceTier === "all" ? "low" : sentenceTier;

      const renderDetailInto = () => {
        const slot = fb.querySelector("#c-detail-slot");
        if (!slot) return;
        slot.innerHTML = renderIdiomDetailCardHtml(item, activeExpSource, "cloze", detailSenTier);
        slot.querySelectorAll("[data-speak]").forEach((b) => {
          b.onclick = () => speakZhTW(b.getAttribute("data-speak"), {
            zhuyin: b.getAttribute("data-zhuyin") || item.注音,
            idiom: b.getAttribute("data-idiom") || item.Cidioms
          });
        });
        slot.querySelectorAll("[data-exp-switch]").forEach((b) => {
          b.onclick = () => {
            activeExpSource = b.getAttribute("data-exp-switch");
            renderDetailInto();
          };
        });
        slot.querySelectorAll("[data-sen-tier]").forEach((b) => {
          b.onclick = () => {
            detailSenTier = b.getAttribute("data-sen-tier");
            renderDetailInto();
          };
        });
      };

      fb.innerHTML = `
        <div class="p-4 rounded-2xl border-2 border-cinnabar bg-rose-50/75 space-y-3 animate-fade-in">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="font-black text-sm sm:text-base text-cinnabar">
              <i class="fa-solid fa-circle-xmark mr-1.5"></i>
              答錯囉！你填的是「${escapeHtml(cleanUser || "空白")}」，正確答案為：【${escapeHtml(item.Cidioms)}】
            </div>
            <div class="flex items-center gap-2">
              <button type="button" id="c-speak-full-sen" class="speak-btn px-2.5 py-1.5 rounded-lg bg-white border border-stone-300 text-xs font-bold text-indigoInk cursor-pointer">
                <i class="fa-solid fa-volume-high mr-1"></i>朗讀例句
              </button>
              <button type="button" id="c-next-btn-top" class="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-black text-xs sm:text-sm shadow cursor-pointer">
                ${isDead || isLast ? "查看結算成績" : "下一題"} <i class="fa-solid fa-arrow-right ml-1"></i>
              </button>
            </div>
          </div>
          <p class="text-sm font-bold text-inkText bg-white p-3 rounded-xl border border-stone-200">${escapeHtml(currentSentence)}</p>
          <div id="c-detail-slot"></div>
          <div class="flex justify-end">
            <button type="button" id="c-next-btn" class="px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-black text-sm shadow cursor-pointer">
              ${isDead || isLast ? "查看結算成績" : "下一題"} <i class="fa-solid fa-arrow-right ml-1"></i>
            </button>
          </div>
        </div>
      `;

      renderDetailInto();
      fb.querySelector("#c-speak-full-sen").onclick = () => speakZhTW(currentSentence, { idiom: item.Cidioms, zhuyin: item.注音 });
      const goNext = () => {
        clearAutoNextTimer();
        if (isDead || isLast) finishQuiz();
        else {
          currentIdx += 1;
          renderCurrentQuestion(false);
        }
      };
      fb.querySelector("#c-next-btn").onclick = goNext;
      fb.querySelector("#c-next-btn-top").onclick = goNext;
    };

    const renderCurrentQuestion = (keepSentence = false) => {
      clearAutoNextTimer();
      const item = quizList[currentIdx];
      if (!item) {
        finishQuiz();
        return;
      }

      if (!keepSentence) {
        answered = false;
        container.querySelector("#c-feedback-area").classList.add("hidden");
        const picked = pickSentenceForIdiom(item, sentenceTier);
        currentSentence = picked.text;
        currentSentenceTierUsed = picked.usedTier;
        buildFixedTilePool(item);
      }
      syncTileSlotsWithHint(item);

      container.querySelector("#c-progress-badge").textContent = isInfinite
        ? `無限挑戰・第 ${currentIdx + 1} 題`
        : `第 ${currentIdx + 1} / ${quizList.length} 題`;

      const lvMeta = getLevelMeta(item.Level);
      const tierMeta = getSentenceTierMeta(currentSentenceTierUsed);
      const hintPattern = buildHintPattern(item.Cidioms, hintMode);
      const maskedSentence = currentSentence.includes(item.Cidioms)
        ? currentSentence.replaceAll(item.Cidioms, `【 ${hintPattern} 】`)
        : `${currentSentence}（請填入：【 ${hintPattern} 】）`;

      const qArea = container.querySelector("#c-question-area");
      const sentenceCard = `
        <div class="p-5 sm:p-6 rounded-2xl bg-paper border border-stone-200 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-1.5">
              <span class="px-2.5 py-0.5 rounded-md text-xs font-black border ${lvMeta.badgeClass}">${lvMeta.label}</span>
              <span class="px-2.5 py-0.5 rounded-md text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">${escapeHtml(tierMeta.label)}</span>
            </div>
            <span class="text-xs font-bold text-emerald-700">提示：${escapeHtml(hintPattern)}</span>
          </div>
          <p class="text-base sm:text-xl font-bold text-inkText leading-loose">「${escapeHtml(maskedSentence)}」</p>
        </div>
      `;

      if (answerMode === "tiles") {
        qArea.innerHTML = `${sentenceCard}<div id="c-tiles-workspace" class="space-y-4"></div>`;
        const ws = qArea.querySelector("#c-tiles-workspace");

        const renderTilesUI = () => {
          ws.innerHTML = `
            <div class="flex items-center justify-center gap-2.5 sm:gap-3">
              ${selectedTileSlots.map((slot, i) => `
                <button type="button" data-slot-idx="${i}" ${slot.locked ? "disabled" : ""} class="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl border-2 font-serif text-2xl sm:text-3xl font-black flex items-center justify-center transition ${
                  slot.locked
                    ? "bg-amber-50 border-amber-400 text-amber-900 cursor-not-allowed"
                    : slot.ch
                      ? "bg-indigoInk text-white border-indigoInk shadow cursor-pointer"
                      : "bg-white border-dashed border-stone-300 text-stone-300"
                }">
                  ${escapeHtml(slot.ch || (i + 1))}
                </button>
              `).join("")}
            </div>
            <p class="text-center text-[11px] text-mutedText">點擊下方字塊填入空格，點擊上方已填字格可退回</p>
            <div id="c-tile-grid" class="grid grid-cols-5 sm:grid-cols-10 gap-2 max-w-2xl mx-auto">
              ${tilePool.map((t) => `
                <button type="button" data-tile-id="${t.id}" ${t.used ? "disabled" : ""} class="grid-tile w-full aspect-square rounded-xl border-2 font-serif text-xl sm:text-2xl font-black flex items-center justify-center transition ${
                  t.used ? "bg-stone-100 border-stone-200 text-stone-300 cursor-not-allowed" : "bg-white border-stone-300 hover:border-indigoInk text-inkText shadow-sm cursor-pointer"
                }">${escapeHtml(t.ch)}</button>
              `).join("")}
            </div>
            <div class="flex justify-center gap-2.5 pt-2">
              <button type="button" id="c-tiles-clear" class="px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs font-bold text-inkText cursor-pointer">清除重填</button>
              <button type="button" id="c-tiles-submit" class="px-7 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-black text-sm shadow cursor-pointer">送出答案</button>
            </div>
          `;

          ws.querySelectorAll("[data-tile-id]").forEach((btn) => {
            btn.onclick = () => {
              if (answered) return;
              const id = Number(btn.getAttribute("data-tile-id"));
              const tile = tilePool.find((x) => x.id === id);
              const emptySlot = selectedTileSlots.find((s) => !s.locked && !s.ch);
              if (!tile || tile.used || !emptySlot) return;
              window.SoundFX?.playTap();
              tile.used = true;
              emptySlot.ch = tile.ch;
              emptySlot.tileId = tile.id;
              renderTilesUI();
            };
          });

          ws.querySelectorAll("[data-slot-idx]").forEach((btn) => {
            btn.onclick = () => {
              if (answered) return;
              const idx = Number(btn.getAttribute("data-slot-idx"));
              const slot = selectedTileSlots[idx];
              if (!slot || slot.locked || !slot.ch) return;
              window.SoundFX?.playFlip();
              const tile = tilePool.find((x) => x.id === slot.tileId);
              if (tile && !tile.lockedByHint) tile.used = false;
              slot.ch = "";
              slot.tileId = null;
              renderTilesUI();
            };
          });

          ws.querySelector("#c-tiles-clear").onclick = () => {
            if (answered) return;
            window.SoundFX?.playFlip();
            selectedTileSlots.forEach((s) => {
              if (!s.locked) {
                s.ch = "";
                s.tileId = null;
              }
            });
            tilePool.forEach((t) => {
              if (!t.lockedByHint) t.used = false;
            });
            renderTilesUI();
          };

          ws.querySelector("#c-tiles-submit").onclick = () => {
            const ans = selectedTileSlots.map((s) => s.ch).join("");
            if (ans.length < item.Cidioms.length) {
              window.showToast?.("請先把四個字格都填滿喔！", "warn");
              return;
            }
            handleJudge(item, ans);
          };
        };

        renderTilesUI();
      } else {
        qArea.innerHTML = `
          ${sentenceCard}
          <form id="c-type-form" class="flex flex-col sm:flex-row gap-2.5">
            <input type="text" id="c-type-input" autocomplete="off" placeholder="請輸入完整四字成語（提示：${escapeHtml(hintPattern)}）" class="flex-1 px-4 py-3.5 rounded-xl bg-white border-2 border-stone-300 focus:border-emerald-700 focus:outline-none text-base font-serif font-bold tracking-widest text-inkText" />
            <button type="submit" class="px-7 py-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-black text-sm shadow cursor-pointer">送出答案</button>
          </form>
        `;
        const form = qArea.querySelector("#c-type-form");
        const input = qArea.querySelector("#c-type-input");
        input.focus();
        form.onsubmit = (e) => {
          e.preventDefault();
          if (!input.value.trim()) {
            window.showToast?.("請先輸入成語！", "warn");
            return;
          }
          handleJudge(item, input.value.trim());
        };
      }
    };

    const finishQuiz = async () => {
      const total = correctCount + wrongCount;
      let reward = null;
      if (store && total > 0) {
        reward = await store.recordQuizSession("cloze", { correctCount, totalCount: total });
      }
      if (isWrongMode && wrongReviewCorrectItems.length > 0) {
        const toRemove = await showWrongReviewModal(wrongReviewCorrectItems);
        if (toRemove.length > 0) {
          await removeWrongIdioms(uid, db, wrongBook, POOL_CLOZE, toRemove);
          window.showToast?.(`已從填空錯題本移出 ${toRemove.length} 則成語`, "success");
        }
      }
      const libMeta = getLibraryMeta(masteryConfig, activeQuizLibraryId);

      if (total > 0) {
        if (correctCount / total >= 0.8) window.SoundFX?.playVictory();
        else if (reward?.grantedPoints > 0) window.SoundFX?.playCoin();
      }
      showQuizResultModal({
        title: `情境例句克漏字結算（${libMeta.name}）`,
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
          container.querySelector("#c-quiz-panel").classList.add("hidden");
          container.querySelector("#c-config-panel").classList.remove("hidden");
          renderLibrarySelect();
          refreshCounts();
        }
      });
    };

    container.querySelector("#c-start-btn").onclick = async () => {
      selectedLevel = levelSel.value || "ALL";
      hintMode = hintSel.value || "none";
      sentenceTier = tierSel.value || "low";
      countMode = countSel.value || "10";
      const countVal = countMode;
      activeQuizLibraryId = libSelEl.value || SYSTEM_LIBRARY_ID;
      persistPrefs();
      const libMeta = getLibraryMeta(masteryConfig, activeQuizLibraryId);

      liveHintSel.value = hintMode;
      liveModeSel.value = answerMode;
      liveTierSel.value = sentenceTier;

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
        selected = getWrongPoolIdioms(fullBank, wrongBook, POOL_CLOZE, 10);
        if (selected.length === 0) {
          window.showToast?.("填空錯題本目前是空的！請選擇其他模式開始。", "info");
          return;
        }
      } else {
        const filtered = filterIdiomsByCriteria(fullBank, { level: getLevel() });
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
            window.showToast?.("符合難度的可出題成語不足 4 則，請改選「全部分級」。", "warn");
            return;
          }
        }
        selected = pool.slice(0, isInfinite ? pool.length : (Number(countVal) || 10));
      }

      quizList = await fetchIdiomDetailsOnDemand(db, selected);
      container.querySelector("#c-stat-ok").textContent = "0";
      container.querySelector("#c-stat-err").textContent = "0";
      const livesEl = container.querySelector("#c-lives");
      livesEl.classList.toggle("hidden", !isInfinite);
      livesEl.textContent = "❤️❤️❤️";

      container.querySelector("#c-config-panel").classList.add("hidden");
      container.querySelector("#c-quiz-panel").classList.remove("hidden");
      renderCurrentQuestion(false);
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
