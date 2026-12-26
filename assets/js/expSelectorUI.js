// assets/js/expSelectorUI.js
// 共用「四種解釋來源即時切換（含機動切換簡單版）」、「三級分級例句切換」、「精簡難度篩選列」UI 工具

import {
  EXP_SOURCES,
  IDIOM_LEVELS,
  SENTENCE_TIERS,
  escapeHtml,
  formatSpeechRateLabel,
  getExpSourceMeta,
  getSentenceTierMeta,
  getSentencesByTier,
  getSpeechRate,
  parseIdiomTypos,
  resolveIdiomExplanation
} from "./firebaseConfig.js";

/**
 * 渲染 4 種解釋來源下拉選單
 */
export function renderExpSourceSelectHtml(selectId, activeKey, { className = "" } = {}) {
  const cls = className || "bg-paper border border-stone-300 rounded-xl px-3 py-1.5 text-xs font-bold text-inkText focus:outline-none focus:border-indigoInk cursor-pointer";
  return `
    <select id="${selectId}" class="${cls}">
      ${EXP_SOURCES.map((s) => `<option value="${s.key}" ${s.key === activeKey ? "selected" : ""}>${escapeHtml(s.label)}</option>`).join("")}
    </select>
  `;
}

/**
 * 渲染分級例句下拉選單
 */
export function renderSentenceTierSelectHtml(selectId, activeTier = "low", { includeAll = false, className = "" } = {}) {
  const list = includeAll
    ? [{ key: "all", label: "全部混合例句" }, ...SENTENCE_TIERS]
    : SENTENCE_TIERS;
  const cls = className || "bg-paper border border-stone-300 rounded-xl px-3 py-2 text-xs font-bold text-inkText focus:outline-none focus:border-indigoInk cursor-pointer";
  return `
    <select id="${selectId}" class="${cls}">
      ${list.map((t) => `<option value="${t.key}" ${t.key === activeTier ? "selected" : ""}>${escapeHtml(t.label)}</option>`).join("")}
    </select>
  `;
}

/**
 * 渲染「機動切換簡單版（初級解釋）」快速按鈕
 */
export function renderSimpleExpToggleHtml(btnId, activeExpKey, prevExpKey = "exp2") {
  const isSimple = activeExpKey === "exp1";
  const prevMeta = getExpSourceMeta(prevExpKey === "exp1" ? "exp2" : prevExpKey);
  return `
    <button
      type="button"
      id="${btnId}"
      data-simple-toggle="1"
      class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-black transition cursor-pointer ${
        isSimple
          ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
          : "bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300"
      }"
    >
      <i class="fa-solid ${isSimple ? "fa-check" : "fa-wand-magic-sparkles"}"></i>
      <span>${isSimple ? `目前淺白解釋（切回${escapeHtml(prevMeta.shortLabel)}）` : "💡 切換淺白解釋"}</span>
    </button>
  `;
}

/**
 * 渲染解釋來源說明條
 */
export function renderExpWarningHtml(sourceKey, isFallback = false, actualKey = sourceKey) {
  const meta = getExpSourceMeta(actualKey);
  const reqMeta = getExpSourceMeta(sourceKey);
  const boxClass = meta.group === "official"
    ? "bg-indigo-50/70 border-indigo-200 text-indigoInk"
    : meta.key === "exp1"
      ? "bg-emerald-50/70 border-emerald-200 text-emerald-900"
      : "bg-stone-50 border-stone-200 text-mutedText";

  const fallbackNote = isFallback
    ? `<span class="inline-block mr-1 px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-950 text-[10px] font-black">此則尚無「${escapeHtml(reqMeta.shortLabel)}」，自動顯示「${escapeHtml(meta.shortLabel)}」</span>`
    : "";

  return `
    <div class="px-3.5 py-2.5 rounded-xl border ui-desc ${boxClass}">
      ${fallbackNote}${escapeHtml(meta.warning)}
    </div>
  `;
}

/**
 * 渲染完整成語多來源詳解卡（4 種解釋即時切換＋3 級分級例句切換＋注音精準朗讀＋錯別字提醒＋近反義）
 */
export function renderIdiomDetailCardHtml(item, activeExpKey, prefixId = "detail", activeSentenceTier = "low") {
  const resolved = resolveIdiomExplanation(item, activeExpKey);
  const senRes = getSentencesByTier(item, activeSentenceTier);
  const senTierMeta = getSentenceTierMeta(senRes.usedTier);
  const typoList = parseIdiomTypos(item.typos, item.Cidioms);

  return `
    <div class="space-y-3 text-xs sm:text-sm bg-white p-4 rounded-2xl border border-stone-200">
      <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-100">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-serif font-black text-lg text-indigoInk">${escapeHtml(item.Cidioms)}</span>
          <span class="text-xs font-bold text-mutedText">${escapeHtml(item.注音 || "")}</span>
          ${item.結構 && item.結構 !== "一般" ? `<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-black">${escapeHtml(item.結構)}</span>` : ""}
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-speak="${escapeHtml(item.Cidioms)}"
            data-zhuyin="${escapeHtml(item.注音 || "")}"
            data-idiom="${escapeHtml(item.Cidioms)}"
            class="speak-btn px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigoInk text-xs font-bold cursor-pointer"
          >
            <i class="fa-solid fa-volume-high mr-1"></i>朗讀成語
          </button>
          <button
            type="button"
            data-speech-rate-toggle
            class="px-2 py-1 rounded-lg bg-white hover:bg-stone-50 border border-stone-300 text-indigoInk text-[11px] font-black font-mono cursor-pointer"
            title="${getSpeechRate() < 1.0 ? "目前為慢速 0.8×，點擊切回標準 1.0×" : "目前為標準 1.0×，點擊切換慢速 0.8×"}"
          >${formatSpeechRateLabel()}</button>
          <button
            type="button"
            data-report-pronunciation
            data-idiom="${escapeHtml(item.Cidioms)}"
            data-id-key="${escapeHtml(item._idKey || item.ID || "")}"
            data-zhuyin="${escapeHtml(item.注音 || "")}"
            class="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-bold cursor-pointer"
            title="發現這個成語讀音不正確？點此一鍵回報"
          >
            <i class="fa-regular fa-flag mr-0.5"></i>回報發音
          </button>
        </div>
      </div>

      <!-- 當場快速切換 4 種解釋來源按鈕列 -->
      <div class="space-y-1.5">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-[11px] font-bold text-mutedText mr-1">解釋版本：</span>
          ${EXP_SOURCES.map((s) => {
            const hasContent = Boolean(String(item[s.key] || item[s.field] || "").trim());
            const isAct = s.key === resolved.requestedKey;
            return `
              <button
                type="button"
                data-exp-switch="${s.key}"
                data-prefix="${prefixId}"
                class="px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                  isAct
                    ? "bg-indigoInk text-white border-indigoInk shadow-sm"
                    : hasContent
                      ? "bg-paper hover:bg-paperDark text-inkText border-stone-200"
                      : "bg-stone-50 text-stone-400 border-stone-200/70"
                }"
              >${escapeHtml(s.shortLabel)}</button>
            `;
          }).join("")}
        </div>
        ${resolved.isFallback ? `
          <div class="px-2.5 py-1.5 rounded-lg bg-amber-100/80 border border-amber-300 text-amber-950 text-[11px] font-bold">
            此則尚無「${escapeHtml(getExpSourceMeta(activeExpKey).shortLabel)}」，自動顯示「${escapeHtml(getExpSourceMeta(resolved.usedKey).shortLabel)}」
          </div>
        ` : ""}
        <p class="text-sm text-inkText leading-relaxed font-medium bg-paper p-3 rounded-xl border border-stone-200/80 whitespace-pre-line">${escapeHtml(resolved.text)}</p>
      </div>

      <!-- 分級例句區（低年級／中高年級／教育部） -->
      <div class="space-y-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-xs font-black text-emerald-700"><i class="fa-solid fa-quote-left mr-1"></i>分級例句：</span>
          ${SENTENCE_TIERS.map((t) => {
            const count = (item[t.field] || []).length;
            const isAct = t.key === senRes.usedTier;
            return `
              <button
                type="button"
                data-sen-tier="${t.key}"
                data-prefix="${prefixId}"
                class="px-2 py-0.5 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                  isAct
                    ? "bg-emerald-700 text-white border-emerald-700"
                    : count > 0
                      ? "bg-emerald-50/70 text-emerald-800 border-emerald-200 hover:bg-emerald-100"
                      : "bg-stone-50 text-stone-400 border-stone-200"
                }"
              >${escapeHtml(t.shortLabel)}${count > 0 ? ` (${count})` : ""}</button>
            `;
          }).join("")}
        </div>

        ${senRes.list.length > 0 ? `
          <div class="space-y-1.5">
            ${senRes.list.map((s, idx) => `
              <div class="text-xs sm:text-sm text-inkText bg-emerald-50/50 p-2.5 rounded-xl border border-emerald-200/60">
                <span><strong class="text-emerald-700 mr-1">${idx + 1}.</strong>${escapeHtml(s)}</span>
              </div>
            `).join("")}
          </div>
        ` : `<p class="text-xs text-mutedText bg-stone-50 p-2.5 rounded-xl border border-stone-200">（目前尚無${escapeHtml(senTierMeta.label)}）</p>`}
      </div>

      ${typoList.length > 0 ? `
        <div class="p-2.5 rounded-xl bg-rose-50/70 border border-rose-200 text-xs flex flex-wrap items-center gap-2">
          <span class="font-black text-cinnabar"><i class="fa-solid fa-spell-check mr-1"></i>易錯字提醒：</span>
          ${typoList.map((tp) => `
            <span class="px-2 py-0.5 rounded-md bg-white border border-rose-200 font-bold text-inkText">
              第 ${tp.pos} 字「<strong class="text-emerald-700">${escapeHtml(tp.rightChar)}</strong>」常誤寫為「<span class="text-cinnabar line-through">${escapeHtml(tp.wrongChars.join("、"))}</span>」
            </span>
          `).join("")}
        </div>
      ` : ""}

      <div class="flex flex-wrap gap-2 pt-1 text-xs">
        <span class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
          近義：${escapeHtml(item.近義成語 || "—")}
        </span>
        <span class="px-2.5 py-1 rounded-lg bg-rose-50 text-cinnabar border border-rose-200 font-bold">
          反義：${escapeHtml(item.反義成語 || "—")}
        </span>
        ${item.tag1 ? `<span class="px-2.5 py-1 rounded-lg bg-stone-100 text-mutedText font-bold">${escapeHtml(item.tag1)}</span>` : ""}
      </div>
    </div>
  `;
}

/**
 * 渲染精簡「難度四級」單一篩選列（供簡化後的測驗設定畫面使用：無主題、無結構）
 */
export function renderLevelOnlyFilterHtml(prefix, level = "ALL") {
  const opts = [
    { key: "ALL", label: "全部分級" },
    ...IDIOM_LEVELS.map((lv) => ({ key: lv.key, label: `${lv.label}(${lv.key})` }))
  ];
  return `
    <div class="min-w-0">
      <label class="block text-xs font-black text-indigoInk mb-1.5">難度分級</label>
      <div class="flex flex-nowrap overflow-x-auto gap-1.5 sm:gap-2 pb-0.5" id="${prefix}-level-pills">
        ${opts.map((opt) => {
          const isAct = opt.key === level;
          return `
            <button
              type="button"
              data-level-pill="${opt.key}"
              class="px-2.5 sm:px-3 py-2 rounded-xl border-2 text-xs font-black whitespace-nowrap shrink-0 transition cursor-pointer ${
                isAct
                  ? "bg-indigoInk text-white border-indigoInk shadow-sm"
                  : "bg-paper hover:bg-paperDark text-inkText border-stone-200"
              }"
            >${escapeHtml(opt.label)}</button>
          `;
        }).join("")}
      </div>
      <input type="hidden" id="${prefix}-filter-level" value="${escapeHtml(level)}" />
    </div>
  `;
}

/**
 * 綁定精簡難度分級按鈕組事件
 */
export function bindLevelOnlyFilter(container, prefix, onChange) {
  const hidden = container.querySelector(`#${prefix}-filter-level`);
  const wrap = container.querySelector(`#${prefix}-level-pills`);
  if (!hidden || !wrap) return;
  wrap.querySelectorAll("[data-level-pill]").forEach((btn) => {
    btn.onclick = () => {
      const val = btn.getAttribute("data-level-pill");
      hidden.value = val;
      wrap.querySelectorAll("[data-level-pill]").forEach((b) => {
        const isAct = b.getAttribute("data-level-pill") === val;
        b.className = `px-2.5 sm:px-3 py-2 rounded-xl border-2 text-xs font-black whitespace-nowrap shrink-0 transition cursor-pointer ${
          isAct
            ? "bg-indigoInk text-white border-indigoInk shadow-sm"
            : "bg-paper hover:bg-paperDark text-inkText border-stone-200"
        }`;
      });
      if (typeof onChange === "function") onChange(val);
    };
  });
}

/**
 * 渲染「四級主分類＋Tag」篩選列（供圖鑑瀏覽使用）
 */
export function renderLevelAndTagFilterHtml(prefix, facets = {}, state = {}) {
  const { level = "ALL", tag1 = "ALL", structure = "ALL" } = state;
  return `
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
      <div>
        <label class="block text-[11px] font-bold text-mutedText mb-1">主分類（難度四級）</label>
        <select id="${prefix}-filter-level" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2 text-xs font-bold text-inkText focus:outline-none focus:border-indigoInk">
          <option value="ALL" ${level === "ALL" ? "selected" : ""}>全部分級（初～高級）</option>
          ${IDIOM_LEVELS.map((lv) => `<option value="${lv.key}" ${level === lv.key ? "selected" : ""}>${lv.label}（${lv.key}）</option>`).join("")}
        </select>
      </div>
      <div>
        <label class="block text-[11px] font-bold text-mutedText mb-1">主題標籤</label>
        <select id="${prefix}-filter-tag1" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2 text-xs font-bold text-inkText focus:outline-none focus:border-indigoInk">
          <option value="ALL" ${tag1 === "ALL" ? "selected" : ""}>全部主題</option>
          ${(facets.tag1List || []).map((t) => `<option value="${escapeHtml(t)}" ${tag1 === t ? "selected" : ""}>${escapeHtml(t)}</option>`).join("")}
        </select>
      </div>
      <div>
        <label class="block text-[11px] font-bold text-mutedText mb-1">成語結構標籤</label>
        <select id="${prefix}-filter-structure" class="w-full bg-paper border border-stone-300 rounded-xl px-3 py-2 text-xs font-bold text-inkText focus:outline-none focus:border-indigoInk">
          <option value="ALL" ${structure === "ALL" ? "selected" : ""}>全部結構</option>
          ${(facets.structureList || []).map((st) => `<option value="${escapeHtml(st)}" ${structure === st ? "selected" : ""}>${escapeHtml(st)}</option>`).join("")}
        </select>
      </div>
    </div>
  `;
}
