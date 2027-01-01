# FirstK v2.2 — 백엔드·수집기 계약서 (Track 1 산출물)

> 작성: 2027-01-01 (Track 1) · 대상: Track 2(프런트 `assets/app.js`, `index_v22.html`) · Track 3(통합·GitHub Pages 배포)
> 전제: 전부 **$0 무료 스택** — Python 3.9+ 표준 라이브러리만 사용(OG 이미지 생성 스크립트만 로컬 Pillow), 유료 API 0, pip install 0.
> 사이트 루트 = 저장소 루트 = `kpop-live-hub/` (로컬). 아래 경로는 모두 사이트 루트 기준.

---

## 0. 한눈에 보는 파일 목록

| 파일 | 상태 | 역할 |
|---|---|---|
| `collector/translate_cache.py` | 신규 | RSS 7개 언어 자동 번역 캐시 (en·es·zh·ja·ar·ru·ko) |
| `collector/schedule_lifecycle.py` | 신규 | 공식 일정·인터뷰 `LIVE/UPCOMING/TBD/PAST` + D-Day 계산 |
| `collector/generate_feeds.py` | 신규 | `feed.xml`(RSS 2.0, 최근 30) · `sitemap.xml` · `robots.txt` |
| `collector/generate_og_image.py` | 신규 | `og-image.png` 1200×630 생성기 (Pillow, 로컬 전용) |
| `collector/notify_bot.py` | 신규 | $0 Telegram/Discord 속보 봇 (Secrets 없으면 조용히 skip) |
| `.github/workflows/firstk-rss-sync.yml` | 수정 | 수집 → 번역 → 일정 → 피드 → 알림 → 변경 시 커밋 |
| `.github/workflows/firstk-ci.yml` | 신규 | JSON 검증 · 테스트 · 게이트 스모크 · 함정 20문항 |
| `tests/test_v22_backend.py` | 신규 | v2.2 백엔드 오프라인 단위 테스트 49개 |
| `data/translation_cache.json` | 신규(데이터) | 번역 캐시 50엔트리 (실제 번역 결과) |
| `data/schedules_status.json` | 신규(데이터) | 일정 상태 스냅샷 23건 |
| `data/live_feed.json` | 갱신(데이터) | 기존 50건에 번역 블록 추가 (198KB → 478KB) |
| `feed.xml` / `sitemap.xml` / `robots.txt` | 신규 | 공유·SEO 파일 (사이트 루트) |
| `og-image.png` | 신규 | 1200×630 OG 카드 (사이트 루트) |
| `collector/V22_BACKEND_CONTRACT.md` | 신규 | 이 문서 |

수정하지 않은 것: `index.html`(v2.1 라이브), `sw.js`, `manifest.json`, `icons/*`, `data/interviews_live_real.json`, `data/official_schedules_real.json`, `data/live_feed_sample.json`, `gate/verify_gate.py`, `schema.*`.

---

## 1. `data/live_feed.json` — v2.2 번역 블록 (기존 필드 100% 유지)

기존 스키마 필드·`raw_title`/`raw_summary`는 **한 글자도 바꾸지 않고** 아래 필드만 추가한다.

| 필드 | 타입 | 설명 |
|---|---|---|
| `original_title` | string | 원문 제목 불변 보존 (= `raw_title`) — 한국어·영어 모두 |
| `original_lang` | string | `"ko"` \| `"en"` (= `source_lang`) |
| `translation_status` | string | `"translated"`(7개 언어 전부) \| `"partial"`(일부 실패) \| `"fallback"`(전부 실패, 원문 유지) \| `"pending"`(이번 실행 상한 초과로 미번역 — `translations` 없음) |
| `translated_at` | string | 번역 시각 (KST ISO-8601) |
| `translations` | object | `{en, es, zh, ja, ar, ru, ko}` 7개 키 고정 순서. `pending`이면 이 필드 자체가 없음 |
| `translations[lang].title` | string | 번역 제목 (원문 언어 슬롯이면 `raw_title`) |
| `translations[lang].summary` | string | 번역 요약 (원문 언어 슬롯이면 `raw_summary`, 없으면 `""`) |
| `translations[lang].lang` | string | 언어 코드 |
| `translations[lang].provider` | string | `"google_gtx"` \| `"mymemory"` \| `"original"` \| `"none"`(fallback) |
| `translations[lang].status` | string | `"ok"` \| `"original"` \| `"fallback"` |
| `translations[lang].is_original` | boolean | 원문 언어 슬롯이면 `true` |

최상위 추가 필드 `translation_stats`: `{translator, translator_version, translated_at, languages, items_in_feed, items_translated, items_reused_cached, items_partial, items_fallback, items_pending, items_over_cap, new_articles_attempted, cache_entries, api_requests, api_ok, api_failed, circuit_open}`.

프런트 사용법(Track 2 `app.js` `rssTr()`와 동일):
```js
const src = (it.original_lang || it.source_lang || 'ko');
const t = it.translations && it.translations[state.lang];
const title = (state.lang !== src && t && t.status !== 'fallback') ? t.title : it.original_title || it.raw_title;
```
- `zh`는 간체자(Google `zh-CN`) 기준. `ar`은 RTL 렌더.
- 원문 언어 슬롯은 API를 호출하지 않고 원문을 그대로 넣는다 (`is_original: true`).
- 실패한 언어 슬롯은 원문 제목/요약을 담고 `status: "fallback"` (원문 유지).

### `data/translation_cache.json` (캐시)

```jsonc
{
  "schema_version": "1.0", "cache": "firstk-translation-cache", "cache_version": "1.0.0",
  "updated_at": "2027-01-01T20:23:52+09:00", "languages": ["en","es","zh","ja","ar","ru","ko"],
  "entry_count": 50,
  "entries": {
    "<source_url_hash(64hex)>": {
      "source_url_hash": "...", "source_url": "...",
      "text_sha256": "sha256(raw_title + '\\n' + raw_summary)",
      "source_lang": "ko", "original_title": "...", "original_summary": "...(≤400자)",
      "translated_at": "...", "status": "translated", "providers": ["google_gtx"],
      "failed_languages": [], "translations": { "...7개 언어 슬롯..." }
    }
  },
  "last_run": { "... 실행 통계 ..." }
}
```
- **캐시 히트 조건**: `source_url_hash` 존재 + `text_sha256` 일치 + `source_lang` 일치 + 해당 언어 `status in ("ok","original")`. 히트한 언어는 네트워크 호출 0회.
- 제목/요약이 바뀌면 `text_sha256`이 달라져 자동 재번역. 실패(fallback) 언어는 캐시에 남되 다음 실행에서 그 언어만 재시도.
- 무료 엔드포인트: ① Google `translate_a/single?client=gtx` ② 실패 시 MyMemory `api.mymemory.translated.net/get`. 순차 호출, 요청 간 최소 간격 `--interval`(기본 0.3s), 타임아웃 `--timeout`(10s), 연속 실패 3회 → 해당 provider 비활성, 전체 연속 실패 12회 → 서킷 브레이커로 실행 중단(나머지 pending). 크래시 없음(종료코드 0).
- 실행 상한 `--max-new 25`(신규 기사만 카운트; 부분 재시도는 카운트 안 함). 상한 초과 기사는 `translation_status: "pending"`으로 남고 다음 실행에서 처리.
- 캐시 파일 크기 제한: `--max-cache-entries 300`(기본). 현재 피드가 참조하는 엔트리는 항상 유지하고, 초과분은 오래된 것부터 정리(파일 무한 증식 방지).
- 2027-01-01 실행 실측: 50건 전부 `translated`, API 300/300 성공(google_gtx), 재실행 시 API 0회(50건 캐시 히트).

---

## 2. `data/schedules_status.json` — 일정·인터뷰 라이프사이클

원본 `data/interviews_live_real.json`(11건) + `data/official_schedules_real.json`(12건)은 **읽기만** 하고 수정·삭제하지 않는다. 출력은 23건.

최상위: `schema_version`("1.0") · `generator`("firstk-schedule-lifecycle") · `generator_version` · `generated_at` · `now_kst` · `today_kst` · `timezone`("Asia/Seoul") · `sources` · `live_window_minutes` · `default_live_window_minutes`(120) · `sort_order`(["LIVE","UPCOMING","TBD","PAST"]) · `counts` {total,LIVE,UPCOMING,TBD,PAST} · `by_dataset` {interviews:{...}, schedules:{...}} · `items[]`.

`items[]`는 원본 항목 필드 전부(`id, kind, title_kr, title_en, summary_kr, summary_en, artist, platform, source_url, ...` / `id, event_name_kr, event_name_en, event_type, venue_name, city, lat, lng, date_note, ...`)를 유지하고 아래를 추가한다:

| 필드 | 타입 | 설명 |
|---|---|---|
| `uid` | string | `"iv:<id>"` \| `"sch:<id>"` |
| `dataset` | string | `"interviews"` \| `"schedules"` |
| `source_id` | string | 원본 `id` |
| `event_type` | string | interviews는 `kind`(live/interview/showcase/radio), schedules는 `event_type`(concert/fanmeeting/popup/award/music_show) |
| `status` | string | **`"LIVE"` \| `"UPCOMING"` \| `"PAST"` \| `"TBD"`** (원본 소문자 status는 `source_status`에 보존) |
| `source_status` | string | 원본 인터뷰에 있던 `"upcoming"`/`"ended"` (있을 때만) |
| `dday` | integer \| null | LIVE=0 · UPCOMING=남은 일수(0=오늘) · PAST=음수(또는 당일 종료 0) · TBD=null |
| `dday_label` | string | `"LIVE"` \| `"D-Day"` \| `"D-N"` \| `"PAST"` \| `"TBD"` |
| `has_time` | boolean | 시각까지 확정이면 true. 날짜만 있는 공식 일정은 false |
| `today_kst` | string | 계산 기준일 `YYYY-MM-DD` |
| `event_start_kst` | string \| null | 해당 상태의 기준 세션 시작(KST ISO) — LIVE/UPCOMING이면 다음/현재 세션, PAST면 마지막 세션 |
| `event_start_utc` | string \| null | 위 시각의 UTC |
| `event_end_kst` | string \| null | LIVE 창 종료 예상 시각 (팝업은 마지막 날 마감 시각) |
| `sessions_kst` | string[] | date_note에서 파싱한 모든 회차 시작 시각 |
| `live_window_minutes` | integer \| null | 이 항목에 적용한 LIVE 창 길이(분) |

판정 규칙:
- **LIVE**: `세션 시작 ≤ now < 세션 시작 + 창`. 기본 창: concert 180분, fanmeeting 150, award 180, showcase 120, music_show 120, live 180, interview 90, radio 120, popup 600. `date_note`에 여러 회차가 있으면 회차별로 창을 따로 계산(예: 2일 공연은 2일차에도 LIVE). 팝업은 `~YYYY-MM-DD ... HH:MM~HH:MM`에서 마지막 날 마감 시각까지 LIVE.
- **UPCOMING**: 가장 빠른 세션이 아직 미래. 날짜만 있는 일정(`has_time:false`)은 해당 날짜가 오늘이면 `D-Day`, 미래면 `D-N`.
- **PAST**: 모든 세션이 끝났거나, 날짜만 있는 일정의 날짜가 지났을 때. `dday`는 음수(당일 종료는 0), `dday_label`은 `"PAST"`.
- **TBD**: `event_at_kst`가 없거나 파싱 불가(예: `iv-zb1-comeback-theater`).
- 정렬: **LIVE**(시작 빠른 순) → **UPCOMING**(가까운 순) → **TBD**(원본 순) → **PAST**(최근 종료 순).
- 2027-01-01 20:18 KST 실행 결과: LIVE 1 · UPCOMING 17 · TBD 1 · PAST 4 (Stray Kids 콘서트가 LIVE, 12/31 가요제전·라디오는 PAST, ZB1 컴백 시어터는 TBD).
- CLI: `--now 2027-01-01T20:15:00+09:00`(테스트용), `--output`, `--interviews`, `--schedules`.
- 프런트는 이 파일이 있으면 우선 사용(`status`, `dday`, `dday_label`, `event_start_kst`), 없으면 기존처럼 클라이언트 계산.

---

## 3. 공유·SEO 파일 (사이트 루트)

- **`feed.xml`** — 표준 RSS 2.0 (`xmlns:atom`, `xmlns:dc`), 최신 30건. `<title>`은 영어 번역(`translations.en.title`) 우선, 없으면 원문. `<link>`/`<guid isPermaLink="true">`= 원문 기사 URL, `<pubDate>` RFC 822 GMT, `<description>`= 영어 요약(≤500자) + `— Source: 출처명`, `<category>`= `topic_category`, `<dc:creator>`= 출처명. `atom:link rel="self"` = `…/feed.xml`. `lastBuildDate` = `live_feed.json`의 `generated_at`.
- **`sitemap.xml`** — sitemaps.org 0.9, `https://rwn929-sketch.github.io/firstk/` (lastmod = 데이터 최신 시각, changefreq hourly, priority 1.0).
- **`robots.txt`** — `User-agent: * Allow: /` + `Sitemap: https://rwn929-sketch.github.io/firstk/sitemap.xml`.
- **`og-image.png`** — 1200×630 RGB PNG (156KB), 어두운 그라데이션 + Toss블루 + FirstK 앱 아이콘 + 7개 언어 pill(EN ES ZH JA AR RU KO) + URL. 재생성: `python3 collector/generate_og_image.py` (Pillow 있는 로컬에서만; CI는 커밋된 PNG 크기/치수만 검사).
- 사이트 URL 변경 시: `python3 collector/generate_feeds.py --site-url https://…/` 로 3개 파일 재생성.

---

## 4. `collector/notify_bot.py` — 선택적 $0 속보 봇

- 환경변수(저장소 Secrets)가 **둘 다 있을 때만** 발송:
  - `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` → `api.telegram.org/bot<token>/sendMessage`
  - `DISCORD_WEBHOOK_URL` → 웹훅 POST (`allowed_mentions: {"parse": []}` — 기사 제목의 `@everyone` 멘션 차단)
- 아무 Secrets도 없으면 `no … set — skip (exit 0)` 출력 후 종료(워크플로우는 항상 이 스텝을 실행하지만 무해).
- 발송 대상: `topic_category ∈ {comeback, live, broadcast}` 이고 `is_rumor != true`·`status != "unconfirmed"` 인 새 항목만(루머는 절대 푸시 안 함).
- 메시지: `💿/🎤/📺 [FirstK COMEBACK|LIVE|BROADCAST] <영어 제목>` + 영어 요약(≤180자) + 출처·시각(KST) + 원문 URL.
- 중복 방지: `data/notified_hashes.json` (`{"schema_version":"1.0","notifier":"firstk-notify-bot","updated_at":…,"notified":{"<source_url_hash>":{"notified_at":…,"channels":["telegram"],"bootstrap":false,"topic":"comeback","title":…}},"last_run":{…}}`).
- **첫 활성화 보호(bootstrap)**: 상태 파일이 비어 있으면 현재 피드의 대상 항목을 발송하지 않고 기준선으로만 기록(`"bootstrap": true`). 기존 기사가 한꺼번에 쏟아지지 않게 함. 강제 발송은 `--send-existing`.
- 실행당 최대 5건(`--max-per-run`), 24시간(`--max-age-hours`) 이내만, 최신순. 실패한 항목은 notified에 기록하지 않고 다음 실행에서 재시도. 종료코드는 항상 0(워크플로우를 깨지 않음).
- `--dry-run`: 네트워크·상태파일 쓰기 없이 메시지 미리보기.

---

## 5. 워크플로우

### `.github/workflows/firstk-rss-sync.yml` (30분 주기, 수정)
1. Checkout → Python 3.12
2. 오프라인 단위 테스트 `tests/test_rss_collector.py`
3. `collector/rss_collector.py --output data/live_feed.json --max-items 50 --per-source 10 --max-age-hours 24`
4. 빈 피드 커밋 거부 검증
5. **`collector/translate_cache.py --max-new 25 --interval 0.3 --timeout 10`** (`continue-on-error: true`)
6. **`collector/schedule_lifecycle.py`**
7. **`collector/generate_feeds.py`**
8. **`collector/notify_bot.py --max-per-run 5`** (`continue-on-error: true`, Secrets는 env로만 전달)
9. 변경 시에만 커밋: `data/live_feed.json`, `data/translation_cache.json`, `data/schedules_status.json`, `data/notified_hashes.json`, `feed.xml`, `sitemap.xml`, `robots.txt` (없는 파일은 건너뜀). 변경 없으면 커밋 없음. `git push origin HEAD:${GITHUB_REF_NAME}`.

### `.github/workflows/firstk-ci.yml` (신규, push/PR to main + 수동)
1. 모든 `*.json` 문법 검증 + 필수 데이터 JSON 존재
2. 필수 파일 존재(`index.html`, `feed.xml`, `sitemap.xml`, `robots.txt`, `og-image.png`, collector/gate/tests, 워크플로우 2종). `index_v22.html`이 있으면 `assets/{styles.css,app.js,i18n.json}`도 필수.
3. `test_rss_collector.py` (24개)
4. `test_v22_backend.py` (49개)
5. `gate/verify_gate.py` 스모크: PASS(0) / BLOCK(1, 언어 누락) / QUARANTINE(2, 루머)
6. `tests/run_trap_tests.py` (20/20)

---

## 6. Track 3(통합·배포)가 추가로 올려야 할 파일

**Track 1 신규/수정 (전부 사이트 루트 기준 그대로 커밋):**
- `collector/translate_cache.py`, `collector/schedule_lifecycle.py`, `collector/generate_feeds.py`, `collector/generate_og_image.py`, `collector/notify_bot.py`, `collector/V22_BACKEND_CONTRACT.md`
- `data/translation_cache.json`, `data/schedules_status.json`, `data/live_feed.json`(번역 포함 478KB)
- `feed.xml`, `sitemap.xml`, `robots.txt`, `og-image.png`
- `.github/workflows/firstk-rss-sync.yml`(갱신), `.github/workflows/firstk-ci.yml`(신규)
- `tests/test_v22_backend.py`

**Track 2 산출물(참고):** `assets/styles.css`, `assets/app.js`, `assets/i18n.json`, `index_v22.html` (+ Track 3가 `index.html`로 승격하거나 그대로 둘지 결정). `sw.js` 캐시 목록에는 최소 `./feed.xml`, `./og-image.png`, `./data/schedules_status.json` 추가 권장 (`data/translation_cache.json`은 프런트가 안 쓰므로 캐시 제외 권장; `data/live_feed.json`은 기존대로 network-first).

**선택 Secrets (없어도 정상 작동):** `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `DISCORD_WEBHOOK_URL`.
- 설정 후 첫 실행은 bootstrap으로 기존 기사 발송 없이 `data/notified_hashes.json`만 생성·커밋된다. 그다음 실행부터 새 `comeback/live/broadcast` 기사가 푸시된다.

**배포 후 확인 체크리스트:**
- Actions `firstk-rss-sync` 수동 실행 → 초록 체크, `data/live_feed.json`·`data/schedules_status.json`·`feed.xml` 갱신 커밋 확인
- `https://rwn929-sketch.github.io/firstk/feed.xml` HTTP 200 + RSS 파서 인식
- `…/sitemap.xml`, `…/robots.txt`, `…/og-image.png` HTTP 200
- Actions `firstk-ci` 초록 체크
- (Secrets 설정 시) Telegram/Discord 테스트 발송 1건 확인
