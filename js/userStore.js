// js/userStore.js
// 成語文豪學院 CHTIdiom — 全域個人資料、積點規則、個人預設解釋與例句分級、GEPT 日曆累加簽到與 Firebase 即時同步引擎

const UserStore = (() => {
  const ACTIVE_ID_KEY = "chtidiom_active_user_id";
  const LEGACY_KEY = "chtidiom_license_key";
  const PROFILE_PREFIX = "chtidiom_profile_";
  const RULES_CACHE_KEY = "chtidiom_game_rules_cache";
  const THEME_KEY = "chtidiom_active_theme";
  const FONT_SCALE_KEY = "chtidiom_font_scale";
  const DEFAULT_THEME = "academy";
  const DEFAULT_FONT_SCALE = "standard";
  const DEFAULT_EXP_SOURCE = "exp1";
  const DEFAULT_SENTENCE_TIER = "low";
  const listeners = new Set();

  // 對齊 CHTidiom_Rules 工作表的預設規則
  const DEFAULT_RULES = {
    meaning_per_correct: 1,
    meaning_min_accuracy: 60,
    meaning_daily_cap: 60,

    cloze_per_correct: 3,
    cloze_min_accuracy: 50,
    cloze_daily_cap: 90,

    synant_per_correct: 2,
    synant_min_accuracy: 60,
    synant_daily_cap: 60,

    reading_lv1_per_correct: 3,
    reading_lv1_min_accuracy: 60,
    reading_lv1_daily_cap: 120,

    reading_lv2_per_correct: 4,
    reading_lv2_min_accuracy: 60,
    reading_lv2_daily_cap: 120,

    reading_lv3_per_correct: 5,
    reading_lv3_min_accuracy: 40,
    reading_lv3_daily_cap: 120,

    reading_lv4_per_correct: 5,
    reading_lv4_min_accuracy: 40,
    reading_lv4_daily_cap: 120,

    category_per_correct: 1,
    category_min_accuracy: 60,
    category_daily_cap: 40,

    game_per_correct: 2,
    game_min_accuracy: 0,
    game_daily_cap: 60,

    crossword_easy_points: 10,
    crossword_medium_points: 20,
    crossword_hard_points: 30,
    crossword_daily_cap: 90,

    daily_checkin_bonus: 10,
    daily_checkin_step: 0,
    daily_checkin_max: 10,
    gacha_single_cost: 50,
    gacha_pack_cost: 140,
    gacha_pack_size: 3,
    archive_single_cost: 75,
    archive_pack_cost: 210,
    card_recycle_points: 25,
    secret_card_unlock_count: 12,
    secret_card_weight: 5,
    gacha_five_discount: 90,
    card_duplicate_refund_pct: 30
  };

  let dbRefFactory = null;
  let dbOps = null;
  let activeFirebaseUnsub = null;
  let rulesFirebaseUnsub = null;
  let syncedUserId = null;
  let updateQueue = Promise.resolve();

  function getDateStr(offsetDays = 0) {
    const dt = new Date();
    if (offsetDays) dt.setDate(dt.getDate() + offsetDays);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const d = String(dt.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function getTodayStr() {
    return getDateStr(0);
  }

  function readCachedRules() {
    try {
      const raw = localStorage.getItem(RULES_CACHE_KEY);
      if (!raw) return { ...DEFAULT_RULES };
      return { ...DEFAULT_RULES, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_RULES };
    }
  }

  let gameRules = readCachedRules();

  function normalizeTheme(themeId) {
    const clean = String(themeId || "").trim();
    if (!clean) return DEFAULT_THEME;
    if (typeof window !== "undefined" && window.ThemeManager?.isValidTheme) {
      return window.ThemeManager.isValidTheme(clean) ? clean : DEFAULT_THEME;
    }
    return clean;
  }

  function normalizeFontScale(scale) {
    return String(scale || "").trim().toLowerCase() === "large" ? "large" : DEFAULT_FONT_SCALE;
  }

  function applyFontScaleToDocument(scale) {
    const safe = normalizeFontScale(scale);
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.dataset.fontScale = safe;
    }
    return safe;
  }

  function normalizeExpSource(src) {
    const clean = String(src || "").trim().toLowerCase();
    if (/^exp[1-4]$/.test(clean)) return clean;
    if (/^exp[5-8]$/.test(clean)) return "exp4";
    return DEFAULT_EXP_SOURCE;
  }

  function normalizeSentenceTier(tier) {
    const clean = String(tier || "").trim().toLowerCase();
    return ["low", "mid", "edu"].includes(clean) ? clean : DEFAULT_SENTENCE_TIER;
  }

  function normalizeCheckinDates(rawDates, lastCheckinDate) {
    const arr = Array.isArray(rawDates)
      ? rawDates
      : (rawDates && typeof rawDates === "object" ? Object.values(rawDates) : []);
    const set = new Set(arr.map((d) => String(d || "").trim()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
    if (lastCheckinDate && /^\d{4}-\d{2}-\d{2}$/.test(String(lastCheckinDate).trim())) {
      set.add(String(lastCheckinDate).trim());
    }
    return [...set].sort();
  }

  function isLocalOnlyUser(uid) {
    return !uid || uid === "GUEST" || uid === "50TEST";
  }

  const defaultQuestionStats = () => ({
    meaning: 0,
    cloze: 0,
    synant: 0,
    reading: 0,
    category: 0,
    flashcard: 0,
    game: 0
  });

  const defaultProfile = (userId) => ({
    userId,
    name: userId === "50TEST" ? "試用學員" : userId,
    teamName: "",
    points: userId === "50TEST" ? 200 : 100,
    streakPoints: 0,
    checkinStreak: 0,
    lastCheckinDate: "",
    checkinDates: [],
    avatarId: "AV01",
    avatarUrl: "",
    theme: normalizeTheme(localStorage.getItem(THEME_KEY) || DEFAULT_THEME),
    fontScale: normalizeFontScale(localStorage.getItem(FONT_SCALE_KEY) || DEFAULT_FONT_SCALE),
    defaultExpSource: DEFAULT_EXP_SOURCE,
    defaultSentenceTier: DEFAULT_SENTENCE_TIER,
    cards: {},
    dailyEarned: {
      date: getTodayStr(),
      byModule: {}
    },
    practiceStats: {
      meaning: 0,
      cloze: 0,
      synant: 0,
      reading: 0,
      category: 0,
      flashcard: 0,
      game: 0,
      totalCount: 0
    },
    questionStats: defaultQuestionStats(),
    updatedAt: 0
  });

  function normalizeProfile(uid, rawObj = {}) {
    const base = defaultProfile(uid);
    const today = getTodayStr();
    const rawDaily = rawObj?.dailyEarned && rawObj.dailyEarned.date === today
      ? rawObj.dailyEarned
      : { date: today, byModule: {} };

    const lastDate = String(rawObj?.lastCheckinDate || "").trim();

    // 僅白名單保留個人設定與統計欄位，避免把 users/{uid} 底下的 idiomMastery / wrongBook 混入 profile 造成整包重複讀寫
    return {
      userId: uid,
      name: String(rawObj?.name ?? base.name),
      teamName: String(rawObj?.teamName ?? base.teamName),
      points: Number(rawObj?.points ?? rawObj?.coins ?? base.points),
      streakPoints: Number(rawObj?.streakPoints || 0),
      checkinStreak: Number(rawObj?.checkinStreak || 0),
      lastCheckinDate: lastDate,
      checkinDates: normalizeCheckinDates(rawObj?.checkinDates, lastDate),
      avatarId: String(rawObj?.avatarId || base.avatarId),
      avatarUrl: String(rawObj?.avatarUrl || ""),
      theme: normalizeTheme(rawObj?.theme || base.theme),
      fontScale: normalizeFontScale(rawObj?.fontScale || base.fontScale),
      defaultExpSource: normalizeExpSource(rawObj?.defaultExpSource || base.defaultExpSource),
      defaultSentenceTier: normalizeSentenceTier(rawObj?.defaultSentenceTier || base.defaultSentenceTier),
      cards: rawObj?.cards && typeof rawObj.cards === "object" ? { ...rawObj.cards } : {},
      dailyEarned: {
        date: today,
        byModule: { ...(rawDaily.byModule || {}) }
      },
      practiceStats: {
        ...base.practiceStats,
        ...(rawObj?.practiceStats || {})
      },
      questionStats: {
        ...base.questionStats,
        ...(rawObj?.questionStats || {})
      },
      updatedAt: Number(rawObj?.updatedAt || 0)
    };
  }

  function getStorageKey(uid = state.userId) {
    return `${PROFILE_PREFIX}${uid}`;
  }

  function readFromLocal(uid) {
    try {
      const raw = localStorage.getItem(getStorageKey(uid));
      if (!raw) return null;
      return normalizeProfile(uid, JSON.parse(raw));
    } catch {
      return null;
    }
  }

  function saveToLocal(uid, profileData) {
    try {
      localStorage.setItem(getStorageKey(uid), JSON.stringify(profileData));
      if (uid === state.userId && profileData?.theme) {
        localStorage.setItem(THEME_KEY, normalizeTheme(profileData.theme));
      }
      if (uid === state.userId && profileData?.fontScale) {
        const fs = normalizeFontScale(profileData.fontScale);
        localStorage.setItem(FONT_SCALE_KEY, fs);
        applyFontScaleToDocument(fs);
      }
    } catch (err) {
      console.warn("[UserStore] localStorage write failed:", err);
    }
  }

  const initialId = String(
    localStorage.getItem(ACTIVE_ID_KEY) ||
    localStorage.getItem(LEGACY_KEY) ||
    "50TEST"
  ).trim().toUpperCase();

  let state = {
    userId: initialId,
    profile: readFromLocal(initialId) || defaultProfile(initialId)
  };
  try {
    localStorage.setItem(ACTIVE_ID_KEY, initialId);
    localStorage.setItem(LEGACY_KEY, initialId);
    localStorage.setItem(THEME_KEY, normalizeTheme(state.profile.theme));
    localStorage.setItem(FONT_SCALE_KEY, applyFontScaleToDocument(state.profile.fontScale));
  } catch {}

  function getState() {
    return {
      userId: state.userId,
      profile: structuredClone(state.profile),
      rules: { ...gameRules }
    };
  }

  function getTheme() {
    return normalizeTheme(state.profile?.theme || localStorage.getItem(THEME_KEY) || DEFAULT_THEME);
  }

  function getFontScale() {
    return normalizeFontScale(state.profile?.fontScale || localStorage.getItem(FONT_SCALE_KEY) || DEFAULT_FONT_SCALE);
  }

  function getDefaultExpSource() {
    return normalizeExpSource(state.profile?.defaultExpSource || DEFAULT_EXP_SOURCE);
  }

  function getDefaultSentenceTier() {
    return normalizeSentenceTier(state.profile?.defaultSentenceTier || DEFAULT_SENTENCE_TIER);
  }

  function getRule(ruleKey, fallbackValue) {
    if (ruleKey in gameRules && typeof gameRules[ruleKey] === "number" && !Number.isNaN(gameRules[ruleKey])) {
      return gameRules[ruleKey];
    }
    return fallbackValue !== undefined ? fallbackValue : (DEFAULT_RULES[ruleKey] || 0);
  }

  function getAllRules() {
    return { ...gameRules };
  }

  /**
   * 計算簽到天數與對應得分（依 CHTidiom_Rules：預設每日固定 10 點，無連續加成）
   */
  function getCheckinPreview() {
    const today = getTodayStr();
    const yesterday = getDateStr(-1);
    const last = state.profile.lastCheckinDate;
    const curStreak = Number(state.profile.checkinStreak || 0);
    const already = last === today;
    const nextStreak = already ? curStreak : (last === yesterday ? curStreak + 1 : 1);

    const baseBonus = Math.max(0, Math.floor(getRule("daily_checkin_bonus", 10)));
    const step = Math.max(0, Math.floor(getRule("daily_checkin_step", 0)));
    const maxBonus = Math.max(baseBonus, Math.floor(getRule("daily_checkin_max", baseBonus)));
    const rawBonus = step > 0 ? baseBonus + Math.max(0, nextStreak - 1) * step : baseBonus;
    const bonus = Math.min(rawBonus, maxBonus);

    return {
      today,
      already,
      currentStreak: curStreak,
      nextStreak,
      bonus,
      baseBonus,
      step,
      maxBonus
    };
  }

  function getDailyModuleStatus(moduleKey, options = {}) {
    const mod = String(moduleKey || "").trim();
    let dailyCap = 120;
    if (mod === "crossword") {
      dailyCap = Math.max(0, Math.floor(getRule("crossword_daily_cap", 90)));
    } else if (mod === "reading") {
      const lvl = String(options.level || "lv1").trim().toLowerCase().replace("elem", "lv");
      const prefix = `reading_${/^lv[1-4]$/.test(lvl) ? lvl : "lv1"}`;
      dailyCap = Math.max(0, Math.floor(getRule(`${prefix}_daily_cap`, 120)));
    } else if (mod) {
      dailyCap = Math.max(0, Math.floor(getRule(`${mod}_daily_cap`, 120)));
    }

    const today = getTodayStr();
    const earned = state.profile.dailyEarned?.date === today
      ? Math.max(0, Math.floor(Number(state.profile.dailyEarned?.byModule?.[mod] || 0)))
      : 0;
    const remaining = Math.max(0, dailyCap - earned);
    const reached = dailyCap > 0 && earned >= dailyCap;

    return {
      moduleKey: mod,
      earned,
      cap: dailyCap,
      remaining,
      reached,
      date: today
    };
  }

  function formatDailyCapPill(moduleKey, { compact = false, label = "今日點數" } = {}) {
    const st = getDailyModuleStatus(moduleKey);
    const baseCls = compact
      ? "inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-black whitespace-nowrap"
      : "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-black whitespace-nowrap";
    const toneCls = st.reached
      ? "bg-rose-50 border-rose-300 text-cinnabar"
      : "bg-amber-50 border-amber-300 text-amber-900";
    const iconCls = st.reached
      ? "fa-solid fa-shield-halved text-cinnabar"
      : "fa-solid fa-coins text-amber-500";
    const text = st.reached
      ? (compact ? `今日 ${st.earned}/${st.cap} 已滿` : `${label} ${st.earned}/${st.cap}（已達上限）`)
      : (compact ? `今日 ${st.earned}/${st.cap}` : `${label} ${st.earned}/${st.cap}`);
    const title = st.reached
      ? `本單元今日點數已達上限（${st.earned} / ${st.cap} 點），仍可繼續練習但不計點`
      : `本單元今日已得 ${st.earned} 點，上限 ${st.cap} 點（尚可獲得 ${st.remaining} 點）`;
    return {
      className: `${baseCls} ${toneCls}`,
      innerHTML: `<i class="${iconCls}"></i><span>${text}</span>`,
      title,
      status: st
    };
  }

  function renderDailyCapPillHtml(moduleKey, { compact = false, label = "今日點數", extraClass = "" } = {}) {
    const info = formatDailyCapPill(moduleKey, { compact, label });
    const safeMod = String(moduleKey || "").replace(/[^a-zA-Z0-9_-]/g, "");
    const safeLabel = String(label || "今日點數").replace(/"/g, "&quot;");
    const safeExtra = String(extraClass || "").replace(/"/g, "&quot;");
    return `<span data-daily-cap-pill="${safeMod}" data-daily-cap-compact="${compact ? "1" : "0"}" data-daily-cap-label="${safeLabel}" data-daily-cap-extra="${safeExtra}" title="${info.title}" class="${info.className}${safeExtra ? ` ${safeExtra}` : ""}">${info.innerHTML}</span>`;
  }

  function evaluateQuizReward(moduleKey, correctCount, totalCount, options = {}) {
    const correct = Math.max(0, Number(correctCount) || 0);
    const total = Math.max(0, Number(totalCount) || 0);
    const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;

    let perCorrect = 1;
    let minAccuracy = 0;
    let dailyCap = 120;
    let rawPoints = 0;
    let passedAccuracy = true;

    if (moduleKey === "crossword") {
      const preset = ["easy", "medium", "hard"].includes(options.preset) ? options.preset : "medium";
      const fallbackPts = preset === "easy" ? 10 : preset === "hard" ? 30 : 20;
      perCorrect = Math.max(0, Math.floor(getRule(`crossword_${preset}_points`, fallbackPts)));
      minAccuracy = 100;
      dailyCap = Math.max(0, Math.floor(getRule("crossword_daily_cap", 90)));
      passedAccuracy = accuracy >= minAccuracy && correct > 0;
      rawPoints = passedAccuracy ? perCorrect : 0;
    } else {
      let rulePrefix = moduleKey;
      if (moduleKey === "reading") {
        const lvl = String(options.level || "lv1").trim().toLowerCase().replace("elem", "lv");
        rulePrefix = `reading_${/^lv[1-4]$/.test(lvl) ? lvl : "lv1"}`;
      }
      perCorrect = Math.max(0, Math.floor(getRule(`${rulePrefix}_per_correct`, 1)));
      minAccuracy = Math.max(0, Math.floor(getRule(`${rulePrefix}_min_accuracy`, 0)));
      dailyCap = Math.max(0, Math.floor(getRule(`${rulePrefix}_daily_cap`, 120)));
      passedAccuracy = accuracy >= minAccuracy;
      rawPoints = passedAccuracy ? Math.floor(correct * perCorrect) : 0;
    }

    const today = getTodayStr();
    const dailyRec = state.profile.dailyEarned?.date === today
      ? Math.floor(Number(state.profile.dailyEarned?.byModule?.[moduleKey] || 0))
      : 0;

    const remainingCap = Math.max(0, dailyCap - dailyRec);
    const grantedPoints = Math.floor(Math.min(rawPoints, remainingCap));
    const earnedTodayAfter = dailyRec + grantedPoints;

    return {
      accuracy,
      perCorrect,
      minAccuracy,
      dailyCap,
      alreadyEarnedToday: dailyRec,
      earnedTodayAfter,
      remainingAfter: Math.max(0, dailyCap - earnedTodayAfter),
      passedAccuracy,
      rawPoints,
      grantedPoints,
      capped: rawPoints > grantedPoints
    };
  }

  function refreshDOM() {
    const { userId, profile } = getState();
    const totalCards = Object.values(profile.cards || {}).reduce((sum, n) => sum + Number(n || 0), 0);
    const uniqueCards = Object.values(profile.cards || {}).filter((n) => Number(n || 0) > 0).length;

    const map = {
      "user.id": userId,
      "user.name": profile.name,
      "user.points": profile.points ?? 0,
      "user.totalCards": totalCards,
      "user.uniqueCards": uniqueCards,
      "user.totalPractice": profile.practiceStats?.totalCount || 0,
      "rule.gachaCost": getRule("gacha_pack_cost", 30)
    };

    document.querySelectorAll("[data-bind]").forEach((el) => {
      const key = el.getAttribute("data-bind");
      if (key in map) el.textContent = map[key];
    });

    document.querySelectorAll("[data-daily-cap-pill]").forEach((el) => {
      const mod = el.getAttribute("data-daily-cap-pill");
      if (!mod) return;
      const compact = el.getAttribute("data-daily-cap-compact") === "1";
      const label = el.getAttribute("data-daily-cap-label") || "今日點數";
      const extra = el.getAttribute("data-daily-cap-extra") || "";
      const info = formatDailyCapPill(mod, { compact, label });
      el.className = `${info.className}${extra ? ` ${extra}` : ""}`;
      el.title = info.title;
      el.innerHTML = info.innerHTML;
    });

    if (typeof window.__setTopBarStatus === "function") {
      window.__setTopBarStatus({
        id: userId,
        displayName: String(profile.name || "").trim() || (userId === "50TEST" ? "試用學員" : userId),
        avatarUrl: profile.avatarUrl || "",
        points: Number(profile.points ?? 0),
        uniqueCards,
        totalCards,
        practiceCount: Number(profile.practiceStats?.totalCount || 0)
      });
    }
  }

  function emit(eventName, payload = null) {
    const snapshot = getState();
    refreshDOM();
    listeners.forEach((cb) => {
      try {
        cb(eventName, snapshot, payload);
      } catch (err) {
        console.error("[UserStore] listener error:", err);
      }
    });
  }

  function attachGameRulesListener() {
    if (!dbRefFactory || !dbOps) return;
    if (typeof rulesFirebaseUnsub === "function") {
      rulesFirebaseUnsub();
      rulesFirebaseUnsub = null;
    }

    // 改為登入時單次讀取（once），避免長連線監聽耗用連線與重複流量
    const rulesRef = dbRefFactory("game_config/rules");
    dbOps.get(rulesRef).then((snapshot) => {
      if (!snapshot || !snapshot.exists()) return;
      const raw = snapshot.val() || {};
      const nextRules = { ...DEFAULT_RULES };

      Object.keys(raw).forEach((k) => {
        const item = raw[k];
        if (typeof item === "number" && !Number.isNaN(item)) {
          nextRules[k] = item;
        } else if (item && typeof item === "object") {
          if (typeof item.points === "number") nextRules[k] = item.points;
          if (typeof item.perCorrect === "number") nextRules[`${k}_per_correct`] = item.perCorrect;
          if (typeof item.minAccuracy === "number") nextRules[`${k}_min_accuracy`] = item.minAccuracy;
          if (typeof item.dailyCap === "number") nextRules[`${k}_daily_cap`] = item.dailyCap;
        }
      });

      gameRules = nextRules;
      try {
        localStorage.setItem(RULES_CACHE_KEY, JSON.stringify(gameRules));
      } catch {}
      emit("rules:updated", { rules: { ...gameRules } });
    }).catch(() => {});
  }

  async function syncCurrentUserWithFirebase() {
    const uid = state.userId;
    if (!dbRefFactory || !dbOps || isLocalOnlyUser(uid)) return getState();

    if (typeof activeFirebaseUnsub === "function") {
      activeFirebaseUnsub();
      activeFirebaseUnsub = null;
    }
    syncedUserId = uid;

    const userRef = dbRefFactory(`users/${uid}`);
    const licRef = dbRefFactory(`licenses/${uid}`);

    try {
      const [userSnap, licSnap] = await Promise.all([
        dbOps.get(userRef).catch(() => null),
        dbOps.get(licRef).catch(() => null)
      ]);

      const remoteUser = userSnap?.exists?.() ? userSnap.val() : null;
      const remoteLic = licSnap?.exists?.() ? licSnap.val() : null;
      const local = readFromLocal(uid) || defaultProfile(uid);

      const mergedBase = {
        ...local,
        ...(remoteLic ? {
          name: remoteLic.buyerNote || remoteLic.name || local.name,
          teamName: remoteLic.teamName || local.teamName,
          points: remoteUser?.points ?? remoteLic.initialPoints ?? remoteLic.points ?? local.points,
          checkinStreak: remoteUser?.checkinStreak ?? remoteLic.checkinStreak ?? local.checkinStreak
        } : {}),
        ...(remoteUser || {})
      };

      const normalized = normalizeProfile(uid, mergedBase);
      if ((local.updatedAt || 0) > (remoteUser?.updatedAt || 0) && remoteUser) {
        state.profile = normalizeProfile(uid, local);
        // 改用 update() 僅同步個人欄位，絕不覆蓋 users/{uid} 底下的熟練／錯題節點
        await dbOps.update(userRef, state.profile).catch(() => {});
      } else {
        state.profile = normalized;
        saveToLocal(uid, normalized);
        if (!remoteUser) {
          await dbOps.update(userRef, normalized).catch(() => {});
        }
      }
      emit("profile:synced");
    } catch (err) {
      console.warn("[UserStore] sync firebase failed:", err);
    }

    // 不再對整個 users/{uid} 掛 onValue 監聽，避免每答一題寫入 idiomMastery 就把整個 users/{uid} 推回下載
    return getState();
  }

  function initFirebase(config = {}) {
    if (config.compatDb) {
      const cdb = config.compatDb;
      dbRefFactory = (path) => cdb.ref(path);
      dbOps = {
        get: (r) => r.once("value"),
        set: (r, val) => r.set(val),
        update: (r, val) => r.update(val),
        onValue: (r, cb) => {
          const handler = (snap) => cb(snap);
          r.on("value", handler);
          return () => r.off("value", handler);
        }
      };
    } else {
      return Promise.resolve(getState());
    }

    attachGameRulesListener();
    return syncCurrentUserWithFirebase();
  }

  function persistProfile(nextProfile, eventName = "profile:updated") {
    const uid = state.userId;
    nextProfile.updatedAt = Date.now();
    state.profile = normalizeProfile(uid, nextProfile);
    saveToLocal(uid, state.profile);
    emit(eventName);

    if (dbRefFactory && dbOps && !isLocalOnlyUser(uid)) {
      const userRef = dbRefFactory(`users/${uid}`);
      const licRef = dbRefFactory(`licenses/${uid}`);
      return Promise.all([
        // 使用 update() 僅更新個人資料欄位，不覆寫 idiomMastery / idiomMasteryByLib / wrongBook
        dbOps.update(userRef, state.profile).catch((e) => console.warn("[UserStore] write users failed:", e)),
        dbOps.update(licRef, {
          points: state.profile.points,
          lastLoginDate: state.profile.lastCheckinDate || getTodayStr(),
          checkinStreak: state.profile.checkinStreak || 0
        }).catch(() => {})
      ]);
    }
    return Promise.resolve();
  }

  function updateProfile(mutator, eventName = "profile:updated") {
    updateQueue = updateQueue.then(async () => {
      const draft = structuredClone(state.profile);
      await mutator(draft);
      await persistProfile(draft, eventName);
      return getState();
    });
    return updateQueue;
  }

  function switchUser(newUserId) {
    const cleanId = String(newUserId || "50TEST")
      .trim()
      .toUpperCase()
      .replace(/[.#$\[\]\/]/g, "_");

    if (typeof activeFirebaseUnsub === "function") {
      activeFirebaseUnsub();
      activeFirebaseUnsub = null;
    }

    state.userId = cleanId || "50TEST";
    state.profile = readFromLocal(state.userId) || defaultProfile(state.userId);
    try {
      localStorage.setItem(ACTIVE_ID_KEY, state.userId);
      localStorage.setItem(LEGACY_KEY, state.userId);
    } catch {}
    emit("user:switched");

    if (dbRefFactory && dbOps && !isLocalOnlyUser(state.userId)) {
      return syncCurrentUserWithFirebase();
    }
    return Promise.resolve(getState());
  }

  function recordQuizSession(moduleKey, { correctCount = 0, totalCount = 0, level = "Lv1", preset } = {}) {
    const reward = evaluateQuizReward(moduleKey, correctCount, totalCount, { level, preset });
    const today = getTodayStr();

    const promise = updateProfile((p) => {
      p.points = Number(p.points || 0) + reward.grantedPoints;
      if (!p.dailyEarned || p.dailyEarned.date !== today) {
        p.dailyEarned = { date: today, byModule: {} };
      }
      p.dailyEarned.byModule[moduleKey] = Number(p.dailyEarned.byModule[moduleKey] || 0) + reward.grantedPoints;

      p.practiceStats = p.practiceStats || {};
      p.practiceStats[moduleKey] = Number(p.practiceStats[moduleKey] || 0) + 1;
      p.practiceStats.totalCount = Number(p.practiceStats.totalCount || 0) + 1;

      p.questionStats = p.questionStats || {};
      p.questionStats[moduleKey] = Number(p.questionStats[moduleKey] || 0) + Math.max(0, Number(totalCount) || 0);
    }, "quiz:recorded");

    try {
      window.LearningLog?.recordSession?.(moduleKey, {
        correctCount,
        totalCount,
        uid: state.userId
      });
    } catch {}

    try {
      window.GroupBridge?.onQuizRecorded?.({
        moduleKey,
        correctCount,
        totalCount,
        grantedPoints: reward.grantedPoints
      });
    } catch {}

    return promise.then(() => reward);
  }

  function setDefaultExpSource(expKey) {
    const safe = normalizeExpSource(expKey);
    return updateProfile((p) => {
      p.defaultExpSource = safe;
    }, "expSource:updated");
  }

  function setDefaultSentenceTier(tierKey) {
    const safe = normalizeSentenceTier(tierKey);
    return updateProfile((p) => {
      p.defaultSentenceTier = safe;
    }, "sentenceTier:updated");
  }

  function setTheme(themeId) {
    const safe = normalizeTheme(themeId);
    return updateProfile((p) => {
      p.theme = safe;
    }, "theme:updated");
  }

  function setFontScale(scale) {
    const safe = applyFontScaleToDocument(scale);
    try { localStorage.setItem(FONT_SCALE_KEY, safe); } catch {}
    return updateProfile((p) => {
      p.fontScale = safe;
    }, "fontScale:updated");
  }

  /**
   * 每日簽到（GEPT 累積日數計分：第 1 日 10 分、第 2 日 20 分...第 10 日 100 分，最多 100 分）
   */
  function performDailyCheckin() {
    const preview = getCheckinPreview();
    if (preview.already) {
      return Promise.resolve({
        ok: false,
        already: true,
        bonus: 0,
        streak: preview.currentStreak
      });
    }

    const { today, nextStreak, bonus } = preview;

    return updateProfile((p) => {
      p.lastCheckinDate = today;
      p.checkinStreak = nextStreak;
      p.points = Number(p.points || 0) + bonus;
      const dates = normalizeCheckinDates(p.checkinDates, today);
      if (!dates.includes(today)) dates.push(today);
      p.checkinDates = dates.sort();
    }, "checkin:done").then(() => ({
      ok: true,
      already: false,
      bonus,
      streak: nextStreak
    }));
  }

  function subscribe(cb) {
    if (typeof cb !== "function") return () => {};
    listeners.add(cb);
    return () => listeners.delete(cb);
  }

  return {
    initFirebase,
    getState,
    getTheme,
    getFontScale,
    getDefaultExpSource,
    getDefaultSentenceTier,
    getRule,
    getAllRules,
    getDailyModuleStatus,
    renderDailyCapPillHtml,
    getCheckinPreview,
    evaluateQuizReward,
    updateProfile,
    switchUser,
    recordQuizSession,
    setDefaultExpSource,
    setDefaultSentenceTier,
    setTheme,
    setFontScale,
    performDailyCheckin,
    refreshDOM,
    subscribe,
    getTodayStr,
    isLocalOnlyUser
  };
})();

if (typeof window !== "undefined") {
  window.UserStore = UserStore;
}
