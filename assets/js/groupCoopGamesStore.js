// assets/js/groupCoopGamesStore.js
// 成語文豪學院 — 共學小組合作遊戲（情境字海克漏字 / 合作縱橫填字）Firebase RTDB + 沙盒雙軌同步引擎

import { getFirebaseDb, resolveIdiomExplanation } from "./firebaseConfig.js";
import { isTrialMode } from "./accessGate.js";
import {
  isUsingLocalSandbox,
  getSandboxRootForTrade,
  saveSandboxRootForTrade
} from "./groupStore.js?v=20261209c";

export const COOP_WS_REWARDS = { easy: 20, medium: 30, hard: 45 };
export const COOP_CW_REWARDS = { easy: 20, medium: 30, hard: 45 };
export const COOP_RACE_REWARDS = { 10: 15, 20: 30, 30: 45, 40: 60, 50: 75 };
export const COOP_PER_IDIOM_POINTS = 3;

export const COOP_MAX_PLAYER_OPTIONS = [0, 2, 4, 6, 8, 10, 12];

const PLAYER_COLORS = [
  "#0ea5e9", "#10b981", "#f59e0b", "#ec4899",
  "#8b5cf6", "#ef4444", "#14b8a6", "#f97316",
  "#6366f1", "#84cc16", "#06b6d4", "#d946ef",
  "#eab308", "#e11d48", "#3b82f6", "#059669"
];

export function loadCoopGamePrefs(gameKey, defaults = {}) {
  try {
    const raw = localStorage.getItem(`chtidiom_coop_prefs_${gameKey}`);
    if (!raw) return { ...defaults };
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? { ...defaults, ...parsed } : { ...defaults };
  } catch {
    return { ...defaults };
  }
}

export function saveCoopGamePrefs(gameKey, prefs = {}) {
  try {
    localStorage.setItem(`chtidiom_coop_prefs_${gameKey}`, JSON.stringify(prefs || {}));
  } catch {}
}

export function renderPortraitHintBannerHtml(text = "偵測到目前為直式畫面，建議轉為橫式遊玩，操作與閱讀會更順暢喔！") {
  return `
    <div class="portrait-only-hint items-center justify-center gap-1.5 text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5 text-center">
      <i class="fa-solid fa-rotate shrink-0"></i>
      <span>${text}</span>
    </div>
  `;
}

export function openCoopStartConfirmModal({ gameTitle = "共學遊戲", summaryItems = [], onConfirm } = {}) {
  document.getElementById("cht-coop-start-confirm-modal")?.remove();
  const modal = document.createElement("div");
  modal.id = "cht-coop-start-confirm-modal";
  modal.className = "fixed inset-0 z-[150] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-fade-in";
  const rowsHtml = summaryItems
    .filter((it) => it && it.label)
    .map((it) => `
      <div class="flex items-center justify-between gap-3 py-1.5 border-b border-stone-200/70 last:border-b-0 text-xs">
        <span class="text-mutedText font-bold shrink-0">${String(it.label)}</span>
        <span class="font-black text-indigoInk text-right">${String(it.value ?? "")}</span>
      </div>
    `).join("");

  modal.innerHTML = `
    <div class="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[#FFFDF9] rounded-3xl border-2 border-amber-300 shadow-2xl p-5 sm:p-6 space-y-4 my-auto" onclick="event.stopPropagation()">
      <div class="flex items-start justify-between gap-2">
        <div>
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-950 text-[10px] font-black">
            <i class="fa-solid fa-circle-check"></i> 開局前確認
          </span>
          <h3 class="font-serif font-black text-lg text-indigoInk mt-1">確定要這樣開啟「${gameTitle}」？</h3>
        </div>
        <button type="button" id="csc-close" class="w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 text-mutedText flex items-center justify-center cursor-pointer shrink-0">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] px-4 py-2.5">
        ${rowsHtml}
      </div>

      <p class="text-[11px] font-bold text-jade bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
        <i class="fa-solid fa-floppy-disk mr-1"></i>按下「確認開局」後，這組設定會儲存於本機（Local），作為下次開局的預設選項。
      </p>

      <div class="flex items-center justify-end gap-2 pt-1">
        <button type="button" id="csc-cancel" class="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-inkText text-xs font-bold cursor-pointer">再調整一下</button>
        <button type="button" id="csc-ok" class="px-5 py-2 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white text-xs font-black btn-storybook cursor-pointer">
          <i class="fa-solid fa-play mr-1"></i>確認開局
        </button>
      </div>
    </div>
  `;

  modal.addEventListener("click", () => modal.remove());
  modal.querySelector("#csc-close").onclick = () => modal.remove();
  modal.querySelector("#csc-cancel").onclick = () => modal.remove();
  modal.querySelector("#csc-ok").onclick = () => {
    modal.remove();
    onConfirm?.();
  };
  document.body.appendChild(modal);
}

function getActor() {
  const snap = window.UserStore?.getState?.() || {};
  const uid = String(snap.userId || "50TEST").trim().toUpperCase();
  const p = snap.profile || {};
  const name = String(p.name || "").trim() || (uid === "50TEST" ? "試用學員" : uid);
  const avatarUrl = String(p.avatarUrl || "").trim();
  return { uid, name, avatarUrl };
}

function useSandbox(uid) {
  return isUsingLocalSandbox() || isTrialMode() || !uid || uid === "50TEST" || uid === "GUEST";
}

function pickPlayerColor(uid = "") {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  return PLAYER_COLORS[hash % PLAYER_COLORS.length];
}

export function resolveUniquePlayerColor(room, uid = "") {
  if (!uid) return PLAYER_COLORS[0];
  if (room?.playerColors?.[uid]) return room.playerColors[uid];
  const used = new Set();
  if (room?.playerColors && typeof room.playerColors === "object") {
    Object.values(room.playerColors).forEach((c) => { if (c) used.add(c); });
  }
  if (room?.online && typeof room.online === "object") {
    Object.values(room.online).forEach((u) => {
      if (u && u.uid !== uid && u.color) used.add(u.color);
    });
  }
  const free = PLAYER_COLORS.find((c) => !used.has(c));
  return free || pickPlayerColor(uid);
}

export function getActiveOnlineList(room) {
  return Object.values(room?.online || {}).filter((u) => u && Date.now() - Number(u.lastSeen || 0) < 90000);
}

export function checkRoomCapacity(room, uid = "") {
  const maxPlayers = Math.max(0, Number(room?.maxPlayers || 0));
  const onlineList = getActiveOnlineList(room);
  const alreadyJoined = Boolean(
    uid && (
      room?.online?.[uid] ||
      room?.playerColors?.[uid]
    )
  );
  const currentCount = onlineList.length;
  const full = maxPlayers > 0 && !alreadyJoined && currentCount >= maxPlayers;
  return { full, maxPlayers, currentCount, alreadyJoined };
}

function getSandboxRoomByKey(sb, groupId, roomKey) {
  const g = sb.groups?.[groupId];
  if (!g || !roomKey) return null;
  if (roomKey.includes("/")) {
    const [bucket, subId] = roomKey.split("/");
    return g[bucket]?.[subId] || null;
  }
  return g[roomKey] || null;
}

function setSandboxRoomByKey(sb, groupId, roomKey, value) {
  sb.groups[groupId] = sb.groups[groupId] || {};
  const g = sb.groups[groupId];
  if (roomKey.includes("/")) {
    const [bucket, subId] = roomKey.split("/");
    g[bucket] = g[bucket] || {};
    if (value === null) delete g[bucket][subId];
    else g[bucket][subId] = value;
  } else {
    if (value === null) delete g[roomKey];
    else g[roomKey] = value;
  }
}

export function subscribeCoopRoomList(groupId, listKey, legacyRoomKey, onListUpdate, db = getFirebaseDb()) {
  const actor = getActor();
  const normalizeList = (legacyRoom, mapObj) => {
    const items = [];
    if (legacyRoom && legacyRoom.id && legacyRoom.gridFlat !== undefined || (legacyRoom && legacyRoom.id && legacyRoom.words) || (legacyRoom && legacyRoom.id && legacyRoom.questions)) {
      items.push({ roomKey: legacyRoomKey, room: legacyRoom });
    }
    if (mapObj && typeof mapObj === "object") {
      Object.entries(mapObj).forEach(([id, r]) => {
        if (r && r.id) items.push({ roomKey: `${listKey}/${id}`, room: r });
      });
    }
    return items.sort((a, b) => Number(a.room.startedAt || 0) - Number(b.room.startedAt || 0));
  };

  if (useSandbox(actor.uid) || !db) {
    const read = () => {
      const sb = getSandboxRootForTrade();
      const g = sb.groups?.[groupId] || {};
      return normalizeList(g[legacyRoomKey] || null, g[listKey] || null);
    };
    onListUpdate?.(read());
    const handler = (ev) => {
      if (ev?.detail?.groupId === groupId) onListUpdate?.(read());
    };
    window.addEventListener("chtidiom:coop-room-updated", handler);
    return () => window.removeEventListener("chtidiom:coop-room-updated", handler);
  }

  let legacyVal = null;
  let listVal = null;
  const emit = () => onListUpdate?.(normalizeList(legacyVal, listVal));
  const legacyRef = db.ref(`groups/${groupId}/${legacyRoomKey}`);
  const listRef = db.ref(`groups/${groupId}/${listKey}`);
  const legacyCb = (snap) => { legacyVal = snap.exists() ? snap.val() : null; emit(); };
  const listCb = (snap) => { listVal = snap.exists() ? snap.val() : null; emit(); };
  legacyRef.on("value", legacyCb, () => {});
  listRef.on("value", listCb, () => {});
  return () => {
    legacyRef.off("value", legacyCb);
    listRef.off("value", listCb);
  };
}

export async function deleteCoopRoom(groupId, roomKey, db = getFirebaseDb()) {
  const actor = getActor();
  if (!groupId || !roomKey) return;
  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    setSandboxRoomByKey(sb, groupId, roomKey, null);
    saveSandboxRootForTrade(sb);
    emitSandboxRoomUpdate(groupId, roomKey);
    return;
  }
  await db.ref(`groups/${groupId}/${roomKey}`).remove();
}

function emitSandboxRoomUpdate(groupId, roomKey) {
  try {
    window.dispatchEvent(new CustomEvent("chtidiom:coop-room-updated", { detail: { groupId, roomKey } }));
  } catch {}
}

export function subscribeCoopGameRoom(groupId, roomKey, onRoomUpdate, onConnState, db = getFirebaseDb()) {
  const actor = getActor();
  if (useSandbox(actor.uid) || !db) {
    const readSb = () => {
      const sb = getSandboxRootForTrade();
      return getSandboxRoomByKey(sb, groupId, roomKey);
    };
    onConnState?.("online");
    onRoomUpdate?.(readSb());
    const handler = (ev) => {
      if (ev?.detail?.groupId === groupId && (ev?.detail?.roomKey === roomKey || !ev?.detail?.roomKey)) {
        onRoomUpdate?.(readSb());
      }
    };
    window.addEventListener("chtidiom:coop-room-updated", handler);
    return () => window.removeEventListener("chtidiom:coop-room-updated", handler);
  }

  const ref = db.ref(`groups/${groupId}/${roomKey}`);
  const cb = (snap) => {
    onConnState?.("online");
    onRoomUpdate?.(snap.exists() ? snap.val() : null);
  };
  const errCb = () => onConnState?.("offline");
  ref.on("value", cb, errCb);
  return () => ref.off("value", cb);
}

export function enterCoopGamePresence(groupId, roomKey, db = getFirebaseDb()) {
  const actor = getActor();
  if (!groupId || !roomKey) return () => {};

  const buildInfo = (room) => ({
    uid: actor.uid,
    name: actor.name,
    avatarUrl: actor.avatarUrl,
    color: resolveUniquePlayerColor(room, actor.uid),
    lastSeen: Date.now()
  });

  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const room = getSandboxRoomByKey(sb, groupId, roomKey);
    if (room) {
      const cap = checkRoomCapacity(room, actor.uid);
      if (!cap.full) {
        const myInfo = buildInfo(room);
        room.online = room.online || {};
        room.playerColors = room.playerColors || {};
        room.playerColors[actor.uid] = myInfo.color;
        room.online[actor.uid] = myInfo;
        saveSandboxRootForTrade(sb);
        emitSandboxRoomUpdate(groupId, roomKey);
      }
    }
    return () => {};
  }

  const roomRef = db.ref(`groups/${groupId}/${roomKey}`);
  const presRef = roomRef.child(`online/${actor.uid}`);
  try {
    presRef.onDisconnect().remove();
  } catch {}
  roomRef.transaction((cur) => {
    if (!cur || typeof cur !== "object") return;
    const cap = checkRoomCapacity(cur, actor.uid);
    if (cap.full) return;
    const myInfo = buildInfo(cur);
    cur.online = cur.online || {};
    cur.playerColors = cur.playerColors || {};
    cur.playerColors[actor.uid] = myInfo.color;
    cur.online[actor.uid] = myInfo;
    return cur;
  }).catch(() => {});

  const timer = setInterval(() => {
    presRef.update({ lastSeen: Date.now() }).catch(() => {});
  }, 25000);

  return () => {
    clearInterval(timer);
    presRef.remove().catch(() => {});
  };
}

// ==================== 1. 合作情境字海克漏字 ====================
export async function startNewCoopWordSearchRoom(groupId, puzzle, {
  presetKey = "medium",
  levelFilter = "ALL",
  clueMode = "cloze",
  maxPlayers = 0,
  roomTitle = "",
  roomKey = "wordSearchRoom"
} = {}, db = getFirebaseDb()) {
  const actor = getActor();
  const roomId = `ws_${Date.now().toString(36)}`;
  const targetRoomKey = roomKey === "NEW" ? `wordSearchRooms/${roomId}` : (roomKey || "wordSearchRoom");
  const myColor = PLAYER_COLORS[0];
  const words = (puzzle?.words || []).map((w, idx) => ({
    idx,
    id: w.id,
    idiom: w.idiom,
    level: w.level,
    zhuyin: w.zhuyin || "",
    clozeText: w.clozeText || "",
    meaningHint: w.meaningHint || "",
    hasSentence: Boolean(w.hasSentence),
    firstChar: w.firstChar || [...String(w.idiom || "")][0] || "",
    sr: w.sr,
    sc: w.sc,
    er: w.er,
    ec: w.ec
  }));

  const roomObj = {
    id: roomId,
    roomKey: targetRoomKey,
    roomTitle: String(roomTitle || "").trim(),
    status: "playing",
    presetKey,
    levelFilter,
    maxPlayers: Math.max(0, Number(maxPlayers || 0)),
    clueMode: ["cloze", "meaning", "idiom"].includes(clueMode) ? clueMode : "cloze",
    size: puzzle.size,
    gridFlat: puzzle.gridFlat,
    words,
    found: {},
    rewardClaimed: {},
    playerColors: { [actor.uid]: myColor },
    online: {
      [actor.uid]: {
        uid: actor.uid,
        name: actor.name,
        avatarUrl: actor.avatarUrl,
        color: myColor,
        lastSeen: Date.now()
      }
    },
    startedBy: actor.uid,
    startedByName: actor.name,
    startedAt: Date.now(),
    lastEvent: {
      at: Date.now(),
      text: `${actor.name} 開啟了新一局「情境字海克漏字」！`
    }
  };

  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    setSandboxRoomByKey(sb, groupId, targetRoomKey, roomObj);
    saveSandboxRootForTrade(sb);
    emitSandboxRoomUpdate(groupId, targetRoomKey);
    return roomObj;
  }

  await db.ref(`groups/${groupId}/${targetRoomKey}`).set(roomObj);
  return roomObj;
}

export async function claimCoopWordSearchWord(groupId, wordEntry, db = getFirebaseDb(), roomKey = "wordSearchRoom") {
  const actor = getActor();
  if (!groupId || !wordEntry?.id) return { claimed: false, reason: "invalid" };
  const targetRoomKey = roomKey || "wordSearchRoom";

  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const room = getSandboxRoomByKey(sb, groupId, targetRoomKey);
    if (!room || room.status !== "playing") return { claimed: false, reason: "ended" };
    if (checkRoomCapacity(room, actor.uid).full) return { claimed: false, reason: "full" };
    room.found = room.found || {};
    if (room.found[wordEntry.id]) {
      return { claimed: false, reason: "already_found", winnerName: room.found[wordEntry.id].name };
    }
    const color = resolveUniquePlayerColor(room, actor.uid);
    room.playerColors = room.playerColors || {};
    room.playerColors[actor.uid] = color;
    const record = { wordId: wordEntry.id, idiom: wordEntry.idiom, uid: actor.uid, name: actor.name, color, at: Date.now() };
    room.found[wordEntry.id] = record;
    const totalWords = Array.isArray(room.words) ? room.words.length : Object.keys(room.words || {}).length;
    if (Object.keys(room.found).length >= totalWords) {
      room.status = "finished";
      room.endedAt = Date.now();
    }
    room.lastEvent = {
      at: Date.now(),
      text: `⚡ ${actor.name} 率先找到「${wordEntry.idiom}」！`
    };
    saveSandboxRootForTrade(sb);
    emitSandboxRoomUpdate(groupId, targetRoomKey);
    return { claimed: true, record };
  }

  const roomRef = db.ref(`groups/${groupId}/${targetRoomKey}`);
  let winnerName = "";
  let failReason = "";
  let committedRecord = null;
  const tx = await roomRef.transaction((cur) => {
    if (!cur || cur.status !== "playing") return;
    if (checkRoomCapacity(cur, actor.uid).full) {
      failReason = "full";
      return;
    }
    cur.found = cur.found || {};
    if (cur.found[wordEntry.id]) {
      winnerName = cur.found[wordEntry.id].name || "隊友";
      return;
    }
    const color = resolveUniquePlayerColor(cur, actor.uid);
    cur.playerColors = cur.playerColors || {};
    cur.playerColors[actor.uid] = color;
    committedRecord = { wordId: wordEntry.id, idiom: wordEntry.idiom, uid: actor.uid, name: actor.name, color, at: Date.now() };
    cur.found[wordEntry.id] = committedRecord;
    const totalWords = Array.isArray(cur.words) ? cur.words.length : Object.keys(cur.words || {}).length;
    if (Object.keys(cur.found).length >= totalWords) {
      cur.status = "finished";
      cur.endedAt = Date.now();
    }
    cur.lastEvent = {
      at: Date.now(),
      text: `⚡ ${actor.name} 率先找到「${wordEntry.idiom}」！`
    };
    return cur;
  });

  if (tx.committed) {
    return { claimed: true, record: committedRecord };
  }
  return { claimed: false, reason: failReason || (winnerName ? "already_found" : "conflict"), winnerName };
}

export async function endCoopWordSearchRoom(groupId, db = getFirebaseDb(), roomKey = "wordSearchRoom") {
  const actor = getActor();
  const targetRoomKey = roomKey || "wordSearchRoom";
  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const room = getSandboxRoomByKey(sb, groupId, targetRoomKey);
    if (room) {
      room.status = "finished";
      room.endedAt = Date.now();
      room.lastEvent = { at: Date.now(), text: `${actor.name} 已結算本局戰果！` };
      saveSandboxRootForTrade(sb);
      emitSandboxRoomUpdate(groupId, targetRoomKey);
    }
    return;
  }
  await db.ref(`groups/${groupId}/${targetRoomKey}`).update({
    status: "finished",
    endedAt: Date.now(),
    lastEvent: { at: Date.now(), text: `${actor.name} 已結算本局戰果！` }
  });
}

// ==================== 2. 合作成語縱橫填字 ====================
export async function startNewCoopCrosswordRoom(groupId, puzzle, {
  presetKey = "medium",
  levelFilter = "ALL",
  maxPlayers = 0,
  roomTitle = "",
  roomKey = "crosswordRoom"
} = {}, db = getFirebaseDb()) {
  const actor = getActor();
  const roomId = `cw_${Date.now().toString(36)}`;
  const targetRoomKey = roomKey === "NEW" ? `crosswordRooms/${roomId}` : (roomKey || "crosswordRoom");
  const myColor = PLAYER_COLORS[0];
  const givenKeys = [];

  // 依照題庫預設挖空規則，將已給定提示字格寫入 givenKeys
  const grid = puzzle?.grid || [];
  const size = Number(puzzle?.size || 8);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const cell = grid[r]?.[c];
      if (cell && (cell.given || !cell.isBlank)) {
        givenKeys.push(`${r},${c}`);
      }
    }
  }

  const words = (puzzle?.placed || []).map((w, idx) => ({
    id: `cw_${w.id ?? idx}`,
    clueNum: Number(w.clueNum || (Number(w.id ?? idx) + 1)),
    dir: w.dir || "H",
    r: Number(w.row ?? w.r ?? 0),
    c: Number(w.col ?? w.c ?? 0),
    idiom: String(w.idiom || w.item?.Cidioms || "").trim(),
    level: String(w.item?.Level || "Lv1"),
    zhuyin: String(w.item?.Zhuyin || w.item?.注音 || ""),
    hint: String(w.hint || resolveIdiomExplanation(w.item || {}, "exp1")?.text || "").trim()
  }));

  const roomObj = {
    id: roomId,
    roomKey: targetRoomKey,
    roomTitle: String(roomTitle || "").trim(),
    status: "playing",
    presetKey,
    levelFilter,
    maxPlayers: Math.max(0, Number(maxPlayers || 0)),
    size,
    givenKeys,
    words,
    solved: {},
    rewardClaimed: {},
    playerColors: { [actor.uid]: myColor },
    online: {
      [actor.uid]: {
        uid: actor.uid,
        name: actor.name,
        avatarUrl: actor.avatarUrl,
        color: myColor,
        lastSeen: Date.now()
      }
    },
    startedBy: actor.uid,
    startedByName: actor.name,
    startedAt: Date.now(),
    lastEvent: {
      at: Date.now(),
      text: `${actor.name} 開啟了新一局「合作成語縱橫填字」！`
    }
  };

  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    setSandboxRoomByKey(sb, groupId, targetRoomKey, roomObj);
    saveSandboxRootForTrade(sb);
    emitSandboxRoomUpdate(groupId, targetRoomKey);
    return roomObj;
  }

  await db.ref(`groups/${groupId}/${targetRoomKey}`).set(roomObj);
  return roomObj;
}

export async function claimCoopCrosswordWord(groupId, clueEntry, db = getFirebaseDb(), roomKey = "crosswordRoom") {
  const actor = getActor();
  if (!groupId || !clueEntry?.id) return { claimed: false, reason: "invalid" };
  const targetRoomKey = roomKey || "crosswordRoom";
  const slotKey = `c_${clueEntry.id}`;

  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const room = getSandboxRoomByKey(sb, groupId, targetRoomKey);
    if (!room || room.status !== "playing") return { claimed: false, reason: "ended" };
    if (checkRoomCapacity(room, actor.uid).full) return { claimed: false, reason: "full" };
    room.solved = room.solved || {};
    if (room.solved[slotKey]) {
      return { claimed: false, reason: "already_solved", winnerName: room.solved[slotKey].name };
    }
    const color = resolveUniquePlayerColor(room, actor.uid);
    room.playerColors = room.playerColors || {};
    room.playerColors[actor.uid] = color;
    const record = { wordId: clueEntry.id, idiom: clueEntry.idiom, uid: actor.uid, name: actor.name, color, at: Date.now() };
    room.solved[slotKey] = record;
    const totalWords = Array.isArray(room.words) ? room.words.length : Object.keys(room.words || {}).length;
    if (Object.keys(room.solved).length >= totalWords) {
      room.status = "finished";
      room.endedAt = Date.now();
    }
    room.lastEvent = {
      at: Date.now(),
      text: `✏️ ${actor.name} 完成「${clueEntry.idiom}」並解鎖交叉提示！`
    };
    saveSandboxRootForTrade(sb);
    emitSandboxRoomUpdate(groupId, targetRoomKey);
    return { claimed: true, record };
  }

  const roomRef = db.ref(`groups/${groupId}/${targetRoomKey}`);
  let winnerName = "";
  let failReason = "";
  let committedRecord = null;
  const tx = await roomRef.transaction((cur) => {
    if (!cur || cur.status !== "playing") return;
    if (checkRoomCapacity(cur, actor.uid).full) {
      failReason = "full";
      return;
    }
    cur.solved = cur.solved || {};
    if (cur.solved[slotKey]) {
      winnerName = cur.solved[slotKey].name || "隊友";
      return;
    }
    const color = resolveUniquePlayerColor(cur, actor.uid);
    cur.playerColors = cur.playerColors || {};
    cur.playerColors[actor.uid] = color;
    committedRecord = { wordId: clueEntry.id, idiom: clueEntry.idiom, uid: actor.uid, name: actor.name, color, at: Date.now() };
    cur.solved[slotKey] = committedRecord;
    const totalWords = Array.isArray(cur.words) ? cur.words.length : Object.keys(cur.words || {}).length;
    if (Object.keys(cur.solved).length >= totalWords) {
      cur.status = "finished";
      cur.endedAt = Date.now();
    }
    cur.lastEvent = {
      at: Date.now(),
      text: `✏️ ${actor.name} 完成「${clueEntry.idiom}」並解鎖交叉提示！`
    };
    return cur;
  });

  if (tx.committed) {
    return { claimed: true, record: committedRecord };
  }
  return { claimed: false, reason: failReason || (winnerName ? "already_solved" : "conflict"), winnerName };
}

export async function endCoopCrosswordRoom(groupId, db = getFirebaseDb(), roomKey = "crosswordRoom") {
  const actor = getActor();
  const targetRoomKey = roomKey || "crosswordRoom";
  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const room = getSandboxRoomByKey(sb, groupId, targetRoomKey);
    if (room) {
      room.status = "finished";
      room.endedAt = Date.now();
      room.lastEvent = { at: Date.now(), text: `${actor.name} 已結算本局戰果！` };
      saveSandboxRootForTrade(sb);
      emitSandboxRoomUpdate(groupId, targetRoomKey);
    }
    return;
  }
  await db.ref(`groups/${groupId}/${targetRoomKey}`).update({
    status: "finished",
    endedAt: Date.now(),
    lastEvent: { at: Date.now(), text: `${actor.name} 已結算本局戰果！` }
  });
}

// ==================== 3. 情境克漏字搶答賽（多人競爭搶答） ====================
export async function startNewCoopClozeRaceRoom(groupId, questions = [], {
  sourceLabel = "全成語庫",
  tileCount = 12,
  hintSeconds = 20,
  timeoutSeconds = 60,
  teacherDelaySeconds = 5,
  maxPlayers = 0,
  roomTitle = "",
  roomKey = "clozeRaceRoom"
} = {}, db = getFirebaseDb()) {
  const actor = getActor();
  const roomId = `race_${Date.now().toString(36)}`;
  const targetRoomKey = roomKey === "NEW" ? `clozeRaceRooms/${roomId}` : (roomKey || "clozeRaceRoom");
  const myColor = PLAYER_COLORS[0];
  const now = Date.now();

  const roomObj = {
    id: roomId,
    roomKey: targetRoomKey,
    roomTitle: String(roomTitle || "").trim(),
    status: "playing",
    sourceLabel,
    maxPlayers: Math.max(0, Number(maxPlayers || 0)),
    tileCount: Math.max(4, Math.min(28, Number(tileCount || 12))),
    hintSeconds: Math.max(0, Number(hintSeconds ?? 20)),
    timeoutSeconds: Math.max(0, Number(timeoutSeconds ?? 60)),
    teacherDelaySeconds: Math.max(0, Number(teacherDelaySeconds ?? 5)),
    totalQuestions: questions.length,
    currentIdx: 0,
    questionStartedAt: now,
    questions,
    answers: {},
    rewardClaimed: {},
    playerColors: { [actor.uid]: myColor },
    online: {
      [actor.uid]: {
        uid: actor.uid,
        name: actor.name,
        avatarUrl: actor.avatarUrl,
        color: myColor,
        lastSeen: now
      }
    },
    startedBy: actor.uid,
    startedByName: actor.name,
    startedAt: now,
    lastEvent: {
      at: now,
      text: `⚡ ${actor.name} 開啟了「情境克漏字搶答賽」（共 ${questions.length} 題）！`
    }
  };

  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    setSandboxRoomByKey(sb, groupId, targetRoomKey, roomObj);
    saveSandboxRootForTrade(sb);
    emitSandboxRoomUpdate(groupId, targetRoomKey);
    return roomObj;
  }

  await db.ref(`groups/${groupId}/${targetRoomKey}`).set(roomObj);
  return roomObj;
}

export async function claimCoopClozeRaceQuestion(groupId, qIdx, idiom, db = getFirebaseDb(), roomKey = "clozeRaceRoom") {
  const actor = getActor();
  if (!groupId || qIdx === undefined || qIdx === null || !idiom) {
    return { claimed: false, reason: "invalid" };
  }
  const targetRoomKey = roomKey || "clozeRaceRoom";
  const slotKey = `q_${qIdx}`;
  const now = Date.now();

  const buildRecord = (startedAt, color) => ({
    idx: Number(qIdx),
    idiom,
    uid: actor.uid,
    name: actor.name,
    color,
    elapsedMs: Math.max(100, now - Number(startedAt || now)),
    at: now
  });

  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const room = getSandboxRoomByKey(sb, groupId, targetRoomKey);
    if (!room || room.status !== "playing") return { claimed: false, reason: "ended" };
    if (checkRoomCapacity(room, actor.uid).full) return { claimed: false, reason: "full" };
    if (Number(room.currentIdx) !== Number(qIdx)) {
      const prevWin = room.answers?.[slotKey];
      return { claimed: false, reason: "already_answered", winnerName: prevWin?.name || "隊友" };
    }
    room.answers = room.answers || {};
    if (room.answers[slotKey]) {
      return { claimed: false, reason: "already_answered", winnerName: room.answers[slotKey].name };
    }
    const color = resolveUniquePlayerColor(room, actor.uid);
    room.playerColors = room.playerColors || {};
    room.playerColors[actor.uid] = color;
    const record = buildRecord(room.questionStartedAt, color);
    room.answers[slotKey] = record;
    const total = Array.isArray(room.questions) ? room.questions.length : Number(room.totalQuestions || 0);
    const nextIdx = Number(qIdx) + 1;
    room.currentIdx = nextIdx;
    room.questionStartedAt = now;
    if (nextIdx >= total) {
      room.status = "finished";
      room.endedAt = now;
    }
    room.lastEvent = {
      at: now,
      text: `⚡ ${actor.name} 答對第 ${Number(qIdx) + 1} 題「${idiom}」（${(record.elapsedMs / 1000).toFixed(1)} 秒）！`
    };
    saveSandboxRootForTrade(sb);
    emitSandboxRoomUpdate(groupId, targetRoomKey);
    return { claimed: true, record };
  }

  const roomRef = db.ref(`groups/${groupId}/${targetRoomKey}`);
  let winnerName = "";
  let failReason = "";
  let committedRecord = null;
  const tx = await roomRef.transaction((cur) => {
    if (!cur || cur.status !== "playing") return;
    if (checkRoomCapacity(cur, actor.uid).full) {
      failReason = "full";
      return;
    }
    cur.answers = cur.answers || {};
    if (Number(cur.currentIdx) !== Number(qIdx) || cur.answers[slotKey]) {
      winnerName = cur.answers[slotKey]?.name || "隊友";
      return;
    }
    const color = resolveUniquePlayerColor(cur, actor.uid);
    cur.playerColors = cur.playerColors || {};
    cur.playerColors[actor.uid] = color;
    const record = buildRecord(cur.questionStartedAt, color);
    committedRecord = record;
    cur.answers[slotKey] = record;
    const total = Array.isArray(cur.questions) ? cur.questions.length : Number(cur.totalQuestions || 0);
    const nextIdx = Number(qIdx) + 1;
    cur.currentIdx = nextIdx;
    cur.questionStartedAt = now;
    if (nextIdx >= total) {
      cur.status = "finished";
      cur.endedAt = now;
    }
    cur.lastEvent = {
      at: now,
      text: `⚡ ${actor.name} 答對第 ${Number(qIdx) + 1} 題「${idiom}」（${(record.elapsedMs / 1000).toFixed(1)} 秒）！`
    };
    return cur;
  });

  if (tx.committed) {
    return { claimed: true, record: committedRecord };
  }
  return { claimed: false, reason: failReason || (winnerName ? "already_answered" : "conflict"), winnerName };
}

export async function autoResolveCoopClozeRaceTimeout(groupId, qIdx, idiom, db = getFirebaseDb(), roomKey = "clozeRaceRoom") {
  const actor = getActor();
  if (!groupId || qIdx === undefined || qIdx === null || !idiom) return { resolved: false };
  const targetRoomKey = roomKey || "clozeRaceRoom";
  const slotKey = `q_${qIdx}`;
  const now = Date.now();

  const buildTimeoutRec = (startedAt, timeoutSec) => ({
    idx: Number(qIdx),
    idiom,
    uid: "__TIMEOUT__",
    name: "⏰ 逾時自動解答",
    color: "#64748b",
    isTimeout: true,
    elapsedMs: Math.max(1000, Number(timeoutSec || 60) * 1000, now - Number(startedAt || now)),
    at: now
  });

  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const room = getSandboxRoomByKey(sb, groupId, targetRoomKey);
    if (!room || room.status !== "playing") return { resolved: false };
    const limitSec = Number(room.timeoutSeconds ?? 60);
    if (limitSec <= 0) return { resolved: false };
    if (Number(room.currentIdx) !== Number(qIdx)) return { resolved: false };
    if (now - Number(room.questionStartedAt || now) < limitSec * 1000) return { resolved: false };
    room.answers = room.answers || {};
    if (room.answers[slotKey]) return { resolved: false };

    room.answers[slotKey] = buildTimeoutRec(room.questionStartedAt, limitSec);
    const total = Array.isArray(room.questions) ? room.questions.length : Number(room.totalQuestions || 0);
    const nextIdx = Number(qIdx) + 1;
    room.currentIdx = nextIdx;
    room.questionStartedAt = now;
    if (nextIdx >= total) {
      room.status = "finished";
      room.endedAt = now;
    }
    room.lastEvent = {
      at: now,
      text: `⏰ 第 ${Number(qIdx) + 1} 題無人搶答，自動公布解答：「${idiom}」`
    };
    saveSandboxRootForTrade(sb);
    emitSandboxRoomUpdate(groupId, targetRoomKey);
    return { resolved: true };
  }

  const roomRef = db.ref(`groups/${groupId}/${targetRoomKey}`);
  const tx = await roomRef.transaction((cur) => {
    if (!cur || cur.status !== "playing") return;
    const limitSec = Number(cur.timeoutSeconds ?? 60);
    if (limitSec <= 0) return;
    cur.answers = cur.answers || {};
    if (Number(cur.currentIdx) !== Number(qIdx) || cur.answers[slotKey]) return;
    if (now - Number(cur.questionStartedAt || now) < limitSec * 1000) return;

    cur.answers[slotKey] = buildTimeoutRec(cur.questionStartedAt, limitSec);
    const total = Array.isArray(cur.questions) ? cur.questions.length : Number(cur.totalQuestions || 0);
    const nextIdx = Number(qIdx) + 1;
    cur.currentIdx = nextIdx;
    cur.questionStartedAt = now;
    if (nextIdx >= total) {
      cur.status = "finished";
      cur.endedAt = now;
    }
    cur.lastEvent = {
      at: now,
      text: `⏰ 第 ${Number(qIdx) + 1} 題無人搶答，自動公布解答：「${idiom}」`
    };
    return cur;
  });

  return { resolved: Boolean(tx.committed) };
}

export async function endCoopClozeRaceRoom(groupId, db = getFirebaseDb(), roomKey = "clozeRaceRoom") {
  const actor = getActor();
  const targetRoomKey = roomKey || "clozeRaceRoom";
  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const room = getSandboxRoomByKey(sb, groupId, targetRoomKey);
    if (room) {
      room.status = "finished";
      room.endedAt = Date.now();
      room.lastEvent = { at: Date.now(), text: `${actor.name} 已結束本場搶答賽！` };
      saveSandboxRootForTrade(sb);
      emitSandboxRoomUpdate(groupId, targetRoomKey);
    }
    return;
  }
  await db.ref(`groups/${groupId}/${targetRoomKey}`).update({
    status: "finished",
    endedAt: Date.now(),
    lastEvent: { at: Date.now(), text: `${actor.name} 已結束本場搶答賽！` }
  });
}

// ==================== 通關獎勵領取與貢獻排行榜 ====================
export async function claimCoopClearReward(groupId, roomKey, rewardPts = 25, db = getFirebaseDb()) {
  const actor = getActor();
  const store = window.UserStore;
  const pts = Math.max(0, Math.floor(Number(rewardPts || 0)));
  if (!groupId || !roomKey || pts <= 0) return { ok: false };

  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const room = getSandboxRoomByKey(sb, groupId, roomKey);
    if (!room) return { ok: false };
    room.rewardClaimed = room.rewardClaimed || {};
    if (room.rewardClaimed[actor.uid]) return { ok: false, already: true };
    room.rewardClaimed[actor.uid] = Date.now();
    saveSandboxRootForTrade(sb);
    emitSandboxRoomUpdate(groupId, roomKey);
  } else {
    const claimRef = db.ref(`groups/${groupId}/${roomKey}/rewardClaimed/${actor.uid}`);
    const tx = await claimRef.transaction((cur) => {
      if (cur) return;
      return Date.now();
    });
    if (!tx.committed) return { ok: false, already: true };
  }

  if (store?.updateProfile) {
    await store.updateProfile((p) => {
      p.points = Math.floor(Number(p.points || 0)) + pts;
    }, "coop:reward");
    window.forceSyncHeaderFromStore?.();
  }
  return { ok: true, points: pts };
}

export function buildCoopContributorRank(entriesMap = {}) {
  const map = new Map();
  Object.values(entriesMap || {}).forEach((rec) => {
    if (!rec || !rec.uid || rec.uid === "__TIMEOUT__" || rec.isTimeout) return;
    const prev = map.get(rec.uid) || {
      uid: rec.uid,
      name: rec.name || rec.uid,
      color: rec.color || pickPlayerColor(rec.uid),
      count: 0,
      lastAt: 0
    };
    prev.count += 1;
    prev.lastAt = Math.max(prev.lastAt, Number(rec.at || 0));
    map.set(rec.uid, prev);
  });
  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.lastAt - b.lastAt);
}
