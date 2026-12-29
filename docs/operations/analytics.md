# 사용자 분석과 모니터링

조사일 2026-12-29. **아직 수집을 시작하지 않았다.** 수집은 개인정보처리방침을 올리고 승인을 받은 뒤 켠다.

## 1. 선택

**PostHog(화면) + Sentry(서버만).** 둘 다 무료로 시작한다. 완료 수, AI 비용, 규칙 카드 비율은 서버 로그로도 센다.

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
- **쿠키 없는 방식의 대가:** 새로고침이나 다시 방문하면 새 사람으로 센다. 재방문을 재려면 브라우저에 식별자를 저장해야 한다. 처음에는 저장 없이 시작하고, 재방문은 "이 브라우저에서 처음인가"만 표시하는 값 하나로 어림한다. 이 값도 처리방침에 적는다.

## 2. 이벤트

값에는 아래 적은 것만 넣는다. 자동 수집(autocapture)은 끈다.

| 이벤트 | 값 | 답하는 물음 |
|---|---|---|
| `visit` | UTM, 인앱 브라우저 종류, 첫 방문인지 | 어디서 왔나 |
| `quiz_start` | `theme` | 시작률 |
| `question_done` | `theme`, `question_id`, `step`, `skipped` | 어디서 떠나나 |
| `search_failed` | `theme`, `question_id`, `kind`(없음·오류·제한) | 검색이 막나 |
| `analysis_done` | `theme`, `seconds`, `by`(claude·fallback), `reason` | AI 성공률과 시간 |
| `picks_done` | `theme`, `count`, `seconds` | 추천 성공률 |
| `pick_click` | `theme`, `position` | 추천의 가치 |
| `card_save` | `theme`, `in_app` | 저장 시도 |
| `share_try` / `share_done` | `theme`, `way`(시스템·복사) | 공유율 |
| `other_theme` | `from`, `to` | 두 번째 테마 |

**절대 보내지 않는 것:** 검색어, 고른 작품·가수 이름, 직접 쓴 문장, AI가 쓴 별명과 총평, 점수와 음악 나이.

- 저장은 시도만 잴 수 있다. 인앱 브라우저가 내려받기를 막아도 앱은 모른다.
- `share_done`은 시스템 공유 창이 끝났다는 뜻이다. 실제로 올렸는지는 알 수 없다.
- 방문자 한 명이 이벤트 8~15개를 만든다. 월 방문 7만~10만 명에서 무료 한도에 닿는다. 카드를 등록하지 않으면 과금 대신 수집이 멈춘다.

## 3. 볼 숫자

북극성 지표: **완료한 사람 수 × 공유율**.

| 지표 | 계산 | 고칠 신호(첫 목표, 판단) |
|---|---|---|
| 시작률 | `quiz_start` / `visit` | 40% 아래 |
| 완료율 | `analysis_done` / `quiz_start` | 50% 아래 |
| 질문별 이탈 | 앞뒤 `question_done` | 한 질문에서 8% 넘음 |
| AI 카드 비율 | `by=claude` / 전체 | 95% 아래 |
| 공유율 | (`share_done` + `card_save`) / `analysis_done` | 15% 아래 |
| 카드 유입 | `utm_medium=card` 방문 / 공유 | 0에 가까움 |

기준값은 실제 데이터가 없을 때 정한 것이다. 방문자 300명이 모이면 다시 정한다.

## 4. 알림

- Sentry: 서버 예외, `AI budget stopped` 로그(비용 한도에 닿음)
- Anthropic Console: 월 지출 한도와 알림
- Google Cloud: 예산 50%·90% 알림과 지출 상한
- 사이트가 살아 있는지: 무료 확인 서비스로 `/api/health`를 5분마다. 서버를 깨워 두는 효과도 있으나 Cloud Run 사용량이 조금 는다

## 5. 개인정보처리방침에 적을 것

근거: [개인정보 보호법 30조](https://casenote.kr/법령/개인정보_보호법/제30조)와 개인정보보호위원회 [작성지침](https://www.privacy.go.kr/front/bbs/bbsView.do?bbsNo=BBSMSTR_000000000049&bbscttNo=20885).

- 자동 수집 장치(쿠키 등)의 목적과 거부 방법
- 답변이 분석을 위해 Anthropic(미국)으로 전송된다는 것, 우리 서버에 저장하지 않는다는 것
- 처리를 맡긴 곳의 이름을 빠짐없이("등"으로 줄이지 않음): Anthropic, Google Cloud, Cloudflare, PostHog, Sentry
- 해외 이전 항목, 광고 사업자의 태그와 거부 방법
- IP 주소: 호출 제한을 위해 서버 메모리에서 한 시간 동안 쓰고 저장하지 않는다. 다만 호스팅 회사의 접속 기록에는 남는다

동의 창이 한국 사용자에게 필요한지는 이 조사로 확정하지 못했다.
