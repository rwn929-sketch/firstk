#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FirstK — $0 breaking-news bot (Telegram / Discord webhook, optional).

Only runs when the free channel secrets are configured as environment variables:
    TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID     -> Telegram Bot API sendMessage
    DISCORD_WEBHOOK_URL                       -> Discord webhook
When neither is set the script prints a skip line and exits 0 (silent no-op,
so the workflow can include it unconditionally).

What gets sent
    New items in data/live_feed.json whose `topic_category` is one of
    comeback | live | broadcast AND that are not rumor/unconfirmed
    (quarantine rule: `is_rumor == true` or `status == "unconfirmed"` are
    never pushed).  Each item is pushed at most once — delivered
    `source_url_hash` values are recorded in data/notified_hashes.json.

First-run safety (bootstrap)
    If the state file has never recorded anything (first enable), the script
    does NOT blast the current feed into the channel.  It records the current
    eligible items as the baseline ("bootstrap": true) and sends nothing.
    Pass --send-existing to override.

Cost: $0 — free Telegram Bot API / Discord webhooks, Python stdlib only.
No message is sent for items older than --max-age-hours (default 24h) or
beyond --max-per-run (default 5) per run; the rest wait for the next run.

Usage
-----
    python3 collector/notify_bot.py                 # sends only if env secrets set
    python3 collector/notify_bot.py --dry-run       # print payloads, no network/state write
    python3 collector/notify_bot.py --send-existing # ignore bootstrap on first enable
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

NOTIFIER = "firstk-notify-bot"
NOTIFIER_VERSION = "1.0.0"
SCHEMA_VERSION = "1.0"
KST = ZoneInfo("Asia/Seoul")

NOTIFY_TOPICS: Tuple[str, ...] = ("comeback", "live", "broadcast")
DEFAULT_MAX_PER_RUN = 5
DEFAULT_MAX_AGE_HOURS = 24.0
MESSAGE_SUMMARY_CHARS = 180
TELEGRAM_MAX_CHARS = 4096
DISCORD_MAX_CHARS = 2000

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"
)

TOPIC_EMOJI = {"comeback": "💿", "live": "🎤", "broadcast": "📺"}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _parse_iso(value: Any) -> Optional[datetime]:
    if not isinstance(value, str) or not value.strip():
        return None
    s = value.strip()
    if s.endswith(("Z", "z")):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(s)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=KST)
    return dt


def _hash_of(item: Dict[str, Any]) -> str:
    h = item.get("source_url_hash")
    if isinstance(h, str) and h:
        return h
    url = str(item.get("source_url") or "")
    import hashlib
    return hashlib.sha256(url.encode("utf-8")).hexdigest()


def _title_en(item: Dict[str, Any]) -> str:
    tr = item.get("translations")
    if isinstance(tr, dict):
        en = tr.get("en")
        if isinstance(en, dict) and isinstance(en.get("title"), str) and en["title"].strip():
            return en["title"].strip()
    return str(item.get("raw_title") or "").strip()


def _summary_en(item: Dict[str, Any]) -> str:
    tr = item.get("translations")
    if isinstance(tr, dict):
        en = tr.get("en")
        if isinstance(en, dict) and isinstance(en.get("summary"), str) and en["summary"].strip():
            return en["summary"].strip()
    return str(item.get("raw_summary") or "").strip()


def _truncate(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    return text[: max(0, limit - 1)].rstrip() + "…"


def _topic_of(item: Dict[str, Any]) -> str:
    topic = item.get("topic_category")
    if isinstance(topic, str) and topic:
        return topic
    cat = item.get("category")
    if cat == "comeback":
        return "comeback"
    return ""


def is_eligible(item: Any) -> bool:
    if not isinstance(item, dict):
        return False
    if not item.get("source_url") or not item.get("raw_title"):
        return False
    if _topic_of(item) not in NOTIFY_TOPICS:
        return False
    if item.get("is_rumor") is True or item.get("status") == "unconfirmed":
        return False
    return True


def build_message(item: Dict[str, Any]) -> str:
    """Plain-text alert (safe for both Telegram and Discord)."""
    topic = _topic_of(item)
    emoji = TOPIC_EMOJI.get(topic, "📰")
    title = _title_en(item)
    summary = _truncate(_summary_en(item), MESSAGE_SUMMARY_CHARS)
    posted = _parse_iso(item.get("source_posted_at"))
    when = posted.astimezone(KST).strftime("%Y-%m-%d %H:%M KST") if posted else ""
    source = str(item.get("source_name") or "").strip()
    url = str(item.get("source_url") or "").strip()
    lines = ["%s [FirstK %s] %s" % (emoji, topic.upper(), title)]
    if summary:
        lines.append(summary)
    meta = " · ".join(p for p in (source, when) if p)
    if meta:
        lines.append(meta)
    lines.append(url)
    return "\n".join(lines)


def empty_state(now: Optional[datetime] = None) -> Dict[str, Any]:
    ts = (now or datetime.now(timezone.utc)).astimezone(KST).isoformat(timespec="seconds")
    return {
        "schema_version": SCHEMA_VERSION,
        "notifier": NOTIFIER,
        "notifier_version": NOTIFIER_VERSION,
        "updated_at": ts,
        "notified": {},
        "last_run": None,
    }


def normalize_state(state: Any, now: Optional[datetime] = None) -> Dict[str, Any]:
    base = empty_state(now)
    if isinstance(state, dict):
        for key in ("schema_version", "notifier", "notifier_version", "updated_at",
                    "notified", "last_run"):
            if key in state:
                base[key] = state[key]
    if not isinstance(base.get("notified"), dict):
        base["notified"] = {}
    return base


# ---------------------------------------------------------------------------
# Senders (network only happens here)
# ---------------------------------------------------------------------------
class SendError(Exception):
    pass


def _http_post_json(url: str, payload: Dict[str, Any], timeout: float = 15.0,
                    opener: Optional[Callable[..., Any]] = None) -> Any:
    opener = opener or urllib.request.urlopen
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url, data=data, method="POST",
        headers={"Content-Type": "application/json; charset=utf-8",
                 "User-Agent": USER_AGENT, "Accept": "application/json"})
    with opener(req, timeout=timeout) as resp:
        body = resp.read().decode("utf-8", "replace")
    try:
        return json.loads(body) if body else {}
    except ValueError:
        return body


def send_telegram(token: str, chat_id: str, text: str, timeout: float = 15.0,
                  opener: Optional[Callable[..., Any]] = None) -> None:
    url = "https://api.telegram.org/bot%s/sendMessage" % token
    payload = {
        "chat_id": chat_id,
        "text": _truncate(text, TELEGRAM_MAX_CHARS),
        "disable_web_page_preview": False,
    }
    try:
        resp = _http_post_json(url, payload, timeout=timeout, opener=opener)
    except urllib.error.HTTPError as exc:
        raise SendError("telegram HTTP %s" % exc.code)
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise SendError("telegram %s: %s" % (type(exc).__name__, exc))
    if not isinstance(resp, dict) or not resp.get("ok"):
        raise SendError("telegram rejected: %s" % str(resp)[:160])


def send_discord(webhook_url: str, text: str, timeout: float = 15.0,
                 opener: Optional[Callable[..., Any]] = None) -> None:
    payload = {
        "content": _truncate(text, DISCORD_MAX_CHARS),
        "allowed_mentions": {"parse": []},  # never ping @everyone / roles from news text
    }
    try:
        _http_post_json(webhook_url, payload, timeout=timeout, opener=opener)
    except urllib.error.HTTPError as exc:
        raise SendError("discord HTTP %s" % exc.code)
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise SendError("discord %s: %s" % (type(exc).__name__, exc))


def build_channels(env: Optional[Dict[str, str]] = None) -> List[Tuple[str, Callable[[str], None]]]:
    """Return configured (channel_name, send_fn) pairs derived from env secrets."""
    env = os.environ if env is None else env
    channels: List[Tuple[str, Callable[[str], None]]] = []
    token = (env.get("TELEGRAM_BOT_TOKEN") or "").strip()
    chat_id = (env.get("TELEGRAM_CHAT_ID") or "").strip()
    if token and chat_id:
        channels.append(("telegram", lambda text, t=token, c=chat_id: send_telegram(t, c, text)))
    webhook = (env.get("DISCORD_WEBHOOK_URL") or "").strip()
    if webhook:
        channels.append(("discord", lambda text, w=webhook: send_discord(w, text)))
    return channels


# ---------------------------------------------------------------------------
# Core processing
# ---------------------------------------------------------------------------
def process(feed_doc: Dict[str, Any], state_doc: Dict[str, Any],
            channels: Optional[List[Tuple[str, Callable[[str], None]]]] = None,
            max_per_run: int = DEFAULT_MAX_PER_RUN,
            max_age_hours: float = DEFAULT_MAX_AGE_HOURS,
            now: Optional[datetime] = None,
            bootstrap: bool = True,
            dry_run: bool = False,
            verbose: bool = True) -> Dict[str, Any]:
    """Select new eligible items, send them, update `state_doc` in place."""
    if now is None:
        now = datetime.now(timezone.utc)
    now_kst = now.astimezone(KST)
    now_iso = now_kst.isoformat(timespec="seconds")
    channels = channels if channels is not None else []
    notified: Dict[str, Any] = state_doc.setdefault("notified", {})
    items = feed_doc.get("items") if isinstance(feed_doc, dict) else []
    if not isinstance(items, list):
        items = []

    stats: Dict[str, Any] = {
        "ran_at": now_iso,
        "channels": [name for name, _ in channels],
        "items_in_feed": len(items),
        "eligible": 0,
        "bootstrap": False,
        "sent": 0,
        "already_notified": 0,
        "skipped_old": 0,
        "skipped_over_cap": 0,
        "failed": 0,
        "dry_run": bool(dry_run),
        "messages": [],
    }

    eligible = [it for it in items if is_eligible(it)]
    stats["eligible"] = len(eligible)

    # First-enable bootstrap: mark the current backlog as seen, send nothing.
    has_history = bool(notified)
    if bootstrap and not has_history and not dry_run:
        for it in eligible:
            h = _hash_of(it)
            notified[h] = {
                "notified_at": now_iso,
                "channels": [],
                "bootstrap": True,
                "topic": _topic_of(it),
                "title": _truncate(_title_en(it), 120),
            }
        state_doc["updated_at"] = now_iso
        state_doc["last_run"] = stats
        stats["bootstrap"] = True
        if verbose:
            print("[notify_bot] bootstrap: recorded %d existing eligible items as baseline "
                  "(nothing sent). Pass --send-existing to push them." % len(eligible))
        return stats

    cutoff = now_kst - timedelta(hours=max_age_hours)

    # Newest first so the freshest breaking news goes out when capped.
    def _ts(it: Dict[str, Any]) -> float:
        dt = _parse_iso(it.get("source_posted_at"))
        return dt.timestamp() if dt else 0.0

    eligible.sort(key=_ts, reverse=True)

    for it in eligible:
        h = _hash_of(it)
        if h in notified:
            stats["already_notified"] += 1
            continue
        posted = _parse_iso(it.get("source_posted_at"))
        if posted is not None and posted < cutoff:
            stats["skipped_old"] += 1
            continue
        if stats["sent"] >= max_per_run:
            stats["skipped_over_cap"] += 1
            continue

        text = build_message(it)
        if dry_run:
            stats["messages"].append({"hash": h, "text": text})
            stats["sent"] += 1
            continue
        if not channels:
            stats["skipped_over_cap"] += 0  # no-op; caller handles no-channel skip
            continue

        delivered: List[str] = []
        errors: List[str] = []
        for name, send_fn in channels:
            try:
                send_fn(text)
                delivered.append(name)
            except SendError as exc:
                errors.append("%s: %s" % (name, exc))
            except Exception as exc:  # defensive: never crash the workflow
                errors.append("%s: %s" % (name, exc))
        if delivered:
            notified[h] = {
                "notified_at": now_iso,
                "channels": delivered,
                "bootstrap": False,
                "topic": _topic_of(it),
                "title": _truncate(_title_en(it), 120),
            }
            stats["sent"] += 1
            if verbose:
                print("  [sent] %s -> %s | %s" % (h[:10], ",".join(delivered),
                                                   _truncate(_title_en(it), 70)))
        if errors:
            stats["failed"] += 1
            if verbose:
                print("  [send fail] %s: %s" % (h[:10], "; ".join(errors)), file=sys.stderr)

    if not dry_run:
        state_doc["updated_at"] = now_iso
        state_doc["last_run"] = stats
    return stats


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
    root = Path(__file__).resolve().parents[1]
    ap = argparse.ArgumentParser(description="FirstK $0 Telegram/Discord breaking-news bot")
    ap.add_argument("--feed", default=str(root / "data" / "live_feed.json"))
    ap.add_argument("--state", default=str(root / "data" / "notified_hashes.json"))
    ap.add_argument("--max-per-run", type=int, default=DEFAULT_MAX_PER_RUN)
    ap.add_argument("--max-age-hours", type=float, default=DEFAULT_MAX_AGE_HOURS)
    ap.add_argument("--send-existing", action="store_true",
                    help="disable first-run bootstrap (push current items too)")
    ap.add_argument("--dry-run", action="store_true", help="print messages, no network/state write")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args(argv)

    channels = build_channels()
    if not channels and not args.dry_run:
        print("[notify_bot] no TELEGRAM_BOT_TOKEN+TELEGRAM_CHAT_ID / DISCORD_WEBHOOK_URL set "
              "— skip (exit 0)")
        return 0

    feed_path = Path(args.feed)
    state_path = Path(args.state)
    try:
        feed_doc = _load_json(feed_path)
    except (OSError, ValueError) as exc:
        print("[notify_bot] cannot read feed: %s" % exc, file=sys.stderr)
        return 0  # never fail the sync workflow
    try:
        state_doc = normalize_state(_load_json(state_path) if state_path.exists() else None)
    except (OSError, ValueError) as exc:
        print("[notify_bot] state unreadable, starting fresh: %s" % exc, file=sys.stderr)
        state_doc = empty_state()

    print("[FirstK notify bot v%s] %s  channels=%s"
          % (NOTIFIER_VERSION, datetime.now(KST).isoformat(timespec="seconds"),
             ",".join(n for n, _ in channels) or "dry-run"))

    try:
        stats = process(
            feed_doc, state_doc, channels=channels,
            max_per_run=args.max_per_run, max_age_hours=args.max_age_hours,
            now=datetime.now(timezone.utc),
            bootstrap=not args.send_existing, dry_run=args.dry_run,
            verbose=not args.quiet,
        )
    except Exception as exc:  # pragma: no cover - defensive: the bot must never break sync
        print("[notify_bot] unexpected error (ignored): %s" % exc, file=sys.stderr)
        return 0

    if args.dry_run:
        for m in stats["messages"]:
            print("--- DRY RUN MESSAGE (%s) ---\n%s" % (m["hash"][:10], m["text"]))
    else:
        # Persist both real sends AND the first-run bootstrap baseline.
        _atomic_write_json(state_path, state_doc)

    print("[done] eligible=%d sent=%d already=%d old=%d over_cap=%d failed=%d bootstrap=%s"
          % (stats["eligible"], stats["sent"], stats["already_notified"], stats["skipped_old"],
             stats["skipped_over_cap"], stats["failed"], stats["bootstrap"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
