// assets/js/router.js
// 成語文豪學院 SPA 路由器：4 大主分頁（不寫死數量）＋ 隱藏商城 ＋ 測驗大廳 8 模組插槽

import { applyTheme, initThemeObserver } from "./themes.js?v=20261208g";
import { ensureAccessReady, syncAuthHeaderButton, openUpgradeGate, LINE_SUPPORT_ID, LINE_SUPPORT_URL } from "./accessGate.js";
import { initTopBarMuteButton } from "./soundFX.js";
import "./learningLog.js";
import {
  resolveGroupsFeatureEnabled,
  getCachedGroupsFeatureState,
  setSandboxPreviewRole
} from "./groupStore.js?v=20261209c";

export const MODULES = [
  // 主導覽分頁（桌機頂部 + 手機底部固定）
  { id: "home", name: "首頁及公告", shortName: "首頁", icon: "fa-house-chimney", path: "../../modules/home/script.js", showInNav: true },
  { id: "lobby", name: "測驗大廳", shortName: "測驗", icon: "fa-graduation-cap", path: "../../modules/lobby/script.js", showInNav: true },
  { id: "games", name: "成語遊戲", shortName: "成語遊戲", icon: "fa-gamepad", path: "../../modules/games/script.js", showInNav: true },
  { id: "cards", name: "卡牌圖鑑", shortName: "卡牌圖鑑", icon: "fa-wand-magic-sparkles", path: "../../modules/cards/script.js", showInNav: true },
  { id: "groups", name: "共學小組", shortName: "小組", icon: "fa-people-group", path: "../../modules/groups/script.js", showInNav: false, featureFlag: "groups" },
  { id: "badges", name: "成就徽章", shortName: "成就徽章", icon: "fa-medal", path: "../../modules/placeholder/script.js", showInNav: false, slotMeta: { num: 9, title: "成就徽章殿堂", desc: "收集學習里程碑與專屬榮譽徽章，敬請期待！" } },
  { id: "profile", name: "個人資料", shortName: "個人", icon: "fa-user-graduate", path: "../../modules/profile/script.js", showInNav: true },

  // 隱藏模組（付費方案／商城，日後開啟改為 showInNav: true 即可）
  { id: "shop", name: "商城與方案", shortName: "商城", icon: "fa-store", path: "../../modules/shop/script.js", showInNav: false },

  // 測驗大廳 8 個獨立子模組插槽
  { id: "meaning", name: "核心釋義選擇", parent: "lobby", path: "../../modules/meaning/script.js", showInNav: false },
  { id: "cloze", name: "情境例句克漏字", parent: "lobby", path: "../../modules/cloze/script.js", showInNav: false },
  { id: "synant", name: "近反義成語辨析", parent: "lobby", path: "../../modules/synant/script.js", showInNav: false },
  { id: "reading", name: "成語閱讀測驗", parent: "lobby", path: "../../modules/reading/script.js", showInNav: false },
  { id: "category", name: "類型成語複習", parent: "lobby", path: "../../modules/category/script.js", showInNav: false },
  { id: "flashcard", name: "成語翻轉圖鑑", parent: "lobby", path: "../../modules/flashcard/script.js", showInNav: false },
  { id: "slot7", name: "新功能籌備中", parent: "lobby", path: "../../modules/placeholder/script.js", showInNav: false, slotMeta: { num: 7, title: "新單元籌備中", desc: "更多成語互動練習即將推出，敬請期待！" } },
  { id: "slot8", name: "綜合素養模擬考", parent: "lobby", path: "../../modules/placeholder/script.js", showInNav: false, slotMeta: { num: 8, title: "綜合素養模擬考", desc: "跨級限時綜合檢定與成績單功能籌備中，敬請期待！" } }
];

let currentModule = null;
let accessGateReady = false;

function syncCurrentTheme(root = document) {
  const themeId = window.UserStore?.getTheme?.() || localStorage.getItem("chtidiom_active_theme") || "academy";
  applyTheme(themeId, root);
}

function isModuleVisibleInNav(mod) {
  if (!mod) return false;
  if (mod.featureFlag === "groups") {
    return Boolean(getCachedGroupsFeatureState().showNavTeaser);
  }
  return Boolean(mod.showInNav);
}

function isModuleLocked(mod) {
  if (!mod) return false;
  if (mod.featureFlag === "groups") {
    return !getCachedGroupsFeatureState().enabled;
  }
  return false;
}

function openGroupsLockedModal() {
  document.getElementById("cht-groups-locked-modal")?.remove();
  const st = getCachedGroupsFeatureState();
  const canPreviewRestore = Boolean(st.localDev || st.localOptIn);

  const modal = document.createElement("div");
  modal.id = "cht-groups-locked-modal";
  modal.className = "fixed inset-0 z-[140] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-fade-in";
  modal.innerHTML = `
    <div class="w-full max-w-lg max-h-[90dvh] overflow-y-auto bg-[#FFFDF9] rounded-3xl border-2 border-[#E5D9C4] shadow-2xl p-5 sm:p-7 space-y-5 my-auto">
      <div class="flex items-start justify-between gap-3">
        <div class="space-y-1">
          <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-stone-200 text-stone-700 text-[11px] font-black">
            <i class="fa-solid fa-lock"></i> 共學小組方案專屬（尚未開通）
          </span>
          <h3 class="font-serif font-black text-xl sm:text-2xl text-indigoInk">共學小組・揪團一起衝成語！</h3>
          <p class="text-xs sm:text-sm text-mutedText leading-relaxed">
            專為班級、好友與手足打造的互動共學空間，讓孩子在良性競爭與互相加油中主動練習：
          </p>
        </div>
        <button type="button" id="grp-lock-close" class="w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 text-mutedText flex items-center justify-center shrink-0 cursor-pointer">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
        <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-3">
          <div class="font-black text-indigoInk">🏆 週榜・月榜與共同目標</div>
          <div class="text-mutedText mt-0.5">每週／每月重新排名，全組答題集氣達標全員領點數！</div>
        </div>
        <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-3">
          <div class="font-black text-indigoInk">📣 互送加油賺點數</div>
          <div class="text-mutedText mt-0.5">每日互送預設加油貼圖，送與收都能賺點數、零自由聊天最安心。</div>
        </div>
        <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-3">
          <div class="font-black text-indigoInk">⚡ 每日同卷 ＆ 老師小考題庫</div>
          <div class="text-mutedText mt-0.5">每天全組挑戰同一份 10 題成語卷，另有全組高頻錯題榜與 A4 複習單。</div>
        </div>
        <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-3">
          <div class="font-black text-indigoInk">🃏 卡牌交易中心 ＆ 缺卡許願池</div>
          <div class="text-mutedText mt-0.5">用多餘重複卡跟夥伴公平換卡，永遠保留最後 1 張圖鑑！</div>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-stone-200">
        ${canPreviewRestore ? `
          <button type="button" id="grp-lock-preview-unlock" class="mr-auto px-3 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-xs font-black cursor-pointer">
            🧪 切回本機預覽（解鎖）
          </button>
        ` : ""}
        <button type="button" id="grp-lock-login" class="px-4 py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-300 text-indigoInk text-xs font-black cursor-pointer">
          <i class="fa-solid fa-key mr-1"></i>已有序號・登入
        </button>
        <a href="${LINE_SUPPORT_URL}" target="_blank" rel="noopener noreferrer" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black btn-storybook inline-flex items-center gap-1.5">
          <i class="fa-brands fa-line text-sm"></i> LINE 洽詢開通（${LINE_SUPPORT_ID}）
        </a>
      </div>
    </div>
  `;

  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.remove();
  });
  modal.querySelector("#grp-lock-close").onclick = () => modal.remove();
  modal.querySelector("#grp-lock-login").onclick = () => {
    modal.remove();
    openUpgradeGate?.("group_feature");
  };
  modal.querySelector("#grp-lock-preview-unlock")?.addEventListener("click", async () => {
    modal.remove();
    setSandboxPreviewRole("admin");
    await resolveGroupsFeatureEnabled().catch(() => {});
    renderNav();
    navigateTo("groups");
  });
  document.body.appendChild(modal);
}

function renderNav() {
  const desktopNav = document.getElementById("desktop-nav-menu");
  const mobileNav = document.getElementById("mobile-nav-menu");
  const navModules = MODULES.filter((m) => isModuleVisibleInNav(m));

  if (desktopNav) {
    desktopNav.innerHTML = navModules.map((mod) => {
      const locked = isModuleLocked(mod);
      return `
      <button type="button" class="desktop-nav-btn flex items-center gap-1 xl:gap-1.5 text-[13px] xl:text-sm whitespace-nowrap cursor-pointer ${locked ? "opacity-55 !text-stone-400 hover:!text-stone-500" : ""}" data-id="${mod.id}" data-locked="${locked ? "true" : "false"}" ${locked ? `title="共學小組方案專屬（未開通），點擊查看功能介紹"` : ""}>
        <i class="fa-solid ${mod.icon} text-xs opacity-80"></i>
        <span class="hidden lg:inline">${mod.name}</span>
        <span class="lg:hidden">${mod.shortName || mod.name}</span>
        ${locked ? `<i class="fa-solid fa-lock text-[10px] opacity-80" aria-label="未開通"></i>` : ""}
      </button>
    `;
    }).join("");

    desktopNav.onclick = (e) => {
      const btn = e.target.closest(".desktop-nav-btn");
      if (!btn) return;
      if (btn.getAttribute("data-locked") === "true") {
        window.SoundFX?.playTap?.();
        openGroupsLockedModal();
        return;
      }
      navigateTo(btn.getAttribute("data-id"));
    };
  }

  if (mobileNav) {
    mobileNav.innerHTML = navModules.map((mod) => {
      const locked = isModuleLocked(mod);
      return `
      <button type="button" class="mobile-nav-btn flex-1 flex flex-col items-center justify-center py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${locked ? "opacity-55 text-stone-400" : "text-mutedText"}" data-id="${mod.id}" data-locked="${locked ? "true" : "false"}">
        <span class="relative inline-flex">
          <i class="fa-solid ${mod.icon} text-base mb-0.5"></i>
          ${locked ? `<i class="fa-solid fa-lock text-[8px] absolute -top-1 -right-2 text-stone-400"></i>` : ""}
        </span>
        <span>${mod.shortName || mod.name}</span>
      </button>
    `;
    }).join("");

    mobileNav.onclick = (e) => {
      const btn = e.target.closest(".mobile-nav-btn");
      if (!btn) return;
      if (btn.getAttribute("data-locked") === "true") {
        window.SoundFX?.playTap?.();
        openGroupsLockedModal();
        return;
      }
      navigateTo(btn.getAttribute("data-id"));
    };
  }
}

window.refreshGroupNavState = async () => {
  await resolveGroupsFeatureEnabled().catch(() => {});
  renderNav();
  const curHash = window.location.hash.replace("#", "") || "home";
  updateNavActiveState(curHash);
};

function navigateTo(moduleId) {
  if (!moduleId) return;
  const targetHash = `#${moduleId}`;
  if (window.location.hash !== targetHash) {
    window.location.hash = moduleId;
  } else {
    loadModule(moduleId);
  }
}

function updateNavActiveState(activeId) {
  const mod = MODULES.find((m) => m.id === activeId);
  const highlightId = mod?.parent || activeId;

  document.querySelectorAll(".desktop-nav-btn").forEach((btn) => {
    const isAct = btn.getAttribute("data-id") === highlightId;
    btn.classList.toggle("is-active", isAct);
  });

  document.querySelectorAll(".mobile-nav-btn").forEach((btn) => {
    const isAct = btn.getAttribute("data-id") === highlightId;
    btn.classList.toggle("text-cinnabar", isAct);
    btn.classList.toggle("bg-amber-50/90", isAct);
    btn.classList.toggle("text-mutedText", !isAct);
  });
}

const PAGE_BOOT_TS = Date.now();

async function loadModule(rawId) {
  let moduleId = MODULES.some((m) => m.id === rawId) ? rawId : "home";
  let modConfig = MODULES.find((m) => m.id === moduleId);
  if (modConfig && isModuleLocked(modConfig)) {
    openGroupsLockedModal();
    moduleId = "home";
    modConfig = MODULES.find((m) => m.id === "home");
    if (window.location.hash !== "#home") window.location.hash = "home";
  }
  const container = document.getElementById("app-view");
  if (!container || !modConfig) return;

  if (currentModule && typeof currentModule.destroy === "function") {
    try {
      currentModule.destroy();
    } catch {}
  }

  container.innerHTML = `
    <div class="flex flex-col items-center justify-center py-20 text-mutedText">
      <div class="w-9 h-9 border-4 border-stone-200 border-t-indigoInk rounded-full animate-spin mb-3"></div>
      <p class="text-sm font-bold">正在開啟「${modConfig.name}」...</p>
    </div>
  `;

  try {
    const modExports = await import(`${modConfig.path}?v=${PAGE_BOOT_TS}`);
    currentModule = modExports.default;
    if (currentModule && typeof currentModule.init === "function") {
      await currentModule.init(container, { moduleConfig: modConfig });
    }
    window.UserStore?.refreshDOM?.();
    syncCurrentTheme(container);
    syncAuthHeaderButton();
    updateNavActiveState(moduleId);
    window.scrollTo({ top: 0, behavior: "instant" });
  } catch (err) {
    console.error(`[Router] 載入模組失敗 [${moduleId}]:`, err);
    container.innerHTML = `
      <div class="academy-card p-8 text-center space-y-3 my-8">
        <i class="fa-solid fa-triangle-exclamation text-3xl text-cinnabar"></i>
        <h3 class="font-serif font-black text-lg text-indigoInk">頁面載入發生異常</h3>
        <p class="text-xs text-mutedText">網站剛完成版本更新或網路連線暫時中斷，請點擊下方按鈕重新整理頁面。</p>
        <div class="flex items-center justify-center gap-2.5 pt-1">
          <button type="button" onclick="window.location.reload()" class="px-4 py-2 rounded-xl bg-cinnabar text-white text-xs font-black cursor-pointer">重新整理頁面</button>
          <button type="button" onclick="window.location.hash='home'" class="px-4 py-2 rounded-xl bg-indigoInk text-white text-xs font-bold cursor-pointer">回到首頁</button>
        </div>
      </div>
    `;
  }
}

async function initRouter() {
  renderNav();
  initTopBarMuteButton();
  syncCurrentTheme(document);
  initThemeObserver();

  await ensureAccessReady();
  accessGateReady = true;

  await resolveGroupsFeatureEnabled().catch(() => {});
  renderNav();

  if (window.UserStore?.subscribe) {
    window.UserStore.subscribe(async (ev) => {
      if (ev === "user:switched" || ev === "profile:synced") {
        await resolveGroupsFeatureEnabled().catch(() => {});
        renderNav();
        const curHash = window.location.hash.replace("#", "") || "home";
        updateNavActiveState(curHash);
      }
    });
  }

  const initialHash = window.location.hash.replace("#", "") || "home";
  loadModule(initialHash);
}

window.reloadCurrentModule = () => {
  const hash = window.location.hash.replace("#", "") || "home";
  loadModule(hash);
};

window.addEventListener("hashchange", () => {
  if (!accessGateReady) return;
  const hash = window.location.hash.replace("#", "") || "home";
  loadModule(hash);
});

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initRouter);
} else {
  initRouter();
}
