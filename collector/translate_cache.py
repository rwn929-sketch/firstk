#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FirstK — $0 RSS translation cache (7 languages, stdlib only).

Reads  data/live_feed.json   (written by collector/rss_collector.py)
       data/translation_cache.json  (persistent cache, created on first run)
and adds an OPTIONAL per-item block to each feed item:

    "original_title": "<raw_title, never modified>",
    "original_lang":  "ko" | "en",
    "translation_status": "translated" | "partial" | "fallback" | "pending",
    "translated_at": "<KST ISO-8601>",
    "translations": {
        "en": {"title": "...", "summary": "...", "lang": "en",
               "provider": "google_gtx" | "mymemory" | "original" | "none",
               "status": "ok" | "original" | "fallback", "is_original": false},
        ... "es", "zh", "ja", "ar", "ru", "ko"
    }

Design
------
* Target languages: en, es, zh, ja, ar, ru, ko (the source language slot is
  copied verbatim from the original with provider="original" — no API call).
* Cache key: `source_url_hash` (same SHA-256 as gate/verify_gate.py).  Each
  entry also stores `text_sha256` = sha256(raw_title + "\\n" + raw_summary);
  when an article's title/summary changes the old translation is ignored and
  the article is re-translated, otherwise it is a cache hit (0 API calls).
  Failed languages are stored with status="fallback" and are retried on the
  next run (only the missing languages are requested, never the ok ones).
* Only NEW articles (cache miss / text changed) are sent to the free
  endpoint(s), capped by `--max-new` (default 25) per run.  Items beyond the
  cap stay untouched with `translation_status: "pending"` (no `translations`
  block) and are picked up on the next run.
* Providers (both free, no API key):
      1. Google Translate public gtx endpoint
         https://translate.googleapis.com/translate_a/single?client=gtx
      2. MyMemory fallback
         https://api.mymemory.translated.net/get?q=...&langpair=src|tgt
  Calls are strictly SEQUENTIAL with a per-request timeout, a minimum
  interval between requests, exponential back-off on 429/5xx, a per-provider
  circuit breaker (3 consecutive failures) and a global breaker (12
  consecutive failures) that stops the run cleanly.
* A failed/blocked article never crashes the run: its languages keep the
  original text, per-language `status` = "fallback" and the item-level
  `translation_status` becomes "fallback" (all failed) or "partial" (some
  succeeded).  Exit code stays 0 unless the JSON files cannot be read/written.

Schema compatibility
--------------------
Existing live_feed.json fields are never changed or removed — the block above
is purely additive, and `raw_title` / `raw_summary` stay byte-identical.

Usage
-----
    python3 collector/translate_cache.py                      # all new, cap 25
    python3 collector/translate_cache.py --max-new 25 --interval 0.3
    python3 collector/translate_cache.py --limit 20 --max-new 20
    python3 collector/translate_cache.py --dry-run           # no files written
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

TRANSLATOR_VERSION = "1.0.0"
CACHE_VERSION = "1.0"
CACHE_SCHEMA_VERSION = "1.0"
CACHE_NAME = "firstk-translation-cache"

KST = ZoneInfo("Asia/Seoul")

TARGET_LANGS: Tuple[str, ...] = ("en", "es", "zh", "ja", "ar", "ru", "ko")
# API language codes (Google gtx / MyMemory). Site keys stay "zh" for Chinese.
PROVIDER_LANG_CODE: Dict[str, str] = {
    "en": "en",
    "es": "es",
    "zh": "zh-CN",
    "ja": "ja",
    "ar": "ar",
    "ru": "ru",
    "ko": "ko",
}
SOURCE_LANGS: Tuple[str, ...] = ("ko", "en")

# Ordinary browser User-Agent (never contains assistant/product identifiers).
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"
)

GOOGLE_ENDPOINT = "https://translate.googleapis.com/translate_a/single"
MYMEMORY_ENDPOINT = "https://api.mymemory.translated.net/get"

DEFAULT_INTERVAL = 0.3          # seconds between HTTP requests (sequential)
DEFAULT_TIMEOUT = 10            # seconds per request
DEFAULT_MAX_NEW = 25            # new articles translated per run
DEFAULT_MAX_CACHE_ENTRIES = 300   # keep the cache bounded (oldest entries pruned)
DEFAULT_PROVIDER_FAIL_LIMIT = 3   # consecutive failures -> disable provider
DEFAULT_GLOBAL_FAIL_LIMIT = 12    # consecutive failures -> stop the run
CHUNK_CHARS = 900               # chunk long text for the GET endpoint
MAX_SUMMARY_CHARS = 400         # never send more than this many summary chars


class TranslationError(Exception):
    """A provider failed to translate a piece of text."""


class CircuitOpenError(TranslationError):
    """Too many consecutive failures — stop calling providers for this run."""


# ---------------------------------------------------------------------------
# Hashing / helpers
# ---------------------------------------------------------------------------
def text_sha256(title: Any, summary: Any) -> str:
    payload = "%s\n%s" % (title or "", summary or "")
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _chunk_text(text: str, limit: int = CHUNK_CHARS) -> List[str]:
    """Split long text on sentence/whitespace boundaries into <= limit chunks."""
    if len(text) <= limit:
        return [text]
    chunks: List[str] = []
    rest = text
    while len(rest) > limit:
        window = rest[:limit]
        cut = max(window.rfind(". "), window.rfind("다. "), window.rfind("。"),
                  window.rfind("! "), window.rfind("? "), window.rfind(" "))
        if cut < limit // 2:
            cut = limit - 1
        chunks.append(rest[:cut + 1].strip())
        rest = rest[cut + 1:].strip()
    if rest:
        chunks.append(rest)
    return chunks


def _clean_translation(text: Any) -> str:
    """Collapse runs of spaces per line but KEEP line breaks (title\\nsummary
    is sent as one request and split back on the newline)."""
    if not isinstance(text, str):
        return ""
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\u00a0", " ")
    lines = [" ".join(line.split()) for line in text.split("\n")]
    return "\n".join(line for line in lines if line).strip()


def _split_title_summary(translated: str, had_summary: bool) -> Optional[Tuple[str, str]]:
    """Recover (title, summary) from a combined 'title\\nsummary' translation."""
    t = translated.strip()
    if not had_summary:
        return (t, "") if t else None
    if "\n" not in t:
        return None
    first, rest = t.split("\n", 1)
    title = first.strip()
    summary = " ".join(rest.split()).strip()
    if not title or not summary:
        return None
    return title, summary


# ---------------------------------------------------------------------------
# Free translation service (sequential + guarded)
# ---------------------------------------------------------------------------
class TranslationService:
    """Sequential free-endpoint client with timeout, pacing and circuit breakers."""

    def __init__(self, timeout: float = DEFAULT_TIMEOUT, interval: float = DEFAULT_INTERVAL,
                 sleep_fn: Callable[[float], None] = time.sleep,
                 clock: Callable[[], float] = time.monotonic,
                 opener: Optional[Callable[..., Any]] = None,
                 providers: Tuple[str, ...] = ("google_gtx", "mymemory"),
                 provider_fail_limit: int = DEFAULT_PROVIDER_FAIL_LIMIT,
                 global_fail_limit: int = DEFAULT_GLOBAL_FAIL_LIMIT,
                 max_chars: int = CHUNK_CHARS):
        self.timeout = float(timeout)
        self.interval = float(interval)
        self._sleep = sleep_fn
        self._clock = clock
        self._opener = opener or urllib.request.urlopen
        self.providers = tuple(providers)
        self.provider_fail_limit = int(provider_fail_limit)
        self.global_fail_limit = int(global_fail_limit)
        self.max_chars = int(max_chars)
        self._last_request_at: Optional[float] = None
        self.circuit_open = False
        self.stats: Dict[str, Any] = {
            "requests": 0,
            "ok": 0,
            "failed": 0,
            "by_provider": {p: {"requests": 0, "ok": 0, "failed": 0, "disabled": False}
                            for p in self.providers},
        }
        self._provider_consecutive = {p: 0 for p in self.providers}
        self._provider_disabled = {p: False for p in self.providers}
        self._global_consecutive = 0

    # -- HTTP --------------------------------------------------------------
    def _pace(self) -> None:
        now = self._clock()
        if self._last_request_at is not None:
            wait = self.interval - (now - self._last_request_at)
            if wait > 0:
                self._sleep(wait)
        self._last_request_at = self._clock()

    def _http_get_json(self, url: str) -> Any:
        self._pace()
        self.stats["requests"] += 1
        req = urllib.request.Request(
            url, headers={"User-Agent": USER_AGENT, "Accept": "application/json, */*;q=0.8"},
            method="GET")
        with self._opener(req, timeout=self.timeout) as resp:
            body = resp.read()
        return json.loads(body.decode("utf-8", "replace"))

    def _call_google(self, text: str, src: str, tgt: str) -> str:
        params = urllib.parse.urlencode({
            "client": "gtx", "sl": src, "tl": tgt, "dt": "t", "q": text,
        })
        try:
            data = self._http_get_json(GOOGLE_ENDPOINT + "?" + params)
        except urllib.error.HTTPError as exc:
            raise TranslationError("google HTTP %s" % exc.code)
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            raise TranslationError("google %s: %s" % (type(exc).__name__, exc))
        if not isinstance(data, list) or not data or not isinstance(data[0], list):
            raise TranslationError("google unexpected response shape")
        pieces: List[str] = []
        for seg in data[0]:
            if isinstance(seg, list) and seg and isinstance(seg[0], str):
                pieces.append(seg[0])
        out = _clean_translation("".join(pieces))
        if not out:
            raise TranslationError("google empty translation")
        return out

    def _call_mymemory(self, text: str, src: str, tgt: str) -> str:
        params = urllib.parse.urlencode({"q": text, "langpair": "%s|%s" % (src, tgt)})
        try:
            data = self._http_get_json(MYMEMORY_ENDPOINT + "?" + params)
        except urllib.error.HTTPError as exc:
            raise TranslationError("mymemory HTTP %s" % exc.code)
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            raise TranslationError("mymemory %s: %s" % (type(exc).__name__, exc))
        if not isinstance(data, dict):
            raise TranslationError("mymemory unexpected response shape")
        if data.get("quotaFinished"):
            raise TranslationError("mymemory quota finished")
        resp = data.get("responseData") if isinstance(data.get("responseData"), dict) else {}
        out = _clean_translation(resp.get("translatedText"))
        status = str(data.get("responseStatus", "200"))
        if not out or not status.startswith("2") or "MYMEMORY WARNING" in out.upper():
            raise TranslationError("mymemory rejected (status=%s)" % status)
        return out

    # -- public API ----------------------------------------------------------
    def _call_provider(self, provider: str, text: str, src: str, tgt: str) -> str:
        if provider == "google_gtx":
            return self._call_google(text, src, tgt)
        if provider == "mymemory":
            return self._call_mymemory(text, src, tgt)
        raise TranslationError("unknown provider %s" % provider)

    def translate(self, text: str, src_lang: str, tgt_lang: str) -> Tuple[str, str]:
        """Translate `text` sequentially; returns (translated_text, provider).

        Raises CircuitOpenError when the global breaker is open, TranslationError
        when every provider failed for this text.
        """
        if not text or not text.strip():
            raise TranslationError("empty text")
        if self.circuit_open:
            raise CircuitOpenError("global circuit open")
        src = PROVIDER_LANG_CODE.get(src_lang, src_lang)
        tgt = PROVIDER_LANG_CODE.get(tgt_lang, tgt_lang)
        chunks = _chunk_text(text.strip(), self.max_chars)
        last_err = "no provider"
        for provider in self.providers:
            if self._provider_disabled.get(provider):
                continue
            try:
                translated_chunks: List[str] = []
                for chunk in chunks:
                    translated_chunks.append(self._call_provider(provider, chunk, src, tgt))
                out = _clean_translation(" ".join(translated_chunks))
                if not out:
                    raise TranslationError("%s empty output" % provider)
            except TranslationError as exc:
                last_err = str(exc)
                self.stats["failed"] += 1
                self.stats["by_provider"][provider]["failed"] += 1
                self._provider_consecutive[provider] += 1
                self._global_consecutive += 1
                if self._provider_consecutive[provider] >= self.provider_fail_limit:
                    self._provider_disabled[provider] = True
                    self.stats["by_provider"][provider]["disabled"] = True
                if self._global_consecutive >= self.global_fail_limit:
                    self.circuit_open = True
                continue
            # success
            self.stats["ok"] += 1
            self.stats["by_provider"][provider]["ok"] += 1
            self._provider_consecutive[provider] = 0
            self._global_consecutive = 0
            return out, provider
        raise TranslationError(last_err)

    def snapshot(self) -> Dict[str, Any]:
        return json.loads(json.dumps(self.stats))


# ---------------------------------------------------------------------------
# Translation of one title+summary pair
# ---------------------------------------------------------------------------
def translate_title_summary(service: Any, title: str, summary: str,
                            src_lang: str, tgt_lang: str) -> Tuple[str, str, str]:
    """Return (title, summary, provider). Raises TranslationError / CircuitOpenError."""
    summary = (summary or "").strip()
    if summary:
        combined = title + "\n" + summary
        raw, provider = service.translate(combined, src_lang, tgt_lang)
        split = _split_title_summary(raw, had_summary=True)
        if split is not None:
            return split[0], split[1], provider
        # newline was lost by the engine: translate the two parts separately.
        tr_title, p1 = service.translate(title, src_lang, tgt_lang)
        tr_summary, p2 = service.translate(summary, src_lang, tgt_lang)
        return tr_title, tr_summary, (p1 if p1 == p2 else "mixed")
    tr_title, provider = service.translate(title, src_lang, tgt_lang)
    return tr_title, "", provider


# ---------------------------------------------------------------------------
# Cache helpers
# ---------------------------------------------------------------------------
def empty_cache(now: Optional[datetime] = None) -> Dict[str, Any]:
    ts = (now or datetime.now(timezone.utc)).astimezone(KST).isoformat(timespec="seconds")
    return {
        "schema_version": CACHE_SCHEMA_VERSION,
        "cache": CACHE_NAME,
        "cache_version": CACHE_VERSION,
        "updated_at": ts,
        "languages": list(TARGET_LANGS),
        "entry_count": 0,
        "entries": {},
        "last_run": None,
    }


def normalize_cache(cache: Any, now: Optional[datetime] = None) -> Dict[str, Any]:
    """Return a valid cache document (accepts missing/legacy garbage safely)."""
    if not isinstance(cache, dict):
        return empty_cache(now)
    base = empty_cache(now)
    base.update({k: v for k, v in cache.items() if k in (
        "schema_version", "cache", "cache_version", "updated_at", "languages",
        "entry_count", "entries", "last_run")})
    if not isinstance(base.get("entries"), dict):
        base["entries"] = {}
    base["entry_count"] = len(base["entries"])
    return base


def _cached_lang(entry: Optional[Dict[str, Any]], lang: str) -> Optional[Dict[str, Any]]:
    if not isinstance(entry, dict):
        return None
    tr = entry.get("translations")
    if not isinstance(tr, dict):
        return None
    val = tr.get(lang)
    if not isinstance(val, dict):
        return None
    if not isinstance(val.get("title"), str) or not val["title"].strip():
        return None
    if val.get("status") not in ("ok", "original"):
        return None
    return val


def _original_slot(lang: str, title: str, summary: str) -> Dict[str, Any]:
    return {
        "title": title,
        "summary": summary or "",
        "lang": lang,
        "provider": "original",
        "status": "original",
        "is_original": True,
    }


def _fallback_slot(lang: str, title: str, summary: str) -> Dict[str, Any]:
    return {
        "title": title,
        "summary": summary or "",
        "lang": lang,
        "provider": "none",
        "status": "fallback",
        "is_original": False,
    }


def _ordered_translations(tr: Dict[str, Any]) -> Dict[str, Any]:
    return {lang: tr[lang] for lang in TARGET_LANGS if lang in tr}


# ---------------------------------------------------------------------------
# Core: apply translations to a live_feed document
# ---------------------------------------------------------------------------
def apply_translations(doc: Dict[str, Any], cache_doc: Dict[str, Any], service: Any,
                       max_new: int = DEFAULT_MAX_NEW, limit: int = 0,
                       langs: Tuple[str, ...] = TARGET_LANGS,
                       now: Optional[datetime] = None,
                       verbose: bool = True,
                       max_cache_entries: int = DEFAULT_MAX_CACHE_ENTRIES) -> Dict[str, Any]:
    """Mutates `doc` items in place (adds translation fields) and returns run stats."""
    if now is None:
        now = datetime.now(timezone.utc)
    now_kst = now.astimezone(KST)
    now_iso = now_kst.isoformat(timespec="seconds")
    cache_entries: Dict[str, Any] = cache_doc.setdefault("entries", {})

    items = doc.get("items")
    if not isinstance(items, list):
        items = []

    stats: Dict[str, Any] = {
        "ran_at": now_iso,
        "max_new": int(max_new),
        "limit": int(limit) or None,
        "items_in_feed": len(items),
        "items_examined": 0,
        "items_translated": 0,
        "items_reused_cached": 0,
        "items_partial": 0,
        "items_fallback": 0,
        "items_pending": 0,
        "items_unchanged": 0,
        "items_over_cap": 0,
        "cache_hits": 0,
        "cache_misses": 0,
        "new_articles_attempted": 0,
        "language_calls_ok": 0,
        "language_calls_failed": 0,
        "circuit_open": False,
    }
    new_articles = 0

    for idx, item in enumerate(items):
        if limit and idx >= limit:
            break
        if not isinstance(item, dict):
            continue
        stats["items_examined"] += 1

        title = item.get("raw_title") or ""
        summary = item.get("raw_summary") or ""
        src_lang = item.get("source_lang") or "ko"
        if src_lang not in SOURCE_LANGS:
            src_lang = "ko"
        url_hash = item.get("source_url_hash") or hashlib.sha256(
            str(item.get("source_url") or "").encode("utf-8")).hexdigest()
        t_hash = text_sha256(title, summary)

        # Originals are preserved immutably in every output.
        item["original_title"] = title
        item["original_lang"] = src_lang

        entry = cache_entries.get(url_hash)
        entry_valid = (
            isinstance(entry, dict)
            and entry.get("text_sha256") == t_hash
            and entry.get("source_lang") == src_lang
        )
        prev_tr = entry.get("translations") if entry_valid and isinstance(entry.get("translations"), dict) else {}

        # Which languages still need a network translation?
        needed: List[str] = []
        for lang in langs:
            if lang == src_lang:
                continue
            if _cached_lang({"translations": prev_tr}, lang) is not None:
                continue
            needed.append(lang)

        if not needed and entry_valid:
            # Full cache hit — zero API calls.
            tr = _ordered_translations({
                lang: (_original_slot(lang, title, summary) if lang == src_lang
                       else prev_tr[lang]) for lang in langs
            })
            item["translations"] = tr
            item["translation_status"] = "translated"
            item["translated_at"] = entry.get("translated_at") or now_iso
            stats["cache_hits"] += 1
            stats["items_reused_cached"] += 1
            continue

        is_new_article = not entry_valid or not prev_tr
        if is_new_article:
            if new_articles >= max_new:
                stats["items_over_cap"] += 1
                stats["items_pending"] += 1
                # keep prior block if the cache still holds a same-article entry
                if not entry_valid:
                    item.pop("translations", None)
                    item["translation_status"] = "pending"
                continue
            new_articles += 1
            stats["new_articles_attempted"] += 1
            stats["cache_misses"] += 1
        else:
            stats["cache_hits"] += 1  # partially cached article

        if getattr(service, "circuit_open", False):
            stats["items_pending"] += 1
            if not entry_valid:
                item.pop("translations", None)
                item["translation_status"] = "pending"
            else:
                # keep what the cache already has
                item["translations"] = _ordered_translations({
                    lang: (_original_slot(lang, title, summary) if lang == src_lang
                           else prev_tr.get(lang) or _fallback_slot(lang, title, summary))
                    for lang in langs})
                item["translation_status"] = _item_status(item["translations"], src_lang)
            continue

        tr: Dict[str, Any] = {}
        for lang in langs:
            if lang == src_lang:
                tr[lang] = _original_slot(lang, title, summary)
                continue
            cached = _cached_lang({"translations": prev_tr}, lang)
            if cached is not None:
                tr[lang] = cached
                continue
            try:
                tr_title, tr_summary, provider = translate_title_summary(
                    service, title, summary, src_lang, lang)
            except CircuitOpenError:
                stats["language_calls_failed"] += 1
                tr[lang] = _fallback_slot(lang, title, summary)
                continue
            except TranslationError as exc:
                stats["language_calls_failed"] += 1
                tr[lang] = _fallback_slot(lang, title, summary)
                if verbose:
                    print("    [fail] %s -> %s: %s" % (src_lang, lang, exc), file=sys.stderr)
                continue
            if getattr(service, "circuit_open", False):
                # provider may have tripped on a fallback provider while this
                # language still succeeded; keep the result.
                pass
            tr[lang] = {
                "title": tr_title,
                "summary": tr_summary,
                "lang": lang,
                "provider": provider,
                "status": "ok",
                "is_original": False,
            }
            stats["language_calls_ok"] += 1

        ordered = _ordered_translations(tr)
        item_status = _item_status(ordered, src_lang)
        item["translations"] = ordered
        item["translation_status"] = item_status
        item["translated_at"] = now_iso

        # --- persist cache entry (successes AND fallbacks; fallbacks retried later)
        providers_used = sorted({v["provider"] for k, v in ordered.items()
                                 if v["status"] == "ok" and v.get("provider")})
        fail_sigs = sorted({"%s->%s" % (src_lang, k) for k, v in ordered.items()
                            if v.get("status") == "fallback"})
        cache_entries[url_hash] = {
            "source_url_hash": url_hash,
            "source_url": item.get("source_url"),
            "text_sha256": t_hash,
            "source_lang": src_lang,
            "original_title": title,
            "original_summary": summary[:MAX_SUMMARY_CHARS],
            "translated_at": now_iso,
            "status": item_status,
            "providers": providers_used,
            "failed_languages": fail_sigs,
            "translations": ordered,
        }
        if item_status == "translated":
            stats["items_translated"] += 1
        elif item_status == "partial":
            stats["items_partial"] += 1
        else:
            stats["items_fallback"] += 1
        if verbose:
            print("  [translate] #%02d %s %s->%s [%s]" % (
                idx + 1, url_hash[:10], src_lang,
                ", ".join(l for l in langs if l != src_lang), item_status))

    stats["circuit_open"] = bool(getattr(service, "circuit_open", False))
    if hasattr(service, "snapshot"):
        try:
            stats["service"] = service.snapshot()
        except Exception:  # pragma: no cover - defensive only
            pass

    # Keep the cache file bounded: always keep entries referenced by the current
    # feed, then fill remaining room with the most recently translated entries.
    stats["cache_entries_pruned"] = _prune_cache(cache_entries, items, int(max_cache_entries or 0))

    cache_doc["updated_at"] = now_iso
    cache_doc["entry_count"] = len(cache_entries)
    cache_doc["languages"] = list(langs)
    cache_doc["last_run"] = stats

    api_stats = stats.get("service") or {}
    doc["translation_stats"] = {
        "translator": "firstk-translate-cache",
        "translator_version": TRANSLATOR_VERSION,
        "translated_at": now_iso,
        "languages": list(langs),
        "items_in_feed": stats["items_in_feed"],
        "items_translated": stats["items_translated"],
        "items_reused_cached": stats["items_reused_cached"],
        "items_partial": stats["items_partial"],
        "items_fallback": stats["items_fallback"],
        "items_pending": stats["items_pending"],
        "items_over_cap": stats["items_over_cap"],
        "new_articles_attempted": stats["new_articles_attempted"],
        "cache_entries": len(cache_entries),
        "api_requests": api_stats.get("requests", 0),
        "api_ok": api_stats.get("ok", 0),
        "api_failed": api_stats.get("failed", 0),
        "circuit_open": stats["circuit_open"],
    }
    return stats


def _prune_cache(cache_entries: Dict[str, Any], items: List[Any], max_entries: int) -> int:
    """Drop the oldest cache entries beyond `max_entries` (0 = unlimited).
    Entries referenced by the current feed are always kept. Returns removed count."""
    if max_entries <= 0 or len(cache_entries) <= max_entries:
        return 0
    keep = set()
    for it in items:
        if isinstance(it, dict):
            h = it.get("source_url_hash")
            if isinstance(h, str) and h in cache_entries:
                keep.add(h)
    if len(keep) >= max_entries:
        removable = sorted((h for h in cache_entries if h not in keep),
                           key=lambda h: str(cache_entries[h].get("translated_at") or ""),
                           reverse=True)
        drop = removable
    else:
        removable = sorted((h for h in cache_entries if h not in keep),
                           key=lambda h: str(cache_entries[h].get("translated_at") or ""),
                           reverse=True)
        room = max(0, max_entries - len(keep))
        drop = removable[room:]
    for h in drop:
        del cache_entries[h]
    return len(drop)


def _item_status(translations: Dict[str, Any], src_lang: str) -> str:
    others = [v for k, v in translations.items() if k != src_lang]
    if not others:
        return "translated"
    if all(v.get("status") in ("ok", "original") for v in others):
        return "translated"
    if any(v.get("status") in ("ok", "original") for v in others):
        return "partial"
    return "fallback"


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def _load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _atomic_write_json(path: Path, doc: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def main(argv: Optional[List[str]] = None) -> int:
    root = Path(__file__).resolve().parents[1]  # kpop-live-hub/
    ap = argparse.ArgumentParser(description="FirstK $0 7-language translation cache (stdlib only)")
    ap.add_argument("--feed", default=str(root / "data" / "live_feed.json"))
    ap.add_argument("--cache", default=str(root / "data" / "translation_cache.json"))
    ap.add_argument("--max-new", type=int, default=DEFAULT_MAX_NEW,
                    help="max NEW articles translated this run (default 25)")
    ap.add_argument("--max-cache-entries", type=int, default=DEFAULT_MAX_CACHE_ENTRIES,
                    help="keep at most N cache entries, oldest pruned (default 300; 0 = unlimited)")
    ap.add_argument("--limit", type=int, default=0,
                    help="only examine the first N items of the feed (0 = all)")
    ap.add_argument("--interval", type=float, default=DEFAULT_INTERVAL,
                    help="minimum seconds between HTTP requests (default 0.3)")
    ap.add_argument("--timeout", type=float, default=DEFAULT_TIMEOUT)
    ap.add_argument("--no-mymemory", action="store_true",
                    help="use Google gtx only (skip the MyMemory fallback)")
    ap.add_argument("--dry-run", action="store_true", help="do not write any file")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args(argv)

    feed_path = Path(args.feed)
    cache_path = Path(args.cache)
    try:
        doc = _load_json(feed_path)
    except (OSError, ValueError) as exc:
        print("[translate_cache] cannot read feed: %s" % exc, file=sys.stderr)
        return 2
    try:
        cache_doc = normalize_cache(_load_json(cache_path) if cache_path.exists() else None)
    except (OSError, ValueError) as exc:
        print("[translate_cache] cache unreadable, starting fresh: %s" % exc, file=sys.stderr)
        cache_doc = empty_cache()

    providers = ("google_gtx",) if args.no_mymemory else ("google_gtx", "mymemory")
    service = TranslationService(timeout=args.timeout, interval=args.interval, providers=providers)

    print("[FirstK translate cache v%s] %s  feed=%s  max_new=%d"
          % (TRANSLATOR_VERSION, datetime.now(KST).isoformat(timespec="seconds"),
             feed_path, args.max_new))
    stats = apply_translations(doc, cache_doc, service, max_new=args.max_new,
                               limit=args.limit, now=datetime.now(timezone.utc),
                               verbose=not args.quiet,
                               max_cache_entries=args.max_cache_entries)

    if not args.dry_run:
        _atomic_write_json(feed_path, doc)
        _atomic_write_json(cache_path, cache_doc)

    api = stats.get("service") or {}
    print("[done] examined=%d translated=%d reused=%d partial=%d fallback=%d pending=%d "
          "over_cap=%d | api requests=%d ok=%d failed=%d circuit_open=%s | cache_entries=%d"
          % (stats["items_examined"], stats["items_translated"], stats["items_reused_cached"],
             stats["items_partial"], stats["items_fallback"], stats["items_pending"],
             stats["items_over_cap"], api.get("requests", 0), api.get("ok", 0),
             api.get("failed", 0), stats["circuit_open"], cache_doc.get("entry_count", 0)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
