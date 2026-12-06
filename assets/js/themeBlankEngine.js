// assets/js/themeBlankEngine.js
// 七大主題成語「缺字填填看」自動分類與出題引擎
// 支援：動物、數字、顏色、自然山水、身體部位、食物飲食、武器戰爭

export const THEME_TOPICS = [
  {
    key: "animal",
    label: "動物專場",
    icon: "fa-paw",
    emoji: "🐾",
    badgeClass: "bg-amber-100 text-amber-900 border-amber-300",
    activeBtnClass: "bg-amber-600 text-white border-amber-600",
    fixedKeyboard: false,
    keywords: [
      "鼠", "牛", "虎", "兔", "龍", "蛇", "馬", "羊", "猴", "雞", "犬", "狗", "豬",
      "鳥", "鳳", "鶴", "燕", "鷹", "鴨", "鵝", "魚", "蝦", "蟹", "龜", "蛙", "蟬",
      "蜂", "蝶", "蟻", "獅", "象", "狼", "狐", "狸", "熊", "鹿", "豹", "貓", "蟲",
      "猿", "鴉", "鷗", "鴻", "鵬", "雀", "鵲", "鯨", "鯉", "蠶", "蛾", "禽", "獸",
      "豺", "蛟", "麟", "駒", "驥", "羔", "豚"
    ]
  },
  {
    key: "number",
    label: "數字專場",
    icon: "fa-hashtag",
    emoji: "🔢",
    badgeClass: "bg-indigo-100 text-indigoInk border-indigo-300",
    activeBtnClass: "bg-indigoInk text-white border-indigoInk",
    fixedKeyboard: true,
    fixedKeys: ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "百", "千", "萬", "兩", "半", "雙"],
    keywords: ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "百", "千", "萬", "兩", "半", "雙", "零", "億"]
  },
  {
    key: "color",
    label: "顏色專場",
    icon: "fa-palette",
    emoji: "🎨",
    badgeClass: "bg-purple-100 text-purple-900 border-purple-300",
    activeBtnClass: "bg-purple-700 text-white border-purple-700",
    fixedKeyboard: false,
    keywords: [
      "紅", "橙", "黃", "綠", "藍", "靛", "紫", "白", "黑", "青", "赤", "朱",
      "丹", "翠", "碧", "金", "銀", "灰", "蒼", "素", "墨", "彩", "烏", "玄", "皓", "緋"
    ]
  },
  {
    key: "nature",
    label: "自然山水",
    icon: "fa-mountain-sun",
    emoji: "🌿",
    badgeClass: "bg-emerald-100 text-emerald-900 border-emerald-300",
    activeBtnClass: "bg-emerald-700 text-white border-emerald-700",
    fixedKeyboard: false,
    keywords: [
      "春", "夏", "秋", "冬", "風", "雲", "雨", "雪", "雷", "電", "霜", "露", "霧",
      "山", "水", "河", "海", "江", "湖", "溪", "泉", "日", "月", "星", "辰",
      "花", "草", "樹", "木", "林", "竹", "松", "梅", "石", "火", "冰", "波", "浪"
    ]
  },
  {
    key: "body",
    label: "身體部位",
    icon: "fa-hand",
    emoji: "🧍",
    badgeClass: "bg-sky-100 text-sky-900 border-sky-300",
    activeBtnClass: "bg-sky-700 text-white border-sky-700",
    fixedKeyboard: false,
    keywords: [
      "頭", "首", "面", "臉", "眉", "眼", "目", "耳", "口", "唇", "舌", "齒", "牙", "鼻",
      "手", "掌", "指", "拳", "臂", "肩", "胸", "腹", "肚", "腰", "背",
      "心", "肝", "膽", "腸", "骨", "血", "肉", "皮", "毛", "髮", "鬚", "腿", "腳", "足", "膝"
    ]
  },
  {
    key: "food",
    label: "食物飲食",
    icon: "fa-utensils",
    emoji: "🍜",
    badgeClass: "bg-orange-100 text-orange-900 border-orange-300",
    activeBtnClass: "bg-orange-600 text-white border-orange-600",
    fixedKeyboard: false,
    keywords: [
      "飯", "米", "糧", "粟", "麥", "豆", "瓜", "果", "桃", "李", "梅", "棗", "梨", "橘",
      "菜", "蔬", "茶", "酒", "漿", "湯", "羹", "粥", "麵", "餅", "糖", "蜜", "鹽", "醋",
      "油", "肉", "膾", "炙", "餚", "膳", "餐", "飲", "食", "烹", "煮", "味", "甘", "苦", "酸", "甜", "辣", "飽", "飢"
    ]
  },
  {
    key: "war",
    label: "武器戰爭",
    icon: "fa-shield-halved",
    emoji: "⚔️",
    badgeClass: "bg-rose-100 text-cinnabar border-rose-300",
    activeBtnClass: "bg-cinnabar text-white border-cinnabar",
    fixedKeyboard: false,
    keywords: [
      "刀", "劍", "槍", "矛", "盾", "弓", "箭", "矢", "弩", "戟", "戈", "斧", "鞭", "棍",
      "甲", "冑", "鎧", "盔", "兵", "卒", "將", "帥", "軍", "陣", "營", "壘", "城", "旗", "鼓",
      "烽", "戰", "鬥", "攻", "守", "伐", "征", "討", "斬", "刺", "射", "敵", "寇", "籌", "帷", "幄"
    ]
  }
];

// 離線或尚未同步完整題庫時的精選保底成語（僅在目前題庫該主題不足 4 則時才自動補入）
const TOPIC_FALLBACK_IDIOMS = {
  animal: [
    { _idKey: "FB_A1", Cidioms: "畫蛇添足", 注音: "ㄏㄨㄚˋ　ㄕㄜˊ　ㄊㄧㄢ　ㄗㄨˊ", Level: "Lv1", tag1: "動物寓言", exp1: "畫好了蛇卻多此一舉替蛇畫腳，比喻做了多餘不需要的事反而弄糟。", 造句: "這篇作文結尾已經很棒了，再多解釋反而畫蛇添足。" },
    { _idKey: "FB_A2", Cidioms: "狐假虎威", 注音: "ㄏㄨˊ　ㄐㄧㄚˇ　ㄏㄨˇ　ㄨㄟ", Level: "Lv1", tag1: "動物寓言", exp1: "狐狸假借老虎的威風嚇唬百獸，比喻倚仗別人的權勢來欺壓或嚇唬人。", 造句: "他只是借著老闆的名義狐假虎威，其實自己沒有什麼真本事。" },
    { _idKey: "FB_A3", Cidioms: "對牛彈琴", 注音: "ㄉㄨㄟˋ　ㄋㄧㄡˊ　ㄊㄢˊ　ㄑㄧㄣˊ", Level: "Lv1", tag1: "動物寓言", exp1: "對著聽不懂音樂的牛彈琴，比喻對不懂道理的人講深奧的話，白費口舌。", 造句: "跟完全不聽勸的人講道理，簡直就是對牛彈琴。" },
    { _idKey: "FB_A4", Cidioms: "鶴立雞群", 注音: "ㄏㄜˋ　ㄌㄧˋ　ㄐㄧ　ㄑㄩㄣˊ", Level: "Lv2", tag1: "動物比喻", exp1: "仙鶴站在雞群裡顯得特別高大出眾，比喻一個人的才能或儀表遠勝眾人。", 造句: "他在合唱團裡歌聲清亮，站上舞台顯得鶴立雞群。" },
    { _idKey: "FB_A5", Cidioms: "井底之蛙", 注音: "ㄐㄧㄥˇ　ㄉㄧˇ　ㄓ　ㄨㄚ", Level: "Lv1", tag1: "動物寓言", exp1: "住在水井底下的青蛙只能看到一小片天空，比喻見識狹窄短淺的人。", 造句: "我們要多看書、多觀察世界，才不會變成井底之蛙。" }
  ],
  number: [
    { _idKey: "FB_N1", Cidioms: "一五一十", 注音: "ㄧ　ㄨˇ　ㄧ　ㄕˊ", Level: "Lv1", tag1: "數字成語", exp1: "把事情從頭到尾、清清楚楚完整說出來，沒有漏掉細節。", 造句: "他把事件經過一五一十地告訴了老師。" },
    { _idKey: "FB_N2", Cidioms: "三心二意", 注音: "ㄙㄢ　ㄒㄧㄣ　ㄦˋ　ㄧˋ", Level: "Lv1", tag1: "數字成語", exp1: "形容做事不專心、猶豫不決。", 造句: "寫功課要專心，不能三心二意。" },
    { _idKey: "FB_N3", Cidioms: "七上八下", 注音: "ㄑㄧ　ㄕㄤˋ　ㄅㄚ　ㄒㄧㄚˋ", Level: "Lv1", tag1: "數字成語", exp1: "形容心裡非常緊張不安、忐忑起伏。", 造句: "發考卷前，我的心情七上八下，緊張極了。" },
    { _idKey: "FB_N4", Cidioms: "百發百中", 注音: "ㄅㄞˇ　ㄈㄚ　ㄅㄞˇ　ㄓㄨㄥˋ", Level: "Lv1", tag1: "數字成語", exp1: "射一百箭就中一百箭，形容射擊極準或做事計畫毫無失誤。", 造句: "這位神射手箭法高超，幾乎百發百中。" },
    { _idKey: "FB_N5", Cidioms: "千軍萬馬", 注音: "ㄑㄧㄢ　ㄐㄩㄣ　ㄨㄢˋ　ㄇㄚˇ", Level: "Lv2", tag1: "數字成語", exp1: "形容軍隊人數眾多、聲勢極為浩大壯觀。", 造句: "瀑布奔騰而下，聲響有如千軍萬馬般震撼。" }
  ],
  color: [
    { _idKey: "FB_C1", Cidioms: "青出於藍", 注音: "ㄑㄧㄥ　ㄔㄨ　ㄩˊ　ㄌㄢˊ", Level: "Lv2", tag1: "顏色比喻", exp1: "青色染料是從藍草提煉出來卻比藍草更深，比喻學生超越老師或後輩勝過前輩。", 造句: "徒弟的手藝青出於藍，連師父都讚不絕口。" },
    { _idKey: "FB_C2", Cidioms: "萬紫千紅", 注音: "ㄨㄢˋ　ㄗˇ　ㄑㄧㄢ　ㄏㄨㄥˊ", Level: "Lv1", tag1: "顏色景象", exp1: "形容百花齊放、色彩繽紛繁盛的美麗景象。", 造句: "春天的陽明山百花盛開，一片萬紫千紅。" },
    { _idKey: "FB_C3", Cidioms: "黑白分明", 注音: "ㄏㄟ　ㄅㄞˊ　ㄈㄣ　ㄇㄧㄥˊ", Level: "Lv1", tag1: "顏色比喻", exp1: "黑色與白色界線清楚，比喻是非善惡分辨得非常明白。", 造句: "包青天斷案公正，總是黑白分明。" },
    { _idKey: "FB_C4", Cidioms: "面紅耳赤", 注音: "ㄇㄧㄢˋ　ㄏㄨㄥˊ　ㄦˇ　ㄔˋ", Level: "Lv1", tag1: "顏色神態", exp1: "臉和耳朵都漲紅了，形容非常害羞、激動或爭吵得很激烈。", 造句: "兩人為了這道題的解法爭得面紅耳赤。" }
  ],
  nature: [
    { _idKey: "FB_NT1", Cidioms: "山明水秀", 注音: "ㄕㄢ　ㄇㄧㄥˊ　ㄕㄨㄟˇ　ㄒㄧㄡˋ", Level: "Lv1", tag1: "自然風景", exp1: "形容山水風景非常清麗優美。", 造句: "日月潭四周山明水秀，吸引許多遊客造訪。" },
    { _idKey: "FB_NT2", Cidioms: "風和日麗", 注音: "ㄈㄥ　ㄏㄜˊ　ㄖˋ　ㄌㄧˋ", Level: "Lv1", tag1: "自然氣候", exp1: "微風輕吹、陽光明媚，形容天氣非常晴朗舒適。", 造句: "今天風和日麗，最適合全家人去郊遊野餐。" },
    { _idKey: "FB_NT3", Cidioms: "冰天雪地", 注音: "ㄅㄧㄥ　ㄊㄧㄢ　ㄒㄩㄝˇ　ㄉㄧˋ", Level: "Lv1", tag1: "自然季節", exp1: "形容天氣極度寒冷，到處都是冰雪的景象。", 造句: "探險隊在冰天雪地的南極大陸艱苦前行。" },
    { _idKey: "FB_NT4", Cidioms: "鳥語花香", 注音: "ㄋㄧㄠˇ　ㄩˇ　ㄏㄨㄚ　ㄒㄧㄤ", Level: "Lv1", tag1: "自然春天", exp1: "鳥兒鳴唱、花朵飄香，形容春光明媚美好的自然景色。", 造句: "清晨走進森林公園，處處鳥語花香，令人心曠神怡。" }
  ],
  body: [
    { _idKey: "FB_B1", Cidioms: "目瞪口呆", 注音: "ㄇㄨˋ　ㄉㄥˋ　ㄎㄡˇ　ㄉㄞ", Level: "Lv1", tag1: "身體神態", exp1: "眼睛瞪大、嘴巴張開說不出話，形容非常驚訝或嚇呆了。", 造句: "看到魔術師憑空變出白鴿，全場觀眾都目瞪口呆。" },
    { _idKey: "FB_B2", Cidioms: "手忙腳亂", 注音: "ㄕㄡˇ　ㄇㄤˊ　ㄐㄧㄠˇ　ㄌㄨㄢˋ", Level: "Lv1", tag1: "身體動作", exp1: "形容做事慌張沒有條理、忙亂不堪的樣子。", 造句: "早上睡過頭，他急得手忙腳亂，差點忘了帶書包。" },
    { _idKey: "FB_B3", Cidioms: "得心應手", 注音: "ㄉㄜˊ　ㄒㄧㄣ　ㄧㄥˋ　ㄕㄡˇ", Level: "Lv2", tag1: "身體熟練", exp1: "心裡怎麼想，手就能做到，形容技藝非常純熟流暢。", 造句: "經過一個月的練習，她現在操作繪圖軟體已相當得心應手。" },
    { _idKey: "FB_B4", Cidioms: "眉開眼笑", 注音: "ㄇㄟˊ　ㄎㄞ　ㄧㄢˇ　ㄒㄧㄠˋ", Level: "Lv1", tag1: "身體情緒", exp1: "眉頭舒展、眼睛笑彎了，形容非常高興愉快的樣子。", 造句: "聽到明天校外教學的好消息，大家個個眉開眼笑。" }
  ],
  food: [
    { _idKey: "FB_F1", Cidioms: "畫餅充饑", 注音: "ㄏㄨㄚˋ　ㄅㄧㄥˇ　ㄔㄨㄥ　ㄐㄧ", Level: "Lv2", tag1: "飲食比喻", exp1: "畫一個大餅來假裝填飽肚子，比喻用空想來自我安慰，不能解決實際問題。", 造句: "光說不練只是畫餅充饑，唯有付諸行動才會成功。" },
    { _idKey: "FB_F2", Cidioms: "望梅止渴", 注音: "ㄨㄤˋ　ㄇㄟˊ　ㄓˇ　ㄎㄜˇ", Level: "Lv1", tag1: "飲食典故", exp1: "想像酸梅的味道來暫時解渴，比喻用空想安慰自己。", 造句: "曹操對士兵說前方有大片梅林，靠著望梅止渴鼓舞了士氣。" },
    { _idKey: "FB_F3", Cidioms: "同甘共苦", 注音: "ㄊㄨㄥˊ　ㄍㄢ　ㄍㄨㄥˋ　ㄎㄨˇ", Level: "Lv2", tag1: "飲食滋味", exp1: "共同享受甘甜與分擔辛苦，形容彼此患難與共、感情深厚。", 造句: "這群夥伴一起創業十年，始終同甘共苦、不離不棄。" },
    { _idKey: "FB_F4", Cidioms: "粗茶淡飯", 注音: "ㄘㄨ　ㄔㄚˊ　ㄉㄢˋ　ㄈㄢˋ", Level: "Lv1", tag1: "飲食生活", exp1: "簡單的茶水和清淡的飯菜，形容生活樸素簡約。", 造句: "爺爺不愛山珍海味，平日最喜歡粗茶淡飯的清淡生活。" },
    { _idKey: "FB_F5", Cidioms: "杯水車薪", 注音: "ㄅㄟ　ㄕㄨㄟˇ　ㄔㄜ　ㄒㄧㄣ", Level: "Lv2", tag1: "飲食器物", exp1: "用一杯水去撲滅一車燃燒的柴火，比喻力量太小無濟於事。", 造句: "這筆捐款對龐大的重建經費而言雖是杯水車薪，但大家齊心就能聚沙成塔。" }
  ],
  war: [
    { _idKey: "FB_W1", Cidioms: "一刀兩斷", 注音: "ㄧ　ㄉㄠ　ㄌㄧㄤˇ　ㄉㄨㄢˋ", Level: "Lv1", tag1: "兵器決斷", exp1: "比喻堅決乾脆地斷絕關係或壞習慣。", 造句: "他下定決心與拖延的壞習慣一刀兩斷。" },
    { _idKey: "FB_W2", Cidioms: "自相矛盾", 注音: "ㄗˋ　ㄒㄧㄤ　ㄇㄠˊ　ㄉㄨㄣˋ", Level: "Lv1", tag1: "兵器寓言", exp1: "賣矛又賣盾的人說話前後衝突，比喻言行前後不一、互相牴觸。", 造句: "你剛才說沒去過，現在又說那裡很好玩，簡直自相矛盾。" },
    { _idKey: "FB_W3", Cidioms: "草木皆兵", 注音: "ㄘㄠˇ　ㄇㄨˋ　ㄐㄧㄝ　ㄅㄧㄥ", Level: "Lv2", tag1: "戰爭典故", exp1: "連山上的草木都看成敵軍士兵，形容極度驚恐疑神疑鬼。", 造句: "做賊心虛的人一聽到風吹草動就草木皆兵。" },
    { _idKey: "FB_W4", Cidioms: "破釜沉舟", 注音: "ㄆㄛˋ　ㄈㄨˇ　ㄔㄣˊ　ㄓㄡ", Level: "Lv2", tag1: "戰爭典故", exp1: "砸破鍋子、鑿沉渡船，比喻下定最大決心、不留退路、義無反顧。", 造句: "面對最後一次會考模擬考，他抱著破釜沉舟的決心全力衝刺。" },
    { _idKey: "FB_W5", Cidioms: "運籌帷幄", 注音: "ㄩㄣˋ　ㄔㄡˊ　ㄨㄟˊ　ㄨㄛˋ", Level: "Lv4", tag1: "軍事謀略", exp1: "在軍帳中籌劃戰略，比喻在後方擬定周密計策、指揮全局。", 造句: "多虧教練在場邊運籌帷幄，球隊才能逆轉勝。" }
  ]
};

export function getTopicMeta(topicKey) {
  return THEME_TOPICS.find((t) => t.key === topicKey) || THEME_TOPICS[0];
}

/**
 * 找出一則成語中屬於指定主題的關鍵字索引位置
 */
export function findTopicCharPositions(idiomText, topicKey) {
  const topic = getTopicMeta(topicKey);
  const keySet = new Set(topic.keywords);
  const chars = [...String(idiomText || "")];
  const indices = [];
  chars.forEach((ch, idx) => {
    if (keySet.has(ch)) indices.push(idx);
  });
  return indices;
}

/**
 * 篩選出符合指定主題的成語池（含離線不足時自動補上經典保底題）
 */
export function getTopicIdioms(idiomList = [], topicKey = "animal", levelFilter = "ALL") {
  const base = idiomList.filter((it) => {
    if (!it?.Cidioms || [...it.Cidioms].length !== 4) return false;
    if (levelFilter !== "ALL" && it.Level !== levelFilter) return false;
    return findTopicCharPositions(it.Cidioms, topicKey).length > 0;
  });

  if (base.length >= 4 || levelFilter !== "ALL") {
    return base;
  }

  // 若為離線小樣本導致該主題少於 4 題，補上經典示範題讓使用者立刻可玩
  const existingNames = new Set(base.map((x) => x.Cidioms));
  const extras = (TOPIC_FALLBACK_IDIOMS[topicKey] || []).filter((x) => !existingNames.has(x.Cidioms));
  return [...base, ...extras];
}

/**
 * 統計七大主題在目前題庫中的命中筆數
 */
export function countTopicsInBank(idiomList = [], levelFilter = "ALL") {
  const counts = {};
  THEME_TOPICS.forEach((t) => {
    counts[t.key] = getTopicIdioms(idiomList, t.key, levelFilter).length;
  });
  return counts;
}

/**
 * 為單一題目產生「挖空位置」與「專屬主題字塊鍵盤」
 */
export function buildThemeBlankQuestion(item, topicKey) {
  const topic = getTopicMeta(topicKey);
  const chars = [...item.Cidioms];
  const matchedIndices = findTopicCharPositions(item.Cidioms, topicKey);

  // 每題最多挖 2 個主題關鍵字（若成語裡有 3 個以上主題字，隨機挑 2 個挖空，保留閱讀線索）
  const blankIndices = matchedIndices.length <= 2
    ? [...matchedIndices]
    : [...matchedIndices].sort(() => Math.random() - 0.5).slice(0, 2).sort((a, b) => a - b);

  const blankSet = new Set(blankIndices);
  const requiredChars = blankIndices.map((i) => chars[i]);

  let keyButtons = [];
  if (topic.fixedKeyboard && Array.isArray(topic.fixedKeys)) {
    // 數字專場：使用固定整齊的數字鍵盤（若有額外數字如 零/億 自動附上）
    const keys = [...topic.fixedKeys];
    requiredChars.forEach((ch) => {
      if (!keys.includes(ch)) keys.push(ch);
    });
    keyButtons = keys.map((ch, idx) => ({ id: `k_${idx}`, ch }));
  } else {
    // 其他六大主題：放入正解字 + 12 個同主題干擾字（共約 13~14 顆同類主題漢字）
    const poolSet = new Set(requiredChars);
    const distractors = topic.keywords
      .filter((k) => !poolSet.has(k))
      .sort(() => Math.random() - 0.5)
      .slice(0, 12);
    const combined = [...new Set([...requiredChars, ...distractors])].sort(() => Math.random() - 0.5);
    keyButtons = combined.map((ch, idx) => ({ id: `k_${idx}`, ch }));
  }

  return {
    item,
    topic,
    chars,
    blankIndices,
    blankSet,
    keyButtons
  };
}
