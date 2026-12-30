#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FirstK — $0 RSS collector (Python 3.9+ standard library only).

What it does
------------
1. Fetches the free, publicly syndicated RSS feeds verified on 2026-12-30
   (see ARCHITECTURE_AND_RESEARCH.md §2.3) sequentially, one at a time, with
   an ordinary browser User-Agent and a per-feed timeout.
2. Keeps only K-pop / idol / comeback / live related items (keyword filter).
3. De-duplicates by `source_url_hash` (SHA-256 of the normalised source URL —
   identical to gate/verify_gate.py::hash_source_url).
4. Parses the original post time (RFC 2822 `pubDate` or `dc:date`) and
   converts it with `zoneinfo` to KST / UTC / EST (America/New_York) /
   PST (America/Los_Angeles) / JST (Asia/Tokyo) / WIB (Asia/Jakarta),
   DST-aware.
5. Simple rumor detection: items containing a rumor keyword are stored with
   `status: "unconfirmed"`; everything else starts as `status: "needs_translation"`.
6. Writes a JSON feed file (default: kpop-live-hub/data/live_feed_sample.json).

Schema compatibility (kpop-live-hub/schema.json · schema.sql)
--------------------------------------------------------------
Each item carries both the collector workflow fields and the schema fields:
  * `category`       — schema.sql/schema.json item_category enum
                       (comeback | ig_live | kr_first | social). RSS news is
                       `kr_first` (Korea-first), a comeback story is `comeback`.
  * `topic_category` — fine-grained editorial topic (comeback | live | award |
                       broadcast | schedule | other), per ARCHITECTURE §3.2.
  * `status`         — collector workflow state (needs_translation | unconfirmed).
  * `gate_status`    — schema.sql source_items.status enum (draft | unconfirmed).
  * `gate_source_item` — schema.json $defs.source_item object for Korean items
                       (raw_kr = title + summary, raw_lang = ko-KR, raw_kr_sha256);
                       null for English cross-check feeds (Soompi, Koreaboo).

It never scrapes anything, never bypasses 403/404, never calls a paid API and
never sends anything to Telegram/Discord (that is dispatch_format.py, dry-run).

Usage
-----
    python3 kpop-live-hub/collector/rss_collector.py
    python3 kpop-live-hub/collector/rss_collector.py \
        --output kpop-live-hub/data/live_feed_sample.json \
        --max-items 10 --per-source 3 --max-age-hours 24
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple
from urllib.parse import urlsplit, urlunsplit
from zoneinfo import ZoneInfo

COLLECTOR_VERSION = "1.0.0"

# Ordinary browser User-Agent. Must never contain assistant/product identifiers.
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"
)
ACCEPT_HEADER = "application/rss+xml, application/atom+xml, application/xml, text/xml, */*;q=0.8"

KST = ZoneInfo("Asia/Seoul")
# Output key -> IANA zone. EST/PST are the US Eastern/Pacific local times
# (EST/EDT and PST/PDT as applicable — zoneinfo handles DST).
TARGET_ZONES: Tuple[Tuple[str, str], ...] = (
    ("utc", "UTC"),
    ("est", "America/New_York"),
    ("pst", "America/Los_Angeles"),
    ("jst", "Asia/Tokyo"),
    ("wib", "Asia/Jakarta"),
)

# ---------------------------------------------------------------------------
# Feed registry — only feeds actually verified working on 2026-12-30 (§2.3).
# ---------------------------------------------------------------------------
FEEDS: List[Dict[str, Any]] = [
    {
        "key": "yna_entertainment",
        "source_name": "연합뉴스 연예",
        "source_platform": "rss",
        "url": "https://www.yna.co.kr/rss/entertainment.xml",
        "lang": "ko",
        "timeout": 20,
        "required": True,
    },
    {
        "key": "isplus",
        "source_name": "일간스포츠",
        "source_platform": "rss",
        "url": "https://isplus.com/rss",
        "lang": "ko",
        "timeout": 25,
        "required": True,
    },
    {
        "key": "donga_entertainment",
        "source_name": "동아일보 연예",
        "source_platform": "rss",
        "url": "https://rss.donga.com/entertainment.xml",
        "lang": "ko",
        "timeout": 25,
        "required": True,
    },
    {
        "key": "sbs_entertainment",
        "source_name": "SBS 연예",
        "source_platform": "rss",
        "url": "https://news.sbs.co.kr/news/SectionRssFeed.do?sectionId=14",
        "lang": "ko",
        "timeout": 25,
        "required": True,
    },
    {
        "key": "soompi",
        "source_name": "Soompi",
        "source_platform": "rss",
        "url": "https://www.soompi.com/feed",
        "lang": "en",
        "timeout": 20,
        "required": True,
    },
    {
        "key": "koreaboo",
        "source_name": "Koreaboo",
        "source_platform": "rss",
        "url": "https://www.koreaboo.com/feed/",
        "lang": "en",
        "timeout": 20,
        "required": True,
    },
    {
        "key": "google_news_kpop",
        "source_name": "Google News (K-pop 검색)",
        "source_platform": "rss",
        "source_feed_type": "google_news",
        "url": "https://news.google.com/rss/search?"
               + urllib.parse.urlencode(
                   {"q": "K-pop OR 컴백 OR 아이돌", "hl": "ko", "gl": "KR", "ceid": "KR:ko"}
               ),
        "lang": "ko",
        "timeout": 20,
        "required": False,  # supplementary; 429s happen, never fatal
    },
]

# ---------------------------------------------------------------------------
# Keyword filter — K-pop / idol / comeback / live (two tiers)
# ---------------------------------------------------------------------------
# STRONG = K-pop specific on its own (group/artist names, comeback/album terms,
#          charts, music shows).
# WEAK   = only meaningful together with a STRONG hit (generic words such as
#          무대/데뷔/발매/라이브 that also appear in drama, sports or trot news).
# An item is kept only when at least one STRONG keyword matches.
STRONG_KO: Tuple[str, ...] = (
    # comeback / release
    "컴백", "미니앨범", "미니 앨범", "정규앨범", "정규 앨범", "정규 1집", "정규 2집", "정규 3집",
    "싱글앨범", "싱글 앨범", "디지털 싱글", "신곡", "신보", "앨범", "타이틀곡", "수록곡",
    "트랙리스트", "뮤직비디오", "뮤비", "리패키지", "콘셉트 포토", "콘셉트포토",
    "컴백쇼",
    # live / performance (specific)
    "쇼케이스", "팬미팅", "팬콘", "월드투어", "월드 투어", "앙코르",
    # industry / shows
    "걸그룹", "보이그룹", "음악방송", "음악 방송", "음원", "음원차트", "빌보드",
    "아이튠즈", "스포티파이", "뮤직뱅크", "인기가요", "엠카운트다운", "음악중심", "쇼챔피언",
    "가요대전", "가요대축제", "가요대상", "MAMA", "골든디스크", "한터차트", "써클차트",
    "OST", "위버스", "응원봉", "안무", "댄스 챌린지",
    # agencies
    "하이브", "SM엔터", "JYP", "YG엔터",
    # groups / artists (Korean spellings)
    "방탄소년단", "블랙핑크", "스트레이 키즈", "스트레이키즈", "세븐틴", "에스파", "아이브",
    "뉴진스", "투모로우바이투게더", "엔하이픈", "트와이스", "르세라핌", "아이유",
    "엔시티", "엑소", "샤이니", "레드벨벳", "제로베이스원", "보이넥스트도어",
    "베이비몬스터", "케플러", "스테이씨", "엔믹스", "이즈나", "아일릿", "프로미스나인",
    "오마이걸", "마마무", "우주소녀", "에이핑크", "갓세븐", "몬스타엑스", "더보이즈",
    "에이티즈", "트레저", "위너", "데이식스", "엔플라잉", "태연", "제니", "로제", "리사",
    "정국", "지드래곤", "헤이즈", "악뮤", "잔나비", "슈퍼주니어", "피원하모니",
    "소녀시대", "동방신기", "(여자)아이들", "여자아이들", "키스오브라이프", "하츠투하츠",
    "캣츠아이", "올데이프로젝트", "미야오", "피프티피프티", "비비지", "빌리", "트리플에스",
    "유니스", "클라씨", "위클리", "권은비", "최예나", "이채연", "김세정", "강다니엘",
)

# Korean words that are also ordinary Korean words (있지 = "is", 청하 = "request",
# 화사 = "radiant") — matched with syllable lookarounds instead of raw substring.
KO_REGEX_KEYWORDS: Tuple[Tuple[str, str], ...] = (
    (
        "있지",
        r"(?<![가-힣])있지(?=\s*(?:,|의|가|는|와|도|멤버|류진|예지|채령|유나|리아))"
        r"|(?<![가-힣])있지\s+(?!(?:않|못|아니|만|있|없|여전|아직|위|하|보|된|될))",
    ),
    ("청하", r"(?<![가-힣])청하(?=\s*(?:,|의|가|는|와|도|\s))" ),
    ("화사", r"(?<![가-힣])화사(?=\s*(?:,|의|가|는|와|도|\s))" ),
    ("선미", r"(?<![가-힣])선미(?=\s*(?:,|의|가|는|와|도|\s))" ),
    ("라이즈", r"(?<![가-힣])라이즈(?=\s*(?:,|\.|의|가|는|와|도|\s))" ),
)
_KO_REGEX_RES = tuple((kw, re.compile(p)) for kw, p in KO_REGEX_KEYWORDS)

WEAK_KO: Tuple[str, ...] = (
    "데뷔", "발매", "라이브", "공연", "투어", "콘서트", "페스티벌", "팬사인회", "인스타",
    "무대", "팬덤", "티저",
)

# Latin keywords (word-boundary, case-insensitive).
STRONG_LATIN: Tuple[str, ...] = (
    "K-pop", "Kpop", "comeback", "mini album", "full album", "studio album", "single album",
    "title track", "music video", "MV", "fan meeting", "fanmeeting", "fansign",
    "world tour", "girl group", "boy group", "album", "tracklist", "repackage",
    "concept photo", "Billboard", "iTunes", "Spotify", "music show", "OST", "Weverse",
    "choreography", "dance challenge", "HYBE", "SM Entertainment", "JYP",
    "YG Entertainment",
    "BTS", "BLACKPINK", "Stray Kids", "SEVENTEEN", "aespa", "IVE", "NewJeans",
    "TOMORROW X TOGETHER", "TXT", "ENHYPEN", "TWICE", "LE SSERAFIM", "ITZY", "NCT",
    "NCT DREAM", "NCT WISH", "WayV", "EXO", "SHINee", "Red Velvet", "ZEROBASEONE",
    "RIIZE", "BOYNEXTDOOR", "BABYMONSTER", "Kep1er", "STAYC", "NMIXX", "izna", "ILLIT",
    "fromis_9", "OH MY GIRL", "MAMAMOO", "WJSN", "Apink", "GOT7", "MONSTA X", "THE BOYZ",
    "ATEEZ", "TREASURE", "iKON", "DAY6", "N.Flying", "Girls' Generation",
    "SNSD", "Super Junior", "TVXQ", "(G)I-DLE", "GIDLE", "KISS OF LIFE", "KATSEYE",
    "Hearts2Hearts", "ALLDAY PROJECT", "MEOVV", "FIFTY FIFTY", "VIVIZ", "Billlie",
    "Weeekly", "tripleS", "UNIS", "QWER", "IU", "Taeyeon", "Jennie", "Jisoo", "Rosé",
    "Lisa", "Jimin", "Jung Kook", "JungKook", "G-Dragon", "PSY", "Chungha", "Sunmi",
    "Hwasa", "Heize", "AKMU", "BOL4",
)
WEAK_LATIN: Tuple[str, ...] = (
    "showcase", "concert", "tour", "encore", "live", "debut", "idol", "festival",
    "teaser", "fandom",
)

_STRONG_KO_LIST = STRONG_KO
_WEAK_KO_LIST = WEAK_KO

def _latin_pattern(words: Tuple[str, ...]) -> "re.Pattern[str]":
    return re.compile(
        r"(?<![A-Za-z0-9])(" + "|".join(re.escape(k) for k in sorted(words, key=len, reverse=True)) + r")(?![A-Za-z0-9])",
        re.IGNORECASE,
    )

_STRONG_LATIN_RE = _latin_pattern(STRONG_LATIN)
_WEAK_LATIN_RE = _latin_pattern(WEAK_LATIN)
_LATIN_CANON = {k.lower(): k for k in STRONG_LATIN + WEAK_LATIN}

# ---------------------------------------------------------------------------
# Category rules (evaluated on the title first, then the summary)
# Values follow the architecture enum: comeback|release|schedule|live|broadcast|award|other
# ---------------------------------------------------------------------------
CATEGORY_RULES: Tuple[Tuple[str, Tuple[str, ...]], ...] = (
    ("comeback", (
        r"컴백", r"신곡", r"신보", r"미니\s*앨범", r"정규\s*(?:앨범|\d+\s*집)", r"싱글\s*앨범",
        r"디지털\s*싱글", r"앨범", r"타이틀곡", r"수록곡", r"트랙리스트", r"티저", r"뮤직비디오",
        r"뮤비", r"\bMV\b", r"리패키지", r"콘셉트\s*포토", r"컴백쇼",
        r"\bcomeback\b", r"\balbum\b", r"\bteaser\b", r"\bmusic video\b", r"\btitle track\b",
        r"\btracklist\b", r"\brepackage\b",
    )),
    ("live", (
        r"콘서트", r"월드\s*투어", r"\bworld tour\b", r"팬미팅", r"팬콘", r"쇼케이스",
        r"라이브", r"\blive\b", r"앙코르", r"\bencore\b", r"페스티벌", r"\bfestival\b", r"공연",
        r"팬사인회", r"\bfansign\b", r"\bfan meeting\b", r"\bconcert\b", r"\bshowcase\b",
    )),
    ("award", (
        r"시상식", r"수상", r"표창", r"어워드", r"\bawards?\b", r"\bMAMA\b", r"\bMMA\b",
        r"골든디스크", r"가요대상", r"서울가요대상", r"연예대상", r"대상\s*(?:수상|받|차지|영예|후보)",
        r"올해의\s*(?:가수|노래|앨범|예능인)",
    )),
    ("broadcast", (
        r"음악\s*방송", r"뮤직뱅크", r"인기가요", r"엠카운트다운", r"음악중심", r"쇼챔피언",
        r"가요대전", r"가요대축제", r"\bOST\b", r"music show", r"방송\s*출연", r"예능\s*출연",
    )),
    ("schedule", (
        r"일정", r"캘린더", r"예고", r"\bschedule\b", r"\bcalendar\b",
    )),
)
_CATEGORY_RES = tuple(
    (name, tuple(re.compile(p, re.IGNORECASE) for p in pats)) for name, pats in CATEGORY_RULES
)

# ---------------------------------------------------------------------------
# Rumor detection (simple; the full gate in gate/verify_gate.py runs again
# before publishing, including a broader keyword list).
# ---------------------------------------------------------------------------
KO_RUMOR_KEYWORDS: Tuple[str, ...] = (
    "관계자에 따르면", "루머", "미확인", "미확정", "추정", "카더라",
)
EN_RUMOR_RE = re.compile(r"\b(rumou?rs?|reportedly|unconfirmed|allegedly|rumoured|rumored)\b", re.IGNORECASE)


# ---------------------------------------------------------------------------
# Hashing helpers (identical normalisation to gate/verify_gate.py)
# ---------------------------------------------------------------------------
def normalize_source_url(url: str) -> str:
    """Canonical URL used for `source_url_hash` — same as the publish gate.

    - strip surrounding whitespace
    - lowercase scheme + host, drop default port (:80 / :443)
    - drop #fragment
    - collapse trailing slash (root "/" -> "")
    - keep path case and query
    """
    if not isinstance(url, str):
        return ""
    s = url.strip()
    if not s:
        return ""
    parts = urlsplit(s)
    scheme = parts.scheme.lower()
    netloc = parts.netloc.lower()
    if scheme == "http" and netloc.endswith(":80"):
        netloc = netloc[:-3]
    if scheme == "https" and netloc.endswith(":443"):
        netloc = netloc[:-4]
    path = parts.path
    if path == "/":
        path = ""
    elif path.endswith("/"):
        path = path.rstrip("/")
    return urlunsplit((scheme, netloc, path, parts.query, ""))


def hash_source_url(url: str) -> Optional[str]:
    norm = normalize_source_url(url)
    if not norm:
        return None
    return hashlib.sha256(norm.encode("utf-8")).hexdigest()


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# ---------------------------------------------------------------------------
# Timezone conversion
# ---------------------------------------------------------------------------
def parse_posted_at(raw: str) -> Optional[datetime]:
    """Parse an RFC 2822 `pubDate` or ISO-ish `dc:date` into an aware datetime.

    Naive values (e.g. 일간스포츠 dc:date "2026-12-30 21:52:05") are KST.
    """
    if not raw:
        return None
    s = raw.strip()
    if not s:
        return None
    try:
        dt = email_parse(s)
        if dt is not None:
            return dt
    except (TypeError, ValueError, IndexError):
        pass
    iso = s
    if iso.endswith(("Z", "z")):
        iso = iso[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(iso)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=KST)
        return dt
    except ValueError:
        pass
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y/%m/%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y%m%d%H%M%S"):
        try:
            dt = datetime.strptime(s[:len(fmt) + 6], fmt)
            return dt.replace(tzinfo=KST)
        except ValueError:
            continue
    return None


def email_parse(s: str) -> Optional[datetime]:
    from email.utils import parsedate_to_datetime

    dt = parsedate_to_datetime(s)
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def convert_times(dt: datetime) -> Dict[str, Any]:
    """KST / UTC / EST / PST / JST / WIB conversion (DST aware via zoneinfo)."""
    kst_dt = dt.astimezone(KST)
    out: Dict[str, Any] = {
        "kst": kst_dt.isoformat(timespec="seconds"),
        "utc_epoch": int(kst_dt.timestamp()),
        "offsets": {},
        "dst": {},
    }
    for key, zone in TARGET_ZONES:
        z = ZoneInfo(zone)
        conv = kst_dt.astimezone(z)
        out[key] = conv.isoformat(timespec="seconds")
        off = conv.utcoffset() or timedelta(0)
        total_min = int(off.total_seconds() // 60)
        sign = "+" if total_min >= 0 else "-"
        total_min = abs(total_min)
        out["offsets"][key] = "%s%02d:%02d" % (sign, total_min // 60, total_min % 60)
        if key in ("est", "pst"):
            out["dst"][key] = bool(conv.dst())
    return out


# ---------------------------------------------------------------------------
# Text cleaning
# ---------------------------------------------------------------------------
_TAG_RE = re.compile(r"<[^>]+>")
_WS_RE = re.compile(r"[\s\u00a0\u200b]+")
_IMG_RE = re.compile(r"<img[^>]*>", re.IGNORECASE)


def clean_text(raw: Any) -> str:
    if raw is None:
        return ""
    s = str(raw)
    s = _IMG_RE.sub(" ", s)          # drop inline images entirely
    s = _TAG_RE.sub(" ", s)          # strip HTML tags
    s = html.unescape(s)             # &lsquo; &ldquo; &amp; ...
    s = s.replace("\u2018", "'").replace("\u2019", "'")
    s = s.replace("\u201c", '"').replace("\u201d", '"')
    s = _WS_RE.sub(" ", s).strip()
    return s


def truncate(text: str, max_len: int) -> str:
    if len(text) <= max_len:
        return text
    return text[: max_len - 1].rstrip() + "…"


# ---------------------------------------------------------------------------
# Keyword filter / category / rumor
# ---------------------------------------------------------------------------
def match_keywords(text: str) -> Tuple[List[str], List[str]]:
    """Return (strong_hits, weak_hits) for a title+summary string."""
    strong: List[str] = []
    weak: List[str] = []
    if not text:
        return strong, weak
    norm = _WS_RE.sub(" ", text)
    for kw in _STRONG_KO_LIST:
        if kw in norm and kw not in strong:
            strong.append(kw)
    for kw, pat in _KO_REGEX_RES:
        if kw not in strong and pat.search(norm):
            strong.append(kw)
    for m in _STRONG_LATIN_RE.finditer(norm):
        canon = _LATIN_CANON.get(m.group(1).lower(), m.group(1))
        if canon not in strong:
            strong.append(canon)
    for kw in _WEAK_KO_LIST:
        if kw in norm and kw not in weak and kw not in strong:
            weak.append(kw)
    for m in _WEAK_LATIN_RE.finditer(norm):
        canon = _LATIN_CANON.get(m.group(1).lower(), m.group(1))
        if canon not in weak and canon not in strong:
            weak.append(canon)
    return strong, weak


def classify_topic_category(title: str, summary: str) -> str:
    """Fine-grained editorial topic — matches ARCHITECTURE_AND_RESEARCH.md item.category.

    Returns one of: comeback | live | award | broadcast | schedule | other.
    """
    for text in (title, summary):
        if not text:
            continue
        for name, patterns in _CATEGORY_RES:
            for pat in patterns:
                if pat.search(text):
                    return name
    return "other"


# schema.sql / schema.json `item_category` enum: comeback | ig_live | kr_first | social
# RSS news from Korean outlets is "Korea-first" (kr_first); a comeback story is "comeback".
GATE_CATEGORY_VALUES: Tuple[str, ...] = ("comeback", "ig_live", "kr_first", "social")

def to_gate_category(topic_category: str) -> str:
    return "comeback" if topic_category == "comeback" else "kr_first"


def to_gate_status(status: str) -> str:
    """Map collector workflow status to schema.sql source_items.status enum."""
    if status == "unconfirmed":
        return "unconfirmed"
    return "draft"  # waiting for translation + verification_logs trigger


def find_rumor_hits(text: str) -> List[str]:
    hits: List[str] = []
    if not text:
        return hits
    for kw in KO_RUMOR_KEYWORDS:
        if kw in text and kw not in hits:
            hits.append(kw)
    for m in EN_RUMOR_RE.finditer(text):
        tok = m.group(0).lower()
        if tok not in hits:
            hits.append(tok)
    return hits


# ---------------------------------------------------------------------------
# Fetch + parse
# ---------------------------------------------------------------------------
def fetch_feed(url: str, timeout: int, retries: int = 2, backoff: float = 2.0,
               sleep=time.sleep) -> Tuple[Optional[bytes], Dict[str, Any]]:
    """Sequential GET with retries on transient errors (429/5xx/network)."""
    info: Dict[str, Any] = {"url": url, "attempts": 0, "http_status": None, "error": None}
    last_err: Optional[str] = None
    for attempt in range(1, retries + 2):
        info["attempts"] = attempt
        req = urllib.request.Request(
            url,
            headers={"User-Agent": USER_AGENT, "Accept": ACCEPT_HEADER},
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                body = resp.read()
                info["http_status"] = getattr(resp, "status", None) or resp.getcode()
                info["content_type"] = resp.headers.get("Content-Type", "")
                info["bytes"] = len(body)
                info["error"] = None
                return body, info
        except urllib.error.HTTPError as exc:
            info["http_status"] = exc.code
            last_err = "HTTP %s %s" % (exc.code, exc.reason)
            retryable = exc.code in (429, 500, 502, 503, 504)
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last_err = "%s: %s" % (type(exc).__name__, exc)
            retryable = True
        if not retryable or attempt > retries:
            break
        sleep(backoff * attempt)
    info["error"] = last_err
    return None, info


def _local_name(tag: str) -> str:
    if "}" in tag:
        return tag.rsplit("}", 1)[1]
    return tag


def _child_text(elem: ET.Element, names: Iterable[str]) -> str:
    wanted = set(names)
    for child in list(elem):
        if _local_name(child.tag) in wanted:
            return "".join(child.itertext())
    return ""


def _atom_link(entry: ET.Element) -> str:
    for child in list(entry):
        if _local_name(child.tag) == "link":
            href = child.attrib.get("href")
            if href and child.attrib.get("rel", "alternate") == "alternate":
                return href
    return _child_text(entry, ("id",))


def parse_feed(xml_bytes: bytes) -> List[Dict[str, str]]:
    """Parse RSS 2.0 (incl. dc:date) or Atom into plain dicts."""
    parser = ET.XMLParser()
    root = ET.fromstring(xml_bytes, parser=parser)
    items: List[Dict[str, str]] = []
    if _local_name(root.tag) == "feed":
        entries = [e for e in list(root) if _local_name(e.tag) == "entry"]
        for e in entries:
            items.append({
                "title": _child_text(e, ("title",)),
                "link": _atom_link(e),
                "guid": _child_text(e, ("id",)),
                "pubDate": _child_text(e, ("published", "updated")),
                "dc_date": "",
                "description": _child_text(e, ("summary", "content")),
                "content": "",
                "categories": ",".join(
                    (c.attrib.get("term") or "".join(c.itertext()))
                    for c in list(e) if _local_name(c.tag) == "category"
                ),
                "author": _child_text(e, ("author", "name")),
            })
        return items

    channel = None
    for child in list(root):
        if _local_name(child.tag) == "channel":
            channel = child
            break
    raw_items = [c for c in list(channel if channel is not None else root)
                 if _local_name(c.tag) == "item"]
    for it in raw_items:
        cats = []
        for c in list(it):
            if _local_name(c.tag) == "category":
                t = "".join(c.itertext()).strip()
                if t:
                    cats.append(t)
        items.append({
            "title": _child_text(it, ("title",)),
            "link": _child_text(it, ("link",)),
            "guid": _child_text(it, ("guid",)),
            "pubDate": _child_text(it, ("pubDate", "published", "updated")),
            "dc_date": _child_text(it, ("date",)),  # dc:date (일간스포츠)
            "description": _child_text(it, ("description", "summary")),
            "content": _child_text(it, ("encoded", "content")),
            "categories": ",".join(cats),
            "author": _child_text(it, ("creator", "author")),
        })
    return items


def item_to_record(raw_item: Dict[str, str], feed: Dict[str, Any],
                   fetched_at: datetime) -> Optional[Dict[str, Any]]:
    title = clean_text(raw_item.get("title"))
    link = (raw_item.get("link") or raw_item.get("guid") or "").strip()
    if not title or not link:
        return None
    if not (link.startswith("http://") or link.startswith("https://")):
        return None

    summary_raw = raw_item.get("description") or raw_item.get("content") or ""
    summary = clean_text(summary_raw)
    if summary == title:
        summary = ""

    # Post time: pubDate first, then dc:date (일간스포츠 has only dc:date).
    posted_raw = (raw_item.get("pubDate") or "").strip()
    dt = parse_posted_at(posted_raw) if posted_raw else None
    if dt is None:
        posted_raw = (raw_item.get("dc_date") or "").strip()
        dt = parse_posted_at(posted_raw) if posted_raw else None

    # Keyword filter over title + summary: at least one STRONG K-pop keyword required.
    haystack = title + " " + summary
    strong, weak = match_keywords(haystack)
    if not strong:
        return None
    matched = strong + weak

    rumor_hits = find_rumor_hits(haystack)
    topic_category = classify_topic_category(title, summary)
    gate_category = to_gate_category(topic_category)
    status = "unconfirmed" if rumor_hits else "needs_translation"
    gate_status = to_gate_status(status)

    times = convert_times(dt) if dt is not None else None
    source_posted_at = times["kst"] if times else None

    url_hash = hash_source_url(link)
    fetched_iso = fetched_at.astimezone(KST).isoformat(timespec="seconds")
    source_lang = feed.get("lang", "ko")

    # Schema-compatible gate `source_item` (schema.json $defs.source_item).
    # Only Korean-language items are eligible as the immutable ko-KR original
    # (schema requires raw_lang == 'ko-KR'); English feeds are cross-check sources.
    gate_source_item: Optional[Dict[str, Any]] = None
    gate_eligible = source_lang == "ko" and source_posted_at is not None and url_hash is not None
    raw_kr = None
    raw_kr_sha256 = None
    if gate_eligible:
        raw_kr = title + (("\n\n" + summary) if summary else "")
        raw_kr_sha256 = sha256_hex(raw_kr.encode("utf-8"))
        gate_source_item = {
            "id": "rss:" + url_hash[:16],
            "source_platform": feed.get("source_platform", "rss"),
            "source_account": None,
            "source_url": link,
            "source_url_hash": url_hash,
            "raw_kr": raw_kr,
            "raw_kr_sha256": raw_kr_sha256,
            "raw_lang": "ko-KR",
            "source_posted_at": source_posted_at,
            "ingested_at": fetched_iso,
            "category": gate_category,
            "status": gate_status,
            "is_rumor": bool(rumor_hits),
        }

    return {
        "source_platform": feed.get("source_platform", "rss"),
        "source_feed_type": feed.get("source_feed_type", "news_rss"),
        "source_name": feed["source_name"],
        "source_lang": source_lang,
        "source_url": link,
        "source_url_hash": url_hash,
        "source_posted_at": source_posted_at,
        "source_posted_at_raw": posted_raw or None,
        "fetched_at": fetched_iso,
        "raw_title": title,
        "raw_summary": truncate(summary, 300),
        # `category` is the schema.sql/schema.json item_category enum
        # (comeback | ig_live | kr_first | social); `topic_category` is the
        # fine-grained editorial topic (comeback | live | award | broadcast |
        # schedule | other).
        "category": gate_category,
        "topic_category": topic_category,
        # `status` is the collector workflow state (needs_translation | unconfirmed);
        # `gate_status` mirrors schema.sql source_items.status enum (draft | unconfirmed).
        "status": status,
        "gate_status": gate_status,
        "is_rumor": bool(rumor_hits),
        "rumor_hits": rumor_hits,
        "matched_keywords": matched[:8],
        "matched_strong_keywords": strong[:8],
        "gate_bundle_eligible": bool(gate_eligible),
        "gate_source_item": gate_source_item,
        "times_converted": times,
        "guid": (raw_item.get("guid") or "").strip() or None,
        "raw_item_sha256": sha256_hex(
            json.dumps(raw_item, ensure_ascii=False, sort_keys=True).encode("utf-8")
        ),
    }


def title_dedupe_key(rec: Dict[str, Any]) -> str:
    """Normalised title used to drop the same wire story carried by two feeds.

    Google News appends " - <publisher>" to every title; strip that suffix so a
    Google News copy of a Yonhap article matches the Yonhap item itself.
    """
    t = rec.get("raw_title") or ""
    if rec.get("source_feed_type") == "google_news":
        t = re.sub(r"\s+-\s+[^-]{1,40}$", "", t)
    return re.sub(r"[^0-9a-z가-힣]+", "", t.lower())


# ---------------------------------------------------------------------------
# Orchestration
# ---------------------------------------------------------------------------
def collect(feeds: Optional[List[Dict[str, Any]]] = None, max_age_hours: float = 24.0,
            max_items: int = 0, per_source: int = 0,
            now: Optional[datetime] = None,
            fetcher=fetch_feed, sleep=time.sleep,
            verbose: bool = True) -> Dict[str, Any]:
    """Run one collection pass and return the output document dict."""
    now = now or datetime.now(timezone.utc)
    feed_list = list(FEEDS if feeds is None else feeds)
    cutoff = now - timedelta(hours=max_age_hours)

    feed_status: List[Dict[str, Any]] = []
    candidates: List[Dict[str, Any]] = []
    seen_hashes: set = set()
    dup_url_count = 0
    dup_title_count = 0
    seen_titles: set = set()
    total_parsed = 0
    total_matched = 0

    for idx, feed in enumerate(feed_list):
        if idx > 0:
            sleep(0.5)  # polite sequential pacing between feeds
        t0 = time.time()
        body, info = fetcher(feed["url"], feed.get("timeout", 20))
        status: Dict[str, Any] = {
            "key": feed["key"],
            "source_name": feed["source_name"],
            "url": feed["url"],
            "http_status": info.get("http_status"),
            "attempts": info.get("attempts"),
            "bytes": info.get("bytes", 0),
            "duration_sec": round(time.time() - t0, 2),
            "ok": False,
            "items_in_feed": 0,
            "items_matched": 0,
            "items_kept": 0,
            "error": info.get("error"),
        }
        if body is None:
            if verbose:
                print("  [FEED FAIL] %-20s %s" % (feed["key"], info.get("error")), file=sys.stderr)
            feed_status.append(status)
            continue
        status["response_sha256"] = sha256_hex(body)
        try:
            items = parse_feed(body)
        except ET.ParseError as exc:
            status["error"] = "ParseError: %s" % exc
            if verbose:
                print("  [PARSE FAIL] %-19s %s" % (feed["key"], exc), file=sys.stderr)
            feed_status.append(status)
            continue

        status["ok"] = True
        status["items_in_feed"] = len(items)
        total_parsed += len(items)

        kept_this_feed = 0
        matched_this_feed = 0
        for raw_item in items:
            rec = item_to_record(raw_item, feed, now)
            if rec is None:
                continue
            matched_this_feed += 1
            total_matched += 1
            # Time window
            if rec["times_converted"] is not None:
                posted_dt = datetime.fromisoformat(rec["source_posted_at"])
                if posted_dt < cutoff or posted_dt > now + timedelta(hours=1):
                    continue
            # URL-hash dedupe
            h = rec["source_url_hash"]
            if h in seen_hashes:
                dup_url_count += 1
                continue
            # Same normalised title from another feed = same story wire copy
            title_key = title_dedupe_key(rec)
            if title_key and title_key in seen_titles:
                dup_title_count += 1
                continue
            seen_hashes.add(h)
            if title_key:
                seen_titles.add(title_key)
            candidates.append(rec)
            kept_this_feed += 1

        status["items_matched"] = matched_this_feed
        status["items_kept"] = kept_this_feed
        feed_status.append(status)
        if verbose:
            print(
                "  [feed] %-20s http=%s items=%3d matched=%3d kept=%3d (%.2fs)"
                % (feed["key"], info.get("http_status"), len(items), matched_this_feed,
                   kept_this_feed, time.time() - t0)
            )

    # Newest first; tie-break by source name for determinism.
    candidates.sort(
        key=lambda r: (
            -(datetime.fromisoformat(r["source_posted_at"]).timestamp()
              if r["source_posted_at"] else 0),
            r["source_name"],
            r["source_url_hash"],
        )
    )

    if per_source and per_source > 0:
        counts: Dict[str, int] = {}
        capped: List[Dict[str, Any]] = []
        for rec in candidates:
            c = counts.get(rec["source_name"], 0)
            if c >= per_source:
                continue
            counts[rec["source_name"]] = c + 1
            capped.append(rec)
        candidates = capped

    if max_items and max_items > 0:
        candidates = candidates[:max_items]

    by_source: Dict[str, int] = {}
    by_category: Dict[str, int] = {}
    by_gate_category: Dict[str, int] = {}
    for rec in candidates:
        by_source[rec["source_name"]] = by_source.get(rec["source_name"], 0) + 1
        tc_key = rec.get("topic_category", rec["category"])
        by_category[tc_key] = by_category.get(tc_key, 0) + 1
        by_gate_category[rec["category"]] = by_gate_category.get(rec["category"], 0) + 1

    doc: Dict[str, Any] = {
        "schema_version": "1.0",
        "collector": "firstk-rss-collector",
        "collector_version": COLLECTOR_VERSION,
        "generated_at": now.astimezone(KST).isoformat(timespec="seconds"),
        "run_date_kst": now.astimezone(KST).date().isoformat(),
        "window": {
            "max_age_hours": max_age_hours,
            "cutoff_kst": cutoff.astimezone(KST).isoformat(timespec="seconds"),
            "max_items": max_items or None,
            "per_source_cap": per_source or None,
        },
        "stats": {
            "feeds_configured": len(feed_list),
            "feeds_ok": sum(1 for s in feed_status if s["ok"]),
            "items_parsed": total_parsed,
            "items_keyword_matched": total_matched,
            "duplicates_removed_by_url_hash": dup_url_count,
            "duplicates_removed_by_title": dup_title_count,
            "items_output": len(candidates),
            "unconfirmed_flagged": sum(1 for r in candidates if r["status"] == "unconfirmed"),
            "by_source": by_source,
            "by_category": by_category,
            "by_gate_category": by_gate_category,
        },
        "feed_status": feed_status,
        "items": candidates,
    }
    return doc


def main(argv: Optional[List[str]] = None) -> int:
    default_output = Path(__file__).resolve().parents[1] / "data" / "live_feed_sample.json"
    ap = argparse.ArgumentParser(description="FirstK $0 RSS collector (stdlib only)")
    ap.add_argument("--output", "-o", default=str(default_output),
                    help="output JSON path (default: kpop-live-hub/data/live_feed_sample.json)")
    ap.add_argument("--max-items", type=int, default=10,
                    help="max items written (0 = unlimited; default 10)")
    ap.add_argument("--per-source", type=int, default=3,
                    help="max items per source (0 = unlimited; default 3)")
    ap.add_argument("--max-age-hours", type=float, default=24.0,
                    help="only items posted within this many hours (default 24)")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args(argv)

    print("[FirstK RSS collector v%s] %s" % (
        COLLECTOR_VERSION, datetime.now(KST).isoformat(timespec="seconds")))
    doc = collect(max_age_hours=args.max_age_hours, max_items=args.max_items,
                  per_source=args.per_source, verbose=not args.quiet)

    out = Path(args.output)
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(out.suffix + ".tmp")
    tmp.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(out)

    st = doc["stats"]
    print(
        "[done] feeds_ok=%d/%d parsed=%d keyword_matched=%d dup_url=%d dup_title=%d output=%d "
        "unconfirmed=%d -> %s"
        % (st["feeds_ok"], st["feeds_configured"], st["items_parsed"],
           st["items_keyword_matched"], st["duplicates_removed_by_url_hash"],
           st["duplicates_removed_by_title"], st["items_output"], st["unconfirmed_flagged"], out)
    )
    print("[by_source] %s" % json.dumps(st["by_source"], ensure_ascii=False))
    print("[by_category] %s" % json.dumps(st["by_category"], ensure_ascii=False))
    failed_required = [
        s["key"] for s in doc["feed_status"]
        if not s["ok"] and next(f for f in FEEDS if f["key"] == s["key"]).get("required", True)
    ]
    if failed_required:
        print("[warn] required feeds failed: %s" % ", ".join(failed_required), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
