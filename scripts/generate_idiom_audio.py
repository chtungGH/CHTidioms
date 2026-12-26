#!/usr/bin/env python3
"""
依據 Firebase 成語資料庫的「注音」欄位，使用 Microsoft Azure AI Speech (zh-TW)
SSML <phoneme alphabet="sapi"> 批次產生標準 MP3 音檔至 assets/audio/，
並自動更新 assets/audio/manifest.json 供前端 zhuyinSpeech.js 優先播放。

僅使用 Python 標準函式庫，無需額外 pip install。

使用範例：
  1. 先做不呼叫 Azure 的乾跑測試（檢查資料與 SSML）：
     python scripts/generate_idiom_audio.py --dry-run --include 一了百了,磨杵成針

  2. 正式產生前 50 個體驗題庫音檔（可同時用 --include 確保特定成語納入）：
     set AZURE_SPEECH_KEY=你的金鑰
     set AZURE_SPEECH_REGION=eastasia
     python scripts/generate_idiom_audio.py --source trial50 --limit 50 --include 一了百了,磨杵成針
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from xml.sax.saxutils import escape as xml_escape

DB_BASE_URL = "https://chtidioms-default-rtdb.asia-southeast1.firebasedatabase.app"
DEFAULT_VOICE = "zh-TW-HsiaoChenNeural"
DEFAULT_OUTPUT_FORMAT = "audio-24khz-48kbitrate-mono-mp3"

PROJECT_ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIR = PROJECT_ROOT / "assets" / "audio"
MANIFEST_PATH = AUDIO_DIR / "manifest.json"
OVERRIDES_PATH = PROJECT_ROOT / "scripts" / "tts_overrides.json"


def http_get_json(url: str, timeout: int = 20):
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def normalize_syllable(raw: str) -> str:
    s = str(raw or "").strip()
    if not s:
        return ""
    if s == "ㄧㄧˋ":
        return "ㄧˋ"
    if s.endswith("˙") and len(s) > 1:
        s = "˙" + s[:-1]
    return s


def sanitize_filename(id_key: str) -> str:
    safe = re.sub(r"[^A-Za-z0-9_-]", "_", str(id_key or "").strip())
    return safe or "unknown"


def split_idiom_segments(text: str, zhuyin: str) -> list[tuple[str, str]]:
    """
    將可能含逗號的成語與注音配對分段，回傳 [(文字段, 正規化後注音段), ...]
    """
    clean_text = str(text or "").strip()
    clean_zy = str(zhuyin or "").strip()
    if not clean_text or not clean_zy:
        return []

    zy_segs = [seg.strip() for seg in re.split(r"[，,]", clean_zy) if seg.strip()]
    txt_segs = [seg.strip() for seg in re.split(r"[，,]", clean_text) if seg.strip()]

    pairs: list[tuple[str, str]] = []
    if len(zy_segs) == len(txt_segs):
        for t, z in zip(txt_segs, zy_segs):
            syls = [normalize_syllable(s) for s in re.split(r"[\s　]+", z) if s.strip()]
            syls = [s for s in syls if s]
            if t and syls:
                pairs.append((t, " ".join(syls)))
    else:
        syls = [normalize_syllable(s) for s in re.split(r"[\s　、，,]+", clean_zy) if s.strip()]
        syls = [s for s in syls if s]
        if syls:
            pairs.append((clean_text, " ".join(syls)))
    return pairs


def build_ssml(text: str, zhuyin: str, voice: str, rate: str = "0%") -> str:
    """
    組裝 Azure AI Speech 支援的 zh-TW SSML（alphabet="sapi" 直接吃注音符號）
    """
    pairs = split_idiom_segments(text, zhuyin)
    if not pairs:
        inner = xml_escape(text)
    else:
        chunks = []
        for t, ph in pairs:
            chunks.append(
                f'<phoneme alphabet="sapi" ph="{xml_escape(ph)}">{xml_escape(t)}</phoneme>'
            )
        inner = '<break time="180ms"/>'.join(chunks)

    return (
        "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='zh-TW'>"
        f"<voice name='{xml_escape(voice)}'>"
        f"<prosody rate='{xml_escape(rate)}'>{inner}</prosody>"
        "</voice>"
        "</speak>"
    )


def load_overrides() -> dict[str, str]:
    if not OVERRIDES_PATH.exists():
        return {}
    try:
        data = json.loads(OVERRIDES_PATH.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return {
                str(k).strip(): str(v).strip()
                for k, v in data.items()
                if not str(k).startswith("_") and str(v).strip()
            }
    except Exception:
        pass
    return {}


async def _edge_save_mp3(text: str, out_path: Path, voice: str, rate: str) -> None:
    import edge_tts

    communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate)
    await communicate.save(str(out_path))


def synthesize_edge_mp3(text: str, out_path: Path, voice: str, rate: str = "-5%") -> bytes:
    """使用免金鑰的 edge-tts (微軟 Edge 台灣國語語音) 合成 MP3"""
    asyncio.run(_edge_save_mp3(text, out_path, voice, rate))
    return out_path.read_bytes()


def synthesize_azure_mp3(
    ssml: str,
    api_key: str,
    region: str,
    output_format: str = DEFAULT_OUTPUT_FORMAT,
    timeout: int = 30,
) -> bytes:
    endpoint = f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1"
    data = ssml.encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=data,
        method="POST",
        headers={
            "Ocp-Apim-Subscription-Key": api_key,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": output_format,
            "User-Agent": "CHTidoms-ZhuyinAudioGenerator/1.0",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def load_records_from_trial50() -> list[dict]:
    raw = http_get_json(f"{DB_BASE_URL}/CHTidiom_Trial_50.json")
    if not raw or not isinstance(raw, dict):
        return []
    out = []
    for id_key, val in raw.items():
        if not isinstance(val, dict):
            continue
        idiom = str(val.get("Cidioms") or val.get("idiom") or "").strip()
        zy = str(val.get("注音") or val.get("zhuyin") or "").strip()
        if idiom and zy:
            out.append({"idKey": id_key, "idiom": idiom, "zhuyin": zy})
    return out


def load_index_map() -> dict[str, str]:
    """回傳 { 成語文字: idKey }"""
    raw = http_get_json(f"{DB_BASE_URL}/CHTidiom_Index.json")
    if not raw or not isinstance(raw, dict):
        return {}
    mapping: dict[str, str] = {}
    for id_key, val in raw.items():
        if isinstance(val, str):
            idiom = val.split("|", 1)[0].strip()
        elif isinstance(val, dict):
            idiom = str(val.get("Cidioms") or val.get("idiom") or "").strip()
        else:
            idiom = ""
        if idiom:
            mapping[idiom] = id_key
    return mapping


def fetch_core_basic_record(id_key: str) -> dict | None:
    encoded = urllib.parse.quote(id_key, safe="")
    val = http_get_json(f"{DB_BASE_URL}/CHTidiom_Core_Basic/{encoded}.json")
    if not val or not isinstance(val, dict):
        return None
    idiom = str(val.get("Cidioms") or val.get("idiom") or "").strip()
    zy = str(val.get("注音") or val.get("zhuyin") or "").strip()
    if not zy:
        return None
    return {"idKey": id_key, "idiom": idiom, "zhuyin": zy}


def load_existing_manifest() -> dict:
    if MANIFEST_PATH.exists():
        try:
            data = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("items"), dict):
                return data
        except Exception:
            pass
    return {"version": "", "voice": DEFAULT_VOICE, "items": {}}


def save_manifest(manifest: dict, voice: str) -> None:
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    manifest["voice"] = voice
    manifest["version"] = time.strftime("%Y%m%d%H%M%S")
    manifest["count"] = len(manifest.get("items", {}))
    MANIFEST_PATH.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="依 Firebase 成語資料產生台灣國語 MP3 音檔（支援 edge-tts 免金鑰 / Azure SSML 注音）"
    )
    parser.add_argument(
        "--engine",
        choices=["edge", "azure"],
        default="edge",
        help="合成引擎：edge（預設，免金鑰免綁卡）或 azure（需金鑰，支援直接吃注音 SSML）",
    )
    parser.add_argument(
        "--source",
        choices=["trial50", "index"],
        default="trial50",
        help="資料來源：trial50（預設體驗 50 題）或 index（依全站目錄）",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=50,
        help="最多處理幾筆成語（預設 50）",
    )
    parser.add_argument(
        "--include",
        type=str,
        default="",
        help="額外優先納入的成語，以逗號分隔（例如：一了百了,磨杵成針）",
    )
    parser.add_argument(
        "--voice",
        type=str,
        default=DEFAULT_VOICE,
        help=f"Azure 台灣國語語音名稱（預設 {DEFAULT_VOICE}，男聲可填 zh-TW-YunJheNeural）",
    )
    parser.add_argument(
        "--rate",
        type=str,
        default="-5%",
        help="語速調整（預設 -5%%，稍慢較適合教學）",
    )
    parser.add_argument(
        "--concurrency",
        type=int,
        default=5,
        help="edge-tts 並發數（預設 5，避免過快觸發限流）",
    )
    parser.add_argument(
        "--delay",
        type=float,
        default=0.15,
        help="每筆 API 請求間隔秒數（預設 0.15 秒）",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="強制重新產生已存在的 MP3 音檔",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="只讀取 Firebase 並印出 SSML，不實際呼叫 Azure API",
    )
    parser.add_argument(
        "--key",
        type=str,
        default=os.environ.get("AZURE_SPEECH_KEY", "").strip(),
        help="Azure Speech API Key（也可透過環境變數 AZURE_SPEECH_KEY 設定）",
    )
    parser.add_argument(
        "--region",
        type=str,
        default=os.environ.get("AZURE_SPEECH_REGION", "").strip(),
        help="Azure Speech 區域，例如 eastasia（也可透過環境變數 AZURE_SPEECH_REGION 設定）",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()

    include_list = [
        x.strip() for x in re.split(r"[,，、]", args.include or "") if x.strip()
    ]

    targets: list[dict] = []
    seen_idioms: set[str] = set()

    # 1. 若有指定 --include，優先從 Index + Core_Basic 抓取並排在最前面
    if include_list:
        print(f"[1/3] 讀取 CHTidiom_Index 以尋找指定成語：{', '.join(include_list)}")
        index_map = load_index_map()
        for idiom in include_list:
            if idiom in seen_idioms:
                continue
            id_key = index_map.get(idiom)
            if not id_key:
                print(f"  [略過] 資料庫索引中找不到：{idiom}")
                continue
            rec = fetch_core_basic_record(id_key)
            if not rec:
                print(f"  [略過] {idiom} ({id_key}) 缺少注音欄位")
                continue
            rec["idiom"] = rec["idiom"] or idiom
            targets.append(rec)
            seen_idioms.add(rec["idiom"])

    # 2. 依 --source 補齊目標清單（--limit 0 表示不限制筆數、全部處理）
    remaining = max(0, args.limit - len(targets))
    if args.limit == 0 or remaining > 0:
        if args.source == "trial50":
            print("[2/3] 讀取 Firebase CHTidiom_Trial_50 ...")
            for rec in load_records_from_trial50():
                if rec["idiom"] in seen_idioms:
                    continue
                targets.append(rec)
                seen_idioms.add(rec["idiom"])
                if len(targets) >= args.limit:
                    break
        else:
            if args.engine == "edge" and not args.dry_run:
                print("[2/3] 讀取 Firebase CHTidiom_Index（edge 模式快速略過單筆注音查詢）...")
                index_map = load_index_map()
                for idiom, id_key in index_map.items():
                    if idiom in seen_idioms:
                        continue
                    targets.append({"idKey": id_key, "idiom": idiom, "zhuyin": ""})
                    seen_idioms.add(idiom)
                    if args.limit > 0 and len(targets) >= args.limit:
                        break
            else:
                print("[2/3] 讀取 Firebase CHTidiom_Index 並逐筆補齊注音 ...")
                index_map = load_index_map()
                for idiom, id_key in index_map.items():
                    if idiom in seen_idioms:
                        continue
                    rec = fetch_core_basic_record(id_key)
                    if not rec:
                        continue
                    rec["idiom"] = rec["idiom"] or idiom
                    targets.append(rec)
                    seen_idioms.add(rec["idiom"])
                    if args.limit > 0 and len(targets) >= args.limit:
                        break

    if not targets:
        print("找不到任何可處理的成語資料。", file=sys.stderr)
        return 1

    total_chars = sum(len(t["idiom"]) for t in targets)
    print(f"[準備完成] 共 {len(targets)} 筆成語（文字約 {total_chars} 字元）")

    if args.dry_run:
        print("\n=== Dry-Run 預覽（前 5 筆 SSML）===")
        for t in targets[:5]:
            ssml = build_ssml(t["idiom"], t["zhuyin"], args.voice, args.rate)
            print(f"- {t['idKey']} | {t['idiom']} | {t['zhuyin']}")
            print(f"  SSML: {ssml}")
        return 0

    if args.engine == "azure" and (not args.key or not args.region):
        print(
            "\n錯誤：Azure 模式請先設定 AZURE_SPEECH_KEY 與 AZURE_SPEECH_REGION（或改用 --engine edge）。\n"
            "例如 PowerShell：\n"
            '  $env:AZURE_SPEECH_KEY = "你的金鑰"\n'
            '  $env:AZURE_SPEECH_REGION = "eastasia"\n'
            "  python scripts/generate_idiom_audio.py --engine azure --source trial50 --limit 50 --include 一了百了,磨杵成針",
            file=sys.stderr,
        )
        return 2

    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    manifest = load_existing_manifest()
    items_map: dict[str, str] = manifest.setdefault("items", {})
    overrides = load_overrides()

    generated = 0
    skipped = 0
    failed = 0

    engine_label = f"edge-tts / {args.voice} (並發 {max(1, args.concurrency)})" if args.engine == "edge" else f"Azure {args.region} / {args.voice}"
    print(f"[3/3] 開始使用 {engine_label} 合成 MP3 ...")

    if args.engine == "edge":
        pending: list[tuple[int, dict, Path, str]] = []
        for idx, t in enumerate(targets, start=1):
            filename = f"{sanitize_filename(t['idKey'])}.mp3"
            out_path = AUDIO_DIR / filename
            rel_url = f"assets/audio/{filename}"
            if out_path.exists() and not args.force:
                items_map[t["idiom"]] = rel_url
                skipped += 1
            else:
                pending.append((idx, t, out_path, rel_url))

        print(f"  已跳過（已存在）：{skipped} 筆；待產生：{len(pending)} 筆")

        async def run_edge_batch() -> None:
            nonlocal generated, failed
            sem = asyncio.Semaphore(max(1, args.concurrency))
            lock = asyncio.Lock()
            done_since_save = 0
            total_pending = len(pending)
            completed = 0

            async def worker(item_tuple: tuple[int, dict, Path, str]) -> None:
                nonlocal generated, failed, done_since_save, completed
                _, t, out_path, rel_url = item_tuple
                spoken_text = overrides.get(t["idiom"], t["idiom"])
                async with sem:
                    last_err = None
                    for attempt in range(1, 4):
                        try:
                            await _edge_save_mp3(spoken_text, out_path, args.voice, args.rate)
                            if out_path.exists() and out_path.stat().st_size > 0:
                                last_err = None
                                break
                            raise RuntimeError("產出檔案大小為 0")
                        except Exception as err:
                            last_err = err
                            if attempt < 3:
                                await asyncio.sleep(0.8 * attempt)
                    if args.delay > 0:
                        await asyncio.sleep(args.delay)

                async with lock:
                    completed += 1
                    if last_err is None:
                        items_map[t["idiom"]] = rel_url
                        generated += 1
                        done_since_save += 1
                        if completed <= 20 or completed % 50 == 0 or completed == total_pending:
                            print(
                                f"  [{completed}/{total_pending}] 完成：{t['idiom']} -> {out_path.name} ({out_path.stat().st_size} bytes)",
                                flush=True,
                            )
                        if done_since_save >= 25:
                            save_manifest(manifest, args.voice)
                            done_since_save = 0
                    else:
                        failed += 1
                        print(
                            f"  [{completed}/{total_pending}] 失敗：{t['idiom']} | {last_err}",
                            file=sys.stderr,
                            flush=True,
                        )

            await asyncio.gather(*(worker(p) for p in pending))

        if pending:
            asyncio.run(run_edge_batch())
    else:
        for idx, t in enumerate(targets, start=1):
            filename = f"{sanitize_filename(t['idKey'])}.mp3"
            out_path = AUDIO_DIR / filename
            rel_url = f"assets/audio/{filename}"

            if out_path.exists() and not args.force:
                items_map[t["idiom"]] = rel_url
                skipped += 1
                print(f"  [{idx}/{len(targets)}] 跳過（已存在）：{t['idiom']} -> {filename}")
                continue

            try:
                ssml = build_ssml(t["idiom"], t["zhuyin"], args.voice, args.rate)
                audio_bytes = synthesize_azure_mp3(ssml, args.key, args.region)
                out_path.write_bytes(audio_bytes)
                items_map[t["idiom"]] = rel_url
                generated += 1
                print(
                    f"  [{idx}/{len(targets)}] 完成：{t['idiom']} ({t['zhuyin']}) -> {filename} ({len(audio_bytes)} bytes)"
                )
                save_manifest(manifest, args.voice)
            except urllib.error.HTTPError as err:
                failed += 1
                body = err.read().decode("utf-8", errors="ignore")
                print(
                    f"  [{idx}/{len(targets)}] 失敗 HTTP {err.code}：{t['idiom']} | {body[:200]}",
                    file=sys.stderr,
                )
            except Exception as err:
                failed += 1
                print(
                    f"  [{idx}/{len(targets)}] 失敗：{t['idiom']} | {err}",
                    file=sys.stderr,
                )

            if args.delay > 0 and idx < len(targets):
                time.sleep(args.delay)

    save_manifest(manifest, args.voice)
    print(
        f"\n完成！新產生 {generated} 個、跳過 {skipped} 個、失敗 {failed} 個。"
        f"\n音檔清單已寫入：{MANIFEST_PATH}"
    )
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
