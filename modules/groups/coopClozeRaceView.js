// modules/groups/coopClozeRaceView.js
// 成語文豪學院 — 共學小組「情境克漏字搶答」（全組同題競爭搶答）
// 特色：
// 1. 支援從「共同題庫（小組共享題庫）」或「系統分級成語庫」出題；題數可選 10/20/30/40/50；字塊可選 12/16/20/24/28
// 2. 題目句中直接以 4 個框框挖空；超過自訂秒數（預設 20 秒）無人答對，直接將其中 1 個提示字顯示在句中框框內
// 3. 任一人答對立即搶下該題得分並自動跳下一題；右側即時記錄「〇〇答對第 X 題...」戰報與得分排行榜

import { escapeHtml, IDIOM_LEVELS, SENTENCE_TIERS, speakZhTW } from "../../assets/js/firebaseConfig.js";
import { fetchIdiomDetailsOnDemand } from "../../assets/js/idiomMastery.js";
import { buildIdiomClozePrompt } from "../../assets/js/idiomWordSearchEngine.js";
import {
  COOP_RACE_REWARDS,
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
  startNewCoopClozeRaceRoom,
  claimCoopClozeRaceQuestion,
  autoResolveCoopClozeRaceTimeout,
  endCoopClozeRaceRoom,
  deleteCoopRoom,
  claimCoopClearReward,
  buildCoopContributorRank
} from "../../assets/js/groupCoopGamesStore.js";

const COMMON_DECOY_CHARS = [
  "一", "二", "三", "四", "五", "百", "千", "萬", "心", "意",
  "天", "地", "山", "水", "風", "雲", "手", "足", "口", "目",
  "明", "白", "大", "小", "高", "遠", "長", "短", "無", "有",
  "不", "自", "如", "生", "人", "事", "正", "直", "清", "和",
  "道", "德", "仁", "義", "文", "武", "龍", "虎", "金", "玉"
];

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function buildQuestionTiles(idiomChars, decoyPool, tileCount) {
  const needTotal = Math.max(4, Math.min(28, Number(tileCount || 12)));
  const out = [...idiomChars];
  const used = new Set(idiomChars);
  for (const ch of shuffle([...decoyPool, ...COMMON_DECOY_CHARS])) {
    if (out.length >= needTotal) break;
    if (!used.has(ch)) {
      used.add(ch);
      out.push(ch);
    }
  }
  while (out.length < needTotal) {
    out.push(COMMON_DECOY_CHARS[Math.floor(Math.random() * COMMON_DECOY_CHARS.length)]);
  }
  return shuffle(out);
}

export function mountCoopClozeRaceView(container, {
  groupId,
  canManage = false,
  uid = "50TEST",
  idiomBank = [],
  sharedPacks = {},
  db = null
} = {}) {
  if (!container || !groupId) return () => {};

  const defaultPrefs = loadCoopGamePrefs("clozerace", {
    source: "ALL",
    sentenceTier: window.UserStore?.getDefaultSentenceTier?.() || "low",
    count: 20,
    tileCount: 12,
    hintSeconds: 20,
    timeoutSeconds: 60,
    teacherDelaySeconds: 5,
    maxPlayers: 0
  });

  let destroyed = false;
  let activeRoomKey = "clozeRaceRoom";
  let roomList = [];
  let room = null;
  let unsubActiveRoom = null;
  let leaveActivePresence = null;
  let lastRoomSig = "";
  let connState = "online";
  let selectedSource = defaultPrefs.source || "ALL";
  let selectedSentenceTier = defaultPrefs.sentenceTier || "low";
  let selectedCount = Number(defaultPrefs.count || 20);
  let selectedTileCount = Number(defaultPrefs.tileCount || 12);
  let selectedHintSeconds = Number(defaultPrefs.hintSeconds ?? 20);
  let selectedTimeoutSeconds = Number(defaultPrefs.timeoutSeconds ?? 60);
  let selectedTeacherDelaySeconds = Number(defaultPrefs.teacherDelaySeconds ?? 5);
  let selectedMaxPlayers = Number(defaultPrefs.maxPlayers || 0);
  let slotPicks = [null, null, null, null]; // 每格存 { tileIdx, ch } 或 null
  let lastQuestionIdx = -1;
  let hintRevealedForIdx = -1;
  let timeoutTriggeredForIdx = -1;
  let teacherUnlockedForIdx = -1;
  let feedbackMsg = "";
  let feedbackTone = "info";
  let isStarting = false;
  let isSubmitting = false;

  const packList = Object.values(sharedPacks || {}).filter((p) => p && Array.isArray(p.idiomIds) && p.idiomIds.length > 0);

  const buildRoomSig = (r) => {
    if (!r) return "null";
    return JSON.stringify({
      id: r.id || "",
      status: r.status || "",
      currentIdx: r.currentIdx ?? 0,
      answers: r.answers || null,
      rewardClaimed: r.rewardClaimed || null,
      lastEvent: r.lastEvent || null
    });
  };

  const syncOnlineAndConnUI = () => {
    const badge = container.querySelector("#ccr-conn-badge");
    if (badge) {
      badge.className = `px-2.5 py-0.5 rounded-full text-[11px] font-black border ${
        connState === "online"
          ? "bg-emerald-50 text-jade border-emerald-300"
          : "bg-rose-50 text-cinnabar border-rose-300"
      }`;
      badge.textContent = connState === "online" ? "🟢 即時連線中" : "🔴 連線中斷";
    }
    const onlineEl = container.querySelector("#ccr-online-text");
    if (onlineEl) {
      const list = getActiveOnlineList(room);
      onlineEl.textContent = `在線戰友：${list.length > 0 ? list.map((u) => u.name || u.uid).join("、") : "目前僅你一人"}`;
    }
  };

  const setFeedback = (msg, tone = "info") => {
    feedbackMsg = msg;
    feedbackTone = tone;
    const el = container.querySelector("#ccr-feedback");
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

  const isHintActiveFor = (curQ, r) => {
    if (!curQ || !r) return false;
    const limitSec = Number(r.hintSeconds ?? 20);
    if (limitSec <= 0) return false;
    const elapsedSec = Math.max(0, Math.floor((Date.now() - Number(r.questionStartedAt || Date.now())) / 1000));
    return elapsedSec >= limitSec;
  };

  const getTeacherDelayRemainingSec = (r) => {
    if (!canManage || !r || r.status !== "playing") return 0;
    const delaySec = Math.max(0, Number(r.teacherDelaySeconds ?? 0));
    if (delaySec <= 0) return 0;
    const elapsedSec = Math.max(0, Math.floor((Date.now() - Number(r.questionStartedAt || Date.now())) / 1000));
    return Math.max(0, delaySec - elapsedSec);
  };

  const getEffectiveWord = (curQ, r) => {
    const chars = [...String(curQ?.idiom || "")];
    const hintOn = isHintActiveFor(curQ, r);
    const hintPos = Math.min(3, Math.max(0, Number(curQ?.hintPos || 0)));
    return [0, 1, 2, 3].map((i) => {
      if (slotPicks[i]?.ch) return slotPicks[i].ch;
      if (hintOn && i === hintPos) return chars[hintPos] || "";
      return "";
    });
  };

  const updateTimerAndAutoHint = () => {
    if (destroyed || !room || room.status !== "playing") return;
    const questions = Array.isArray(room.questions) ? room.questions : Object.values(room.questions || {});
    const qIdx = Number(room.currentIdx || 0);
    const curQ = questions[qIdx];
    if (!curQ) return;

    const elapsedSec = Math.max(0, Math.floor((Date.now() - Number(room.questionStartedAt || Date.now())) / 1000));
    const timeoutLimitSec = Number(room.timeoutSeconds ?? 60);
    const timerEl = container.querySelector("#ccr-q-timer");
    if (timerEl) {
      timerEl.textContent = timeoutLimitSec > 0 ? `⏱ ${elapsedSec} / ${timeoutLimitSec} 秒` : `⏱ ${elapsedSec} 秒`;
    }

    const teacherWaitSec = getTeacherDelayRemainingSec(room);
    const teacherDelayEl = container.querySelector("#ccr-teacher-delay-banner");
    if (teacherDelayEl) {
      if (teacherWaitSec > 0) {
        teacherDelayEl.classList.remove("hidden");
        teacherDelayEl.textContent = `⏳ 老師讓題中：還需 ${teacherWaitSec} 秒才可作答`;
      } else {
        teacherDelayEl.classList.add("hidden");
      }
    }
    if (canManage && Number(room.teacherDelaySeconds ?? 0) > 0 && teacherWaitSec === 0 && teacherUnlockedForIdx !== qIdx) {
      teacherUnlockedForIdx = qIdx;
      render();
      return;
    }

    const limitSec = Number(room.hintSeconds ?? 20);
    if (limitSec > 0 && elapsedSec >= limitSec && hintRevealedForIdx !== qIdx) {
      hintRevealedForIdx = qIdx;
      const hintPos = Math.min(3, Math.max(0, Number(curQ.hintPos || 0)));
      // 若該格原本沒有手動選字，提示字直接出現在句子框框內
      if (slotPicks[hintPos]) {
        slotPicks[hintPos] = null;
      }
      render();
      return;
    }

    if (timeoutLimitSec > 0 && elapsedSec >= timeoutLimitSec && timeoutTriggeredForIdx !== qIdx) {
      timeoutTriggeredForIdx = qIdx;
      autoResolveCoopClozeRaceTimeout(groupId, qIdx, curQ.idiom, db, activeRoomKey).then((res) => {
        if (res?.resolved && !destroyed) {
          setFeedback(`⏰ 第 ${qIdx + 1} 題無人搶答，已自動公布解答：「${curQ.idiom}」`, "info");
        }
      }).catch(() => {});
    }
  };

  const attachRoomSubscription = (nextRoomKey) => {
    if (unsubActiveRoom) { try { unsubActiveRoom(); } catch {} unsubActiveRoom = null; }
    if (leaveActivePresence) { try { leaveActivePresence(); } catch {} leaveActivePresence = null; }
    activeRoomKey = nextRoomKey || "clozeRaceRoom";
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
    const btn = container.querySelector(asNewRoom ? "#ccr-new-room-btn" : "#ccr-start-btn");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "準備題庫與字塊中...";
    }
    try {
      let pool = (idiomBank || []).filter((i) => [...String(i?.Cidioms || "").trim()].length === 4);
      let sourceLabel = "全成語庫";

      if (selectedSource.startsWith("PACK:")) {
        const packId = selectedSource.slice(5);
        const pack = packList.find((p) => p.id === packId);
        if (pack) {
          sourceLabel = `共同題庫：${pack.title}`;
          const idSet = new Set(pack.idiomIds.map((x) => String(x).trim()));
          const packPool = pool.filter((i) => idSet.has(String(i._idKey || i.ID || "").trim()) || idSet.has(String(i.Cidioms || "").trim()));
          if (packPool.length > 0) pool = packPool;
        }
      } else if (selectedSource !== "ALL") {
        const lvMeta = IDIOM_LEVELS.find((l) => l.key === selectedSource);
        sourceLabel = lvMeta ? `${lvMeta.label}成語` : selectedSource;
        const filtered = pool.filter((i) => i.Level === selectedSource);
        if (filtered.length >= 4) pool = filtered;
      }

      if (pool.length === 0) {
        window.showToast?.("所選題庫目前沒有可用成語，請更換題庫！", "warn");
        return;
      }

      const targetCount = Math.min(selectedCount, pool.length);
      const pickedRaw = shuffle(pool).slice(0, Math.min(pool.length, targetCount + 12));
      const detailed = db ? await fetchIdiomDetailsOnDemand(db, pickedRaw) : pickedRaw;

      const decoyChars = [];
      detailed.forEach((it) => {
        [...String(it?.Cidioms || "")].forEach((ch) => decoyChars.push(ch));
      });

      const withSentence = [];
      const fallback = [];
      detailed.forEach((item) => {
        const p = buildIdiomClozePrompt(item, selectedSentenceTier);
        if (p.hasSentence) withSentence.push({ item, prompt: p });
        else fallback.push({ item, prompt: p });
      });
      const chosen = [...withSentence, ...fallback].slice(0, targetCount);

      const questions = chosen.map(({ item, prompt }, idx) => {
        const idiom = String(item.Cidioms).trim();
        const chars = [...idiom];
        return {
          idx,
          id: String(item.ID || item._idKey || `R_${idx + 1}`),
          idiom,
          zhuyin: String(item.Zhuyin || item.注音 || ""),
          clozeText: prompt.clozeText,
          meaningHint: prompt.meaningHint,
          hasSentence: prompt.hasSentence,
          hintPos: Math.floor(Math.random() * 4),
          tiles: buildQuestionTiles(chars, decoyChars, selectedTileCount)
        };
      });

      slotPicks = [null, null, null, null];
      hintRevealedForIdx = -1;
      timeoutTriggeredForIdx = -1;
      teacherUnlockedForIdx = -1;
      const created = await startNewCoopClozeRaceRoom(groupId, questions, {
        sourceLabel,
        tileCount: selectedTileCount,
        hintSeconds: selectedHintSeconds,
        timeoutSeconds: selectedTimeoutSeconds,
        teacherDelaySeconds: selectedTeacherDelaySeconds,
        maxPlayers: selectedMaxPlayers,
        roomTitle: asNewRoom ? `第 ${roomList.length + 1} 桌` : (room?.roomTitle || "第 1 桌"),
        roomKey: asNewRoom ? "NEW" : activeRoomKey
      }, db);
      if (asNewRoom && created?.roomKey) attachRoomSubscription(created.roomKey);
      window.SoundFX?.playTap?.();
      setFeedback(`⚡ 搶答開始！（${sourceLabel}・共 ${questions.length} 題）誰先填對成語就得分！`, "success");
    } catch (err) {
      window.showToast?.(err?.message || "開局失敗", "error");
    } finally {
      isStarting = false;
    }
  };

  const confirmAndStartNewRound = (asNewRoom = false) => {
    if (!canManage || isStarting) return;
    let srcLabel = "全部分級成語";
    if (selectedSource.startsWith("PACK:")) {
      const pk = packList.find((p) => p.id === selectedSource.slice(5));
      srcLabel = pk ? `共同題庫：${pk.title}` : "共同題庫";
    } else if (selectedSource !== "ALL") {
      srcLabel = IDIOM_LEVELS.find((l) => l.key === selectedSource)?.label || selectedSource;
    }
    const tierLabel = selectedSentenceTier === "all" ? "全部混合" : (SENTENCE_TIERS.find((t) => t.key === selectedSentenceTier)?.shortLabel || selectedSentenceTier);
    openCoopStartConfirmModal({
      gameTitle: asNewRoom ? "加開新一桌・克漏字搶答" : "情境克漏字搶答賽",
      summaryItems: [
        { label: "開局方式", value: asNewRoom ? "加開新桌（保留現有對戰）" : "於目前房間重開新局" },
        { label: "出題題庫", value: srcLabel },
        { label: "例句版本", value: tierLabel },
        { label: "題數／字塊", value: `共 ${selectedCount} 題・${selectedTileCount} 個字塊` },
        { label: "提示／逾時", value: `${selectedHintSeconds ? `${selectedHintSeconds}秒提示` : "無提示"}・${selectedTimeoutSeconds ? `${selectedTimeoutSeconds}秒自動解答` : "不限時"}` },
        { label: "老師讓題延遲", value: selectedTeacherDelaySeconds ? `${selectedTeacherDelaySeconds} 秒` : "無延遲" },
        { label: "玩家人數", value: selectedMaxPlayers > 0 ? `上限 ${selectedMaxPlayers} 人（每人專屬顏色）` : "不限人數" }
      ],
      onConfirm: () => {
        saveCoopGamePrefs("clozerace", {
          source: selectedSource,
          sentenceTier: selectedSentenceTier,
          count: selectedCount,
          tileCount: selectedTileCount,
          hintSeconds: selectedHintSeconds,
          timeoutSeconds: selectedTimeoutSeconds,
          teacherDelaySeconds: selectedTeacherDelaySeconds,
          maxPlayers: selectedMaxPlayers
        });
        executeStartNewRound(asNewRoom);
      }
    });
  };

  const submitCurrentAnswer = async (curQ) => {
    if (!room || room.status !== "playing" || !curQ || isSubmitting) return;
    const waitSec = getTeacherDelayRemainingSec(room);
    if (waitSec > 0) {
      setFeedback(`⏳ 老師讓題中，還需 ${waitSec} 秒才可作答！`, "warn");
      return;
    }
    const eff = getEffectiveWord(curQ, room);
    if (eff.some((ch) => !ch)) {
      setFeedback("請先將句中的 4 個框框填滿喔！", "warn");
      return;
    }
    const formed = eff.join("");
    if (formed !== curQ.idiom) {
      window.SoundFX?.playWrong?.();
      setFeedback(`「${formed}」不正確，請重新點選字塊試試！`, "warn");
      slotPicks = [null, null, null, null];
      render();
      return;
    }

    isSubmitting = true;
    try {
      const res = await claimCoopClozeRaceQuestion(groupId, curQ.idx, curQ.idiom, db, activeRoomKey);
      if (res.claimed) {
        window.SoundFX?.playCorrect?.();
        speakZhTW(curQ.idiom, { zhuyin: curQ.zhuyin, idiom: curQ.idiom, silentIfMuted: true });
        const store = window.UserStore;
        if (store?.updateProfile) {
          await store.updateProfile((p) => {
            p.points = Math.floor(Number(p.points || 0)) + COOP_PER_IDIOM_POINTS;
          }, "coop:race_score").catch(() => {});
          window.forceSyncHeaderFromStore?.();
        }
        slotPicks = [null, null, null, null];
        setFeedback(`⚡ 搶答成功！你答對第 ${curQ.idx + 1} 題「${curQ.idiom}」，獲得 +${COOP_PER_IDIOM_POINTS} 點！`, "success");
      } else if (res.reason === "full") {
        slotPicks = [null, null, null, null];
        setFeedback("此局人數已達上限，請切換其他桌或等待老師加開新局！", "warn");
      } else if (res.reason === "already_answered") {
        slotPicks = [null, null, null, null];
        setFeedback(`手慢一步！第 ${curQ.idx + 1} 題剛被 ${res.winnerName || "隊友"} 搶先答對囉！`, "info");
      }
    } finally {
      isSubmitting = false;
    }
  };

  const renderInlineClozeBoxesHtml = (curQ, r) => {
    const chars = [...String(curQ?.idiom || "")];
    const hintOn = isHintActiveFor(curQ, r);
    const hintPos = Math.min(3, Math.max(0, Number(curQ?.hintPos || 0)));

    const boxesHtml = [0, 1, 2, 3].map((i) => {
      const isHintBox = hintOn && i === hintPos;
      const pick = slotPicks[i];
      if (isHintBox) {
        return `<span class="inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 mx-0.5 rounded-lg border-2 border-amber-500 bg-amber-100 text-cinnabar font-serif text-lg sm:text-xl font-black align-middle shadow-sm" title="系統提示字">${escapeHtml(chars[hintPos] || "")}</span>`;
      }
      return `<button type="button" data-ccr-slot="${i}" class="inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 mx-0.5 rounded-lg border-2 font-serif text-lg sm:text-xl font-black align-middle transition cursor-pointer ${
        pick
          ? "border-indigoInk bg-indigo-50 text-indigoInk shadow-sm hover:bg-indigo-100"
          : "border-dashed border-amber-500/80 bg-white text-stone-300 hover:border-cinnabar"
      }">${pick ? escapeHtml(pick.ch) : ""}</button>`;
    }).join("");

    const wrapper = `<span class="inline-flex items-center mx-1 px-1.5 py-0.5 rounded-xl bg-amber-50/70 border border-amber-200 align-middle">${boxesHtml}</span>`;
    const rawText = String(curQ?.clozeText || "");
    const escaped = escapeHtml(rawText);
    if (escaped.includes("（ ＿＿＿＿ ）")) {
      return escaped.split("（ ＿＿＿＿ ）").join(wrapper);
    }
    return `${escaped}<div class="mt-3 flex justify-center">${wrapper}</div>`;
  };

  const render = () => {
    if (destroyed) return;
    const hasRoom = Boolean(room && room.id && room.status && (Array.isArray(room.questions) ? room.questions.length > 0 : Object.keys(room.questions || {}).length > 0));
    const questions = hasRoom ? (Array.isArray(room.questions) ? room.questions : Object.values(room.questions || {})) : [];
    const answersMap = hasRoom ? (room.answers || {}) : {};
    const qIdx = hasRoom ? Number(room.currentIdx || 0) : 0;
    const curQ = hasRoom ? (questions[qIdx] || null) : null;
    const isPlaying = hasRoom && room.status === "playing" && Boolean(curQ);
    const isFinished = hasRoom && room.status === "finished";
    const onlineList = getActiveOnlineList(room);
    const capInfo = checkRoomCapacity(room, uid);
    const rankList = buildCoopContributorRank(answersMap);
    const rewardPts = COOP_RACE_REWARDS[questions.length] || Math.max(15, Math.round(questions.length * 1.5));
    const hasClaimedClear = Boolean(room?.rewardClaimed?.[uid]);

    if (qIdx !== lastQuestionIdx) {
      lastQuestionIdx = qIdx;
      slotPicks = [null, null, null, null];
      hintRevealedForIdx = -1;
      timeoutTriggeredForIdx = -1;
      teacherUnlockedForIdx = -1;
    }

    const answerLogs = Object.values(answersMap).sort((a, b) => Number(b.idx || 0) - Number(a.idx || 0));
    const usedTileSet = new Set(slotPicks.filter(Boolean).map((p) => p.tileIdx));
    const effectiveArr = curQ ? getEffectiveWord(curQ, room) : [];
    const allFilled = effectiveArr.length === 4 && effectiveArr.every(Boolean);
    const hintLimitSec = Number(room?.hintSeconds ?? selectedHintSeconds);
    const timeoutLimitSec = Number(room?.timeoutSeconds ?? selectedTimeoutSeconds);
    const teacherWaitSec = getTeacherDelayRemainingSec(room);
    const isTeacherLocked = teacherWaitSec > 0;

    container.innerHTML = `
      <div class="space-y-4">
        <!-- 頂部控制列 -->
        <div class="academy-card p-4 sm:p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <span id="ccr-conn-badge" class="px-2.5 py-0.5 rounded-full text-[11px] font-black border ${
                connState === "online"
                  ? "bg-emerald-50 text-jade border-emerald-300"
                  : "bg-rose-50 text-cinnabar border-rose-300"
              }">${connState === "online" ? "🟢 即時連線中" : "🔴 連線中斷"}</span>
              <span id="ccr-online-text" class="text-xs font-black text-indigoInk">
                在線戰友：${onlineList.length > 0 ? onlineList.map((u) => escapeHtml(u.name || u.uid)).join("、") : "目前僅你一人"}
              </span>
              ${hasRoom && capInfo.maxPlayers > 0 ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-black border ${capInfo.full ? "bg-rose-50 text-cinnabar border-rose-300" : "bg-sky-50 text-sky-900 border-sky-200"}">席位 ${capInfo.currentCount}/${capInfo.maxPlayers}</span>` : ""}
              ${hasRoom ? `<span class="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-black">${escapeHtml(room.sourceLabel || "全成語庫")}</span>` : ""}
            </div>
            ${canManage && isPlaying ? `
              <button type="button" id="ccr-end-btn" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-cinnabar text-xs font-black cursor-pointer">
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
                    <button type="button" data-ccr-switch-room="${escapeHtml(entry.roomKey)}" class="px-2.5 py-1 cursor-pointer hover:opacity-90 flex items-center gap-1">
                      <span>${done ? "🏁" : "🟢"} ${escapeHtml(label)}</span>
                      <span class="opacity-80">(${maxP > 0 ? `${cnt}/${maxP}` : `${cnt}人`})</span>
                    </button>
                    ${canManage && roomList.length > 1 ? `<button type="button" data-ccr-del-room="${escapeHtml(entry.roomKey)}" title="關閉並移除此桌" class="px-1.5 py-1 border-l ${isAct ? "border-white/25 hover:bg-white/15" : "border-stone-200 hover:bg-rose-50 hover:text-cinnabar"} cursor-pointer">×</button>` : ""}
                  </div>
                `;
              }).join("")}
            </div>
          ` : ""}

          ${canManage ? `
            <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-200/80">
              <select id="ccr-source-sel" class="px-3 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk max-w-[200px]">
                <option value="ALL" ${selectedSource === "ALL" ? "selected" : ""}>題庫：全部分級成語</option>
                ${IDIOM_LEVELS.map((lv) => `
                  <option value="${lv.key}" ${selectedSource === lv.key ? "selected" : ""}>題庫：${escapeHtml(lv.label)}成語</option>
                `).join("")}
                ${packList.map((pk) => `
                  <option value="PACK:${escapeHtml(pk.id)}" ${selectedSource === `PACK:${pk.id}` ? "selected" : ""}>共同題庫：${escapeHtml(pk.title)}（${pk.idiomIds.length} 則）</option>
                `).join("")}
              </select>
              <select id="ccr-sentence-tier-sel" class="px-2.5 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk">
                ${SENTENCE_TIERS.map((t) => `
                  <option value="${t.key}" ${selectedSentenceTier === t.key ? "selected" : ""}>例句：${escapeHtml(t.shortLabel)}</option>
                `).join("")}
                <option value="all" ${selectedSentenceTier === "all" ? "selected" : ""}>例句：全部混合</option>
              </select>
              <select id="ccr-count-sel" class="px-2.5 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk">
                ${[10, 20, 30, 40, 50].map((n) => `
                  <option value="${n}" ${selectedCount === n ? "selected" : ""}>共 ${n} 題</option>
                `).join("")}
              </select>
              <select id="ccr-tiles-sel" class="px-2.5 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk">
                ${[12, 16, 20, 24, 28].map((n) => `
                  <option value="${n}" ${selectedTileCount === n ? "selected" : ""}>選字：${n} 個字塊</option>
                `).join("")}
              </select>
              <select id="ccr-hint-sel" class="px-2.5 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk">
                ${[
                  { v: 10, t: "10 秒提示 1 字" },
                  { v: 15, t: "15 秒提示 1 字" },
                  { v: 20, t: "20 秒提示 1 字" },
                  { v: 30, t: "30 秒提示 1 字" },
                  { v: 0, t: "不自動提示" }
                ].map((o) => `
                  <option value="${o.v}" ${selectedHintSeconds === o.v ? "selected" : ""}>${o.t}</option>
                `).join("")}
              </select>
              <select id="ccr-timeout-sel" class="px-2.5 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk">
                ${[
                  { v: 30, t: "30 秒無人答自動解答" },
                  { v: 45, t: "45 秒無人答自動解答" },
                  { v: 60, t: "60 秒無人答自動解答" },
                  { v: 90, t: "90 秒無人答自動解答" },
                  { v: 0, t: "不限時（不自動解答）" }
                ].map((o) => `
                  <option value="${o.v}" ${selectedTimeoutSeconds === o.v ? "selected" : ""}>${o.t}</option>
                `).join("")}
              </select>
              <select id="ccr-teacher-delay-sel" class="px-2.5 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk">
                ${[
                  { v: 0, t: "老師無延遲" },
                  { v: 3, t: "老師延遲 3 秒" },
                  { v: 5, t: "老師延遲 5 秒" },
                  { v: 8, t: "老師延遲 8 秒" },
                  { v: 10, t: "老師延遲 10 秒" }
                ].map((o) => `
                  <option value="${o.v}" ${selectedTeacherDelaySeconds === o.v ? "selected" : ""}>${o.t}</option>
                `).join("")}
              </select>
              <select id="ccr-max-players-sel" class="px-2.5 py-1.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-indigoInk" title="設定此局玩家人數上限（每人專屬不同顏色）">
                ${COOP_MAX_PLAYER_OPTIONS.map((n) => `
                  <option value="${n}" ${selectedMaxPlayers === n ? "selected" : ""}>${n === 0 ? "人數：不限" : `上限：${n} 人`}</option>
                `).join("")}
              </select>
              <button type="button" id="ccr-start-btn" class="px-4 py-1.5 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white text-xs font-black btn-storybook cursor-pointer">
                ⚡ ${hasRoom ? "重開目前這桌" : "開啟情境克漏字搶答"}
              </button>
              ${hasRoom ? `
                <button type="button" id="ccr-new-room-btn" class="px-3.5 py-1.5 rounded-xl bg-indigoInk hover:bg-indigoLight text-white text-xs font-black cursor-pointer">
                  ＋ 加開新一桌
                </button>
              ` : ""}
            </div>
          ` : ""}

          ${renderPortraitHintBannerHtml("目前為直式畫面，建議將裝置轉為橫式，搶答區與字塊顯示會更寬敞好按！")}
          ${capInfo.full ? `<div class="px-3.5 py-2 rounded-xl border bg-rose-50 border-rose-300 text-cinnabar text-xs font-black text-center">⚠️ 此桌玩家已滿（${capInfo.currentCount}/${capInfo.maxPlayers} 人），你可以切換上方其他桌次遊玩！</div>` : ""}

          <div id="ccr-feedback" class="${feedbackMsg ? "" : "hidden"} px-3.5 py-2 rounded-xl border text-xs font-black text-center"></div>
        </div>

        ${!hasRoom ? `
          <div class="academy-card p-10 text-center space-y-2">
            <div class="text-4xl">⚡</div>
            <h3 class="font-serif font-black text-lg text-indigoInk">尚未開啟「情境克漏字搶答」</h3>
            <p class="text-xs text-mutedText font-bold">
              ${canManage ? "請於上方選擇題庫（支援共同題庫）、題數（10～50 題）、字塊數（12～28 字）與提示秒數後點擊「開啟情境克漏字搶答」！" : "請等待小組老師或管理人開局，全組同題競爭搶答！"}
            </p>
          </div>
        ` : isFinished ? `
          <!-- 搶答結束：橫式總覽在上 ＋ 成語說明在下（不含注音） -->
          <div class="space-y-4">
            <div class="academy-card p-5 bg-gradient-to-r from-amber-50 via-yellow-50/70 to-emerald-50 border-2 border-amber-300 space-y-4">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex items-center gap-3">
                  <span class="text-3xl">🏆</span>
                  <div>
                    <h3 class="font-serif font-black text-lg sm:text-xl text-amber-950">搶答結束！（共 ${questions.length} 題）</h3>
                    ${rankList.length > 0 ? `
                      <p class="text-xs sm:text-sm font-black text-cinnabar mt-0.5">
                        👑 本場搶答王：${escapeHtml(rankList[0].name)}（答對 ${rankList[0].count} 題）
                      </p>
                    ` : `<p class="text-xs text-mutedText font-bold mt-0.5">本場無人得分</p>`}
                  </div>
                </div>
                <button type="button" id="ccr-claim-clear" ${hasClaimedClear ? "disabled" : ""} class="px-5 py-2.5 rounded-xl text-xs font-black cursor-pointer shrink-0 ${
                  hasClaimedClear
                    ? "bg-stone-200 text-stone-500 cursor-not-allowed"
                    : "bg-emerald-600 hover:bg-emerald-700 text-white btn-storybook shadow"
                }">
                  ${hasClaimedClear ? "✅ 已領取完賽獎勵" : `🎁 領取完賽獎勵 +${rewardPts} 點`}
                </button>
              </div>

              ${rankList.length > 0 ? `
                <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-amber-200/80">
                  <span class="text-xs font-black text-indigoInk mr-1">🏆 排行榜：</span>
                  ${rankList.map((r, i) => `
                    <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black ${i === 0 ? "bg-amber-200/80 text-amber-950 border border-amber-400" : "bg-white text-indigoInk border border-stone-200"}">
                      <span>${i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`}</span>
                      <span>${escapeHtml(r.name)}</span>
                      <span class="text-cinnabar">${r.count} 題</span>
                    </span>
                  `).join("")}
                </div>
              ` : ""}
            </div>

            <!-- 下方：完整解答與成語說明（無注音） -->
            <div class="academy-card p-5 space-y-3 border border-emerald-200">
              <div class="flex items-center justify-between gap-2 pb-2 border-b border-[#E9EFF6]">
                <h4 class="font-serif font-black text-base text-indigoInk">📖 本場解答與成語說明</h4>
                <span class="text-xs font-bold text-jade">共 ${questions.length} 題</span>
              </div>
              <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                ${questions.map((q, idx) => {
                  const rec = answersMap[`q_${idx}`];
                  const isTimeout = Boolean(rec?.isTimeout);
                  return `
                    <div class="p-3.5 rounded-2xl bg-[#FAFBFD] border ${isTimeout ? "border-amber-300" : rec ? "border-emerald-200" : "border-stone-200"} text-xs space-y-1.5">
                      <div class="flex items-center justify-between gap-2">
                        <div class="font-serif font-black text-base text-indigoInk">
                          ${idx + 1}. ${escapeHtml(q.idiom)}
                        </div>
                        <span class="text-[11px] font-black px-2 py-0.5 rounded-full shrink-0 ${
                          isTimeout
                            ? "bg-amber-100 text-amber-900"
                            : rec
                              ? "bg-emerald-100 text-emerald-900"
                              : "bg-stone-100 text-stone-500"
                        }">
                          ${isTimeout ? "⏰ 逾時解答" : rec ? `⚡ ${escapeHtml(rec.name)}（${(Number(rec.elapsedMs || 0) / 1000).toFixed(1)}s）` : "未作答"}
                        </span>
                      </div>
                      ${q.meaningHint ? `<p class="text-xs text-slate-700 leading-relaxed"><strong>釋義：</strong>${escapeHtml(q.meaningHint)}</p>` : ""}
                    </div>
                  `;
                }).join("")}
              </div>
            </div>
          </div>
        ` : `
          <div class="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            <!-- 左側：當前搶答題目（句中 4 個框框）＋ 填空選字區 -->
            <div class="md:col-span-7 space-y-4">
              ${isPlaying ? `
                <div class="academy-card p-5 sm:p-6 space-y-5 border-t-4 border-t-cinnabar">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="px-3 py-1 rounded-full bg-indigoInk text-white text-xs font-black">
                      第 ${qIdx + 1} / ${questions.length} 題
                    </span>
                    <div class="flex items-center gap-2">
                      ${hintLimitSec > 0 ? `<span class="text-[11px] font-bold text-mutedText">${hintLimitSec}秒提示1字</span>` : ""}
                      <span id="ccr-q-timer" class="px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-xs font-black font-mono">
                        ⏱ 0 秒
                      </span>
                    </div>
                  </div>

                  <!-- 情境例句題目（4 個框框直接嵌在句子中！） -->
                  <div class="p-4 sm:p-5 rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] space-y-3">
                    <div class="flex items-center justify-between text-[11px] font-black text-mutedText">
                      <span>📖 請點選下方漢字填入句中 4 個框框：</span>
                      ${isHintActiveFor(curQ, room) ? `<span class="text-amber-700 font-black">💡 已顯示提示字</span>` : ""}
                    </div>
                    <div class="font-serif text-base sm:text-lg font-bold text-indigoInk leading-loose">
                      ${renderInlineClozeBoxesHtml(curQ, room)}
                    </div>
                    <div id="ccr-teacher-delay-banner" class="${isTeacherLocked ? "" : "hidden"} px-3 py-1.5 rounded-xl bg-amber-100 border border-amber-300 text-amber-950 text-xs font-black text-center">
                      ${isTeacherLocked ? `⏳ 老師讓題中：還需 ${teacherWaitSec} 秒才可作答` : ""}
                    </div>
                  </div>

                  <!-- 操作按鈕 -->
                  <div class="flex items-center justify-center gap-2">
                    <button type="button" id="ccr-clear-picks" ${isTeacherLocked ? "disabled" : ""} class="px-3.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 disabled:opacity-50 text-xs font-black text-indigoInk cursor-pointer disabled:cursor-not-allowed">
                      ↺ 清除重選
                    </button>
                    <button type="button" id="ccr-submit-btn" ${!allFilled || isTeacherLocked ? "disabled" : ""} class="px-5 py-1.5 rounded-xl bg-cinnabar hover:bg-cinnabarHover disabled:bg-stone-200 disabled:text-stone-400 text-white text-xs font-black btn-storybook cursor-pointer disabled:cursor-not-allowed">
                      ⚡ 搶答送出
                    </button>
                  </div>

                  <!-- 題目下方：可調數量的填空選字區 -->
                  <div class="pt-3 border-t border-[#E9EFF6] space-y-2">
                    <div class="text-[11px] font-bold text-mutedText text-center">點擊下方漢字依序填入框框（共 ${curQ.tiles?.length || 12} 字）</div>
                    <div class="flex flex-wrap items-center justify-center gap-2">
                      ${(curQ.tiles || []).map((ch, tIdx) => {
                        const isUsed = usedTileSet.has(tIdx) || isTeacherLocked;
                        return `
                          <button
                            type="button"
                            data-ccr-tile="${tIdx}"
                            data-ch="${escapeHtml(ch)}"
                            ${isUsed ? "disabled" : ""}
                            class="w-11 h-11 sm:w-12 sm:h-12 rounded-xl border font-serif text-lg sm:text-xl font-black flex items-center justify-center transition ${
                              isUsed
                                ? "bg-stone-100 border-stone-200 text-stone-300 cursor-not-allowed"
                                : "bg-white hover:bg-amber-50 hover:border-cinnabar border-[#CFD9E7] text-indigoInk shadow-sm cursor-pointer"
                            }"
                          >${escapeHtml(ch)}</button>
                        `;
                      }).join("")}
                    </div>
                  </div>
                </div>
              ` : ""}
            </div>

            <!-- 右側：即時搶答訊息流 ＋ 競爭得分榜 -->
            <div class="md:col-span-5 space-y-4">
              <div class="academy-card p-4 space-y-2.5">
                <h4 class="font-serif font-black text-sm text-indigoInk flex items-center justify-between">
                  <span>📢 即時搶答訊息</span>
                  <span class="text-[11px] text-cinnabar font-black">答對 +${COOP_PER_IDIOM_POINTS} 點</span>
                </h4>
                <div class="space-y-1.5 max-h-[280px] overflow-y-auto pr-1">
                  ${answerLogs.length === 0 ? `
                    <p class="text-xs text-mutedText font-bold py-3 text-center">搶答進行中，誰會第一個答對呢？</p>
                  ` : answerLogs.map((log) => {
                    const qObj = questions[Number(log.idx || 0)];
                    return `
                      <div class="p-2.5 rounded-xl ${log.isTimeout ? "bg-amber-50/70 border-amber-200" : "bg-[#FAFBFD] border-[#E3EAF3]"} border text-xs space-y-1">
                        <div class="flex items-center justify-between gap-2">
                          <div class="min-w-0">
                            <span class="font-black" style="color:${escapeHtml(log.color || "#1B365D")}">${escapeHtml(log.name)}</span>
                            <span class="text-slate-700 font-bold"> ${log.isTimeout ? `公布第 ${Number(log.idx || 0) + 1} 題` : `答對第 ${Number(log.idx || 0) + 1} 題`}</span>
                            <span class="font-serif font-black text-indigoInk">「${escapeHtml(log.idiom)}」</span>
                          </div>
                          <span class="text-[10px] font-mono font-bold text-mutedText shrink-0">${(Number(log.elapsedMs || 0) / 1000).toFixed(1)}s</span>
                        </div>
                        ${qObj?.meaningHint ? `<div class="text-[11px] text-mutedText truncate">${escapeHtml(qObj.meaningHint)}</div>` : ""}
                      </div>
                    `;
                  }).join("")}
                </div>
              </div>

              <div class="academy-card p-4 space-y-2.5">
                <h4 class="font-serif font-black text-sm text-indigoInk">🏆 答對題數排行榜</h4>
                ${rankList.length === 0 ? `
                  <p class="text-xs text-mutedText font-bold">尚無人得分，快搶下第一題！</p>
                ` : `
                  <div class="space-y-1.5">
                    ${rankList.map((r, i) => `
                      <div class="flex items-center justify-between text-xs p-2 rounded-xl ${i === 0 ? "bg-amber-50/80 border border-amber-300" : "bg-[#FAFBFD] border border-[#E3EAF3]"}">
                        <div class="flex items-center gap-2 font-black text-indigoInk">
                          <span>${i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`}</span>
                          <span class="w-2.5 h-2.5 rounded-full inline-block" style="background-color:${escapeHtml(r.color)}"></span>
                          <span>${escapeHtml(r.name)}</span>
                        </div>
                        <span class="font-black text-cinnabar">${r.count} 題（+${r.count * COOP_PER_IDIOM_POINTS} 點）</span>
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
    updateTimerAndAutoHint();

    container.querySelector("#ccr-source-sel")?.addEventListener("change", (e) => {
      selectedSource = e.target.value;
    });
    container.querySelector("#ccr-sentence-tier-sel")?.addEventListener("change", (e) => {
      selectedSentenceTier = e.target.value;
    });
    container.querySelector("#ccr-count-sel")?.addEventListener("change", (e) => {
      selectedCount = Number(e.target.value || 20);
    });
    container.querySelector("#ccr-tiles-sel")?.addEventListener("change", (e) => {
      selectedTileCount = Number(e.target.value || 12);
    });
    container.querySelector("#ccr-hint-sel")?.addEventListener("change", (e) => {
      selectedHintSeconds = Number(e.target.value);
    });
    container.querySelector("#ccr-timeout-sel")?.addEventListener("change", (e) => {
      selectedTimeoutSeconds = Number(e.target.value);
    });
    container.querySelector("#ccr-teacher-delay-sel")?.addEventListener("change", (e) => {
      selectedTeacherDelaySeconds = Number(e.target.value);
    });
    container.querySelector("#ccr-max-players-sel")?.addEventListener("change", (e) => {
      selectedMaxPlayers = Number(e.target.value || 0);
    });
    container.querySelector("#ccr-start-btn")?.addEventListener("click", () => confirmAndStartNewRound(false));
    container.querySelector("#ccr-new-room-btn")?.addEventListener("click", () => confirmAndStartNewRound(true));
    container.querySelector("#ccr-end-btn")?.addEventListener("click", () => endCoopClozeRaceRoom(groupId, db, activeRoomKey));

    container.querySelectorAll("[data-ccr-switch-room]").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.getAttribute("data-ccr-switch-room");
        if (key && key !== activeRoomKey) attachRoomSubscription(key);
      };
    });
    container.querySelectorAll("[data-ccr-del-room]").forEach((btn) => {
      btn.onclick = async (e) => {
        e.stopPropagation();
        const key = btn.getAttribute("data-ccr-del-room");
        if (!key) return;
        await deleteCoopRoom(groupId, key, db);
        if (key === activeRoomKey) {
          const fallback = roomList.find((x) => x.roomKey !== key)?.roomKey || "clozeRaceRoom";
          attachRoomSubscription(fallback);
        }
      };
    });

    container.querySelector("#ccr-claim-clear")?.addEventListener("click", async () => {
      const res = await claimCoopClearReward(groupId, activeRoomKey, rewardPts, db);
      if (res.ok) {
        window.SoundFX?.playVictory?.();
        window.showToast?.(`🎁 已領取搶答完賽獎勵 +${res.points} 點！`, "success");
      }
    });

    if (isPlaying && curQ) {
      const hintOn = isHintActiveFor(curQ, room);
      const hintPos = Math.min(3, Math.max(0, Number(curQ.hintPos || 0)));

      container.querySelectorAll("[data-ccr-tile]").forEach((btn) => {
        btn.onclick = () => {
          const nextSlot = [0, 1, 2, 3].find((i) => {
            if (hintOn && i === hintPos) return false;
            return !slotPicks[i];
          });
          if (nextSlot === undefined) return;
          const tileIdx = Number(btn.getAttribute("data-ccr-tile"));
          const ch = btn.getAttribute("data-ch");
          slotPicks[nextSlot] = { tileIdx, ch };
          window.SoundFX?.playTap?.();
          const eff = getEffectiveWord(curQ, room);
          if (eff.every(Boolean)) {
            submitCurrentAnswer(curQ);
          } else {
            render();
          }
        };
      });

      container.querySelectorAll("[data-ccr-slot]").forEach((btn) => {
        btn.onclick = () => {
          const sIdx = Number(btn.getAttribute("data-ccr-slot"));
          if (slotPicks[sIdx]) {
            slotPicks[sIdx] = null;
            render();
          }
        };
      });

      container.querySelector("#ccr-clear-picks")?.addEventListener("click", () => {
        slotPicks = [null, null, null, null];
        render();
      });
      container.querySelector("#ccr-submit-btn")?.addEventListener("click", () => submitCurrentAnswer(curQ));
    }
  };

  const timerInterval = setInterval(updateTimerAndAutoHint, 1000);

  const unsubList = subscribeCoopRoomList(
    groupId,
    "clozeRaceRooms",
    "clozeRaceRoom",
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
    clearInterval(timerInterval);
    unsubList?.();
    if (unsubActiveRoom) try { unsubActiveRoom(); } catch {}
    if (leaveActivePresence) try { leaveActivePresence(); } catch {}
  };
}
