// assets/js/themes.js
// 主題系統管理器：預設「宣紙書院古風」，保留未來多主題擴充接口

export const THEME_CATALOG = [
  {
    id: "academy",
    name: "宣紙書院（預設）",
    desc: "溫潤宣紙、墨靛藍與硃砂紅，專為國語文素養打造的經典書院風格。",
    swatches: ["#FAF8F5", "#1E3A5F", "#C84B31", "#D97706"],
    enabled: true
  },
  {
    id: "celadon",
    name: "青瓷雅韻",
    desc: "清新淡雅的宋代青瓷色調，長時間閱讀更舒緩。",
    swatches: ["#F4F8F6", "#174B45", "#B84A39", "#CA8A04"],
    enabled: true
  },
  {
    id: "future_ink",
    name: "水墨夜讀",
    desc: "深色書房護眼配色，敬請期待。",
    swatches: ["#0F172A", "#38BDF8", "#F59E0B", "#1E293B"],
    enabled: false
  }
];

export const DEFAULT_THEME_ID = "academy";

export function isValidTheme(themeId) {
  const clean = String(themeId || "").trim();
  const found = THEME_CATALOG.find((t) => t.id === clean && t.enabled);
  return Boolean(found);
}

export function applyTheme(themeId = DEFAULT_THEME_ID, _root = document) {
  const safeId = isValidTheme(themeId) ? themeId : DEFAULT_THEME_ID;
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset.theme = safeId;
  }
  try {
    localStorage.setItem("chtidiom_active_theme", safeId);
  } catch {}
  return safeId;
}

export function initThemeObserver() {
  // 預留給未來主題文案動態覆寫（比照 GEPT ThemeManager 接口）
}

if (typeof window !== "undefined") {
  window.ThemeManager = {
    THEME_CATALOG,
    DEFAULT_THEME_ID,
    isValidTheme,
    applyTheme
  };
  window.applyTheme = applyTheme;
}
