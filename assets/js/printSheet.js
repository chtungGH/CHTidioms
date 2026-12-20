// assets/js/printSheet.js
// A4 紙本純成語清單列印引擎（嚴格遵守：無論任何情境絕不輸出解釋與例句，僅輸出成語目錄與檢核資訊）

import { escapeHtml } from "./firebaseConfig.js";

function formatTodayStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}/${m}/${d}`;
}

/**
 * 產生標準 A4 直式成語清單列印 HTML（純成語目錄，絕不含解釋與例句）
 * @param {object} opts
 * @param {string} opts.title - 清單主標題（例：「我的錯題本・成語清單」）
 * @param {string} [opts.subtitle] - 副標題說明
 * @param {string} [opts.userId] - 學員序號／顯示名稱
 * @param {Array<{ idiom: string, levelLabel?: string, statusText?: string }>} [opts.items] - 單一成語列表
 * @param {Array<{ heading: string, items: Array<{ idiom: string, levelLabel?: string, statusText?: string }> }>} [opts.sections] - 多分區成語列表（如：認讀錯題＋填空錯題同頁輸出）
 */
export function buildIdiomListPrintHtml({
  title = "成語清單",
  subtitle = "",
  userId = "",
  items = [],
  sections = null
} = {}) {
  const sanitizeList = (list) => (Array.isArray(list) ? list : [])
    .map((it) => ({
      idiom: String(it?.idiom || "").trim(),
      levelLabel: String(it?.levelLabel || "").trim(),
      statusText: String(it?.statusText || "").trim()
    }))
    .filter((it) => it.idiom);

  const renderGridRows = (list) => list.map((it, idx) => `
    <div class="idiom-cell">
      <div class="cell-left">
        <span class="idx">${idx + 1}.</span>
        <span class="idiom-text">${escapeHtml(it.idiom)}</span>
      </div>
      <div class="cell-right">
        ${it.levelLabel ? `<span class="tag-level">${escapeHtml(it.levelLabel)}</span>` : ""}
        ${it.statusText ? `<span class="tag-status">${escapeHtml(it.statusText)}</span>` : ""}
        <span class="check-box" aria-hidden="true"></span>
      </div>
    </div>
  `).join("");

  const cleanSections = Array.isArray(sections)
    ? sections
        .map((sec) => ({
          heading: String(sec?.heading || "").trim(),
          items: sanitizeList(sec?.items)
        }))
        .filter((sec) => sec.items.length > 0)
    : [];

  const cleanItems = cleanSections.length > 0 ? [] : sanitizeList(items);
  const totalCount = cleanSections.length > 0
    ? cleanSections.reduce((sum, sec) => sum + sec.items.length, 0)
    : cleanItems.length;

  const today = formatTodayStr();
  const mainBodyHtml = cleanSections.length > 0
    ? cleanSections.map((sec) => `
        <section class="print-section">
          ${sec.heading ? `<h2 class="section-heading">${escapeHtml(sec.heading)}<span>共 ${sec.items.length} 則</span></h2>` : ""}
          <div class="idiom-grid">
            ${renderGridRows(sec.items)}
          </div>
        </section>
      `).join("")
    : `<main class="idiom-grid">${renderGridRows(cleanItems)}</main>`;

  return `<!DOCTYPE html>
<html lang="zh-TW">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}｜智柏數位教育・成語文豪學院</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 12mm 14mm 14mm 14mm;
    }

    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #1c1917;
      font-family: "Noto Sans TC", "Microsoft JhengHei", "PingFang TC", sans-serif;
    }

    .sheet {
      width: 100%;
      max-width: 182mm;
      margin: 0 auto;
    }

    .sheet-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
      padding-bottom: 8px;
      border-bottom: 2px solid #23374d;
      margin-bottom: 10px;
    }

    .brand-row {
      display: flex;
      align-items: center;
      gap: 7px;
      margin-bottom: 4px;
    }

    .seal {
      display: inline-block;
      border: 1.5px solid #b4422b;
      color: #b4422b;
      font-family: "Noto Serif TC", "DFKai-SB", "BiauKai", serif;
      font-weight: 900;
      font-size: 11px;
      padding: 1px 5px;
      border-radius: 3px;
      letter-spacing: 0.08em;
    }

    .brand-name {
      font-size: 11px;
      font-weight: 700;
      color: #57534e;
      letter-spacing: 0.04em;
    }

    h1 {
      margin: 0;
      font-family: "Noto Serif TC", "DFKai-SB", "BiauKai", serif;
      font-size: 20px;
      font-weight: 900;
      color: #18283b;
      letter-spacing: 0.04em;
      line-height: 1.25;
    }

    .subtitle {
      margin: 3px 0 0 0;
      font-size: 11px;
      color: #57534e;
    }

    .meta-box {
      text-align: right;
      font-size: 11px;
      color: #44403c;
      line-height: 1.7;
      white-space: nowrap;
    }

    .meta-line strong {
      color: #18283b;
    }

    .legend-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10.5px;
      color: #57534e;
      background: #f8f6f2;
      border: 1px solid #d6d3d1;
      border-radius: 6px;
      padding: 5px 10px;
      margin-bottom: 10px;
    }

    .print-section + .print-section {
      margin-top: 14px;
    }

    .section-heading {
      margin: 0 0 7px 0;
      padding: 4px 9px;
      background: #f5f2ec;
      border-left: 3.5px solid #23374d;
      border-radius: 4px;
      font-family: "Noto Serif TC", "DFKai-SB", "BiauKai", serif;
      font-size: 13px;
      font-weight: 900;
      color: #18283b;
      display: flex;
      justify-content: space-between;
      align-items: center;
      break-after: avoid;
      page-break-after: avoid;
    }

    .section-heading span {
      font-family: "Noto Sans TC", sans-serif;
      font-size: 10.5px;
      font-weight: 700;
      color: #57534e;
    }

    .idiom-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px 12px;
    }

    .idiom-cell {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 7px 9px;
      border: 1px solid #d6d3d1;
      border-radius: 6px;
      background: #ffffff;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .cell-left {
      display: flex;
      align-items: baseline;
      gap: 6px;
      min-width: 0;
    }

    .idx {
      font-size: 11px;
      font-weight: 700;
      color: #78716c;
      min-width: 22px;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }

    .idiom-text {
      font-family: "Noto Serif TC", "DFKai-SB", "BiauKai", serif;
      font-size: 15.5px;
      font-weight: 900;
      color: #111827;
      letter-spacing: 0.08em;
    }

    .cell-right {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-shrink: 0;
    }

    .tag-level {
      font-size: 10px;
      font-weight: 700;
      color: #374151;
      border: 1px solid #d1d5db;
      background: #f9fafb;
      padding: 1px 5px;
      border-radius: 4px;
    }

    .tag-status {
      font-size: 10px;
      font-weight: 700;
      color: #57534e;
      padding: 1px 4px;
    }

    .check-box {
      display: inline-block;
      width: 13px;
      height: 13px;
      border: 1.4px solid #57534e;
      border-radius: 2.5px;
      margin-left: 2px;
    }

    .sheet-footer {
      margin-top: 14px;
      padding-top: 7px;
      border-top: 1px dashed #a8a29e;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10px;
      color: #78716c;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <header class="sheet-header">
      <div>
        <div class="brand-row">
          <span class="seal">文豪</span>
          <span class="brand-name">智柏數位教育｜成語文豪學院｜A4 學習檢核清單</span>
        </div>
        <h1>${escapeHtml(title)}</h1>
        ${subtitle ? `<p class="subtitle">${escapeHtml(subtitle)}</p>` : ""}
      </div>
      <div class="meta-box">
        <div class="meta-line">學員：<strong>${escapeHtml(userId || "____________")}</strong></div>
        <div class="meta-line">列印日期：${escapeHtml(today)}　共 <strong>${totalCount}</strong> 則</div>
      </div>
    </header>

    <div class="legend-bar">
      <span>純成語目錄（不含解釋與例句），可搭配口頭造句、默寫或複習檢核使用。</span>
      <span>右側方格 □ 可作為已複習打勾紀錄</span>
    </div>

    ${mainBodyHtml}

    <footer class="sheet-footer">
      <span>智柏數位教育｜成語文豪學院｜本清單僅供個人學習複習，未經授權請勿轉載</span>
      <span>詳解與分級例句請至線上平台查閱</span>
    </footer>
  </div>
</body>
</html>`;
}

/**
 * 透過隱藏 iframe 觸發原生 A4 列印對話框（不受瀏覽器彈出視窗封鎖影響）
 */
export function printIdiomListA4(options = {}) {
  const hasSections = Array.isArray(options.sections)
    && options.sections.some((sec) => Array.isArray(sec?.items) && sec.items.some((it) => String(it?.idiom || "").trim()));
  const items = Array.isArray(options.items) ? options.items.filter((it) => String(it?.idiom || "").trim()) : [];
  if (!hasSections && items.length === 0) {
    window.showToast?.("目前清單沒有成語可供列印！", "warn");
    return false;
  }

  const html = buildIdiomListPrintHtml(hasSections ? options : { ...options, items });
  const prevFrame = document.getElementById("chtidiom-a4-print-frame");
  if (prevFrame) prevFrame.remove();

  const iframe = document.createElement("iframe");
  iframe.id = "chtidiom-a4-print-frame";
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";

  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    window.showToast?.("無法建立列印檢視，請改用瀏覽器列印功能。", "error");
    return false;
  }

  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    const win = iframe.contentWindow;
    if (!win) {
      iframe.remove();
      return;
    }
    const cleanup = () => {
      setTimeout(() => {
        if (iframe.parentNode) iframe.remove();
      }, 400);
    };
    win.addEventListener("afterprint", cleanup, { once: true });
    win.focus();
    win.print();
    // 保底清理（避免部分瀏覽器未觸發 afterprint）
    setTimeout(() => {
      if (iframe.parentNode) iframe.remove();
    }, 60000);
  };

  iframe.onload = () => setTimeout(triggerPrint, 120);
  doc.open();
  doc.write(html);
  doc.close();
  // 若部分環境未觸發 onload 的保底觸發
  setTimeout(triggerPrint, 350);
  return true;
}
