# FirstK — 해외 K-팝 팬 실시간 번역·정리 사이트: 1단계 리서치 & 아키텍처 설계

- 작성: 2026-12-30 (KST) 밤, 1단계(경쟁사·API·아키텍처·약관·비용 실측 리서치)
- 임시 브랜드명: **FirstK** (2026-12-30 지시 반영 — `SeoulWire`는 국내 언론사 `seoulwire.com`(서울와이어/THE Biz)이 사용 중이므로 폐기. 본문 전체 `FirstK` 기준)
- 사용자 원문 요구: "아이돌 좋아하는 해외팬들을 위한 사이트야. x나 인스타 계시물 올라오면 바로바로 업뎃해주는거야 실수나 오차없이. 한국에서 먼저 공개되는 소식, 인스타 라이부, 컴백소식을 영어및 다른 언어권으로 정리해서 사이트 올려놓거나 발송해주는거야"
- 조사 시각: 가격·한도·피드는 **2026-12-30 21:57~23:30 KST** 사이에 직접 확인. 해외 3자 문서는 각자 표기된 "마지막 확인일"을 함께 적었다.

## 증거 등급 표기 (본문 전체에 적용)

| 기호 | 뜻 |
|---|---|
| ✅ | 1차 문서를 직접 열람(웹 fetch)했거나, 이번 조사에서 직접 curl/fetch로 실측 |
| ◐ | 1차 문서 직접 열람은 실패(403 등)해서, 1차 문서를 인용·요약한 신뢰 가능한 3자 문서로 확인. 3자 문서의 확인일 병기 |
| ○ | **미확인 / 자료 없음** — 추측으로 채우지 않음 |

> 주의: 이 문서의 모든 가격·한도 주장에는 출처 링크를 붙였다. 출처가 없는 문장은 "설계 제안" 또는 "○ 미확인"으로 표시했다.

---

## 0. 30초 요약

**핵심 결론 5줄**

1. **"X·인스타 실시간을 합법으로 다 받는 것"은 불가능하다.** X는 2026-02-06부터 종량제(Pay-per-Use)로 바뀌어 **공식 계정 지정 구독(Activity API webhook, 게시물 1건 $0.005)** 으로 공식 실시간 감시는 합법적으로 가능하지만, **Instagram은 타인 계정의 게시물·라이브를 실시간으로 받는 공식 API가 없다**(Business Discovery 폴링만 가능, 라이브는 본인 계정용 `live_media`뿐). 그래서 IG·Weverse·인스타 라이브는 **"반자동 팁 큐(제보 URL → 즉시 번역·검증·발행)"** 로 설계해야 한다.
2. **정면 경쟁자는 BIASMATE(biasmate.com)다.** "From Korea · LIVE Radar · Official source evidence · 번역 뉴스 아카이브 · 293 아티스트"로 우리 콘셉트와 거의 같다. 다만 지금은 **넓고 얇다**(빈 화면 다수, 영어 중심 요약, 푸시 채널 불명, SNS 팔로워 0) → FirstK의 빈틈은 **속도(분 단위) × 다국어 동시 발행 × 출처 스냅샷·검증 등급 × 알림 우선(Telegram 즉시 푸시) × 1~2그룹 집중 심도**다.
3. **"실수·오차 0"은 문장 그대로는 보장 불가하지만, "검증되지 않은 것은 절대 발행하지 않는다"는 게이트로 구현 가능하다.** 원문 스냅샷·출처 URL·KST 원시 시각 고정 → 고유명사 글로서리(Entity Lock) → 번역(구조화 JSON) → 결정론적 체크(숫자/날짜/시간/이름/부정어) → 역번역 LLM 검증 → 등급 라우팅(CONFIRMED / REPORTED / UNCONFIRMED / RUMOR 격리) → 미달 시 자동 보류.
4. **MVP 월 비용은 실질 $6~$15 수준에서 시작 가능하다.** Cloudflare Pages+Workers+D1 무료 티어, 번역은 Claude Haiku 5.5($0.10/$0.50 per 1M tokens, 4개 언어·40건/일 기준 월 약 $1.6), X Activity API(공식 계정 10개 기준 월 약 $3~$4.5), Telegram 무료, Resend 무료(3,000통/월). 유료로 올릴 만한 항목은 Workers Paid $5(CPU 10ms 한도 해제) 뿐.
5. **수익화는 X API와 충돌한다.** X 개발자 계약은 종량제를 "취미·초기 프로토타입·제한된 이용자"용으로 규정하고, 광고 등 수익화 서비스는 Enterprise 대상으로 본다. → **수익화 단계에서는 X 의존을 낮추고(뉴스 RSS·YouTube·공식 발표·임베드 중심) X는 보조 소스로** 두는 로드맵이 안전하다. 초기 수익화 후보: 제휴 링크(Weverse Shop/Ktown4u), 프리미엄 즉시 알림, 뉴스레터 스폰서.

**사용자가 결정해야 할 3가지** (자세한 항목은 §5.4)
1. **첫 1~2그룹** — 누구를 최우선으로 할지(공식 X/YouTube/Weverse 계정 목록 확정의 기준).
2. **언어 범위** — 영어만 vs 영어+스페인어+일본어+인도네시아어 4개 동시(비용 차이는 월 약 $1.2 수준, 차별화 효과 큼).
3. **알림 채널 + 월 유료 예산 상한** — Telegram 즉시 푸시 포함 여부, X 개발자 계정 개설·유료 크레딧 결제 승인(월 상한 예: $15), IG/Weverse 라이브를 "반자동 제보 큐"로 운영하는 데 동의하는지.

---

## 1. 기존 해외 K-팝 실시간 소식·일정 서비스 분석

### 1.1 지형 한눈에

- **축 1(속도)**: X 팬 번역 계정(초 단위) > Soompi/Koreaboo 등 기사(수십 분~수 시간) > BIASMATE/BiasList 요약(수십 분~수 시간) > KProfiles/dbkpop(사실 DB, 뉴스 아님).
- **축 2(폭)**: BIASMATE(293 아티스트) > Soompi/Koreaboo(전체 산업) > BiasList(전체, 편집 중심) > 앱(블립→THE K-POP, 위버스: 자사 아티스트만).
- **축 3(언어)**: 위버스(공식 자동번역, 앱 내부) · THE K-POP(11개 언어 UI, 일정·공지 번역) · BIASMATE(사이트 일부 언어 라우트) ≫ 그 외 대부분 영어 단일.
- **비어 있는 칸**: "**한국에서 먼저 나온 것을, 분 단위로, 여러 언어로 동시에, 검증 근거와 함께, 가입 없이 푸시로**" — 이 칸을 노린다.

### 1.2 비교표 A — 기존 서비스 (2026-12-30 확인)

| 서비스 | 무엇을 하는가 / 현재 상태 | 강점 | 실시간성 | 다국어 | 오역·루머 리스크 | 수익화 | 우리가 파고들 빈틈 |
|---|---|---|---|---|---|---|---|
| **Soompi** (soompi.com) | 영어권 최대 K-pop 뉴스·커뮤니티. 운영 중. RSS 실측 60건(12/28~12/30). Semrush 2026-11: 월 5.28M 방문, 미국 32.4%·인도 20.3%·싱가포르 7.07%, 이탈률 70.9%. | 브랜드·SEO·기사 아카이브(키워드 "kpop news" 3위, 월 검색량 14,800). | 기사 단위(한국 보도 후 수십 분~수 시간). 사람 편집자. | 영어만. | 한국 매체 재가공·자극적 제목, 열애 "scoop" 등 루머성 기사 혼재(사이트 성격상 상시 리스크). | 광고(디스플레이). | KST 원문 공개 직후의 "전보(wire) 속도" 없음, 항목별 출처 스냅샷·신뢰 등급 없음, 아티스트별 즉시 알림 없음, 비영어 없음. |
| **Koreaboo** (koreaboo.com) | 영어 K-pop 뉴스·버즈. 운영 중. RSS 실측 10건(12/30). Semrush 2026-11: 월 5.13M 방문(전월 -19%), 미국 33.56%·싱가포르 14.5%. | 소셜 바이럴·속보성 제목. | 기사 단위. | 영어만. | 오역·과장·루머로 신뢰도 논란이 있는 유형의 매체(공개 비판 다수 — 정량 자료 ○). | 광고. | "오역 없는 번역"이라는 신뢰 축이 우리의 정면 무기. |
| **allkpop** (allkpop.com) | 영어 K-pop 뉴스. Semrush 2026-11 월 3.07M 방문(경쟁사 목록 기준). RSS 403(Cloudflare) — 피드 수집 불가. | 규모·속보. | 기사 단위. | 영어만. | 자극적 제목·루머성 보도 빈번(정성 관찰). | 광고. | (동일) |
| **KProfiles** (kprofiles.com) | 2016년 시작한 프로필·위키+포럼. 2026-12-30 기준 최신 글 갱신 중. RSS 403. | 프로필·컴백 목록 방대, 수백 명 기여자, 일부 기획사 협업 주장(사이트 About). | 뉴스 아님(갱신형 DB). | 영어. | 팬 편집 → 오류 가능(사이트도 "정정 제보" 요청). | 광고. | 프로필 "사실"은 우리 글로서리(Entity Lock)의 참고 소스로 쓰되, 속보는 아님. 라이선스 확인 후 이용. |
| **Kpopmap** (kpopmap.com) | "Global Hallyu Online Media": 뉴스·리스트·투표·캐스팅. 운영 중. 트래픽 추정 충돌(HypeStat 월 379K vs websites-traffic 월 2.1M → ○ 미확인). RSS 경로는 HTML 반환. | 리스트·위클리 랭킹·캐스팅. | 기사 단위. | 영어(자체 표기 "Global"). | 리스트 중심, 오역 가능. | 광고·캐스팅. | 속보·검증·알림 없음. |
| **dbkpop** (dbkpop.com) | 아이돌·그룹 DB(표), 캘린더, 워들, 포럼. 2026-12-04 "Online" 확인(3자 디렉터리). | 표 형태 DB, who-is-who 뮤직비디오. | 뉴스 아님. | 영어. | 커뮤니티 제보. | 불명(○). | 팬사이트형 자료실 — 경쟁 상대 아님, 참고 소스. |
| **블립 → THE K-POP** (앱) | 2020년 스페이스오디티 출시. 2026-05 빅크 인수, **2026-11 "THE K-POP"으로 개명**(앱 6.2.26, 12/28 업데이트). 앱스토어 4M+ 다운로드, 500+ 아티스트(스토어 표기; 나무위키는 130여 팀으로 표기 → 불일치). | 일정 알림(10분 전), 스케줄·공지 자동번역(개발사 답변·PM 이력), "트렌드" 탭(뉴스·X·유튜브·더쿠·인스티즈 모음), 11개 언어 UI. | 일정 알림·집계형. | 강함(UI 11개 언어, 스케줄·공지 번역). | 원문 자동번역 → 뉘앙스·고유명사 오류 가능. | 앱 재화(젬)·마켓·멤버십·서포트. | 앱 설치·로그인 필요, 스케줄 중심, "한국 선공개 → 다국어 푸시"의 실시간 번역 전보는 아님. |
| **Weverse / Weverse Magazine** | 하이브 공식 플랫폼. 아티스트 포스트 자동번역(2024-05 앱 2.17.0~), Weverse AI 베타(2026-08), 회원 전용 LIVE·DM. Weverse Magazine은 자체 기사(2026-12-30 갱신 확인). | 공식 1차 정보, 독점, 자동번역. | 공식 포스트 올라오는 즉시(앱 안). | 다국어 자동번역(앱 내). | 기계번역 뉘앙스 손실(자사 매거진도 "machine translation" 인정). | 멤버십·젤리·샵. | **약관상 콘텐츠 무단 복제·인터넷 게시·제3자 제공 금지**(약관 제8조) → 재배포 불가. 타 기획사·비위버스 아티스트 없음. 우리도 위버스 원문을 퍼오지 않고 공식 X/유튜브/보도자료로 받아야. |
| **X 팬 번역 계정 생태계** | 팬덤별·언어별 자원봉사 번역 계정. 가장 빠름. (계정 수·팔로워 정량 ○ 미확인 — X API 없이 실측 불가) | 초 단위 속도, 팬덤 신뢰. | 최상. | 팬덤별 언어 파편화. | 출처·정정 부재, 오역·과장·루머 확산 위험 큼. | X 구독·광고 수익, 후원. | "교차 팬덤·다국어·검증·시각 고정"을 한 곳에서 제공하는 레이어가 비어 있음. |

### 1.3 비교표 B — 2026년 신규 직접 경쟁 4곳 (2026-12-30 직접 접속 확인)

| 서비스 | 무엇을 하는가 (실제 확인 내용) | 강점 | 실시간성 | 다국어 | 오역·루머 리스크 | 수익화 | 우리가 파고들 빈틈 |
|---|---|---|---|---|---|---|---|
| **BIASMATE** (biasmate.com) — 최우선 정면 경쟁자 | "Your K-pop companion, from Korea." 293 아티스트(걸그룹 106·보이그룹 93·솔로 52·혼성 2·밴드 14·기타 26). 탭: **LIVE Radar · Releases & Schedules · Official Behind · Concerts & Tickets**. 뉴스 아카이브: 한국 매체(스타뉴스·톱스타뉴스·스포츠경향 등)를 "BIASMATE EDITORIAL SUMMARY"로 번역·요약(예: `Published Dec 30, 2026 Source 스타뉴스`, "원문 기사를 재현하지 않고 공개된 출처 사실로 작성" 문구). **팬 카드 PNG 생성(가입 불필요)**. 알림 설정·지역·베뉴 가이드. 팬 제보(공개 행사·포토콜·공항) + 확인 투표. 약관 시행 2026-08-26. Threads `@biasmate.official` 팔로워 0(2026-12-30 확인). | 기능 범위가 넓고 "Official source evidence"를 표방. 한국 기반. UI 라우트 `/ko`, `/ja`, `?lang=es` 존재. | 주장은 "실시간 레이더"이나 **자동 수집 증거는 미확인**. 관찰상 빈 상태 다수("No fan updates yet", "No public appearances…"). 뉴스는 요약 수준. | 사이트 UI 일부 다국어(ko/ja/es 라우트 확인). 뉴스 번역 콘텐츠의 다국어 버전은 ○ 미확인(영어 요약만 확인). | 출처 표기 양호하나 **원문 링크·1차 문서 스냅샷·검증 등급 표기는 본문에서 확인 안 됨**. | ○ 미확인(결제·광고·제휴 여부 페이지상 미확인). | ① **속도**: "발행 시각(KST) + 현지 시각"을 분 단위로 먼저. ② **다국어 동시 발행**(같은 항목을 EN·ES·JA·ID로). ③ **검증 등급 공개 라벨 + 정정 로그**. ④ **알림 우선**(Telegram 즉시 푸시, 가입 없음). ⑤ **1~2그룹 집중 심도**. ⑥ 293팀 얕게 → 우리는 "이 그룹은 빠짐없이" 만든다. |
| **BiasList** (biaslist.co) | 독립 K-pop 출판물. 설립자 Zaza Jabbar(토론토), ISSN 3111-6191. "Verified by The Desk" 배지, 기사(12/28~30 활발), Releases 캘린더, 그룹 페이지, 서울 가이드, "BiasList On Air" 에피소드. **Editorial Standards 페이지**에서 AI 보조 허용하되 창립자 최종 사람 승인, 루머 구분, 출처/필링 표기 원칙 공개. | 편집 신뢰 체계(이 부분은 우리보다 성숙). | 기사 단위(사람 검수 병목). | 영어. | 낮은 편(원칙 공개). | ○ 미확인(후원·광고 미확인). | 속도·자동화·다국어·아티스트별 알림이 없다. 우리는 "사람 편집 품질"을 자동 QA 게이트로 근사한다. |
| **BiasDrops** (biasdrops.com) | K-pop 앨범·응원봉 **재입고 알림**. Weverse Shop·Ktown4u 모니터(항목 1,057개, 매장 2/4, "15분마다 체크", "last sweep 3 min ago"). 아티스트 1명 무료 감시, 푸시+이메일, 구매 링크. | 실용 유틸, 명확한 가치, 제휴 모델 시사. | 재고 플립 단위. | 영어. | 스토어 실제 상태만 표기(자체 문구). | ○ 미확인(추정: 제휴). | 뉴스·번역과 직접 겹침 없음 → **경쟁이 아니라 잠재 제휴/레퍼런스**(우리 수익화 2단계: 공식몰 제휴 링크). |
| **KpopSync** (kpopsync.com) | 컴백 트래커 + 팬 커뮤니티 + 퀴즈·경품("10,000+ fans" 자체 표기), 500+ 컴백, 아이돌 DB. | 커뮤니티·게이미피케이션. | 캘린더형(실시간 아님). | 영어. | 커뮤니티 제보. | 유료 멤버십·게임(자체 문구). | 속보 번역·검증과 무관. 직접 경쟁 아님. |

> 참고: KpopBase(k-pop-base.com)는 개인 비상업 K-pop 백과(영어·중국어)로, 뉴스 속보 경쟁은 아니다(About 2026-11-30).

### 1.4 BIASMATE 정면 분석 — 무엇이 강하고, 어디가 비었나

**관찰된 강점 (2026-12-30 직접 열람)**
- 범위: 293 아티스트 허브, 컴백/일정 캘린더, 라이브 레이더, 콘서트·티켓, 베뉴 가이드, 팬 카드 생성기, 팬 제보+확인 투표.
- 뉴스: 기사마다 "Published 날짜 · Source 매체명 · BIASMATE EDITORIAL SUMMARY"를 붙이고 "원문을 재현하지 않았다"고 명시 → **저작권 리스크를 줄이는 정석**(우리도 같은 원칙 채택).
- 일정: "공식 발표 근거(original source evidence)"·"공개 장소만 표시(사적 장소는 생략)" 같은 안전 문구를 이미 넣음.

**관찰된 빈틈 (전부 직접 열람 근거)**
1. **빈 화면**: `/radar` — "No fan updates yet", "Checking live status". G-DRAGON 허브 — "No public appearances have been confirmed yet", "Profile 80% complete". 범위를 넓힌 만큼 깊이가 얇다.
2. **뉴스가 '요약' 중심**: 요약문은 잘 써 있으나, 본문에서 **원문 링크·원문 스냅샷·문장별 출처·검증 등급 표기**는 확인되지 않음. "오차 없는 번역"을 확인할 수단이 독자에게 없다.
3. **다국어**: 사이트 라우트는 ko/ja/es가 있으나, 뉴스 아카이브 문구는 "translated and kept by date"로 **영어 번역 중심**. 비영어 팬이 같은 속도로 받는 구조인지는 ○ 미확인(약함).
4. **알림 채널**: "alert settings"는 있으나 외부 채널(Telegram/디스코드/X/이메일) 푸시의 실체는 ○ 미확인. Threads 공식 계정 팔로워 0(12/02 첫 글) → 아직 초기 단계.
5. **실시간 자동 수집 증거 없음**: X/Instagram/YouTube 자동 감시·웹훅 흔적은 사이트에서 확인되지 않음(○). "LIVE Radar"라는 이름과 달리 데이터가 비어 있는 경우가 많음.

**FirstK 차별화 6줄 (BIASMATE 대비)**
| # | FirstK 차별점 | BIASMATE 대비 |
|---|---|---|
| 1 | **"KST 원시 시각 + 4개 시간대 병기"를 모든 항목에 기본 표시** | 있음/없음 ○, 확인 안 됨 |
| 2 | **항목마다 출처 등급(CONFIRMED/REPORTED/UNCONFIRMED/RUMOR) + 원문 스냅샷 링크 + 수정 이력** | 요약+매체명까지, 스냅샷·등급·정정 이력은 확인 안 됨 |
| 3 | **같은 항목을 EN·ES·JA·ID로 동시 발행**(비용 월 $1~2) | 영어 중심(비영어 ○) |
| 4 | **가입 없이 Telegram 즉시 푸시**(그룹별·멤버별 구독 명령) | 알림 채널 ○ |
| 5 | **1~2그룹 집중 — "이 그룹은 빠짐없이"**(컴백 D-day 타임라인·라이브 시작 알림) | 293팀 넓게, 허브 다수 빈 상태 |
| 6 | **라이브(인스타 라이브·위버스 라이브 포함) 시작 알림을 '반자동 제보 큐'로 커버** — 공식 API로 불가한 영역을 운영 프로세스로 푼다 | 팬 제보는 있으나 라이브 시작 알림 구조 ○ |

---

## 2. X · Instagram · 한국 선공개 소스 실시간 수집 현실 및 약관 검증

### 2.1 X (Twitter) API — 2026년 현실

#### 2.1.1 요금 구조: 2026-02-06부터 **종량제(Pay-Per-Use)** 로 전환, 월 구독은 폐지
- X 공식 changelog(2026-02-06): "Launch of X API Pay-Per-Use pricing … no fixed subscription fees and no monthly object caps". ✅ (미러: [xdevplatform/docs changelog.mdx](https://github.com/xdevplatform/docs/blob/main/changelog.mdx))
- 현재 문서상 판매 플랜은 **Pay-Per-Use + Enterprise** 뿐. Free·Basic·Pro는 문서에서 사라짐 ✅ ([X API pricing 문서 원문 미러](https://raw.githubusercontent.com/xdevplatform/docs/main/x-api/getting-started/pricing.mdx), [ProgramCode 2026-11 "Free tier 없음"](https://programcode.net/pricing/x-api), [Sift 2026-09-07 확인](https://siftmybookmarks.com/reference/x-api-pay-per-use))
- ◐ 단, 2026-02 런치 노트에는 "Basic and Pro remain available"이라고 적혀 있어 **기존 구독자 잔존** 가능. 신규 프로젝트는 종량제만 가능하다고 보면 됨 ([ClimbX 2026-10](https://climbx.so/blog/x-api-limits)).

#### 2.1.2 단가표 (2026-12-30, X 공식 pricing 문서 원문) ✅ [링크](https://raw.githubusercontent.com/xdevplatform/docs/main/x-api/getting-started/pricing.mdx)

| 리소스 | 단가 |
|---|---|
| **Posts: Read** | **$0.005 / 건** ($5 / 1,000건) |
| User: Read | $0.010 / 건 |
| Following/Followers Read, DM Event Read | $0.010 / 건 |
| List / Space / Community / Note / Media Read | $0.005 / 건 |
| Like / Mute / Block / Owned Read(내 계정 데이터 12개 엔드포인트) | $0.001 / 건 |
| **Post: Create**(게시) | $0.015 / 요청 ($15 / 1,000건) |
| **Post: Create (URL 포함)** | **$0.200 / 요청** (URL 없는 글의 13.3배) |
| Post: Create (summoned reply) | $0.010 / 요청 |
| DM Interaction / User Interaction Create | $0.015 / 요청 |

- **월 상한**: 종량제는 **월 3,000,000 Post reads** 까지. 초과는 Enterprise. ($15,000 상당) ✅
- **중복 제거**: 같은 리소스는 **UTC 하루(24h) 창 안에서 1회만 과금**(soft guarantee — 장애 시 예외 가능). ✅
- **신규 유료 전환 혜택**: 첫 카드 등록+첫 충전 시 무료 크레딧 **$20**, 첫 자동충전 매칭 **최대 $50**. ✅
- **지출 한도(spending limit)**: 사이클당 최대 지출 설정 가능, 도달 시 차단. **자동충전**: 5분에 최대 1회, 잔액 0/음수면 중지. ✅
- **xAI 크레딧 환급**: 누적 지출 $200~$499 10%, $500~$999 15%, $1,000+ 20% (그 미만 0%). ✅
- 과거 정액제(참고): Basic $200/월·15,000 posts, Pro $5,000/월·1,000,000 posts (문서 아카이브 기준) ◐ ([imisofts 2026-10/12 확인](https://imisofts.com/blog/x-api-pricing/), [DeepWiki](https://deepwiki.com/xdevplatform/docs/3.2-access-tiers-and-pricing))

#### 2.1.3 실시간 수집 수단 — **공식 계정 지정이 가능하다** (이번 조사 최대 발견)

**(A) X Activity API — 사용자 ID별 이벤트 웹훅 (종량제 사용 가능)** ◐ (X 문서 미러 [Activity API intro](https://x-preview.mintlify.app/x-api/activity/introduction), [event pricing](https://x-preview.mintlify.app/x-api/activity/event-pricing); 교차 확인 [TweetStream 2026-12-21](https://tweetstream.io/blog/twitter-webhook-api), [ScheduleSocialMedia 2026-06-04](https://schedulesocialmedia.com/api-changes/x-api-activity-post-create-delete-events-2026-06/))
- `post.create`·`post.delete` 이벤트가 **2026-06-04 추가**. **공개 계정이면 그 계정의 OAuth 없이 `user_id` 구독만으로** 해당 계정이 글을 쓸 때 웹훅이 온다(보호 계정은 제외). → **우리가 원하는 "공식 계정이 글 올리면 즉시" 그 자체.**
- 전달: 웹훅 또는 지속 HTTP 스트림 `GET /2/activity/stream`.
- 종량제 구독 한도: **셀프서브 최대 1,500개 구독**(Enterprise 75,000, Partner 150,000).
- 과금: `post.create` $0.005/이벤트, `post.delete` 무료, `profile.update.*` $0.005, `follow.*` $0.01, `broadcast.start`/`broadcast.end` $0.005(아래 2.1.4), `spaces.start/end` $0.005, `trends.new`/`news.new` $0.005.
- "종량제 사용자에게만 이벤트당 과금. 크레딧 소진 시 전달 중단" ◐.

**(B) Filtered Stream — 키워드/규칙 기반 실시간** ◐ ([X-Autopilot 2026-10-19 문서 독해](https://xautopilot.app/blog/x-api-stream), [Ayewatch 2026-12-03](https://ayewatch.ai/blog/x-api-filtered-stream-vs-ayewatch))
- 종량제에서 열린 스트리밍은 `GET /2/tweets/search/stream` 하나: **규칙 1,000개, 규칙당 1,024자, 연결 1개**, P99 지연 약 **4~5초**.
- 전달된 고유 포스트는 $0.005 (UTC 일 단위 중복 제거). **상한 3,000,000/월.**
- **필터드 스트림 웹훅은 Enterprise 전용.**
- **위험**: 그룹명 키워드 규칙은 팬 트윗까지 쓸어 담는다(예: 대형 그룹은 하루 수천~수만 건 → 하루 1,000건이면 월 $150). **공식 계정만 정밀 구독하는 Activity API보다 훨씬 비싸고 시끄럽다.**
- ◐ **과금 이상 사례 보고**(미해결): 2026-10-06 한 개발자가 스트림으로 270건 수신했는데 14,204건 과금됐다고 공개 보고(X 직원이 사용량 검토 착수, 결과 미확인). → **우리 쪽 수신 건수 원장(ledger)을 직접 남기고 `/2/usage/tweets`와 매일 대조**해야 한다. ([X-Autopilot 2026-10-19](https://xautopilot.app/blog/x-api-stream), [usage 2026-11-09](https://xautopilot.app/blog/x-api-usage))

**(C) 레이트리밋(참고, 3자 요약)**: 사용자당 15분에 100포스트, 앱당 24시간에 10,000포스트 ◐ ([ProgramCode 2026-11-10](https://programcode.net/pricing/x-api), confidence medium).

**(D) 라이브 방송 이벤트**: Activity API에 `broadcast.start` / `broadcast.end` 이벤트 존재($0.005). X 자체 라이브(오디오/영상 스페이스 포함 여부는 ○ 미확인)를 감지할 수 있는 공식 경로 ◐.

#### 2.1.4 약관 — **번역 사이트가 반드시 지켜야 할 것** (전부 1차 문서 원문 ✅)

X Developer Agreement (Last Updated **2026-04-27**) [원문](https://raw.githubusercontent.com/xdevplatform/docs/main/developer-terms/agreement.mdx):
- **II.A**: X Content를 서비스에 통합해 **표시**할 수 있는 라이선스. **"Modify X Content only to format it for display"** — 표시 형식 외의 변형은 라이선스 밖.
- **III.A(d)**: 재배포·양도·파생물 제작 금지(명시 허용 제외).
- **III.A(k)**: X API/X Content로 **파운데이션·프론티어 모델 학습·파인튜닝 금지** → 번역 프롬프트에 X 원문을 넣는 것은 "번역 목적 사용"이므로 별개지만, **수집 데이터를 모델 학습에 절대 쓰지 말 것**을 코드로 막는다.
- **III.A(l)**: X Content를 이용해 X 밖에서 광고 타게팅 금지.
- **III.B / III.L / III.M**: 종량제는 **취미·상업 프로토타이핑·초기 개발·제한된 이용자**용. 이를 넘는 상업 이용은 **Enterprise** 대상. "non-commercial" 지정 서비스는 광고 등 Commercial Use 금지.
- **IV.B (Removals)**: X Content가 삭제·비공개·정지되면 **가능한 빨리, 늦어도 X 또는 이용자의 서면 요청 후 24시간 내** 삭제/수정.
- **I.K**: X Content를 **iframe 등에 임베드 금지** (아래 주의 참조).
- **II.G**: X Content는 업계 표준 수준으로 안전하게 보관.

X Developer Policy [원문](https://raw.githubusercontent.com/xdevplatform/docs/main/developer-terms/policy.mdx):
- **Public display of Posts**: 표시하는 X Content의 **무결성 유지**. [X for Websites](https://help.x.com/en/x-for-websites-ads-info-and-privacy)를 쓰지 않으면 **X API로 가장 최신 버전을 가져와 표시**해야 하며, API에서 사라지면 **가능한 빨리, 최대 24시간 내 제거**.
- **Content redistribution**: 제3자에게 제공할 수 있는 것은 원칙적으로 **Post ID/User ID만**. 하이드레이티드 콘텐츠는 비자동 수단으로 1인·1일 50,000 객체까지, 공개 게시(블로그·GitHub 첨부) 금지. 30일 내 1,500,000 ID 초과 배포 금지.
- **임베드/표시 일일 노출 1,000만 초과 시 X에 연락**.
- (Developer Policy §Public display) X for Websites 사용 시 쿠키 고지·동의 요건.

X Display Requirements [원문(미러)](https://github.com/xdevplatform/docs/blob/main/developer-terms/display-requirements.mdx):
- **"Display real, unmodified posts from real accounts."**
- **"The post text must be displayed … and may not be altered or modified."**
- 작성자 **아바타·표시 이름·@username(‘@’ 포함) 표시 + 프로필 링크**, 타임스탬프+permalink, 액션 아이콘 또는 **"View on X"**, **X 로고** 표시. **공식 임베드(embedded posts/timelines) 권장**.
- "Use X content to promote any product or service … without explicit permission" 금지.

**→ 번역 표시에 대한 결론 (설계 제약)**
1. **X 원문을 번역문으로 "치환"하면 안 된다.** 원문은 수정 없이 그대로(가장 안전한 방법: X 공식 임베드 위젯) 보여주고, **번역문은 그 아래 "FirstK Translation(비공식 번역)"이라는 별도 레이어**로 붙인다.
2. Agreement I.K의 iframe 금지 문구와 공식 임베드 권장이 충돌해 보이지만, Policy는 "X for Websites(공식 임베드)" 사용을 명시적으로 허용 경로로 둔다 → **직접 iframe 끼워넣기 금지, 공식 embed 위젯만 사용**.
3. **24시간 내 삭제 반영**: `post.delete` 이벤트(무료)를 구독해 자동 비공개 처리 + 삭제 요청 접수 창구 운영.
4. **재배포 금지**: 우리 DB의 X 원문은 "표시용 캐시"이며, API/데이터셋으로 제3자 제공하지 않는다.
5. **수익화 시 X 의존 축소**(III.L/M): 광고·유료구독을 붙이는 순간 X API 종량제 사용 범위가 흔들린다 → 수익화 버전은 X를 "임베드+보조 소스"로만.

#### 2.1.5 비공식 스크래핑·비공식 API 리스크 (X)
- X ToS(2026-10-09 시행본; 2027-01-17 시행 예정본 동일 취지): **"access or search … by any means (automated or otherwise) other than through our currently available, published interfaces"** 금지, 괄호 주석 **"crawling or scraping the Services in any form, for any purpose without our prior written consent is expressly prohibited"** ◐ ([twtdata 2026-12-25 인용](https://twtdata.com/is-it-legal-to-export-twitter-followers/), [NY AG 제출 X ToS(2026-10-01)](https://ag.ny.gov/sites/default/files/social-media-policy-report/2026-q1q2-x-corp-policy-1.pdf), [TOSTracker](https://tostracker.app/document/twitter))
- 2027-01-17 시행 예정 약관에 **위반 시 손해배상 예정액: 24시간 내 1,000,000 포스트 초과 요청/열람 시 $15,000 / 1,000,000건** 조항이 새로 들어옴 ◐ ([TOSTracker 캡처](https://tostracker.app/document/twitter)). **→ 비공식 스크래퍼·로그인 세션 자동화는 절대 금지.**
- 계정 정지: 로그인 세션 자동화·매크로는 X Automation Rules/플랫폼 조작으로 계정 정지 대상. ○ 구체 제재 통계는 미확인.
- 서드파티 스크래핑 대행(twitterapi.io 등)은 2026-12-19 서비스 종료 공지가 검색 상단에 반복 노출됨 — **비공식 경로의 생존성 자체가 불안정**함을 보여줌 ◐ ([예](https://twitterapi.io/blog/x-api-news)).

### 2.2 Instagram — 2026년 현실

#### 2.2.1 공식 API로 "타인 공개 계정"에게서 얻을 수 있는 것 ✅ (Meta 문서 직접 열람)
- **Business Discovery** ([Meta 문서](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login/business-discovery)): 내 앱 사용자(전문 계정)의 ID로 **다른 Business/Creator 계정의 사용자명을 지정해** 기본 메타데이터(followers_count, media_count)와 `media` 엣지(캡션·permalink·thumbnail·timestamp, like/comments/view counts)를 조회.
  - 한계: **프로페셔널 계정만**. 연령 제한 계정 데이터 없음. 반환된 media ID로 단건 GET 불가(권한 부족).
  - `media_url`은 **저작권/라이선스 오디오가 있는 영상·다운로드 차단 릴스에서 생략**(2026-07-30~). → 썸네일·permalink로 폴백.
  - **스토리는 없음. 라이브도 없음.**
  - 요건: Instagram API with **Facebook Login 또는 Unified Login**(Instagram Login 단독은 Business Discovery 불가 ◐ [Adeli 2026-11-02](https://www.tryadeli.com/blog/instagram-business-discovery-api)), 권한 `instagram_basic`+`instagram_manage_insights`+`pages_read_engagement`, 내 IG 전문 계정, **남의 계정을 위한 Advanced Access는 App Review + 비즈니스 인증 필요** ◐ ([apiforagents 2026-12-15](https://apiforagents.dev/guides/instagram-api-for-public-data), [FetchLayer 2026-09-17](https://fetchlayer.dev/blog/instagram-business-discovery-api-limits)).
  - 레이트리밋: **Business Discovery·Hashtag Search는 Platform Rate Limit = 1시간에 200 × 앱 일일활성사용자 호출** ✅ ([Meta Rate Limits](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/)). 사용자 1명 앱이면 시간당 200회.
  - **실시간이 아니다**: 폴링만 가능. 하루 1,000건 캡션 확인도 가능하지만, "게시 즉시" 감지에는 폴링 간격만큼 지연이 생긴다.
- **IG Live**: `/live_media`는 **내 앱 사용자(권한을 준 그 계정)의 방송**만, **방송 중일 때만** 반환 ✅ ([IG User Live Media](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/live_media/), [easycoexistence 2026-12-11](https://easycoexistence.com/docs/live-video-apis)). 웹훅 `live_comments`·`comments`도 **앱이 구독(subscribed_apps)한 전문 계정**에만 온다 ✅ ([Webhooks setup](https://developers.facebook.com/documentation/instagram-platform/webhooks/setup)). **→ 타인(아이돌)의 라이브 시작을 감지하는 공식 방법은 없다.**
- 종합: **인스타 게시물 = 폴링(지연·전문계정 한정), 인스타 라이브 = 공식 API 불가(수동·제보만).**

#### 2.2.2 약관·법적 리스크
- Instagram Terms of Use(2026-08-15 버전 확인): "**자동화된 방법으로 정보를 수집하는 것**을 Meta의 명시적 허가 없이" 금지. 로그인 상태 여부와 무관 ✅/◐ ([Berkman Transparency Hub 2026-08-15](https://hub.transparency.berkmancenter.org/policy_index/Instagram/Terms%20of%20Service?date=08%2F15%2F2026), [Meta AB 587 H1 2026 보고서](https://oag.ca.gov/sites/default/files/Meta%20California%20AB%20587%20Terms%20of%20Service%20Report%20-%20H1%202026.pdf/Meta%20California%20AB%20587%20Terms%20of%20Service%20Report%20-%20H1%202026.pdf))
- Meta ToS(2025-01-01 시행): "자동화된 수단으로 데이터에 접근·수집 금지 … **로그인 중이든 아니든**" — 2024년 Bright Data 판결 이후 **로그아웃 수집까지 문구 확장** ◐ ([aisocialmedianow 2026-09-08](https://www.aisocialmedianow.com/blog/is-scraping-social-media-legal)).
- Meta **Automated Data Collection Terms**(2024-10-07 시행): "약관에 동의한 것만으로는 자동 수집 허가가 아니다" ◐ (같은 기사).
- `instagram.com/robots.txt`: 자동 수집은 원칙 금지, 명시 서면 허가 필요 ◐.
- 판례: **Meta v. Bright Data**(N.D. Cal. 2024-01-23) — 로그아웃 상태 공개 데이터 스크래핑은 계약 위반 아님; Meta는 2024-02-23 나머지 청구 취하·항소권 포기 ◐ ([명령문](https://docs.justia.com/cases/federal/district-courts/california/candce/3:2023cv00077/406956/181), [TechCrunch](https://techcrunch.com/2024/02/26/meta-drops-lawsuit-against-web-scraping-firm-bright-data-that-sold-millions-of-instagram-records/)). **그러나** ① 약관은 그 이후 문구를 고쳤고, ② 로그인 세션을 쓰는 자동화는 계약 위반이 확실하며 계정 정지 위험, ③ 사용자는 "서비스 약관 위반 엄격 금지"를 고정 규칙으로 두고 있음 → **우리 정책: 인스타 스크래핑/비공식 API 0%.**

#### 2.2.3 IG 라이브·포스트를 커버하는 합법적 방법 (제안)
1. **공식 게시물**: Business Discovery 폴링을 ① 아티스트 계정이 프로페셔널인지 확인된 경우에만 보조로 사용(5~15분 간격), ② 실패/개인계정이면 ③으로.
2. **반자동 팁 큐(핵심)**: 팬·운영자가 **URL/스크린샷/캡션 텍스트를 붙여넣으면** → 자동 번역·구조화 → 운영자(또는 검증된 제보자 2인 확인) → 즉시 발행·푸시. 목표 지연: 제보 후 **3분 내**.
3. **"인스타 라이브 시작" 알림**: 공식 API 불가 → ① 팬 제보(라이브 링크 공유) ② 운영자 모니터링(폰 알림)을 "LIVE NOW(제보 확인)" 라벨로 발행. **오탐 방지: 링크 열림 확인 전에는 '제보됨' 상태로만.**

### 2.3 한국 선공개 소스 — 이번 조사에서 직접 실측한 피드 목록 (2026-12-30 22:00~22:40 KST, curl/python) ✅

| 소스 | URL | 응답 | 실측 내용 | 판정 |
|---|---|---|---|---|
| 연합뉴스 연예 RSS | `https://www.yna.co.kr/rss/entertainment.xml` | 200 XML, 101KB | 120건, 최신 **12-30 21:20 KST**, 최고(最古) 12-24 | **주력** (속보·최신성 최상) |
| 일간스포츠 RSS | `https://isplus.com/rss` | 200 XML, 143KB | 100건(최신 제목 "이서진…2026 SBS 연예대상"), `pubDate` 필드 없음 → `dc:date` 파싱 필요 | **사용** |
| 동아일보 연예 RSS | `https://rss.donga.com/entertainment.xml` | 200 XML, 89KB | 50건, 최신 12-30 17:03 KST | **사용** |
| SBS 연예 RSS | `https://news.sbs.co.kr/news/SectionRssFeed.do?sectionId=14` | 200 XML, 243KB | 29건, 최신 12-30 14:23(슈퍼주니어 예성 표창 — BIASMATE 동일 기사) | **사용** (sectionId=14가 연예. 07은 사회성 기사 섞임) |
| Soompi RSS(영어) | `https://www.soompi.com/feed` | 200 RSS, 137KB | 60건, 12-28~12-30 | **사용**(영문 교차 확인용) |
| Koreaboo RSS(영어) | `https://www.koreaboo.com/feed/` | 200 RSS, 12KB | 10건, 12-30 | **사용** |
| Google News RSS(키워드) | `https://news.google.com/rss/search?q=에스파&hl=ko&gl=KR&ceid=KR:ko` | 200 XML | 99건, 11-02~12-29(기간 변동) | **보조** (검색 범위 넓고 지연 있음) |
| Naver 뉴스 검색 API | `https://openapi.naver.com/v1/search/news.json` | —(키 필요) | 공식 문서: **하루 25,000회** 한도, 정렬 `date` 지원 | **주력 후보** — 단, 2026-12-24 공지 "NAVER API HUB 검색 API 한도·기능 변경(2027-01-25)" 본문은 JS 렌더로 ○ 미확인 → 개편 내용 재확인 필요 |
| YouTube 채널 RSS | `https://www.youtube.com/feeds/videos.xml?channel_id=<UC…>` | 200 (HYBE LABELS 채널 ID로 실측) | 최신 15건 Atom | **사용**(WebSub 푸시로 승격) |
| Google Alerts RSS | `google.com/alerts` → Deliver to: RSS | (3자 실측) | 2026-10-08 테스트: Atom 20건, 로그인 없이 200. 주기·지연은 ○ | 보조 |
| 뉴시스 연예 RSS | `https://www.newsis.com/RSS/entertainment.xml` | 200 | **2017년 기사만** (피드 방치) | **사용 불가** |
| 톱스타뉴스 RSS | `https://www.topstarnews.net/rss/allArticle.xml` | 200 | 2024년 "TEST" 글 | **사용 불가** |
| allkpop RSS | `https://www.allkpop.com/rss` | **403**(Cloudflare) | — | 사용 불가(스크래핑 금지) |
| Newsen / Star News / Dispatch / Kpopmap / KProfiles | 각 `/rss`, `/feed` | 404 또는 403 또는 HTML | — | 사용 불가 |

**YouTube 공식 푸시(WebSub)** ✅ ([Google 문서](https://developers.google.com/youtube/data/guides/push_notifications)): 채널 피드(`youtube.com/xml/feeds/videos.xml?channel_id=…`)를 `pubsubhubbub.appspot.com` 허브에 구독하면 **새 영상 업로드·제목·설명 변경을 준실시간 Atom 웹훅**으로 받는다. **무료, Data API 쿼터와 무관.** 단, 리스 갱신 필요, 중복·유실 대비 폴링 보조 필요(3자 요약 ◐ [feedhook](https://feedhook.walls.sh/youtube-websub)).

**YouTube Data API 쿼터** ✅ ([Quota Calculator, 2026-12-03 갱신](https://developers.google.com/youtube/data/determine_quota_cost)): 기본 3버킷 — **search.list 하루 100회** 별도, **videos.insert 하루 100회** 별도, 그 외 **공용 10,000 units/일**. `videos.list`·`channels.list`·`playlistItems.list` = 1 unit, `liveChatMessages.list` = 5, `captions.list` = 50. → 채널 업로드 목록은 `playlistItems.list`(1 unit)로 50건씩.

**Weverse — 재배포 금지 (약관 원문)** ✅ ([Weverse 통합약관(영문), 2026-06-01 시행](https://cdn-contents.wemember.io/public/terms-documents/latest/weverse-1:en.html)): 회원은 회사 허가 없이 콘텐츠를 **복제·별도 영상물 제작·배포·공연·전시·방송**(제8조 3(c)(1)), **인터넷 게시**(2), **제3자 제공**(3) 금지, 영리 목적 이용 금지(제8조 5(e)(4)).
→ **위버스 아티스트 포스트 원문을 옮겨 싣지 않는다.** 위버스에서 확인되더라도 "위버스에서 아티스트가 글을 올렸다(사실)" 이상을 인용하지 않고, 가능하면 같은 소식의 공식 X/유튜브/보도자료를 출처로 쓴다.

**기타**: Bubble(DearU) 등 유료 1:1 메시지는 비공개·유료 → 수집 대상 아님(공개 API 없음 ○). 팬카페(네이버/다음)도 약관상 자동 수집 불가.

### 2.4 비공식 스크래핑·비공식 API 리스크 요약

| 리스크 | 내용 | 근거 |
|---|---|---|
| 약관 위반(계약) | X ToS: 스크래핑 무단 금지(2027-01-17 시행본은 100만 건/24h 초과 시 $15,000 배상 예정액). Instagram ToU/Meta ToS: 자동 수집 금지(로그인 무관) | §2.1.5, §2.2.2 |
| 계정 정지 | 로그인 세션 자동화·매크로는 플랫폼 조작/자동화 규칙 위반 → 계정 정지. 서드파티 스크래퍼 업체의 잦은 폐업·차단 | §2.1.5 |
| 법적(저작권) | 뉴스 기사 전문 번역·재배포는 저작권 침해. **요약·짧은 인용+출처 링크**만. 위버스 콘텐츠는 약관상 인터넷 게시 금지 | Weverse 약관 |
| 사업 리스크 | 약관·가격이 수시 변경(2026년 한 해에 X API 모델 자체가 바뀜). 비공식 경로는 언제든 끊김 | X changelog |
| 신뢰 리스크 | 사용자 규칙: "서비스 약관 위반 영상 절대 금지" → 위반 시 프로젝트 자체가 규칙 위반 | 사용자 고정 규칙(USER.md) |

### 2.5 합법·안정 수집 조합 (제안)

| 채널 | 방법 | 지연(목표) | 비용 | 약관 근거 |
|---|---|---|---|---|
| X 공식 계정(아티스트·소속사·공식 미디어) | **X Activity API** `post.create`/`post.delete` 구독(계정 ID별, 1,500 구독) | **수 초~수십 초** | $0.005/건 (공식 계정 10개 × 2~3건/일 ≈ 월 $3~$4.5) | X Developer Agreement/Policy(표시 요건 준수) |
| X 공식 계정 백업 | Filtered Stream은 키워드 폭주 위험 → **사용 안 함** 또는 아티스트명 `from:` 규칙 최소화 | 4~5초 | 건당 $0.005 | 동일 |
| 유튜브 공식 채널 | **WebSub 푸시** + `playlistItems.list` 보조 폴링 | 수십 초 | 무료 | YouTube ToS/Data API |
| 한국 언론 속보 | 연합뉴스 연예·일간스포츠·동아 연예·SBS 연예 RSS + Google News RSS + (Naver 검색 API) | 폴링 1~3분 → 기사 발행 후 수 분 | 무료 | RSS 공개 신디케이션(요약만) |
| 소속사·공식 보도자료 | 기획사 뉴스룸/공지 페이지(HTML) — **공개 페이지 정기 확인은 자동 크롤링 약관 확인 필요 → MVP에서는 수동 확인 + 제보 큐** | 수동 | 무료 | ○ 각사 약관 미확인 |
| Instagram 게시물 | (a) 프로페셔널 계정만 Business Discovery 폴링(5~15분) (b) 그 외 제보 큐 | 5~15분 / 수동 3분 | 무료(앱 심사 필요) | Instagram API 약관 |
| Instagram 라이브 | **반자동 제보 큐**(팬·운영자 링크 제출 → 확인 → 발행) | 2~5분(사람 속도) | 무료 | — |
| Weverse 포스트·라이브 | 원문 미수집. 공식 X/유튜브/보도자료로 대체 + 제보 큐는 "사실 확인 참고"로만 | — | 무료 | Weverse 약관(재배포 금지) |

**반자동 패스트 큐(제안)**: Telegram 봇 `@FirstK_tip_bot` — 운영자/인증 제보자가 링크+캡션(스크린샷) 전송 → 봇이 즉시 원문 텍스트 추출(가능한 경우 oEmbed/OG 메타) → 번역·QA 초안 생성 → 운영자 버튼 [발행]/[보류]/[수정] → 발행 시 사이트+푸시 동시. **팬 제보는 "제보자 등급"으로 2차 확인 후에만.**

---

## 3. "실수·오차 0" 번역·팩트검증 파이프라인 설계

### 3.0 정직한 전제
- 기계번역·사람번역 모두 **문자 그대로의 오차 0은 보장 불가**. 대신 FirstK는 **"확인되지 않은 것을 발행하지 않는다"** 를 제품 약속으로 삼는다:
  - 고유명사(그룹·멤버·앨범·곡·수상·투어명) 오류 **0건**(전 건 자동 체크 실패 시 차단).
  - 날짜·시간 변환 오류 **0건**(코드 계산 + 단위 테스트, LLM이 시간을 계산하지 않음).
  - 공식 출처가 아닌 항목은 **100% 등급 라벨**(REPORTED / UNCONFIRMED / RUMOR).
  - 사실 오류율 목표 **< 0.5%** (200건 중 1건 이하), 정정 SLA: 발견 후 15분 내 정정 + 정정 로그 공개.
- 성과 측정: 발행 건수, 자동 QA 보류율, 사람 수정률, 정정 건수, 소스→발행 지연(P50/P95).

### 3.1 불변 원칙 (Immutable Principles)
1. **원문 스냅샷**: 수집 시 원본 응답(HTML/RSS item/JSON)과 SHA-256, `fetched_at`, 원문 URL, 원문 제목, 원문 발행 시각 문자열(예: "2026-12-30T21:20:40+09:00")을 그대로 저장. 영구 보존(압축).
2. **게시 후 불변**: 발행된 번역문은 수정하지 않는다. 수정은 새 버전(`revision`) + `correction_log`(무엇을 왜 고쳤는지, 이전 문장, 새 문장, 시각)으로 남긴다.
3. **KST 원시 시각 보존**: 원문이 표기한 시각과 시간대를 그대로 저장. 표시용 변환은 계산 코드로만.
4. **모든 문장은 출처에 연결**: 발행 항목은 `source_url`이 없으면 발행 불가(예외: 공식 이미지 캡션 자체가 원문인 임베드).
5. **재배포 최소화**: 원문 전문 복사를 저장·표시하지 않는다(요약·인용은 한국 저작권법 인용 범위 취지 내 짧게, 출처 링크 필수). X는 임베드 원문 표시.

### 3.2 데이터 모델 (요약 스키마, SQLite/D1 또는 Postgres)

```
source(id, type[news_rss|x_activity|yt_websub|google_news|naver|tip_manual], name, url, active)
raw_item(id, source_id, external_id, url, title_raw, body_raw, lang, published_raw, published_utc, fetched_at, sha256, snapshot_path, UNIQUE(source_id, external_id))
item(id, raw_item_id, group_id, artist_ids[], category[comeback|release|schedule|live|broadcast|award|rumor|other],
     status[draft|qa_hold|published|suppressed|deleted], grade[CONFIRMED|REPORTED|UNCONFIRMED|RUMOR],
     published_at_kst, published_at_utc, created_at, updated_at)
translation(id, item_id, lang, headline, summary, body, translator_model, prompt_version, qa_json, version, created_at)
entity(id, type[group|member|album|song|tour|award|fandom|company], canonical_name_en, canonical_name_ko, aliases[], romanization_locked, group_id, active)
qa_result(id, translation_id, check_name, passed, detail, score)
correction(id, item_id, lang, changed_at, before, after, reason, reported_by)
delivery(id, item_id, channel[telegram|discord|email|x], target_lang, sent_at, status)
ledger_x(day_utc, events_received, usage_api_count, diff)  -- X 청구 대조용
tip(id, submitted_by, url, note, screenshot_path, state[new|triaged|published|rejected], created_at)
```

### 3.3 고유명사 글로서리(Entity Lock)

**목적**: "에스파/ aespa / aespa"·"카리나 / Karina"·"유지민(본명)"처럼 표기가 흔들리거나, 한국어 원문의 별칭·애칭·줄임말이 LLM에서 임의 로마자화되는 것을 **물리적으로 차단**.

- 구조(예시):
```json
{
  "group": {"ko": "에스파", "en": "aespa", "ja": "aespa", "es": "aespa", "id": "aespa", "fandom": {"ko":"MY","en":"MY"}, "agency":"SM Entertainment", "debut":"2020-11-17"},
  "members": [
    {"stage_en":"Karina","stage_ko":"카리나","real_ko":"유지민","aliases":["카리나","Karina","지민"],"forbidden":["Carina","Karina Yu"]},
    {"stage_en":"Winter","stage_ko":"윈터","real_ko":"김민정","aliases":["윈터","Winter","민정"],"forbidden":["Winther"]}
  ],
  "lock_rules": {
    "never_translate": ["aespa","Karina","Winter","Giselle","Ningning","MY","SYNK","Whiplash"],
    "always_script": {"ja": {"group": "aespa", "note": "일본어 표기는 공식 일본어 명칭 우선"}},
    "protected_patterns": ["\\b(19|20)\\d{2}\\b", "\\d+월 \\d+일", "\\d{1,2}:\\d{2}", "제\\d+회"]
  }
}
```
- **유지 규칙**: ① 새 앨범·곡·투어·수상명은 공식 발표 즉시 등록(운영자 확인), ② 표기 변경(개명·활동명 변경·그룹 탈퇴)은 `active`/`aliases` 이력으로 관리, ③ 글로서리는 발행 항목에 버전(`glossary_v`)을 박아 재현 가능하게, ④ 글로서리 원천은 공식 프로필(소속사·공식 X·위버스/유튜브 표기)·기존 신뢰 DB(KProfiles 등은 라이선스 확인 후).
- **LLM에 대한 강제**: 시스템 프롬프트에 글로서리를 주입 + 출력 JSON에서 `entities_used[]`를 강제 추출 → **출력에 글로서리에 없는 고유명사가 등장하면 FAIL**.

### 3.4 파이프라인 (7단계)

```
[1 Ingestion] RSS(1~3분 폴링) · X Activity webhook(즉시) · YouTube WebSub(즉시) · Naver/Google News(보조) · Tip Queue(수동)
      ↓ (중복제거: url 정규화 + title/본문 SimHash + external_id, 24h 창)
[2 Normalize & Snapshot] 원문 그대로 저장, lang=ko/en, published_raw→UTC, 그룹/멤버 매칭(글로서리 퍼지 매칭)
      ↓
[3 Classify] category, 중요도(1~5), "공식 1차 소스인가?"(공식 계정/소속사/공식 보도자료=R3, 언론 보도=R2, 커뮤니티/제보=R1)
      ↓  (R1은 자동 발행 없음: 라벨 강제)
[4 Translate → 구조화 JSON]
  { "lang":"en", "headline":"…", "summary":"…", "body":"…",
    "facts": {"dates":[…], "times":[…], "numbers":[…], "entities":[…], "negations":[…], "quotes":[…] } }
  언어별 호출. temperature 0. 글로서리 주입. "원문에 없는 내용 추가 금지, 추측 금지"
      ↓
[5 QA① 결정론적 체크 — 코드]
   - 숫자 집합 비교(원문 vs 번역): 모든 수·단위·배수·순위 동일?
   - 날짜/시각: 원문 문자열 ↔ facts.dates/times 일치? 시간대 변환은 우리 코드가 계산(§3.7)
   - 고유명사: facts.entities ⊆ 글로서리 ∪ 원문 고유명사? 글로서리 철자 일치?
   - 부정어: 원문 부정/부정 전환이 보존? (않다/없다/못/pending→confirmed 금지)
   - 인용부호/발언 주체: 누가 말했는지 바뀌지 않았나
   - 길이/구조: 요약 길이 상한, 원문 복사 비율 상한(표절/재배포 체크)
      ↓
[6 QA② 역번역·근거 검증 — LLM 2차 패스]
   - 번역문을 원문 언어로 역번역 → 원문과 의미 일치(특히 facts) 확인, 불일치 항목 표시
   - "원문에 없는 사실 주장" 탐지(unsupported claim)
   - 등급 판단: 공식 소스 확인? 보고만? 미확인? → grade 제안
   - 출력: {pass: bool, issues:[{severity, field, note}], grade }
      ↓
[7 Routing]
   pass && grade∈{CONFIRMED(공식)}  → 자동 발행(초안→발행까지 목표 60~90초)
   pass && grade∈{REPORTED|UNCONFIRMED} → 자동 발행 가능하나 라벨·"단독/보도" 문구 강제, 루머 키워드 있으면 사람 보류
   FAIL(하드 체크 1건 이상) → qa_hold → Telegram 운영자 알림(초안+문제점) → 운영자 승인/수정/폐기
      ↓
[8 Publish & Deliver] 사이트 + Telegram 푸시(구독자) + 선택 이메일 다이제스트 / 출처 스냅샷·등급 배지·KST+현지시각 노출
      ↓
[9 Monitor] X post.delete 수신 시 자동 삭제 처리 · 24h 삭제요청 창구 · 정정 접수 · 주 1회 오류 감사
```

### 3.5 QA 체크리스트 (하드 게이트 vs 소프트)

| # | 체크 | 유형 | 실패 시 |
|---|---|---|---|
| 1 | 숫자(순위·매출·관객·점수·비율·단위) 원문↔번역 동일 | 하드 | 보류 |
| 2 | 날짜(연·월·일·요일) 보존, "다음 주/어제" 같은 상대 표현은 기준일 확인 | 하드 | 보류 |
| 3 | 시각: KST 원문 → UTC 저장 → 대상 시간대 변환(코드) / 12h·24h 혼동 없음 | 하드 | 보류(자동 계산 원칙: LLM 계산 금지) |
| 4 | 고유명사: 그룹·멤버·앨범·곡·투어·수상·소속사 글로서리 일치 (오탈자 금지) | 하드 | 보류 |
| 5 | 부정어·헤지("논의 중", "검토", "예정") 보존 — "확정"으로 강화 금지 | 하드 | 보류 |
| 6 | 인용 주체(누가 말했나)·직접인용 왜곡 없음 | 하드 | 보류 |
| 7 | 원문에 없는 주장 추가 없음(unsupported claim) | 하드 | 보류 |
| 8 | 루머·스캔들 단어(열애설, 루머, 의혹, 카더라, 단독, 익명 제보) 포함 시 등급 UNCONFIRMED/RUMOR 강제 + 자동 발행 금지 | 하드 | 보류 |
| 9 | 원문 복사 비율 > 40%(요약 원칙 위반) | 소프트/하드 | 보류 |
| 10 | 톤: 과장·클릭베이트("충격", "경악") 금지, 중립 서술 | 소프트 | 재생성 1회 |
| 11 | 문화어·말장난·팬덤 밈은 직역 금지, 주석 달기 | 소프트 | 재생성 |
| 12 | 스포일러(음악방송 1위·수상자) 발표 전 유출성 정보 차단 | 하드 | 보류 |
| 13 | 사망·건강·사생활·법적 사건은 **공식 소스만** 발행 | 하드 | 보류 |
| 14 | 번역문에 미번역 한국어 잔존(엔티티·해시태그 제외) | 하드 | 재생성 |
| 15 | 일본어·스페인어·인도네시아어 자연스러움(간단 fluency 스코어) | 소프트 | 재생성 |

### 3.6 등급·루머 격리 체계

| 등급 | 정의 | 표시 | 자동 발행 |
|---|---|---|---|
| **CONFIRMED** | 공식 1차 소스(소속사/아티스트 공식 X·SNS·보도자료·공식 유튜브·주최 공식 발표)에서 직접 확인 | ✅ Official | 가능(하드 체크 통과 시) |
| **REPORTED** | 신뢰 매체가 보도(연합뉴스 등). 공식 확인은 아직 없음 | 📰 Reported by {매체} · Official confirmation not yet | 가능(라벨 강제) |
| **UNCONFIRMED** | 단독·익명·제보 기반 | ⚠️ Unconfirmed | **보류 → 사람 승인** |
| **RUMOR** | 열애설·의혹·카더라·루머 플래그 키워드 | ❌ Rumor — not verified | **발행 안 함(또는 별도 'Rumor Watch' 섹션, 자동 푸시 금지)** |

- 등급은 **소스 유형**으로 1차 결정(공식 계정 여부·기사 매체 신뢰 목록) + LLM 제안 + 운영자 재정의.
- "단독" 보도도 매체가 연합/주요지면 REPORTED, 그 외는 UNCONFIRMED.

### 3.7 KST → UTC / EST / PST / JST / WIB 자동 변환 규칙 (DST 포함)

**원칙**
1. 저장은 **UTC(`TIMESTAMPTZ`) + 원문 표기 문자열**. 표시는 **IANA 타임존 DB**로 계산(`Asia/Seoul`, `Asia/Tokyo`, `Asia/Jakarta`, `America/New_York`, `America/Los_Angeles`, `Europe/Berlin` 등). **고정 오프셋(+9, -5 등) 하드코딩 금지.**
2. KST·JST·WIB는 **서머타임 없음**(KST=UTC+9, JST=UTC+9, WIB=UTC+7 고정).
3. 미국 동부/서부 및 유럽은 **DST 있음**:
   - `America/New_York`: 2027년 **3월 14일 07:00 UTC**에 EST(−5)→EDT(−4), **11월 7일 06:00 UTC**에 EDT→EST. (DST 시작: 3월 둘째 일요일 현지 02:00 → 03:00)
   - `America/Los_Angeles`: 2027년 **3월 14일 10:00 UTC** PST(−8)→PDT(−7), **11월 7일 09:00 UTC** PDT→PST.
   - `Europe/Berlin`: 2027년 **3월 28일 01:00 UTC** CET(+1)→CEST(+2), **10월 31일 01:00 UTC** 복귀.
   - (위 전환 시각은 Python `zoneinfo`로 2027년을 직접 계산해 확인 ✅)
4. **날짜 경계 주의**: KST 오전 8시 이전 행사는 미국에서 **전날**이 된다. 화면에는 `KST 2027-01-05 18:00 · EST 04:00 (Jan 5) · PST 01:00 (Jan 5) · JST 18:00 · WIB 16:00`처럼 **날짜까지 함께** 표기.
5. **DST 경계 사례** 예시(계산 검증):

| KST 원문 | UTC | 뉴욕 | LA | 도쿄 | 자카르타 |
|---|---|---|---|---|---|
| 2027-01-05 18:00 | 09:00 | 01-05 04:00 EST | 01-05 01:00 PST | 18:00 JST | 16:00 WIB |
| 2027-03-15 08:00 (미국 DST 시작 다음날) | **03-14** 23:00 | **03-14** 19:00 **EDT** | **03-14** 16:00 **PDT** | 08:00 JST | 06:00 WIB |
| 2027-11-08 09:00 (미국 DST 종료 다음날) | 00:00 | **11-07** 19:00 **EST** | **11-07** 16:00 **PST** | 09:00 JST | 07:00 WIB |

6. **구현 규칙**: LLM은 시간 변환을 하지 않는다. LLM은 `facts.times[]`에 원문 시각 문자열만 뽑고, 변환·포맷은 코드(`zoneinfo`/`Intl.DateTimeFormat`)가 한다. 변환 함수엔 단위 테스트(DST 경계일 3개 이상 고정 케이스)를 둔다.
7. **"한국에서 먼저" 표기**: 항목 머리에 `First in Korea · KST 21:20` 배지 + "번역·발행 시각 FirstK 21:21 KST(지연 42초)" 를 기록해 속도를 증명.

```python
# 의사코드 (Worker/Python 공통)
from zoneinfo import ZoneInfo
from datetime import datetime
KST = ZoneInfo("Asia/Seoul")
TARGETS = {"EN_US_ET":"America/New_York","EN_US_PT":"America/Los_Angeles","JA":"Asia/Tokyo","ID":"Asia/Jakarta","ES":"Europe/Madrid"}
def convert(published_raw: str, tz_src: str = "Asia/Seoul") -> dict:
    dt = datetime.fromisoformat(published_raw).replace(tzinfo=ZoneInfo(tz_src)).astimezone(ZoneInfo("UTC"))
    return {"utc": dt.isoformat(),
            "targets": {k: dt.astimezone(ZoneInfo(v)).isoformat() for k, v in TARGETS.items()}}
```

### 3.8 정정·삭제 운영
- X `post.delete` 이벤트 수신 → 해당 항목 `suppressed`(사이트 비공개) + 푸시 메시지 "원 게시물 삭제됨" 배지.
- 삭제 요청 창구(이메일/폼) → **24시간 내 처리**(X 정책 IV.B·Policy).
- 정정: `correction` 테이블에 이전/이후/사유/시각 기록, 사이트 하단 "Corrections log" 공개.
- 오류 신고 버튼(항목별) → Telegram 운영자 알림.

### 3.9 품질 게이트 통과 기준(릴리스 조건)
- 하드 체크 15개 중 실패 0건.
- 파일럿 기간(2주) 동안: 고유명사·시간 오류 0건, 사실 오류 ≤0.5%, 사람 보류율 ≤15%(보류↑이면 프롬프트·글로서리 보강).
- 매주 감사: 표본 30건 사람 재검수, 오류 유형별 카운트 → 글로서리·체크리스트에 반영.

---

## 4. MVP 기술 스택 & 초기 월 비용 견적

### 4.1 권고 스택 (1인·소규모·무료 시작)

| 레이어 | 권고 | 이유 | 대안 |
|---|---|---|---|
| 웹 프런트 | **Next.js 정적 export 또는 Astro** → **Cloudflare Pages** | 정적 자산 요청 **무료·무제한**, 빌드 500회/월(Free), 커스텀 도메인 100개/프로젝트, 파일 20,000개까지 | Vercel Hobby(비상업 한정 — §4.2) |
| 스케줄러·수집 함수 | **Cloudflare Workers + Cron Triggers**(Pages Functions 포함) | 무료 100,000 요청/일, 10ms CPU/호출. **유료 $5/월**로 올리면 30초 CPU·1,000만 요청 | GitHub Actions(무료 한도 내 5분 크론은 부적합) |
| DB | **Cloudflare D1**(SQLite) | 무료: 5GB 저장(계정 합계), 5백만 rows read/일, 10만 rows write/일, DB 10개. 텍스트 데이터 수백 MB 규모에 충분 | Supabase Free(Postgres, 500MB, 50k MAU, 5GB egress, 7일 무활동 시 일시정지) |
| 설정·캐시 | Workers KV (무료 100k read/일, 1k write/일) 또는 D1 | 글로서리·플래그 | — |
| 번역·QA LLM | **Claude Haiku 5.5** ($0.10/$0.50 per 1M tok, ≤100k 프롬프트) | 최저가 + 다국어 품질 + 배치 50% 할인 | Gemini 3.5 Flash-Lite($0.30/$2.50), GPT-5 mini($0.25/$2.00) |
| X 수집 | X Activity API(종량제) | 공식 계정 지정 실시간 | Filtered Stream(비권장) |
| 푸시 | **Telegram Bot/Channel**(무료, 브로드캐스트 ~30 msg/초 한도) | 가입 없음, 즉시성 | 이메일(Resend 무료 3,000통/월·100통/일), Discord(가격 ○ 미확인) |
| 이메일 | Resend Free(3,000통/월, 100/일, 도메인 3개) | 다이제스트·계정 알림 | Pro $20/50,000통 |
| 모니터링 | `/2/usage/tweets` 일일 대조 + Workers Logs + 간단한 알림 | X 과금 이상 감지 | — |
| 도메인 | Cloudflare Registrar 등 | — | 가격 ○ 미확인(등록 시점 확인) |

### 4.2 대안 비교 — Vercel + Supabase
- Vercel Hobby 무료 한도: Fast Data Transfer 100GB, CDN 요청 100만, Functions 100만 호출, Active CPU 4시간 등 ([Vercel Hobby 문서 2026-11-12](https://vercel.com/docs/plans/hobby)) ✅. Pro $20/월 + $20 사용 크레딧 ([Vercel Pro 문서](https://vercel.com/docs/plans/pro-plan)) ✅.
- **단, Vercel 약관 §4(2026-10-19 개정): Hobby는 "개인적·비상업적 용도"만 허용.** §3: Hobby·체험 Pro의 고객 콘텐츠는 Vercel AI 학습에 쓰일 수 있음(옵트아웃 가능) ◐ ([Vercel Terms](https://vercel.com/legal/terms)). → **광고·제휴·유료구독을 붙이는 순간 Pro 전환 필요.** Cloudflare로 시작하는 이유.
- Supabase Free: 2 프로젝트, 500MB DB, 50,000 MAU, 5GB egress, Edge Function 500k, **7일 비활성 시 일시정지**(매일 크론 쓰기가 있으면 보통 유지) ([Supabase pricing](https://supabase.com/pricing), [billing 문서 2026-12-18](https://supabase.com/docs/guides/platform/billing-on-supabase), [pausing 문서](https://supabase.com/docs/guides/platform/free-project-pausing)) ✅. Pro $25/월.
- **결론: Cloudflare 단독(무료→$5)이 MVP에 유리.** 추후 회원·프리미엄 알림이 필요할 때 Supabase Auth/DB로 확장.

### 4.3 월 비용 견적 (2026-12-30 가격 기준, USD)

**전제**: 번역 입력 1,300 tok/호출(시스템+글로서리 ~900 + 원문 ~400), 출력 250 tok/호출, QA 역검증 1,500 in/300 out(항목당 1회). Claude Haiku 5.5 단가 $0.10/$0.50 per 1M.

| 시나리오 | 규모 | LLM 번역+QA | X API | 인프라 | 이메일 | 합계/월 |
|---|---|---|---|---|---|---|
| **A. MVP** | 2그룹, 40건/일, 4개 언어(EN·ES·JA·ID) | **$1.58** | 공식 계정 10개×2~3건/일 ≈ 600~900건 → **$3.0~$4.5** | Workers $0~$5 + D1/Pages $0 | $0(≤100통/일) | **약 $5~$11** |
| **B. 성장** | 5그룹, 150건/일, 5개 언어 | **$7.09** | 5그룹 공식 계정 25개×2~4건/일 ≈ 150~300건/일 → $22.5~$45 | Workers $5 | $0~$20 | **약 $35~$77** |
| **C. 확장** | 300건/일, 6개 언어 | **$16.47** | 30~60개 계정 → $45~$90 | Workers $5 + D1 여유 | $20 | **약 $87~$131** |

- 시나리오 A/B/C는 **Claude Haiku 5.5** 기준. 같은 물량을 Gemini 3.8 Flash로 하면: 2026-12-31까지 $0.75/$3.75 기준 MVP **$11.88**, 2027-01-01부터 $1.50/$7.50 인상 시 **$23.76** ([Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing) ✅). Gemini 3.5 Flash-Lite $0.30/$2.50 → MVP $6.31. GPT-5 mini $0.25/$2.00 → MVP $5.13 ([Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing) ✅, [Anthropic Haiku 5.5](https://www.anthropic.com/claude/haiku) ✅, [model-prices OpenAI](https://model-prices.com/providers/openai/) ◐).
- 대안(비LLM): Google Cloud Translation NMT — 월 500,000자까지 무료, 초과 $20/100만 자 ([Google Cloud Translation pricing](https://cloud.google.com/translate/pricing) ✅). MVP 물량이면 무료 한도 안이지만 **고유명사·말맛·QA 구조화 출력이 약해 비권장**(용어집 기능은 별도). 
- **참고로 뺀 비용**: 도메인(연 ~$10~15, 등록처 가격 ○ 미확인), 디자인·개발 인건비(0, 직접 제작), X 게시(필요 시 URL 없는 글 $0.015/건 — URL 포함은 $0.20/건이라 자동 X 게시 비권장).

### 4.4 무료 티어 주의사항 (실패 지점 미리 막기)
- **Workers Free CPU 10ms/호출** → RSS 파싱·JSON 처리 큰 잡은 CPU 초과 가능 → **유료 $5/월(30초 CPU)로 올리는 걸 권장** ([Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) ✅).
- **Pages 정적 자산 요청은 무료·무제한**, Functions 요청만 Workers 100k/일 합산 ([Pages functions pricing](https://developers.cloudflare.com/pages/functions/pricing/) ✅).
- **D1 한도**: 무료 10만 rows write/일. 40건/일 × 번역 4언어 × QA ≈ 수백 writes/일 → 여유. 단 **피드 폴링 시 전체 재삽입 금지**(변경분만 upsert).
- **Supabase Free**는 7일 비활성 시 pause, 백업 없음(무료). D1도 무료는 백업 없음 → **주 1회 덤프를 로컬/드라이브에 저장**.
- **Resend Free** 100통/일·3,000통/월, 초과 시 에러·큐 없음. 구독자 100명 넘기면 Pro $20.
- **Telegram** 무료 브로드캐스트 ~30 msg/초(초과 시 429), 유료 브로드캐스트는 10만 스타·10만 MAU 조건([Bot FAQ](https://core.telegram.org/bots/faq/) ✅).
- **X**: 크레딧 0이면 요청 차단, 잔액 음수 시 차단. **spending limit 설정 필수** ✅.

### 4.5 비용 폭주 방지
- X: spending limit·auto-recharge 금지(수동 충전)·**일일 `/2/usage/tweets` vs 우리 ledger 대조**(이상 시 자동 일시정지).
- LLM: 일별 호출 상한·토큰 상한, 문장 1회 재생성 후 보류, 프롬프트 캐싱(글로서리 캐시 읽기 $0.01/1M — Haiku 5.5).
- 루머·중복 컨텐츠: 같은 이슈 클러스터(유사 제목)는 **1건으로 병합**(1건만 번역 → 비용·소음 감소).

---

## 5. 1단계 MVP 범위 추천안

### 5.1 범위 (추천)

| 항목 | 추천 | 이유 |
|---|---|---|
| 그룹 수 | **1~2그룹** (사용자 최애 1 + 컴백·활동 중 1) | BIASMATE(293팀)와의 정면 충돌 회피, "이 그룹은 빠짐없이" 심도 확보 |
| 언어 | **EN + ES + JA + ID (4개 동시)** | 비용 차이 월 ~$1.2. 지금은 영어로만 주는 서비스가 대부분(BIASMATE도 영어 요약 중심) → 다국어가 곧 차별화. 스페인어·인도네시아어·일본어는 K-pop 팬덤 밀집 시장(Soompi 방문 인도 20.3%·싱가포르·말레이시아·필리핀) |
| 소스 | 연합뉴스 연예·일간스포츠·동아 연예·SBS 연예 RSS + Google News RSS(그룹명) + Naver 뉴스 검색 API/YouTube WebSub/공식 X 계정 Activity API + **반자동 팁 큐**(IG·Weverse·라이브) | 전부 합법·검증 완료. 위버스·인스타 스크래핑 없음 |
| 콘텐츠 유형 | ① 속보 번역(항목) ② 컴백·발매 캘린더(날짜+현지시각) ③ 라이브 알림(공식 유튜브/X/IG·위버스 라이브 제보) ④ 오늘의 타임라인(KST+현지) | 사용자 요구 3종(소식·라이브·컴백)을 그대로 커버 |
| 배포 채널 | 웹(FirstK) + **Telegram 채널/봇 즉시 푸시** + (선택) 이메일 다이제스트 | "올려놓거나 발송"을 둘 다 만족. 가입 없이 Telegram 구독 |
| X 자동 게시 | MVP에서는 **하지 않음** (URL 포함 게시 $0.20/건, 수익화·표시 요건 부담) | 비용·약관 리스크↓ |
| 수익화 | MVP 0단계 — 없음. Phase 2에 제휴(공식몰·위버스샵·Ktown4u) → 프리미엄 알림 → 뉴스레터 스폰서 | X API의 상업 이용 제한(§2.1.4) 때문에 수익화는 X 의존 축소와 함께 |

### 5.2 수익화 방향 (우선순위)
1. **제휴 링크**: 컴백·앨범 소식에 공식 판매처 링크(Weverse Shop, Ktown4u 등). BiasDrops가 재입고 알림+구매 링크로 검증한 모델 — 우리는 뉴스 맥락에서 연결. (제휴 프로그램 가입 가능 여부 ○ 미확인)
2. **프리미엄 즉시 알림**(Telegram 유료 채널 등): 무료=5~15분 지연·요약, 유료=즉시·멤버별·라이브 시작. 가격 예: $2~3/월.
3. **뉴스레터 스폰서/광고**: 주간 다이제스트. 수익화 시 **X Content를 광고 대상·맥락에 쓰지 않는다**(X §III.A(l)·III.B).
4. 장기: **B2B 라이선스(번역 API/피드)** — 공식 뉴스·유튜브 기반 데이터. X 데이터는 제외.

### 5.3 실행 마일스톤 (1단계 리서치 이후)
- **D+1~3**: RSS 수집기(4개 매체+Google News) → D1 스키마 → 글로서리 v0(첫 그룹) → Haiku 번역+QA 파이프라인 v1 → Telegram 운영자 알림.
- **D+4~7**: 웹 공개(홈·아티스트 허브·타임라인·정정 로그·출처 배지), X Activity API 구독(공식 계정), YouTube WebSub.
- **D+8~14**: 2그룹 파일럿(비공개→공개 베타), 오류율·보류율·지연 측정, IG·Weverse 팁 큐 운영 시작, 언어 확장.
- **D+15~30**: 수익화 1단계 검토(제휴), 그룹 추가 여부 결정.

### 5.4 사용자가 결정해야 할 3가지
1. **첫 1~2그룹**: 어느 그룹을 최우선으로? (공식 X·YouTube·Weverse 계정 확정 및 글로서리 v0 제작의 기준)
2. **언어 범위**: ① 영어만(가장 빠름) ② 영어+스페인어+일본어+인도네시아어 4개(권장, 비용 +월 ~$1.2) ③ 다른 조합(예: 포르투갈어 포함)
3. **알림 채널·예산 승인**: Telegram 즉시 푸시 포함 여부, **X 개발자 계정 개설 + 유료 크레딧 결제(월 상한 예: $10~15)** 승인 여부, IG/Weverse 라이브를 **반자동 제보 큐**로 운영하는 것에 동의하는지(사람 손이 들어가는 유일한 지점).

---

## 6. 미확인 / 자료 없음 (반드시 확인 필요)

| # | 항목 | 상태 | 비고 |
|---|---|---|---|
| 1 | X API 문서 사이트 `docs.x.com` 직접 열람 | ○ 403 | X 공식 문서 GitHub 미러(xdevplatform/docs)·문서 미러 사이트로 대체 확인. 미러가 최신인지는 재확인 필요 |
| 2 | Filtered Stream 세부 한도(1,000 rules·4~5초·1 connection) | ◐ 3자(2026-10~12) | X 1차 페이지 접근 불가로 3자 인용 |
| 3 | X 레이트리밋(15분 100/24h 10,000) | ◐ 3자 medium confidence | 실제 앱에서 재확인 |
| 4 | X 과금 이상 사례(270건 수신 vs 14,204건 청구)의 결론 | ○ | 2026-10 공개 보고, X 후속 결과 미확인 |
| 5 | X Basic·Pro 신규 가입 가능 여부 | ◐ 상충(런치 노트는 유지, 3자들은 종료) | 신규는 종량제로 가정 |
| 6 | Instagram Business Discovery로 실제 아이돌 계정 조회 성공 여부 | ○ | 계정이 프로페셔널 계정인지, App Review 통과가 전제. 실계정 테스트 필요 |
| 7 | Instagram App Review 소요 기간·비즈니스 인증 요건 상세 | ○ | Meta 문서 요약만 확인 |
| 8 | 기획사 뉴스룸·공지 페이지 이용 약관 | ○ | 각 사 약관 미확인 — MVP에서는 수동 확인 |
| 9 | Naver API HUB 검색 API 2027-01-25 개편 내용 | ○ | 공지 제목만 확인(본문 JS 렌더 실패). 개편 후 한도·가격 재확인 필요 |
| 10 | BIASMATE 수익모델·알림 채널·자동수집 여부·비영어 뉴스 제공 여부 | ○ | 사이트 관찰로 "확인 안 됨"까지만 단정 가능 |
| 11 | Kpopmap 트래픽(379K vs 2.1M) | ○ | 추정기마다 상충 |
| 12 | BiasDrops·BiasList·KpopSync 수익모델 | ○ | 사이트에 미표기 |
| 13 | X 팬 번역 계정 수·영향력 정량 | ○ | X API 없이 실측 불가 |
| 14 | 도메인 등록 가격 | ○ | 등록 시점 확인 |
| 15 | Discord 웹훅 요금 | ○ | 이번 조사에서 미확인 — Telegram·이메일만 비용 검증 |
| 16 | 각 언론사 RSS 약관의 번역·요약 재발행 허용 범위 | ○ | RSS는 공개 신디케이션 — 요약·링크 중심, 전문 재배포 금지 원칙으로 대응 |
| 17 | X API 약관상 "번역문 별도 레이어 표시"가 Display Requirements "unmodified post text"와 충돌하지 않는지에 대한 X의 명시 해석 | ○ | 본 조사 해석: 원문 임베드 + 비공식 번역 라벨 분리. 필요 시 X에 문의 |

---

## 7. 출처 목록 (본문 링크와 중복되더라도 한곳에 정리)

**경쟁사**
- Soompi: https://www.soompi.com/feed · https://www.semrush.com/website/soompi.com/overview/
- Koreaboo: https://www.koreaboo.com/feed/ · https://www.semrush.com/website/koreaboo.com/overview/
- allkpop(경쟁사 목록): https://www.semrush.com/website/koreaboo.com/competitors/
- KProfiles: https://kprofiles.com/ · https://kprofiles.com/about-us/
- Kpopmap: https://hypestat.com/compare/kpopmap.com/soompi.com · https://websites-traffic.com/site/kpopmap.com
- dbkpop: https://webindexly.com/site/dbkpop/
- 블립→THE K-POP: https://play.google.com/store/apps/details?hl=en&id=me.spaceoddity.blip · https://apps.apple.com/kr/app/더-케이팝-the-k-pop-서포트-스케줄-미션/id1488881715 · https://namu.wiki/w/블립 · https://www.etnews.com/20250822000333 · https://www.spaceoddity.me/odditymagazine/2023/5/4/-
- Weverse: https://magazine.weverse.io/?lang=e · https://weverse.io/notice/40192 · https://weverse.io/notice/19865?hl=ko · https://cdn-contents.wemember.io/public/terms-documents/latest/weverse-1:en.html · https://www.kpopentry.com/2026/05/how-to-read-k-pop-fan-cafe-and-weverse.html
- BIASMATE: https://biasmate.com/ · https://biasmate.com/about · https://biasmate.com/terms · https://biasmate.com/radar?lang=es · https://biasmate.com/ko/radar · https://biasmate.com/schedule?lang=ko · https://biasmate.com/artist/g-dragon · https://biasmate.com/news/5f6d94a5-b1bd-4daf-b9b0-b92c224bf78a · https://www.threads.com/@biasmate.official
- BiasList: https://biaslist.co/ · https://biaslist.co/about · https://biaslist.co/standards · https://biaslist.co/articles
- BiasDrops: https://biasdrops.com/
- KpopSync: https://kpopsync.com/
- KpopBase(참고): https://k-pop-base.com/about

**X**
- Pricing(미러): https://raw.githubusercontent.com/xdevplatform/docs/main/x-api/getting-started/pricing.mdx
- Changelog: https://github.com/xdevplatform/docs/blob/main/changelog.mdx
- Activity API: https://x-preview.mintlify.app/x-api/activity/introduction · https://x-preview.mintlify.app/x-api/activity/event-pricing
- Usage & Billing: https://x-preview.mintlify.app/x-api/fundamentals/post-cap · https://x-preview.mintlify.app/x-api/usage/introduction
- Developer Agreement: https://raw.githubusercontent.com/xdevplatform/docs/main/developer-terms/agreement.mdx
- Developer Policy: https://raw.githubusercontent.com/xdevplatform/docs/main/developer-terms/policy.mdx
- Display Requirements: https://github.com/xdevplatform/docs/blob/main/developer-terms/display-requirements.mdx
- Restricted uses: https://raw.githubusercontent.com/xdevplatform/docs/main/developer-terms/restricted-use-cases.mdx
- 3자 해설: https://siftmybookmarks.com/reference/x-api-pay-per-use · https://programcode.net/pricing/x-api · https://climbx.so/blog/x-api-limits · https://imisofts.com/blog/x-api-pricing/ · https://xautopilot.app/blog/x-api-stream · https://xautopilot.app/blog/x-api-usage · https://ayewatch.ai/blog/x-api-filtered-stream-vs-ayewatch · https://tweetstream.io/blog/twitter-webhook-api · https://schedulesocialmedia.com/api-changes/x-api-activity-post-create-delete-events-2026-06/
- ToS: https://twtdata.com/is-it-legal-to-export-twitter-followers/ · https://tostracker.app/document/twitter · https://ag.ny.gov/sites/default/files/social-media-policy-report/2026-q1q2-x-corp-policy-1.pdf

**Instagram / Meta**
- Business Discovery: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-facebook-login/business-discovery
- IG User Live Media: https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/live_media/
- Rate limits: https://developers.facebook.com/docs/graph-api/overview/rate-limiting/
- Webhooks setup: https://developers.facebook.com/documentation/instagram-platform/webhooks/setup
- ToU 버전: https://hub.transparency.berkmancenter.org/policy_index/Instagram/Terms%20of%20Service?date=08%2F15%2F2026 · https://oag.ca.gov/sites/default/files/Meta%20California%20AB%20587%20Terms%20of%20Service%20Report%20-%20H1%202026.pdf/Meta%20California%20AB%20587%20Terms%20of%20Service%20Report%20-%20H1%202026.pdf
- 판례: https://docs.justia.com/cases/federal/district-courts/california/candce/3:2023cv00077/406956/181 · https://techcrunch.com/2024/02/26/meta-drops-lawsuit-against-web-scraping-firm-bright-data-that-sold-millions-of-instagram-records/
- 3자: https://www.tryadeli.com/blog/instagram-business-discovery-api · https://apiforagents.dev/guides/instagram-api-for-public-data · https://easycoexistence.com/docs/live-video-apis · https://www.aisocialmedianow.com/blog/is-scraping-social-media-legal

**소스/수집**
- YouTube Quota Calculator: https://developers.google.com/youtube/data/determine_quota_cost
- YouTube Push(WebSub): https://developers.google.com/youtube/data/guides/push_notifications · https://feedhook.walls.sh/youtube-websub
- Naver 검색 API 뉴스: https://developers.naver.com/docs/serviceapi/search/news/news.md · https://developers.naver.com/products/intro/plan/plan.md · https://www.ncloud.com/support/notice/all/2366
- Google Alerts RSS: https://feedmarkdown.com/blog/google-alerts-rss-feed/
- 실측 RSS 목록: §2.3 표 그대로(연합뉴스 연예, 일간스포츠, 동아 연예, SBS 연예 sectionId=14, Soompi, Koreaboo, Google News RSS, YouTube channel feed)

**인프라/가격**
- Cloudflare Pages limits: https://developers.cloudflare.com/pages/platform/limits/ · functions pricing: https://developers.cloudflare.com/pages/functions/pricing/
- Cloudflare Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- D1 pricing: https://developers.cloudflare.com/d1/platform/pricing/
- Supabase: https://supabase.com/pricing · https://supabase.com/docs/guides/platform/billing-on-supabase · https://supabase.com/docs/guides/platform/free-project-pausing
- Vercel: https://vercel.com/docs/plans/hobby · https://vercel.com/docs/plans/pro-plan · https://vercel.com/legal/terms
- Resend: https://resend.com/docs/knowledge-base/account-quotas-and-limits · https://resend.com/pricing
- Claude: https://platform.claude.com/docs/en/about-claude/pricing · https://www.anthropic.com/claude/haiku
- Gemini: https://ai.google.dev/gemini-api/docs/pricing
- OpenAI(3자 집계): https://model-prices.com/providers/openai/
- Google Cloud Translation: https://cloud.google.com/translate/pricing
- Telegram: https://core.telegram.org/bots/ · https://core.telegram.org/bots/faq/
