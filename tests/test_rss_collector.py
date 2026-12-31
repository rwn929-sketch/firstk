#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Stdlib-only unit tests for the FirstK $0 RSS collector and dispatch formatter.

Run:
    python3 -m unittest discover -s kpop-live-hub/tests -p 'test_rss_collector.py' -v
"""
from __future__ import annotations

import importlib.util
import json
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
COLLECTOR = ROOT / "collector" / "rss_collector.py"
DISPATCH = ROOT / "collector" / "dispatch_format.py"
GATE = ROOT / "gate" / "verify_gate.py"
SAMPLE = ROOT / "data" / "live_feed_sample.json"


def load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, str(path))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


rc = load_module("firstk_rss_collector", COLLECTOR)
df = load_module("firstk_dispatch_format", DISPATCH)
gate = load_module("firstk_verify_gate", GATE)

KST = ZoneInfo("Asia/Seoul")


class TestUrlHashCompatibility(unittest.TestCase):
    def test_hash_matches_gate(self):
        urls = [
            "https://www.yna.co.kr/view/AKR20261230178100005",
            "https://isplus.com/article/view/isp202612300207",
            "https://news.sbs.co.kr/news/endPage.do?news_id=N1008916481",
            "https://www.soompi.com/article/1901024wpp/newjeans-haerin/",
            "HTTPS://Example.COM:443/path/?a=1&b=2#frag",
            "https://www.koreaboo.com/feed/",
        ]
        for u in urls:
            self.assertEqual(
                rc.hash_source_url(u), gate.hash_source_url(u),
                msg="hash mismatch vs gate for %s" % u,
            )

    def test_normalization_rules(self):
        self.assertEqual(rc.normalize_source_url("https://Example.com/"), "https://example.com")
        self.assertEqual(rc.normalize_source_url("http://example.com:80/a/"), "http://example.com/a")
        self.assertEqual(rc.normalize_source_url("https://example.com/a#x"), "https://example.com/a")
        # query is kept and case in path is preserved
        self.assertEqual(rc.normalize_source_url("https://example.com/A?b=1"), "https://example.com/A?b=1")
        self.assertEqual(rc.hash_source_url("https://example.com/a"), rc.hash_source_url("https://EXAMPLE.com/a/#frag"))


class TestTimeConversion(unittest.TestCase):
    def test_winter_offsets(self):
        dt = datetime(2026, 12, 30, 21, 20, 40, tzinfo=KST)
        t = rc.convert_times(dt)
        self.assertEqual(t["kst"], "2026-12-30T21:20:40+09:00")
        self.assertEqual(t["utc"], "2026-12-30T12:20:40+00:00")
        self.assertEqual(t["est"], "2026-12-30T07:20:40-05:00")
        self.assertEqual(t["pst"], "2026-12-30T04:20:40-08:00")
        self.assertEqual(t["jst"], "2026-12-30T21:20:40+09:00")
        self.assertEqual(t["wib"], "2026-12-30T19:20:40+07:00")
        self.assertEqual(t["offsets"]["est"], "-05:00")
        self.assertFalse(t["dst"]["est"])
        self.assertFalse(t["dst"]["pst"])

    def test_summer_dst(self):
        dt = datetime(2026, 7, 1, 9, 0, 0, tzinfo=KST)
        t = rc.convert_times(dt)
        self.assertEqual(t["est"], "2026-06-30T20:00:00-04:00")
        self.assertEqual(t["pst"], "2026-06-30T17:00:00-07:00")
        self.assertEqual(t["offsets"]["est"], "-04:00")
        self.assertTrue(t["dst"]["est"])
        self.assertTrue(t["dst"]["pst"])

    def test_matches_gate_convert(self):
        for iso in ("2026-12-30T21:20:40+09:00", "2026-07-01T09:00:00+09:00"):
            ours = rc.convert_times(datetime.fromisoformat(iso))
            theirs = gate.convert_kst_times(iso)
            self.assertEqual(ours["utc"], theirs["UTC"])
            self.assertEqual(ours["est"], theirs["America/New_York"])
            self.assertEqual(ours["pst"], theirs["America/Los_Angeles"])
            self.assertEqual(ours["jst"], theirs["Asia/Tokyo"])
            self.assertEqual(ours["wib"], theirs["Asia/Jakarta"])
            self.assertEqual(ours["utc_epoch"], theirs["epoch_sec"])


class TestPostedAtParsing(unittest.TestCase):
    def test_rfc2822_with_offset(self):
        dt = rc.parse_posted_at("Wed, 30 Dec 2026 21:20:40 +0900")
        self.assertEqual(dt.astimezone(KST).isoformat(timespec="seconds"), "2026-12-30T21:20:40+09:00")

    def test_rfc2822_gmt(self):
        dt = rc.parse_posted_at("Wed, 30 Dec 2026 10:31:04 +0000")
        self.assertEqual(dt.astimezone(KST).isoformat(timespec="seconds"), "2026-12-30T19:31:04+09:00")

    def test_naive_dc_date_is_kst(self):
        dt = rc.parse_posted_at("2026-12-30 21:52:05")
        self.assertEqual(dt.utcoffset().total_seconds(), 9 * 3600)
        self.assertEqual(dt.isoformat(timespec="seconds"), "2026-12-30T21:52:05+09:00")

    def test_bad_value(self):
        self.assertIsNone(rc.parse_posted_at(""))
        self.assertIsNone(rc.parse_posted_at("not a date"))


class TestKeywordAndRumor(unittest.TestCase):
    def test_strong_keyword_matches(self):
        strong, _ = rc.match_keywords("에스파, 새 미니앨범 타이틀곡 티저 공개")
        self.assertIn("에스파", strong)
        self.assertIn("미니앨범", strong)
        strong, _ = rc.match_keywords("Stray Kids announce new album and world tour")
        self.assertIn("Stray Kids", strong)
        self.assertIn("album", strong)

    def test_generic_words_do_not_trigger_alone(self):
        strong, weak = rc.match_keywords("K리그서 퇴출된 파주, 입장문 발표…무대 발표")
        self.assertEqual(strong, [])
        self.assertIn("무대", weak)

    def test_korean_word_collision_guards(self):
        strong, _ = rc.match_keywords("시가 보조금을 요청하고 있다는 설명")
        self.assertNotIn("청하", strong)
        strong, _ = rc.match_keywords("경기에 최선을 다할 것이라고 밝히고 있지 않다")
        self.assertNotIn("있지", strong)
        strong, _ = rc.match_keywords("있지, 새 앨범 발매")
        self.assertIn("있지", strong)

    def test_rumor_korean(self):
        hits = rc.find_rumor_hits("관계자에 따르면 두 사람이 열애 중이라고 한다")
        self.assertIn("관계자에 따르면", hits)

    def test_rumor_english_word_boundary(self):
        hits = rc.find_rumor_hits("The idol reportedly left the agency")
        self.assertIn("reportedly", hits)
        self.assertEqual(rc.find_rumor_hits("Rumours spread online"), ["rumours"])

    def test_item_status_rumor_vs_needs_translation(self):
        feed = {"key": "t", "source_name": "Test Feed", "source_platform": "rss", "lang": "ko",
                "source_feed_type": "news_rss"}
        now = datetime(2026, 12, 30, 13, 10, tzinfo=timezone.utc)
        base = {
            "title": "에스파 컴백 루머 확산",
            "link": "https://example.com/a",
            "guid": "https://example.com/a",
            "pubDate": "Wed, 30 Dec 2026 21:00:00 +0900",
            "dc_date": "",
            "description": "관계자에 따르면 컴백 일정이 논의 중이다",
            "content": "",
            "categories": "",
            "author": "",
        }
        rec = rc.item_to_record(base, feed, now)
        self.assertIsNotNone(rec)
        self.assertEqual(rec["status"], "unconfirmed")
        self.assertTrue(rec["rumor_hits"])

        base2 = dict(base)
        base2["title"] = "에스파 컴백 확정"
        base2["link"] = "https://example.com/b"
        base2["guid"] = "https://example.com/b"
        base2["description"] = "에스파가 새 미니앨범으로 컴백한다"
        rec2 = rc.item_to_record(base2, feed, now)
        self.assertEqual(rec2["status"], "needs_translation")
        self.assertEqual(rec2["topic_category"], "comeback")
        self.assertEqual(rec2["category"], "comeback")
        self.assertEqual(rec2["gate_status"], "draft")
        self.assertEqual(rec2["times_converted"]["est"], "2026-12-30T07:00:00-05:00")
        # Korean item -> schema-compatible gate source_item
        self.assertTrue(rec2["gate_bundle_eligible"])
        self.assertEqual(rec2["gate_source_item"]["raw_lang"], "ko-KR")
        self.assertEqual(rec2["gate_source_item"]["category"], "comeback")
        self.assertEqual(len(rec2["gate_source_item"]["raw_kr_sha256"]), 64)
        # Rumor item stays unconfirmed in both workflow and schema status
        self.assertEqual(rec["gate_status"], "unconfirmed")
        self.assertTrue(rec["is_rumor"])
        self.assertTrue(rec["gate_source_item"]["is_rumor"])

    def test_category_award_and_live(self):
        self.assertEqual(rc.classify_topic_category("슈퍼주니어 예성, 국가유산진흥원장 표창 수상", ""), "award")
        self.assertEqual(rc.classify_topic_category("아이브 월드투어 콘서트 개최", ""), "live")
        self.assertEqual(rc.classify_topic_category("오늘의 날씨", ""), "other")
        # schema.sql item_category enum mapping
        self.assertEqual(rc.to_gate_category("comeback"), "comeback")
        self.assertEqual(rc.to_gate_category("award"), "kr_first")
        self.assertEqual(rc.to_gate_category("live"), "kr_first")
        self.assertEqual(rc.to_gate_status("needs_translation"), "draft")
        self.assertEqual(rc.to_gate_status("unconfirmed"), "unconfirmed")

    def test_google_news_title_dedupe_key(self):
        rec = {"raw_title": "'새해 컴백' 아이유, 6년 만에 지상파 음악방송 출연 - 연합뉴스",
               "source_feed_type": "google_news"}
        plain = {"raw_title": "'새해 컴백' 아이유, 6년 만에 지상파 음악방송 출연",
                 "source_feed_type": "news_rss"}
        self.assertEqual(rc.title_dedupe_key(rec), rc.title_dedupe_key(plain))


class TestFeedParsing(unittest.TestCase):
    RSS = b"""<?xml version="1.0" encoding="UTF-8"?>
    <rss xmlns:dc="http://purl.org/dc/elements/1.1/" version="2.0"><channel>
      <title>t</title>
      <item>
        <title><![CDATA[EDGE \xec\xbb\xb4\xeb\xb0\xb1 \xed\x8b\xb0\xec\xa0\x80]]></title>
        <link>https://example.com/1</link>
        <description><![CDATA[<img src="x.png"> <b>\xec\x97\x90\xec\x8a\xa4\xed\x8c\x8c</b> \xeb\xaf\xb8\xeb\x8b\x88\xec\x95\xa8\xeb\xb2\x94 \xec\xa0\x95\xeb\xb3\xb4]]></description>
        <dc:date>2026-12-30 21:52:05</dc:date>
      </item>
    </channel></rss>"""

    def test_parse_rss_dc_date_and_clean_html(self):
        items = rc.parse_feed(self.RSS)
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["link"], "https://example.com/1")
        self.assertEqual(items[0]["dc_date"], "2026-12-30 21:52:05")
        rec = rc.item_to_record(
            items[0],
            {"key": "t", "source_name": "T", "source_platform": "rss", "lang": "ko"},
            datetime(2026, 12, 30, 13, 10, tzinfo=timezone.utc),
        )
        self.assertIsNotNone(rec)
        self.assertEqual(rec["raw_title"], "EDGE 컴백 티저")
        self.assertEqual(rec["raw_summary"], "에스파 미니앨범 정보")
        self.assertEqual(rec["source_posted_at"], "2026-12-30T21:52:05+09:00")
        self.assertNotIn("<", rec["raw_summary"])


class TestDispatchFormat(unittest.TestCase):
    def _sample_doc(self):
        return json.loads(SAMPLE.read_text(encoding="utf-8"))

    def test_dry_run_payloads_validate(self):
        doc = df.build_dry_run(self._sample_doc(), source_file=str(SAMPLE))
        self.assertTrue(doc["validation"]["ok"], doc["validation"]["errors"])
        self.assertEqual(df.selftest(doc), [])
        self.assertEqual(len(doc["telegram_html"]), doc["item_count"])
        self.assertEqual(len(doc["telegram_markdown_v2"]), doc["item_count"])
        self.assertEqual(sum(len(m["embeds"]) for m in doc["discord"]), doc["item_count"])

    def test_html_and_markdown_escaping(self):
        item = {
            "raw_title": "a<b> & <script> x_y*z!",
            "raw_summary": "100% <i>ok</i> (test) [x]",
            "source_name": "T&T",
            "source_url": "https://example.com/a_b?x=1&y=2",
            "category": "comeback",
            "status": "needs_translation",
            "source_posted_at": "2026-12-30T21:20:40+09:00",
            "times_converted": {"kst": "2026-12-30T21:20:40+09:00", "utc": "2026-12-30T12:20:40+00:00",
                                "est": "2026-12-30T07:20:40-05:00", "pst": "2026-12-30T04:20:40-08:00",
                                "jst": "2026-12-30T21:20:40+09:00", "wib": "2026-12-30T19:20:40+07:00"},
            "source_url_hash": "0" * 64,
        }
        h = df.build_telegram_html(item)
        self.assertIn("&lt;script&gt;", h["text"])
        self.assertNotIn("<script>", h["text"])
        self.assertEqual(df.validate_telegram_payload(h), [])
        m = df.build_telegram_markdown_v2(item)
        self.assertIn("x\\_y\\*z\\!", m["text"])
        # Telegram MarkdownV2: inside (...) of a link only ')' and '\\' need escaping
        self.assertEqual(df.escape_md_v2_url("https://example.com/a_(b)"), "https://example.com/a_(b\\)")
        self.assertEqual(df.validate_telegram_payload(m), [])

    def test_discord_chunking_and_limits(self):
        long_item = {
            "raw_title": "T" * 500,
            "raw_summary": "S" * 9000,
            "source_name": "S" * 2000,
            "source_url": "https://example.com/x",
            "category": "live",
            "status": "unconfirmed",
            "source_posted_at": "2026-12-30T21:20:40+09:00",
            "times_converted": {},
            "source_url_hash": "a" * 64,
        }
        items = [long_item] * 23
        msgs = df.build_discord_messages(items)
        self.assertEqual(len(msgs), 3)
        self.assertEqual([len(m["embeds"]) for m in msgs], [10, 10, 3])
        for m in msgs:
            self.assertEqual(df.validate_discord_payload(m), [])
        self.assertEqual(msgs[0]["embeds"][0]["color"], df.COLOR_UNCONFIRMED)
        self.assertLessEqual(len(msgs[0]["embeds"][0]["title"]), df.DISCORD_MAX_TITLE)
        self.assertLessEqual(len(msgs[0]["embeds"][0]["description"]), df.DISCORD_MAX_DESCRIPTION)

    def test_formatter_has_no_network_sender(self):
        for attr in ("urlopen", "send", "post", "request", "send_message"):
            self.assertFalse(hasattr(df, attr), "dispatch_format must stay offline: %s" % attr)


class TestLiveFeedSample(unittest.TestCase):
    def test_sample_has_real_collected_items(self):
        doc = json.loads(SAMPLE.read_text(encoding="utf-8"))
        items = doc["items"]
        self.assertGreaterEqual(len(items), 5)
        self.assertLessEqual(len(items), 10)
        self.assertEqual(doc["run_date_kst"], "2026-12-30")
        self.assertGreaterEqual(doc["stats"]["feeds_ok"], 1)
        hashes = set()
        required = ("source_platform", "source_name", "source_url", "source_url_hash",
                    "source_posted_at", "raw_title", "raw_summary", "category",
                    "topic_category", "status", "times_converted", "gate_source_item")
        for it in items:
            for field in required:
                self.assertIn(field, it)
            self.assertTrue(it["source_url"].startswith(("http://", "https://")))
            self.assertEqual(it["source_url_hash"], gate.hash_source_url(it["source_url"]))
            self.assertRegex(it["source_url_hash"], r"^[0-9a-f]{64}$")
            self.assertNotIn(it["source_url_hash"], hashes)
            hashes.add(it["source_url_hash"])
            self.assertTrue(it["source_posted_at"].startswith(doc["run_date_kst"]),
                            "sample must contain today's articles only")
            self.assertIn(it["status"], ("needs_translation", "unconfirmed"))
            self.assertIn(it["category"], rc.GATE_CATEGORY_VALUES)
            tc = it["times_converted"]
            for key in ("kst", "utc", "est", "pst", "jst", "wib"):
                self.assertIn(key, tc)
            # Source must be one of the verified free RSS feeds only.
            self.assertIn(it["source_name"], {f["source_name"] for f in rc.FEEDS})
        self.assertEqual(doc["stats"]["items_output"], len(items))

    def test_gate_source_item_matches_schema(self):
        """Every Korean item embeds a schema.json $defs.source_item that validates."""
        mjs = load_module("firstk_mini_jsonschema", ROOT / "tests" / "mini_jsonschema.py")
        schema = json.loads((ROOT / "schema.json").read_text(encoding="utf-8"))
        source_item_schema = {"$ref": "#/$defs/source_item"}
        doc = json.loads(SAMPLE.read_text(encoding="utf-8"))
        ko_items = [it for it in doc["items"] if it["source_lang"] == "ko"]
        self.assertGreaterEqual(len(ko_items), 5, "need Korean items for the gate bundle")
        for it in ko_items:
            gsi = it["gate_source_item"]
            self.assertIsNotNone(gsi)
            errs = mjs.validate(gsi, source_item_schema, root=schema)
            self.assertEqual(errs, [], msg="schema errors for %s: %s" % (it["source_url"], errs))
        for it in doc["items"]:
            if it["source_lang"] != "ko":
                self.assertIsNone(it["gate_source_item"])
                self.assertFalse(it["gate_bundle_eligible"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
