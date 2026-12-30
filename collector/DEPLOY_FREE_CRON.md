# FirstK — $0 무료 RSS 수집 파이프라인 배포 가이드 (Cron)

> 대상: `kpop-live-hub/collector/rss_collector.py` (Python 3 표준 라이브러리만 사용, 외부 패키지 0개)
> 원칙: **$0 무료 티어만**, 유료 API 호출 없음, 차단(403/404) 사이트 우회·스크래핑 없음, 검증된 공개 RSS 7개만 사용.
> 검증 기준일: 2026-12-30 (무료 한도는 바뀔 수 있으므로 배포 전 링크 재확인 권장).

---

## 0. 오늘(2026-12-30) 로컬 실행 검증 결과

```
$ python3 kpop-live-hub/collector/rss_collector.py \
    --output kpop-live-hub/data/live_feed_sample.json \
    --max-items 10 --per-source 2 --max-age-hours 24
[FirstK RSS collector v1.0.0] 2026-12-30T22:12:42+09:00
  [feed] yna_entertainment    http=200 items=120 matched= 35 kept=  9
  [feed] isplus               http=200 items=100 matched=  5 kept=  5
  [feed] donga_entertainment  http=200 items= 50 matched= 15 kept= 15
  [feed] sbs_entertainment    http=200 items= 29 matched= 17 kept= 10
  [feed] soompi               http=200 items= 60 matched= 12 kept=  6
  [feed] koreaboo             http=200 items= 10 matched=  5 kept=  5
  [feed] google_news_kpop     http=200 items=100 matched= 58 kept= 35
[done] feeds_ok=7/7 parsed=469 keyword_matched=147 dup_url=0 dup_title=3 output=10 unconfirmed=0
       -> kpop-live-hub/data/live_feed_sample.json

$ python3 kpop-live-hub/collector/dispatch_format.py \
    --input  kpop-live-hub/data/live_feed_sample.json \
    --output kpop-live-hub/data/dispatch_dry_run_sample.json --selftest
[dispatch_format v1.0.0] dry-run — no network calls
  validation: PASS
  selftest: PASS

$ python3 -m unittest discover -s kpop-live-hub/tests -p 'test_rss_collector.py'
Ran 24 tests ... OK
```

- 피드 7/7 HTTP 200 (연합뉴스 연예·일간스포츠·동아일보 연예·SBS 연예 `sectionId=14`·Soompi·Koreaboo·Google News RSS).
- 469건 파싱 → K-팝 키워드 필터 147건 → 오늘(KST 2026-12-30) 10건 샘플 저장 (출처 URL·원문 발행시각·SHA-256 해시·6개 시간대 변환 포함).
- `dispatch_format.py`는 네트워크 호출이 전혀 없는 dry-run 생성기이며, Telegram HTML / Telegram MarkdownV2 / Discord embeds 페이로드 10건씩 생성·검증 통과.

---

## 1. 어떤 무료 크론을 쓸까 — 3가지 선택지 비교

| 방식 | 비용 | 최소 주기 | 장점 | 단점/주의 | 추천 |
|---|---|---|---|---|---|
| **A. GitHub Actions Schedule** (`*/10`) | 공개 저장소: **무료·무제한**(표준 러너) / 비공개: GitHub Free 포함 크레딧 $12/월(≈2,000분) | 5분 | 설정 파일 1개, 파이썬 그대로 실행, 로그·아티팩트 내장 | 공개 저장소 60일 무활동 시 자동 비활성, 정각 혼잡 시 지연·드롭, 기본 브랜치에서만 동작 | ✅ **기본 권장** |
| **B. Cloudflare Workers Cron → GitHub `repository_dispatch`** | 무료 100,000 요청/일, Cron 5개/계정 | 1분 | GitHub 크론 지연 보완, 정확한 주기 | Workers Free CPU 10ms/호출 → **수집기 자체를 Worker에서 돌리면 CPU 초과 위험**, 스케줄러로만 사용 | ✅ A와 **혼합** 권장 |
| **C. Cloudflare Workers Cron에서 직접 수집** | 무료 10ms CPU | 1분 | GitHub 의존 없음 | 7개 피드 XML(~900KB) 파싱은 10ms CPU에 빠듯 → Free에선 비권장, Workers Paid $5/월이면 30초 CPU로 가능 | ❌ 무료에선 비권장 |
| (참고) 로컬 `cron`/`launchd` | 0원 | 자유 | 즉시 | 맥북이 켜져 있을 때만 동작(잠자기 시 중단) | ❌ 운영용 아님 |

### 무료 티어 한도 정리 (2026-12-30 확인)

**GitHub Actions**
- 공개 저장소의 표준 GitHub-hosted 러너 사용은 **무료**(저장소 소유자 과금 없음). 비공개 저장소는 GitHub Free에 월 **$12 상당 포함 컴퓨트**가 주어지고, Linux 2-core 러너 $0.006/분 기준 **약 2,000분/월**에 해당. ([GitHub Docs — Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions))
- 스케줄 최소 간격 **5분**(`*/5 * * * *` 미만은 무시됨). 스케줄은 **UTC** 기준이며 **기본 브랜치**에서만 실행. ([Events that trigger workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows))
- 부하가 크면 예약 실행이 **지연되거나 큐에서 드롭**될 수 있음(정각 직후가 가장 혼잡 → `4-59/10`처럼 분을 비켜 잡기).
- **공개 저장소는 60일간 저장소 활동이 없으면 예약 워크플로가 자동 비활성화**됨 (`gh workflow enable` 또는 커밋으로 재활성).
- 아티팩트 저장 500 MB(Free), 캐시 10 GB/저장소.
- **요금 계산서 주의**: 비공개 저장소에서 10분 크론 = 144회/일 × 러너 최소 1분 과금 = 약 **4,320분/월** → Free 포함량(≈2,000분) 초과. 비공개로 써야 한다면 `*/30`(≈1,440분/월)로 낮추거나 공개 저장소 사용.

**Cloudflare Workers (Free)**
- 요청 **100,000/일**(UTC 자정 리셋), **CPU 시간 10ms/호출**(HTTP·Cron 동일), 메모리 128 MB, 서브리퀘스트 50/요청. ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/))
- Cron Trigger: 계정당 **5개**(Free), 가장 짧은 간격 1분(UTC), 호출당 **wall time 15분**, 트리거 변경 전파에 최대 15분. ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers cron triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/))
- CPU 시간은 네트워크 응답을 기다리는 시간을 세지 않음 → `fetch()`로 GitHub API를 호출하는 **스케줄러 역할은 CPU 부담이 거의 없음**.

**Cloudflare D1 (Free)** — 수집 결과 저장을 D1으로 옮길 때 참고
- rows read **5,000,000/일**, rows written **100,000/일**, 저장 **5 GB(계정 합계)**, DB당 최대 500 MB, DB 10개. ([D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/))
- 10분 크론 = 144회/일. 하루 K-팝 기사 수십~수백 건 INSERT/UPDATE는 100k writes/일 한도에 충분히 여유.
- **전체 피드를 매번 재삽입하지 말 것**: `source_url_hash UNIQUE`(schema.sql `source_items`) 기준 upsert만 수행.

**알림(나중에 실제 발송을 켤 때)**
- Telegram Bot API `sendMessage`: 무료, text 최대 4,096자, 브로드캐스트 약 30 msg/초.
- Discord Webhook: 무료, 메시지당 embed 최대 10개, embed title 256자·description 4,096자·field value 1,024자.
- 이 저장소의 `dispatch_format.py`는 위 한도에 맞춰 페이로드를 만들고 검증만 하며 **전송 코드는 없다**.

---

## 2. 방법 A — GitHub Actions Cron (`*/10 * * * *`) 배포 절차

준비물: GitHub 저장소 하나(공개 권장), `kpop-live-hub/` 디렉터리 포함.

### 2-1. 워크플로 파일 넣기

이미 준비된 파일 `kpop-live-hub/collector/deploy/github-actions/firstk-rss-collect.yml`을 저장소 루트의
`.github/workflows/firstk-rss-collect.yml`로 복사한다.

```bash
mkdir -p .github/workflows
cp kpop-live-hub/collector/deploy/github-actions/firstk-rss-collect.yml \
   .github/workflows/firstk-rss-collect.yml
git add .github/workflows/firstk-rss-collect.yml kpop-live-hub/
git commit -m "feat(firstk): $0 RSS collector + 10-min GitHub Actions cron"
git push origin main        # 스케줄은 기본 브랜치에서만 동작
```

워크플로가 하는 일:
1. `actions/checkout@v4` → `actions/setup-python@v5` (3.12)
2. 오프라인 단위 테스트 `tests/test_rss_collector.py` (24개) 실행
3. `rss_collector.py --max-items 0 --per-source 0 --max-age-hours 24` 실행 → `kpop-live-hub/data/live_feed_sample.json`
4. `dispatch_format.py --selftest`로 발송 페이로드 **dry-run 생성·검증**(전송 없음)
5. 두 JSON을 아티팩트로 업로드(7일 보관)

### 2-2. 첫 실행 테스트

1. GitHub → Actions 탭 → `firstk-rss-collect` → **Run workflow** (또는 `gh workflow run firstk-rss-collect.yml`).
2. 로그에서 `[done] feeds_ok=7/7 ...` 와 `selftest: PASS` 확인.
3. 아티팩트 `firstk-rss-feed-<run_id>`에서 `live_feed_sample.json` 다운로드 → `items` 5건 이상, `source_url_hash` 64자 hex 확인.

### 2-3. 크론 동작 확인 포인트

- 크론식 `4-59/10 * * * *` → 매시 04, 14, 24, 34, 44, 54분(UTC) 실행. **UTC 기준**이므로 KST와는 시차만 있을 뿐 주기에는 영향 없음.
- GitHub은 크론을 **정확히 약속하지 않는다**. 1~15분 지연 또는 드롭이 있을 수 있으니 "10분 주기 보장"이 아니라 "약 10분 주기"로 이해한다.
- 공개 저장소 60일 무활동 비활성화 대비: ① 60일 안에 한 번 아무 커밋/워크플로 실행을 남기거나 ② 2장의 Cloudflare Worker 트리거를 함께 붙인다(아래).

### 2-4. 토큰/시크릿 관리 (현재 단계에선 불필요)

- 수집 단계는 **토큰이 하나도 필요 없다**(공개 RSS만 GET).
- 나중에 발송을 켤 때만 GitHub → Settings → Secrets and variables → Actions에 추가:
  `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `DISCORD_WEBHOOK_URL`.
- `dispatch_format.py`는 지금 **발송을 하지 않는다**(`dry_run: true`). 별도 승인 후 별도 스크립트로 붙인다.

---

## 3. 방법 B — Cloudflare Workers Cron으로 GitHub을 깨우기 (A와 혼합)

GitHub 크론 지연/드롭이 싫거나, 공개 저장소 60일 비활성화를 피하고 싶을 때 쓴다.
Workers Free는 CPU 10ms라 **수집 자체는 하지 않고** `repository_dispatch`만 호출한다.

준비 파일:
- `kpop-live-hub/collector/deploy/cloudflare-worker/worker.js`
- `kpop-live-hub/collector/deploy/cloudflare-worker/wrangler.toml`

### 3-1. 절차

```bash
# 1) GitHub 토큰: fine-grained PAT — 해당 저장소만, Contents: Read and write (repository_dispatch에 필요)
# 2) Wrangler 설치·로그인 (무료 계정)
npm install -g wrangler
wrangler login

# 3) 설정 수정: wrangler.toml 의 GITHUB_REPO = "OWNER/REPO" 를 실제 저장소로
cd kpop-live-hub/collector/deploy/cloudflare-worker

# 4) 토큰은 시크릿으로만 저장 (파일/깃에 절대 금지)
wrangler secret put GITHUB_TOKEN

# 5) 배포 (crons = ["4-59/10 * * * *"], Workers Free 계정당 크론 5개 한도 내)
wrangler deploy

# 6) 관찰
wrangler tail
curl https://firstk-rss-cron.<your-subdomain>.workers.dev/trigger   # 수동 트리거 테스트
```

- `worker.js`는 GitHub API `POST /repos/{owner}/{repo}/dispatches`를 호출하고 성공 시 `202`를 반환한다(GitHub 응답은 204).
- 워크플로 파일의 `on.repository_dispatch.types: [rss-cron]`이 이 이벤트를 받아 같은 수집 작업을 실행한다(이미 `firstk-rss-collect.yml`에 포함).
- 트리거 변경은 전파에 최대 15분 걸릴 수 있음(문서 기준).
- Workers Free 한도: 계정당 크론 5개. 10분 크론 1개는 하루 144회 호출 → 100,000 요청/일의 0.14%.

### 3-2. Workers에서 직접 수집하는 안(비권장, 유료 $5/월이면 가능)

- Workers Free: 호출당 CPU 10ms → 7피드 XML 파싱·정규식 키워드 매칭·해시 계산을 10ms 안에 끝내기 어렵다(초과 시 `Error 1102 / exceededCpu`).
- Workers Paid($5/월): Cron Trigger CPU 기본 30초(1시간 이상 간격이면 15분) → 파이썬 대신 JS 포팅판을 Worker에서 돌리는 선택지가 생긴다. 단 이 문서의 $0 조건을 벗어나므로 MVP에선 A(또는 A+B) 고정.

---

## 4. 운영 체크리스트 · 문제 해결

| 증상 | 원인 후보 | 대응 |
|---|---|---|
| 워크플로가 안 돌아감 | 저장소 비공개 + 분당 한도 초과, 또는 60일 무활동 비활성 | Actions 탭에서 활성화(`gh workflow enable`), `*/30`으로 완화, 또는 Worker 트리거 추가 |
| `isplus` 502 / Google News 429 | 피드 일시 장애·레이트리밋 | 수집기는 429·5xx에 대해 2회 재시도(백오프) 후 해당 피드만 실패 처리하고 계속 진행. `feed_status[].error` 확인 |
| 필수 6개 피드 실패 시 종료코드 2 | 네트워크 차단/피드 주소 변경 | 로그의 `[warn] required feeds failed` 확인 후 ARCHITECTURE §2.3 표에서 재검증. **403/404 사이트는 우회하지 말 것**(allkpop 등 제외 목록 유지) |
| 출력이 0건 | 24시간 내 K-팝 키워드 매칭 기사 없음 또는 필터 과도 | `--max-age-hours 36`으로 확대해 확인. 필터 강·약 목록은 `rss_collector.py`의 `STRONG_KO`/`STRONG_LATIN` |
| 같은 기사가 두 번 보임 | Google News가 같은 기사를 다른 URL로 제공 | `title_dedupe_key`가 Google의 " - 매체명" 접미사를 제거해 한 실행 내 중복 제거. 실행 간 중복은 DB `source_url_hash UNIQUE` upsert로 차단 |
| 발송은 언제? | 이 단계 범위 밖 | `dispatch_dry_run_sample.json` 검증까지만. 실제 발송은 별도 승인·별도 코드로 |

### 안전·약관 수칙 (수집기 코드에 반영됨)
- 요청은 피드당 10분에 1회, 순차(간 사이 0.5초) — 7개 피드 총 7회/10분.
- User-Agent는 일반 브라우저 UA 문자열이며, 어떤 assistant/product 식별자도 넣지 않음.
- 403/404·HTML 응답 사이트는 수집 대상에서 제외(우회·프록시·스크래핑 없음).
- 원문 전문을 저장하지 않음: 제목 + 요약 최대 300자(원문 링크 필수).
- 수집 항목에는 `gate_source_item`(schema.json `$defs.source_item`, 한국어 원문 한정)이 함께 들어가며, `gate/verify_gate.py`의 `hash_source_url`·시간대 변환 결과와 100% 일치함을 단위 테스트로 확인.

---

## 5. 파일 목록

| 경로 | 설명 |
|---|---|
| `kpop-live-hub/collector/rss_collector.py` | 무료 RSS 수집기 (stdlib only) |
| `kpop-live-hub/collector/dispatch_format.py` | Telegram HTML / MarkdownV2 / Discord embeds 페이로드 dry-run 생성기 (네트워크 코드 없음) |
| `kpop-live-hub/collector/deploy/github-actions/firstk-rss-collect.yml` | GitHub Actions 크론 워크플로 (`4-59/10 * * * *`) |
| `kpop-live-hub/collector/deploy/cloudflare-worker/worker.js` · `wrangler.toml` | Workers Free 크론 → GitHub `repository_dispatch` 스케줄러 |
| `kpop-live-hub/data/live_feed_sample.json` | 2026-12-30 실제 수집 10건 + 피드 상태/통계 |
| `kpop-live-hub/data/dispatch_dry_run_sample.json` | 위 10건의 Telegram/Discord 페이로드 dry-run 결과 |
| `kpop-live-hub/tests/test_rss_collector.py` | 단위 테스트 24개(해시·시간대·루머·필터·스키마 호환·페이로드 한도) |
| `kpop-live-hub/collector/DEPLOY_FREE_CRON.md` | 이 문서 |
