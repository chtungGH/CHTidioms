// modules/lobby/script.js
// 測驗大廳（3×2 六大核心學習與測驗單元：翻轉卡、核心釋義、克漏字、閱讀、近反義、類型複習）

import { getFirebaseDb } from "../../assets/js/firebaseConfig.js";
import {
  POOL_RECOGNITION,
  POOL_CLOZE,
  getCachedWrongBook,
  loadWrongBook,
  openWrongBookModal
} from "../../assets/js/wrongBook.js";
import { getHeroBannerUrl } from "../../assets/js/themes.js?v=20261208g";

const LOBBY_SLOTS = [
  // 第一列（紅 → 橙 → 黃）：1 成語翻轉學習卡、2 核心釋義選擇、3 情境例句克漏字
  {
    target: "flashcard",
    badge: "互動圖鑑",
    topBorder: "border-t-[#B84C59]",
    badgeClass: "bg-[#B84C59]/10 text-[#9B3643] border border-[#B84C59]/25",
    icon: "fa-clone",
    iconBg: "bg-[#B84C59]/12 text-[#9B3643]",
    title: "成語翻轉學習卡",
    desc: "支援官方注音，四級解釋、三級例句，淺白到專業版本即時切換。",
    statKey: "flashcard",
    statUnit: "次",
    usePracticeCount: true,
    btnText: "翻閱成語圖鑑",
    linkClass: "text-[#9B3643]"
  },
  {
    target: "meaning",
    badge: "基礎核心",
    topBorder: "border-t-[#C8533B]",
    badgeClass: "bg-[#C8533B]/10 text-[#A43D28] border border-[#C8533B]/25",
    icon: "fa-spell-check",
    iconBg: "bg-[#C8533B]/12 text-[#A43D28]",
    title: "核心釋義選擇",
    desc: "支援「成語／解釋」雙向出題，提供四級解釋，測驗中即時切換。",
    statKey: "meaning",
    statUnit: "題",
    wrongPool: POOL_RECOGNITION,
    btnText: "進入釋義測驗",
    linkClass: "text-[#A43D28]"
  },
  {
    target: "cloze",
    badge: "語境應用",
    topBorder: "border-t-[#D9922B]",
    badgeClass: "bg-[#D9922B]/12 text-[#9E6512] border border-[#D9922B]/30",
    icon: "fa-pen-to-square",
    iconBg: "bg-[#D9922B]/15 text-[#9E6512]",
    title: "情境例句克漏字",
    desc: "「幼兒園／低年級／中高年級／教育部」分級例句，提示字及輸入方式可即時切換。",
    statKey: "cloze",
    statUnit: "題",
    wrongPool: POOL_CLOZE,
    btnText: "進入克漏字特訓",
    linkClass: "text-[#9E6512]"
  },
  // 第二列（綠 → 藍 → 紫）：4 成語閱讀測驗、5 近義／反義成語辨析、6 類型成語複習
  {
    target: "reading",
    badge: "素養閱讀",
    topBorder: "border-t-[#3F7E5C]",
    badgeClass: "bg-[#3F7E5C]/12 text-[#2E6346] border border-[#3F7E5C]/25",
    icon: "fa-book-open-reader",
    iconBg: "bg-[#3F7E5C]/12 text-[#2E6346]",
    title: "成語閱讀測驗",
    desc: "將成語融入連貫情境短文進行克漏字選填與詳解，強化上下文理解與會考閱讀素養。",
    statKey: "reading",
    statUnit: "篇",
    usePracticeCount: true,
    btnText: "進入閱讀測驗",
    linkClass: "text-[#2E6346]"
  },
  {
    target: "synant",
    badge: "詞義辨析",
    topBorder: "border-t-[#36618A]",
    badgeClass: "bg-[#36618A]/12 text-[#264A6D] border border-[#36618A]/25",
    icon: "fa-scale-balanced",
    iconBg: "bg-[#36618A]/12 text-[#264A6D]",
    title: "近義／反義成語辨析",
    desc: "結合近反義詞高鑑別陷阱與同級干擾選項，精準釐清容易混淆的成語用法。",
    statKey: "synant",
    statUnit: "題",
    wrongPool: POOL_RECOGNITION,
    btnText: "進入近反義辨析",
    linkClass: "text-[#264A6D]"
  },
  {
    target: "category",
    badge: "分類記憶",
    topBorder: "border-t-[#745485]",
    badgeClass: "bg-[#745485]/12 text-[#5B3D6B] border border-[#745485]/25",
    icon: "fa-tags",
    iconBg: "bg-[#745485]/12 text-[#5B3D6B]",
    title: "類型成語複習",
    desc: "自訂主題及教育部主題分門別類，可瀏覽及進行分類快測。",
    statKey: "category",
    statUnit: "題",
    btnText: "開啟分類複習",
    linkClass: "text-[#5B3D6B]"
  }
];

export default {
  id: "lobby",

  init: async function (container) {
    const db = getFirebaseDb();
    const store = window.UserStore;
    let isDestroyed = false;

    container.innerHTML = `
      <div class="space-y-6 animate-fade-in">
        <!-- 統一高度主橫幅（測驗大廳；支援繪本書院／青瓷雅韻即時切換） -->
        <section class="hero-banner-wrap relative overflow-hidden rounded-[26px] border-[1.5px] border-[#E2D5BE] bg-[#FBF6EC] min-h-[256px] sm:h-[296px]">
          <img data-hero-page="lobby" src="${getHeroBannerUrl("lobby")}" alt="成語測驗大廳書架插畫" class="hero-banner-art absolute inset-0 w-full h-full object-cover object-right pointer-events-none" />
          <div class="hero-banner-scrim absolute inset-0 pointer-events-none" style="background: linear-gradient(90deg, rgba(251,246,236,0.96) 0%, rgba(251,246,236,0.89) 44%, rgba(251,246,236,0.16) 68%, rgba(251,246,236,0) 100%);"></div>
          <div class="relative z-10 h-full flex flex-col justify-center p-6 sm:px-9 sm:py-7 max-w-2xl">
            <div class="flex items-center gap-2 mb-2.5">
              <span class="seal-stamp text-xs px-2.5 py-0.5">六大核心單元</span>
              <span class="ui-caption font-bold text-mutedText">全系統題庫 ＆ 自訂個人題庫獨立計算熟練度</span>
            </div>
            <h1 class="font-serif text-2xl sm:text-3xl font-black text-indigoInk leading-snug tracking-wide">
              成語學習與測驗大廳
            </h1>
            <p class="ui-desc text-mutedText mt-2 max-w-lg leading-relaxed">
              從翻轉圖鑑暖身、核心釋義、分級克漏字到情境閱讀與近反義辨析，挑選今天想挑戰的單元即可開練！
            </p>
          </div>
        </section>

        <!-- 乾淨無小圖 3×2 暖彩虹繪本選項卡 -->
        <div id="lobby-slots-grid" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          ${LOBBY_SLOTS.map((slot) => `
            <div
              role="button"
              tabindex="0"
              data-target="${slot.target}"
              data-quick-game="${slot.quickGame || ""}"
              class="lobby-enter-btn group academy-card academy-card-hover p-5 sm:p-6 flex flex-col justify-between border-t-4 ${slot.topBorder} cursor-pointer text-left focus:outline-none focus:ring-2 focus:ring-cinnabar/40"
            >
              <div>
                <div class="flex flex-wrap items-center justify-between gap-2 mb-3.5">
                  <div class="flex items-center gap-2 min-w-0 shrink-0">
                    <span class="w-9 h-9 rounded-xl ${slot.iconBg} flex items-center justify-center text-base shrink-0">
                      <i class="fa-solid ${slot.icon}"></i>
                    </span>
                    <span class="px-2.5 py-0.5 rounded-full ui-caption font-black whitespace-nowrap shrink-0 ${slot.badgeClass}">${slot.badge}</span>
                  </div>
                  <div class="flex flex-wrap items-center justify-end gap-1.5">
                    ${slot.wrongPool ? `<button type="button" id="lobby-wrong-${slot.target}" data-open-wrong-pool="${slot.wrongPool}" title="點擊查看錯題本清單" class="hidden px-2 py-0.5 rounded-full ui-caption font-black whitespace-nowrap shrink-0 bg-rose-100 hover:bg-rose-200 text-cinnabar border border-rose-200 transition cursor-pointer">錯題 0</button>` : ""}
                    <span id="lobby-stat-${slot.target}-${slot.quickGame || "main"}" class="px-2.5 py-0.5 rounded-full ui-caption font-bold whitespace-nowrap shrink-0 bg-paperDark text-indigoInk border border-[#E5D9C4]">0 ${slot.statUnit}</span>
                  </div>
                </div>
                <div class="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <h2 class="font-serif ui-section-title font-black text-indigoInk group-hover:text-cinnabar transition-colors">${slot.title}</h2>
                  ${slot.target !== "flashcard" ? (store?.renderDailyCapPillHtml?.(slot.target, { compact: true }) || "") : ""}
                </div>
                <p class="ui-desc text-mutedText leading-relaxed">${slot.desc}</p>
              </div>
              <div class="mt-5 pt-3.5 border-t border-[#F0E7D8] flex items-center justify-between ui-control font-black ${slot.linkClass}">
                <span>${slot.btnText}</span>
                <i class="fa-solid fa-arrow-right text-xs transition-transform group-hover:translate-x-1"></i>
              </div>
            </div>
          `).join("")}
        </div>
      </div>
    `;

    container.querySelectorAll("[data-open-wrong-pool]").forEach((badgeBtn) => {
      badgeBtn.onclick = (e) => {
        e.stopPropagation();
        window.SoundFX?.playTap?.();
        const pool = badgeBtn.getAttribute("data-open-wrong-pool");
        const curUid = store?.getState?.()?.userId || "50TEST";
        openWrongBookModal({
          uid: curUid,
          db,
          initialPool: pool,
          onChanged: syncWrongBadges
        });
      };
    });

    container.querySelectorAll(".lobby-enter-btn").forEach((btn) => {
      const goTarget = () => {
        const target = btn.getAttribute("data-target");
        const quickGame = btn.getAttribute("data-quick-game");
        if (quickGame) {
          window.__pendingGameLaunch = quickGame;
        }
        if (target) window.location.hash = target;
      };
      btn.onclick = goTarget;
      btn.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          goTarget();
        }
      };
    });

    function syncStats(profile) {
      const p = profile || store?.getState?.()?.profile || {};
      const qStats = p.questionStats || {};
      const pStats = p.practiceStats || {};

      LOBBY_SLOTS.forEach((slot) => {
        if (slot.isPlaceholder) return;
        const el = container.querySelector(`#lobby-stat-${slot.target}-${slot.quickGame || "main"}`);
        if (!el) return;
        const val = slot.usePracticeCount ? Number(pStats[slot.statKey] || 0) : Number(qStats[slot.statKey] || 0);
        el.textContent = `${val} ${slot.statUnit}`;
      });
    }

    function syncWrongBadges(book) {
      if (isDestroyed || !book) return;
      const recCnt = Object.keys(book[POOL_RECOGNITION] || {}).length;
      const clozeCnt = Object.keys(book[POOL_CLOZE] || {}).length;

      LOBBY_SLOTS.forEach((slot) => {
        if (!slot.wrongPool) return;
        const el = container.querySelector(`#lobby-wrong-${slot.target}`);
        if (!el) return;
        const cnt = slot.wrongPool === POOL_CLOZE ? clozeCnt : recCnt;
        el.textContent = slot.wrongPool === POOL_CLOZE ? `填空錯題 ${cnt}` : `認讀錯題 ${cnt}`;
        el.classList.toggle("hidden", cnt === 0);
      });
    }

    syncStats();
    const uid = store?.getState?.()?.userId || "50TEST";
    syncWrongBadges(getCachedWrongBook(uid));
    loadWrongBook(uid, db).then((book) => syncWrongBadges(book)).catch(() => {});

    const unsub = store?.subscribe?.((_evt, snap) => syncStats(snap?.profile));
    this._cleanup = () => {
      isDestroyed = true;
      if (typeof unsub === "function") unsub();
    };
  },

  destroy: function () {
    if (typeof this._cleanup === "function") {
      this._cleanup();
      this._cleanup = null;
    }
  }
};
