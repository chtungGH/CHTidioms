// assets/js/groupReport.js
// 老師／組長專用：小組學習成果匯出（Excel 相容 UTF-8 BOM CSV 下載 ＋ 隱藏 iframe A4 列印報表）
// 嚴格遵守規則：報表中所有成語清單絕不輸出解釋與例句

import { escapeHtml } from "./firebaseConfig.js";
import { getTaipeiTodayKey, getTaipeiWeekKey, getTaipeiMonthKey } from "./groupStore.js?v=20261209c";

function csvCell(val) {
  const s = String(val ?? "").replace(/"/g, '""');
  return `"${s}"`;
}

function calcAccuracy(correct, answered) {
  const a = Number(answered || 0);
  if (a <= 0) return "0%";
  return `${Math.round((Number(correct || 0) / a) * 100)}%`;
}

/**
 * 匯出小組學習成果 CSV（含本週、本月統計與各份小組試題庫最高分）
 */
export function exportGroupCsv({
  group,
  weekKey = getTaipeiWeekKey(),
  monthKey = getTaipeiMonthKey()
} = {}) {
  if (!group) return false;
  const meta = group.meta || {};
  const members = Object.values(group.members || {}).sort((a, b) => {
    if (a.role === "leader") return -1;
    if (b.role === "leader") return 1;
    return Number(a.joinedAt || 0) - Number(b.joinedAt || 0);
  });

  const wkByMem = group.stats?.weekly?.[weekKey]?.byMember || {};
  const moByMem = group.stats?.monthly?.[monthKey]?.byMember || {};
  const quizzes = Object.values(group.quizzes || {}).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));

  const headers = [
    "組員姓名",
    "學員序號",
    "身分",
    `本週答題數(${weekKey})`,
    "本週答對數",
    "本週正確率",
    "本週點數",
    `本月答題數(${monthKey})`,
    "本月答對數",
    "本月正確率",
    "本月點數",
    ...quizzes.map((q) => `小考:${q.title}(最高分)`)
  ];

  const rows = members.map((m) => {
    const wk = wkByMem[m.uid] || {};
    const mo = moByMem[m.uid] || {};
    return [
      m.name || m.uid,
      m.uid,
      m.role === "admin" ? "管理人" : (m.role === "teacher" || m.role === "leader" ? "老師" : "組員"),
      Number(wk.answered || 0),
      Number(wk.correct || 0),
      calcAccuracy(wk.correct, wk.answered),
      Number(wk.points || 0),
      Number(mo.answered || 0),
      Number(mo.correct || 0),
      calcAccuracy(mo.correct, mo.answered),
      Number(mo.points || 0),
      ...quizzes.map((q) => {
        const r = q.results?.[m.uid];
        return r ? `${r.bestScore}分(${r.attempts || 1}次)` : "未作答";
      })
    ];
  });

  const csvBody = [
    headers.map(csvCell).join(","),
    ...rows.map((r) => r.map(csvCell).join(","))
  ].join("\r\n");

  const blob = new Blob([`\uFEFF${csvBody}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeName = String(meta.name || "共學小組").replace(/[\\/:*?"<>|]/g, "_");
  a.href = url;
  a.download = `小組學習成果_${safeName}_${getTaipeiTodayKey()}.csv`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 500);
  return true;
}

/**
 * 透過隱藏 iframe 列印 A4 小組學習成果報表（絕不含任何成語解釋與例句）
 */
export function printGroupReportA4({
  group,
  weekKey = getTaipeiWeekKey(),
  monthKey = getTaipeiMonthKey(),
  idiomMap = new Map()
} = {}) {
  if (!group) return false;
  const meta = group.meta || {};
  const today = getTaipeiTodayKey();
  const members = Object.values(group.members || {});
  const wkNode = group.stats?.weekly?.[weekKey] || {};
  const moNode = group.stats?.monthly?.[monthKey] || {};
  const wkByMem = wkNode.byMember || {};
  const moByMem = moNode.byMember || {};
  const quizzes = Object.values(group.quizzes || {}).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));

  const ranked = [...members].sort((a, b) => {
    const ba = Number(wkByMem[a.uid]?.answered || 0);
    const bb = Number(wkByMem[b.uid]?.answered || 0);
    if (bb !== ba) return bb - ba;
    return Number(wkByMem[b.uid]?.correct || 0) - Number(wkByMem[a.uid]?.correct || 0);
  });

  const wrongEntries = Object.entries(wkNode.wrongCounts || {})
    .map(([id, cnt]) => {
      const rec = idiomMap.get(id);
      return { id, cnt: Number(cnt || 0), idiom: rec?.Cidioms || id };
    })
    .filter((x) => x.cnt > 0 && x.idiom)
    .sort((a, b) => b.cnt - a.cnt)
    .slice(0, 10);

  const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head>
<meta charset="UTF-8" />
<title>小組學習成果報表 - ${escapeHtml(meta.name || "共學小組")}</title>
<style>
  @page { size: A4 portrait; margin: 14mm; }
  body { font-family: "Noto Sans TC", "Microsoft JhengHei", sans-serif; color: #1f2937; margin: 0; font-size: 12px; line-height: 1.5; }
  h1 { font-size: 20px; margin: 0 0 4px 0; color: #1e293b; }
  .sub { color: #64748b; font-size: 11px; margin-bottom: 12px; border-bottom: 2px solid #cbd5e1; padding-bottom: 8px; display: flex; justify-content: space-between; }
  h2 { font-size: 14px; margin: 16px 0 8px 0; color: #1e293b; border-left: 4px solid #0f766e; padding-left: 8px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background: #f1f5f9; font-weight: 700; }
  .num { text-align: center; }
  .wrong-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px 14px; }
  .wrong-item { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px dashed #cbd5e1; padding: 4px 2px; }
  .box { display: inline-block; width: 12px; height: 12px; border: 1.5px solid #475569; margin-left: 8px; vertical-align: middle; }
</style>
</head>
<body>
  <h1>${escapeHtml(meta.name || "共學小組")} — 小組學習成果報表</h1>
  <div class="sub">
    <span>邀請碼：${escapeHtml(meta.inviteCode || "--")} ｜ 成員數：${members.length} 人 ｜ 本週共同目標：${Number(wkNode.totalCorrect || 0)} / ${Number(wkNode.goalTarget || 200)} 題</span>
    <span>列印日期：${escapeHtml(today)}</span>
  </div>

  <h2>一、組員本週（${escapeHtml(weekKey)}）與本月（${escapeHtml(monthKey)}）學習表現</h2>
  <table>
    <thead>
      <tr>
        <th class="num" style="width:42px;">名次</th>
        <th>組員姓名</th>
        <th class="num">本週答題</th>
        <th class="num">本週正確率</th>
        <th class="num">本週點數</th>
        <th class="num">本月答題</th>
        <th class="num">本月正確率</th>
      </tr>
    </thead>
    <tbody>
      ${ranked.map((m, idx) => {
        const wk = wkByMem[m.uid] || {};
        const mo = moByMem[m.uid] || {};
        return `
          <tr>
            <td class="num">${idx + 1}</td>
            <td><strong>${escapeHtml(m.name || m.uid)}</strong>${m.role === "admin" ? "（管理人）" : (m.role === "teacher" || m.role === "leader" ? "（老師）" : "")}</td>
            <td class="num">${Number(wk.answered || 0)} 題</td>
            <td class="num">${calcAccuracy(wk.correct, wk.answered)}</td>
            <td class="num">${Number(wk.points || 0)} 點</td>
            <td class="num">${Number(mo.answered || 0)} 題</td>
            <td class="num">${calcAccuracy(mo.correct, mo.answered)}</td>
          </tr>
        `;
      }).join("")}
    </tbody>
  </table>

  ${quizzes.length > 0 ? `
    <h2>二、小組試題庫作答統計</h2>
    <table>
      <thead>
        <tr>
          <th>試題庫名稱</th>
          <th class="num">題數</th>
          <th class="num">完成人數</th>
          <th class="num">平均最高分</th>
          <th class="num">截止日</th>
        </tr>
      </thead>
      <tbody>
        ${quizzes.slice(0, 8).map((q) => {
          const resList = Object.values(q.results || {});
          const avg = resList.length > 0
            ? `${Math.round(resList.reduce((s, r) => s + Number(r.bestScore || 0), 0) / resList.length)} 分`
            : "--";
          return `
            <tr>
              <td><strong>${escapeHtml(q.title)}</strong></td>
              <td class="num">${(q.idiomIds || []).length} 題</td>
              <td class="num">${resList.length} / ${members.length} 人</td>
              <td class="num">${avg}</td>
              <td class="num">${escapeHtml(q.dueDate || "不限")}</td>
            </tr>
          `;
        }).join("")}
      </tbody>
    </table>
  ` : ""}

  ${wrongEntries.length > 0 ? `
    <h2>三、本週全組高頻錯題 Top ${wrongEntries.length}（純成語複習檢核表）</h2>
    <div class="wrong-grid">
      ${wrongEntries.map((it, idx) => `
        <div class="wrong-item">
          <span><strong>${idx + 1}. ${escapeHtml(it.idiom)}</strong></span>
          <span>錯 ${it.cnt} 次 <span class="box"></span></span>
        </div>
      `).join("")}
    </div>
  ` : ""}
</body>
</html>`;

  const old = document.getElementById("chtidiom-group-print-iframe");
  if (old) old.remove();
  const iframe = document.createElement("iframe");
  iframe.id = "chtidiom-group-print-iframe";
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) return false;
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {}
  }, 260);
  return true;
}
