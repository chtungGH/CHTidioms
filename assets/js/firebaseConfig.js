// assets/js/firebaseConfig.js
// 成語文豪學院 CHTIdiom — 集中式 Firebase 連線設定、四級解釋與分級例句定義、注音朗讀、Google 表單回饋位址

import "https://www.gstatic.com/firebasejs/9.23.0/firebase-app-compat.js";
import "https://www.gstatic.com/firebasejs/9.23.0/firebase-database-compat.js";
export {
  speakZhTW,
  getSpeechRate,
  setSpeechRate,
  toggleSpeechRate,
  formatSpeechRateLabel,
  registerIdiomZhuyinBank,
  lookupIdiomZhuyin,
  zhuyinToSpeakableText,
  prepareSpeechText
} from "./zhuyinSpeech.js?v=20261227";

export const FIREBASE_CONFIG = {
  databaseURL: "https://chtidioms-default-rtdb.asia-southeast1.firebasedatabase.app/",
  messagingSenderId: "1093446772938"
};

export const DB_URL = FIREBASE_CONFIG.databaseURL;
export const TRIAL_LICENSE_ID = "50TEST";
export const LINE_SUPPORT_ID = "@787ubyzm";
export const LINE_SUPPORT_URL = "https://line.me/R/ti/p/@787ubyzm";

// ★ 意見回饋 Google 表單連結位置
export const FEEDBACK_FORM_URL = "https://forms.gle/23usNkzubcJpwBT3A";

// Firebase 資料庫節點名稱（與 gas/sync_chtidiom_to_firebase.gs 完全一致）
export const DB_PATHS = {
  INDEX: "CHTidiom_Index",
  META_VERSIONS: "meta/versions",
  CORE_BASIC: "CHTidiom_Core_Basic",
  CORE_DETAILS: "CHTidiom_Core_Details",
  TRIAL_50: "CHTidiom_Trial_50",
  READING_INDEX: "CHTidiom_Reading_Index",
  READING_TRIAL: "CHTidiom_Reading_Trial",
  READING: "CHTidiom_Reading",
  ANNOUNCEMENTS: "announcements",
  RULES: "game_config/rules",
  CARD_PACKS: "game_config/card_packs",
  CARD_SETS: "game_config/card_sets",
  LICENSES: "licenses",
  USERS: "users",
  CARDS_META: "cards_meta",
  AVATARS_META: "avatars_meta",
  FEEDBACK: "feedback"
};

// 四級主分類定義（對齊試算表 Level: Lv1~Lv4）
export const IDIOM_LEVELS = [
  { key: "Lv1", label: "初級", subLabel: "基礎生活必備", badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200", barClass: "bg-emerald-600" },
  { key: "Lv2", label: "中級", subLabel: "進階語境應用", badgeClass: "bg-amber-100 text-amber-800 border-amber-200", barClass: "bg-amber-500" },
  { key: "Lv3", label: "中高級", subLabel: "會考素養深化", badgeClass: "bg-orange-100 text-orange-800 border-orange-200", barClass: "bg-orange-600" },
  { key: "Lv4", label: "高級", subLabel: "典故資優殿堂", badgeClass: "bg-rose-100 text-rose-800 border-rose-200", barClass: "bg-cinnabar" }
];

export function normalizeLevelKey(raw) {
  const s = String(raw || "").trim();
  if (!s) return "Lv1";
  const lower = s.toLowerCase();
  if (lower === "lv1" || s === "1" || s.includes("初")) return "Lv1";
  if (lower === "lv2" || s === "2" || (s.includes("中") && !s.includes("高"))) return "Lv2";
  if (lower === "lv3" || s === "3" || s.includes("中高")) return "Lv3";
  if (lower === "lv4" || s === "4" || s.includes("高")) return "Lv4";
  return "Lv1";
}

export function getLevelMeta(levelKey) {
  const norm = normalizeLevelKey(levelKey);
  return IDIOM_LEVELS.find((l) => l.key === norm) || IDIOM_LEVELS[0];
}

// 4 種解釋來源定義（對齊新版 CHTidiom_Database：初級解釋 / 中級解釋 / 高級解釋 / 官方解釋）
export const EXP_SOURCES = [
  {
    key: "exp1",
    field: "初級解釋",
    label: "淺白解釋",
    shortLabel: "淺白解釋",
    group: "graded",
    warning: "💡 淺白解釋：以淺顯白話與生活例子解說，低年級小朋友也能輕鬆看懂。"
  },
  {
    key: "exp2",
    field: "中級解釋",
    label: "中級解釋（標準語意版）",
    shortLabel: "中級解釋",
    group: "graded",
    warning: "📘 中級標準版：完整呈現成語語意與常見用法，適合國小中高年級與國中日常學習。"
  },
  {
    key: "exp3",
    field: "高級解釋",
    label: "高級解釋（典故深化版）",
    shortLabel: "高級解釋",
    group: "graded",
    warning: "🎓 高級典故版：含出處典故、詞性語氣與進階修辭解析，適合會考與寫作深化。"
  },
  {
    key: "exp4",
    field: "官方解釋",
    label: "官方解釋（教育部釋義）",
    shortLabel: "官方解釋",
    group: "official",
    warning: "📖 教育部官方釋義：具權威性與古籍文獻書證，重要考試請以官方釋義為準。"
  }
];

export function normalizeExpKey(raw = "exp1") {
  const s = String(raw || "").trim().toLowerCase();
  if (/^exp[1-4]$/.test(s)) return s;
  if (/^exp[5-8]$/.test(s)) return "exp4";
  return "exp1";
}

export function getExpSourceMeta(sourceKey = "exp1") {
  const norm = normalizeExpKey(sourceKey);
  return EXP_SOURCES.find((s) => s.key === norm) || EXP_SOURCES[0];
}

/**
 * 依使用者選擇的來源取得成語解釋，若該欄位為空則依安全優先順序降級
 */
export function resolveIdiomExplanation(item = {}, preferredKey = "exp1") {
  const reqKey = normalizeExpKey(preferredKey);
  const fallbackOrder = [reqKey, "exp1", "exp2", "exp3", "exp4"];
  const tried = new Set();

  for (const key of fallbackOrder) {
    if (tried.has(key)) continue;
    tried.add(key);
    const meta = getExpSourceMeta(key);
    const val = String(item[key] || item[meta.field] || "").trim();
    if (val) {
      return {
        text: val,
        usedKey: key,
        requestedKey: reqKey,
        isFallback: key !== reqKey,
        meta
      };
    }
  }

  return {
    text: "（此成語暫無此版本釋義）",
    usedKey: reqKey,
    requestedKey: reqKey,
    isFallback: true,
    meta: getExpSourceMeta(reqKey)
  };
}

// 3 級例句定義（對齊新版 CHTidiom_Database：低年級例句1~4 / 中高年級例句1~4 / 教育部例句1~4）
export const SENTENCE_TIERS = [
  { key: "low", label: "低年級例句", shortLabel: "低年級", field: "sentencesLow", desc: "生活淺白短句，適合低中年級閱讀" },
  { key: "mid", label: "中高年級例句", shortLabel: "中高年級", field: "sentencesMid", desc: "豐富作文情境，適合中高年級與國中" },
  { key: "edu", label: "教育部例句", shortLabel: "教育部", field: "sentencesEdu", desc: "教育部辭典官方標準例句" }
];

export function normalizeSentenceTier(raw = "low", allowAll = false) {
  const s = String(raw || "").trim().toLowerCase();
  if (allowAll && s === "all") return "all";
  if (s === "low" || s === "mid" || s === "edu") return s;
  return "low";
}

export function getSentenceTierMeta(tierKey = "low") {
  if (tierKey === "all") {
    return { key: "all", label: "全部混合例句", shortLabel: "全部混合", desc: "隨機混合低年級、中高年級與教育部例句" };
  }
  return SENTENCE_TIERS.find((t) => t.key === tierKey) || SENTENCE_TIERS[0];
}

/**
 * 依指定分級取得成語例句清單（若該分級無例句則依序降級並標示實際分級）
 */
export function getSentencesByTier(item = {}, preferredTier = "low") {
  const low = Array.isArray(item.sentencesLow) ? item.sentencesLow.filter(Boolean) : [];
  const mid = Array.isArray(item.sentencesMid) ? item.sentencesMid.filter(Boolean) : [];
  const edu = Array.isArray(item.sentencesEdu) ? item.sentencesEdu.filter(Boolean) : [];

  if (preferredTier === "all") {
    const merged = [...low, ...mid, ...edu];
    return {
      list: merged,
      usedTier: "all",
      requestedTier: "all",
      isFallback: false
    };
  }

  const map = { low, mid, edu };
  const req = normalizeSentenceTier(preferredTier, false);
  const order = [req, "low", "mid", "edu"];
  const tried = new Set();

  for (const tier of order) {
    if (tried.has(tier)) continue;
    tried.add(tier);
    if (map[tier].length > 0) {
      return {
        list: map[tier],
        usedTier: tier,
        requestedTier: req,
        isFallback: tier !== req
      };
    }
  }

  return {
    list: [],
    usedTier: req,
    requestedTier: req,
    isFallback: true
  };
}

/**
 * 解析「錯別字1」欄位（例如："4-斷:段"、"4-貉:駱,各"、"2-傅:付;4-咻:休"）
 * 回傳 [{ index (0-based), pos (1-based), rightChar, wrongChars: [...] }]
 */
export function parseIdiomTypos(rawTypos = "", idiom = "") {
  const clean = String(rawTypos || "").trim();
  const chars = [...String(idiom || "").trim()];
  if (!clean || chars.length === 0) return [];

  const entries = [];
  clean.split(/[;；]/).forEach((seg) => {
    const part = seg.trim();
    const m = part.match(/^(\d+)-([^:：]+)[:：](.+)$/);
    if (!m) return;
    const pos = Number(m[1]);
    const idx = pos - 1;
    const rightChar = m[2].trim();
    const wrongChars = m[3]
      .split(/[,，、\s]+/)
      .map((w) => w.trim())
      .filter((w) => w && w !== rightChar && [...w].length === 1);

    if (idx >= 0 && idx < chars.length && wrongChars.length > 0) {
      const actualRight = chars[idx];
      entries.push({
        index: idx,
        pos,
        rightChar: actualRight,
        wrongChars: wrongChars.filter((w) => w !== actualRight)
      });
    }
  });

  return entries.filter((e) => e.wrongChars.length > 0);
}

let dbInstance = null;

export function getFirebaseDb() {
  if (dbInstance) return dbInstance;
  try {
    if (!firebase.apps.length) {
      firebase.initializeApp({
        databaseURL: DB_URL,
        messagingSenderId: FIREBASE_CONFIG.messagingSenderId
      });
    }
    dbInstance = firebase.database();
    return dbInstance;
  } catch (err) {
    console.warn("[FirebaseConfig] 初始化 Firebase 失敗:", err);
    return null;
  }
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * 離線降級示範成語資料（對齊新版 28 欄架構：4 種解釋 + 3 級例句 + 錯別字）
 */
export const FALLBACK_DEMO_IDIOMS = [
  {
    _idKey: "ID_1",
    ID: "1",
    Cidioms: "一了百了",
    注音: "ㄧ　ㄌㄧㄠˇ　ㄅㄞˇ　ㄌㄧㄠˇ",
    Level: "Lv2",
    tag1: "06. 結果、成敗與影響",
    tag2: "0604. 解決、挽回與轉機",
    tag3: "事理",
    tag4: "工作",
    近義成語: "一了百當",
    反義成語: "沒完沒了",
    結構: "ABAB",
    exp1: "最重要的一件事做完了，其他所有的小麻煩就通通不見囉！",
    exp2: "主要的問題徹底解決了，其餘相關的瑣碎事情也跟著全部解決。但也常被用來形容人想用極端或逃避的方式結束所有煩惱。",
    exp3: "源自宋代朱熹《朱子語類》：「便做一了百當了。」指關鍵問題一旦獲致了結，其餘枝節亦隨之迎刃而解。",
    exp4: "原指一樣事情明白了解，其他各事亦可類推而明白了解。後遂指主要的事一了結，其餘相關的事也隨之了結。",
    sentencesLow: [
      "今天先把作業認真寫完，就能一了百了，假日可以開心地出去玩。",
      "遇到難題要勇敢想辦法解決，逃避並不能讓事情一了百了。"
    ],
    sentencesMid: [
      "整理雜亂的書桌可不能只是把東西全塞進抽屜，那樣根本無法一了百了，過幾天依然會亂成一團。",
      "既然事情已經發生，一味逃避也不是辦法，不如正面解決它，才能一了百了。"
    ],
    sentencesEdu: [
      "這件事一定要當事人出面，才能一了百了。",
      "這個問題存在已久，與其讓它一再發生，不如想個一了百了的辦法。"
    ],
    typos: ""
  },
  {
    _idKey: "ID_2",
    ID: "2",
    Cidioms: "一刀兩斷",
    注音: "ㄧ　ㄉㄠ　ㄌㄧㄤˇ　ㄉㄨㄢˋ",
    Level: "Lv1",
    tag1: "05. 行動、策略與決策",
    tag2: "0503. 冒險、拼搏與強攻",
    tag3: "人物",
    tag4: "交誼",
    近義成語: "恩斷義絕",
    反義成語: "藕斷絲連",
    結構: "ABAB",
    exp1: "像用剪刀把東西「喀嚓」一刀剪成兩半，比喻做事非常乾脆，決定和壞習慣或不好的關係徹底分開，不再牽扯。",
    exp2: "形容做事乾脆俐落、絕不拖泥帶水；或比喻堅決斷絕關係、情誼，絕不再來往。",
    exp3: "比喻行事果斷、決絕，絕不猶豫拖延；或指徹底斷絕雙方的關係、情誼與往來。",
    exp4: "一刀將物品砍斷為二，形容處理事情堅決果斷，乾脆俐落。後用「一刀兩斷」比喻堅決地斷絕關係。",
    sentencesLow: [
      "小明決定改掉愛看電視的壞習慣，和懶惰一刀兩斷。",
      "小華下定決心要和咬指甲的壞毛病一刀兩斷。"
    ],
    sentencesMid: [
      "為了在會考前全力以赴，他下定決心和沉迷手機遊戲的習慣一刀兩斷，把精力都投注在課業上。",
      "他下定決心要和過去的壞習慣一刀兩斷，重新開始新生活。"
    ],
    sentencesEdu: [
      "我們緣分已盡，就此一刀兩斷。",
      "他決定與那些壞朋友一刀兩斷，永不再相見。"
    ],
    typos: "4-斷:段"
  },
  {
    _idKey: "ID_3",
    ID: "3",
    Cidioms: "一五一十",
    注音: "ㄧ　ㄨˇ　ㄧ　ㄕˊ",
    Level: "Lv1",
    tag1: "07. 言語、溝通與態度",
    tag2: "0702. 坦率、誠懇與勸諫",
    tag3: "人物",
    tag4: "言語",
    近義成語: "原原本本；如數家珍",
    反義成語: "含糊其辭",
    結構: "ABAB",
    exp1: "像數銅錢一樣，一個一個慢慢數清楚。比喻把事情從頭到尾、清清楚楚地全部說出來，一點也沒有漏掉或隱瞞。",
    exp2: "原指計算錢財時五個一數、十個一數的清點方式。後來用來比喻敘述事情條理分明、從頭到尾詳盡地交代，毫無遺漏。",
    exp3: "源於舊時點算錢幣的計數方法。現多用以形容敘述或交代事情細節完整、脈絡清晰、毫無隱瞞。",
    exp4: "比喻把事情從頭至尾詳細說出，無所遺漏。",
    sentencesLow: [
      "弟弟把在公園弄丟水壺的經過，一五一十地跟媽媽說明白。",
      "小明打破了花瓶，他鼓起勇氣向爸爸一五一十地承認錯誤。"
    ],
    sentencesMid: [
      "面對裁判的詢問，隊長將雙方球員在比賽中發生碰撞的經過一五一十還原，展現了誠實的運動家精神。",
      "目擊證人向警方一五一十地描述了當時車禍發生的經過，為案情偵辦提供了關鍵線索。"
    ],
    sentencesEdu: [
      "小姪子一五一十地數著盤裡的豆子，專注的神情十分可愛。"
    ],
    typos: ""
  },
  {
    _idKey: "ID_4",
    ID: "4",
    Cidioms: "一介不取",
    注音: "ㄧˊ　ㄐㄧㄝˋ　ㄅㄨˋ　ㄑㄩˇ",
    Level: "Lv3",
    tag1: "02. 人物品格與操守",
    tag2: "0201. 誠信、正直與清廉",
    tag3: "人物",
    tag4: "品德",
    近義成語: "兩袖清風",
    反義成語: "貪得無厭",
    結構: "",
    exp1: "連一小點點不屬於自己的東西都不拿。形容一個人非常誠實、不貪心。",
    exp2: "「一介」指微小的一點點東西。形容非常廉潔、操守極佳，連微不足道、不屬於自己的財物也絕不貪圖拿取。",
    exp3: "指清廉自持、操守極高，微小的不義之財或非分之物也絕不取受。",
    exp4: "一枝小草也不隨便拿別人的。語本《孟子．萬章上》。後用「一介不取」形容人的操守非常清廉。",
    sentencesLow: [
      "小華撿到裝滿零用錢的錢包立刻交給老師，一介不取的誠實態度值得大家學習。",
      "哥哥在路邊撿到一百元，他一介不取，立刻交給警察叔叔。"
    ],
    sentencesMid: [
      "他負責保管社團活動的公費，帳目記得一清二楚且一介不取，深得所有社員的信任。",
      "這位官員為人清廉耿介，面對巨額賄賂一介不取，深得百姓的愛戴。"
    ],
    sentencesEdu: [
      "他除了應得的俸祿外，餘則一介不取，是個清廉的好官。"
    ],
    typos: "2-介:界"
  },
  {
    _idKey: "ID_10",
    ID: "10",
    Cidioms: "一毛不拔",
    注音: "ㄧ　ㄇㄠˊ　ㄅㄨˋ　ㄅㄚˊ",
    Level: "Lv1",
    tag1: "02. 人物品格與操守",
    tag2: "0204. 吝嗇與自私",
    tag3: "人物",
    tag4: "品德",
    近義成語: "錙銖必較",
    反義成語: "慷慨解囊",
    結構: "",
    exp1: "連一根毛都不願意拔出來送人，形容人非常小氣、捨不得花錢或幫助別人。",
    exp2: "原指戰國楊朱主張不損自己一毫以利天下，後用來形容極度吝嗇小氣，一點利益也不肯付出。",
    exp3: "語出《孟子．盡心上》：「楊子取為我，拔一毛而利天下，不為也。」後演變為諷刺極端吝嗇之成語。",
    exp4: "連一根毛也不肯拔。後用以比喻非常吝嗇。",
    sentencesLow: [
      "他平常一毛不拔，連借同學一支橡皮擦都不太願意。"
    ],
    sentencesMid: [
      "這位富商雖然家財萬貫，對公益捐款卻總是推託、一毛不拔，令人搖頭。"
    ],
    sentencesEdu: [
      "他這個人一向一毛不拔，想請他幫忙出錢恐怕很難。"
    ],
    typos: "4-拔:撥"
  },
  {
    _idKey: "ID_11",
    ID: "11",
    Cidioms: "一丘之貉",
    注音: "ㄧ　ㄑㄧㄡ　ㄓ　ㄏㄜˊ",
    Level: "Lv4",
    tag1: "08. 人際、互動與群體",
    tag2: "0804. 同流合污",
    tag3: "人物",
    tag4: "交誼",
    近義成語: "同流合污",
    反義成語: "截然不同",
    結構: "",
    exp1: "住在同一座小山丘上的狸貓長得都一樣，比喻兩個人或兩群人都是同一類的壞人，沒什麼差別。",
    exp2: "同一山丘上的貉，彼此沒有差別。比喻同類的壞人或同樣低劣的人事物（含貶義）。",
    exp3: "典出《漢書．楊惲傳》。貉為犬科動物，同居一丘而無從區別，後固定用以諷刺同流合污、本質相同的奸惡之輩。",
    exp4: "同一個山丘上的貉。比喻彼此同樣低劣，並無差別。",
    sentencesLow: [
      "這兩個愛捉弄同學的人經常一起做壞事，根本是一丘之貉。"
    ],
    sentencesMid: [
      "這兩家黑心廠商互相包庇、販售過期食品，本質上根本是一丘之貉。"
    ],
    sentencesEdu: [
      "這夥貪官汙吏互為羽翼，根本是一丘之貉。"
    ],
    typos: "4-貉:駱,各"
  }
];

export const FALLBACK_DEMO_READING = [
  {
    groupId: "R_1",
    groupNo: 1,
    level: "Lv1",
    idioms: ["力爭上游", "一馬當先", "七手八腳", "靈機一動", "歡欣鼓舞"],
    article: "運動會的大隊接力決賽即將開始，全班同學都懷抱著力爭上游的決心全力以赴。比賽哨音一響，跑第一棒的小明一馬當先衝了出去，為班級搶下領先優勢。中途交接棒時雖然一度發生小失誤，大家七手八腳地互相提醒與補位，及時化解危機。最後一棒的小華靈機一動，看準對手節奏空檔全力加速衝刺，終於率先衝過終點線。全班同學無不歡欣鼓舞，大家激動地相擁歡呼，享受團隊奮戰得來的甜美果實。",
    gradedArticle: "小學運動會的趣味接力賽開始了，每位同學都抱著力爭上游的心情，想為班上爭取最好的榮譽。比賽一開跑，班長便一馬當先衝了出去。傳接接力棒的時候，大家七手八腳地幫忙撿起掉落的水球，這時小明靈機一動，換了個更穩的方式交棒。當我們最後拿到第一名時，全班都歡欣鼓舞地跳了起來，大聲為彼此喝采。"
  },
  {
    groupId: "R_2",
    groupNo: 2,
    level: "Lv1",
    idioms: ["志同道合", "跋山涉水", "山明水秀", "恍然大悟", "滿載而歸"],
    article: "週末清晨，我和一群志同道合的童軍夥伴相約前往國家公園健行。一路上大家跋山涉水，沿途欣賞山明水秀的壯麗景色，心情格外舒暢。途中我們在溪邊發現奇特的水生昆蟲，起初不知其名，經過隊長翻閱圖鑑解說後，大家才恍然大悟，明白牠們是水質清澈的指標生物。這趟親近大自然的探險，不僅讓我們鍛鍊了體魄，更滿載而歸帶回豐富的生態知識與珍貴回憶。",
    gradedArticle: "放暑假的時候，我和幾位志同道合的同學報名了自然生態夏令營。我們跟著解說員叔叔跋山涉水，走進一座山明水秀的森林公園。在一棵大樹下，老師教我們觀察樹皮上的蟬蛻，我才恍然大悟，原來蟬寶寶要在泥土裡生活那麼多年。傍晚回家時，大家都覺得自己滿載而歸，學到了好多有趣的自然昆蟲知識。"
  }
];
