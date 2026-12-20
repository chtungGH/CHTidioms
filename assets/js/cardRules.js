// assets/js/cardRules.js
// 玩轉 GEPT 英檢學院 — 卡牌季期輪替、節慶獨立池、第 13 張隱藏卡解鎖與加權抽卡共用引擎

export function getTaipeiDateKey(ts = Date.now()) {
  return new Date(Number(ts) + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function normalizePoolType(raw) {
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s || s === "season" || s === "常駐" || s === "當季" || s === "季期") return "season";
  if (s === "event" || s === "限定" || s === "節慶" || s === "活動" || s === "特別" || s === "特別活動" || s === "特殊節日") return "event";
  if (s === "gift" || s === "贈送" || s === "典藏" || s === "非賣" || s === "成就") return "gift";
  return "season";
}

function parseYmdToUtcMs(ymd) {
  const m = String(ymd || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function extractMmDd(dateStr) {
  const s = String(dateStr || "").trim();
  const full = s.match(/^\d{4}-(\d{2}-\d{2})$/);
  if (full) return full[1];
  const short = s.match(/^(\d{2}-\d{2})$/);
  if (short) return short[1];
  return "";
}

function isMmDdInRange(todayMmDd, startMmDd, endMmDd) {
  if (!startMmDd && !endMmDd) return true;
  if (startMmDd && !endMmDd) return todayMmDd >= startMmDd;
  if (!startMmDd && endMmDd) return todayMmDd <= endMmDd;
  if (startMmDd <= endMmDd) {
    return todayMmDd >= startMmDd && todayMmDd <= endMmDd;
  }
  // 跨年區間（例如 12-15 ~ 01-15）
  return todayMmDd >= startMmDd || todayMmDd <= endMmDd;
}

function isExactDateInRange(todayYmd, startStr, endStr) {
  const s = String(startStr || "").trim();
  const e = String(endStr || "").trim();
  if (!s && !e) return true;
  // 若填寫 MM-DD 短格式，直接走月日循環比對
  if ((s && /^\d{2}-\d{2}$/.test(s)) || (e && /^\d{2}-\d{2}$/.test(e))) {
    return isMmDdInRange(todayYmd.slice(5), extractMmDd(s), extractMmDd(e));
  }
  if (s && todayYmd < s) return false;
  if (e && todayYmd > e) return false;
  return true;
}

function computeDaysLeft(todayYmd, endStr, cyclicFallback = false) {
  const s = String(endStr || "").trim();
  if (!s) return null;
  const todayMs = parseYmdToUtcMs(todayYmd);
  if (todayMs === null) return null;

  let endMs = parseYmdToUtcMs(s);
  if (endMs === null || cyclicFallback) {
    const mmdd = extractMmDd(s);
    if (!mmdd) return null;
    const year = Number(todayYmd.slice(0, 4));
    endMs = parseYmdToUtcMs(`${year}-${mmdd}`);
    if (endMs !== null && endMs < todayMs) {
      endMs = parseYmdToUtcMs(`${year + 1}-${mmdd}`);
    }
  }
  if (endMs === null) return null;
  return Math.max(0, Math.floor((endMs - todayMs) / (24 * 60 * 60 * 1000)) + 1);
}

function naturalCardCompare(a, b) {
  const sa = Number(a?.sortOrder ?? 999999);
  const sb = Number(b?.sortOrder ?? 999999);
  if (sa !== sb) return sa - sb;
  return String(a?.id || "").localeCompare(String(b?.id || ""), undefined, { numeric: true });
}

/**
 * 將 cards_meta 與 game_config/card_sets 整合成排序完整的系列清單，並自動判定每套的隱藏卡（isSecret）
 */
export function buildSeriesCatalog(cardsMeta = {}, cardSetsMap = {}) {
  const setByCategory = new Map();
  Object.values(cardSetsMap || {}).forEach((s) => {
    if (!s || !s.category) return;
    setByCategory.set(String(s.category).trim(), {
      id: s.id || "",
      category: String(s.category).trim(),
      sortOrder: Number(s.sortOrder || 999),
      enabled: s.enabled !== false,
      packCost: Number(s.packCost || 140),
      packSize: Number(s.packSize || 3),
      cardBackUrl: String(s.cardBackUrl || "").trim(),
      description: String(s.description || "").trim(),
      poolType: normalizePoolType(s.poolType),
      seasonLabel: String(s.seasonLabel || "").trim(),
      seasonStart: String(s.seasonStart || "").trim(),
      seasonEnd: String(s.seasonEnd || "").trim()
    });
  });

  const cardsByCategory = new Map();
  Object.entries(cardsMeta || {}).forEach(([key, raw]) => {
    if (!raw || typeof raw !== "object") return;
    if (raw.enabled === false) return;
    const id = String(raw.id || key).trim();
    const category = String(raw.category || "未分類").trim();
    const card = {
      ...raw,
      id,
      category,
      name: String(raw.name || raw.cardname || id).trim(),
      rarity: String(raw.rarity || "N").trim().toUpperCase(),
      imageUrl: String(raw.imageUrl || "").trim(),
      description: String(raw.description || "").trim(),
      sortOrder: Number(raw.sortOrder || 0)
    };
    if (!cardsByCategory.has(category)) cardsByCategory.set(category, []);
    cardsByCategory.get(category).push(card);
  });

  const allCategories = new Set([...setByCategory.keys(), ...cardsByCategory.keys()]);
  const seriesList = [];

  allCategories.forEach((category) => {
    const cards = (cardsByCategory.get(category) || []).sort(naturalCardCompare);
    if (cards.length === 0) return;

    const setMeta = setByCategory.get(category) || {
      id: `AUTO_${category}`,
      category,
      sortOrder: 999,
      enabled: true,
      packCost: 140,
      packSize: 3,
      cardBackUrl: "",
      description: "",
      poolType: "season",
      seasonLabel: "",
      seasonStart: "",
      seasonEnd: ""
    };

    const hasExplicitSecret = cards.some((c) => c.rarity === "SP" || c.isSecret === true);
    const enrichedCards = cards.map((c, idx) => {
      // 顯式標記 SP / isSecret，或該系列滿 13 張時的最後第 13 張自動視為隱藏卡
      const auto13th = !hasExplicitSecret && cards.length >= 13 && idx === cards.length - 1;
      const isSecret = c.rarity === "SP" || c.isSecret === true || auto13th;
      return {
        ...c,
        indexInSeries: idx + 1,
        isSecret
      };
    });

    const regularCards = enrichedCards.filter((c) => !c.isSecret);
    const secretCards = enrichedCards.filter((c) => c.isSecret);

    seriesList.push({
      ...setMeta,
      cards: enrichedCards,
      regularCards,
      secretCards,
      totalCount: enrichedCards.length
    });
  });

  seriesList.sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.category.localeCompare(b.category, "zh-Hant");
  });

  return seriesList;
}

/**
 * 判斷單一卡牌 ID 是否為隱藏卡（供共學交換鎖定、回收與圖鑑共用）
 */
export function buildSecretCardIdSet(cardsMeta = {}, cardSetsMap = {}) {
  const seriesList = buildSeriesCatalog(cardsMeta, cardSetsMap);
  const set = new Set();
  seriesList.forEach((series) => {
    series.secretCards.forEach((c) => set.add(c.id));
  });
  return set;
}

export function isSecretCardId(cardId, cardsMeta = {}, cardSetsMap = {}) {
  if (!cardId) return false;
  const raw = cardsMeta?.[cardId];
  if (raw && (String(raw.rarity || "").trim().toUpperCase() === "SP" || raw.isSecret === true)) {
    return true;
  }
  const secretSet = buildSecretCardIdSet(cardsMeta, cardSetsMap);
  return secretSet.has(String(cardId).trim());
}

/**
 * 依今日台灣日期評估各系列的開池狀態：
 * - activeSeasonSeries：當季常駐混池系列（含防跨年開天窗 MM-DD 自動循環接力）
 * - activeEventSeries：目前檔期內的節慶限定獨立系列（如聖誕佳節）
 * - archivedSeries：休季／未開放抽卡的系列（已擁有的卡片永久保留且一般卡可交換）
 * - giftSeries：純活動贈送系列
 */
export function evaluateSeasonPools(seriesList = [], todayYmd = getTaipeiDateKey()) {
  const seasonCandidates = seriesList.filter((s) => s.poolType === "season" && s.enabled);
  const eventCandidates = seriesList.filter((s) => s.poolType === "event" && s.enabled);

  // 1. 常駐混池：先做精準年份日期比對
  let activeSeason = seasonCandidates.filter((s) =>
    isExactDateInRange(todayYmd, s.seasonStart, s.seasonEnd)
  );
  let usedCyclicSeason = false;

  // 若跨年導致精準年份找不到任何當季池，自動退回 MM-DD 循環接力，永不開天窗
  if (activeSeason.length === 0 && seasonCandidates.length > 0) {
    const todayMmDd = todayYmd.slice(5);
    activeSeason = seasonCandidates.filter((s) =>
      isMmDdInRange(todayMmDd, extractMmDd(s.seasonStart), extractMmDd(s.seasonEnd))
    );
    usedCyclicSeason = activeSeason.length > 0;
  }
  if (activeSeason.length === 0 && seasonCandidates.length > 0) {
    activeSeason = [...seasonCandidates];
  }

  // 2. 節慶限定獨立池：先做精準日期比對；若沒命中但有填 MM-DD 也支援，若跨年無活動則自動退回 MM-DD 判斷
  let activeEvents = eventCandidates.filter((s) =>
    isExactDateInRange(todayYmd, s.seasonStart, s.seasonEnd)
  );
  let usedCyclicEvent = false;
  if (activeEvents.length === 0 && eventCandidates.length > 0) {
    const todayYear = Number(todayYmd.slice(0, 4));
    const hasFutureOrCurrentYearEvents = eventCandidates.some((s) => {
      const m = String(s.seasonStart || s.seasonEnd || "").match(/^(\d{4})-/);
      return m && Number(m[1]) >= todayYear;
    });
    if (!hasFutureOrCurrentYearEvents) {
      const todayMmDd = todayYmd.slice(5);
      activeEvents = eventCandidates.filter((s) =>
        isMmDdInRange(todayMmDd, extractMmDd(s.seasonStart), extractMmDd(s.seasonEnd))
      );
      usedCyclicEvent = activeEvents.length > 0;
    }
  }

  const activeSeasonCatSet = new Set(activeSeason.map((s) => s.category));
  const activeEventCatSet = new Set(activeEvents.map((s) => s.category));

  const annotatedSeason = activeSeason.map((s) => ({
    ...s,
    poolStatus: "active_season",
    daysLeft: computeDaysLeft(todayYmd, s.seasonEnd, usedCyclicSeason)
  }));

  const annotatedEvents = activeEvents.map((s) => ({
    ...s,
    poolStatus: "active_event",
    daysLeft: computeDaysLeft(todayYmd, s.seasonEnd, usedCyclicEvent)
  }));

  const archived = seriesList
    .filter((s) => !activeSeasonCatSet.has(s.category) && !activeEventCatSet.has(s.category) && s.poolType !== "gift")
    .map((s) => ({ ...s, poolStatus: "archived", daysLeft: null }));

  const gift = seriesList
    .filter((s) => s.poolType === "gift")
    .map((s) => ({ ...s, poolStatus: "gift", daysLeft: null }));

  // 彙整當季標籤與剩餘天數
  const seasonLabels = Array.from(new Set(annotatedSeason.map((s) => s.seasonLabel).filter(Boolean)));
  const seasonDaysList = annotatedSeason.map((s) => s.daysLeft).filter((d) => typeof d === "number");
  const seasonDaysLeft = seasonDaysList.length > 0 ? Math.min(...seasonDaysList) : null;

  // 將非當季常駐系列依 seasonLabel 分組成「過往季別返場混池」（做法 1：整季 6～7 套混抽，絕不指定單一系列）
  const archiveSeasonGroupMap = new Map();
  archived
    .filter((s) => s.poolType === "season" && s.enabled !== false)
    .forEach((s) => {
      const label = s.seasonLabel || "經典返場";
      if (!archiveSeasonGroupMap.has(label)) {
        archiveSeasonGroupMap.set(label, { seasonLabel: label, minSort: s.sortOrder, series: [] });
      }
      const g = archiveSeasonGroupMap.get(label);
      g.minSort = Math.min(g.minSort, s.sortOrder);
      g.series.push(s);
    });
  const archiveSeasonGroups = Array.from(archiveSeasonGroupMap.values()).sort((a, b) => a.minSort - b.minSort);

  return {
    todayYmd,
    usedCyclicSeason,
    seasonLabel: seasonLabels.join(" / ") || "當季精選",
    seasonDaysLeft,
    activeSeasonSeries: annotatedSeason,
    activeEventSeries: annotatedEvents,
    archivedSeries: archived,
    archiveSeasonGroups,
    giftSeries: gift
  };
}

/**
 * 計算玩家在單一系列的收集與隱藏卡解鎖進度
 */
export function getSeriesProgress(series, userCards = {}, unlockNeedRule = 12) {
  const regularTotal = series.regularCards.length;
  const secretTotal = series.secretCards.length;
  const ownedRegular = series.regularCards.filter((c) => Number(userCards[c.id] || 0) > 0).length;
  const ownedSecret = series.secretCards.filter((c) => Number(userCards[c.id] || 0) > 0).length;
  const requiredToUnlock = Math.min(Math.max(1, Number(unlockNeedRule || 12)), Math.max(1, regularTotal));
  const secretUnlocked = secretTotal > 0 && ownedRegular >= requiredToUnlock;
  const allSecretOwned = secretTotal > 0 && ownedSecret >= secretTotal;
  const totalOwned = ownedRegular + ownedSecret;
  const totalCards = regularTotal + secretTotal;
  return {
    regularTotal,
    secretTotal,
    ownedRegular,
    ownedSecret,
    requiredToUnlock,
    secretUnlocked,
    allSecretOwned,
    totalOwned,
    totalCards,
    isCompleted: totalCards > 0 && totalOwned >= totalCards
  };
}

/**
 * 依目標池（當季常駐混池 或 指定節慶獨立池）建立加權抽卡候選清單：
 * - 一般卡權重 = 1
 * - 隱藏卡：必須已集滿該系列前 12 張（secretUnlocked）且玩家尚未擁有（count === 0），才以 secretWeight (5x) 放入池中；已擁有者絕不重複抽到！
 */
export function buildWeightedDrawPool({
  mode = "season",
  eventCategory = "",
  archiveSeasonLabel = "",
  pools,
  userCards = {},
  unlockNeed = 12,
  secretWeight = 5
}) {
  let targetSeries = [];
  if (mode === "event") {
    targetSeries = (pools.activeEventSeries || []).filter((s) => s.category === eventCategory);
  } else if (mode === "archive_season") {
    // 做法 1：整季返場混池（該過往季別的全部常駐系列混抽，絕不指定單一系列）
    const grp = (pools.archiveSeasonGroups || []).find((g) => g.seasonLabel === archiveSeasonLabel);
    targetSeries = grp ? grp.series : [];
  } else {
    targetSeries = pools.activeSeasonSeries || [];
  }

  const entries = [];
  const unlockedSecretCards = [];

  targetSeries.forEach((series) => {
    series.regularCards.forEach((card) => {
      entries.push({ card, weight: 1, isSecret: false });
    });

    const prog = getSeriesProgress(series, userCards, unlockNeed);
    if (prog.secretUnlocked) {
      series.secretCards.forEach((sc) => {
        const alreadyOwned = Number(userCards[sc.id] || 0) > 0;
        if (!alreadyOwned) {
          entries.push({ card: sc, weight: Math.max(1, Number(secretWeight || 5)), isSecret: true });
          unlockedSecretCards.push(sc);
        }
      });
    }
  });

  const totalWeight = entries.reduce((sum, e) => sum + e.weight, 0);
  return {
    entries,
    totalWeight,
    targetSeries,
    unlockedSecretCards
  };
}

/**
 * 加權隨機抽卡（支援「1 包 3 張包內不重複」，以及隱藏卡絕不重複抽到）
 */
export function drawWeightedCards(weightedPool, count = 1, { noDuplicateInPack = true } = {}) {
  const candidates = (weightedPool?.entries || []).map((e) => ({ ...e }));
  const result = [];
  const targetCount = Math.max(1, Number(count || 1));

  for (let i = 0; i < targetCount; i++) {
    if (candidates.length === 0) break;
    const totalW = candidates.reduce((sum, e) => sum + e.weight, 0);
    if (totalW <= 0) break;

    let r = Math.random() * totalW;
    let pickedIdx = candidates.length - 1;
    for (let j = 0; j < candidates.length; j++) {
      r -= candidates[j].weight;
      if (r <= 0) {
        pickedIdx = j;
        break;
      }
    }

    const picked = candidates[pickedIdx];
    result.push(picked.card);

    // 包內不重複，或抽到隱藏卡後立即移出避免同包重複中
    if (noDuplicateInPack || picked.isSecret) {
      candidates.splice(pickedIdx, 1);
    }
  }

  return result;
}
