#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FirstK — publish gate (deterministic, stdlib only, Python 3.9+).

Usage:
    python3 kpop-live-hub/gate/verify_gate.py <bundle.json>
    python3 kpop-live-hub/gate/verify_gate.py <bundle.json> --existing-hashes registry.json
    cat bundle.json | python3 kpop-live-hub/gate/verify_gate.py -

Exit codes:
    0  pass        (action="pass",        status="verified")
    1  block       (action="block",       status="blocked")
    2  quarantine  (action="quarantine",  status="unconfirmed" forced by rumor keyword)
    3  usage / input error (bad file, bad JSON, missing argument)

Rules (physical publish block):
    MISSING_SOURCE_URL       block       source_url missing or not http(s)://...
    DUPLICATE_SOURCE         block       source_url_hash already registered
    MISSING_LANGUAGE         block       any of en-US/es/zh/ja/ar/ru missing or empty
    INVALID_GROUP_TYPE       block       source_item.group_type not in boy_group|girl_group|solo|mixed|unknown
                                         (omitted -> default 'unknown', allowed)
    RUMOR_DETECTED           quarantine  rumor / unconfirmed keywords in raw or translation
    DATETIME_NUM_MISMATCH    block       a date/time/number in raw_kr is missing/mismatched
                                         in any translation (regex extraction + canonical compare)
    ENTITY_LOCK_VIOLATION    block       forbidden glossary alias used, or a required official
                                         spelling is missing in a translation
    EMPTY_RAW_KR             block       Korean raw original is empty

Utilities:
    hash_source_url(url) -> sha256 hex of normalized URL
    convert_kst_times(kst_iso) -> KST -> UTC / America/New_York / America/Los_Angeles /
                                  Asia/Tokyo / Asia/Jakarta (DST aware, zoneinfo)
    calc_latency_sec(source_posted_at, published_at) -> int seconds

This module deliberately uses only the Python standard library.
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
import unicodedata
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple
from urllib.parse import urlsplit, urlunsplit
from zoneinfo import ZoneInfo

GATE_VERSION = "1.0.0"

REQUIRED_LANGS: Tuple[str, ...] = ("en-US", "es", "zh", "ja", "ar", "ru")
RTL_LANGS: Tuple[str, ...] = ("ar",)

ALLOWED_PLATFORMS = ("x", "instagram", "ig_live", "rss", "youtube", "weverse", "press")
ALLOWED_CATEGORIES = ("comeback", "ig_live", "kr_first", "social")
ALLOWED_SOURCE_STATUS = ("draft", "verified", "unconfirmed", "blocked", "published", "retracted")
ALLOWED_GROUP_TYPES = ("boy_group", "girl_group", "solo", "mixed", "unknown")
DEFAULT_GROUP_TYPE = "unknown"

ERROR_CODES: Tuple[str, ...] = (
    "EMPTY_RAW_KR",
    "MISSING_SOURCE_URL",
    "DUPLICATE_SOURCE",
    "MISSING_LANGUAGE",
    "INVALID_GROUP_TYPE",
    "RUMOR_DETECTED",
    "DATETIME_NUM_MISMATCH",
    "ENTITY_LOCK_VIOLATION",
)
BLOCK_CODES = frozenset(
    ("EMPTY_RAW_KR", "MISSING_SOURCE_URL", "DUPLICATE_SOURCE", "MISSING_LANGUAGE",
     "INVALID_GROUP_TYPE", "DATETIME_NUM_MISMATCH", "ENTITY_LOCK_VIOLATION")
)

# ---------------------------------------------------------------------------
# Timezone helpers
# ---------------------------------------------------------------------------
KST = ZoneInfo("Asia/Seoul")
TARGET_ZONES: Tuple[str, ...] = (
    "UTC",
    "America/New_York",
    "America/Los_Angeles",
    "Asia/Tokyo",
    "Asia/Jakarta",
)
DST_ZONES: Tuple[str, ...] = ("America/New_York", "America/Los_Angeles")


def _parse_datetime(value: Any) -> datetime:
    """Parse ISO-8601 datetime. Naive values are treated as KST (Asia/Seoul)."""
    if isinstance(value, datetime):
        dt = value
    else:
        text = str(value).strip()
        if text.endswith(("Z", "z")):
            text = text[:-1] + "+00:00"
        dt = datetime.fromisoformat(text)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=KST)
    return dt


def convert_kst_times(kst_iso: str) -> Dict[str, Any]:
    """Convert a KST timestamp to UTC / New York / Los Angeles / Tokyo / Jakarta.

    DST is handled by zoneinfo (IANA tz database). A naive input is assumed to be KST.
    """
    dt = _parse_datetime(kst_iso)
    kst_dt = dt.astimezone(KST)
    out: Dict[str, Any] = {
        "input": str(kst_iso),
        "kst": kst_dt.isoformat(timespec="seconds"),
        "epoch_sec": int(kst_dt.timestamp()),
    }
    offsets: Dict[str, str] = {}
    dst: Dict[str, bool] = {}
    for zone in TARGET_ZONES:
        z = ZoneInfo(zone)
        converted = kst_dt.astimezone(z)
        out[zone] = converted.isoformat(timespec="seconds")
        offset = converted.utcoffset()
        offsets[zone] = "%+03d:%02d" % (
            int(offset.total_seconds() // 3600) if offset.total_seconds() >= 0
            else -int(abs(offset.total_seconds()) // 3600),
            int((abs(offset.total_seconds()) % 3600) // 60),
        )
        if zone in DST_ZONES:
            dst[zone] = bool(converted.dst())
    out["offsets"] = offsets
    out["dst"] = dst
    return out


def calc_latency_sec(source_posted_at: str, published_at: str) -> int:
    """Seconds between the Korean source post time and the FirstK publish time."""
    start = _parse_datetime(source_posted_at)
    end = _parse_datetime(published_at)
    return int(round((end - start).total_seconds()))


# ---------------------------------------------------------------------------
# URL normalization / hashing (duplicate source guard)
# ---------------------------------------------------------------------------
def normalize_source_url(url: str) -> str:
    """Canonical URL used for duplicate detection (and the source_url_hash value).

    - strip surrounding whitespace
    - lowercase scheme + host, drop default port (:80 / :443)
    - drop #fragment
    - collapse trailing slash (root "/" -> "")
    - keep path case (X status IDs / Instagram shortcodes are case-sensitive) and query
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


def _is_valid_http_url(url: Any) -> bool:
    if not isinstance(url, str):
        return False
    s = url.strip()
    if not s or any(ch.isspace() for ch in s):
        return False
    try:
        parts = urlsplit(s)
    except ValueError:
        return False
    if parts.scheme.lower() not in ("http", "https"):
        return False
    if not parts.netloc:
        return False
    return bool(re.match(r"^https?://[^\s/]+", s, re.IGNORECASE))


# ---------------------------------------------------------------------------
# Text normalization + token extraction (dates / times / numbers)
# ---------------------------------------------------------------------------
_ND_CACHE: Dict[str, str] = {}


def to_ascii_digits(text: str) -> str:
    """Convert any Unicode decimal digits (Arabic-Indic, Persian, full-width...) to ASCII
    and normalize Arabic thousands/decimal separators (٬ -> ',', ٫ -> '.')."""
    out: List[str] = []
    for ch in text:
        if ch == "\u066c":  # ARABIC THOUSANDS SEPARATOR
            out.append(",")
            continue
        if ch == "\u066b":  # ARABIC DECIMAL SEPARATOR
            out.append(".")
            continue
        if "0" <= ch <= "9":
            out.append(ch)
            continue
        if unicodedata.category(ch) == "Nd":
            mapped = _ND_CACHE.get(ch)
            if mapped is None:
                try:
                    mapped = str(unicodedata.digit(ch))
                except (ValueError, TypeError):
                    mapped = ch
                _ND_CACHE[ch] = mapped
            out.append(mapped)
        else:
            out.append(ch)
    return "".join(out)


def _mask(text: str, spans: Sequence[Tuple[int, int]]) -> str:
    if not spans:
        return text
    chars = list(text)
    n = len(chars)
    for start, end in spans:
        start = max(0, start)
        end = min(n, end)
        for i in range(start, end):
            if chars[i] not in "\n\r":
                chars[i] = " "
    return "".join(chars)


_MONTHS_EN = {
    "january": 1, "jan": 1, "february": 2, "feb": 2, "march": 3, "mar": 3,
    "april": 4, "apr": 4, "may": 5, "june": 6, "jun": 6, "july": 7, "jul": 7,
    "august": 8, "aug": 8, "september": 9, "sep": 9, "sept": 9, "october": 10,
    "oct": 10, "november": 11, "nov": 11, "december": 12, "dec": 12,
}
_MONTHS_ES = {
    "enero": 1, "febrero": 2, "marzo": 3, "abril": 4, "mayo": 5, "junio": 6,
    "julio": 7, "agosto": 8, "septiembre": 9, "setiembre": 9, "octubre": 10,
    "noviembre": 11, "diciembre": 12,
}
_MONTHS_RU = {
    "января": 1, "февраля": 2, "марта": 3, "апреля": 4, "мая": 5, "июня": 6,
    "июля": 7, "августа": 8, "сентября": 9, "октября": 10, "ноября": 11, "декабря": 12,
}


def _alt(keys: Iterable[str]) -> str:
    return "|".join(re.escape(k) for k in sorted(keys, key=len, reverse=True))


_MONTH_EN_RE = _alt(_MONTHS_EN)
_MONTH_ES_RE = _alt(_MONTHS_ES)
_MONTH_RU_RE = _alt(_MONTHS_RU)

_URL_RE = re.compile(r"(?:https?://|www\.)\S+", re.IGNORECASE)
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")

_DATE_PATTERNS: List[Tuple[str, re.Pattern, Any]] = [
    # 1) Korean: 2027년 1월 15일
    ("ko", re.compile(r"(?<!\d)(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일"), lambda m: (int(m.group(1)), int(m.group(2)), int(m.group(3)))),
    # 2) CJK: 2027年1月15日 / 号
    ("cjk", re.compile(r"(?<!\d)(\d{4})\s*[年]\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号號]"), lambda m: (int(m.group(1)), int(m.group(2)), int(m.group(3)))),
    # 3) ISO numeric: 2027-01-15 / 2027.1.15 / 2027/01/15
    ("iso", re.compile(r"(?<!\d)(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?!\d)"), lambda m: (int(m.group(1)), int(m.group(2)), int(m.group(3)))),
    # 4) English: January 15, 2027 / Jan. 15 2027
    ("en_mdy", re.compile(r"(?<![A-Za-z])(" + _MONTH_EN_RE + r")\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d)", re.IGNORECASE),
     lambda m: (int(m.group(3)), _MONTHS_EN[m.group(1).lower()], int(m.group(2)))),
    # 5) English: 15 January 2027
    ("en_dmy", re.compile(r"(?<!\d)(\d{1,2})(?:st|nd|rd|th)?\s+(" + _MONTH_EN_RE + r")\.?,?\s+(\d{4})(?!\d)", re.IGNORECASE),
     lambda m: (int(m.group(3)), _MONTHS_EN[m.group(2).lower()], int(m.group(1)))),
    # 6) Spanish: 15 de enero de 2027
    ("es", re.compile(r"(?<!\d)(\d{1,2})\s+de\s+(" + _MONTH_ES_RE + r")\s+(?:de\s+|del\s+)?(\d{4})(?!\d)", re.IGNORECASE),
     lambda m: (int(m.group(3)), _MONTHS_ES[m.group(2).lower()], int(m.group(1)))),
    # 7) Russian: 15 января 2027 (года)
    ("ru", re.compile(r"(?<!\d)(\d{1,2})\s+(" + _MONTH_RU_RE + r")\s+(\d{4})(?!\d)", re.IGNORECASE),
     lambda m: (int(m.group(3)), _MONTHS_RU[m.group(2).lower()], int(m.group(1)))),
    # 8) Korean yearless: 1월 15일
    ("ko_md", re.compile(r"(?<!\d)(\d{1,2})\s*월\s*(\d{1,2})\s*일"), lambda m: (None, int(m.group(1)), int(m.group(2)))),
    # 9) CJK yearless: 1月15日
    ("cjk_md", re.compile(r"(?<!\d)(\d{1,2})\s*月\s*(\d{1,2})\s*[日号號]"), lambda m: (None, int(m.group(1)), int(m.group(2)))),
]


def _valid_date(y: Optional[int], m: int, d: int) -> bool:
    if not (1 <= m <= 12 and 1 <= d <= 31):
        return False
    if y is not None and not (1900 <= y <= 2200):
        return False
    try:
        year = y if y is not None else 2024  # leap year -> allows Feb 29 on yearless dates
        datetime(year, m, d)
        return True
    except ValueError:
        return False


def _fmt_date(y: Optional[int], m: int, d: int) -> str:
    if y is None:
        return "--%02d-%02d" % (m, d)
    return "%04d-%02d-%02d" % (y, m, d)


def extract_dates(text: str, base_spans: Optional[Sequence[Tuple[int, int]]] = None) -> Tuple[List[str], List[Tuple[int, int]]]:
    """Extract canonical date tokens ('YYYY-MM-DD' or '--MM-DD') + their spans."""
    tokens: List[str] = []
    spans: List[Tuple[int, int]] = list(base_spans or [])
    working = _mask(text, spans)
    for _name, pattern, conv in _DATE_PATTERNS:
        for m in pattern.finditer(working):
            y, mo, d = conv(m)
            if not _valid_date(y, mo, d):
                continue
            tokens.append(_fmt_date(y, mo, d))
            spans.append((m.start(), m.end()))
        working = _mask(text, spans)
    # de-duplicate preserving order
    seen = set()
    ordered: List[str] = []
    for t in tokens:
        if t not in seen:
            seen.add(t)
            ordered.append(t)
    return ordered, spans


_TIME_PATTERNS_CJK_KO: List[Tuple[re.Pattern, Any]] = [
    # Korean: [오전|오후|아침|새벽|저녁|밤] 6시 [30분] [정각]
    (re.compile(r"(?:(오전|오후|아침|새벽|저녁|밤)\s*)?(?<!\d)(\d{1,2})\s*시(?!간)(?:\s*(\d{1,2})\s*분)?(?:\s*정각)?"),
     lambda m: (m.group(1), int(m.group(2)), int(m.group(3)) if m.group(3) else 0)),
    # Japanese: [午前|午後] 18時 [00分]
    (re.compile(r"(?:(午前|午後)\s*)?(?<!\d)(\d{1,2})\s*時(?:\s*(\d{1,2})\s*分)?"),
     lambda m: (m.group(1), int(m.group(2)), int(m.group(3)) if m.group(3) else 0)),
    # Chinese: [上午|下午|晚上|凌晨|中午] 18点 [30分] / 6點
    (re.compile(r"(?:(上午|下午|晚上|凌晨|中午)\s*)?(?<!\d)(\d{1,2})\s*[点點](?:\s*(\d{1,2})\s*分)?"),
     lambda m: (m.group(1), int(m.group(2)), int(m.group(3)) if m.group(3) else 0)),
]
_AMPM_RE = re.compile(
    r"(?<![\d:])(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.\s?m\.?|p\.\s?m\.?)(?![A-Za-z])",
    re.IGNORECASE,
)
_ARABIC_T_RE = re.compile(r"(?<![\d:])(\d{1,2}):(\d{2})\s*([مص])(?=$|[^\u0600-\u06FF])")
_BARE_24H_RE = re.compile(r"(?<![\d:])(\d{1,2}):(\d{2})(?![\d:])")


def _resolve_hour(marker: Optional[str], hour: int, minute: int) -> Optional[Tuple[int, int]]:
    if not (0 <= minute <= 59):
        return None
    h = hour
    if marker:
        if marker in ("오후", "저녁", "밤", "午後", "下午", "晚上"):
            if h < 12:
                h += 12
        elif marker in ("오전", "아침", "새벽", "午前", "上午", "凌晨"):
            if h == 12:
                h = 0
        elif marker == "中午":
            if h < 12:
                h += 12
    if not (0 <= h <= 23):
        return None
    return h, minute


def extract_times(text: str, base_spans: Optional[Sequence[Tuple[int, int]]] = None) -> Tuple[List[str], List[Tuple[int, int]]]:
    """Extract canonical 24h time tokens ('HH:MM') + all spans (dates + times)."""
    spans: List[Tuple[int, int]] = list(base_spans or [])
    found: List[str] = []
    working = _mask(text, spans)

    # 1) Korean / Japanese / Chinese 時·시·点 forms
    for pattern, conv in _TIME_PATTERNS_CJK_KO:
        for m in pattern.finditer(working):
            marker, hour, minute = conv(m)
            resolved = _resolve_hour(marker, hour, minute)
            if resolved is None:
                continue
            found.append("%02d:%02d" % resolved)
            spans.append((m.start(), m.end()))
        working = _mask(text, spans)

    # 2) English / Spanish / Latin AM-PM (6:00 PM, 12:00 AM, 6 p. m.)
    for m in _AMPM_RE.finditer(working):
        hour = int(m.group(1))
        minute = int(m.group(2)) if m.group(2) else 0
        marker = "pm" if m.group(3).strip().lower().startswith("p") else "am"
        if not (1 <= hour <= 12) or not (0 <= minute <= 59):
            continue
        h = hour % 12 + (12 if marker == "pm" else 0)
        found.append("%02d:%02d" % (h, minute))
        spans.append((m.start(), m.end()))
    working = _mask(text, spans)

    # 3) Arabic ساعة ٦:٠٠ م / ص
    for m in _ARABIC_T_RE.finditer(working):
        hour = int(m.group(1))
        minute = int(m.group(2))
        suffix = m.group(3)
        if not (1 <= hour <= 12) or not (0 <= minute <= 59):
            continue
        h = hour % 12 + (12 if suffix == "م" else 0)
        found.append("%02d:%02d" % (h, minute))
        spans.append((m.start(), m.end()))
    working = _mask(text, spans)

    # 4) Bare 24h HH:MM
    for m in _BARE_24H_RE.finditer(working):
        hour = int(m.group(1))
        minute = int(m.group(2))
        if not (0 <= hour <= 23 and 0 <= minute <= 59):
            continue
        found.append("%02d:%02d" % (hour, minute))
        spans.append((m.start(), m.end()))

    seen = set()
    ordered: List[str] = []
    for t in found:
        if t not in seen:
            seen.add(t)
            ordered.append(t)
    return ordered, spans


_MULT_KO_CJK = {"조": Decimal(10) ** 12, "억": Decimal(10) ** 8, "만": Decimal(10) ** 4,
                "천": Decimal(10) ** 3, "万": Decimal(10) ** 4, "億": Decimal(10) ** 8, "千": Decimal(10) ** 3}
_MULT_LATIN = {"k": Decimal(10) ** 3, "m": Decimal(10) ** 6, "b": Decimal(10) ** 9}

_NUM_MULT_RE = re.compile(r"(?<![\d.,])(\d+(?:\.\d+)?)\s*(조|억|만|천|万|億|千)")
_NUM_KM_RE = re.compile(r"(?<![\d.,])(\d+(?:\.\d+)?)\s*([KkMmBb])(?![A-Za-z0-9])")
_NUM_GROUPED_RE = re.compile(r"(?<![\d.,])\d{1,3}(?:[,\u00a0\u202f ]\d{3})+(?:\.\d+)?(?!\d)")
_NUM_DOT_GROUPED_RE = re.compile(r"(?<![\d.,])\d{1,3}(?:\.\d{3})+(?!\d)")
_NUM_PLAIN_RE = re.compile(r"(?<![\d.])\d+(?:\.\d+)?")


def _fmt_dec(value: Decimal) -> Optional[str]:
    try:
        v = value.normalize()
    except InvalidOperation:
        return None
    if v == v.to_integral_value():
        return str(int(v))
    s = format(v, "f").rstrip("0").rstrip(".")
    return s or "0"


def _decimal(text: str) -> Optional[Decimal]:
    try:
        return Decimal(text)
    except InvalidOperation:
        return None


def extract_numbers(text: str, base_spans: Optional[Sequence[Tuple[int, int]]] = None) -> Tuple[List[str], List[Tuple[int, int]]]:
    """Extract canonical numeric values (50만 -> 500000, 500,000 -> 500000, 50万 -> 500000)."""
    spans: List[Tuple[int, int]] = list(base_spans or [])
    found: List[str] = []
    working = _mask(text, spans)

    def take(pattern: re.Pattern, transform) -> None:
        nonlocal working
        for m in pattern.finditer(working):
            value = transform(m)
            if value is None:
                continue
            canonical = _fmt_dec(value)
            if canonical is None:
                continue
            found.append(canonical)
            spans.append((m.start(), m.end()))
        working = _mask(text, spans)

    # 1) Korean / CJK multipliers: 50만, 3천, 50万
    take(_NUM_MULT_RE, lambda m: (_decimal(m.group(1)) or Decimal(0)) * _MULT_KO_CJK[m.group(2)])
    # 2) 500K / 1.5M / 2B
    take(_NUM_KM_RE, lambda m: (_decimal(m.group(1)) or Decimal(0)) * _MULT_LATIN[m.group(2).lower()])
    # 3) 500,000 / 500 000 / 500 000
    take(_NUM_GROUPED_RE, lambda m: _decimal(re.sub(r"[,\u00a0\u202f ]", "", m.group(0))))
    # 4) 500.000 (Spanish thousands separator)
    take(_NUM_DOT_GROUPED_RE, lambda m: _decimal(m.group(0).replace(".", "")))
    # 5) plain numbers (2집 -> 2, 2nd -> 2, 1.5 -> 1.5)
    take(_NUM_PLAIN_RE, lambda m: _decimal(m.group(0)))

    seen = set()
    ordered: List[str] = []
    for t in found:
        if t not in seen:
            seen.add(t)
            ordered.append(t)
    return ordered, spans


def extract_dates_iso_datetime(text: str, base_spans: Sequence[Tuple[int, int]]):
    """Detect full ISO-8601 datetimes (2027-01-15T18:00:00+09:00) so that seconds are not
    left behind and mis-read as numbers."""
    iso_re = re.compile(
        r"(?<!\d)(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?(?!\d)"
    )
    working = _mask(text, base_spans)
    dates: List[str] = []
    times: List[str] = []
    spans: List[Tuple[int, int]] = list(base_spans)
    for m in iso_re.finditer(working):
        y, mo, d, hh, mm = int(m.group(1)), int(m.group(2)), int(m.group(3)), int(m.group(4)), int(m.group(5))
        if not _valid_date(y, mo, d) or not (0 <= hh <= 23 and 0 <= mm <= 59):
            continue
        dates.append(_fmt_date(y, mo, d))
        times.append("%02d:%02d" % (hh, mm))
        spans.append((m.start(), m.end()))
    return dates, times, spans


def extract_tokens(text: Any) -> Dict[str, List[str]]:
    """Return {'dates': [...], 'times': [...], 'numbers': [...]} for a piece of text."""
    if not isinstance(text, str):
        return {"dates": [], "times": [], "numbers": []}
    norm = to_ascii_digits(text)
    url_spans = [m.span() for m in _URL_RE.finditer(norm)]
    url_spans += [m.span() for m in _EMAIL_RE.finditer(norm)]
    iso_dates, iso_times, spans = extract_dates_iso_datetime(norm, url_spans)
    dates, date_spans = extract_dates(norm, spans)
    dates = list(dict.fromkeys(iso_dates + dates))
    times, time_spans = extract_times(norm, list(spans) + list(date_spans))
    times = list(dict.fromkeys(iso_times + times))
    numbers, _ = extract_numbers(norm, list(spans) + list(date_spans) + list(time_spans))
    return {"dates": dates, "times": times, "numbers": numbers}


# ---------------------------------------------------------------------------
# Rumor keyword detection
# ---------------------------------------------------------------------------
_KO_RUMOR_KEYWORDS = (
    "루머", "관계자에 따르면", "미확인", "미확정", "추정", "카더라", "알려졌", "보도됐", "보도되었",
)
_EN_RUMOR_RE = re.compile(
    r"\b(rumou?rs?|reportedly|unconfirmed|allegedly|rumoured|rumored)\b", re.IGNORECASE
)


def find_rumor_hits(text: Any) -> List[str]:
    if not isinstance(text, str) or not text:
        return []
    hits: List[str] = []
    for kw in _KO_RUMOR_KEYWORDS:
        if kw in text and kw not in hits:
            hits.append(kw)
    for m in _EN_RUMOR_RE.finditer(text):
        token = m.group(0).lower()
        if token not in hits:
            hits.append(token)
    return hits


# ---------------------------------------------------------------------------
# Glossary / Entity lock helpers
# ---------------------------------------------------------------------------
_LATIN_OR_DIGIT_RE = re.compile(r"[A-Za-z0-9]")


def _is_latin_form(form: str) -> bool:
    return bool(form) and all((ord(ch) < 128) or ch.isspace() or ch in "-_'.&" for ch in form)


def _contains_form(text: str, form: str) -> bool:
    if not form or not isinstance(text, str):
        return False
    if _is_latin_form(form):
        pat = r"(?<![A-Za-z0-9])" + re.escape(form) + r"(?![A-Za-z0-9])"
        return re.search(pat, text, re.IGNORECASE) is not None
    return form.lower() in text.lower()


def _mask_forms(text: str, forms: Iterable[str]) -> str:
    masked = text
    for form in forms:
        if not form:
            continue
        if _is_latin_form(form):
            pat = r"(?<![A-Za-z0-9])" + re.escape(form) + r"(?![A-Za-z0-9])"
        else:
            pat = re.escape(form)
        masked = re.sub(pat, lambda m: " " * len(m.group(0)), masked, flags=re.IGNORECASE)
    return masked


def _translation_text(tr: Any) -> str:
    if not isinstance(tr, dict):
        return ""
    title = tr.get("title") if isinstance(tr.get("title"), str) else ""
    summary = tr.get("summary") if isinstance(tr.get("summary"), str) else ""
    return title + "\n" + summary


def _normalize_translations(raw: Any) -> Dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, list):
        out: Dict[str, Any] = {}
        for item in raw:
            if isinstance(item, dict) and isinstance(item.get("lang"), str):
                out[item["lang"]] = item
        return out
    return {}


def _hash_registry(values: Any) -> set:
    registry = set()
    if not isinstance(values, (list, tuple, set)):
        return registry
    for v in values:
        if not isinstance(v, str):
            continue
        s = v.strip()
        if not s:
            continue
        if re.fullmatch(r"[0-9a-fA-F]{64}", s):
            registry.add(s.lower())
        else:
            h = hash_source_url(s)
            if h:
                registry.add(h)
    return registry


# ---------------------------------------------------------------------------
# Main gate
# ---------------------------------------------------------------------------
def verify_bundle(
    bundle: Any,
    existing_url_hashes: Optional[Sequence[str]] = None,
    now: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Run all gate rules on a post bundle and return the gate result dict."""
    warnings: List[Dict[str, str]] = []
    errors: List[Dict[str, Any]] = []

    if not isinstance(bundle, dict):
        bundle = {}
    source_item = bundle.get("source_item") if isinstance(bundle.get("source_item"), dict) else {}
    glossary = bundle.get("glossary") if isinstance(bundle.get("glossary"), list) else []
    translations = _normalize_translations(bundle.get("translations"))

    # ---- EMPTY_RAW_KR -----------------------------------------------------
    raw_kr = source_item.get("raw_kr")
    raw_ok = isinstance(raw_kr, str) and bool(raw_kr.strip())
    if not raw_ok:
        errors.append({
            "code": "EMPTY_RAW_KR",
            "severity": "block",
            "message": "source_item.raw_kr (Korean original) is empty",
            "details": {"present": isinstance(raw_kr, str), "length": len(raw_kr) if isinstance(raw_kr, str) else 0},
        })
    raw_text = raw_kr if isinstance(raw_kr, str) else ""

    # ---- MISSING_SOURCE_URL ----------------------------------------------
    source_url = source_item.get("source_url")
    url_ok = _is_valid_http_url(source_url)
    url_str = source_url.strip() if isinstance(source_url, str) else ""
    source_url_hash = hash_source_url(url_str) if url_str else None
    if not url_ok:
        errors.append({
            "code": "MISSING_SOURCE_URL",
            "severity": "block",
            "message": "source_url is missing or is not an http(s):// URL",
            "details": {"source_url": source_url if isinstance(source_url, str) else None},
        })

    # ---- DUPLICATE_SOURCE ------------------------------------------------
    registry = _hash_registry(existing_url_hashes)
    registry |= _hash_registry(bundle.get("existing_url_hashes"))
    registry |= _hash_registry(bundle.get("existing_urls"))
    duplicate = bool(source_url_hash and source_url_hash in registry)
    if duplicate:
        errors.append({
            "code": "DUPLICATE_SOURCE",
            "severity": "block",
            "message": "source_url_hash is already registered (duplicate source blocked)",
            "details": {"source_url_hash": source_url_hash, "registry_size": len(registry),
                        "normalized_url": normalize_source_url(url_str)},
        })

    # ---- GROUP_TYPE (feed classification, optional -> default 'unknown') --
    raw_group_type = source_item.get("group_type")
    group_type_defaulted = raw_group_type is None or (isinstance(raw_group_type, str) and not raw_group_type.strip())
    if group_type_defaulted:
        group_type = DEFAULT_GROUP_TYPE
        group_type_valid = True
    elif isinstance(raw_group_type, str) and raw_group_type.strip() in ALLOWED_GROUP_TYPES:
        group_type = raw_group_type.strip()
        group_type_valid = True
    else:
        group_type = DEFAULT_GROUP_TYPE
        group_type_valid = False
        errors.append({
            "code": "INVALID_GROUP_TYPE",
            "severity": "block",
            "message": "source_item.group_type is not one of the allowed group_type values",
            "details": {"received": raw_group_type, "allowed": list(ALLOWED_GROUP_TYPES),
                        "fallback": DEFAULT_GROUP_TYPE},
        })

    # ---- MISSING_LANGUAGE ------------------------------------------------
    missing_langs: List[str] = []
    missing_fields: Dict[str, List[str]] = {}
    for lang in REQUIRED_LANGS:
        tr = translations.get(lang)
        if not isinstance(tr, dict):
            missing_langs.append(lang)
            missing_fields[lang] = ["title", "summary"]
            continue
        bad: List[str] = []
        if not isinstance(tr.get("title"), str) or not tr.get("title", "").strip():
            bad.append("title")
        if not isinstance(tr.get("summary"), str) or not tr.get("summary", "").strip():
            bad.append("summary")
        if bad:
            missing_langs.append(lang)
            missing_fields[lang] = bad
    if missing_langs:
        errors.append({
            "code": "MISSING_LANGUAGE",
            "severity": "block",
            "message": "one or more of the 6 required languages is missing or empty",
            "details": {"required_langs": list(REQUIRED_LANGS), "missing_langs": missing_langs,
                        "missing_fields": missing_fields},
        })

    # ---- RUMOR_DETECTED (quarantine) ------------------------------------
    rumor_hits: Dict[str, List[str]] = {}
    raw_rumor = find_rumor_hits(raw_text)
    if raw_rumor:
        rumor_hits["raw_kr"] = raw_rumor
    per_lang_rumor: Dict[str, List[str]] = {}
    for lang in REQUIRED_LANGS:
        tr = translations.get(lang)
        if not isinstance(tr, dict):
            continue
        hits = find_rumor_hits(_translation_text(tr))
        per_lang_rumor[lang] = hits
        if hits:
            rumor_hits[lang] = hits
    if rumor_hits:
        errors.append({
            "code": "RUMOR_DETECTED",
            "severity": "quarantine",
            "message": "rumor / unconfirmed keyword detected; item is quarantined and forced to status='unconfirmed'",
            "details": {"hits": rumor_hits, "forced_status": "unconfirmed"},
        })

    # ---- DATETIME_NUM_MISMATCH ------------------------------------------
    raw_tokens = extract_tokens(raw_text)
    per_lang_missing: Dict[str, Dict[str, List[str]]] = {}
    translation_checks: Dict[str, Dict[str, Any]] = {}
    for lang in REQUIRED_LANGS:
        tr = translations.get(lang)
        present = isinstance(tr, dict) and bool(_translation_text(tr).strip())
        text = _translation_text(tr) if present else ""
        tr_tokens = extract_tokens(text) if present else {"dates": [], "times": [], "numbers": []}
        missing_dates: List[str] = []
        missing_times: List[str] = []
        missing_numbers: List[str] = []
        if present:
            tr_date_set = set(tr_tokens["dates"])
            tr_monthdays = {t[2:] for t in tr_tokens["dates"] if t.startswith("--")} | \
                           {t[5:] for t in tr_tokens["dates"] if not t.startswith("--")}
            for d in raw_tokens["dates"]:
                if d.startswith("--"):
                    # yearless source date (e.g. 12월 31일): month-day must appear in the translation
                    if not (d in tr_date_set or d[2:] in tr_monthdays):
                        missing_dates.append(d)
                else:
                    if d in tr_date_set:
                        continue
                    # accept a yearless translation date with the same month-day
                    if ("--" + d[5:]) in tr_date_set:
                        continue
                    missing_dates.append(d)
            tr_time_set = set(tr_tokens["times"])
            for t in raw_tokens["times"]:
                if t not in tr_time_set:
                    missing_times.append(t)
            tr_num_set = set(tr_tokens["numbers"])
            for n in raw_tokens["numbers"]:
                if n not in tr_num_set:
                    missing_numbers.append(n)
        per_lang_missing[lang] = {"dates": missing_dates, "times": missing_times, "numbers": missing_numbers}
        translation_checks[lang] = {
            "present": present,
            "missing_dates": missing_dates,
            "missing_times": missing_times,
            "missing_numbers": missing_numbers,
            "entity_violations": [],
            "rumor_hits": per_lang_rumor.get(lang, []),
        }

    mismatched_langs = {
        lang: m for lang, m in per_lang_missing.items()
        if m["dates"] or m["times"] or m["numbers"]
    }
    if mismatched_langs:
        details: Dict[str, Any] = {"source_tokens": raw_tokens, "per_lang_missing": mismatched_langs}
        if any(lang not in translations for lang in mismatched_langs):
            details["note"] = "missing language listed with all source tokens missing"
        errors.append({
            "code": "DATETIME_NUM_MISMATCH",
            "severity": "block",
            "message": "a date, time, or number in raw_kr is missing or mismatched in a translation",
            "details": details,
        })

    # ---- ENTITY_LOCK_VIOLATION ------------------------------------------
    entity_violations: List[Dict[str, Any]] = []
    for entry in glossary:
        if not isinstance(entry, dict):
            continue
        entity_key = entry.get("entity_key") or "?"
        official = entry.get("official") if isinstance(entry.get("official"), dict) else {}
        forbidden_all = entry.get("forbidden_aliases") if isinstance(entry.get("forbidden_aliases"), list) else []
        forbidden_by_lang = entry.get("forbidden_by_lang") if isinstance(entry.get("forbidden_by_lang"), dict) else {}
        required = bool(entry.get("required", False))
        required_langs = entry.get("required_langs")
        if not isinstance(required_langs, list) or not required_langs:
            required_langs = list(official.keys())
        all_official_forms = [v for v in official.values() if isinstance(v, str) and v]
        for lang in REQUIRED_LANGS:
            tr = translations.get(lang)
            if not isinstance(tr, dict) or not _translation_text(tr).strip():
                continue
            text = _translation_text(tr)
            # 1) forbidden aliases (global list + per-language list)
            aliases: List[str] = []
            aliases.extend([a for a in forbidden_all if isinstance(a, str) and a])
            lang_aliases = forbidden_by_lang.get(lang)
            if isinstance(lang_aliases, list):
                aliases.extend([a for a in lang_aliases if isinstance(a, str) and a])
            if aliases:
                masked = _mask_forms(text, all_official_forms)
                for alias in aliases:
                    if _contains_form(masked, alias):
                        entity_violations.append({
                            "entity_key": entity_key,
                            "lang": lang,
                            "type": "forbidden_alias",
                            "alias": alias,
                        })
            # 2) required official spelling
            if required and lang in required_langs:
                expected = official.get(lang)
                if isinstance(expected, str) and expected and not _contains_form(text, expected):
                    entity_violations.append({
                        "entity_key": entity_key,
                        "lang": lang,
                        "type": "missing_official",
                        "expected": expected,
                    })
    for v in entity_violations:
        if v["lang"] in translation_checks:
            translation_checks[v["lang"]]["entity_violations"].append(v)
    if entity_violations:
        errors.append({
            "code": "ENTITY_LOCK_VIOLATION",
            "severity": "block",
            "message": "forbidden glossary alias used or required official spelling missing",
            "details": {"violations": entity_violations},
        })

    # ---- latency (optional) ---------------------------------------------
    latency_sec: Optional[int] = None
    published_at = bundle.get("published_at") or source_item.get("published_at")
    source_posted_at = source_item.get("source_posted_at")
    if source_posted_at and published_at:
        try:
            latency_sec = calc_latency_sec(source_posted_at, published_at)
        except (ValueError, TypeError) as exc:
            warnings.append({"code": "INVALID_TIMESTAMP", "message": "latency not computed: %s" % exc})
    elif source_posted_at:
        try:
            _parse_datetime(source_posted_at)
        except (ValueError, TypeError) as exc:
            warnings.append({"code": "INVALID_TIMESTAMP", "message": "source_posted_at invalid: %s" % exc})

    # ---- aggregate -------------------------------------------------------
    code_set = {e["code"] for e in errors}
    has_block = any(c in BLOCK_CODES for c in code_set)
    has_quarantine = "RUMOR_DETECTED" in code_set
    if has_block:
        action, status, exit_code, passed = "block", "blocked", 1, False
    elif has_quarantine:
        action, status, exit_code, passed = "quarantine", "unconfirmed", 2, False
    else:
        action, status, exit_code, passed = "pass", "verified", 0, True

    code_order = {c: i for i, c in enumerate(ERROR_CODES)}
    errors.sort(key=lambda e: code_order.get(e["code"], 99))

    checks: Dict[str, Dict[str, Any]] = {
        "EMPTY_RAW_KR": {
            "passed": raw_ok,
            "details": {"raw_kr_length": len(raw_text)},
        },
        "MISSING_SOURCE_URL": {
            "passed": url_ok,
            "details": {"source_url": url_str or None, "error": None if url_ok else "missing_or_not_http"},
        },
        "DUPLICATE_SOURCE": {
            "passed": not duplicate,
            "details": {"source_url_hash": source_url_hash, "registry_size": len(registry),
                        "normalized_url": normalize_source_url(url_str) if url_str else None},
        },
        "MISSING_LANGUAGE": {
            "passed": not missing_langs,
            "details": {"required_langs": list(REQUIRED_LANGS), "missing_langs": missing_langs},
        },
        "INVALID_GROUP_TYPE": {
            "passed": group_type_valid,
            "details": {"group_type": group_type, "received": raw_group_type if not group_type_defaulted else None,
                        "defaulted": group_type_defaulted, "allowed": list(ALLOWED_GROUP_TYPES)},
        },
        "RUMOR_DETECTED": {
            "passed": not rumor_hits,
            "details": {"hits": rumor_hits},
        },
        "DATETIME_NUM_MISMATCH": {
            "passed": not mismatched_langs,
            "details": {"source_tokens": raw_tokens,
                        "mismatched_langs": sorted(mismatched_langs.keys())},
        },
        "ENTITY_LOCK_VIOLATION": {
            "passed": not entity_violations,
            "details": {"violation_count": len(entity_violations),
                        "violations": entity_violations},
        },
    }

    generated_at = now.astimezone(timezone.utc).isoformat(timespec="seconds") if now else \
        datetime.now(timezone.utc).isoformat(timespec="seconds")

    return {
        "gate_version": GATE_VERSION,
        "generated_at": generated_at,
        "pass": passed,
        "action": action,
        "status": status,
        "exit_code": exit_code,
        "group_type": group_type,
        "source_url_hash": source_url_hash,
        "latency_sec": latency_sec,
        "errors": errors,
        "warnings": warnings,
        "checks": checks,
        "extracted": raw_tokens,
        "translation_checks": translation_checks,
    }


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def _load_json_file(path: str) -> Any:
    p = Path(path)
    if path == "-":
        return json.load(sys.stdin)
    return json.loads(p.read_text(encoding="utf-8"))


def _load_registry_file(path: str) -> List[str]:
    p = Path(path)
    raw = p.read_text(encoding="utf-8").strip()
    if not raw:
        return []
    if raw.startswith("["):
        data = json.loads(raw)
        return [x for x in data if isinstance(x, str)]
    return [line.strip() for line in raw.splitlines() if line.strip()]


def main(argv: Optional[List[str]] = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if not args or args[0] in ("-h", "--help"):
        sys.stderr.write(
            "usage: verify_gate.py <bundle.json|-> [--existing-hashes <registry.json>] "
            "[--output <result.json>] [--compact]\n"
        )
        return 0 if args else 3

    bundle_path: Optional[str] = None
    registry_path: Optional[str] = None
    output_path: Optional[str] = None
    compact = False
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--existing-hashes":
            if i + 1 >= len(args):
                sys.stderr.write("error: --existing-hashes needs a file path\n")
                return 3
            registry_path = args[i + 1]
            i += 2
            continue
        if a == "--output":
            if i + 1 >= len(args):
                sys.stderr.write("error: --output needs a file path\n")
                return 3
            output_path = args[i + 1]
            i += 2
            continue
        if a == "--compact":
            compact = True
            i += 1
            continue
        if a.startswith("--"):
            sys.stderr.write("error: unknown option %s\n" % a)
            return 3
        if bundle_path is None:
            bundle_path = a
            i += 1
            continue
        sys.stderr.write("error: unexpected argument %s\n" % a)
        return 3

    if bundle_path is None:
        sys.stderr.write("error: bundle json path is required\n")
        return 3

    try:
        bundle = _load_json_file(bundle_path)
    except (OSError, ValueError) as exc:
        sys.stderr.write("error: cannot read bundle json: %s\n" % exc)
        return 3

    registry: Optional[List[str]] = None
    if registry_path:
        try:
            registry = _load_registry_file(registry_path)
        except (OSError, ValueError) as exc:
            sys.stderr.write("error: cannot read registry file: %s\n" % exc)
            return 3

    result = verify_bundle(bundle, existing_url_hashes=registry)
    text = json.dumps(result, ensure_ascii=False, indent=None if compact else 2)
    if output_path:
        try:
            Path(output_path).write_text(text + "\n", encoding="utf-8")
        except OSError as exc:
            sys.stderr.write("error: cannot write output: %s\n" % exc)
            return 3
    sys.stdout.write(text + "\n")
    return int(result["exit_code"])


if __name__ == "__main__":
    sys.exit(main())
