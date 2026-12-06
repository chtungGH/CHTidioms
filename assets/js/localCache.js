// assets/js/localCache.js
// 輕量版本化本機快取（IndexedDB ＋ 記憶體 Session 快取）
// - 僅供快取「公開目錄／靜態中繼資料」（如 CHTidiom_Index、閱讀篇目、卡牌／頭像圖鑑、公告）
// - 絕不將 CHTidiom_Core_Basic / CHTidiom_Core_Details 的成語解釋與例句整包寫入磁碟

import { DB_PATHS } from "./firebaseConfig.js";

const IDB_NAME = "chtidiom_public_cache_v1";
const IDB_STORE = "kv";
const FALLBACK_TTL_MS = 12 * 60 * 60 * 1000; // 若遠端尚未建立 meta/versions，預設 12 小時內重用本機快取

let dbOpenPromise = null;
let sessionVersionsPromise = null;
let sessionVersionsObj = null;
const memoryCache = new Map();

function openIdb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbOpenPromise) return dbOpenPromise;

  dbOpenPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbOpenPromise;
}

export async function idbGet(key) {
  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbSet(key, value) {
  const db = await openIdb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/**
 * 每個瀏覽 Session 只讀一次 meta/versions（約 100 bytes），用於比對各靜態資料是否有同步更新
 */
export async function getRemoteVersions(db) {
  if (sessionVersionsObj) return sessionVersionsObj;
  if (!db) return {};
  if (!sessionVersionsPromise) {
    sessionVersionsPromise = db.ref(DB_PATHS.META_VERSIONS).once("value")
      .then((snap) => {
        sessionVersionsObj = snap.exists() && snap.val() && typeof snap.val() === "object" ? snap.val() : {};
        return sessionVersionsObj;
      })
      .catch(() => {
        sessionVersionsObj = {};
        return sessionVersionsObj;
      });
  }
  return sessionVersionsPromise;
}

/**
 * 通用版本化快取讀取器（先看記憶體 → 再看 IndexedDB 版本比對 → 未命中才打 Firebase）
 */
export async function fetchVersionedData(db, { cacheKey, versionKey, fetcher, ttlMs = FALLBACK_TTL_MS }) {
  if (memoryCache.has(cacheKey)) {
    return memoryCache.get(cacheKey);
  }

  const versions = await getRemoteVersions(db);
  const remoteVer = Number(versions?.[versionKey] || 0);

  const cached = await idbGet(cacheKey);
  if (cached && cached.data !== undefined && cached.data !== null) {
    const versionMatches = remoteVer > 0
      ? Number(cached.version || 0) === remoteVer
      : (Date.now() - Number(cached.savedAt || 0)) < ttlMs;

    if (versionMatches) {
      memoryCache.set(cacheKey, cached.data);
      return cached.data;
    }
  }

  const fresh = await fetcher();
  if (fresh !== null && fresh !== undefined) {
    memoryCache.set(cacheKey, fresh);
    await idbSet(cacheKey, {
      version: remoteVer || 0,
      savedAt: Date.now(),
      data: fresh
    });
  }
  return fresh;
}
