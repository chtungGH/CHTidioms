// assets/js/zhuyinSpeech.js
// 依據成語資料庫內建之「注音」欄位進行精準國語語音朗讀（自動修正破音字、古讀音與一／不變調）

import { isGlobalMuted, notifyMutedSpeechAttempt } from "./soundFX.js";

const ZHUYIN_TO_TTS_CHAR = {"˙ㄉㄜ": "的", "˙ㄌㄜ": "了", "ㄅㄚ": "八", "ㄅㄚˊ": "拔", "ㄅㄚˋ": "霸", "ㄅㄛ": "波", "ㄅㄛˊ": "博", "ㄅㄞˇ": "百", "ㄅㄞˊ": "白", "ㄅㄞˋ": "敗", "ㄅㄟ": "悲", "ㄅㄟˇ": "北", "ㄅㄟˋ": "背", "ㄅㄠ": "包", "ㄅㄠˇ": "寶", "ㄅㄠˋ": "報", "ㄅㄢ": "斑", "ㄅㄢˇ": "板", "ㄅㄢˋ": "半", "ㄅㄣ": "奔", "ㄅㄣˇ": "本", "ㄅㄤ": "邦", "ㄅㄤˇ": "榜", "ㄅㄤˋ": "蚌", "ㄅㄥ": "崩", "ㄅㄧ": "逼", "ㄅㄧˇ": "筆", "ㄅㄧˊ": "鼻", "ㄅㄧˋ": "必", "ㄅㄧㄝ": "鱉", "ㄅㄧㄝˊ": "別", "ㄅㄧㄠ": "鑣", "ㄅㄧㄠˇ": "表", "ㄅㄧㄢ": "鞭", "ㄅㄧㄢˇ": "貶", "ㄅㄧㄢˋ": "變", "ㄅㄧㄣ": "賓", "ㄅㄧㄣˇ": "稟", "ㄅㄧㄣˋ": "鬢", "ㄅㄧㄥ": "冰", "ㄅㄧㄥˇ": "餅", "ㄅㄧㄥˋ": "病", "ㄅㄨˇ": "補", "ㄅㄨˊ": "不", "ㄅㄨˋ": "步", "ㄆㄛˇ": "叵", "ㄆㄛˊ": "婆", "ㄆㄛˋ": "破", "ㄆㄞ": "拍", "ㄆㄞˊ": "排", "ㄆㄟˊ": "賠", "ㄆㄟˋ": "沛", "ㄆㄠ": "拋", "ㄆㄠˊ": "袍", "ㄆㄡˇ": "剖", "ㄆㄢ": "攀", "ㄆㄢˊ": "盤", "ㄆㄢˋ": "盼", "ㄆㄣ": "噴", "ㄆㄣˊ": "盆", "ㄆㄤˊ": "旁", "ㄆㄥ": "烹", "ㄆㄥˊ": "蓬", "ㄆㄧ": "批", "ㄆㄧˇ": "匹", "ㄆㄧˊ": "皮", "ㄆㄧˋ": "屁", "ㄆㄧㄝ": "瞥", "ㄆㄧㄠ": "飄", "ㄆㄧㄠˊ": "瓢", "ㄆㄧㄢ": "偏", "ㄆㄧㄢˊ": "駢", "ㄆㄧㄢˋ": "片", "ㄆㄧㄣˇ": "品", "ㄆㄧㄣˊ": "貧", "ㄆㄧㄣˋ": "牝", "ㄆㄧㄥˊ": "平", "ㄆㄨ": "撲", "ㄆㄨˇ": "普", "ㄆㄨˊ": "僕", "ㄆㄨˋ": "瀑", "ㄇㄚˇ": "馬", "ㄇㄚˊ": "麻", "ㄇㄚˋ": "罵", "ㄇㄛ": "摸", "ㄇㄛˇ": "抹", "ㄇㄛˊ": "磨", "ㄇㄛˋ": "墨", "ㄇㄞˇ": "買", "ㄇㄞˊ": "埋", "ㄇㄞˋ": "賣", "ㄇㄟˇ": "美", "ㄇㄟˊ": "眉", "ㄇㄟˋ": "寐", "ㄇㄠˇ": "卯", "ㄇㄠˊ": "毛", "ㄇㄠˋ": "貌", "ㄇㄡˊ": "謀", "ㄇㄢˇ": "滿", "ㄇㄢˊ": "瞞", "ㄇㄢˋ": "漫", "ㄇㄣˊ": "門", "ㄇㄤˊ": "盲", "ㄇㄥˊ": "盟", "ㄇㄥˋ": "夢", "ㄇㄧˇ": "米", "ㄇㄧˊ": "迷", "ㄇㄧˋ": "密", "ㄇㄧㄝˋ": "滅", "ㄇㄧㄠˇ": "渺", "ㄇㄧㄠˊ": "苗", "ㄇㄧㄠˋ": "妙", "ㄇㄧㄡˋ": "謬", "ㄇㄧㄢˇ": "勉", "ㄇㄧㄢˊ": "綿", "ㄇㄧㄢˋ": "面", "ㄇㄧㄣˇ": "憫", "ㄇㄧㄣˊ": "民", "ㄇㄧㄥˇ": "酩", "ㄇㄧㄥˊ": "明", "ㄇㄧㄥˋ": "命", "ㄇㄨˋ": "目", "ㄈㄚ": "伐", "ㄈㄚˇ": "法", "ㄈㄚˊ": "乏", "ㄈㄛˊ": "佛", "ㄈㄟ": "飛", "ㄈㄟˇ": "匪", "ㄈㄟˊ": "肥", "ㄈㄟˋ": "沸", "ㄈㄡˇ": "否", "ㄈㄢ": "翻", "ㄈㄢˇ": "反", "ㄈㄢˊ": "凡", "ㄈㄢˋ": "犯", "ㄈㄣ": "分", "ㄈㄣˇ": "粉", "ㄈㄣˊ": "墳", "ㄈㄣˋ": "奮", "ㄈㄤ": "方", "ㄈㄤˇ": "訪", "ㄈㄤˊ": "房", "ㄈㄤˋ": "放", "ㄈㄥ": "風", "ㄈㄥˊ": "逢", "ㄈㄥˋ": "鳳", "ㄈㄨ": "夫", "ㄈㄨˇ": "釜", "ㄈㄨˊ": "福", "ㄈㄨˋ": "腹", "ㄉㄚˇ": "打", "ㄉㄚˊ": "達", "ㄉㄚˋ": "大", "ㄉㄜˊ": "德", "ㄉㄜ˙": "的", "ㄉㄞ": "呆", "ㄉㄞˋ": "待", "ㄉㄠ": "刀", "ㄉㄠˇ": "搗", "ㄉㄠˋ": "道", "ㄉㄡˇ": "斗", "ㄉㄡˋ": "鬥", "ㄉㄢ": "單", "ㄉㄢˇ": "膽", "ㄉㄢˋ": "淡", "ㄉㄤ": "當", "ㄉㄤˇ": "黨", "ㄉㄤˋ": "蕩", "ㄉㄥ": "登", "ㄉㄥˇ": "等", "ㄉㄥˋ": "瞪", "ㄉㄧ": "滴", "ㄉㄧˇ": "底", "ㄉㄧˊ": "敵", "ㄉㄧˋ": "弟", "ㄉㄧㄝˊ": "疊", "ㄉㄧㄠ": "雕", "ㄉㄧㄠˋ": "釣", "ㄉㄧㄡ": "丟", "ㄉㄧㄢ": "顛", "ㄉㄧㄢˇ": "點", "ㄉㄧㄢˋ": "電", "ㄉㄧㄥ": "丁", "ㄉㄧㄥˇ": "鼎", "ㄉㄧㄥˋ": "定", "ㄉㄨˇ": "賭", "ㄉㄨˊ": "讀", "ㄉㄨˋ": "度", "ㄉㄨㄛ": "多", "ㄉㄨㄛˇ": "躲", "ㄉㄨㄛˊ": "奪", "ㄉㄨㄛˋ": "舵", "ㄉㄨㄟˋ": "對", "ㄉㄨㄢ": "端", "ㄉㄨㄢˇ": "短", "ㄉㄨㄢˋ": "斷", "ㄉㄨㄣˋ": "頓", "ㄉㄨㄥ": "東", "ㄉㄨㄥˋ": "動", "ㄊㄚ": "塌", "ㄊㄚˇ": "塔", "ㄊㄚˋ": "遝", "ㄊㄜˋ": "特", "ㄊㄞ": "胎", "ㄊㄞˊ": "臺", "ㄊㄞˋ": "泰", "ㄊㄠ": "韜", "ㄊㄠˊ": "桃", "ㄊㄡ": "偷", "ㄊㄡˊ": "頭", "ㄊㄡˋ": "透", "ㄊㄢ": "貪", "ㄊㄢˇ": "坦", "ㄊㄢˊ": "談", "ㄊㄢˋ": "探", "ㄊㄤ": "湯", "ㄊㄤˇ": "儻", "ㄊㄤˊ": "堂", "ㄊㄤˋ": "燙", "ㄊㄥˊ": "騰", "ㄊㄧ": "剔", "ㄊㄧˇ": "體", "ㄊㄧˊ": "題", "ㄊㄧˋ": "涕", "ㄊㄧㄝ": "貼", "ㄊㄧㄝˇ": "鐵", "ㄊㄧㄠˇ": "窕", "ㄊㄧㄠˊ": "條", "ㄊㄧㄠˋ": "跳", "ㄊㄧㄢ": "天", "ㄊㄧㄢˇ": "殄", "ㄊㄧㄢˊ": "田", "ㄊㄧㄥ": "廳", "ㄊㄧㄥˇ": "挺", "ㄊㄧㄥˊ": "停", "ㄊㄧㄥˋ": "聽", "ㄊㄨˇ": "土", "ㄊㄨˊ": "途", "ㄊㄨˋ": "兔", "ㄊㄨㄛ": "脫", "ㄊㄨㄛˊ": "跎", "ㄊㄨㄛˋ": "唾", "ㄊㄨㄟ": "推", "ㄊㄨㄟˋ": "退", "ㄊㄨㄢˊ": "團", "ㄊㄨㄣ": "吞", "ㄊㄨㄥ": "通", "ㄊㄨㄥˊ": "同", "ㄊㄨㄥˋ": "痛", "ㄋㄚˊ": "拿", "ㄋㄚˋ": "納", "ㄋㄜˋ": "訥", "ㄋㄞˇ": "乃", "ㄋㄞˋ": "奈", "ㄋㄟˋ": "內", "ㄋㄠˇ": "腦", "ㄋㄠˊ": "撓", "ㄋㄠˋ": "鬧", "ㄋㄡˋ": "耨", "ㄋㄢˊ": "男", "ㄋㄢˋ": "難", "ㄋㄤˊ": "囊", "ㄋㄥˊ": "能", "ㄋㄧˊ": "泥", "ㄋㄧˋ": "逆", "ㄋㄧㄝˋ": "躡", "ㄋㄧㄠˇ": "鳥", "ㄋㄧㄡˇ": "扭", "ㄋㄧㄡˊ": "牛", "ㄋㄧㄢˊ": "年", "ㄋㄧㄢˋ": "念", "ㄋㄧㄥˊ": "凝", "ㄋㄨˇ": "弩", "ㄋㄨˊ": "駑", "ㄋㄨˋ": "怒", "ㄋㄨㄛˋ": "諾", "ㄋㄨㄢˇ": "暖", "ㄋㄨㄥˊ": "穠", "ㄋㄨㄥˋ": "弄", "ㄋㄩㄝˋ": "虐", "ㄌㄚ": "拉", "ㄌㄚˋ": "辣", "ㄌㄜˋ": "勒", "ㄌㄜ˙": "了", "ㄌㄞˊ": "來", "ㄌㄞˋ": "籟", "ㄌㄟˇ": "壘", "ㄌㄟˊ": "雷", "ㄌㄟˋ": "淚", "ㄌㄠ": "撈", "ㄌㄠˇ": "老", "ㄌㄠˊ": "勞", "ㄌㄠˋ": "烙", "ㄌㄡˊ": "樓", "ㄌㄡˋ": "漏", "ㄌㄢˇ": "覽", "ㄌㄢˊ": "蘭", "ㄌㄢˋ": "爛", "ㄌㄤˇ": "朗", "ㄌㄤˊ": "狼", "ㄌㄤˋ": "浪", "ㄌㄥˇ": "冷", "ㄌㄥˊ": "稜", "ㄌㄧˇ": "里", "ㄌㄧˊ": "離", "ㄌㄧˋ": "力", "ㄌㄧㄝˋ": "裂", "ㄌㄧㄠˇ": "瞭", "ㄌㄧㄠˊ": "聊", "ㄌㄧㄠˋ": "料", "ㄌㄧㄡˇ": "柳", "ㄌㄧㄡˊ": "流", "ㄌㄧㄡˋ": "六", "ㄌㄧㄢˇ": "臉", "ㄌㄧㄢˊ": "連", "ㄌㄧㄢˋ": "鍊", "ㄌㄧㄣˇ": "凜", "ㄌㄧㄣˊ": "臨", "ㄌㄧㄤˇ": "兩", "ㄌㄧㄤˊ": "良", "ㄌㄧㄤˋ": "亮", "ㄌㄧㄥˇ": "領", "ㄌㄧㄥˊ": "靈", "ㄌㄧㄥˋ": "令", "ㄌㄨˇ": "魯", "ㄌㄨˊ": "廬", "ㄌㄨˋ": "路", "ㄌㄨㄛˊ": "羅", "ㄌㄨㄛˋ": "洛", "ㄌㄨㄢˇ": "卵", "ㄌㄨㄢˊ": "鸞", "ㄌㄨㄢˋ": "亂", "ㄌㄨㄣˊ": "倫", "ㄌㄨㄣˋ": "論", "ㄌㄨㄥˇ": "隴", "ㄌㄨㄥˊ": "龍", "ㄌㄩˇ": "旅", "ㄌㄩˊ": "驢", "ㄌㄩˋ": "律", "ㄌㄩㄝˋ": "略", "ㄍㄜ": "歌", "ㄍㄜˊ": "格", "ㄍㄜˋ": "各", "ㄍㄞ": "賅", "ㄍㄞˇ": "改", "ㄍㄞˋ": "蓋", "ㄍㄠ": "高", "ㄍㄠˇ": "槁", "ㄍㄠˋ": "告", "ㄍㄡ": "鉤", "ㄍㄡˇ": "狗", "ㄍㄡˋ": "垢", "ㄍㄢ": "甘", "ㄍㄢˇ": "感", "ㄍㄢˋ": "旰", "ㄍㄣ": "根", "ㄍㄤ": "剛", "ㄍㄥ": "耕", "ㄍㄥˇ": "梗", "ㄍㄨ": "姑", "ㄍㄨˇ": "古", "ㄍㄨˋ": "固", "ㄍㄨㄚ": "瓜", "ㄍㄨㄚˇ": "寡", "ㄍㄨㄚˋ": "掛", "ㄍㄨㄛ": "郭", "ㄍㄨㄛˇ": "果", "ㄍㄨㄛˊ": "國", "ㄍㄨㄛˋ": "過", "ㄍㄨㄞˋ": "怪", "ㄍㄨㄟ": "歸", "ㄍㄨㄟˇ": "鬼", "ㄍㄨㄟˋ": "貴", "ㄍㄨㄢ": "關", "ㄍㄨㄢˇ": "館", "ㄍㄨㄢˋ": "慣", "ㄍㄨㄣˇ": "滾", "ㄍㄨㄤ": "光", "ㄍㄨㄤˇ": "廣", "ㄍㄨㄥ": "工", "ㄍㄨㄥˇ": "拱", "ㄍㄨㄥˋ": "共", "ㄎㄜ": "科", "ㄎㄜˇ": "可", "ㄎㄜˊ": "殼", "ㄎㄜˋ": "克", "ㄎㄞ": "開", "ㄎㄞˇ": "慨", "ㄎㄞˋ": "愾", "ㄎㄠˇ": "考", "ㄎㄡˇ": "口", "ㄎㄡˋ": "扣", "ㄎㄢ": "刊", "ㄎㄢˇ": "砍", "ㄎㄢˋ": "看", "ㄎㄤ": "慷", "ㄎㄤˋ": "抗", "ㄎㄨ": "枯", "ㄎㄨˇ": "苦", "ㄎㄨˋ": "矻", "ㄎㄨㄚ": "夸", "ㄎㄨㄛˋ": "闊", "ㄎㄨㄞˋ": "快", "ㄎㄨㄟ": "窺", "ㄎㄨㄟˇ": "跬", "ㄎㄨㄟˊ": "睽", "ㄎㄨㄟˋ": "愧", "ㄎㄨㄣ": "坤", "ㄎㄨㄣˋ": "困", "ㄎㄨㄤˊ": "狂", "ㄎㄨㄤˋ": "曠", "ㄎㄨㄥ": "空", "ㄎㄨㄥˇ": "孔", "ㄏㄜ": "喝", "ㄏㄜˊ": "河", "ㄏㄜˋ": "賀", "ㄏㄞˇ": "海", "ㄏㄞˊ": "骸", "ㄏㄞˋ": "駭", "ㄏㄟ": "黑", "ㄏㄠˇ": "好", "ㄏㄠˊ": "豪", "ㄏㄠˋ": "浩", "ㄏㄡˇ": "吼", "ㄏㄡˊ": "猴", "ㄏㄡˋ": "後", "ㄏㄢˇ": "罕", "ㄏㄢˊ": "寒", "ㄏㄢˋ": "汗", "ㄏㄣˋ": "恨", "ㄏㄤˊ": "航", "ㄏㄤˋ": "巷", "ㄏㄥˊ": "恆", "ㄏㄥˋ": "橫", "ㄏㄨ": "呼", "ㄏㄨˇ": "虎", "ㄏㄨˊ": "鵠", "ㄏㄨˋ": "戶", "ㄏㄨㄚ": "花", "ㄏㄨㄚˊ": "譁", "ㄏㄨㄚˋ": "化", "ㄏㄨㄛˇ": "火", "ㄏㄨㄛˊ": "活", "ㄏㄨㄛˋ": "禍", "ㄏㄨㄞˊ": "懷", "ㄏㄨㄞˋ": "壞", "ㄏㄨㄟ": "灰", "ㄏㄨㄟˇ": "毀", "ㄏㄨㄟˊ": "回", "ㄏㄨㄟˋ": "會", "ㄏㄨㄢ": "歡", "ㄏㄨㄢˇ": "緩", "ㄏㄨㄢˊ": "環", "ㄏㄨㄢˋ": "換", "ㄏㄨㄣ": "昏", "ㄏㄨㄣˊ": "魂", "ㄏㄨㄣˋ": "混", "ㄏㄨㄤ": "荒", "ㄏㄨㄤˇ": "恍", "ㄏㄨㄤˊ": "黃", "ㄏㄨㄤˋ": "晃", "ㄏㄨㄥ": "烘", "ㄏㄨㄥˊ": "紅", "ㄏㄨㄥˋ": "鬨", "ㄐㄧ": "機", "ㄐㄧˇ": "己", "ㄐㄧˊ": "極", "ㄐㄧˋ": "記", "ㄐㄧㄚ": "家", "ㄐㄧㄚˇ": "甲", "ㄐㄧㄚˊ": "浹", "ㄐㄧㄚˋ": "駕", "ㄐㄧㄝ": "街", "ㄐㄧㄝˇ": "姐", "ㄐㄧㄝˊ": "節", "ㄐㄧㄝˋ": "界", "ㄐㄧㄠ": "交", "ㄐㄧㄠˇ": "腳", "ㄐㄧㄠˊ": "嚼", "ㄐㄧㄠˋ": "叫", "ㄐㄧㄡ": "鳩", "ㄐㄧㄡˇ": "九", "ㄐㄧㄡˋ": "就", "ㄐㄧㄢ": "堅", "ㄐㄧㄢˇ": "簡", "ㄐㄧㄢˋ": "建", "ㄐㄧㄣ": "金", "ㄐㄧㄣˇ": "緊", "ㄐㄧㄣˋ": "進", "ㄐㄧㄤ": "江", "ㄐㄧㄤˋ": "匠", "ㄐㄧㄥ": "京", "ㄐㄧㄥˇ": "警", "ㄐㄧㄥˋ": "靜", "ㄐㄩ": "居", "ㄐㄩˇ": "舉", "ㄐㄩˊ": "橘", "ㄐㄩˋ": "俱", "ㄐㄩㄝˊ": "決", "ㄐㄩㄢ": "涓", "ㄐㄩㄢˇ": "捲", "ㄐㄩㄢˋ": "倦", "ㄐㄩㄣ": "軍", "ㄐㄩㄥˇ": "迥", "ㄑㄧ": "欺", "ㄑㄧˇ": "起", "ㄑㄧˊ": "其", "ㄑㄧˋ": "氣", "ㄑㄧㄝ": "切", "ㄑㄧㄝˇ": "且", "ㄑㄧㄝˋ": "竊", "ㄑㄧㄠ": "敲", "ㄑㄧㄠˇ": "巧", "ㄑㄧㄠˊ": "橋", "ㄑㄧㄠˋ": "竅", "ㄑㄧㄡ": "秋", "ㄑㄧㄡˊ": "求", "ㄑㄧㄢ": "千", "ㄑㄧㄢˇ": "淺", "ㄑㄧㄢˊ": "前", "ㄑㄧㄣ": "嶔", "ㄑㄧㄣˇ": "寢", "ㄑㄧㄣˊ": "琴", "ㄑㄧㄤ": "槍", "ㄑㄧㄤˇ": "搶", "ㄑㄧㄤˊ": "牆", "ㄑㄧㄥ": "輕", "ㄑㄧㄥˇ": "請", "ㄑㄧㄥˊ": "情", "ㄑㄧㄥˋ": "慶", "ㄑㄩ": "區", "ㄑㄩˇ": "取", "ㄑㄩˊ": "渠", "ㄑㄩˋ": "去", "ㄑㄩㄝ": "缺", "ㄑㄩㄝˋ": "雀", "ㄑㄩㄢ": "悛", "ㄑㄩㄢˇ": "犬", "ㄑㄩㄢˊ": "全", "ㄑㄩㄣˊ": "群", "ㄑㄩㄥˊ": "瓊", "ㄒㄧ": "西", "ㄒㄧˇ": "喜", "ㄒㄧˊ": "息", "ㄒㄧˋ": "夕", "ㄒㄧㄚ": "瞎", "ㄒㄧㄚˊ": "暇", "ㄒㄧㄚˋ": "下", "ㄒㄧㄝˇ": "寫", "ㄒㄧㄝˊ": "協", "ㄒㄧㄝˋ": "謝", "ㄒㄧㄠ": "消", "ㄒㄧㄠˇ": "小", "ㄒㄧㄠˊ": "淆", "ㄒㄧㄠˋ": "孝", "ㄒㄧㄡ": "休", "ㄒㄧㄡˇ": "朽", "ㄒㄧㄡˋ": "秀", "ㄒㄧㄢ": "先", "ㄒㄧㄢˇ": "險", "ㄒㄧㄢˊ": "賢", "ㄒㄧㄢˋ": "線", "ㄒㄧㄣ": "心", "ㄒㄧㄣˋ": "信", "ㄒㄧㄤ": "香", "ㄒㄧㄤˇ": "想", "ㄒㄧㄤˊ": "祥", "ㄒㄧㄤˋ": "象", "ㄒㄧㄥ": "星", "ㄒㄧㄥˇ": "醒", "ㄒㄧㄥˊ": "刑", "ㄒㄧㄥˋ": "幸", "ㄒㄩ": "虛", "ㄒㄩˇ": "許", "ㄒㄩˋ": "序", "ㄒㄩㄝ": "靴", "ㄒㄩㄝˇ": "雪", "ㄒㄩㄝˊ": "學", "ㄒㄩㄝˋ": "穴", "ㄒㄩㄢ": "軒", "ㄒㄩㄢˇ": "選", "ㄒㄩㄢˊ": "懸", "ㄒㄩㄢˋ": "泫", "ㄒㄩㄣ": "薰", "ㄒㄩㄣˊ": "循", "ㄒㄩㄣˋ": "徇", "ㄒㄩㄥ": "胸", "ㄒㄩㄥˊ": "雄", "ㄓ": "之", "ㄓˇ": "指", "ㄓˊ": "直", "ㄓˋ": "志", "ㄓㄚˋ": "炸", "ㄓㄜ": "遮", "ㄓㄜˇ": "者", "ㄓㄜˊ": "輒", "ㄓㄜˋ": "蔗", "ㄓㄞ": "摘", "ㄓㄞˇ": "窄", "ㄓㄞˋ": "債", "ㄓㄠ": "招", "ㄓㄠˇ": "找", "ㄓㄠˋ": "照", "ㄓㄡ": "舟", "ㄓㄡˇ": "肘", "ㄓㄡˋ": "紂", "ㄓㄢ": "瞻", "ㄓㄢˇ": "斬", "ㄓㄢˋ": "戰", "ㄓㄣ": "真", "ㄓㄣˇ": "診", "ㄓㄣˋ": "鎮", "ㄓㄤ": "張", "ㄓㄤˇ": "掌", "ㄓㄤˋ": "帳", "ㄓㄥ": "爭", "ㄓㄥˇ": "整", "ㄓㄥˋ": "政", "ㄓㄨ": "珠", "ㄓㄨˇ": "主", "ㄓㄨˊ": "逐", "ㄓㄨˋ": "助", "ㄓㄨㄛ": "桌", "ㄓㄨㄛˊ": "卓", "ㄓㄨㄟ": "錐", "ㄓㄨㄟˋ": "惴", "ㄓㄨㄢ": "專", "ㄓㄨㄢˇ": "轉", "ㄓㄨㄢˋ": "賺", "ㄓㄨㄤ": "裝", "ㄓㄨㄤˋ": "壯", "ㄓㄨㄥ": "忠", "ㄓㄨㄥˇ": "腫", "ㄓㄨㄥˋ": "眾", "ㄔ": "吃", "ㄔˇ": "齒", "ㄔˊ": "池", "ㄔˋ": "赤", "ㄔㄚ": "插", "ㄔㄚˊ": "茶", "ㄔㄚˋ": "岔", "ㄔㄜ": "車", "ㄔㄜˋ": "徹", "ㄔㄞ": "拆", "ㄔㄞˊ": "柴", "ㄔㄠ": "超", "ㄔㄠˊ": "巢", "ㄔㄡ": "抽", "ㄔㄡˊ": "籌", "ㄔㄡˋ": "臭", "ㄔㄢˇ": "產", "ㄔㄢˊ": "蟬", "ㄔㄣˊ": "陳", "ㄔㄣˋ": "趁", "ㄔㄤ": "昌", "ㄔㄤˇ": "場", "ㄔㄤˊ": "常", "ㄔㄤˋ": "唱", "ㄔㄥ": "撐", "ㄔㄥˊ": "城", "ㄔㄥˋ": "秤", "ㄔㄨ": "初", "ㄔㄨˇ": "楚", "ㄔㄨˊ": "除", "ㄔㄨˋ": "觸", "ㄔㄨㄛˋ": "綽", "ㄔㄨㄟ": "吹", "ㄔㄨㄟˊ": "垂", "ㄔㄨㄢ": "川", "ㄔㄨㄢˇ": "喘", "ㄔㄨㄢˊ": "船", "ㄔㄨㄣ": "春", "ㄔㄨㄣˇ": "蠢", "ㄔㄨㄣˊ": "脣", "ㄔㄨㄤ": "窗", "ㄔㄨㄤˊ": "床", "ㄔㄨㄥ": "充", "ㄔㄨㄥˇ": "寵", "ㄔㄨㄥˊ": "崇", "ㄕ": "失", "ㄕˇ": "始", "ㄕˊ": "石", "ㄕˋ": "事", "ㄕㄚ": "殺", "ㄕㄜ": "奢", "ㄕㄜˇ": "捨", "ㄕㄜˊ": "蛇", "ㄕㄜˋ": "社", "ㄕㄠ": "燒", "ㄕㄠˇ": "少", "ㄕㄠˋ": "邵", "ㄕㄡ": "收", "ㄕㄡˇ": "手", "ㄕㄡˊ": "熟", "ㄕㄡˋ": "獸", "ㄕㄢ": "山", "ㄕㄢˋ": "善", "ㄕㄣ": "深", "ㄕㄣˊ": "神", "ㄕㄣˋ": "甚", "ㄕㄤ": "傷", "ㄕㄤˇ": "賞", "ㄕㄤˋ": "上", "ㄕㄥ": "生", "ㄕㄥˊ": "繩", "ㄕㄥˋ": "聖", "ㄕㄨ": "書", "ㄕㄨˇ": "鼠", "ㄕㄨˊ": "熟", "ㄕㄨˋ": "樹", "ㄕㄨㄛ": "說", "ㄕㄨㄛˋ": "碩", "ㄕㄨㄞˋ": "率", "ㄕㄨㄟˇ": "水", "ㄕㄨㄟˊ": "誰", "ㄕㄨㄟˋ": "睡", "ㄕㄨㄣˋ": "順", "ㄕㄨㄤ": "雙", "ㄕㄨㄤˇ": "爽", "ㄖˋ": "日", "ㄖㄜˇ": "惹", "ㄖㄜˋ": "熱", "ㄖㄠˇ": "擾", "ㄖㄠˋ": "繞", "ㄖㄡˊ": "柔", "ㄖㄡˋ": "肉", "ㄖㄢˇ": "染", "ㄖㄢˊ": "然", "ㄖㄣˇ": "忍", "ㄖㄣˊ": "仁", "ㄖㄣˋ": "認", "ㄖㄤˇ": "攘", "ㄖㄤˋ": "讓", "ㄖㄨˇ": "乳", "ㄖㄨˊ": "如", "ㄖㄨˋ": "入", "ㄖㄨㄛˋ": "若", "ㄖㄨㄟˋ": "銳", "ㄖㄨㄢˇ": "阮", "ㄖㄨㄣˋ": "潤", "ㄖㄨㄥˊ": "容", "ㄗ": "孜", "ㄗˇ": "子", "ㄗˋ": "自", "ㄗㄚˊ": "雜", "ㄗㄜˊ": "責", "ㄗㄞ": "災", "ㄗㄞˇ": "宰", "ㄗㄞˋ": "在", "ㄗㄠˇ": "早", "ㄗㄠˊ": "鑿", "ㄗㄠˋ": "造", "ㄗㄡˇ": "走", "ㄗㄤ": "贓", "ㄗㄤˊ": "藏", "ㄗㄥ": "增", "ㄗㄨˇ": "俎", "ㄗㄨˊ": "足", "ㄗㄨㄛˇ": "左", "ㄗㄨㄛˋ": "作", "ㄗㄨㄟˇ": "嘴", "ㄗㄨㄟˋ": "罪", "ㄗㄨㄣ": "尊", "ㄗㄨㄥ": "宗", "ㄗㄨㄥˇ": "總", "ㄗㄨㄥˋ": "縱", "ㄘ": "疵", "ㄘˇ": "此", "ㄘˊ": "詞", "ㄘˋ": "次", "ㄘㄚ": "擦", "ㄘㄜˋ": "測", "ㄘㄞ": "猜", "ㄘㄞˇ": "采", "ㄘㄞˊ": "才", "ㄘㄠ": "操", "ㄘㄠˇ": "草", "ㄘㄠˊ": "曹", "ㄘㄢ": "餐", "ㄘㄢˇ": "慘", "ㄘㄢˊ": "殘", "ㄘㄢˋ": "粲", "ㄘㄣ": "岑", "ㄘㄤ": "倉", "ㄘㄤˊ": "藏", "ㄘㄥˊ": "層", "ㄘㄨ": "粗", "ㄘㄨˋ": "醋", "ㄘㄨㄛ": "蹉", "ㄘㄨㄛˋ": "措", "ㄘㄨㄟ": "摧", "ㄘㄨㄟˋ": "瘁", "ㄘㄨㄢˋ": "竄", "ㄘㄨㄣˊ": "存", "ㄘㄨㄣˋ": "寸", "ㄘㄨㄥ": "聰", "ㄘㄨㄥˊ": "叢", "ㄙ": "思", "ㄙˇ": "死", "ㄙˋ": "四", "ㄙㄚ": "撒", "ㄙㄜˋ": "色", "ㄙㄞ": "腮", "ㄙㄞˋ": "賽", "ㄙㄠ": "搔", "ㄙㄠˇ": "掃", "ㄙㄡ": "搜", "ㄙㄡˇ": "叟", "ㄙㄢ": "三", "ㄙㄢˇ": "傘", "ㄙㄢˋ": "散", "ㄙㄣ": "森", "ㄙㄤ": "桑", "ㄙㄤˋ": "喪", "ㄙㄨˊ": "俗", "ㄙㄨˋ": "素", "ㄙㄨㄛ": "縮", "ㄙㄨㄛˇ": "所", "ㄙㄨㄟˇ": "髓", "ㄙㄨㄟˊ": "隨", "ㄙㄨㄟˋ": "祟", "ㄙㄨㄢˋ": "算", "ㄙㄨㄣ": "孫", "ㄙㄨㄣˇ": "損", "ㄙㄨㄥ": "松", "ㄙㄨㄥˇ": "聳", "ㄙㄨㄥˋ": "送", "ㄚˋ": "亞", "ㄜ": "婀", "ㄜˊ": "鵝", "ㄜˋ": "餓", "ㄞ": "哀", "ㄞˋ": "愛", "ㄠˊ": "鰲", "ㄠˋ": "驁", "ㄡˇ": "偶", "ㄢ": "安", "ㄢˋ": "暗", "ㄣ": "恩", "ㄤˊ": "昂", "ㄦˇ": "耳", "ㄦˊ": "而", "ㄦˋ": "二", "ㄧ": "衣", "ㄧˇ": "椅", "ㄧˊ": "移", "ㄧˋ": "意", "ㄧㄚ": "鴉", "ㄧㄚˇ": "雅", "ㄧㄚˊ": "牙", "ㄧㄚˋ": "揠", "ㄧㄝ": "噎", "ㄧㄝˇ": "野", "ㄧㄝˋ": "夜", "ㄧㄞˊ": "崖", "ㄧㄠ": "腰", "ㄧㄠˇ": "咬", "ㄧㄠˊ": "搖", "ㄧㄠˋ": "藥", "ㄧㄡ": "憂", "ㄧㄡˇ": "有", "ㄧㄡˊ": "由", "ㄧㄡˋ": "右", "ㄧㄢ": "煙", "ㄧㄢˇ": "眼", "ㄧㄢˊ": "言", "ㄧㄢˋ": "驗", "ㄧㄣ": "音", "ㄧㄣˇ": "引", "ㄧㄣˊ": "銀", "ㄧㄣˋ": "印", "ㄧㄤ": "殃", "ㄧㄤˇ": "養", "ㄧㄤˊ": "揚", "ㄧㄤˋ": "樣", "ㄧㄥ": "英", "ㄧㄥˇ": "影", "ㄧㄥˊ": "迎", "ㄧㄥˋ": "硬", "ㄨ": "屋", "ㄨˇ": "五", "ㄨˊ": "無", "ㄨˋ": "物", "ㄨㄚ": "蛙", "ㄨㄚˇ": "瓦", "ㄨㄛˇ": "我", "ㄨㄛˋ": "臥", "ㄨㄞˋ": "外", "ㄨㄟ": "威", "ㄨㄟˇ": "偉", "ㄨㄟˊ": "維", "ㄨㄟˋ": "衛", "ㄨㄢˇ": "晚", "ㄨㄢˊ": "完", "ㄨㄢˋ": "萬", "ㄨㄣ": "溫", "ㄨㄣˇ": "穩", "ㄨㄣˊ": "聞", "ㄨㄣˋ": "問", "ㄨㄤˇ": "往", "ㄨㄤˊ": "亡", "ㄨㄤˋ": "望", "ㄨㄥ": "翁", "ㄨㄥˋ": "甕", "ㄩ": "迂", "ㄩˇ": "雨", "ㄩˊ": "魚", "ㄩˋ": "玉", "ㄩㄝ": "約", "ㄩㄝˋ": "月", "ㄩㄢ": "淵", "ㄩㄢˇ": "遠", "ㄩㄢˊ": "源", "ㄩㄢˋ": "怨", "ㄩㄣˇ": "殞", "ㄩㄣˊ": "雲", "ㄩㄣˋ": "運", "ㄩㄥ": "庸", "ㄩㄥˇ": "勇", "ㄩㄥˋ": "用"};

// 純記憶體成語 → 注音對照表（隨題庫載入自動註冊）
const idiomZhuyinMap = new Map();

// 預錄／雲端合成 MP3 音檔對照表（由 assets/audio/manifest.json 載入）
const AUDIO_MANIFEST_URL = "./assets/audio/manifest.json";
const SPEECH_RATE_STORAGE_KEY = "chtidiom_speech_rate";
const ALLOWED_SPEECH_RATES = [0.8, 1.0];
const idiomAudioMap = new Map();
let audioManifestVersion = "";
let audioManifestPromise = null;
let currentAudio = null;
let activePlaySeq = 0;
let speechControlsBound = false;

export function getSpeechRate() {
  try {
    const raw = Number(window.localStorage?.getItem(SPEECH_RATE_STORAGE_KEY));
    if (ALLOWED_SPEECH_RATES.includes(raw)) return raw;
  } catch {}
  return 1.0;
}

export function formatSpeechRateLabel(rate = getSpeechRate()) {
  const num = Number(rate) || 1.0;
  return `${num.toFixed(1)}×`;
}

export function syncSpeechRateButtons() {
  if (typeof document === "undefined") return;
  const label = formatSpeechRateLabel(getSpeechRate());
  const isSlow = getSpeechRate() < 1.0;
  document.querySelectorAll("[data-speech-rate-toggle]").forEach((btn) => {
    btn.textContent = label;
    btn.setAttribute("title", isSlow ? "目前為慢速 0.8×，點擊切回標準 1.0×" : "目前為標準 1.0×，點擊切換慢速 0.8×");
    btn.setAttribute("aria-label", `語速 ${label}，點擊切換`);
  });
}

export function setSpeechRate(rate) {
  const target = Number(rate) < 0.95 ? 0.8 : 1.0;
  try {
    window.localStorage?.setItem(SPEECH_RATE_STORAGE_KEY, String(target));
  } catch {}
  if (currentAudio) {
    try { currentAudio.playbackRate = target; } catch {}
  }
  syncSpeechRateButtons();
  return target;
}

export function toggleSpeechRate() {
  const next = getSpeechRate() < 0.95 ? 1.0 : 0.8;
  setSpeechRate(next);
  window.showToast?.(next < 1.0 ? "語速已切換為慢速 0.8×" : "語速已切換為標準 1.0×", "info");
  return next;
}

function escapeModalHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function openPronunciationReportModal({ idiom = "", idKey = "", zhuyin = "" } = {}) {
  const cleanIdiom = String(idiom || "").trim();
  if (!cleanIdiom || typeof document === "undefined") return;

  const existing = document.getElementById("pronunciation-report-modal");
  if (existing) existing.remove();

  const audioUrl = lookupIdiomAudioUrl(cleanIdiom) || "";
  const modal = document.createElement("div");
  modal.id = "pronunciation-report-modal";
  modal.className = "fixed inset-0 z-[9999] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4";
  modal.innerHTML = `
    <div class="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-[#DFD2BC] overflow-hidden">
      <div class="flex items-center justify-between px-4 py-3 bg-[#FCF9F3] border-b border-[#EFE6D6]">
        <div class="font-serif font-black text-sm sm:text-base text-indigoInk">
          <i class="fa-solid fa-flag text-amber-600 mr-1.5"></i>回報發音有誤
        </div>
        <button type="button" data-close-pr-modal class="w-7 h-7 rounded-lg bg-stone-100 hover:bg-stone-200 text-inkText font-black cursor-pointer" aria-label="關閉">✕</button>
      </div>
      <div class="p-4 space-y-3 text-xs sm:text-sm">
        <div class="p-3 rounded-xl bg-amber-50/70 border border-amber-200 space-y-1">
          <div class="flex items-center justify-between gap-2">
            <span class="font-serif font-black text-base text-indigoInk">${escapeModalHtml(cleanIdiom)}</span>
            ${idKey ? `<span class="px-2 py-0.5 rounded bg-white border border-amber-200 text-[11px] font-mono text-amber-900">${escapeModalHtml(idKey)}</span>` : ""}
          </div>
          ${zhuyin ? `<div class="text-xs font-bold text-mutedText">注音：${escapeModalHtml(zhuyin)}</div>` : ""}
        </div>
        <label class="block space-y-1">
          <span class="font-bold text-inkText text-xs">補充說明（選填，例如哪個字唸錯、正確讀音）</span>
          <textarea id="pr-report-note" rows="3" maxlength="300" placeholder="例如：「${escapeModalHtml(cleanIdiom.slice(0, 1))}」應讀作…" class="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigoInk/30"></textarea>
        </label>
        <div class="flex items-center justify-end gap-2 pt-1">
          <button type="button" data-close-pr-modal class="px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs font-bold text-inkText cursor-pointer">取消</button>
          <button type="button" id="pr-report-submit" class="px-4 py-2 rounded-xl bg-indigoInk hover:bg-indigoLight text-white text-xs font-black cursor-pointer">送出回報</button>
        </div>
      </div>
    </div>
  `;

  const close = () => modal.remove();
  modal.addEventListener("click", (e) => {
    e.stopPropagation();
    if (e.target === modal || e.target.closest("[data-close-pr-modal]")) close();
  });

  const submitBtn = modal.querySelector("#pr-report-submit");
  submitBtn.onclick = async () => {
    submitBtn.disabled = true;
    submitBtn.textContent = "送出中...";
    const note = String(modal.querySelector("#pr-report-note")?.value || "").trim();
    const payload = {
      type: "pronunciation",
      idiom: cleanIdiom,
      idKey: String(idKey || "").trim(),
      zhuyin: String(zhuyin || "").trim(),
      audioUrl,
      note,
      pageHash: String(window.location?.hash || ""),
      createdAt: new Date().toISOString(),
      timestamp: Date.now()
    };

    try {
      const fb = window.firebase;
      if (fb?.apps?.length && fb.database) {
        await fb.database().ref("feedback").push(payload);
      } else {
        throw new Error("firebase unavailable");
      }
      window.showToast?.("已收到發音回報，謝謝你！", "success");
      close();
    } catch (err) {
      console.warn("[Speech] 發音回報寫入失敗:", err);
      window.showToast?.("回報送出失敗，請稍後再試", "warn");
      submitBtn.disabled = false;
      submitBtn.textContent = "送出回報";
    }
  };

  document.body.appendChild(modal);
}

function initSpeechControlsDelegation() {
  if (speechControlsBound || typeof document === "undefined") return;
  speechControlsBound = true;
  document.addEventListener(
    "click",
    (e) => {
      const rateBtn = e.target?.closest?.("[data-speech-rate-toggle]");
      if (rateBtn) {
        e.preventDefault();
        e.stopPropagation();
        toggleSpeechRate();
        return;
      }
      const reportBtn = e.target?.closest?.("[data-report-pronunciation]");
      if (reportBtn) {
        e.preventDefault();
        e.stopPropagation();
        openPronunciationReportModal({
          idiom: reportBtn.getAttribute("data-idiom") || "",
          idKey: reportBtn.getAttribute("data-id-key") || "",
          zhuyin: reportBtn.getAttribute("data-zhuyin") || ""
        });
      }
    },
    true
  );
}

function ensureAudioManifestLoaded() {
  if (audioManifestPromise) return audioManifestPromise;
  if (typeof window === "undefined" || typeof fetch !== "function") {
    return Promise.resolve();
  }
  audioManifestPromise = fetch(AUDIO_MANIFEST_URL, { cache: "no-cache" })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data || typeof data !== "object" || !data.items) return;
      audioManifestVersion = String(data.version || "").trim();
      Object.entries(data.items).forEach(([idiom, url]) => {
        const k = String(idiom || "").trim();
        const v = String(url || "").trim();
        if (k && v) idiomAudioMap.set(k, v);
      });
    })
    .catch(() => {
      // 清單不存在或離線時靜默退回瀏覽器語音
    });
  return audioManifestPromise;
}

if (typeof window !== "undefined") {
  ensureAudioManifestLoaded();
  initSpeechControlsDelegation();
}

export function stopAllSpeech() {
  activePlaySeq += 1;
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.currentTime = 0;
    } catch {}
    currentAudio = null;
  }
  try { window.speechSynthesis?.cancel(); } catch {}
}

export function lookupIdiomAudioUrl(idiom) {
  const rel = idiomAudioMap.get(String(idiom || "").trim());
  if (!rel) return "";
  const sep = rel.includes("?") ? "&" : "?";
  return audioManifestVersion ? `${rel}${sep}v=${encodeURIComponent(audioManifestVersion)}` : rel;
}

export function registerIdiomZhuyinBank(items = []) {
  if (!Array.isArray(items)) return;
  items.forEach((it) => {
    const idiom = String(it?.Cidioms || "").trim();
    const zy = String(it?.["注音"] || "").trim();
    if (idiom && zy) {
      idiomZhuyinMap.set(idiom, zy);
    }
  });
}

export function lookupIdiomZhuyin(idiom) {
  return idiomZhuyinMap.get(String(idiom || "").trim()) || "";
}

function normalizeSyllable(raw) {
  let s = String(raw || "").trim();
  if (!s) return "";
  if (s === "ㄧㄧˋ") return "ㄧˋ";
  if (s.endsWith("˙")) s = "˙" + s.slice(0, -1);
  return s;
}

/**
 * 將「注音字串」轉換為台灣國語 TTS 專用的無破音字同音序列
 * 例如：「ㄧ　ㄌㄧㄠˇ　ㄅㄞˇ　ㄌㄧㄠˇ」→「衣瞭百瞭」
 */
export function zhuyinToSpeakableText(zhuyinStr, originalText = "") {
  const raw = String(zhuyinStr || "").trim();
  if (!raw) return String(originalText || "").trim();

  const segments = raw.split(/[，,]/);
  const origChars = [...String(originalText || "").replace(/[，,、。！？\s]/g, "")];
  let charCursor = 0;

  const outSegs = segments.map((seg) => {
    const syls = seg
      .trim()
      .split(/[\s　]+/)
      .map(normalizeSyllable)
      .filter(Boolean);

    return syls
      .map((sy, idx) => {
        const origCh = origChars[charCursor++] || "";
        const nextSy = syls[idx + 1] || "";

        if (sy === "ㄅㄨˊ") {
          return nextSy.includes("ˋ") ? "不" : "補";
        }
        if (sy === "ㄧ") return "衣";
        if (sy === "ㄧˊ") return nextSy.includes("ˋ") && origCh === "一" ? "一" : "移";
        if (sy === "ㄧˋ") return "意";

        const mapped = ZHUYIN_TO_TTS_CHAR[sy];
        if (mapped) return mapped;
        return origCh || "";
      })
      .join("");
  });

  const result = outSegs.filter(Boolean).join("，");
  return result || String(originalText || "").trim();
}

/**
 * 依據文字與（可選）注音／目標成語，產出給 Web Speech API 朗讀的精準文字
 */
export function prepareSpeechText(text, options = {}) {
  const clean = String(text || "").trim();
  if (!clean) return "";

  const directZhuyin = String(options.zhuyin || "").trim();
  const targetIdiom = String(options.idiom || "").trim();

  if (directZhuyin && (!targetIdiom || clean === targetIdiom)) {
    return zhuyinToSpeakableText(directZhuyin, clean);
  }

  const exactZy = lookupIdiomZhuyin(clean);
  if (exactZy) {
    return zhuyinToSpeakableText(exactZy, clean);
  }

  if (targetIdiom && clean.includes(targetIdiom)) {
    const zy = directZhuyin || lookupIdiomZhuyin(targetIdiom);
    if (zy) {
      const spokenIdiom = zhuyinToSpeakableText(zy, targetIdiom);
      return clean.split(targetIdiom).join(spokenIdiom);
    }
  }

  if (clean.length > 4 && idiomZhuyinMap.size > 0) {
    let replaced = clean;
    let hits = 0;
    for (const [idiom, zy] of idiomZhuyinMap.entries()) {
      if (idiom.length >= 4 && replaced.includes(idiom)) {
        replaced = replaced.split(idiom).join(zhuyinToSpeakableText(zy, idiom));
        hits += 1;
        if (hits >= 3) break;
      }
    }
    return replaced;
  }

  return clean;
}

function speakWithBrowserTTS(clean, opts) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return;
  }

  const reqRate = Number(opts.rate);
  const rate = Number.isFinite(reqRate) && reqRate > 0 ? reqRate : getSpeechRate();
  const speakable = prepareSpeechText(clean, opts);

  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(speakable);
    utter.lang = "zh-TW";
    utter.rate = rate;
    const voices = window.speechSynthesis.getVoices?.() || [];
    const twVoice =
      voices.find((v) => /zh[-_]?TW/i.test(v.lang)) ||
      voices.find((v) => /zh/i.test(v.lang));
    if (twVoice) utter.voice = twVoice;
    window.speechSynthesis.speak(utter);
  } catch (err) {
    console.warn("[Speech] 朗讀失敗:", err);
  }
}

/**
 * 台灣國語語音朗讀工具（優先播放標準 MP3 音檔，無音檔或失敗時自動退回瀏覽器語音）
 * 相容舊簽名 speakZhTW(text, rate) 與新簽名 speakZhTW(text, { zhuyin, idiom, rate })
 */
export function speakZhTW(text, optionsOrRate = 0.88) {
  const clean = String(text || "").trim();
  if (!clean) return;

  const opts = typeof optionsOrRate === "object" && optionsOrRate !== null
    ? optionsOrRate
    : { rate: Number(optionsOrRate) || 0.88 };

  if (isGlobalMuted()) {
    stopAllSpeech();
    if (!opts.silentIfMuted) {
      notifyMutedSpeechAttempt();
    }
    return;
  }

  stopAllSpeech();
  const playSeq = activePlaySeq;

  const targetIdiom = String(opts.idiom || "").trim();
  const audioKey = (!targetIdiom || clean === targetIdiom) ? clean : "";
  const audioUrl = audioKey ? lookupIdiomAudioUrl(audioKey) : "";

  if (audioUrl && typeof Audio !== "undefined") {
    try {
      const audio = new Audio(audioUrl);
      const reqRate = Number(opts.rate);
      const effectiveRate = Number.isFinite(reqRate) && reqRate > 0 && reqRate !== 0.88
        ? reqRate
        : getSpeechRate();
      audio.playbackRate = Math.min(1.5, Math.max(0.6, effectiveRate));
      currentAudio = audio;
      audio.onended = () => {
        if (currentAudio === audio) currentAudio = null;
      };
      audio.onerror = () => {
        if (playSeq !== activePlaySeq) return;
        if (currentAudio === audio) currentAudio = null;
        speakWithBrowserTTS(clean, opts);
      };
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {
          if (playSeq !== activePlaySeq) return;
          if (currentAudio === audio) currentAudio = null;
          speakWithBrowserTTS(clean, opts);
        });
      }
      return;
    } catch {
      currentAudio = null;
    }
  }

  speakWithBrowserTTS(clean, opts);
}
