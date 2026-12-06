// assets/js/learningLog.js
// 獨立輕量雲端學習日誌引擎（users/{uid}/learningLog/{YYYY-MM-DD}）
// - 完全獨立於主 profile 寫入，每次測驗僅更新當天 1 筆精簡紀錄（~80 bytes），零額外主站負擔
// - 支援 7 / 30 / 60 / 180 天多區間成長曲線與五大單元分佈＋錯題比對分析

import { DB_PATHS, getFirebaseDb } from "./firebaseConfig.js";
import { POOL_RECOGNITION, POOL_CLOZE, getWrongPoolCount } from "./wrongBook.js";

const LOG_STORAGE_PREFIX = "chtidiom_learning_log_";
const MAX_RETENTION_DAYS = 200;
const sessionLogByUid = new Map();

export const GROWTH_RANGES = [
  { days: 7, label: "近 7 天", unitLabel: "每日" },
  { days: 30, label: "近 30 天", unitLabel: "每日" },
  { days: 60, label: "近 60 天", unitLabel: "每 3 日" },
  { days: 180, label: "近 180 天", unitLabel: "每週" }
];

export const FIVE_UNITS = [
  {
    key: "meaning",
    label: "核心釋義",
    sub: "含類型快測",
    color: "#C8533B",
    barClass: "bg-[#C8533B]",
    badgeClass: "bg-[#C8533B]/10 text-[#A43D28] border-[#C8533B]/25",
    icon: "fa-spell-check"
  },
  {
    key: "cloze",
    label: "情境克漏字",
    sub: "語境填空",
    color: "#D9922B",
    barClass: "bg-[#D9922B]",
    badgeClass: "bg-[#D9922B]/12 text-[#9E6512] border-[#D9922B]/30",
    icon: "fa-pen-to-square"
  },
  {
    key: "synant",
    label: "近反義辨析",
    sub: "詞義比較",
    color: "#36618A",
    barClass: "bg-[#36618A]",
    badgeClass: "bg-[#36618A]/12 text-[#264A6D] border-[#36618A]/25",
    icon: "fa-scale-balanced"
  },
  {
    key: "reading",
    label: "成語閱讀",
    sub: "短文素養",
    color: "#3F7E5C",
    barClass: "bg-[#3F7E5C]",
    badgeClass: "bg-[#3F7E5C]/12 text-[#2E6346] border-[#3F7E5C]/25",
    icon: "fa-book-open-reader"
  },
  {
    key: "games",
    label: "成語遊戲",
    sub: "挑錯字／拼字／填字",
    color: "#745485",
    barClass: "bg-[#745485]",
    badgeClass: "bg-[#745485]/12 text-[#5B3D6B] border-[#745485]/25",
    icon: "fa-gamepad"
  }
];

function isLocalOnlyUser(uid) {
  return !uid || uid === "GUEST" || uid === "50TEST";
}

export function mapModuleToUnitKey(moduleKey) {
  const k = String(moduleKey || "").trim().toLowerCase();
  if (k === "meaning" || k === "category") return "meaning";
  if (k === "cloze") return "cloze";
  if (k === "synant") return "synant";
  if (k === "reading") return "reading";
  if (k === "game" || k === "games" || k === "crossword") return "games";
  return "meaning";
}

export function formatLocalDateKey(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function shiftDateObj(baseDate, offsetDays) {
  const dt = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
  dt.setDate(dt.getDate() + offsetDays);
  return dt;
}

function formatShortMD(dateObj) {
  return `${dateObj.getMonth() + 1}/${dateObj.getDate()}`;
}

function normalizeDayEntry(raw) {
  if (!raw || typeof raw !== "object") return null;
  const q = Math.max(0, Math.floor(Number(raw.q || 0)));
  const c = Math.max(0, Math.min(q, Math.floor(Number(raw.c || 0))));
  const s = Math.max(0, Math.floor(Number(raw.s || 0)));
  const rawM = raw.m && typeof raw.m === "object" ? raw.m : {};
  const m = {};
  FIVE_UNITS.forEach((u) => {
    const item = rawM[u.key];
    if (item && typeof item === "object") {
      const uq = Math.max(0, Math.floor(Number(item.q || 0)));
      const uc = Math.max(0, Math.min(uq, Math.floor(Number(item.c || 0))));
      if (uq > 0 || uc > 0) m[u.key] = { q: uq, c: uc };
    }
  });
  if (q === 0 && s === 0 && Object.keys(m).length === 0) return null;
  return { q, c, s, m };
}

function normalizeLogMap(rawMap) {
  const out = {};
  if (!rawMap || typeof rawMap !== "object") return out;
  const cutoffKey = formatLocalDateKey(shiftDateObj(new Date(), -MAX_RETENTION_DAYS));
  Object.keys(rawMap).forEach((dateKey) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
    if (dateKey < cutoffKey) return;
    const norm = normalizeDayEntry(rawMap[dateKey]);
    if (norm) out[dateKey] = norm;
  });
  return out;
}

export function getCachedLearningLog(uid) {
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  if (sessionLogByUid.has(cleanUid)) return sessionLogByUid.get(cleanUid);
  try {
    const raw = localStorage.getItem(`${LOG_STORAGE_PREFIX}${cleanUid}`);
    const parsed = raw ? normalizeLogMap(JSON.parse(raw)) : {};
    sessionLogByUid.set(cleanUid, parsed);
    return parsed;
  } catch {
    return {};
  }
}

function saveCachedLearningLog(uid, logMap) {
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  const clean = normalizeLogMap(logMap);
  sessionLogByUid.set(cleanUid, clean);
  try {
    localStorage.setItem(`${LOG_STORAGE_PREFIX}${cleanUid}`, JSON.stringify(clean));
  } catch {}
  return clean;
}

export async function loadLearningLog(uid, db = getFirebaseDb(), { forceRefresh = false } = {}) {
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  let localMap = getCachedLearningLog(cleanUid);

  if (!db || isLocalOnlyUser(cleanUid)) {
    return localMap;
  }

  if (!forceRefresh && sessionLogByUid.get(`${cleanUid}__remoteLoaded`)) {
    return localMap;
  }

  try {
    const snap = await db.ref(`${DB_PATHS.USERS}/${cleanUid}/learningLog`).once("value");
    if (snap.exists() && snap.val()) {
      const remoteMap = normalizeLogMap(snap.val());
      // 合併本機與遠端（同一日取題數較大者避免離線進度被蓋掉）
      const merged = { ...remoteMap };
      Object.keys(localMap).forEach((dk) => {
        if (!merged[dk] || (localMap[dk].q || 0) > (merged[dk].q || 0)) {
          merged[dk] = localMap[dk];
        }
      });
      localMap = saveCachedLearningLog(cleanUid, merged);
    }
    sessionLogByUid.set(`${cleanUid}__remoteLoaded`, true);
  } catch (err) {
    console.warn("[LearningLog] load remote failed:", err);
  }
  return localMap;
}

/**
 * 記錄單次測驗／遊戲結果至「今天」的獨立學習日誌節點
 */
export function recordLearningLogSession(
  moduleKey,
  { correctCount = 0, totalCount = 0, uid = null } = {},
  db = getFirebaseDb()
) {
  const targetUid = String(uid || window.UserStore?.getState?.()?.userId || "50TEST").trim().toUpperCase();
  const unitKey = mapModuleToUnitKey(moduleKey);
  const addQ = Math.max(0, Math.floor(Number(totalCount) || 0));
  const addC = Math.max(0, Math.min(addQ, Math.floor(Number(correctCount) || 0)));
  if (addQ === 0 && addC === 0) return;

  const todayKey = formatLocalDateKey(new Date());
  const map = { ...getCachedLearningLog(targetUid) };
  const prev = map[todayKey] || { q: 0, c: 0, s: 0, m: {} };
  const prevUnit = prev.m?.[unitKey] || { q: 0, c: 0 };

  const nextEntry = {
    q: prev.q + addQ,
    c: prev.c + addC,
    s: prev.s + 1,
    m: {
      ...(prev.m || {}),
      [unitKey]: {
        q: prevUnit.q + addQ,
        c: prevUnit.c + addC
      }
    }
  };

  map[todayKey] = nextEntry;
  saveCachedLearningLog(targetUid, map);

  if (db && !isLocalOnlyUser(targetUid)) {
    db.ref(`${DB_PATHS.USERS}/${targetUid}/learningLog/${todayKey}`).set(nextEntry).catch(() => {});
  }
}

/**
 * 依區間（7 / 30 / 60 / 180 天）整理成長曲線桶位、五大單元分佈、錯題比對與溫和鼓勵小語
 */
export function buildGrowthReportData(
  logMap = {},
  { days = 7, profile = {}, wrongBook = {} } = {}
) {
  const safeDays = [7, 30, 60, 180].includes(Number(days)) ? Number(days) : 7;
  const today = new Date();
  const cleanLog = normalizeLogMap(logMap);

  // 1. 收集區間內每天資料（含前一期同長度做溫和趨勢參考）
  let activeDays = 0;
  let totalQ = 0;
  let totalC = 0;
  let totalS = 0;
  const unitTotals = {};
  FIVE_UNITS.forEach((u) => { unitTotals[u.key] = { q: 0, c: 0 }; });

  const dayList = [];
  for (let i = safeDays - 1; i >= 0; i--) {
    const dt = shiftDateObj(today, -i);
    const key = formatLocalDateKey(dt);
    const rec = cleanLog[key] || null;
    if (rec) {
      if (rec.q > 0 || rec.s > 0) activeDays++;
      totalQ += rec.q;
      totalC += rec.c;
      totalS += rec.s;
      FIVE_UNITS.forEach((u) => {
        const uRec = rec.m?.[u.key];
        if (uRec) {
          unitTotals[u.key].q += uRec.q;
          unitTotals[u.key].c += uRec.c;
        }
      });
    }
    dayList.push({ dateObj: dt, key, rec });
  }

  let prevPeriodQ = 0;
  for (let i = safeDays * 2 - 1; i >= safeDays; i--) {
    const key = formatLocalDateKey(shiftDateObj(today, -i));
    if (cleanLog[key]) prevPeriodQ += cleanLog[key].q;
  }

  // 2. 依區間自動決定圖表時間顆粒度（7->每日, 30->每日, 60->每3日, 180->每週）
  const groupSize = safeDays === 180 ? 7 : safeDays === 60 ? 3 : 1;
  const buckets = [];
  for (let start = 0; start < dayList.length; start += groupSize) {
    const slice = dayList.slice(start, start + groupSize);
    const firstDt = slice[0].dateObj;
    const lastDt = slice[slice.length - 1].dateObj;
    let bq = 0;
    let bc = 0;
    let bs = 0;
    slice.forEach(({ rec }) => {
      if (!rec) return;
      bq += rec.q;
      bc += rec.c;
      bs += rec.s;
    });
    const label = formatShortMD(firstDt);
    const rangeLabel = slice.length === 1
      ? `${firstDt.getFullYear()}/${formatShortMD(firstDt)}`
      : `${formatShortMD(firstDt)}～${formatShortMD(lastDt)}`;
    buckets.push({
      label,
      rangeLabel,
      q: bq,
      c: bc,
      s: bs,
      acc: bq > 0 ? Math.round((bc / bq) * 100) : null
    });
  }

  // 3. 五大單元統計（含歷史累計參考）
  const qStats = profile?.questionStats || {};
  const historicalByUnit = {
    meaning: Number(qStats.meaning || 0) + Number(qStats.category || 0),
    cloze: Number(qStats.cloze || 0),
    synant: Number(qStats.synant || 0),
    reading: Number(qStats.reading || 0),
    games: Number(qStats.game || 0) + Number(qStats.crossword || 0)
  };

  const unitStats = FIVE_UNITS.map((u) => {
    const q = unitTotals[u.key].q;
    const c = unitTotals[u.key].c;
    return {
      ...u,
      q,
      c,
      acc: q > 0 ? Math.round((c / q) * 100) : null,
      historicalQ: historicalByUnit[u.key] || 0
    };
  });

  // 4. 認讀 vs 填空錯題比對
  const recWrong = getWrongPoolCount(wrongBook, POOL_RECOGNITION);
  const clozeWrong = getWrongPoolCount(wrongBook, POOL_CLOZE);
  const totalWrong = recWrong + clozeWrong;

  const avgAccuracy = totalQ > 0 ? Math.round((totalC / totalQ) * 100) : null;

  // 5. 正向溫和親子學習小結
  const rangeName = GROWTH_RANGES.find((r) => r.days === safeDays)?.label || `近 ${safeDays} 天`;
  const practicedUnits = unitStats.filter((u) => u.q > 0).sort((a, b) => b.q - a.q);
  const topUnit = practicedUnits[0] || null;
  const zeroCoreUnits = unitStats.filter((u) => u.q === 0 && ["meaning", "cloze", "reading"].includes(u.key));

  let gentleMessage = "";
  if (totalQ === 0) {
    gentleMessage = `${rangeName}尚未累積新的線上測驗紀錄。從今天開始，每一次練習與遊戲都會自動為孩子畫出成長足跡，先從 5～10 題輕鬆暖身就很棒喔！`;
  } else {
    const parts = [];
    parts.push(`${rangeName}一共練習了 ${activeDays} 天、完成 ${totalQ} 題（平均正確率 ${avgAccuracy}%）`);
    if (avgAccuracy >= 85) {
      parts.push("理解力與穩定度都相當出色！");
    } else if (avgAccuracy >= 70) {
      parts.push("整體穩健進步中，繼續保持每天一點點就很棒！");
    } else {
      parts.push("正在熟悉新成語的階段，答錯代表正在長新知識，慢慢來沒關係喔！");
    }
    if (topUnit) {
      parts.push(`這段期間最常練習「${topUnit.label}」（${topUnit.q} 題）`);
    }
    if (totalWrong > 0) {
      if (clozeWrong > recWrong) {
        parts.push(`目前有 ${clozeWrong} 則填空錯題，週末可以陪孩子把句子念出來一起複習。`);
      } else if (recWrong > clozeWrong) {
        parts.push(`目前有 ${recWrong} 則認讀錯題，找時間點開錯題本聽聽發音複習會記更牢！`);
      } else {
        parts.push(`目前有 ${totalWrong} 則錯題待複習，趁印象還新輕鬆回顧一下效果最好。`);
      }
    } else if (zeroCoreUnits.length > 0) {
      parts.push(`接下來也可以試試看「${zeroCoreUnits[0].label}」，讓成語能力更均衡！`);
    } else {
      parts.push("目前錯題本是清空狀態，給孩子一個大大的鼓勵！");
    }
    gentleMessage = parts.join(" ");
  }

  // 錯題比對溫和建議
  let wrongTip = "";
  if (totalWrong === 0) {
    wrongTip = "目前認讀錯題與填空錯題都已經清空，複習習慣非常棒！";
  } else if (recWrong > 0 && clozeWrong === 0) {
    wrongTip = "目前的錯題集中在「認讀錯題」，代表孩子還在熟悉幾句新成語的意思，可以先用翻轉卡或查看詳解慢慢認識。";
  } else if (clozeWrong > 0 && recWrong === 0) {
    wrongTip = "目前的錯題集中在「填空錯題」，孩子通常已看懂意思，只是套進句子還不熟，陪他把例句念順很有幫助喔！";
  } else if (clozeWrong > recWrong) {
    wrongTip = "填空錯題略多於認讀錯題，這在國小階段很常見——代表孩子「看得懂、但套進句子還需要一點練習」，可以多玩克漏字暖身。";
  } else {
    wrongTip = "認讀與填空兩邊都有少量待加強成語，建議先從「認讀錯題」把意思弄懂，再練「填空錯題」會最順手！";
  }

  return {
    days: safeDays,
    rangeName,
    activeDays,
    totalQ,
    totalC,
    totalS,
    avgAccuracy,
    prevPeriodQ,
    buckets,
    unitStats,
    wrongSummary: { recWrong, clozeWrong, totalWrong, wrongTip },
    gentleMessage
  };
}

if (typeof window !== "undefined") {
  window.LearningLog = {
    recordSession: recordLearningLogSession,
    loadLearningLog,
    getCachedLearningLog,
    buildGrowthReportData,
    GROWTH_RANGES,
    FIVE_UNITS
  };
}
