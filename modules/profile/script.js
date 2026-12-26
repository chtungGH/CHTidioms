// modules/profile/script.js
// 個人資料頁（比照 GEPT 風格）：
// - GEPT 同類疊合頭像挑選器（同步 CHTidiom_Avatar，同類別疊起來，點擊展開）
// - GEPT 月曆每日簽到（第 1 日 10 分～第 10 日 100 分封頂）
// - 4 種個人預設解釋來源設定 ＋ 3 級個人預設例句分級設定
// - 成語熟練度與批次管理面板
// - GEPT Google 表單意見回饋入口（預留 FEEDBACK_FORM_URL）

import {
  DB_PATHS,
  EXP_SOURCES,
  IDIOM_LEVELS,
  SENTENCE_TIERS,
  FEEDBACK_FORM_URL,
  LINE_SUPPORT_ID,
  LINE_SUPPORT_URL,
  getFirebaseDb,
  getLevelMeta,
  escapeHtml
} from "../../assets/js/firebaseConfig.js";
import { isTrialMode, openUpgradeGate } from "../../assets/js/accessGate.js";
import { fetchVersionedData } from "../../assets/js/localCache.js";
import { SOUND_STYLES, SoundFX } from "../../assets/js/soundFX.js";
import {
  SYSTEM_LIBRARY_ID,
  MAX_BATCH_GROUPS,
  MAX_ITEMS_PER_BATCH,
  DEFAULT_FILL_SIZE,
  MIN_FILL_SIZE,
  MAX_FILL_SIZE,
  loadSharedIdiomBank,
  loadIdiomMasteryState,
  getActiveBatch,
  isDefaultCustomBatch,
  getLibraryMasteryMap,
  setLibraryThreshold,
  setBatchGroupFillConfig,
  reconcileCustomLibraries,
  createBatchGroup,
  renameBatchGroup,
  deleteBatchGroup,
  addIdiomToActiveBatch,
  addIdiomsBulkToActiveBatch,
  parseBulkIdiomText,
  removeIdiomFromBatch,
  saveMasteryConfig,
  setIdiomExcluded,
  resetLibraryMastery,
  clearDeletedLibraryMastery,
  getMasterySummary,
  isInMasteredBank,
  isReadyForMasteredBank,
  getCorrectCount,
  sanitizeThreshold,
  sanitizeFillSize
} from "../../assets/js/idiomMastery.js";
import {
  POOL_RECOGNITION,
  POOL_CLOZE,
  loadWrongBook,
  openWrongBookModal
} from "../../assets/js/wrongBook.js";
import { renderExpWarningHtml } from "../../assets/js/expSelectorUI.js";
import { mountCheckinCalendar } from "../../assets/js/checkinCalendarUI.js";
import { printIdiomListA4 } from "../../assets/js/printSheet.js";
import { loadLearningLog, getCachedLearningLog } from "../../assets/js/learningLog.js";
import { mountGrowthReport } from "../../assets/js/growthChartUI.js";
import { THEME_CATALOG, getHeroBannerUrl, getActiveThemeId, applyTheme } from "../../assets/js/themes.js?v=20261208g";
import { SHARED_AVATARS, getSharedAvatarList } from "https://pub-8068350dc91b42288e4811973599c2e4.r2.dev/Avatar/sharedAvatar.js?v=20261226a";

const FALLBACK_AVATARS = SHARED_AVATARS.map((a) => ({
  id: a.id,
  name: a.AvatarName || a.id,
  category: a.category,
  imageUrl: a.imageUrl
}));

const EXP_PROFILE_SUBTITLES = {
  exp1: "學前及低年級解釋",
  exp2: "標準語意版(中年級以上)",
  exp3: "高中以上(典故深化版)",
  exp4: "教育部釋義"
};

const FAQ_CATEGORIES = [
  { key: "ALL", label: "全部" },
  { key: "pricing", label: "方案與購買" },
  { key: "account", label: "帳號同步" },
  { key: "points", label: "點數簽到" },
  { key: "library", label: "題庫熟練" },
  { key: "audio", label: "發音介面" },
  { key: "cards", label: "卡牌圖鑑" }
];

const FAQ_ITEMS = [
  {
    id: "faq-pricing-table",
    cat: "pricing",
    catLabel: "方案與購買",
    q: "會員方案與價格表（免費體驗／學期衝刺／學年主力）",
    aHtml: `
      <div class="space-y-3 ui-desc text-inkText">
        <p class="leading-relaxed">
          所有付費方案均採<strong>「單次付費」</strong>，絕無自動續約或隱性扣款風險。建議先使用<strong>免費 50 題試用版</strong>，確認孩子操作順手、題庫難度合適後，再聯繫官方 LINE（<strong class="text-jade">${LINE_SUPPORT_ID}</strong>）購買專屬序號開通。
        </p>
        <div class="overflow-x-auto rounded-2xl border border-[#DFD2BC] bg-white">
          <table class="w-full min-w-[540px] text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr class="bg-[#FAF4E8] border-b border-[#E5D9C4]">
                <th class="py-3 px-3.5 font-black text-indigoInk w-[24%]">方案項目</th>
                <th class="py-3 px-3.5 font-black text-mutedText text-center w-[24%]">免費體驗版</th>
                <th class="py-3 px-3.5 font-black text-indigoInk text-center w-[25%]">學期衝刺版</th>
                <th class="py-3 px-3.5 font-black text-cinnabar text-center bg-amber-50/80 w-[27%]">
                  學年主力版
                  <span class="inline-block ml-1 px-1.5 py-0.5 rounded bg-cinnabar text-white text-[10px] font-black align-middle">最超值</span>
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-[#EFE6D6]">
              <tr>
                <td class="py-2.5 px-3.5 font-bold text-indigoInk bg-[#FCF9F3]">方案價格</td>
                <td class="py-2.5 px-3.5 text-center font-black text-inkText">NT$ 0</td>
                <td class="py-2.5 px-3.5 text-center">
                  <div class="font-black text-indigoInk">優惠價 NT$ 399</div>
                  <div class="text-[11px] text-mutedText line-through">原價 NT$ 700</div>
                </td>
                <td class="py-2.5 px-3.5 text-center bg-amber-50/45">
                  <div class="font-black text-cinnabar text-sm sm:text-base">優惠價 NT$ 599</div>
                  <div class="text-[11px] text-mutedText line-through">原價 NT$ 1,200</div>
                </td>
              </tr>
              <tr>
                <td class="py-2.5 px-3.5 font-bold text-indigoInk bg-[#FCF9F3]">平均每月花費</td>
                <td class="py-2.5 px-3.5 text-center text-mutedText">免費體驗</td>
                <td class="py-2.5 px-3.5 text-center font-bold text-inkText">約 NT$ 66／月</td>
                <td class="py-2.5 px-3.5 text-center font-black text-cinnabar bg-amber-50/45">約 NT$ 49／月</td>
              </tr>
              <tr>
                <td class="py-2.5 px-3.5 font-bold text-indigoInk bg-[#FCF9F3]">使用效期</td>
                <td class="py-2.5 px-3.5 text-center text-mutedText leading-snug">
                  <div>無時間限制</div>
                  <div class="text-[11px]">（50 題體驗）</div>
                </td>
                <td class="py-2.5 px-3.5 text-center leading-snug">
                  <div class="font-bold">180 天</div>
                  <div class="text-[11px] text-mutedText">（自開通日起算）</div>
                </td>
                <td class="py-2.5 px-3.5 text-center bg-amber-50/45 leading-snug">
                  <div class="font-bold">365 天</div>
                  <div class="text-[11px] text-mutedText">（自開通日起算）</div>
                </td>
              </tr>
              <tr>
                <td class="py-2.5 px-3.5 font-bold text-indigoInk bg-[#FCF9F3]">開放題庫數</td>
                <td class="py-2.5 px-3.5 text-center text-mutedText leading-snug">
                  <div>精選跨級體驗</div>
                  <div>50 則</div>
                </td>
                <td class="py-2.5 px-3.5 text-center leading-snug">
                  <div class="font-bold">完整 2,500+ 則</div>
                  <div class="text-[11px] text-mutedText">分級題庫</div>
                </td>
                <td class="py-2.5 px-3.5 text-center bg-amber-50/45 leading-snug">
                  <div class="font-bold">完整 2,500+ 則</div>
                  <div class="text-[11px] text-mutedText">＋後續新增題庫</div>
                </td>
              </tr>
              <tr>
                <td class="py-2.5 px-3.5 font-bold text-indigoInk bg-[#FCF9F3]">個人智慧錯題本</td>
                <td class="py-2.5 px-3.5 text-center text-mutedText">僅本機瀏覽器暫存</td>
                <td class="py-2.5 px-3.5 text-center">個人雲端錯題、特訓及累積</td>
                <td class="py-2.5 px-3.5 text-center font-bold bg-amber-50/45">個人雲端錯題、特訓及累積</td>
              </tr>
              <tr>
                <td class="py-2.5 px-3.5 font-bold text-indigoInk bg-[#FCF9F3]">個人學習曲線</td>
                <td class="py-2.5 px-3.5 text-center text-mutedText">僅本機體驗</td>
                <td class="py-2.5 px-3.5 text-center leading-snug">
                  <div>7／30／60／180 天</div>
                  <div class="text-[11px] text-mutedText">成長曲線與單元分佈</div>
                </td>
                <td class="py-2.5 px-3.5 text-center font-bold bg-amber-50/45 leading-snug">
                  <div>7／30／60／180 天</div>
                  <div class="text-[11px] text-mutedText font-medium">成長曲線與單元分佈</div>
                </td>
              </tr>
              <tr>
                <td class="py-2.5 px-3.5 font-bold text-indigoInk bg-[#FCF9F3]">自訂題庫</td>
                <td class="py-2.5 px-3.5 text-center text-mutedText">僅本機體驗</td>
                <td class="py-2.5 px-3.5 text-center">自訂題庫（逐條輸入）</td>
                <td class="py-2.5 px-3.5 text-center font-bold bg-amber-50/45 leading-snug">
                  <div>自訂題庫＋批次輸入</div>
                  <div class="text-[11px] text-cinnabar font-black">＋預設小學生 500 條成語</div>
                </td>
              </tr>
              <tr>
                <td class="py-2.5 px-3.5 font-bold text-indigoInk bg-[#FCF9F3]">同時登入裝置數</td>
                <td class="py-2.5 px-3.5 text-center text-mutedText">不限（單機體驗）</td>
                <td class="py-2.5 px-3.5 text-center font-black text-jade">同時 2 處裝置</td>
                <td class="py-2.5 px-3.5 text-center font-black text-jade bg-amber-50/45">同時 2 處裝置</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `
  },
  {
    id: "faq-purchase-policy",
    cat: "pricing",
    catLabel: "方案與購買",
    q: "購買須知與帳號使用規範",
    aHtml: `
      <div class="space-y-3 ui-desc text-inkText leading-relaxed">
        <p class="text-mutedText">為了維護系統穩定與全體會員權益，購買前請詳閱以下規範：</p>
        <ol class="space-y-2.5 list-decimal pl-5">
          <li>
            <strong class="text-indigoInk">開通方式與效期計算：</strong>
            <ul class="list-disc pl-5 mt-1 space-y-1">
              <li>完成付款與資料核對後，系統將於 24 小時內（通常為當日）為您開通專屬授權序號，並於開通當日起算使用天數。</li>
              <li>本站採「單次買斷效期制」，效期屆滿後系統將自動停用該序號（雲端學習紀錄仍會保留），絕不會在未經您同意的情況下自動續約或扣款。</li>
            </ul>
          </li>
          <li>
            <strong class="text-indigoInk">雙裝置同時登入與帳號共用限制：</strong>
            <ul class="list-disc pl-5 mt-1 space-y-1">
              <li>單一正式授權序號支援<strong class="text-cinnabar font-black">同時 2 處</strong>裝置在線登入，方便家長於手機端查看學習成長報告，同時孩子於平板或電腦端進行練習。</li>
              <li>由於系統之「錯題本、學習成長曲線、連續簽到、熟練紀錄與卡牌圖鑑」皆綁定單一序號計算，若家中有兩位以上孩子需獨立追蹤學習成效，建議分別購買序號開通。</li>
              <li>嚴禁將序號公開分享、轉售、出租或使用自動化程式擷取題庫資料。若系統偵測到異常多地頻繁切換或超額裝置異常行為，本站有權暫停該序號之使用權限。</li>
            </ul>
          </li>
          <li>
            <strong class="text-indigoInk">支援裝置與網路環境：</strong>
            <ul class="list-disc pl-5 mt-1 space-y-1">
              <li>本平台支援電腦（Windows / Mac）、平板（iPad / Android）與智慧型手機之主流瀏覽器（建議使用最新版 Chrome、Safari 或 Edge），免下載安裝 App，開啟網頁即可使用。</li>
            </ul>
          </li>
        </ol>
      </div>
    `
  },
  {
    id: "faq-refund-policy",
    cat: "pricing",
    catLabel: "方案與購買",
    q: "退費政策與消費者權益說明",
    aHtml: `
      <div class="space-y-3 ui-desc text-inkText leading-relaxed">
        <p class="p-3 rounded-xl bg-amber-50/90 border border-amber-200 text-xs sm:text-sm text-amber-950">
          依據《消費者保護法》第 19 條及行政院《通訊交易解除權合理例外情事適用準則》第 2 條第 5 款規定，「非以有形媒介提供之數位內容或一經提供即為完成之線上服務，經消費者事先同意始提供者」，<strong class="text-cinnabar font-black">不適用七日無條件退費（鑑賞期）</strong>之規定。
        </p>
        <p>本平台（智柏數位教育｜成語文豪學院）由<strong>「智柏數位教育工作室」</strong>營運管理，為保障您的消費權益，提供以下明確機制：</p>
        <ol class="space-y-2.5 list-decimal pl-5">
          <li>
            <strong class="text-indigoInk">先試用、再購買：</strong>
            本站提供免序號 50 題免費試用模式（無時間限制），購買前請務必先讓孩子實際操作、確認題庫難度與裝置相容性符合需求。
          </li>
          <li>
            <strong class="text-indigoInk">開通後原則上不予退費：</strong>
            授權序號一經開通提供，即視為數位內容與線上服務已開始提供，恕不接受以「孩子沒時間寫」、「操作不習慣」、「買錯方案」等個人因素申請退費或折現。
          </li>
          <li>
            <strong class="text-indigoInk">例外退費條件：</strong>
            <ul class="list-disc pl-5 mt-1 space-y-1">
              <li>若因<strong>重複刷卡／重複匯款</strong>（同一序號誤付兩次相同費用），請於付款後 7 日內聯繫官方 LINE 客服，核對無誤後將全額退還溢付款項（若產生跨行轉帳手續費將依金流規範處理）。</li>
              <li>若因本站伺服器發生重大技術故障，導致<strong>連續 72 小時以上</strong>無法正常登入使用，且經技術團隊確認無法排除時，將依「未使用之剩餘天數比例」扣除手續費後辦理退費。</li>
            </ul>
          </li>
        </ol>
      </div>
    `
  },
  {
    id: "faq-trial-vs-license",
    cat: "account",
    catLabel: "帳號同步",
    q: "「50 題試用模式」和「正式授權序號」差在哪裡？",
    a: "試用模式固定開放 50 則涵蓋初／中／中高／高級之精選成語與部分閱讀篇目，進度僅保存在目前裝置的瀏覽器；輸入正式授權序號後，即可解鎖完整成語庫與閱讀庫，並啟用雲端跨裝置同步。"
  },
  {
    id: "faq-cross-device",
    cat: "account",
    catLabel: "帳號同步",
    q: "換手機、平板或電腦使用，點數、熟練紀錄和卡牌會不見嗎？",
    a: "正式授權帳號會自動同步至雲端，只要在新裝置輸入同一組序號登入，即可無縫延續文豪點數、熟練名單、錯題本與卡牌圖鑑；試用帳號（50TEST）則僅存在單一瀏覽器本機，清除瀏覽器資料會重置。"
  },
  {
    id: "faq-expiry-support",
    cat: "account",
    catLabel: "帳號同步",
    q: "授權到期或忘記序號怎麼辦？",
    a: "雲端的學習進度、點數與已收集卡牌都會完整保留。若授權到期需要續約，或忘記原有序號，請直接點擊下方「官方 LINE 客服」或寄信至客服信箱 robertung.edu@gmail.com 聯繫查詢。"
  },
  {
    id: "faq-zero-points",
    cat: "points",
    catLabel: "點數簽到",
    q: "為什麼剛做完測驗或遊戲，點數沒有增加（顯示 +0 點）？",
    a: "常見原因有兩個：① 該學習單元已達到「今日點數上限」（卡片上會顯示「今日 X/Y」，每天午夜 00:00 自動重置，達上限後仍可繼續練習但不重覆給點）；② 單次測驗正確率未達最低給點門檻（一般測驗需達 60% 以上）。"
  },
  {
    id: "faq-daily-checkin",
    cat: "points",
    catLabel: "點數簽到",
    q: "每日簽到點數怎麼領？",
    a: "每天皆可至「首頁」或「個人資料」點開「簽到月曆」完成當日簽到，每日限領 1 次，簽到成功即可獲得 +10 文豪點數。"
  },
  {
    id: "faq-sys-vs-custom",
    cat: "library",
    catLabel: "題庫熟練",
    q: "「全系統題庫」和「自訂題庫」有什麼差別？熟練紀錄會互相影響嗎？",
    a: "每個題庫（包含全系統題庫與每一組自訂題庫）皆獨立計算熟練次數、獨立設定熟練門檻與獨立重置。例如把學校段考範圍建一組專屬自訂題庫練習，完全不會影響全系統題庫的熟練進度。"
  },
  {
    id: "faq-mastered-review",
    cat: "library",
    catLabel: "題庫熟練",
    q: "成語達到熟練門檻後不再出題，之後如果想再複習怎麼辦？",
    a: "隨時可至上方「題庫設定」點開「已熟練名單」，將單一成語一鍵移回練習池，或點「重置熟練紀錄」讓整個題庫重新特訓。"
  },
  {
    id: "faq-autofill-vs-manual",
    cat: "library",
    catLabel: "題庫熟練",
    q: "自訂題庫的「自動填滿」和「僅手動管理」差在哪裡？",
    a: "「自動填滿」適合長期漸進背誦：當庫內有成語熟練移出時，系統會依設定難度自動補進新成語維持固定練習量；「僅手動管理」則完全保留你挑選的名單，最適合考前針對特定範圍精準刷題。"
  },
  {
    id: "faq-wrong-book",
    cat: "library",
    catLabel: "題庫熟練",
    q: "錯題本裡的題目答對後，會自動刪除嗎？",
    a: "不會直接刪除。答錯的成語會自動歸入「認讀錯題本」或「克漏字錯題本」；進入錯題特訓並答對後，結算視窗會列出本次答對的錯題，讓你自行勾選確認已徹底弄懂的成語再移出，避免剛好猜對就被移掉。"
  },
  {
    id: "faq-exp-and-font",
    cat: "audio",
    catLabel: "發音介面",
    q: "四種解釋版本與分級例句怎麼選？測驗途中可以切換嗎？",
    a: "可於上方「個人偏好設定」選好平常慣用的版本（淺白／中級／高級／官方教育部釋義，以及低年級／中高年級／教育部例句）；測驗過程中也能隨時即時切換版本，或點擊右上角切換「標準字／大字」護眼模式，不會中斷作答。"
  },
  {
    id: "faq-sound-and-zhuyin",
    cat: "audio",
    catLabel: "發音介面",
    q: "為什麼點發音按鈕沒有聲音？或部分成語讀音跟平常聽的不一樣？",
    a: "若沒有聲音，請先確認頁面右上角是否為紅色的「靜音」狀態（點一下即可恢復聲音），並確認手機／平板未開啟側邊靜音開關或媒體音量未歸零；此外，本站發音嚴格對齊教育部官方注音，部分破音字與古讀音會以官方標準讀音朗讀。"
  },
  {
    id: "faq-cards-recycle",
    cat: "cards",
    catLabel: "卡牌圖鑑",
    q: "抽卡包怎麼抽？集滿系列與重複卡牌可以怎麼運用？",
    a: "「卡牌圖鑑」採當季混池與節慶限時獨立池，支援單抽（50 點）與 1 包 3 張（140 點，經典返場 75／210 點）。集滿任一系列前 12 張一般卡，即可喚醒該系列第 13 張神秘典藏卡（不重複抽到且不可交換）；若抽到重複的一般卡（持有 ≥ 2 張），可「♻️ 半價回收（+25 點/張）」或至「共學小組 → 卡牌互助中心」送給隊友／交換缺卡，每款至少保留 1 張。"
  }
];

export default {
  id: "profile",
  _unsubFont: null,
  _flushPendingSave: null,

  init: async function (container) {
    if (typeof this._unsubFont === "function") {
      this._unsubFont();
      this._unsubFont = null;
    }
    if (typeof this._flushPendingSave === "function") {
      this._flushPendingSave();
      this._flushPendingSave = null;
    }
    const db = getFirebaseDb();
    const store = window.UserStore;
    const trial = isTrialMode();
    const snap = store?.getState?.() || { userId: "50TEST", profile: {} };
    const uid = snap.userId;

    let avatars = [...FALLBACK_AVATARS];
    let expandedAvatarCategory = null; // null = 全部疊合；點某類別即展開該類
    let fullBank = [];
    let masteryByLibrary = {};
    let masteryConfig = null;

    const hasGoogleForm = Boolean(String(FEEDBACK_FORM_URL || "").trim());
    const licExpiry = window.AccessGate?.getLicenseExpiryInfo?.() || { hasExpiry: false, expireDate: "", expired: false, daysLeft: null };
    const licExpiryPillHtml = !trial
      ? (licExpiry.hasExpiry
          ? `<span class="px-2.5 py-0.5 rounded-full ui-caption font-black ${
              licExpiry.daysLeft !== null && licExpiry.daysLeft <= 7
                ? "bg-rose-100 text-cinnabar border border-rose-200"
                : "bg-indigo-50 text-indigoInk border border-indigo-200"
            }">
              <i class="fa-solid ${licExpiry.daysLeft !== null && licExpiry.daysLeft <= 7 ? "fa-hourglass-half" : "fa-calendar-check"} mr-1"></i>授權至 ${escapeHtml(licExpiry.expireDate)}${
                licExpiry.daysLeft === 0
                  ? "（今日到期）"
                  : (licExpiry.daysLeft !== null && licExpiry.daysLeft <= 7 ? `（剩 ${licExpiry.daysLeft} 天）` : "")
              }
            </span>`
          : `<span class="px-2.5 py-0.5 rounded-full ui-caption font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">永久授權</span>`)
      : "";

    container.innerHTML = `
      <div class="space-y-6 animate-fade-in">
        <!-- 統一高度主橫幅（個人資料；支援繪本書院／青瓷雅韻即時切換） -->
        <section class="hero-banner-wrap relative overflow-hidden rounded-[26px] border-[1.5px] border-[#E2D5BE] bg-[#FBF6EC] min-h-[256px] sm:h-[296px]">
          <img data-hero-page="profile" src="${getHeroBannerUrl("profile")}" alt="個人學習檔案書桌插畫" class="hero-banner-art absolute inset-0 w-full h-full object-cover object-right pointer-events-none" />
          <div class="hero-banner-scrim absolute inset-0 pointer-events-none" style="background: linear-gradient(90deg, rgba(251,246,236,0.96) 0%, rgba(251,246,236,0.89) 44%, rgba(251,246,236,0.16) 68%, rgba(251,246,236,0) 100%);"></div>
          <div class="relative z-10 h-full flex flex-col justify-center p-6 sm:px-9 sm:py-7 max-w-2xl">
            <div class="flex items-center gap-4">
              <div id="p-avatar-preview" class="w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-2xl bg-indigoInk text-amber-300 border-2 border-amber-400 flex items-center justify-center font-serif font-black text-2xl overflow-hidden shadow-md shrink-0">
                文豪
              </div>
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2 mb-1.5">
                  <span class="seal-stamp text-xs px-2.5 py-0.5">
                    ${trial ? "試用帳號 (50TEST)" : `正式授權｜${escapeHtml(uid)}`}
                  </span>
                  ${licExpiryPillHtml}
                </div>
                <h1 class="font-serif text-2xl sm:text-3xl font-black text-indigoInk leading-tight truncate" id="p-user-name">${escapeHtml(snap.profile.name || uid)}</h1>
              </div>
            </div>

            <p class="ui-desc text-mutedText mt-3">
              累計點數：<strong id="p-points" class="text-amber-700 font-black">${Number(snap.profile.points || 0)}</strong> 點 ｜ 連續簽到：<strong id="p-streak" class="text-indigoInk font-black">${Number(snap.profile.checkinStreak || 0)}</strong> 天
            </p>

            <div class="flex flex-wrap items-center gap-2.5 mt-4">
              <button type="button" id="p-auth-btn" class="px-4 py-2.5 rounded-xl bg-indigoInk hover:bg-indigoLight text-white font-black ui-control shadow-sm cursor-pointer btn-storybook">
                <i class="fa-solid fa-key mr-1"></i> ${trial ? "輸入正式序號" : "切換／登出序號"}
              </button>
            </div>
          </div>
        </section>

        <!-- ★ 每日簽到月曆（左）＋ 個人專屬頭像（右）左右並排 -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          <!-- 左：每日簽到月曆 -->
          <div class="academy-card p-5 sm:p-6 space-y-3 border-2 border-amber-300/60">
            <h2 class="font-serif font-black ui-section-title text-indigoInk flex items-center gap-2">
              <i class="fa-solid fa-calendar-check text-amber-600"></i> 每日簽到月曆
            </h2>
            <div id="p-checkin-calendar-slot"></div>
          </div>

          <!-- 右：個人專屬頭像 -->
          <div class="academy-card p-5 sm:p-6 space-y-3">
            <h2 class="font-serif font-black ui-section-title text-indigoInk flex items-center gap-2">
              <i class="fa-solid fa-user-astronaut text-cinnabar"></i> 個人專屬頭像
            </h2>
            <div id="p-avatars-stacked" class="space-y-3"></div>
          </div>
        </div>

        <!-- ★ 個人偏好設定（預設解釋來源＋例句分級＋互動音效＋字體大小；預設整區收合以節省空間） -->
        <div id="p-prefs-card" class="academy-card p-5 sm:p-6 border-2 border-indigoInk/15">
          <button type="button" id="p-prefs-master-toggle" aria-expanded="false" class="w-full flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer group">
            <div class="min-w-0 flex-1">
              <h2 class="font-serif font-black ui-section-title text-indigoInk flex items-center gap-2">
                <i class="fa-solid fa-sliders text-gilded"></i> 預設解釋來源與個人偏好設定
              </h2>
              <p id="p-prefs-summary" class="ui-desc text-mutedText mt-0.5">
                解釋來源、例句分級、互動音效風格與全站字體大小（測驗中仍可機動切換）
              </p>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <span id="p-prefs-master-pill" class="px-3 py-1.5 rounded-xl ui-caption font-black bg-indigo-50 group-hover:bg-indigo-100 text-indigoInk border border-indigo-200 transition">
                展開設定
              </span>
              <span class="w-8 h-8 rounded-xl bg-white border border-indigo-200 text-indigoInk flex items-center justify-center transition">
                <i id="p-prefs-master-chevron" class="fa-solid fa-chevron-down text-xs transition-transform duration-200"></i>
              </span>
            </div>
          </button>

          <div id="p-prefs-body" class="hidden pt-4 mt-4 border-t border-stone-200 space-y-5 animate-fade-in">
          <div class="space-y-3">
            <div>
              <h3 class="font-serif font-black ui-section-title text-indigoInk flex items-center gap-2">
                <i class="fa-solid fa-sliders text-gilded"></i> 預設解釋來源
              </h3>
              <p class="ui-desc text-mutedText mt-0.5">測驗中仍可機動切換</p>
            </div>

            <div id="p-exp-grid" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              ${EXP_SOURCES.map((s) => `
                <label class="p-exp-opt flex items-start gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition ${
                  s.key === store?.getDefaultExpSource?.()
                    ? "border-indigoInk bg-indigo-50/70"
                    : "border-stone-200 bg-paper hover:border-stone-300"
                }">
                  <input type="radio" name="p-default-exp" value="${s.key}" ${s.key === store?.getDefaultExpSource?.() ? "checked" : ""} class="mt-1 accent-indigoInk" />
                  <div class="min-w-0">
                    <div class="ui-control font-black text-indigoInk">${escapeHtml(s.shortLabel)}</div>
                    <div class="ui-caption text-mutedText mt-0.5">${escapeHtml(EXP_PROFILE_SUBTITLES[s.key] || s.label)}</div>
                  </div>
                </label>
              `).join("")}
            </div>

            <div id="p-exp-warning-slot">${renderExpWarningHtml(store?.getDefaultExpSource?.() || "exp1")}</div>
          </div>

          <div class="pt-4 border-t border-stone-100 space-y-2.5">
            <div>
              <h3 class="font-serif font-black ui-section-title text-indigoInk flex items-center gap-2">
                <i class="fa-solid fa-quote-left text-emerald-700"></i> 預設例句分級
              </h3>
              <p class="ui-desc text-mutedText mt-0.5">選擇克漏字測驗、翻轉學習卡與詳解卡優先顯示的例句程度</p>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              ${SENTENCE_TIERS.map((t) => {
                const isAct = t.key === (store?.getDefaultSentenceTier?.() || "low");
                return `
                  <label class="p-sen-opt flex items-start gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition ${
                    isAct ? "border-emerald-700 bg-emerald-50/70" : "border-stone-200 bg-paper hover:border-stone-300"
                  }">
                    <input type="radio" name="p-default-sen" value="${t.key}" ${isAct ? "checked" : ""} class="mt-1 accent-emerald-700" />
                    <div class="min-w-0">
                      <div class="ui-control font-black text-emerald-900">${escapeHtml(t.label)}</div>
                      <div class="ui-caption text-mutedText mt-0.5">${escapeHtml(t.desc)}</div>
                    </div>
                  </label>
                `;
              }).join("")}
            </div>
          </div>

          <div class="pt-4 border-t border-stone-100 space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 class="font-serif font-black ui-section-title text-indigoInk flex items-center gap-2">
                  <i class="fa-solid fa-music text-amber-600"></i> 互動音效風格
                </h3>
                <p class="ui-desc text-mutedText mt-0.5">選擇作答、翻卡、抽卡與通關時的音效風格（全站靜音請直接點右上角聲音鈕）</p>
              </div>
              <button type="button" id="p-sound-preview-btn" class="px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 ui-caption font-black cursor-pointer shrink-0">
                <i class="fa-solid fa-volume-high mr-1"></i>試聽目前風格
              </button>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              ${SOUND_STYLES.map((st) => {
                const isAct = st.key === SoundFX.getStyle();
                return `
                  <label class="p-sound-opt flex items-start gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition ${
                    isAct ? "border-amber-500 bg-amber-50/70" : "border-stone-200 bg-paper hover:border-stone-300"
                  }">
                    <input type="radio" name="p-sound-style" value="${st.key}" ${isAct ? "checked" : ""} class="mt-1 accent-amber-600" />
                    <div class="min-w-0">
                      <div class="ui-control font-black text-indigoInk">${escapeHtml(st.label)}</div>
                      <div class="ui-caption text-mutedText mt-0.5">${escapeHtml(st.desc)}</div>
                    </div>
                  </label>
                `;
              }).join("")}
            </div>
          </div>

          <div class="pt-4 border-t border-stone-100 space-y-2.5">
            <div>
              <h3 class="font-serif font-black ui-section-title text-indigoInk flex items-center gap-2">
                <i class="fa-solid fa-palette text-jade"></i> 介面風格主題
              </h3>
              <p class="ui-desc text-mutedText mt-0.5">切換全站視覺與五大分頁主橫幅（也可隨時點右上角頭像選單一鍵切換）</p>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              ${THEME_CATALOG.filter((t) => t.enabled).map((t) => {
                const isAct = t.id === (store?.getTheme?.() || getActiveThemeId());
                return `
                  <label class="p-theme-opt flex items-start gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition ${
                    isAct ? "border-emerald-700 bg-emerald-50/70" : "border-stone-200 bg-paper hover:border-stone-300"
                  }">
                    <input type="radio" name="p-ui-theme" value="${escapeHtml(t.id)}" ${isAct ? "checked" : ""} class="mt-1 accent-emerald-700" />
                    <div class="min-w-0 flex-1">
                      <div class="flex items-center justify-between gap-2">
                        <span class="ui-control font-black text-indigoInk">${escapeHtml(t.name)}</span>
                        <span class="flex items-center gap-1 shrink-0">
                          ${(t.swatches || []).map((hex) => `<span class="w-3 h-3 rounded-full border border-black/10" style="background:${escapeHtml(hex)}"></span>`).join("")}
                        </span>
                      </div>
                      <div class="ui-caption text-mutedText mt-0.5">${escapeHtml(t.desc)}</div>
                    </div>
                  </label>
                `;
              }).join("")}
            </div>
          </div>

          <div class="pt-4 border-t border-stone-100 space-y-2.5">
            <div>
              <h3 class="font-serif font-black ui-section-title text-indigoInk flex items-center gap-2">
                <i class="fa-solid fa-text-height text-cinnabar"></i> 全站字體大小
              </h3>
              <p class="ui-desc text-mutedText mt-0.5">統一調整全站與測驗文字大小，也可隨時點擊右上角「標準字／大字」一鍵切換</p>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              ${[
                { key: "standard", label: "標準字" },
                { key: "large", label: "大字護眼" }
              ].map((opt) => {
                const isAct = opt.key === (store?.getFontScale?.() || "standard");
                return `
                  <label class="p-font-opt flex items-center gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition ${
                    isAct ? "border-cinnabar bg-rose-50/70" : "border-stone-200 bg-paper hover:border-stone-300"
                  }">
                    <input type="radio" name="p-font-scale" value="${opt.key}" ${isAct ? "checked" : ""} class="accent-cinnabar" />
                    <div class="ui-control font-black text-indigoInk">${escapeHtml(opt.label)}</div>
                  </label>
                `;
              }).join("")}
            </div>
          </div>
          </div>
        </div>

        <!-- 題庫設定（第一區：全系統題庫 ＋ 第二區：自訂題庫；預設整區收合以節省空間） -->
        <div id="p-library-card" class="academy-card p-5 sm:p-6">
          <button type="button" id="p-library-master-toggle" aria-expanded="false" class="w-full flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer group">
            <div class="min-w-0 flex-1">
              <h2 class="font-serif font-black ui-section-title text-indigoInk flex items-center gap-2">
                <i class="fa-solid fa-layer-group text-emerald-700"></i> 題庫設定
              </h2>
              <p class="ui-desc text-mutedText mt-0.5">
                每個題庫（含全系統題庫與各組自訂題庫）皆<strong>獨立計算熟練紀錄</strong>，各自設定熟練門檻（調整即自動儲存）與獨立重置；測驗時可直接選擇題庫。
              </p>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <span id="p-autosave-pill" class="hidden px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-black">
                <i class="fa-solid fa-check mr-1"></i>已自動儲存
              </span>
              <span id="p-library-master-pill" class="px-3 py-1.5 rounded-xl ui-caption font-black bg-emerald-50 group-hover:bg-emerald-100 text-emerald-900 border border-emerald-300 transition">
                展開設定
              </span>
              <span class="w-8 h-8 rounded-xl bg-white border border-emerald-200 text-emerald-800 flex items-center justify-center transition">
                <i id="p-library-master-chevron" class="fa-solid fa-chevron-down text-xs transition-transform duration-200"></i>
              </span>
            </div>
          </button>

          <div id="p-library-body" class="hidden pt-4 mt-4 border-t border-stone-200 space-y-5 animate-fade-in">
          <!-- 第一區：全系統題庫 -->
          <div class="p-4 sm:p-5 rounded-2xl bg-emerald-50/55 border-2 border-emerald-200/80 space-y-3">
            <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div class="space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="font-serif font-black text-base sm:text-lg text-emerald-900 flex items-center gap-1.5">
                    <i class="fa-solid fa-globe text-emerald-700"></i> 全系統題庫
                  </h3>
                  <span id="p-sys-stats-badge" class="px-2.5 py-0.5 rounded-full bg-white border border-emerald-300 text-emerald-800 text-xs font-black">載入中...</span>
                </div>
                <p id="p-sys-sub-stats" class="text-xs text-emerald-900/80 font-bold">總計 -- 則｜已熟練 -- 則｜未熟練 -- 則</p>
              </div>

              <div class="flex flex-wrap items-center gap-2.5">
                <label class="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-emerald-300 text-xs sm:text-sm font-black text-emerald-900">
                  <span>熟練門檻</span>
                  <input type="number" id="p-sys-threshold-input" min="1" max="20" value="5" class="w-16 px-2 py-1 rounded-lg bg-paper border border-stone-300 text-center font-mono font-black text-indigoInk" />
                  <span class="text-xs font-bold text-mutedText">次</span>
                </label>
                <button type="button" id="p-sys-toggle-mastered" class="px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-100/70 border border-emerald-300 text-emerald-900 text-xs sm:text-sm font-black cursor-pointer">
                  <i class="fa-solid fa-trophy mr-1 text-amber-500"></i>已熟練名單（<span id="p-sys-mastered-cnt">0</span>）
                </button>
                <button type="button" id="p-sys-reset-btn" class="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-cinnabar text-xs sm:text-sm font-bold cursor-pointer">
                  <i class="fa-solid fa-rotate-left mr-1"></i>重置熟練紀錄
                </button>
              </div>
            </div>

            <!-- 全系統已熟練名單（展開檢視與移回） -->
            <div id="p-sys-mastered-panel" class="hidden pt-3 border-t border-emerald-200/80 space-y-2.5 animate-fade-in">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <input type="text" id="p-sys-mastered-search" placeholder="搜尋全系統已熟練成語..." class="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl bg-white border border-emerald-300 text-xs" />
                <span class="text-[11px] font-bold text-emerald-800">點「移回題庫」可讓該成語於全系統題庫重新出題</span>
              </div>
              <div id="p-sys-mastered-list" class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-7 xl:grid-cols-8 gap-1.5 max-h-64 overflow-y-auto pr-1"></div>
            </div>
          </div>

          <!-- 第二區：自訂題庫（最多 10 組，各組上限 100 則，純自選） -->
          <div class="space-y-3.5 pt-1">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <h3 class="font-serif font-black text-base sm:text-lg text-indigoInk flex items-center gap-1.5">
                  <i class="fa-solid fa-folder-open text-indigoInk"></i> 自訂題庫
                </h3>
                <span id="p-custom-count-badge" class="px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigoInk text-xs font-black">1/${MAX_BATCH_GROUPS} 組</span>
              </div>
              <span class="text-xs text-mutedText">單一自訂題庫上限 ${MAX_ITEMS_PER_BATCH} 則，各自獨立計算熟練進度</span>
            </div>

            <!-- 自訂題庫切換標籤列 + 新增個人題庫按鈕 -->
            <div id="p-batch-groups-bar" class="flex flex-wrap items-center gap-2"></div>

            <!-- 當前選中個人題庫設定列（名稱 / 更名 / 刪除 / 熟練門檻 / 重置熟練紀錄 / 搜尋加入） -->
            <div id="p-active-batch-bar" class="p-4 rounded-2xl bg-indigo-50/60 border-2 border-indigo-200/80 space-y-3"></div>

            <!-- 加入成語面板（三合一：快速連打 Enter ｜ 批次貼上匯入 ｜ 條件與錯題批加） -->
            <div id="p-batch-picker-panel" class="hidden p-4 rounded-2xl bg-amber-50/75 border-2 border-amber-300 space-y-3 animate-fade-in">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div class="text-xs sm:text-sm font-black text-amber-950 flex flex-wrap items-center gap-2">
                    <span><i class="fa-solid fa-magnifying-glass-plus text-amber-600 mr-1"></i>加入成語至「<span id="p-picker-batch-name">預設自訂題庫</span>」</span>
                    <span id="p-picker-slots-pill" class="px-2 py-0.5 rounded-full bg-white border border-amber-300 text-amber-900 text-[11px] font-black font-mono">尚可加入 -- 則</span>
                  </div>
                </div>
                <button type="button" id="p-picker-close" class="px-3 py-1 rounded-lg bg-white border border-amber-300 text-xs font-bold text-amber-950 hover:bg-amber-100 cursor-pointer">收合</button>
              </div>

              <!-- 三模式頁籤 -->
              <div class="flex flex-wrap gap-1.5 border-b border-amber-200 pb-2.5">
                <button type="button" data-picker-tab="quick" class="p-picker-tab px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer bg-indigoInk text-white shadow-sm">
                  <i class="fa-solid fa-keyboard mr-1"></i>快速連打（Enter）
                </button>
                <button type="button" data-picker-tab="paste" class="p-picker-tab px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer bg-white text-amber-950 border border-amber-200 hover:bg-amber-100/70">
                  <i class="fa-solid fa-paste mr-1"></i>批次貼上匯入
                </button>
                <button type="button" data-picker-tab="batch" class="p-picker-tab px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer bg-white text-amber-950 border border-amber-200 hover:bg-amber-100/70">
                  <i class="fa-solid fa-wand-magic-sparkles mr-1"></i>條件／錯題批加
                </button>
              </div>

              <!-- 分頁 1：快速搜尋連打（打前兩字按 Enter 立刻收入並自動清空） -->
              <div id="p-picker-pane-quick" class="space-y-2.5">
                <p class="text-[11px] text-amber-900/90">
                  輸入前 2 字即可按 <kbd class="px-1.5 py-0.5 rounded bg-white border border-amber-300 font-mono font-black text-indigoInk">Enter</kbd> 立刻加入亮框成語並自動清空（支援 <kbd class="px-1 rounded bg-white border border-amber-300 font-mono">↑</kbd><kbd class="px-1 rounded bg-white border border-amber-300 font-mono">↓</kbd> 切換選項），連打多則免動滑鼠！
                </p>
                <div class="flex flex-wrap gap-2">
                  <input type="text" id="p-picker-search" autocomplete="off" placeholder="直接輸入成語前兩字（例如：從善 → Enter、袖手 → Enter）..." class="flex-1 min-w-[200px] px-3.5 py-2 rounded-xl bg-white border-2 border-amber-300 text-xs sm:text-sm focus:outline-none focus:border-indigoInk" />
                  <select id="p-picker-level" class="bg-white border border-amber-300 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold text-inkText cursor-pointer">
                    <option value="ALL">全部難度</option>
                    ${IDIOM_LEVELS.map((lv) => `<option value="${lv.key}">${lv.label}（${lv.key}）</option>`).join("")}
                  </select>
                </div>
                <div id="p-picker-results" class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-60 overflow-y-auto pr-1"></div>
              </div>

              <!-- 分頁 2：批次貼上匯入（支援換行、頓號、編號、整段 LINE 訊息） -->
              <div id="p-picker-pane-paste" class="hidden space-y-3">
                <p class="text-[11px] text-amber-900/90">
                  直接貼上成語清單（支援換行、頓號、逗號、編號，或整段聯絡簿／LINE 訊息），系統會自動抓出題庫內收錄的成語、自動去重並提示相似錯字。
                </p>
                <textarea id="p-bulk-paste-input" rows="4" placeholder="範例：&#10;1. 從善如流、袖手旁觀、開門見山&#10;或直接貼上一整段考前重點訊息..." class="w-full px-3.5 py-2.5 rounded-xl bg-white border border-amber-300 text-xs sm:text-sm focus:outline-none focus:border-indigoInk leading-relaxed"></textarea>
                <div class="flex flex-wrap items-center gap-2">
                  <button type="button" id="p-bulk-parse-btn" class="px-4 py-2 rounded-xl bg-indigoInk hover:bg-indigoLight text-white text-xs sm:text-sm font-black shadow-sm cursor-pointer">
                    <i class="fa-solid fa-magnifying-glass mr-1"></i>解析比對成語
                  </button>
                  <button type="button" id="p-bulk-clear-btn" class="px-3.5 py-2 rounded-xl bg-white border border-amber-300 hover:bg-amber-100 text-amber-950 text-xs font-bold cursor-pointer">
                    清空內容
                  </button>
                </div>
                <div id="p-bulk-paste-preview" class="hidden space-y-2.5"></div>
              </div>

              <!-- 分頁 3：依條件／錯題本整批加入 -->
              <div id="p-picker-pane-batch" class="hidden space-y-3">
                <!-- 區塊 A：從錯題本一鍵匯入 -->
                <div class="p-3.5 rounded-xl bg-white border border-rose-200 flex flex-wrap items-center justify-between gap-2.5">
                  <div>
                    <div class="text-xs sm:text-sm font-black text-cinnabar">
                      <i class="fa-solid fa-book-medical mr-1"></i>從「錯題本」一鍵匯入
                    </div>
                    <p id="p-wrong-import-desc" class="text-[11px] text-mutedText mt-0.5">正在讀取錯題本...</p>
                  </div>
                  <button type="button" id="p-wrong-import-btn" class="px-4 py-2 rounded-xl bg-cinnabar hover:bg-cinnabarHover disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-black shadow-sm cursor-pointer">
                    <i class="fa-solid fa-file-import mr-1"></i>全部匯入本題庫
                  </button>
                </div>

                <!-- 區塊 B：依難度 × 主題分類整批加入 -->
                <div class="p-3.5 rounded-xl bg-white border border-amber-200 space-y-2.5">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="text-xs sm:text-sm font-black text-indigoInk">
                      <i class="fa-solid fa-filter mr-1 text-amber-600"></i>依「難度 × 主題分類」整批隨機或全選加入
                    </div>
                    <span id="p-cond-avail-badge" class="text-[11px] font-black text-indigoInk bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-full">符合 -- 則</span>
                  </div>
                  <div class="flex flex-wrap gap-2">
                    <select id="p-cond-level" class="bg-paper border border-stone-300 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold text-inkText cursor-pointer">
                      <option value="ALL">全部難度</option>
                      ${IDIOM_LEVELS.map((lv) => `<option value="${lv.key}">${lv.label}（${lv.key}）</option>`).join("")}
                    </select>
                    <select id="p-cond-tag" class="flex-1 min-w-[180px] bg-paper border border-stone-300 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold text-inkText cursor-pointer">
                      <option value="ALL">全部主題分類</option>
                    </select>
                  </div>
                  <div class="flex flex-wrap gap-2 pt-0.5">
                    <button type="button" data-cond-add="10" class="p-cond-add-btn px-3.5 py-1.5 rounded-xl bg-indigoInk hover:bg-indigoLight text-white text-xs font-black cursor-pointer">隨機加入 10 則</button>
                    <button type="button" data-cond-add="20" class="p-cond-add-btn px-3.5 py-1.5 rounded-xl bg-indigoInk hover:bg-indigoLight text-white text-xs font-black cursor-pointer">隨機加入 20 則</button>
                    <button type="button" data-cond-add="30" class="p-cond-add-btn px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black cursor-pointer">隨機加入 30 則</button>
                    <button type="button" data-cond-add="ALL" class="p-cond-add-btn px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-black cursor-pointer">全部加入（補滿上限）</button>
                  </div>
                </div>
              </div>
            </div>

            <!-- 本庫收錄成語篩選與精簡多欄列表 -->
            <div class="space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <input type="text" id="p-idiom-search" placeholder="篩選本題庫已收錄的成語..." class="flex-1 min-w-[200px] px-3.5 py-2 rounded-xl bg-paper border border-stone-300 text-xs sm:text-sm" />
                <span id="p-batch-list-hint" class="text-xs font-bold text-mutedText">僅顯示本題庫收錄成語</span>
              </div>
              <div id="p-idiom-mastery-list" class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-7 xl:grid-cols-8 gap-1.5 max-h-[520px] overflow-y-auto pr-1"></div>
            </div>
          </div>
          </div>
        </div>

        <!-- ★ 學習成長報告（預設整區收合；近 7/30/60/180 天成長曲線 ＋ 五大單元分佈 ＋ 認讀／填空錯題比對） -->
        <div id="p-growth-card" class="academy-card p-5 sm:p-6 border-2 border-emerald-200/80 bg-gradient-to-br from-white to-emerald-50/25">
          <button type="button" id="p-growth-master-toggle" aria-expanded="false" class="w-full flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer group">
            <div class="min-w-0 flex-1">
              <h2 class="font-serif font-black ui-section-title text-indigoInk flex items-center gap-2">
                <i class="fa-solid fa-seedling text-jade"></i> 學習成長報告
              </h2>
              <p class="ui-desc text-mutedText mt-0.5">
                近 7／30／60／180 天練習量與正確率曲線、五大單元分佈與認讀／填空錯題比對
              </p>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <span id="p-growth-master-pill" class="px-3 py-1.5 rounded-xl ui-caption font-black bg-emerald-100 group-hover:bg-emerald-200 text-emerald-900 border border-emerald-300 transition">
                展開報告
              </span>
              <span class="w-8 h-8 rounded-xl bg-white border border-emerald-200 text-emerald-800 flex items-center justify-center transition">
                <i id="p-growth-master-chevron" class="fa-solid fa-chevron-down text-xs transition-transform duration-200"></i>
              </span>
            </div>
          </button>

          <div id="p-growth-body" class="hidden pt-4 mt-4 border-t border-emerald-200/70 animate-fade-in">
            <div id="p-growth-report-slot">
              <div class="py-8 text-center text-xs font-bold text-mutedText">
                <i class="fa-solid fa-spinner fa-spin mr-1.5 text-jade"></i>載入學習成長報告中...
              </div>
            </div>
          </div>
        </div>

        <!-- ★ 常見問題 (FAQ，預設整區收合以節省空間) -->
        <div id="p-faq-card" class="academy-card p-5 sm:p-6 border-2 border-amber-200/80 bg-gradient-to-br from-white to-amber-50/35">
          <button type="button" id="p-faq-master-toggle" aria-expanded="false" class="w-full flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer group">
            <div>
              <h2 class="font-serif font-black ui-section-title text-indigoInk flex items-center gap-2">
                <i class="fa-solid fa-circle-question text-amber-600"></i> 常見問題（FAQ）
              </h2>
              <p class="ui-desc text-mutedText mt-0.5">
                方案價格表、購買須知、退費政策、帳號同步、題庫設定、發音與卡牌回收等常見說明
              </p>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <span id="p-faq-master-pill" class="px-3 py-1.5 rounded-xl ui-caption font-black bg-amber-100 group-hover:bg-amber-200 text-amber-900 border border-amber-300 transition">
                展開查看（${FAQ_ITEMS.length} 則）
              </span>
              <span class="w-8 h-8 rounded-xl bg-white border border-amber-200 text-amber-800 flex items-center justify-center transition">
                <i id="p-faq-master-chevron" class="fa-solid fa-chevron-down text-xs transition-transform duration-200"></i>
              </span>
            </div>
          </button>

          <div id="p-faq-body" class="hidden pt-4 mt-4 border-t border-amber-200/70 space-y-3.5 animate-fade-in">
            <div id="p-faq-cats" class="flex flex-wrap gap-1.5 sm:gap-2"></div>
            <div id="p-faq-list" class="space-y-2"></div>
          </div>
        </div>

        <!-- ★ 意見回饋與題庫勘誤 -->
        <div class="academy-card p-5 sm:p-6 space-y-4 border-2 border-indigo-200/80 bg-gradient-to-br from-white to-indigo-50/40">
          <div>
            <h2 class="font-serif font-black ui-section-title text-indigoInk flex items-center gap-2">
              <i class="fa-solid fa-comment-dots text-indigoInk"></i> 意見回饋與題庫勘誤
            </h2>
            <p class="ui-desc text-mutedText mt-0.5">
              若發現成語釋義、注音發音、錯別字有誤，或有新功能許願，歡迎填寫意見回饋表單告訴我們！
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-3">
            ${hasGoogleForm ? `
              <a href="${escapeHtml(FEEDBACK_FORM_URL)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-indigoInk hover:bg-indigoLight text-white font-black ui-control shadow transition">
                <i class="fa-solid fa-up-right-from-square"></i>
                <span>前往填寫意見回饋表單</span>
              </a>
            ` : `
              <button type="button" id="p-feedback-form-placeholder" class="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-indigoInk hover:bg-indigoLight text-white font-black ui-control shadow transition cursor-pointer">
                <i class="fa-solid fa-pen-to-square"></i>
                <span>前往填寫意見回饋表單</span>
              </button>
            `}
            <a href="${LINE_SUPPORT_URL}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black ui-control shadow-sm transition">
              <i class="fa-brands fa-line text-base"></i>
              <span>官方 LINE 客服 ${LINE_SUPPORT_ID}</span>
            </a>
          </div>
        </div>
      </div>
    `;

    container.querySelector("#p-auth-btn").onclick = () => openUpgradeGate({ showLogoutOption: !trial });

    // 掛載 GEPT 月曆簽到元件
    mountCheckinCalendar(container.querySelector("#p-checkin-calendar-slot"), store, {
      onCheckinDone: (res) => {
        const ptsEl = container.querySelector("#p-points");
        const stEl = container.querySelector("#p-streak");
        if (ptsEl) ptsEl.textContent = String(store.getState().profile.points || 0);
        if (stEl) stEl.textContent = String(res.streak);
      }
    });

    const formPlaceholderBtn = container.querySelector("#p-feedback-form-placeholder");
    if (formPlaceholderBtn) {
      formPlaceholderBtn.onclick = () => {
        window.showToast?.("意見回饋表單維護中，歡迎先透過官方 LINE 或客服信箱聯繫我們！", "info");
      };
    }

    // ★ 個人偏好設定（預設解釋來源等）預設整區收合，並於摘要列即時顯示目前偏好
    let prefsPanelOpen = false;
    const prefsMasterBtn = container.querySelector("#p-prefs-master-toggle");
    const prefsMasterPill = container.querySelector("#p-prefs-master-pill");
    const prefsMasterChevron = container.querySelector("#p-prefs-master-chevron");
    const prefsBodyEl = container.querySelector("#p-prefs-body");
    const prefsSummaryEl = container.querySelector("#p-prefs-summary");

    const syncPrefsSummary = () => {
      if (!prefsSummaryEl) return;
      const curExpKey = store?.getDefaultExpSource?.() || "exp1";
      const curSenKey = store?.getDefaultSentenceTier?.() || "low";
      const curSoundKey = SoundFX.getStyle();
      const curFont = (store?.getFontScale?.() || "standard") === "large" ? "大字護眼" : "標準字";
      const curThemeId = store?.getTheme?.() || getActiveThemeId();
      const themeLabel = THEME_CATALOG.find((t) => t.id === curThemeId)?.shortName || "繪本書院";
      const expLabel = EXP_SOURCES.find((s) => s.key === curExpKey)?.shortLabel || "淺白解釋";
      const senLabel = SENTENCE_TIERS.find((t) => t.key === curSenKey)?.label || "低年級例句";
      const sndLabel = SOUND_STYLES.find((st) => st.key === curSoundKey)?.shortLabel || "書院風";
      prefsSummaryEl.textContent = `目前預設：${themeLabel}｜${expLabel}｜${senLabel}｜${sndLabel}｜${curFont}`;
    };
    const syncPrefsMasterPanel = () => {
      if (prefsBodyEl) prefsBodyEl.classList.toggle("hidden", !prefsPanelOpen);
      if (prefsMasterBtn) prefsMasterBtn.setAttribute("aria-expanded", prefsPanelOpen ? "true" : "false");
      if (prefsMasterPill) prefsMasterPill.textContent = prefsPanelOpen ? "收合設定" : "展開設定";
      if (prefsMasterChevron) prefsMasterChevron.classList.toggle("rotate-180", prefsPanelOpen);
    };
    if (prefsMasterBtn) {
      prefsMasterBtn.onclick = () => {
        window.SoundFX?.playTap?.();
        prefsPanelOpen = !prefsPanelOpen;
        syncPrefsMasterPanel();
      };
    }
    syncPrefsSummary();
    syncPrefsMasterPanel();

    // ★ 題庫設定預設整區收合，點擊標題列可展開／收合
    let libraryPanelOpen = false;

    // ★ 學習成長報告（預設整區收合，展開時按需載入獨立 learningLog ＋ wrongBook）
    let growthPanelOpen = false;
    let growthLoaded = false;
    const growthMasterBtn = container.querySelector("#p-growth-master-toggle");
    const growthMasterPill = container.querySelector("#p-growth-master-pill");
    const growthMasterChevron = container.querySelector("#p-growth-master-chevron");
    const growthBodyEl = container.querySelector("#p-growth-body");
    const growthSlotEl = container.querySelector("#p-growth-report-slot");

    const renderGrowthPanel = async ({ forceRefresh = false } = {}) => {
      if (!growthSlotEl) return;
      const latestSnap = store?.getState?.() || snap;
      const [logMap, wrongBook] = await Promise.all([
        loadLearningLog(uid, db, { forceRefresh }).catch(() => getCachedLearningLog(uid)),
        loadWrongBook(uid, db).catch(() => ({}))
      ]);
      if (!document.body.contains(growthSlotEl)) return;
      mountGrowthReport(growthSlotEl, {
        logMap,
        profile: latestSnap.profile || {},
        wrongBook,
        onOpenWrongBook: () => {
          openWrongBookModal({
            uid,
            db,
            bank: fullBank.length > 0 ? fullBank : null,
            onChanged: () => renderGrowthPanel({ forceRefresh: false })
          });
        }
      });
    };

    const syncGrowthMasterPanel = () => {
      if (growthBodyEl) growthBodyEl.classList.toggle("hidden", !growthPanelOpen);
      if (growthMasterBtn) growthMasterBtn.setAttribute("aria-expanded", growthPanelOpen ? "true" : "false");
      if (growthMasterPill) growthMasterPill.textContent = growthPanelOpen ? "收合報告" : "展開報告";
      if (growthMasterChevron) growthMasterChevron.classList.toggle("rotate-180", growthPanelOpen);
    };

    if (growthMasterBtn) {
      growthMasterBtn.onclick = () => {
        window.SoundFX?.playTap?.();
        growthPanelOpen = !growthPanelOpen;
        syncGrowthMasterPanel();
        if (growthPanelOpen && !growthLoaded) {
          growthLoaded = true;
          renderGrowthPanel();
        }
      };
    }
    syncGrowthMasterPanel();
    const libMasterBtn = container.querySelector("#p-library-master-toggle");
    const libMasterPill = container.querySelector("#p-library-master-pill");
    const libMasterChevron = container.querySelector("#p-library-master-chevron");
    const libBodyEl = container.querySelector("#p-library-body");
    const syncLibraryMasterPanel = () => {
      if (libBodyEl) libBodyEl.classList.toggle("hidden", !libraryPanelOpen);
      if (libMasterBtn) libMasterBtn.setAttribute("aria-expanded", libraryPanelOpen ? "true" : "false");
      if (libMasterPill) libMasterPill.textContent = libraryPanelOpen ? "收合設定" : "展開設定";
      if (libMasterChevron) libMasterChevron.classList.toggle("rotate-180", libraryPanelOpen);
    };
    if (libMasterBtn) {
      libMasterBtn.onclick = () => {
        window.SoundFX?.playTap?.();
        libraryPanelOpen = !libraryPanelOpen;
        syncLibraryMasterPanel();
      };
    }
    syncLibraryMasterPanel();

    // ★ 常見問題（FAQ）預設整區收合＋分類篩選與單題折疊展開
    let faqPanelOpen = false;
    let activeFaqCat = "ALL";
    const openFaqIds = new Set();
    const faqMasterBtn = container.querySelector("#p-faq-master-toggle");
    const faqMasterPill = container.querySelector("#p-faq-master-pill");
    const faqMasterChevron = container.querySelector("#p-faq-master-chevron");
    const faqBodyEl = container.querySelector("#p-faq-body");
    const faqCatsEl = container.querySelector("#p-faq-cats");
    const faqListEl = container.querySelector("#p-faq-list");

    const syncFaqMasterPanel = () => {
      if (faqBodyEl) faqBodyEl.classList.toggle("hidden", !faqPanelOpen);
      if (faqMasterBtn) faqMasterBtn.setAttribute("aria-expanded", faqPanelOpen ? "true" : "false");
      if (faqMasterPill) faqMasterPill.textContent = faqPanelOpen ? "收合常見問題" : `展開查看（${FAQ_ITEMS.length} 則）`;
      if (faqMasterChevron) faqMasterChevron.classList.toggle("rotate-180", faqPanelOpen);
    };
    if (faqMasterBtn) {
      faqMasterBtn.onclick = () => {
        window.SoundFX?.playTap?.();
        faqPanelOpen = !faqPanelOpen;
        syncFaqMasterPanel();
      };
    }
    syncFaqMasterPanel();

    const renderFaqSection = () => {
      if (!faqCatsEl || !faqListEl) return;
      faqCatsEl.innerHTML = FAQ_CATEGORIES.map((cat) => {
        const cnt = cat.key === "ALL"
          ? FAQ_ITEMS.length
          : FAQ_ITEMS.filter((item) => item.cat === cat.key).length;
        const isAct = cat.key === activeFaqCat;
        return `
          <button type="button" data-faq-cat="${cat.key}" class="px-3 py-1.5 rounded-xl border ui-caption font-black transition cursor-pointer ${
            isAct
              ? "bg-indigoInk text-white border-indigoInk shadow-sm"
              : "bg-white hover:bg-amber-50 text-inkText border-stone-200"
          }">
            ${escapeHtml(cat.label)}（${cnt}）
          </button>
        `;
      }).join("");

      const filtered = activeFaqCat === "ALL"
        ? FAQ_ITEMS
        : FAQ_ITEMS.filter((item) => item.cat === activeFaqCat);

      faqListEl.innerHTML = filtered.map((item, idx) => {
        const isOpen = openFaqIds.has(item.id);
        return `
          <div class="rounded-2xl border transition overflow-hidden ${
            isOpen
              ? "border-amber-400 bg-white shadow-sm"
              : "border-stone-200 bg-white/90 hover:border-amber-300"
          }">
            <button
              type="button"
              data-faq-toggle="${item.id}"
              aria-expanded="${isOpen ? "true" : "false"}"
              class="w-full px-4 py-3 sm:py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <div class="flex items-start sm:items-center gap-2.5 min-w-0">
                <span class="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 ui-caption font-black shrink-0">${escapeHtml(item.catLabel)}</span>
                <span class="ui-control font-black text-indigoInk leading-snug">Q${idx + 1}. ${escapeHtml(item.q)}</span>
              </div>
              <i class="fa-solid fa-chevron-down text-xs text-mutedText shrink-0 transition-transform duration-200 ${isOpen ? "rotate-180 text-amber-700" : ""}"></i>
            </button>
            ${isOpen ? `
              <div class="px-4 pb-4 pt-2.5 border-t border-amber-100/80 bg-amber-50/25 animate-fade-in">
                ${item.aHtml ? item.aHtml : `<p class="ui-desc text-inkText leading-relaxed">${escapeHtml(item.a)}</p>`}
              </div>
            ` : ""}
          </div>
        `;
      }).join("");

      faqCatsEl.querySelectorAll("[data-faq-cat]").forEach((btn) => {
        btn.onclick = () => {
          window.SoundFX?.playTap?.();
          activeFaqCat = btn.getAttribute("data-faq-cat") || "ALL";
          renderFaqSection();
        };
      });

      faqListEl.querySelectorAll("[data-faq-toggle]").forEach((btn) => {
        btn.onclick = () => {
          window.SoundFX?.playTap?.();
          const id = btn.getAttribute("data-faq-toggle");
          if (openFaqIds.has(id)) openFaqIds.delete(id);
          else openFaqIds.add(id);
          renderFaqSection();
        };
      });
    };
    renderFaqSection();

    // 個人預設解釋切換（4 種）
    container.querySelectorAll('input[name="p-default-exp"]').forEach((radio) => {
      radio.onchange = async () => {
        const val = radio.value;
        await store?.setDefaultExpSource?.(val);
        container.querySelector("#p-exp-warning-slot").innerHTML = renderExpWarningHtml(val);
        container.querySelectorAll(".p-exp-opt").forEach((lbl) => {
          const checked = lbl.querySelector("input").checked;
          lbl.classList.toggle("border-indigoInk", checked);
          lbl.classList.toggle("bg-indigo-50/70", checked);
          lbl.classList.toggle("border-stone-200", !checked);
          lbl.classList.toggle("bg-paper", !checked);
        });
        syncPrefsSummary();
        window.showToast?.("已更新個人預設解釋版本並同步！", "success");
      };
    });

    // 個人預設例句分級切換
    container.querySelectorAll('input[name="p-default-sen"]').forEach((radio) => {
      radio.onchange = async () => {
        const val = radio.value;
        await store?.setDefaultSentenceTier?.(val);
        container.querySelectorAll(".p-sen-opt").forEach((lbl) => {
          const checked = lbl.querySelector("input").checked;
          lbl.classList.toggle("border-emerald-700", checked);
          lbl.classList.toggle("bg-emerald-50/70", checked);
          lbl.classList.toggle("border-stone-200", !checked);
          lbl.classList.toggle("bg-paper", !checked);
        });
        syncPrefsSummary();
        window.showToast?.("已更新個人預設例句分級！", "success");
      };
    });

    // 互動音效風格切換（書院風／闖關風）＋試聽
    container.querySelectorAll('input[name="p-sound-style"]').forEach((radio) => {
      radio.onchange = () => {
        const nextStyle = SoundFX.setStyle(radio.value);
        container.querySelectorAll(".p-sound-opt").forEach((lbl) => {
          const checked = lbl.querySelector("input").checked;
          lbl.classList.toggle("border-amber-500", checked);
          lbl.classList.toggle("bg-amber-50/70", checked);
          lbl.classList.toggle("border-stone-200", !checked);
          lbl.classList.toggle("bg-paper", !checked);
        });
        syncPrefsSummary();
        if (SoundFX.isMuted()) {
          window.showToast?.(`已切換為「${nextStyle === "arcade" ? "活潑闖關風" : "溫潤書院風"}」（目前已靜音，點右上角可開啟聲音）`, "info");
        } else {
          SoundFX.playCorrect();
          window.showToast?.(`已切換為「${nextStyle === "arcade" ? "活潑闖關風" : "溫潤書院風"}」！`, "success");
        }
      };
    });
    const soundPreviewBtn = container.querySelector("#p-sound-preview-btn");
    if (soundPreviewBtn) {
      soundPreviewBtn.onclick = () => {
        if (SoundFX.isMuted()) {
          SoundFX.notifyMutedSpeechAttempt();
          return;
        }
        SoundFX.playVictory();
      };
    }

    // 介面風格主題切換（繪本書院／青瓷雅韻／粉櫻花語），與頂部頭像選單雙向同步
    const syncThemeRadios = (themeId) => {
      const targetVal = THEME_CATALOG.some((t) => t.id === themeId && t.enabled) ? themeId : "academy";
      container.querySelectorAll(".p-theme-opt").forEach((lbl) => {
        const inp = lbl.querySelector("input");
        const checked = inp && inp.value === targetVal;
        if (inp) inp.checked = checked;
        lbl.classList.toggle("border-emerald-700", checked);
        lbl.classList.toggle("bg-emerald-50/70", checked);
        lbl.classList.toggle("border-stone-200", !checked);
        lbl.classList.toggle("bg-paper", !checked);
      });
    };
    container.querySelectorAll('input[name="p-ui-theme"]').forEach((radio) => {
      radio.onchange = async () => {
        const val = radio.value;
        syncThemeRadios(val);
        applyTheme(val, document);
        await store?.setTheme?.(val);
        syncPrefsSummary();
        window.SoundFX?.playTap?.();
      };
    });

    // 全站字體大小切換（標準字／大字護眼），與頂部列按鈕雙向同步
    const syncFontRadios = (scale) => {
      const targetVal = scale === "large" ? "large" : "standard";
      container.querySelectorAll(".p-font-opt").forEach((lbl) => {
        const inp = lbl.querySelector("input");
        const checked = inp && inp.value === targetVal;
        if (inp) inp.checked = checked;
        lbl.classList.toggle("border-cinnabar", checked);
        lbl.classList.toggle("bg-rose-50/70", checked);
        lbl.classList.toggle("border-stone-200", !checked);
        lbl.classList.toggle("bg-paper", !checked);
      });
    };
    container.querySelectorAll('input[name="p-font-scale"]').forEach((radio) => {
      radio.onchange = async () => {
        const val = radio.value;
        syncFontRadios(val);
        await store?.setFontScale?.(val);
        syncPrefsSummary();
        window.SoundFX?.playTap?.();
      };
    });
    if (store?.subscribe) {
      this._unsubFont = store.subscribe((ev) => {
        if (["fontScale:updated", "theme:updated", "profile:synced", "user:switched"].includes(ev)) {
          syncFontRadios(store.getFontScale?.() || "standard");
          syncThemeRadios(store.getTheme?.() || getActiveThemeId());
          syncPrefsSummary();
        }
      });
    }

    // ★ GEPT 風格同類疊合頭像渲染
    const normalizeAvatarImgUrl = (rawUrl) => {
      const u = String(rawUrl || "").trim();
      if (!u) return "";
      const m = u.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/raw\/(.+)$/i);
      return m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}` : u;
    };

    const renderStackedAvatars = () => {
      const currentAv = store?.getState?.()?.profile?.avatarId || "A_Avatar01";
      const currentObj = avatars.find((a) => a.id === currentAv) || avatars[0];
      const preview = container.querySelector("#p-avatar-preview");
      if (currentObj?.imageUrl) {
        preview.innerHTML = `<img src="${escapeHtml(currentObj.imageUrl)}" alt="${escapeHtml(currentObj.name)}" onerror="this.parentElement.textContent='${escapeHtml(currentObj.name.slice(0, 2))}'" class="w-full h-full object-cover" />`;
        // 若目前帳號尚未儲存 avatarUrl（或為舊網址），順手同步至頂部導覽列頭像
        const savedUrl = String(store?.getState?.()?.profile?.avatarUrl || "").trim();
        if (!savedUrl || savedUrl !== currentObj.imageUrl) {
          window.__setTopBarStatus?.({ avatarUrl: currentObj.imageUrl });
        }
      } else {
        preview.textContent = currentObj?.name?.slice(0, 2) || "文豪";
      }

      // 依 category 分組疊合
      const groups = new Map();
      avatars.forEach((av) => {
        const cat = String(av.category || "精選系列").trim() || "精選系列";
        if (!groups.has(cat)) groups.set(cat, []);
        groups.get(cat).push(av);
      });

      const host = container.querySelector("#p-avatars-stacked");
      host.innerHTML = [...groups.entries()].map(([cat, list]) => {
        const isExpanded = expandedAvatarCategory === cat;
        const containsCurrent = list.some((a) => a.id === currentAv);
        const stackThumbs = list.slice(0, 4);

        return `
          <div class="rounded-2xl border-2 transition overflow-hidden ${
            isExpanded
              ? "border-indigoInk bg-white shadow-sm"
              : containsCurrent
                ? "border-amber-400 bg-amber-50/40"
                : "border-stone-200 bg-paper hover:border-stone-300"
          }">
            <!-- 同類疊合摘要列（點擊展開/收合） -->
            <button type="button" data-av-cat="${escapeHtml(cat)}" class="w-full p-3.5 sm:p-4 flex items-center justify-between gap-3 text-left cursor-pointer">
              <div class="flex items-center gap-3.5 min-w-0">
                <!-- 重疊頭像疊牌視覺 -->
                <div class="flex items-center -space-x-3 shrink-0 pl-0.5">
                  ${stackThumbs.map((av, idx) => `
                    <div class="w-11 h-11 rounded-xl border-2 border-white bg-indigoInk text-amber-300 flex items-center justify-center font-serif font-black text-xs overflow-hidden shadow-md" style="z-index:${10 - idx}; transform: rotate(${idx === 0 ? "-3deg" : idx === 1 ? "2deg" : idx === 2 ? "-2deg" : "3deg"});">
                      ${av.imageUrl
                        ? `<img src="${escapeHtml(av.imageUrl)}" alt="${escapeHtml(av.name)}" onerror="this.parentElement.textContent='${escapeHtml(av.name)}'" class="w-full h-full object-cover" />`
                        : escapeHtml(av.name.slice(0, 2))}
                    </div>
                  `).join("")}
                </div>
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-serif font-black text-base text-indigoInk">${escapeHtml(cat)}系列</span>
                    <span class="px-2 py-0.5 rounded-full bg-stone-200/80 text-inkText text-[10px] font-black">共 ${list.length} 款</span>
                    ${containsCurrent ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">使用中：${escapeHtml(currentObj.name)}</span>` : ""}
                  </div>
                  <p class="text-[11px] text-mutedText mt-0.5 truncate">${isExpanded ? "點擊下方任一頭像立即套用，再點此處可疊回收納" : `點擊展開「${escapeHtml(cat)}」全部 ${list.length} 款專屬頭像`}</p>
                </div>
              </div>
              <span class="w-8 h-8 rounded-full bg-white border border-stone-200 flex items-center justify-center text-indigoInk shrink-0 transition-transform ${isExpanded ? "rotate-180" : ""}">
                <i class="fa-solid fa-chevron-down text-xs"></i>
              </span>
            </button>

            <!-- 展開後顯示該系列所有頭像 -->
            ${isExpanded ? `
              <div class="px-4 pb-4 pt-2 border-t border-stone-100 bg-white">
                <div class="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                  ${list.map((av) => {
                    const isAct = av.id === currentAv;
                    return `
                      <button type="button" data-av-id="${escapeHtml(av.id)}" class="p-av-btn flex flex-col items-center gap-1.5 p-2.5 rounded-2xl border-2 cursor-pointer transition ${
                        isAct ? "border-indigoInk bg-indigo-50 shadow-sm" : "border-stone-200 bg-paper hover:border-indigoInk/50"
                      }">
                        <div class="w-14 h-14 rounded-xl bg-indigoInk text-amber-300 flex items-center justify-center font-serif font-black text-sm overflow-hidden shadow-sm">
                          ${av.imageUrl ? `<img src="${escapeHtml(av.imageUrl)}" alt="${escapeHtml(av.name)}" onerror="this.parentElement.textContent='${escapeHtml(av.name)}'" class="w-full h-full object-cover" />` : escapeHtml(av.name)}
                        </div>
                        <span class="text-xs font-black text-inkText truncate max-w-full">${escapeHtml(av.name)}</span>
                        ${isAct ? `<span class="text-[10px] font-black text-emerald-700"><i class="fa-solid fa-check mr-0.5"></i>使用中</span>` : ""}
                      </button>
                    `;
                  }).join("")}
                </div>
              </div>
            ` : ""}
          </div>
        `;
      }).join("");

      host.querySelectorAll("[data-av-cat]").forEach((btn) => {
        btn.onclick = () => {
          const cat = btn.getAttribute("data-av-cat");
          expandedAvatarCategory = expandedAvatarCategory === cat ? null : cat;
          renderStackedAvatars();
        };
      });

      host.querySelectorAll(".p-av-btn").forEach((btn) => {
        btn.onclick = async () => {
          const avId = btn.getAttribute("data-av-id");
          const obj = avatars.find((a) => a.id === avId);
          await store?.updateProfile?.((p) => {
            p.avatarId = avId;
            p.avatarUrl = obj?.imageUrl || "";
          }, "avatar:updated");
          renderStackedAvatars();
          window.showToast?.(`已更換頭像為「${obj?.name || avId}」`, "success");
        };
      });
    };

    if (db) {
      fetchVersionedData(db, {
        cacheKey: "avatars_meta_v1",
        versionKey: "avatars",
        fetcher: async () => {
          const s = await db.ref(DB_PATHS.AVATARS_META).once("value");
          return s.exists() && s.val() ? s.val() : null;
        }
      }).then((rawAvatars) => {
        if (rawAvatars && typeof rawAvatars === "object") {
          const rawList = Object.entries(rawAvatars).map(([k, v]) => ({
            id: v.id || k,
            AvatarName: v.AvatarName || v.name || k,
            name: v.AvatarName || v.name || k,
            category: v.category || "精選",
            imageUrl: normalizeAvatarImgUrl(v.imageUrl || "")
          }));
          const normalized = getSharedAvatarList({ avatars: rawList }).map((v) => ({
            id: v.id,
            name: v.AvatarName || v.name || v.id,
            category: v.category || "精選",
            imageUrl: normalizeAvatarImgUrl(v.imageUrl || "")
          }));
          if (normalized.length > 0) avatars = normalized;
        }
        renderStackedAvatars();
      }).catch(() => renderStackedAvatars());
    } else {
      renderStackedAvatars();
    }

    // ==================== 題庫設定（全系統題庫 ＋ 自訂題庫；各庫獨立熟練紀錄與門檻） ====================
    const [bank, mState] = await Promise.all([
      loadSharedIdiomBank(db, { trialOnly: trial }),
      loadIdiomMasteryState(uid, db)
    ]);
    fullBank = bank;
    masteryByLibrary = mState.masteryByLibrary;
    masteryConfig = reconcileCustomLibraries(fullBank, masteryByLibrary, mState.config);
    await saveMasteryConfig(uid, db, masteryConfig);

    const autosavePill = container.querySelector("#p-autosave-pill");
    let autosaveTimer = null;
    const flashAutosave = () => {
      if (!autosavePill) return;
      autosavePill.classList.remove("hidden");
      clearTimeout(autosaveTimer);
      autosaveTimer = setTimeout(() => autosavePill.classList.add("hidden"), 2200);
    };

    const sysThresholdInput = container.querySelector("#p-sys-threshold-input");
    const sysStatsBadge = container.querySelector("#p-sys-stats-badge");
    const sysSubStats = container.querySelector("#p-sys-sub-stats");
    const sysMasteredCntEl = container.querySelector("#p-sys-mastered-cnt");
    const sysToggleMasteredBtn = container.querySelector("#p-sys-toggle-mastered");
    const sysResetBtn = container.querySelector("#p-sys-reset-btn");
    const sysMasteredPanel = container.querySelector("#p-sys-mastered-panel");
    const sysMasteredSearch = container.querySelector("#p-sys-mastered-search");
    const sysMasteredListEl = container.querySelector("#p-sys-mastered-list");

    const customCountBadge = container.querySelector("#p-custom-count-badge");
    const batchGroupsBar = container.querySelector("#p-batch-groups-bar");
    const activeBatchBar = container.querySelector("#p-active-batch-bar");
    const pickerPanel = container.querySelector("#p-batch-picker-panel");
    const pickerSearch = container.querySelector("#p-picker-search");
    const pickerLevel = container.querySelector("#p-picker-level");
    const pickerResultsEl = container.querySelector("#p-picker-results");
    const batchIdiomSearch = container.querySelector("#p-idiom-search");
    const batchListHint = container.querySelector("#p-batch-list-hint");
    const listEl = container.querySelector("#p-idiom-mastery-list");

    const openBatchFormModal = ({
      title,
      initialName = "",
      showModeToggle = false,
      initialAutoRefill = false,
      initialFillSize = DEFAULT_FILL_SIZE,
      confirmLabel = "確定"
    }) => {
      return new Promise((resolve) => {
        const modal = document.createElement("div");
        modal.className = "fixed inset-0 z-[120] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto";
        modal.innerHTML = `
          <div class="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-white border-2 border-indigoInk shadow-2xl p-5 sm:p-6 space-y-4 my-auto animate-fade-in">
            <div class="flex items-center justify-between gap-2">
              <h3 class="font-serif font-black text-lg text-indigoInk">${escapeHtml(title)}</h3>
              <button type="button" data-bm-cancel class="w-8 h-8 rounded-lg hover:bg-stone-100 text-mutedText cursor-pointer">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>
            <div class="space-y-3 text-xs">
              <div>
                <label class="block font-black text-indigoInk mb-1">個人題庫名稱（最多 24 字）</label>
                <input type="text" id="p-bm-name" maxlength="24" value="${escapeHtml(initialName)}" placeholder="例如：五上第一次段考、30題每日特訓" class="w-full px-3.5 py-2.5 rounded-xl bg-paper border-2 border-stone-300 focus:border-indigoInk focus:outline-none text-sm font-bold text-inkText" />
              </div>
              ${showModeToggle ? `
                <div class="space-y-2">
                  <span class="block font-black text-indigoInk">收錄方式</span>
                  <div class="grid grid-cols-2 gap-2">
                    <label class="flex items-start gap-2 p-2.5 rounded-xl border border-stone-200 bg-paper cursor-pointer">
                      <input type="radio" name="p-bm-mode" value="manual" ${!initialAutoRefill ? "checked" : ""} class="mt-0.5 accent-amber-600" />
                      <span>
                        <b class="block text-inkText">僅手動加入</b>
                        <span class="text-[11px] text-mutedText">只放自己搜尋挑選的成語</span>
                      </span>
                    </label>
                    <label class="flex items-start gap-2 p-2.5 rounded-xl border border-stone-200 bg-paper cursor-pointer">
                      <input type="radio" name="p-bm-mode" value="auto" ${initialAutoRefill ? "checked" : ""} class="mt-0.5 accent-indigoInk" />
                      <span>
                        <b class="block text-inkText">自動填滿</b>
                        <span class="text-[11px] text-mutedText">同級隨機填滿，熟練自動遞補</span>
                      </span>
                    </label>
                  </div>
                  <div id="p-bm-fillsize-wrap" class="${initialAutoRefill ? "" : "hidden"} flex items-center gap-2 p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200">
                    <label for="p-bm-fillsize" class="font-black text-indigoInk">自動填滿題數（${MIN_FILL_SIZE}～${MAX_FILL_SIZE} 則）：</label>
                    <input type="number" id="p-bm-fillsize" min="${MIN_FILL_SIZE}" max="${MAX_FILL_SIZE}" value="${sanitizeFillSize(initialFillSize)}" class="w-20 px-2 py-1 rounded-lg bg-white border border-indigo-300 text-center font-mono font-black text-indigoInk" />
                  </div>
                </div>
              ` : ""}
            </div>
            <div class="flex justify-end gap-2 pt-1">
              <button type="button" data-bm-cancel class="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-inkText font-bold text-xs cursor-pointer">取消</button>
              <button type="button" id="p-bm-ok" class="px-5 py-2 rounded-xl bg-indigoInk hover:bg-indigoLight text-white font-black text-xs shadow cursor-pointer">${escapeHtml(confirmLabel)}</button>
            </div>
          </div>
        `;
        document.body.appendChild(modal);
        const input = modal.querySelector("#p-bm-name");
        input.focus();
        input.select();

        if (showModeToggle) {
          const fillWrap = modal.querySelector("#p-bm-fillsize-wrap");
          modal.querySelectorAll('input[name="p-bm-mode"]').forEach((r) => {
            r.onchange = () => {
              if (fillWrap) fillWrap.classList.toggle("hidden", r.value !== "auto" || !r.checked);
            };
          });
        }

        const close = (val) => { modal.remove(); resolve(val); };
        const submit = () => {
          const name = input.value.trim();
          if (!name) {
            window.showToast?.("請輸入個人題庫名稱！", "warn");
            input.focus();
            return;
          }
          const modeVal = modal.querySelector('input[name="p-bm-mode"]:checked')?.value;
          const fillInput = modal.querySelector("#p-bm-fillsize");
          close({
            name,
            autoRefill: modeVal === "auto",
            fillSize: fillInput ? sanitizeFillSize(fillInput.value) : DEFAULT_FILL_SIZE
          });
        };
        modal.querySelector("#p-bm-ok").onclick = submit;
        input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } };
        modal.querySelectorAll("[data-bm-cancel]").forEach((b) => { b.onclick = () => close(null); });
        modal.onclick = (e) => { if (e.target === modal) close(null); };
      });
    };

    const openSimpleConfirmModal = ({ title, message, confirmLabel = "確定", danger = true }) => {
      return new Promise((resolve) => {
        const modal = document.createElement("div");
        modal.className = "fixed inset-0 z-[120] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto";
        modal.innerHTML = `
          <div class="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-white border-2 ${danger ? "border-cinnabar" : "border-indigoInk"} shadow-2xl p-5 sm:p-6 space-y-4 my-auto animate-fade-in">
            <h3 class="font-serif font-black text-lg ${danger ? "text-cinnabar" : "text-indigoInk"}">${escapeHtml(title)}</h3>
            <p class="text-xs sm:text-sm text-inkText leading-relaxed">${escapeHtml(message)}</p>
            <div class="flex justify-end gap-2 pt-1">
              <button type="button" data-cm-cancel class="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-inkText font-bold text-xs cursor-pointer">取消</button>
              <button type="button" id="p-cm-ok" class="px-5 py-2 rounded-xl ${danger ? "bg-cinnabar hover:bg-cinnabarHover" : "bg-indigoInk hover:bg-indigoLight"} text-white font-black text-xs shadow cursor-pointer">${escapeHtml(confirmLabel)}</button>
            </div>
          </div>
        `;
        document.body.appendChild(modal);
        const close = (val) => { modal.remove(); resolve(val); };
        modal.querySelector("#p-cm-ok").onclick = () => close(true);
        modal.querySelectorAll("[data-cm-cancel]").forEach((b) => { b.onclick = () => close(false); });
        modal.onclick = (e) => { if (e.target === modal) close(false); };
      });
    };

    // ----- 第一區：全系統題庫渲染 -----
    const renderSystemLibrarySection = () => {
      const sysMap = getLibraryMasteryMap(masteryByLibrary, SYSTEM_LIBRARY_ID);
      const sysTh = masteryConfig.systemThreshold;
      const sum = getMasterySummary(fullBank, sysMap, sysTh);

      sysThresholdInput.value = String(sysTh);
      sysStatsBadge.textContent = `已熟練 ${sum.masteredBankCount} / ${sum.total} 則`;
      sysSubStats.textContent = `總計 ${sum.total} 則｜已熟練 ${sum.masteredBankCount} 則｜待確認熟練 ${sum.readyCount} 則｜未熟練 ${sum.remaining} 則`;
      sysMasteredCntEl.textContent = String(sum.masteredBankCount);

      if (sysMasteredPanel.classList.contains("hidden")) return;

      const kw = (sysMasteredSearch?.value || "").trim();
      const masteredItems = fullBank
        .filter((it) => isInMasteredBank(sysMap[it._idKey]))
        .filter((it) => !kw || it.Cidioms.includes(kw) || it.Level.includes(kw))
        .slice(0, 100);

      if (masteredItems.length === 0) {
        sysMasteredListEl.innerHTML = `<div class="col-span-full p-4 rounded-xl bg-white border border-dashed border-emerald-300 text-center text-xs text-mutedText">
          ${sum.masteredBankCount === 0
            ? "「全系統題庫」目前還沒有已熟練成語；測驗結算勾選納入後就會記錄在這裡。"
            : "找不到符合關鍵字的已熟練成語。"}
        </div>`;
        return;
      }

      sysMasteredListEl.innerHTML = masteredItems.map((it) => {
        const lv = getLevelMeta(it.Level);
        return `
          <div class="flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl bg-white border border-emerald-200 text-xs">
            <div class="min-w-0">
              <div class="font-serif font-black text-inkText truncate">${escapeHtml(it.Cidioms)}</div>
              <span class="inline-block px-1.5 py-0.2 rounded text-[10px] font-black border ${lv.badgeClass}">${lv.label}</span>
            </div>
            <button type="button" data-sys-restore="${escapeHtml(it._idKey)}" class="px-2 py-1 rounded-lg bg-stone-50 border border-stone-300 hover:border-cinnabar text-mutedText hover:text-cinnabar text-[11px] font-bold cursor-pointer shrink-0">
              移回
            </button>
          </div>
        `;
      }).join("");

      sysMasteredListEl.querySelectorAll("[data-sys-restore]").forEach((btn) => {
        btn.onclick = async () => {
          const idKey = btn.getAttribute("data-sys-restore");
          const target = fullBank.find((x) => x._idKey === idKey);
          await setIdiomExcluded(uid, db, masteryByLibrary, idKey, false, SYSTEM_LIBRARY_ID);
          window.showToast?.(`已將「${target?.Cidioms || idKey}」移回全系統題庫重新練習！`, "info");
          renderSystemLibrarySection();
        };
      });
    };

    sysThresholdInput.onchange = async () => {
      const nextTh = sanitizeThreshold(sysThresholdInput.value);
      sysThresholdInput.value = String(nextTh);
      masteryConfig = setLibraryThreshold(masteryConfig, SYSTEM_LIBRARY_ID, nextTh);
      masteryConfig = await saveMasteryConfig(uid, db, masteryConfig);
      flashAutosave();
      window.showToast?.(`已儲存「全系統題庫」熟練門檻為 ${nextTh} 次`, "success");
      renderSystemLibrarySection();
    };

    sysToggleMasteredBtn.onclick = () => {
      sysMasteredPanel.classList.toggle("hidden");
      renderSystemLibrarySection();
    };
    sysMasteredSearch.oninput = renderSystemLibrarySection;

    sysResetBtn.onclick = async () => {
      const ok = await openSimpleConfirmModal({
        title: "重置「全系統題庫」熟練紀錄",
        message: "確定要清除「全系統題庫」的所有答對次數與已熟練名單嗎？此操作僅影響全系統題庫，不會影響任何自訂題庫的清單或熟練紀錄。",
        confirmLabel: "確定重置全系統紀錄",
        danger: true
      });
      if (!ok) return;
      await resetLibraryMastery(uid, db, masteryByLibrary, SYSTEM_LIBRARY_ID);
      window.showToast?.("已重置「全系統題庫」的熟練紀錄！", "info");
      renderSystemLibrarySection();
    };

    // ----- 第二區：自訂題庫（三合一加入面板：快速連打 Enter ｜ 批次貼上 ｜ 條件與錯題批加） -----
    let activePickerTab = "quick"; // "quick" | "paste" | "batch"
    let pickerHighlightIdx = 0;
    let currentQuickShown = [];
    let currentQuickAlreadyIn = [];
    let cachedWrongBookData = null;
    let bulkPasteState = null; // { matchedIds: string[], selectedIds: Set<string>, duplicateIds: string[], unmatchedEntries: Array }
    let pendingSaveTimer = null;
    let hasPendingSave = false;

    const flushPendingSave = async () => {
      if (pendingSaveTimer) {
        clearTimeout(pendingSaveTimer);
        pendingSaveTimer = null;
      }
      if (!hasPendingSave) return;
      hasPendingSave = false;
      masteryConfig = await saveMasteryConfig(uid, db, masteryConfig);
      flashAutosave();
    };
    this._flushPendingSave = flushPendingSave;

    const scheduleDebouncedSave = () => {
      hasPendingSave = true;
      if (pendingSaveTimer) clearTimeout(pendingSaveTimer);
      pendingSaveTimer = setTimeout(() => {
        flushPendingSave();
      }, 900);
    };

    const pickerSlotsPill = container.querySelector("#p-picker-slots-pill");
    const paneQuick = container.querySelector("#p-picker-pane-quick");
    const panePaste = container.querySelector("#p-picker-pane-paste");
    const paneBatch = container.querySelector("#p-picker-pane-batch");
    const bulkPasteInput = container.querySelector("#p-bulk-paste-input");
    const bulkPastePreview = container.querySelector("#p-bulk-paste-preview");
    const condLevelSel = container.querySelector("#p-cond-level");
    const condTagSel = container.querySelector("#p-cond-tag");
    const condAvailBadge = container.querySelector("#p-cond-avail-badge");
    const wrongImportDesc = container.querySelector("#p-wrong-import-desc");
    const wrongImportBtn = container.querySelector("#p-wrong-import-btn");

    // 初始化「條件批加」主題分類選單（依 fullBank 動態建立）
    if (condTagSel) {
      const uniqueTags = [...new Set(fullBank.map((it) => String(it.tag1 || "").trim()).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, "zh-Hant"));
      condTagSel.innerHTML = `<option value="ALL">全部主題分類（共 ${uniqueTags.length} 類）</option>` +
        uniqueTags.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("");
    }

    const updatePickerHeaderMeta = () => {
      const activeBatch = getActiveBatch(masteryConfig);
      const nameEl = container.querySelector("#p-picker-batch-name");
      if (nameEl) nameEl.textContent = activeBatch.name;
      const remain = Math.max(0, MAX_ITEMS_PER_BATCH - (activeBatch.ids || []).length);
      if (pickerSlotsPill) {
        pickerSlotsPill.textContent = remain > 0 ? `尚可加入 ${remain} 則` : `已達上限 ${MAX_ITEMS_PER_BATCH} 則`;
        pickerSlotsPill.className = remain > 0
          ? "px-2 py-0.5 rounded-full bg-white border border-amber-300 text-amber-900 text-[11px] font-black font-mono"
          : "px-2 py-0.5 rounded-full bg-rose-100 border border-rose-300 text-cinnabar text-[11px] font-black font-mono";
      }
    };

    const addSingleQuickItem = (idKey, { clearSearch = false, refocus = false } = {}) => {
      const activeBatch = getActiveBatch(masteryConfig);
      const byId = new Map(fullBank.map((it) => [it._idKey, it]));
      const target = byId.get(idKey);
      const res = addIdiomToActiveBatch(fullBank, masteryByLibrary, masteryConfig, idKey, activeBatch.id);
      if (!res.added) {
        window.showToast?.(
          res.reason === "BATCH_FULL"
            ? `「${activeBatch.name}」已達上限 ${MAX_ITEMS_PER_BATCH} 則！`
            : "此成語已在本題庫中！",
          "warn"
        );
        return false;
      }
      masteryConfig = res.config;
      window.SoundFX?.playTap?.();
      scheduleDebouncedSave();
      window.showToast?.(
        `已加入「${target?.Cidioms || idKey}」（${res.batchCount} / ${MAX_ITEMS_PER_BATCH} 則）`,
        "success"
      );
      if (clearSearch && pickerSearch) {
        pickerSearch.value = "";
        pickerHighlightIdx = 0;
      }
      renderCustomLibrarySection();
      renderPickerResults();
      if (refocus && pickerSearch) {
        pickerSearch.focus();
      }
      return true;
    };

    const commitBulkIds = async (idKeys, sourceLabel = "批次") => {
      await flushPendingSave();
      const activeBatch = getActiveBatch(masteryConfig);
      const res = addIdiomsBulkToActiveBatch(fullBank, masteryByLibrary, masteryConfig, idKeys, activeBatch.id);
      if (res.addedCount === 0) {
        window.showToast?.(
          res.skippedFullIds.length > 0
            ? `「${activeBatch.name}」已達上限 ${MAX_ITEMS_PER_BATCH} 則，無法再加入！`
            : "沒有可新增的成語（可能皆已收錄在本題庫中）。",
          "warn"
        );
        return res;
      }
      masteryConfig = await saveMasteryConfig(uid, db, res.config);
      flashAutosave();
      window.SoundFX?.playCoin?.();
      const extraMsg = res.skippedFullIds.length > 0
        ? `（已達 ${MAX_ITEMS_PER_BATCH} 則上限，略過 ${res.skippedFullIds.length} 則）`
        : "";
      window.showToast?.(
        `✅ ${sourceLabel}成功加入 ${res.addedCount} 則至「${activeBatch.name}」（目前 ${res.batchCount} / ${MAX_ITEMS_PER_BATCH} 則）${extraMsg}`,
        "success"
      );
      renderCustomLibrarySection();
      renderPickerResults();
      return res;
    };

    const renderBulkPastePreview = () => {
      if (!bulkPastePreview) return;
      if (!bulkPasteState) {
        bulkPastePreview.classList.add("hidden");
        bulkPastePreview.innerHTML = "";
        return;
      }

      const activeBatch = getActiveBatch(masteryConfig);
      const inBatchSet = new Set(activeBatch.ids || []);
      const byId = new Map(fullBank.map((it) => [it._idKey, it]));
      const remain = Math.max(0, MAX_ITEMS_PER_BATCH - inBatchSet.size);

      const newItems = bulkPasteState.matchedIds
        .filter((id) => !inBatchSet.has(id) && byId.has(id))
        .map((id) => byId.get(id));
      const dupItems = bulkPasteState.matchedIds
        .filter((id) => inBatchSet.has(id) && byId.has(id))
        .map((id) => byId.get(id));

      // 保持 selectedIds 只包含目前可新增項目
      const validNewSet = new Set(newItems.map((it) => it._idKey));
      bulkPasteState.selectedIds = new Set([...bulkPasteState.selectedIds].filter((id) => validNewSet.has(id)));
      const checkedCount = bulkPasteState.selectedIds.size;
      const willAddCount = Math.min(checkedCount, remain);

      bulkPastePreview.classList.remove("hidden");
      bulkPastePreview.innerHTML = `
        <div class="p-3.5 rounded-xl bg-white border border-amber-200 space-y-3 text-xs">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-100">
            <div class="flex flex-wrap items-center gap-1.5 font-black">
              <span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">🟢 可新增 ${newItems.length} 則</span>
              ${dupItems.length > 0 ? `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">🟡 已在本庫 ${dupItems.length} 則</span>` : ""}
              ${bulkPasteState.unmatchedEntries.length > 0 ? `<span class="px-2 py-0.5 rounded-full bg-rose-100 text-cinnabar">🔴 查無此詞 ${bulkPasteState.unmatchedEntries.length} 筆</span>` : ""}
            </div>
            ${newItems.length > 0 ? `
              <div class="flex items-center gap-1.5">
                <button type="button" id="p-bulk-sel-all" class="px-2 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-inkText font-bold cursor-pointer">全選</button>
                <button type="button" id="p-bulk-sel-none" class="px-2 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-mutedText font-bold cursor-pointer">全取消</button>
              </div>
            ` : ""}
          </div>

          ${newItems.length > 0 ? `
            <div class="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1">
              ${newItems.map((it) => {
                const isSel = bulkPasteState.selectedIds.has(it._idKey);
                const lv = getLevelMeta(it.Level);
                return `
                  <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border cursor-pointer transition ${
                    isSel ? "bg-emerald-50 border-emerald-400 text-emerald-950" : "bg-stone-50 border-stone-200 text-mutedText opacity-65"
                  }">
                    <input type="checkbox" class="p-bulk-cb accent-emerald-700 cursor-pointer" data-bulk-id="${escapeHtml(it._idKey)}" ${isSel ? "checked" : ""} />
                    <span class="font-serif font-black">${escapeHtml(it.Cidioms)}</span>
                    <span class="px-1 rounded text-[10px] font-black border ${lv.badgeClass}">${lv.label}</span>
                  </label>
                `;
              }).join("")}
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span class="text-[11px] font-bold text-mutedText">
                ${checkedCount > remain
                  ? `⚠️ 本題庫僅剩 ${remain} 個名額，確認後將依序匯入前 ${willAddCount} 則`
                  : `已勾選 ${checkedCount} 則（本庫尚有 ${remain} 個名額）`}
              </span>
              <button type="button" id="p-bulk-commit-btn" ${willAddCount <= 0 ? "disabled" : ""} class="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xs sm:text-sm shadow cursor-pointer">
                <i class="fa-solid fa-check-double mr-1"></i>確認一鍵加入（${willAddCount} 則）
              </button>
            </div>
          ` : `
            <div class="text-mutedText font-bold">目前沒有新的可加入成語（可點下方相似成語改選，或貼入其他成語）。</div>
          `}

          ${dupItems.length > 0 ? `
            <div class="pt-2 border-t border-stone-100 text-[11px] text-amber-900">
              <strong>已在本題庫中（自動略過）：</strong>${dupItems.map((it) => escapeHtml(it.Cidioms)).join("、")}
            </div>
          ` : ""}

          ${bulkPasteState.unmatchedEntries.length > 0 ? `
            <div class="pt-2 border-t border-stone-100 space-y-1.5">
              <div class="text-[11px] font-black text-cinnabar">題庫查無以下詞彙（若為錯字可直接點相似成語加入）：</div>
              <div class="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                ${bulkPasteState.unmatchedEntries.map((entry, idx) => `
                  <div class="flex flex-wrap items-center gap-1.5 text-[11px] bg-rose-50/70 border border-rose-200 rounded-lg px-2.5 py-1.5">
                    <span class="font-bold text-cinnabar line-through">${escapeHtml(entry.token)}</span>
                    ${entry.suggestions.length > 0
                      ? `<span class="text-mutedText">→ 猜你想找：</span>` + entry.suggestions.map((sug) => `
                          <button type="button" data-sug-pick="${escapeHtml(sug._idKey)}" data-sug-uIdx="${idx}" class="p-bulk-sug px-2 py-0.5 rounded-md bg-white border border-indigoInk/30 hover:bg-indigoInk hover:text-white text-indigoInk font-serif font-black cursor-pointer transition">
                            ＋ ${escapeHtml(sug.Cidioms)}
                          </button>
                        `).join("")
                      : `<span class="text-mutedText">（題庫尚未收錄）</span>`}
                  </div>
                `).join("")}
              </div>
            </div>
          ` : ""}
        </div>
      `;

      bulkPastePreview.querySelectorAll(".p-bulk-cb").forEach((cb) => {
        cb.onchange = () => {
          const id = cb.getAttribute("data-bulk-id");
          if (cb.checked) bulkPasteState.selectedIds.add(id);
          else bulkPasteState.selectedIds.delete(id);
          renderBulkPastePreview();
        };
      });
      const selAllBtn = bulkPastePreview.querySelector("#p-bulk-sel-all");
      if (selAllBtn) selAllBtn.onclick = () => {
        newItems.forEach((it) => bulkPasteState.selectedIds.add(it._idKey));
        renderBulkPastePreview();
      };
      const selNoneBtn = bulkPastePreview.querySelector("#p-bulk-sel-none");
      if (selNoneBtn) selNoneBtn.onclick = () => {
        bulkPasteState.selectedIds.clear();
        renderBulkPastePreview();
      };
      bulkPastePreview.querySelectorAll(".p-bulk-sug").forEach((btn) => {
        btn.onclick = () => {
          const sugId = btn.getAttribute("data-sug-pick");
          const uIdx = Number(btn.getAttribute("data-sug-uIdx"));
          if (!bulkPasteState.matchedIds.includes(sugId)) {
            bulkPasteState.matchedIds.push(sugId);
          }
          bulkPasteState.selectedIds.add(sugId);
          if (!Number.isNaN(uIdx) && bulkPasteState.unmatchedEntries[uIdx]) {
            bulkPasteState.unmatchedEntries.splice(uIdx, 1);
          }
          window.SoundFX?.playTap?.();
          renderBulkPastePreview();
        };
      });
      const commitBtn = bulkPastePreview.querySelector("#p-bulk-commit-btn");
      if (commitBtn) {
        commitBtn.onclick = async () => {
          const orderedSelected = newItems
            .map((it) => it._idKey)
            .filter((id) => bulkPasteState.selectedIds.has(id));
          const res = await commitBulkIds(orderedSelected, "批次貼上");
          if (res.addedCount > 0 && bulkPasteState.unmatchedEntries.length === 0) {
            bulkPasteInput.value = "";
            bulkPasteState = null;
            renderBulkPastePreview();
          } else {
            renderBulkPastePreview();
          }
        };
      }
    };

    const getWrongImportableIds = () => {
      if (!cachedWrongBookData) return [];
      const activeBatch = getActiveBatch(masteryConfig);
      const inBatchSet = new Set(activeBatch.ids || []);
      const validSet = new Set(fullBank.map((it) => it._idKey));
      const allWrongKeys = new Set([
        ...Object.keys(cachedWrongBookData[POOL_RECOGNITION] || {}),
        ...Object.keys(cachedWrongBookData[POOL_CLOZE] || {})
      ]);
      return [...allWrongKeys].filter((id) => validSet.has(id) && !inBatchSet.has(id));
    };

    const getConditionCandidates = () => {
      const activeBatch = getActiveBatch(masteryConfig);
      const inBatchSet = new Set(activeBatch.ids || []);
      const lv = condLevelSel?.value || "ALL";
      const tag = condTagSel?.value || "ALL";
      return fullBank.filter((it) => {
        if (inBatchSet.has(it._idKey)) return false;
        if (lv !== "ALL" && it.Level !== lv) return false;
        if (tag !== "ALL" && String(it.tag1 || "").trim() !== tag) return false;
        return true;
      });
    };

    const renderBatchCondTab = async () => {
      updatePickerHeaderMeta();
      if (!cachedWrongBookData) {
        cachedWrongBookData = await loadWrongBook(uid, db);
      }
      const wrongIds = getWrongImportableIds();
      const totalWrong = new Set([
        ...Object.keys(cachedWrongBookData[POOL_RECOGNITION] || {}),
        ...Object.keys(cachedWrongBookData[POOL_CLOZE] || {})
      ]).size;
      if (wrongImportDesc) {
        wrongImportDesc.textContent = totalWrong === 0
          ? "目前錯題本是空的，測驗答錯的成語會自動收錄於錯題本。"
          : wrongIds.length > 0
            ? `錯題本共 ${totalWrong} 則，其中 ${wrongIds.length} 則尚未收錄於本自訂題庫。`
            : `錯題本共 ${totalWrong} 則，已全數收錄於本自訂題庫中！`;
      }
      if (wrongImportBtn) {
        wrongImportBtn.disabled = wrongIds.length === 0;
        wrongImportBtn.innerHTML = `<i class="fa-solid fa-file-import mr-1"></i>匯入錯題（${wrongIds.length} 則）`;
      }

      const condList = getConditionCandidates();
      if (condAvailBadge) {
        condAvailBadge.textContent = `符合條件且未收錄：${condList.length} 則`;
      }
    };

    const switchPickerTab = (tabKey) => {
      activePickerTab = tabKey;
      container.querySelectorAll(".p-picker-tab").forEach((btn) => {
        const isAct = btn.getAttribute("data-picker-tab") === tabKey;
        btn.className = isAct
          ? "p-picker-tab px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer bg-indigoInk text-white shadow-sm"
          : "p-picker-tab px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer bg-white text-amber-950 border border-amber-200 hover:bg-amber-100/70";
      });
      paneQuick?.classList.toggle("hidden", tabKey !== "quick");
      panePaste?.classList.toggle("hidden", tabKey !== "paste");
      paneBatch?.classList.toggle("hidden", tabKey !== "batch");
      renderPickerResults();
      if (tabKey === "quick") pickerSearch?.focus();
      else if (tabKey === "paste") bulkPasteInput?.focus();
    };

    const renderPickerResults = () => {
      if (!pickerPanel || pickerPanel.classList.contains("hidden")) return;
      updatePickerHeaderMeta();

      if (activePickerTab === "paste") {
        renderBulkPastePreview();
        return;
      }
      if (activePickerTab === "batch") {
        renderBatchCondTab();
        return;
      }

      const activeBatch = getActiveBatch(masteryConfig);
      const kw = (pickerSearch?.value || "").trim();
      const lvFilter = pickerLevel?.value || "ALL";
      const inBatchSet = new Set(activeBatch.ids || []);

      const scoredAddable = [];
      const scoredAlreadyIn = [];
      fullBank.forEach((it) => {
        const isAlreadyIn = inBatchSet.has(it._idKey);
        if (!kw && isAlreadyIn) return;
        if (lvFilter !== "ALL" && it.Level !== lvFilter) return;

        let rank = 10;
        if (kw) {
          const word = String(it.Cidioms || "");
          if (word === kw) rank = 1;
          else if (word.startsWith(kw)) rank = 2;
          else if (word.includes(kw)) rank = 3;
          else {
            const hay = `${it.tag1 || ""} ${it.tag2 || ""} ${it.注音 || ""} ${it.exp1 || ""} ${it.exp2 || ""}`;
            if (!hay.includes(kw)) return;
            rank = 4;
          }
        }
        if (isAlreadyIn) scoredAlreadyIn.push({ it, rank });
        else scoredAddable.push({ it, rank });
      });

      if (kw) {
        scoredAddable.sort((a, b) => a.rank - b.rank);
        scoredAlreadyIn.sort((a, b) => a.rank - b.rank);
      }

      currentQuickShown = scoredAddable.slice(0, 24).map((x) => x.it);
      const alreadySlots = Math.max(6, 24 - currentQuickShown.length);
      currentQuickAlreadyIn = kw ? scoredAlreadyIn.slice(0, alreadySlots).map((x) => x.it) : [];
      if (pickerHighlightIdx >= currentQuickShown.length) pickerHighlightIdx = 0;

      if (currentQuickShown.length === 0 && currentQuickAlreadyIn.length === 0) {
        pickerResultsEl.innerHTML = `<div class="col-span-full p-4 rounded-xl bg-white border border-dashed border-rose-300 text-center text-xs font-bold text-cinnabar">
          ${kw ? `總題庫中查無「${escapeHtml(kw)}」（尚未收錄或可能有錯字）。` : "此難度已無未收錄的成語。"}
        </div>`;
        return;
      }

      const addableHtml = currentQuickShown.map((it, idx) => {
        const lv = getLevelMeta(it.Level);
        const isHi = Boolean(kw) && idx === pickerHighlightIdx;
        return `
          <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs transition ${
            isHi
              ? "bg-indigo-50/90 border-2 border-indigoInk ring-2 ring-indigoInk/20 shadow-sm"
              : "bg-white border-amber-200"
          }">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="font-serif font-black text-inkText truncate">${escapeHtml(it.Cidioms)}</span>
                <span class="px-1.5 py-0.5 rounded text-[10px] font-black border ${lv.badgeClass}">${lv.label}</span>
                ${isHi ? `<span class="px-1.5 py-0.5 rounded bg-indigoInk text-white text-[10px] font-mono font-black">↵ Enter</span>` : ""}
              </div>
              <div class="text-[10px] text-mutedText truncate mt-0.5">${escapeHtml(it.exp1 || it.exp2 || (it.tag1 ? `${lv.label}・${it.tag1}` : lv.label))}</div>
            </div>
            <button type="button" data-pick-add="${escapeHtml(it._idKey)}" class="p-pick-add px-2.5 py-1 rounded-lg bg-indigoInk hover:bg-indigoLight text-white text-[11px] font-black cursor-pointer shrink-0">
              ＋ 加入
            </button>
          </div>
        `;
      }).join("");

      const alreadyHtml = currentQuickAlreadyIn.map((it, idx) => {
        const lv = getLevelMeta(it.Level);
        const showEnterClear = currentQuickShown.length === 0 && idx === 0;
        return `
          <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs bg-emerald-50/60 border-emerald-200/90">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="font-serif font-black text-emerald-900 truncate">${escapeHtml(it.Cidioms)}</span>
                <span class="px-1.5 py-0.5 rounded text-[10px] font-black border ${lv.badgeClass}">${lv.label}</span>
                ${showEnterClear ? `<span class="px-1.5 py-0.5 rounded bg-emerald-700 text-white text-[10px] font-mono font-black">↵ Enter 清空</span>` : ""}
              </div>
              <div class="text-[10px] text-emerald-800/80 truncate mt-0.5">${escapeHtml(it.exp1 || it.exp2 || (it.tag1 ? `${lv.label}・${it.tag1}` : lv.label))}</div>
            </div>
            <span class="px-2.5 py-1 rounded-lg bg-emerald-100 border border-emerald-300 text-emerald-800 text-[11px] font-black shrink-0">
              ✓ 已在本庫
            </span>
          </div>
        `;
      }).join("");

      pickerResultsEl.innerHTML = addableHtml + alreadyHtml;

      pickerResultsEl.querySelectorAll(".p-pick-add").forEach((btn) => {
        btn.onclick = () => {
          const idKey = btn.getAttribute("data-pick-add");
          addSingleQuickItem(idKey, { clearSearch: Boolean(kw), refocus: true });
        };
      });
    };

    container.querySelectorAll(".p-picker-tab").forEach((btn) => {
      btn.onclick = () => switchPickerTab(btn.getAttribute("data-picker-tab"));
    });

    const bulkParseBtn = container.querySelector("#p-bulk-parse-btn");
    if (bulkParseBtn) {
      bulkParseBtn.onclick = () => {
        const raw = bulkPasteInput?.value || "";
        if (!raw.trim()) {
          window.showToast?.("請先貼上要匯入的成語清單或文字！", "warn");
          bulkPasteInput?.focus();
          return;
        }
        const parsed = parseBulkIdiomText(fullBank, raw);
        const activeBatch = getActiveBatch(masteryConfig);
        const inBatchSet = new Set(activeBatch.ids || []);
        const matchedIds = parsed.matchedItems.map((it) => it._idKey);
        const selectedIds = new Set(matchedIds.filter((id) => !inBatchSet.has(id)));
        bulkPasteState = {
          matchedIds,
          selectedIds,
          unmatchedEntries: parsed.unmatchedEntries
        };
        renderBulkPastePreview();
      };
    }

    const bulkClearBtn = container.querySelector("#p-bulk-clear-btn");
    if (bulkClearBtn) {
      bulkClearBtn.onclick = () => {
        if (bulkPasteInput) bulkPasteInput.value = "";
        bulkPasteState = null;
        renderBulkPastePreview();
        bulkPasteInput?.focus();
      };
    }

    if (wrongImportBtn) {
      wrongImportBtn.onclick = async () => {
        const ids = getWrongImportableIds();
        await commitBulkIds(ids, "錯題本匯入");
      };
    }

    if (condLevelSel) condLevelSel.onchange = renderBatchCondTab;
    if (condTagSel) condTagSel.onchange = renderBatchCondTab;

    container.querySelectorAll(".p-cond-add-btn").forEach((btn) => {
      btn.onclick = async () => {
        const mode = btn.getAttribute("data-cond-add");
        const candidates = getConditionCandidates();
        if (candidates.length === 0) {
          window.showToast?.("此條件下已沒有尚未收錄的成語！", "warn");
          return;
        }
        let picked = candidates;
        if (mode !== "ALL") {
          const n = Number(mode) || 10;
          picked = [...candidates].sort(() => Math.random() - 0.5).slice(0, n);
        }
        await commitBulkIds(picked.map((it) => it._idKey), mode === "ALL" ? "條件全批加入" : `條件隨機抽 ${picked.length} 則`);
      };
    });

    // ----- 第二區：自訂題庫完整渲染（切換列 ＋ 單庫設定條 ＋ 精簡多欄成語列表） -----
    const renderCustomLibrarySection = () => {
      const batches = masteryConfig.batches || [];
      const activeBatch = getActiveBatch(masteryConfig);
      const isDefault = isDefaultCustomBatch(masteryConfig, activeBatch.id);
      const byId = new Map(fullBank.map((it) => [it._idKey, it]));
      const batchItems = (activeBatch.ids || []).map((id) => byId.get(id)).filter(Boolean);
      const batchMap = getLibraryMasteryMap(masteryByLibrary, activeBatch.id);
      const batchTh = sanitizeThreshold(activeBatch.threshold);
      const batchSum = getMasterySummary(batchItems, batchMap, batchTh);

      customCountBadge.textContent = `${batches.length}/${MAX_BATCH_GROUPS} 組`;

      // 1. 個人題庫切換標籤列 + 新增個人題庫按鈕
      batchGroupsBar.innerHTML = `
        ${batches.map((b, idx) => {
          const isAct = b.id === activeBatch.id;
          return `
            <button type="button" data-batch-pick="${escapeHtml(b.id)}" class="px-3.5 py-2 rounded-xl border-2 text-xs sm:text-sm font-black transition flex items-center gap-1.5 cursor-pointer ${
              isAct
                ? "bg-indigoInk text-white border-indigoInk shadow-sm"
                : "bg-paper hover:bg-paperDark text-inkText border-stone-200"
            }">
              <span>${escapeHtml(b.name)}</span>
              ${idx === 0 ? `<span class="text-[10px] font-bold opacity-80">預設</span>` : ""}
              <span class="px-1.5 py-0.5 rounded-md text-[11px] font-mono ${isAct ? "bg-white/20 text-amber-200" : "bg-stone-200/80 text-mutedText"}">${b.ids.length}</span>
            </button>
          `;
        }).join("")}
        ${batches.length < MAX_BATCH_GROUPS ? `
          <button type="button" id="p-add-batch-group" class="px-3.5 py-2 rounded-xl border-2 border-dashed border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs sm:text-sm font-black cursor-pointer">
            <i class="fa-solid fa-folder-plus mr-1"></i>新增個人題庫（${batches.length}/${MAX_BATCH_GROUPS}）
          </button>
        ` : `<span class="text-xs font-bold text-mutedText px-2">已達 ${MAX_BATCH_GROUPS} 組上限</span>`}
      `;

      batchGroupsBar.querySelectorAll("[data-batch-pick]").forEach((btn) => {
        btn.onclick = async () => {
          await flushPendingSave();
          masteryConfig.activeBatchId = btn.getAttribute("data-batch-pick");
          masteryConfig = await saveMasteryConfig(uid, db, masteryConfig);
          renderCustomLibrarySection();
          renderPickerResults();
        };
      });

      const addGroupBtn = batchGroupsBar.querySelector("#p-add-batch-group");
      if (addGroupBtn) {
        addGroupBtn.onclick = async () => {
          const letters = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];
          const suggested = `個人題庫 ${letters[batches.length] || (batches.length + 1)}`;
          const formRes = await openBatchFormModal({
            title: "新增個人題庫",
            initialName: suggested,
            showModeToggle: true,
            initialAutoRefill: false,
            initialFillSize: DEFAULT_FILL_SIZE,
            confirmLabel: "建立個人題庫"
          });
          if (!formRes) return;
          const res = createBatchGroup(masteryConfig, {
            name: formRes.name,
            autoRefill: formRes.autoRefill,
            fillSize: formRes.fillSize
          });
          if (!res.ok) {
            window.showToast?.(`最多只能建立 ${MAX_BATCH_GROUPS} 組個人題庫！`, "warn");
            return;
          }
          masteryByLibrary[res.batch.id] = {};
          masteryConfig = formRes.autoRefill
            ? reconcileCustomLibraries(fullBank, masteryByLibrary, res.config)
            : res.config;
          masteryConfig = await saveMasteryConfig(uid, db, masteryConfig);
          flashAutosave();
          window.showToast?.(
            formRes.autoRefill
              ? `已建立「${res.batch.name}」（自動填滿 ${formRes.fillSize} 則），並已同級隨機填滿成語！`
              : `已建立「${res.batch.name}」（僅手動加入），可立刻搜尋加入成語！`,
            "success"
          );
          renderCustomLibrarySection();
          if (!formRes.autoRefill) {
            pickerPanel.classList.remove("hidden");
            renderPickerResults();
            pickerSearch.focus();
          }
        };
      }

      const activeFillSize = sanitizeFillSize(activeBatch.fillSize);
      const isAutoFill = Boolean(activeBatch.autoRefill);

      // 2. 當前選中個人題庫設定列（名稱 / 更名 / 刪除 / 模式切換 / 填滿題數 / 獨立熟練門檻 / 獨立重置 / 搜尋加入）
      activeBatchBar.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2.5">
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-serif font-black text-base sm:text-lg text-indigoInk">${escapeHtml(activeBatch.name)}</span>
            <span class="px-2.5 py-0.5 rounded-full bg-white border border-indigo-200 text-indigoInk text-xs font-black font-mono">
              ${batchItems.length} / ${MAX_ITEMS_PER_BATCH} 則
            </span>
            <span class="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
              本庫已熟練 ${batchSum.masteredBankCount} 則
            </span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <div class="inline-flex rounded-xl bg-white border border-indigo-200 p-0.5 text-xs font-black">
              <button type="button" data-fill-mode="auto" class="px-3 py-1 rounded-lg transition cursor-pointer ${
                isAutoFill ? "bg-indigoInk text-white shadow-sm" : "text-mutedText hover:text-indigoInk"
              }">自動填滿</button>
              <button type="button" data-fill-mode="manual" class="px-3 py-1 rounded-lg transition cursor-pointer ${
                !isAutoFill ? "bg-amber-400 text-indigoInk shadow-sm" : "text-mutedText hover:text-indigoInk"
              }">僅手動加入</button>
            </div>
            <button type="button" id="p-print-batch-btn" class="px-3 py-1.5 rounded-xl bg-white border border-stone-300 hover:border-cinnabar text-cinnabar text-xs font-bold cursor-pointer" title="輸出本自訂題庫的 A4 紙本成語清單（不含解釋與例句）">
              <i class="fa-solid fa-print mr-1"></i>列印 A4 清單
            </button>
            <button type="button" id="p-copy-batch-btn" class="px-3 py-1.5 rounded-xl bg-white border border-stone-300 hover:border-emerald-600 text-emerald-800 text-xs font-bold cursor-pointer" title="將本題庫所有成語複製成純文字清單，方便分享或貼上匯入">
              <i class="fa-solid fa-copy mr-1"></i>複製清單
            </button>
            <button type="button" id="p-rename-batch-btn" class="px-3 py-1.5 rounded-xl bg-white border border-stone-300 hover:border-indigoInk text-inkText text-xs font-bold cursor-pointer">
              <i class="fa-solid fa-pen mr-1"></i>更名
            </button>
            ${!isDefault ? `
              <button type="button" id="p-delete-batch-btn" class="px-3 py-1.5 rounded-xl bg-white border border-rose-200 hover:bg-rose-50 text-cinnabar text-xs font-bold cursor-pointer">
                <i class="fa-solid fa-trash-can mr-1"></i>刪除本庫
              </button>
            ` : ""}
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-indigo-200/70">
          <div class="flex flex-wrap items-center gap-2.5">
            <label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-indigo-300 text-xs sm:text-sm font-black text-indigoInk">
              <span>本庫熟練門檻</span>
              <input type="number" id="p-batch-threshold-input" min="1" max="20" value="${batchTh}" class="w-16 px-2 py-1 rounded-lg bg-paper border border-stone-300 text-center font-mono font-black text-indigoInk" />
              <span class="text-xs font-bold text-mutedText">次</span>
            </label>
            ${isAutoFill ? `
              <label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-indigo-300 text-xs sm:text-sm font-black text-indigoInk">
                <span>填滿題數</span>
                <input type="number" id="p-batch-fillsize-input" min="${MIN_FILL_SIZE}" max="${MAX_FILL_SIZE}" value="${activeFillSize}" class="w-16 px-2 py-1 rounded-lg bg-paper border border-stone-300 text-center font-mono font-black text-indigoInk" />
                <span class="text-xs font-bold text-mutedText">則</span>
              </label>
            ` : ""}
            <button type="button" id="p-batch-reset-btn" class="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-cinnabar text-xs sm:text-sm font-bold cursor-pointer">
              <i class="fa-solid fa-rotate-left mr-1"></i>重置本庫熟練紀錄
            </button>
          </div>
          <button type="button" id="p-toggle-picker-btn" class="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-indigoInk text-xs sm:text-sm font-black shadow-sm cursor-pointer">
            <i class="fa-solid fa-plus mr-1"></i>加入成語（連打／批次）
          </button>
        </div>
      `;

      activeBatchBar.querySelectorAll("[data-fill-mode]").forEach((btn) => {
        btn.onclick = async () => {
          const wantAuto = btn.getAttribute("data-fill-mode") === "auto";
          if (wantAuto === isAutoFill) return;
          masteryConfig = setBatchGroupFillConfig(masteryConfig, activeBatch.id, { autoRefill: wantAuto });
          masteryConfig = reconcileCustomLibraries(fullBank, masteryByLibrary, masteryConfig);
          masteryConfig = await saveMasteryConfig(uid, db, masteryConfig);
          flashAutosave();
          window.showToast?.(
            wantAuto
              ? `「${activeBatch.name}」已切換為「自動填滿」（目標 ${activeFillSize} 則，不足將自動同級隨機補齊）`
              : `「${activeBatch.name}」已切換為「僅手動加入」（不再自動補題）`,
            "info"
          );
          renderCustomLibrarySection();
          renderPickerResults();
        };
      });

      const fillSizeInput = activeBatchBar.querySelector("#p-batch-fillsize-input");
      if (fillSizeInput) {
        fillSizeInput.onchange = async (e) => {
          const nextSize = sanitizeFillSize(e.target.value);
          e.target.value = String(nextSize);
          masteryConfig = setBatchGroupFillConfig(masteryConfig, activeBatch.id, { fillSize: nextSize });
          masteryConfig = reconcileCustomLibraries(fullBank, masteryByLibrary, masteryConfig);
          masteryConfig = await saveMasteryConfig(uid, db, masteryConfig);
          flashAutosave();
          window.showToast?.(`已儲存「${activeBatch.name}」自動填滿題數為 ${nextSize} 則`, "success");
          renderCustomLibrarySection();
          renderPickerResults();
        };
      }

      activeBatchBar.querySelector("#p-batch-threshold-input").onchange = async (e) => {
        const nextTh = sanitizeThreshold(e.target.value);
        e.target.value = String(nextTh);
        masteryConfig = setLibraryThreshold(masteryConfig, activeBatch.id, nextTh);
        masteryConfig = await saveMasteryConfig(uid, db, masteryConfig);
        flashAutosave();
        window.showToast?.(`已儲存「${activeBatch.name}」熟練門檻為 ${nextTh} 次`, "success");
        renderCustomLibrarySection();
      };

      activeBatchBar.querySelector("#p-batch-reset-btn").onclick = async () => {
        const ok = await openSimpleConfirmModal({
          title: `重置「${activeBatch.name}」熟練紀錄`,
          message: `確定要清除「${activeBatch.name}」裡所有成語的答對次數與熟練狀態嗎？（題庫內的成語清單會保留，且不會影響全系統題庫或其他個人題庫）`,
          confirmLabel: "確定重置本庫紀錄",
          danger: true
        });
        if (!ok) return;
        await resetLibraryMastery(uid, db, masteryByLibrary, activeBatch.id);
        if (isAutoFill) {
          masteryConfig = reconcileCustomLibraries(fullBank, masteryByLibrary, masteryConfig);
          masteryConfig = await saveMasteryConfig(uid, db, masteryConfig);
        }
        window.showToast?.(`已重置「${activeBatch.name}」的熟練紀錄！`, "info");
        renderCustomLibrarySection();
      };

      activeBatchBar.querySelector("#p-print-batch-btn").onclick = () => {
        if (batchItems.length === 0) {
          window.showToast?.("本題庫目前沒有成語可供列印！", "warn");
          return;
        }
        window.SoundFX?.playTap?.();
        printIdiomListA4({
          title: `自訂題庫「${activeBatch.name}」・成語清單`,
          subtitle: `熟練門檻：答對 ${batchTh} 次｜僅列成語目錄（不含解釋與例句）`,
          userId: snap.profile.name || uid,
          items: batchItems.map((it) => {
            const mastered = isInMasteredBank(batchMap, it._idKey);
            const cnt = getCorrectCount(batchMap, it._idKey);
            return {
              idiom: it.Cidioms,
              levelLabel: getLevelMeta(it.Level).label,
              statusText: mastered ? "已熟練" : `答對 ${cnt}/${batchTh}`
            };
          })
        });
      };

      activeBatchBar.querySelector("#p-copy-batch-btn").onclick = async () => {
        if (batchItems.length === 0) {
          window.showToast?.("本題庫目前沒有成語可複製！", "warn");
          return;
        }
        const text = batchItems.map((it) => it.Cidioms).join("\n");
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
          } else {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            ta.remove();
          }
          window.SoundFX?.playTap?.();
          window.showToast?.(`📋 已複製「${activeBatch.name}」共 ${batchItems.length} 則成語清單，可直接貼上分享或匯入！`, "success");
        } catch {
          window.showToast?.("複製失敗，請確認瀏覽器剪貼簿權限。", "error");
        }
      };

      activeBatchBar.querySelector("#p-rename-batch-btn").onclick = async () => {
        const formRes = await openBatchFormModal({
          title: "變更個人題庫名稱",
          initialName: activeBatch.name,
          confirmLabel: "儲存新名稱"
        });
        if (!formRes) return;
        const res = renameBatchGroup(masteryConfig, activeBatch.id, formRes.name);
        if (res.ok) {
          masteryConfig = await saveMasteryConfig(uid, db, res.config);
          flashAutosave();
          window.showToast?.(`已更名為「${formRes.name.slice(0, 24)}」`, "success");
          renderCustomLibrarySection();
          renderPickerResults();
        }
      };

      const delBtn = activeBatchBar.querySelector("#p-delete-batch-btn");
      if (delBtn) {
        delBtn.onclick = async () => {
          const ok = await openSimpleConfirmModal({
            title: "刪除個人題庫",
            message: `確定要刪除「${activeBatch.name}」嗎？此操作僅移除這組個人題庫與其獨立熟練紀錄，不會影響全系統題庫或其他題庫。`,
            confirmLabel: "確定刪除",
            danger: true
          });
          if (!ok) return;
          const deletedId = activeBatch.id;
          const deletedName = activeBatch.name;
          const res = deleteBatchGroup(masteryConfig, deletedId);
          if (res.ok) {
            await clearDeletedLibraryMastery(uid, db, masteryByLibrary, deletedId);
            masteryConfig = await saveMasteryConfig(uid, db, res.config);
            flashAutosave();
            window.showToast?.(`已刪除個人題庫「${deletedName}」`, "info");
            renderCustomLibrarySection();
            renderPickerResults();
          }
        };
      }

      activeBatchBar.querySelector("#p-toggle-picker-btn").onclick = () => {
        pickerPanel.classList.toggle("hidden");
        if (!pickerPanel.classList.contains("hidden")) {
          renderPickerResults();
          pickerSearch.focus();
        }
      };

      // 3. 精簡多欄本庫成語列表（僅顯示收錄在本庫的成語，按鈕僅保留「移出本庫」）
      const kw = (batchIdiomSearch?.value || "").trim();
      const filtered = batchItems.filter((it) => !kw || it.Cidioms.includes(kw) || it.Level.includes(kw));
      batchListHint.textContent = `顯示 ${filtered.length} / ${batchItems.length} 則（僅列本庫收錄成語）`;

      if (filtered.length === 0) {
        listEl.innerHTML = `<div class="col-span-full p-6 rounded-xl bg-paper border border-dashed border-stone-300 text-center text-xs sm:text-sm text-mutedText">
          ${batchItems.length === 0
            ? `「${escapeHtml(activeBatch.name)}」目前還是空的！請點擊上方「加入成語（連打／批次）」挑選想練習的成語（上限 ${MAX_ITEMS_PER_BATCH} 則）。`
            : "找不到符合關鍵字的本庫成語。"}
        </div>`;
        return;
      }

      listEl.innerHTML = filtered.map((it) => {
        const st = batchMap[it._idKey];
        const inMastered = isInMasteredBank(st);
        const cnt = getCorrectCount(st);
        const ready = !inMastered && isReadyForMasteredBank(st, batchTh);
        const lv = getLevelMeta(it.Level);

        return `
          <div class="px-2 py-1.5 rounded-lg border flex flex-col justify-between gap-1 text-xs ${
            inMastered
              ? "bg-emerald-50/70 border-emerald-300"
              : ready
                ? "bg-amber-50/70 border-amber-300"
                : "bg-paper border-stone-200"
          }">
            <div class="flex items-center justify-between gap-1 min-w-0">
              <span class="font-serif font-black text-[13px] text-inkText leading-tight truncate" title="${escapeHtml(it.Cidioms)}">${escapeHtml(it.Cidioms)}</span>
              <span class="px-1 py-0.5 rounded text-[9px] font-black border shrink-0 leading-none ${lv.badgeClass}">${lv.label}</span>
            </div>
            <div class="flex items-center justify-between gap-1 pt-1 border-t border-black/5">
              <span class="text-[11px] font-bold leading-none truncate ${inMastered ? "text-emerald-700" : ready ? "text-amber-800" : "text-mutedText"}">
                ${inMastered ? "✓ 熟練" : `${cnt}/${batchTh}`}
              </span>
              <button type="button" data-m-remove="${escapeHtml(it._idKey)}" title="移出本庫" class="p-m-remove px-1.5 py-0.5 rounded bg-white border border-stone-200 hover:border-cinnabar text-mutedText hover:text-cinnabar text-[10px] font-bold leading-none cursor-pointer shrink-0">
                移出
              </button>
            </div>
          </div>
        `;
      }).join("");

      listEl.querySelectorAll(".p-m-remove").forEach((btn) => {
        btn.onclick = async () => {
          const idKey = btn.getAttribute("data-m-remove");
          const target = byId.get(idKey);
          masteryConfig = removeIdiomFromBatch(masteryConfig, idKey, activeBatch.id);
          if (isAutoFill) {
            masteryConfig = reconcileCustomLibraries(fullBank, masteryByLibrary, masteryConfig);
          }
          masteryConfig = await saveMasteryConfig(uid, db, masteryConfig);
          flashAutosave();
          window.showToast?.(
            isAutoFill
              ? `已將「${target?.Cidioms || idKey}」移出「${activeBatch.name}」（不足 ${activeFillSize} 則已自動補入新成語）`
              : `已將「${target?.Cidioms || idKey}」移出「${activeBatch.name}」`,
            "info"
          );
          renderCustomLibrarySection();
          renderPickerResults();
        };
      });
    };

    batchIdiomSearch.oninput = renderCustomLibrarySection;
    container.querySelector("#p-picker-close").onclick = () => {
      flushPendingSave();
      pickerPanel.classList.add("hidden");
    };
    pickerSearch.oninput = () => {
      pickerHighlightIdx = 0;
      renderPickerResults();
    };
    pickerSearch.onkeydown = (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "ArrowDown") {
        if (currentQuickShown.length > 0) {
          e.preventDefault();
          pickerHighlightIdx = (pickerHighlightIdx + 1) % currentQuickShown.length;
          renderPickerResults();
        }
      } else if (e.key === "ArrowUp") {
        if (currentQuickShown.length > 0) {
          e.preventDefault();
          pickerHighlightIdx = (pickerHighlightIdx - 1 + currentQuickShown.length) % currentQuickShown.length;
          renderPickerResults();
        }
      } else if (e.key === "Enter") {
        const kw = (pickerSearch.value || "").trim();
        if (!kw) return;
        if (currentQuickShown.length > 0) {
          e.preventDefault();
          const picked = currentQuickShown[pickerHighlightIdx] || currentQuickShown[0];
          if (picked) {
            addSingleQuickItem(picked._idKey, { clearSearch: true, refocus: true });
          }
        } else if (currentQuickAlreadyIn.length > 0) {
          e.preventDefault();
          const dup = currentQuickAlreadyIn[0];
          window.showToast?.(`「${dup.Cidioms}」已在本題庫中，已自動清空搜尋框！`, "info");
          pickerSearch.value = "";
          pickerHighlightIdx = 0;
          renderPickerResults();
          pickerSearch.focus();
        }
      }
    };
    pickerLevel.onchange = () => {
      pickerHighlightIdx = 0;
      renderPickerResults();
    };

    renderSystemLibrarySection();
    renderCustomLibrarySection();
  },

  destroy: function () {
    if (typeof this._flushPendingSave === "function") {
      this._flushPendingSave();
      this._flushPendingSave = null;
    }
    if (typeof this._unsubFont === "function") {
      this._unsubFont();
      this._unsubFont = null;
    }
  }
};
