// assets/js/readingStore.js
// 成語閱讀測驗專用：獨立進度儲存（users/{uid}/readingProgress）＋ 方案 A 極簡索引與單篇按需載入

import {
  DB_PATHS,
  FALLBACK_DEMO_READING,
  normalizeLevelKey,
  getFirebaseDb
} from "./firebaseConfig.js";
import { fetchVersionedData } from "./localCache.js";

const READING_PROG_STORAGE_PREFIX = "chtidiom_reading_prog_";
const MAX_PASSAGE_LRU_SIZE = 30;

// 純記憶體 Session 快取（不將完整閱讀文章寫入磁碟，保護題庫）
const sessionProgressByUid = new Map();
const passageLruCache = new Map();
let cachedTrialIndex = null;

function isLocalOnlyUser(uid) {
  return !uid || uid === "GUEST" || uid === "50TEST";
}

export function getReadingProgressKey(groupId, variant = "graded") {
  return `${groupId}__${variant === "article" ? "article" : "graded"}`;
}

export function isPassageCompleted(progressMap, groupId, variant = "graded") {
  const entry = progressMap?.[getReadingProgressKey(groupId, variant)];
  if (!entry) return false;
  const total = Number(entry.total || 5);
  const best = Number(entry.best || 0);
  return Boolean(entry.completed) || (total > 0 && best >= total);
}

export function isPassageImperfect(progressMap, groupId, variant = "graded") {
  const entry = progressMap?.[getReadingProgressKey(groupId, variant)];
  if (!entry) return false;
  return !isPassageCompleted(progressMap, groupId, variant) && Number(entry.attempts || 1) > 0;
}

export function getPassageBestScore(progressMap, groupId, variant = "graded") {
  const entry = progressMap?.[getReadingProgressKey(groupId, variant)];
  if (!entry) return null;
  return {
    best: Number(entry.best || 0),
    total: Number(entry.total || 5),
    completed: isPassageCompleted(progressMap, groupId, variant),
    attempts: Number(entry.attempts || 1)
  };
}

function getCachedProgress(uid) {
  if (!uid) return {};
  try {
    const raw = localStorage.getItem(`${READING_PROG_STORAGE_PREFIX}${uid}`);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveCachedProgress(uid, map) {
  if (!uid) return;
  try {
    localStorage.setItem(`${READING_PROG_STORAGE_PREFIX}${uid}`, JSON.stringify(map || {}));
  } catch {}
}

export async function loadReadingProgress(uid, db = getFirebaseDb(), options = {}) {
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  const { forceRefresh = false } = options || {};

  if (!forceRefresh && sessionProgressByUid.has(cleanUid)) {
    return sessionProgressByUid.get(cleanUid);
  }

  let map = getCachedProgress(cleanUid);
  if (db && !isLocalOnlyUser(cleanUid)) {
    try {
      const snap = await db.ref(`${DB_PATHS.USERS}/${cleanUid}/readingProgress`).once("value");
      if (snap.exists() && snap.val() && typeof snap.val() === "object") {
        map = { ...map, ...snap.val() };
        saveCachedProgress(cleanUid, map);
      }
    } catch (err) {
      console.warn("[ReadingStore] load remote progress failed:", err);
    }
  }

  sessionProgressByUid.set(cleanUid, map);
  return map;
}

export async function recordReadingAttempt(uid, db, progressMap, groupId, variant, correctCount, totalCount) {
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  const key = getReadingProgressKey(groupId, variant);
  const prev = progressMap?.[key] || {};
  const total = Math.max(1, Number(totalCount) || 5);
  const score = Math.max(0, Math.min(total, Number(correctCount) || 0));
  const best = Math.max(Number(prev.best || 0), score);
  const completed = best >= total;

  const entry = {
    best,
    total,
    completed,
    attempts: Number(prev.attempts || 0) + 1,
    lastAt: Date.now()
  };

  progressMap[key] = entry;
  sessionProgressByUid.set(cleanUid, progressMap);
  saveCachedProgress(cleanUid, progressMap);

  if (db && !isLocalOnlyUser(cleanUid)) {
    await db.ref(`${DB_PATHS.USERS}/${cleanUid}/readingProgress`).update({ [key]: entry }).catch(() => {});
  }
  return entry;
}

function normalizePassageRecord(raw = {}, fallbackId = "") {
  const groupId = String(raw.groupId || fallbackId || `R_${raw.groupNo || 1}`).trim();
  const groupNo = Number(raw.groupNo ?? raw["組別"] ?? groupId.replace(/^R_/, "")) || 1;
  const level = normalizeLevelKey(raw.level ?? raw.Level ?? raw.difficulty ?? "Lv1");
  const idioms = Array.isArray(raw.idioms)
    ? raw.idioms.map((s) => String(s || "").trim()).filter(Boolean)
    : ["1", "2", "3", "4", "5"].map((k) => String(raw[k] || "").trim()).filter(Boolean);

  return {
    groupId,
    groupNo,
    level,
    idioms,
    article: String(raw.article ?? raw["文章"] ?? "").trim(),
    gradedArticle: String(raw.gradedArticle ?? raw["分級文章"] ?? "").trim()
  };
}

function setLruPassage(groupId, record) {
  if (!groupId || !record) return;
  if (passageLruCache.has(groupId)) passageLruCache.delete(groupId);
  passageLruCache.set(groupId, record);
  while (passageLruCache.size > MAX_PASSAGE_LRU_SIZE) {
    const oldest = passageLruCache.keys().next().value;
    passageLruCache.delete(oldest);
  }
}

/**
 * 載入閱讀極簡索引（正式模式讀 CHTidiom_Reading_Index ~8 KB，試用模式讀 CHTidiom_Reading_Trial）
 */
export async function loadReadingIndex(db = getFirebaseDb(), { trialOnly = false, readingLimit = 2 } = {}) {
  if (trialOnly) {
    if (Array.isArray(cachedTrialIndex) && cachedTrialIndex.length > 0) {
      return cachedTrialIndex;
    }

    let records = [];
    if (db) {
      try {
        const rawTrial = await fetchVersionedData(db, {
          cacheKey: "reading_trial_v2",
          versionKey: "reading",
          fetcher: async () => {
            const snap = await db.ref(DB_PATHS.READING_TRIAL).once("value");
            return snap.exists() && snap.val() ? snap.val() : null;
          }
        });
        if (rawTrial && typeof rawTrial === "object") {
          records = Object.entries(rawTrial)
            .map(([k, v]) => normalizePassageRecord(v, k))
            .filter((r) => r.idioms.length > 0 && (r.article || r.gradedArticle))
            .sort((a, b) => a.groupNo - b.groupNo);
        }
      } catch {}
    }

    if (records.length === 0) {
      records = FALLBACK_DEMO_READING.map((r) => normalizePassageRecord(r, r.groupId));
    }
    if (Number.isFinite(readingLimit) && records.length > readingLimit) {
      records = records.slice(0, readingLimit);
    }

    cachedTrialIndex = records.map((rec) => ({
      groupId: rec.groupId,
      groupNo: rec.groupNo,
      level: rec.level,
      _inlineRecord: rec
    }));
    return cachedTrialIndex;
  }

  // 正式模式：優先讀極簡目錄 CHTidiom_Reading_Index（版本化 IndexedDB 快取，不含文章內容）
  if (db) {
    try {
      const rawIdx = await fetchVersionedData(db, {
        cacheKey: "reading_index_v2",
        versionKey: "reading",
        fetcher: async () => {
          const snap = await db.ref(DB_PATHS.READING_INDEX).once("value");
          return snap.exists() && snap.val() ? snap.val() : null;
        }
      });

      if (rawIdx && typeof rawIdx === "object") {
        const entries = Object.entries(rawIdx)
          .map(([groupId, packed]) => {
            const parts = String(packed || "").split("|");
            const groupNo = Number(parts[0] || groupId.replace(/^R_/, "")) || 0;
            const level = normalizeLevelKey(parts[1] || "Lv1");
            return { groupId, groupNo, level, _inlineRecord: null };
          })
          .filter((x) => x.groupNo > 0)
          .sort((a, b) => a.groupNo - b.groupNo);

        if (entries.length > 0) return entries;
      }
    } catch (err) {
      console.warn("[ReadingStore] load index failed:", err);
    }
  }

  // 若雲端尚未執行新版閱讀同步，無痛退回內建示範篇
  return FALLBACK_DEMO_READING.map((r) => {
    const rec = normalizePassageRecord(r, r.groupId);
    return {
      groupId: rec.groupId,
      groupNo: rec.groupNo,
      level: rec.level,
      _inlineRecord: rec
    };
  });
}

/**
 * 單篇按需載入完整閱讀內容（CHTidiom_Reading/$groupId，限額快取於記憶體 LRU，絕不落盤）
 */
export async function fetchReadingPassageById(db = getFirebaseDb(), indexEntry) {
  if (!indexEntry) return null;
  if (indexEntry._inlineRecord) return indexEntry._inlineRecord;

  const groupId = indexEntry.groupId;
  if (passageLruCache.has(groupId)) {
    const hit = passageLruCache.get(groupId);
    passageLruCache.delete(groupId);
    passageLruCache.set(groupId, hit);
    return hit;
  }

  if (!db) return null;
  try {
    const snap = await db.ref(`${DB_PATHS.READING}/${groupId}`).once("value");
    if (snap.exists() && snap.val()) {
      const rec = normalizePassageRecord(snap.val(), groupId);
      setLruPassage(groupId, rec);
      return rec;
    }
  } catch (err) {
    console.warn(`[ReadingStore] fetch passage ${groupId} failed:`, err);
  }
  return null;
}

/**
 * 依文章中實際出現順序，自動將目標成語挖空並依序編號為 (1)~(N)
 * 支援四字及多字成語（如「不入虎穴，焉得虎子」），避免欄位順序與文章順序不一致
 */
export function buildPassageBlanks(articleText = "", idiomsList = []) {
  const text = String(articleText || "").trim();
  const uniqueIdioms = [...new Set((idiomsList || []).map((s) => String(s || "").trim()).filter(Boolean))];

  const matches = [];
  uniqueIdioms.forEach((idiom) => {
    const pos = text.indexOf(idiom);
    if (pos >= 0) {
      matches.push({ start: pos, end: pos + idiom.length, idiom });
    }
  });

  // 依出現位置由先到後排序，並防呆剔除重疊區間
  matches.sort((a, b) => a.start - b.start || b.idiom.length - a.idiom.length);
  const nonOverlapping = [];
  let lastEnd = 0;
  for (const m of matches) {
    if (m.start >= lastEnd) {
      nonOverlapping.push(m);
      lastEnd = m.end;
    }
  }

  const segments = [];
  const blanks = [];
  let cursor = 0;
  nonOverlapping.forEach((m, idx) => {
    if (m.start > cursor) {
      segments.push({ type: "text", text: text.slice(cursor, m.start) });
    }
    const num = idx + 1;
    segments.push({ type: "blank", blankIdx: idx, num, answer: m.idiom });
    blanks.push({ blankIdx: idx, num, answer: m.idiom });
    cursor = m.end;
  });
  if (cursor < text.length) {
    segments.push({ type: "text", text: text.slice(cursor) });
  }

  return { segments, blanks, fullText: text };
}
