# FirstK — Claude & AI Maintainer Guide (`CLAUDE.md`)

**FirstK** is a zero-error, Korean-first K-pop real-time news & schedule hub for international fans.
- **Public site**: GitHub Pages (`https://<github-user>.github.io/firstk/` — free tier)
- **Internal dashboard/checklist**: Private Pickle mini-app (tracks requirements & verification progress)
- **Long-term roadmap**: PWA (`manifest.json`) → Capacitor / Expo iOS & Android app

## Core Product Rules (Non-Negotiable)
1. **Languages (EXACT 7 + immutable Korean raw)**:
   - `en-US` (🇺🇸 English / 미국어)
   - `es` (🇪🇸 Spanish / 스페인어)
   - `zh` (🇨🇳 Chinese / 중국어)
   - `ja` (🇯🇵 Japanese / 일본어)
   - `ar` (🇸🇦 Arabic / 아랍어 — **MUST render with `dir="rtl"`**)
   - `ru` (🇷🇺 Russian / 러시아어)
   - `ko` (🇰🇷 Korean / 한국어)
   - Always preserve the original Korean text (`raw_kr`) inside the verification drawer.
2. **Zero-Error Gate (No guessing, no clickbait)**:
   - Every published item MUST pass `gate/verify_gate.py` (exit `0`).
   - Missing `source_url`, duplicate `source_url_hash`, missing language, numeric/date/time mismatch, or entity glossary violation → **BLOCK** (`exit 1`).
   - Rumor/unconfirmed keywords (`관계자에 따르면`, `루머`, `미확인`, `추정`, `reportedly`, `rumor`, `unconfirmed`, `allegedly`) → **QUARANTINE** (`status: "unconfirmed"`, `exit 2`).
   - **No community gossip / forum comment clickbait** (unlike Allkpop/Koreaboo).
3. **Group Taxonomy & Competitor Fixes**:
   - Filterable by `group_type`: `boy_group` (남돌) / `girl_group` (여돌) / `solo` / `mixed` / `unknown`.
   - Unlimited free artist follows (no 3-group cap), zero intrusive/pop-up ads, zero paid Bubble/Weverse photo leaks.
   - Official-schedule-only locations (concert/tour/music show/pop-up venues). **NEVER** publish private/unofficial real-time locations, hotels, or stalking/flight info.
4. **UI Direction**:
   - Calm, scannable hybrid of **Toss Securities clarity** (flat canvas, `#3182F6` accent, `tabular-nums`, generous whitespace) + **Apple Music polish** (big display typography, rounded artwork tiles, translucent bottom tab bar).
   - Both light and dark modes (`prefers-color-scheme`) must maintain ≥ 4.5:1 contrast.
5. **ToS & Lawful Collection ($0 Launch)**:
   - **No unauthorized scraping** of X, Instagram, Weverse, or 403/404 blocked news sites.
   - Allowed automated sources: verified free RSS feeds (`연합뉴스 연예`, `일간스포츠`, `동아 연예`, `SBS 연예`, `Soompi`, `Koreaboo`, `Google News RSS`) + YouTube WebSub.
   - X / Instagram / IG Live / Weverse → **semi-automated URL paste Fast Queue** until paid APIs are justified by user growth/revenue.

## Repository Map
- `index.html` — Single-file responsive web app & PWA entry (`<html data-wide>`, 5 tabs: Feed w/ live RSS · Interviews/Live · Official Schedule Map · Fast Queue · More[Alerts+32-item Checklist]). v2.1 fetches `data/live_feed.json` (50-item live RSS), `data/interviews_live_real.json` (11) and `data/official_schedules_real.json` (12) with 7-language embedded fallbacks; links manifest/icons/SW.
- `manifest.json` — PWA app manifest (installable on iOS/Android home screen)
- `sw.js` + `icons/` — Service Worker (network-first data + shell cache) and PWA icons (192/512 any+maskable, apple-touch-icon)
- `data/live_feed.json` — live RSS output refreshed by `.github/workflows/firstk-rss-sync.yml` (30 min); `data/interviews_live_real.json` · `data/official_schedules_real.json` — verified official items (official public venues only)
- `schema.sql` — PostgreSQL 13+ / Supabase immutable relational schema (`schema.sqlite.sql` local mirror)
- `schema.json` — JSON Schema Draft 2020-12 for gate input/output bundles
- `gate/verify_gate.py` — Stdlib Python publish-blocking QA gate & KST→UTC/EST/PST/JST/WIB DST converter
- `collector/rss_collector.py` — Free verified RSS fetcher with SHA-256 dedup & rumor flagging
- `collector/dispatch_format.py` — $0 Telegram / Discord webhook payload formatter (dry-run safe)
- `tests/trap_sentences_20.json` & `tests/run_trap_tests.py` — 20 tricky K-pop trap tests (**must stay 20/20 PASS**)
- `data/live_feed_sample.json` — Real fetched K-pop RSS sample output
- `ARCHITECTURE_AND_RESEARCH.md` — Verified competitor matrix, API pricing/ToS, and MVP cost report

## How to Verify Before Pushing
```bash
python3 tests/run_trap_tests.py
python3 tests/check_sql.py
```
If `index.html` is edited, verify JS syntax and confirm:
- 7 languages switch cleanly (`ar` sets `dir="rtl"`)
- `boy_group` / `girl_group` filter works
- Zero external unapproved CDN/font requests when offline, or explicitly list any CDN added later
- No `alert()`, `confirm()`, or `prompt()` calls

## Deploy Flow
- Push to `main` → GitHub Pages publishes automatically.
- Keep `rss_collector.py` scheduled via GitHub Actions cron (`.github/workflows/rss-sync.yml`, free tier) when live automation is enabled.
