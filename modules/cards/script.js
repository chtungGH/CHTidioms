// modules/cards/script.js
// 獨立分頁：卡牌圖鑑（分系列主題卡包定價＋五連抽 9 折＋重複卡保留交換／30% 回收＋Cache Storage 圖片快取）

import {
  DB_PATHS,
  escapeHtml,
  getFirebaseDb
} from "../../assets/js/firebaseConfig.js";
import { fetchVersionedData } from "../../assets/js/localCache.js";
import { getHeroBannerUrl } from "../../assets/js/themes.js?v=20261208g";
import {
  getCachedGroupsFeatureState,
  getActiveGroupIdForCurrentUser,
  loadGroupSnapshot,
  updateMemberWishlist
} from "../../assets/js/groupStore.js?v=20261208g4";
import {
  ANY_SAME_RARITY_ID,
  sendDirectCardGift,
  createTradeOffer
} from "../../assets/js/groupTrade.js?v=20261208g5";

const CARD_IMAGE_CACHE_NAME = "chtidiom-owned-card-images-v1";
const resolvedBlobMap = new Map();

function normalizeCardImageUrl(rawUrl) {
  const url = String(rawUrl || "").trim();
  if (!url) return "";
  // 將 github.com/.../raw/... 轉為直連 CDN (raw.githubusercontent.com)，省去 302 轉址並解決 Cache Storage fetch 的 CORS 阻擋
  const m = url.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/raw\/(.+)$/i);
  if (m) {
    return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
  }
  return url;
}

const FALLBACK_CARDS_META = {
  A01: { id: "A01", category: "典藏系列", name: "文豪・青龍書生", rarity: "SSR", imageUrl: "", description: "文豪學院專屬典藏角色卡。" },
  A02: { id: "A02", category: "典藏系列", name: "文豪・朱雀詞客", rarity: "SR", imageUrl: "", description: "文豪學院專屬典藏角色卡。" },
  A03: { id: "A03", category: "典藏系列", name: "文豪・白虎策士", rarity: "R", imageUrl: "", description: "文豪學院專屬典藏角色卡。" },
  A04: { id: "A04", category: "典藏系列", name: "文豪・玄武學士", rarity: "N", imageUrl: "", description: "文豪學院專屬典藏角色卡。" }
};

const DEFAULT_CARD_PACKS = [
  { id: "PACK_1", category: "小吃", name: "台灣小吃入門包", cost: 50, order: 1, badge: "入門", active: true, note: "台灣經典小吃系列" },
  { id: "PACK_2", category: "甜點", name: "夢幻甜點入門包", cost: 50, order: 2, badge: "入門", active: true, note: "美味甜點系列" },
  { id: "PACK_3", category: "建築", name: "世界建築經典包", cost: 80, order: 3, badge: "經典", active: true, note: "世界地標建築系列" },
  { id: "PACK_4", category: "生肖", name: "十二生肖經典包", cost: 80, order: 4, badge: "經典", active: true, note: "生肖守護靈系列" },
  { id: "PACK_5", category: "星座", name: "璀璨星座進階包", cost: 120, order: 5, badge: "進階", active: true, note: "黃道星座系列" },
  { id: "PACK_6", category: "太空", name: "星際太空進階包", cost: 120, order: 6, badge: "進階", active: true, note: "宇宙探索系列" },
  { id: "PACK_7", category: "神獸", name: "上古神獸傳說包", cost: 200, order: 7, badge: "傳說", active: true, note: "稀有上古神獸系列" }
];

function rarityStyle(rarity) {
  const r = String(rarity || "N").toUpperCase();
  if (r === "SSR") return { badge: "bg-amber-400 text-indigoInk", card: "from-amber-400 via-orange-500 to-rose-600" };
  if (r === "SR") return { badge: "bg-purple-200 text-purple-900", card: "from-indigo-500 to-purple-700" };
  if (r === "R") return { badge: "bg-sky-200 text-sky-900", card: "from-sky-500 to-blue-700" };
  return { badge: "bg-stone-200 text-stone-800", card: "from-slate-500 to-slate-700" };
}

async function hydrateCardImages(urls = []) {
  if (typeof window === "undefined" || !("caches" in window)) return;
  const targets = [...new Set(urls.filter((u) => u && !resolvedBlobMap.has(u)))];
  if (targets.length === 0) return;
  try {
    const cache = await caches.open(CARD_IMAGE_CACHE_NAME);
    await Promise.all(targets.map(async (url) => {
      const hit = await cache.match(url);
      if (hit && hit.ok) {
        const blob = await hit.blob();
        if (blob.size > 0) resolvedBlobMap.set(url, URL.createObjectURL(blob));
      }
    }));
  } catch {}
}

async function cacheCardImages(urls = []) {
  if (typeof window === "undefined" || !("caches" in window)) return;
  const targets = [...new Set(urls.filter(Boolean))];
  if (targets.length === 0) return;
  try {
    const cache = await caches.open(CARD_IMAGE_CACHE_NAME);
    await Promise.all(targets.map(async (url) => {
      if (!(await cache.match(url))) {
        const res = await fetch(url).catch(() => null);
        if (res && res.ok) await cache.put(url, res.clone());
      }
    }));
  } catch {}
}

export default {
  id: "cards",

  init: async function (container) {
    const db = getFirebaseDb();
    const store = window.UserStore;

    let cardsMeta = {};
    let cardPacks = [];
    let activePackCategory = "";
    let groupEnabledForCards = false;
    let activeGroupIdForCards = "";
    let activeGroupSnapForCards = null;
    let myGroupWishlist = [];

    const syncGroupContextForCards = async () => {
      try {
        groupEnabledForCards = Boolean(getCachedGroupsFeatureState().enabled);
        if (!groupEnabledForCards) {
          activeGroupIdForCards = "";
          activeGroupSnapForCards = null;
          myGroupWishlist = [];
          return;
        }
        activeGroupIdForCards = await getActiveGroupIdForCurrentUser(db);
        if (!activeGroupIdForCards) {
          activeGroupSnapForCards = null;
          myGroupWishlist = [];
          return;
        }
        const grp = await loadGroupSnapshot(activeGroupIdForCards, db);
        activeGroupSnapForCards = grp || null;
        const uid = String(store?.getState?.()?.userId || "50TEST").trim().toUpperCase();
        const wl = grp?.members?.[uid]?.wishlist;
        myGroupWishlist = Array.isArray(wl) ? [...wl] : [];
      } catch {
        activeGroupIdForCards = "";
        activeGroupSnapForCards = null;
        myGroupWishlist = [];
      }
    };

    const openQuickTradeModal = (offerCard) => {
      if (!offerCard) return;
      if (!activeGroupIdForCards || !activeGroupSnapForCards) {
        window.showToast?.("請先前往「共學小組」加入小組，就能把重複卡直接送給隊友或上架交換喔！", "info");
        return;
      }
      const uid = String(store?.getState?.()?.userId || "50TEST").trim().toUpperCase();
      const userCards = store?.getState?.()?.profile?.cards || {};
      const cnt = Number(userCards[offerCard.id] || 0);
      if (cnt < 2) {
        window.showToast?.(`「${offerCard.name}」目前只有 ${cnt} 張，至少須持有 2 張以上才能送人或交換！`, "warn");
        return;
      }

      document.getElementById("cht-card-trade-modal")?.remove();
      const teammates = Object.values(activeGroupSnapForCards.members || {})
        .filter((m) => m.uid !== uid)
        .sort((a, b) => {
          const aw = Array.isArray(a.wishlist) && a.wishlist.includes(offerCard.id) ? 1 : 0;
          const bw = Array.isArray(b.wishlist) && b.wishlist.includes(offerCard.id) ? 1 : 0;
          return bw - aw;
        });

      const allOtherCards = Object.values(cardsMeta)
        .filter((c) => c.id !== offerCard.id)
        .sort((a, b) => Number(userCards[a.id] || 0) - Number(userCards[b.id] || 0));

      const modal = document.createElement("div");
      modal.id = "cht-card-trade-modal";
      modal.className = "fixed inset-0 z-[130] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in";
      modal.innerHTML = `
        <div class="w-full max-w-md bg-[#FFFDF9] rounded-3xl border-2 border-amber-300 shadow-2xl p-5 sm:p-6 space-y-4">
          <div class="flex items-start justify-between gap-2">
            <div>
              <span class="px-2 py-0.5 rounded-md text-[11px] font-black bg-amber-100 text-amber-950">${escapeHtml(offerCard.category || "精選")}系列・目前持有 ×${cnt}</span>
              <h3 class="font-serif font-black text-lg text-indigoInk mt-1">${escapeHtml(offerCard.name)} — 送人或交換</h3>
              <p class="text-[11px] text-mutedText mt-0.5">送出或交換 1 張後，圖鑑仍會安全保留 ${cnt - 1} 張！</p>
            </div>
            <button type="button" id="qtr-close" class="w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 text-mutedText flex items-center justify-center cursor-pointer">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <!-- 方式一：🎁 直接送出 1 張給隊友 -->
          <div class="rounded-2xl bg-emerald-50/75 border-2 border-emerald-300 p-4 space-y-2.5">
            <div class="font-serif font-black text-sm text-emerald-900">🎁 方式一：直接免費送給同組隊友 1 張</div>
            ${teammates.length === 0 ? `
              <p class="text-xs text-mutedText font-bold">目前小組內尚無其他隊友可贈送。</p>
            ` : `
              <div class="flex gap-2">
                <select id="qtr-gift-target" class="flex-1 px-3 py-2 rounded-xl border border-emerald-300 text-xs font-bold bg-white">
                  ${teammates.map((m) => {
                    const wished = Array.isArray(m.wishlist) && m.wishlist.includes(offerCard.id);
                    return `<option value="${escapeHtml(m.uid)}" data-name="${escapeHtml(m.name || m.uid)}">${escapeHtml(m.name || m.uid)}${wished ? "（🌟 他正在許願這張！）" : ""}</option>`;
                  }).join("")}
                </select>
                <button type="button" id="qtr-gift-submit" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black btn-storybook cursor-pointer shrink-0">
                  🎁 直接送出
                </button>
              </div>
            `}
          </div>

          <!-- 方式二：🤝 上架到交換掛單牆 -->
          <div class="rounded-2xl bg-[#FAF6EE] border border-[#E5D9C4] p-4 space-y-2.5">
            <div class="font-serif font-black text-sm text-indigoInk">🤝 方式二：上架到小組交易板交換</div>
            <label class="block text-xs font-bold text-mutedText space-y-1">
              <span>想換取哪一張卡牌？</span>
              <select id="qtr-want-sel" class="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs font-bold bg-white text-indigoInk">
                <option value="${ANY_SAME_RARITY_ID}">✨ 任一張重複卡（不指定，最快成交！）</option>
                ${allOtherCards.map((c) => {
                  const own = Number(userCards[c.id] || 0);
                  return `<option value="${escapeHtml(c.id)}">[${escapeHtml(c.category)}] ${escapeHtml(c.name)}${own === 0 ? "（我缺這張!）" : `（已有×${own}）`}</option>`;
                }).join("")}
              </select>
            </label>
            <button type="button" id="qtr-submit" class="w-full py-2 rounded-xl bg-cinnabar hover:bg-cinnabarHover text-white text-xs sm:text-sm font-black btn-storybook cursor-pointer">
              🤝 確認上架交換
            </button>
          </div>
        </div>
      `;

      modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.remove();
      });
      modal.querySelector("#qtr-close").onclick = () => modal.remove();

      modal.querySelector("#qtr-gift-submit")?.addEventListener("click", async () => {
        const sel = modal.querySelector("#qtr-gift-target");
        const tUid = sel?.value || "";
        const tName = sel?.selectedOptions?.[0]?.getAttribute("data-name") || tUid;
        try {
          await sendDirectCardGift(activeGroupIdForCards, {
            card: offerCard,
            targetUid: tUid,
            targetName: tName,
            allGifts: activeGroupSnapForCards?.gifts || {}
          }, db);
          modal.remove();
          window.SoundFX?.playVictory?.();
          window.showToast?.(`🎁 已直接送出 1 張「${offerCard.name}」給「${tName}」！`, "success");
          await renderCardCatalog();
        } catch (err) {
          window.showToast?.(err?.message || "送卡失敗", "warn");
        }
      });

      modal.querySelector("#qtr-submit").onclick = async () => {
        const wantId = modal.querySelector("#qtr-want-sel")?.value || ANY_SAME_RARITY_ID;
        try {
          await createTradeOffer(activeGroupIdForCards, {
            offerCard,
            wantCard: wantId === ANY_SAME_RARITY_ID ? null : cardsMeta[wantId]
          }, db);
          modal.remove();
          window.SoundFX?.playCorrect?.();
          window.showToast?.(`🤝 已將「${offerCard.name}」上架至小組卡牌互助中心！`, "success");
          await renderCardCatalog();
        } catch (err) {
          window.showToast?.(err?.message || "上架交換失敗", "warn");
        }
      };

      document.body.appendChild(modal);
    };

    const toggleCardWishlist = async (card) => {
      if (!card) return;
      if (!activeGroupIdForCards) {
        window.showToast?.("請先前往「共學小組」加入小組，就能把缺卡加入全組許願池喔！", "info");
        return;
      }
      const already = myGroupWishlist.includes(card.id);
      if (!already && myGroupWishlist.length >= 3) {
        window.showToast?.("許願池最多可許願 3 張缺卡，請先取消其中 1 張再許願喔！", "warn");
        return;
      }
      const next = already
        ? myGroupWishlist.filter((id) => id !== card.id)
        : [...myGroupWishlist, card.id];
      try {
        myGroupWishlist = await updateMemberWishlist(activeGroupIdForCards, next, db);
        window.SoundFX?.playTap?.();
        window.showToast?.(
          already ? `已從小組許願池移除「${card.name}」` : `🌟 已將「${card.name}」加入小組缺卡許願池（${myGroupWishlist.length}/3）！`,
          already ? "info" : "success"
        );
        await renderCardCatalog();
      } catch (err) {
        window.showToast?.(err?.message || "更新許願池失敗", "warn");
      }
    };

    container.innerHTML = `
      <div class="space-y-6 animate-fade-in">
        <!-- 統一高度主橫幅（卡牌圖鑑；支援繪本書院／青瓷雅韻即時切換） -->
        <section class="hero-banner-wrap relative overflow-hidden rounded-[26px] border-[1.5px] border-[#E2D5BE] bg-[#FBF6EC] min-h-[256px] sm:h-[296px]">
          <img data-hero-page="cards" src="${getHeroBannerUrl("cards")}" alt="卡牌圖鑑插畫" class="hero-banner-art absolute inset-0 w-full h-full object-cover pointer-events-none" style="object-position: right 36%;" />
          <div class="hero-banner-scrim absolute inset-0 pointer-events-none" style="background: linear-gradient(90deg, rgba(251,246,236,0.96) 0%, rgba(251,246,236,0.89) 44%, rgba(251,246,236,0.16) 68%, rgba(251,246,236,0) 100%);"></div>
          <div class="relative z-10 h-full flex flex-col justify-center p-6 sm:px-9 sm:py-7 max-w-2xl">
            <div class="flex items-center gap-2 mb-2.5">
              <span class="seal-stamp text-xs px-2.5 py-0.5">七大主題典藏</span>
              <span class="ui-caption font-bold text-mutedText">五連抽享 9 折・重複卡可回收換點</span>
            </div>
            <h1 class="font-serif text-2xl sm:text-3xl font-black text-indigoInk leading-snug tracking-wide">
              卡牌圖鑑 ＆ 典藏召喚
            </h1>
            <p class="ui-desc text-mutedText mt-2 max-w-lg leading-relaxed">
              用測驗與遊戲累積的文豪點數召喚專屬收藏卡！從台灣小吃、夢幻甜點到上古神獸，打造你的成語典藏卡冊。
            </p>
          </div>
        </section>

        <!-- 分系列抽卡舞台 -->
        <div class="rounded-3xl p-5 sm:p-7 bg-gradient-to-br from-indigoInk via-indigoLight to-[#1A2B3E] text-white shadow-academy space-y-5 border border-[#E2D5BE]/30">
          <div class="text-center space-y-1.5">
            <h2 class="font-serif ui-section-title font-black text-amber-300">選擇主題卡包，召喚專屬收藏卡</h2>
            <p class="ui-desc text-indigo-100">
              不同主題系列各有專屬點數定價，五連抽享 <strong id="g-five-disc-label" class="text-amber-300">9 折</strong> 優惠；重複獲得的卡牌會累計張數，持有 2 張以上可回收換回 <strong id="g-refund-pct-label" class="text-emerald-300">30%</strong> 點數！
            </p>
          </div>

          <!-- 卡包選擇列 -->
          <div id="g-packs-grid" class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 text-left"></div>

          <!-- 當前選中卡包摘要＋開箱展示區 -->
          <div class="rounded-2xl bg-white/10 border border-white/15 p-4 sm:p-5 space-y-4 text-center">
            <div id="g-active-pack-bar" class="flex flex-wrap items-center justify-center gap-2 text-xs sm:text-sm font-bold text-amber-200"></div>

            <div id="g-gacha-result" class="min-h-[220px] flex items-center justify-center">
              <div class="w-40 sm:w-44 aspect-[2/3] rounded-2xl border-2 border-dashed border-amber-300/60 bg-white/5 flex flex-col items-center justify-center p-4 shadow-inner">
                <i class="fa-solid fa-scroll text-3xl text-amber-300/70 mb-3"></i>
                <p class="text-xs font-bold text-amber-200">文豪收藏卡</p>
                <p class="text-[11px] text-indigo-200 mt-1">請先挑選上方卡包再點擊召喚</p>
              </div>
            </div>

            <div class="flex flex-wrap justify-center gap-3">
              <button type="button" id="g-pull-1" class="px-6 py-3 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-indigoInk font-black ui-control shadow-lg cursor-pointer btn-storybook">
                <i class="fa-solid fa-wand-sparkles mr-1"></i> 單抽（<span id="g-pull-1-cost">50</span> 點）
              </button>
              <button type="button" id="g-pull-5" class="px-6 py-3 rounded-2xl bg-cinnabar hover:bg-cinnabarHover text-white font-black ui-control shadow-lg border border-amber-300/40 cursor-pointer btn-storybook">
                <i class="fa-solid fa-fire mr-1"></i> 五連抽 9 折（<span id="g-pull-5-cost">225</span> 點 <span id="g-pull-5-orig" class="text-[11px] line-through opacity-75 ml-0.5">250</span>）
              </button>
            </div>
          </div>
        </div>

        <!-- 卡冊清單 -->
        <div class="academy-card p-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 class="font-serif font-black ui-section-title text-indigoInk">
                我的卡牌收藏圖鑑（已收集 <span id="g-owned-unique">0</span> / <span id="g-total-catalog">0</span> 種）
              </h2>
              <p class="ui-desc text-mutedText mt-0.5">重複獲得的卡牌會累計張數；持有 2 張以上可點擊「♻️ 回收」換回部分點數（每款至少保留 1 張）。</p>
            </div>
            <select id="g-card-cat-filter" class="bg-paper border border-stone-300 rounded-xl px-3 py-1.5 text-xs font-bold text-inkText cursor-pointer">
              <option value="ALL">全部系列</option>
            </select>
          </div>
          <div id="g-cards-grid" class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5"></div>
        </div>
      </div>
    `;

    const loadCardsCatalog = async () => {
      if (db) {
        try {
          const raw = await fetchVersionedData(db, {
            cacheKey: "cards_meta_v1",
            versionKey: "cards",
            fetcher: async () => {
              const snap = await db.ref(DB_PATHS.CARDS_META).once("value");
              return snap.exists() && snap.val() ? snap.val() : null;
            }
          });
          if (raw && typeof raw === "object") {
            const out = {};
            Object.entries(raw).forEach(([k, v]) => {
              if (!v || typeof v !== "object") return;
              out[k] = {
                id: v.id || k,
                category: v.category || "未分類",
                name: v.name || v.cardname || k,
                rarity: String(v.rarity || "N").toUpperCase(),
                imageUrl: normalizeCardImageUrl(v.imageUrl || ""),
                description: v.description || ""
              };
            });
            if (Object.keys(out).length > 0) {
              cardsMeta = out;
              return;
            }
          }
        } catch {}
      }
      cardsMeta = { ...FALLBACK_CARDS_META };
    };

    const loadCardPacks = async () => {
      let remotePacks = [];
      if (db) {
        try {
          const rawPacks = await fetchVersionedData(db, {
            cacheKey: "card_packs_v1",
            versionKey: "card_packs",
            fetcher: async () => {
              const snap = await db.ref(DB_PATHS.CARD_PACKS).once("value");
              return snap.exists() && snap.val() ? snap.val() : null;
            }
          });
          if (rawPacks && typeof rawPacks === "object") {
            remotePacks = Object.entries(rawPacks)
              .map(([k, v], idx) => ({
                id: v.id || k,
                category: String(v.category || "").trim(),
                name: String(v.name || `${v.category || k}卡包`).trim(),
                cost: Math.max(1, Math.floor(Number(v.cost || 50) || 50)),
                order: Number(v.order || (idx + 1)) || (idx + 1),
                badge: String(v.badge || "").trim(),
                active: v.active !== false,
                note: String(v.note || "").trim()
              }))
              .filter((p) => p.category && p.active);
          }
        } catch {}
      }

      const defaultCost = Math.max(1, Math.floor(store?.getRule?.("gacha_pack_cost", 50) ?? 50));
      const baseList = remotePacks.length > 0 ? remotePacks : DEFAULT_CARD_PACKS.map((p) => ({ ...p }));
      const byCat = new Map(baseList.map((p) => [p.category, p]));

      const cardCats = [...new Set(Object.values(cardsMeta).map((c) => c.category).filter(Boolean))];
      const merged = [];
      cardCats.forEach((cat, i) => {
        if (byCat.has(cat)) {
          merged.push(byCat.get(cat));
        } else {
          merged.push({
            id: `PACK_AUTO_${i + 1}`,
            category: cat,
            name: `${cat}主題卡包`,
            cost: defaultCost,
            order: 100 + i,
            badge: "",
            active: true,
            note: ""
          });
        }
      });

      cardPacks = merged.sort((a, b) => a.order - b.order);
      if (!activePackCategory || !cardPacks.some((p) => p.category === activePackCategory)) {
        activePackCategory = cardPacks[0]?.category || "";
      }
    };

    const getPackForCategory = (cat) => {
      const found = cardPacks.find((p) => p.category === cat);
      if (found) return found;
      const defaultCost = Math.max(1, Math.floor(store?.getRule?.("gacha_pack_cost", 50) ?? 50));
      return { id: "PACK_DEFAULT", category: cat || "未分類", name: `${cat || "精選"}卡包`, cost: defaultCost, badge: "" };
    };

    const getFivePullDiscountPct = () => {
      const raw = Number(store?.getRule?.("gacha_five_discount", 90) ?? 90);
      return Math.min(100, Math.max(10, Math.floor(raw)));
    };

    const getDuplicateRefundPct = () => {
      const raw = Number(store?.getRule?.("card_duplicate_refund_pct", 30) ?? 30);
      return Math.min(100, Math.max(1, Math.floor(raw)));
    };

    const calcFivePullCost = (singleCost) => {
      const discPct = getFivePullDiscountPct();
      return Math.max(1, Math.floor((singleCost * 5 * discPct) / 100));
    };

    const calcDuplicateRefund = (category) => {
      const pack = getPackForCategory(category);
      const pct = getDuplicateRefundPct();
      return Math.max(1, Math.floor((pack.cost * pct) / 100));
    };

    await loadCardsCatalog();
    await loadCardPacks();

    const catSel = container.querySelector("#g-card-cat-filter");
    const cats = [...new Set(Object.values(cardsMeta).map((c) => c.category))];
    cats.forEach((c) => catSel.insertAdjacentHTML("beforeend", `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`));
    catSel.onchange = () => renderCardCatalog();

    const renderPacksBar = () => {
      const userCards = store?.getState?.()?.profile?.cards || {};
      const allCards = Object.values(cardsMeta);
      const discPct = getFivePullDiscountPct();
      const refundPct = getDuplicateRefundPct();

      const discLabel = container.querySelector("#g-five-disc-label");
      if (discLabel) discLabel.textContent = discPct % 10 === 0 ? `${discPct / 10} 折` : `${discPct} 折`;
      const refLabel = container.querySelector("#g-refund-pct-label");
      if (refLabel) refLabel.textContent = `${refundPct}%`;

      const packsGrid = container.querySelector("#g-packs-grid");
      packsGrid.innerHTML = cardPacks.map((pack) => {
        const packCards = allCards.filter((c) => c.category === pack.category);
        const ownedCnt = packCards.filter((c) => Number(userCards[c.id] || 0) > 0).length;
        const isAct = pack.category === activePackCategory;
        const badgeCls = pack.badge === "傳說"
          ? "bg-rose-500 text-white"
          : pack.badge === "進階"
            ? "bg-purple-500 text-white"
            : pack.badge === "經典"
              ? "bg-sky-500 text-white"
              : "bg-emerald-500 text-white";

        return `
          <button type="button" data-select-pack="${escapeHtml(pack.category)}" class="p-3 rounded-2xl border-2 text-left transition cursor-pointer ${
            isAct
              ? "bg-amber-400/20 border-amber-300 ring-2 ring-amber-300/40 shadow-lg"
              : "bg-white/10 hover:bg-white/15 border-white/15"
          }">
            <div class="flex items-center justify-between gap-1.5 mb-1">
              ${pack.badge ? `<span class="px-2 py-0.5 rounded-md text-[10px] font-black ${badgeCls}">${escapeHtml(pack.badge)}</span>` : `<span></span>`}
              <span class="font-mono text-xs font-black text-amber-300">${pack.cost} 點／抽</span>
            </div>
            <div class="font-serif font-black text-sm sm:text-base text-white truncate">${escapeHtml(pack.name)}</div>
            <div class="flex items-center justify-between text-[11px] text-indigo-200 mt-1">
              <span>${escapeHtml(pack.category)}系列</span>
              <span class="font-mono font-bold ${ownedCnt >= packCards.length && packCards.length > 0 ? "text-emerald-300" : ""}">已收 ${ownedCnt}/${packCards.length}</span>
            </div>
          </button>
        `;
      }).join("");

      packsGrid.querySelectorAll("[data-select-pack]").forEach((btn) => {
        btn.onclick = () => {
          window.SoundFX?.playTap();
          activePackCategory = btn.getAttribute("data-select-pack");
          renderPacksBar();
        };
      });

      const activePack = getPackForCategory(activePackCategory);
      const activePackCards = allCards.filter((c) => c.category === activePack.category);
      const activeOwned = activePackCards.filter((c) => Number(userCards[c.id] || 0) > 0).length;
      const singleCost = activePack.cost;
      const origFive = singleCost * 5;
      const fiveCost = calcFivePullCost(singleCost);

      container.querySelector("#g-active-pack-bar").innerHTML = `
        <span class="px-3 py-1 rounded-full bg-amber-400 text-indigoInk font-black">${escapeHtml(activePack.name)}</span>
        <span>本包共 ${activePackCards.length} 張（已收 ${activeOwned} / ${activePackCards.length}）</span>
        <span class="text-emerald-300">・重複卡可回收 +${calcDuplicateRefund(activePack.category)} 點/張</span>
      `;
      container.querySelector("#g-pull-1-cost").textContent = String(singleCost);
      container.querySelector("#g-pull-5-cost").textContent = String(fiveCost);
      const origEl = container.querySelector("#g-pull-5-orig");
      if (origEl) {
        origEl.textContent = String(origFive);
        origEl.classList.toggle("hidden", fiveCost >= origFive);
      }
    };

    const recycleDuplicateCard = async (cardId) => {
      if (!store) return;
      const card = cardsMeta[cardId];
      if (!card) return;
      const curCount = Number(store.getState()?.profile?.cards?.[cardId] || 0);
      if (curCount < 2) {
        window.showToast?.("每款卡牌至少保留 1 張，持有 2 張以上才能回收換點喔！", "warn");
        return;
      }
      const refundPts = calcDuplicateRefund(card.category);
      await store.updateProfile((p) => {
        p.cards = p.cards || {};
        const prev = Number(p.cards[cardId] || 0);
        if (prev < 2) return;
        p.cards[cardId] = prev - 1;
        p.points = Math.floor(Number(p.points || 0)) + refundPts;
      }, "card:recycled");

      window.SoundFX?.playCoin();
      const leftCount = Number(store.getState()?.profile?.cards?.[cardId] || 1);
      window.showToast?.(`♻️ 已回收 1 張多餘「${card.name}」，獲得 +${refundPts} 點！（仍保留 ${leftCount} 張）`, "success");
      renderPacksBar();
      renderCardCatalog();
    };

    const openCardDetailLightbox = (c, count, imgSrc) => {
      const existing = document.getElementById("gept-card-lightbox");
      if (existing) existing.remove();
      const st = rarityStyle(c.rarity);
      const refundPts = calcDuplicateRefund(c.category);
      const modal = document.createElement("div");
      modal.id = "gept-card-lightbox";
      modal.className = "fixed inset-0 z-[85] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4";
      modal.innerHTML = `
        <div class="max-w-sm w-full rounded-3xl overflow-hidden bg-gradient-to-br ${st.card} p-1.5 shadow-2xl animate-fade-in" onclick="event.stopPropagation()">
          <div class="bg-slate-900 rounded-[20px] overflow-hidden text-white">
            <div class="relative aspect-[2/3] w-full bg-slate-800 overflow-hidden">
              ${imgSrc
                ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(c.name)}" onerror="this.style.display='none'" class="w-full h-full object-cover" />`
                : `<div class="w-full h-full flex items-center justify-center"><i class="fa-solid fa-scroll text-5xl text-amber-300/80"></i></div>`}
              <div class="absolute top-3 left-3 flex items-center gap-1.5">
                <span class="px-2.5 py-0.5 rounded-full text-xs font-black shadow ${st.badge}">${escapeHtml(c.rarity)}</span>
                <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-black/55 backdrop-blur-sm text-amber-200">${escapeHtml(c.category)}</span>
              </div>
              <span class="absolute top-3 right-3 px-2.5 py-0.5 rounded-full text-xs font-black bg-black/60 text-white">擁有 ×${count}</span>
              <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent p-4 pt-12">
                <h3 class="font-serif text-xl font-black text-amber-300">${escapeHtml(c.name)}</h3>
                <p class="text-xs text-slate-200 leading-relaxed mt-1">${escapeHtml(c.description || "")}</p>
              </div>
            </div>
            <div class="p-3 bg-slate-950/90 flex gap-2 justify-center">
              ${count >= 2 ? `
                <button type="button" id="card-lb-recycle" class="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer">
                  ♻️ 回收 1 張 (+${refundPts}點)
                </button>
              ` : ""}
              <button type="button" id="card-lb-close" class="${count >= 2 ? "px-5" : "w-full"} py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-black cursor-pointer">關閉檢視</button>
            </div>
          </div>
        </div>
      `;
      modal.onclick = () => modal.remove();
      modal.querySelector("#card-lb-close").onclick = () => modal.remove();
      const lbRecycle = modal.querySelector("#card-lb-recycle");
      if (lbRecycle) {
        lbRecycle.onclick = async () => {
          await recycleDuplicateCard(c.id);
          const nextCnt = Number(store?.getState?.()?.profile?.cards?.[c.id] || 0);
          if (nextCnt > 0) openCardDetailLightbox(c, nextCnt, imgSrc);
          else modal.remove();
        };
      }
      document.body.appendChild(modal);
    };

    const renderCardCatalog = async () => {
      await syncGroupContextForCards();
      renderPacksBar();
      const userCards = store?.getState?.()?.profile?.cards || {};
      const allCards = Object.values(cardsMeta);
      const ownedUrls = allCards.filter((c) => Number(userCards[c.id] || 0) > 0 && c.imageUrl).map((c) => c.imageUrl);
      await hydrateCardImages(ownedUrls);
      cacheCardImages(ownedUrls);

      const selectedCat = catSel.value;
      const filtered = allCards.filter((c) => selectedCat === "ALL" || c.category === selectedCat);
      const ownedUnique = allCards.filter((c) => Number(userCards[c.id] || 0) > 0).length;

      container.querySelector("#g-owned-unique").textContent = String(ownedUnique);
      container.querySelector("#g-total-catalog").textContent = String(allCards.length);

      const grid = container.querySelector("#g-cards-grid");
      grid.className = "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4";
      grid.innerHTML = filtered.map((c) => {
        const count = Number(userCards[c.id] || 0);
        const owned = count > 0;
        const st = rarityStyle(c.rarity);
        const imgSrc = owned && c.imageUrl ? (resolvedBlobMap.get(c.imageUrl) || c.imageUrl) : "";

        if (!owned) {
          const pack = getPackForCategory(c.category);
          const isWished = myGroupWishlist.includes(c.id);
          return `
            <div class="flex flex-col gap-1.5">
              <div class="aspect-[2/3] rounded-2xl p-3 bg-gradient-to-b from-paperDark to-stone-200/80 border-2 border-dashed ${isWished ? "border-amber-400 ring-2 ring-amber-200/80" : "border-stone-300"} flex flex-col items-center justify-between text-center relative overflow-hidden">
                <div class="w-full flex items-center justify-between">
                  <span class="px-2 py-0.5 rounded-md text-[10px] font-black ${st.badge}">${escapeHtml(c.rarity)}</span>
                  <span class="text-[10px] font-bold text-stone-400">${escapeHtml(c.category)}</span>
                </div>
                <div class="my-auto flex flex-col items-center">
                  <div class="w-12 h-12 rounded-full bg-white/80 border border-stone-300 flex items-center justify-center text-stone-400 text-lg mb-2 shadow-inner">
                    <i class="fa-solid ${isWished ? "fa-star text-amber-500" : "fa-lock"}"></i>
                  </div>
                  <div class="text-xs font-black text-stone-500">${escapeHtml(c.name)}</div>
                  <div class="text-[10px] text-stone-400 mt-0.5">${pack.cost} 點卡包限定</div>
                </div>
                <div class="text-[10px] font-mono text-stone-400">#${escapeHtml(c.id)}</div>
              </div>
              ${groupEnabledForCards ? `
                <button type="button" data-card-wish="${escapeHtml(c.id)}" class="w-full py-1.5 px-2 rounded-xl border text-[11px] font-black cursor-pointer transition ${
                  isWished
                    ? "bg-amber-100 hover:bg-amber-200 border-amber-400 text-amber-950"
                    : "bg-white hover:bg-amber-50 border-stone-300 text-indigoInk"
                }">
                  ${isWished ? "⭐ 已許願（點擊取消）" : "🌟 許願這張卡"}
                </button>
              ` : ""}
            </div>
          `;
        }

        const isSSR = c.rarity === "SSR";
        const refundPts = calcDuplicateRefund(c.category);
        return `
          <div class="flex flex-col gap-1.5">
            <button type="button" data-card-inspect="${escapeHtml(c.id)}" class="group relative aspect-[2/3] rounded-2xl overflow-hidden border-2 ${isSSR ? "border-amber-300 ring-2 ring-amber-400/50" : "border-amber-300/80"} shadow-md hover:shadow-xl hover:-translate-y-1 transition-all bg-gradient-to-br ${st.card} text-white text-left cursor-pointer">
              ${imgSrc
                ? `<img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(c.name)}" onerror="this.style.display='none'" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />`
                : `<div class="w-full h-full flex items-center justify-center bg-black/15"><i class="fa-solid fa-scroll text-4xl text-amber-200/80"></i></div>`}
              <div class="absolute top-2 left-2 right-2 flex items-center justify-between gap-1">
                <span class="px-2 py-0.5 rounded-md text-[10px] font-black shadow ${st.badge}">${escapeHtml(c.rarity)}</span>
                <span class="text-[10px] font-black bg-black/60 backdrop-blur-sm px-2 py-0.5 rounded-md">×${count}</span>
              </div>
              <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent p-3 pt-10">
                <div class="text-[10px] text-amber-200 font-bold">${escapeHtml(c.category)}</div>
                <div class="font-serif font-black text-sm sm:text-base truncate">${escapeHtml(c.name)}</div>
              </div>
            </button>
            ${count >= 2 ? (groupEnabledForCards ? `
              <div class="grid grid-cols-2 gap-1">
                <button type="button" data-card-recycle="${escapeHtml(c.id)}" class="py-1.5 px-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 text-[11px] font-black cursor-pointer transition">
                  ♻️ 賣出 +${refundPts}
                </button>
                <button type="button" data-card-trade="${escapeHtml(c.id)}" class="py-1.5 px-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-black cursor-pointer transition">
                  🎁 送／換
                </button>
              </div>
            ` : `
              <button type="button" data-card-recycle="${escapeHtml(c.id)}" class="w-full py-1.5 px-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 text-[11px] font-black cursor-pointer transition">
                ♻️ 賣出 1 張 (+${refundPts}點)
              </button>
            `) : ""}
          </div>
        `;
      }).join("");

      grid.querySelectorAll("[data-card-inspect]").forEach((btn) => {
        btn.onclick = () => {
          const cid = btn.getAttribute("data-card-inspect");
          const card = cardsMeta[cid];
          if (!card) return;
          const cnt = Number(userCards[cid] || 0);
          const imgSrc = card.imageUrl ? (resolvedBlobMap.get(card.imageUrl) || card.imageUrl) : "";
          openCardDetailLightbox(card, cnt, imgSrc);
        };
      });

      grid.querySelectorAll("[data-card-recycle]").forEach((btn) => {
        btn.onclick = () => {
          const cid = btn.getAttribute("data-card-recycle");
          recycleDuplicateCard(cid);
        };
      });

      grid.querySelectorAll("[data-card-trade]").forEach((btn) => {
        btn.onclick = () => {
          const cid = btn.getAttribute("data-card-trade");
          openQuickTradeModal(cardsMeta[cid]);
        };
      });

      grid.querySelectorAll("[data-card-wish]").forEach((btn) => {
        btn.onclick = () => {
          const cid = btn.getAttribute("data-card-wish");
          toggleCardWishlist(cardsMeta[cid]);
        };
      });
    };

    const performGacha = async (times) => {
      if (!store) return;
      const activePack = getPackForCategory(activePackCategory);
      const singleCost = activePack.cost;
      const totalCost = times === 5 ? calcFivePullCost(singleCost) : singleCost * times;
      const curPoints = Math.floor(Number(store.getState().profile.points || 0));
      if (curPoints < totalCost) {
        window.showToast?.(`點數不足！「${activePack.name}」${times === 5 ? "五連抽" : "單抽"}需要 ${totalCost} 點（目前 ${curPoints} 點），快去測驗大廳賺點數吧！`, "warn");
        return;
      }

      const pool = Object.values(cardsMeta).filter((c) => c.category === activePack.category);
      if (pool.length === 0) {
        window.showToast?.(`「${activePack.name}」目前尚無卡牌資料！`, "warn");
        return;
      }

      const prevCards = store.getState().profile.cards || {};
      const drawn = [];
      const seenNew = new Set();
      for (let i = 0; i < times; i++) {
        const picked = pool[Math.floor(Math.random() * pool.length)];
        const isNew = Number(prevCards[picked.id] || 0) === 0 && !seenNew.has(picked.id);
        if (isNew) seenNew.add(picked.id);
        drawn.push({ card: picked, isNew });
      }

      await store.updateProfile((p) => {
        p.points = Math.max(0, Math.floor(Number(p.points || 0)) - totalCost);
        p.cards = p.cards || {};
        drawn.forEach(({ card }) => {
          p.cards[card.id] = Number(p.cards[card.id] || 0) + 1;
        });
      }, "gacha:pulled");

      const bestRarity = drawn.some((d) => d.card.rarity === "SSR")
        ? "SSR"
        : drawn.some((d) => d.card.rarity === "SR")
          ? "SR"
          : "N";
      window.SoundFX?.playGacha(bestRarity);

      const resStage = container.querySelector("#g-gacha-result");
      resStage.innerHTML = `<div class="flex flex-wrap justify-center gap-3.5">${drawn.map(({ card: c, isNew }) => {
        const st = rarityStyle(c.rarity);
        return `
          <div class="relative w-36 sm:w-44 aspect-[2/3] rounded-2xl overflow-hidden bg-gradient-to-br ${st.card} text-white border-2 border-amber-300 shadow-xl text-left animate-fade-in">
            ${c.imageUrl
              ? `<img src="${escapeHtml(c.imageUrl)}" alt="${escapeHtml(c.name)}" onerror="this.style.display='none'" class="w-full h-full object-cover" />`
              : `<div class="w-full h-full flex items-center justify-center bg-black/15"><i class="fa-solid fa-star text-3xl text-amber-200"></i></div>`}
            <div class="absolute top-2 left-2 right-2 flex items-center justify-between">
              <span class="px-2 py-0.5 rounded-md text-[10px] font-black shadow ${st.badge}">${escapeHtml(c.rarity)}</span>
              ${isNew ? `<span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-cinnabar text-white shadow">NEW!</span>` : `<span class="px-2 py-0.5 rounded-md text-[10px] font-black bg-black/60 text-amber-200">重複</span>`}
            </div>
            <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent p-2.5 pt-8">
              <div class="text-[10px] text-amber-200 font-bold">${escapeHtml(c.category)}</div>
              <div class="font-serif font-black text-sm truncate">${escapeHtml(c.name)}</div>
            </div>
          </div>
        `;
      }).join("")}</div>`;

      window.showToast?.(`召喚完成！「${activePack.name}」消耗 ${totalCost} 點，獲得 ${times} 張收藏卡！`, "success");
      try {
        drawn.forEach(({ card }) => {
          if (card && (card.rarity === "SSR" || card.rarity === "SR")) {
            window.GroupBridge?.onRareCardPulled?.({
              cardId: card.id,
              cardName: card.name,
              rarity: card.rarity
            });
          }
        });
      } catch {}
      renderCardCatalog();
    };

    await renderCardCatalog();
    container.querySelector("#g-pull-1").onclick = () => performGacha(1);
    container.querySelector("#g-pull-5").onclick = () => performGacha(5);
  },

  destroy: function () {
    document.getElementById("gept-card-lightbox")?.remove();
    document.getElementById("cht-card-trade-modal")?.remove();
  }
};
