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

const PLAYER_COLORS = [
  "#0ea5e9", "#10b981", "#f59e0b", "#ec4899",
  "#8b5cf6", "#ef4444", "#14b8a6", "#f97316"
];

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
      return sb.groups?.[groupId]?.[roomKey] || null;
    };
    onConnState?.("online");
    onRoomUpdate?.(readSb());
    const handler = (ev) => {
      if (ev?.detail?.groupId === groupId && ev?.detail?.roomKey === roomKey) {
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
  const myInfo = {
    uid: actor.uid,
    name: actor.name,
    avatarUrl: actor.avatarUrl,
    color: pickPlayerColor(actor.uid),
    lastSeen: Date.now()
  };

  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    if (sb.groups?.[groupId]?.[roomKey]) {
      sb.groups[groupId][roomKey].online = sb.groups[groupId][roomKey].online || {};
      sb.groups[groupId][roomKey].online[actor.uid] = myInfo;
      saveSandboxRootForTrade(sb);
      emitSandboxRoomUpdate(groupId, roomKey);
    }
    return () => {};
  }

  const presRef = db.ref(`groups/${groupId}/${roomKey}/online/${actor.uid}`);
  try {
    presRef.onDisconnect().remove();
  } catch {}
  presRef.set(myInfo).catch(() => {});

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
  clueMode = "cloze"
} = {}, db = getFirebaseDb()) {
  const actor = getActor();
  const roomId = `ws_${Date.now().toString(36)}`;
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
    status: "playing",
    presetKey,
    levelFilter,
    clueMode: ["cloze", "meaning", "idiom"].includes(clueMode) ? clueMode : "cloze",
    size: puzzle.size,
    gridFlat: puzzle.gridFlat,
    words,
    found: {},
    rewardClaimed: {},
    online: {
      [actor.uid]: {
        uid: actor.uid,
        name: actor.name,
        avatarUrl: actor.avatarUrl,
        color: pickPlayerColor(actor.uid),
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
    sb.groups[groupId] = sb.groups[groupId] || {};
    sb.groups[groupId].wordSearchRoom = roomObj;
    saveSandboxRootForTrade(sb);
    emitSandboxRoomUpdate(groupId, "wordSearchRoom");
    return roomObj;
  }

  await db.ref(`groups/${groupId}/wordSearchRoom`).set(roomObj);
  return roomObj;
}

export async function claimCoopWordSearchWord(groupId, wordEntry, db = getFirebaseDb()) {
  const actor = getActor();
  if (!groupId || !wordEntry?.id) return { claimed: false, reason: "invalid" };

  const record = {
    wordId: wordEntry.id,
    idiom: wordEntry.idiom,
    uid: actor.uid,
    name: actor.name,
    color: pickPlayerColor(actor.uid),
    at: Date.now()
  };

  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const room = sb.groups?.[groupId]?.wordSearchRoom;
    if (!room || room.status !== "playing") return { claimed: false, reason: "ended" };
    room.found = room.found || {};
    if (room.found[wordEntry.id]) {
      return { claimed: false, reason: "already_found", winnerName: room.found[wordEntry.id].name };
    }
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
    emitSandboxRoomUpdate(groupId, "wordSearchRoom");
    return { claimed: true, record };
  }

  const roomRef = db.ref(`groups/${groupId}/wordSearchRoom`);
  let winnerName = "";
  const tx = await roomRef.transaction((cur) => {
    if (!cur || cur.status !== "playing") return;
    cur.found = cur.found || {};
    if (cur.found[wordEntry.id]) {
      winnerName = cur.found[wordEntry.id].name || "隊友";
      return;
    }
    cur.found[wordEntry.id] = record;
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
    return { claimed: true, record };
  }
  return { claimed: false, reason: winnerName ? "already_found" : "conflict", winnerName };
}

export async function endCoopWordSearchRoom(groupId, db = getFirebaseDb()) {
  const actor = getActor();
  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const room = sb.groups?.[groupId]?.wordSearchRoom;
    if (room) {
      room.status = "finished";
      room.endedAt = Date.now();
      room.lastEvent = { at: Date.now(), text: `${actor.name} 已結算本局戰果！` };
      saveSandboxRootForTrade(sb);
      emitSandboxRoomUpdate(groupId, "wordSearchRoom");
    }
    return;
  }
  await db.ref(`groups/${groupId}/wordSearchRoom`).update({
    status: "finished",
    endedAt: Date.now(),
    lastEvent: { at: Date.now(), text: `${actor.name} 已結算本局戰果！` }
  });
}

// ==================== 2. 合作成語縱橫填字 ====================
export async function startNewCoopCrosswordRoom(groupId, puzzle, {
  presetKey = "medium",
  levelFilter = "ALL"
} = {}, db = getFirebaseDb()) {
  const actor = getActor();
  const roomId = `cw_${Date.now().toString(36)}`;
  const givenKeys = [];

  // 依照題庫預設挖空規則，將已給定提示字格寫入 givenKeys
  const grid = puzzle?.grid || [];
  const size = Number(puzzle?.size || 8);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const cell = grid[r]?.[c];
      if (cell && cell.given) {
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
    status: "playing",
    presetKey,
    levelFilter,
    size,
    givenKeys,
    words,
    solved: {},
    rewardClaimed: {},
    online: {
      [actor.uid]: {
        uid: actor.uid,
        name: actor.name,
        avatarUrl: actor.avatarUrl,
        color: pickPlayerColor(actor.uid),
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
    sb.groups[groupId] = sb.groups[groupId] || {};
    sb.groups[groupId].crosswordRoom = roomObj;
    saveSandboxRootForTrade(sb);
    emitSandboxRoomUpdate(groupId, "crosswordRoom");
    return roomObj;
  }

  await db.ref(`groups/${groupId}/crosswordRoom`).set(roomObj);
  return roomObj;
}

export async function claimCoopCrosswordWord(groupId, clueEntry, db = getFirebaseDb()) {
  const actor = getActor();
  if (!groupId || !clueEntry?.id) return { claimed: false, reason: "invalid" };
  const slotKey = `c_${clueEntry.id}`;
  const record = {
    wordId: clueEntry.id,
    idiom: clueEntry.idiom,
    uid: actor.uid,
    name: actor.name,
    color: pickPlayerColor(actor.uid),
    at: Date.now()
  };

  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const room = sb.groups?.[groupId]?.crosswordRoom;
    if (!room || room.status !== "playing") return { claimed: false, reason: "ended" };
    room.solved = room.solved || {};
    if (room.solved[slotKey]) {
      return { claimed: false, reason: "already_solved", winnerName: room.solved[slotKey].name };
    }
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
    emitSandboxRoomUpdate(groupId, "crosswordRoom");
    return { claimed: true, record };
  }

  const roomRef = db.ref(`groups/${groupId}/crosswordRoom`);
  let winnerName = "";
  const tx = await roomRef.transaction((cur) => {
    if (!cur || cur.status !== "playing") return;
    cur.solved = cur.solved || {};
    if (cur.solved[slotKey]) {
      winnerName = cur.solved[slotKey].name || "隊友";
      return;
    }
    cur.solved[slotKey] = record;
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
    return { claimed: true, record };
  }
  return { claimed: false, reason: winnerName ? "already_solved" : "conflict", winnerName };
}

export async function endCoopCrosswordRoom(groupId, db = getFirebaseDb()) {
  const actor = getActor();
  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const room = sb.groups?.[groupId]?.crosswordRoom;
    if (room) {
      room.status = "finished";
      room.endedAt = Date.now();
      room.lastEvent = { at: Date.now(), text: `${actor.name} 已結算本局戰果！` };
      saveSandboxRootForTrade(sb);
      emitSandboxRoomUpdate(groupId, "crosswordRoom");
    }
    return;
  }
  await db.ref(`groups/${groupId}/crosswordRoom`).update({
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
  teacherDelaySeconds = 5
} = {}, db = getFirebaseDb()) {
  const actor = getActor();
  const roomId = `race_${Date.now().toString(36)}`;
  const now = Date.now();

  const roomObj = {
    id: roomId,
    status: "playing",
    sourceLabel,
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
    online: {
      [actor.uid]: {
        uid: actor.uid,
        name: actor.name,
        avatarUrl: actor.avatarUrl,
        color: pickPlayerColor(actor.uid),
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
    sb.groups[groupId] = sb.groups[groupId] || {};
    sb.groups[groupId].clozeRaceRoom = roomObj;
    saveSandboxRootForTrade(sb);
    emitSandboxRoomUpdate(groupId, "clozeRaceRoom");
    return roomObj;
  }

  await db.ref(`groups/${groupId}/clozeRaceRoom`).set(roomObj);
  return roomObj;
}

export async function claimCoopClozeRaceQuestion(groupId, qIdx, idiom, db = getFirebaseDb()) {
  const actor = getActor();
  if (!groupId || qIdx === undefined || qIdx === null || !idiom) {
    return { claimed: false, reason: "invalid" };
  }
  const slotKey = `q_${qIdx}`;
  const now = Date.now();

  const buildRecord = (startedAt) => ({
    idx: Number(qIdx),
    idiom,
    uid: actor.uid,
    name: actor.name,
    color: pickPlayerColor(actor.uid),
    elapsedMs: Math.max(100, now - Number(startedAt || now)),
    at: now
  });

  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const room = sb.groups?.[groupId]?.clozeRaceRoom;
    if (!room || room.status !== "playing") return { claimed: false, reason: "ended" };
    if (Number(room.currentIdx) !== Number(qIdx)) {
      const prevWin = room.answers?.[slotKey];
      return { claimed: false, reason: "already_answered", winnerName: prevWin?.name || "隊友" };
    }
    room.answers = room.answers || {};
    if (room.answers[slotKey]) {
      return { claimed: false, reason: "already_answered", winnerName: room.answers[slotKey].name };
    }
    const record = buildRecord(room.questionStartedAt);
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
    emitSandboxRoomUpdate(groupId, "clozeRaceRoom");
    return { claimed: true, record };
  }

  const roomRef = db.ref(`groups/${groupId}/clozeRaceRoom`);
  let winnerName = "";
  let committedRecord = null;
  const tx = await roomRef.transaction((cur) => {
    if (!cur || cur.status !== "playing") return;
    cur.answers = cur.answers || {};
    if (Number(cur.currentIdx) !== Number(qIdx) || cur.answers[slotKey]) {
      winnerName = cur.answers[slotKey]?.name || "隊友";
      return;
    }
    const record = buildRecord(cur.questionStartedAt);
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
  return { claimed: false, reason: winnerName ? "already_answered" : "conflict", winnerName };
}

export async function autoResolveCoopClozeRaceTimeout(groupId, qIdx, idiom, db = getFirebaseDb()) {
  const actor = getActor();
  if (!groupId || qIdx === undefined || qIdx === null || !idiom) return { resolved: false };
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
    const room = sb.groups?.[groupId]?.clozeRaceRoom;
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
    emitSandboxRoomUpdate(groupId, "clozeRaceRoom");
    return { resolved: true };
  }

  const roomRef = db.ref(`groups/${groupId}/clozeRaceRoom`);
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

export async function endCoopClozeRaceRoom(groupId, db = getFirebaseDb()) {
  const actor = getActor();
  if (useSandbox(actor.uid) || !db) {
    const sb = getSandboxRootForTrade();
    const room = sb.groups?.[groupId]?.clozeRaceRoom;
    if (room) {
      room.status = "finished";
      room.endedAt = Date.now();
      room.lastEvent = { at: Date.now(), text: `${actor.name} 已結束本場搶答賽！` };
      saveSandboxRootForTrade(sb);
      emitSandboxRoomUpdate(groupId, "clozeRaceRoom");
    }
    return;
  }
  await db.ref(`groups/${groupId}/clozeRaceRoom`).update({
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
    const room = sb.groups?.[groupId]?.[roomKey];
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
