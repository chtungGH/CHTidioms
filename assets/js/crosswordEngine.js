// assets/js/crosswordEngine.js
// 成語縱橫填字（Crossword）高密度自動盤面生成引擎
// 支援三段固定棋盤規格：7x7（最多 7 則）、8x8（最多 10 則）、9x9（最多 13 則）
// 全程由程式即時從成語庫隨機挑選並動態演算交叉盤面

export const CROSSWORD_PRESETS = {
  easy: {
    key: "easy",
    label: "入門盤（7×7）",
    size: 7,
    targetWords: 7,
    minWords: 4,
    blankRatio: 0.50,
    decoyCount: 6,
    minTilePool: 14,
    desc: "最多 7 則成語交錯、+6 干擾字塊"
  },
  medium: {
    key: "medium",
    label: "標準盤（8×8）",
    size: 8,
    targetWords: 10,
    minWords: 6,
    blankRatio: 0.62,
    decoyCount: 10,
    minTilePool: 22,
    desc: "最多 10 則成語交錯、+10 干擾字塊"
  },
  hard: {
    key: "hard",
    label: "大師盤（9×9）",
    size: 9,
    targetWords: 13,
    minWords: 8,
    blankRatio: 0.74,
    decoyCount: 14,
    minTilePool: 30,
    desc: "最多 13 則成語交錯、+14 干擾字塊挑戰"
  }
};

// 高迷惑度常見成語用字備援池（當題庫剩餘字數不足時補齊干擾字塊）
const COMMON_IDIOM_DECOYS = [
  "一", "二", "三", "四", "五", "百", "千", "萬", "心", "意",
  "天", "地", "山", "水", "風", "雲", "手", "足", "口", "目",
  "明", "白", "大", "小", "高", "遠", "長", "短", "無", "有",
  "不", "自", "如", "生", "人", "事", "正", "直", "清", "和",
  "道", "德", "仁", "義", "文", "武", "龍", "虎", "金", "玉"
];

function canPlaceWord(grid, size, wordChars, row, col, dir) {
  const dr = dir === "V" ? 1 : 0;
  const dc = dir === "H" ? 1 : 0;

  const endR = row + dr * 3;
  const endC = col + dc * 3;
  if (row < 0 || col < 0 || endR >= size || endC >= size) return { ok: false, intersections: 0 };

  // 起點前一格與終點後一格必須為空（防止黏成五字以上）
  const beforeR = row - dr;
  const beforeC = col - dc;
  if (beforeR >= 0 && beforeC >= 0 && grid[beforeR][beforeC]) return { ok: false, intersections: 0 };

  const afterR = endR + dr;
  const afterC = endC + dc;
  if (afterR < size && afterC < size && grid[afterR][afterC]) return { ok: false, intersections: 0 };

  let intersections = 0;

  for (let i = 0; i < 4; i++) {
    const r = row + dr * i;
    const c = col + dc * i;
    const ch = wordChars[i];
    const existing = grid[r][c];

    if (existing) {
      if (existing.ch !== ch) return { ok: false, intersections: 0 };
      if (dir === "H" && existing.acrossId !== null) return { ok: false, intersections: 0 };
      if (dir === "V" && existing.downId !== null) return { ok: false, intersections: 0 };
      intersections++;
    } else {
      // 垂直於本方向的兩側鄰格必須皆為空，避免平行緊貼出亂碼
      const side1R = r - dc;
      const side1C = c - dr;
      const side2R = r + dc;
      const side2C = c + dr;
      if (side1R >= 0 && side1C >= 0 && side1R < size && side1C < size && grid[side1R][side1C]) {
        return { ok: false, intersections: 0 };
      }
      if (side2R >= 0 && side2C >= 0 && side2R < size && side2C < size && grid[side2R][side2C]) {
        return { ok: false, intersections: 0 };
      }
    }
  }

  return { ok: true, intersections };
}

function commitWord(grid, entry, wordId) {
  const dr = entry.dir === "V" ? 1 : 0;
  const dc = entry.dir === "H" ? 1 : 0;
  const chars = [...entry.item.Cidioms];

  for (let i = 0; i < 4; i++) {
    const r = entry.row + dr * i;
    const c = entry.col + dc * i;
    if (!grid[r][c]) {
      grid[r][c] = {
        r,
        c,
        ch: chars[i],
        acrossId: null,
        downId: null,
        isBlank: false,
        userChar: "",
        tileId: null,
        locked: false,
        revealed: false
      };
    }
    if (entry.dir === "H") grid[r][c].acrossId = wordId;
    else grid[r][c].downId = wordId;
  }
}

const RECENT_HISTORY_STORAGE_KEY = "chtidiom_cw_recent_keys";
const MAX_RECENT_HISTORY = 80;
let recentIdiomQueue = [];

try {
  const saved = sessionStorage.getItem(RECENT_HISTORY_STORAGE_KEY);
  if (saved) {
    const parsed = JSON.parse(saved);
    if (Array.isArray(parsed)) recentIdiomQueue = parsed.slice(-MAX_RECENT_HISTORY);
  }
} catch {}

function recordRecentIdioms(keys = []) {
  if (!Array.isArray(keys) || keys.length === 0) return;
  const incoming = new Set(keys.filter(Boolean));
  recentIdiomQueue = [
    ...recentIdiomQueue.filter((k) => !incoming.has(k)),
    ...incoming
  ].slice(-MAX_RECENT_HISTORY);
  try {
    sessionStorage.setItem(RECENT_HISTORY_STORAGE_KEY, JSON.stringify(recentIdiomQueue));
  } catch {}
}

function getRecentCooldownSet(poolSize) {
  if (poolSize <= 10 || recentIdiomQueue.length === 0) return new Set();
  const maxKeep = poolSize <= 60
    ? Math.min(22, Math.floor(poolSize * 0.45))
    : Math.min(MAX_RECENT_HISTORY, Math.floor(poolSize * 0.5));
  return new Set(recentIdiomQueue.slice(-maxKeep));
}

function shuffleCopy(arr) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function tryBuildOnce(fourCharPool, preset, charFreq, byChar, recentSet, seedPool) {
  const size = preset.size;
  const grid = Array.from({ length: size }, () => Array(size).fill(null));
  const placed = [];
  const usedKeys = new Set();

  // 挑選第 1 則起手成語：從全庫「具可交叉字且近期未出過」的廣大候選池均勻隨機抽選（不再鎖死前 18 名高頻字）
  const first = seedPool[Math.floor(Math.random() * seedPool.length)]
    || fourCharPool[Math.floor(Math.random() * fourCharPool.length)];
  if (!first) return null;

  const firstDir = Math.random() < 0.5 ? "H" : "V";
  const mid = Math.floor(size / 2);
  const startRow = firstDir === "H" ? Math.max(1, Math.min(size - 2, mid + Math.floor(Math.random() * 3) - 1)) : Math.max(0, Math.floor((size - 4) / 2));
  const startCol = firstDir === "V" ? Math.max(1, Math.min(size - 2, mid + Math.floor(Math.random() * 3) - 1)) : Math.max(0, Math.floor((size - 4) / 2));

  const firstEntry = { id: 0, item: first, row: startRow, col: startCol, dir: firstDir, solved: false };
  commitWord(grid, firstEntry, 0);
  placed.push(firstEntry);
  usedKeys.add(first._idKey);

  let totalIntersections = 0;
  let freshCount = recentSet.has(first._idKey) ? 0 : 1;
  let attempts = 0;

  while (placed.length < preset.targetWords && attempts < 260) {
    attempts++;

    const occupied = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (grid[r][c]) occupied.push(grid[r][c]);
      }
    }
    const shuffledOccupied = shuffleCopy(occupied);

    // 本步驟收集多個合法放置方案：優先選「近期未出過」＋「多重交叉 (intersections >= 2)」＋ 均衡探索不同字根
    let bestMove = null;

    for (const cell of shuffledOccupied) {
      const desiredDirs = [];
      if (cell.acrossId === null) desiredDirs.push("H");
      if (cell.downId === null) desiredDirs.push("V");
      if (desiredDirs.length === 0) continue;

      const allCandidates = (byChar.get(cell.ch) || []).filter((it) => !usedKeys.has(it._idKey));
      if (allCandidates.length === 0) continue;

      // 優先抽近期未出現過的新鮮成語，不足時才補入近期成語避免卡盤
      const freshCands = allCandidates.filter((it) => !recentSet.has(it._idKey));
      const staleCands = allCandidates.filter((it) => recentSet.has(it._idKey));
      const sample = [
        ...shuffleCopy(freshCands).slice(0, 36),
        ...(freshCands.length < 12 ? shuffleCopy(staleCands).slice(0, 12) : [])
      ];

      for (const cand of sample) {
        const chars = [...cand.Cidioms];
        const isFresh = !recentSet.has(cand._idKey);
        for (let charIdx = 0; charIdx < 4; charIdx++) {
          if (chars[charIdx] !== cell.ch) continue;
          for (const dir of desiredDirs) {
            const row = dir === "V" ? cell.r - charIdx : cell.r;
            const col = dir === "H" ? cell.c - charIdx : cell.c;
            const check = canPlaceWord(grid, size, chars, row, col, dir);
            if (check.ok && check.intersections >= 1) {
              // 僅給予溫和的「可交叉字數」微加分，不再讓一／不／無等超高頻字壟斷盤面
              const linkableChars = chars.reduce((acc, ch) => acc + ((charFreq.get(ch) || 1) >= 2 ? 1 : 0), 0);
              const freshBonus = isFresh ? 8 : 0;
              const moveScore = check.intersections * 10 + freshBonus + linkableChars * 0.25 + Math.random() * 4.5;
              if (!bestMove || moveScore > bestMove.score) {
                bestMove = { cand, row, col, dir, intersections: check.intersections, isFresh, score: moveScore };
              }
            }
          }
        }
      }

      // 若已找到「新鮮＋雙交叉」超優質放法直接採用，加速出盤
      if (bestMove && bestMove.isFresh && bestMove.intersections >= 2) break;
    }

    if (!bestMove) break;

    const id = placed.length;
    const entry = { id, item: bestMove.cand, row: bestMove.row, col: bestMove.col, dir: bestMove.dir, solved: false };
    commitWord(grid, entry, id);
    placed.push(entry);
    usedKeys.add(bestMove.cand._idKey);
    totalIntersections += bestMove.intersections;
    if (bestMove.isFresh) freshCount++;
  }

  return { grid, placed, size, totalIntersections, freshCount };
}

function recenterBoard(result) {
  const { grid, placed, size } = result;
  let minR = size, maxR = -1, minC = size, maxC = -1;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c]) {
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      }
    }
  }
  if (maxR < 0) return result;

  const usedH = maxR - minR + 1;
  const usedW = maxC - minC + 1;
  const offR = Math.floor((size - usedH) / 2) - minR;
  const offC = Math.floor((size - usedW) / 2) - minC;

  if (offR === 0 && offC === 0) return result;

  const newGrid = Array.from({ length: size }, () => Array(size).fill(null));
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const cell = grid[r][c];
      if (!cell) continue;
      const nr = r + offR;
      const nc = c + offC;
      newGrid[nr][nc] = { ...cell, r: nr, c: nc };
    }
  }

  const newPlaced = placed.map((p) => ({
    ...p,
    row: p.row + offR,
    col: p.col + offC
  }));

  return { ...result, grid: newGrid, placed: newPlaced };
}

/**
 * 即時隨機生成可玩的成語縱橫填字盤面（含挖空與充足候選干擾字塊池）
 */
export function generateCrosswordPuzzle(idiomList = [], presetKey = "medium") {
  const preset = CROSSWORD_PRESETS[presetKey] || CROSSWORD_PRESETS.medium;
  const fourCharPool = idiomList.filter((it) => it?.Cidioms && [...it.Cidioms].length === 4);
  if (fourCharPool.length < 2) return null;

  // 統計字頻與建立「字 -> 成語清單」反查表（只需建一次供 40 輪重試共用，極快）
  const charFreq = new Map();
  const byChar = new Map();
  fourCharPool.forEach((it) => {
    const uniq = new Set([...it.Cidioms]);
    uniq.forEach((ch) => {
      charFreq.set(ch, (charFreq.get(ch) || 0) + 1);
      if (!byChar.has(ch)) byChar.set(ch, []);
      byChar.get(ch).push(it);
    });
  });

  const recentSet = getRecentCooldownSet(fourCharPool.length);

  // 建立廣大起手候選池：優先「近期未出過且至少含 2 個可交叉字」的成語（涵蓋絕大多數題庫，避免只鎖高頻前幾名）
  const hasTwoLinkable = (it) => {
    let cnt = 0;
    for (const ch of new Set([...it.Cidioms])) {
      if ((charFreq.get(ch) || 0) >= 2) cnt++;
    }
    return cnt >= 2;
  };
  const hasOneLinkable = (it) => [...it.Cidioms].some((ch) => (charFreq.get(ch) || 0) >= 2);

  let seedPool = fourCharPool.filter((it) => !recentSet.has(it._idKey) && hasTwoLinkable(it));
  if (seedPool.length < 8) {
    seedPool = fourCharPool.filter((it) => !recentSet.has(it._idKey) && hasOneLinkable(it));
  }
  if (seedPool.length < 4) {
    seedPool = fourCharPool.filter(hasTwoLinkable);
  }
  if (seedPool.length === 0) {
    seedPool = fourCharPool;
  }

  // 最多跑 40 次隨機種子，挑出成語數最多、新鮮度最高且交叉豐富的盤面
  let best = null;
  for (let round = 0; round < 40; round++) {
    const attempt = tryBuildOnce(fourCharPool, preset, charFreq, byChar, recentSet, seedPool);
    if (!attempt) continue;
    const isBetter =
      !best ||
      attempt.placed.length > best.placed.length ||
      (attempt.placed.length === best.placed.length && attempt.freshCount > best.freshCount) ||
      (attempt.placed.length === best.placed.length &&
        attempt.freshCount === best.freshCount &&
        attempt.totalIntersections > best.totalIntersections);
    if (isBetter) {
      best = attempt;
    }
    if (
      best.placed.length >= preset.targetWords &&
      best.freshCount >= preset.targetWords &&
      best.totalIntersections >= preset.targetWords
    ) {
      break;
    }
  }

  if (!best || best.placed.length < 2) return null;

  // 記錄本盤出現過的成語，下一盤／換新局優先避開
  recordRecentIdioms(best.placed.map((p) => p.item._idKey));

  const centered = recenterBoard(best);
  const { grid, placed, size } = centered;

  const allCells = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c]) allCells.push(grid[r][c]);
    }
  }

  const getWordCells = (w) => {
    const dr = w.dir === "V" ? 1 : 0;
    const dc = w.dir === "H" ? 1 : 0;
    return [0, 1, 2, 3].map((i) => grid[w.row + dr * i][w.col + dc * i]);
  };

  // 先確保每則成語至少有 1 個空格
  placed.forEach((w) => {
    const cells = getWordCells(w);
    if (!cells.some((c) => c.isBlank)) {
      const pick = cells[Math.floor(Math.random() * cells.length)];
      pick.isBlank = true;
    }
  });

  // 依難度比例繼續挖空，同時確保每則成語至少留有錨點提示字
  const targetBlankCount = Math.max(placed.length, Math.round(allCells.length * preset.blankRatio));
  const minCluesPerWord = preset.key === "easy" ? 2 : 1;
  const shuffledCells = [...allCells].sort(() => Math.random() - 0.5);
  let currentBlanks = allCells.filter((c) => c.isBlank).length;

  for (const cell of shuffledCells) {
    if (currentBlanks >= targetBlankCount) break;
    if (cell.isBlank) continue;

    const relatedIds = [cell.acrossId, cell.downId].filter((id) => id !== null);
    const safeToBlank = relatedIds.every((id) => {
      const wCells = getWordCells(placed[id]);
      const clueCountAfter = wCells.filter((c) => !c.isBlank && c !== cell).length;
      return clueCountAfter >= minCluesPerWord;
    });

    if (safeToBlank) {
      cell.isBlank = true;
      currentBlanks++;
    }
  }

  // 非空格預設已填且鎖定
  allCells.forEach((c) => {
    if (!c.isBlank) {
      c.userChar = c.ch;
      c.locked = true;
    }
  });

  // 建立下方候選字塊池（全部空格正解字 + 充足干擾字塊，提升辨別挑戰性）
  const tiles = [];
  const answerChars = allCells.filter((c) => c.isBlank).map((c) => c.ch);
  answerChars.forEach((ch, idx) => {
    tiles.push({ id: `t_${idx}`, ch, used: false, isDecoy: false });
  });

  const targetDecoyCount = Math.max(preset.decoyCount, (preset.minTilePool || 0) - tiles.length);
  if (targetDecoyCount > 0) {
    const usedWordKeys = new Set(placed.map((p) => p.item._idKey));
    const decoyPool = fourCharPool
      .filter((it) => !usedWordKeys.has(it._idKey))
      .sort(() => Math.random() - 0.5);

    const existingDecoys = new Set(answerChars);
    let added = 0;

    // 先從同題庫未上盤的成語中抽干擾漢字
    for (const d of decoyPool) {
      if (added >= targetDecoyCount) break;
      const dChars = [...d.Cidioms].sort(() => Math.random() - 0.5);
      for (const ch of dChars) {
        if (added >= targetDecoyCount) break;
        if (!existingDecoys.has(ch)) {
          tiles.push({ id: `d_${added}`, ch, used: false, isDecoy: true });
          existingDecoys.add(ch);
          added++;
        }
      }
    }

    // 若題庫較小仍不足目標干擾字數，從常見成語字備援池補齊
    const fallbackDecoys = [...COMMON_IDIOM_DECOYS].sort(() => Math.random() - 0.5);
    for (const ch of fallbackDecoys) {
      if (added >= targetDecoyCount) break;
      if (!existingDecoys.has(ch)) {
        tiles.push({ id: `d_${added}`, ch, used: false, isDecoy: true });
        existingDecoys.add(ch);
        added++;
      }
    }
  }

  tiles.sort(() => Math.random() - 0.5);

  return {
    preset,
    size,
    grid,
    placed,
    tiles,
    totalBlanks: answerChars.length
  };
}
