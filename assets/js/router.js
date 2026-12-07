// assets/js/router.js
// 成語文豪學院 SPA 路由器：4 大主分頁（不寫死數量）＋ 隱藏商城 ＋ 測驗大廳 8 模組插槽

import { applyTheme, initThemeObserver } from "./themes.js?v=20261208g";
import { ensureAccessReady, syncAuthHeaderButton } from "./accessGate.js";
import { initTopBarMuteButton } from "./soundFX.js";
import "./learningLog.js";
import { resolveGroupsFeatureEnabled, getCachedGroupsFeatureState } from "./groupStore.js?v=20261208g2";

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

function isModuleFeatureEnabled(mod) {
  if (!mod) return false;
  if (mod.featureFlag === "groups") {
    return Boolean(getCachedGroupsFeatureState().enabled);
  }
  return true;
}

function renderNav() {
  const desktopNav = document.getElementById("desktop-nav-menu");
  const mobileNav = document.getElementById("mobile-nav-menu");
  const navModules = MODULES.filter((m) => (m.showInNav || m.featureFlag === "groups") && isModuleFeatureEnabled(m));

  if (desktopNav) {
    desktopNav.innerHTML = navModules.map((mod) => `
      <button type="button" class="desktop-nav-btn flex items-center gap-1.5 text-sm whitespace-nowrap cursor-pointer" data-id="${mod.id}">
        <i class="fa-solid ${mod.icon} text-xs opacity-80"></i>
        <span>${mod.name}</span>
      </button>
    `).join("");

    desktopNav.onclick = (e) => {
      const btn = e.target.closest(".desktop-nav-btn");
      if (!btn) return;
      navigateTo(btn.getAttribute("data-id"));
    };
  }

  if (mobileNav) {
    mobileNav.innerHTML = navModules.map((mod) => `
      <button type="button" class="mobile-nav-btn flex-1 flex flex-col items-center justify-center py-1 rounded-xl text-[11px] font-bold text-mutedText transition-all cursor-pointer" data-id="${mod.id}">
        <i class="fa-solid ${mod.icon} text-base mb-0.5"></i>
        <span>${mod.shortName || mod.name}</span>
      </button>
    `).join("");

    mobileNav.onclick = (e) => {
      const btn = e.target.closest(".mobile-nav-btn");
      if (!btn) return;
      navigateTo(btn.getAttribute("data-id"));
    };
  }
}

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
  if (modConfig && !isModuleFeatureEnabled(modConfig)) {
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
