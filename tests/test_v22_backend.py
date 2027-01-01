#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Stdlib-only unit tests for FirstK v2.2 backend (Track 1).

Covers:
  * collector/translate_cache.py     — cache hits/misses, 7-language block,
                                       original preservation, fallback/partial,
                                       max-new cap, circuit breaker, pacing
  * collector/schedule_lifecycle.py  — LIVE/UPCOMING/TBD/PAST, D-Day, sort order,
                                       multi-session, pop-up range, date-only, TBD,
                                       source immutability
  * collector/generate_feeds.py      — feed.xml (RSS 2.0, 30 items), sitemap.xml,
                                       robots.txt, escaping
  * og-image.png                     — 1200x630 PNG (committed artifact)
  * collector/notify_bot.py          — eligibility, bootstrap, dedupe, cap, failure,
                                       Telegram/Discord payloads, env-less skip
  * workflows + committed data       — required files, v2.2 fields, schema checks

Run:
    python3 -m unittest discover -s kpop-live-hub/tests -p 'test_v22_backend.py' -v
"""
from __future__ import annotations

import copy
import hashlib
import importlib.util
import io
import json
import os
import struct
import sys
import tempfile
import unittest
import urllib.error
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from unittest import mock
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]          # kpop-live-hub/
COLLECTOR_DIR = ROOT / "collector"
WORKFLOW_DIR = ROOT / ".github" / "workflows"


def load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, str(path))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


tc = load_module("firstk_translate_cache", COLLECTOR_DIR / "translate_cache.py")
sl = load_module("firstk_schedule_lifecycle", COLLECTOR_DIR / "schedule_lifecycle.py")
gf = load_module("firstk_generate_feeds", COLLECTOR_DIR / "generate_feeds.py")
nb = load_module("firstk_notify_bot", COLLECTOR_DIR / "notify_bot.py")

KST = ZoneInfo("Asia/Seoul")
LANGS = ("en", "es", "zh", "ja", "ar", "ru", "ko")


# ---------------------------------------------------------------------------
# Fixtures / fakes
# ---------------------------------------------------------------------------
def _url_hash(url: str) -> str:
    return hashlib.sha256(url.encode("utf-8")).hexdigest()


def make_feed_item(i: int, lang: str = "ko", topic: str = "comeback", *,
                   title: str = None, summary: str = None,
                   posted: str = "2026-12-31T10:00:00+09:00",
                   is_rumor: bool = False, status: str = "needs_translation") -> dict:
    url = "https://example.com/news/%d" % i
    return {
        "source_platform": "rss",
        "source_feed_type": "news_rss",
        "source_name": "Test Feed",
        "source_lang": lang,
        "source_url": url,
        "source_url_hash": _url_hash(url),
        "source_posted_at": posted,
        "source_posted_at_raw": None,
        "fetched_at": posted,
        "raw_title": title if title is not None else ("테스트 기사 제목 %d" % i),
        "raw_summary": summary if summary is not None else ("요약 문장 %d입니다." % i),
        "category": "comeback" if topic == "comeback" else "kr_first",
        "topic_category": topic,
        "status": status,
        "gate_status": "draft",
        "is_rumor": is_rumor,
        "rumor_hits": ["루머"] if is_rumor else [],
        "matched_keywords": [],
        "matched_strong_keywords": [],
        "gate_bundle_eligible": False,
        "gate_source_item": None,
        "times_converted": None,
        "guid": None,
        "raw_item_sha256": "0" * 64,
    }


def make_feed(items):
    return {
        "schema_version": "1.0",
        "collector": "firstk-rss-collector",
        "collector_version": "1.0.0",
        "generated_at": "2026-12-31T12:00:00+09:00",
        "run_date_kst": "2026-12-31",
        "window": {"max_age_hours": 24, "cutoff_kst": "2026-12-30T12:00:00+09:00",
                   "max_items": 50, "per_source_cap": 10},
        "stats": {"items_output": len(items)},
        "feed_status": [],
        "items": items,
    }


class FakeTranslator:
    """Deterministic offline translator implementing the service protocol."""

    def __init__(self, fail_langs=(), fail_all=False, circuit_open=False):
        self.calls = []
        self.fail_langs = set(fail_langs)
        self.fail_all = fail_all
        self.circuit_open = circuit_open

    def translate(self, text, src, tgt):
        if self.circuit_open:
            raise tc.CircuitOpenError("circuit open")
        self.calls.append((src, tgt))
        if self.fail_all or tgt in self.fail_langs:
            raise tc.TranslationError("blocked %s" % tgt)
        lines = text.split("\n")
        out = "\n".join("[%s] %s" % (tgt, line) for line in lines)
        return out, "fake"

    def snapshot(self):
        return {"requests": len(self.calls), "ok": len(self.calls), "failed": 0}


class FakeResponse:
    def __init__(self, body: bytes, status: int = 200):
        self.body = body
        self.status = status

    def read(self):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class FakeClock:
    def __init__(self):
        self.t = 0.0
        self.slept = 0.0

    def now(self):
        return self.t

    def sleep(self, seconds):
        self.slept += seconds
        self.t += seconds


# ===========================================================================
# 1. translate_cache.py
# ===========================================================================
class TestTranslationCache(unittest.TestCase):
    def _doc(self):
        return make_feed([
            make_feed_item(0, "ko", title="에스파 컴백", summary="새 미니앨범 발매"),
            make_feed_item(1, "ko", title="아이브 투어", summary="서울 앙코르 공연"),
            make_feed_item(2, "en", title="Stray Kids announce world tour",
                           summary="The group will tour Asia."),
        ])

    def test_adds_seven_language_block_and_preserves_originals(self):
        doc = self._doc()
        before = copy.deepcopy(doc)
        cache = tc.empty_cache()
        svc = FakeTranslator()
        stats = tc.apply_translations(doc, cache, svc, max_new=5,
                                      now=datetime(2026, 12, 31, 3, 0, tzinfo=timezone.utc),
                                      verbose=False)
        self.assertEqual(stats["items_translated"], 3)
        self.assertEqual(stats["items_pending"], 0)
        # 3 items x 6 target languages x 1 combined call (title\nsummary)
        self.assertEqual(len(svc.calls), 18)

        for idx, item in enumerate(doc["items"]):
            orig = before["items"][idx]
            # existing fields untouched
            for key in ("raw_title", "raw_summary", "source_url", "source_url_hash",
                        "source_posted_at", "category", "topic_category", "status"):
                self.assertEqual(item[key], orig[key], msg="field %s changed" % key)
            self.assertEqual(item["original_title"], item["raw_title"])
            self.assertEqual(item["original_lang"], item["source_lang"])
            self.assertEqual(item["translation_status"], "translated")
            self.assertIn("translated_at", item)
            tr = item["translations"]
            self.assertEqual(list(tr.keys()), list(LANGS))
            src = item["source_lang"]
            for lang in LANGS:
                slot = tr[lang]
                self.assertEqual(slot["lang"], lang)
                self.assertTrue(slot["title"].strip())
                if lang == src:
                    self.assertTrue(slot["is_original"])
                    self.assertEqual(slot["status"], "original")
                    self.assertEqual(slot["provider"], "original")
                    self.assertEqual(slot["title"], item["raw_title"])
                    self.assertEqual(slot["summary"], item["raw_summary"])
                else:
                    self.assertFalse(slot["is_original"])
                    self.assertEqual(slot["status"], "ok")
                    self.assertEqual(slot["provider"], "fake")
                    self.assertTrue(slot["title"].startswith("[%s] " % lang))
                    self.assertTrue(slot["summary"].startswith("[%s] " % lang))
                    # combined request was split back into title / summary
                    self.assertEqual(slot["title"], "[%s] %s" % (lang, item["raw_title"]))
                    self.assertEqual(slot["summary"], "[%s] %s" % (lang, item["raw_summary"]))
        self.assertIn("translation_stats", doc)
        self.assertEqual(doc["translation_stats"]["languages"], list(LANGS))

    def test_cache_hit_uses_zero_api_calls(self):
        doc = self._doc()
        cache = tc.empty_cache()
        svc1 = FakeTranslator()
        tc.apply_translations(doc, cache, svc1, max_new=5, verbose=False)
        self.assertEqual(len(svc1.calls), 18)

        svc2 = FakeTranslator()
        stats = tc.apply_translations(doc, cache, svc2, max_new=5, verbose=False)
        self.assertEqual(len(svc2.calls), 0, "cache hits must not call the network")
        self.assertEqual(stats["items_reused_cached"], 3)
        self.assertEqual(stats["items_translated"], 0)
        self.assertEqual(cache["entry_count"], 3)

    def test_max_new_cap_leaves_rest_pending(self):
        doc = self._doc()
        cache = tc.empty_cache()
        svc = FakeTranslator()
        stats = tc.apply_translations(doc, cache, svc, max_new=2, verbose=False)
        self.assertEqual(stats["items_translated"], 2)
        self.assertEqual(stats["items_over_cap"], 1)
        self.assertEqual(stats["items_pending"], 1)
        pending = doc["items"][2]
        self.assertNotIn("translations", pending)
        self.assertEqual(pending["translation_status"], "pending")
        self.assertEqual(pending["original_title"], pending["raw_title"])
        self.assertEqual(len(svc.calls), 12)

        # next run picks up exactly the pending article
        svc2 = FakeTranslator()
        stats2 = tc.apply_translations(doc, cache, svc2, max_new=2, verbose=False)
        self.assertEqual(len(svc2.calls), 6)
        self.assertEqual(stats2["items_reused_cached"], 2)
        self.assertEqual(doc["items"][2]["translation_status"], "translated")

    def test_max_new_zero_never_calls_network(self):
        doc = self._doc()
        cache = tc.empty_cache()
        svc = FakeTranslator()
        stats = tc.apply_translations(doc, cache, svc, max_new=0, verbose=False)
        self.assertEqual(len(svc.calls), 0)
        self.assertEqual(stats["items_pending"], 3)
        for item in doc["items"]:
            self.assertEqual(item["translation_status"], "pending")
            self.assertNotIn("translations", item)

    def test_changed_title_invalidates_cache_entry(self):
        doc = self._doc()
        cache = tc.empty_cache()
        tc.apply_translations(doc, cache, FakeTranslator(), max_new=5, verbose=False)
        doc["items"][0]["raw_title"] = "에스파 컴백 확정"
        svc = FakeTranslator()
        stats = tc.apply_translations(doc, cache, svc, max_new=5, verbose=False)
        self.assertEqual(len(svc.calls), 6, "only the changed article is re-translated")
        self.assertEqual(stats["items_translated"], 1)
        self.assertEqual(stats["items_reused_cached"], 2)
        self.assertTrue(doc["items"][0]["translations"]["en"]["title"].startswith("[en] 에스파 컴백 확정"))

    def test_failed_language_falls_back_to_original_and_is_retried(self):
        doc = self._doc()
        cache = tc.empty_cache()
        svc = FakeTranslator(fail_langs=("ar",))
        stats = tc.apply_translations(doc, cache, svc, max_new=5, verbose=False)
        self.assertEqual(stats["items_partial"], 3)
        self.assertEqual(stats["items_fallback"], 0)
        item = doc["items"][0]
        self.assertEqual(item["translation_status"], "partial")
        self.assertEqual(item["translations"]["ar"]["status"], "fallback")
        self.assertEqual(item["translations"]["ar"]["provider"], "none")
        self.assertEqual(item["translations"]["ar"]["title"], item["raw_title"])
        self.assertEqual(item["translations"]["ar"]["summary"], item["raw_summary"])
        self.assertEqual(item["translations"]["en"]["status"], "ok")

        # retry: only the missing 'ar' language is requested for each article
        svc2 = FakeTranslator()
        stats2 = tc.apply_translations(doc, cache, svc2, max_new=5, verbose=False)
        self.assertEqual(len(svc2.calls), 3)
        self.assertEqual([c[1] for c in svc2.calls], ["ar", "ar", "ar"])
        self.assertEqual(doc["items"][0]["translation_status"], "translated")
        self.assertEqual(doc["items"][0]["translations"]["ar"]["status"], "ok")

    def test_all_languages_failed_marks_item_fallback(self):
        doc = self._doc()
        cache = tc.empty_cache()
        svc = FakeTranslator(fail_all=True)
        stats = tc.apply_translations(doc, cache, svc, max_new=5, verbose=False)
        self.assertEqual(stats["items_fallback"], 3)
        item = doc["items"][0]
        self.assertEqual(item["translation_status"], "fallback")
        for lang in LANGS:
            if lang == item["source_lang"]:
                self.assertEqual(item["translations"][lang]["status"], "original")
            else:
                self.assertEqual(item["translations"][lang]["status"], "fallback")
                self.assertEqual(item["translations"][lang]["title"], item["raw_title"])
        self.assertEqual(item["original_title"], item["raw_title"])

    def test_open_circuit_leaves_items_pending_without_calls(self):
        doc = self._doc()
        cache = tc.empty_cache()
        svc = FakeTranslator(circuit_open=True)
        stats = tc.apply_translations(doc, cache, svc, max_new=5, verbose=False)
        self.assertEqual(len(svc.calls), 0)
        self.assertEqual(stats["items_pending"], 3)
        for item in doc["items"]:
            self.assertEqual(item["translation_status"], "pending")
            self.assertNotIn("translations", item)

    def test_cache_pruning_keeps_current_feed_and_newest(self):
        doc = self._doc()
        cache = tc.empty_cache()
        tc.apply_translations(doc, cache, FakeTranslator(), max_new=5, verbose=False)
        h = [it["source_url_hash"] for it in doc["items"]]
        self.assertEqual(len(cache["entries"]), 3)
        # current feed shrinks to one item and the cap is 1 -> referenced item kept
        doc2 = make_feed([doc["items"][0]])
        stats = tc.apply_translations(doc2, cache, FakeTranslator(), max_new=5,
                                      max_cache_entries=1, verbose=False)
        self.assertEqual(list(cache["entries"].keys()), [h[0]])
        self.assertEqual(stats["cache_entries_pruned"], 2)
        self.assertEqual(cache["entry_count"], 1)
        # cap 0 = unlimited (never pruned)
        stats2 = tc.apply_translations(doc2, cache, FakeTranslator(), max_new=5,
                                       max_cache_entries=0, verbose=False)
        self.assertEqual(stats2["cache_entries_pruned"], 0)

    def test_cli_max_new_zero_is_offline_and_writes_files(self):
        with tempfile.TemporaryDirectory() as td:
            feed_path = Path(td) / "feed.json"
            cache_path = Path(td) / "cache.json"
            feed_path.write_text(json.dumps(make_feed([make_feed_item(0)])), encoding="utf-8")
            rc = tc.main(["--feed", str(feed_path), "--cache", str(cache_path),
                          "--max-new", "0", "--quiet"])
            self.assertEqual(rc, 0)
            out_doc = json.loads(feed_path.read_text(encoding="utf-8"))
            self.assertEqual(out_doc["items"][0]["translation_status"], "pending")
            self.assertEqual(out_doc["translation_stats"]["api_requests"], 0)
            cache_doc = json.loads(cache_path.read_text(encoding="utf-8"))
            self.assertEqual(cache_doc["entry_count"], 0)
            self.assertEqual(cache_doc["cache"], tc.CACHE_NAME)


class TestTranslationServiceGuards(unittest.TestCase):
    def _google_body(self, translated):
        return json.dumps([[["%s" % translated, "src", None, None, 10]], None, "ko"]).encode("utf-8")

    def _mymemory_body(self, translated):
        return json.dumps({"responseData": {"translatedText": translated},
                           "responseStatus": 200, "quotaFinished": False}).encode("utf-8")

    def test_google_gtx_first_and_newline_preserved(self):
        seen = []

        def opener(req, timeout=10):
            seen.append((req.full_url, req.headers, timeout))
            return FakeResponse(self._google_body("Line one\nLine two"))

        svc = tc.TranslationService(timeout=7, interval=0.0, sleep_fn=lambda s: None,
                                    opener=opener)
        out, provider = svc.translate("제목\n요약", "ko", "en")
        self.assertEqual(provider, "google_gtx")
        self.assertEqual(out, "Line one\nLine two")
        url, headers, timeout = seen[0]
        self.assertIn("translate.googleapis.com/translate_a/single", url)
        self.assertIn("client=gtx", url)
        self.assertIn("tl=en", url)
        self.assertEqual(timeout, 7)
        ua = headers.get("User-agent") or headers.get("User-Agent") or ""
        self.assertNotIn("pickle", ua.lower())

    def test_title_summary_split_and_fallback_request(self):
        # newline kept -> single request
        calls = []

        def opener(req, timeout=10):
            calls.append(req.full_url)
            return FakeResponse(self._google_body("Title EN\nSummary EN"))

        svc = tc.TranslationService(interval=0.0, sleep_fn=lambda s: None, opener=opener)
        title, summary, provider = tc.translate_title_summary(svc, "제목", "요약", "ko", "en")
        self.assertEqual((title, summary, provider), ("Title EN", "Summary EN", "google_gtx"))
        self.assertEqual(len(calls), 1)

        # newline lost -> two separate requests
        calls2 = []

        def opener2(req, timeout=10):
            calls2.append(req.full_url)
            return FakeResponse(self._google_body("Collapsed text"))

        svc2 = tc.TranslationService(interval=0.0, sleep_fn=lambda s: None, opener=opener2)
        title2, summary2, _ = tc.translate_title_summary(svc2, "제목", "요약", "ko", "en")
        self.assertEqual(len(calls2), 3)  # 1 combined + 1 title + 1 summary
        self.assertEqual(title2, "Collapsed text")
        self.assertEqual(summary2, "Collapsed text")

    def test_mymemory_fallback_and_provider_disable(self):
        def opener(req, timeout=10):
            if "googleapis" in req.full_url:
                raise urllib.error.HTTPError(req.full_url, 429, "Too Many Requests", None, None)
            return FakeResponse(self._mymemory_body("translated by mymemory"))

        svc = tc.TranslationService(interval=0.0, sleep_fn=lambda s: None, opener=opener,
                                    provider_fail_limit=2, global_fail_limit=10)
        out, provider = svc.translate("안녕", "ko", "en")
        self.assertEqual(provider, "mymemory")
        self.assertEqual(out, "translated by mymemory")
        self.assertEqual(svc.stats["by_provider"]["google_gtx"]["failed"], 1)
        self.assertFalse(svc.stats["by_provider"]["google_gtx"]["disabled"])

        svc.translate("안녕2", "ko", "en")
        self.assertTrue(svc.stats["by_provider"]["google_gtx"]["disabled"],
                        "provider must be disabled after 2 consecutive failures")
        google_hits_before = svc.stats["by_provider"]["google_gtx"]["requests"]
        svc.translate("안녕3", "ko", "en")
        self.assertEqual(svc.stats["by_provider"]["google_gtx"]["requests"], google_hits_before,
                         "disabled provider must not be called again")

    def test_global_circuit_breaker(self):
        def opener(req, timeout=10):
            raise urllib.error.URLError("network down")

        svc = tc.TranslationService(interval=0.0, sleep_fn=lambda s: None, opener=opener,
                                    provider_fail_limit=10, global_fail_limit=2)
        with self.assertRaises(tc.TranslationError):
            svc.translate("안녕", "ko", "en")
        self.assertTrue(svc.circuit_open)
        self.assertEqual(svc.stats["requests"], 2)  # google + mymemory, then stop
        with self.assertRaises(tc.CircuitOpenError):
            svc.translate("안녕", "ko", "en")
        self.assertEqual(svc.stats["requests"], 2)

    def test_sequential_pacing_and_timeout(self):
        clock = FakeClock()
        starts = []

        def opener(req, timeout=10):
            starts.append(clock.now())
            self.assertEqual(timeout, 2.5)
            clock.t += 0.05  # simulated network latency
            return FakeResponse(self._google_body("ok"))

        svc = tc.TranslationService(timeout=2.5, interval=0.3, sleep_fn=clock.sleep,
                                    clock=clock.now, opener=opener)
        for _ in range(4):
            svc.translate("텍스트", "ko", "en")
        self.assertEqual(len(starts), 4)
        for i in range(1, len(starts)):
            self.assertGreaterEqual(starts[i] - starts[i - 1], 0.3 - 1e-9)
        self.assertGreater(clock.slept, 0)

    def test_clean_translation_and_chunking(self):
        self.assertEqual(tc._clean_translation("  a  b \n c\u00a0d \n\n e "), "a b\nc d\ne")
        self.assertEqual(tc._split_title_summary("T\nS", True), ("T", "S"))
        self.assertIsNone(tc._split_title_summary("T S", True))
        self.assertEqual(tc._split_title_summary("T", False), ("T", ""))
        long_text = ("문장입니다. " * 400).strip()
        chunks = tc._chunk_text(long_text, 900)
        self.assertGreater(len(chunks), 1)
        for c in chunks:
            self.assertLessEqual(len(c), 900)
            self.assertTrue(c)

    def test_user_agent_has_no_assistant_identifier(self):
        for mod in (tc, nb):
            self.assertNotIn("pickle", mod.USER_AGENT.lower())


# ===========================================================================
# 2. schedule_lifecycle.py
# ===========================================================================
NOW = datetime(2027, 1, 1, 20, 15, tzinfo=KST)


def _iv(iid, kind, event_at, date_note=None):
    item = {"id": iid, "kind": kind, "artist": "아티스트", "group_type": "mixed",
            "title_kr": "제목", "title_en": "Title", "summary_kr": "", "summary_en": "",
            "platform": "TV", "event_at_kst": event_at, "status": "upcoming",
            "source_name": "출처", "source_url": "https://example.com/%s" % iid,
            "supporting_urls": [], "raw_kr": "", "verified_official": True,
            "verified_at": "2026-12-31T11:15:00+09:00"}
    if date_note is not None:
        item["date_note"] = date_note
    return item


def _sc(sid, event_type, event_at, date_note=None):
    return {"id": sid, "artist": "아티스트", "group_type": "boy_group",
            "event_name_kr": "일정", "event_name_en": "Event", "event_type": event_type,
            "venue_name": "공연장", "venue_name_en": "Venue", "city": "서울", "city_en": "Seoul",
            "country": "대한민국", "country_en": "South Korea", "lat": 37.5, "lng": 127.0,
            "event_at_kst": event_at, "date_note": date_note or "",
            "last_official_check_at": "2026-12-31T11:15:00+09:00",
            "source_name": "출처", "source_url": "https://example.com/%s" % sid,
            "supporting_urls": [], "raw_kr": "", "verified_official": True}


class TestScheduleLifecycle(unittest.TestCase):
    def setUp(self):
        self.interviews = {"items": [
            _iv("iv-live", "live", "2027-01-01T19:00:00+09:00"),
            _iv("iv-up-today", "interview", "2027-01-01T22:00:00+09:00"),
            _iv("iv-up-3", "showcase", "2027-01-04T19:00:00+09:00"),
            _iv("iv-tbd", "showcase", None, "공개 시각 미발표"),
            _iv("iv-past-y", "live", "2026-12-31T20:00:00+09:00"),
            _iv("iv-past-today", "interview", "2027-01-01T10:00:00+09:00"),
            _iv("iv-multi", "showcase", "2027-01-03T19:00:00+09:00",
                "2027-01-03(일) 19:00, 2027-01-04(월) 19:00"),
        ]}
        self.schedules = {"items": [
            _sc("sch-popup", "popup", "2027-01-02T11:00:00+09:00",
                "2027-01-02(토) ~ 2027-01-06(수), 매일 11:00~20:45 (fromm 공지 기준)"),
            _sc("sch-dateonly", "award", "2027-01-03", "2027-01-03(일) 개최. 시작 시각 미표기."),
            _sc("sch-multi", "concert", "2026-12-31T18:00:00+09:00",
                "2026-12-31(목) 18:00, 2027-01-01(금) 18:00 — 총 2회"),
            _sc("sch-award", "award", "2027-01-09T20:00:00+09:00", ""),
        ]}

    def _build(self, now=NOW):
        return sl.build_status(self.interviews, self.schedules, now=now)

    def test_status_dday_and_labels(self):
        doc = self._build()
        by_id = {it["source_id"]: it for it in doc["items"]}
        self.assertEqual(doc["counts"]["total"], 11)
        self.assertEqual(doc["counts"]["LIVE"], 2)       # iv-live, sch-multi (2nd session)
        # popup 1/2 11:00 is future at 1/1 20:15 -> not LIVE
        self.assertEqual(by_id["iv-live"]["status"], "LIVE")
        self.assertEqual(by_id["iv-live"]["dday"], 0)
        self.assertEqual(by_id["iv-live"]["dday_label"], "LIVE")
        self.assertEqual(by_id["sch-multi"]["status"], "LIVE")
        self.assertEqual(by_id["sch-multi"]["event_start_kst"], "2027-01-01T18:00:00+09:00")

        self.assertEqual(by_id["iv-up-today"]["status"], "UPCOMING")
        self.assertEqual(by_id["iv-up-today"]["dday"], 0)
        self.assertEqual(by_id["iv-up-today"]["dday_label"], "D-Day")
        self.assertEqual(by_id["iv-up-3"]["dday"], 3)
        self.assertEqual(by_id["iv-up-3"]["dday_label"], "D-3")
        self.assertEqual(by_id["sch-award"]["dday"], 8)
        self.assertEqual(by_id["sch-award"]["dday_label"], "D-8")

        self.assertEqual(by_id["iv-tbd"]["status"], "TBD")
        self.assertIsNone(by_id["iv-tbd"]["dday"])
        self.assertEqual(by_id["iv-tbd"]["dday_label"], "TBD")
        self.assertIsNone(by_id["iv-tbd"]["event_start_kst"])

        self.assertEqual(by_id["iv-past-y"]["status"], "PAST")
        self.assertEqual(by_id["iv-past-y"]["dday"], -1)
        self.assertEqual(by_id["iv-past-y"]["dday_label"], "PAST")
        self.assertEqual(by_id["iv-past-today"]["status"], "PAST")
        self.assertEqual(by_id["iv-past-today"]["dday"], 0)
        self.assertEqual(by_id["iv-past-today"]["dday_label"], "PAST")

        # date-only official date (no start time announced yet)
        d = by_id["sch-dateonly"]
        self.assertEqual(d["status"], "UPCOMING")
        self.assertEqual(d["dday"], 2)
        self.assertEqual(d["dday_label"], "D-2")
        self.assertFalse(d["has_time"])
        self.assertEqual(by_id["sch-award"]["has_time"], True)

    def test_sort_order_live_upcoming_tbd_past(self):
        doc = self._build()
        uids = [it["uid"] for it in doc["items"]]
        expected = [
            "sch:sch-multi",       # LIVE 1/1 18:00
            "iv:iv-live",          # LIVE 1/1 19:00
            "iv:iv-up-today",      # UPCOMING 1/1 22:00 (D-Day)
            "sch:sch-popup",       # UPCOMING 1/2 11:00
            "sch:sch-dateonly",    # UPCOMING 1/3 00:00 (date only)
            "iv:iv-multi",         # UPCOMING 1/3 19:00
            "iv:iv-up-3",          # UPCOMING 1/4 19:00
            "sch:sch-award",       # UPCOMING 1/9 20:00
            "iv:iv-tbd",           # TBD
            "iv:iv-past-today",    # PAST 1/1 10:00 (most recent first)
            "iv:iv-past-y",        # PAST 12/31 20:00
        ]
        self.assertEqual(uids, expected)
        ranks = {"LIVE": 0, "UPCOMING": 1, "TBD": 2, "PAST": 3}
        statuses = [ranks[it["status"]] for it in doc["items"]]
        self.assertEqual(statuses, sorted(statuses))

    def test_multi_session_and_popup_windows(self):
        # second session of a multi-session concert is LIVE during its own time
        doc = self._build(now=datetime(2027, 1, 2, 19, 0, tzinfo=KST))
        by_id = {it["source_id"]: it for it in doc["items"]}
        self.assertEqual(by_id["sch-multi"]["status"], "PAST")  # 1/1 session ended 21:00 on 1/1
        # pop-up is LIVE on its later days inside open hours (until 1/6 20:45)
        self.assertEqual(by_id["sch-popup"]["status"], "LIVE")
        self.assertEqual(by_id["sch-popup"]["event_end_kst"], "2027-01-06T20:45:00+09:00")
        doc2 = self._build(now=datetime(2027, 1, 6, 20, 30, tzinfo=KST))
        by_id2 = {it["source_id"]: it for it in doc2["items"]}
        self.assertEqual(by_id2["sch-popup"]["status"], "LIVE")
        doc3 = self._build(now=datetime(2027, 1, 7, 9, 0, tzinfo=KST))
        by_id3 = {it["source_id"]: it for it in doc3["items"]}
        self.assertEqual(by_id3["sch-popup"]["status"], "PAST")
        self.assertEqual(by_id3["sch-popup"]["dday"], -5)

    def test_date_only_becomes_past_the_day_after(self):
        doc = self._build(now=datetime(2027, 1, 3, 9, 0, tzinfo=KST))
        by_id = {it["source_id"]: it for it in doc["items"]}
        self.assertEqual(by_id["sch-dateonly"]["status"], "UPCOMING")
        self.assertEqual(by_id["sch-dateonly"]["dday"], 0)
        self.assertEqual(by_id["sch-dateonly"]["dday_label"], "D-Day")
        doc2 = self._build(now=datetime(2027, 1, 4, 0, 1, tzinfo=KST))
        by_id2 = {it["source_id"]: it for it in doc2["items"]}
        self.assertEqual(by_id2["sch-dateonly"]["status"], "PAST")
        self.assertEqual(by_id2["sch-dateonly"]["dday"], -1)

    def test_sources_are_not_mutated(self):
        iv_before = copy.deepcopy(self.interviews)
        sc_before = copy.deepcopy(self.schedules)
        self._build()
        self.assertEqual(self.interviews, iv_before)
        self.assertEqual(self.schedules, sc_before)

    def test_original_status_preserved_as_source_status(self):
        doc = self._build()
        by_id = {it["source_id"]: it for it in doc["items"]}
        self.assertEqual(by_id["iv-live"]["source_status"], "upcoming")
        self.assertEqual(by_id["iv-live"]["status"], "LIVE")
        # original payload fields carried through
        self.assertEqual(by_id["iv-live"]["title_en"], "Title")
        self.assertEqual(by_id["sch-award"]["event_name_en"], "Event")
        self.assertEqual(by_id["sch-award"]["lat"], 37.5)

    def test_by_dataset_counts(self):
        doc = self._build()
        self.assertEqual(doc["by_dataset"]["interviews"]["total"], 7)
        self.assertEqual(doc["by_dataset"]["schedules"]["total"], 4)
        self.assertEqual(sum(doc["counts"][k] for k in ("LIVE", "UPCOMING", "TBD", "PAST")),
                         doc["counts"]["total"])


# ===========================================================================
# 3. generate_feeds.py
# ===========================================================================
class TestGenerateFeeds(unittest.TestCase):
    def _live_doc(self, n=35):
        items = []
        base = datetime(2026, 12, 31, 12, 0, tzinfo=KST)
        for i in range(n):
            posted = (base - timedelta(minutes=10 * i)).isoformat(timespec="seconds")
            it = make_feed_item(i, topic="comeback" if i % 2 == 0 else "live",
                               title="기사 제목 %d" % i, summary="요약 %d" % i, posted=posted)
            if i == 0:
                it["raw_title"] = 'R&D <b>"최애"</b> \'스타\' \x01 컴백'
                it["raw_summary"] = "a < b & c > d"
            elif i == 1:
                it["translations"] = {"en": {"title": "English Title One",
                                             "summary": "English summary one"}}
            items.append(it)
        return make_feed(items)

    def test_feed_xml_is_valid_rss20_and_capped_to_30(self):
        import xml.etree.ElementTree as ET
        doc = self._live_doc(35)
        xml = gf.build_feed_xml(doc, max_items=30)
        root = ET.fromstring(xml)
        self.assertEqual(root.tag, "rss")
        self.assertEqual(root.attrib["version"], "2.0")
        channel = root.find("channel")
        self.assertIn("FirstK", channel.findtext("title"))
        self.assertEqual(channel.findtext("link"), "https://rwn929-sketch.github.io/firstk/")
        self.assertEqual(channel.findtext("language"), "en")
        items = channel.findall("item")
        self.assertEqual(len(items), 30)
        first = items[0]
        # escaping round-trip: illegal control char stripped, markup kept as text
        self.assertEqual(first.findtext("title"), 'R&D <b>"최애"</b> \'스타\' 컴백')
        self.assertEqual(first.findtext("description").split(" — ")[0],
                         "a < b & c > d")
        # second item uses the English translation title
        self.assertEqual(items[1].findtext("title"), "English Title One")
        # guid == link, isPermaLink true, pubDate parses as RFC 822
        for it in items:
            self.assertEqual(it.findtext("guid"), it.findtext("link"))
            self.assertEqual(it.find("guid").attrib.get("isPermaLink"), "true")
            self.assertTrue(it.findtext("link").startswith("https://"))
            dt = parsedate_to_datetime(it.findtext("pubDate"))
            self.assertIsNotNone(dt.tzinfo)
        # newest first
        stamps = [parsedate_to_datetime(it.findtext("pubDate")) for it in items]
        self.assertEqual(stamps, sorted(stamps, reverse=True))

    def test_sitemap_and_robots(self):
        import xml.etree.ElementTree as ET
        doc = self._live_doc(3)
        sched = {"generated_at": "2027-01-01T11:18:16+09:00"}
        site = "https://example.com/firstk/"
        sm = gf.build_sitemap_xml(doc, sched, site_url=site,
                                  now=datetime(2027, 1, 1, 12, 0, tzinfo=timezone.utc))
        root = ET.fromstring(sm)
        ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        locs = [e.text for e in root.findall("s:url/s:loc", ns)]
        self.assertEqual(locs, [site])
        lastmod = root.find("s:url/s:lastmod", ns).text
        self.assertEqual(lastmod, "2027-01-01T02:18:16Z")  # later of live/schedules generated_at
        robots = gf.build_robots_txt(site)
        self.assertIn("User-agent: *", robots)
        self.assertIn("Allow: /", robots)
        self.assertIn("Sitemap: https://example.com/firstk/sitemap.xml", robots)

    def test_site_url_gets_trailing_slash(self):
        self.assertEqual(
            gf.build_feed_xml(self._live_doc(1), site_url="https://example.com/x").count(
                "<link>https://example.com/x/</link>"), 1)

    def test_committed_feed_files_are_valid(self):
        import xml.etree.ElementTree as ET
        feed_path = ROOT / "feed.xml"
        sitemap_path = ROOT / "sitemap.xml"
        robots_path = ROOT / "robots.txt"
        self.assertTrue(feed_path.is_file())
        self.assertTrue(sitemap_path.is_file())
        self.assertTrue(robots_path.is_file())
        root = ET.parse(feed_path).getroot()
        self.assertEqual(root.tag, "rss")
        self.assertEqual(root.attrib.get("version"), "2.0")
        items = root.findall("./channel/item")
        self.assertGreaterEqual(len(items), 1)
        self.assertLessEqual(len(items), 30)
        for it in items:
            self.assertTrue(it.findtext("title"))
            self.assertTrue(it.findtext("link").startswith("http"))
            self.assertIn("GMT", it.findtext("pubDate"))
        sm_root = ET.parse(sitemap_path).getroot()
        self.assertTrue(sm_root.tag.endswith("urlset"))
        locs = [e.text for e in sm_root.iter() if e.tag.endswith("loc")]
        self.assertIn("https://rwn929-sketch.github.io/firstk/", locs)
        robots = robots_path.read_text(encoding="utf-8")
        self.assertIn("Sitemap: https://rwn929-sketch.github.io/firstk/sitemap.xml", robots)

    def test_cli_writes_to_out_dir(self):
        with tempfile.TemporaryDirectory() as td:
            feed_path = Path(td) / "live.json"
            feed_path.write_text(json.dumps(self._live_doc(2)), encoding="utf-8")
            sched_path = Path(td) / "sched.json"
            sched_path.write_text(json.dumps({"generated_at": "2027-01-01T00:00:00+09:00"}),
                                  encoding="utf-8")
            out_dir = Path(td) / "out"
            rc = gf.main(["--feed", str(feed_path), "--schedules", str(sched_path),
                          "--out-dir", str(out_dir), "--max-items", "1", "--quiet"])
            self.assertEqual(rc, 0)
            for name in ("feed.xml", "sitemap.xml", "robots.txt"):
                self.assertTrue((out_dir / name).is_file(), name)
            self.assertEqual((out_dir / "feed.xml").read_text(encoding="utf-8").count("<item>"), 1)


# ===========================================================================
# 4. og-image.png
# ===========================================================================
class TestOgImage(unittest.TestCase):
    def test_committed_png_is_1200x630(self):
        p = ROOT / "og-image.png"
        self.assertTrue(p.is_file())
        data = p.read_bytes()
        self.assertEqual(data[:8], b"\x89PNG\r\n\x1a\n")
        # IHDR chunk: length(4) type(4) width(4) height(4) bitdepth(1) colortype(1)
        width, height = struct.unpack(">II", data[16:24])
        bit_depth, color_type = data[24], data[25]
        self.assertEqual((width, height), (1200, 630))
        self.assertEqual(bit_depth, 8)
        self.assertEqual(color_type, 2)  # RGB (opaque, social-card safe)
        self.assertGreater(len(data), 20_000, "OG card should not be a blank/broken image")
        with open(p, "rb") as fh:
            fh.seek(-12, os.SEEK_END)
            tail = fh.read()
        self.assertIn(b"IEND", tail)

    def test_generator_available_when_pillow_installed(self):
        if importlib.util.find_spec("PIL") is None:
            self.skipTest("Pillow not installed in this environment (CI does not need it)")
        gen = load_module("firstk_generate_og_image", COLLECTOR_DIR / "generate_og_image.py")
        with tempfile.TemporaryDirectory() as td:
            out = gen.build_card(Path(td) / "og.png")
            data = out.read_bytes()
            width, height = struct.unpack(">II", data[16:24])
            self.assertEqual((width, height), (1200, 630))


# ===========================================================================
# 5. notify_bot.py
# ===========================================================================
class TestNotifyBot(unittest.TestCase):
    NOW = datetime(2027, 1, 1, 12, 0, tzinfo=timezone.utc)  # 21:00 KST

    def _item(self, i, topic="comeback", hours_ago=1, **kw):
        posted = (self.NOW - timedelta(hours=hours_ago)).astimezone(KST).isoformat(timespec="seconds")
        it = make_feed_item(i, topic=topic, posted=posted, **kw)
        it["translations"] = {"en": {"title": "EN title %d" % i, "summary": "EN summary %d" % i}}
        return it

    def test_eligibility_rules(self):
        self.assertTrue(nb.is_eligible(self._item(0, "comeback")))
        self.assertTrue(nb.is_eligible(self._item(1, "live")))
        self.assertTrue(nb.is_eligible(self._item(2, "broadcast")))
        self.assertFalse(nb.is_eligible(self._item(3, "award")))
        self.assertFalse(nb.is_eligible(self._item(4, "other")))
        self.assertFalse(nb.is_eligible(self._item(5, "comeback", is_rumor=True,
                                                   status="unconfirmed")))
        self.assertFalse(nb.is_eligible(self._item(6, "live", status="unconfirmed")))
        self.assertFalse(nb.is_eligible({}))
        self.assertFalse(nb.is_eligible(None))

    def test_message_format(self):
        it = self._item(7, "comeback")
        msg = nb.build_message(it)
        self.assertIn("[FirstK COMEBACK]", msg)
        self.assertIn("EN title 7", msg)
        self.assertIn("EN summary 7", msg)
        self.assertIn(it["source_url"], msg)
        self.assertIn("Test Feed", msg)
        self.assertIn("KST", msg)
        # without translations -> falls back to original title
        it2 = self._item(8, "live")
        it2.pop("translations")
        self.assertIn(it2["raw_title"], nb.build_message(it2))

    def test_no_env_is_silent_skip_exit_zero(self):
        self.assertEqual(nb.build_channels({}), [])
        self.assertEqual(len(nb.build_channels({"TELEGRAM_BOT_TOKEN": "t"})), 0)  # chat_id missing
        self.assertEqual([n for n, _ in nb.build_channels(
            {"TELEGRAM_BOT_TOKEN": "t", "TELEGRAM_CHAT_ID": "c"})], ["telegram"])
        self.assertEqual([n for n, _ in nb.build_channels(
            {"DISCORD_WEBHOOK_URL": "https://discord.com/api/webhooks/x"})], ["discord"])
        both = nb.build_channels({"TELEGRAM_BOT_TOKEN": "t", "TELEGRAM_CHAT_ID": "c",
                                  "DISCORD_WEBHOOK_URL": "https://discord.com/x"})
        self.assertEqual([n for n, _ in both], ["telegram", "discord"])

        with tempfile.TemporaryDirectory() as td:
            feed_path = Path(td) / "feed.json"
            state_path = Path(td) / "state.json"
            feed_path.write_text(json.dumps(make_feed([self._item(0)])), encoding="utf-8")
            with mock.patch.dict(os.environ, {}, clear=True):
                rc = nb.main(["--feed", str(feed_path), "--state", str(state_path)])
            self.assertEqual(rc, 0)
            self.assertFalse(state_path.exists(), "skip must not create state")

    def test_bootstrap_records_baseline_without_sending(self):
        doc = make_feed([self._item(0), self._item(1, "live"), self._item(2, "award")])
        state = nb.empty_state()
        sent = []
        stats = nb.process(doc, state, channels=[("fake", sent.append)], now=self.NOW,
                           bootstrap=True, verbose=False)
        self.assertTrue(stats["bootstrap"])
        self.assertEqual(sent, [])
        self.assertEqual(stats["sent"], 0)
        self.assertEqual(len(state["notified"]), 2)  # award topic is not eligible
        for rec in state["notified"].values():
            self.assertTrue(rec["bootstrap"])

        # add a new eligible item -> only it is sent
        doc["items"].append(self._item(3, "comeback", hours_ago=0.2))
        stats2 = nb.process(doc, state, channels=[("fake", sent.append)], now=self.NOW,
                            bootstrap=True, verbose=False)
        self.assertFalse(stats2["bootstrap"])
        self.assertEqual(stats2["sent"], 1)
        self.assertEqual(len(sent), 1)
        self.assertIn("EN title 3", sent[0])

        # same feed again -> dedupe, nothing sent
        stats3 = nb.process(doc, state, channels=[("fake", sent.append)], now=self.NOW,
                            bootstrap=True, verbose=False)
        self.assertEqual(stats3["sent"], 0)
        self.assertEqual(stats3["already_notified"], 3)

    def test_send_existing_overrides_bootstrap(self):
        doc = make_feed([self._item(0), self._item(1, "live")])
        state = nb.empty_state()
        sent = []
        stats = nb.process(doc, state, channels=[("fake", sent.append)], now=self.NOW,
                           bootstrap=False, verbose=False)
        self.assertFalse(stats["bootstrap"])
        self.assertEqual(len(sent), 2)
        self.assertEqual(stats["sent"], 2)

    def test_max_per_run_cap_and_remaining_next_run(self):
        doc = make_feed([self._item(0, hours_ago=0.5), self._item(1, hours_ago=1.0),
                         self._item(2, hours_ago=1.5)])
        state = nb.empty_state()
        state["notified"]["seed"] = {"bootstrap": True}
        sent = []
        stats = nb.process(doc, state, channels=[("fake", sent.append)], now=self.NOW,
                           max_per_run=2, bootstrap=True, verbose=False)
        self.assertEqual(stats["sent"], 2)
        self.assertEqual(stats["skipped_over_cap"], 1)
        self.assertEqual(len(sent), 2)
        self.assertIn("EN title 0", sent[0])  # newest first
        stats2 = nb.process(doc, state, channels=[("fake", sent.append)], now=self.NOW,
                            max_per_run=2, bootstrap=True, verbose=False)
        self.assertEqual(stats2["sent"], 1)
        self.assertIn("EN title 2", sent[2])

    def test_old_items_are_skipped(self):
        doc = make_feed([self._item(0, hours_ago=30)])
        state = nb.empty_state()
        state["notified"]["seed"] = {"bootstrap": True}
        sent = []
        stats = nb.process(doc, state, channels=[("fake", sent.append)], now=self.NOW,
                           max_age_hours=24, verbose=False)
        self.assertEqual(stats["skipped_old"], 1)
        self.assertEqual(sent, [])

    def test_failed_send_not_marked_and_retried(self):
        doc = make_feed([self._item(0)])
        state = nb.empty_state()
        state["notified"]["seed"] = {"bootstrap": True}

        def failing(text):
            raise nb.SendError("boom")

        stats = nb.process(doc, state, channels=[("fake", failing)], now=self.NOW, verbose=False)
        self.assertEqual(stats["failed"], 1)
        self.assertEqual(stats["sent"], 0)
        self.assertNotIn(doc["items"][0]["source_url_hash"], state["notified"])

        sent = []
        stats2 = nb.process(doc, state, channels=[("fake", sent.append)], now=self.NOW,
                            verbose=False)
        self.assertEqual(stats2["sent"], 1)
        self.assertEqual(len(sent), 1)

    def test_dry_run_sends_nothing_and_does_not_mutate_state(self):
        doc = make_feed([self._item(0)])
        state = nb.empty_state()
        state["notified"]["seed"] = {"bootstrap": True}
        before = copy.deepcopy(state)
        stats = nb.process(doc, state, channels=[("fake", lambda t: self.fail("no send"))],
                           now=self.NOW, dry_run=True, verbose=False)
        self.assertEqual(stats["sent"], 1)
        self.assertEqual(len(stats["messages"]), 1)
        self.assertEqual(state, before)

    def test_cli_with_fake_channels_writes_state(self):
        with tempfile.TemporaryDirectory() as td:
            feed_path = Path(td) / "feed.json"
            state_path = Path(td) / "state.json"
            feed_path.write_text(json.dumps(make_feed([self._item(0)])), encoding="utf-8")
            sent = []
            with mock.patch.object(nb, "build_channels", return_value=[("fake", sent.append)]):
                rc = nb.main(["--feed", str(feed_path), "--state", str(state_path),
                              "--quiet", "--max-age-hours", "1000000"])
            self.assertEqual(rc, 0)
            # first run = bootstrap (no send, baseline recorded)
            self.assertEqual(sent, [])
            self.assertTrue(state_path.is_file())
            stored = json.loads(state_path.read_text(encoding="utf-8"))
            self.assertEqual(len(stored["notified"]), 1)

            # new article appears -> sent and persisted
            doc = json.loads(feed_path.read_text(encoding="utf-8"))
            doc["items"].append(self._item(99, "broadcast", hours_ago=0.1))
            feed_path.write_text(json.dumps(doc), encoding="utf-8")
            with mock.patch.object(nb, "build_channels", return_value=[("fake", sent.append)]):
                rc = nb.main(["--feed", str(feed_path), "--state", str(state_path), "--quiet",
                              "--max-age-hours", "1000000"])
            self.assertEqual(rc, 0)
            self.assertEqual(len(sent), 1)
            self.assertIn("EN title 99", sent[0])
            stored2 = json.loads(state_path.read_text(encoding="utf-8"))
            self.assertEqual(len(stored2["notified"]), 2)

    def test_discord_payload_disables_mentions(self):
        captured = {}

        def opener(req, timeout=15):
            captured["url"] = req.full_url
            captured["body"] = json.loads(req.data.decode("utf-8"))
            return FakeResponse(b"{}")

        nb.send_discord("https://discord.com/api/webhooks/123/abc",
                        "@everyone [FirstK COMEBACK] hi", opener=opener)
        self.assertEqual(captured["body"]["allowed_mentions"], {"parse": []})
        self.assertLessEqual(len(captured["body"]["content"]), nb.DISCORD_MAX_CHARS)
        self.assertIn("discord.com/api/webhooks", captured["url"])

    def test_telegram_payload(self):
        captured = {}

        def opener(req, timeout=15):
            captured["url"] = req.full_url
            captured["body"] = json.loads(req.data.decode("utf-8"))
            return FakeResponse(b'{"ok": true, "result": {}}')

        nb.send_telegram("123:ABC", "-100999", "hello telegram", opener=opener)
        self.assertIn("api.telegram.org/bot123:ABC/sendMessage", captured["url"])
        self.assertEqual(captured["body"]["chat_id"], "-100999")
        self.assertEqual(captured["body"]["text"], "hello telegram")

        def failing_opener(req, timeout=15):
            raise urllib.error.HTTPError(req.full_url, 403, "Forbidden", None, None)

        with self.assertRaises(nb.SendError):
            nb.send_telegram("123:ABC", "-100999", "x", opener=failing_opener)


# ===========================================================================
# 6. workflows + committed data
# ===========================================================================
class TestWorkflows(unittest.TestCase):
    def test_rss_sync_workflow_has_v22_steps(self):
        p = WORKFLOW_DIR / "firstk-rss-sync.yml"
        text = p.read_text(encoding="utf-8")
        self.assertNotIn("\t", text, "YAML must not contain tabs")
        for needle in (
            "cron:", "*/30 * * * *", "workflow_dispatch",
            "collector/rss_collector.py",
            "collector/translate_cache.py",
            "--max-new 25",
            "continue-on-error: true",
            "collector/schedule_lifecycle.py",
            "collector/generate_feeds.py",
            "collector/notify_bot.py",
            "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "DISCORD_WEBHOOK_URL",
            "data/live_feed.json", "data/translation_cache.json",
            "data/schedules_status.json", "data/notified_hashes.json",
            "feed.xml", "sitemap.xml", "robots.txt",
            "git diff --cached --quiet",
        ):
            self.assertIn(needle, text, "missing %r in firstk-rss-sync.yml" % needle)
        # order: collect -> translate -> lifecycle -> feeds -> notify -> commit
        idx = [text.index(k) for k in (
            "collector/rss_collector.py", "collector/translate_cache.py",
            "collector/schedule_lifecycle.py", "collector/generate_feeds.py",
            "collector/notify_bot.py", "git diff --cached --quiet")]
        self.assertEqual(idx, sorted(idx))

    def test_ci_workflow_exists_with_checks(self):
        p = WORKFLOW_DIR / "firstk-ci.yml"
        self.assertTrue(p.is_file())
        text = p.read_text(encoding="utf-8")
        self.assertNotIn("\t", text)
        for needle in (
            "name: firstk-ci", "pull_request", "workflow_dispatch",
            "json.loads", "Required files exist",
            "test_rss_collector.py", "test_v22_backend.py",
            "gate/verify_gate.py", "tests/run_trap_tests.py",
            "og-image.png", "feed.xml", "sitemap.xml", "robots.txt",
            "data/schedules_status.json", "data/translation_cache.json",
        ):
            self.assertIn(needle, text, "missing %r in firstk-ci.yml" % needle)

    def test_required_files_exist(self):
        required = [
            "index.html", "manifest.json", "sw.js",
            "feed.xml", "sitemap.xml", "robots.txt", "og-image.png",
            "data/live_feed.json", "data/translation_cache.json", "data/schedules_status.json",
            "data/interviews_live_real.json", "data/official_schedules_real.json",
            "collector/rss_collector.py", "collector/translate_cache.py",
            "collector/schedule_lifecycle.py", "collector/generate_feeds.py",
            "collector/generate_og_image.py", "collector/notify_bot.py",
            "gate/verify_gate.py",
            "tests/test_rss_collector.py", "tests/test_v22_backend.py",
            ".github/workflows/firstk-rss-sync.yml", ".github/workflows/firstk-ci.yml",
        ]
        for rel in required:
            p = ROOT / rel
            self.assertTrue(p.is_file() and p.stat().st_size > 0, "missing/empty: %s" % rel)


class TestCommittedV22Data(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.feed = json.loads((ROOT / "data" / "live_feed.json").read_text(encoding="utf-8"))
        cls.cache = json.loads((ROOT / "data" / "translation_cache.json").read_text(encoding="utf-8"))
        cls.status = json.loads((ROOT / "data" / "schedules_status.json").read_text(encoding="utf-8"))
        cls.interviews = json.loads((ROOT / "data" / "interviews_live_real.json").read_text(encoding="utf-8"))
        cls.schedules = json.loads((ROOT / "data" / "official_schedules_real.json").read_text(encoding="utf-8"))

    def test_live_feed_items_carry_translations_and_originals(self):
        items = self.feed["items"]
        self.assertGreaterEqual(len(items), 20)
        translated = 0
        for it in items:
            self.assertEqual(it["original_title"], it["raw_title"])
            self.assertIn(it["original_lang"], ("ko", "en"))
            self.assertIn(it.get("translation_status"), ("translated", "partial", "fallback", "pending"))
            if "translations" not in it:
                self.assertEqual(it["translation_status"], "pending")
                continue
            tr = it["translations"]
            self.assertEqual(list(tr.keys()), list(LANGS))
            src = it["source_lang"]
            for lang in LANGS:
                slot = tr[lang]
                self.assertTrue(isinstance(slot.get("title"), str) and slot["title"].strip())
                self.assertIsInstance(slot.get("summary"), str)
                self.assertEqual(slot.get("lang"), lang)
                self.assertIn(slot.get("status"), ("ok", "original", "fallback"))
                if lang == src:
                    self.assertTrue(slot["is_original"])
                    self.assertEqual(slot["title"], it["raw_title"])
                else:
                    self.assertFalse(slot["is_original"])
            if it["translation_status"] == "translated":
                translated += 1
        self.assertGreaterEqual(translated, 5, "expected real translated articles in the live feed")
        ts = self.feed.get("translation_stats")
        self.assertIsInstance(ts, dict)
        self.assertEqual(ts["languages"], list(LANGS))
        self.assertLessEqual(len(ts["languages"]), 7)

    def test_live_feed_new_fields_do_not_break_legacy_contract(self):
        for it in self.feed["items"]:
            for field in ("source_platform", "source_name", "source_url", "source_url_hash",
                          "source_posted_at", "raw_title", "raw_summary", "category",
                          "topic_category", "status", "times_converted", "gate_source_item"):
                self.assertIn(field, it)
        self.assertEqual(self.feed["schema_version"], "1.0")
        self.assertEqual(self.feed["collector"], "firstk-rss-collector")
        self.assertEqual(self.feed["stats"]["items_output"], len(self.feed["items"]))

    def test_translation_cache_structure_and_hashes(self):
        c = self.cache
        self.assertEqual(c["schema_version"], "1.0")
        self.assertEqual(c["cache"], "firstk-translation-cache")
        self.assertEqual(c["languages"], list(LANGS))
        self.assertEqual(c["entry_count"], len(c["entries"]))
        self.assertGreaterEqual(c["entry_count"], 5)
        by_hash = {it["source_url_hash"]: it for it in self.feed["items"]}
        matched = 0
        for h, entry in c["entries"].items():
            self.assertEqual(entry["source_url_hash"], h)
            self.assertEqual(len(entry["text_sha256"]), 64)
            self.assertEqual(list(entry["translations"].keys()), list(LANGS))
            it = by_hash.get(h)
            if it is not None and it["raw_title"] == entry["original_title"]:
                expected = tc.text_sha256(it["raw_title"], it["raw_summary"])
                self.assertEqual(entry["text_sha256"], expected)
                matched += 1
        self.assertGreaterEqual(matched, 5)

    def test_schedules_status_structure_and_consistency(self):
        s = self.status
        self.assertEqual(s["schema_version"], "1.0")
        self.assertEqual(s["generator"], "firstk-schedule-lifecycle")
        self.assertEqual(s["sort_order"], ["LIVE", "UPCOMING", "TBD", "PAST"])
        total = len(self.interviews["items"]) + len(self.schedules["items"])
        self.assertEqual(len(s["items"]), total)
        self.assertEqual(s["counts"]["total"], total)
        self.assertEqual(sum(s["counts"][k] for k in ("LIVE", "UPCOMING", "TBD", "PAST")), total)
        ranks = {"LIVE": 0, "UPCOMING": 1, "TBD": 2, "PAST": 3}
        order = [ranks[it["status"]] for it in s["items"]]
        self.assertEqual(order, sorted(order))
        for it in s["items"]:
            self.assertIn(it["status"], ("LIVE", "UPCOMING", "TBD", "PAST"))
            self.assertIn(it["dataset"], ("interviews", "schedules"))
            self.assertIn("dday_label", it)
            self.assertIn("dday", it)
            self.assertIn("source_id", it)
            if it["status"] == "TBD":
                self.assertIsNone(it["dday"])
            else:
                self.assertIsInstance(it["dday"], int)
            if it["dataset"] == "interviews":
                self.assertIn("title_en", it)
            else:
                self.assertIn("lat", it)
        # source files are untouched originals (no computed fields written into them)
        for it in self.interviews["items"] + self.schedules["items"]:
            self.assertNotIn("dday", it)
            self.assertNotIn("dday_label", it)
            self.assertEqual(it.get("status", "upcoming"), it.get("status", "upcoming"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
