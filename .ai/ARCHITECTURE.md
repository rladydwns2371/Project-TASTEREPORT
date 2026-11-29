# Taste Report Architecture

## 1. 현재 구성

```text
Browser
  └─ React + TypeScript + Vite (:5173)
       └─ /api proxy
            └─ FastAPI (:8000)
                 ├─ configuration / secrets
                 ├─ Wikidata·Commons / iTunes catalog adapters
                 ├─ Claude analysis adapter
                 └─ Pydantic structured response validation
```

- 프론트엔드: 설문 진행, 콘텐츠 선택, 결과 표시, 공유 카드 렌더링
- 백엔드: 비밀키, 콘텐츠 검색 공급자 호출, 공개 정보 조사, AI 분석, 응답 검증
- 데이터베이스: 초기 MVP에서는 사용하지 않음
- 상태 보관: 설문 중 답변과 결과는 브라우저 메모리 또는 세션 범위

## 2. 디렉터리

```text
frontend/
├─ src/App.tsx
├─ src/main.tsx
├─ src/index.css
└─ vite.config.mjs

backend/
├─ app/main.py
├─ app/core/config.py
├─ app/api/routes/
└─ tests/
```

기능이 늘어나면 다음 방향으로 확장한다.

```text
frontend/src/
├─ app/             # 앱 조립, 라우팅, 전역 공급자
├─ features/        # questionnaire, catalog-search, report, share-card
├─ shared/          # 공용 UI, API client, 유틸리티
└─ types/           # 공통 클라이언트 타입

backend/app/
├─ api/routes/      # HTTP 입력과 출력
├─ schemas/         # Pydantic 요청·응답 모델
├─ services/        # 설문 정규화와 분석 흐름
├─ providers/       # 영화·음악·AI 외부 공급자 어댑터
└─ core/            # 설정, 공통 오류, 로깅
```

실제 필요가 생기기 전 빈 계층을 미리 만들지 않는다.

## 3. 목표 데이터 흐름

1. 프론트엔드가 질문 ID와 질문 역할을 포함해 답변을 수집한다.
2. 콘텐츠 선택은 공급자 ID, 제목, 연도 또는 아티스트/버전을 함께 보존한다.
3. 백엔드가 요청 스키마를 검증하고 중복 콘텐츠를 정규화한다.
4. 공급자 어댑터가 분석에 필요한 공개 정보만 조회한다.
5. 분석 서비스가 질문 역할, 사용자 표현, 콘텐츠 정보를 AI 입력으로 조립한다.
6. AI의 JSON 결과를 Pydantic 스키마로 검증한다.
7. 실패한 필드의 제한적 재시도 또는 축소 결과를 적용한다.
8. 프론트엔드가 일반 결과 화면과 별도의 9:16 공유 카드를 렌더링한다.

## 4. 경계 규칙

- 프론트엔드는 OpenAI 및 콘텐츠 공급자 비밀키를 알지 못한다.
- API 라우터에 프롬프트 조립과 공급자별 세부 구현을 넣지 않는다.
- 도메인 서비스는 Wikidata, iTunes 같은 특정 공급자의 원시 응답 형식에 의존하지 않는다.
- 공급자 ID와 사람이 읽는 표시 값을 함께 보존해 동명 작품·리메이크·라이브·리믹스를 구분한다.
- AI 결과를 저장하거나 표시하기 전 서버 스키마를 통과시킨다.
- 영구 저장이 없더라도 서버 로그와 외부 API 요청에 사용자 답변이 남을 수 있으므로 로깅 범위를 제한한다.

## 5. 환경 변수

현재 `backend/.env`에서 사용하는 값:

| 변수 | 용도 |
|---|---|
| `APP_ENV` | 실행 환경 |
| `APP_NAME` | API 표시 이름 |
| `API_PREFIX` | 기본값 `/api` |
| `FRONTEND_ORIGINS` | CORS 허용 출처, 쉼표 구분 |
| `ANTHROPIC_API_KEY` | Claude API 키. `backend/.env`에만 저장하고 Git에 포함하지 않음 |
| `ANTHROPIC_MODEL` | 분석 모델, 기본값 `claude-haiku-5-5` |
| `ANALYSIS_EFFORT` | 추론 강도, MVP 기본값 `low` |
| `ANALYSIS_MAX_TOKENS` | 카드 구조화 출력 상한, 기본 1200. 추천 후보는 별도 최소 2500 상한을 사용 |
| `ANALYSIS_TIMEOUT_SECONDS` | Claude 단일 호출 제한 시간, 기본 12초 |
| `ANALYSIS_MAX_RETRIES` | 카드 지연을 막기 위한 SDK 재시도 횟수, 기본 0회 |
| `WIKIMEDIA_USER_AGENT` | Wikimedia 요청 식별자. 공개 배포에서는 서비스 URL 또는 연락처 포함 |
| `CATALOG_TIMEOUT_SECONDS` | 외부 카탈로그 요청 타임아웃, 기본 8초 |
| `CATALOG_MAX_RETRIES` | 일시적 외부 호출 실패 재시도 횟수, 기본 1회 |

프론트엔드의 `VITE_API_BASE_URL`은 공개 가능한 API 기준 경로이며 기본값은 `/api`다.

## 6. 오류와 관측성

공통 오류 응답은 향후 다음 형태를 목표로 한다.

```json
{
  "error": {
    "code": "CATALOG_PROVIDER_UNAVAILABLE",
    "message": "콘텐츠 검색을 잠시 사용할 수 없습니다.",
    "request_id": "optional-id"
  }
}
```

- 사용자 메시지와 내부 원인을 분리한다.
- 외부 호출에는 타임아웃을 둔다.
- 재시도는 일시적 실패에만 제한적으로 적용한다.
- 로그에는 요청 ID, 단계, 지연시간, 공급자 상태를 남기되 API 키와 원문 답변은 기본적으로 남기지 않는다.
- Claude 생성 시간과 추천 검증 시간을 분리 계측해 병목을 확인한다.
- AI 분석 실패 시 전체 오류, 축소 결과, 사용자 재시도 중 어떤 UX를 제공할지 명시적으로 결정한다.

## 7. 테스트 전략

- 프론트엔드: 타입 검사, 프로덕션 빌드, 핵심 설문 상태 전이 테스트
- 백엔드: 라우터 계약, 질문 역할 보존, 중복 제거, 오류 매핑 테스트
- 공급자: 실제 네트워크 대신 고정된 fixture로 기본 테스트
- AI: 프롬프트 문자열보다 구조화 출력의 필수 필드와 도메인 불변 규칙을 테스트
- 통합: 프론트 `/api` 프록시와 백엔드 health 확인

## 8. 배포 방향

- 1차 공개 배포 목적은 전공과목 발표와 과제 검수용 링크 제공이다. 수익화나 상시 상업 운영은 현재 범위가 아니다.
- 초기 후보는 Vercel Hobby이며, 같은 저장소를 `frontend/`와 `backend/` Root Directory의 프로젝트 2개로 연결한다.
- 프론트는 Vite 정적 배포, 백엔드는 FastAPI 전체를 하나의 Vercel Python Function으로 배포하는 구성을 우선한다.
- 프론트의 `/api`를 백엔드 프로젝트로 rewrite해 현재 API 경로를 유지하는 방식을 우선 검토한다.
- Vercel Function은 낮은 트래픽 뒤 콜드 스타트가 생길 수 있다. Fluid Compute가 인스턴스 재사용과 프로덕션 사전 워밍으로 영향을 줄이지만 정확한 Python 첫 응답 시간은 보장값이 아니므로 Production 배포에서 측정한다.
- 서버 메모리 캐시는 인스턴스별 임시 최적화로만 취급한다. 캐시 소실이나 인스턴스 간 미공유가 기능 정확성에 영향을 주면 안 된다.
- 배포 구성, 환경 변수, 콜드 스타트 측정, 비용·보안 점검은 `.ai/DEPLOYMENT.md`를 한 항목씩 따른다.

## 9. 아직 결정되지 않은 항목

- 실제 답변 표본을 기준으로 한 Claude 모델·프롬프트·토큰 비용 조정
- 공개 정보 조사 범위와 출처 정책
- 분석 1회 비용·시간 예산
- 결과 캐릭터 이미지의 생성 또는 준비된 에셋 사용 여부
- 실제 Production 측정 후 Vercel Function region을 `icn1` 또는 기본 `iad1` 중 어디로 둘지
- 발표 이후 배포 유지 기간과 운영 로그 확인 방식

결정 전에는 특정 공급자 SDK를 핵심 도메인 계층에 확산시키지 않는다.

## 10. 콘텐츠 검색 공급자

프론트엔드는 공급자 원시 응답을 직접 사용하지 않고 다음 공통 형태만 사용한다.

```text
CatalogItem = provider + providerId + title + subtitle + detail + year + imageUrl + imageCredit
```

- 영화 공급자: 광고가 있는 서비스에서도 사용할 수 있는 CC0 구조화 데이터인 Wikidata를 사용한다. 한국어·영어 엔터티 검색과, 한글 질의일 때 한국어 위키백과 검색이 연결한 Wikidata ID를 합친 뒤 SPARQL로 영화만 필터링한다. 한국어 위키백과 문서명은 공식·통용 한국어 제목 보완에 사용하고 제목·개봉연도·감독·제작국·고유 QID를 정규화한다. 한글 검색에서는 대한민국 영화를 우선하는 별도 랭킹을 적용한다.
- 영화 이미지: Wikimedia Commons의 파일별 라이선스와 저작자 정보를 함께 조회한다. 라이선스·출처를 표시할 수 있는 이미지만 노출하므로 결과에 따라 이미지가 없을 수 있고, 공식 포스터가 아닌 홍보 사진이나 스틸일 수 있다. 화면에서는 각 이미지 바로 아래에 출처 링크를 표시한다.
- Wikimedia 호출은 의미 있는 `User-Agent`를 보내고 동일 검색 결과를 서버 메모리에 5분간 캐시한다. 공개 배포 전 `WIKIMEDIA_USER_AGENT`에 실제 서비스 URL 또는 연락처를 설정한다.
- 음악 공급자: 인증키가 필요 없는 Apple iTunes Search API를 사용한다. KR 스토어가 주요 한국 가수 검색에도 빈 결과를 반환해 US 스토어와 한국어 표시 언어를 사용한다. 명백한 피아노·MR·노래방·커버·연주 버전은 제목 신호로 제외하고, 한글 가수 검색에서는 한글·K-Pop·한국 관련 신호를 우선한다. Apple 메타데이터만으로 원곡 여부를 확정할 수 없는 결과는 남을 수 있다. 화면 입력은 350ms 디바운스·이전 요청 취소를 적용하고, 서버는 동일 검색을 60초간 메모리 캐시한다.
- 음악 추천 화면은 Apple iTunes Search API의 앨범 아트를 해당 Apple 콘텐츠 링크와 가까이 표시한다. 프로모션 이미지 이용 조건 때문에 앨범 아트를 서버에 저장하거나 다운로드 공유 PNG에 합성하지 않는다. 미리듣기는 사용하지 않는다.
- 음악 대안: MusicBrainz는 키가 없지만 의미 있는 `User-Agent`와 초당 1회 제한 때문에 FastAPI 프록시가 필요하다. Spotify는 2026년 Development Mode의 Premium·사용자·쿼터 제약 때문에 MVP 기본 공급자로 사용하지 않는다.

두 공급자 모두 FastAPI를 거쳐 공통 `CatalogItem`으로 변환한다. 프론트엔드는 공급자 원시 응답을 모르며, 오래된 TMDB 선택 데이터가 남지 않도록 영화 세션 초안 키를 v3로 올렸다.

```text
영화: Browser → /api/catalog/movies/search → FastAPI Wikidata adapter → Wikidata + Wikimedia Commons
음악: Browser → /api/catalog/music/search → FastAPI iTunes adapter → Apple catalog
카드: Browser → /api/reports/{theme}/analyze → FastAPI AI service → Claude 또는 안전 카드
추천: Browser → /api/reports/{theme}/recommendations → Claude 후보 → 카탈로그 병렬 검증
```

## 11. 실제 분석으로 전환하는 순서

1. 프론트는 `POST /api/reports/{theme}/analyze`에 질문 ID·역할·콘텐츠·사용자 문구·건너뛰기 상태를 보낸다.
2. 서버는 질문 ID와 역할의 정확한 조합, 중복 질문, 전체 질문 포함 여부를 검증한다.
3. 정규화 서비스는 같은 공급자 ID의 콘텐츠를 하나로 묶되 등장한 모든 질문 역할을 Claude 입력에 보존한다.
4. Claude 어댑터는 공통 프롬프트와 테마 프롬프트, Pydantic 출력 모델을 사용한다. 프롬프트 파일은 `backend/app/prompts/`에서 별도로 리뷰한다.
5. 카드 출력은 짧은 스키마와 도메인 규칙만 통과시켜 먼저 반환한다. AI가 12초 안에 완성하지 못하면 답변 기반 안전 카드를 200으로 반환한다.
6. 추천은 카드와 동시에 별도 요청하며, Claude 후보 4개를 영화 Wikidata 또는 음악 Apple 카탈로그에서 병렬 검증해 최대 3개만 반환한다. 국내·해외 중심 판정 시 반대 시장 후보로 빈자리를 채우지 않는다. 추천 실패는 카드와 격리하고 화면에서 재시도한다.
7. 영화 추천 이미지는 Wikidata가 연결한 Commons 파일 중 크레딧 가능한 이미지만 사용한다. 한국어 공식 제목을 우선하지만 한국판 포스터는 가용성과 파일별 라이선스에 따라 보장하지 않는다.

