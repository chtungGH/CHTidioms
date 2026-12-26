// modules/flashcard/script.js
// 模式 1：成語 3D 翻轉學習卡（對齊核心釋義選擇：支援切換全系統／自訂題庫、無主題標籤與結構、精巧正反面卡片＋放大詳解視窗）

import {
  getFirebaseDb,
  getLevelMeta,
  resolveIdiomExplanation,
  speakZhTW,
  formatSpeechRateLabel,
  getSpeechRate,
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
  getLibraryMasteryMap,
  listQuizLibraryOptions,
  setIdiomExcluded,
  confirmCommitMasteredModal,
  isInMasteredBank,
  isReadyForMasteredBank,
  getCorrectCount,
  filterIdiomsByCriteria
} from "../../assets/js/idiomMastery.js";
import {
  renderExpSourceSelectHtml,
  renderLevelOnlyFilterHtml,
  bindLevelOnlyFilter,
  renderIdiomDetailCardHtml
} from "../../assets/js/expSelectorUI.js";

const PAGE_SIZE = 16;

export default {
  id: "flashcard",

  init: async function (container) {
    const db = getFirebaseDb();
    const store = window.UserStore;
    const trial = isTrialMode();
    const uid = store?.getState?.()?.userId || "50TEST";

    let fullBank = [];
    let masteryByLibrary = {};
    let masteryConfig = null;
    let activeLibraryId = SYSTEM_LIBRARY_ID;
    let activeExpSource = store?.getDefaultExpSource?.() || "exp1";
    let activeSentenceTier = store?.getDefaultSentenceTier?.() || "low";
    let currentPage = 1;

    container.innerHTML = `
      <div class="space-y-4 animate-fade-in">
        <!-- 頂部控制列 -->
        <div class="academy-card p-4 flex flex-wrap items-center justify-between gap-3">
          <button type="button" id="fc-back-btn" class="px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs sm:text-sm font-bold text-inkText cursor-pointer">
            <i class="fa-solid fa-arrow-left mr-1"></i> 返回測驗大廳
          </button>
          <div class="font-serif font-black text-base sm:text-lg text-indigoInk">成語翻轉學習卡</div>
          <div class="flex items-center gap-2">
            ${renderExpSourceSelectHtml("fc-exp-select", activeExpSource)}
          </div>
        </div>

        <!-- 精簡篩選列（切換題庫 ＋ 難度分級 ＋ 搜尋，無主題標籤與結構） -->
        <div class="academy-card p-4 sm:p-5 space-y-3.5">
          <!-- 題庫切換列 -->
          <div class="p-3 rounded-xl bg-indigo-50/60 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
            <div class="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              <label for="fc-library-select" class="font-black text-indigoInk shrink-0">
                <i class="fa-solid fa-layer-group mr-1"></i>學習題庫：
              </label>
              <select id="fc-library-select" class="flex-1 min-w-[200px] max-w-md bg-white border border-indigo-300 rounded-lg px-3 py-2 text-xs sm:text-sm font-bold text-indigoInk cursor-pointer"></select>
            </div>
            <div class="flex items-center justify-between sm:justify-end gap-3 shrink-0">
              <span id="fc-result-count" class="text-xs font-bold text-indigoInk bg-white border border-indigo-200 px-3 py-1.5 rounded-lg">載入中...</span>
              <a href="#profile" class="text-xs font-bold text-indigoInk hover:underline shrink-0">
                <i class="fa-solid fa-sliders mr-0.5"></i>題庫設定
              </a>
            </div>
          </div>

          <div class="flex flex-col md:flex-row md:items-end justify-between gap-3">
            <div id="fc-filters-slot" class="flex-1">${renderLevelOnlyFilterHtml("fc", "ALL")}</div>
            <div class="relative w-full md:w-72">
              <i class="fa-solid fa-magnifying-glass absolute left-3.5 top-3 text-mutedText text-xs"></i>
              <input id="fc-search-input" type="text" placeholder="搜尋成語、注音或釋義關鍵字..." class="w-full pl-9 pr-4 py-2 rounded-xl bg-paper border border-stone-300 text-xs sm:text-sm focus:outline-none focus:border-indigoInk" />
            </div>
          </div>
        </div>

        <!-- 精巧四欄翻轉學習卡網格 -->
        <div id="fc-grid" class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5"></div>
        <div id="fc-pagination" class="flex items-center justify-center gap-3 pt-2"></div>
      </div>
    `;

    container.querySelector("#fc-back-btn").onclick = () => { window.location.hash = "lobby"; };

    const [bank, mState] = await Promise.all([
      loadSharedIdiomBank(db, { trialOnly: trial }),
      loadIdiomMasteryState(uid, db)
    ]);
    fullBank = bank;
    masteryByLibrary = mState.masteryByLibrary;
    masteryConfig = sanitizeCustomLibraries(fullBank, mState.config, masteryByLibrary);
    activeLibraryId = masteryConfig.selectedQuizLibraryId || SYSTEM_LIBRARY_ID;
    await saveMasteryConfig(uid, db, masteryConfig);

    const expSel = container.querySelector("#fc-exp-select");
    const libSelEl = container.querySelector("#fc-library-select");

    const renderLibrarySelect = () => {
      const options = listQuizLibraryOptions(masteryConfig, fullBank.length);
      libSelEl.innerHTML = options.map((opt) => {
        const prefix = opt.isSystem ? "🌐 " : "📦 ";
        const modeTag = opt.isSystem ? "" : (opt.autoRefill ? "・自動填滿" : "・僅手動");
        return `<option value="${escapeHtml(opt.id)}" ${opt.id === activeLibraryId ? "selected" : ""}>${prefix}${escapeHtml(opt.name)}（${opt.count} 則${modeTag}・門檻 ${opt.threshold} 次）</option>`;
      }).join("");
      activeLibraryId = libSelEl.value || SYSTEM_LIBRARY_ID;
    };

    const setExpSource = (next) => {
      activeExpSource = next;
      expSel.value = next;
      renderGrid();
    };

    expSel.onchange = () => setExpSource(expSel.value);

    // 放大完整詳解彈窗（點卡片上的「詳解」鈕開啟）
    const openDetailModal = async (rawItem) => {
      if (!rawItem) return;
      const [item] = await fetchIdiomDetailsOnDemand(db, [rawItem]);
      const libMeta = getLibraryMeta(masteryConfig, activeLibraryId);

      const existing = document.getElementById("fc-idiom-detail-modal");
      if (existing) existing.remove();

      let modalExpKey = activeExpSource;
      let modalSenTier = activeSentenceTier;

      const overlay = document.createElement("div");
      overlay.id = "fc-idiom-detail-modal";
      overlay.className = "fixed inset-0 z-[80] bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5";

      const renderModalContent = () => {
        const libMap = getLibraryMasteryMap(masteryByLibrary, libMeta.id);
        const nowMastered = isInMasteredBank(libMap[item._idKey]);

        overlay.innerHTML = `
          <div class="bg-paper rounded-3xl max-w-2xl w-full max-h-[88vh] flex flex-col shadow-2xl border-2 border-amber-400/70 overflow-hidden animate-fade-in" onclick="event.stopPropagation()">
            <div class="flex items-center justify-between px-5 py-3.5 bg-indigoInk text-white shrink-0">
              <div class="flex items-center gap-2 min-w-0">
                <i class="fa-solid fa-book-open text-amber-300"></i>
                <span class="font-serif font-black text-base sm:text-lg truncate">成語完整詳解・${escapeHtml(item.Cidioms)}</span>
              </div>
              <button type="button" id="fc-modal-close" class="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white cursor-pointer shrink-0">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>
            <div class="p-4 sm:p-5 overflow-y-auto flex-1">
              ${renderIdiomDetailCardHtml(item, modalExpKey, "fcmodal", modalSenTier)}
            </div>
            <div class="px-5 py-3 bg-white border-t border-stone-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <button type="button" id="fc-modal-master-toggle" class="px-4 py-2 rounded-xl border text-xs sm:text-sm font-black cursor-pointer ${
                nowMastered
                  ? "bg-stone-100 hover:bg-stone-200 border-stone-300 text-inkText"
                  : "bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-800"
              }">
                ${nowMastered ? `移出「${escapeHtml(libMeta.name)}」熟練名單` : `納入「${escapeHtml(libMeta.name)}」熟練名單`}
              </button>
              <button type="button" id="fc-modal-ok" class="px-6 py-2 rounded-xl bg-indigoInk hover:bg-indigoLight text-white text-xs sm:text-sm font-black cursor-pointer">關閉視窗</button>
            </div>
          </div>
        `;

        overlay.querySelector("#fc-modal-close").onclick = () => overlay.remove();
        overlay.querySelector("#fc-modal-ok").onclick = () => overlay.remove();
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
            expSel.value = modalExpKey;
            renderModalContent();
            renderGrid();
          };
        });
        overlay.querySelectorAll("[data-sen-tier]").forEach((b) => {
          b.onclick = () => {
            modalSenTier = b.getAttribute("data-sen-tier");
            activeSentenceTier = modalSenTier;
            renderModalContent();
          };
        });
        overlay.querySelector("#fc-modal-master-toggle").onclick = async () => {
          if (!nowMastered) {
            const ok = await confirmCommitMasteredModal([item.Cidioms], libMeta.name);
            if (!ok) return;
          }
          await setIdiomExcluded(uid, db, masteryByLibrary, item._idKey, !nowMastered, libMeta.id);
          if (!libMeta.isSystem && libMeta.autoRefill) {
            masteryConfig = sanitizeCustomLibraries(fullBank, masteryConfig, masteryByLibrary);
            await saveMasteryConfig(uid, db, masteryConfig);
            renderLibrarySelect();
          }
          window.showToast?.(
            !nowMastered
              ? `已將「${item.Cidioms}」納入「${libMeta.name}」熟練名單！`
              : `已將「${item.Cidioms}」移回「${libMeta.name}」練習池！`,
            "info"
          );
          renderModalContent();
          renderGrid();
        };
      };

      overlay.onclick = () => overlay.remove();
      renderModalContent();
      document.body.appendChild(overlay);
    };

    const getSourceList = () => {
      const libMeta = getLibraryMeta(masteryConfig, activeLibraryId);
      if (libMeta.isSystem) return fullBank;
      const byId = new Map(fullBank.map((it) => [it._idKey, it]));
      return (libMeta.ids || []).map((id) => byId.get(id)).filter(Boolean);
    };

    const getFiltered = () => filterIdiomsByCriteria(getSourceList(), {
      level: container.querySelector("#fc-filter-level")?.value || "ALL",
      keyword: container.querySelector("#fc-search-input")?.value || ""
    });

    const renderGrid = async () => {
      const libMeta = getLibraryMeta(masteryConfig, activeLibraryId);
      const libMap = getLibraryMasteryMap(masteryByLibrary, libMeta.id);
      const libThreshold = libMeta.threshold;

      const filtered = getFiltered();
      const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
      if (currentPage > totalPages) currentPage = totalPages;

      container.querySelector("#fc-result-count").textContent = `${filtered.length} 則（${currentPage}/${totalPages} 頁）`;

      const rawSlice = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
      const grid = container.querySelector("#fc-grid");

      if (rawSlice.length === 0) {
        grid.innerHTML = `<div class="col-span-full academy-card p-10 text-center text-sm text-mutedText">
          ${!libMeta.isSystem && (libMeta.ids || []).length === 0
            ? `自訂題庫「${escapeHtml(libMeta.name)}」目前還沒有收錄成語，請前往「個人資料 → 題庫設定」搜尋加入成語！`
            : "找不到符合條件的成語，請調整搜尋關鍵字或難度分級。"}
        </div>`;
        container.querySelector("#fc-pagination").innerHTML = "";
        return;
      }

      const needsDetails = activeExpSource === "exp3" || activeExpSource === "exp4";
      const slice = needsDetails
        ? await fetchIdiomDetailsOnDemand(db, rawSlice)
        : await fetchIdiomBasicsOnDemand(db, rawSlice);

      grid.innerHTML = slice.map((item, idx) => {
        const lv = getLevelMeta(item.Level);
        const st = Number(libMap[item._idKey] || 0);
        const inMastered = isInMasteredBank(st);
        const ready = !inMastered && isReadyForMasteredBank(st, libThreshold);
        const resolved = resolveIdiomExplanation(item, activeExpSource);
        const expLen = [...String(resolved.text || "")].length;
        const expSizeCls = expLen <= 42
          ? "text-[15px] sm:text-base leading-relaxed"
          : expLen <= 80
            ? "text-sm sm:text-[15px] leading-relaxed"
            : "text-xs sm:text-sm leading-snug";
        const statusTag = inMastered
          ? `<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-black">✓ 熟練</span>`
          : ready
            ? `<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-black">${getCorrectCount(st)}/${libThreshold}</span>`
            : `<span class="px-2 py-0.5 rounded bg-stone-100 text-mutedText text-[11px] font-bold">${getCorrectCount(st)}/${libThreshold}</span>`;

        return `
          <div class="perspective-1000 h-64 cursor-pointer fc-card-wrap">
            <div class="transform-style-3d relative w-full h-full">
              <!-- 正面：只呈現成語與發音／詳解鈕 -->
              <div class="backface-hidden absolute inset-0 rounded-2xl bg-white border-2 border-stone-200 hover:border-indigoInk p-3.5 shadow-sm flex flex-col justify-between">
                <div class="flex items-center justify-between gap-1.5">
                  <span class="px-2 py-0.5 rounded text-[11px] font-black border ${lv.badgeClass}">${lv.label}</span>
                  ${statusTag}
                </div>

                <div class="text-center my-auto px-1">
                  <h3 class="font-serif text-2xl sm:text-3xl font-black text-inkText tracking-wider leading-tight">${escapeHtml(item.Cidioms)}</h3>
                </div>

                <div class="flex items-center justify-between gap-1.5 pt-2 border-t border-stone-100">
                  <div class="flex items-center gap-1">
                    <button type="button" data-speak="${escapeHtml(item.Cidioms)}" data-zhuyin="${escapeHtml(item.注音 || "")}" data-idiom="${escapeHtml(item.Cidioms)}" class="fc-speak speak-btn px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigoInk text-xs font-bold cursor-pointer">
                      <i class="fa-solid fa-volume-high mr-1"></i>發音
                    </button>
                    <button type="button" data-speech-rate-toggle class="px-1.5 py-1.5 rounded-lg bg-white hover:bg-stone-50 border border-stone-200 text-indigoInk text-[11px] font-black font-mono cursor-pointer" title="${getSpeechRate() < 1.0 ? "目前為慢速 0.8×，點擊切回標準 1.0×" : "目前為標準 1.0×，點擊切換慢速 0.8×"}">${formatSpeechRateLabel()}</button>
                    <button type="button" data-report-pronunciation data-idiom="${escapeHtml(item.Cidioms)}" data-id-key="${escapeHtml(item._idKey || item.ID || "")}" data-zhuyin="${escapeHtml(item.注音 || "")}" class="px-1.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-bold cursor-pointer" title="回報發音有誤" aria-label="回報發音有誤">
                      <i class="fa-regular fa-flag"></i>
                    </button>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <button type="button" data-detail-idx="${idx}" class="fc-detail-btn px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-xs font-black cursor-pointer">
                      <i class="fa-solid fa-magnifying-glass-plus mr-1"></i>詳解
                    </button>
                    <span class="text-[11px] font-bold text-mutedText" title="點擊翻面看解釋"><i class="fa-solid fa-rotate"></i></span>
                  </div>
                </div>
              </div>

              <!-- 背面：完整可捲動釋義（短文垂直置中、長文自首行開始不切頭＋依字數縮字）＋ 發音／詳解鈕 -->
              <div class="backface-hidden rotate-y-180 absolute inset-0 rounded-2xl bg-indigoInk text-white p-3.5 shadow-md flex flex-col justify-between">
                <div class="flex items-center justify-between border-b border-white/15 pb-1.5 gap-1.5 shrink-0">
                  <span class="font-serif font-black text-base text-amber-300 truncate">${escapeHtml(item.Cidioms)}</span>
                  <span class="text-[11px] font-bold bg-white/15 px-2 py-0.5 rounded shrink-0">${escapeHtml(resolved.meta.shortLabel)}</span>
                </div>

                <div class="relative flex-1 min-h-0 flex flex-col">
                  <div class="fc-back-scroll flex-1 min-h-0 overflow-y-auto pr-1.5 py-2 flex flex-col">
                    <p class="my-auto ${expSizeCls} font-bold text-white whitespace-pre-line break-words">${escapeHtml(resolved.text)}</p>
                  </div>
                  <div class="fc-scroll-hint hidden pointer-events-none absolute inset-x-0 bottom-0 pt-5 pb-0.5 bg-gradient-to-t from-indigoInk via-indigoInk/90 to-transparent text-center">
                    <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/15 text-amber-200 text-[10px] font-black">
                      <i class="fa-solid fa-angles-down text-[9px]"></i>下滑看完整
                    </span>
                  </div>
                </div>

                <div class="pt-2 border-t border-white/15 flex items-center justify-between gap-1.5 shrink-0">
                  <div class="flex items-center gap-1">
                    <button type="button" data-speak="${escapeHtml(item.Cidioms)}" data-zhuyin="${escapeHtml(item.注音 || "")}" data-idiom="${escapeHtml(item.Cidioms)}" class="fc-speak speak-btn px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer">
                      <i class="fa-solid fa-volume-high mr-1"></i>發音
                    </button>
                    <button type="button" data-speech-rate-toggle class="px-1.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white text-[11px] font-black font-mono cursor-pointer" title="${getSpeechRate() < 1.0 ? "目前為慢速 0.8×，點擊切回標準 1.0×" : "目前為標準 1.0×，點擊切換慢速 0.8×"}">${formatSpeechRateLabel()}</button>
                    <button type="button" data-report-pronunciation data-idiom="${escapeHtml(item.Cidioms)}" data-id-key="${escapeHtml(item._idKey || item.ID || "")}" data-zhuyin="${escapeHtml(item.注音 || "")}" class="px-1.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-amber-200 text-[11px] font-bold cursor-pointer" title="回報發音有誤" aria-label="回報發音有誤">
                      <i class="fa-regular fa-flag"></i>
                    </button>
                  </div>
                  <button type="button" data-detail-idx="${idx}" class="fc-detail-btn px-3.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-indigoInk text-xs sm:text-sm font-black shadow-sm cursor-pointer">
                    <i class="fa-solid fa-magnifying-glass-plus mr-1"></i>詳解
                  </button>
                </div>
              </div>
            </div>
          </div>
        `;
      }).join("");

      const syncCardScrollHints = () => {
        grid.querySelectorAll(".fc-card-wrap").forEach((wrap) => {
          const sc = wrap.querySelector(".fc-back-scroll");
          const hint = wrap.querySelector(".fc-scroll-hint");
          if (!sc || !hint) return;
          const canScroll = sc.scrollHeight > sc.clientHeight + 4;
          const nearBottom = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 6;
          hint.classList.toggle("hidden", !canScroll || nearBottom);
        });
      };

      grid.querySelectorAll(".fc-card-wrap").forEach((wrap) => {
        const sc = wrap.querySelector(".fc-back-scroll");
        let downX = 0;
        let downY = 0;
        let suppressClick = false;

        if (sc) {
          sc.addEventListener("pointerdown", (e) => {
            downX = e.clientX;
            downY = e.clientY;
            // 若點擊在右側捲軸區（且內容超出可捲動），不觸發翻卡
            const rect = sc.getBoundingClientRect();
            const isOverflow = sc.scrollHeight > sc.clientHeight + 4;
            suppressClick = isOverflow && (e.clientX >= rect.right - 14);
          });
          sc.addEventListener("pointermove", (e) => {
            if (Math.abs(e.clientX - downX) > 6 || Math.abs(e.clientY - downY) > 6) {
              suppressClick = true;
            }
          });
          sc.addEventListener("scroll", () => {
            const hint = wrap.querySelector(".fc-scroll-hint");
            if (hint) {
              const nearBottom = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 6;
              hint.classList.toggle("hidden", nearBottom);
            }
          }, { passive: true });
          sc.addEventListener("wheel", (e) => {
            if (sc.scrollHeight > sc.clientHeight + 4) {
              e.stopPropagation();
            }
          }, { passive: true });
        }

        wrap.onclick = () => {
          if (suppressClick) {
            suppressClick = false;
            return;
          }
          if (window.getSelection?.()?.toString?.().trim()) return;
          window.SoundFX?.playFlip();
          wrap.firstElementChild.classList.toggle("rotate-y-180");
          requestAnimationFrame(syncCardScrollHints);
        };
      });
      requestAnimationFrame(syncCardScrollHints);
      grid.querySelectorAll(".fc-speak").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          speakZhTW(btn.getAttribute("data-speak"), {
            zhuyin: btn.getAttribute("data-zhuyin"),
            idiom: btn.getAttribute("data-idiom")
          });
        };
      });
      grid.querySelectorAll(".fc-detail-btn").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const idx = Number(btn.getAttribute("data-detail-idx"));
          const target = slice[idx];
          if (target) openDetailModal(target);
        };
      });

      const pag = container.querySelector("#fc-pagination");
      pag.innerHTML = totalPages > 1 ? `
        <button type="button" id="fc-prev-pg" ${currentPage <= 1 ? "disabled" : ""} class="px-4 py-2 rounded-xl bg-white border border-stone-300 text-xs sm:text-sm font-bold text-inkText disabled:opacity-40 cursor-pointer">上一頁</button>
        <select id="fc-page-select" aria-label="選擇頁數" class="px-3 py-2 rounded-xl bg-white border border-stone-300 text-xs sm:text-sm font-black text-indigoInk cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigoInk/30">
          ${Array.from({ length: totalPages }, (_, i) => {
            const p = i + 1;
            return `<option value="${p}" ${p === currentPage ? "selected" : ""}>${p} / ${totalPages}</option>`;
          }).join("")}
        </select>
        <button type="button" id="fc-next-pg" ${currentPage >= totalPages ? "disabled" : ""} class="px-4 py-2 rounded-xl bg-white border border-stone-300 text-xs sm:text-sm font-bold text-inkText disabled:opacity-40 cursor-pointer">下一頁</button>
      ` : "";

      const prevBtn = pag.querySelector("#fc-prev-pg");
      const nextBtn = pag.querySelector("#fc-next-pg");
      const pageSel = pag.querySelector("#fc-page-select");
      if (prevBtn) prevBtn.onclick = () => { currentPage -= 1; renderGrid(); window.scrollTo({ top: 0, behavior: "smooth" }); };
      if (nextBtn) nextBtn.onclick = () => { currentPage += 1; renderGrid(); window.scrollTo({ top: 0, behavior: "smooth" }); };
      if (pageSel) pageSel.onchange = () => {
        const picked = Number(pageSel.value);
        if (Number.isInteger(picked) && picked >= 1 && picked <= totalPages) {
          currentPage = picked;
          renderGrid();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      };
    };

    bindLevelOnlyFilter(container, "fc", () => {
      currentPage = 1;
      renderGrid();
    });
    libSelEl.onchange = async () => {
      activeLibraryId = libSelEl.value || SYSTEM_LIBRARY_ID;
      masteryConfig.selectedQuizLibraryId = activeLibraryId;
      masteryConfig = await saveMasteryConfig(uid, db, masteryConfig);
      currentPage = 1;
      renderGrid();
    };
    container.querySelector("#fc-search-input").oninput = () => {
      currentPage = 1;
      renderGrid();
    };

    renderLibrarySelect();
    renderGrid();
  },

  destroy: function () {
    try { window.speechSynthesis?.cancel(); } catch {}
  }
};
