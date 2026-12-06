// modules/category/script.js
// 模式 5：類型成語複習（支援 tag1~tag4 分類瀏覽＋4 種解釋含機動簡單版＋分級例句＋依注音發音＋分類隨堂快測）

import {
  getFirebaseDb,
  getLevelMeta,
  getSentencesByTier,
  getSentenceTierMeta,
  resolveIdiomExplanation,
  speakZhTW,
  escapeHtml
} from "../../assets/js/firebaseConfig.js";
import { isTrialMode } from "../../assets/js/accessGate.js";
import {
  loadSharedIdiomBank,
  fetchIdiomBasicsOnDemand,
  fetchIdiomDetailsOnDemand
} from "../../assets/js/idiomMastery.js";
import {
  renderExpSourceSelectHtml,
  renderSentenceTierSelectHtml
} from "../../assets/js/expSelectorUI.js";
import { showQuizResultModal } from "../../assets/js/quizResultModal.js";

const TAXONOMY_FIELDS = [
  { key: "tag1", label: "自訂主類" },
  { key: "tag2", label: "自訂細類" },
  { key: "tag3", label: "教育部主類" },
  { key: "tag4", label: "教育部細類" }
];

export default {
  id: "category",

  init: async function (container) {
    const db = getFirebaseDb();
    const store = window.UserStore;
    const trial = isTrialMode();

    let fullBank = [];
    let currentTaxField = "tag1";
    let selectedCategory = null;
    let activeExpSource = store?.getDefaultExpSource?.() || "exp1";
    let activeSentenceTier = store?.getDefaultSentenceTier?.() || "low";

    container.innerHTML = `
      <div class="space-y-4 animate-fade-in">
        <div class="academy-card p-4 flex flex-wrap items-center justify-between gap-3">
          <button type="button" id="cat-back-btn" class="px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs font-bold text-inkText cursor-pointer">
            <i class="fa-solid fa-arrow-left mr-1"></i> 返回測驗大廳
          </button>
          <div class="font-serif font-black text-base text-indigoInk">類型成語分門複習</div>
          <div class="flex flex-wrap items-center gap-2">
            ${store?.renderDailyCapPillHtml?.("category") || ""}
            ${renderExpSourceSelectHtml("cat-exp-select", activeExpSource)}
            ${renderSentenceTierSelectHtml("cat-sen-tier-select", activeSentenceTier)}
          </div>
        </div>

        <div class="academy-card p-4 space-y-3">
          <div class="flex flex-wrap items-center gap-2">
            ${TAXONOMY_FIELDS.map((f) => `
              <button type="button" data-tax="${f.key}" class="cat-tax-btn px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                f.key === currentTaxField ? "bg-teal-700 text-white shadow-sm" : "bg-paper text-mutedText hover:bg-stone-100 border border-stone-200"
              }">${f.label}</button>
            `).join("")}
          </div>
          <div id="cat-chips-grid" class="flex flex-wrap gap-2 pt-1"></div>
        </div>

        <div id="cat-content-panel" class="academy-card p-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-stone-100">
            <div>
              <h3 id="cat-active-title" class="font-serif ui-section-title font-black text-indigoInk">載入分類中...</h3>
              <p id="cat-active-sub" class="ui-desc text-mutedText mt-0.5"></p>
            </div>
            <button type="button" id="cat-mini-quiz-btn" class="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-600 text-white ui-control font-black shadow cursor-pointer">
              <i class="fa-solid fa-bolt mr-1"></i> 本主題隨堂快測
            </button>
          </div>
          <div id="cat-idioms-list" class="grid grid-cols-1 md:grid-cols-2 gap-3.5"></div>
        </div>

        <div id="cat-quiz-panel" class="hidden academy-card p-5 sm:p-7 space-y-4"></div>
      </div>
    `;

    container.querySelector("#cat-back-btn").onclick = () => { window.location.hash = "lobby"; };
    const expSelect = container.querySelector("#cat-exp-select");
    const senSelect = container.querySelector("#cat-sen-tier-select");

    const setExpSource = (next) => {
      activeExpSource = next;
      expSelect.value = next;
      renderSelectedCategoryList();
    };

    expSelect.onchange = () => setExpSource(expSelect.value);
    senSelect.onchange = () => {
      activeSentenceTier = senSelect.value;
      renderSelectedCategoryList();
    };

    fullBank = await loadSharedIdiomBank(db, { trialOnly: trial });

    const getGroups = () => {
      const map = new Map();
      fullBank.forEach((it) => {
        const val = String(it[currentTaxField] || "").trim() || "未分類";
        if (!map.has(val)) map.set(val, []);
        map.get(val).push(it);
      });
      return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], "zh-Hant"));
    };

    const renderChips = () => {
      const groups = getGroups();
      if (!selectedCategory || !groups.some(([k]) => k === selectedCategory)) {
        selectedCategory = groups[0]?.[0] || null;
      }
      const chipsEl = container.querySelector("#cat-chips-grid");
      chipsEl.innerHTML = groups.map(([name, list]) => {
        const isAct = name === selectedCategory;
        return `
          <button type="button" data-cat-name="${escapeHtml(name)}" class="cat-chip px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
            isAct
              ? "bg-indigoInk text-white border-indigoInk shadow-sm"
              : "bg-paper hover:bg-paperDark text-inkText border-stone-200"
          }">
            ${escapeHtml(name)} <span class="opacity-75 font-mono">(${list.length})</span>
          </button>
        `;
      }).join("");

      chipsEl.querySelectorAll(".cat-chip").forEach((btn) => {
        btn.onclick = () => {
          selectedCategory = btn.getAttribute("data-cat-name");
          container.querySelector("#cat-quiz-panel").classList.add("hidden");
          container.querySelector("#cat-content-panel").classList.remove("hidden");
          renderChips();
          renderSelectedCategoryList();
        };
      });
    };

    const renderSelectedCategoryList = async () => {
      const groups = getGroups();
      const pair = groups.find(([k]) => k === selectedCategory);
      const rawItems = pair ? pair[1] : [];
      const items = await fetchIdiomDetailsOnDemand(db, rawItems.slice(0, 30));

      container.querySelector("#cat-active-title").textContent = selectedCategory || "暫無分類";
      container.querySelector("#cat-active-sub").textContent = `共收錄 ${rawItems.length} 則成語（本頁顯示前 ${items.length} 則），點擊喇叭聆聽標準讀音`;

      const listEl = container.querySelector("#cat-idioms-list");
      listEl.innerHTML = items.map((it) => {
        const lv = getLevelMeta(it.Level);
        const exp = resolveIdiomExplanation(it, activeExpSource);
        const senRes = getSentencesByTier(it, activeSentenceTier);
        const sampleSen = senRes.list[0] || "";
        const senLabel = getSentenceTierMeta(senRes.usedTier).shortLabel;
        return `
          <div class="p-4 rounded-2xl bg-paper border border-stone-200 space-y-2">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="flex items-center gap-2">
                  <span class="font-serif text-xl font-black text-indigoInk">${escapeHtml(it.Cidioms)}</span>
                  <span class="px-2 py-0.5 rounded text-[10px] font-black border ${lv.badgeClass}">${lv.label}</span>
                  ${it.結構 && it.結構 !== "一般" ? `<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">${escapeHtml(it.結構)}</span>` : ""}
                </div>
              </div>
              <button type="button" data-speak="${escapeHtml(it.Cidioms)}" data-zhuyin="${escapeHtml(it.注音 || "")}" data-idiom="${escapeHtml(it.Cidioms)}" class="speak-btn w-8 h-8 rounded-lg bg-white border border-stone-200 hover:bg-indigo-50 text-indigoInk flex items-center justify-center shrink-0 cursor-pointer">
                <i class="fa-solid fa-volume-high text-xs"></i>
              </button>
            </div>
            <p class="text-xs sm:text-sm text-inkText leading-relaxed">${escapeHtml(exp.text)}</p>
            ${sampleSen ? `<p class="text-[11px] text-emerald-800 bg-emerald-50/60 px-2.5 py-1.5 rounded-lg border border-emerald-200/60"><strong>${escapeHtml(senLabel)}例句：</strong>${escapeHtml(sampleSen)}</p>` : ""}
          </div>
        `;
      }).join("");

      listEl.querySelectorAll("[data-speak]").forEach((b) => {
        b.onclick = () => speakZhTW(b.getAttribute("data-speak"), {
          zhuyin: b.getAttribute("data-zhuyin"),
          idiom: b.getAttribute("data-idiom")
        });
      });
    };

    container.querySelectorAll(".cat-tax-btn").forEach((btn) => {
      btn.onclick = () => {
        currentTaxField = btn.getAttribute("data-tax");
        container.querySelectorAll(".cat-tax-btn").forEach((b) => {
          const isAct = b.getAttribute("data-tax") === currentTaxField;
          b.className = `cat-tax-btn px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
            isAct ? "bg-teal-700 text-white shadow-sm" : "bg-paper text-mutedText hover:bg-stone-100 border border-stone-200"
          }`;
        });
        selectedCategory = null;
        renderChips();
        renderSelectedCategoryList();
      };
    });

    container.querySelector("#cat-mini-quiz-btn").onclick = async () => {
      const groups = getGroups();
      const pair = groups.find(([k]) => k === selectedCategory);
      const list = pair ? pair[1] : [];
      if (list.length < 2 || fullBank.length < 4) {
        window.showToast?.("本分類成語數量太少，請選擇其他分類或瀏覽學習！", "warn");
        return;
      }

      const quizItems = await fetchIdiomDetailsOnDemand(db, [...list].sort(() => Math.random() - 0.5).slice(0, 6));
      let idx = 0;
      let ok = 0;
      let answered = false;

      container.querySelector("#cat-content-panel").classList.add("hidden");
      const qPanel = container.querySelector("#cat-quiz-panel");
      qPanel.classList.remove("hidden");

      const renderMiniQ = async () => {
        const item = quizItems[idx];
        if (!item) {
          finishMiniQuiz();
          return;
        }
        answered = false;
        const rawDistractors = fullBank.filter((x) => x._idKey !== item._idKey).sort(() => Math.random() - 0.5).slice(0, 3);
        const distractors = await fetchIdiomBasicsOnDemand(db, rawDistractors);
        const opts = [item, ...distractors].sort(() => Math.random() - 0.5);
        const exp = resolveIdiomExplanation(item, activeExpSource);

        qPanel.innerHTML = `
          <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-100">
            <span class="px-3 py-1 rounded-full bg-teal-700 text-white text-xs font-black">主題快測｜${escapeHtml(selectedCategory)} (${idx + 1}/${quizItems.length})</span>
            <div class="flex items-center gap-2">
              ${activeExpSource !== "exp1" ? `<button type="button" id="cat-q-simple" class="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 text-[11px] font-black cursor-pointer">💡 切換淺白解釋</button>` : ""}
              <button type="button" id="cat-q-exit" class="text-xs font-bold text-mutedText hover:text-indigoInk cursor-pointer">結束快測</button>
            </div>
          </div>
          <div class="p-5 rounded-2xl bg-paper border border-stone-200 space-y-2">
            <div class="text-xs font-bold text-teal-700">請選出符合以下釋義（${escapeHtml(exp.meta.shortLabel)}）的成語：</div>
            <p class="text-base font-bold text-inkText leading-relaxed">${escapeHtml(exp.text)}</p>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            ${opts.map((o) => `
              <button type="button" data-id="${escapeHtml(o._idKey)}" class="cat-q-opt p-4 rounded-2xl border-2 border-stone-200 hover:border-teal-700 bg-white text-left cursor-pointer">
                <div class="font-serif font-black text-lg text-inkText">${escapeHtml(o.Cidioms)}</div>
              </button>
            `).join("")}
          </div>
          <div id="cat-q-next-slot" class="hidden flex justify-end pt-2">
            <button type="button" id="cat-q-next-btn" class="px-6 py-2.5 rounded-xl bg-teal-700 text-white font-black text-sm cursor-pointer">
              ${idx >= quizItems.length - 1 ? "完成結算" : "下一題 →"}
            </button>
          </div>
        `;

        const qSimple = qPanel.querySelector("#cat-q-simple");
        if (qSimple) {
          qSimple.onclick = () => {
            activeExpSource = "exp1";
            if (expSelect) expSelect.value = "exp1";
            renderMiniQ();
          };
        }

        qPanel.querySelector("#cat-q-exit").onclick = () => {
          qPanel.classList.add("hidden");
          container.querySelector("#cat-content-panel").classList.remove("hidden");
        };

        qPanel.querySelectorAll(".cat-q-opt").forEach((btn) => {
          btn.onclick = () => {
            if (answered) return;
            answered = true;
            const picked = btn.getAttribute("data-id");
            if (picked === item._idKey) {
              ok += 1;
              window.SoundFX?.playCorrect();
            } else {
              window.SoundFX?.playWrong();
            }
            qPanel.querySelectorAll(".cat-q-opt").forEach((b) => {
              b.disabled = true;
              const id = b.getAttribute("data-id");
              if (id === item._idKey) b.classList.add("border-emerald-600", "bg-emerald-50");
              else if (id === picked) b.classList.add("border-cinnabar", "bg-rose-50");
            });
            qPanel.querySelector("#cat-q-next-slot").classList.remove("hidden");
            qPanel.querySelector("#cat-q-next-btn").onclick = () => {
              idx += 1;
              renderMiniQ();
            };
          };
        });
      };

      const finishMiniQuiz = async () => {
        const reward = store ? await store.recordQuizSession("category", { correctCount: ok, totalCount: quizItems.length }) : null;
        showQuizResultModal({
          title: `分類快測｜${selectedCategory}`,
          correctCount: ok,
          totalCount: quizItems.length,
          reward,
          onRetry: () => {
            idx = 0; ok = 0; renderMiniQ();
          },
          onBackLobby: () => {
            qPanel.classList.add("hidden");
            container.querySelector("#cat-content-panel").classList.remove("hidden");
          }
        });
      };

      renderMiniQ();
    };

    renderChips();
    renderSelectedCategoryList();
  },

  destroy: function () {
    try { window.speechSynthesis?.cancel(); } catch {}
  }
};
