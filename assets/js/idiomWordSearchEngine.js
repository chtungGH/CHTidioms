// assets/js/idiomWordSearchEngine.js
// 成語文豪學院 — 共學小組「情境例句克漏字 × 漢字字海尋寶」盤面生成與 8 方向磁吸引擎

import { getSentencesByTier, resolveIdiomExplanation } from "./firebaseConfig.js";

export const IDIOM_WS_PRESETS = {
  easy: {
    key: "easy",
    label: "入門字海（8×8）",
    size: 8,
    targetWords: 6,
    minWords: 4,
    desc: "6 則情境例句・8×8 漢字字海"
  },
  medium: {
    key: "medium",
    label: "標準字海（10×10）",
    size: 10,
    targetWords: 8,
    minWords: 5,
    desc: "8 則情境例句・10×10 漢字字海"
  },
  hard: {
    key: "hard",
    label: "大師字海（12×12）",
    size: 12,
    targetWords: 10,
    minWords: 6,
    desc: "10 則情境例句・12×12 漢字字海"
  }
};

const COMMON_HANZI_DECOYS = [
  "一", "二", "三", "四", "五", "百", "千", "萬", "心", "意",
  "天", "地", "山", "水", "風", "雲", "手", "足", "口", "目",
  "明", "白", "大", "小", "高", "遠", "長", "短", "無", "有",
  "不", "自", "如", "生", "人", "事", "正", "直", "清", "和",
  "道", "德", "仁", "義", "文", "武", "龍", "虎", "金", "玉",
  "春", "夏", "秋", "冬", "花", "月", "日", "星", "光", "影"
];

const DIRECTIONS = [
  [0, 1],   // 右
  [1, 0],   // 下
  [1, 1],   // 右下
  [1, -1],  // 左下
  [0, -1],  // 左
  [-1, 0],  // 上
  [-1, -1], // 左上
  [-1, 1]   // 右上
];

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function buildIdiomClozePrompt(item, sentenceTier = "low") {
  const idiom = String(item?.Cidioms || "").trim();
  const res = getSentencesByTier(item, sentenceTier);
  const exactList = (res.list || []).filter((s) => s && idiom && s.includes(idiom));
  let rawSentence = exactList.length > 0
    ? exactList[Math.floor(Math.random() * exactList.length)]
    : "";

  // 若指定等級沒有包含該成語的例句，再依序試其他等級
  if (!rawSentence) {
    for (const t of ["low", "mid", "edu"]) {
      const r2 = getSentencesByTier(item, t);
      const hit = (r2.list || []).find((s) => s && idiom && s.includes(idiom));
      if (hit) {
        rawSentence = hit;
        break;
      }
    }
  }

  let clozeText = "";
  let hasSentence = false;
  const meaningText = resolveIdiomExplanation(item, "exp1")?.text || "";
  if (rawSentence && idiom) {
    clozeText = rawSentence.split(idiom).join("（ ＿＿＿＿ ）");
    hasSentence = true;
  } else {
    clozeText = meaningText ? `【釋義提示】${meaningText}` : "請從字海找出正確成語";
  }

  return {
    clozeText,
    hasSentence,
    meaningHint: meaningText
  };
}

/**
 * 將 (sr,sc) 到 (er,ec) 磁吸成最近的 8 方向直線格子座標陣列
 */
export function snapLineBetween(sr, sc, er, ec) {
  const drRaw = er - sr;
  const dcRaw = ec - sc;
  if (drRaw === 0 && dcRaw === 0) return [{ r: sr, c: sc }];

  const absR = Math.abs(drRaw);
  const absC = Math.abs(dcRaw);

  let dr = 0;
  let dc = 0;
  let steps = 0;

  // 若接近水平、垂直或 45 度斜線，則磁吸到該方向
  if (absR === 0 || absC / absR >= 2.2) {
    dr = 0;
    dc = Math.sign(dcRaw);
    steps = absC;
  } else if (absC === 0 || absR / absC >= 2.2) {
    dr = Math.sign(drRaw);
    dc = 0;
    steps = absR;
  } else {
    dr = Math.sign(drRaw);
    dc = Math.sign(dcRaw);
    steps = Math.max(absR, absC);
  }

  const cells = [];
  for (let i = 0; i <= steps; i++) {
    cells.push({ r: sr + dr * i, c: sc + dc * i });
  }
  return cells;
}

/**
 * 生成情境例句克漏字 × 漢字字海盤面
 */
export function generateIdiomWordSearchPuzzle(idiomList = [], presetKey = "medium", sentenceTier = "low") {
  const preset = IDIOM_WS_PRESETS[presetKey] || IDIOM_WS_PRESETS.medium;
  const size = preset.size;

  const candidates = shuffle(
    (idiomList || []).filter((item) => {
      const chars = [...String(item?.Cidioms || "").trim()];
      return chars.length === 4;
    })
  );

  // 優先挑選有情境例句的成語
  const withSentence = [];
  const withoutSentence = [];
  candidates.forEach((item) => {
    const prompt = buildIdiomClozePrompt(item, sentenceTier);
    if (prompt.hasSentence) withSentence.push({ item, prompt });
    else withoutSentence.push({ item, prompt });
  });
  const orderedPool = [...withSentence, ...withoutSentence];

  const grid = Array.from({ length: size }, () => Array(size).fill(""));
  const placedWords = [];

  for (const { item, prompt } of orderedPool) {
    if (placedWords.length >= preset.targetWords) break;
    const idiom = String(item.Cidioms).trim();
    const chars = [...idiom];

    const positions = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        for (const [dr, dc] of DIRECTIONS) {
          positions.push({ r, c, dr, dc });
        }
      }
    }

    let placed = false;
    const shuffledPos = shuffle(positions);
    for (const { r, c, dr, dc } of shuffledPos) {
      const er = r + dr * 3;
      const ec = c + dc * 3;
      if (er < 0 || er >= size || ec < 0 || ec >= size) continue;

      let canFit = true;
      let overlaps = 0;
      for (let i = 0; i < 4; i++) {
        const nr = r + dr * i;
        const nc = c + dc * i;
        const cur = grid[nr][nc];
        if (cur && cur !== chars[i]) {
          canFit = false;
          break;
        }
        if (cur === chars[i]) overlaps++;
      }
      if (!canFit) continue;

      for (let i = 0; i < 4; i++) {
        grid[r + dr * i][c + dc * i] = chars[i];
      }

      placedWords.push({
        id: String(item.ID || `W_${placedWords.length + 1}`),
        idiom,
        level: String(item.Level || "Lv1"),
        zhuyin: String(item["注音"] ?? item.zhuyin ?? item.Zhuyin ?? ""),
        clozeText: prompt.clozeText,
        meaningHint: prompt.meaningHint,
        hasSentence: prompt.hasSentence,
        sr: r,
        sc: c,
        er,
        ec,
        firstChar: chars[0]
      });
      placed = true;
      break;
    }

    if (!placed && placedWords.length >= preset.minWords) continue;
  }

  // 蒐集干擾漢字池（來自題庫中的字＋常見成語字）
  const decoyChars = [];
  orderedPool.slice(0, 40).forEach(({ item }) => {
    [...String(item.Cidioms || "")].forEach((ch) => decoyChars.push(ch));
  });
  COMMON_HANZI_DECOYS.forEach((ch) => decoyChars.push(ch));

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!grid[r][c]) {
        grid[r][c] = decoyChars[Math.floor(Math.random() * decoyChars.length)] || "心";
      }
    }
  }

  return {
    preset,
    size,
    grid,
    gridFlat: grid.map((row) => row.join("")).join(""),
    words: placedWords
  };
}
