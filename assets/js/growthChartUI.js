// assets/js/growthChartUI.js
// 家長與親子友善「學習成長報告」UI 元件（純 SVG 繪本風成長曲線 ＋ 五大單元分佈 ＋ 認讀／填空錯題比對）

import { escapeHtml } from "./firebaseConfig.js";
import { GROWTH_RANGES, buildGrowthReportData } from "./learningLog.js";

/**
 * 產生繪本書院風雙軸 SVG 成長曲線（暖琥珀長條＝練習題數，翠綠折線＝平均正確率 %）
 */
function renderGrowthSvgHtml(buckets = []) {
  const W = 680;
  const H = 220;
  const padL = 36;
  const padR = 36;
  const padT = 22;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const n = Math.max(1, buckets.length);
  const maxQ = Math.max(10, ...buckets.map((b) => b.q));
  // 向上取整至漂亮刻度（10 / 20 / 50 的倍數）
  const niceStep = maxQ <= 20 ? 5 : maxQ <= 60 ? 10 : maxQ <= 150 ? 25 : 50;
  const yMaxQ = Math.ceil(maxQ / niceStep) * niceStep;

  const slotW = plotW / n;
  const barW = Math.max(5, Math.min(26, slotW * 0.52));

  // X 軸顯示間隔（避免擁擠）
  const labelEvery = n <= 7 ? 1 : n <= 12 ? 2 : n <= 20 ? 3 : 5;

  // 背景水平格線（0%, 50%, 100%）
  const gridLines = [0, 0.5, 1].map((ratio) => {
    const y = padT + plotH * (1 - ratio);
    const qTick = Math.round(yMaxQ * ratio);
    const accTick = Math.round(100 * ratio);
    return `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#E8DFCE" stroke-width="1" stroke-dasharray="${ratio === 0 ? "" : "4 4"}" />
      <text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="#8C8072" font-weight="700">${qTick}</text>
      <text x="${W - padR + 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="start" font-size="10" fill="#3F7E5C" font-weight="700">${accTick}%</text>
    `;
  }).join("");

  // 長條圖（做題數）
  const bars = buckets.map((b, idx) => {
    const cx = padL + slotW * idx + slotW / 2;
    const h = b.q > 0 ? Math.max(4, (b.q / yMaxQ) * plotH) : 0;
    const x = cx - barW / 2;
    const y = padT + plotH - h;
    return `
      <rect
        x="${x.toFixed(1)}"
        y="${y.toFixed(1)}"
        width="${barW.toFixed(1)}"
        height="${h.toFixed(1)}"
        rx="4"
        fill="${b.q > 0 ? "#EBB962" : "transparent"}"
        opacity="0.85"
      />
    `;
  }).join("");

  // 折線路徑（僅連接有作答的點）
  const accPoints = buckets
    .map((b, idx) => {
      if (b.acc === null) return null;
      const cx = padL + slotW * idx + slotW / 2;
      const cy = padT + plotH * (1 - b.acc / 100);
      return { idx, cx, cy, acc: b.acc, q: b.q };
    })
    .filter(Boolean);

  const linePath = accPoints.length >= 2
    ? `<path d="${accPoints.map((p, i) => `${i === 0 ? "M" : "L"}${p.cx.toFixed(1)},${p.cy.toFixed(1)}`).join(" ")}" fill="none" stroke="#3F7E5C" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />`
    : "";

  const dots = accPoints.map((p) => `
    <circle cx="${p.cx.toFixed(1)}" cy="${p.cy.toFixed(1)}" r="4.2" fill="#FFFDF9" stroke="#3F7E5C" stroke-width="2.4" />
  `).join("");

  // X 軸日期標籤
  const xLabels = buckets.map((b, idx) => {
    if (idx !== 0 && idx !== n - 1 && idx % labelEvery !== 0) return "";
    const cx = padL + slotW * idx + slotW / 2;
    return `<text x="${cx.toFixed(1)}" y="${H - 10}" text-anchor="middle" font-size="10" fill="#6B6258" font-weight="700">${escapeHtml(b.label)}</text>`;
  }).join("");

  // 互動透明點擊／懸停熱區
  const hitZones = buckets.map((b, idx) => {
    const x = padL + slotW * idx;
    return `
      <rect
        data-growth-bucket="${idx}"
        x="${x.toFixed(1)}"
        y="${padT}"
        width="${slotW.toFixed(1)}"
        height="${plotH}"
        fill="transparent"
        class="cursor-pointer hover:fill-[#23374D]/[0.05]"
      />
    `;
  }).join("");

  return `
    <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto select-none" role="img" aria-label="學習成長曲線圖">
      ${gridLines}
      ${bars}
      ${linePath}
      ${dots}
      ${xLabels}
      ${hitZones}
      <text x="${padL}" y="12" font-size="10" fill="#9E6512" font-weight="800">題數（長條）</text>
      <text x="${W - padR}" y="12" text-anchor="end" font-size="10" fill="#2E6346" font-weight="800">正確率（折線）</text>
    </svg>
  `;
}

/**
 * 掛載並渲染「學習成長報告」內容至指定容器
 */
export function mountGrowthReport(container, {
  logMap = {},
  profile = {},
  wrongBook = {},
  onOpenWrongBook = null
} = {}) {
  if (!container) return;
  let activeDays = 7;
  let unitViewMode = "period"; // "period" | "alltime"

  const render = () => {
    const data = buildGrowthReportData(logMap, { days: activeDays, profile, wrongBook });
    const hasPeriodData = data.totalQ > 0;
    const effectiveUnitMode = hasPeriodData ? unitViewMode : "alltime";

    const maxUnitQ = Math.max(
      1,
      ...data.unitStats.map((u) => (effectiveUnitMode === "period" ? u.q : u.historicalQ))
    );

    const { recWrong, clozeWrong, totalWrong, wrongTip } = data.wrongSummary;
    const recPct = totalWrong > 0 ? Math.round((recWrong / totalWrong) * 100) : 0;
    const clozePct = totalWrong > 0 ? 100 - recPct : 0;

    container.innerHTML = `
      <div class="space-y-5">
        <!-- 頂部：四段區間切換（7 / 30 / 60 / 180 天） -->
        <div class="flex flex-wrap items-center justify-between gap-2.5">
          <div class="inline-flex flex-wrap gap-1.5 bg-[#FAF5EB] border border-[#E5D9C4] p-1 rounded-xl">
            ${GROWTH_RANGES.map((r) => `
              <button
                type="button"
                data-growth-range="${r.days}"
                class="px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                  r.days === activeDays
                    ? "bg-indigoInk text-white shadow-sm"
                    : "text-mutedText hover:text-indigoInk hover:bg-white/70"
                }"
              >
                ${r.label}
              </button>
            `).join("")}
          </div>
          <span class="ui-caption font-bold text-mutedText">
            刻度：${escapeHtml(GROWTH_RANGES.find((r) => r.days === activeDays)?.unitLabel || "每日")}彙整
          </span>
        </div>

        <!-- 正向溫和親子小語 ＋ 3 格核心摘要 -->
        <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-4 space-y-3.5">
          <div class="flex items-start gap-2.5">
            <span class="w-8 h-8 rounded-xl bg-emerald-100 text-jade flex items-center justify-center shrink-0 mt-0.5">
              <i class="fa-solid fa-seedling"></i>
            </span>
            <p class="ui-desc text-inkText font-medium leading-relaxed">${escapeHtml(data.gentleMessage)}</p>
          </div>

          <div class="grid grid-cols-3 gap-2.5">
            <div class="rounded-xl bg-white border border-[#EAE0CE] px-3 py-2.5">
              <div class="text-[11px] font-bold text-mutedText">練習天數</div>
              <div class="flex items-baseline gap-1 mt-0.5">
                <strong class="text-xl font-black text-indigoInk">${data.activeDays}</strong>
                <span class="text-[11px] font-bold text-mutedText">/ ${data.days} 天</span>
              </div>
            </div>
            <div class="rounded-xl bg-white border border-[#EAE0CE] px-3 py-2.5">
              <div class="text-[11px] font-bold text-mutedText">完成題數</div>
              <div class="flex items-baseline gap-1 mt-0.5">
                <strong class="text-xl font-black text-amber-700">${data.totalQ}</strong>
                <span class="text-[11px] font-bold text-mutedText">題（${data.totalS} 回）</span>
              </div>
            </div>
            <div class="rounded-xl bg-white border border-[#EAE0CE] px-3 py-2.5">
              <div class="text-[11px] font-bold text-mutedText">平均正確率</div>
              <div class="flex items-baseline gap-1 mt-0.5">
                <strong class="text-xl font-black text-jade">${data.avgAccuracy !== null ? `${data.avgAccuracy}%` : "—"}</strong>
                <span class="text-[11px] font-bold text-mutedText">${data.totalQ > 0 ? `對 ${data.totalC} 題` : "累積中"}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- 繪本風雙軸成長曲線圖（純 SVG） -->
        <div class="rounded-2xl bg-white border border-[#E5D9C4] p-4 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="text-xs sm:text-sm font-black text-indigoInk flex items-center gap-1.5">
              <i class="fa-solid fa-chart-line text-jade"></i>
              <span>${escapeHtml(data.rangeName)}練習量與正確率趨勢</span>
            </div>
            <div id="p-growth-point-tip" class="text-[11px] font-bold text-mutedText bg-[#FAF5EB] border border-[#EAE0CE] px-2.5 py-1 rounded-lg">
              點選或滑過圖表長條查看該時段明細
            </div>
          </div>
          <div class="overflow-x-auto">
            <div class="min-w-[460px]">
              ${renderGrowthSvgHtml(data.buckets)}
            </div>
          </div>
        </div>

        <!-- 五大單元做題分佈 ＋ 認讀／填空錯題比對 -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <!-- 左 7 欄：五大單元做題分佈 -->
          <div class="lg:col-span-7 rounded-2xl bg-white border border-[#E5D9C4] p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#F2E9D8]">
              <h3 class="font-serif font-black text-sm sm:text-base text-indigoInk flex items-center gap-1.5">
                <i class="fa-solid fa-layer-group text-cinnabar"></i> 五大單元練習分佈
              </h3>
              <div class="inline-flex rounded-lg bg-[#FAF5EB] border border-[#E5D9C4] p-0.5 text-[11px] font-black">
                <button type="button" data-unit-mode="period" class="px-2.5 py-1 rounded-md transition cursor-pointer ${
                  effectiveUnitMode === "period" ? "bg-indigoInk text-white" : "text-mutedText hover:text-indigoInk"
                }">${escapeHtml(data.rangeName)}</button>
                <button type="button" data-unit-mode="alltime" class="px-2.5 py-1 rounded-md transition cursor-pointer ${
                  effectiveUnitMode === "alltime" ? "bg-indigoInk text-white" : "text-mutedText hover:text-indigoInk"
                }">歷史累計</button>
              </div>
            </div>

            ${!hasPeriodData && effectiveUnitMode === "alltime" ? `
              <p class="text-[11px] text-mutedText bg-[#FAF6EE] border border-[#EAE0CE] px-3 py-1.5 rounded-lg">
                目前自動顯示歷史累計做題分佈；接下來每次完成測驗後，即可依「${escapeHtml(data.rangeName)}」追蹤各單元正確率。
              </p>
            ` : ""}

            <div class="space-y-2.5">
              ${data.unitStats.map((u) => {
                const val = effectiveUnitMode === "period" ? u.q : u.historicalQ;
                const widthPct = val > 0 ? Math.max(4, Math.round((val / maxUnitQ) * 100)) : 0;
                return `
                  <div class="space-y-1">
                    <div class="flex items-center justify-between gap-2 text-xs">
                      <div class="flex items-center gap-2 min-w-0">
                        <span class="w-6 h-6 rounded-lg border flex items-center justify-center text-[11px] shrink-0 ${u.badgeClass}">
                          <i class="fa-solid ${u.icon}"></i>
                        </span>
                        <span class="font-black text-indigoInk">${escapeHtml(u.label)}</span>
                        <span class="text-[11px] text-mutedText hidden sm:inline">${escapeHtml(u.sub)}</span>
                      </div>
                      <div class="flex items-center gap-2 shrink-0">
                        <span class="font-bold text-inkText">${val} 題</span>
                        ${effectiveUnitMode === "period" && u.acc !== null ? `
                          <span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-jade border border-emerald-200">
                            正確率 ${u.acc}%
                          </span>
                        ` : ""}
                      </div>
                    </div>
                    <div class="w-full h-2.5 rounded-full bg-[#F1E8D8] overflow-hidden">
                      <div class="h-full rounded-full transition-all duration-500 ${u.barClass}" style="width: ${widthPct}%"></div>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          </div>

          <!-- 右 5 欄：認讀錯題 vs 填空錯題比對 -->
          <div class="lg:col-span-5 rounded-2xl bg-[#FFF9F6] border border-[#EED7CC] p-4 flex flex-col justify-between space-y-3">
            <div class="space-y-3">
              <div class="flex items-center justify-between gap-2 pb-2 border-b border-[#F2DFD5]">
                <h3 class="font-serif font-black text-sm sm:text-base text-indigoInk flex items-center gap-1.5">
                  <i class="fa-solid fa-book-medical text-cinnabar"></i> 認讀 vs. 填空錯題比對
                </h3>
                <span class="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-rose-100 text-cinnabar border border-rose-200">
                  共 ${totalWrong} 則
                </span>
              </div>

              <!-- 雙池對照數字卡 -->
              <div class="grid grid-cols-2 gap-2.5">
                <div class="rounded-xl bg-white border border-[#EED3C7] p-3">
                  <div class="text-[11px] font-bold text-mutedText">認讀錯題</div>
                  <div class="text-2xl font-black text-cinnabar mt-0.5">${recWrong} <span class="text-xs font-bold text-mutedText">則</span></div>
                  <div class="text-[10px] text-mutedText mt-0.5">核心釋義／近反義</div>
                </div>
                <div class="rounded-xl bg-white border border-[#ECD8B4] p-3">
                  <div class="text-[11px] font-bold text-mutedText">填空錯題</div>
                  <div class="text-2xl font-black text-amber-700 mt-0.5">${clozeWrong} <span class="text-xs font-bold text-mutedText">則</span></div>
                  <div class="text-[10px] text-mutedText mt-0.5">情境例句克漏字</div>
                </div>
              </div>

              <!-- 雙池比例條 -->
              ${totalWrong > 0 ? `
                <div class="space-y-1">
                  <div class="w-full h-3 rounded-full overflow-hidden flex bg-[#F1E8D8]">
                    ${recWrong > 0 ? `<div class="h-full bg-cinnabar transition-all" style="width: ${recPct}%" title="認讀錯題 ${recPct}%"></div>` : ""}
                    ${clozeWrong > 0 ? `<div class="h-full bg-[#D9922B] transition-all" style="width: ${clozePct}%" title="填空錯題 ${clozePct}%"></div>` : ""}
                  </div>
                  <div class="flex justify-between text-[11px] font-bold text-mutedText">
                    <span class="text-cinnabar">認讀佔 ${recPct}%</span>
                    <span class="text-amber-800">填空佔 ${clozePct}%</span>
                  </div>
                </div>
              ` : ""}

              <p class="text-xs text-mutedText leading-relaxed bg-white/80 border border-[#F0E1D8] rounded-xl p-3">
                ${escapeHtml(wrongTip)}
              </p>
            </div>

            <button type="button" id="p-growth-open-wb-btn" class="w-full py-2.5 px-3.5 rounded-xl bg-white hover:bg-rose-50 border border-[#E7C8BC] text-cinnabar text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5">
              <i class="fa-solid fa-list-check"></i>
              <span>查看錯題本清單 ／ 列印 A4</span>
            </button>
          </div>
        </div>
      </div>
    `;

    // 綁定區間切換按鈕
    container.querySelectorAll("[data-growth-range]").forEach((btn) => {
      btn.onclick = () => {
        window.SoundFX?.playTap?.();
        activeDays = Number(btn.getAttribute("data-growth-range")) || 7;
        render();
      };
    });

    // 綁定五大單元顯示模式切換（本期 vs 歷史累計）
    container.querySelectorAll("[data-unit-mode]").forEach((btn) => {
      btn.onclick = () => {
        window.SoundFX?.playTap?.();
        unitViewMode = btn.getAttribute("data-unit-mode") === "alltime" ? "alltime" : "period";
        render();
      };
    });

    // 綁定 SVG 互動節點提示
    const tipEl = container.querySelector("#p-growth-point-tip");
    container.querySelectorAll("[data-growth-bucket]").forEach((rect) => {
      const showTip = () => {
        const idx = Number(rect.getAttribute("data-growth-bucket"));
        const b = data.buckets[idx];
        if (!b || !tipEl) return;
        tipEl.textContent = b.q > 0
          ? `${b.rangeLabel}｜練習 ${b.q} 題・答對 ${b.c} 題・正確率 ${b.acc}%`
          : `${b.rangeLabel}｜當期尚未作答`;
      };
      rect.addEventListener("mouseenter", showTip);
      rect.addEventListener("click", showTip);
    });

    // 綁定開啟錯題本彈窗
    const openWbBtn = container.querySelector("#p-growth-open-wb-btn");
    if (openWbBtn && typeof onOpenWrongBook === "function") {
      openWbBtn.onclick = () => {
        window.SoundFX?.playTap?.();
        onOpenWrongBook();
      };
    }
  };

  render();
}
