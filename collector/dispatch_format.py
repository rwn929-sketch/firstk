#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FirstK — $0 dispatch payload formatter (Telegram Bot API + Discord Webhook).

Turns collected feed items (kpop-live-hub/data/live_feed_sample.json) into
ready-to-send payload templates:

  * Telegram Bot API `sendMessage`  -> HTML (parse_mode="HTML")
  * Telegram Bot API `sendMessage`  -> MarkdownV2 (parse_mode="MarkdownV2")
  * Discord Webhook `embeds`        -> up to 10 embeds per message

It is a *dry-run generator only*: this module makes NO network requests, holds
no tokens, and has no send function. Output JSON is for local inspection and
tests. Real sending (if ever enabled) is a separate, explicitly reviewed step.

Usage
-----
    python3 kpop-live-hub/collector/dispatch_format.py \
        --input  kpop-live-hub/data/live_feed_sample.json \
        --output kpop-live-hub/data/dispatch_dry_run_sample.json \
        --selftest
"""
from __future__ import annotations

import argparse
import html
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

FORMATTER_VERSION = "1.0.0"

# ---- Platform limits (constants so the validator and builders agree) --------
TELEGRAM_MAX_TEXT = 4096          # sendMessage text limit
TELEGRAM_MAX_CAPTION = 1024
DISCORD_MAX_EMBEDS_PER_MESSAGE = 10
DISCORD_MAX_TITLE = 256
DISCORD_MAX_DESCRIPTION = 4096
DISCORD_MAX_FIELD_NAME = 256
DISCORD_MAX_FIELD_VALUE = 1024
DISCORD_MAX_FIELDS = 25
DISCORD_MAX_FOOTER = 2048
DISCORD_MAX_CONTENT = 2000

TELEGRAM_API_TEMPLATE = "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/sendMessage"
DISCORD_WEBHOOK_TEMPLATE = "https://discord.com/api/webhooks/<DISCORD_WEBHOOK_ID>/<DISCORD_WEBHOOK_TOKEN>"

STATUS_LABELS: Dict[str, str] = {
    "needs_translation": "NEW · awaiting translation",
    "unconfirmed": "UNCONFIRMED · rumor keyword detected",
    "verified": "VERIFIED",
    "draft": "DRAFT",
    "blocked": "BLOCKED",
    "published": "PUBLISHED",
    "retracted": "RETRACTED",
}

CATEGORY_LABELS: Dict[str, str] = {
    "comeback": "Comeback / Release",
    "live": "Live / Concert",
    "award": "Award",
    "broadcast": "Broadcast",
    "schedule": "Schedule",
    "other": "News",
    # schema.sql item_category enum values (used when topic_category is absent)
    "kr_first": "Korea First",
    "social": "Social",
    "ig_live": "Instagram Live",
}

# Discord embed accent colour per category (status=unconfirmed overrides to red).
CATEGORY_COLORS: Dict[str, int] = {
    "comeback": 0x5865F2,   # blurple
    "live": 0xEB459E,       # pink
    "award": 0xFEE75C,      # yellow
    "broadcast": 0x57F287,  # green
    "schedule": 0x00B0F4,   # blue
    "other": 0x99AAB5,      # grey
}
COLOR_UNCONFIRMED = 0xED4245  # red

# Korean Standard Time first, then the four local markets.
TIME_ORDER: Tuple[Tuple[str, str], ...] = (
    ("kst", "KST"),
    ("est", "EST"),
    ("pst", "PST"),
    ("jst", "JST"),
    ("wib", "WIB"),
)

_MD_V2_SPECIAL = r"_*[]()~`>#+-=|{}.!"
_MD_V2_RE = re.compile("([" + re.escape(_MD_V2_SPECIAL) + r"])")


# ---------------------------------------------------------------------------
# Escaping helpers
# ---------------------------------------------------------------------------
def escape_html(text: Any) -> str:
    """Escape text for Telegram parse_mode=HTML (&, <, >)."""
    return html.escape(str(text if text is not None else ""), quote=False)


def escape_md_v2(text: Any) -> str:
    """Escape text for Telegram parse_mode=MarkdownV2."""
    s = str(text if text is not None else "")
    return _MD_V2_RE.sub(r"\\\1", s)


def escape_md_v2_url(url: str) -> str:
    """Inside (...) of a MarkdownV2 link only ')' and '\\' must be escaped."""
    return str(url).replace("\\", "\\\\").replace(")", "\\)")


# ---------------------------------------------------------------------------
# Small formatting helpers
# ---------------------------------------------------------------------------
def _truncate(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    if limit <= 1:
        return text[:limit]
    return text[: limit - 1].rstrip() + "…"


def _short_time(iso_value: Optional[str]) -> str:
    """'2026-12-30T21:20:40+09:00' -> '12-30 21:20'."""
    if not iso_value:
        return "—"
    try:
        dt = datetime.fromisoformat(iso_value)
        return dt.strftime("%m-%d %H:%M")
    except ValueError:
        return str(iso_value)


def _full_time(iso_value: Optional[str]) -> str:
    """'2026-12-30T21:20:40+09:00' -> '2026-12-30 21:20'."""
    if not iso_value:
        return "—"
    try:
        return datetime.fromisoformat(iso_value).strftime("%Y-%m-%d %H:%M")
    except ValueError:
        return str(iso_value)


def times_of(item: Dict[str, Any]) -> Dict[str, str]:
    tc = item.get("times_converted") or {}
    out: Dict[str, str] = {}
    for key, label in TIME_ORDER:
        out[label] = tc.get(key) or ("—" if key != "kst" else item.get("source_posted_at"))
    return out


def short_time_line(item: Dict[str, Any]) -> str:
    t = times_of(item)
    return " · ".join("%s %s" % (label, _short_time(t[label])) for _, label in TIME_ORDER)


def full_time_line(item: Dict[str, Any]) -> str:
    t = times_of(item)
    return " · ".join("%s %s" % (label, _full_time(t[label])) for _, label in TIME_ORDER)


def status_label(item: Dict[str, Any]) -> str:
    return STATUS_LABELS.get(item.get("status", ""), str(item.get("status", "UNKNOWN")))


def display_topic(item: Dict[str, Any]) -> str:
    """Editorial topic for display: topic_category if present, else category."""
    return str(item.get("topic_category") or item.get("category") or "other")


def category_label(item: Dict[str, Any]) -> str:
    topic = display_topic(item)
    return CATEGORY_LABELS.get(topic, topic)


# ---------------------------------------------------------------------------
# Telegram
# ---------------------------------------------------------------------------
def build_telegram_html(item: Dict[str, Any], chat_id: str = "<TELEGRAM_CHAT_ID>") -> Dict[str, Any]:
    title = escape_html(item.get("raw_title", ""))
    summary = escape_html(_truncate(item.get("raw_summary", "") or "", 600))
    tline = escape_html(short_time_line(item))
    source = escape_html(item.get("source_name", ""))
    meta = escape_html("%s · %s" % (category_label(item), status_label(item)))
    url = escape_html(item.get("source_url", ""))
    lines = ["<b>%s</b>" % title]
    if summary:
        lines.append("")
        lines.append(summary)
    lines += [
        "",
        "🕘 %s" % tline,
        "📍 %s" % source,
        "🏷 %s" % meta,
        '🔗 <a href="%s">Read original ↗</a>' % url,
    ]
    text = "\n".join(lines)
    text = _truncate(text, TELEGRAM_MAX_TEXT)
    payload: Dict[str, Any] = {
        "chat_id": chat_id,
        "text": text,
        "parse_mode": "HTML",
        "disable_web_page_preview": False,
        "link_preview_options": {"is_disabled": False, "prefer_large_media": False},
        "reply_markup": {
            "inline_keyboard": [[{"text": "Read original ↗", "url": item.get("source_url", "")}]]
        },
    }
    return payload


def build_telegram_markdown_v2(item: Dict[str, Any], chat_id: str = "<TELEGRAM_CHAT_ID>") -> Dict[str, Any]:
    title = escape_md_v2(item.get("raw_title", ""))
    summary = escape_md_v2(_truncate(item.get("raw_summary", "") or "", 600))
    tline = escape_md_v2(short_time_line(item))
    source = escape_md_v2(item.get("source_name", ""))
    meta = escape_md_v2("%s · %s" % (category_label(item), status_label(item)))
    url = escape_md_v2_url(item.get("source_url", ""))
    lines = ["*%s*" % title]
    if summary:
        lines.append("")
        lines.append(summary)
    lines += [
        "",
        "🕘 %s" % tline,
        "📍 %s" % source,
        "🏷 %s" % meta,
        "[Read original ↗](%s)" % url,
    ]
    text = _truncate("\n".join(lines), TELEGRAM_MAX_TEXT)
    payload: Dict[str, Any] = {
        "chat_id": chat_id,
        "text": text,
        "parse_mode": "MarkdownV2",
        "disable_web_page_preview": False,
        "link_preview_options": {"is_disabled": False, "prefer_large_media": False},
        "reply_markup": {
            "inline_keyboard": [[{"text": "Read original ↗", "url": item.get("source_url", "")}]]
        },
    }
    return payload


# ---------------------------------------------------------------------------
# Discord
# ---------------------------------------------------------------------------
def build_discord_embed(item: Dict[str, Any]) -> Dict[str, Any]:
    title = _truncate(str(item.get("raw_title", "")), DISCORD_MAX_TITLE)
    summary = str(item.get("raw_summary", "") or "")
    description = _truncate(summary, DISCORD_MAX_DESCRIPTION) if summary else None
    t = times_of(item)
    fields = [
        {"name": "Source", "value": _truncate(str(item.get("source_name", "—")), DISCORD_MAX_FIELD_VALUE), "inline": True},
        {"name": "Category", "value": _truncate(category_label(item), DISCORD_MAX_FIELD_VALUE), "inline": True},
        {"name": "Status", "value": _truncate(status_label(item), DISCORD_MAX_FIELD_VALUE), "inline": True},
    ]
    for _, label in TIME_ORDER:
        fields.append({
            "name": label,
            "value": _truncate(_full_time(t.get(label)), DISCORD_MAX_FIELD_VALUE),
            "inline": True,
        })
    color = COLOR_UNCONFIRMED if item.get("status") == "unconfirmed" else CATEGORY_COLORS.get(
        display_topic(item), CATEGORY_COLORS["other"])
    embed: Dict[str, Any] = {
        "title": title,
        "url": item.get("source_url", ""),
        "color": color,
        "fields": fields[:DISCORD_MAX_FIELDS],
        "footer": {
            "text": _truncate(
                "FirstK · %s · sha256:%s" % (
                    item.get("source_name", ""),
                    str(item.get("source_url_hash", ""))[:12],
                ),
                DISCORD_MAX_FOOTER,
            )
        },
    }
    if description:
        embed["description"] = description
    tc = item.get("times_converted") or {}
    if tc.get("utc"):
        embed["timestamp"] = tc["utc"]
    return embed


def build_discord_messages(items: List[Dict[str, Any]],
                           username: str = "FirstK",
                           content: Optional[str] = None) -> List[Dict[str, Any]]:
    """Group embeds into Discord messages (max 10 embeds per webhook message)."""
    messages: List[Dict[str, Any]] = []
    for start in range(0, len(items), DISCORD_MAX_EMBEDS_PER_MESSAGE):
        chunk = items[start:start + DISCORD_MAX_EMBEDS_PER_MESSAGE]
        payload: Dict[str, Any] = {
            "username": username,
            "allowed_mentions": {"parse": []},
            "embeds": [build_discord_embed(it) for it in chunk],
        }
        if content and start == 0:
            payload["content"] = _truncate(content, DISCORD_MAX_CONTENT)
        messages.append(payload)
    return messages


# ---------------------------------------------------------------------------
# Validators (dry-run self-test)
# ---------------------------------------------------------------------------
def validate_telegram_payload(payload: Dict[str, Any]) -> List[str]:
    errs: List[str] = []
    mode = payload.get("parse_mode")
    text = payload.get("text", "")
    if not isinstance(text, str) or not text.strip():
        errs.append("telegram: empty text")
    if not payload.get("chat_id"):
        errs.append("telegram: missing chat_id")
    if mode not in ("HTML", "MarkdownV2"):
        errs.append("telegram: unsupported parse_mode %r" % (mode,))
    if len(text) > TELEGRAM_MAX_TEXT:
        errs.append("telegram: text %d chars > %d" % (len(text), TELEGRAM_MAX_TEXT))
    if mode == "HTML":
        # No unescaped '<' other than our allow-listed tags, and balanced <b>.
        stripped = re.sub(r"</?(?:b|a|i|u|s|code|pre|blockquote)(?:\s+href=\"[^\"]*\")?>", "", text)
        if "<" in stripped or ">" in stripped:
            errs.append("telegram: unescaped HTML tag-like text in HTML payload")
        if text.count("<b>") != text.count("</b>"):
            errs.append("telegram: unbalanced <b> tags")
    if mode == "MarkdownV2":
        # Outside our own markup, no raw unescaped special characters should be present.
        probe = text
        probe = re.sub(r"\[[^\]]*\]\((?:[^()\\]|\\.)*\)", "", probe)   # links we built (escaped parens ok)
        probe = re.sub(r"(?m)^\*|\*$", "", probe)            # bold markers we built
        probe = re.sub(r"\\.", "", probe)                    # escaped chars
        if re.search(r"(?<!\\)[_\[\]()~`>#+\-=|{}.!]", probe):
            errs.append("telegram: unescaped MarkdownV2 special character")
    kb = (payload.get("reply_markup") or {}).get("inline_keyboard") or []
    for row in kb:
        for btn in row:
            if btn.get("url") and not str(btn["url"]).startswith(("http://", "https://")):
                errs.append("telegram: inline keyboard url is not http(s)")
    return errs


def validate_discord_payload(payload: Dict[str, Any]) -> List[str]:
    errs: List[str] = []
    embeds = payload.get("embeds")
    if not isinstance(embeds, list) or not embeds:
        errs.append("discord: no embeds")
        return errs
    if len(embeds) > DISCORD_MAX_EMBEDS_PER_MESSAGE:
        errs.append("discord: %d embeds > %d" % (len(embeds), DISCORD_MAX_EMBEDS_PER_MESSAGE))
    for i, e in enumerate(embeds):
        if len(e.get("title", "")) > DISCORD_MAX_TITLE:
            errs.append("discord: embed[%d] title > %d" % (i, DISCORD_MAX_TITLE))
        if len(e.get("description", "") or "") > DISCORD_MAX_DESCRIPTION:
            errs.append("discord: embed[%d] description > %d" % (i, DISCORD_MAX_DESCRIPTION))
        if len(e.get("fields", [])) > DISCORD_MAX_FIELDS:
            errs.append("discord: embed[%d] too many fields" % i)
        for f in e.get("fields", []):
            if len(f.get("name", "")) > DISCORD_MAX_FIELD_NAME:
                errs.append("discord: embed[%d] field name too long" % i)
            if len(f.get("value", "")) > DISCORD_MAX_FIELD_VALUE:
                errs.append("discord: embed[%d] field value too long" % i)
            if not f.get("value"):
                errs.append("discord: embed[%d] empty field value" % i)
        if len((e.get("footer") or {}).get("text", "")) > DISCORD_MAX_FOOTER:
            errs.append("discord: embed[%d] footer too long" % i)
        color = e.get("color")
        if not isinstance(color, int) or not (0 <= color <= 0xFFFFFF):
            errs.append("discord: embed[%d] color invalid" % i)
        if e.get("url") and not str(e["url"]).startswith(("http://", "https://")):
            errs.append("discord: embed[%d] url is not http(s)" % i)
    return errs


# ---------------------------------------------------------------------------
# Dry-run builder
# ---------------------------------------------------------------------------
def build_dry_run(source_doc: Dict[str, Any], source_file: str = "") -> Dict[str, Any]:
    items = source_doc.get("items") if isinstance(source_doc, dict) else source_doc
    items = items or []
    tg_html = [build_telegram_html(it) for it in items]
    tg_md = [build_telegram_markdown_v2(it) for it in items]
    dc = build_discord_messages(items)

    errors: List[str] = []
    for p in tg_html + tg_md:
        errors.extend(validate_telegram_payload(p))
    for p in dc:
        errors.extend(validate_discord_payload(p))

    doc: Dict[str, Any] = {
        "schema_version": "1.0",
        "formatter": "firstk-dispatch-format",
        "formatter_version": FORMATTER_VERSION,
        "dry_run": True,
        "note": "Payloads only — NO network request was made. No tokens are embedded.",
        "generated_at": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "source_file": source_file,
        "item_count": len(items),
        "endpoints": {
            "telegram": TELEGRAM_API_TEMPLATE,
            "discord": DISCORD_WEBHOOK_TEMPLATE,
        },
        "telegram_html": tg_html,
        "telegram_markdown_v2": tg_md,
        "discord": dc,
        "validation": {"ok": not errors, "errors": errors},
    }
    return doc


def selftest(doc: Dict[str, Any]) -> List[str]:
    """Structural checks on top of payload validation; returns failure strings."""
    fails: List[str] = []
    items = doc.get("item_count", 0)
    if items <= 0:
        fails.append("selftest: no items to format")
    if len(doc.get("telegram_html", [])) != items:
        fails.append("selftest: telegram_html count mismatch")
    if len(doc.get("telegram_markdown_v2", [])) != items:
        fails.append("selftest: telegram_markdown_v2 count mismatch")
    total_embeds = sum(len(m.get("embeds", [])) for m in doc.get("discord", []))
    if total_embeds != items:
        fails.append("selftest: discord embed count mismatch")
    for p in doc.get("telegram_html", []):
        if p.get("parse_mode") != "HTML":
            fails.append("selftest: html payload has wrong parse_mode")
    for p in doc.get("telegram_markdown_v2", []):
        if p.get("parse_mode") != "MarkdownV2":
            fails.append("selftest: markdown payload has wrong parse_mode")
    for m in doc.get("discord", []):
        if not m.get("embeds"):
            fails.append("selftest: discord message without embeds")
    if not doc.get("validation", {}).get("ok"):
        fails.append("selftest: payload validation errors present")
    # Network guard: the formatter module must not expose any sender and must not import
    # a networking module (urllib/http/socket/requests), even indirectly.
    for attr in ("send", "post", "request", "urlopen", "send_message"):
        if attr in globals():
            fails.append("selftest: unexpected sender attribute %s" % attr)
    for name, value in globals().items():
        mod_name = getattr(value, "__name__", "") or ""
        if name in ("urllib", "http", "socket", "requests") or mod_name.startswith(("urllib", "http.")):
            fails.append("selftest: networking module imported (%s)" % name)
    return fails


def main(argv: Optional[List[str]] = None) -> int:
    base = Path(__file__).resolve().parents[1]
    ap = argparse.ArgumentParser(description="FirstK $0 dispatch payload formatter (dry-run only)")
    ap.add_argument("--input", "-i", default=str(base / "data" / "live_feed_sample.json"))
    ap.add_argument("--output", "-o", default=str(base / "data" / "dispatch_dry_run_sample.json"))
    ap.add_argument("--selftest", action="store_true", help="run structural self-test after building")
    args = ap.parse_args(argv)

    in_path = Path(args.input)
    try:
        source_doc = json.loads(in_path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        print("error: cannot read input JSON: %s" % exc, file=sys.stderr)
        return 3

    doc = build_dry_run(source_doc, source_file=str(in_path))

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(out_path.suffix + ".tmp")
    tmp.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(out_path)

    errs = doc["validation"]["errors"]
    print("[dispatch_format v%s] dry-run — no network calls" % FORMATTER_VERSION)
    print("  input : %s (%d items)" % (in_path, doc["item_count"]))
    print("  output: %s" % out_path)
    print("  telegram_html=%d telegram_markdown_v2=%d discord_messages=%d (embeds=%d)" % (
        len(doc["telegram_html"]), len(doc["telegram_markdown_v2"]), len(doc["discord"]),
        sum(len(m["embeds"]) for m in doc["discord"]),
    ))
    print("  validation: %s%s" % ("PASS" if not errs else "FAIL", "" if not errs else " -> " + "; ".join(errs[:5])))
    rc = 0 if not errs else 1
    if args.selftest:
        fails = selftest(doc)
        print("  selftest: %s" % ("PASS" if not fails else "FAIL -> " + "; ".join(fails[:10])))
        if fails:
            rc = 1
    return rc


if __name__ == "__main__":
    sys.exit(main())
