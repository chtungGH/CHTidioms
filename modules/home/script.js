// modules/home/script.js
// 首頁及公告（宣紙書院古風儀表板 + Firebase announcements 公告 + GEPT 日曆累加簽到 + 四級熟練進度）

import {
  DB_PATHS,
  IDIOM_LEVELS,
  LINE_SUPPORT_ID,
  LINE_SUPPORT_URL,
  escapeHtml,
  getFirebaseDb
} from "../../assets/js/firebaseConfig.js";
import { isTrialMode, openUpgradeGate } from "../../assets/js/accessGate.js";
import { fetchVersionedData } from "../../assets/js/localCache.js";
import {
  loadSharedIdiomBank,
  loadIdiomMasteryState,
  getMasterySummary
} from "../../assets/js/idiomMastery.js";
import {
  POOL_RECOGNITION,
  POOL_CLOZE,
  getCachedWrongBook,
  loadWrongBook,
  getWrongPoolCount,
  getTotalWrongCount,
  openWrongBookModal
} from "../../assets/js/wrongBook.js";
import { openCheckinCalendarModal } from "../../assets/js/checkinCalendarUI.js";
import { getHeroBannerUrl } from "../../assets/js/themes.js?v=20261208g";

const FALLBACK_ANNOUNCEMENTS = [
  {
    id: "LOCAL_1",
    date: "2026-12-01",
    title: "歡迎來到「成語文豪學院」新版分級素養特訓平台",
    content: "全新升級 4 種分級解釋（淺白／中級／高級／官方）、低／中高／教育部三級例句、成語挑錯字大挑戰、官方注音標準發音，以及每日簽到月曆！",
    pinned: true,
    imageUrl: "",
    imageAlt: ""
  },
  {
    id: "LOCAL_2",
    date: "2026-12-01",
    title: "每日簽到月曆上線，每天簽到輕鬆領 10 點",
    content: "每天簽到固定獲得 10 點文豪點數，累積點數即可至「卡牌圖鑑」召喚當季與節慶典藏卡！點擊上方「簽到月曆」或前往「個人資料」即可打卡。",
    pinned: false,
    imageUrl: "",
    imageAlt: ""
  }
];

function sanitizeUrl(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  return /^(https?:\/\/|\/|\.\/|\.\.\/)/i.test(val) ? val : "";
}

function normalizeAnnouncements(rawVal) {
  if (!rawVal || typeof rawVal !== "object") return [];
  const entries = Array.isArray(rawVal)
    ? rawVal.map((item, idx) => [String(idx), item])
    : Object.entries(rawVal);

  return entries
    .filter(([, item]) => item && typeof item === "object" && item.active !== false && String(item.active).toUpperCase() !== "FALSE")
    .map(([id, item]) => ({
      id,
      date: String(item.date || "").slice(0, 10),
      title: String(item.title || "系統公告").trim(),
      content: String(item.content || "").trim(),
      pinned: item.pinned === true || String(item.pinned).toUpperCase() === "TRUE",
      imageUrl: sanitizeUrl(item.imageUrl || item.image || ""),
      imageAlt: String(item.imageAlt || item.title || "公告圖片").trim()
    }))
    .filter((a) => a.title || a.content || a.imageUrl)
    .sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || b.date.localeCompare(a.date));
}

function openImageLightbox(url, alt) {
  const modal = document.createElement("div");
  modal.className = "fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 cursor-pointer";
  modal.innerHTML = `
    <div class="max-w-3xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl" onclick="event.stopPropagation()">
      <div class="flex items-center justify-between px-4 py-3 border-b border-stone-200">
        <span class="font-bold text-sm text-indigoInk">${escapeHtml(alt)}</span>
        <button type="button" class="lb-close w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 flex items-center justify-center text-mutedText cursor-pointer">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
      <img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" class="w-full max-h-[75vh] object-contain bg-stone-50" />
    </div>
  `;
  modal.onclick = () => modal.remove();
  modal.querySelector(".lb-close").onclick = () => modal.remove();
  document.body.appendChild(modal);
}

export default {
  id: "home",

  init: async function (container) {
    const db = getFirebaseDb();
    const store = window.UserStore;
    const trial = isTrialMode();
    const snap = store?.getState?.() || { userId: "50TEST", profile: {} };
    const profile = snap.profile || {};
    const preview = store?.getCheckinPreview?.() || { already: false, currentStreak: 0, bonus: 10 };

    let isDestroyed = false;
    const uniqueCards = Object.values(profile.cards || {}).filter((n) => Number(n || 0) > 0).length;

    let cachedHomeBank = null;
    const initWrongBook = getCachedWrongBook(snap.userId);
    const initRecWrong = getWrongPoolCount(initWrongBook, POOL_RECOGNITION);
    const initClozeWrong = getWrongPoolCount(initWrongBook, POOL_CLOZE);

    container.innerHTML = `
      <div class="space-y-6 animate-fade-in">
        <!-- 統一高度主橫幅（首頁及公告；支援繪本書院／青瓷雅韻即時切換） -->
        <section class="hero-banner-wrap relative overflow-hidden rounded-[26px] border-[1.5px] border-[#E2D5BE] bg-[#FBF6EC] min-h-[256px] sm:h-[296px]">
          <img data-hero-page="home" src="${getHeroBannerUrl("home")}" alt="成語文豪學院書齋插畫" class="hero-banner-art absolute inset-0 w-full h-full object-cover object-right pointer-events-none" />
          <div class="hero-banner-scrim absolute inset-0 pointer-events-none" style="background: linear-gradient(90deg, rgba(251,246,236,0.96) 0%, rgba(251,246,236,0.89) 44%, rgba(251,246,236,0.16) 68%, rgba(251,246,236,0) 100%);"></div>
          <div class="relative z-10 h-full flex flex-col justify-center p-6 sm:px-9 sm:py-7 max-w-2xl">
            <div class="flex flex-wrap items-center gap-2 mb-2.5">
              <span class="seal-stamp text-xs px-2.5 py-0.5">
                ${trial ? "50 題跨級試用體驗" : `正式授權｜${escapeHtml(snap.userId)}`}
              </span>
              <span id="home-db-status" class="ui-caption font-bold text-mutedText bg-[#FFFDF9]/85 border border-[#E5D9C4] px-2.5 py-0.5 rounded-full">
                正在載入題庫...
              </span>
            </div>
            <h1 class="font-serif text-2xl sm:text-3xl font-black text-indigoInk leading-snug tracking-wide">
              歡迎來到文豪書院，<br class="hidden sm:inline" />今天想認識哪幾句成語？
            </h1>
            <p class="ui-desc text-mutedText mt-2 max-w-lg leading-relaxed">
              ${trial
                ? "目前開放固定 50 則涵蓋初／中／中高／高級之精選成語；輸入授權序號即可解鎖完整成語庫與雲端跨裝置同步。"
                : "雲端進度與分級熟練紀錄已啟用，今天也來累積熟練成語與文豪點數吧！"}
            </p>
            <div class="flex flex-wrap items-center gap-2.5 mt-4">
              <button type="button" id="home-go-lobby-btn" class="px-5 py-2.5 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white font-black ui-control shadow-sm cursor-pointer btn-storybook flex items-center gap-1.5">
                <i class="fa-solid fa-book-open"></i>
                <span>前往測驗大廳</span>
              </button>
              <button type="button" id="home-checkin-btn" class="px-4 py-2.5 rounded-xl font-black ui-control shadow-sm transition-all cursor-pointer btn-storybook ${
                preview.already
                  ? "bg-jade text-white"
                  : "bg-[#F5C55B] hover:bg-[#F1B83D] text-indigoInk"
              }">
                <i class="fa-solid fa-calendar-days mr-1"></i>
                ${preview.already ? `簽到月曆（連 ${preview.currentStreak} 天）` : `簽到月曆（今日 +${preview.bonus} 點）`}
              </button>
              ${trial ? `
                <button type="button" id="home-unlock-btn" class="px-4 py-2.5 rounded-xl bg-[#FFFDF9]/95 hover:bg-white text-indigoInk border border-[#D8C9AE] font-black ui-control shadow-sm cursor-pointer transition">
                  <i class="fa-solid fa-key text-cinnabar mr-1"></i>序號開通
                </button>
              ` : ""}
            </div>
          </div>
        </section>

        <!-- 非對稱繪本書桌雙欄：左 7 欄「我的成語成長書架」＋ 右 5 欄「待加強提醒＆書院布告欄」 -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <!-- 左欄：我的成語成長書架 -->
          <div class="lg:col-span-7 academy-card p-5 sm:p-6 space-y-5">
            <div class="flex flex-wrap items-end justify-between gap-2 pb-3 border-b border-[#EFE6D6]">
              <div>
                <h2 class="font-serif ui-section-title font-black text-indigoInk flex items-center gap-2">
                  <i class="fa-solid fa-book-bookmark text-cinnabar"></i> 我的成語成長書架
                </h2>
                <p class="ui-caption text-mutedText mt-0.5">比照分級循序精熟：初級 → 中級 → 中高級 → 高級（累積答對達熟練門檻後不再出題）</p>
              </div>
            </div>

            <!-- 內嵌溫潤藏書票數據列（取代呆板四宮格 KPI 卡） -->
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
              <div class="rounded-2xl bg-[#FAF5EB] border border-[#EAE0CE] px-3.5 py-3">
                <div class="ui-caption font-bold text-mutedText flex items-center gap-1.5">
                  <i class="fa-solid fa-seedling text-jade"></i> 已熟練
                </div>
                <div class="flex items-baseline gap-1 mt-1">
                  <span id="home-stat-mastered" class="text-xl sm:text-2xl font-black text-jade">0</span>
                  <span id="home-stat-total" class="ui-caption font-bold text-mutedText">/ -- 則</span>
                </div>
              </div>

              <div class="rounded-2xl bg-[#FAF5EB] border border-[#EAE0CE] px-3.5 py-3">
                <div class="ui-caption font-bold text-mutedText flex items-center gap-1.5">
                  <i class="fa-solid fa-coins text-gilded"></i> 文豪點數
                </div>
                <div class="flex items-baseline gap-1 mt-1">
                  <span id="home-stat-points" class="text-xl sm:text-2xl font-black text-amber-700">${Number(profile.points || 0)}</span>
                  <span class="ui-caption font-bold text-mutedText">點</span>
                </div>
              </div>

              <div class="rounded-2xl bg-[#FAF5EB] border border-[#EAE0CE] px-3.5 py-3">
                <div class="ui-caption font-bold text-mutedText flex items-center gap-1.5">
                  <i class="fa-solid fa-layer-group text-amber-600"></i> 收藏卡牌
                </div>
                <div class="flex items-baseline gap-1 mt-1">
                  <span id="home-cards-stat" class="text-xl sm:text-2xl font-black text-jade">${uniqueCards} <span class="ui-caption font-bold text-mutedText">種</span></span>
                </div>
              </div>

              <div class="rounded-2xl bg-[#FAF5EB] border border-[#EAE0CE] px-3.5 py-3">
                <div class="ui-caption font-bold text-mutedText flex items-center gap-1.5">
                  <i class="fa-solid fa-fire text-cinnabar"></i> 練習紀錄
                </div>
                <div class="flex items-baseline gap-1 mt-1">
                  <span id="home-stat-practice" class="text-xl sm:text-2xl font-black text-indigoInk">${Number(profile.practiceStats?.totalCount || 0)}</span>
                  <span class="ui-caption font-bold text-mutedText">回合</span>
                </div>
                <div class="text-[11px] text-mutedText mt-0.5">連簽 <strong id="home-stat-streak" class="text-indigoInk">${Number(profile.checkinStreak || 0)}</strong> 天</div>
              </div>
            </div>

            <!-- 四階分級成語書架進度條 -->
            <div id="home-level-bars" class="space-y-3">
              ${IDIOM_LEVELS.map((lv) => `
                <div class="p-3.5 rounded-2xl bg-[#FAF6EE] border border-[#EAE0CE]">
                  <div class="flex items-center justify-between gap-2 mb-2">
                    <div class="flex items-center gap-2">
                      <span class="px-2.5 py-0.5 rounded-md ui-caption font-black border ${lv.badgeClass}">${lv.label}</span>
                      <span class="font-bold ui-desc text-inkText">${lv.subLabel}</span>
                    </div>
                    <span id="lv-pct-${lv.key}" class="ui-caption font-black text-indigoInk">計算中...</span>
                  </div>
                  <div class="w-full bg-[#E8DFCE] h-2.5 rounded-full overflow-hidden">
                    <div id="lv-bar-${lv.key}" class="${lv.barClass} h-full rounded-full transition-all duration-500" style="width: 0%"></div>
                  </div>
                  <div class="flex justify-between ui-caption text-mutedText mt-1.5">
                    <span id="lv-count-${lv.key}">收錄：-- 則</span>
                    <span id="lv-mastered-${lv.key}">已熟練：0 則</span>
                  </div>
                </div>
              `).join("")}
            </div>
          </div>

          <!-- 右欄：錯題提醒便條 ＋ 書院布告欄 ＋ 客服 -->
          <div class="lg:col-span-5 space-y-5">
            <!-- 待複習錯題本小便條 -->
            <div class="academy-card p-4 sm:p-5 bg-[#FFF8F4] border-[#EED3C7] flex items-center justify-between gap-3">
              <div class="flex items-center gap-3 min-w-0">
                <span class="w-11 h-11 rounded-2xl bg-rose-100/90 text-cinnabar flex items-center justify-center text-lg shrink-0">
                  <i class="fa-solid fa-book-medical"></i>
                </span>
                <div class="min-w-0">
                  <div class="ui-caption font-bold text-mutedText">待複習錯題本</div>
                  <div class="flex items-baseline gap-1.5">
                    <span id="home-stat-wrong" class="text-2xl font-black text-cinnabar">${getTotalWrongCount(initWrongBook)}</span>
                    <span class="ui-caption font-bold text-mutedText">則待加強</span>
                  </div>
                  <div id="home-wrong-breakdown" class="text-[11px] font-bold text-mutedText mt-0.5">
                    認讀錯題 ${initRecWrong} 則・填空錯題 ${initClozeWrong} 則
                  </div>
                </div>
              </div>
              <button type="button" id="home-go-wrong-btn" class="px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 border border-[#E7C8BC] text-cinnabar ui-caption font-black transition cursor-pointer shrink-0">
                查看錯題本 <i class="fa-solid fa-chevron-right text-[10px] ml-0.5"></i>
              </button>
            </div>

            <!-- 書院布告欄 -->
            <div class="academy-card p-5 sm:p-6 space-y-4">
              <div class="flex items-center justify-between pb-3 border-b border-[#EFE6D6]">
                <h2 class="font-serif ui-section-title font-black text-indigoInk flex items-center gap-2">
                  <i class="fa-solid fa-bullhorn text-gilded"></i> 書院布告欄
                </h2>
              </div>

              <div id="home-announcements-list" class="space-y-3">
                <div class="ui-desc text-mutedText py-8 text-center">載入公告中...</div>
              </div>

              <div class="pt-2 border-t border-[#EFE6D6]">
                <div class="p-3.5 rounded-2xl bg-paperDark/80 border border-[#E5D9C4] flex items-center justify-between gap-3">
                  <div>
                    <div class="ui-desc font-black text-indigoInk">需要協助或開通授權？</div>
                    <div class="ui-caption text-mutedText mt-0.5">官方 LINE 客服隨時為您服務</div>
                  </div>
                  <a href="${LINE_SUPPORT_URL}" target="_blank" rel="noopener noreferrer" class="px-3.5 py-2 rounded-xl bg-jade hover:brightness-105 text-white ui-control font-black shrink-0 btn-storybook">
                    <i class="fa-brands fa-line mr-1"></i>${LINE_SUPPORT_ID}
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    const syncHomeWrongSummary = (wrongBook) => {
      if (isDestroyed || !wrongBook) return;
      const wrongEl = container.querySelector("#home-stat-wrong");
      const breakEl = container.querySelector("#home-wrong-breakdown");
      if (wrongEl) wrongEl.textContent = String(getTotalWrongCount(wrongBook));
      if (breakEl) {
        breakEl.textContent = `認讀錯題 ${getWrongPoolCount(wrongBook, POOL_RECOGNITION)} 則・填空錯題 ${getWrongPoolCount(wrongBook, POOL_CLOZE)} 則`;
      }
    };

    container.querySelector("#home-go-lobby-btn").onclick = () => { window.location.hash = "lobby"; };
    container.querySelector("#home-go-wrong-btn").onclick = () => {
      window.SoundFX?.playTap?.();
      openWrongBookModal({
        uid: snap.userId,
        db,
        bank: cachedHomeBank,
        onChanged: syncHomeWrongSummary
      });
    };
    const unlockBtn = container.querySelector("#home-unlock-btn");
    if (unlockBtn) unlockBtn.onclick = () => openUpgradeGate();

    const checkinBtn = container.querySelector("#home-checkin-btn");
    checkinBtn.onclick = () => {
      if (!store) return;
      openCheckinCalendarModal(store, {
        onCheckinDone: (res) => {
          checkinBtn.className = "px-4 py-2.5 rounded-xl font-black ui-control shadow-sm transition-all cursor-pointer btn-storybook bg-jade text-white";
          checkinBtn.innerHTML = `<i class="fa-solid fa-calendar-days mr-1"></i>簽到月曆（連 ${res.streak} 天）`;
          const ptsEl = container.querySelector("#home-stat-points");
          const stEl = container.querySelector("#home-stat-streak");
          if (ptsEl) ptsEl.textContent = String(store.getState().profile.points || 0);
          if (stEl) stEl.textContent = String(res.streak);
        }
      });
    };

    const renderAnnouncements = (items) => {
      if (isDestroyed) return;
      const box = container.querySelector("#home-announcements-list");
      if (!box) return;
      const list = items.length > 0 ? items : FALLBACK_ANNOUNCEMENTS;

      box.innerHTML = list.slice(0, 5).map((a) => `
        <article class="p-3.5 rounded-xl border ${a.pinned ? "bg-amber-50/75 border-amber-200" : "bg-paper border-stone-200"} space-y-2">
          <div class="flex items-center gap-2">
            ${a.pinned ? `<span class="px-2 py-0.5 rounded ui-caption font-black bg-cinnabar text-white">置頂</span>` : `<span class="px-2 py-0.5 rounded ui-caption font-bold bg-indigoInk text-white">公告</span>`}
            <span class="ui-caption text-mutedText font-mono">${escapeHtml(a.date)}</span>
          </div>
          <h3 class="font-bold ui-control text-indigoInk">${escapeHtml(a.title)}</h3>
          ${a.content ? `<p class="ui-desc text-mutedText whitespace-pre-line">${escapeHtml(a.content)}</p>` : ""}
          ${a.imageUrl ? `
            <div class="pt-1">
              <img
                src="${escapeHtml(a.imageUrl)}"
                alt="${escapeHtml(a.imageAlt)}"
                data-zoom-img="${escapeHtml(a.imageUrl)}"
                data-zoom-alt="${escapeHtml(a.imageAlt)}"
                onerror="this.style.display='none'"
                class="w-full max-h-44 object-cover rounded-xl border border-stone-200 cursor-zoom-in hover:opacity-95 transition"
              />
            </div>
          ` : ""}
        </article>
      `).join("");

      box.querySelectorAll("[data-zoom-img]").forEach((img) => {
        img.onclick = () => openImageLightbox(img.getAttribute("data-zoom-img"), img.getAttribute("data-zoom-alt"));
      });
    };

    if (db) {
      fetchVersionedData(db, {
        cacheKey: "announcements_v1",
        versionKey: "announcements",
        ttlMs: 30 * 60 * 1000,
        fetcher: async () => {
          const snap = await db.ref(DB_PATHS.ANNOUNCEMENTS).once("value");
          return snap.exists() && snap.val() ? snap.val() : null;
        }
      })
        .then((raw) => {
          if (isDestroyed) return;
          renderAnnouncements(raw ? normalizeAnnouncements(raw) : []);
        })
        .catch(() => {
          if (!isDestroyed) renderAnnouncements([]);
        });
    } else {
      renderAnnouncements([]);
    }

    Promise.all([
      loadSharedIdiomBank(db, { trialOnly: trial }),
      loadIdiomMasteryState(snap.userId, db),
      loadWrongBook(snap.userId, db),
      db
        ? fetchVersionedData(db, {
            cacheKey: "cards_meta_v1",
            versionKey: "cards_meta",
            fetcher: async () => {
              const s = await db.ref(DB_PATHS.CARDS_META).once("value");
              return s.exists() && s.val() ? s.val() : null;
            }
          }).catch(() => null)
        : Promise.resolve(null)
    ]).then(([bank, masteryState, wrongBook, cardsMeta]) => {
      if (isDestroyed) return;
      if (cardsMeta && typeof cardsMeta === "object") {
        const totalMeta = Object.values(cardsMeta).filter((c) => c && c.enabled !== false).length;
        const cardsStatEl = container.querySelector("#home-cards-stat");
        if (cardsStatEl && totalMeta > 0) {
          cardsStatEl.innerHTML = `${uniqueCards}<span class="ui-caption font-bold text-mutedText"> / ${totalMeta}</span>`;
        }
      }
      cachedHomeBank = bank;
      const summary = getMasterySummary(bank, masteryState.masteryMap, masteryState.threshold);

      const dbStatus = container.querySelector("#home-db-status");
      if (dbStatus) dbStatus.textContent = `目前可用題庫：${bank.length} 則成語`;

      const masteredEl = container.querySelector("#home-stat-mastered");
      const totalEl = container.querySelector("#home-stat-total");
      if (masteredEl) masteredEl.textContent = String(summary.excludedTotal);
      if (totalEl) totalEl.textContent = `/ ${bank.length} 則`;
      syncHomeWrongSummary(wrongBook);

      IDIOM_LEVELS.forEach((lv) => {
        const subBank = bank.filter((i) => i.Level === lv.key);
        const subSum = getMasterySummary(subBank, masteryState.masteryMap, masteryState.threshold);
        const pct = subBank.length > 0 ? Math.round((subSum.excludedTotal / subBank.length) * 100) : 0;

        const pctEl = container.querySelector(`#lv-pct-${lv.key}`);
        const barEl = container.querySelector(`#lv-bar-${lv.key}`);
        const cntEl = container.querySelector(`#lv-count-${lv.key}`);
        const masEl = container.querySelector(`#lv-mastered-${lv.key}`);
        if (pctEl) pctEl.textContent = `${pct}%`;
        if (barEl) barEl.style.width = `${pct}%`;
        if (cntEl) cntEl.textContent = `收錄：${subBank.length} 則`;
        if (masEl) masEl.textContent = `已熟練：${subSum.excludedTotal} 則`;
      });
    }).catch(() => {});

    this._cleanup = () => {
      isDestroyed = true;
    };
  },

  destroy: function () {
    if (typeof this._cleanup === "function") {
      this._cleanup();
      this._cleanup = null;
    }
  }
};
