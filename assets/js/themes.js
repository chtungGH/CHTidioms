// assets/js/themes.js
// 主題系統管理器：三套完整視覺風格一鍵切換（「繪本書院・橘貓書僮」／「青瓷雅韻・成熟文創」／「粉櫻花語・優雅柔和」，含 5 大橫幅動態連動）

export const THEME_CATALOG = [
  {
    id: "academy",
    name: "繪本書院（橘貓書僮）",
    shortName: "繪本書院",
    pillName: "繪本",
    desc: "暖米白宣紙與手繪橘貓書僮橫幅，親切活潑，最適合國小生使用。",
    swatches: ["#FBF7EE", "#23374D", "#C8533B", "#D9922B"],
    enabled: true
  },
  {
    id: "celadon",
    name: "青瓷雅韻（成熟文創）",
    shortName: "青瓷雅韻",
    pillName: "青瓷",
    desc: "宋代淡青宣紙與無字水墨書齋橫幅，沉靜俐落，適合高年級、國高中生與成人。",
    swatches: ["#F2F6F3", "#173B36", "#1D5C53", "#A94438"],
    enabled: true
  },
  {
    id: "sakura",
    name: "粉櫻花語（優雅柔和）",
    shortName: "粉櫻花語",
    pillName: "粉櫻",
    desc: "淡櫻粉霧與日系水彩花窗橫幅，柔美舒心，適合喜愛優雅氣質風格的讀者。",
    swatches: ["#FDF6F7", "#4A2535", "#B5536B", "#C79248"],
    enabled: true
  }
];

export const DEFAULT_THEME_ID = "academy";

export function isValidTheme(themeId) {
  const clean = String(themeId || "").trim();
  const found = THEME_CATALOG.find((t) => t.id === clean && t.enabled);
  return Boolean(found);
}

export function getActiveThemeId() {
  if (typeof document !== "undefined") {
    const cur = document.documentElement?.dataset?.theme;
    if (isValidTheme(cur)) return cur;
  }
  try {
    const saved = localStorage.getItem("chtidiom_active_theme");
    if (isValidTheme(saved)) return saved;
  } catch {}
  return DEFAULT_THEME_ID;
}

/**
 * 依目前主題回傳對應的 5 大主分頁橫幅圖片路徑
 */
export function getHeroBannerUrl(pageKey, themeId = getActiveThemeId()) {
  const safeTheme = isValidTheme(themeId) ? themeId : DEFAULT_THEME_ID;
  const mappedPage = pageKey === "groups" ? "lobby" : pageKey;
  const safePage = ["home", "lobby", "games", "cards", "profile"].includes(mappedPage) ? mappedPage : "home";
  const folder =
    safeTheme === "celadon"
      ? "celadon"
      : safeTheme === "sakura"
      ? "sakura"
      : "storybook";
  const ver =
    safeTheme === "sakura"
      ? "20261207c"
      : safeTheme === "celadon"
      ? "20261207a"
      : "20261206c";
  return `./assets/img/${folder}/hero-${safePage}.jpg?v=${ver}`;
}

export function syncHeroBannerImages(themeId = getActiveThemeId(), root = document) {
  if (!root || typeof root.querySelectorAll !== "function") return;
  const safeId = isValidTheme(themeId) ? themeId : DEFAULT_THEME_ID;
  root.querySelectorAll("img[data-hero-page]").forEach((img) => {
    const pageKey = img.getAttribute("data-hero-page");
    if (!pageKey) return;
    const nextUrl = getHeroBannerUrl(pageKey, safeId);
    if (img.getAttribute("src") !== nextUrl) {
      img.setAttribute("src", nextUrl);
    }
  });
}

export function syncTopThemeButtonUI(themeId = getActiveThemeId()) {
  if (typeof document === "undefined") return;
  const safeId = isValidTheme(themeId) ? themeId : DEFAULT_THEME_ID;
  const meta = THEME_CATALOG.find((t) => t.id === safeId) || THEME_CATALOG[0];
  const label = document.getElementById("top-theme-label");
  if (label && meta) {
    label.textContent = meta.shortName;
  }
  document.querySelectorAll("[data-top-theme-pick]").forEach((btn) => {
    const val = btn.getAttribute("data-top-theme-pick");
    const active = val === safeId;
    btn.setAttribute("aria-pressed", active ? "true" : "false");
    btn.classList.toggle("is-active", active);
  });
}

export function applyTheme(themeId = DEFAULT_THEME_ID, root = document) {
  const safeId = isValidTheme(themeId) ? themeId : DEFAULT_THEME_ID;
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset.theme = safeId;
  }
  try {
    localStorage.setItem("chtidiom_active_theme", safeId);
  } catch {}
  syncHeroBannerImages(safeId, document);
  if (root && root !== document) {
    syncHeroBannerImages(safeId, root);
  }
  syncTopThemeButtonUI(safeId);
  return safeId;
}

export function initThemeObserver() {
  syncHeroBannerImages(getActiveThemeId(), document);
  syncTopThemeButtonUI(getActiveThemeId());
}

if (typeof window !== "undefined") {
  window.ThemeManager = {
    THEME_CATALOG,
    DEFAULT_THEME_ID,
    isValidTheme,
    getActiveThemeId,
    getHeroBannerUrl,
    syncHeroBannerImages,
    syncTopThemeButtonUI,
    applyTheme
  };
  window.applyTheme = applyTheme;
}
