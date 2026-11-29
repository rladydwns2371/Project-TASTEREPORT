# Taste Report API

마지막 갱신: 2026-11-17

## 표기

- `Implemented`: 현재 코드에 존재하며 테스트된 계약
- `Proposed`: 방향을 맞추기 위한 초안이며 구현 전에 변경 가능

## Implemented

### `GET /api/health`

서버 실행 상태와 환경을 확인한다.

응답 `200`:

```json
{
  "status": "ok",
  "app": "Taste Report API",
  "environment": "development"
}
```

현재 구현:

- 라우터: `backend/app/api/routes/health.py`
- 테스트: `backend/tests/test_health.py`

### `GET /api/catalog/movies/search`

Wikidata에서 영화 제목을 검색하고 Wikimedia Commons에서 재사용 가능한 이미지를 조회한다. 한글 검색은 한국어 위키백과 검색 결과의 Wikidata ID를 후보에 보완해 한국어 별칭이 부족한 외국 영화도 찾는다. 별도 API 키는 필요하지 않으며 서버가 공급자 요청과 이미지별 라이선스 정보를 정규화한다.

Query:

- `query`: 2~100자의 검색어
- `page`: 현재 `1`만 지원

### `GET /api/catalog/music/search`

인증키가 필요 없는 Apple iTunes Search API에서 가수 또는 곡을 검색한다. 한국어 표시 언어를 요청하며, 명백한 피아노·MR·노래방·커버·연주 버전은 제외하고 한글 가수 검색에서는 한국 관련 신호를 우선 정렬한다.

Query:

- `query`: 2~100자의 검색어
- `entity`: `artist` 또는 `track`
- `limit`: 1~25, 기본값 15

두 검색 API의 응답 `200`:

```json
{
  "items": [
    {
      "provider": "wikidata",
      "provider_id": "Q488222",
      "item_type": "movie",
      "title": "괴물",
      "subtitle": "괴물",
      "detail": "봉준호",
      "release_year": 2006,
      "image_url": "https://upload.wikimedia.org/...",
      "external_url": "https://www.wikidata.org/wiki/Q488222",
      "image_credit": {
        "creator": "KIYOUNG KIM",
        "license": "CC BY 2.0",
        "source_url": "https://commons.wikimedia.org/wiki/File:...",
        "license_url": "https://creativecommons.org/licenses/by/2.0"
      }
    }
  ],
  "page": 1,
  "has_more": false,
  "attribution": {
    "provider": "wikidata",
    "label": "Wikidata · Wikimedia Commons",
    "notice": "영화 정보는 Wikidata, 이미지는 Wikimedia Commons의 파일별 라이선스를 따릅니다.",
    "url": "https://www.wikidata.org"
  }
}
```

`provider`는 `wikidata | itunes`, `item_type`은 `movie | artist | track`이다. 영화 이미지는 출처·저작자·라이선스를 함께 표시할 수 있는 경우에만 제공한다. 음악 응답은 같은 형태를 사용하며 이미지·세부 정보가 없을 수 있다. 공급자 원시 응답은 노출하지 않는다.

구현된 검색 오류:

| HTTP | 코드 | 의미 |
|---|---|---|
| `422` | FastAPI 검증 오류 | 검색어 길이·페이지·entity·limit가 잘못됨 |
| `429` | `RATE_LIMITED` | 외부 공급자 호출 제한 |
| `503` | `CATALOG_PROVIDER_UNAVAILABLE` | 외부 공급자 타임아웃·장애·잘못된 응답 |

현재 구현:

- 라우터: `backend/app/api/routes/catalog.py`
- 스키마: `backend/app/schemas/catalog.py`
- 어댑터: `backend/app/providers/wikidata.py`, `backend/app/providers/itunes.py`
- 테스트: `backend/tests/test_catalog.py`

### `POST /api/reports/{theme}/analyze`

`theme`은 `movie` 또는 `music`이다. 질문별 역할을 보존한 답변으로 공유 카드에 필요한 짧은 구조화 결과를 반환한다. Claude 호출은 12초로 제한하며 타임아웃·사용량 제한·출력 오류가 발생하면 동일 계약의 답변 기반 안전 카드를 HTTP 200으로 반환한다.

요청 핵심 형태:

```json
{
  "theme": "movie",
  "answers": [
    {
      "question_id": "movie_life_movie",
      "role": "core_positive_preference",
      "content": {
        "provider": "wikidata",
        "provider_id": "Q488222",
        "item_type": "movie",
        "title": "영화 제목",
        "release_year": 2024
      },
      "user_text": "친구에게 덧붙이고 싶은 말"
    }
  ]
}
```

영화 응답은 `generated_by`, `score`, `grade`, `character`, `one_liner`, `axes` 5개, `highlight`, `evidence` 2개, `representative_title`, `palette_id`를 포함한다. 음악은 점수·등급 대신 `rarity_percent`를 포함한다. `generated_by`는 `claude | fallback`이다.

유효한 요청은 AI 장애가 있어도 200을 반환한다. 만료·무효 API 키도 안전 카드로 전환되며 서버 로그에는 키 값 없이 인증 오류 종류만 남긴다. 질문 ID·역할·필수 질문 계약 오류만 422다. `generated_by`는 모델 출력이 아니라 서버가 실제 호출 경로에 따라 확정한다.

### `POST /api/reports/{theme}/recommendations`

분석과 동일한 요청 본문을 받는다. 프론트는 카드 요청과 동시에 시작하지만 카드 화면 전환을 이 응답까지 기다리지 않는다. Claude에게 후보 5개를 요청하고 3개보다 적으면 한 번 보정한다. 후보 수 부족만으로 구조화 응답 전체를 폐기하지 않으며, 영화는 Wikidata, 음악은 Apple 카탈로그에서 병렬 확인해 최대 3개를 반환한다.

```json
{
  "items": [
    {
      "title": "추천 제목",
      "creator": "감독 또는 아티스트",
      "release_year": 2024,
      "reason": "사용자 답변과 연결되는 짧은 이유",
      "origin": "korea",
      "genre": "드라마",
      "display_title": "추천 제목",
      "image_url": "https://...",
      "external_url": "https://..."
    }
  ],
  "complete": true,
  "message": null
}
```

일부 후보만 확인되면 확인된 항목과 `complete: false`를 반환한다. Claude·카탈로그 장애가 발생해도 빈 `items`와 재시도 메시지를 HTTP 200으로 반환해 카드 결과와 격리한다. Claude 인증 설정 오류는 `AI 연결 설정을 확인하지 못해 추천을 만들지 못했어요.`로 구분한다. 테마·답변 계약 오류만 422다.

## API 변경 규칙

- Implemented 계약을 바꾸면 프론트 사용처, 테스트, 이 문서를 같은 작업에서 갱신한다.
- Proposed 항목을 구현할 때 실제 스키마로 교체하고 Implemented로 이동한다.
- 공급자 원시 응답을 프론트 계약으로 직접 노출하지 않는다.
- 질문 ID와 역할 이름은 분석 품질에 영향을 주므로 임의로 변경하지 않는다.

