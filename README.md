# FirstK — 데이터 스키마 · 자동 발행 차단 게이트 · 함정 문장 20문항

이 디렉터리의 아래 파일들은 FirstK 파이프라인의 **데이터 계약 + 물리적 차단 게이트 + 회귀 테스트**입니다.
확정 언어 6종: `en-US`, `es`, `zh`, `ja`, `ar`(RTL), `ru` — 한국어 원문 `ko-KR`은 불변 원본.

## 파일

| 경로 | 역할 |
|---|---|
| `schema.sql` | PostgreSQL 13+ / Supabase 기준 스키마 (enum, 테이블 6종, 인덱스, PL/pgSQL 트리거, `latency_metrics` 뷰) |
| `schema.sqlite.sql` | `schema.sql`의 SQLite 호환 미러 — 테스트에서 실제 실행해 제약/트리거/뷰 로직을 검증 |
| `schema.json` | JSON Schema Draft 2020-12 — 게이트 입력 번들(`input_bundle`)과 게이트 출력(`gate_result`) 엄격 검증 |
| `gate/verify_gate.py` | 표준 라이브러리만 쓰는 발행 차단 게이트 (Python 3.9+), CLI + import API |
| `tests/trap_sentences_20.json` | K-팝 한국어 함정 문장 20개 + 각 기대 결과(번들 전체 포함) |
| `tests/run_trap_tests.py` | 20문항 게이트·CLI 실행 + 유틸(KST 변환/DST, 지연시간, 토큰 추출, group_type) + JSON Schema 검증 |
| `tests/mini_jsonschema.py` | `jsonschema` 패키지가 없는 환경용 Draft 2020-12 부분 검증기 (stdlib) |
| `tests/check_sql.py` | `schema.sql` 정적 점검 + `schema.sqlite.sql` 실제 sqlite3 실행 검증 |
| `tests/last_run.log`, `tests/last_sql_check.log` | 최종 실행 로그 |

## 실행

```bash
python3 kpop-live-hub/tests/run_trap_tests.py      # 20/20 + 유틸 + 스키마 검증
python3 kpop-live-hub/tests/check_sql.py           # PostgreSQL 정적 점검 + SQLite 실행 검증
python3 kpop-live-hub/gate/verify_gate.py <bundle.json> [--existing-hashes registry.json] [--output out.json]
```

게이트 종료 코드: `0` pass / `1` block / `2` quarantine / `3` 사용법·입력 오류.

## 게이트 규칙 (`verify_gate.py`)

| 코드 | 판정 | 조건 |
|---|---|---|
| `EMPTY_RAW_KR` | block | `source_item.raw_kr` 공백만 있거나 없음 |
| `MISSING_SOURCE_URL` | block | `source_url` 없음 또는 `http(s)://` 아님 |
| `DUPLICATE_SOURCE` | block | `sha256(normalize_source_url(source_url))`가 `existing_url_hashes`(또는 `existing_urls`)에 존재. DB에서는 `source_url_hash UNIQUE`로도 차단 |
| `MISSING_LANGUAGE` | block | `en-US, es, zh, ja, ar, ru` 중 하나라도 없거나 `title`/`summary`가 공백 |
| `INVALID_GROUP_TYPE` | block | `source_item.group_type`이 5개 값이 아님 (없으면 기본값 `unknown`으로 통과) |
| `RUMOR_DETECTED` | quarantine | 원문/번역에 루머 키워드 → `status: "unconfirmed"` 강제 |
| `DATETIME_NUM_MISMATCH` | block | 원문의 날짜·시각·숫자가 어느 한 언어 번역에서 빠지거나 불일치 |
| `ENTITY_LOCK_VIOLATION` | block | `glossary`의 금지 오표기 등장 또는 필수 공식 표기 누락 |

우선순위: block 코드가 하나라도 있으면 `action=block` (exit 1), 없고 `RUMOR_DETECTED`만 있으면 `action=quarantine` (exit 2), 모두 없으면 `action=pass` (exit 0).

### 토큰 정규화 (DATETIME_NUM_MISMATCH)

- 날짜: `2027년 1월 15일` / `2027-01-15` / `2027.1.15` / `2027年1月15日` / `January 15, 2027` / `15 January 2027` / `15 de enero de 2027` / `15 января 2027` → `2027-01-15` (+ 연도 없는 `12월 31일` → `--12-31`).
- 시각: `오후 6시 정각` / `오후 11시 59분` / `18:00` / `6:00 PM` / `6 p. m.` / `18時00分` / `下午6点` / `٦:٠٠ م` / `١٨:٠٠` → 24시간 `HH:MM`.
- 숫자: `50만` → `500000`, `2집` → `2`, `50万` → `500000`, `500,000` / `500.000` / `500 000` / `٥٠٠٬٠٠٠` → `500000`, `1.5M` → `1500000`.
- 아랍어(`ar`)의 아랍-인도 숫자·RTL 문장도 ASCII로 정규화해 비교한다.
- 모든 언어에서 원문 토큰이 하나라도 빠지면 `DATETIME_NUM_MISMATCH` (어느 언어의 어떤 토큰인지 `details.per_lang_missing`에 기록).
- 한계: 정규식 기반이므로 영어 서수 단어(`second album`)처럼 숫자를 문자로 쓴 번역은 불일치로 잡힌다 → 번역 프롬프트에서 숫자는 숫자 표기를 유지하도록 강제할 것. 아랍어 월 이름·상대 날짜(`내일`, `다음 주`)는 범위 밖이다.

### 루머 키워드 (`RUMOR_DETECTED`, quarantine)

- 한국어(부분 문자열): `루머`, `관계자에 따르면`, `미확인`, `미확정`, `추정`, `카더라`, `알려졌`(`알려졌다` 어간), `보도됐`(`보도됐다` 어간), `보도되었`
- 영어(단어 경계, 대소문자 무시): `rumor(s)`, `rumour(s)`, `reportedly`, `unconfirmed`, `allegedly`, `rumoured`, `rumored`
- 원문과 6개 번역의 `title`+`summary` 모두 검사. 걸리면 `quarantine`, `status`는 `unconfirmed`로 강제된다(block이 함께 있으면 block 우선).

### 고유명사 잠금 (`ENTITY_LOCK_VIOLATION`)

`glossary` 항목 형식:

```json
{
  "entity_key": "entity:minji",
  "entity_type": "member",
  "canonical_ko": "민지",
  "official": {"en-US": "Minji", "ja": "ミンジ", "ar": "مينجي", "ru": "Минджи"},
  "forbidden_aliases": ["Minzy", "Min Ji"],
  "forbidden_by_lang": {"en-US": ["fan meeting"]},
  "required": true,
  "required_langs": ["en-US", "ja"]
}
```

- `forbidden_aliases`(전 언어) + `forbidden_by_lang[lang]`(해당 언어)가 번역에 나오면 위반. 라틴 문자는 단어 경계, 한글·한자·키릴·아랍 문자는 부분 문자열로 판정하며, 같은 항목의 공식 표기는 마스킹 후 검사한다.
- `required: true`면 `official[lang]`(대상 언어 = `required_langs`, 없으면 `official` 키 전체)이 해당 언어 번역에 반드시 있어야 한다.
- 용어(`entity_type: "term"`) 항목으로 `선공개→pre-release`, `티저→teaser`, `초동→first-week sales`, `사녹→pre-recording`, `팬싸→fansign`, `인라→Instagram Live`, `유닛→sub-unit`, `연기→postponed`, `불참→will not attend` 같은 오역을 `forbidden_by_lang`으로 잡는다.

### `group_type` (피드 분류)

`boy_group`(남돌) · `girl_group`(여돌) · `solo` · `mixed`(혼성) · `unknown`(미분류, 기본값).

- `schema.sql`: `groups.group_type public.group_type NOT NULL DEFAULT 'unknown'` (+ 인덱스), `verification_logs.group_type` 스냅샷 허용.
- `schema.json`: `$defs.group_type`, `source_item.group_type`(선택, 생략 시 `unknown`), `glossary_entry.group_type`(선택), `gate_result.group_type`(필수, 정규화된 값).
- `verify_gate.py`: 생략/빈값 → `unknown`으로 통과(기존 20문항 영향 없음), 유효한 5개 값은 그대로 보존(`result.group_type`), 그 외 값은 `INVALID_GROUP_TYPE`으로 block하며 결과값은 `unknown`으로 정규화.

### 유틸 함수

- `convert_kst_times(kst_iso)` → `kst`, `UTC`, `America/New_York`, `America/Los_Angeles`, `Asia/Tokyo`, `Asia/Jakarta`, `offsets`, `dst` (`zoneinfo` 사용, DST 자동; naive 입력은 KST로 간주).
- `calc_latency_sec(source_posted_at, published_at)` → 정수 초 (`verified_gate` 결과의 `latency_sec`에도 반영, `bundle.published_at` 또는 `source_item.published_at` 사용).
- `hash_source_url(url)` → `sha256(normalize_source_url(url))` 64자 hex.

## DB 스키마 요약 (`schema.sql`)

- `groups` — 그룹 마스터: `slug`(unique), `name_ko`, `name_en`, `name_i18n`(jsonb), `group_type`, `fandom_name`, `agency`, `debut_date`, `official_urls`(jsonb), `is_active`.
- `entity_glossary` — `entity_key`(unique), `entity_type`, `canonical_ko/en`, `official_by_lang`, `forbidden_aliases`(text[]), `forbidden_by_lang`, `is_required`, `required_langs`, `group_id`.
- `source_items` — 불변 한국어 원문: `source_platform` enum, `source_url`, `source_url_hash` UNIQUE, `raw_kr`, `raw_kr_sha256`, `raw_lang='ko-KR'`, `source_posted_at`, `ingested_at`, `category` enum, `status` enum, `is_rumor`, `published_at`, `retracted_at`.
- `translations` — `source_item_id` FK, `lang` enum, `title`, `summary`, `direction`(생성 칼럼, ar만 rtl), `qa_status`, `qa_notes`, UNIQUE `(source_item_id, lang)`.
- `verification_logs` — `action` enum, `passed`, `result` jsonb, `error_codes` text[], `failed_langs`, `group_type`, `latency_sec`, `verified_at`.
- `correction_reports` — `source_item_id`, `lang`(nullable), `report_type` enum, `note`, `status` enum, `created_at`, `resolved_at` (상태-시각 일치 CHECK/트리거).
- 뷰 `latency_metrics` — `source_posted_at`, `ingested_at`, `published_at`, `source_to_ingest_sec`, `ingest_to_publish_sec`, `end_to_end_sec`.

DB 레벨 불변식(물리적 차단):

1. `source_items.raw_kr` 등 원문·출처 컬럼은 `UPDATE` 트리거가 거부(불변). `raw_kr_sha256`은 INSERT 시 자동 계산.
2. `source_url_hash UNIQUE` — 중복 수집 차단.
3. `translations UNIQUE (source_item_id, lang)` + `lang` enum — 6개 언어 1행씩.
4. `verification_logs` INSERT → `source_items.status` 자동 반영 (`pass→verified`, `quarantine→unconfirmed`+`is_rumor`, `block→blocked`).
5. `status='published'` UPDATE/INSERT는 통과한 `verification_logs(action='pass')`가 있고 6개 언어 모두 `qa_status='passed'`일 때만 허용 — 아니면 `PUBLISH_BLOCKED` 예외.
6. 번역 `title`/`summary` 수정 시 `qa_status='passed'`가 `pending`으로 리셋.
7. `latency_metrics.end_to_end_sec = published_at - source_posted_at` (초). `verify_gate.calc_latency_sec`과 동일 공식.

## SQL 문법 검증에 관한 정직한 메모

- 이 샌드박스에는 PostgreSQL **서버가 없다**(`/usr/lib/postgresql/18/bin`에는 `psql` 등 클라이언트만 있고 `postgres`/`initdb`가 없음). 따라서 `schema.sql`은 실행 검증이 아니라 `tests/check_sql.py`의 **정적 구문 점검**(괄호/달러따옴표 균형, begin/commit, 필수 테이블·컬럼·제약·트리거·enum 값 일치)으로 검증했다.
- 대신 **SQLite 호환 미러 `schema.sqlite.sql`을 실제 sqlite3(3.46.1)에서 실행**해 같은 제약·트리거·뷰 로직(중복 URL 해시 차단, 6개 언어 UNIQUE, 비-http URL·빈 원문·잘못된 group_type CHECK, raw_kr 불변 트리거, verification_logs→status, 6/6+pass 없이는 발행 차단, 편집 시 QA 리셋, resolved_at CHECK, latency_metrics 62초 계산)을 실측 통과시켰다.
- `schema.sql`을 Supabase SQL Editor나 `psql`에서 처음 실행할 때는 한 번 그대로 돌려 DDL 오류가 없는지 확인할 것을 권한다. PostgreSQL 전용 문법: `CREATE TYPE ... AS ENUM`, `TIMESTAMPTZ`, `JSONB`, 배열, `GENERATED ... STORED`, PL/pgSQL 함수/트리거, `extract(epoch ...)`.
- `schema.sql`은 `pgcrypto`가 필요 없다(`sha256(bytea)`, `gen_random_uuid()`는 PostgreSQL 13+ 내장).
