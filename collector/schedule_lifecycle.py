#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FirstK — official schedule / interview lifecycle (auto-expire + D-Day sort).

Reads the verified source datasets
    data/interviews_live_real.json
    data/official_schedules_real.json
(never modifies or deletes them) and writes a computed, time-aware snapshot
    data/schedules_status.json

For every item it derives, against the current KST clock:
    status     LIVE | UPCOMING | PAST | TBD
    dday       0 (today / LIVE) · N (days until) · -N (days ago) · null (TBD)
    dday_label "LIVE" · "D-Day" · "D-N" · "PAST" · "TBD"

Status rules
------------
* TBD       — no usable date/time at all (event_at_kst missing/unparseable).
              (A date-only entry such as "2027-01-29" is NOT TBD: the date is
              official, only the start time is unknown — it is treated as a
              date-only event, see below.)
* LIVE      — now is inside [session_start, session_start + live_window).
              live_window defaults per event type (concert 180 min, award 180,
              fanmeeting 150, showcase 120, music_show 120, live/broadcast 180,
              interview 90, radio 120, popup 600). Multi-session events
              (date_note lists several dates/times) get one window per session;
              the pop-up range "~YYYY-MM-DD ... HH:MM~HH:MM" ends at the last
              day's closing time.
* UPCOMING  — earliest session is still in the future (or a date-only entry
              whose date is today or later).
* PAST      — every session has already ended (or a date-only entry whose date
              is before today).

Sort order in `items`:
    LIVE (start asc) → UPCOMING (nearest first) → TBD (source order) →
    PAST (most recently finished first)

$0 free stack: Python 3.9+ standard library only, no network calls.

Usage
-----
    python3 collector/schedule_lifecycle.py
    python3 collector/schedule_lifecycle.py --now 2027-01-01T20:15:00+09:00 \
        --output data/schedules_status.json
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple
from zoneinfo import ZoneInfo

GENERATOR = "firstk-schedule-lifecycle"
GENERATOR_VERSION = "1.0.0"
SCHEMA_VERSION = "1.0"

KST = ZoneInfo("Asia/Seoul")
UTC = timezone.utc

STATUS_LIVE = "LIVE"
STATUS_UPCOMING = "UPCOMING"
STATUS_TBD = "TBD"
STATUS_PAST = "PAST"
STATUS_ORDER: Tuple[str, ...] = (STATUS_LIVE, STATUS_UPCOMING, STATUS_TBD, STATUS_PAST)
_STATUS_RANK = {name: i for i, name in enumerate(STATUS_ORDER)}

# Default "on air / running" window in minutes, per event type / interview kind.
LIVE_WINDOW_MINUTES: Dict[str, int] = {
    # official_schedules_real.json event_type
    "concert": 180,
    "fanmeeting": 150,
    "fan_meeting": 150,
    "popup": 600,
    "award": 180,
    "music_show": 120,
    "broadcast": 180,
    "festival": 180,
    # interviews_live_real.json kind
    "live": 180,
    "interview": 90,
    "showcase": 120,
    "radio": 120,
}
DEFAULT_LIVE_WINDOW_MINUTES = 120

_DATE_ONLY_RE = re.compile(r"^\s*(\d{4})-(\d{2})-(\d{2})\s*$")

# "2027-01-01(금) 18:00", "2026-12-24 16:30", "2027-01-14(목) 19:00 추가 회차"
_NOTE_SESSION_RE = re.compile(
    r"(?<![\d-])(\d{4})-(\d{2})-(\d{2})\s*(?:\([^)]{1,8}\))?\s*"
    r"(?:추가\s*회차\s*)?(\d{1,2}):(\d{2})(?!\d)"
)
# Pop-up range: "2027-01-02(토) ~ 2027-01-06(수), 매일 11:00~20:45"
_POPUP_RANGE_RE = re.compile(
    r"(\d{4})-(\d{2})-(\d{2})\s*(?:\([^)]{1,8}\))?\s*~\s*"
    r"(\d{4})-(\d{2})-(\d{2})\s*(?:\([^)]{1,8}\))?"
)
_POPUP_HOURS_RE = re.compile(r"(\d{1,2}):(\d{2})\s*~\s*(\d{1,2}):(\d{2})")


# ---------------------------------------------------------------------------
# Parsing helpers
# ---------------------------------------------------------------------------
def parse_event_at(value: Any) -> Tuple[Optional[datetime], bool]:
    """Return (aware KST datetime | None, has_time: bool).

    * "2027-01-01T18:00:00+09:00"           -> (datetime, True)
    * "2027-01-01T18:00:00" (naive)         -> (datetime KST, True)
    * "2027-01-29" (date only)              -> (datetime 2027-01-29 00:00 KST, False)
    * None / "" / unparseable               -> (None, False)
    """
    if value is None:
        return None, False
    if isinstance(value, datetime):
        dt = value if value.tzinfo else value.replace(tzinfo=KST)
        return dt.astimezone(KST), True
    s = str(value).strip()
    if not s:
        return None, False
    m = _DATE_ONLY_RE.match(s)
    if m:
        try:
            d = date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        except ValueError:
            return None, False
        return datetime(d.year, d.month, d.day, tzinfo=KST), False
    iso = s
    if iso.endswith(("Z", "z")):
        iso = iso[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(iso)
    except ValueError:
        return None, False
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=KST)
    return dt.astimezone(KST), True


def _safe_dt(y: int, mo: int, d: int, h: int, mi: int) -> Optional[datetime]:
    try:
        if not (0 <= h <= 23 and 0 <= mi <= 59):
            return None
        return datetime(y, mo, d, h, mi, tzinfo=KST)
    except ValueError:
        return None


def extract_sessions(event_at_raw: Any, date_note: Any, event_type: str,
                     has_time: bool) -> List[datetime]:
    """All known session start times (KST), sorted ascending, de-duplicated."""
    sessions: List[datetime] = []
    if has_time:
        dt, _ = parse_event_at(event_at_raw)
        if dt is not None:
            sessions.append(dt)
    note = date_note if isinstance(date_note, str) else ""
    if note and event_type == "popup":
        # popup days are handled as one continuous open-window, not sessions
        pass
    elif note:
        for m in _NOTE_SESSION_RE.finditer(note):
            dt = _safe_dt(int(m.group(1)), int(m.group(2)), int(m.group(3)),
                          int(m.group(4)), int(m.group(5)))
            if dt is not None:
                sessions.append(dt)
    # de-dup + sort
    unique = {s: None for s in sessions}
    return sorted(unique.keys())


def popup_window(event_at_kst: Optional[datetime], date_note: Any) -> Optional[datetime]:
    """For a pop-up range like '2027-01-02(토) ~ 2027-01-06(수), 매일 11:00~20:45'
    return the closing datetime of the last day (KST). None if not parseable."""
    note = date_note if isinstance(date_note, str) else ""
    if not note or event_at_kst is None:
        return None
    m = _POPUP_RANGE_RE.search(note)
    h = _POPUP_HOURS_RE.search(note)
    if not m or not h:
        return None
    end_date = _safe_dt(int(m.group(4)), int(m.group(5)), int(m.group(6)), 0, 0)
    close_h, close_m = int(h.group(3)), int(h.group(4))
    if end_date is None or not (0 <= close_h <= 23 and 0 <= close_m <= 59):
        return None
    end_dt = end_date.replace(hour=close_h, minute=close_m)
    return end_dt if end_dt > event_at_kst else None


def live_window_minutes(event_type: Optional[str]) -> int:
    key = (event_type or "").strip().lower()
    return int(LIVE_WINDOW_MINUTES.get(key, DEFAULT_LIVE_WINDOW_MINUTES))


# ---------------------------------------------------------------------------
# Core computation for one item
# ---------------------------------------------------------------------------
def compute_status(item: Dict[str, Any], now_kst: datetime, dataset: str,
                   source_index: int) -> Dict[str, Any]:
    """Return a NEW dict = original item fields + computed lifecycle fields."""
    if not isinstance(item, dict):
        item = {}
    event_type = item.get("event_type") or item.get("kind") or ""
    event_type = str(event_type)
    raw_event_at = item.get("event_at_kst")
    dt, has_time = parse_event_at(raw_event_at)
    note = item.get("date_note")
    window_min = live_window_minutes(event_type)
    delta = timedelta(minutes=window_min)

    today_kst = now_kst.date()
    sessions: List[datetime] = []
    live_until_popup: Optional[datetime] = None

    if dt is None:
        status = STATUS_TBD
        dday: Optional[int] = None
        dday_label = "TBD"
        event_start: Optional[datetime] = None
        event_end: Optional[datetime] = None
    elif not has_time:
        # date-only official event (start time not announced yet)
        event_start = dt
        event_end = dt + delta
        diff = (dt.date() - today_kst).days
        if diff >= 0:
            status = STATUS_UPCOMING
            dday = diff
            dday_label = "D-Day" if diff == 0 else "D-%d" % diff
        else:
            status = STATUS_PAST
            dday = diff
            dday_label = "PAST"
    else:
        sessions = extract_sessions(raw_event_at, note, event_type, has_time)
        if not sessions:
            sessions = [dt]
        if event_type == "popup":
            live_until_popup = popup_window(sessions[0], note)

        live_session: Optional[datetime] = None
        future_session: Optional[datetime] = None
        last_session = sessions[-1]
        for s in sessions:
            end = live_until_popup if (live_until_popup and s == sessions[0]) else s + delta
            if s <= now_kst < end:
                live_session = s
                break
            if s > now_kst and future_session is None:
                future_session = s

        if live_session is not None:
            status = STATUS_LIVE
            event_start = live_session
            event_end = live_until_popup if (live_until_popup and live_session == sessions[0]) else live_session + delta
            dday = 0
            dday_label = "LIVE"
        elif future_session is not None:
            status = STATUS_UPCOMING
            event_start = future_session
            event_end = event_start + delta
            diff = (event_start.date() - today_kst).days
            dday = diff if diff > 0 else 0
            dday_label = "D-Day" if dday == 0 else "D-%d" % dday
        else:
            status = STATUS_PAST
            event_start = last_session
            event_end = last_session + delta
            diff = (last_session.date() - today_kst).days
            dday = diff if diff < 0 else 0
            dday_label = "PAST"

    item_id = item.get("id")
    out: Dict[str, Any] = dict(item)  # never mutate the caller's dict
    if "status" in item:
        out["source_status"] = item.get("status")
    out.update({
        "uid": "%s:%s" % ("iv" if dataset == "interviews" else "sch", item_id or source_index),
        "dataset": dataset,
        "source_id": item_id,
        "event_type": event_type or None,
        "status": status,
        "dday": dday,
        "dday_label": dday_label,
        "has_time": bool(has_time),
        "today_kst": today_kst.isoformat(),
        "event_start_kst": event_start.isoformat(timespec="seconds") if event_start else None,
        "event_start_utc": event_start.astimezone(UTC).isoformat(timespec="seconds") if event_start else None,
        "event_end_kst": event_end.isoformat(timespec="seconds") if event_end else None,
        "sessions_kst": [s.isoformat(timespec="seconds") for s in sessions],
        "live_window_minutes": window_min if (sessions or has_time) else None,
    })
    return out


def _sort_key(computed: Dict[str, Any]) -> Tuple[Any, ...]:
    status = computed.get("status", STATUS_TBD)
    rank = _STATUS_RANK.get(status, 99)
    start = computed.get("event_start_kst")
    try:
        start_ts = datetime.fromisoformat(start).timestamp() if start else 0.0
    except (ValueError, TypeError):
        start_ts = 0.0
    # LIVE: earliest start first · UPCOMING: nearest first · TBD: source order ·
    # PAST: most recently finished first.
    if status == STATUS_TBD:
        order = (computed.get("dataset", ""), int(computed.get("_source_index", 0)))
        return (rank, 0.0, order)
    if status == STATUS_PAST:
        return (rank, -start_ts, ())
    return (rank, start_ts, ())


def _counts(items: Iterable[Dict[str, Any]]) -> Dict[str, int]:
    counts = {"total": 0, STATUS_LIVE: 0, STATUS_UPCOMING: 0, STATUS_TBD: 0, STATUS_PAST: 0}
    for it in items:
        counts["total"] += 1
        st = it.get("status")
        if st in counts:
            counts[st] += 1
    return counts


def build_status(interviews_doc: Any, schedules_doc: Any, now: Optional[datetime] = None) -> Dict[str, Any]:
    """Build the full schedules_status.json document from the two source docs."""
    if now is None:
        now = datetime.now(KST)
    if now.tzinfo is None:
        now = now.replace(tzinfo=KST)
    now_kst = now.astimezone(KST)

    items: List[Dict[str, Any]] = []
    for dataset, doc in (("interviews", interviews_doc), ("schedules", schedules_doc)):
        raw_items = doc.get("items") if isinstance(doc, dict) else doc
        if not isinstance(raw_items, list):
            raw_items = []
        for idx, raw in enumerate(raw_items):
            computed = compute_status(raw, now_kst, dataset, idx)
            computed["_source_index"] = idx
            items.append(computed)

    items.sort(key=_sort_key)
    for it in items:
        it.pop("_source_index", None)

    by_dataset = {
        "interviews": _counts(it for it in items if it.get("dataset") == "interviews"),
        "schedules": _counts(it for it in items if it.get("dataset") == "schedules"),
    }
    return {
        "schema_version": SCHEMA_VERSION,
        "generator": GENERATOR,
        "generator_version": GENERATOR_VERSION,
        "generated_at": now_kst.isoformat(timespec="seconds"),
        "now_kst": now_kst.isoformat(timespec="seconds"),
        "today_kst": now_kst.date().isoformat(),
        "timezone": "Asia/Seoul",
        "sources": {
            "interviews": "data/interviews_live_real.json",
            "schedules": "data/official_schedules_real.json",
        },
        "live_window_minutes": dict(LIVE_WINDOW_MINUTES),
        "default_live_window_minutes": DEFAULT_LIVE_WINDOW_MINUTES,
        "sort_order": list(STATUS_ORDER),
        "counts": _counts(items),
        "by_dataset": by_dataset,
        "items": items,
    }


def _load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _atomic_write_json(path: Path, doc: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def main(argv: Optional[List[str]] = None) -> int:
    root = Path(__file__).resolve().parents[1]  # kpop-live-hub/
    ap = argparse.ArgumentParser(description="FirstK schedule/interview lifecycle (stdlib only)")
    ap.add_argument("--interviews", default=str(root / "data" / "interviews_live_real.json"))
    ap.add_argument("--schedules", default=str(root / "data" / "official_schedules_real.json"))
    ap.add_argument("--output", "-o", default=str(root / "data" / "schedules_status.json"))
    ap.add_argument("--now", default="",
                    help="override current time (ISO-8601, e.g. 2027-01-01T20:15:00+09:00)")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args(argv)

    now: Optional[datetime] = None
    if args.now:
        txt = args.now.strip()
        if txt.endswith(("Z", "z")):
            txt = txt[:-1] + "+00:00"
        now = datetime.fromisoformat(txt)
        if now.tzinfo is None:
            now = now.replace(tzinfo=KST)

    try:
        interviews_doc = _load_json(Path(args.interviews))
        schedules_doc = _load_json(Path(args.schedules))
    except (OSError, ValueError) as exc:
        print("[schedule_lifecycle] cannot read source JSON: %s" % exc, file=sys.stderr)
        return 2

    doc = build_status(interviews_doc, schedules_doc, now=now)
    out = Path(args.output)
    _atomic_write_json(out, doc)

    c = doc["counts"]
    print("[FirstK schedule lifecycle v%s] now=%s" % (GENERATOR_VERSION, doc["now_kst"]))
    print("[counts] total=%d LIVE=%d UPCOMING=%d TBD=%d PAST=%d"
          % (c["total"], c["LIVE"], c["UPCOMING"], c["TBD"], c["PAST"]))
    print("[by_dataset] %s" % json.dumps(doc["by_dataset"], ensure_ascii=False))
    if not args.quiet:
        for it in doc["items"]:
            print("  %-8s %-7s start=%s  %s" % (
                it["status"], it["dday_label"], it.get("event_start_kst") or "-", it.get("uid")))
    print("[output] %s (%d items)" % (out, len(doc["items"])))
    return 0


if __name__ == "__main__":
    sys.exit(main())
