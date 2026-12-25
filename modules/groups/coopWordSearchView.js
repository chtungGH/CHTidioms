// modules/groups/coopWordSearchView.js
// 成語文豪學院 — 共學小組「合作情境字海克漏字」多人即時搶答舞台
// 玩法：
// 1. 題目為「情境例句克漏字」（將成語挖空），全組共同在漢字字海盤面中尋找正確成語
// 2. 支援 8 方向磁吸拖曳與兩點點擊連線；先完成且正確的人透過 Transaction 原子鎖定該題並得分（+3 點）
// 3. 全組盤面同步彩色半透明螢光筆標記「〇〇找到」，個人可獨立切換首字提示不影響隊友

import { escapeHtml, IDIOM_LEVELS, SENTENCE_TIERS } from "../../assets/js/firebaseConfig.js";
import { fetchIdiomDetailsOnDemand } from "../../assets/js/idiomMastery.js";
import {
  IDIOM_WS_PRESETS,
  generateIdiomWordSearchPuzzle,
  snapLineBetween
} from "../../assets/js/idiomWordSearchEngine.js";
import {
  COOP_WS_REWARDS,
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
  startNewCoopWordSearchRoom,
  claimCoopWordSearchWord,
  endCoopWordSearchRoom,
  deleteCoopRoom,
  claimCoopClearReward,
  buildCoopContributorRank
} from "../../assets/js/groupCoopGamesStore.js";

function reconstructGrid(gridFlat, size) {
  const s = Number(size || 10);
  const chars = [...String(gridFlat || "")];
  const grid = [];
  for (let r = 0; r < s; r++) {
    const row = [];
    for (let c = 0; c < s; c++) {
      row.push(chars[r * s + c] || "心");
    }
    grid.push(row);
  }
  return grid;
}

function getWordCells(w) {
  const dr = Math.sign((w.er ?? w.sr) - w.sr);
  const dc = Math.sign((w.ec ?? w.sc) - w.sc);
  const steps = Math.max(Math.abs((w.er ?? w.sr) - w.sr), Math.abs((w.ec ?? w.sc) - w.sc));
  const cells = [];
  for (let i = 0; i <= steps; i++) {
    cells.push({ r: w.sr + dr * i, c: w.sc + dc * i });
  }
  return cells;
}

function sameEndpointLine(cells, w) {
  if (!cells || cells.length !== 4) return false;
  const a = cells[0];
  const b = cells[cells.length - 1];
  const fwd = a.r === w.sr && a.c === w.sc && b.r === w.er && b.c === w.ec;
  const rev = a.r === w.er && a.c === w.ec && b.r === w.sr && b.c === w.sc;
  return fwd || rev;
}

export function mountCoopWordSearchView(container, {
  groupId,
  canManage = false,
  uid = "50TEST",
  idiomBank = [],
  db = null
} = {}) {
  if (!container || !groupId) return () => {};

  const defaultPrefs = loadCoopGamePrefs("wordsearch", {
    presetKey: "medium",
    levelFilter: "ALL",
    sentenceTier: window.UserStore?.getDefaultSentenceTier?.() || "low",
    clueMode: "cloze",
    maxPlayers: 0
  });

  let destroyed = false;
  let activeRoomKey = "wordSearchRoom";
  let roomList = [];
  let room = null;
  let unsubActiveRoom = null;
  let leaveActivePresence = null;
  let lastRoomSig = "";
  let connState = "online";
  let selectedPreset = defaultPrefs.presetKey || "medium";
  let selectedLevel = defaultPrefs.levelFilter || "ALL";
  let selectedSentenceTier = defaultPrefs.sentenceTier || "low";
  let selectedClueMode = defaultPrefs.clueMode || "cloze";
  let selectedMaxPlayers = Number(defaultPrefs.maxPlayers || 0);
  let showFirstCharHint = false;
  let dragStart = null;
  let dragCells = [];
  let isDragging = false;
  let feedbackMsg = "";
  let feedbackTone = "info";
  let lastNotifiedEventAt = 0;
  let isStarting = false;

  const buildRoomSig = (r) => {
    if (!r) return "null";
    return JSON.stringify({
      id: r.id || "",
      status: r.status || "",
      found: r.found || null,
      rewardClaimed: r.rewardClaimed || null,
      lastEvent: r.lastEvent || null
    });
  };

  const syncOnlineAndConnUI = () => {
    const badge = container.querySelector("#cws-conn-badge");
    if (badge) {
      badge.className = `px-2.5 py-0.5 rounded-full text-[11px] font-black border ${
        connState === "online"
          ? "bg-emerald-50 text-jade border-emerald-300"
          : "bg-rose-50 text-cinnabar border-rose-300"
      }`;
      badge.textContent = connState === "online" ? "🟢 即時連線中" : "🔴 連線中斷";
    }
    const onlineEl = container.querySelector("#cws-online-text");
    if (onlineEl) {
      const onlineList = Object.values(room?.online || {}).filter((u) => u && Date.now() - Number(u.lastSeen || 0) < 90000);
      onlineEl.textContent = `在線戰友：${onlineList.length > 0 ? onlineList.map((u) => u.name || u.uid).join("、") : "目前僅你一人"}`;
    }
  };

  const setFeedback = (msg, tone = "info") => {
    feedbackMsg = msg;
    feedbackTone = tone;
    const el = container.querySelector("#cws-feedback");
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

  const paintDragPreview = () => {
    const keySet = new Set(dragCells.map((p) => `${p.r},${p.c}`));
    container.querySelectorAll("[data-ws-cell]").forEach((btn) => {
      const k = btn.getAttribute("data-ws-cell");
      const active = keySet.has(k);
      btn.classList.toggle("ring-2", active);
      btn.classList.toggle("ring-cinnabar", active);
      btn.classList.toggle("bg-amber-200", active);
      btn.classList.toggle("scale-105", active);
    });
  };

  const trySubmitCells = async (cells) => {
    if (!room || room.status !== "playing" || !cells || cells.length !== 4) {
      if (cells && cells.length > 1) {
        setFeedback("請連成 4 個字的成語喔！", "warn");
      }
      return;
    }
    const words = Array.isArray(room.words) ? room.words : Object.values(room.words || {});
    const foundMap = room.found || {};
    const grid = reconstructGrid(room.gridFlat, room.size);
    const formed = cells.map((p) => grid[p.r]?.[p.c] || "").join("");

    // 先比對座標，也比對四字字串（支援盤面剛好重複出現同一字組）
    const matched = words.find((w) => sameEndpointLine(cells, w) || w.idiom === formed);
    if (!matched) {
      window.SoundFX?.playWrong?.();
      setFeedback(`「${formed}」不是本局情境題的正確成語，再看看例句提示！`, "warn");
      return;
    }
    if (foundMap[matched.id]) {
      setFeedback(`「${matched.idiom}」已被 ${foundMap[matched.id].name} 搶先找到了！`, "info");
      return;
    }

    const res = await claimCoopWordSearchWord(groupId, matched, db, activeRoomKey);
    if (res.claimed) {
      window.SoundFX?.playCorrect?.();
      const store = window.UserStore;
      if (store?.updateProfile) {
        await store.updateProfile((p) => {
          p.points = Math.floor(Number(p.points || 0)) + COOP_PER_IDIOM_POINTS;
        }, "coop:word_score").catch(() => {});
        window.forceSyncHeaderFromStore?.();
      }
      setFeedback(`⚡ 搶答成功！你率先完成「${matched.idiom}」，獲得 +${COOP_PER_IDIOM_POINTS} 點！`, "success");
    } else if (res.reason === "full") {
      setFeedback("此局人數已達上限，請切換其他桌或等待老師加開新局！", "warn");
    } else if (res.reason === "already_found") {
      setFeedback(`手慢一步！「${matched.idiom}」剛被 ${res.winnerName || "隊友"} 搶先一步找到囉！`, "info");
    }
  };

  const attachRoomSubscription = (nextRoomKey) => {
    if (unsubActiveRoom) { try { unsubActiveRoom(); } catch {} unsubActiveRoom = null; }
    if (leaveActivePresence) { try { leaveActivePresence(); } catch {} leaveActivePresence = null; }
    activeRoomKey = nextRoomKey || "wordSearchRoom";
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
    const btn = container.querySelector(asNewRoom ? "#cws-new-room-btn" : "#cws-start-btn");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "準備情境例句與字海中...";
    }
    try {
      let pool = (idiomBank || []).filter((i) => [...String(i?.Cidioms || "").trim()].length === 4);
      if (selectedLevel !== "ALL") {
        const filtered = pool.filter((i) => i.Level === selectedLevel);
        if (filtered.length >= 8) pool = filtered;
      }
      const sample = [...pool].sort(() => Math.random() - 0.5).slice(0, 45);
      const detailed = db ? await fetchIdiomDetailsOnDemand(db, sample) : sample;
      const puzzle = generateIdiomWordSearchPuzzle(detailed, selectedPreset, selectedSentenceTier);
      if (!puzzle.words || puzzle.words.length < 3) {
        window.showToast?.("可用成語不足，請換個分級或稍後再試！", "warn");
        return;
      }
      const nextTableNum = roomList.length + 1;
      const created = await startNewCoopWordSearchRoom(groupId, puzzle, {
        presetKey: selectedPreset,
        levelFilter: selectedLevel,
        clueMode: selectedClueMode,
        maxPlayers: selectedMaxPlayers,
        roomTitle: asNewRoom ? `第 ${nextTableNum} 桌` : (room?.roomTitle || "第 1 桌"),
        roomKey: asNewRoom ? "NEW" : activeRoomKey
      }, db);
      if (asNewRoom && created?.roomKey) {
        attachRoomSubscription(created.roomKey);
      }
      window.SoundFX?.playTap?.();
      setFeedback("🎯 新一局情境字海克漏字已開局！先在字海畫出正確成語者得分！", "success");
    } catch (err) {
      window.showToast?.(err?.message || "開局失敗", "error");
    } finally {
      isStarting = false;
    }
  };

  const confirmAndStartNewRound = (asNewRoom = false) => {
    if (!canManage || isStarting) return;
    const presetMeta = IDIOM_WS_PRESETS[selectedPreset]?.label || selectedPreset;
    const lvLabel = selectedLevel === "ALL" ? "全部等級成語" : (IDIOM_LEVELS.find((l) => l.key === selectedLevel)?.label || selectedLevel);
    const tierLabel = selectedSentenceTier === "all" ? "全部混合" : (SENTENCE_TIERS.find((t) => t.key === selectedSentenceTier)?.shortLabel || selectedSentenceTier);
    const modeLabel = selectedClueMode === "idiom" ? "👀 看成語找字" : selectedClueMode === "meaning" ? "🧠 用解釋找成語" : "📖 情境例句克漏字";
    const capLabel = selectedMaxPlayers > 0 ? `上限 ${selectedMaxPlayers} 人（每人專屬顏色）` : "不限人數";
    openCoopStartConfirmModal({
      gameTitle: asNewRoom ? "加開新一桌・情境字海" : "情境字海克漏字",
      summaryItems: [
        { label: "開局方式", value: asNewRoom ? "加開新桌（保留現有對戰）" : "於目前房間重開新局" },
        { label: "盤面大小", value: presetMeta },
        { label: "成語等級", value: lvLabel },
        { label: "例句版本", value: tierLabel },
        { label: "題型模式", value: modeLabel },
        { label: "玩家人數", value: capLabel }
      ],
      onConfirm: () => {
        saveCoopGamePrefs("wordsearch", {
          presetKey: selectedPreset,
          levelFilter: selectedLevel,
          sentenceTier: selectedSentenceTier,
          clueMode: selectedClueMode,
          maxPlayers: selectedMaxPlayers
        });
        executeStartNewRound(asNewRoom);
      }
    });
  };

  const render = () => {
    if (destroyed) return;
    // 保存捲動位置，避免即時同步重繪時右側題目區與得分榜自動跳動
    const prevClueScroll = container.querySelector("#cws-clue-scroll")?.scrollTop || 0;
    const prevRankScroll = container.querySelector("#cws-rank-scroll")?.scrollTop || 0;

    const hasRoom = Boolean(room && room.id && room.status && room.gridFlat);
    const words = hasRoom ? (Array.isArray(room.words) ? room.words : Object.values(room.words || {})) : [];
    const foundMap = hasRoom ? (room.found || {}) : {};
    const foundCount = Object.keys(foundMap).length;
    const totalWords = words.length;
    const isPlaying = hasRoom && room.status === "playing";
    const isFinished = hasRoom && room.status === "finished";
    const onlineList = getActiveOnlineList(room);
    const capInfo = checkRoomCapacity(room, uid);
    const rankList = buildCoopContributorRank(foundMap);
    const rewardPts = COOP_WS_REWARDS[room?.presetKey || "medium"] || 30;
    const hasClaimedClear = Boolean(room?.rewardClaimed?.[uid]);

    // 建立已找到格子的螢光筆色表
    const cellHighlightMap = new Map();
    if (hasRoom) {
      words.forEach((w) => {
        const rec = foundMap[w.id];
        if (!rec) return;
        getWordCells(w).forEach(({ r, c }) => {
          const k = `${r},${c}`;
          if (!cellHighlightMap.has(k)) cellHighlightMap.set(k, rec.color || "#10b981");
        });
      });
    }

    const grid = hasRoom ? reconstructGrid(room.gridFlat, room.size) : [];
    const gridSize = Number(room?.size || 10);
    const activeClueMode = hasRoom ? (room.clueMode || "cloze") : selectedClueMode;
    const clueModeLabel = activeClueMode === "idiom" ? "👀 看成語找字" : activeClueMode === "meaning" ? "🧠 用解釋找成語" : "📖 情境例句克漏字";

    container.innerHTML = `
      <div class="space-y-4">
        <!-- 頂部控制列 -->
        <div class="academy-card p-4 sm:p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <span id="cws-conn-badge" class="px-2.5 py-0.5 rounded-full text-[11px] font-black border ${
                connState === "online"
                  ? "bg-emerald-50 text-jade border-emerald-300"
                  : "bg-rose-50 text-cinnabar border-rose-300"
              }">${connState === "online" ? "🟢 即時連線中" : "🔴 連線中斷"}</span>
              <span id="cws-online-text" class="text-xs font-black text-indigoInk">
                在線戰友：${onlineList.length > 0 ? onlineList.map((u) => escapeHtml(u.name || u.uid)).join("、") : "目前僅你一人"}
              </span>
              ${hasRoom && capInfo.maxPlayers > 0 ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-black border ${capInfo.full ? "bg-rose-50 text-cinnabar border-rose-300" : "bg-sky-50 text-sky-900 border-sky-200"}">席位 ${capInfo.currentCount}/${capInfo.maxPlayers}</span>` : ""}
            </div>
            <div class="flex flex-wrap items-center gap-2">
              ${hasRoom ? `<span class="px-2.5 py-1 rounded-xl bg-indigo-50 border border-indigo-200 text-indigoInk text-[11px] font-black">本局題型：${clueModeLabel}</span>` : ""}
              ${activeClueMode !== "idiom" ? `
                <button type="button" id="cws-toggle-hint" class="px-3 py-1.5 rounded-xl border text-xs font-black cursor-pointer ${
                  showFirstCharHint ? "bg-amber-100 border-amber-400 text-amber-950" : "bg-white border-stone-300 text-indigoInk hover:bg-paperDark"
                }">
                  💡 ${showFirstCharHint ? "隱藏首字" : "首字提示"}
                </button>
              ` : ""}
              ${canManage && isPlaying ? `
                <button type="button" id="cws-end-btn" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-cinnabar text-xs font-black cursor-pointer">
                  ⏹ 提前結算
                </button>
              ` : ""}
            </div>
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
                    <button type="button" data-cws-switch-room="${escapeHtml(entry.roomKey)}" class="px-2.5 py-1 cursor-pointer hover:opacity-90 flex items-center gap-1">
                      <span>${done ? "🏁" : "🟢"} ${escapeHtml(label)}</span>
                      <span class="opacity-80">(${maxP > 0 ? `${cnt}/${maxP}` : `${cnt}人`})</span>
                    </button>
                    ${canManage && roomList.length > 1 ? `<button type="button" data-cws-del-room="${escapeHtml(entry.roomKey)}" title="關閉並移除此桌" class="px-1.5 py-1 border-l ${isAct ? "border-white/25 hover:bg-white/15" : "border-stone-200 hover:bg-rose-50 hover:text-cinnabar"} cursor-pointer">×</button>` : ""}
                  </div>
                `;
              }).join("")}
            </div>
          ` : ""}

          ${canManage ? `
            <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-200/80">
              <select id="cws-preset-sel" class="px-3 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk">
                ${Object.values(IDIOM_WS_PRESETS).map((p) => `
                  <option value="${p.key}" ${selectedPreset === p.key ? "selected" : ""}>${escapeHtml(p.label)}・${escapeHtml(p.desc)}</option>
                `).join("")}
              </select>
              <select id="cws-level-sel" class="px-3 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk">
                <option value="ALL" ${selectedLevel === "ALL" ? "selected" : ""}>全部等級成語</option>
                ${IDIOM_LEVELS.map((lv) => `
                  <option value="${lv.key}" ${selectedLevel === lv.key ? "selected" : ""}>${escapeHtml(lv.label)}成語</option>
                `).join("")}
              </select>
              <select id="cws-sentence-tier-sel" class="px-3 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk">
                ${SENTENCE_TIERS.map((t) => `
                  <option value="${t.key}" ${selectedSentenceTier === t.key ? "selected" : ""}>例句：${escapeHtml(t.shortLabel)}</option>
                `).join("")}
                <option value="all" ${selectedSentenceTier === "all" ? "selected" : ""}>例句：全部混合</option>
              </select>
              <select id="cws-clue-mode-sel" class="px-3 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk">
                <option value="cloze" ${selectedClueMode === "cloze" ? "selected" : ""}>題型：📖 情境例句克漏字</option>
                <option value="meaning" ${selectedClueMode === "meaning" ? "selected" : ""}>題型：🧠 用解釋找成語</option>
                <option value="idiom" ${selectedClueMode === "idiom" ? "selected" : ""}>題型：👀 看成語找字</option>
              </select>
              <select id="cws-max-players-sel" class="px-3 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk" title="設定此局玩家人數上限（每人專屬不同顏色）">
                ${COOP_MAX_PLAYER_OPTIONS.map((n) => `
                  <option value="${n}" ${selectedMaxPlayers === n ? "selected" : ""}>${n === 0 ? "人數：不限" : `上限：${n} 人`}</option>
                `).join("")}
              </select>
              <button type="button" id="cws-start-btn" class="px-4 py-1.5 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white text-xs font-black btn-storybook cursor-pointer">
                🎮 ${hasRoom ? "重開目前這桌" : "開啟情境字海對戰"}
              </button>
              ${hasRoom ? `
                <button type="button" id="cws-new-room-btn" class="px-3.5 py-1.5 rounded-xl bg-indigoInk hover:bg-indigoLight text-white text-xs font-black cursor-pointer">
                  ＋ 加開新一桌
                </button>
              ` : ""}
            </div>
          ` : ""}

          ${renderPortraitHintBannerHtml("目前為直式畫面，建議將裝置轉為橫式，字海尋寶與題目並排會更清楚好點！")}
          ${capInfo.full ? `<div class="px-3.5 py-2 rounded-xl border bg-rose-50 border-rose-300 text-cinnabar text-xs font-black text-center">⚠️ 此桌玩家已滿（${capInfo.currentCount}/${capInfo.maxPlayers} 人），你可以切換上方其他桌次遊玩！</div>` : ""}

          <div id="cws-feedback" class="${feedbackMsg ? "" : "hidden"} px-3.5 py-2 rounded-xl border text-xs font-black text-center"></div>
        </div>

        ${!hasRoom ? `
          <div class="academy-card p-10 text-center space-y-2">
            <div class="text-4xl">🔍</div>
            <h3 class="font-serif font-black text-lg text-indigoInk">尚未開啟「情境字海克漏字」對戰</h3>
            <p class="text-xs text-mutedText font-bold">
              ${canManage ? "請點擊上方「開啟情境字海對戰」產生題盤，全組就能同步搶答！" : "請等待小組老師或管理人開啟新局，即可一起在字海裡搶答得分！"}
            </p>
          </div>
        ` : `
          ${isFinished ? `
            <div class="academy-card p-5 bg-gradient-to-r from-amber-50 via-yellow-50/70 to-emerald-50 border-2 border-amber-300 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 class="font-serif font-black text-base sm:text-lg text-amber-950">🎉 本局字海尋寶完成！（${foundCount}/${totalWords} 題）</h3>
                <p class="text-xs text-amber-900 font-bold mt-0.5">
                  每搶先找到 1 則成語已即時獲得 +${COOP_PER_IDIOM_POINTS} 點；通關還可再領 +${rewardPts} 點獎勵！
                </p>
              </div>
              <button type="button" id="cws-claim-clear" ${hasClaimedClear ? "disabled" : ""} class="px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${
                hasClaimedClear
                  ? "bg-stone-200 text-stone-500 cursor-not-allowed"
                  : "bg-emerald-600 hover:bg-emerald-700 text-white btn-storybook shadow"
              }">
                ${hasClaimedClear ? "✅ 已領取通關獎勵" : `🎁 領取通關獎勵 +${rewardPts} 點`}
              </button>
            </div>

            <!-- 結束後：本局成語解答與解釋總覽（不含注音） -->
            <div class="academy-card p-5 space-y-3 border border-emerald-200">
              <div class="flex items-center justify-between gap-2 pb-2 border-b border-[#E9EFF6]">
                <h4 class="font-serif font-black text-base text-indigoInk">📖 本局成語解答與解釋</h4>
                <span class="text-xs font-bold text-jade">共 ${totalWords} 則</span>
              </div>
              <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                ${words.map((w, idx) => {
                  const rec = foundMap[w.id];
                  return `
                    <div class="p-3.5 rounded-2xl bg-[#FAFBFD] border ${rec ? "border-emerald-200" : "border-stone-200"} text-xs space-y-1.5">
                      <div class="flex items-center justify-between gap-2">
                        <div class="font-serif font-black text-base text-indigoInk">${idx + 1}. ${escapeHtml(w.idiom)}</div>
                        <span class="text-[11px] font-black px-2 py-0.5 rounded-full shrink-0 ${rec ? "bg-emerald-100 text-emerald-900" : "bg-stone-100 text-stone-500"}">
                          ${rec ? `✅ ${escapeHtml(rec.name)} 找到` : "未找到"}
                        </span>
                      </div>
                      ${w.meaningHint ? `<p class="text-xs text-slate-700 leading-relaxed"><strong>釋義：</strong>${escapeHtml(w.meaningHint)}</p>` : ""}
                    </div>
                  `;
                }).join("")}
              </div>
            </div>
          ` : ""}

          <div class="grid grid-cols-1 sm:grid-cols-[minmax(0,1.08fr)_minmax(260px,1fr)] lg:grid-cols-[minmax(0,500px)_minmax(0,1fr)] gap-3 lg:gap-4 items-start">
            <!-- 左側：漢字字海盤面（貼齊左欄、不浪費留白，將空間留給右側題目） -->
            <div class="academy-card p-2 md:p-3 lg:p-3.5 space-y-2 sm:sticky sm:top-20">
              <div class="flex flex-wrap items-center justify-between gap-1.5 text-xs font-black text-indigoInk">
                <span>漢字字海（拖曳或點擊頭尾 4 字連線）</span>
                <span class="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigoInk border border-indigo-200">進度 ${foundCount} / ${totalWords}</span>
              </div>
              ${gridSize >= 10 ? `<div class="sm:hidden text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5 text-center"><i class="fa-solid fa-tablet-screen-button mr-1"></i>${gridSize}×${gridSize} 建議橫放手機或使用平板／電腦遊玩，拖曳連線更順手！</div>` : ""}

              <div id="cws-grid" class="grid gap-[2px] md:gap-[3px] lg:gap-1 select-none touch-none w-full" style="grid-template-columns: repeat(${gridSize}, minmax(0, 1fr));">
                ${grid.map((row, r) => row.map((ch, c) => {
                  const key = `${r},${c}`;
                  const hlColor = cellHighlightMap.get(key);
                  const wsTextCls = gridSize >= 12 ? "text-xs sm:text-sm md:text-lg lg:text-xl" : gridSize >= 10 ? "text-sm sm:text-base md:text-xl lg:text-2xl" : "text-base sm:text-lg md:text-2xl";
                  return `
                    <button
                      type="button"
                      data-ws-cell="${key}"
                      data-r="${r}"
                      data-c="${c}"
                      class="aspect-square rounded md:rounded-lg border ${wsTextCls} leading-none font-serif font-black flex items-center justify-center transition cursor-pointer ${
                        hlColor ? "text-slate-950 border-amber-400 shadow-sm" : "bg-white hover:bg-amber-50 border-[#DCE5F0] text-indigoInk"
                      }"
                      style="${hlColor ? `background-color: ${hlColor}40;` : ""}"
                    >${escapeHtml(ch)}</button>
                  `;
                }).join("")).join("")}
              </div>
            </div>

            <!-- 右側：情境例句克漏字清單（主角）＋ 精簡橫向得分榜 -->
            <div class="min-w-0 space-y-2.5 lg:space-y-3">
              <div class="academy-card p-3 lg:p-4 space-y-2.5">
                <h4 class="font-serif font-black text-sm text-indigoInk flex items-center justify-between gap-2">
                  <span>${activeClueMode === "meaning" ? "🧠 解釋找成語清單" : activeClueMode === "idiom" ? "👀 成語尋寶清單" : "📖 情境例句克漏字清單"}</span>
                  <span class="text-[11px] text-cinnabar font-black shrink-0">先完成正確者 +${COOP_PER_IDIOM_POINTS} 點</span>
                </h4>
                <div id="cws-clue-scroll" class="space-y-2 sm:max-h-[65dvh] lg:max-h-[540px] overflow-y-auto pr-1">
                  ${words.map((w, idx) => {
                    const rec = foundMap[w.id];
                    const isFound = Boolean(rec);
                    const promptHtml = activeClueMode === "idiom"
                      ? `<div class="font-serif font-black text-sm text-indigoInk">${escapeHtml(w.idiom)}</div>`
                      : activeClueMode === "meaning"
                        ? `<p class="text-slate-700 leading-relaxed font-medium">${escapeHtml(w.meaningHint || w.clozeText)}</p>`
                        : `<p class="text-slate-700 leading-relaxed font-medium">${escapeHtml(w.clozeText)}</p>`;
                    return `
                      <div class="p-3 rounded-2xl border text-xs space-y-1.5 ${
                        isFound ? "bg-emerald-50/75 border-emerald-300" : "bg-[#FAFBFD] border-[#DCE5F0]"
                      }">
                        <div class="flex items-center justify-between gap-2">
                          <span class="font-black text-indigoInk">第 ${idx + 1} 題</span>
                          ${isFound ? `
                            <span class="px-2 py-0.5 rounded-full text-[11px] font-black text-white shadow-sm" style="background-color:${escapeHtml(rec.color || "#10b981")}">
                              ✅ ${escapeHtml(w.idiom)}（${escapeHtml(rec.name)} 找到）
                            </span>
                          ` : `
                            <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-black">
                              ${showFirstCharHint && activeClueMode !== "idiom" ? `首字提示：${escapeHtml(w.firstChar)}＿＿＿` : "🔍 搶答中"}
                            </span>
                          `}
                        </div>
                        ${promptHtml}
                      </div>
                    `;
                  }).join("")}
                </div>
              </div>

              <div class="academy-card p-3 space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <h4 class="font-serif font-black text-xs sm:text-sm text-indigoInk">🏆 本局搶答得分榜</h4>
                  ${rankList.length > 0 ? `<span class="text-[11px] font-bold text-mutedText">共 ${rankList.length} 人</span>` : ""}
                </div>
                ${rankList.length === 0 ? `
                  <p class="text-xs text-mutedText font-bold">尚無人破題，快去字海搶下第一分！</p>
                ` : `
                  <div id="cws-rank-scroll" class="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1">
                    ${rankList.map((r, i) => `
                      <div class="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full bg-[#FAFBFD] border border-[#E3EAF3]">
                        <span>${i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`}</span>
                        <span class="w-2 h-2 rounded-full inline-block shrink-0" style="background-color:${escapeHtml(r.color)}"></span>
                        <span class="font-black text-indigoInk max-w-[76px] truncate">${escapeHtml(r.name)}</span>
                        <span class="font-black text-cinnabar">${r.count}題</span>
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

    // 還原捲動位置
    const nextClueScroll = container.querySelector("#cws-clue-scroll");
    if (nextClueScroll && prevClueScroll > 0) nextClueScroll.scrollTop = prevClueScroll;
    const nextRankScroll = container.querySelector("#cws-rank-scroll");
    if (nextRankScroll && prevRankScroll > 0) nextRankScroll.scrollTop = prevRankScroll;

    container.querySelector("#cws-clue-mode-sel")?.addEventListener("change", (e) => {
      selectedClueMode = e.target.value;
    });

    container.querySelector("#cws-toggle-hint")?.addEventListener("click", () => {
      showFirstCharHint = !showFirstCharHint;
      render();
    });

    container.querySelector("#cws-preset-sel")?.addEventListener("change", (e) => {
      selectedPreset = e.target.value;
    });
    container.querySelector("#cws-level-sel")?.addEventListener("change", (e) => {
      selectedLevel = e.target.value;
    });
    container.querySelector("#cws-sentence-tier-sel")?.addEventListener("change", (e) => {
      selectedSentenceTier = e.target.value;
    });
    container.querySelector("#cws-max-players-sel")?.addEventListener("change", (e) => {
      selectedMaxPlayers = Number(e.target.value || 0);
    });
    container.querySelector("#cws-start-btn")?.addEventListener("click", () => confirmAndStartNewRound(false));
    container.querySelector("#cws-new-room-btn")?.addEventListener("click", () => confirmAndStartNewRound(true));
    container.querySelector("#cws-end-btn")?.addEventListener("click", () => endCoopWordSearchRoom(groupId, db, activeRoomKey));

    container.querySelectorAll("[data-cws-switch-room]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.getAttribute("data-cws-switch-room");
        if (key && key !== activeRoomKey) attachRoomSubscription(key);
      };
    });
    container.querySelectorAll("[data-cws-del-room]").forEach((btn) => {
      btn.onclick = async (e) => {
        e.stopPropagation();
        const key = btn.getAttribute("data-cws-del-room");
        if (!key) return;
        await deleteCoopRoom(groupId, key, db);
        if (key === activeRoomKey) {
          const fallback = roomList.find((x) => x.roomKey !== key)?.roomKey || "wordSearchRoom";
          attachRoomSubscription(fallback);
        }
      };
    });

    container.querySelector("#cws-claim-clear")?.addEventListener("click", async () => {
      const res = await claimCoopClearReward(groupId, activeRoomKey, rewardPts, db);
      if (res.ok) {
        window.SoundFX?.playVictory?.();
        window.showToast?.(`🎁 已領取字海通關獎勵 +${res.points} 點！`, "success");
      }
    });

    const gridEl = container.querySelector("#cws-grid");
    if (gridEl && isPlaying && !capInfo.full) {
      const getCellFromPoint = (clientX, clientY) => {
        const el = document.elementFromPoint(clientX, clientY);
        const cellBtn = el?.closest?.("[data-ws-cell]");
        if (!cellBtn) return null;
        return {
          r: Number(cellBtn.getAttribute("data-r")),
          c: Number(cellBtn.getAttribute("data-c"))
        };
      };

      gridEl.addEventListener("pointerdown", (e) => {
        const cell = getCellFromPoint(e.clientX, e.clientY);
        if (!cell) return;
        isDragging = true;
        if (!dragStart) {
          dragStart = cell;
          dragCells = [cell];
        } else {
          dragCells = snapLineBetween(dragStart.r, dragStart.c, cell.r, cell.c);
        }
        paintDragPreview();
      });

      gridEl.addEventListener("pointermove", (e) => {
        if (!isDragging || !dragStart) return;
        const cell = getCellFromPoint(e.clientX, e.clientY);
        if (!cell) return;
        dragCells = snapLineBetween(dragStart.r, dragStart.c, cell.r, cell.c);
        paintDragPreview();
      });

      const finishPointer = async (e) => {
        if (!isDragging || !dragStart) return;
        isDragging = false;
        const endCell = getCellFromPoint(e.clientX, e.clientY);
        if (endCell && (endCell.r !== dragStart.r || endCell.c !== dragStart.c)) {
          const line = snapLineBetween(dragStart.r, dragStart.c, endCell.r, endCell.c);
          dragStart = null;
          dragCells = [];
          paintDragPreview();
          await trySubmitCells(line);
        } else if (dragCells.length >= 2) {
          const line = [...dragCells];
          dragStart = null;
          dragCells = [];
          paintDragPreview();
          await trySubmitCells(line);
        }
      };

      gridEl.addEventListener("pointerup", finishPointer);
      gridEl.addEventListener("pointercancel", () => {
        isDragging = false;
        dragStart = null;
        dragCells = [];
        paintDragPreview();
      });
    }
  };

  const unsubList = subscribeCoopRoomList(
    groupId,
    "wordSearchRooms",
    "wordSearchRoom",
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
