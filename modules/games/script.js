// modules/games/script.js
// 成語遊戲主分頁：挑錯字大挑戰、成語拼字挑戰（9/12/16 字兩排免捲動）、成語縱橫填字、主題成語缺字填填看

import {
  EXP_SOURCES,
  IDIOM_LEVELS,
  getFirebaseDb,
  getLevelMeta,
  resolveIdiomExplanation,
  speakZhTW,
  escapeHtml
} from "../../assets/js/firebaseConfig.js";
import { isTrialMode } from "../../assets/js/accessGate.js";
import { loadSharedIdiomBank, fetchIdiomBasicsOnDemand, fetchIdiomDetailsOnDemand } from "../../assets/js/idiomMastery.js";
import { CROSSWORD_PRESETS, generateCrosswordPuzzle } from "../../assets/js/crosswordEngine.js";
import {
  IDIOM_WS_PRESETS,
  generateIdiomWordSearchPuzzle,
  snapLineBetween
} from "../../assets/js/idiomWordSearchEngine.js";
import {
  THEME_TOPICS,
  getTopicMeta,
  getTopicIdioms,
  countTopicsInBank,
  buildThemeBlankQuestion
} from "../../assets/js/themeBlankEngine.js";
import { getTypoEligibleIdioms, buildTypoQuestion } from "../../assets/js/typoGameEngine.js";
import { renderIdiomDetailCardHtml } from "../../assets/js/expSelectorUI.js";
import { getHeroBannerUrl } from "../../assets/js/themes.js?v=20261208g";

function renderGameExpSelectHtml(id, activeKey) {
  return `
    <select id="${id}" class="bg-paper border border-stone-300 rounded-xl px-3 py-2 font-bold text-inkText cursor-pointer" title="切換提示解釋版本">
      ${EXP_SOURCES.map((s) => `<option value="${s.key}" ${s.key === activeKey ? "selected" : ""}>${escapeHtml(s.shortLabel)}</option>`).join("")}
    </select>
  `;
}

export default {
  id: "games",

  init: async function (container) {
    const db = getFirebaseDb();
    const store = window.UserStore;
    const trial = isTrialMode();

    let fullBank = [];

    container.innerHTML = `
      <div class="space-y-6 animate-fade-in">
        <!-- 統一高度主橫幅（成語遊戲；支援繪本書院／青瓷雅韻即時切換） -->
        <section class="hero-banner-wrap relative overflow-hidden rounded-[26px] border-[1.5px] border-[#E2D5BE] bg-[#FBF6EC] min-h-[256px] sm:h-[296px]">
          <img data-hero-page="games" src="${getHeroBannerUrl("games")}" alt="成語遊戲桌遊插畫" class="hero-banner-art absolute inset-0 w-full h-full object-cover object-right pointer-events-none" />
          <div class="hero-banner-scrim absolute inset-0 pointer-events-none" style="background: linear-gradient(90deg, rgba(251,246,236,0.96) 0%, rgba(251,246,236,0.89) 44%, rgba(251,246,236,0.16) 68%, rgba(251,246,236,0) 100%);"></div>
          <div class="relative z-10 h-full flex flex-col justify-center p-6 sm:px-9 sm:py-7 max-w-2xl">
            <div class="flex items-center gap-2 mb-2.5">
              <span class="seal-stamp text-xs px-2.5 py-0.5">趣味成語遊戲</span>
              <span class="ui-caption font-bold text-mutedText">闖關累積文豪點數，兌換典藏卡牌</span>
            </div>
            <h1 class="font-serif text-2xl sm:text-3xl font-black text-indigoInk leading-snug tracking-wide">
              成語遊戲工坊
            </h1>
            <p class="ui-desc text-mutedText mt-2 max-w-lg leading-relaxed">
              透過挑錯字、成語拼字、縱橫填字、主題缺字與字海尋寶等互動遊戲輕鬆記成語，玩完就能拿點數去抽收藏卡！
            </p>
          </div>
        </section>

        <!-- 趣味成語遊戲 -->
        <div id="g-view-games" class="space-y-5">
          <!-- 遊戲選單（2×2 四大趣味遊戲卡） -->
          <div id="g-game-menu" class="grid grid-cols-1 md:grid-cols-2 gap-5">
            <!-- 遊戲 1：成語挑錯字大挑戰 -->
            <div class="academy-card academy-card-hover p-5 sm:p-6 flex flex-col justify-between border-t-4 border-t-[#C8533B]">
              <div>
                <div class="flex items-center justify-between gap-2 mb-3">
                  <span class="w-11 h-11 rounded-xl bg-rose-100/90 text-cinnabar flex items-center justify-center text-xl"><i class="fa-solid fa-magnifying-glass-chart"></i></span>
                  <div class="flex flex-wrap items-center justify-end gap-1.5">
                    ${store?.renderDailyCapPillHtml?.("game", { compact: true }) || ""}
                  </div>
                </div>
                <h2 class="font-serif ui-section-title font-black text-indigoInk">成語挑錯字大挑戰</h2>
                <p class="ui-desc text-mutedText mt-1.5">找出成語中隱藏的錯別字並選出正確用字，徹底擊破會考與生活常見易錯字！</p>
              </div>
              <div class="mt-5 space-y-2.5">
                <select id="g-typo-level-sel" class="w-full bg-paper border border-[#DFD2BC] rounded-xl px-3.5 py-2.5 ui-control font-bold text-inkText cursor-pointer">
                  <option value="ALL">難度：全部分級（初～高級）</option>
                  ${IDIOM_LEVELS.map((lv) => `<option value="${lv.key}">難度：${lv.label}（${lv.key}）</option>`).join("")}
                </select>
                <button type="button" id="g-start-typo" class="w-full py-2.5 px-5 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white ui-control font-black shadow-sm cursor-pointer btn-storybook">
                  <i class="fa-solid fa-spell-check mr-1.5"></i> 開始挑錯字遊戲
                </button>
              </div>
            </div>

            <!-- 遊戲 2：成語拼字挑戰 -->
            <div class="academy-card academy-card-hover p-5 sm:p-6 flex flex-col justify-between border-t-4 border-t-[#36618A]">
              <div>
                <div class="flex items-center justify-between gap-2 mb-3">
                  <span class="w-11 h-11 rounded-xl bg-[#36618A]/12 text-[#264A6D] flex items-center justify-center text-xl"><i class="fa-solid fa-table-cells"></i></span>
                  <div class="flex flex-wrap items-center justify-end gap-1.5">
                    ${store?.renderDailyCapPillHtml?.("game", { compact: true }) || ""}
                  </div>
                </div>
                <h2 class="font-serif ui-section-title font-black text-indigoInk">成語拼字挑戰</h2>
                <p class="ui-desc text-mutedText mt-1.5">自由選擇難度，從打散的 9～16 個漢字字塊中依序點選出 2～4 則正確成語！</p>
              </div>
              <div class="mt-5 space-y-2.5">
                <select id="g-grid-level-sel" class="w-full bg-paper border border-[#DFD2BC] rounded-xl px-3.5 py-2.5 ui-control font-bold text-inkText cursor-pointer">
                  <option value="ALL">難度：全部分級（初～高級）</option>
                  ${IDIOM_LEVELS.map((lv) => `<option value="${lv.key}">難度：${lv.label}（${lv.key}）</option>`).join("")}
                </select>
                <div class="grid grid-cols-3 gap-2">
                  <button type="button" id="g-start-grid9" class="py-2.5 px-1.5 rounded-xl bg-indigoInk hover:bg-indigoLight text-white ui-control font-black shadow-sm cursor-pointer btn-storybook">9 字找 2 則</button>
                  <button type="button" id="g-start-grid12" class="py-2.5 px-1.5 rounded-xl bg-gilded hover:brightness-105 text-white ui-control font-black shadow-sm cursor-pointer btn-storybook">12 字找 3 則</button>
                  <button type="button" id="g-start-grid16" class="py-2.5 px-1.5 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white ui-control font-black shadow-sm cursor-pointer btn-storybook">16 字找 4 則</button>
                </div>
              </div>
            </div>

            <!-- 遊戲 3：成語縱橫填字（Crossword） -->
            <div class="academy-card academy-card-hover p-5 sm:p-6 flex flex-col justify-between border-t-4 border-t-[#D9922B]">
              <div>
                <div class="flex items-center justify-between gap-2 mb-3">
                  <span class="w-11 h-11 rounded-xl bg-amber-100/80 text-amber-800 flex items-center justify-center text-xl"><i class="fa-solid fa-border-all"></i></span>
                  <div class="flex flex-wrap items-center justify-end gap-1.5">
                    ${store?.renderDailyCapPillHtml?.("crossword", { compact: true }) || ""}
                  </div>
                </div>
                <h2 class="font-serif ui-section-title font-black text-indigoInk">成語縱橫填字（Crossword）</h2>
                <p class="ui-desc text-mutedText mt-1.5">在縱橫交錯的棋盤上依提示填出成語，支援點選字塊與手動打字，隨時可查看放大詳解！</p>
              </div>
              <div class="mt-5 grid grid-cols-3 gap-2">
                <button type="button" id="g-start-cw-easy" class="py-2.5 px-2 rounded-xl bg-jade hover:brightness-105 text-white ui-control font-black shadow-sm cursor-pointer leading-snug btn-storybook">7×7 入門<br><span class="ui-caption text-emerald-100 font-bold">+10 分</span></button>
                <button type="button" id="g-start-cw-medium" class="py-2.5 px-2 rounded-xl bg-indigoInk hover:bg-indigoLight text-white ui-control font-black shadow-sm cursor-pointer leading-snug btn-storybook">8×8 標準<br><span class="ui-caption text-amber-200 font-bold">+20 分</span></button>
                <button type="button" id="g-start-cw-hard" class="py-2.5 px-2 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white ui-control font-black shadow-sm cursor-pointer leading-snug btn-storybook">9×9 大師<br><span class="ui-caption text-amber-100 font-bold">+30 分</span></button>
              </div>
            </div>

            <!-- 遊戲 4：主題成語缺字填填看 -->
            <div class="academy-card academy-card-hover p-5 sm:p-6 flex flex-col justify-between border-t-4 border-t-[#3F7E5C]">
              <div>
                <div class="flex items-center justify-between gap-2 mb-3">
                  <span class="w-11 h-11 rounded-xl bg-[#3F7E5C]/12 text-[#2E6346] flex items-center justify-center text-xl"><i class="fa-solid fa-paw"></i></span>
                  <div class="flex flex-wrap items-center justify-end gap-1.5">
                    ${store?.renderDailyCapPillHtml?.("game", { compact: true }) || ""}
                  </div>
                </div>
                <h2 class="font-serif ui-section-title font-black text-indigoInk">主題成語缺字填填看</h2>
                <p class="ui-desc text-mutedText mt-1.5">自動挖空動物、數字、顏色、自然、身體、食物、武器戰爭關鍵字，用專屬主題字塊填入！</p>
              </div>
              <div class="mt-5 flex flex-wrap gap-2">
                ${THEME_TOPICS.map((t) => `
                  <button type="button" data-quick-topic="${t.key}" class="g-start-topic px-3 py-1.5 rounded-xl border ui-control font-black hover:opacity-90 transition cursor-pointer ${t.badgeClass}">
                    ${t.emoji} ${t.label.replace("專場", "")}
                  </button>
                `).join("")}
              </div>
            </div>

            <!-- 遊戲 5：字海尋寶（Word Search） -->
            <div class="academy-card academy-card-hover p-5 sm:p-6 flex flex-col justify-between border-t-4 border-t-[#6E4B9E]">
              <div>
                <div class="flex items-center justify-between gap-2 mb-3">
                  <span class="w-11 h-11 rounded-xl bg-purple-100 text-purple-800 flex items-center justify-center text-xl shrink-0"><i class="fa-solid fa-compass"></i></span>
                  <div class="flex flex-wrap items-center justify-end gap-1.5">
                    ${store?.renderDailyCapPillHtml?.("game", { compact: true }) || ""}
                  </div>
                </div>
                <h2 class="font-serif ui-section-title font-black text-indigoInk">字海尋寶（Word Search）</h2>
                <p class="ui-desc text-mutedText mt-1.5">8 方向拖曳連線尋寶！支援「🧠 用解釋找成語」、「👀 看成語找字」與「📖 情境例句克漏字」三種視角即時切換。</p>
              </div>
              <div class="mt-5 space-y-2.5">
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select id="g-ws-level-sel" class="w-full bg-paper border border-[#DFD2BC] rounded-xl px-3 py-2.5 ui-control font-bold text-inkText cursor-pointer">
                    <option value="ALL">難度：全部分級</option>
                    ${IDIOM_LEVELS.map((lv) => `<option value="${lv.key}">${lv.label}（${lv.key}）</option>`).join("")}
                  </select>
                  <select id="g-ws-mode-sel" class="w-full bg-paper border border-[#DFD2BC] rounded-xl px-3 py-2.5 ui-control font-bold text-inkText cursor-pointer">
                    <option value="meaning">🧠 用解釋找成語</option>
                    <option value="idiom">👀 看成語找字</option>
                    <option value="cloze">📖 看例句克漏字</option>
                  </select>
                </div>
                <div class="grid grid-cols-3 gap-2">
                  <button type="button" id="g-start-ws-easy" class="py-2.5 px-2 rounded-xl bg-jade hover:brightness-105 text-white text-xs font-black shadow-sm cursor-pointer btn-storybook">8×8 入門</button>
                  <button type="button" id="g-start-ws-medium" class="py-2.5 px-2 rounded-xl bg-indigoInk hover:bg-indigoLight text-white text-xs font-black shadow-sm cursor-pointer btn-storybook">10×10 標準</button>
                  <button type="button" id="g-start-ws-hard" class="py-2.5 px-2 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white text-xs font-black shadow-sm cursor-pointer btn-storybook">12×12 大師</button>
                </div>
              </div>
            </div>

            <!-- 預留空位：敬請期待新遊戲 -->
            <div class="rounded-[24px] border-2 border-dashed border-[#DFD2BC] bg-paper/50 p-5 sm:p-6 flex flex-col items-center justify-center text-center gap-2 min-h-[220px]">
              <span class="w-11 h-11 rounded-xl bg-stone-200/70 text-mutedText flex items-center justify-center text-xl"><i class="fa-solid fa-sparkles"></i></span>
              <h2 class="font-serif ui-section-title font-black text-mutedText">全新遊戲準備中</h2>
              <p class="ui-desc text-mutedText/80 max-w-xs">敬請期待下一款趣味成語互動遊戲！</p>
            </div>
          </div>

          <!-- 遊戲進行舞台 -->
          <div id="g-game-stage" class="hidden academy-card p-3 sm:p-5 lg:p-7 space-y-5"></div>
        </div>
      </div>
    `;

    fullBank = await loadSharedIdiomBank(db, { trialOnly: trial });

    // ==================== 遊戲 1：成語拼字挑戰（9/12/16 字兩排免捲動，支援自由選難度與解釋版本） ====================
    const startGridGame = async (targetCount = 2, selectedLevel = "ALL") => {
      let currentLevel = selectedLevel || "ALL";
      let activeExpSource = store?.getDefaultExpSource?.() || "exp1";
      const poolByLevel = fullBank.filter((it) => [...it.Cidioms].length === 4 && (currentLevel === "ALL" || it.Level === currentLevel));
      let fourCharIdioms = poolByLevel;
      if (fourCharIdioms.length < targetCount) {
        window.showToast?.("此難度的可用四字成語不足，自動改以「全部分級」出題！", "warn");
        currentLevel = "ALL";
        fourCharIdioms = fullBank.filter((it) => [...it.Cidioms].length === 4);
      }
      if (fourCharIdioms.length < targetCount) {
        window.showToast?.("可用四字成語數量不足，無法開啟此局！", "warn");
        return;
      }

      const pickedRaw = [...fourCharIdioms].sort(() => Math.random() - 0.5).slice(0, targetCount);
      const chosen = await fetchIdiomDetailsOnDemand(db, pickedRaw);
      const chosenMap = new Map(chosen.map((c) => [c.Cidioms, c]));
      const targetSet = new Set(chosen.map((c) => c.Cidioms));
      const tiles = [];
      chosen.forEach((c) => {
        [...c.Cidioms].forEach((ch) => tiles.push({ id: `${tiles.length}_${ch}`, ch, solved: false }));
      });

      // 9 字（2 則＝8 字＋1 干擾字）；12 字（3 則）；16 字（4 則），桌機維持兩排免上下捲動
      if (targetCount === 2 && tiles.length === 8) {
        const usedChars = new Set(tiles.map((t) => t.ch));
        const extraChar = ["道", "德", "仁", "義", "書", "畫", "風", "雲", "山", "水"].find((c) => !usedChars.has(c)) || "文";
        tiles.push({ id: `decoy_${extraChar}`, ch: extraChar, solved: false, isDecoy: true });
      }

      tiles.sort(() => Math.random() - 0.5);
      let pickedIds = [];
      const foundIdioms = [];
      const colsClass = targetCount === 2
        ? "grid-cols-5 max-w-md"
        : targetCount === 3
          ? "grid-cols-4 sm:grid-cols-6 max-w-xl"
          : "grid-cols-4 sm:grid-cols-8 max-w-2xl";
      const gridTitle = "成語拼字挑戰";

      container.querySelector("#g-game-menu").classList.add("hidden");
      const stage = container.querySelector("#g-game-stage");
      stage.classList.remove("hidden");

      const renderBoard = () => {
        const pickedText = pickedIds.map((id) => tiles.find((t) => t.id === id)?.ch || "").join("");
        const allFound = foundIdioms.length >= targetCount;

        stage.innerHTML = `
          <div class="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-stone-100">
            <button type="button" id="gg-back" class="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-sm font-bold text-inkText cursor-pointer">← 返回遊戲選單</button>
            <div class="flex flex-wrap items-center gap-2 text-sm">
              <span class="font-serif font-black text-indigoInk text-base sm:text-lg mr-1">${gridTitle}</span>
              <select id="gg-count-sel" class="bg-paper border border-stone-300 rounded-xl px-3 py-1.5 font-bold text-inkText cursor-pointer">
                <option value="2" ${targetCount === 2 ? "selected" : ""}>9 字找 2 則</option>
                <option value="3" ${targetCount === 3 ? "selected" : ""}>12 字找 3 則</option>
                <option value="4" ${targetCount === 4 ? "selected" : ""}>16 字找 4 則</option>
              </select>
              <select id="gg-level-sel" class="bg-paper border border-stone-300 rounded-xl px-3 py-1.5 font-bold text-inkText cursor-pointer">
                <option value="ALL" ${currentLevel === "ALL" ? "selected" : ""}>全部分級</option>
                ${IDIOM_LEVELS.map((lv) => `<option value="${lv.key}" ${lv.key === currentLevel ? "selected" : ""}>${lv.label}（${lv.key}）</option>`).join("")}
              </select>
              ${renderGameExpSelectHtml("gg-exp-sel", activeExpSource)}
            </div>
            <div class="flex flex-wrap items-center gap-2">
              ${store?.renderDailyCapPillHtml?.("game") || ""}
              <span class="px-3.5 py-1.5 rounded-full bg-indigo-50 text-indigoInk text-sm font-black">進度 ${foundIdioms.length} / ${targetCount}</span>
            </div>
          </div>

          <div id="gg-clues-grid" class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            ${chosen.map((c, idx) => {
              const isFound = foundIdioms.includes(c.Cidioms);
              const lvMeta = getLevelMeta(c.Level);
              const fullExp = resolveIdiomExplanation(c, activeExpSource).text || "提示待解";
              return `
                <div class="p-3 rounded-xl border text-sm leading-relaxed ${isFound ? "bg-emerald-50 border-emerald-400 text-emerald-900" : "bg-paper border-stone-200 text-inkText"}">
                  <div class="flex items-center gap-1.5 mb-1">
                    <span class="px-2 py-0.5 rounded text-xs font-black border shrink-0 ${lvMeta.badgeClass}">${lvMeta.label}</span>
                    <span class="font-black text-xs sm:text-sm ${isFound ? "text-emerald-800" : "text-indigoInk"}">
                      ${isFound ? `<i class="fa-solid fa-check mr-1"></i>${escapeHtml(c.Cidioms)}` : `成語 ${idx + 1}`}
                    </span>
                  </div>
                  <p class="text-xs sm:text-sm font-bold leading-relaxed whitespace-pre-line break-words ${isFound ? "text-emerald-800/90" : "text-mutedText"}">${escapeHtml(fullExp)}</p>
                </div>
              `;
            }).join("")}
          </div>

          <div class="text-center">
            <div class="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-paper border-2 border-indigoInk/20 min-w-[220px] justify-center">
              <span class="font-serif text-2xl sm:text-3xl font-black tracking-widest text-indigoInk">${escapeHtml(pickedText || "點選漢字組合成語")}</span>
            </div>
          </div>

          <div class="grid ${colsClass} gap-2.5 sm:gap-3 mx-auto">
            ${tiles.map((t) => {
              const isPicked = pickedIds.includes(t.id);
              return `
                <button type="button" data-tid="${escapeHtml(t.id)}" ${t.solved || allFound ? "disabled" : ""} class="grid-tile aspect-square rounded-2xl border-2 font-serif text-2xl sm:text-3xl font-black flex items-center justify-center cursor-pointer ${
                  t.solved
                    ? "bg-emerald-100 border-emerald-400 text-emerald-700 opacity-60 cursor-not-allowed"
                    : isPicked
                      ? "bg-indigoInk border-indigoInk text-white shadow-md scale-95"
                      : "bg-white border-stone-300 hover:border-indigoInk text-inkText shadow-sm"
                }">${escapeHtml(t.ch)}</button>
              `;
            }).join("")}
          </div>

          <div class="flex flex-wrap justify-center gap-3 pt-2">
            ${!allFound ? `
              <button type="button" id="gg-clear" class="px-5 py-3 rounded-xl bg-stone-100 hover:bg-stone-200 text-sm sm:text-base font-bold text-inkText cursor-pointer">清除選取</button>
              <button type="button" id="gg-hint" class="px-5 py-3 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 text-sm sm:text-base font-black cursor-pointer"><i class="fa-solid fa-lightbulb mr-1.5"></i>顯示首字提示</button>
            ` : `
              <button type="button" id="gg-next-round" class="px-8 py-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-black text-base shadow cursor-pointer">
                <i class="fa-solid fa-rotate-right mr-1.5"></i> 太棒了！再玩下一局
              </button>
            `}
          </div>
        `;

        stage.querySelector("#gg-back").onclick = () => {
          stage.classList.add("hidden");
          container.querySelector("#g-game-menu").classList.remove("hidden");
        };

        stage.querySelector("#gg-count-sel").onchange = (e) => {
          const nextCnt = Number(e.target.value) || 2;
          startGridGame(nextCnt, currentLevel);
        };

        stage.querySelector("#gg-level-sel").onchange = (e) => {
          const lv = e.target.value;
          const menuSel = container.querySelector("#g-grid-level-sel");
          if (menuSel) menuSel.value = lv;
          startGridGame(targetCount, lv);
        };

        stage.querySelector("#gg-exp-sel").onchange = (e) => {
          activeExpSource = e.target.value;
          renderBoard();
        };

        const clearBtn = stage.querySelector("#gg-clear");
        if (clearBtn) clearBtn.onclick = () => { pickedIds = []; renderBoard(); };

        const hintBtn = stage.querySelector("#gg-hint");
        if (hintBtn) {
          hintBtn.onclick = () => {
            const unsolved = chosen.find((c) => !foundIdioms.includes(c.Cidioms));
            if (unsolved) window.showToast?.(`提示：其中一則成語的首字是「${[...unsolved.Cidioms][0]}」喔！`, "info");
          };
        }

        const nextBtn = stage.querySelector("#gg-next-round");
        if (nextBtn) nextBtn.onclick = () => startGridGame(targetCount, currentLevel);

        stage.querySelectorAll("[data-tid]").forEach((btn) => {
          btn.onclick = async () => {
            const tid = btn.getAttribute("data-tid");
            if (pickedIds.includes(tid)) {
              window.SoundFX?.playFlip();
              pickedIds = pickedIds.filter((x) => x !== tid);
              renderBoard();
              return;
            }
            if (pickedIds.length >= 4) return;
            window.SoundFX?.playTap();
            pickedIds.push(tid);

            if (pickedIds.length === 4) {
              const formed = pickedIds.map((id) => tiles.find((t) => t.id === id)?.ch || "").join("");
              if (targetSet.has(formed) && !foundIdioms.includes(formed)) {
                foundIdioms.push(formed);
                pickedIds.forEach((id) => {
                  const tile = tiles.find((t) => t.id === id);
                  if (tile) tile.solved = true;
                });
                pickedIds = [];
                const matchedObj = chosenMap.get(formed);
                if (foundIdioms.length >= targetCount) window.SoundFX?.playVictory();
                else window.SoundFX?.playCorrect();
                speakZhTW(formed, { zhuyin: matchedObj?.注音, idiom: formed, silentIfMuted: true });
                window.showToast?.(`拼對了！【${formed}】`, "success");

                if (foundIdioms.length >= targetCount && store) {
                  const reward = await store.recordQuizSession("game", { correctCount: targetCount, totalCount: targetCount });
                  if (reward?.grantedPoints > 0) {
                    window.showToast?.(`過關成功！獲得 +${reward.grantedPoints} 文豪點數！`, "success");
                  }
                }
              } else {
                window.SoundFX?.playWrong();
                window.showToast?.(`「${formed}」不是本盤目標成語，再試試看！`, "warn");
                pickedIds = [];
              }
            }
            renderBoard();
          };
        });
      };

      renderBoard();
    };

    // ==================== 遊戲 2：成語縱橫填字（Crossword） ====================
    const startCrosswordGame = async (initialPreset = "medium", initialLevel = "ALL") => {
      let currentPresetKey = initialPreset;
      let currentLevelFilter = initialLevel;
      let inputMode = "tiles"; // "tiles" | "type"
      let activeExpSource = store?.getDefaultExpSource?.() || "exp1";
      let puzzle = null;
      let selectedPos = null;  // { r, c }
      let activeDir = "H";     // "H" | "V"
      const getCrosswordRewardPoints = (preset = currentPresetKey) => {
        const key = preset || (puzzle?.size >= 9 ? "hard" : puzzle?.size === 8 ? "medium" : "easy");
        const fallback = key === "easy" ? 10 : key === "hard" ? 30 : 20;
        return Math.max(0, Math.floor(store?.getRule?.(`crossword_${key}_points`, fallback) ?? fallback));
      };
      const getCrosswordHintLimit = (preset = currentPresetKey) => {
        const key = preset || (puzzle?.size >= 9 ? "hard" : puzzle?.size === 8 ? "medium" : "easy");
        if (key === "easy") return 1;   // 7×7 入門：最多 1 次提示
        if (key === "hard") return 3;   // 9×9 大師：最多 3 次提示
        return 2;                       // 8×8 標準：最多 2 次提示
      };

      let rewardGranted = false;
      let lastEarnedPoints = 0;
      let revealedAll = false;
      let hintPenaltyNoPoints = false;
      let hintsUsed = 0;

      // 放大詳解視窗：依注音朗讀成語同時彈出不截斷完整解釋，支援 4 種解釋與分級例句即時切換
      const openIdiomDetailModal = (item) => {
        if (!item) return;
        speakZhTW(item.Cidioms, { zhuyin: item.注音, idiom: item.Cidioms, silentIfMuted: true });

        const existing = document.getElementById("cw-idiom-detail-modal");
        if (existing) existing.remove();

        let modalExpKey = activeExpSource;
        let modalSenTier = store?.getDefaultSentenceTier?.() || "low";
        const overlay = document.createElement("div");
        overlay.id = "cw-idiom-detail-modal";
        overlay.className = "fixed inset-0 z-[80] bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5";

        const renderModalContent = () => {
          overlay.innerHTML = `
            <div class="bg-paper rounded-3xl max-w-2xl w-full max-h-[88vh] flex flex-col shadow-2xl border-2 border-amber-400/70 overflow-hidden animate-fade-in" onclick="event.stopPropagation()">
              <div class="flex items-center justify-between px-5 py-3.5 bg-indigoInk text-white shrink-0">
                <div class="flex items-center gap-2">
                  <i class="fa-solid fa-book-open text-amber-300"></i>
                  <span class="font-serif font-black text-base sm:text-lg">成語完整詳解・${escapeHtml(item.Cidioms)}</span>
                </div>
                <button type="button" id="cw-modal-close" class="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white cursor-pointer">
                  <i class="fa-solid fa-xmark"></i>
                </button>
              </div>
              <div class="p-4 sm:p-5 overflow-y-auto flex-1">
                ${renderIdiomDetailCardHtml(item, modalExpKey, "cwmodal", modalSenTier)}
              </div>
              <div class="px-5 py-3 bg-white border-t border-stone-200 flex justify-end shrink-0">
                <button type="button" id="cw-modal-ok" class="px-6 py-2 rounded-xl bg-indigoInk hover:bg-indigoLight text-white text-xs font-black cursor-pointer">
                  關閉視窗
                </button>
              </div>
            </div>
          `;

          overlay.querySelector("#cw-modal-close").onclick = () => overlay.remove();
          overlay.querySelector("#cw-modal-ok").onclick = () => overlay.remove();
          overlay.querySelectorAll("[data-speak]").forEach((b) => {
            b.onclick = () => speakZhTW(b.getAttribute("data-speak"), {
              zhuyin: b.getAttribute("data-zhuyin") || item.注音,
              idiom: b.getAttribute("data-idiom") || item.Cidioms
            });
          });
          overlay.querySelectorAll("[data-exp-switch]").forEach((b) => {
            b.onclick = () => {
              modalExpKey = b.getAttribute("data-exp-switch");
              activeExpSource = modalExpKey;
              renderModalContent();
            };
          });
          overlay.querySelectorAll("[data-sen-tier]").forEach((b) => {
            b.onclick = () => {
              modalSenTier = b.getAttribute("data-sen-tier");
              renderModalContent();
            };
          });
        };

        overlay.onclick = () => overlay.remove();
        renderModalContent();
        document.body.appendChild(overlay);
      };

      const buildPoolForLevel = () => {
        if (currentLevelFilter === "ALL") return fullBank;
        const sub = fullBank.filter((it) => it.Level === currentLevelFilter);
        return sub.length >= 6 ? sub : fullBank;
      };

      const initPuzzle = async () => {
        rewardGranted = false;
        lastEarnedPoints = 0;
        revealedAll = false;
        hintPenaltyNoPoints = false;
        hintsUsed = 0;
        const pool = buildPoolForLevel();
        puzzle = generateCrosswordPuzzle(pool, currentPresetKey);

        if (!puzzle) {
          window.showToast?.("目前此篩選範圍的交叉成語不足，自動改以全部分級為您出題！", "warn");
          currentLevelFilter = "ALL";
          puzzle = generateCrosswordPuzzle(fullBank, currentPresetKey);
        }

        if (!puzzle) {
          window.showToast?.("目前可用的成語數量不足，請稍後重新整理再試。", "error");
          return false;
        }

        // 預載本盤面成語的完整詳解（供釋義提示與通關總覽使用）
        const enrichedItems = await fetchIdiomDetailsOnDemand(db, puzzle.placed.map((p) => p.item));
        puzzle.placed.forEach((p, idx) => {
          if (enrichedItems[idx]) p.item = enrichedItems[idx];
        });

        // 自動聚焦到第一個空格
        selectedPos = null;
        for (let r = 0; r < puzzle.size && !selectedPos; r++) {
          for (let c = 0; c < puzzle.size && !selectedPos; c++) {
            const cell = puzzle.grid[r][c];
            if (cell && cell.isBlank && !cell.locked) {
              selectedPos = { r, c };
              activeDir = cell.acrossId !== null ? "H" : "V";
            }
          }
        }
        return true;
      };

      const getWordCells = (w) => {
        const dr = w.dir === "V" ? 1 : 0;
        const dc = w.dir === "H" ? 1 : 0;
        return [0, 1, 2, 3].map((i) => puzzle.grid[w.row + dr * i][w.col + dc * i]);
      };

      const getActiveWord = () => {
        if (!puzzle || !selectedPos) return puzzle?.placed?.[0] || null;
        const cell = puzzle.grid[selectedPos.r]?.[selectedPos.c];
        if (!cell) return puzzle.placed[0] || null;
        if (activeDir === "H" && cell.acrossId !== null) return puzzle.placed[cell.acrossId];
        if (activeDir === "V" && cell.downId !== null) return puzzle.placed[cell.downId];
        const fallbackId = cell.acrossId ?? cell.downId;
        return fallbackId !== null ? puzzle.placed[fallbackId] : null;
      };

      const findNextBlank = (preferCurrentWord = true) => {
        if (preferCurrentWord) {
          const aw = getActiveWord();
          if (aw) {
            const wCells = getWordCells(aw);
            const curIdx = selectedPos ? wCells.findIndex((c) => c.r === selectedPos.r && c.c === selectedPos.c) : -1;
            for (let i = curIdx + 1; i < wCells.length; i++) {
              if (wCells[i].isBlank && !wCells[i].locked && !wCells[i].userChar) return { r: wCells[i].r, c: wCells[i].c };
            }
            for (let i = 0; i < wCells.length; i++) {
              if (wCells[i].isBlank && !wCells[i].locked && !wCells[i].userChar) return { r: wCells[i].r, c: wCells[i].c };
            }
          }
        }
        for (let r = 0; r < puzzle.size; r++) {
          for (let c = 0; c < puzzle.size; c++) {
            const cell = puzzle.grid[r][c];
            if (cell && cell.isBlank && !cell.locked && !cell.userChar) return { r, c };
          }
        }
        return null;
      };

      const evaluateWords = async () => {
        const newlySolved = [];
        puzzle.placed.forEach((w) => {
          if (w.solved) return;
          const cells = getWordCells(w);
          const allFilled = cells.every((c) => c.userChar);
          if (allFilled && cells.every((c) => c.userChar === c.ch)) {
            w.solved = true;
            cells.forEach((c) => { c.locked = true; });
            newlySolved.push(w);
          }
        });

        const allDone = puzzle.placed.every((w) => w.solved);
        if (newlySolved.length > 0) {
          const names = newlySolved.map((w) => w.item.Cidioms).join("、");
          if (!allDone) window.SoundFX?.playCorrect();
          speakZhTW(newlySolved[0].item.Cidioms, {
            zhuyin: newlySolved[0].item.注音,
            idiom: newlySolved[0].item.Cidioms,
            silentIfMuted: true
          });
          window.showToast?.(`完成成語：【${names}】！`, "success");
        }

        if (allDone && !rewardGranted && !revealedAll) {
          rewardGranted = true;
          window.SoundFX?.playVictory();
          const hintLimit = getCrosswordHintLimit();
          if (hintsUsed > hintLimit) {
            hintPenaltyNoPoints = true;
            lastEarnedPoints = 0;
            window.showToast?.(
              `🎉 ${puzzle.size}×${puzzle.size} 縱橫填字完成！因提示已用 ${hintsUsed} 次（超過上限 ${hintLimit} 次），本局不計點數。`,
              "warn"
            );
          } else {
            let earnedPts = getCrosswordRewardPoints();
            let capped = false;
            if (store) {
              const reward = await store.recordQuizSession("crossword", {
                correctCount: 1,
                totalCount: 1,
                preset: currentPresetKey
              });
              earnedPts = Number(reward?.grantedPoints || 0);
              capped = Boolean(reward?.capped);
            }
            lastEarnedPoints = earnedPts;
            window.showToast?.(
              earnedPts > 0
                ? `🎉 ${puzzle.size}×${puzzle.size} 縱橫填字通關！獲得 +${earnedPts} 文豪點數！`
                : `🎉 ${puzzle.size}×${puzzle.size} 縱橫填字通關！${capped ? "（今日縱橫填字點數已達上限）" : ""}`,
              "success"
            );
          }
        }
      };

      const clearCellChar = (cell) => {
        if (!cell || cell.locked) return;
        if (cell.tileId) {
          const t = puzzle.tiles.find((x) => x.id === cell.tileId);
          if (t) t.used = false;
        }
        cell.userChar = "";
        cell.tileId = null;
      };

      const placeCharIntoSelected = async (ch, tileObj = null) => {
        if (!selectedPos || !puzzle) return;
        const cell = puzzle.grid[selectedPos.r]?.[selectedPos.c];
        if (!cell || cell.locked) return;

        // 若原本格內已有字塊，先退還字塊
        clearCellChar(cell);

        // 若是打字模式輸入且該字剛好存在未使用的字塊，也順手標記對應字塊方便隨時切回點字塊模式
        if (!tileObj) {
          const matchingTile = puzzle.tiles.find((t) => !t.used && t.ch === ch);
          if (matchingTile) {
            matchingTile.used = true;
            cell.tileId = matchingTile.id;
          }
        } else {
          tileObj.used = true;
          cell.tileId = tileObj.id;
        }

        cell.userChar = ch;
        window.SoundFX?.playTap();
        await evaluateWords();

        const next = findNextBlank(true);
        if (next) {
          selectedPos = next;
          const nc = puzzle.grid[next.r][next.c];
          if (activeDir === "H" && nc.acrossId === null) activeDir = "V";
          if (activeDir === "V" && nc.downId === null) activeDir = "H";
        }
        renderCrosswordStage();
      };

      container.querySelector("#g-game-menu").classList.add("hidden");
      const stage = container.querySelector("#g-game-stage");
      stage.classList.remove("hidden");
      stage.innerHTML = `<div class="py-12 text-center text-xs font-bold text-mutedText"><i class="fa-solid fa-spinner fa-spin mr-1.5"></i>正在生成成語縱橫交錯棋盤...</div>`;

      const okInit = await initPuzzle();
      if (!okInit) {
        stage.classList.add("hidden");
        container.querySelector("#g-game-menu").classList.remove("hidden");
        return;
      }

      const renderCrosswordStage = () => {
        const solvedCount = puzzle.placed.filter((w) => w.solved).length;
        const allDone = solvedCount === puzzle.placed.length || revealedAll;
        const activeWord = getActiveWord();
        const activeWordCellKeys = new Set(
          activeWord ? getWordCells(activeWord).map((c) => `${c.r}_${c.c}`) : []
        );

        // 找出目前填滿卻有錯字的格子（用來顯示溫和硃砂紅提醒）
        const wrongCellKeys = new Set();
        puzzle.placed.forEach((w) => {
          if (w.solved) return;
          const cells = getWordCells(w);
          if (cells.every((c) => c.userChar) && cells.some((c) => c.userChar !== c.ch)) {
            cells.forEach((c) => {
              if (!c.locked && c.userChar !== c.ch) wrongCellKeys.add(`${c.r}_${c.c}`);
            });
          }
        });

        const cellFontClass = puzzle.size === 7
          ? "text-lg sm:text-2xl"
          : puzzle.size === 8
            ? "text-base sm:text-xl"
            : "text-sm sm:text-lg";

        const activeClueText = activeWord
          ? resolveIdiomExplanation(activeWord.item, activeExpSource).text
          : "";
        const activeCell = selectedPos ? puzzle.grid[selectedPos.r]?.[selectedPos.c] : null;
        const isIntersection = Boolean(activeCell && activeCell.acrossId !== null && activeCell.downId !== null);

        stage.innerHTML = `
          <!-- 頂部控制列 -->
          <div class="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-stone-100">
            <button type="button" id="cw-back" class="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-sm font-bold text-inkText cursor-pointer">
              ← 返回遊戲選單
            </button>
            <div class="flex flex-wrap items-center gap-2 text-sm">
              <select id="cw-size-sel" class="bg-paper border border-stone-300 rounded-xl px-3 py-2 font-bold text-inkText cursor-pointer">
                ${Object.values(CROSSWORD_PRESETS).map((p) => `<option value="${p.key}" ${p.key === currentPresetKey ? "selected" : ""}>${p.label}（+${getCrosswordRewardPoints(p.key)}分）</option>`).join("")}
              </select>
              <select id="cw-level-sel" class="bg-paper border border-stone-300 rounded-xl px-3 py-2 font-bold text-inkText cursor-pointer">
                <option value="ALL" ${currentLevelFilter === "ALL" ? "selected" : ""}>全部分級</option>
                ${IDIOM_LEVELS.map((lv) => `<option value="${lv.key}" ${lv.key === currentLevelFilter ? "selected" : ""}>${lv.label}</option>`).join("")}
              </select>
              ${renderGameExpSelectHtml("cw-exp-sel", activeExpSource)}
              <button type="button" id="cw-toggle-input" class="px-3.5 py-2 rounded-xl border font-black cursor-pointer ${
                inputMode === "tiles"
                  ? "bg-indigoInk text-white border-indigoInk"
                  : "bg-amber-500 text-indigoInk border-amber-500"
              }">
                <i class="fa-solid ${inputMode === "tiles" ? "fa-cubes" : "fa-keyboard"} mr-1"></i>
                ${inputMode === "tiles" ? "目前：點字塊" : "目前：打字輸入"}
              </button>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              ${store?.renderDailyCapPillHtml?.("crossword") || ""}
              <span class="px-3 py-1.5 rounded-full bg-amber-50 border border-amber-300 text-amber-900 text-sm font-black">
                <i class="fa-solid fa-coins text-amber-500 mr-1"></i>通關 +${getCrosswordRewardPoints()} 分
              </span>
              <span class="px-3.5 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-black">
                完成 ${solvedCount} / ${puzzle.placed.length} 則
              </span>
            </div>
          </div>

          <!-- 主互動區：進行中採「左棋盤＋右候選字與提示」並排（平板與桌機即並排）；通關後展開完整結算 -->
          ${!allDone ? `
            <div class="grid grid-cols-1 md:grid-cols-[minmax(330px,1.12fr)_minmax(240px,1fr)] lg:grid-cols-[minmax(360px,450px)_1fr] gap-3.5 lg:gap-5 items-start">
              <!-- 左側：固定 N×N 正方形縱橫填字棋盤 -->
              <div class="mx-auto md:mx-0 w-full max-w-[450px] space-y-2 md:sticky md:top-20">
                ${puzzle.size >= 8 ? `<div class="sm:hidden text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5 text-center"><i class="fa-solid fa-tablet-screen-button mr-1"></i>建議橫放手機或使用平板／電腦遊玩，點選會更順手喔！</div>` : ""}
                <div class="p-1.5 sm:p-2 lg:p-3 rounded-2xl bg-paperDark border-2 border-stone-200 shadow-inner">
                  <div class="grid gap-0.5 lg:gap-1.5" style="grid-template-columns: repeat(${puzzle.size}, minmax(0, 1fr));">
                  ${Array.from({ length: puzzle.size }, (_, r) =>
                    Array.from({ length: puzzle.size }, (_, c) => {
                      const cell = puzzle.grid[r][c];
                      if (!cell) {
                        return `<div class="aspect-square rounded-lg bg-paper/60 border border-stone-200/40"></div>`;
                      }
                      const key = `${r}_${c}`;
                      const isSelected = selectedPos && selectedPos.r === r && selectedPos.c === c;
                      const isInActiveWord = activeWordCellKeys.has(key);
                      const isWrong = wrongCellKeys.has(key);
                      const isSolvedCell = (cell.acrossId !== null && puzzle.placed[cell.acrossId].solved) ||
                                           (cell.downId !== null && puzzle.placed[cell.downId].solved);

                      let cls = "";
                      if (cell.revealed) {
                        cls = "bg-indigoLight border-indigoInk text-white shadow-sm";
                      } else if (isSolvedCell) {
                        cls = "bg-emerald-600 border-emerald-700 text-white shadow-sm";
                      } else if (!cell.isBlank) {
                        cls = isInActiveWord
                          ? "bg-amber-100 border-amber-400 text-indigoInk"
                          : "bg-stone-200/90 border-stone-300 text-indigoInk";
                      } else if (isSelected) {
                        cls = "bg-indigoInk border-amber-400 text-white ring-2 ring-amber-400/70 shadow-md scale-[1.03]";
                      } else if (isWrong) {
                        cls = "bg-rose-50 border-cinnabar text-cinnabar";
                      } else if (isInActiveWord) {
                        cls = cell.userChar
                          ? "bg-amber-50 border-indigoInk/60 text-indigoInk"
                          : "bg-amber-50/90 border-amber-400 border-dashed text-amber-400";
                      } else {
                        cls = cell.userChar
                          ? "bg-white border-indigoInk/40 text-inkText"
                          : "bg-white border-stone-300 border-dashed text-stone-300";
                      }

                      return `
                        <button
                          type="button"
                          data-cw-r="${r}"
                          data-cw-c="${c}"
                          class="grid-tile aspect-square rounded-lg sm:rounded-xl border-2 font-serif font-black flex items-center justify-center leading-none select-none cursor-pointer ${cellFontClass} ${cls}"
                        >${escapeHtml(cell.userChar || "")}</button>
                      `;
                    }).join("")
                  ).join("")}
                  </div>
                </div>
              </div>

              <!-- 右側：釋義提示 ＋ 候選字塊（或手動輸入）＋ 操作按鈕 -->
              <div class="space-y-4 min-w-0">
                ${activeWord ? `
                  <div class="p-4 rounded-2xl bg-amber-50/80 border border-amber-200 space-y-2">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div class="flex items-center gap-2">
                        <span class="px-2.5 py-0.5 rounded-md bg-indigoInk text-white text-xs font-black">
                          ${activeWord.dir === "H" ? "橫向成語" : "縱向成語"}
                        </span>
                        <span class="text-sm font-bold text-amber-900">釋義提示（${escapeHtml(activeWord.item.tag1 || "成語素養")}）</span>
                      </div>
                      <div class="flex items-center gap-2">
                        ${isIntersection ? `
                          <button type="button" id="cw-flip-dir" class="px-3 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs sm:text-sm font-black hover:bg-amber-100 cursor-pointer">
                            <i class="fa-solid fa-arrows-up-down-left-right mr-1"></i>切換${activeDir === "H" ? "縱向" : "橫向"}提示
                          </button>
                        ` : ""}
                      </div>
                    </div>
                    <p class="text-sm sm:text-base font-bold text-inkText leading-relaxed">${escapeHtml(activeClueText)}</p>
                  </div>
                ` : ""}

                <div class="p-4 rounded-2xl bg-paper border border-stone-200 space-y-3">
                  ${inputMode === "tiles" ? `
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <span class="text-sm font-black text-indigoInk"><i class="fa-solid fa-cubes mr-1.5 text-amber-600"></i>候選字塊</span>
                      <span class="text-xs font-bold text-mutedText">先點左側空格，再點字塊填入（再點已填格可退回）</span>
                    </div>
                    <div id="cw-tiles-panel" class="flex flex-wrap gap-2">
                      ${puzzle.tiles.map((t) => `
                        <button type="button" data-cw-tile="${escapeHtml(t.id)}" ${t.used ? "disabled" : ""} class="grid-tile w-12 h-12 sm:w-14 sm:h-14 rounded-xl border-2 font-serif text-xl sm:text-2xl font-black cursor-pointer ${
                          t.used
                            ? "bg-stone-100 border-stone-200 text-stone-300 cursor-not-allowed"
                            : "bg-white border-stone-300 hover:border-indigoInk text-inkText shadow-sm"
                        }">${escapeHtml(t.ch)}</button>
                      `).join("")}
                    </div>
                  ` : `
                    <div class="text-sm font-black text-indigoInk"><i class="fa-solid fa-keyboard mr-1.5 text-amber-600"></i>手動打字填入</div>
                    <form id="cw-type-form" class="flex gap-2">
                      <input
                        type="text"
                        id="cw-type-input"
                        autocomplete="off"
                        placeholder="輸入 1 個漢字填入選中空格（支援注音選字）"
                        class="flex-1 px-4 py-3 rounded-xl bg-white border-2 border-indigoInk/40 focus:border-indigoInk focus:outline-none text-base font-serif font-bold text-inkText"
                      />
                      <button type="submit" class="px-6 py-3 rounded-xl bg-indigoInk hover:bg-indigoLight text-white font-black text-sm sm:text-base cursor-pointer shrink-0">
                        填入
                      </button>
                    </form>
                  `}
                </div>

                <div class="flex flex-wrap gap-2">
                  <button type="button" id="cw-clear-cell" class="px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-sm font-bold text-inkText cursor-pointer">
                    <i class="fa-solid fa-eraser mr-1"></i>清除此格
                  </button>
                  <button type="button" id="cw-hint-char" class="px-4 py-2.5 rounded-xl border text-sm font-black cursor-pointer ${
                    hintsUsed > getCrosswordHintLimit()
                      ? "bg-rose-50 hover:bg-rose-100 border-rose-300 text-cinnabar"
                      : "bg-amber-100 hover:bg-amber-200 border-amber-300 text-amber-950"
                  }">
                    <i class="fa-solid fa-lightbulb mr-1"></i>${
                      hintsUsed > getCrosswordHintLimit()
                        ? `提示一字（已超限 ${hintsUsed}/${getCrosswordHintLimit()}・本局不計分）`
                        : `提示一字（已用 ${hintsUsed}/${getCrosswordHintLimit()}）`
                    }
                  </button>
                  <button type="button" id="cw-reveal-all" class="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-cinnabar text-sm font-black cursor-pointer">
                    <i class="fa-solid fa-eye mr-1"></i>顯示解答
                  </button>
                  <button type="button" id="cw-new-board" class="px-4 py-2.5 rounded-xl bg-paperDark hover:bg-stone-200 border border-stone-300 text-indigoInk text-sm font-bold cursor-pointer">
                    <i class="fa-solid fa-shuffle mr-1"></i>換一盤新局
                  </button>
                </div>
              </div>
            </div>
          ` : `
            <!-- 通關／顯示解答後：維持左棋盤＋右精簡成語清單並排（單一畫面免捲動） -->
            <div class="grid grid-cols-1 lg:grid-cols-[minmax(360px,450px)_1fr] gap-5 items-start">
              <!-- 左側：完成後的棋盤 -->
              <div class="mx-auto lg:mx-0 w-full max-w-[450px] p-2.5 sm:p-3 rounded-2xl bg-paperDark border-2 border-stone-200 shadow-inner">
                <div class="grid gap-1 sm:gap-1.5" style="grid-template-columns: repeat(${puzzle.size}, minmax(0, 1fr));">
                  ${Array.from({ length: puzzle.size }, (_, r) =>
                    Array.from({ length: puzzle.size }, (_, c) => {
                      const cell = puzzle.grid[r][c];
                      if (!cell) return `<div class="aspect-square rounded-lg bg-paper/60 border border-stone-200/40"></div>`;
                      const cls = cell.revealed
                        ? "bg-indigoLight border-indigoInk text-white shadow-sm"
                        : "bg-emerald-600 border-emerald-700 text-white shadow-sm";
                      return `<div class="aspect-square rounded-lg sm:rounded-xl border-2 font-serif font-black flex items-center justify-center leading-none select-none ${cellFontClass} ${cls}">${escapeHtml(cell.userChar || cell.ch || "")}</div>`;
                    }).join("")
                  ).join("")}
                </div>
              </div>

              <!-- 右側：精簡通關列 ＋ 本盤成語（僅留成語與發音，點擊開放大詳解）＋ 按鈕 -->
              <div id="cw-done-panel" class="p-4 sm:p-5 rounded-2xl ${revealedAll ? "bg-indigo-50/70 border-2 border-indigoInk/30" : "bg-emerald-50 border-2 border-emerald-400"} space-y-3.5 min-w-0">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h3 class="font-serif text-lg sm:text-xl font-black ${revealedAll ? "text-indigoInk" : "text-emerald-900"}">
                    ${revealedAll
                      ? `📖 已揭曉 ${puzzle.size}×${puzzle.size} 全部 ${puzzle.placed.length} 則解答`
                      : `🎉 完成 ${puzzle.size}×${puzzle.size} 全部 ${puzzle.placed.length} 則成語！`}
                  </h3>
                  ${!revealedAll ? (
                    hintPenaltyNoPoints
                      ? `<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 border border-rose-300 text-cinnabar text-xs sm:text-sm font-black shrink-0">
                          <i class="fa-solid fa-lightbulb"></i>
                          <span>提示已用 ${hintsUsed}/${getCrosswordHintLimit()} 次（超過上限，本局不計點數）</span>
                        </span>`
                      : `<span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 border border-amber-400 text-amber-950 text-sm font-black shrink-0">
                          <i class="fa-solid fa-coins text-amber-600"></i>
                          <span>+${lastEarnedPoints} 分</span>
                          <span class="text-xs font-bold text-amber-800">（總 ${Number(store?.getState?.()?.profile?.points || 0)} 點）</span>
                        </span>`
                  ) : `<span class="text-xs font-bold text-mutedText">顯示解答本局不計點數</span>`}
                </div>

                <p class="text-xs sm:text-sm font-bold ${revealedAll ? "text-mutedText" : "text-emerald-800"}">
                  點擊成語開啟放大詳細解釋，點擊右側喇叭可單獨聽發音：
                </p>

                <div id="cw-done-idioms" class="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  ${puzzle.placed.map((w, idx) => `
                    <div class="flex items-center justify-between gap-1.5 px-3 py-2.5 rounded-xl bg-white border ${w.solved ? "border-emerald-200 hover:border-emerald-500" : "border-indigo-200 hover:border-indigoInk"} transition hover:shadow-sm">
                      <button type="button" data-cw-open-idx="${idx}" title="點擊查看放大詳細解釋" class="flex-1 min-w-0 text-left font-serif font-black text-indigoInk hover:text-cinnabar text-base sm:text-lg truncate cursor-pointer">
                        ${escapeHtml(w.item.Cidioms)}
                      </button>
                      <button type="button" data-cw-speak-idx="${idx}" title="朗讀成語" class="w-8 h-8 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 cursor-pointer">
                        <i class="fa-solid fa-volume-high text-sm"></i>
                      </button>
                    </div>
                  `).join("")}
                </div>

                <div class="flex flex-wrap justify-end gap-2.5 pt-1">
                  <button type="button" id="cw-done-menu" class="px-5 py-2.5 rounded-xl bg-white border border-stone-300 hover:bg-stone-50 text-inkText font-bold text-sm sm:text-base cursor-pointer">回遊戲選單</button>
                  <button type="button" id="cw-done-next" class="px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-black text-sm sm:text-base shadow cursor-pointer">
                    <i class="fa-solid fa-rotate-right mr-1.5"></i> 挑戰下一盤
                  </button>
                </div>
              </div>
            </div>
          `}
        `;

        // 綁定事件
        stage.querySelector("#cw-back").onclick = () => {
          stage.classList.add("hidden");
          container.querySelector("#g-game-menu").classList.remove("hidden");
        };

        stage.querySelector("#cw-size-sel").onchange = async (e) => {
          currentPresetKey = e.target.value;
          if (await initPuzzle()) renderCrosswordStage();
        };

        stage.querySelector("#cw-level-sel").onchange = async (e) => {
          currentLevelFilter = e.target.value;
          if (await initPuzzle()) renderCrosswordStage();
        };

        stage.querySelector("#cw-exp-sel").onchange = (e) => {
          activeExpSource = e.target.value;
          renderCrosswordStage();
        };

        stage.querySelector("#cw-toggle-input").onclick = () => {
          inputMode = inputMode === "tiles" ? "type" : "tiles";
          renderCrosswordStage();
        };

        const flipBtn = stage.querySelector("#cw-flip-dir");
        if (flipBtn) {
          flipBtn.onclick = () => {
            activeDir = activeDir === "H" ? "V" : "H";
            renderCrosswordStage();
          };
        }

        // 點擊棋盤格
        stage.querySelectorAll("[data-cw-r]").forEach((btn) => {
          btn.onclick = () => {
            const r = Number(btn.getAttribute("data-cw-r"));
            const c = Number(btn.getAttribute("data-cw-c"));
            const cell = puzzle.grid[r]?.[c];
            if (!cell) return;

            // 若點擊已選中的未鎖定已填格，退回該格文字
            if (selectedPos && selectedPos.r === r && selectedPos.c === c) {
              if (cell.isBlank && !cell.locked && cell.userChar) {
                window.SoundFX?.playFlip();
                clearCellChar(cell);
                renderCrosswordStage();
                return;
              }
              if (cell.acrossId !== null && cell.downId !== null) {
                activeDir = activeDir === "H" ? "V" : "H";
                renderCrosswordStage();
                return;
              }
            }

            selectedPos = { r, c };
            if (activeDir === "H" && cell.acrossId === null) activeDir = "V";
            if (activeDir === "V" && cell.downId === null) activeDir = "H";
            renderCrosswordStage();
          };
        });

        // 點選候選字塊
        stage.querySelectorAll("[data-cw-tile]").forEach((btn) => {
          btn.onclick = async () => {
            if (!selectedPos) {
              selectedPos = findNextBlank(false);
            }
            if (!selectedPos) return;
            const targetCell = puzzle.grid[selectedPos.r]?.[selectedPos.c];
            if (!targetCell || targetCell.locked) {
              const fallbackBlank = findNextBlank(true);
              if (!fallbackBlank) return;
              selectedPos = fallbackBlank;
            }
            const tid = btn.getAttribute("data-cw-tile");
            const tileObj = puzzle.tiles.find((t) => t.id === tid);
            if (!tileObj || tileObj.used) return;
            await placeCharIntoSelected(tileObj.ch, tileObj);
          };
        });

        // 手動打字輸入（相容中文注音 IME 組字）
        const typeForm = stage.querySelector("#cw-type-form");
        const typeInput = stage.querySelector("#cw-type-input");
        if (typeForm && typeInput) {
          let isComposing = false;
          typeInput.addEventListener("compositionstart", () => { isComposing = true; });
          typeInput.addEventListener("compositionend", async () => {
            isComposing = false;
            const chars = [...typeInput.value.trim()];
            if (chars.length === 1 && /[\u4e00-\u9fff]/.test(chars[0])) {
              const ch = chars[0];
              typeInput.value = "";
              await placeCharIntoSelected(ch, null);
            }
          });
          typeForm.onsubmit = async (e) => {
            e.preventDefault();
            if (isComposing) return;
            const chars = [...typeInput.value.trim()].filter((c) => /[\u4e00-\u9fff]/.test(c));
            if (chars.length === 0) {
              window.showToast?.("請輸入一個中文字！", "warn");
              return;
            }
            typeInput.value = "";
            for (const ch of chars.slice(0, 4)) {
              await placeCharIntoSelected(ch, null);
            }
          };
          typeInput.focus();
        }

        const clearCellBtn = stage.querySelector("#cw-clear-cell");
        if (clearCellBtn) {
          clearCellBtn.onclick = () => {
            if (!selectedPos) return;
            clearCellChar(puzzle.grid[selectedPos.r]?.[selectedPos.c]);
            renderCrosswordStage();
          };
        }

        const hintCharBtn = stage.querySelector("#cw-hint-char");
        if (hintCharBtn) {
          hintCharBtn.onclick = async () => {
            let target = selectedPos ? puzzle.grid[selectedPos.r]?.[selectedPos.c] : null;
            if (!target || !target.isBlank || target.locked || target.userChar === target.ch) {
              const next = findNextBlank(true);
              if (!next) return;
              selectedPos = next;
              target = puzzle.grid[next.r][next.c];
            }
            hintsUsed++;
            const hintLimit = getCrosswordHintLimit();
            if (hintsUsed === hintLimit + 1) {
              window.showToast?.(
                `⚠️ 已超過 ${puzzle.size}×${puzzle.size} 免費提示上限（${hintLimit} 次），本局完成將不計點數，但仍可繼續練習！`,
                "warn"
              );
            }
            const matchingTile = puzzle.tiles.find((t) => !t.used && t.ch === target.ch) || null;
            await placeCharIntoSelected(target.ch, matchingTile);
          };
        }

        const revealAllBtn = stage.querySelector("#cw-reveal-all");
        if (revealAllBtn) {
          revealAllBtn.onclick = () => {
            if (!window.confirm("確定要直接顯示整盤解答嗎？（顯示解答後本局不計點數，但可瀏覽全部成語完整詳解）")) return;
            revealedAll = true;
            rewardGranted = true;
            for (let r = 0; r < puzzle.size; r++) {
              for (let c = 0; c < puzzle.size; c++) {
                const cell = puzzle.grid[r][c];
                if (!cell) continue;
                if (cell.isBlank && !cell.locked) {
                  cell.userChar = cell.ch;
                  cell.locked = true;
                  cell.revealed = true;
                }
              }
            }
            puzzle.tiles.forEach((t) => { t.used = true; });
            window.showToast?.("已顯示完整解答！點擊下方成語可聽發音與查看完整詳解。", "info");
            renderCrosswordStage();
          };
        }

        const newBoardBtn = stage.querySelector("#cw-new-board");
        if (newBoardBtn) {
          newBoardBtn.onclick = async () => {
            if (await initPuzzle()) renderCrosswordStage();
          };
        }

        stage.querySelectorAll("[data-cw-open-idx]").forEach((btn) => {
          btn.onclick = () => {
            const idx = Number(btn.getAttribute("data-cw-open-idx"));
            const target = puzzle.placed[idx];
            if (target?.item) openIdiomDetailModal(target.item);
          };
        });

        stage.querySelectorAll("[data-cw-speak-idx]").forEach((btn) => {
          btn.onclick = (e) => {
            e.stopPropagation();
            const idx = Number(btn.getAttribute("data-cw-speak-idx"));
            const target = puzzle.placed[idx];
            if (target?.item) {
              speakZhTW(target.item.Cidioms, { zhuyin: target.item.注音, idiom: target.item.Cidioms });
            }
          };
        });

        const doneMenuBtn = stage.querySelector("#cw-done-menu");
        if (doneMenuBtn) {
          doneMenuBtn.onclick = () => {
            stage.classList.add("hidden");
            container.querySelector("#g-game-menu").classList.remove("hidden");
          };
        }
        const doneNextBtn = stage.querySelector("#cw-done-next");
        if (doneNextBtn) {
          doneNextBtn.onclick = async () => {
            if (await initPuzzle()) renderCrosswordStage();
          };
        }
      };

      renderCrosswordStage();
    };

    // ==================== 遊戲 4：七大主題成語「缺字填填看」 ====================
    const startThemeBlankGame = async (initialTopicKey = "animal") => {
      let currentTopicKey = initialTopicKey;
      let currentLevelFilter = "ALL";
      let roundLimit = 10;
      let activeExpSource = store?.getDefaultExpSource?.() || "exp1";

      let questions = [];
      let currentIdx = 0;
      let correctCount = 0;
      let wrongCount = 0;
      let answered = false;
      let showHintClue = false;
      let revealedCurrent = false;
      let filledByPos = {}; // { [charIdx]: ch }
      let focusedBlankPos = null;

      // 放大詳解視窗（與 Crossword 共用同款不截斷大視窗＋4 種解釋與分級例句）
      const openTopicDetailModal = (item) => {
        if (!item) return;
        speakZhTW(item.Cidioms, { zhuyin: item.注音, idiom: item.Cidioms, silentIfMuted: true });
        const existing = document.getElementById("tb-idiom-detail-modal");
        if (existing) existing.remove();

        let modalExpKey = activeExpSource;
        let modalSenTier = store?.getDefaultSentenceTier?.() || "low";
        const overlay = document.createElement("div");
        overlay.id = "tb-idiom-detail-modal";
        overlay.className = "fixed inset-0 z-[80] bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5";

        const renderModal = () => {
          overlay.innerHTML = `
            <div class="bg-paper rounded-3xl max-w-2xl w-full max-h-[88vh] flex flex-col shadow-2xl border-2 border-amber-400/70 overflow-hidden animate-fade-in" onclick="event.stopPropagation()">
              <div class="flex items-center justify-between px-5 py-3.5 bg-indigoInk text-white shrink-0">
                <div class="flex items-center gap-2">
                  <i class="fa-solid fa-book-open text-amber-300"></i>
                  <span class="font-serif font-black text-base sm:text-lg">成語完整詳解・${escapeHtml(item.Cidioms)}</span>
                </div>
                <button type="button" id="tb-modal-close" class="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white cursor-pointer">
                  <i class="fa-solid fa-xmark"></i>
                </button>
              </div>
              <div class="p-4 sm:p-5 overflow-y-auto flex-1">
                ${renderIdiomDetailCardHtml(item, modalExpKey, "tbmodal", modalSenTier)}
              </div>
              <div class="px-5 py-3 bg-white border-t border-stone-200 flex justify-end shrink-0">
                <button type="button" id="tb-modal-ok" class="px-6 py-2 rounded-xl bg-indigoInk hover:bg-indigoLight text-white text-xs font-black cursor-pointer">關閉視窗</button>
              </div>
            </div>
          `;
          overlay.querySelector("#tb-modal-close").onclick = () => overlay.remove();
          overlay.querySelector("#tb-modal-ok").onclick = () => overlay.remove();
          overlay.querySelectorAll("[data-speak]").forEach((b) => {
            b.onclick = () => speakZhTW(b.getAttribute("data-speak"), {
              zhuyin: b.getAttribute("data-zhuyin") || item.注音,
              idiom: b.getAttribute("data-idiom") || item.Cidioms
            });
          });
          overlay.querySelectorAll("[data-exp-switch]").forEach((b) => {
            b.onclick = () => {
              modalExpKey = b.getAttribute("data-exp-switch");
              activeExpSource = modalExpKey;
              renderModal();
            };
          });
          overlay.querySelectorAll("[data-sen-tier]").forEach((b) => {
            b.onclick = () => {
              modalSenTier = b.getAttribute("data-sen-tier");
              renderModal();
            };
          });
        };

        overlay.onclick = () => overlay.remove();
        renderModal();
        document.body.appendChild(overlay);
      };

      const startRound = async () => {
        const matched = getTopicIdioms(fullBank, currentTopicKey, currentLevelFilter);
        if (matched.length === 0) {
          window.showToast?.("此分級下暫無該主題成語，自動切換為「全部分級」！", "warn");
          currentLevelFilter = "ALL";
        }
        const finalPool = getTopicIdioms(fullBank, currentTopicKey, currentLevelFilter);
        const picked = [...finalPool].sort(() => Math.random() - 0.5).slice(0, roundLimit);
        const enriched = await fetchIdiomDetailsOnDemand(db, picked);

        questions = enriched.map((it) => buildThemeBlankQuestion(it, currentTopicKey));
        currentIdx = 0;
        correctCount = 0;
        wrongCount = 0;
        prepareQuestionState();
        renderStage();
      };

      const prepareQuestionState = () => {
        answered = false;
        showHintClue = false;
        revealedCurrent = false;
        filledByPos = {};
        const q = questions[currentIdx];
        focusedBlankPos = q ? q.blankIndices[0] : null;
      };

      container.querySelector("#g-game-menu").classList.add("hidden");
      const stage = container.querySelector("#g-game-stage");
      stage.classList.remove("hidden");

      const renderFinish = async () => {
        const total = correctCount + wrongCount;
        const reward = store && total > 0
          ? await store.recordQuizSession("game", { correctCount, totalCount: total })
          : null;
        const topic = getTopicMeta(currentTopicKey);

        stage.innerHTML = `
          <div class="space-y-5 text-center">
            <div class="space-y-2 pt-2">
              <div class="text-4xl">${topic.emoji}</div>
              <h3 class="font-serif text-2xl sm:text-3xl font-black text-indigoInk">${escapeHtml(topic.label)}・挑戰完成！</h3>
              <p class="text-base text-mutedText">
                答對 <strong class="text-emerald-700">${correctCount} / ${questions.length}</strong> 題，獲得 <strong class="text-amber-600">+${reward?.grantedPoints ?? 0}</strong> 文豪點數！
              </p>
              <p class="text-sm text-mutedText">點擊下方任一成語即可<strong>自動朗讀並彈出放大視窗看完整解釋</strong>：</p>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
              ${questions.map((q, idx) => `
                <button type="button" data-tb-done-idx="${idx}" class="p-4 rounded-xl bg-paper border border-stone-200 hover:border-indigoInk flex items-start justify-between gap-2 transition hover:shadow-sm cursor-pointer">
                  <div class="min-w-0">
                    <div class="font-serif font-black text-indigoInk text-lg">${escapeHtml(q.item.Cidioms)}</div>
                    <div class="text-sm text-mutedText line-clamp-2 mt-1 leading-relaxed">${escapeHtml(resolveIdiomExplanation(q.item, activeExpSource).text)}</div>
                    <div class="text-xs font-bold text-cinnabar mt-1.5"><i class="fa-solid fa-up-right-and-down-left-from-center mr-1"></i>點擊朗讀＋放大看完整解釋</div>
                  </div>
                  <i class="fa-solid fa-volume-high text-emerald-700 text-base mt-1 shrink-0"></i>
                </button>
              `).join("")}
            </div>

            <div class="flex flex-wrap justify-center gap-3 pt-2">
              <button type="button" id="tb-done-menu" class="px-6 py-3 rounded-xl bg-stone-100 hover:bg-stone-200 text-inkText font-bold text-sm sm:text-base cursor-pointer">回遊戲選單</button>
              <button type="button" id="tb-done-again" class="px-7 py-3 rounded-xl bg-indigoInk hover:bg-indigoLight text-white font-black text-sm sm:text-base shadow cursor-pointer">
                <i class="fa-solid fa-rotate-right mr-1.5"></i> 再玩一輪 ${escapeHtml(topic.label)}
              </button>
            </div>
          </div>
        `;

        stage.querySelectorAll("[data-tb-done-idx]").forEach((btn) => {
          btn.onclick = () => {
            const q = questions[Number(btn.getAttribute("data-tb-done-idx"))];
            if (q?.item) openTopicDetailModal(q.item);
          };
        });
        stage.querySelector("#tb-done-menu").onclick = () => {
          stage.classList.add("hidden");
          container.querySelector("#g-game-menu").classList.remove("hidden");
        };
        stage.querySelector("#tb-done-again").onclick = startRound;
      };

      const renderStage = () => {
        const q = questions[currentIdx];
        if (!q) {
          renderFinish();
          return;
        }

        const topic = getTopicMeta(currentTopicKey);
        const topicCounts = countTopicsInBank(fullBank, currentLevelFilter);
        const clueText = resolveIdiomExplanation(q.item, activeExpSource).text;
        const isCorrectNow = answered && !revealedCurrent && q.blankIndices.every((i) => filledByPos[i] === q.chars[i]);

        stage.innerHTML = `
          <!-- 頂部返回與篩選列 -->
          <div class="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-stone-100">
            <button type="button" id="tb-back" class="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-sm font-bold text-inkText cursor-pointer">
              ← 返回遊戲選單
            </button>
            <div class="flex flex-wrap items-center gap-2 text-sm">
              <select id="tb-level-sel" class="bg-paper border border-stone-300 rounded-xl px-3 py-2 font-bold text-inkText cursor-pointer">
                <option value="ALL" ${currentLevelFilter === "ALL" ? "selected" : ""}>全部分級</option>
                ${IDIOM_LEVELS.map((lv) => `<option value="${lv.key}" ${lv.key === currentLevelFilter ? "selected" : ""}>${lv.label}</option>`).join("")}
              </select>
              <select id="tb-count-sel" class="bg-paper border border-stone-300 rounded-xl px-3 py-2 font-bold text-inkText cursor-pointer">
                <option value="10" ${roundLimit === 10 ? "selected" : ""}>10 題</option>
                <option value="20" ${roundLimit === 20 ? "selected" : ""}>20 題</option>
              </select>
              ${renderGameExpSelectHtml("tb-exp-sel", activeExpSource)}
            </div>
            <div class="flex flex-wrap items-center gap-2.5 text-sm font-black">
              ${store?.renderDailyCapPillHtml?.("game") || ""}
              <span class="px-3.5 py-1.5 rounded-full bg-indigo-50 text-indigoInk">第 ${currentIdx + 1} / ${questions.length} 題</span>
              <span class="text-emerald-700">✓${correctCount}</span>
              <span class="text-cinnabar">✗${wrongCount}</span>
            </div>
          </div>

          <!-- 七大主題專場快速切換列 -->
          <div class="flex flex-wrap gap-2">
            ${THEME_TOPICS.map((t) => {
              const isAct = t.key === currentTopicKey;
              return `
                <button type="button" data-tb-topic="${t.key}" class="px-3.5 py-2 rounded-xl border text-sm font-black transition cursor-pointer ${
                  isAct ? `${t.activeBtnClass} shadow-sm` : "bg-paper hover:bg-paperDark text-inkText border-stone-200"
                }">
                  ${t.emoji} ${escapeHtml(t.label)} <span class="opacity-75 font-mono text-xs">(${topicCounts[t.key] || 0})</span>
                </button>
              `;
            }).join("")}
          </div>

          <!-- 題目四字成語挖空卡片 -->
          <div class="p-6 rounded-2xl bg-paper border-2 border-stone-200 text-center space-y-4">
            <div class="flex flex-wrap items-center justify-center gap-2.5">
              <span class="px-3 py-1 rounded-full border text-sm font-black ${topic.badgeClass}">${topic.emoji} ${escapeHtml(topic.label)}</span>
              <span class="text-sm sm:text-base font-bold text-mutedText">請點擊下方「${escapeHtml(topic.label.replace("專場", ""))}」字塊填入空格</span>
            </div>

            <div class="flex items-center justify-center gap-2.5 sm:gap-3.5 py-2">
              ${q.chars.map((ch, i) => {
                const isBlank = q.blankSet.has(i);
                const val = isBlank ? (filledByPos[i] || "") : ch;
                const isFocus = !answered && isBlank && focusedBlankPos === i;

                let cls = "bg-stone-200/80 border-stone-300 text-indigoInk";
                if (isBlank) {
                  if (answered) {
                    if (revealedCurrent) cls = "bg-indigoLight border-indigoInk text-white";
                    else if (filledByPos[i] === ch) cls = "bg-emerald-600 border-emerald-700 text-white";
                    else cls = "bg-rose-100 border-cinnabar text-cinnabar";
                  } else if (isFocus) {
                    cls = "bg-indigoInk border-amber-400 text-white ring-2 ring-amber-400/70 shadow-md scale-105";
                  } else if (val) {
                    cls = "bg-white border-indigoInk text-indigoInk shadow-sm";
                  } else {
                    cls = "bg-white border-dashed border-amber-400 text-amber-400";
                  }
                }

                return `
                  <button
                    type="button"
                    data-tb-slot="${i}"
                    ${!isBlank || answered ? "disabled" : ""}
                    class="grid-tile w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border-2 font-serif text-3xl sm:text-4xl font-black flex items-center justify-center ${cls} ${isBlank && !answered ? "cursor-pointer" : ""}"
                  >${escapeHtml(val || "？")}</button>
                `;
              }).join("")}
            </div>

            ${showHintClue && !answered ? `
              <div class="max-w-xl mx-auto p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-sm sm:text-base font-bold text-amber-950 text-left leading-relaxed">
                <i class="fa-solid fa-lightbulb text-amber-600 mr-1"></i> 釋義提示：${escapeHtml(clueText)}
              </div>
            ` : ""}
          </div>

          <!-- 專屬主題字塊鍵盤 或 答題結果回饋 -->
          ${!answered ? `
            <div class="space-y-3.5">
              <div class="flex flex-wrap justify-center gap-2.5 max-w-xl mx-auto">
                ${q.keyButtons.map((k) => `
                  <button type="button" data-tb-key="${escapeHtml(k.ch)}" class="grid-tile w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-white border-2 border-stone-300 hover:border-indigoInk hover:bg-indigo-50/40 font-serif text-2xl sm:text-3xl font-black text-inkText shadow-sm cursor-pointer">
                    ${escapeHtml(k.ch)}
                  </button>
                `).join("")}
              </div>

              <div class="flex flex-wrap justify-center gap-2.5 pt-2">
                <button type="button" id="tb-clear" class="px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-sm font-bold text-inkText cursor-pointer">
                  <i class="fa-solid fa-eraser mr-1"></i>重填
                </button>
                <button type="button" id="tb-hint-clue" class="px-4 py-2.5 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-sm font-black cursor-pointer">
                  <i class="fa-solid fa-lightbulb mr-1"></i>${showHintClue ? "隱藏釋義提示" : "顯示釋義提示"}
                </button>
                <button type="button" id="tb-reveal" class="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-cinnabar text-sm font-black cursor-pointer">
                  <i class="fa-solid fa-eye mr-1"></i>顯示解答
                </button>
              </div>
            </div>
          ` : `
            <div class="p-4 sm:p-5 rounded-2xl border-2 ${revealedCurrent ? "border-indigoInk/40 bg-indigo-50/60" : isCorrectNow ? "border-emerald-500 bg-emerald-50/70" : "border-cinnabar bg-rose-50/70"} space-y-3.5">
              <div class="flex flex-wrap items-center justify-between gap-2.5">
                <div class="font-black text-base sm:text-lg ${revealedCurrent ? "text-indigoInk" : isCorrectNow ? "text-emerald-800" : "text-cinnabar"}">
                  <i class="fa-solid ${revealedCurrent ? "fa-eye" : isCorrectNow ? "fa-circle-check" : "fa-circle-xmark"} mr-1.5"></i>
                  ${revealedCurrent
                    ? `參考解答：【${escapeHtml(q.item.Cidioms)}】`
                    : isCorrectNow
                      ? `答對了！【${escapeHtml(q.item.Cidioms)}】`
                      : `答錯囉！正確成語為：【${escapeHtml(q.item.Cidioms)}】`}
                </div>
                <div class="flex items-center gap-2">
                  <button type="button" id="tb-speak-ans" class="speak-btn px-3.5 py-2 rounded-xl bg-white border border-stone-300 text-sm font-bold text-indigoInk cursor-pointer">
                    <i class="fa-solid fa-volume-high mr-1"></i>朗讀
                  </button>
                  <button type="button" id="tb-zoom-detail" class="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-indigoInk text-sm font-black cursor-pointer">
                    <i class="fa-solid fa-up-right-and-down-left-from-center mr-1"></i>放大看完整詳解
                  </button>
                </div>
              </div>
              <p class="text-sm sm:text-base text-inkText bg-white p-3.5 rounded-xl border border-stone-200 leading-relaxed">
                <strong class="text-indigoInk">${escapeHtml(q.item.Cidioms)}</strong>：${escapeHtml(clueText)}
              </p>
              <div class="flex justify-end">
                <button type="button" id="tb-next" class="px-7 py-3 rounded-xl bg-indigoInk hover:bg-indigoLight text-white font-black text-base shadow cursor-pointer">
                  ${currentIdx >= questions.length - 1 ? "查看結算成績" : "下一題"} <i class="fa-solid fa-arrow-right ml-1.5"></i>
                </button>
              </div>
            </div>
          `}
        `;

        // 事件綁定
        stage.querySelector("#tb-back").onclick = () => {
          stage.classList.add("hidden");
          container.querySelector("#g-game-menu").classList.remove("hidden");
        };
        stage.querySelector("#tb-level-sel").onchange = (e) => {
          currentLevelFilter = e.target.value;
          startRound();
        };
        stage.querySelector("#tb-count-sel").onchange = (e) => {
          roundLimit = Number(e.target.value) || 10;
          startRound();
        };
        stage.querySelector("#tb-exp-sel").onchange = (e) => {
          activeExpSource = e.target.value;
          renderStage();
        };
        stage.querySelectorAll("[data-tb-topic]").forEach((btn) => {
          btn.onclick = () => {
            currentTopicKey = btn.getAttribute("data-tb-topic");
            startRound();
          };
        });

        // 點擊空格切換焦點（若該格已有字則清除退回）
        stage.querySelectorAll("[data-tb-slot]").forEach((btn) => {
          btn.onclick = () => {
            if (answered) return;
            const pos = Number(btn.getAttribute("data-tb-slot"));
            if (!q.blankSet.has(pos)) return;
            if (focusedBlankPos === pos && filledByPos[pos]) {
              delete filledByPos[pos];
            } else {
              focusedBlankPos = pos;
            }
            renderStage();
          };
        });

        // 點擊專屬主題字塊填入
        stage.querySelectorAll("[data-tb-key]").forEach((btn) => {
          btn.onclick = () => {
            if (answered) return;
            const ch = btn.getAttribute("data-tb-key");
            if (focusedBlankPos === null || !q.blankSet.has(focusedBlankPos)) {
              focusedBlankPos = q.blankIndices.find((i) => !filledByPos[i]) ?? q.blankIndices[0];
            }
            filledByPos[focusedBlankPos] = ch;
            window.SoundFX?.playTap();

            // 找下一個尚未填的空格
            const nextEmpty = q.blankIndices.find((i) => !filledByPos[i]);
            if (nextEmpty !== undefined) {
              focusedBlankPos = nextEmpty;
              renderStage();
            } else {
              // 全部空格已填滿，立即判定！
              answered = true;
              const isRight = q.blankIndices.every((i) => filledByPos[i] === q.chars[i]);
              if (isRight) {
                correctCount++;
                window.SoundFX?.playCorrect();
              } else {
                wrongCount++;
                window.SoundFX?.playWrong();
              }
              speakZhTW(q.item.Cidioms, { zhuyin: q.item.注音, idiom: q.item.Cidioms, silentIfMuted: true });
              renderStage();
            }
          };
        });

        const clearBtn = stage.querySelector("#tb-clear");
        if (clearBtn) {
          clearBtn.onclick = () => {
            filledByPos = {};
            focusedBlankPos = q.blankIndices[0];
            renderStage();
          };
        }

        const hintBtn = stage.querySelector("#tb-hint-clue");
        if (hintBtn) {
          hintBtn.onclick = () => {
            showHintClue = !showHintClue;
            renderStage();
          };
        }

        const revealBtn = stage.querySelector("#tb-reveal");
        if (revealBtn) {
          revealBtn.onclick = () => {
            answered = true;
            revealedCurrent = true;
            wrongCount++;
            q.blankIndices.forEach((i) => { filledByPos[i] = q.chars[i]; });
            window.SoundFX?.playFlip();
            speakZhTW(q.item.Cidioms, { zhuyin: q.item.注音, idiom: q.item.Cidioms, silentIfMuted: true });
            renderStage();
          };
        }

        const spAnsBtn = stage.querySelector("#tb-speak-ans");
        if (spAnsBtn) spAnsBtn.onclick = () => speakZhTW(q.item.Cidioms, { zhuyin: q.item.注音, idiom: q.item.Cidioms });

        const zoomBtn = stage.querySelector("#tb-zoom-detail");
        if (zoomBtn) zoomBtn.onclick = () => openTopicDetailModal(q.item);

        const nextBtn = stage.querySelector("#tb-next");
        if (nextBtn) {
          nextBtn.onclick = () => {
            currentIdx++;
            if (currentIdx >= questions.length) renderFinish();
            else {
              prepareQuestionState();
              renderStage();
            }
          };
        }
      };

      await startRound();
    };

    // ==================== 遊戲 5：成語挑錯字大挑戰（對齊資料庫 錯別字1） ====================
    const startTypoGame = async (initialLevel = "ALL") => {
      let currentLevel = initialLevel || "ALL";
      let roundLimit = 10;
      let activeExpSource = store?.getDefaultExpSource?.() || "exp1";

      let questions = [];
      let currentIdx = 0;
      let correctCount = 0;
      let wrongCount = 0;
      let step = "pick-typo"; // "pick-typo" | "pick-fix" | "done"
      let pickedPosIdx = null;
      let pickedFixChar = null;
      let wasCorrect = false;
      let showClue = false;

      const openTypoDetailModal = (item) => {
        if (!item) return;
        speakZhTW(item.Cidioms, { zhuyin: item.注音, idiom: item.Cidioms, silentIfMuted: true });
        const existing = document.getElementById("typo-idiom-detail-modal");
        if (existing) existing.remove();

        let modalExpKey = activeExpSource;
        let modalSenTier = store?.getDefaultSentenceTier?.() || "low";
        const overlay = document.createElement("div");
        overlay.id = "typo-idiom-detail-modal";
        overlay.className = "fixed inset-0 z-[80] bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5";

        const renderModal = () => {
          overlay.innerHTML = `
            <div class="bg-paper rounded-3xl max-w-2xl w-full max-h-[88vh] flex flex-col shadow-2xl border-2 border-amber-400/70 overflow-hidden animate-fade-in" onclick="event.stopPropagation()">
              <div class="flex items-center justify-between px-5 py-3.5 bg-indigoInk text-white shrink-0">
                <div class="flex items-center gap-2">
                  <i class="fa-solid fa-book-open text-amber-300"></i>
                  <span class="font-serif font-black text-base sm:text-lg">成語完整詳解・${escapeHtml(item.Cidioms)}</span>
                </div>
                <button type="button" id="tp-modal-close" class="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white cursor-pointer">
                  <i class="fa-solid fa-xmark"></i>
                </button>
              </div>
              <div class="p-4 sm:p-5 overflow-y-auto flex-1">
                ${renderIdiomDetailCardHtml(item, modalExpKey, "tpmodal", modalSenTier)}
              </div>
              <div class="px-5 py-3 bg-white border-t border-stone-200 flex justify-end shrink-0">
                <button type="button" id="tp-modal-ok" class="px-6 py-2 rounded-xl bg-indigoInk hover:bg-indigoLight text-white text-xs font-black cursor-pointer">關閉視窗</button>
              </div>
            </div>
          `;
          overlay.querySelector("#tp-modal-close").onclick = () => overlay.remove();
          overlay.querySelector("#tp-modal-ok").onclick = () => overlay.remove();
          overlay.querySelectorAll("[data-speak]").forEach((b) => {
            b.onclick = () => speakZhTW(b.getAttribute("data-speak"), {
              zhuyin: b.getAttribute("data-zhuyin") || item.注音,
              idiom: b.getAttribute("data-idiom") || item.Cidioms
            });
          });
          overlay.querySelectorAll("[data-exp-switch]").forEach((b) => {
            b.onclick = () => {
              modalExpKey = b.getAttribute("data-exp-switch");
              activeExpSource = modalExpKey;
              renderModal();
            };
          });
          overlay.querySelectorAll("[data-sen-tier]").forEach((b) => {
            b.onclick = () => {
              modalSenTier = b.getAttribute("data-sen-tier");
              renderModal();
            };
          });
        };

        overlay.onclick = () => overlay.remove();
        renderModal();
        document.body.appendChild(overlay);
      };

      const stage = container.querySelector("#g-game-stage");
      container.querySelector("#g-game-menu").classList.add("hidden");
      stage.classList.remove("hidden");

      const initRound = async () => {
        let eligible = getTypoEligibleIdioms(fullBank, currentLevel);
        if (eligible.length === 0) {
          window.showToast?.("此難度暫無錯別字題目，自動改以「全部分級」出題！", "warn");
          currentLevel = "ALL";
          eligible = getTypoEligibleIdioms(fullBank, "ALL");
        }
        if (eligible.length === 0) {
          window.showToast?.("目前題庫尚未載入錯別字資料！", "error");
          stage.classList.add("hidden");
          container.querySelector("#g-game-menu").classList.remove("hidden");
          return;
        }

        const picked = [...eligible].sort(() => Math.random() - 0.5).slice(0, roundLimit);
        const enriched = await fetchIdiomDetailsOnDemand(db, picked);
        questions = enriched.map((it) => buildTypoQuestion(it, enriched)).filter(Boolean);
        currentIdx = 0;
        correctCount = 0;
        wrongCount = 0;
        resetQ();
        renderTypoStage();
      };

      const resetQ = () => {
        step = "pick-typo";
        pickedPosIdx = null;
        pickedFixChar = null;
        wasCorrect = false;
        showClue = true;
      };

      const renderTypoFinish = async () => {
        const total = correctCount + wrongCount;
        const reward = store && total > 0
          ? await store.recordQuizSession("game", { correctCount, totalCount: total })
          : null;

        stage.innerHTML = `
          <div class="space-y-5 text-center">
            <div class="space-y-2 pt-2">
              <div class="w-16 h-16 rounded-2xl bg-rose-100 text-cinnabar flex items-center justify-center text-3xl mx-auto">
                <i class="fa-solid fa-spell-check"></i>
              </div>
              <h3 class="font-serif text-2xl sm:text-3xl font-black text-indigoInk">成語挑錯字挑戰完成！</h3>
              <p class="text-base text-mutedText">
                答對 <strong class="text-emerald-700">${correctCount} / ${questions.length}</strong> 題，獲得 <strong class="text-amber-600">+${reward?.grantedPoints ?? 0}</strong> 文豪點數！
              </p>
              <p class="text-sm text-mutedText">點擊下方任一成語即可<strong>朗讀並開啟完整詳解</strong>：</p>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
              ${questions.map((q, idx) => `
                <button type="button" data-tp-done-idx="${idx}" class="p-4 rounded-xl bg-paper border border-stone-200 hover:border-cinnabar flex items-start justify-between gap-2 transition hover:shadow-sm cursor-pointer">
                  <div class="min-w-0">
                    <div class="font-serif font-black text-indigoInk text-lg">
                      ${escapeHtml(q.item.Cidioms)}
                      <span class="ml-1.5 text-sm font-bold text-cinnabar">（<span class="line-through">${escapeHtml(q.wrongChar)}</span> → <span class="text-emerald-700">${escapeHtml(q.rightChar)}</span>）</span>
                    </div>
                    <div class="text-sm text-mutedText line-clamp-2 mt-1 leading-relaxed">${escapeHtml(resolveIdiomExplanation(q.item, activeExpSource).text)}</div>
                  </div>
                  <i class="fa-solid fa-volume-high text-cinnabar text-base mt-1 shrink-0"></i>
                </button>
              `).join("")}
            </div>
            <div class="flex justify-center gap-3 pt-2">
              <button type="button" id="tp-done-menu" class="px-6 py-3 rounded-xl bg-stone-100 hover:bg-stone-200 text-inkText font-bold text-sm sm:text-base cursor-pointer">回遊戲選單</button>
              <button type="button" id="tp-done-again" class="px-7 py-3 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white font-black text-sm sm:text-base shadow cursor-pointer">
                <i class="fa-solid fa-rotate-right mr-1.5"></i> 再玩一輪挑錯字
              </button>
            </div>
          </div>
        `;

        stage.querySelectorAll("[data-tp-done-idx]").forEach((btn) => {
          btn.onclick = () => {
            const q = questions[Number(btn.getAttribute("data-tp-done-idx"))];
            if (q?.item) openTypoDetailModal(q.item);
          };
        });
        stage.querySelector("#tp-done-menu").onclick = () => {
          stage.classList.add("hidden");
          container.querySelector("#g-game-menu").classList.remove("hidden");
        };
        stage.querySelector("#tp-done-again").onclick = initRound;
      };

      const renderTypoStage = () => {
        const q = questions[currentIdx];
        if (!q) {
          renderTypoFinish();
          return;
        }

        const lvMeta = getLevelMeta(q.item.Level);
        const clueText = resolveIdiomExplanation(q.item, activeExpSource).text;

        stage.innerHTML = `
          <div class="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-stone-100">
            <button type="button" id="tp-back" class="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-sm font-bold text-inkText cursor-pointer">
              ← 返回遊戲選單
            </button>
            <div class="flex flex-wrap items-center gap-2 text-sm">
              <select id="tp-level-sel" class="bg-paper border border-stone-300 rounded-xl px-3 py-2 font-bold text-inkText cursor-pointer">
                <option value="ALL" ${currentLevel === "ALL" ? "selected" : ""}>全部分級</option>
                ${IDIOM_LEVELS.map((lv) => `<option value="${lv.key}" ${lv.key === currentLevel ? "selected" : ""}>${lv.label}（${lv.key}）</option>`).join("")}
              </select>
              <select id="tp-count-sel" class="bg-paper border border-stone-300 rounded-xl px-3 py-2 font-bold text-inkText cursor-pointer">
                <option value="10" ${roundLimit === 10 ? "selected" : ""}>10 題</option>
                <option value="20" ${roundLimit === 20 ? "selected" : ""}>20 題</option>
              </select>
              ${renderGameExpSelectHtml("tp-exp-sel", activeExpSource)}
            </div>
            <div class="flex flex-wrap items-center gap-2.5 text-sm font-black">
              ${store?.renderDailyCapPillHtml?.("game") || ""}
              <span class="px-3.5 py-1.5 rounded-full bg-rose-50 text-cinnabar">第 ${currentIdx + 1} / ${questions.length} 題</span>
              <span class="text-emerald-700">✓${correctCount}</span>
              <span class="text-cinnabar">✗${wrongCount}</span>
            </div>
          </div>

          <div class="p-6 rounded-2xl bg-paper border-2 border-stone-200 text-center space-y-4">
            <div class="flex flex-wrap items-center justify-center gap-2.5">
              <span class="px-3 py-1 rounded-md text-sm font-black border ${lvMeta.badgeClass}">${lvMeta.label}</span>
              <span class="text-sm sm:text-base font-black ${step === "pick-typo" ? "text-cinnabar" : step === "pick-fix" ? "text-indigoInk" : "text-emerald-700"}">
                ${step === "pick-typo"
                  ? "步驟 1：這則成語藏著 1 個錯別字，請點擊哪一個字寫錯了！"
                  : step === "pick-fix"
                    ? `步驟 2：找對位置了！請問「${escapeHtml(q.wrongChar)}」應該改成哪個正字？`
                    : `正確寫法：【${escapeHtml(q.item.Cidioms)}】`}
              </span>
            </div>

            <div class="flex items-center justify-center gap-2.5 sm:gap-4 py-2">
              ${q.displayChars.map((ch, idx) => {
                const isTypoSpot = idx === q.typoIndex;
                let cls = "bg-white border-stone-300 hover:border-cinnabar text-inkText shadow-sm";
                let shownChar = ch;

                if (step === "pick-fix" && isTypoSpot) {
                  cls = "bg-amber-100 border-amber-500 text-cinnabar ring-2 ring-amber-400/70 scale-105";
                } else if (step === "done") {
                  if (isTypoSpot) {
                    shownChar = q.rightChar;
                    cls = wasCorrect
                      ? "bg-emerald-600 border-emerald-700 text-white shadow-md scale-105"
                      : "bg-cinnabar border-cinnabar text-white shadow-md scale-105";
                  } else if (pickedPosIdx === idx && !isTypoSpot) {
                    cls = "bg-rose-100 border-rose-400 text-cinnabar";
                  } else {
                    cls = "bg-stone-100 border-stone-200 text-indigoInk";
                  }
                }

                return `
                  <button
                    type="button"
                    data-tp-pos="${idx}"
                    ${step !== "pick-typo" ? "disabled" : ""}
                    class="grid-tile w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border-2 font-serif text-3xl sm:text-4xl font-black flex items-center justify-center ${cls} ${step === "pick-typo" ? "cursor-pointer" : ""}"
                  >${escapeHtml(shownChar)}</button>
                `;
              }).join("")}
            </div>

            ${step !== "done" ? `
              <div class="max-w-xl mx-auto p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-sm sm:text-base font-bold text-amber-950 text-left leading-relaxed">
                <i class="fa-solid fa-lightbulb text-amber-600 mr-1"></i>釋義提示：${escapeHtml(clueText)}
              </div>
            ` : ""}
          </div>

          ${step === "pick-fix" ? `
            <div class="space-y-3 text-center">
              <p class="text-sm sm:text-base font-bold text-indigoInk">請從下方選出正確的字替換第 ${q.typoPos} 字「${escapeHtml(q.wrongChar)}」：</p>
              <div class="flex flex-wrap justify-center gap-3">
                ${q.fixOptions.map((ch) => `
                  <button type="button" data-tp-fix="${escapeHtml(ch)}" class="grid-tile w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white border-2 border-indigoInk/30 hover:border-indigoInk hover:bg-indigo-50 font-serif text-3xl sm:text-4xl font-black text-indigoInk shadow-sm cursor-pointer">
                    ${escapeHtml(ch)}
                  </button>
                `).join("")}
              </div>
            </div>
          ` : ""}

          ${step === "done" ? `
            <div class="p-4 sm:p-5 rounded-2xl border-2 ${wasCorrect ? "border-emerald-500 bg-emerald-50/70" : "border-cinnabar bg-rose-50/70"} space-y-3.5">
              <div class="flex flex-wrap items-center justify-between gap-2.5">
                <div class="font-black text-base sm:text-lg ${wasCorrect ? "text-emerald-800" : "text-cinnabar"}">
                  <i class="fa-solid ${wasCorrect ? "fa-circle-check" : "fa-circle-xmark"} mr-1.5"></i>
                  ${wasCorrect
                    ? `火眼金睛！第 ${q.typoPos} 字「${escapeHtml(q.wrongChar)}」正確應為「${escapeHtml(q.rightChar)}」`
                    : `答錯囉！錯字在第 ${q.typoPos} 字：「${escapeHtml(q.wrongChar)}」→ 正確應為「${escapeHtml(q.rightChar)}」`}
                </div>
                <div class="flex items-center gap-2">
                  <button type="button" id="tp-speak-ans" class="speak-btn px-3.5 py-2 rounded-xl bg-white border border-stone-300 text-sm font-bold text-indigoInk cursor-pointer">
                    <i class="fa-solid fa-volume-high mr-1"></i>朗讀成語
                  </button>
                  <button type="button" id="tp-zoom-detail" class="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-indigoInk text-sm font-black cursor-pointer">
                    <i class="fa-solid fa-up-right-and-down-left-from-center mr-1"></i>放大看完整詳解
                  </button>
                </div>
              </div>
              <p class="text-sm sm:text-base text-inkText bg-white p-3.5 rounded-xl border border-stone-200 leading-relaxed">
                <strong class="text-indigoInk">${escapeHtml(q.item.Cidioms)}</strong>：${escapeHtml(clueText)}
              </p>
              <div class="flex justify-end">
                <button type="button" id="tp-next" class="px-7 py-3 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white font-black text-base shadow cursor-pointer">
                  ${currentIdx >= questions.length - 1 ? "查看結算成績" : "下一題"} <i class="fa-solid fa-arrow-right ml-1.5"></i>
                </button>
              </div>
            </div>
          ` : ""}
        `;

        stage.querySelector("#tp-back").onclick = () => {
          stage.classList.add("hidden");
          container.querySelector("#g-game-menu").classList.remove("hidden");
        };
        stage.querySelector("#tp-level-sel").onchange = (e) => {
          currentLevel = e.target.value;
          initRound();
        };
        stage.querySelector("#tp-count-sel").onchange = (e) => {
          roundLimit = Number(e.target.value) || 10;
          initRound();
        };
        stage.querySelector("#tp-exp-sel").onchange = (e) => {
          activeExpSource = e.target.value;
          renderTypoStage();
        };

        const toggleClueBtn = stage.querySelector("#tp-toggle-clue");
        if (toggleClueBtn) {
          toggleClueBtn.onclick = () => {
            showClue = !showClue;
            renderTypoStage();
          };
        }

        stage.querySelectorAll("[data-tp-pos]").forEach((btn) => {
          btn.onclick = () => {
            if (step !== "pick-typo") return;
            const pos = Number(btn.getAttribute("data-tp-pos"));
            pickedPosIdx = pos;
            if (pos === q.typoIndex) {
              window.SoundFX?.playTap();
              step = "pick-fix";
              renderTypoStage();
            } else {
              step = "done";
              wasCorrect = false;
              wrongCount += 1;
              window.SoundFX?.playWrong();
              speakZhTW(q.item.Cidioms, { zhuyin: q.item.注音, idiom: q.item.Cidioms, silentIfMuted: true });
              renderTypoStage();
            }
          };
        });

        stage.querySelectorAll("[data-tp-fix]").forEach((btn) => {
          btn.onclick = () => {
            if (step !== "pick-fix") return;
            pickedFixChar = btn.getAttribute("data-tp-fix");
            step = "done";
            wasCorrect = pickedFixChar === q.rightChar;
            if (wasCorrect) {
              correctCount += 1;
              window.SoundFX?.playCorrect();
            } else {
              wrongCount += 1;
              window.SoundFX?.playWrong();
            }
            speakZhTW(q.item.Cidioms, { zhuyin: q.item.注音, idiom: q.item.Cidioms, silentIfMuted: true });
            renderTypoStage();
          };
        });

        const spBtn = stage.querySelector("#tp-speak-ans");
        if (spBtn) spBtn.onclick = () => speakZhTW(q.item.Cidioms, { zhuyin: q.item.注音, idiom: q.item.Cidioms });

        const zoomBtn = stage.querySelector("#tp-zoom-detail");
        if (zoomBtn) zoomBtn.onclick = () => openTypoDetailModal(q.item);

        const nextBtn = stage.querySelector("#tp-next");
        if (nextBtn) {
          nextBtn.onclick = () => {
            currentIdx += 1;
            if (currentIdx >= questions.length) renderTypoFinish();
            else {
              resetQ();
              renderTypoStage();
            }
          };
        }
      };

      await initRound();
    };

    // ==================== 遊戲 5：字海尋寶（Word Search） ====================
    const startWordSearchGame = async (presetKey = "medium", levelFilter = "ALL", initialClueMode = "meaning") => {
      const menu = container.querySelector("#g-game-menu");
      const stage = container.querySelector("#g-game-stage");
      if (!menu || !stage) return;

      if (fullBank.length < 8) {
        window.showToast?.("成語題庫載入中，請稍後再試！", "warn");
        return;
      }

      menu.classList.add("hidden");
      stage.classList.remove("hidden");
      stage.innerHTML = `<p class="text-center py-12 font-bold text-mutedText">正在為你編排漢字字海與解釋提示...</p>`;

      let pool = fullBank.filter((i) => [...String(i?.Cidioms || "").trim()].length === 4);
      if (levelFilter !== "ALL") {
        const filtered = pool.filter((i) => i.Level === levelFilter);
        if (filtered.length >= 8) pool = filtered;
      }
      const sample = [...pool].sort(() => Math.random() - 0.5).slice(0, 45);
      const detailed = db ? await fetchIdiomDetailsOnDemand(db, sample) : sample;
      const puzzle = generateIdiomWordSearchPuzzle(detailed, presetKey);
      const words = puzzle.words || [];
      if (words.length < 3) {
        window.showToast?.("可用成語不足，請換個難度試試！", "warn");
        menu.classList.remove("hidden");
        stage.classList.add("hidden");
        return;
      }

      const COLORS = ["#0ea5e9", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#ef4444", "#14b8a6", "#f97316", "#6366f1", "#84cc16"];
      const foundIds = new Set();
      let clueMode = initialClueMode;
      let dragStart = null;
      let dragCells = [];
      let isDragging = false;
      let rewardGranted = false;
      let rewardResult = null;

      const sameEndpoints = (cells, w) => {
        if (!cells || cells.length !== 4) return false;
        const a = cells[0];
        const b = cells[cells.length - 1];
        return (a.r === w.sr && a.c === w.sc && b.r === w.er && b.c === w.ec) ||
               (a.r === w.er && a.c === w.ec && b.r === w.sr && b.c === w.sc);
      };

      const getWordCells = (w) => {
        const dr = Math.sign(w.er - w.sr);
        const dc = Math.sign(w.ec - w.sc);
        const out = [];
        for (let i = 0; i < 4; i++) out.push({ r: w.sr + dr * i, c: w.sc + dc * i });
        return out;
      };

      const paintPreview = () => {
        const keySet = new Set(dragCells.map((p) => `${p.r},${p.c}`));
        stage.querySelectorAll("[data-solo-ws-cell]").forEach((btn) => {
          const active = keySet.has(btn.getAttribute("data-solo-ws-cell"));
          btn.classList.toggle("ring-2", active);
          btn.classList.toggle("ring-cinnabar", active);
          btn.classList.toggle("bg-amber-200", active);
          btn.classList.toggle("scale-105", active);
        });
      };

      const renderSoloWs = () => {
        const hlMap = new Map();
        words.forEach((w, idx) => {
          if (!foundIds.has(w.id)) return;
          const col = COLORS[idx % COLORS.length];
          getWordCells(w).forEach(({ r, c }) => {
            const k = `${r},${c}`;
            if (!hlMap.has(k)) hlMap.set(k, col);
          });
        });
        const allDone = foundIds.size >= words.length;

        stage.innerHTML = `
          <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EFE6D6]">
            <div>
              <h3 class="font-serif font-black text-lg text-indigoInk">🔍 字海尋寶（${escapeHtml(puzzle.preset.label)}）</h3>
              <p class="text-xs text-mutedText">已找到 <strong class="text-jade">${foundIds.size} / ${words.length}</strong> 則成語・拖曳或點擊頭尾 4 字連線</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <div class="inline-flex rounded-xl border border-[#CFD9E7] bg-white p-0.5 text-[11px] font-black">
                <button type="button" data-solo-ws-mode="meaning" class="px-2.5 py-1 rounded-lg cursor-pointer ${clueMode === "meaning" ? "bg-indigoInk text-white" : "text-indigoInk hover:bg-paperDark"}">🧠 用解釋</button>
                <button type="button" data-solo-ws-mode="idiom" class="px-2.5 py-1 rounded-lg cursor-pointer ${clueMode === "idiom" ? "bg-indigoInk text-white" : "text-indigoInk hover:bg-paperDark"}">👀 看成語</button>
                <button type="button" data-solo-ws-mode="cloze" class="px-2.5 py-1 rounded-lg cursor-pointer ${clueMode === "cloze" ? "bg-indigoInk text-white" : "text-indigoInk hover:bg-paperDark"}">📖 例句</button>
              </div>
              <button type="button" id="solo-ws-back" class="px-3.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-indigoInk text-xs font-black cursor-pointer">← 返回選單</button>
            </div>
          </div>

          ${allDone ? `
            <div class="p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-300 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div class="font-serif font-black text-base text-emerald-950">🎉 恭喜全部尋寶完成！</div>
                <div class="text-xs text-emerald-800 font-bold mt-0.5">
                  ${rewardResult ? `本次獲得 +${rewardResult.pointsAdded || 0} 點文豪點數！` : "已記錄本次完成紀錄！"}
                </div>
              </div>
              <button type="button" id="solo-ws-again" class="px-4 py-2 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white text-xs font-black btn-storybook cursor-pointer">再玩一局</button>
            </div>
          ` : ""}

          <div class="grid grid-cols-1 sm:grid-cols-[minmax(0,1.08fr)_minmax(260px,1fr)] lg:grid-cols-[minmax(0,500px)_minmax(0,1fr)] gap-3 lg:gap-4 items-start">
            <div class="space-y-2 sm:sticky sm:top-20">
              ${puzzle.size >= 10 ? `<div class="sm:hidden text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5 text-center"><i class="fa-solid fa-tablet-screen-button mr-1"></i>${puzzle.size}×${puzzle.size} 建議橫放手機或使用平板／電腦遊玩，拖曳連線更順手！</div>` : ""}
              <div id="solo-ws-grid" class="grid gap-[2px] md:gap-[3px] lg:gap-1 select-none touch-none w-full" style="grid-template-columns: repeat(${puzzle.size}, minmax(0, 1fr));">
                ${puzzle.grid.map((row, r) => row.map((ch, c) => {
                  const k = `${r},${c}`;
                  const col = hlMap.get(k);
                  const wsTextCls = puzzle.size >= 12 ? "text-xs sm:text-sm md:text-lg lg:text-xl" : puzzle.size >= 10 ? "text-sm sm:text-base md:text-xl lg:text-2xl" : "text-base sm:text-lg md:text-2xl";
                  return `
                    <button
                      type="button"
                      data-solo-ws-cell="${k}"
                      data-r="${r}"
                      data-c="${c}"
                      class="aspect-square rounded md:rounded-lg border ${wsTextCls} leading-none font-serif font-black flex items-center justify-center transition cursor-pointer ${
                        col ? "text-slate-950 border-amber-400 shadow-sm" : "bg-white hover:bg-amber-50 border-[#DCE5F0] text-indigoInk"
                      }"
                      style="${col ? `background-color: ${col}40;` : ""}"
                    >${escapeHtml(ch)}</button>
                  `;
                }).join("")).join("")}
              </div>
            </div>

            <div class="min-w-0 space-y-2 sm:max-h-[72dvh] lg:max-h-[540px] overflow-y-auto pr-1">
              ${words.map((w, idx) => {
                const isFound = foundIds.has(w.id);
                const col = COLORS[idx % COLORS.length];
                const body = clueMode === "idiom"
                  ? `<div class="font-serif font-black text-sm text-indigoInk">${escapeHtml(w.idiom)} ${w.zhuyin ? `<span class="text-[11px] font-normal text-mutedText ml-1">${escapeHtml(w.zhuyin)}</span>` : ""}</div>`
                  : clueMode === "meaning"
                    ? `<p class="text-slate-700 leading-relaxed font-medium">${escapeHtml(w.meaningHint || w.clozeText)}</p>`
                    : `<p class="text-slate-700 leading-relaxed font-medium">${escapeHtml(w.clozeText)}</p>`;
                return `
                  <div class="p-3 rounded-2xl border text-xs space-y-1 ${isFound ? "bg-emerald-50/75 border-emerald-300" : "bg-[#FAFBFD] border-[#DCE5F0]"}">
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-black text-indigoInk">第 ${idx + 1} 題</span>
                      ${isFound ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-black text-white" style="background-color:${col}">✅ ${escapeHtml(w.idiom)}</span>` : `<span class="text-[11px] font-bold text-amber-700">尋找中</span>`}
                    </div>
                    ${body}
                  </div>
                `;
              }).join("")}
            </div>
          </div>
        `;

        stage.querySelector("#solo-ws-back").onclick = () => {
          stage.classList.add("hidden");
          menu.classList.remove("hidden");
        };
        stage.querySelector("#solo-ws-again")?.addEventListener("click", () => startWordSearchGame(presetKey, levelFilter, clueMode));
        stage.querySelectorAll("[data-solo-ws-mode]").forEach((btn) => {
          btn.onclick = () => {
            clueMode = btn.getAttribute("data-solo-ws-mode");
            renderSoloWs();
          };
        });

        const gridEl = stage.querySelector("#solo-ws-grid");
        if (gridEl && !allDone) {
          const getCell = (x, y) => {
            const btn = document.elementFromPoint(x, y)?.closest?.("[data-solo-ws-cell]");
            return btn ? { r: Number(btn.getAttribute("data-r")), c: Number(btn.getAttribute("data-c")) } : null;
          };
          const submitLine = async (cells) => {
            if (!cells || cells.length !== 4) {
              if (cells && cells.length >= 2) {
                window.showToast?.(`請剛好連線 4 個字喔！（目前選了 ${cells.length} 格）`, "warn");
              }
              return;
            }
            const formed = cells.map((p) => puzzle.grid[p.r]?.[p.c] || "").join("");
            const hit = words.find((w) => !foundIds.has(w.id) && (sameEndpoints(cells, w) || w.idiom === formed));
            if (!hit) {
              window.SoundFX?.playWrong?.();
              window.showToast?.(`「${formed}」不是本局目標成語喔！`, "warn");
              return;
            }
            foundIds.add(hit.id);
            window.SoundFX?.playCorrect?.();
            speakZhTW(hit.idiom, { zhuyin: hit.zhuyin, idiom: hit.idiom, silentIfMuted: true });
            if (foundIds.size >= words.length && !rewardGranted) {
              rewardGranted = true;
              if (store?.recordQuizSession) {
                rewardResult = await store.recordQuizSession("game", {
                  correctCount: words.length,
                  totalCount: words.length
                }).catch(() => null);
              }
              window.SoundFX?.playVictory?.();
            }
            renderSoloWs();
          };

          gridEl.addEventListener("pointerdown", (e) => {
            const cell = getCell(e.clientX, e.clientY);
            if (!cell) return;
            isDragging = true;
            if (!dragStart) {
              dragStart = cell;
              dragCells = [cell];
            } else {
              dragCells = snapLineBetween(dragStart.r, dragStart.c, cell.r, cell.c);
            }
            paintPreview();
          });
          gridEl.addEventListener("pointermove", (e) => {
            if (!isDragging || !dragStart) return;
            const cell = getCell(e.clientX, e.clientY);
            if (!cell) return;
            dragCells = snapLineBetween(dragStart.r, dragStart.c, cell.r, cell.c);
            paintPreview();
          });
          const handlePointerEnd = async (e) => {
            if (!isDragging || !dragStart) return;
            isDragging = false;
            const endCell = getCell(e.clientX, e.clientY);
            if (endCell && (endCell.r !== dragStart.r || endCell.c !== dragStart.c)) {
              const line = snapLineBetween(dragStart.r, dragStart.c, endCell.r, endCell.c);
              dragStart = null;
              dragCells = [];
              paintPreview();
              await submitLine(line);
            } else if (dragCells.length >= 2) {
              const line = [...dragCells];
              dragStart = null;
              dragCells = [];
              paintPreview();
              await submitLine(line);
            }
          };
          gridEl.addEventListener("pointerup", handlePointerEnd);
          gridEl.addEventListener("pointercancel", () => {
            isDragging = false;
            dragStart = null;
            dragCells = [];
            paintPreview();
          });
          gridEl.addEventListener("pointerleave", (e) => {
            if (isDragging && e.buttons === 0) {
              handlePointerEnd(e);
            }
          });
        }
      };

      renderSoloWs();
    };

    container.querySelector("#g-start-typo").onclick = () => {
      const lv = container.querySelector("#g-typo-level-sel")?.value || "ALL";
      startTypoGame(lv);
    };
    container.querySelector("#g-start-grid9").onclick = () => {
      const lv = container.querySelector("#g-grid-level-sel")?.value || "ALL";
      startGridGame(2, lv);
    };
    container.querySelector("#g-start-grid12").onclick = () => {
      const lv = container.querySelector("#g-grid-level-sel")?.value || "ALL";
      startGridGame(3, lv);
    };
    container.querySelector("#g-start-grid16").onclick = () => {
      const lv = container.querySelector("#g-grid-level-sel")?.value || "ALL";
      startGridGame(4, lv);
    };
    container.querySelector("#g-start-cw-easy").onclick = () => startCrosswordGame("easy");
    container.querySelector("#g-start-cw-medium").onclick = () => startCrosswordGame("medium");
    container.querySelector("#g-start-cw-hard").onclick = () => startCrosswordGame("hard");
    container.querySelectorAll(".g-start-topic").forEach((btn) => {
      btn.onclick = () => startThemeBlankGame(btn.getAttribute("data-quick-topic"));
    });
    const launchWs = (presetKey) => {
      const lv = container.querySelector("#g-ws-level-sel")?.value || "ALL";
      const mode = container.querySelector("#g-ws-mode-sel")?.value || "meaning";
      startWordSearchGame(presetKey, lv, mode);
    };
    container.querySelector("#g-start-ws-easy").onclick = () => launchWs("easy");
    container.querySelector("#g-start-ws-medium").onclick = () => launchWs("medium");
    container.querySelector("#g-start-ws-hard").onclick = () => launchWs("hard");

    // 若由測驗大廳點擊「挑錯字遊戲」跳轉，立即啟動
    if (window.__pendingGameLaunch === "typo") {
      window.__pendingGameLaunch = null;
      startTypoGame("ALL");
    }
  },

  destroy: function () {
    try { window.speechSynthesis?.cancel(); } catch {}
  }
};
