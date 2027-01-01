# FirstK — `data/live_feed.json` 계약서 (프론트 연동 명세)

> 생산자: `collector/rss_collector.py` (Python 3.9+ 표준 라이브러리만, 유료 API·시크릿 없음)
> 생산 경로: `.github/workflows/firstk-rss-sync.yml` — 30분마다(`cron: "*/30 * * * *"`, UTC) + `workflow_dispatch`
> 소비자: `index.html` — `fetch('./data/live_feed.json')` → 실패/빈 응답 시 내장 스냅샷(`LIVE_RSS`)으로 fallback
> 최초 작성: 2026-12-31 (collector v1.0.0 / `schema_version` 1.0 기준)
>
> **v2.2 추가 (2027-01-01, 하위 호환 · 선택 필드):** `collector/translate_cache.py`가 각 item에 `original_title`, `original_lang`, `translation_status`, `translated_at`, `translations: {en, es, zh, ja, ar, ru, ko}`(각 `{title, summary, lang, provider, status, is_original}`)를 **추가**하고, 최상위에 `translation_stats`를 넣는다. 기존 필드는 변경 없음. 상세 스키마·일정 상태(`data/schedules_status.json`)·`feed.xml`/`sitemap.xml`/`robots.txt`/`og-image.png`·알림 봇·워크플로우는 **`collector/V22_BACKEND_CONTRACT.md`** 참고.

저장소 루트 = 사이트 루트다(`index.html`, `collector/`, `data/`, `gate/`, `tests/`). 로컬 작업 사본에서는 `kpop-live-hub/`가 그 루트에 해당한다. 따라서 워크플로 안의 경로는 `data/live_feed.json`, 로컬은 `kpop-live-hub/data/live_feed.json`이다.

---

## 1. 생산 명령 (워크플로가 실행하는 것과 동일)

```bash
python3 collector/rss_collector.py \
  --output data/live_feed.json \
  --max-items 50 --per-source 10 --max-age-hours 24
```

- 출력: UTF-8 JSON (원자적 쓰기: `.tmp` → `replace`), 약 150–250 KB(50건 기준 실측 198 KB).
- 무료 RSS 7개(연합뉴스 연예 · 일간스포츠 · 동아일보 연예 · SBS 연예 · Soompi · Koreaboo · Google News K-pop 검색)를 순차 GET(피드 간 0.5초), 24시간 이내 기사만, 출처당 최대 10건, 전체 최대 50건.
- 필수 피드 6개 중 하나라도 실패하면 수집기는 종료코드 `2`로 끝나고 워크플로가 멈춘다(빈/불완전 피드로 덮어쓰지 않음). 출력 `items_output == 0`이어도 커밋하지 않는다.
- `data/live_feed.json`이 이전 커밋과 다를 때만 `[bot] Update live_feed.json`으로 커밋·푸시한다(바뀐 게 없으면 종료). 푸시되면 GitHub Pages가 자동 재배포한다.
- `data/live_feed_sample.json`(2026-12-30 샘플)은 보존된다. 건드리지 않는다.

---

## 2. 최상위 문서 스키마

| 필드 | 타입 | 설명 |
|---|---|---|
| `schema_version` | string | 문서 포맷 버전. 현재 `"1.0"` |
| `collector` | string | 항상 `"firstk-rss-collector"` |
| `collector_version` | string | 수집기 버전. 현재 `"1.0.0"` |
| `generated_at` | string (ISO-8601, KST `+09:00`) | 이 문서를 만든 시각 |
| `run_date_kst` | string `YYYY-MM-DD` | 수집 실행 날짜(KST) |
| `window` | object | 수집 조건 |
| `window.max_age_hours` | number | 24 |
| `window.cutoff_kst` | string (ISO-8601 KST) | `generated_at - max_age_hours` |
| `window.max_items` | number \| null | 전역 상한(50) |
| `window.per_source_cap` | number \| null | 출처당 상한(10) |
| `stats` | object | 아래 표 |
| `feed_status` | array | 피드별 상태(아래 표) |
| `items` | array | 기사 목록, 최신순(발행시각 내림차순 → 출처명 → URL 해시) |

### `stats`

| 필드 | 타입 | 설명 |
|---|---|---|
| `feeds_configured` | integer | 설정된 피드 수 (7) |
| `feeds_ok` | integer | 이번 실행에서 성공한 피드 수 |
| `items_parsed` | integer | 피드에서 파싱한 원시 아이템 수 |
| `items_keyword_matched` | integer | K-팝 강한 키워드에 걸린 수 |
| `duplicates_removed_by_url_hash` | integer | URL 해시 중복 제거 수 |
| `duplicates_removed_by_title` | integer | 정규화 제목 중복 제거 수(Google News " - 매체명" 접미 제거 후 비교) |
| `items_output` | integer | `items.length`와 동일 |
| `unconfirmed_flagged` | integer | `status == "unconfirmed"`(루머 키워드 감지) 건수 |
| `by_source` | object `{출처명: 건수}` | 출처별 출력 건수 |
| `by_category` | object `{topic_category: 건수}` | 편집 주제별 건수 (`comeback \| live \| award \| broadcast \| schedule \| other`) |
| `by_gate_category` | object `{category: 건수}` | 스키마 enum 기준 (`comeback \| kr_first`, 이론상 `ig_live \| social`) |

### `feed_status[]` (피드별 진단)

| 필드 | 타입 | 설명 |
|---|---|---|
| `key` | string | 피드 키 (`yna_entertainment`, `isplus`, `donga_entertainment`, `sbs_entertainment`, `soompi`, `koreaboo`, `google_news_kpop`) |
| `source_name` | string | 표시용 출처명 |
| `url` | string | 피드 URL |
| `http_status` | integer \| null | HTTP 상태(성공 시 200) |
| `attempts` | integer | 시도 횟수(최대 3: 1 + 2회 재시도) |
| `bytes` | integer | 응답 바이트 수 |
| `duration_sec` | number | 요청 소요(초) |
| `ok` | boolean | 파싱까지 성공 여부 |
| `items_in_feed` | integer | 피드 내 전체 아이템 수 |
| `items_matched` | integer | 키워드 매칭 수 |
| `items_kept` | integer | 중복 제거 후 채택 수 |
| `error` | string \| null | 실패 사유 |
| `response_sha256` | string (64 hex) | 성공 시 응답 본문 해시 |

### `items[]` (기사 1건)

| 필드 | 타입 | 설명 |
|---|---|---|
| `source_platform` | string | 항상 `"rss"` |
| `source_feed_type` | string | `"news_rss"` \| `"google_news"` |
| `source_name` | string | 출처 표시명 (예: `연합뉴스 연예`, `Soompi`) |
| `source_lang` | string | `"ko"` \| `"en"` |
| `source_url` | string (http/https) | 원문 링크. **필수**, 카드 링크에 그대로 사용 |
| `source_url_hash` | string (64 hex) | `sha256(normalize_source_url(source_url))` — 중복 판정 키 |
| `source_posted_at` | string (ISO-8601 KST) \| null | 원문 발행 시각(KST) |
| `source_posted_at_raw` | string \| null | 피드 원본 시각 문자열(RFC 2822 또는 `dc:date`) |
| `fetched_at` | string (ISO-8601 KST) | 수집 시각 |
| `raw_title` | string | 원문 제목(HTML 태그 제거·엔티티 복원). 번역하지 않음 |
| `raw_summary` | string | 원문 요약, 최대 300자(HTML 제거). 없으면 `""` |
| `category` | string | 스키마 enum: `comeback` \| `kr_first` (\| `ig_live` \| `social`) |
| `topic_category` | string | 편집 주제: `comeback` \| `live` \| `award` \| `broadcast` \| `schedule` \| `other` |
| `status` | string | 수집 워크플로 상태: `needs_translation` \| `unconfirmed` |
| `gate_status` | string | DB `source_items.status` enum 미러: `draft` \| `unconfirmed` |
| `is_rumor` | boolean | 루머 키워드 감지 여부 |
| `rumor_hits` | string[] | 감지된 루머 키워드 |
| `matched_keywords` | string[] | 매칭 키워드(강+약, 최대 8) |
| `matched_strong_keywords` | string[] | 매칭 강한 키워드(최대 8) |
| `gate_bundle_eligible` | boolean | 게이트 입력 번들에 넣을 수 있는지(한국어 원문 + 발행시각 + URL 해시) |
| `gate_source_item` | object \| null | `schema.json` `$defs.source_item` 호환 객체(한국어 원문만, 아니면 `null`) |
| `times_converted` | object \| null | `{kst, utc, est, pst, jst, wib, utc_epoch, offsets{utc,est,pst,jst,wib}, dst{est,pst}}` (DST 반영) |
| `guid` | string \| null | 피드 guid |
| `raw_item_sha256` | string (64 hex) | 원시 아이템 정규화 JSON의 해시 |

`gate_source_item` (한국어 항목만, 영문 피드는 `null`):
`id` (`rss:<url_hash 앞 16자>`), `source_platform`, `source_account` (`null`), `source_url`, `source_url_hash`, `raw_kr` (제목 + `\n\n` + 요약), `raw_kr_sha256`, `raw_lang` (`"ko-KR"`), `source_posted_at`, `ingested_at`, `category`, `status` (`draft`\|`unconfirmed`), `is_rumor`.

---

## 3. `index.html`이 실제로 읽는 모양 (내장 스냅샷)

`index.html`의 `renderRss()`는 지금 **내장 스냅샷** `var LIVE_RSS = { meta: {...}, items: [...] }`만 읽는다. `live_feed.json`의 전체 문서를 그대로 넣으면 `LIVE_RSS.meta`가 없어 깨진다. 아래 매핑으로 투영해서 넣어야 한다.

| `LIVE_RSS.meta` 키 (index.html 사용처) | `data/live_feed.json` 원본 |
|---|---|
| `run_date_kst` | `run_date_kst` |
| `generated_at` | `generated_at` |
| `feeds_configured` | `stats.feeds_configured` |
| `feeds_ok` | `stats.feeds_ok` |
| `items_parsed` | `stats.items_parsed` |
| `items_keyword_matched` | `stats.items_keyword_matched` |
| `items_output` | `stats.items_output` |
| `duplicates_removed_by_title` | `stats.duplicates_removed_by_title` |

| `LIVE_RSS.items[]` 키 (index.html 사용처) | `data/live_feed.json` `items[]` 원본 |
|---|---|
| `source_name` | `source_name` |
| `source_lang` | `source_lang` |
| `source_url` | `source_url` |
| `source_posted_at` | `source_posted_at` |
| `raw_title` | `raw_title` |
| `raw_summary` | `raw_summary` |
| `category` | `category` |
| `topic_category` | `topic_category` |
| `is_rumor` | `is_rumor` |

- 내장 스냅샷은 `fetch`가 실패하거나(오프라인·404·타임아웃), HTTP 비-2xx, JSON 파싱 실패, `items`가 비었을 때 그대로 남는다.
- `renderRss()`는 `Date.parse(it.source_posted_at)`와 `meta.generated_at`을 쓰므로 `null`인 항목은 투영 단계에서 걸러낸다(수집기는 24h 창 안에서 시각이 있는 항목만 채택하지만 방어적으로).
- `is_rumor === true` 항목은 게이트 규칙상 미확인(quarantine)이다. 그대로 보여도 되지만, 내보내지 않으려면 투영에서 `filter`하면 된다(한 줄).

---

## 4. `index.html` 연동 스니펫 (짧은 버전)

`index.html` 맨 아래 `renderAll();` 바로 다음(같은 `<script>` 안)에 붙인다. 내장 스냅샷 `LIVE_RSS`는 fallback으로 그대로 둔다.

```js
/* live feed: fetch data/live_feed.json → project to LIVE_RSS shape → re-render; on any failure keep embedded LIVE_RSS */
(function liveFeed(){
  if (typeof fetch !== 'function') return;
  var EMBED = LIVE_RSS; // embedded snapshot = fallback
  fetch('./data/live_feed.json', { cache: 'no-store' })
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(function (d) {
      var s = d.stats || {}, items = (d.items || []).filter(function (it) { return it && it.source_url && it.source_posted_at; });
      if (!items.length) throw new Error('empty feed');
      LIVE_RSS = {
        meta: {
          run_date_kst: d.run_date_kst, generated_at: d.generated_at,
          feeds_configured: s.feeds_configured, feeds_ok: s.feeds_ok,
          items_parsed: s.items_parsed, items_keyword_matched: s.items_keyword_matched,
          items_output: s.items_output, duplicates_removed_by_title: s.duplicates_removed_by_title
        },
        items: items.map(function (it) {
          return {
            source_name: it.source_name, source_lang: it.source_lang, source_url: it.source_url,
            source_posted_at: it.source_posted_at, raw_title: it.raw_title, raw_summary: it.raw_summary || '',
            category: it.category, topic_category: it.topic_category, is_rumor: !!it.is_rumor
          };
        })
      };
      if (typeof renderRss === 'function') renderRss();
    })
    .catch(function () { LIVE_RSS = EMBED; /* fallback: keep embedded snapshot */ });
})();
```

- `index.html`은 이 작업에서 수정하지 않는다(병렬 편집 충돌 방지). 위 스니펫은 `index.html` 담당자가 붙이는 용도다.
- GitHub Pages CDN은 `Cache-Control: max-age=600` 수준으로 캐시할 수 있으므로, 30분마다 갱신된 JSON이 사이트에 보이기까지 최대 ~10분 지연될 수 있다. `cache: 'no-store'`는 브라우저 캐시만 건너뛴다.
- 스니펫은 전역 `LIVE_RSS`를 갱신한 뒤 `renderRss()`만 다시 부른다. 언어·시간대 상태(`state.lang`, `state.tz`)는 그대로 유지된다.

---

## 5. 검증 명령 (로컬)

```bash
python3 kpop-live-hub/collector/rss_collector.py \
  --output kpop-live-hub/data/live_feed.json \
  --max-items 50 --per-source 10 --max-age-hours 24
python3 kpop-live-hub/tests/test_rss_collector.py
python3 kpop-live-hub/tests/run_trap_tests.py
```

통과 기준: 수집기 종료코드 `0` + `[done] feeds_ok=7/7 ...` / 단위 테스트 24개 OK / 함정 문항 20/20 PASS.
배포 후: Actions `firstk-rss-sync` 초록 체크 → `https://rwn929-sketch.github.io/firstk/data/live_feed.json` HTTP 200 → `stats.items_output > 0` 및 `generated_at`이 최신 실행 시각.
