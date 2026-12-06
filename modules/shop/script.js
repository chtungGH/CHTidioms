// modules/shop/script.js
// 商城與付費方案模組（依需求目前於 router.js 設為 showInNav: false 隱藏，未來隨時可一鍵開啟）

import { LINE_SUPPORT_ID, LINE_SUPPORT_URL } from "../../assets/js/firebaseConfig.js";
import { openUpgradeGate } from "../../assets/js/accessGate.js";

export default {
  id: "shop",

  init: async function (container) {
    container.innerHTML = `
      <div class="space-y-6 animate-fade-in">
        <div class="academy-card p-6 sm:p-8 text-center space-y-3">
          <h1 class="font-serif text-2xl sm:text-3xl font-black text-indigoInk">成語文豪學院・正式授權方案</h1>
          <p class="text-sm text-mutedText max-w-xl mx-auto">
            如需開通完整成語題庫與雲端多裝置同步序號，歡迎聯繫官方 LINE 客服洽詢。
          </p>
          <div class="flex flex-wrap justify-center gap-3 pt-2">
            <button type="button" id="shop-login-btn" class="px-6 py-3 rounded-xl bg-indigoInk hover:bg-indigoLight text-white font-black text-sm cursor-pointer">
              我已有序號・立即輸入開通
            </button>
            <a href="${LINE_SUPPORT_URL}" target="_blank" rel="noopener noreferrer" class="px-6 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-black text-sm">
              <i class="fa-brands fa-line mr-1"></i> 聯繫 LINE 客服 ${LINE_SUPPORT_ID}
            </a>
          </div>
        </div>
      </div>
    `;

    container.querySelector("#shop-login-btn").onclick = () => openUpgradeGate();
  },

  destroy: function () {}
};
