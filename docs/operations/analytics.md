# 이용 기록

갱신 2026-12-29. **구현했고 아직 켜지 않았다.** `VITE_POSTHOG_KEY`를 넣고 배포하면 시작된다.

## 1. 방식

PostHog 하나만 쓴다. 120KB짜리 SDK 대신 [공개 주소](https://posthog.com/docs/api/capture)로 이벤트만 직접 보낸다(`frontend/src/shared/measure.ts`). 무료 한도는 [월 100만 이벤트, 보관 1년](https://posthog.com/pricing)이다.

- 탭마다 무작위 번호 하나를 `sessionStorage`에 둔다. 쿠키가 없고, 탭을 닫으면 사라진다. **그래서 재방문은 알 수 없고 "방문자"는 탭의 수다.**
- 보낼 수 있는 값은 파일 맨 위의 타입이 전부다. 검색어, 작품, 쓴 글, AI의 글은 보내지 않는다. `e2e/measure.e2e.ts`가 한글이 하나라도 나가면 실패한다.
- 브라우저가 추적 거부(Do Not Track, Global Privacy Control)를 알리면 보내지 않는다. 광고 차단기를 쓰는 사람도 빠지므로 실제보다 적게 나온다.
- 안내는 `/privacy.html`에 있다. 이벤트를 더하면 이 문서와 함께 고친다.

## 2. 이벤트

모두에 `utm_*`과 `in_app`(instagram, kakaotalk 등 또는 none)이 붙는다.

| 이벤트 | 값 | 답하는 물음 |
|---|---|---|
| `visit` | | 어디서 왔나. 탭마다 한 번 |
| `quiz_start` | `theme` | 시작했나. 첫 답을 했을 때 |
| `question_done` | `theme`, `question`, `step`, `skipped` | 어디서 떠나나 |
| `search_missed` | `kind`, `had_results` | 찾지 못해 적은 그대로 답했나 |
| `search_error` | `kind`, `code` | 검색이 막혔나 |
| `analysis_start` / `analysis_done` / `analysis_failed` | `theme`, `seconds`, `by`(ai·rules), `reason` | AI 성공률과 시간 |
| `picks_done`, `pick_click` | `theme`, `count` / `position` | 추천의 가치 |
| `share_open`, `share_done`, `card_save`, `text_copy` | `theme` | 공유율 |
| `other_theme` | `to` | 두 번째 테마 |

- `card_save`는 버튼을 누른 것이다. 인앱 브라우저가 막아도 알 수 없다.
- `share_done`은 공유 창이 끝났다는 뜻이고, 실제로 올렸는지는 모른다.

## 3. PostHog에서 만들 화면(한 번, 20분)

1. **퍼널:** `visit` → `quiz_start` → `analysis_start` → `analysis_done` → (`share_done`, `card_save`, `text_copy` 중 하나). `utm_content`로 나누면 릴스별 전환이다.
2. **질문별 이탈:** `question_done`을 `step`으로 나눈 고유 사용자 수. `theme`마다 하나.
3. **유입:** `visit`을 `utm_medium`으로 나눔. `card`가 공유로 온 사람이다.
4. **인앱:** 1번 퍼널을 `in_app`으로 나눔.
5. **AI:** `analysis_done`을 `reason`으로 나눔. `rate_limited`가 보이면 한도에 닿은 것이다.

목표 값은 [2027-strategy.md](./2027-strategy.md) 5번에 있다.

## 4. 알림

따로 만들지 않는다. Anthropic Console의 지출 알림과 월 한도, 주간 확인으로 충분하다. 서버 로그에는 `AI budget stopped`가 남는다.

## 5. 도구를 비교한 기록

| 도구 | 무료 한도 | 질문별 퍼널 | UTM 전환 | 오류 알림 | 쿠키·저장 위치 | 화면 무게 |
|---|---|---|---|---|---|---|
| **PostHog** | [월 100만 이벤트](https://posthog.com/pricing) | 가능 | [자동](https://posthog.com/docs/data/utm-segmentation) | [가능](https://posthog.com/docs/error-tracking/alerts) | [쿠키 없이 가능](https://posthog.com/docs/libraries/js/persistence), [EU](https://posthog.com/docs/privacy/data-storage) | 120KB |
| GA4 | 한도를 찾지 못함 | [10단계까지](https://support.google.com/analytics/answer/9327974?hl=en) | 가능 | 없음 | 쿠키 | 160KB |
| Clarity | [없음](https://learn.microsoft.com/en-us/clarity/faq) | 세션 단위 | 필터 | 없음 | 쿠키 | 27KB |
| Cloudflare Web Analytics | 사이트 10개 | 맞춤 이벤트 없음 | [아직](https://developers.cloudflare.com/web-analytics/faq/) | 없음 | 미확인 | 10KB |
| Umami Cloud | [월 10만](https://umami.is/pricing) | 미확인 | 미확인 | 없음 | 쿠키 없음 | 4KB |
| **Sentry** | [월 오류 5천](https://sentry.io/pricing/) | 없음 | 없음 | 가능 | 미국·EU | 서버만 쓰면 0 |

- GA4는 영화 질문 11개와 시작·결과를 한 퍼널에 담지 못한다. AdSense와의 연결이 필요하거나 월 100만 이벤트를 넘으면 그때 더한다.
- 화면 녹화(Clarity, PostHog replay)는 쓰지 않는다. 사용자가 직접 쓴 문장이 찍힌다.
- 120KB는 인앱 브라우저에 가볍지 않다. 첫 화면이 뜬 뒤에 불러온다.

처음에는 PostHog SDK와 서버의 Sentry를 함께 쓰려 했다. 목표가 바뀌어 하나로 줄였다.
