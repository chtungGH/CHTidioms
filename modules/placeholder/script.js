// modules/placeholder/script.js
// 測驗大廳預留擴充模組（插槽 7、插槽 8），日後可直接於 router.js 替換為獨立正式模組

import { escapeHtml } from "../../assets/js/firebaseConfig.js";

export default {
  id: "placeholder",

  init: async function (container, context = {}) {
    const meta = context?.moduleConfig?.slotMeta || {
      num: "",
      title: "新單元籌備中",
      desc: "此學習功能正在積極準備中，敬請期待！"
    };

    container.innerHTML = `
      <div class="space-y-4 animate-fade-in">
        <div class="academy-card p-4 flex items-center justify-between">
          <button type="button" id="ph-back-btn" class="px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-xs font-bold text-inkText cursor-pointer">
            <i class="fa-solid fa-arrow-left mr-1"></i> 返回測驗大廳
          </button>
          <span class="px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">敬請期待</span>
        </div>

        <div class="academy-card p-10 text-center space-y-4 max-w-2xl mx-auto">
          <div class="w-16 h-16 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center text-3xl mx-auto">
            <i class="fa-solid fa-compass-drafting"></i>
          </div>
          <h2 class="font-serif text-2xl font-black text-indigoInk">${escapeHtml(meta.title)}</h2>
          <p class="text-sm text-mutedText leading-relaxed">${escapeHtml(meta.desc)}</p>
          <button type="button" id="ph-return-btn" class="px-6 py-2.5 rounded-xl bg-indigoInk hover:bg-indigoLight text-white font-bold text-sm cursor-pointer">
            先去體驗其他學習單元
          </button>
        </div>
      </div>
    `;

    container.querySelector("#ph-back-btn").onclick = () => { window.location.hash = "lobby"; };
    container.querySelector("#ph-return-btn").onclick = () => { window.location.hash = "lobby"; };
  },

  destroy: function () {}
};
