// assets/js/typoGameEngine.js
// 成語挑錯字大挑戰引擎（對齊新版資料庫「錯別字1」欄位：例如 4-斷:段、2-傅:付;4-咻:休）

import { parseIdiomTypos } from "./firebaseConfig.js";

const COMMON_FALLBACK_CHARS = [
  "斷", "段", "介", "界", "拔", "撥", "決", "絕", "故", "顧",
  "事", "世", "尚", "上", "置", "致", "塗", "途", "際", "濟",
  "逸", "易", "就", "救", "明", "名", "代", "帶", "候", "侯",
  "歷", "厲", "再", "在", "做", "作", "辨", "辯", "象", "像"
];

/**
 * 篩選出具備有效錯別字資料的四字成語
 */
export function getTypoEligibleIdioms(bank = [], level = "ALL") {
  return bank.filter((it) => {
    if (level !== "ALL" && it.Level !== level) return false;
    const chars = [...String(it.Cidioms || "").trim()];
    if (chars.length < 4) return false;
    if (it._indexOnly) return Boolean(it.hasTypo);
    return parseIdiomTypos(it.typos, it.Cidioms).length > 0;
  });
}

/**
 * 為單則成語建立一題挑錯字題目
 * - displayChars: 含有 1 個錯字的字陣列
 * - typoIndex: 錯字所在位置 (0-based)
 * - rightChar: 正確用字
 * - wrongChar: 被替換上去的錯字
 * - fixOptions: 4 個更正候選字（含 rightChar + 該題其他錯字/形近干擾字）
 */
export function buildTypoQuestion(item, allBank = []) {
  const chars = [...String(item.Cidioms || "").trim()];
  const parsed = parseIdiomTypos(item.typos, item.Cidioms);
  if (parsed.length === 0) return null;

  const pickedEntry = parsed[Math.floor(Math.random() * parsed.length)];
  const wrongChar = pickedEntry.wrongChars[Math.floor(Math.random() * pickedEntry.wrongChars.length)];
  const displayChars = [...chars];
  displayChars[pickedEntry.index] = wrongChar;

  // 組合 4 個更正選項（正確字 + 題目裡其他錯字 + 題庫中其他錯字/常見易混字）
  const optionSet = new Set([pickedEntry.rightChar]);
  pickedEntry.wrongChars.forEach((w) => {
    if (w !== wrongChar && optionSet.size < 4) optionSet.add(w);
  });

  // 從其他有錯字的成語撈形近/易混字作為干擾項
  const samplePool = allBank
    .filter((x) => x._idKey !== item._idKey && x.typos)
    .sort(() => Math.random() - 0.5)
    .slice(0, 20);

  for (const other of samplePool) {
    if (optionSet.size >= 4) break;
    const otherParsed = parseIdiomTypos(other.typos, other.Cidioms);
    for (const op of otherParsed) {
      if (optionSet.size >= 4) break;
      if (op.rightChar && op.rightChar !== wrongChar && !chars.includes(op.rightChar)) {
        optionSet.add(op.rightChar);
      }
      for (const ow of op.wrongChars) {
        if (optionSet.size >= 4) break;
        if (ow && ow !== wrongChar && !chars.includes(ow)) {
          optionSet.add(ow);
        }
      }
    }
  }

  for (const ch of COMMON_FALLBACK_CHARS) {
    if (optionSet.size >= 4) break;
    if (ch !== wrongChar && !chars.includes(ch)) optionSet.add(ch);
  }

  const fixOptions = [...optionSet].slice(0, 4).sort(() => Math.random() - 0.5);

  return {
    item,
    chars,
    displayChars,
    typoIndex: pickedEntry.index,
    typoPos: pickedEntry.pos,
    rightChar: pickedEntry.rightChar,
    wrongChar,
    fixOptions
  };
}
