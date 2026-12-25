// modules/groups/coopCrosswordView.js
// 成語文豪學院 — 共學小組「合作成語縱橫填字（Crossword）」多人平行解題舞台
// 玩法：
// 1. 全組各自挑題於本機輸入草稿，互不干擾也不覆寫彼此文字
// 2. 任一人將某條成語「整句答對」即透過 Transaction 原子鎖定，全組盤面立刻填上該成語並解鎖交叉字提示，先答對者得分（+3 點）
// 3. 支援直接輸入漢字或點擊題盤候選字塊填入，手機／平板／電腦皆可順暢作答

import { escapeHtml, IDIOM_LEVELS } from "../../assets/js/firebaseConfig.js";
import { fetchIdiomDetailsOnDemand } from "../../assets/js/idiomMastery.js";
import { CROSSWORD_PRESETS, generateCrosswordPuzzle } from "../../assets/js/crosswordEngine.js";
import {
  COOP_CW_REWARDS,
  COOP_PER_IDIOM_POINTS,
  COOP_MAX_PLAYER_OPTIONS,
  loadCoopGamePrefs,
  saveCoopGamePrefs,
  openCoopStartConfirmModal,
  renderPortraitHintBannerHtml,
  checkRoomCapacity,
  getActiveOnlineList,
  subscribeCoopGameRoom,
  subscribeCoopRoomList,
  enterCoopGamePresence,
  startNewCoopCrosswordRoom,
  claimCoopCrosswordWord,
  endCoopCrosswordRoom,
  deleteCoopRoom,
  claimCoopClearReward,
  buildCoopContributorRank
} from "../../assets/js/groupCoopGamesStore.js";

function buildBoardMatrix(room) {
  const size = Number(room?.size || 8);
  const words = Array.isArray(room?.words) ? room.words : Object.values(room?.words || {});
  const givenSet = new Set(Array.isArray(room?.givenKeys) ? room.givenKeys : Object.values(room?.givenKeys || {}));
  const solvedMap = room?.solved || {};

  const grid = Array.from({ length: size }, () => Array(size).fill(null));
  words.forEach((w) => {
    const chars = [...String(w.idiom || "")];
    const solvedRec = solvedMap[`c_${w.id}`] || null;
    for (let i = 0; i < chars.length; i++) {
      const r = w.dir === "H" ? w.r : w.r + i;
      const c = w.dir === "H" ? w.c + i : w.c;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      if (!grid[r][c]) {
        grid[r][c] = {
          r,
          c,
          ch: chars[i],
          acrossId: null,
          downId: null,
          clueNum: 0,
          lockedByGive: givenSet.has(`${r},${c}`),
          lockedBySolve: false,
          solverName: ""
        };
      }
      const cell = grid[r][c];
      if (w.dir === "H") cell.acrossId = w.id;
      else cell.downId = w.id;
      if (i === 0 && w.clueNum) cell.clueNum = w.clueNum;
      if (solvedRec) {
        cell.lockedBySolve = true;
        if (!cell.solverName) cell.solverName = solvedRec.name || "隊友";
      }
    }
  });

  return { size, words, grid, solvedMap };
}

function getClueCells(grid, clue) {
  if (!clue) return [];
  const chars = [...String(clue.idiom || "")];
  const out = [];
  for (let i = 0; i < chars.length; i++) {
    const r = clue.dir === "H" ? clue.r : clue.r + i;
    const c = clue.dir === "H" ? clue.c + i : clue.c;
    const cell = grid[r]?.[c];
    if (cell) out.push({ idx: i, r, c, cell });
  }
  return out;
}

export function mountCoopCrosswordView(container, {
  groupId,
  canManage = false,
  uid = "50TEST",
  idiomBank = [],
  db = null
} = {}) {
  if (!container || !groupId) return () => {};

  const defaultPrefs = loadCoopGamePrefs("crossword", {
    presetKey: "medium",
    levelFilter: "ALL",
    maxPlayers: 0
  });

  let destroyed = false;
  let activeRoomKey = "crosswordRoom";
  let roomList = [];
  let room = null;
  let unsubActiveRoom = null;
  let leaveActivePresence = null;
  let lastRoomSig = "";
  let connState = "online";
  let selectedPreset = defaultPrefs.presetKey || "medium";
  let selectedLevel = defaultPrefs.levelFilter || "ALL";
  let selectedMaxPlayers = Number(defaultPrefs.maxPlayers || 0);
  let selectedWordId = null;
  let drafts = {}; // { [wordId]: string }
  let feedbackMsg = "";
  let feedbackTone = "info";
  let lastNotifiedEventAt = 0;
  let isStarting = false;

  const buildRoomSig = (r) => {
    if (!r) return "null";
    return JSON.stringify({
      id: r.id || "",
      status: r.status || "",
      solved: r.solved || null,
      rewardClaimed: r.rewardClaimed || null,
      lastEvent: r.lastEvent || null
    });
  };

  const syncOnlineAndConnUI = () => {
    const badge = container.querySelector("#ccw-conn-badge");
    if (badge) {
      badge.className = `px-2.5 py-0.5 rounded-full text-[11px] font-black border ${
        connState === "online"
          ? "bg-emerald-50 text-jade border-emerald-300"
          : "bg-rose-50 text-cinnabar border-rose-300"
      }`;
      badge.textContent = connState === "online" ? "🟢 即時連線中" : "🔴 連線中斷";
    }
    const onlineEl = container.querySelector("#ccw-online-text");
    if (onlineEl) {
      const list = getActiveOnlineList(room);
      onlineEl.textContent = `在線戰友：${list.length > 0 ? list.map((u) => u.name || u.uid).join("、") : "目前僅你一人"}`;
    }
  };

  const setFeedback = (msg, tone = "info") => {
    feedbackMsg = msg;
    feedbackTone = tone;
    const el = container.querySelector("#ccw-feedback");
    if (!el) return;
    if (!msg) {
      el.classList.add("hidden");
      return;
    }
    el.classList.remove("hidden");
    const cls = tone === "success"
      ? "bg-emerald-50 border-emerald-300 text-emerald-900"
      : tone === "warn"
        ? "bg-amber-50 border-amber-300 text-amber-950"
        : tone === "error"
          ? "bg-rose-50 border-rose-300 text-cinnabar"
          : "bg-indigo-50 border-indigo-200 text-indigoInk";
    el.className = `px-3.5 py-2 rounded-xl border text-xs font-black text-center ${cls}`;
    el.textContent = msg;
  };

  const attachRoomSubscription = (nextRoomKey) => {
    if (unsubActiveRoom) { try { unsubActiveRoom(); } catch {} unsubActiveRoom = null; }
    if (leaveActivePresence) { try { leaveActivePresence(); } catch {} leaveActivePresence = null; }
    activeRoomKey = nextRoomKey || "crosswordRoom";
    lastRoomSig = "";
    unsubActiveRoom = subscribeCoopGameRoom(
      groupId,
      activeRoomKey,
      (nextRoom) => {
        if (destroyed) return;
        room = nextRoom;
        const sig = buildRoomSig(nextRoom);
        if (sig === lastRoomSig) {
          syncOnlineAndConnUI();
          return;
        }
        lastRoomSig = sig;
        if (room?.lastEvent?.at && Number(room.lastEvent.at) > lastNotifiedEventAt) {
          lastNotifiedEventAt = Number(room.lastEvent.at);
          if (room.lastEvent.text) feedbackMsg = room.lastEvent.text;
        }
        render();
      },
      (st) => {
        if (st === connState) return;
        connState = st;
        syncOnlineAndConnUI();
      },
      db
    );
    leaveActivePresence = enterCoopGamePresence(groupId, activeRoomKey, db);
  };

  const executeStartNewRound = async (asNewRoom = false) => {
    if (!canManage || isStarting) return;
    isStarting = true;
    const btn = container.querySelector(asNewRoom ? "#ccw-new-room-btn" : "#ccw-start-btn");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "生成交叉盤面中...";
    }
    try {
      let pool = (idiomBank || []).filter((i) => [...String(i?.Cidioms || "").trim()].length === 4);
      if (selectedLevel !== "ALL") {
        const filtered = pool.filter((i) => i.Level === selectedLevel);
        if (filtered.length >= 12) pool = filtered;
      }
      // 直接用完整篩選題庫排盤（才能穩定排出 8~10 則高密度交叉盤面），排完再按需載入詳情
      let puzzle = generateCrosswordPuzzle(pool, selectedPreset);
      if (!puzzle && selectedLevel !== "ALL") {
        const allFour = (idiomBank || []).filter((i) => [...String(i?.Cidioms || "").trim()].length === 4);
        puzzle = generateCrosswordPuzzle(allFour, selectedPreset);
      }
      if (!puzzle?.placed || puzzle.placed.length < 3) {
        window.showToast?.("可用交叉成語不足，請稍後再試！", "warn");
        return;
      }
      if (db) {
        const enriched = await fetchIdiomDetailsOnDemand(db, puzzle.placed.map((p) => p.item));
        puzzle.placed.forEach((p, idx) => {
          if (enriched[idx]) p.item = enriched[idx];
        });
      }
      drafts = {};
      selectedWordId = puzzle.placed[0]?.id || null;
      const created = await startNewCoopCrosswordRoom(groupId, puzzle, {
        presetKey: selectedPreset,
        levelFilter: selectedLevel,
        maxPlayers: selectedMaxPlayers,
        roomTitle: asNewRoom ? `第 ${roomList.length + 1} 桌` : (room?.roomTitle || "第 1 桌"),
        roomKey: asNewRoom ? "NEW" : activeRoomKey
      }, db);
      if (asNewRoom && created?.roomKey) attachRoomSubscription(created.roomKey);
      window.SoundFX?.playTap?.();
      setFeedback("✏️ 新一局合作縱橫填字已開局！選擇題目輸入成語，先答對者得分！", "success");
    } catch (err) {
      window.showToast?.(err?.message || "開局失敗", "error");
    } finally {
      isStarting = false;
    }
  };

  const confirmAndStartNewRound = (asNewRoom = false) => {
    if (!canManage || isStarting) return;
    const presetMeta = CROSSWORD_PRESETS[selectedPreset]?.label || selectedPreset;
    const lvLabel = selectedLevel === "ALL" ? "全部等級成語" : (IDIOM_LEVELS.find((l) => l.key === selectedLevel)?.label || selectedLevel);
    openCoopStartConfirmModal({
      gameTitle: asNewRoom ? "加開新一桌・縱橫填字" : "合作成語縱橫填字",
      summaryItems: [
        { label: "開局方式", value: asNewRoom ? "加開新桌（保留現有對戰）" : "於目前房間重開新局" },
        { label: "盤面大小", value: presetMeta },
        { label: "成語等級", value: lvLabel },
        { label: "玩家人數", value: selectedMaxPlayers > 0 ? `上限 ${selectedMaxPlayers} 人（每人專屬顏色）` : "不限人數" }
      ],
      onConfirm: () => {
        saveCoopGamePrefs("crossword", {
          presetKey: selectedPreset,
          levelFilter: selectedLevel,
          maxPlayers: selectedMaxPlayers
        });
        executeStartNewRound(asNewRoom);
      }
    });
  };

  const handleSubmitClue = async (clue, inputVal) => {
    if (!room || room.status !== "playing" || !clue) return;
    const clean = String(inputVal || "").replace(/\s+/g, "").trim();
    if (!clean) {
      setFeedback("請先輸入成語內容再送出喔！", "warn");
      return;
    }
    if (clean !== clue.idiom) {
      window.SoundFX?.playWrong?.();
      setFeedback(`「${clean}」與這題的正確成語不符，再看看提示與交叉字！`, "warn");
      return;
    }

    const res = await claimCoopCrosswordWord(groupId, clue, db, activeRoomKey);
    if (res.claimed) {
      window.SoundFX?.playCorrect?.();
      const store = window.UserStore;
      if (store?.updateProfile) {
        await store.updateProfile((p) => {
          p.points = Math.floor(Number(p.points || 0)) + COOP_PER_IDIOM_POINTS;
        }, "coop:cw_score").catch(() => {});
        window.forceSyncHeaderFromStore?.();
      }
      setFeedback(`🎉 搶答成功！你完成了「${clue.idiom}」，獲得 +${COOP_PER_IDIOM_POINTS} 點！`, "success");
    } else if (res.reason === "full") {
      setFeedback("此局人數已達上限，請切換其他桌或等待老師加開新局！", "warn");
    } else if (res.reason === "already_solved") {
      setFeedback(`手慢一步！「${clue.idiom}」剛被 ${res.winnerName || "隊友"} 完成了！`, "info");
    }
  };

  const render = () => {
    if (destroyed) return;
    const hasRoom = Boolean(room && room.id && room.status && (Array.isArray(room.words) ? room.words.length > 0 : Object.keys(room.words || {}).length > 0));
    const { size, words, grid, solvedMap } = hasRoom ? buildBoardMatrix(room) : { size: 8, words: [], grid: [], solvedMap: {} };
    const solvedCount = Object.keys(solvedMap).length;
    const totalWords = words.length;
    const isPlaying = hasRoom && room.status === "playing";
    const isFinished = hasRoom && room.status === "finished";
    const onlineList = getActiveOnlineList(room);
    const capInfo = checkRoomCapacity(room, uid);
    const rankList = buildCoopContributorRank(solvedMap);
    const rewardPts = COOP_CW_REWARDS[room?.presetKey || "medium"] || 30;
    const hasClaimedClear = Boolean(room?.rewardClaimed?.[uid]);

    if (hasRoom && (!selectedWordId || !words.some((w) => w.id === selectedWordId))) {
      selectedWordId = words.find((w) => !solvedMap[`c_${w.id}`])?.id || words[0]?.id || null;
    }
    const activeClue = words.find((w) => w.id === selectedWordId) || null;
    const activeCells = activeClue ? getClueCells(grid, activeClue) : [];
    const activeCellKeys = new Set(activeCells.map((item) => `${item.r},${item.c}`));

    container.innerHTML = `
      <div class="space-y-4">
        <div class="academy-card p-4 sm:p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <span id="ccw-conn-badge" class="px-2.5 py-0.5 rounded-full text-[11px] font-black border ${
                connState === "online"
                  ? "bg-emerald-50 text-jade border-emerald-300"
                  : "bg-rose-50 text-cinnabar border-rose-300"
              }">${connState === "online" ? "🟢 即時連線中" : "🔴 連線中斷"}</span>
              <span id="ccw-online-text" class="text-xs font-black text-indigoInk">
                在線戰友：${onlineList.length > 0 ? onlineList.map((u) => escapeHtml(u.name || u.uid)).join("、") : "目前僅你一人"}
              </span>
              ${hasRoom && capInfo.maxPlayers > 0 ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-black border ${capInfo.full ? "bg-rose-50 text-cinnabar border-rose-300" : "bg-sky-50 text-sky-900 border-sky-200"}">席位 ${capInfo.currentCount}/${capInfo.maxPlayers}</span>` : ""}
            </div>
            ${canManage && isPlaying ? `
              <button type="button" id="ccw-end-btn" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-cinnabar text-xs font-black cursor-pointer">
                ⏹ 提前結算
              </button>
            ` : ""}
          </div>

          ${roomList.length > 1 || (roomList.length === 1 && canManage) ? `
            <div class="flex flex-wrap items-center gap-1.5 pt-2 border-t border-stone-200/80">
              <span class="text-[11px] font-black text-mutedText mr-1">房間列表：</span>
              ${roomList.map((entry, idx) => {
                const r = entry.room;
                const isAct = entry.roomKey === activeRoomKey;
                const cnt = getActiveOnlineList(r).length;
                const maxP = Number(r.maxPlayers || 0);
                const label = r.roomTitle || `第 ${idx + 1} 桌`;
                const done = r.status === "finished";
                return `
                  <div class="inline-flex items-center rounded-xl border text-[11px] font-black overflow-hidden ${isAct ? "bg-indigoInk text-white border-indigoInk" : "bg-white text-indigoInk border-stone-300"}">
                    <button type="button" data-ccw-switch-room="${escapeHtml(entry.roomKey)}" class="px-2.5 py-1 cursor-pointer hover:opacity-90 flex items-center gap-1">
                      <span>${done ? "🏁" : "🟢"} ${escapeHtml(label)}</span>
                      <span class="opacity-80">(${maxP > 0 ? `${cnt}/${maxP}` : `${cnt}人`})</span>
                    </button>
                    ${canManage && roomList.length > 1 ? `<button type="button" data-ccw-del-room="${escapeHtml(entry.roomKey)}" title="關閉並移除此桌" class="px-1.5 py-1 border-l ${isAct ? "border-white/25 hover:bg-white/15" : "border-stone-200 hover:bg-rose-50 hover:text-cinnabar"} cursor-pointer">×</button>` : ""}
                  </div>
                `;
              }).join("")}
            </div>
          ` : ""}

          ${canManage ? `
            <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-200/80">
              <select id="ccw-preset-sel" class="px-3 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk">
                ${Object.values(CROSSWORD_PRESETS).map((p) => `
                  <option value="${p.key}" ${selectedPreset === p.key ? "selected" : ""}>${escapeHtml(p.label)}・${escapeHtml(p.desc)}</option>
                `).join("")}
              </select>
              <select id="ccw-level-sel" class="px-3 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk">
                <option value="ALL" ${selectedLevel === "ALL" ? "selected" : ""}>全部等級成語</option>
                ${IDIOM_LEVELS.map((lv) => `
                  <option value="${lv.key}" ${selectedLevel === lv.key ? "selected" : ""}>${escapeHtml(lv.label)}成語</option>
                `).join("")}
              </select>
              <select id="ccw-max-players-sel" class="px-3 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk" title="設定此局玩家人數上限（每人專屬不同顏色）">
                ${COOP_MAX_PLAYER_OPTIONS.map((n) => `
                  <option value="${n}" ${selectedMaxPlayers === n ? "selected" : ""}>${n === 0 ? "人數：不限" : `上限：${n} 人`}</option>
                `).join("")}
              </select>
              <button type="button" id="ccw-start-btn" class="px-4 py-1.5 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white text-xs font-black btn-storybook cursor-pointer">
                🎮 ${hasRoom ? "重開目前這桌" : "開啟縱橫填字對戰"}
              </button>
              ${hasRoom ? `
                <button type="button" id="ccw-new-room-btn" class="px-3.5 py-1.5 rounded-xl bg-indigoInk hover:bg-indigoLight text-white text-xs font-black cursor-pointer">
                  ＋ 加開新一桌
                </button>
              ` : ""}
            </div>
          ` : ""}

          ${renderPortraitHintBannerHtml("目前為直式畫面，建議將裝置轉為橫式，填字棋盤與線索清單並排會更清楚好操作！")}
          ${capInfo.full ? `<div class="px-3.5 py-2 rounded-xl border bg-rose-50 border-rose-300 text-cinnabar text-xs font-black text-center">⚠️ 此桌玩家已滿（${capInfo.currentCount}/${capInfo.maxPlayers} 人），你可以切換上方其他桌次遊玩！</div>` : ""}

          <div id="ccw-feedback" class="${feedbackMsg ? "" : "hidden"} px-3.5 py-2 rounded-xl border text-xs font-black text-center"></div>
        </div>

        ${!hasRoom ? `
          <div class="academy-card p-10 text-center space-y-2">
            <div class="text-4xl">✏️</div>
            <h3 class="font-serif font-black text-lg text-indigoInk">尚未開啟「合作縱橫填字」對戰</h3>
            <p class="text-xs text-mutedText font-bold">
              ${canManage ? "請點擊上方「開啟縱橫填字對戰」建立棋盤！" : "請等待小組老師或管理人開啟新局，即可與隊友合作填字！"}
            </p>
          </div>
        ` : `
          ${isFinished ? `
            <div class="academy-card p-5 bg-gradient-to-r from-amber-50 via-yellow-50/70 to-emerald-50 border-2 border-amber-300 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 class="font-serif font-black text-base sm:text-lg text-amber-950">🎉 本局縱橫填字完成！（${solvedCount}/${totalWords} 條）</h3>
                <p class="text-xs text-amber-900 font-bold mt-0.5">
                  每完成 1 條成語已即時獲得 +${COOP_PER_IDIOM_POINTS} 點；通關還可再領 +${rewardPts} 點獎勵！
                </p>
              </div>
              <button type="button" id="ccw-claim-clear" ${hasClaimedClear ? "disabled" : ""} class="px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${
                hasClaimedClear
                  ? "bg-stone-200 text-stone-500 cursor-not-allowed"
                  : "bg-emerald-600 hover:bg-emerald-700 text-white btn-storybook shadow"
              }">
                ${hasClaimedClear ? "✅ 已領取通關獎勵" : `🎁 領取通關獎勵 +${rewardPts} 點`}
              </button>
            </div>
          ` : ""}

          <div class="grid grid-cols-1 sm:grid-cols-12 gap-3 lg:gap-5 items-start">
            <!-- 左側：交叉填字棋盤 ＋ 作答輸入列 -->
            <div class="sm:col-span-7 academy-card p-2 md:p-3 lg:p-5 space-y-3 lg:space-y-4 sm:sticky sm:top-20">
              <div class="flex flex-wrap items-center justify-between gap-1.5 text-xs font-black text-indigoInk">
                <span>交叉成語棋盤（點擊任一格可切換對應題目）</span>
                <span class="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigoInk border border-indigo-200">完成 ${solvedCount} / ${totalWords}</span>
              </div>
              ${size >= 8 ? `<div class="sm:hidden text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5 text-center"><i class="fa-solid fa-tablet-screen-button mr-1"></i>建議橫放手機或使用平板／電腦遊玩，點選會更順手喔！</div>` : ""}

              <div class="grid gap-0.5 sm:gap-1 mx-auto max-w-md" style="grid-template-columns: repeat(${size}, minmax(0, 1fr));">
                ${grid.map((row, r) => row.map((cell, c) => {
                  if (!cell) return `<div class="aspect-square rounded-lg bg-stone-200/45"></div>`;
                  const isSelected = activeCellKeys.has(`${r},${c}`);
                  const revealed = cell.lockedByGive || cell.lockedBySolve;
                  return `
                    <button
                      type="button"
                      data-cw-cell="${r},${c}"
                      data-across="${cell.acrossId || ""}"
                      data-down="${cell.downId || ""}"
                      class="aspect-square rounded-lg border relative flex items-center justify-center text-sm sm:text-base font-serif font-black cursor-pointer transition ${
                        cell.lockedBySolve
                          ? "bg-emerald-100 border-emerald-400 text-emerald-950"
                          : cell.lockedByGive
                            ? "bg-amber-50 border-amber-300 text-indigoInk"
                            : isSelected
                              ? "bg-indigo-100 border-indigoInk ring-2 ring-indigoInk/30 text-indigoInk"
                              : "bg-white border-[#CFD9E7] hover:bg-amber-50 text-indigoInk"
                      }"
                    >
                      ${cell.clueNum ? `<span class="absolute top-0.5 left-1 text-[9px] font-mono text-mutedText leading-none">${cell.clueNum}</span>` : ""}
                      <span>${revealed ? escapeHtml(cell.ch) : "？"}</span>
                    </button>
                  `;
                }).join("")).join("")}
              </div>

              ${activeClue && isPlaying ? `
                <div class="p-3.5 rounded-2xl bg-[#FAFBFD] border border-[#DCE5F0] space-y-2.5">
                  <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="font-black text-indigoInk">
                      第 ${activeClue.clueNum} 題（${activeClue.dir === "H" ? "橫向 →" : "直向 ↓"}）
                    </span>
                    <span class="text-[11px] font-bold text-mutedText">釋義提示：${escapeHtml(activeClue.hint || "請依交叉字提示填入四字成語")}</span>
                  </div>
                  ${solvedMap[`c_${activeClue.id}`] ? `
                    <div class="text-xs font-black text-jade">
                      ✅ 已由 ${escapeHtml(solvedMap[`c_${activeClue.id}`].name)} 完成「${escapeHtml(activeClue.idiom)}」！請選擇其他未完成題目。
                    </div>
                  ` : `
                    <div class="flex gap-2">
                      <input
                        id="ccw-answer-input"
                        type="text"
                        maxlength="8"
                        value="${escapeHtml(drafts[activeClue.id] || "")}"
                        placeholder="輸入四字成語（例：畫龍點睛）"
                        class="flex-1 px-3 py-2 rounded-xl border border-[#CFD9E7] bg-white text-sm font-black text-indigoInk focus:outline-none focus:border-indigoInk"
                      />
                      <button type="button" id="ccw-submit-btn" class="px-4 py-2 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white text-xs font-black btn-storybook cursor-pointer shrink-0">
                        送出搶答
                      </button>
                    </div>
                  `}
                </div>
              ` : ""}
            </div>

            <!-- 右側：提示清單 ＋ 搶答得分榜 -->
            <div class="sm:col-span-5 space-y-3 lg:space-y-4">
              <div class="academy-card p-3 lg:p-4 space-y-2.5">
                <h4 class="font-serif font-black text-sm text-indigoInk">📝 成語線索清單</h4>
                <div class="space-y-1.5 sm:max-h-[60dvh] lg:max-h-[380px] overflow-y-auto pr-1">
                  ${words.map((w) => {
                    const rec = solvedMap[`c_${w.id}`];
                    const isAct = w.id === selectedWordId;
                    return `
                      <button
                        type="button"
                        data-select-clue="${escapeHtml(w.id)}"
                        class="w-full text-left p-2.5 rounded-xl border text-xs transition cursor-pointer ${
                          rec
                            ? "bg-emerald-50/75 border-emerald-300"
                            : isAct
                              ? "bg-indigo-50 border-indigoInk"
                              : "bg-white border-[#E3EAF3] hover:bg-paperDark"
                        }"
                      >
                        <div class="flex items-center justify-between gap-2">
                          <span class="font-black text-indigoInk">#${w.clueNum} ${w.dir === "H" ? "橫向" : "直向"}</span>
                          ${rec ? `<span class="text-[11px] font-black text-jade">✅ ${escapeHtml(w.idiom)}（${escapeHtml(rec.name)}）</span>` : `<span class="text-[11px] font-bold text-amber-700">作答中</span>`}
                        </div>
                        <p class="text-[11px] text-mutedText mt-0.5 line-clamp-2">${escapeHtml(w.hint || "四字成語")}</p>
                      </button>
                    `;
                  }).join("")}
                </div>
              </div>

              <div class="academy-card p-4 space-y-2.5">
                <h4 class="font-serif font-black text-sm text-indigoInk">🏆 本局搶答得分榜</h4>
                ${rankList.length === 0 ? `
                  <p class="text-xs text-mutedText font-bold">尚無人破題，快來搶下第一條成語！</p>
                ` : `
                  <div class="space-y-1.5">
                    ${rankList.map((r, i) => `
                      <div class="flex items-center justify-between text-xs p-2 rounded-xl bg-[#FAFBFD] border border-[#E3EAF3]">
                        <div class="flex items-center gap-2 font-black text-indigoInk">
                          <span>${i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`}</span>
                          <span class="w-2.5 h-2.5 rounded-full inline-block" style="background-color:${escapeHtml(r.color)}"></span>
                          <span>${escapeHtml(r.name)}</span>
                        </div>
                        <span class="font-black text-cinnabar">${r.count} 條（+${r.count * COOP_PER_IDIOM_POINTS} 點）</span>
                      </div>
                    `).join("")}
                  </div>
                `}
              </div>
            </div>
          </div>
        `}
      </div>
    `;

    if (feedbackMsg) setFeedback(feedbackMsg, feedbackTone);

    container.querySelector("#ccw-preset-sel")?.addEventListener("change", (e) => {
      selectedPreset = e.target.value;
    });
    container.querySelector("#ccw-level-sel")?.addEventListener("change", (e) => {
      selectedLevel = e.target.value;
    });
    container.querySelector("#ccw-max-players-sel")?.addEventListener("change", (e) => {
      selectedMaxPlayers = Number(e.target.value || 0);
    });
    container.querySelector("#ccw-start-btn")?.addEventListener("click", () => confirmAndStartNewRound(false));
    container.querySelector("#ccw-new-room-btn")?.addEventListener("click", () => confirmAndStartNewRound(true));
    container.querySelector("#ccw-end-btn")?.addEventListener("click", () => endCoopCrosswordRoom(groupId, db, activeRoomKey));

    container.querySelectorAll("[data-ccw-switch-room]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.getAttribute("data-ccw-switch-room");
        if (key && key !== activeRoomKey) attachRoomSubscription(key);
      };
    });
    container.querySelectorAll("[data-ccw-del-room]").forEach((btn) => {
      btn.onclick = async (e) => {
        e.stopPropagation();
        const key = btn.getAttribute("data-ccw-del-room");
        if (!key) return;
        await deleteCoopRoom(groupId, key, db);
        if (key === activeRoomKey) {
          const fallback = roomList.find((x) => x.roomKey !== key)?.roomKey || "crosswordRoom";
          attachRoomSubscription(fallback);
        }
      };
    });

    container.querySelector("#ccw-claim-clear")?.addEventListener("click", async () => {
      const res = await claimCoopClearReward(groupId, activeRoomKey, rewardPts, db);
      if (res.ok) {
        window.SoundFX?.playVictory?.();
        window.showToast?.(`🎁 已領取縱橫填字通關獎勵 +${res.points} 點！`, "success");
      }
    });

    container.querySelectorAll("[data-select-clue]").forEach((btn) => {
      btn.onclick = () => {
        selectedWordId = btn.getAttribute("data-select-clue");
        render();
      };
    });

    container.querySelectorAll("[data-cw-cell]").forEach((btn) => {
      btn.onclick = () => {
        const across = btn.getAttribute("data-across");
        const down = btn.getAttribute("data-down");
        if (across && down) {
          selectedWordId = selectedWordId === across ? down : across;
        } else {
          selectedWordId = across || down || selectedWordId;
        }
        render();
      };
    });

    const inputEl = container.querySelector("#ccw-answer-input");
    if (inputEl && activeClue) {
      inputEl.addEventListener("input", () => {
        drafts[activeClue.id] = inputEl.value;
      });
      inputEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          handleSubmitClue(activeClue, inputEl.value);
        }
      });
    }
    container.querySelector("#ccw-submit-btn")?.addEventListener("click", () => {
      if (activeClue && inputEl) handleSubmitClue(activeClue, inputEl.value);
    });
  };

  const unsubList = subscribeCoopRoomList(
    groupId,
    "crosswordRooms",
    "crosswordRoom",
    (list) => {
      if (destroyed) return;
      const prevSig = roomList.map((e) => `${e.roomKey}:${e.room.status}:${getActiveOnlineList(e.room).length}`).join("|");
      roomList = list || [];
      const nextSig = roomList.map((e) => `${e.roomKey}:${e.room.status}:${getActiveOnlineList(e.room).length}`).join("|");
      if (prevSig !== nextSig) render();
    },
    db
  );

  attachRoomSubscription(activeRoomKey);

  return () => {
    destroyed = true;
    unsubList?.();
    if (unsubActiveRoom) try { unsubActiveRoom(); } catch {}
    if (leaveActivePresence) try { leaveActivePresence(); } catch {}
  };
}
