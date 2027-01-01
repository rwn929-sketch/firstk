#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FirstK — static sharing / SEO files generator (stdlib only, $0).

Inputs
    data/live_feed.json        (collector/rss_collector.py + translate_cache.py)
    data/schedules_status.json (collector/schedule_lifecycle.py, optional)

Outputs (site root = kpop-live-hub/)
    feed.xml       RSS 2.0, latest 30 news items (English title when the
                   translation cache has it, original title otherwise)
    sitemap.xml    sitemaps.org 0.9 URL set for the GitHub Pages site
    robots.txt     allow all + Sitemap: line

The site URL defaults to the live GitHub Pages URL
https://rwn929-sketch.github.io/firstk/ and can be overridden with --site-url.

Usage
-----
    python3 collector/generate_feeds.py
    python3 collector/generate_feeds.py --max-items 30 --site-url https://example.com/firstk/
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from email.utils import format_datetime
from pathlib import Path
from typing import Any, Dict, List, Optional
from xml.sax.saxutils import escape as xml_escape
from zoneinfo import ZoneInfo

GENERATOR = "firstk-generate-feeds"
GENERATOR_VERSION = "1.0.0"
DEFAULT_SITE_URL = "https://rwn929-sketch.github.io/firstk/"
SITE_NAME = "FirstK"
SITE_TITLE = "FirstK — K-pop News & Schedules for Global Fans"
SITE_DESCRIPTION = (
    "Korea-first K-pop comeback, live and broadcast news in 7 languages "
    "(EN · ES · ZH · JA · AR · RU · KO) with official schedule D-Day tracking."
)
KST = ZoneInfo("Asia/Seoul")
DEFAULT_MAX_ITEMS = 30
DESCRIPTION_MAX_CHARS = 500

# XML 1.0 forbids most C0 control characters.
_ILLEGAL_XML_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def _clean_xml_text(value: Any) -> str:
    if value is None:
        return ""
    s = str(value)
    s = _ILLEGAL_XML_RE.sub(" ", s)
    return re.sub(r"\s+", " ", s).strip()


def xml_text(value: Any) -> str:
    """Escape for XML text/attribute content (also handles quotes)."""
    return xml_escape(_clean_xml_text(value), {'"': "&quot;", "'": "&apos;"})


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


def _rfc822(value: Any) -> Optional[str]:
    dt = _parse_iso(value)
    if dt is None:
        return None
    return format_datetime(dt.astimezone(timezone.utc), usegmt=True)


def _truncate(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    return text[: max(0, limit - 1)].rstrip() + "…"


def _site(site_url: str) -> str:
    url = (site_url or DEFAULT_SITE_URL).strip()
    if not url.endswith("/"):
        url += "/"
    return url


# ---------------------------------------------------------------------------
# feed.xml
# ---------------------------------------------------------------------------
def _item_title_en(item: Dict[str, Any]) -> str:
    tr = item.get("translations")
    if isinstance(tr, dict):
        en = tr.get("en")
        if isinstance(en, dict) and isinstance(en.get("title"), str) and en["title"].strip():
            return en["title"].strip()
    return str(item.get("raw_title") or "").strip()


def _item_summary_en(item: Dict[str, Any]) -> str:
    tr = item.get("translations")
    if isinstance(tr, dict):
        en = tr.get("en")
        if isinstance(en, dict) and isinstance(en.get("summary"), str) and en["summary"].strip():
            return en["summary"].strip()
    return str(item.get("raw_summary") or "").strip()


def _item_sort_ts(item: Dict[str, Any]) -> float:
    dt = _parse_iso(item.get("source_posted_at"))
    return dt.timestamp() if dt else 0.0


def select_feed_items(live_doc: Dict[str, Any], max_items: int = DEFAULT_MAX_ITEMS) -> List[Dict[str, Any]]:
    items = live_doc.get("items") if isinstance(live_doc, dict) else []
    if not isinstance(items, list):
        return []
    usable = [it for it in items if isinstance(it, dict) and it.get("source_url") and it.get("raw_title")]
    usable.sort(key=lambda it: (-_item_sort_ts(it), str(it.get("source_name") or ""),
                                str(it.get("source_url_hash") or "")))
    return usable[:max_items] if max_items and max_items > 0 else usable


def build_feed_xml(live_doc: Dict[str, Any], site_url: str = DEFAULT_SITE_URL,
                   max_items: int = DEFAULT_MAX_ITEMS,
                   now: Optional[datetime] = None) -> str:
    site = _site(site_url)
    now = now or datetime.now(timezone.utc)
    live_doc = live_doc if isinstance(live_doc, dict) else {}
    build_dt = _parse_iso(live_doc.get("generated_at")) or now.astimezone(timezone.utc)
    if now and build_dt > now:
        build_dt = now
    items = select_feed_items(live_doc, max_items)

    lines: List[str] = []
    lines.append('<?xml version="1.0" encoding="UTF-8"?>')
    lines.append('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" '
                 'xmlns:dc="http://purl.org/dc/elements/1.1/">')
    lines.append("  <channel>")
    lines.append("    <title>%s</title>" % xml_text(SITE_TITLE))
    lines.append("    <link>%s</link>" % xml_text(site))
    lines.append("    <description>%s</description>" % xml_text(SITE_DESCRIPTION))
    lines.append("    <language>en</language>")
    lines.append("    <lastBuildDate>%s</lastBuildDate>"
                 % xml_text(format_datetime(build_dt.astimezone(timezone.utc), usegmt=True)))
    lines.append("    <generator>%s %s</generator>" % (xml_text(GENERATOR), xml_text(GENERATOR_VERSION)))
    lines.append('    <atom:link href="%s" rel="self" type="application/rss+xml"/>'
                 % xml_text(site + "feed.xml"))

    for it in items:
        title = _item_title_en(it)
        link = str(it.get("source_url") or "").strip()
        summary = _item_summary_en(it)
        desc_parts = []
        if summary:
            desc_parts.append(_truncate(summary, DESCRIPTION_MAX_CHARS))
        source_name = str(it.get("source_name") or "").strip()
        if source_name:
            desc_parts.append("Source: %s" % source_name)
        description = " — ".join(desc_parts) if desc_parts else title
        pub = _rfc822(it.get("source_posted_at")) or format_datetime(
            build_dt.astimezone(timezone.utc), usegmt=True)
        topic = str(it.get("topic_category") or it.get("category") or "news")

        lines.append("    <item>")
        lines.append("      <title>%s</title>" % xml_text(title))
        lines.append("      <link>%s</link>" % xml_text(link))
        lines.append('      <guid isPermaLink="true">%s</guid>' % xml_text(link))
        lines.append("      <pubDate>%s</pubDate>" % xml_text(pub))
        lines.append("      <description>%s</description>" % xml_text(description))
        lines.append("      <category>%s</category>" % xml_text(topic))
        if source_name:
            lines.append("      <dc:creator>%s</dc:creator>" % xml_text(source_name))
        lines.append("    </item>")

    lines.append("  </channel>")
    lines.append("</rss>")
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------------------
# sitemap.xml
# ---------------------------------------------------------------------------
def build_sitemap_xml(live_doc: Any, schedules_doc: Any, site_url: str = DEFAULT_SITE_URL,
                      now: Optional[datetime] = None) -> str:
    site = _site(site_url)
    now = now or datetime.now(timezone.utc)
    lastmod = now.astimezone(timezone.utc)
    # Prefer the newest data timestamp if it is in the past, else "now".
    candidates = []
    if isinstance(live_doc, dict):
        candidates.append(_parse_iso(live_doc.get("generated_at")))
    if isinstance(schedules_doc, dict):
        candidates.append(_parse_iso(schedules_doc.get("generated_at")))
    candidates = [c for c in candidates if c is not None and c <= lastmod]
    if candidates:
        lastmod = max(candidates).astimezone(timezone.utc)
    lastmod_iso = lastmod.isoformat(timespec="seconds").replace("+00:00", "Z")

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        "  <url>",
        "    <loc>%s</loc>" % xml_text(site),
        "    <lastmod>%s</lastmod>" % xml_text(lastmod_iso),
        "    <changefreq>hourly</changefreq>",
        "    <priority>1.0</priority>",
        "  </url>",
        "</urlset>",
    ]
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------------------
# robots.txt
# ---------------------------------------------------------------------------
def build_robots_txt(site_url: str = DEFAULT_SITE_URL) -> str:
    site = _site(site_url)
    return "\n".join([
        "# FirstK — robots.txt",
        "User-agent: *",
        "Allow: /",
        "",
        "Sitemap: %ssitemap.xml" % site,
        "",
    ])


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def _load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _atomic_write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text, encoding="utf-8", newline="\n")
    tmp.replace(path)


def main(argv: Optional[List[str]] = None) -> int:
    root = Path(__file__).resolve().parents[1]  # kpop-live-hub/ == site root
    ap = argparse.ArgumentParser(description="FirstK static feed/sitemap/robots generator")
    ap.add_argument("--feed", default=str(root / "data" / "live_feed.json"))
    ap.add_argument("--schedules", default=str(root / "data" / "schedules_status.json"))
    ap.add_argument("--out-dir", default=str(root))
    ap.add_argument("--site-url", default=DEFAULT_SITE_URL)
    ap.add_argument("--max-items", type=int, default=DEFAULT_MAX_ITEMS)
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args(argv)

    feed_path = Path(args.feed)
    sched_path = Path(args.schedules)
    out_dir = Path(args.out_dir)
    try:
        live_doc = _load_json(feed_path)
    except (OSError, ValueError) as exc:
        print("[generate_feeds] cannot read live feed: %s" % exc, file=sys.stderr)
        return 2
    schedules_doc: Any = None
    if sched_path.exists():
        try:
            schedules_doc = _load_json(sched_path)
        except (OSError, ValueError) as exc:
            print("[generate_feeds] warning: schedules_status unreadable (%s)" % exc, file=sys.stderr)
    now = datetime.now(timezone.utc)

    feed_xml = build_feed_xml(live_doc, site_url=args.site_url, max_items=args.max_items, now=now)
    sitemap_xml = build_sitemap_xml(live_doc, schedules_doc, site_url=args.site_url, now=now)
    robots_txt = build_robots_txt(site_url=args.site_url)

    _atomic_write_text(out_dir / "feed.xml", feed_xml)
    _atomic_write_text(out_dir / "sitemap.xml", sitemap_xml)
    _atomic_write_text(out_dir / "robots.txt", robots_txt)

    n_items = feed_xml.count("<item>")
    print("[FirstK generate feeds v%s] site=%s" % (GENERATOR_VERSION, _site(args.site_url)))
    print("[done] feed.xml items=%d (%dB) · sitemap.xml (%dB) · robots.txt (%dB) -> %s"
          % (n_items, len(feed_xml.encode("utf-8")), len(sitemap_xml.encode("utf-8")),
             len(robots_txt.encode("utf-8")), out_dir))
    if not args.quiet:
        print("[feed.xml] latest item: %s" % (
            select_feed_items(live_doc, 1)[0].get("source_url") if select_feed_items(live_doc, 1) else "-"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
