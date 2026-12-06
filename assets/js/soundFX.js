// assets/js/soundFX.js
// 全站零音檔 Web Audio API 雙風格互動音效引擎 ＋ 頂部一鍵全域靜音控制（含注音語音朗讀）
// 支援雙風格：
// - "academy"：溫潤書院風（木質輕敲＋柔和五聲音階風鈴）
// - "arcade" ：活潑闖關風（清脆遊戲叮咚＋經典金幣與闖關音效）

const MUTE_STORAGE_KEY = "chtidiom_audio_muted";
const STYLE_STORAGE_KEY = "chtidiom_audio_style";

export const SOUND_STYLES = [
  {
    key: "academy",
    label: "🎋 溫潤書院風",
    shortLabel: "書院風",
    desc: "柔和木質輕敲與五聲古風鈴音，耐聽不刺耳"
  },
  {
    key: "arcade",
    label: "🎮 活潑闖關風",
    shortLabel: "闖關風",
    desc: "清脆明亮的遊戲叮咚與金幣回饋，更有闖關感"
  }
];

let audioCtx = null;
let muted = false;
let soundStyle = "academy";
let lastMuteToastAt = 0;
const stateListeners = new Set();

try {
  muted = localStorage.getItem(MUTE_STORAGE_KEY) === "1";
  const savedStyle = localStorage.getItem(STYLE_STORAGE_KEY);
  if (savedStyle === "academy" || savedStyle === "arcade") {
    soundStyle = savedStyle;
  }
} catch {}

function getAudioCtx() {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(ctx, {
  type = "sine",
  freq = 523.25,
  endFreq = null,
  startOffset = 0,
  duration = 0.14,
  gain = 0.12
}) {
  try {
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.exponentialRampToValueAtTime(Math.max(0.001, gain), now + Math.min(0.015, duration * 0.25));
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {}
}

function notifyListeners() {
  stateListeners.forEach((cb) => {
    try { cb({ muted, style: soundStyle }); } catch {}
  });
}

export function isGlobalMuted() {
  return muted;
}

export function setGlobalMuted(nextMuted, { silent = false } = {}) {
  muted = Boolean(nextMuted);
  try {
    localStorage.setItem(MUTE_STORAGE_KEY, muted ? "1" : "0");
  } catch {}
  if (muted) {
    try { window.speechSynthesis?.cancel(); } catch {}
  }
  syncTopMuteButtonUI();
  notifyListeners();
  if (!silent && !muted) {
    playTap();
  }
  return muted;
}

export function toggleGlobalMuted() {
  return setGlobalMuted(!muted);
}

export function getSoundStyle() {
  return soundStyle;
}

export function setSoundStyle(nextStyle) {
  soundStyle = nextStyle === "arcade" ? "arcade" : "academy";
  try {
    localStorage.setItem(STYLE_STORAGE_KEY, soundStyle);
  } catch {}
  notifyListeners();
  return soundStyle;
}

export function onAudioStateChange(cb) {
  if (typeof cb === "function") stateListeners.add(cb);
  return () => stateListeners.delete(cb);
}

/**
 * 靜音狀態下若使用者手動點擊語音發音鈕，不再跳出擾人 Toast，
 * 僅輕微閃動右上角「靜音」按鈕作為無干擾視覺提示
 */
let mutePulseTimer = null;
export function notifyMutedSpeechAttempt() {
  const now = Date.now();
  if (now - lastMuteToastAt < 450) return;
  lastMuteToastAt = now;
  const targets = typeof document !== "undefined"
    ? [document.getElementById("top-mute-btn"), document.getElementById("avatar-menu-btn")].filter(Boolean)
    : [];
  if (targets.length === 0) return;
  targets.forEach((el) => el.classList.add("ring-2", "ring-cinnabar/60", "scale-105"));
  clearTimeout(mutePulseTimer);
  mutePulseTimer = setTimeout(() => {
    targets.forEach((el) => el.classList.remove("ring-2", "ring-cinnabar/60", "scale-105"));
  }, 450);
}

/**
 * 1. 輕觸選取（選項／字塊／詞卡）
 */
export function playTap() {
  if (muted) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  if (soundStyle === "arcade") {
    playTone(ctx, { type: "triangle", freq: 620, endFreq: 860, duration: 0.045, gain: 0.1 });
  } else {
    playTone(ctx, { type: "sine", freq: 410, endFreq: 270, duration: 0.05, gain: 0.11 });
  }
}

/**
 * 2. 翻卡／退回／清除
 */
export function playFlip() {
  if (muted) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  if (soundStyle === "arcade") {
    playTone(ctx, { type: "triangle", freq: 480, endFreq: 310, duration: 0.065, gain: 0.09 });
  } else {
    playTone(ctx, { type: "sine", freq: 340, endFreq: 240, duration: 0.07, gain: 0.09 });
  }
}

/**
 * 3. 答對回饋
 */
export function playCorrect() {
  if (muted) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  if (soundStyle === "arcade") {
    playTone(ctx, { type: "triangle", freq: 587.33, startOffset: 0, duration: 0.11, gain: 0.13 });
    playTone(ctx, { type: "triangle", freq: 880.0, startOffset: 0.09, duration: 0.2, gain: 0.14 });
    playTone(ctx, { type: "sine", freq: 1174.66, startOffset: 0.09, duration: 0.22, gain: 0.06 });
  } else {
    playTone(ctx, { type: "sine", freq: 523.25, startOffset: 0, duration: 0.15, gain: 0.13 });
    playTone(ctx, { type: "sine", freq: 659.25, startOffset: 0.1, duration: 0.24, gain: 0.14 });
    playTone(ctx, { type: "triangle", freq: 1046.5, startOffset: 0.1, duration: 0.2, gain: 0.04 });
  }
}

/**
 * 4. 答錯提醒（柔和低沉不刺耳）
 */
export function playWrong() {
  if (muted) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  if (soundStyle === "arcade") {
    playTone(ctx, { type: "triangle", freq: 311.13, endFreq: 277.18, startOffset: 0, duration: 0.13, gain: 0.11 });
    playTone(ctx, { type: "triangle", freq: 246.94, endFreq: 196.0, startOffset: 0.12, duration: 0.2, gain: 0.11 });
  } else {
    playTone(ctx, { type: "sine", freq: 293.66, startOffset: 0, duration: 0.15, gain: 0.11 });
    playTone(ctx, { type: "sine", freq: 233.08, startOffset: 0.13, duration: 0.22, gain: 0.11 });
  }
}

/**
 * 5. 通關／滿分／高分慶祝
 */
export function playVictory() {
  if (muted) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  if (soundStyle === "arcade") {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      playTone(ctx, {
        type: "triangle",
        freq: f,
        startOffset: i * 0.08,
        duration: i === notes.length - 1 ? 0.38 : 0.14,
        gain: 0.13
      });
    });
    playTone(ctx, { type: "sine", freq: 1318.51, startOffset: 0.24, duration: 0.36, gain: 0.07 });
  } else {
    // 溫潤書院五聲音階（宮商角徵高宮 C5-D5-E5-G5-C6）
    const notes = [523.25, 587.33, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      playTone(ctx, {
        type: "sine",
        freq: f,
        startOffset: i * 0.075,
        duration: i === notes.length - 1 ? 0.45 : 0.2,
        gain: 0.12
      });
    });
  }
}

/**
 * 6. 簽到／領取積點（金幣叮噹）
 */
export function playCoin() {
  if (muted) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  if (soundStyle === "arcade") {
    playTone(ctx, { type: "triangle", freq: 987.77, startOffset: 0, duration: 0.08, gain: 0.12 });
    playTone(ctx, { type: "triangle", freq: 1318.51, startOffset: 0.075, duration: 0.24, gain: 0.13 });
  } else {
    playTone(ctx, { type: "sine", freq: 783.99, startOffset: 0, duration: 0.11, gain: 0.12 });
    playTone(ctx, { type: "sine", freq: 1046.5, startOffset: 0.09, duration: 0.26, gain: 0.13 });
  }
}

/**
 * 7. 抽卡開箱（SSR / SR 額外華麗閃亮音）
 */
export function playGacha(bestRarity = "N") {
  if (muted) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  const highRare = bestRarity === "SSR" || bestRarity === "SR";
  const roll = soundStyle === "arcade"
    ? [440, 523.25, 659.25, 783.99]
    : [392, 440, 523.25, 659.25];

  roll.forEach((f, i) => {
    playTone(ctx, {
      type: soundStyle === "arcade" ? "triangle" : "sine",
      freq: f,
      startOffset: i * 0.06,
      duration: 0.12,
      gain: 0.1
    });
  });

  if (highRare) {
    playTone(ctx, { type: "sine", freq: 1046.5, startOffset: 0.25, duration: 0.42, gain: 0.14 });
    playTone(ctx, { type: "triangle", freq: 1318.51, startOffset: 0.3, duration: 0.42, gain: 0.09 });
    playTone(ctx, { type: "sine", freq: 1567.98, startOffset: 0.35, duration: 0.45, gain: 0.08 });
  } else {
    playTone(ctx, { type: "sine", freq: 783.99, startOffset: 0.25, duration: 0.28, gain: 0.12 });
  }
}

/**
 * 同步頂部導覽列一鍵靜音按鈕的外觀
 */
export function syncTopMuteButtonUI() {
  const btn = document.getElementById("top-mute-btn");
  const dot = document.getElementById("top-mute-dot");
  if (dot) dot.classList.toggle("hidden", !muted);
  if (!btn) return;
  if (muted) {
    btn.className = "flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-black transition-all cursor-pointer bg-rose-50 hover:bg-rose-100 border-rose-300 text-cinnabar";
    btn.title = "目前已全部靜音（含語音朗讀），點擊恢復聲音";
    btn.setAttribute("aria-pressed", "true");
    btn.innerHTML = `<i class="fa-solid fa-volume-xmark"></i><span>已靜音</span>`;
  } else {
    btn.className = "flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer bg-paperDark hover:bg-stone-200 border-[#DFD2BC] text-indigoInk";
    btn.title = "聲音已開啟（含音效與語音朗讀），點擊一鍵靜音";
    btn.setAttribute("aria-pressed", "false");
    btn.innerHTML = `<i class="fa-solid fa-volume-high"></i><span>聲音開</span>`;
  }
}

let muteGlobalsBound = false;

export function initTopBarMuteButton() {
  const btn = document.getElementById("top-mute-btn");
  if (btn) {
    syncTopMuteButtonUI();
    btn.onclick = () => {
      const nextMuted = toggleGlobalMuted();
      window.showToast?.(
        nextMuted ? "🔇 已開啟全域靜音（音效與語音朗讀皆已消音）" : "🔊 已恢復音效與語音朗讀",
        "info"
      );
    };
  }

  if (muteGlobalsBound || typeof window === "undefined") return;
  muteGlobalsBound = true;

  // 雙重保險 1：攔截瀏覽器 speechSynthesis.speak，確保全域靜音時絕不漏出任何語音
  try {
    const synth = window.speechSynthesis;
    if (synth && typeof synth.speak === "function" && !synth.__chtMuteWrapped) {
      const origSpeak = synth.speak.bind(synth);
      synth.speak = function (...args) {
        if (muted) {
          try { synth.cancel(); } catch {}
          return;
        }
        return origSpeak(...args);
      };
      synth.__chtMuteWrapped = true;
    }
  } catch {}

  // 雙重保險 2：靜音狀態下若使用者手動點擊任一發音喇叭按鈕，確保消音並僅輕閃右上角靜音鈕（不跳 Toast）
  document.addEventListener("click", (e) => {
    if (!muted) return;
    const speakBtn = e.target?.closest?.(".speak-btn, [data-speak], [data-rev-speak]");
    if (speakBtn) {
      try { window.speechSynthesis?.cancel(); } catch {}
      notifyMutedSpeechAttempt();
    }
  }, true);
}

export const SoundFX = {
  isMuted: isGlobalMuted,
  setMuted: setGlobalMuted,
  toggleMuted: toggleGlobalMuted,
  getStyle: getSoundStyle,
  setStyle: setSoundStyle,
  onStateChange: onAudioStateChange,
  notifyMutedSpeechAttempt,
  playTap,
  playFlip,
  playCorrect,
  playWrong,
  playVictory,
  playCoin,
  playGacha,
  initTopBarMuteButton
};

if (typeof window !== "undefined") {
  window.SoundFX = SoundFX;
}
