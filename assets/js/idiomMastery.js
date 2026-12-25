// assets/js/idiomMastery.js
// 成語文豪學院 — 多題庫獨立熟練引擎（全系統題庫 ＋ 最多 10 組自訂個人題庫）
// - 每個題庫各自獨立儲存熟練次數、已熟練名單（999）、熟練門檻（1～20 次）與獨立重置
// - 支援舊版單一批次庫／共用熟練度資料自動無痛遷移（不遺失舊進度）

import {
  DB_PATHS,
  FALLBACK_DEMO_IDIOMS,
  normalizeLevelKey,
  registerIdiomZhuyinBank,
  getFirebaseDb
} from "./firebaseConfig.js";
import { getRemoteVersions, idbGet, idbSet } from "./localCache.js";

export const DEFAULT_MASTERY_THRESHOLD = 5;
export const MIN_MASTERY_THRESHOLD = 1;
export const MAX_MASTERY_THRESHOLD = 20;

// 999 代表已由使用者確認正式納入該題庫的「熟練庫（不再出題）」
export const MANUAL_EXCLUDE_CODE = 999;
export const MASTERED_BANK_CODE = 999;

export const SYSTEM_LIBRARY_ID = "system";
export const SYSTEM_LIBRARY_NAME = "全系統題庫";
export const DEFAULT_BATCH_ID = "batch_default";
export const DEFAULT_CUSTOM_LIBRARY_NAME = "預設自訂題庫";

export const MAX_BATCH_GROUPS = 10;
export const MAX_ITEMS_PER_BATCH = 100;
export const DEFAULT_FILL_SIZE = 30;
export const MIN_FILL_SIZE = 10;
export const MAX_FILL_SIZE = 100;

const LEVEL_ORDER = { Lv1: 1, Lv2: 2, Lv3: 3, Lv4: 4 };
const MASTERY_STORAGE_PREFIX = "chtidiom_mastery_";          // 全系統題庫熟練紀錄（向下相容）
const MASTERY_LIBS_STORAGE_PREFIX = "chtidiom_mastery_libs_"; // 各自訂題庫獨立熟練紀錄
const CONFIG_STORAGE_PREFIX = "chtidiom_mastery_cfg_";
const MAX_BASIC_CACHE_SIZE = 120;
const MAX_DETAIL_CACHE_SIZE = 120;
const INDEX_IDB_KEY = "idiom_index_v1";
const INDEX_FALLBACK_TTL_MS = 12 * 60 * 60 * 1000;

// 純模組私有記憶體快取（絕不將成語解釋／例句寫入 localStorage 或 IndexedDB，亦不掛載 window）
let cachedFullBankPromise = null;
let cachedFullBankList = null;
let cachedTrialBankPromise = null;
let cachedTrialBankList = null;
const basicLruCache = new Map();
const detailLruCache = new Map();
// 跨模組共用同一個 Session 熟練快取實例（僅存放使用者熟練次數與設定，絕不放成語原文／釋義）
const SESSION_STATE_SYM = Symbol.for("chtidiom.sessionMasteryStateByUid");
const LAST_SIG_SYM = Symbol.for("chtidiom.lastSavedConfigSigByUid");
const sessionMasteryStateByUid = globalThis[SESSION_STATE_SYM] || (globalThis[SESSION_STATE_SYM] = new Map());
const lastSavedConfigSigByUid = globalThis[LAST_SIG_SYM] || (globalThis[LAST_SIG_SYM] = new Map());

function configSignature(cfg) {
  if (!cfg || typeof cfg !== "object") return "";
  const { updatedAt, ...rest } = cfg;
  try {
    return JSON.stringify(rest);
  } catch {
    return "";
  }
}

export function getLocalTodayStr() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function sanitizeThreshold(val) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n) || Number.isNaN(n)) return DEFAULT_MASTERY_THRESHOLD;
  return Math.min(MAX_MASTERY_THRESHOLD, Math.max(MIN_MASTERY_THRESHOLD, n));
}

export function sanitizeFillSize(val) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n) || Number.isNaN(n)) return DEFAULT_FILL_SIZE;
  return Math.min(MAX_FILL_SIZE, Math.max(MIN_FILL_SIZE, n));
}

function isLocalOnlyUser(uid) {
  return !uid || uid === "GUEST" || uid === "50TEST";
}

function normalizeStringArray(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : (typeof raw === "object" ? Object.values(raw) : []);
  const seen = new Set();
  const out = [];
  list.forEach((v) => {
    const s = String(v || "").trim();
    if (s && !seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  });
  return out;
}

export function compareIdiomSequential(a, b) {
  const la = LEVEL_ORDER[a?.Level] || 99;
  const lb = LEVEL_ORDER[b?.Level] || 99;
  if (la !== lb) return la - lb;
  const na = Number(a?.ID);
  const nb = Number(b?.ID);
  if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
  return String(a?._idKey || "").localeCompare(String(b?._idKey || ""));
}

function normalizeBatchGroup(raw, fallbackIdx = 0, fallbackThreshold = DEFAULT_MASTERY_THRESHOLD, fallbackFillSize = DEFAULT_FILL_SIZE) {
  const id = String(raw?.id || (fallbackIdx === 0 ? DEFAULT_BATCH_ID : `batch_${Date.now()}_${fallbackIdx}`)).trim();
  let rawName = String(raw?.name || "").trim().slice(0, 24);
  if (!rawName || (fallbackIdx === 0 && rawName === "預設批次庫")) {
    rawName = fallbackIdx === 0 ? DEFAULT_CUSTOM_LIBRARY_NAME : `自訂題庫 ${fallbackIdx + 1}`;
  }
  const ids = normalizeStringArray(raw?.ids).slice(0, MAX_ITEMS_PER_BATCH);
  const threshold = sanitizeThreshold(raw?.threshold !== undefined ? raw.threshold : fallbackThreshold);
  const autoRefill = raw?.autoRefill !== undefined ? Boolean(raw.autoRefill) : (fallbackIdx === 0);
  const fillSize = sanitizeFillSize(raw?.fillSize !== undefined ? raw.fillSize : fallbackFillSize);
  return {
    id,
    name: rawName,
    threshold,
    autoRefill,
    fillSize,
    ids
  };
}

export function createDefaultMasteryConfig() {
  return {
    version: 2,
    systemThreshold: DEFAULT_MASTERY_THRESHOLD,
    selectedQuizLibraryId: SYSTEM_LIBRARY_ID,
    activeBatchId: DEFAULT_BATCH_ID,
    batches: [
      {
        id: DEFAULT_BATCH_ID,
        name: DEFAULT_CUSTOM_LIBRARY_NAME,
        threshold: DEFAULT_MASTERY_THRESHOLD,
        autoRefill: true,
        fillSize: DEFAULT_FILL_SIZE,
        ids: []
      }
    ],
    // 向下相容鏡像
    threshold: DEFAULT_MASTERY_THRESHOLD,
    activeBatchIds: [],
    updatedAt: 0
  };
}

export function normalizeMasteryConfig(raw) {
  const legacyThreshold = sanitizeThreshold(raw?.systemThreshold ?? raw?.threshold);
  const legacyFillSize = sanitizeFillSize(raw?.batchSize ?? DEFAULT_FILL_SIZE);
  const systemThreshold = legacyThreshold;

  let rawBatches = [];
  if (Array.isArray(raw?.batches)) {
    rawBatches = raw.batches;
  } else if (raw?.batches && typeof raw.batches === "object") {
    rawBatches = Object.values(raw.batches);
  }

  let batches = [];
  if (rawBatches.length > 0) {
    const seenIds = new Set();
    rawBatches.forEach((b, idx) => {
      const norm = normalizeBatchGroup(b, idx, legacyThreshold, legacyFillSize);
      if (!seenIds.has(norm.id) && batches.length < MAX_BATCH_GROUPS) {
        seenIds.add(norm.id);
        batches.push(norm);
      }
    });
  } else {
    // 舊版單一批次設定無痛升級為第 1 組「預設自訂題庫」
    batches = [
      {
        id: DEFAULT_BATCH_ID,
        name: DEFAULT_CUSTOM_LIBRARY_NAME,
        threshold: legacyThreshold,
        autoRefill: true,
        fillSize: legacyFillSize,
        ids: normalizeStringArray(raw?.activeBatchIds).slice(0, MAX_ITEMS_PER_BATCH)
      }
    ];
  }

  if (batches.length === 0) {
    batches = [
      {
        id: DEFAULT_BATCH_ID,
        name: DEFAULT_CUSTOM_LIBRARY_NAME,
        threshold: systemThreshold,
        autoRefill: true,
        fillSize: DEFAULT_FILL_SIZE,
        ids: []
      }
    ];
  }

  const reqActiveId = String(raw?.activeBatchId || "").trim();
  const activeBatch = batches.find((b) => b.id === reqActiveId) || batches[0];

  const reqQuizLibId = String(raw?.selectedQuizLibraryId || "").trim();
  let selectedQuizLibraryId = SYSTEM_LIBRARY_ID;
  if (reqQuizLibId && reqQuizLibId !== SYSTEM_LIBRARY_ID) {
    if (batches.some((b) => b.id === reqQuizLibId)) {
      selectedQuizLibraryId = reqQuizLibId;
    }
  } else if (!reqQuizLibId && raw?.version !== 2 && raw?.batchEnabled && activeBatch.ids.length > 0) {
    // 舊版有開啟批次複習且清單有詞，可先維持系統題庫預設，使用者在測驗頁可隨時一鍵切換
    selectedQuizLibraryId = SYSTEM_LIBRARY_ID;
  }

  return {
    version: 2,
    systemThreshold,
    selectedQuizLibraryId,
    activeBatchId: activeBatch.id,
    batches,
    // 向下相容鏡像（供首頁 / 翻轉卡直接讀 threshold）
    threshold: systemThreshold,
    activeBatchIds: [...activeBatch.ids],
    updatedAt: Number(raw?.updatedAt || 0)
  };
}

export function getActiveBatch(config, batchId = null) {
  const cfg = normalizeMasteryConfig(config);
  const targetId = batchId || cfg.activeBatchId;
  return cfg.batches.find((b) => b.id === targetId) || cfg.batches[0];
}

export function isDefaultCustomBatch(config, batchId) {
  const cfg = normalizeMasteryConfig(config);
  return !batchId || batchId === cfg.batches[0]?.id || batchId === DEFAULT_BATCH_ID;
}

export function getLibraryMeta(config, libraryId = SYSTEM_LIBRARY_ID) {
  const cfg = normalizeMasteryConfig(config);
  if (!libraryId || libraryId === SYSTEM_LIBRARY_ID) {
    return {
      id: SYSTEM_LIBRARY_ID,
      name: SYSTEM_LIBRARY_NAME,
      isSystem: true,
      threshold: cfg.systemThreshold,
      ids: null
    };
  }
  const batch = cfg.batches.find((b) => b.id === libraryId);
  if (!batch) {
    return {
      id: SYSTEM_LIBRARY_ID,
      name: SYSTEM_LIBRARY_NAME,
      isSystem: true,
      threshold: cfg.systemThreshold,
      ids: null
    };
  }
  return {
    id: batch.id,
    name: batch.name,
    isSystem: false,
    threshold: sanitizeThreshold(batch.threshold),
    autoRefill: Boolean(batch.autoRefill),
    fillSize: sanitizeFillSize(batch.fillSize),
    ids: batch.ids
  };
}

export function getLibraryThreshold(config, libraryId = SYSTEM_LIBRARY_ID) {
  return getLibraryMeta(config, libraryId).threshold;
}

export function setLibraryThreshold(config, libraryId = SYSTEM_LIBRARY_ID, nextThreshold = DEFAULT_MASTERY_THRESHOLD) {
  const cfg = normalizeMasteryConfig(config);
  const cleanTh = sanitizeThreshold(nextThreshold);
  if (!libraryId || libraryId === SYSTEM_LIBRARY_ID) {
    return {
      ...cfg,
      systemThreshold: cleanTh,
      threshold: cleanTh
    };
  }
  const nextBatches = cfg.batches.map((b) => (b.id === libraryId ? { ...b, threshold: cleanTh } : b));
  return {
    ...cfg,
    batches: nextBatches
  };
}

export function isInMasteredBank(status) {
  return Number(status) === MASTERED_BANK_CODE;
}

export function isManualExcluded(status) {
  return isInMasteredBank(status);
}

export function getCorrectCount(status) {
  const n = Number(status) || 0;
  if (n === MASTERED_BANK_CODE) return MASTERED_BANK_CODE;
  return Math.max(0, n);
}

export function isReadyForMasteredBank(status, threshold = DEFAULT_MASTERY_THRESHOLD) {
  const n = Number(status) || 0;
  return n >= sanitizeThreshold(threshold) && n < MASTERED_BANK_CODE;
}

export function isAutoMastered(status, threshold = DEFAULT_MASTERY_THRESHOLD) {
  return isReadyForMasteredBank(status, threshold);
}

export function isIdiomExcluded(status) {
  return isInMasteredBank(status);
}

// ==================== 本機快取讀寫 ====================

export function getCachedMastery(uid) {
  if (!uid) return {};
  try {
    const raw = localStorage.getItem(`${MASTERY_STORAGE_PREFIX}${uid}`);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCachedMastery(uid, map) {
  if (!uid) return;
  try {
    localStorage.setItem(`${MASTERY_STORAGE_PREFIX}${uid}`, JSON.stringify(map || {}));
  } catch {}
}

export function getCachedCustomLibrariesMastery(uid) {
  if (!uid) return {};
  try {
    const raw = localStorage.getItem(`${MASTERY_LIBS_STORAGE_PREFIX}${uid}`);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCachedCustomLibrariesMastery(uid, libsMap) {
  if (!uid) return;
  try {
    localStorage.setItem(`${MASTERY_LIBS_STORAGE_PREFIX}${uid}`, JSON.stringify(libsMap || {}));
  } catch {}
}

export function getCachedConfig(uid) {
  if (!uid) return createDefaultMasteryConfig();
  try {
    const raw = localStorage.getItem(`${CONFIG_STORAGE_PREFIX}${uid}`);
    return raw ? normalizeMasteryConfig(JSON.parse(raw)) : createDefaultMasteryConfig();
  } catch {
    return createDefaultMasteryConfig();
  }
}

export function saveCachedConfig(uid, cfg) {
  if (!uid) return;
  try {
    localStorage.setItem(`${CONFIG_STORAGE_PREFIX}${uid}`, JSON.stringify(normalizeMasteryConfig(cfg)));
  } catch {}
}

/**
 * 取得指定題庫的熟練度 Map（若傳入的已是單一 map 則兼容回傳）
 */
export function getLibraryMasteryMap(masteryByLibrary, libraryId = SYSTEM_LIBRARY_ID) {
  const libId = libraryId || SYSTEM_LIBRARY_ID;
  if (!masteryByLibrary || typeof masteryByLibrary !== "object") return {};
  // 偵測是否為標準 masteryByLibrary 容器（含 system 鍵或由系統建立）
  if (Object.prototype.hasOwnProperty.call(masteryByLibrary, SYSTEM_LIBRARY_ID)) {
    if (!masteryByLibrary[libId] || typeof masteryByLibrary[libId] !== "object") {
      masteryByLibrary[libId] = {};
    }
    return masteryByLibrary[libId];
  }
  // 向下相容：舊呼叫端直接傳入單一 masteryMap
  return masteryByLibrary;
}

function isMasteryByLibraryContainer(obj) {
  return Boolean(obj && typeof obj === "object" && Object.prototype.hasOwnProperty.call(obj, SYSTEM_LIBRARY_ID));
}

function persistLibraryLocalCache(cleanUid, masteryByLibrary, libraryId) {
  if (libraryId === SYSTEM_LIBRARY_ID) {
    saveCachedMastery(cleanUid, masteryByLibrary[SYSTEM_LIBRARY_ID] || {});
    return;
  }
  const customOnly = {};
  Object.entries(masteryByLibrary).forEach(([k, v]) => {
    if (k !== SYSTEM_LIBRARY_ID && v && typeof v === "object") {
      customOnly[k] = v;
    }
  });
  saveCachedCustomLibrariesMastery(cleanUid, customOnly);
}

async function writeLibraryMasteryPatch(cleanUid, db, libraryId, patch) {
  if (!db || isLocalOnlyUser(cleanUid) || !patch || Object.keys(patch).length === 0) return;
  const path = libraryId === SYSTEM_LIBRARY_ID
    ? `${DB_PATHS.USERS}/${cleanUid}/idiomMastery`
    : `${DB_PATHS.USERS}/${cleanUid}/idiomMasteryByLib/${libraryId}`;
  await db.ref(path).update(patch).catch(() => {});
}

/**
 * 載入完整熟練狀態（含全系統題庫與各自訂題庫獨立紀錄＋自動無痛遷移舊資料）
 */
export async function loadIdiomMasteryState(uid, db = getFirebaseDb(), options = {}) {
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  const { forceRefresh = false } = options || {};

  // 同一次開啟網頁內重用 Session 記憶體快取，避免切頁就重複打 3 次 Firebase
  if (!forceRefresh && sessionMasteryStateByUid.has(cleanUid)) {
    const cached = sessionMasteryStateByUid.get(cleanUid);
    return {
      masteryMap: cached.masteryByLibrary[SYSTEM_LIBRARY_ID],
      masteryByLibrary: cached.masteryByLibrary,
      config: cached.config,
      threshold: cached.config.systemThreshold
    };
  }

  let systemMap = getCachedMastery(cleanUid);
  let customLibsMap = getCachedCustomLibrariesMastery(cleanUid);
  let rawConfig = null;
  try {
    const rawStr = localStorage.getItem(`${CONFIG_STORAGE_PREFIX}${cleanUid}`);
    rawConfig = rawStr ? JSON.parse(rawStr) : null;
  } catch {
    rawConfig = null;
  }

  let config = rawConfig ? normalizeMasteryConfig(rawConfig) : createDefaultMasteryConfig();
  let needsMigrationSave = Boolean(rawConfig && rawConfig.version !== 2);

  if (db && !isLocalOnlyUser(cleanUid)) {
    try {
      const [mSnap, libsSnap, cSnap] = await Promise.all([
        db.ref(`${DB_PATHS.USERS}/${cleanUid}/idiomMastery`).once("value"),
        db.ref(`${DB_PATHS.USERS}/${cleanUid}/idiomMasteryByLib`).once("value"),
        db.ref(`${DB_PATHS.USERS}/${cleanUid}/idiomMasteryConfig`).once("value")
      ]);
      if (mSnap.exists() && mSnap.val() && typeof mSnap.val() === "object") {
        systemMap = mSnap.val();
        saveCachedMastery(cleanUid, systemMap);
      }
      if (libsSnap.exists() && libsSnap.val() && typeof libsSnap.val() === "object") {
        customLibsMap = libsSnap.val();
        saveCachedCustomLibrariesMastery(cleanUid, customLibsMap);
      }
      if (cSnap.exists() && cSnap.val() && typeof cSnap.val() === "object") {
        const remoteRaw = cSnap.val();
        if (remoteRaw.version !== 2) needsMigrationSave = true;
        config = normalizeMasteryConfig(remoteRaw);
        saveCachedConfig(cleanUid, config);
        lastSavedConfigSigByUid.set(cleanUid, configSignature(config));
      }
    } catch (err) {
      console.warn("[IdiomMastery] load remote failed:", err);
    }
  }

  const masteryByLibrary = {
    [SYSTEM_LIBRARY_ID]: systemMap && typeof systemMap === "object" ? { ...systemMap } : {}
  };

  let migratedCustomLibs = false;
  config.batches.forEach((batch) => {
    if (customLibsMap[batch.id] && typeof customLibsMap[batch.id] === "object") {
      masteryByLibrary[batch.id] = { ...customLibsMap[batch.id] };
    } else {
      // 舊資料無痛遷移：若既有自訂題庫有成語，將原全系統熟練進度複製一份作為該自訂題庫初始進度
      const seeded = {};
      if (needsMigrationSave && Array.isArray(batch.ids) && batch.ids.length > 0) {
        batch.ids.forEach((idKey) => {
          const prevVal = Number(masteryByLibrary[SYSTEM_LIBRARY_ID][idKey] || 0);
          if (prevVal > 0) {
            seeded[idKey] = prevVal;
          }
        });
        if (Object.keys(seeded).length > 0) {
          migratedCustomLibs = true;
        }
      }
      masteryByLibrary[batch.id] = seeded;
    }
  });

  if (migratedCustomLibs) {
    const toCache = {};
    config.batches.forEach((b) => {
      if (masteryByLibrary[b.id] && Object.keys(masteryByLibrary[b.id]).length > 0) {
        toCache[b.id] = masteryByLibrary[b.id];
      }
    });
    saveCachedCustomLibrariesMastery(cleanUid, toCache);
    if (db && !isLocalOnlyUser(cleanUid)) {
      await db.ref(`${DB_PATHS.USERS}/${cleanUid}/idiomMasteryByLib`).update(toCache).catch(() => {});
    }
  }

  sessionMasteryStateByUid.set(cleanUid, { masteryByLibrary, config });

  if (needsMigrationSave) {
    config = await saveMasteryConfig(cleanUid, db, config);
  }

  return {
    masteryMap: masteryByLibrary[SYSTEM_LIBRARY_ID], // 向下相容（指向全系統題庫熟練紀錄）
    masteryByLibrary,
    config,
    threshold: config.systemThreshold
  };
}

export async function saveMasteryConfig(uid, db, nextConfig) {
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  const normalized = normalizeMasteryConfig({ ...nextConfig, version: 2, updatedAt: Date.now() });
  const sig = configSignature(normalized);
  const unchanged = sig && lastSavedConfigSigByUid.get(cleanUid) === sig;

  saveCachedConfig(cleanUid, normalized);
  if (sessionMasteryStateByUid.has(cleanUid)) {
    sessionMasteryStateByUid.get(cleanUid).config = normalized;
  }

  if (!unchanged) {
    lastSavedConfigSigByUid.set(cleanUid, sig);
    if (db && !isLocalOnlyUser(cleanUid)) {
      await db.ref(`${DB_PATHS.USERS}/${cleanUid}/idiomMasteryConfig`).set(normalized).catch(() => {});
    }
  }
  return normalized;
}

/**
 * 記錄單次成語作答結果（依題庫獨立累計：答對 +1、答錯 -1 最低 0；不自動移出，待結算確認納入熟練庫）
 */
export async function recordIdiomAttempt(
  uid,
  db,
  masteryOrByLib,
  config,
  idKey,
  isCorrect,
  libraryId = SYSTEM_LIBRARY_ID
) {
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  const cfg = normalizeMasteryConfig(config);
  const libId = libraryId || SYSTEM_LIBRARY_ID;
  const libThreshold = getLibraryThreshold(cfg, libId);

  const targetMap = getLibraryMasteryMap(masteryOrByLib, libId);
  const current = Number(targetMap[idKey] || 0);

  if (isInMasteredBank(current)) {
    return { nextStatus: current, credited: false, reachedThreshold: true, threshold: libThreshold, config: cfg };
  }

  const base = Math.max(0, current);
  const nextStatus = isCorrect ? base + 1 : Math.max(0, base - 1);

  targetMap[idKey] = nextStatus;

  if (isMasteryByLibraryContainer(masteryOrByLib)) {
    persistLibraryLocalCache(cleanUid, masteryOrByLib, libId);
  } else {
    saveCachedMastery(cleanUid, targetMap);
  }
  await writeLibraryMasteryPatch(cleanUid, db, libId, { [idKey]: nextStatus });

  return {
    nextStatus,
    credited: Boolean(isCorrect),
    reachedThreshold: nextStatus >= libThreshold,
    threshold: libThreshold,
    config: cfg
  };
}

/**
 * 將單則成語於指定題庫中納入或移出熟練名單（999 / 0）
 */
export async function setIdiomExcluded(
  uid,
  db,
  masteryOrByLib,
  idKey,
  excluded = true,
  libraryId = SYSTEM_LIBRARY_ID
) {
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  const libId = libraryId || SYSTEM_LIBRARY_ID;
  const targetMap = getLibraryMasteryMap(masteryOrByLib, libId);
  const nextVal = excluded ? MASTERED_BANK_CODE : 0;

  targetMap[idKey] = nextVal;

  if (isMasteryByLibraryContainer(masteryOrByLib)) {
    persistLibraryLocalCache(cleanUid, masteryOrByLib, libId);
  } else {
    saveCachedMastery(cleanUid, targetMap);
  }
  await writeLibraryMasteryPatch(cleanUid, db, libId, { [idKey]: nextVal });
  return nextVal;
}

/**
 * 批次將多則成語正式納入指定題庫的熟練名單（999）
 */
export async function commitIdiomsToMasteredBank(
  uid,
  db,
  masteryOrByLib,
  idKeys = [],
  libraryId = SYSTEM_LIBRARY_ID
) {
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  const libId = libraryId || SYSTEM_LIBRARY_ID;
  const targetMap = getLibraryMasteryMap(masteryOrByLib, libId);
  const uniqueIds = [...new Set((idKeys || []).filter(Boolean))];
  if (uniqueIds.length === 0) return 0;

  const patch = {};
  let added = 0;
  uniqueIds.forEach((idKey) => {
    if (!isInMasteredBank(targetMap[idKey])) {
      targetMap[idKey] = MASTERED_BANK_CODE;
      patch[idKey] = MASTERED_BANK_CODE;
      added += 1;
    }
  });

  if (added > 0) {
    if (isMasteryByLibraryContainer(masteryOrByLib)) {
      persistLibraryLocalCache(cleanUid, masteryOrByLib, libId);
    } else {
      saveCachedMastery(cleanUid, targetMap);
    }
    await writeLibraryMasteryPatch(cleanUid, db, libId, patch);
  }
  return added;
}

/**
 * 重置指定單一題庫的熟練紀錄（絕不影響其他題庫！）
 */
export async function resetLibraryMastery(uid, db, masteryByLibrary, libraryId = SYSTEM_LIBRARY_ID) {
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  const libId = libraryId || SYSTEM_LIBRARY_ID;
  const targetMap = getLibraryMasteryMap(masteryByLibrary, libId);

  Object.keys(targetMap).forEach((k) => delete targetMap[k]);

  if (isMasteryByLibraryContainer(masteryByLibrary)) {
    persistLibraryLocalCache(cleanUid, masteryByLibrary, libId);
  } else {
    saveCachedMastery(cleanUid, {});
  }

  if (db && !isLocalOnlyUser(cleanUid)) {
    const path = libId === SYSTEM_LIBRARY_ID
      ? `${DB_PATHS.USERS}/${cleanUid}/idiomMastery`
      : `${DB_PATHS.USERS}/${cleanUid}/idiomMasteryByLib/${libId}`;
    await db.ref(path).remove().catch(() => {});
  }
}

/**
 * 刪除某自訂題庫時一併清理該題庫獨立熟練紀錄
 */
export async function clearDeletedLibraryMastery(uid, db, masteryByLibrary, batchId) {
  if (!batchId || batchId === SYSTEM_LIBRARY_ID) return;
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  if (isMasteryByLibraryContainer(masteryByLibrary)) {
    delete masteryByLibrary[batchId];
    persistLibraryLocalCache(cleanUid, masteryByLibrary, batchId);
  }
  if (db && !isLocalOnlyUser(cleanUid)) {
    await db.ref(`${DB_PATHS.USERS}/${cleanUid}/idiomMasteryByLib/${batchId}`).remove().catch(() => {});
  }
}

// 向下相容舊名稱（只重置全系統題庫）
export async function resetAllMastery(uid, db, masteryMap) {
  return resetLibraryMastery(uid, db, masteryMap, SYSTEM_LIBRARY_ID);
}

export function getMasterySummary(idiomList = [], masteryMap = {}, threshold = DEFAULT_MASTERY_THRESHOLD) {
  const th = sanitizeThreshold(threshold);
  let masteredBankCount = 0;
  let readyCount = 0;

  if (Array.isArray(idiomList) && idiomList.length > 0) {
    idiomList.forEach((item) => {
      const st = Number(masteryMap[item._idKey] || 0);
      if (isInMasteredBank(st)) masteredBankCount++;
      else if (isReadyForMasteredBank(st, th)) readyCount++;
    });
    const total = idiomList.length;
    return {
      total,
      masteredBankCount,
      readyCount,
      autoMastered: readyCount,
      manualExcluded: masteredBankCount,
      excludedTotal: masteredBankCount,
      remaining: Math.max(0, total - masteredBankCount)
    };
  }

  Object.values(masteryMap || {}).forEach((raw) => {
    const st = Number(raw || 0);
    if (isInMasteredBank(st)) masteredBankCount++;
    else if (isReadyForMasteredBank(st, th)) readyCount++;
  });
  return {
    total: 0,
    masteredBankCount,
    readyCount,
    autoMastered: readyCount,
    manualExcluded: masteredBankCount,
    excludedTotal: masteredBankCount,
    remaining: 0
  };
}

/**
 * 確認納入熟練庫二次提醒彈窗（明確提醒：納入熟練庫後，後面考題不會再出現）
 */
export function confirmCommitMasteredModal(idiomNames = [], libraryName = SYSTEM_LIBRARY_NAME) {
  return new Promise((resolve) => {
    const existing = document.getElementById("chtidiom-master-confirm-modal");
    if (existing) existing.remove();

    const names = (idiomNames || []).filter(Boolean);
    const previewText = names.length <= 6
      ? names.join("、")
      : `${names.slice(0, 6).join("、")} 等共 ${names.length} 則`;
    const safeLib = String(libraryName || SYSTEM_LIBRARY_NAME)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const overlay = document.createElement("div");
    overlay.id = "chtidiom-master-confirm-modal";
    overlay.className = "fixed inset-0 z-[90] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto";
    overlay.innerHTML = `
      <div class="bg-white rounded-3xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 shadow-2xl border-2 border-amber-400 text-center space-y-4 my-auto animate-fade-in" onclick="event.stopPropagation()">
        <div class="w-14 h-14 rounded-2xl bg-amber-100 text-cinnabar flex items-center justify-center text-2xl mx-auto shadow-sm">
          <i class="fa-solid fa-triangle-exclamation"></i>
        </div>
        <div class="space-y-1.5">
          <h3 class="font-serif text-xl font-black text-indigoInk">確認納入「${safeLib}」熟練庫？</h3>
          <p class="text-sm font-black text-cinnabar bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
            納入熟練庫後，後面考題不會再出現！
          </p>
          ${names.length > 0 ? `
            <p class="text-xs text-inkText font-bold bg-paper border border-stone-200 rounded-xl px-3 py-2 text-left leading-relaxed">
              本次將納入（${names.length} 則）：<span class="text-indigoInk">${previewText.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</span>
            </p>
          ` : ""}
          <p class="text-[11px] text-mutedText pt-0.5">
            （僅影響「${safeLib}」的出題與進度；日後仍可於「個人資料 → 題庫設定」移回或重置本庫紀錄）
          </p>
        </div>
        <div class="flex gap-2.5 pt-1">
          <button type="button" id="mcm-cancel" class="flex-1 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-inkText font-bold text-sm cursor-pointer">
            取消
          </button>
          <button type="button" id="mcm-confirm" class="flex-1 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-black text-sm shadow cursor-pointer">
            確定納入熟練庫
          </button>
        </div>
      </div>
    `;

    const finish = (ok) => {
      overlay.remove();
      resolve(ok);
    };
    overlay.onclick = () => finish(false);
    overlay.querySelector("#mcm-cancel").onclick = () => finish(false);
    overlay.querySelector("#mcm-confirm").onclick = () => finish(true);
    document.body.appendChild(overlay);
  });
}

function shuffleArrayInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * 同步整理所有自訂題庫：
 * - autoRefill === false（僅手動加入）：只清理無效 key，絕不自動塞入成語
 * - autoRefill === true（自動填滿）：移出本庫已納入熟練名單 (999) 者，不足 fillSize 時依 Lv1→Lv4 同級隨機補滿（保留超過 fillSize 的手動加入成語，上限 100）
 */
export function reconcileCustomLibraries(idiomList = [], masteryByLibrary = {}, config = createDefaultMasteryConfig()) {
  const cfg = normalizeMasteryConfig(config);
  if (!Array.isArray(idiomList) || idiomList.length === 0) return cfg;
  const byId = new Set(idiomList.map((it) => it._idKey));

  const nextBatches = cfg.batches.map((batch) => {
    if (!batch.autoRefill) {
      return {
        ...batch,
        ids: batch.ids.filter((id) => byId.has(id)).slice(0, MAX_ITEMS_PER_BATCH)
      };
    }

    const libMap = getLibraryMasteryMap(masteryByLibrary, batch.id);
    const targetSize = Math.min(sanitizeFillSize(batch.fillSize), MAX_ITEMS_PER_BATCH);
    const kept = batch.ids
      .filter((id) => byId.has(id) && !isInMasteredBank(libMap[id]))
      .slice(0, MAX_ITEMS_PER_BATCH);
    const keptSet = new Set(kept);

    if (kept.length < targetSize) {
      const buckets = { Lv1: [], Lv2: [], Lv3: [], Lv4: [], OTHER: [] };
      idiomList.forEach((it) => {
        if (keptSet.has(it._idKey) || isInMasteredBank(libMap[it._idKey])) return;
        if (buckets[it.Level]) buckets[it.Level].push(it);
        else buckets.OTHER.push(it);
      });

      const orderedCandidates = [
        ...shuffleArrayInPlace(buckets.Lv1),
        ...shuffleArrayInPlace(buckets.Lv2),
        ...shuffleArrayInPlace(buckets.Lv3),
        ...shuffleArrayInPlace(buckets.Lv4),
        ...shuffleArrayInPlace(buckets.OTHER)
      ];

      const needed = targetSize - kept.length;
      for (let i = 0; i < Math.min(needed, orderedCandidates.length); i++) {
        kept.push(orderedCandidates[i]._idKey);
      }
    }

    return { ...batch, ids: kept };
  });

  const active = nextBatches.find((b) => b.id === cfg.activeBatchId) || nextBatches[0];
  return {
    ...cfg,
    activeBatchId: active.id,
    batches: nextBatches,
    activeBatchIds: [...active.ids]
  };
}

export function sanitizeCustomLibraries(idiomList = [], config = createDefaultMasteryConfig(), masteryByLibrary = {}) {
  return reconcileCustomLibraries(idiomList, masteryByLibrary, config);
}

// 向下相容舊名稱
export function reconcileActiveBatch(idiomList = [], masteryByLibrary = {}, config = createDefaultMasteryConfig()) {
  return reconcileCustomLibraries(idiomList, masteryByLibrary, config);
}

/**
 * 設定指定自訂題庫的補題模式（autoRefill: true 自動填滿 / false 僅手動加入）與填滿題數
 */
export function setBatchGroupFillConfig(config, batchId, { autoRefill, fillSize } = {}) {
  const cfg = normalizeMasteryConfig(config);
  const nextBatches = cfg.batches.map((b) => {
    if (b.id !== batchId) return b;
    return {
      ...b,
      autoRefill: autoRefill !== undefined ? Boolean(autoRefill) : b.autoRefill,
      fillSize: fillSize !== undefined ? sanitizeFillSize(fillSize) : b.fillSize
    };
  });
  return { ...cfg, batches: nextBatches };
}

/**
 * 新增一組個人自訂題庫（上限 10 組）
 */
export function createBatchGroup(config, { name = "", threshold = null, autoRefill = false, fillSize = DEFAULT_FILL_SIZE } = {}) {
  const cfg = normalizeMasteryConfig(config);
  if (cfg.batches.length >= MAX_BATCH_GROUPS) {
    return { ok: false, reason: "LIMIT_REACHED", batch: null, config: cfg };
  }
  const letters = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];
  const defaultLabel = `個人題庫 ${letters[cfg.batches.length] || (cfg.batches.length + 1)}`;
  const cleanName = String(name || "").trim().slice(0, 24) || defaultLabel;
  const cleanThreshold = sanitizeThreshold(threshold ?? cfg.systemThreshold);
  const newBatch = {
    id: `batch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    threshold: cleanThreshold,
    autoRefill: Boolean(autoRefill),
    fillSize: sanitizeFillSize(fillSize),
    ids: []
  };
  const nextBatches = [...cfg.batches, newBatch];
  return {
    ok: true,
    batch: newBatch,
    config: {
      ...cfg,
      activeBatchId: newBatch.id,
      batches: nextBatches,
      activeBatchIds: []
    }
  };
}

/**
 * 更名指定自訂題庫
 */
export function renameBatchGroup(config, batchId, newName) {
  const cfg = normalizeMasteryConfig(config);
  const clean = String(newName || "").trim().slice(0, 24);
  if (!clean) return { ok: false, config: cfg };
  const nextBatches = cfg.batches.map((b) => (b.id === batchId ? { ...b, name: clean } : b));
  return {
    ok: true,
    config: { ...cfg, batches: nextBatches }
  };
}

/**
 * 刪除指定自訂題庫（預設自訂題庫不可刪除，至少保留 1 組）
 */
export function deleteBatchGroup(config, batchId) {
  const cfg = normalizeMasteryConfig(config);
  if (cfg.batches.length <= 1 || isDefaultCustomBatch(cfg, batchId)) {
    return { ok: false, reason: "PROTECTED_DEFAULT", config: cfg };
  }
  const nextBatches = cfg.batches.filter((b) => b.id !== batchId);
  const nextActive = nextBatches.find((b) => b.id === cfg.activeBatchId) || nextBatches[0];
  const nextQuizLib = cfg.selectedQuizLibraryId === batchId ? SYSTEM_LIBRARY_ID : cfg.selectedQuizLibraryId;
  return {
    ok: true,
    config: {
      ...cfg,
      selectedQuizLibraryId: nextQuizLib,
      activeBatchId: nextActive.id,
      batches: nextBatches,
      activeBatchIds: [...nextActive.ids]
    }
  };
}

/**
 * 自選成語加入指定自訂題庫（累加至最前面，單庫上限 100 則）
 */
export function addIdiomToActiveBatch(idiomList = [], _mastery = {}, config = createDefaultMasteryConfig(), targetIdKey = "", batchId = null) {
  const cfg = normalizeMasteryConfig(config);
  const byId = new Map(idiomList.map((it) => [it._idKey, it]));
  if (!targetIdKey || !byId.has(targetIdKey)) {
    return { added: false, reason: "NOT_FOUND", config: cfg };
  }

  const targetBatch = getActiveBatch(cfg, batchId);
  if (targetBatch.ids.includes(targetIdKey)) {
    return { added: false, reason: "ALREADY_IN_BATCH", config: cfg };
  }
  if (targetBatch.ids.length >= MAX_ITEMS_PER_BATCH) {
    return { added: false, reason: "BATCH_FULL", config: cfg };
  }

  const nextIds = [targetIdKey, ...targetBatch.ids];
  const nextBatches = cfg.batches.map((b) => (b.id === targetBatch.id ? { ...b, ids: nextIds } : b));
  const active = nextBatches.find((b) => b.id === cfg.activeBatchId) || nextBatches[0];

  return {
    added: true,
    reason: "OK",
    batchCount: nextIds.length,
    config: {
      ...cfg,
      batches: nextBatches,
      activeBatchIds: [...active.ids]
    }
  };
}

/**
 * 批次加入多則成語至指定自訂題庫（自動去重、依輸入順序置於最前，單庫上限 MAX_ITEMS_PER_BATCH）
 */
export function addIdiomsBulkToActiveBatch(idiomList = [], _mastery = {}, config = createDefaultMasteryConfig(), targetIdKeys = [], batchId = null) {
  const cfg = normalizeMasteryConfig(config);
  const byId = new Map(idiomList.map((it) => [it._idKey, it]));
  const targetBatch = getActiveBatch(cfg, batchId);
  const existingSet = new Set(targetBatch.ids || []);

  const addedIds = [];
  const skippedDuplicateIds = [];
  const skippedFullIds = [];
  const seenInput = new Set();

  let remainingSlots = Math.max(0, MAX_ITEMS_PER_BATCH - existingSet.size);

  (targetIdKeys || []).forEach((rawId) => {
    const idKey = String(rawId || "").trim();
    if (!idKey || !byId.has(idKey) || seenInput.has(idKey)) return;
    seenInput.add(idKey);
    if (existingSet.has(idKey)) {
      skippedDuplicateIds.push(idKey);
      return;
    }
    if (remainingSlots <= 0) {
      skippedFullIds.push(idKey);
      return;
    }
    addedIds.push(idKey);
    existingSet.add(idKey);
    remainingSlots -= 1;
  });

  if (addedIds.length === 0) {
    return {
      addedCount: 0,
      addedIds,
      skippedDuplicateIds,
      skippedFullIds,
      batchCount: (targetBatch.ids || []).length,
      config: cfg
    };
  }

  const nextIds = [...addedIds, ...(targetBatch.ids || [])];
  const nextBatches = cfg.batches.map((b) => (b.id === targetBatch.id ? { ...b, ids: nextIds } : b));
  const active = nextBatches.find((b) => b.id === cfg.activeBatchId) || nextBatches[0];

  return {
    addedCount: addedIds.length,
    addedIds,
    skippedDuplicateIds,
    skippedFullIds,
    batchCount: nextIds.length,
    config: {
      ...cfg,
      batches: nextBatches,
      activeBatchIds: [...active.ids]
    }
  };
}

/**
 * 智慧解析貼上的成語清單或整段文字（雙重比對：精準切詞＋全文自動掃描＋錯字相似成語建議）
 */
export function parseBulkIdiomText(idiomList = [], rawText = "") {
  const text = String(rawText || "").trim();
  if (!text) return { matchedItems: [], unmatchedEntries: [] };

  const matchedMap = new Map(); // _idKey -> { item, pos }

  // 1. 全文掃描：就算貼入整段 LINE 訊息或課文，也能依出現順序自動抓出題庫內收錄的所有成語
  idiomList.forEach((it) => {
    const w = String(it?.Cidioms || "").trim();
    if (!w) return;
    const pos = text.indexOf(w);
    if (pos >= 0 && !matchedMap.has(it._idKey)) {
      matchedMap.set(it._idKey, { item: it, pos });
    }
  });

  const matchedItems = [...matchedMap.values()]
    .sort((a, b) => a.pos - b.pos)
    .map((x) => x.item);
  const matchedWords = matchedItems.map((it) => it.Cidioms);

  // 2. 切詞抓出「疑似成語但題庫查無此詞」的項目（如手打錯字、未收錄成語），並提供相似成語建議
  const rawTokens = text
    .split(/[\r\n、,，;；。！？!?/／|｜\t\s　]+/)
    .map((tok) =>
      tok
        .replace(/^[\d０-９a-zA-Z]+[.．、:：)）\]】\-－—\s]*/, "")
        .replace(/^[①-⑳•●◆■★☆\-－—]+/, "")
        .replace(/^[\s「」『』【】《》〈〉（）()""''\[\]]+|[\s「」『』【】《》〈〉（）()""''\[\]]+$/g, "")
        .trim()
    )
    .filter(Boolean);

  const seenUnmatched = new Set();
  const unmatchedEntries = [];

  const findSuggestions = (token) => {
    const chars = [...token];
    const charSet = new Set(chars);
    if (chars.length < 3 || chars.length > 8) return [];
    const scored = [];
    idiomList.forEach((it) => {
      const w = String(it?.Cidioms || "");
      const wChars = [...w];
      if (Math.abs(wChars.length - chars.length) > 1) return;
      let overlap = 0;
      let posMatch = 0;
      wChars.forEach((ch, idx) => {
        if (charSet.has(ch)) overlap += 1;
        if (chars[idx] === ch) posMatch += 1;
      });
      if (overlap >= 2 && (posMatch >= 2 || overlap >= 3)) {
        scored.push({ item: it, score: posMatch * 3 + overlap * 2 });
      }
    });
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 3).map((x) => x.item);
  };

  rawTokens.forEach((tok) => {
    if (seenUnmatched.has(tok)) return;
    // 只針對含中文字且長度 3~8 的片段檢查是否為未對到的成語（避免把純數字或整段長句子誤判為查無成語）
    const cjkOnly = tok.replace(/[^\u4e00-\u9fff]/g, "");
    if (cjkOnly.length < 3 || cjkOnly.length > 8) return;
    // 若該片段已被任一比對成功的成語涵蓋，跳過
    if (matchedWords.some((w) => tok.includes(w) || w.includes(cjkOnly))) return;
    seenUnmatched.add(tok);
    unmatchedEntries.push({
      token: cjkOnly,
      suggestions: findSuggestions(cjkOnly)
    });
  });

  return { matchedItems, unmatchedEntries };
}

/**
 * 將單則成語從指定自訂題庫移出
 */
export function removeIdiomFromBatch(config, targetIdKey, batchId = null) {
  const cfg = normalizeMasteryConfig(config);
  const targetBatch = getActiveBatch(cfg, batchId);
  const nextIds = targetBatch.ids.filter((id) => id !== targetIdKey);
  const nextBatches = cfg.batches.map((b) => (b.id === targetBatch.id ? { ...b, ids: nextIds } : b));
  const active = nextBatches.find((b) => b.id === cfg.activeBatchId) || nextBatches[0];

  return {
    ...cfg,
    batches: nextBatches,
    activeBatchIds: [...active.ids]
  };
}

/**
 * 依選中題庫組合本回合出題池：
 * - libraryId === "system"：從傳入的 idiomList（已套用難度篩選）中依全系統題庫熟練進度過濾與排序
 * - libraryId 為自訂題庫 id：嚴格只從該自訂題庫收錄的成語出題，並依「該題庫自己的熟練進度」過濾與排序
 */
export function buildQuizPool(idiomList = [], masteryOrByLib = {}, config = createDefaultMasteryConfig(), options = {}) {
  const cfg = normalizeMasteryConfig(config);
  const {
    excludeMastered = true,
    libraryId = null,
    useBatch = false,
    batchId = null
  } = options;

  const resolvedLibId = libraryId || (useBatch ? (batchId || cfg.activeBatchId) : SYSTEM_LIBRARY_ID);
  const libMeta = getLibraryMeta(cfg, resolvedLibId);
  const libMap = getLibraryMasteryMap(masteryOrByLib, libMeta.id);

  let baseList = idiomList;
  if (!libMeta.isSystem) {
    const idSet = new Set(libMeta.ids || []);
    baseList = idiomList.filter((it) => idSet.has(it._idKey));
  }

  const filtered = excludeMastered
    ? baseList.filter((it) => !isInMasteredBank(libMap[it._idKey]))
    : [...baseList];

  return filtered
    .map((item) => ({
      item,
      st: getCorrectCount(libMap[item._idKey]),
      rand: Math.random()
    }))
    .sort((a, b) => (a.st !== b.st ? a.st - b.st : a.rand - b.rand))
    .map((e) => e.item);
}

/**
 * 產生測驗設定頁用的「出題題庫」下拉選單選項資料
 */
export function listQuizLibraryOptions(config, systemTotalCount = 0) {
  const cfg = normalizeMasteryConfig(config);
  return [
    {
      id: SYSTEM_LIBRARY_ID,
      name: SYSTEM_LIBRARY_NAME,
      isSystem: true,
      count: systemTotalCount,
      threshold: cfg.systemThreshold
    },
    ...cfg.batches.map((b) => ({
      id: b.id,
      name: b.name,
      isSystem: false,
      count: b.ids.length,
      threshold: b.threshold,
      autoRefill: Boolean(b.autoRefill),
      fillSize: sanitizeFillSize(b.fillSize)
    }))
  ];
}

function hasIdiomListContent(raw) {
  return String(raw || "")
    .split(/[、,，;；\s]+/)
    .some((s) => s.trim().length >= 2);
}

/**
 * 解包 CHTidiom_Index 極簡目錄字串（Cidioms|Level|tag1|tag2|tag3|tag4|flags）
 * 僅含公開成語名稱與分類／旗標，不含解釋、例句、注音、近反義與錯別字內容
 */
export function parseIndexRecord(idKey, rawVal) {
  if (rawVal && typeof rawVal === "object") {
    return normalizeIdiomRecord(rawVal, idKey);
  }
  const parts = String(rawVal || "").split("|");
  const flags = parts[6] || "";
  return {
    _idKey: idKey,
    _indexOnly: true,
    ID: String(idKey || "").replace(/^ID_/, ""),
    Cidioms: String(parts[0] || "").trim(),
    注音: "",
    Level: normalizeLevelKey(parts[1]),
    tag1: String(parts[2] || "").trim(),
    tag2: String(parts[3] || "").trim(),
    tag3: String(parts[4] || "").trim(),
    tag4: String(parts[5] || "").trim(),
    hasSyn: flags[0] === "1",
    hasAnt: flags[1] === "1",
    hasTypo: flags[2] === "1",
    近義成語: "",
    反義成語: "",
    結構: "",
    exp1: "",
    exp2: "",
    exp3: "",
    exp4: "",
    sentencesLow: [],
    sentencesMid: [],
    sentencesEdu: [],
    typos: ""
  };
}

/**
 * 標準化成語資料物件（對齊新版 28 欄：4 解釋 + 3 級例句 + 錯別字1）
 */
export function normalizeIdiomRecord(raw = {}, key = "") {
  const idKey = key || raw._idKey || `ID_${raw.ID || raw.id || Math.random().toString(36).slice(2, 8)}`;

  const sentencesLow = normalizeStringArray(
    raw.sentencesLow || [raw["低年級例句1"], raw["低年級例句2"], raw["低年級例句3"], raw["低年級例句4"]]
  );
  const sentencesMid = normalizeStringArray(
    raw.sentencesMid || [
      raw["中高年級例句1"],
      raw["中高年級例句2"],
      raw["中高年級例句3"],
      raw["中高年級例句4"],
      raw["中年級例句4"]
    ]
  );
  const sentencesEdu = normalizeStringArray(
    raw.sentencesEdu || [raw["教育部例句1"], raw["教育部例句2"], raw["教育部例句3"], raw["教育部例句4"]]
  );

  const synText = String(raw["近義成語"] ?? raw.synonyms ?? "").trim();
  const antText = String(raw["反義成語"] ?? raw.antonyms ?? "").trim();
  const typoText = String(raw.typos ?? raw["錯別字1"] ?? "").trim();

  return {
    _idKey: idKey,
    _indexOnly: false,
    ID: String(raw.ID ?? raw.id ?? idKey),
    Cidioms: String(raw.Cidioms ?? raw.idiom ?? "").trim(),
    注音: String(raw["注音"] ?? raw.zhuyin ?? "").trim(),
    Level: normalizeLevelKey(raw.Level ?? raw.level),
    tag1: String(raw.tag1 ?? raw["tag1(自粗)"] ?? "").trim(),
    tag2: String(raw.tag2 ?? raw["tag2(自細)"] ?? "").trim(),
    tag3: String(raw.tag3 ?? raw["tag3(部粗)"] ?? "").trim(),
    tag4: String(raw.tag4 ?? raw["tag4(部細)"] ?? "").trim(),
    hasSyn: typeof raw.hasSyn === "boolean" ? raw.hasSyn : hasIdiomListContent(synText),
    hasAnt: typeof raw.hasAnt === "boolean" ? raw.hasAnt : hasIdiomListContent(antText),
    hasTypo: typeof raw.hasTypo === "boolean" ? raw.hasTypo : Boolean(typoText),
    近義成語: synText,
    反義成語: antText,
    結構: String(raw["結構"] ?? raw.structure ?? "").trim(),
    exp1: String(raw.exp1 ?? raw["初級解釋"] ?? "").trim(),
    exp2: String(raw.exp2 ?? raw["中級解釋"] ?? "").trim(),
    exp3: String(raw.exp3 ?? raw["高級解釋"] ?? "").trim(),
    exp4: String(raw.exp4 ?? raw["官方解釋"] ?? "").trim(),
    sentencesLow,
    sentencesMid,
    sentencesEdu,
    typos: typoText
  };
}

export async function loadSharedIdiomBank(db = getFirebaseDb(), options = {}) {
  const { trialOnly = false } = options;

  if (trialOnly) {
    if (Array.isArray(cachedTrialBankList) && cachedTrialBankList.length > 0) {
      registerIdiomZhuyinBank(cachedTrialBankList);
      return cachedTrialBankList;
    }
    if (!db) {
      cachedTrialBankList = FALLBACK_DEMO_IDIOMS.map((r) => normalizeIdiomRecord(r, r._idKey));
      registerIdiomZhuyinBank(cachedTrialBankList);
      return cachedTrialBankList;
    }
    if (!cachedTrialBankPromise) {
      cachedTrialBankPromise = db.ref(DB_PATHS.TRIAL_50).once("value")
        .then(async (snap) => {
          if (snap.exists() && snap.val()) {
            const raw = snap.val();
            const entries = Array.isArray(raw)
              ? raw.map((v, i) => [v?._idKey || `T_${i}`, v]).filter(([, v]) => v)
              : Object.entries(raw);
            cachedTrialBankList = entries.map(([k, v]) => normalizeIdiomRecord(v, k)).filter((x) => x.Cidioms);
            if (cachedTrialBankList.length > 0) {
              registerIdiomZhuyinBank(cachedTrialBankList);
              return cachedTrialBankList;
            }
          }
          const fallbackSnap = await db.ref(DB_PATHS.CORE_BASIC).limitToFirst(50).once("value").catch(() => null);
          if (fallbackSnap?.exists?.() && fallbackSnap.val()) {
            cachedTrialBankList = Object.entries(fallbackSnap.val())
              .map(([k, v]) => normalizeIdiomRecord(v, k))
              .filter((x) => x.Cidioms);
            if (cachedTrialBankList.length > 0) {
              registerIdiomZhuyinBank(cachedTrialBankList);
              return cachedTrialBankList;
            }
          }
          cachedTrialBankList = FALLBACK_DEMO_IDIOMS.map((r) => normalizeIdiomRecord(r, r._idKey));
          registerIdiomZhuyinBank(cachedTrialBankList);
          return cachedTrialBankList;
        })
        .catch(() => {
          cachedTrialBankPromise = null;
          const fb = FALLBACK_DEMO_IDIOMS.map((r) => normalizeIdiomRecord(r, r._idKey));
          registerIdiomZhuyinBank(fb);
          return fb;
        });
    }
    return cachedTrialBankPromise;
  }

  if (Array.isArray(cachedFullBankList) && cachedFullBankList.length > 0) {
    if (!cachedFullBankList[0]?._indexOnly) {
      registerIdiomZhuyinBank(cachedFullBankList);
    }
    return cachedFullBankList;
  }
  if (!db) {
    cachedFullBankList = FALLBACK_DEMO_IDIOMS.map((r) => normalizeIdiomRecord(r, r._idKey));
    registerIdiomZhuyinBank(cachedFullBankList);
    return cachedFullBankList;
  }

  if (!cachedFullBankPromise) {
    cachedFullBankPromise = (async () => {
      try {
        // 1. 先檢查 IndexedDB 的極簡目錄快取（比對 meta/versions.idioms，未更新則 0 流量載入）
        const versions = await getRemoteVersions(db);
        const remoteVer = Number(versions?.idioms || 0);
        const cachedIdx = await idbGet(INDEX_IDB_KEY);
        if (cachedIdx?.data && typeof cachedIdx.data === "object") {
          const versionOk = remoteVer > 0
            ? Number(cachedIdx.version || 0) === remoteVer
            : (Date.now() - Number(cachedIdx.savedAt || 0)) < INDEX_FALLBACK_TTL_MS;
          if (versionOk) {
            const parsed = Object.entries(cachedIdx.data)
              .map(([k, v]) => parseIndexRecord(k, v))
              .filter((x) => x.Cidioms);
            if (parsed.length > 0) {
              cachedFullBankList = parsed;
              return cachedFullBankList;
            }
          }
        }

        // 2. 優先讀取極簡純目錄 CHTidiom_Index（約 50~90 KB，不含解釋／例句，開考才單筆抓）
        const idxSnap = await db.ref(DB_PATHS.INDEX).once("value").catch(() => null);
        if (idxSnap?.exists?.() && idxSnap.val() && typeof idxSnap.val() === "object") {
          const rawIdx = idxSnap.val();
          const parsed = Object.entries(rawIdx)
            .map(([k, v]) => parseIndexRecord(k, v))
            .filter((x) => x.Cidioms);
          if (parsed.length > 0) {
            cachedFullBankList = parsed;
            await idbSet(INDEX_IDB_KEY, {
              version: remoteVer || 0,
              savedAt: Date.now(),
              data: rawIdx
            });
            return cachedFullBankList;
          }
        }

        // 3. 向下相容降級：若老師尚未執行新版 GAS 同步（雲端尚無 CHTidiom_Index），暫時回退讀取 CHTidiom_Core_Basic
        const snap = await db.ref(DB_PATHS.CORE_BASIC).once("value").catch(() => null);
        if (snap?.exists?.() && snap.val()) {
          cachedFullBankList = Object.entries(snap.val())
            .map(([k, v]) => normalizeIdiomRecord(v, k))
            .filter((x) => x.Cidioms);
          if (cachedFullBankList.length > 0) {
            registerIdiomZhuyinBank(cachedFullBankList);
            return cachedFullBankList;
          }
        }

        cachedFullBankList = FALLBACK_DEMO_IDIOMS.map((r) => normalizeIdiomRecord(r, r._idKey));
        registerIdiomZhuyinBank(cachedFullBankList);
        return cachedFullBankList;
      } catch {
        cachedFullBankPromise = null;
        const fb = FALLBACK_DEMO_IDIOMS.map((r) => normalizeIdiomRecord(r, r._idKey));
        registerIdiomZhuyinBank(fb);
        return fb;
      }
    })();
  }

  return cachedFullBankPromise;
}

export function getCachedBasic(idKey) {
  if (!idKey || !basicLruCache.has(idKey)) return null;
  const val = basicLruCache.get(idKey);
  basicLruCache.delete(idKey);
  basicLruCache.set(idKey, val);
  return val;
}

function setCachedBasic(idKey, val) {
  if (!idKey) return;
  if (basicLruCache.has(idKey)) basicLruCache.delete(idKey);
  basicLruCache.set(idKey, val || {});
  while (basicLruCache.size > MAX_BASIC_CACHE_SIZE) {
    const oldest = basicLruCache.keys().next().value;
    basicLruCache.delete(oldest);
  }
}

export function getCachedDetail(idKey) {
  if (!idKey || !detailLruCache.has(idKey)) return null;
  const val = detailLruCache.get(idKey);
  detailLruCache.delete(idKey);
  detailLruCache.set(idKey, val);
  return val;
}

function setCachedDetail(idKey, val) {
  if (!idKey) return;
  if (detailLruCache.has(idKey)) detailLruCache.delete(idKey);
  detailLruCache.set(idKey, val || {});
  while (detailLruCache.size > MAX_DETAIL_CACHE_SIZE) {
    const oldest = detailLruCache.keys().next().value;
    detailLruCache.delete(oldest);
  }
}

/**
 * 單筆按需載入成語基本內容（CHTidiom_Core_Basic/$idKey：注音、近反義、初級/中級解釋、錯別字）
 * - 僅針對 _indexOnly 項目發送單筆請求，並限額快取於記憶體 LRU（不落盤）
 */
export async function fetchIdiomBasicsOnDemand(db = getFirebaseDb(), items = []) {
  if (!Array.isArray(items) || items.length === 0) return items;

  const missingMap = new Map();
  items.forEach((it) => {
    if (it?._idKey && it._indexOnly && !basicLruCache.has(it._idKey)) {
      missingMap.set(it._idKey, it);
    }
  });

  if (db && missingMap.size > 0) {
    await Promise.all(
      [...missingMap.keys()].map((idKey) =>
        db.ref(`${DB_PATHS.CORE_BASIC}/${idKey}`).once("value")
          .then((snap) => {
            setCachedBasic(idKey, snap.exists() ? snap.val() : {});
          })
          .catch(() => setCachedBasic(idKey, {}))
      )
    );
  }

  const hydrated = items.map((it) => {
    if (!it?._idKey || !it._indexOnly) return it;
    const basic = getCachedBasic(it._idKey);
    if (!basic || Object.keys(basic).length === 0) return it;
    return normalizeIdiomRecord({ ...it, ...basic }, it._idKey);
  });

  registerIdiomZhuyinBank(hydrated.filter((x) => x?.Cidioms && x?.注音));
  return hydrated;
}

export async function fetchIdiomDetailsOnDemand(db = getFirebaseDb(), items = []) {
  if (!Array.isArray(items) || items.length === 0) return items;

  // 若項目目前僅有索引資料，先單筆補齊 CHTidiom_Core_Basic/$idKey，再補齊 CHTidiom_Core_Details/$idKey
  const withBasic = await fetchIdiomBasicsOnDemand(db, items);

  const missingIds = [...new Set(
    withBasic.filter((it) => it?._idKey && !detailLruCache.has(it._idKey)).map((it) => it._idKey)
  )];

  if (db && missingIds.length > 0) {
    await Promise.all(
      missingIds.map((idKey) =>
        db.ref(`${DB_PATHS.CORE_DETAILS}/${idKey}`).once("value")
          .then((snap) => {
            setCachedDetail(idKey, snap.exists() ? snap.val() : {});
          })
          .catch(() => setCachedDetail(idKey, {}))
      )
    );
  }

  const enriched = withBasic.map((it) => {
    const detail = getCachedDetail(it._idKey);
    if (!detail || Object.keys(detail).length === 0) return it;
    return normalizeIdiomRecord({ ...it, ...detail }, it._idKey);
  });

  registerIdiomZhuyinBank(enriched.filter((x) => x?.Cidioms && x?.注音));
  return enriched;
}

export function filterIdiomsByCriteria(list = [], criteria = {}) {
  const { level = "ALL", tag1 = "ALL", tag2 = "ALL", tag3 = "ALL", structure = "ALL", keyword = "" } = criteria;
  const kw = String(keyword || "").trim();

  return list.filter((it) => {
    if (level !== "ALL" && it.Level !== level) return false;
    if (tag1 !== "ALL" && it.tag1 !== tag1) return false;
    if (tag2 !== "ALL" && it.tag2 !== tag2) return false;
    if (tag3 !== "ALL" && it.tag3 !== tag3) return false;
    if (structure !== "ALL" && it.結構 !== structure) return false;
    if (kw) {
      const hay = `${it.Cidioms} ${it.注音} ${it.exp1} ${it.exp2} ${it.tag1} ${it.tag2} ${it.結構}`;
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
}

export function extractFilterFacets(list = []) {
  const tag1Set = new Set();
  const tag2Set = new Set();
  const tag3Set = new Set();
  const structureSet = new Set();

  list.forEach((it) => {
    if (it.tag1) tag1Set.add(it.tag1);
    if (it.tag2) tag2Set.add(it.tag2);
    if (it.tag3) tag3Set.add(it.tag3);
    if (it.結構 && it.結構 !== "一般") structureSet.add(it.結構);
  });

  return {
    tag1List: [...tag1Set].sort(),
    tag2List: [...tag2Set].sort(),
    tag3List: [...tag3Set].sort(),
    structureList: [...structureSet].sort()
  };
}
