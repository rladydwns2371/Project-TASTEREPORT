# Taste Report API

마지막 갱신: 2026-12-28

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

영화 제목을 찾는다. 서버 메모리의 영화 목록(한국어 위키백과에 문서가 있는 28,585편, Wikidata CC0)에서 먼저 찾고, 필요하면 온라인 검색을 더한다. 별도 API 키는 필요하지 않다.

Query:

- `query`: 1~100자의 검색어. 초성(`ㅎㅇㅈ`), 입력 중인 글자(`인텃`), 헷갈리는 모음(`메트릭스`), 원제를 알아듣는다.
- `scope`: `index` 또는 `all`, 기본값 `all`
  - `index`: 영화 목록에서만 찾아 바로 응답한다. 외부 호출이 없다.
  - `all`: 목록 결과를 앞에 두고 Wikidata, 한국어 위키백과, 영어 위키백과의 결과를 뒤에 잇는다.
- `page`: `1`만 지원

화면은 글자를 칠 때마다 `scope=index`를 부른다. 목록에 결과가 없거나 사용자가 더 찾기를 누르면 `scope=all`을 부른다. 온라인 결과는 목록 결과 아래에 붙으므로 이미 보여 준 순서가 바뀌지 않는다.

### `GET /api/catalog/music/search`

인증키가 필요 없는 Apple iTunes Search API에서 가수 또는 곡을 검색한다. 한국어 표시 언어를 요청하고, 반주·노래방·커버·연주 버전으로 확인되는 결과를 뺀다. 한글로 찾으면 한국 관련 신호가 있는 결과를 앞에 둔다.

Query:

- `query`: 1~100자의 검색어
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
      "original_title": null,
      "subtitle": null,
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
    "notice": "영화 정보는 Wikidata(CC0)에서 가져와요. 이미지는 라이선스를 확인한 것만 보여드려요.",
    "url": "https://www.wikidata.org/"
  }
}
```

`provider`는 `wikidata | itunes`, `item_type`은 `movie | artist | track`이다. `original_title`은 `title`이 한국어 제목일 때의 원제다. `has_more`는 온라인에서 더 찾을 수 있다는 뜻이다. 초성, 한 글자, `ㅠㅠ`처럼 온라인에서 찾을 수 없는 말이면 `false`다. 영화 이미지는 출처·저작자·라이선스를 함께 표시할 수 있는 경우에만 제공한다. 음악 응답은 같은 형태를 사용하며 이미지·세부 정보가 없을 수 있다. 공급자 원시 응답은 노출하지 않는다.

구현된 검색 오류:

| HTTP | 코드 | 의미 |
|---|---|---|
| `422` | FastAPI 검증 오류 | 검색어 길이·scope·page·entity·limit가 잘못됨 |
| `429` | `RATE_LIMITED` | 외부 공급자의 호출 제한. 다시 불러도 되는 때까지 남은 초를 `Retry-After` 헤더와 본문의 `retry_after`로 알려 준다 |
| `503` | `CATALOG_PROVIDER_UNAVAILABLE` | 외부 공급자의 타임아웃·장애·잘못된 응답 |

```json
{
  "error": {
    "code": "RATE_LIMITED",
    "message": "영화 검색 요청이 몰려 잠깐 쉬고 있어요.",
    "retry_after": 6
  }
}
```

제한이 걸린 동안에는 서버가 외부를 다시 부르지 않고 남은 시간을 바로 응답한다. 화면은 그 시간을 센 뒤 스스로 이어서 찾는다. `scope=index`는 외부를 부르지 않으므로 `429`와 `503`이 없다.

현재 구현:

- 라우터: `backend/app/api/routes/catalog.py`
- 스키마: `backend/app/schemas/catalog.py`
- 영화 목록: `backend/app/providers/film_index.py`, `backend/app/data/films.tsv`
- 어댑터: `backend/app/providers/wikidata.py`, `backend/app/providers/itunes.py`
- 테스트: `test_catalog.py`, `test_film_index.py`, `test_wikidata.py`, `test_itunes.py`, `test_core.py`

### `POST /api/reports/{theme}/analyze`

`theme`은 `movie` 또는 `music`이다. 질문별 역할을 보존한 답변으로 공유 카드에 필요한 짧은 구조화 결과를 반환한다. Claude 호출은 25초로 제한하며, 카드를 받지 못하면 같은 계약의 규칙 카드를 HTTP 200으로 반환한다.

요청:

```json
{
  "theme": "movie",
  "answers": [
    {
      "question_id": "movie_life_movie",
      "role": "core_positive_preference",
      "contents": [
        {
          "provider": "wikidata",
          "provider_id": "Q488222",
          "item_type": "movie",
          "title": "괴물",
          "detail": "봉준호",
          "release_year": 2006
        }
      ],
      "options": [],
      "user_text": null,
      "skip_reason": null,
      "skipped": false
    }
  ]
}
```

- `answers`에는 테마의 모든 질문이 한 번씩 들어간다. 질문 ID와 역할의 짝이 맞지 않으면 422다.
- `contents`는 최대 5개, `options`는 최대 20개, `user_text`는 최대 300자다.
- 콘텐츠의 `provider_id`는 100자, `title`과 `subtitle`은 200자, `detail`은 300자까지다. 화면이 이 길이에 맞춰 잘라 보낸다.
- `provider`는 `wikidata | itunes | manual`이다. `manual`은 카탈로그에서 찾지 못해 사용자가 직접 적은 제목이다.
- `skip_reason`은 `forgot | no_music | no_specific_song`이다. 음악을 듣지 않는다는 답과 정해 둔 곡이 없다는 답을 구분한다.

영화 응답: `theme`, `score`(0~100), `grade`, `character`, `one_liner`, `axes` 5개, `highlight`, `evidence` 2개, `representative_title`, `palette_id`, `generated_by`, `fallback_reason`

음악 응답: 점수와 등급 대신 `rarity_percent`(1~50), `taste_age`(10~70), `taste_age_label`, `teto_percent`와 `egen_percent`(합 100), `energy_reason`을 포함한다.

`grade`와 `egen_percent`는 모델에게 묻지 않고 서버가 `score`와 `teto_percent`로 계산한다. 모델이 맞지 않는 등급이나 합계를 써서 카드 전체를 버리는 일을 막는다.

`character`는 `name`, `emoji`, `tagline`, `keywords` 3개, `visual_id`(`cat | fox | robot | alien | bear | unicorn`)다. `evidence`의 `question_id`는 실제로 답한 질문이어야 한다. `options`, `contents`, `user_text`, `skip_reason` 가운데 하나라도 있으면 답한 것으로 본다. 요청에 없거나 답하지 않은 질문을 근거로 든 카드는 버리고 규칙 카드로 바꾼다.

`generated_by`는 `claude | fallback`이며 모델의 출력이 아니라 서버가 실제 호출 경로에 따라 정한다. `fallback`일 때 `fallback_reason`이 이유를 알려 준다.

| `fallback_reason` | 의미 |
|---|---|
| `not_configured` | API 키가 없거나 인증에 실패함. 다시 시도해도 같으므로 화면이 재시도를 권하지 않는다 |
| `timeout` | 25초 안에 답이 오지 않음 |
| `rate_limited` | Claude의 호출 제한, 또는 서버가 정한 비용 한도나 주소별 요청 한도에 닿음 |
| `unavailable` | Claude의 장애 또는 연결 실패 |
| `invalid_output` | 형식이나 근거 질문이 맞지 않음 |

유효한 요청은 AI 장애가 있어도 200을 반환한다. 서버 로그에는 테마, 걸린 시간, 오류 종류만 남고 키와 답변은 남지 않는다.

현재 구현:

- 라우터: `backend/app/api/routes/reports.py`
- 스키마: `backend/app/schemas/reports.py`
- 입력 조립과 결과 검사: `backend/app/services/report_analysis.py`
- 규칙 카드: `backend/app/services/fallback_report.py`
- 테스트: `test_reports.py`, `test_fallback_report.py`. 질문 ID와 역할은 `frontend/src/themes/themes.test.ts`가 화면의 질문지와 비교한다.

### `POST /api/reports/{theme}/recommendations`

분석과 동일한 요청 본문을 받는다. 프론트는 카드 요청과 동시에 시작하지만 카드 화면 전환을 이 응답까지 기다리지 않는다. Claude가 후보를 적고, 카탈로그가 실제로 있는 작품을 확인하고, Claude가 그 목록에서 네 개를 고르며 이유를 쓴다.

- **영화:** 후보는 영화 열 편이다. 영화 목록과 Wikidata에서 제목과 감독을 확인한다. 고를 수 있는 영화가 3편보다 적으면 앞서 적은 제목을 알려 주고 후보를 한 번 더 받는다.
- **음악:** 후보는 아티스트 여섯 팀이다. Apple 카탈로그에서 그 아티스트들의 실제 곡을 가져온다.

이미 고른 작품과 가수, 고른 영화의 다른 편은 목록에서 뺀다. 고른 작품이 모두 한국 작품이거나 모두 해외 작품이면 후보도 같은 쪽만 남긴다. 제목, 감독이나 가수, 연도는 카탈로그의 값이고 `reason`과 `genre`만 Claude의 답이다. 최대 3개를 돌려주며 전체 과정은 25초를 넘기지 않는다.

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
      "external_url": "https://...",
      "image_credit_label": "저작자 · 라이선스",
      "image_credit_url": "https://..."
    }
  ],
  "complete": true,
  "message": null,
  "retryable": true
}
```

세 분석 API는 `Server-Timing` 헤더로 단계별 시간과 개수를 알려 준다. 브라우저 개발자 도구의 네트워크 탭에서 볼 수 있고, 추천이 세 개가 안 될 때 후보가 어느 단계에서 빠졌는지 알 수 있다. 작품 이름과 답변은 넣지 않는다.

```text
Server-Timing: claude;dur=2975;desc="547 tokens", catalog;dur=1;desc="10 of 10 films found, 9 to choose from", claude;dur=2537;desc="400 tokens"
```

추천을 만들지 못해도 HTTP 200으로 응답해 카드 결과와 격리한다. 테마·답변 계약 오류만 422다.

| 상황 | `items` | `message` | `retryable` |
|---|---|---|---|
| 일부만 확인됨 | 1~2개 | 실제로 있는지 확인된 작품만 먼저 보여드려요. | `true` |
| 확인된 작품이 없음 | 없음 | 이번에는 실제로 확인되는 추천작이 없었어요. 다시 받아볼까요? | `true` |
| 카탈로그 장애 | 없음 | 추천작이 실제로 있는지 확인하지 못했어요. 잠시 후 다시 시도해 주세요. | `true` |
| Claude 장애 | 없음 | 추천을 잠시 준비하지 못했어요. 다시 시도해 주세요. | `true` |
| API 키 없음·인증 실패 | 없음 | 지금은 AI 추천이 연결되어 있지 않아요. | `false` |

### `POST /api/reports/{theme}/fan-line`

분석과 동일한 요청 본문을 받아, 가장 좋아한다고 고른 작품이나 가수의 팬끼리 통하는 한 문장을 돌려준다. 프론트는 카드, 추천과 동시에 요청하고 도착하는 대로 캐릭터 아래에 채운다.

```json
{ "about": "헤어질 결심", "line": "사흘 늦은 택배를 받아 들고 굳이 마침내라고 하죠." }
```

- 영화는 인생 영화, 올해의 영화, 취향 영화들 순으로, 음악은 가장 좋아하는 가수, 요즘 TOP 3, 더 보여 주고 싶은 노래 순으로 첫 작품 하나를 고른다.
- Claude에는 그 작품의 제목과 감독·가수·연도만 보낸다. 사용자가 쓴 글과 다른 답은 보내지 않는다.
- 같은 작품의 문장은 서버 메모리에 24시간 둔다. 서버가 새로 켜지면 사라진다.
- 모르는 작품, 고른 작품 없음, 길이나 통계 표현의 규칙 위반, Claude 장애일 때는 모두 HTTP 200에 `about`과 `line`이 `null`이고, 화면은 그 자리를 없앤다. 테마·답변 계약 오류만 422다.
- 구현: `backend/app/services/fan_line.py`, `backend/app/prompts/fan_line.py`. 테스트: `test_fan_line.py`

## API 변경 규칙

- Implemented 계약을 바꾸면 프론트 사용처, 테스트, 이 문서를 같은 작업에서 갱신한다.
- Proposed 항목을 구현할 때 실제 스키마로 교체하고 Implemented로 이동한다.
- 공급자 원시 응답을 프론트 계약으로 직접 노출하지 않는다.
- 질문 ID와 역할 이름은 분석 품질에 영향을 주므로 임의로 변경하지 않는다.

