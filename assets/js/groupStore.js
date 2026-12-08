// assets/js/groupStore.js
// 共學小組核心資料引擎（完全隔離於主站資料，只增不改；支援 Firebase RTDB 即時同步＋雙層隱形開關＋無規則時本機模擬降級）

import { DB_PATHS, getFirebaseDb } from "./firebaseConfig.js";
import { isTrialMode } from "./accessGate.js";

const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;
const LOCAL_BETA_KEY = "chtidiom_beta_groups";
const LOCAL_SANDBOX_KEY = "chtidiom_groups_local_sandbox_v1";
const LOCAL_USER_GROUPS_PREFIX = "chtidiom_user_groups_";
const MAX_GROUP_MEMBERS = 30;
const MAX_GROUPS_STUDENT = 1;
const MAX_GROUPS_MANAGER = 20;
const MAX_FEED_ITEMS = 40;
const MAX_DAILY_CHEERS_SENT = 3;
const CHEER_SENDER_PTS = 2;
const CHEER_RECEIVER_PTS = 3;
const MAX_DAILY_CHEER_RECV_PTS = 15;

const INVITE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const CHEER_PRESETS = [
  { key: "effort", icon: "💪", label: "你今天好努力！" },
  { key: "fire", icon: "🔥", label: "一起衝上第一名！" },
  { key: "star", icon: "🌟", label: "成語小達人就是你！" },
  { key: "book", icon: "📚", label: "明天也要一起加油！" }
];

export const FEED_REACTION_PRESETS = [
  { key: "fire", icon: "🔥", label: "太強了" },
  { key: "clap", icon: "👏", label: "拍拍手" },
  { key: "star", icon: "🌟", label: "沾歐氣" },
  { key: "heart", icon: "❤️", label: "喜歡" },
  { key: "thumb", icon: "👍", label: "讚" }
];

let cachedFeatureFlag = null;
let usingLocalSandbox = false;
let sandboxNoticeReason = "";

// ==================== 台灣時區日期／週別／月別計算 ====================
export function getTaipeiDateParts(ms = Date.now()) {
  const dt = new Date(Number(ms || Date.now()) + TAIPEI_OFFSET_MS);
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
    dow: dt.getUTCDay() // 0=Sun, 1=Mon...
  };
}

export function getTaipeiTodayKey(ms = Date.now()) {
  const { year, month, day } = getTaipeiDateParts(ms);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function getTaipeiMonthKey(ms = Date.now()) {
  const { year, month } = getTaipeiDateParts(ms);
  return `${year}-${String(month).padStart(2, "0")}`;
}

// ISO 8601 週別（每週一 00:00 台灣時間自動切新週：YYYY-Www）
export function getTaipeiWeekKey(ms = Date.now()) {
  const dt = new Date(Number(ms || Date.now()) + TAIPEI_OFFSET_MS);
  const d = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

// 決定性亂數種子（每日同卷使用：相同 groupId + date 永遠抽出相同題組）
export function hashSeed(str) {
  let h = 2166136261;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createSeededRng(seedStr) {
  let a = hashSeed(seedStr) || 1;
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const GROUP_LEVEL_OPTIONS = [
  { key: "ALL", label: "全部混合 (Lv1~Lv4)", levels: ["Lv1", "Lv2", "Lv3", "Lv4"] },
  { key: "Lv1", label: "初級 (Lv1)", levels: ["Lv1"] },
  { key: "Lv2", label: "中級 (Lv2)", levels: ["Lv2"] },
  { key: "Lv3", label: "中高級 (Lv3)", levels: ["Lv3"] },
  { key: "Lv4", label: "高級 (Lv4)", levels: ["Lv4"] },
  { key: "Lv1_Lv2", label: "國小基礎 (初＋中級)", levels: ["Lv1", "Lv2"] },
  { key: "Lv3_Lv4", label: "進階會考 (中高＋高級)", levels: ["Lv3", "Lv4"] }
];

export function getGroupLevelOptionLabel(levelKey = "ALL") {
  return GROUP_LEVEL_OPTIONS.find((o) => o.key === levelKey)?.label || "全部混合 (Lv1~Lv4)";
}

export function filterBankByGroupLevel(bank = [], levelKey = "ALL") {
  const list = Array.isArray(bank) ? bank.filter((it) => it && (it._idKey || it.ID) && it.Cidioms) : [];
  const opt = GROUP_LEVEL_OPTIONS.find((o) => o.key === levelKey);
  if (!opt || opt.key === "ALL") return list;
  const set = new Set(opt.levels);
  const filtered = list.filter((it) => set.has(String(it.Level || "Lv1").trim()));
  return filtered.length >= 4 ? filtered : list;
}

export function pickDailyChallengeIdioms(bank = [], groupId = "", dateKey = getTaipeiTodayKey(), countOrOpts = 10) {
  const opts = typeof countOrOpts === "number"
    ? { count: countOrOpts, level: "ALL", sourceKey: "system", sourceIds: null }
    : {
        count: Number(countOrOpts?.count || 10),
        level: String(countOrOpts?.level || "ALL"),
        sourceKey: String(countOrOpts?.sourceKey || "system"),
        sourceIds: Array.isArray(countOrOpts?.sourceIds) ? countOrOpts.sourceIds : null
      };

  const safeCount = Math.max(4, Math.min(20, Math.round(opts.count || 10)));
  let pool = Array.isArray(bank) ? bank.filter((it) => it && (it._idKey || it.ID) && it.Cidioms) : [];
  if (opts.sourceIds && opts.sourceIds.length >= 4) {
    const idSet = new Set(opts.sourceIds);
    const matched = pool.filter((it) => idSet.has(it._idKey));
    if (matched.length >= 4) pool = matched;
  } else {
    pool = filterBankByGroupLevel(pool, opts.level);
  }
  if (pool.length === 0) return [];

  const sorted = [...pool].sort((a, b) => String(a._idKey || a.ID).localeCompare(String(b._idKey || b.ID)));
  const rng = createSeededRng(`CHT_DAILY::${groupId}::${dateKey}::${opts.sourceKey}::${opts.level}::${safeCount}`);
  const arr = [...sorted];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, Math.min(safeCount, arr.length));
}

// ==================== 雙層隱形開關（Feature Flag） ====================
function isLocalDevHost() {
  if (typeof window === "undefined") return false;
  const h = String(window.location?.hostname || "").toLowerCase();
  return h === "127.0.0.1" || h === "localhost";
}

export function syncBetaQueryParam() {
  if (typeof window === "undefined") return;
  try {
    const params = new URLSearchParams(window.location.search || "");
    const beta = String(params.get("beta") || "").trim().toLowerCase();
    if (beta === "groups" || beta === "1" || beta === "on") {
      localStorage.setItem(LOCAL_BETA_KEY, "1");
    } else if (beta === "off" || beta === "0") {
      localStorage.removeItem(LOCAL_BETA_KEY);
    }
  } catch {}
}

export function isLocalBetaOptIn() {
  try {
    return localStorage.getItem(LOCAL_BETA_KEY) === "1";
  } catch {
    return false;
  }
}

const SANDBOX_ROLE_KEY = "chtidiom_groups_sandbox_role";
const ACTIVE_GROUP_KEY = "chtidiom_active_group_id";

export function getSandboxPreviewRole() {
  try {
    const v = localStorage.getItem(SANDBOX_ROLE_KEY);
    if (v === "teacher" || v === "student" || v === "locked") return v;
    return "admin";
  } catch {
    return "admin";
  }
}

export function setSandboxPreviewRole(role = "admin") {
  const safe = ["admin", "teacher", "student", "locked"].includes(role) ? role : "admin";
  try {
    localStorage.setItem(SANDBOX_ROLE_KEY, safe);
  } catch {}
  return safe;
}

/**
 * 評估「共學小組」入口狀態（未購買者顯示為灰色鎖定狀態吸引升級；已購買者才可啟用）：
 * - 1A 規則：僅「管理者 (admin)」可建立新小組；「老師 (teacher)」可管理所屬小組但不能自建新群；「學生」純參與
 * - 2A 規則：一般學生最多 1 群（換群須先退出原群）；管理者／老師最多 20 群（方便帶多班）
 */
export async function resolveGroupsFeatureEnabled(db = getFirebaseDb()) {
  syncBetaQueryParam();
  const uid = window.UserStore?.getState?.()?.userId || "50TEST";
  const localOptIn = isLocalBetaOptIn();
  const localDev = isLocalDevHost();
  const previewRole = getSandboxPreviewRole();

  let globalFlag = null;
  let userPurchasedGroup = false;
  let dbGroupRole = "student";
  let isDbStrictAdmin = false;
  let isDbGroupAdmin = false;
  let defaultInviteCode = "";

  if (db) {
    try {
      const [gSnap, licSnap] = await Promise.all([
        db.ref("systemConfig/featureFlags/groupsEnabled").once("value").catch(() => null),
        uid && uid !== "50TEST" && uid !== "GUEST"
          ? db.ref(`${DB_PATHS.LICENSES}/${uid}`).once("value").catch(() => null)
          : Promise.resolve(null)
      ]);
      if (gSnap && gSnap.exists()) globalFlag = Boolean(gSnap.val());
      if (licSnap && licSnap.exists()) {
        const lic = licSnap.val() || {};
        const role = String(lic.groupRole || "").trim().toLowerCase();
        const explicitlyDisabled = lic.groupEnabled === false;
        if (!explicitlyDisabled) {
          if (role === "admin") dbGroupRole = "admin";
          else if (role === "teacher") dbGroupRole = "teacher";
          else dbGroupRole = "student";
        }
        isDbStrictAdmin = !explicitlyDisabled && dbGroupRole === "admin";
        isDbGroupAdmin = !explicitlyDisabled && Boolean(lic.isGroupAdmin === true || dbGroupRole === "admin" || dbGroupRole === "teacher");
        userPurchasedGroup = !explicitlyDisabled && Boolean(
          lic.groupEnabled === true ||
          lic.betaGroups === true ||
          isDbGroupAdmin
        );
        defaultInviteCode = String(lic.defaultInviteCode || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
      }
    } catch {}
  }

  // 全站緊急止血開關：僅當 Firebase 明確設為 false 時，一般用戶整顆隱藏
  const showNavTeaser = globalFlag !== false || Boolean(isDbGroupAdmin || localDev || localOptIn);

  let enabled = false;
  if (globalFlag === false) {
    enabled = Boolean(isDbGroupAdmin || ((localDev || localOptIn) && previewRole !== "locked"));
  } else if (userPurchasedGroup) {
    enabled = true;
  } else if (localDev || localOptIn) {
    enabled = previewRole !== "locked";
  } else {
    // 正式站未購買用戶：導覽列看得到但為「灰色鎖定（inactive）」狀態
    enabled = false;
  }

  cachedFeatureFlag = {
    showNavTeaser,
    enabled,
    locked: showNavTeaser && !enabled,
    globalFlag,
    userPurchasedGroup,
    dbGroupRole,
    isDbStrictAdmin,
    isDbGroupAdmin,
    defaultInviteCode,
    localOptIn,
    localDev
  };
  return cachedFeatureFlag;
}

export function getCachedGroupsFeatureState() {
  if (cachedFeatureFlag) return cachedFeatureFlag;
  const localDev = isLocalDevHost();
  const localOptIn = isLocalBetaOptIn();
  const previewRole = getSandboxPreviewRole();
  const enabled = Boolean((localDev || localOptIn) && previewRole !== "locked");
  return {
    showNavTeaser: true,
    enabled,
    locked: !enabled,
    globalFlag: null,
    userPurchasedGroup: false,
    dbGroupRole: "student",
    isDbStrictAdmin: false,
    isDbGroupAdmin: false,
    defaultInviteCode: "",
    localOptIn,
    localDev
  };
}

/**
 * 1A：判斷目前使用者是否具備「建立新小組」權限（僅管理者 admin 可開新群）
 */
export function canUserCreateGroup() {
  const st = getCachedGroupsFeatureState();
  if (st.userPurchasedGroup && !usingLocalSandbox) {
    return Boolean(st.isDbStrictAdmin);
  }
  if (st.isDbStrictAdmin) return true;
  if (usingLocalSandbox || isLocalDevHost()) {
    return getSandboxPreviewRole() === "admin";
  }
  return false;
}

/**
 * 判斷目前使用者是否具備「組內管理權限（發公告、設每日同卷、出小考、發共享題庫、匯出報表）」：
 * - 正式帳號依資料庫 `groupRole`（"admin" | "teacher"）決定
 * - 本機模擬沙盒模式可由預覽身分切換「管理者／老師／學生」
 */
export function canUserManageGroups() {
  const st = getCachedGroupsFeatureState();
  if (st.userPurchasedGroup && !usingLocalSandbox) {
    return Boolean(st.isDbGroupAdmin);
  }
  if (st.isDbGroupAdmin) return true;
  if (usingLocalSandbox || isLocalDevHost()) {
    const r = getSandboxPreviewRole();
    return r === "admin" || r === "teacher";
  }
  return false;
}

export function getCurrentMemberRoleKey() {
  if (canUserCreateGroup()) return "admin";
  if (canUserManageGroups()) return "teacher";
  return "member";
}

export function getMemberRoleLabel(role) {
  const r = String(role || "").toLowerCase();
  if (r === "admin") return "管理人";
  if (r === "teacher" || r === "leader") return "老師";
  return "";
}

export async function syncMyMemberProfileInGroup(groupId, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  if (!groupId) return;
  const roleKey = getCurrentMemberRoleKey();
  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const m = sb.groups[groupId]?.members?.[actor.uid];
    if (m && (m.role !== roleKey || m.name !== actor.name || m.avatarUrl !== actor.avatarUrl)) {
      m.role = roleKey;
      m.name = actor.name;
      m.avatarUrl = actor.avatarUrl;
      writeSandboxRoot(sb);
      notifySandboxChanged();
    }
    return;
  }
  try {
    await db.ref(`groups/${groupId}/members/${actor.uid}`).update({
      role: roleKey,
      name: actor.name,
      avatarUrl: actor.avatarUrl
    });
  } catch {}
}

/**
 * 2A：每人最多可同時加入的小組上限（一般學生限 1 群；管理者／老師最多 20 群）
 */
export function getMaxGroupsForCurrentUser() {
  return canUserManageGroups() ? MAX_GROUPS_MANAGER : MAX_GROUPS_STUDENT;
}

export async function getActiveGroupIdForCurrentUser(db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  const ids = await loadUserGroupIds(actor.uid, db);
  if (!ids || ids.length === 0) return "";
  try {
    const saved = localStorage.getItem(ACTIVE_GROUP_KEY) || "";
    if (saved && ids.includes(saved)) return saved;
  } catch {}
  return ids[0] || "";
}

/**
 * 僅限本機模擬沙盒使用：一鍵加入 2 位模擬隊友（含週月成績、缺卡許願與範例掛單），方便單機測試送加油、排行與換卡
 */
export function seedDemoSandboxTeammates(groupId, cardsMeta = {}) {
  const actor = getCurrentActorIdentity();
  if (!groupId || !shouldUseSandbox(actor.uid)) return false;
  const sb = readSandboxRoot();
  const grp = sb.groups[groupId];
  if (!grp) return false;

  const now = Date.now();
  const wkKey = getTaipeiWeekKey(now);
  const moKey = getTaipeiMonthKey(now);
  const allCards = Object.values(cardsMeta || {});
  const rCards = allCards.filter((c) => c.rarity === "R");
  const nCards = allCards.filter((c) => c.rarity === "N");
  const pickPool = rCards.length >= 2 ? rCards : (nCards.length >= 2 ? nCards : allCards);
  const sampleWish1 = pickPool[0]?.id ? [pickPool[0].id] : [];
  const sampleWish2 = pickPool[1]?.id ? [pickPool[1].id] : [];

  grp.members = grp.members || {};
  const demoMembers = [
    {
      uid: "DEMO_MEI",
      name: "林小美",
      avatarUrl: "",
      role: "member",
      joinedAt: now - 86400000 * 2,
      wishlist: sampleWish1
    },
    {
      uid: "DEMO_HUA",
      name: "陳小華",
      avatarUrl: "",
      role: "member",
      joinedAt: now - 86400000,
      wishlist: sampleWish2
    }
  ];

  demoMembers.forEach((dm) => {
    if (!grp.members[dm.uid]) {
      grp.members[dm.uid] = dm;
    }
  });

  grp.stats = grp.stats || { weekly: {}, monthly: {} };
  grp.stats.weekly = grp.stats.weekly || {};
  grp.stats.monthly = grp.stats.monthly || {};
  grp.stats.weekly[wkKey] = grp.stats.weekly[wkKey] || { totalCorrect: 0, goalTarget: 200, goalRewardPts: 50, goalClaimed: {}, byMember: {}, wrongCounts: {} };
  grp.stats.monthly[moKey] = grp.stats.monthly[moKey] || { byMember: {}, wrongCounts: {} };

  const wk = grp.stats.weekly[wkKey];
  const mo = grp.stats.monthly[moKey];
  wk.byMember = wk.byMember || {};
  mo.byMember = mo.byMember || {};

  if (!wk.byMember.DEMO_MEI) {
    wk.byMember.DEMO_MEI = { answered: 40, correct: 36, points: 110, sessions: 4 };
    wk.totalCorrect = Number(wk.totalCorrect || 0) + 36;
  }
  if (!wk.byMember.DEMO_HUA) {
    wk.byMember.DEMO_HUA = { answered: 25, correct: 21, points: 70, sessions: 3 };
    wk.totalCorrect = Number(wk.totalCorrect || 0) + 21;
  }
  if (!mo.byMember.DEMO_MEI) mo.byMember.DEMO_MEI = { answered: 90, correct: 81, points: 240, sessions: 9 };
  if (!mo.byMember.DEMO_HUA) mo.byMember.DEMO_HUA = { answered: 60, correct: 50, points: 165, sessions: 6 };

  // 順便掛 1 筆示範換卡單（不指定任一張重複卡），方便體驗卡牌互助中心
  grp.trades = grp.trades || {};
  if (Object.keys(grp.trades).length === 0 && pickPool.length >= 1) {
    const offer = pickPool[0];
    const tid = generateId("tr");
    grp.trades[tid] = {
      id: tid,
      status: "open",
      fromUid: "DEMO_MEI",
      fromName: "林小美",
      offerCardId: offer.id,
      offerCardName: offer.name || offer.id,
      offerCategory: offer.category || "精選",
      offerRarity: String(offer.rarity || "N").toUpperCase(),
      offerImageUrl: offer.imageUrl || "",
      wantCardId: "__ANY_SAME_RARITY__",
      wantCardName: "任一張重複卡（不指定）",
      wantCategory: "不限系列",
      wantRarity: "ANY",
      wantImageUrl: "",
      createdAt: now - 120000,
      toUid: null,
      toName: null,
      deliveredCardId: null,
      deliveredCardName: null,
      completedAt: null,
      completedDate: null,
      settledByFrom: false,
      settledByTo: false
    };
  }

  appendFeedLocal(grp, {
    type: "member_joined",
    actorUid: "DEMO_MEI",
    actorName: "林小美、陳小華",
    payload: {}
  });

  writeSandboxRoot(sb);
  notifySandboxChanged();
  return true;
}

// ==================== 本機模擬沙盒降級（當 Firebase 規則尚未部署或試用預覽時） ====================
export function isUsingLocalSandbox() {
  return usingLocalSandbox;
}

export function getSandboxNoticeReason() {
  return sandboxNoticeReason;
}

export function setLocalSandboxMode(enabled, reason = "") {
  usingLocalSandbox = Boolean(enabled);
  sandboxNoticeReason = reason || "";
}

function readSandboxRoot() {
  try {
    const raw = localStorage.getItem(LOCAL_SANDBOX_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object") {
      return {
        groups: parsed.groups && typeof parsed.groups === "object" ? parsed.groups : {},
        invites: parsed.invites && typeof parsed.invites === "object" ? parsed.invites : {},
        userGroups: parsed.userGroups && typeof parsed.userGroups === "object" ? parsed.userGroups : {}
      };
    }
  } catch {}
  return { groups: {}, invites: {}, userGroups: {} };
}

function writeSandboxRoot(root) {
  try {
    localStorage.setItem(LOCAL_SANDBOX_KEY, JSON.stringify(root));
  } catch {}
}

export function getSandboxRootForTrade() {
  return readSandboxRoot();
}

export function saveSandboxRootForTrade(root) {
  writeSandboxRoot(root);
}

function isPermissionDeniedError(err) {
  const msg = String(err?.code || err?.message || err || "").toLowerCase();
  return msg.includes("permission_denied") || msg.includes("permission denied");
}

function shouldUseSandbox(uid) {
  return usingLocalSandbox || isTrialMode() || !uid || uid === "50TEST" || uid === "GUEST";
}

function generateInviteCode() {
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += INVITE_CHARS[Math.floor(Math.random() * INVITE_CHARS.length)];
  }
  return out;
}

function generateId(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function getCurrentActorIdentity() {
  const snap = window.UserStore?.getState?.() || {};
  const uid = String(snap.userId || "50TEST").trim().toUpperCase();
  const p = snap.profile || {};
  const name = String(p.name || "").trim() || (uid === "50TEST" ? "試用學員" : uid);
  const avatarUrl = String(p.avatarUrl || "").trim();
  return { uid, name, avatarUrl, profile: p };
}

function getLocalCachedUserGroupIds(uid) {
  try {
    const raw = localStorage.getItem(`${LOCAL_USER_GROUPS_PREFIX}${uid}`);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter(Boolean) : [];
  } catch {
    return [];
  }
}

function setLocalCachedUserGroupIds(uid, ids = []) {
  try {
    const unique = [...new Set((ids || []).filter(Boolean))];
    localStorage.setItem(`${LOCAL_USER_GROUPS_PREFIX}${uid}`, JSON.stringify(unique));
  } catch {}
}

// ==================== 讀取使用者的所屬小組清單 ====================
export async function loadUserGroupIds(uid = getCurrentActorIdentity().uid, db = getFirebaseDb()) {
  const cleanUid = String(uid || "50TEST").trim().toUpperCase();
  if (shouldUseSandbox(cleanUid) || !db) {
    const sb = readSandboxRoot();
    const list = Object.keys(sb.userGroups[cleanUid] || {}).filter((gid) => sb.groups[gid]);
    return list;
  }

  try {
    const snap = await db.ref(`${DB_PATHS.USERS}/${cleanUid}/groupIds`).once("value");
    const val = snap.exists() ? snap.val() : null;
    const ids = val && typeof val === "object"
      ? Object.keys(val).filter((k) => Boolean(val[k]))
      : [];
    setLocalCachedUserGroupIds(cleanUid, ids);
    return ids;
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      setLocalSandboxMode(true, "Firebase 規則尚未套用 groups 節點，已自動切換本機模擬模式供體驗。");
      const sb = readSandboxRoot();
      return Object.keys(sb.userGroups[cleanUid] || {}).filter((gid) => sb.groups[gid]);
    }
    return getLocalCachedUserGroupIds(cleanUid);
  }
}

export async function loadGroupSnapshot(groupId, db = getFirebaseDb()) {
  if (!groupId) return null;
  const { uid } = getCurrentActorIdentity();
  if (shouldUseSandbox(uid) || !db) {
    const sb = readSandboxRoot();
    return sb.groups[groupId] || null;
  }
  try {
    const snap = await db.ref(`groups/${groupId}`).once("value");
    return snap.exists() ? snap.val() : null;
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      setLocalSandboxMode(true, "Firebase 規則尚未套用 groups 節點，已自動切換本機模擬模式供體驗。");
      const sb = readSandboxRoot();
      return sb.groups[groupId] || null;
    }
    return null;
  }
}

export function subscribeGroup(groupId, onData, db = getFirebaseDb()) {
  if (!groupId || typeof onData !== "function") return () => {};
  const { uid } = getCurrentActorIdentity();

  if (shouldUseSandbox(uid) || !db) {
    const emitNow = () => {
      const sb = readSandboxRoot();
      onData(sb.groups[groupId] || null);
    };
    emitNow();
    const onStorage = (e) => {
      if (e.key === LOCAL_SANDBOX_KEY) emitNow();
    };
    const onLocal = () => emitNow();
    window.addEventListener("storage", onStorage);
    window.addEventListener("chtidiom:sandbox-group-updated", onLocal);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("chtidiom:sandbox-group-updated", onLocal);
    };
  }

  const ref = db.ref(`groups/${groupId}`);
  const handler = (snap) => {
    onData(snap.exists() ? snap.val() : null);
  };
  const onError = (err) => {
    if (isPermissionDeniedError(err)) {
      setLocalSandboxMode(true, "Firebase 規則尚未套用 groups 節點，已自動切換本機模擬模式供體驗。");
      const sb = readSandboxRoot();
      onData(sb.groups[groupId] || null);
    }
  };
  ref.on("value", handler, onError);
  return () => {
    try { ref.off("value", handler); } catch {}
  };
}

function notifySandboxChanged() {
  try {
    window.dispatchEvent(new CustomEvent("chtidiom:sandbox-group-updated"));
  } catch {}
}

function isActorManagerOfGroup(grp, actorUid) {
  if (!grp) return false;
  return Boolean(grp.meta?.leaderUid === actorUid || canUserManageGroups());
}

// ==================== 建立小組／加入小組／成員與公告管理 ====================
export async function createGroup({
  name = "",
  desc = "",
  weeklyGoalTarget = 200,
  weeklyGoalRewardPts = 50,
  customInviteCode = ""
} = {}, db = getFirebaseDb()) {
  if (!canUserCreateGroup()) {
    throw new Error("建立新小組為「管理者」專屬權限，老師與學生請向管理者取得 6 碼邀請碼加入小組！");
  }
  const actor = getCurrentActorIdentity();
  const cleanName = String(name || "").trim().slice(0, 24);
  const cleanDesc = String(desc || "").trim().slice(0, 80);
  if (!cleanName) throw new Error("請輸入小組名稱（最多 24 字）");

  const existingIds = await loadUserGroupIds(actor.uid, db);
  const maxGroups = getMaxGroupsForCurrentUser();
  if (existingIds.length >= maxGroups) {
    throw new Error(`目前最多可同時加入 ${maxGroups} 個小組`);
  }

  const goalTarget = Math.max(30, Math.min(2000, Math.round(Number(weeklyGoalTarget || 200))));
  const goalRewardPts = Math.max(10, Math.min(100, Math.round(Number(weeklyGoalRewardPts || 50))));
  const groupId = generateId("grp");
  const cleanCustomCode = String(customInviteCode || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  let inviteCode = cleanCustomCode.length >= 4 ? cleanCustomCode : generateInviteCode();

  // 若使用自訂邀請碼，確認尚未被其他小組佔用（若已被佔用則改隨機產生）
  if (cleanCustomCode.length >= 4) {
    if (shouldUseSandbox(actor.uid) || !db) {
      const sb = readSandboxRoot();
      if (sb.invites[inviteCode] && sb.groups[sb.invites[inviteCode]]) {
        inviteCode = generateInviteCode();
      }
    } else {
      try {
        const chk = await db.ref(`groupInvites/${inviteCode}`).once("value");
        if (chk.exists() && chk.val()) {
          inviteCode = generateInviteCode();
        }
      } catch {}
    }
  }

  const now = Date.now();
  const weekKey = getTaipeiWeekKey(now);

  const initialGroup = {
    meta: {
      id: groupId,
      name: cleanName,
      desc: cleanDesc || "一起練習成語、互相加油衝榜！",
      inviteCode,
      leaderUid: actor.uid,
      maxMembers: MAX_GROUP_MEMBERS,
      createdAt: now,
      announcements: [
        {
          id: generateId("ann"),
          text: `歡迎加入「${cleanName}」！每天完成每日同卷與測驗，幫大家一起累積本週目標喔！`,
          updatedAt: now
        }
      ]
    },
    members: {
      [actor.uid]: {
        uid: actor.uid,
        name: actor.name,
        avatarUrl: actor.avatarUrl,
        role: getCurrentMemberRoleKey(),
        joinedAt: now,
        wishlist: []
      }
    },
    stats: {
      weekly: {
        [weekKey]: {
          totalCorrect: 0,
          goalTarget,
          goalRewardPts,
          goalClaimed: {},
          byMember: {},
          wrongCounts: {}
        }
      },
      monthly: {}
    },
    feed: {
      [generateId("ev")]: {
        type: "group_created",
        actorUid: actor.uid,
        actorName: actor.name,
        payload: { groupName: cleanName },
        createdAt: now,
        cheers: {}
      }
    },
    quizzes: {},
    dailyChallenge: {},
    trades: {},
    cheers: {}
  };

  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    sb.groups[groupId] = initialGroup;
    sb.invites[inviteCode] = groupId;
    sb.userGroups[actor.uid] = sb.userGroups[actor.uid] || {};
    sb.userGroups[actor.uid][groupId] = true;
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return { groupId, inviteCode, group: initialGroup };
  }

  try {
    await db.ref(`groups/${groupId}`).set(initialGroup);
    await db.ref(`groupInvites/${inviteCode}`).set(groupId);
    await db.ref(`${DB_PATHS.USERS}/${actor.uid}/groupIds/${groupId}`).set(true);
    setLocalCachedUserGroupIds(actor.uid, [...existingIds, groupId]);
    return { groupId, inviteCode, group: initialGroup };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      setLocalSandboxMode(true, "Firebase 規則尚未套用 groups 節點，已自動切換本機模擬模式供體驗。");
      const sb = readSandboxRoot();
      sb.groups[groupId] = initialGroup;
      sb.invites[inviteCode] = groupId;
      sb.userGroups[actor.uid] = sb.userGroups[actor.uid] || {};
      sb.userGroups[actor.uid][groupId] = true;
      writeSandboxRoot(sb);
      notifySandboxChanged();
      return { groupId, inviteCode, group: initialGroup };
    }
    throw err;
  }
}

export async function joinGroupByInviteCode(rawCode, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  const code = String(rawCode || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length < 4) throw new Error("請輸入正確的 6 碼小組邀請碼");

  const existingIds = await loadUserGroupIds(actor.uid, db);
  const maxGroups = getMaxGroupsForCurrentUser();
  if (existingIds.length >= maxGroups) {
    throw new Error(
      maxGroups === 1
        ? "一般學生同時只能加入 1 個小組；若要更換小組，請先退出目前小組再輸入新邀請碼！"
        : `目前最多可同時加入 ${maxGroups} 個小組`
    );
  }

  const joinInSandbox = () => {
    const sb = readSandboxRoot();
    const gid = sb.invites[code];
    if (!gid || !sb.groups[gid]) {
      throw new Error(`找不到邀請碼「${code}」對應的小組（提示：輸入框內的 WK8492 僅為格式範例，請先建立小組或向組長取得實際邀請碼）`);
    }
    const grp = sb.groups[gid];
    const memCount = Object.keys(grp.members || {}).length;
    if (!grp.members?.[actor.uid] && memCount >= Number(grp.meta?.maxMembers || MAX_GROUP_MEMBERS)) {
      throw new Error("此小組人數已達上限（30 人）");
    }
    grp.members = grp.members || {};
    if (!grp.members[actor.uid]) {
      grp.members[actor.uid] = {
        uid: actor.uid,
        name: actor.name,
        avatarUrl: actor.avatarUrl,
        role: "member",
        joinedAt: Date.now(),
        wishlist: []
      };
      appendFeedLocal(grp, {
        type: "member_joined",
        actorUid: actor.uid,
        actorName: actor.name,
        payload: {}
      });
    }
    sb.userGroups[actor.uid] = sb.userGroups[actor.uid] || {};
    sb.userGroups[actor.uid][gid] = true;
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return { groupId: gid, group: grp };
  };

  if (shouldUseSandbox(actor.uid) || !db) {
    return joinInSandbox();
  }

  try {
    const invSnap = await db.ref(`groupInvites/${code}`).once("value");
    if (!invSnap.exists()) {
      throw new Error(`找不到邀請碼「${code}」對應的小組，請向組長確認！（提示：WK8492 僅為輸入範例）`);
    }
    const gid = String(invSnap.val() || "").trim();
    const grpSnap = await db.ref(`groups/${gid}`).once("value");
    if (!grpSnap.exists()) throw new Error("此小組已不存在或已解散");
    const grp = grpSnap.val();
    const memCount = Object.keys(grp.members || {}).length;
    if (!grp.members?.[actor.uid] && memCount >= Number(grp.meta?.maxMembers || MAX_GROUP_MEMBERS)) {
      throw new Error("此小組人數已達上限（30 人）");
    }

    if (!grp.members?.[actor.uid]) {
      const memberRole = getCurrentMemberRoleKey();
      await db.ref(`groups/${gid}/members/${actor.uid}`).set({
        uid: actor.uid,
        name: actor.name,
        avatarUrl: actor.avatarUrl,
        role: memberRole,
        joinedAt: Date.now(),
        wishlist: []
      });
      await pushGroupFeed(gid, {
        type: "member_joined",
        actorUid: actor.uid,
        actorName: actor.name,
        payload: {}
      }, db);
    }
    await db.ref(`${DB_PATHS.USERS}/${actor.uid}/groupIds/${gid}`).set(true);
    setLocalCachedUserGroupIds(actor.uid, [...existingIds, gid]);
    return { groupId: gid, group: grp };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      setLocalSandboxMode(true, "Firebase 安全規則尚未更新（請將 firebase.rules.json 發布至 Firebase Console），目前已先切換本機模擬模式。");
      return joinInSandbox();
    }
    throw err;
  }
}

/**
 * 依試算表 J 欄「小隊邀請碼」（licenses/{uid}/defaultInviteCode）自動歸隊：
 * - 若使用者已開通小組權限且試算表有填預設邀請碼，且該小組已在 Firebase 建立、使用者尚未加入，就自動無聲加入
 * - 若該邀請碼尚未在網站建立小組，則靜默略過不報錯
 */
export async function autoJoinDefaultInviteIfNeeded(db = getFirebaseDb()) {
  try {
    const st = getCachedGroupsFeatureState();
    if (!st.enabled) return null;
    const code = String(st.defaultInviteCode || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length < 4) return null;

    const actor = getCurrentActorIdentity();
    if (shouldUseSandbox(actor.uid) || !db) return null;

    const invSnap = await db.ref(`groupInvites/${code}`).once("value").catch(() => null);
    if (!invSnap || !invSnap.exists()) return null;
    const gid = String(invSnap.val() || "").trim();
    if (!gid) return null;

    const existingIds = await loadUserGroupIds(actor.uid, db);
    if (existingIds.includes(gid) || existingIds.length >= getMaxGroupsForCurrentUser()) return null;

    return await joinGroupByInviteCode(code, db);
  } catch {
    return null;
  }
}

export async function leaveGroup(groupId, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  if (!groupId) return;

  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (grp?.members?.[actor.uid]) {
      delete grp.members[actor.uid];
      if (Object.keys(grp.members).length === 0) {
        if (grp.meta?.inviteCode) delete sb.invites[grp.meta.inviteCode];
        delete sb.groups[groupId];
      } else if (grp.meta?.leaderUid === actor.uid) {
        const nextLeader = Object.keys(grp.members)[0];
        grp.meta.leaderUid = nextLeader;
        grp.members[nextLeader].role = "leader";
      }
    }
    if (sb.userGroups[actor.uid]) delete sb.userGroups[actor.uid][groupId];
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return;
  }

  const grp = await loadGroupSnapshot(groupId, db);
  if (grp?.members?.[actor.uid]) {
    await db.ref(`groups/${groupId}/members/${actor.uid}`).remove();
    const remain = Object.keys(grp.members).filter((id) => id !== actor.uid);
    if (remain.length === 0) {
      if (grp.meta?.inviteCode) await db.ref(`groupInvites/${grp.meta.inviteCode}`).remove().catch(() => {});
      await db.ref(`groups/${groupId}`).remove().catch(() => {});
    } else if (grp.meta?.leaderUid === actor.uid) {
      const nextLeader = remain[0];
      await db.ref(`groups/${groupId}/meta/leaderUid`).set(nextLeader);
      await db.ref(`groups/${groupId}/members/${nextLeader}/role`).set("leader");
    }
  }
  await db.ref(`${DB_PATHS.USERS}/${actor.uid}/groupIds/${groupId}`).remove().catch(() => {});
  const curIds = getLocalCachedUserGroupIds(actor.uid).filter((id) => id !== groupId);
  setLocalCachedUserGroupIds(actor.uid, curIds);
}

export async function removeGroupMember(groupId, targetUid, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  if (!groupId || !targetUid || targetUid === actor.uid) return;
  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (!isActorManagerOfGroup(grp, actor.uid)) throw new Error("僅老師／組長可移出成員");
    delete grp.members?.[targetUid];
    if (sb.userGroups[targetUid]) delete sb.userGroups[targetUid][groupId];
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return;
  }
  const grp = await loadGroupSnapshot(groupId, db);
  if (!isActorManagerOfGroup(grp, actor.uid)) throw new Error("僅老師／組長可移出成員");
  await db.ref(`groups/${groupId}/members/${targetUid}`).remove();
  await db.ref(`${DB_PATHS.USERS}/${targetUid}/groupIds/${groupId}`).remove().catch(() => {});
}

export async function resetGroupInviteCode(groupId, db = getFirebaseDb()) {
  if (!canUserCreateGroup()) {
    throw new Error("僅「管理人」可重設小組邀請碼");
  }
  const actor = getCurrentActorIdentity();
  const nextCode = generateInviteCode();
  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (!grp) throw new Error("找不到小組資料");
    if (grp.meta?.inviteCode) delete sb.invites[grp.meta.inviteCode];
    grp.meta.inviteCode = nextCode;
    sb.invites[nextCode] = groupId;
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return nextCode;
  }
  const grp = await loadGroupSnapshot(groupId, db);
  if (!grp) throw new Error("找不到小組資料");
  if (grp.meta?.inviteCode) await db.ref(`groupInvites/${grp.meta.inviteCode}`).remove().catch(() => {});
  await db.ref(`groups/${groupId}/meta/inviteCode`).set(nextCode);
  await db.ref(`groupInvites/${nextCode}`).set(groupId);
  return nextCode;
}

export async function saveLeaderAnnouncement(groupId, text, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  const clean = String(text || "").trim().slice(0, 120);
  if (!clean) throw new Error("請輸入公告內容（最多 120 字）");

  const entry = { id: generateId("ann"), text: clean, updatedAt: Date.now() };
  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (!isActorManagerOfGroup(grp, actor.uid)) throw new Error("僅老師／組長可發布公告");
    const list = Array.isArray(grp.meta.announcements) ? grp.meta.announcements : [];
    grp.meta.announcements = [entry, ...list].slice(0, 3);
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return;
  }
  const grp = await loadGroupSnapshot(groupId, db);
  if (!isActorManagerOfGroup(grp, actor.uid)) throw new Error("僅老師／組長可發布公告");
  const list = Array.isArray(grp.meta?.announcements) ? grp.meta.announcements : [];
  const next = [entry, ...list].slice(0, 3);
  await db.ref(`groups/${groupId}/meta/announcements`).set(next);
}

export async function deleteLeaderAnnouncement(groupId, annId, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (!isActorManagerOfGroup(grp, actor.uid)) return;
    grp.meta.announcements = (grp.meta.announcements || []).filter((a) => a.id !== annId);
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return;
  }
  const grp = await loadGroupSnapshot(groupId, db);
  if (!isActorManagerOfGroup(grp, actor.uid)) return;
  const next = (grp.meta?.announcements || []).filter((a) => a.id !== annId);
  await db.ref(`groups/${groupId}/meta/announcements`).set(next);
}

// ==================== 即時動態播報（無自由打字） ====================
function appendFeedLocal(grp, { type, actorUid, actorName, payload = {} }) {
  grp.feed = grp.feed && typeof grp.feed === "object" ? grp.feed : {};
  const evId = generateId("ev");
  grp.feed[evId] = {
    type,
    actorUid,
    actorName,
    payload,
    createdAt: Date.now(),
    cheers: {}
  };
  const keys = Object.keys(grp.feed).sort((a, b) => Number(grp.feed[b]?.createdAt || 0) - Number(grp.feed[a]?.createdAt || 0));
  keys.slice(MAX_FEED_ITEMS).forEach((oldKey) => {
    delete grp.feed[oldKey];
  });
}

export async function pushGroupFeed(groupId, { type, actorUid, actorName, payload = {} }, db = getFirebaseDb()) {
  if (!groupId || !type) return;
  const actor = getCurrentActorIdentity();
  const finalUid = actorUid || actor.uid;
  const finalName = actorName || actor.name;

  if (shouldUseSandbox(finalUid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (!grp) return;
    appendFeedLocal(grp, { type, actorUid: finalUid, actorName: finalName, payload });
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return;
  }

  try {
    const evId = generateId("ev");
    await db.ref(`groups/${groupId}/feed/${evId}`).set({
      type,
      actorUid: finalUid,
      actorName: finalName,
      payload,
      createdAt: Date.now(),
      cheers: {}
    });
    // 輕量修剪超過 40 筆的舊動態
    const snap = await db.ref(`groups/${groupId}/feed`).once("value");
    if (snap.exists()) {
      const all = snap.val() || {};
      const keys = Object.keys(all).sort((a, b) => Number(all[b]?.createdAt || 0) - Number(all[a]?.createdAt || 0));
      const stale = keys.slice(MAX_FEED_ITEMS);
      if (stale.length > 0) {
        const patch = {};
        stale.forEach((k) => { patch[k] = null; });
        await db.ref(`groups/${groupId}/feed`).update(patch).catch(() => {});
      }
    }
  } catch {}
}

export async function toggleFeedReaction(groupId, eventId, reactionKey, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  if (!groupId || !eventId) return;
  const safeKey = FEED_REACTION_PRESETS.some((r) => r.key === reactionKey) ? reactionKey : "fire";

  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const ev = sb.groups[groupId]?.feed?.[eventId];
    if (!ev) return;
    ev.cheers = ev.cheers || {};
    if (ev.cheers[actor.uid] === safeKey) delete ev.cheers[actor.uid];
    else ev.cheers[actor.uid] = safeKey;
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return;
  }

  const ref = db.ref(`groups/${groupId}/feed/${eventId}/cheers/${actor.uid}`);
  const snap = await ref.once("value");
  if (snap.exists() && snap.val() === safeKey) {
    await ref.remove();
  } else {
    await ref.set(safeKey);
  }
}

// ==================== 共同目標設定與領獎 ====================
export async function updateWeeklyGoal(groupId, { goalTarget, goalRewardPts }, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  const weekKey = getTaipeiWeekKey();
  const safeTarget = Math.max(30, Math.min(2000, Math.round(Number(goalTarget || 200))));
  const safeReward = Math.max(10, Math.min(100, Math.round(Number(goalRewardPts || 50))));

  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (!isActorManagerOfGroup(grp, actor.uid)) throw new Error("僅老師／組長可調整共同目標");
    grp.stats = grp.stats || {};
    grp.stats.weekly = grp.stats.weekly || {};
    grp.stats.weekly[weekKey] = grp.stats.weekly[weekKey] || { totalCorrect: 0, byMember: {}, wrongCounts: {}, goalClaimed: {} };
    grp.stats.weekly[weekKey].goalTarget = safeTarget;
    grp.stats.weekly[weekKey].goalRewardPts = safeReward;
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return;
  }

  const grp = await loadGroupSnapshot(groupId, db);
  if (!isActorManagerOfGroup(grp, actor.uid)) throw new Error("僅老師／組長可調整共同目標");
  await db.ref(`groups/${groupId}/stats/weekly/${weekKey}`).update({
    goalTarget: safeTarget,
    goalRewardPts: safeReward
  });
}

export async function claimWeeklyGoalReward(groupId, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  const weekKey = getTaipeiWeekKey();
  const store = window.UserStore;

  const grantPoints = async (pts) => {
    if (store?.updateProfile && pts > 0) {
      await store.updateProfile((p) => {
        p.points = Number(p.points || 0) + pts;
      }, "points:groupGoal");
    }
  };

  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const wk = sb.groups[groupId]?.stats?.weekly?.[weekKey];
    if (!wk) throw new Error("本週尚無共同目標紀錄");
    const target = Number(wk.goalTarget || 200);
    const total = Number(wk.totalCorrect || 0);
    const myDone = Number(wk.byMember?.[actor.uid]?.answered || 0);
    if (total < target) throw new Error("全組尚未達成共同目標，繼續加油！");
    if (myDone < 1) throw new Error("本週至少需完成 1 題貢獻，才能領取全組達標獎勵喔！");
    wk.goalClaimed = wk.goalClaimed || {};
    if (wk.goalClaimed[actor.uid]) throw new Error("你本週已經領取過共同目標獎勵囉！");
    const rewardPts = Math.max(10, Math.min(100, Number(wk.goalRewardPts || 50)));
    wk.goalClaimed[actor.uid] = Date.now();
    writeSandboxRoot(sb);
    await grantPoints(rewardPts);
    notifySandboxChanged();
    return { rewardPts };
  }

  const wkRef = db.ref(`groups/${groupId}/stats/weekly/${weekKey}`);
  const snap = await wkRef.once("value");
  const wk = snap.exists() ? snap.val() : null;
  if (!wk) throw new Error("本週尚無共同目標紀錄");
  const target = Number(wk.goalTarget || 200);
  const total = Number(wk.totalCorrect || 0);
  const myDone = Number(wk.byMember?.[actor.uid]?.answered || 0);
  if (total < target) throw new Error("全組尚未達成共同目標，繼續加油！");
  if (myDone < 1) throw new Error("本週至少需完成 1 題貢獻，才能領取全組達標獎勵喔！");
  if (wk.goalClaimed?.[actor.uid]) throw new Error("你本週已經領取過共同目標獎勵囉！");

  const rewardPts = Math.max(10, Math.min(100, Number(wk.goalRewardPts || 50)));
  const tx = await wkRef.child(`goalClaimed/${actor.uid}`).transaction((cur) => {
    if (cur) return; // abort if already claimed
    return Date.now();
  });
  if (!tx.committed) throw new Error("你本週已經領取過共同目標獎勵囉！");
  await grantPoints(rewardPts);
  return { rewardPts };
}

// ==================== 互送加油賺點數（Peer Cheer） ====================
export async function sendPeerCheer(groupId, targetUid, targetName, presetKey = "effort", db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  if (!groupId || !targetUid) throw new Error("缺少目標成員");
  if (targetUid === actor.uid) throw new Error("不能對自己送加油喔，去幫夥伴打氣吧！");

  const preset = CHEER_PRESETS.find((p) => p.key === presetKey) || CHEER_PRESETS[0];
  const today = getTaipeiTodayKey();
  const store = window.UserStore;

  const grantSenderPts = async () => {
    if (store?.updateProfile) {
      await store.updateProfile((p) => {
        p.points = Number(p.points || 0) + CHEER_SENDER_PTS;
      }, "points:peerCheer");
    }
  };

  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (!grp) throw new Error("找不到小組資料");
    grp.cheers = grp.cheers || {};
    grp.cheers[today] = grp.cheers[today] || {};
    const myDay = grp.cheers[today][actor.uid] || { sentTo: {}, receivedFrom: {}, claimedPts: 0 };
    myDay.sentTo = myDay.sentTo || {};
    if (myDay.sentTo[targetUid]) throw new Error(`今天已經幫「${targetName}」加過油囉！`);
    if (Object.keys(myDay.sentTo).length >= MAX_DAILY_CHEERS_SENT) {
      throw new Error(`今日加油額度（${MAX_DAILY_CHEERS_SENT} 次）已用完，明天再來幫大家打氣！`);
    }
    myDay.sentTo[targetUid] = preset.key;
    grp.cheers[today][actor.uid] = myDay;

    const targetDay = grp.cheers[today][targetUid] || { sentTo: {}, receivedFrom: {}, claimedPts: 0 };
    targetDay.receivedFrom = targetDay.receivedFrom || {};
    targetDay.receivedFrom[actor.uid] = { preset: preset.key, name: actor.name, at: Date.now() };
    grp.cheers[today][targetUid] = targetDay;

    appendFeedLocal(grp, {
      type: "peer_cheer",
      actorUid: actor.uid,
      actorName: actor.name,
      payload: { targetUid, targetName, icon: preset.icon, text: preset.label }
    });
    writeSandboxRoot(sb);
    await grantSenderPts();
    notifySandboxChanged();
    return { senderPts: CHEER_SENDER_PTS, receiverPts: CHEER_RECEIVER_PTS };
  }

  const dayRef = db.ref(`groups/${groupId}/cheers/${today}`);
  const mySnap = await dayRef.child(`${actor.uid}/sentTo`).once("value");
  const sentMap = mySnap.exists() ? mySnap.val() || {} : {};
  if (sentMap[targetUid]) throw new Error(`今天已經幫「${targetName}」加過油囉！`);
  if (Object.keys(sentMap).length >= MAX_DAILY_CHEERS_SENT) {
    throw new Error(`今日加油額度（${MAX_DAILY_CHEERS_SENT} 次）已用完，明天再來幫大家打氣！`);
  }

  await dayRef.child(`${actor.uid}/sentTo/${targetUid}`).set(preset.key);
  await dayRef.child(`${targetUid}/receivedFrom/${actor.uid}`).set({
    preset: preset.key,
    name: actor.name,
    at: Date.now()
  });
  await grantSenderPts();
  await pushGroupFeed(groupId, {
    type: "peer_cheer",
    actorUid: actor.uid,
    actorName: actor.name,
    payload: { targetUid, targetName, icon: preset.icon, text: preset.label }
  }, db);

  return { senderPts: CHEER_SENDER_PTS, receiverPts: CHEER_RECEIVER_PTS };
}

/**
 * 自動核銷今日收到的隊友加油點數（每人每日最高入帳 15 點）
 */
export async function claimPendingCheerPoints(groupId, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  if (!groupId) return 0;
  const today = getTaipeiTodayKey();
  const store = window.UserStore;

  const grantPts = async (delta) => {
    if (delta > 0 && store?.updateProfile) {
      await store.updateProfile((p) => {
        p.points = Number(p.points || 0) + delta;
      }, "points:cheerReceived");
    }
  };

  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const myDay = sb.groups[groupId]?.cheers?.[today]?.[actor.uid];
    if (!myDay) return 0;
    const recvCount = Object.keys(myDay.receivedFrom || {}).length;
    const maxAllowed = Math.min(MAX_DAILY_CHEER_RECV_PTS, recvCount * CHEER_RECEIVER_PTS);
    const already = Number(myDay.claimedPts || 0);
    const delta = Math.max(0, maxAllowed - already);
    if (delta <= 0) return 0;
    myDay.claimedPts = already + delta;
    writeSandboxRoot(sb);
    await grantPts(delta);
    return delta;
  }

  try {
    const myDayRef = db.ref(`groups/${groupId}/cheers/${today}/${actor.uid}`);
    const snap = await myDayRef.once("value");
    if (!snap.exists()) return 0;
    const myDay = snap.val() || {};
    const recvCount = Object.keys(myDay.receivedFrom || {}).length;
    const maxAllowed = Math.min(MAX_DAILY_CHEER_RECV_PTS, recvCount * CHEER_RECEIVER_PTS);
    const already = Number(myDay.claimedPts || 0);
    const delta = Math.max(0, maxAllowed - already);
    if (delta <= 0) return 0;
    const tx = await myDayRef.child("claimedPts").transaction((cur) => {
      const c = Number(cur || 0);
      if (c >= maxAllowed) return;
      return maxAllowed;
    });
    if (!tx.committed) return 0;
    const granted = Math.max(0, maxAllowed - already);
    await grantPts(granted);
    return granted;
  } catch {
    return 0;
  }
}

// ==================== 老師／組長設定每日同卷範圍（難度／題庫／題型／題數） ====================
export async function saveDailyChallengeConfig(groupId, {
  level = "ALL",
  source = "system",
  mode = "mixed",
  count = 10
} = {}, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  const safeLevel = GROUP_LEVEL_OPTIONS.some((o) => o.key === level) ? level : "ALL";
  const safeMode = ["mixed", "meaning", "cloze"].includes(mode) ? mode : "mixed";
  const safeCount = [5, 10, 15].includes(Number(count)) ? Number(count) : 10;
  const safeSource = String(source || "system").trim() || "system";

  const cfg = {
    level: safeLevel,
    source: safeSource,
    mode: safeMode,
    count: safeCount,
    updatedAt: Date.now()
  };

  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (!isActorManagerOfGroup(grp, actor.uid)) throw new Error("僅老師／組長可設定每日同卷條件");
    grp.meta = grp.meta || {};
    grp.meta.dailyConfig = cfg;
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return cfg;
  }

  const grp = await loadGroupSnapshot(groupId, db);
  if (!isActorManagerOfGroup(grp, actor.uid)) throw new Error("僅老師／組長可設定每日同卷條件");
  await db.ref(`groups/${groupId}/meta/dailyConfig`).set(cfg);
  return cfg;
}

// ==================== 老師／組長發送共享題庫給全組（學生可一鍵匯入自訂題庫） ====================
export async function publishGroupLibraryPack(groupId, {
  title = "",
  levelKey = "ALL",
  idiomIds = [],
  note = ""
} = {}, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  const cleanTitle = String(title || "").trim().slice(0, 24);
  const cleanNote = String(note || "").trim().slice(0, 80);
  const safeLevel = GROUP_LEVEL_OPTIONS.some((o) => o.key === levelKey) ? levelKey : "ALL";
  const uniqueIds = [...new Set((idiomIds || []).map((x) => String(x || "").trim()).filter(Boolean))].slice(0, 100);

  if (!cleanTitle) throw new Error("請輸入要發送的題庫名稱（最多 24 字）");
  if (uniqueIds.length < 1) throw new Error("請至少挑選 1 則成語再發送給全組喔！");

  const packId = generateId("pk");
  const packObj = {
    id: packId,
    title: cleanTitle,
    levelKey: safeLevel,
    levelLabel: getGroupLevelOptionLabel(safeLevel),
    note: cleanNote,
    idiomIds: uniqueIds,
    createdBy: actor.uid,
    createdByName: actor.name,
    createdAt: Date.now()
  };

  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (!isActorManagerOfGroup(grp, actor.uid)) throw new Error("僅老師／組長可發送共享題庫");
    grp.sharedPacks = grp.sharedPacks || {};
    grp.sharedPacks[packId] = packObj;
    appendFeedLocal(grp, {
      type: "pack_shared",
      actorUid: actor.uid,
      actorName: actor.name,
      payload: { title: cleanTitle, count: uniqueIds.length }
    });
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return packObj;
  }

  const grp = await loadGroupSnapshot(groupId, db);
  if (!isActorManagerOfGroup(grp, actor.uid)) throw new Error("僅老師／組長可發送共享題庫");
  await db.ref(`groups/${groupId}/sharedPacks/${packId}`).set(packObj);
  await pushGroupFeed(groupId, {
    type: "pack_shared",
    actorUid: actor.uid,
    actorName: actor.name,
    payload: { title: cleanTitle, count: uniqueIds.length }
  }, db);
  return packObj;
}

export async function deleteGroupLibraryPack(groupId, packId, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  if (!groupId || !packId) return;
  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (!isActorManagerOfGroup(grp, actor.uid)) return;
    delete grp.sharedPacks?.[packId];
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return;
  }
  const grp = await loadGroupSnapshot(groupId, db);
  if (!isActorManagerOfGroup(grp, actor.uid)) return;
  await db.ref(`groups/${groupId}/sharedPacks/${packId}`).remove();
}

// ==================== 老師／組長發布小組試題庫 ====================
export async function publishGroupQuiz(groupId, {
  title = "",
  mode = "meaning",
  levelKey = "ALL",
  idiomIds = [],
  dueDate = ""
} = {}, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  const cleanTitle = String(title || "").trim().slice(0, 32);
  const safeMode = ["meaning", "cloze", "mixed"].includes(mode) ? mode : "meaning";
  const safeLevel = GROUP_LEVEL_OPTIONS.some((o) => o.key === levelKey) ? levelKey : "ALL";
  const uniqueIds = [...new Set((idiomIds || []).map((x) => String(x || "").trim()).filter(Boolean))].slice(0, 30);

  if (!cleanTitle) throw new Error("請輸入小考／試題庫標題");
  if (uniqueIds.length < 4) throw new Error("請至少挑選 4 則成語才能發布小組試題庫喔！");

  const quizId = generateId("qz");
  const quizObj = {
    id: quizId,
    title: cleanTitle,
    mode: safeMode,
    levelKey: safeLevel,
    levelLabel: getGroupLevelOptionLabel(safeLevel),
    idiomIds: uniqueIds,
    dueDate: String(dueDate || "").trim(),
    createdBy: actor.uid,
    createdByName: actor.name,
    createdAt: Date.now(),
    results: {}
  };

  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (!isActorManagerOfGroup(grp, actor.uid)) throw new Error("僅老師／組長可發布小組試題庫");
    grp.quizzes = grp.quizzes || {};
    grp.quizzes[quizId] = quizObj;
    appendFeedLocal(grp, {
      type: "quiz_published",
      actorUid: actor.uid,
      actorName: actor.name,
      payload: { title: cleanTitle, count: uniqueIds.length }
    });
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return quizObj;
  }

  const grp = await loadGroupSnapshot(groupId, db);
  if (!isActorManagerOfGroup(grp, actor.uid)) throw new Error("僅老師／組長可發布小組試題庫");
  await db.ref(`groups/${groupId}/quizzes/${quizId}`).set(quizObj);
  await pushGroupFeed(groupId, {
    type: "quiz_published",
    actorUid: actor.uid,
    actorName: actor.name,
    payload: { title: cleanTitle, count: uniqueIds.length }
  }, db);
  return quizObj;
}

export async function deleteGroupQuiz(groupId, quizId, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  if (!groupId || !quizId) return;
  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (!isActorManagerOfGroup(grp, actor.uid)) return;
    delete grp.quizzes?.[quizId];
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return;
  }
  const grp = await loadGroupSnapshot(groupId, db);
  if (!isActorManagerOfGroup(grp, actor.uid)) return;
  await db.ref(`groups/${groupId}/quizzes/${quizId}`).remove();
}

export async function submitGroupQuizResult(groupId, quizId, {
  title = "",
  correctCount = 0,
  totalCount = 0,
  durationSec = 0,
  wrongIds = [],
  earnedPoints = 0
} = {}, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  if (!groupId || !quizId || totalCount <= 0) return;
  const score = Math.round((correctCount / totalCount) * 100);
  const now = Date.now();

  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (!grp) return;
    const qz = grp.quizzes?.[quizId];
    if (qz) {
      qz.results = qz.results || {};
      const prev = qz.results[actor.uid];
      qz.results[actor.uid] = {
        uid: actor.uid,
        name: actor.name,
        firstScore: prev ? Number(prev.firstScore ?? score) : score,
        bestScore: prev ? Math.max(Number(prev.bestScore ?? 0), score) : score,
        lastScore: score,
        correctCount,
        totalCount,
        durationSec: Math.max(1, Math.round(durationSec)),
        attempts: Number(prev?.attempts || 0) + 1,
        updatedAt: now
      };
    }
    applyMemberProgressLocal(grp, actor, { correctCount, totalCount, earnedPoints, wrongIds });
    if (score >= 80) {
      appendFeedLocal(grp, {
        type: "quiz_done",
        actorUid: actor.uid,
        actorName: actor.name,
        payload: { title: title || qz?.title || "小組試題庫", score }
      });
    }
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return;
  }

  const resRef = db.ref(`groups/${groupId}/quizzes/${quizId}/results/${actor.uid}`);
  const prevSnap = await resRef.once("value");
  const prev = prevSnap.exists() ? prevSnap.val() : null;
  await resRef.set({
    uid: actor.uid,
    name: actor.name,
    firstScore: prev ? Number(prev.firstScore ?? score) : score,
    bestScore: prev ? Math.max(Number(prev.bestScore ?? 0), score) : score,
    lastScore: score,
    correctCount,
    totalCount,
    durationSec: Math.max(1, Math.round(durationSec)),
    attempts: Number(prev?.attempts || 0) + 1,
    updatedAt: now
  });

  await syncQuizStatsToGroup(groupId, { correctCount, totalCount, earnedPoints, wrongIds }, db);
  if (score >= 80) {
    await pushGroupFeed(groupId, {
      type: "quiz_done",
      actorUid: actor.uid,
      actorName: actor.name,
      payload: { title: title || "小組試題庫", score }
    }, db);
  }
}

// ==================== 每日同卷挑戰成績寫入（不計時、每日嚴格限考 1 次） ====================
export async function submitDailyChallengeResult(groupId, {
  dateKey = getTaipeiTodayKey(),
  correctCount = 0,
  totalCount = 10,
  wrongIds = [],
  earnedPoints = 0
} = {}, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  if (!groupId || totalCount <= 0) return { isFirstOfficial: false, alreadyDone: false };
  const now = Date.now();
  const payload = {
    uid: actor.uid,
    name: actor.name,
    avatarUrl: actor.avatarUrl,
    correct: correctCount,
    total: totalCount,
    submittedAt: now
  };

  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (!grp) return { isFirstOfficial: false, alreadyDone: false };
    grp.dailyChallenge = grp.dailyChallenge || {};
    grp.dailyChallenge[dateKey] = grp.dailyChallenge[dateKey] || { results: {} };
    const existed = Boolean(grp.dailyChallenge[dateKey].results[actor.uid]);
    if (existed) {
      return { isFirstOfficial: false, alreadyDone: true };
    }
    grp.dailyChallenge[dateKey].results[actor.uid] = payload;
    appendFeedLocal(grp, {
      type: "daily_done",
      actorUid: actor.uid,
      actorName: actor.name,
      payload: { correct: correctCount, total: totalCount }
    });
    applyMemberProgressLocal(grp, actor, { correctCount, totalCount, earnedPoints, wrongIds });
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return { isFirstOfficial: true, alreadyDone: false };
  }

  const ref = db.ref(`groups/${groupId}/dailyChallenge/${dateKey}/results/${actor.uid}`);
  const prevSnap = await ref.once("value");
  if (prevSnap.exists()) {
    return { isFirstOfficial: false, alreadyDone: true };
  }
  await ref.set(payload);
  await pushGroupFeed(groupId, {
    type: "daily_done",
    actorUid: actor.uid,
    actorName: actor.name,
    payload: { correct: correctCount, total: totalCount }
  }, db);
  await syncQuizStatsToGroup(groupId, { correctCount, totalCount, earnedPoints, wrongIds }, db);
  return { isFirstOfficial: true, alreadyDone: false };
}

// ==================== 統計同步與被動安全 Hook ====================
function applyMemberProgressLocal(grp, actor, { correctCount = 0, totalCount = 0, earnedPoints = 0, wrongIds = [] }) {
  const wkKey = getTaipeiWeekKey();
  const moKey = getTaipeiMonthKey();
  grp.stats = grp.stats || { weekly: {}, monthly: {} };
  grp.stats.weekly = grp.stats.weekly || {};
  grp.stats.monthly = grp.stats.monthly || {};

  if (!grp.stats.weekly[wkKey]) {
    grp.stats.weekly[wkKey] = { totalCorrect: 0, goalTarget: 200, goalRewardPts: 50, goalClaimed: {}, byMember: {}, wrongCounts: {} };
  }
  if (!grp.stats.monthly[moKey]) {
    grp.stats.monthly[moKey] = { byMember: {}, wrongCounts: {} };
  }

  const wk = grp.stats.weekly[wkKey];
  const mo = grp.stats.monthly[moKey];
  const prevTotal = Number(wk.totalCorrect || 0);
  const target = Number(wk.goalTarget || 200);
  wk.totalCorrect = prevTotal + Math.max(0, Number(correctCount || 0));

  [wk, mo].forEach((bucket) => {
    bucket.byMember = bucket.byMember || {};
    const m = bucket.byMember[actor.uid] || { answered: 0, correct: 0, points: 0, sessions: 0 };
    m.answered = Number(m.answered || 0) + Math.max(0, Number(totalCount || 0));
    m.correct = Number(m.correct || 0) + Math.max(0, Number(correctCount || 0));
    m.points = Number(m.points || 0) + Math.max(0, Number(earnedPoints || 0));
    m.sessions = Number(m.sessions || 0) + 1;
    bucket.byMember[actor.uid] = m;

    bucket.wrongCounts = bucket.wrongCounts || {};
    (wrongIds || []).forEach((wid) => {
      const k = String(wid || "").trim();
      if (k) bucket.wrongCounts[k] = Number(bucket.wrongCounts[k] || 0) + 1;
    });
  });

  // 若剛好跨過全組共同目標 100%，發一則慶祝動態！
  if (prevTotal < target && wk.totalCorrect >= target) {
    appendFeedLocal(grp, {
      type: "goal_reached",
      actorUid: actor.uid,
      actorName: actor.name,
      payload: { target }
    });
  }

  // 順便更新成員最新顯示名稱與頭像
  if (grp.members?.[actor.uid]) {
    grp.members[actor.uid].name = actor.name;
    grp.members[actor.uid].avatarUrl = actor.avatarUrl;
  }
}

export async function syncQuizStatsToGroup(groupId, {
  correctCount = 0,
  totalCount = 0,
  earnedPoints = 0,
  wrongIds = []
} = {}, db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  if (!groupId || totalCount <= 0) return;
  const wkKey = getTaipeiWeekKey();
  const moKey = getTaipeiMonthKey();

  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const grp = sb.groups[groupId];
    if (!grp) return;
    applyMemberProgressLocal(grp, actor, { correctCount, totalCount, earnedPoints, wrongIds });
    writeSandboxRoot(sb);
    notifySandboxChanged();
    return;
  }

  try {
    const addCorrect = Math.max(0, Number(correctCount || 0));
    const addTotal = Math.max(0, Number(totalCount || 0));
    const addPts = Math.max(0, Number(earnedPoints || 0));

    // 同步本週全組答對數與個人統計
    await db.ref(`groups/${groupId}/stats/weekly/${wkKey}/totalCorrect`).transaction((c) => Number(c || 0) + addCorrect);
    await db.ref(`groups/${groupId}/stats/weekly/${wkKey}/byMember/${actor.uid}`).transaction((cur) => {
      const m = cur && typeof cur === "object" ? cur : {};
      return {
        answered: Number(m.answered || 0) + addTotal,
        correct: Number(m.correct || 0) + addCorrect,
        points: Number(m.points || 0) + addPts,
        sessions: Number(m.sessions || 0) + 1
      };
    });
    await db.ref(`groups/${groupId}/stats/monthly/${moKey}/byMember/${actor.uid}`).transaction((cur) => {
      const m = cur && typeof cur === "object" ? cur : {};
      return {
        answered: Number(m.answered || 0) + addTotal,
        correct: Number(m.correct || 0) + addCorrect,
        points: Number(m.points || 0) + addPts,
        sessions: Number(m.sessions || 0) + 1
      };
    });

    // 更新小組高頻錯題計數
    const uniqueWrong = [...new Set((wrongIds || []).map((x) => String(x || "").trim()).filter(Boolean))];
    await Promise.all(uniqueWrong.map((wid) =>
      Promise.all([
        db.ref(`groups/${groupId}/stats/weekly/${wkKey}/wrongCounts/${wid}`).transaction((c) => Number(c || 0) + 1),
        db.ref(`groups/${groupId}/stats/monthly/${moKey}/wrongCounts/${wid}`).transaction((c) => Number(c || 0) + 1)
      ])
    ));

    // 同步成員最新名字與頭像
    await db.ref(`groups/${groupId}/members/${actor.uid}`).update({
      name: actor.name,
      avatarUrl: actor.avatarUrl
    }).catch(() => {});
  } catch {}
}

/**
 * 儲存個人在小組中的缺卡許願池（最多 3 張）
 */
export async function updateMemberWishlist(groupId, cardIds = [], db = getFirebaseDb()) {
  const actor = getCurrentActorIdentity();
  const clean = [...new Set((cardIds || []).map((x) => String(x || "").trim()).filter(Boolean))].slice(0, 3);
  if (!groupId) return clean;

  if (shouldUseSandbox(actor.uid) || !db) {
    const sb = readSandboxRoot();
    const m = sb.groups[groupId]?.members?.[actor.uid];
    if (m) {
      m.wishlist = clean;
      writeSandboxRoot(sb);
      notifySandboxChanged();
    }
    return clean;
  }
  await db.ref(`groups/${groupId}/members/${actor.uid}/wishlist`).set(clean);
  return clean;
}

// ==================== 全站極薄被動橋接器（window.GroupBridge） ====================
// 主站既有測驗／抽卡完成時被動呼叫，全程包在 try/catch 內，絕不影響既有核心功能
export const GroupBridge = {
  async onQuizRecorded({ moduleKey, correctCount = 0, totalCount = 0, grantedPoints = 0, wrongIds = [] } = {}) {
    try {
      const state = getCachedGroupsFeatureState();
      if (!state.enabled) return;
      const actor = getCurrentActorIdentity();
      if (isTrialMode() && !usingLocalSandbox) return;
      const gids = await loadUserGroupIds(actor.uid);
      if (!gids || gids.length === 0) return;
      await Promise.all(gids.map((gid) =>
        syncQuizStatsToGroup(gid, { correctCount, totalCount, earnedPoints: grantedPoints, wrongIds })
      ));
    } catch {}
  },

  async onRareCardPulled({ cardId, cardName, rarity } = {}) {
    try {
      const r = String(rarity || "").toUpperCase();
      if (r !== "SSR" && r !== "SR") return;
      const state = getCachedGroupsFeatureState();
      if (!state.enabled) return;
      const actor = getCurrentActorIdentity();
      if (isTrialMode() && !usingLocalSandbox) return;
      const gids = await loadUserGroupIds(actor.uid);
      if (!gids || gids.length === 0) return;
      await Promise.all(gids.map((gid) =>
        pushGroupFeed(gid, {
          type: "rare_card",
          actorUid: actor.uid,
          actorName: actor.name,
          payload: { cardId, cardName, rarity: r }
        })
      ));
    } catch {}
  }
};

if (typeof window !== "undefined") {
  window.GroupBridge = GroupBridge;
}
