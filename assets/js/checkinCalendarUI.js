// assets/js/checkinCalendarUI.js
// GEPT 風格月曆每日簽到元件（累積日數 = 得分：第 1 日 10 分、第 2 日 20 分...第 10 日 100 分，最多 100 分）

import { escapeHtml } from "./firebaseConfig.js";

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

function formatYMD(y, m, d) {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * 將 GEPT 月曆簽到元件渲染至指定容器
 */
export function mountCheckinCalendar(targetEl, store, { onCheckinDone } = {}) {
  if (!targetEl || !store) return;

  const now = new Date();
  let viewYear = now.getFullYear();
  let viewMonth = now.getMonth(); // 0-based

  const render = () => {
    const snap = store.getState();
    const profile = snap.profile || {};
    const preview = store.getCheckinPreview();
    const checkedSet = new Set(profile.checkinDates || []);
    if (profile.lastCheckinDate) checkedSet.add(profile.lastCheckinDate);

    const firstDay = new Date(viewYear, viewMonth, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const monthPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-`;
    const monthCheckedCount = [...checkedSet].filter((d) => d.startsWith(monthPrefix)).length;

    const cells = [];
    for (let i = 0; i < startWeekday; i++) {
      cells.push(`<div class="h-10 sm:h-11"></div>`);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = formatYMD(viewYear, viewMonth, day);
      const isSigned = checkedSet.has(dateStr);
      const isToday = dateStr === preview.today;
      cells.push(`
        <div class="h-10 sm:h-11 rounded-xl flex flex-col items-center justify-center text-xs font-bold relative transition ${
          isSigned
            ? "bg-emerald-600 text-white shadow-sm"
            : isToday
              ? "bg-amber-100 text-indigoInk border-2 border-amber-500 ring-2 ring-amber-300/60"
              : "bg-paper text-inkText border border-stone-200/80"
        }">
          <span>${day}</span>
          ${isSigned ? `<i class="fa-solid fa-check text-[9px] text-amber-300"></i>` : isToday ? `<span class="text-[9px] text-amber-800 font-black">今</span>` : ""}
        </div>
      `);
    }

    const activeDay = Math.min(preview.already ? preview.currentStreak : preview.nextStreak, 10);
    const hasStepBonus = Number(preview.step || 0) > 0;
    const ruleSummaryHtml = hasStepBonus
      ? `累積規則：第 1 日 <strong>${preview.baseBonus} 點</strong>、每日遞增 <strong>+${preview.step} 點</strong>，最高 <strong class="text-amber-300">${preview.maxBonus} 點</strong>！`
      : `簽到規則：每日簽到固定獲得 <strong class="text-amber-300">+${preview.bonus} 點</strong>，養成天天練成語的好習慣！`;

    targetEl.innerHTML = `
      <div class="space-y-4">
        <!-- 頂部狀態與規則摘要 -->
        <div class="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-gradient-to-r from-indigoInk to-indigoLight text-white">
          <div class="space-y-1">
            <div class="flex items-center gap-2">
              <span class="px-2.5 py-0.5 rounded-full bg-amber-400 text-indigoInk text-[11px] font-black">
                <i class="fa-solid fa-fire mr-1"></i>連續簽到 ${preview.currentStreak} 天
              </span>
              <span class="text-xs text-indigo-100">本月已簽 ${monthCheckedCount} 天</span>
            </div>
            <p class="text-xs text-indigo-100">${ruleSummaryHtml}</p>
          </div>
          <button type="button" data-cal-checkin="1" ${preview.already ? "disabled" : ""} class="px-5 py-2.5 rounded-xl font-black text-xs sm:text-sm shadow transition cursor-pointer ${
            preview.already
              ? "bg-emerald-500/30 text-emerald-100 border border-emerald-300/50 cursor-default"
              : "bg-amber-400 hover:bg-amber-300 text-indigoInk"
          }">
            <i class="fa-solid ${preview.already ? "fa-calendar-check" : "fa-gift"} mr-1.5"></i>
            ${preview.already ? `今日已簽到（連 ${preview.currentStreak} 天）` : `立即簽到領 +${preview.bonus} 點`}
          </button>
        </div>

        ${hasStepBonus ? `
          <!-- 10 日累加積分進度條（僅於規則有設定每日遞增時顯示） -->
          <div class="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
            ${Array.from({ length: 10 }, (_, idx) => {
              const d = idx + 1;
              const pts = Math.min(preview.baseBonus + (d - 1) * preview.step, preview.maxBonus);
              const reached = preview.currentStreak >= d;
              const isNext = !preview.already && activeDay === d;
              return `
                <div class="p-1.5 rounded-xl border text-center ${
                  reached
                    ? "bg-emerald-50 border-emerald-400 text-emerald-800"
                    : isNext
                      ? "bg-amber-50 border-amber-400 text-amber-950 ring-1 ring-amber-400"
                      : "bg-paper border-stone-200 text-mutedText"
                }">
                  <div class="text-[10px] font-bold whitespace-nowrap">第${d}日${d === 10 ? "+" : ""}</div>
                  <div class="text-xs font-black ${reached ? "text-emerald-700" : isNext ? "text-cinnabar" : "text-indigoInk"}">+${pts}</div>
                </div>
              `;
            }).join("")}
          </div>
        ` : ""}

        <!-- 月曆主體 -->
        <div class="p-4 rounded-2xl bg-white border border-stone-200 space-y-3">
          <div class="flex items-center justify-between">
            <button type="button" data-cal-prev="1" class="w-8 h-8 rounded-lg bg-stone-100 hover:bg-stone-200 text-inkText flex items-center justify-center cursor-pointer">
              <i class="fa-solid fa-chevron-left text-xs"></i>
            </button>
            <div class="font-serif font-black text-base text-indigoInk">
              ${viewYear} 年 ${viewMonth + 1} 月
            </div>
            <button type="button" data-cal-next="1" class="w-8 h-8 rounded-lg bg-stone-100 hover:bg-stone-200 text-inkText flex items-center justify-center cursor-pointer">
              <i class="fa-solid fa-chevron-right text-xs"></i>
            </button>
          </div>

          <div class="grid grid-cols-7 gap-1 sm:gap-1.5 text-center">
            ${WEEKDAYS.map((w, i) => `
              <div class="text-[11px] font-black py-1 ${i === 0 || i === 6 ? "text-cinnabar" : "text-mutedText"}">${escapeHtml(w)}</div>
            `).join("")}
            ${cells.join("")}
          </div>
        </div>
      </div>
    `;

    targetEl.querySelector("[data-cal-prev]").onclick = () => {
      viewMonth -= 1;
      if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
      render();
    };
    targetEl.querySelector("[data-cal-next]").onclick = () => {
      viewMonth += 1;
      if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
      render();
    };
    const btn = targetEl.querySelector("[data-cal-checkin]");
    if (btn && !preview.already) {
      btn.onclick = async () => {
        const res = await store.performDailyCheckin();
        if (res.already) {
          window.showToast?.(`今日已簽到！連續 ${res.streak} 天`, "info");
        } else {
          window.SoundFX?.playCoin();
          window.showToast?.(`簽到成功！連續第 ${res.streak} 天，獲得 +${res.bonus} 文豪點數！`, "success");
          if (typeof onCheckinDone === "function") onCheckinDone(res);
        }
        render();
      };
    }
  };

  render();
  return { refresh: render };
}

/**
 * 彈出式 GEPT 月曆簽到視窗（供首頁點擊簽到按鈕開啟）
 */
export function openCheckinCalendarModal(store, { onCheckinDone } = {}) {
  const existing = document.getElementById("gept-checkin-cal-modal");
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.id = "gept-checkin-cal-modal";
  overlay.className = "fixed inset-0 z-[80] bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5";
  overlay.innerHTML = `
    <div class="bg-paper rounded-3xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl border-2 border-amber-400/70 overflow-hidden animate-fade-in" onclick="event.stopPropagation()">
      <div class="flex items-center justify-between px-5 py-3.5 bg-indigoInk text-white shrink-0">
        <div class="flex items-center gap-2">
          <i class="fa-solid fa-calendar-days text-amber-300"></i>
          <span class="font-serif font-black text-base sm:text-lg">每日簽到月曆</span>
        </div>
        <button type="button" id="cal-modal-close" class="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white cursor-pointer">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
      <div id="cal-modal-body" class="p-4 sm:p-5 overflow-y-auto flex-1"></div>
    </div>
  `;

  overlay.onclick = () => overlay.remove();
  overlay.querySelector("#cal-modal-close").onclick = () => overlay.remove();
  document.body.appendChild(overlay);
  mountCheckinCalendar(overlay.querySelector("#cal-modal-body"), store, { onCheckinDone });
}
