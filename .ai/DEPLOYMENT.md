# Deployment Checklist

마지막 갱신: 2026-12-28

이 문서는 Taste Report를 공개 배포할 때 한 항목씩 확인하기 위한 체크리스트다. 현재 배포 목적은 비상업 공개 운영이다. 지금 배포할 때의 순서는 `docs/operations/launch-checklist.md`에 있다. 화면은 Firebase, 서버는 Vercel에 배포되어 있다. 직접 확인한 항목만 완료로 표시하고, Vercel 설정 화면에서만 볼 수 있는 항목은 비워 둔다.

## 1. 확정된 배포 방향

- [x] 1차 배포 목적은 비상업 개인 과제 발표다.
- [x] 초기 후보는 Vercel Hobby 플랜이다.
- [x] 같은 Git 저장소를 프론트엔드와 백엔드의 Vercel 프로젝트 2개로 연결한다.
- [x] 프론트엔드는 `frontend/`의 Vite 정적 빌드로 배포한다.
- [x] 백엔드는 `backend/`의 FastAPI 앱을 Vercel Python Function으로 배포한다.
- [x] 데이터베이스, 회원가입, 영구 결과 URL은 이번 배포 범위에 넣지 않는다.
- [x] 실제 배포 후 측정 결과가 발표 UX 기준을 충족하는지 확인한다. (2번의 기준 네 가지 충족)

현재 연결 형태:

```text
Browser
  -> https://tastereport.web.app               정적 화면(Firebase Hosting, 공식 주소)
  -> https://taste-report-api.vercel.app/api   화면이 직접 호출
       -> Wikidata / Wikipedia / Apple / Claude
```

- 화면은 rewrite 없이 `VITE_API_BASE_URL`로 백엔드를 직접 부른다. 백엔드의 CORS 응답이 화면 주소를 허용하는 것을 확인했다.
- `main`에 합치면 Vercel의 서버가 운영 환경에 배포된다. `frontend/`가 바뀌었으면 GitHub Actions가 화면을 검사한 뒤 Firebase에 배포한다(6-1번). GitHub 커밋 상태의 `Vercel – taste-report-api`에서 결과를 본다.
- 다른 브랜치를 push하면 미리보기 배포가 생긴다. 미리보기는 Vercel에 로그인해야 열리고, 운영 API가 미리보기 주소를 허용하지 않아 검색과 분석은 연결되지 않는다. 화면을 보는 용도로만 쓴다.

## 2. 콜드 스타트 조사 결과

### 확인된 동작

- Vercel Function은 요청이 없으면 0으로 축소될 수 있어 낮은 트래픽 이후 첫 요청에 콜드 스타트가 발생할 수 있다.
- 직전 요청 뒤 인스턴스가 남아 있거나 이미 처리 중인 인스턴스에 여유가 있으면 같은 인스턴스를 재사용한다. 모든 요청이 새 Python 프로세스를 시작하는 것은 아니다.
- 신규 프로젝트에는 Fluid Compute가 기본 활성화되며 Python 런타임을 지원한다. 기존 인스턴스 우선 사용, 동시 요청 처리, 프로덕션 배포 사전 워밍으로 콜드 스타트 빈도와 영향을 줄인다.
- Vercel은 FastAPI 앱 전체를 하나의 Function으로 제공한다. 따라서 `/api/health`가 같은 배포의 Python 런타임을 먼저 초기화하는 워밍 요청으로 작용할 가능성이 있다.
- 정확한 Python 콜드 스타트 시간과 인스턴스 유휴 유지 시간은 보장값으로 공개되어 있지 않다. 로컬 실행 시간으로 추정하지 않고 실제 Production 배포에서 측정해야 한다.
- 정적 프론트 HTML·CSS·JavaScript는 CDN에서 제공되므로 콜드 스타트 우려는 백엔드 API 첫 호출에 한정된다.

### 현재 프로젝트에 미치는 영향

- 서버는 시작할 때 영화 목록 28,585편을 읽는다(개발 컴퓨터에서 0.9초, 메모리 31MB). 첫 응답이 그만큼 늦어질 수 있어, 화면이 뜬 뒤 `/api/health`를 불러 첫 검색 전에 서버를 깨운다.
- 영화 검색은 대부분 외부 호출 없이 메모리에서 끝난다. 온라인 영화 검색과 음악 검색은 `Python 초기화 + 외부 카탈로그 호출` 시간이 합쳐질 수 있다.
- 카드 생성은 `Python 초기화 + Claude 호출`이 합쳐질 수 있지만 Claude 자체 제한은 25초이며 실패 시 규칙 카드로 전환한다.
- 카드와 추천 요청은 동시에 시작하므로 차가운 상태에서 동시 요청이 들어올 때 실제로 같은 인스턴스를 재사용하는지 배포 환경에서 확인해야 한다.
- 영화 6시간·음악 1시간 인메모리 캐시와 호출 제한 기억은 인스턴스가 유지되는 동안에만 유효하다. 새 인스턴스나 다른 인스턴스와 공유되지 않으며 정확성에는 영향이 없지만 외부 호출량은 늘 수 있다.

### 측정 결과

2026-12-27, 한국의 개발 컴퓨터에서 운영 API(당시 배포된 이전 버전)를 부른 값이다.

| 요청 | 시간 |
|---|---|
| 한동안 요청이 없던 뒤 첫 `/api/health` | 3.71초 |
| 바로 이어서 5회 | 0.63 / 0.28 / 0.26 / 0.28 / 0.28초 (가운데 값 0.28초) |
| 같은 날 다른 때의 첫 요청 `/` | 4.24초, 다음 health 0.51초 |
| 화면 HTML | 0.10초 |

응답 헤더 `X-Vercel-Id: icn1::iad1::…`에서 요청은 서울로 들어오지만 Function은 미국 동부(`iad1`)에서 실행되는 것을 확인했다.

2026-12-28, 같은 컴퓨터에서 지금 버전을 부른 값이다.

| 요청 | 시간 |
|---|---|
| 26분 동안 부르지 않은 뒤 첫 `/api/health` | 5.37초 |
| 그 요청을 시작하고 8초 뒤의 영화 목록 검색 두 번 | 0.30 / 0.22초 |
| 온라인 영화 검색, 바로 이어서 같은 검색 | 1.80초(다른 때 3.55초), 0.31초 |
| 음악 검색, 바로 이어서 같은 검색 | 0.61초(다른 때 1.07초), 0.27초 |
| 카드, 서버가 켜져 있을 때 (49장) | 3.0~5.8초, 가운데 값 3.8초 |
| 카드, 열두 명이 한꺼번에 요청해 서버를 새로 켤 때 (23장) | 8.7~10.2초 |
| 추천 (48번) | 5.2~12.7초, 가운데 값 6.5초 |

- 화면이 뜨자마자 `/api/health`를 부르므로, 첫 화면을 읽고 첫 질문에 답하는 동안 서버가 준비된다.
- 서버를 새로 켜는 데 5~6초가 걸린다. 카드에서 Claude가 쓰는 시간은 새 서버에서도 3~4초로 같다. 개발 컴퓨터에서 재면 켜지는 시간 4초 가운데 Anthropic SDK를 읽는 데 2.4초, 영화 목록을 읽는 데 0.8초를 쓴다.
- 요청 열두 개가 한꺼번에 오면 일고여덟 개가 새 서버를 기다렸다. 발표처럼 여러 명이 동시에 쓰는 자리에서는 카드가 10초쯤 걸릴 수 있다.

### 배포 후 측정 절차

- [ ] Vercel Production 배포에서 Fluid Compute 활성 상태를 확인한다.
- [x] `GET /api/health`의 한동안 요청이 없던 뒤 첫 응답 시간을 기록한다. (26분 쉰 뒤 5.37초)
- [x] 바로 이어서 `GET /api/health`를 5회 호출해 웜 응답 시간을 기록한다.
- [x] 영화 목록 검색(`scope=index`)과 온라인 검색(`scope=all`)의 시간을 구분해 기록한다.
- [x] 음악 검색 1회차와 동일 검색 2회차 시간을 구분해 기록한다.
- [x] 실제 영화 답변으로 카드와 추천 완료 시간을 각각 기록한다.
- [x] 실제 음악 답변으로 카드와 추천 완료 시간을 각각 기록한다.
- [ ] Production과 Preview의 체감 차이를 혼동하지 않고 발표 링크는 Production URL로 검증한다.
- [ ] 브라우저 모바일 네트워크와 교실 Wi-Fi에서 최소 한 번씩 전체 흐름을 확인한다.

초기 발표 UX 기준은 다음처럼 두고 실제 측정 후 조정한다.

- 웜 `health`: 1초 이내 (충족)
- 첫 검색 결과 표시: 4초 이내를 목표 (충족)
- 카드 결과 화면: 기존 목표인 15초 이내 또는 규칙 카드 전환 (충족)
- 추천: 카드 화면을 막지 않고 늦게 도착해도 독립 표시 (충족)

### 지연이 클 때 적용할 순서

1. Fluid Compute 활성 여부와 Production 배포 여부를 먼저 확인한다.
2. Vercel 로그에서 Function 시작 지연과 외부 API 대기 시간을 분리한다.
3. 한국 발표 사용자를 기준으로 Function region을 `icn1`로 둘지, 외부 API 접근이 유리한 기본 `iad1`을 유지할지 실제 측정으로 비교한다. 지금은 `iad1`이다. 영화 검색이 대부분 메모리에서 끝나게 되어 `icn1`의 이점이 커졌다.
4. 사용자가 질문을 푸는 동안 백엔드를 준비할 수 있도록 첫 화면에서 `/api/health`를 한 번 호출한다. (적용함: `frontend/src/main.tsx`)
5. 발표 직전 수동 health 호출은 보조 수단으로만 사용하며 인스턴스 유지 보장으로 간주하지 않는다.
6. 그래도 첫 API 지연이 발표 UX를 해치면 백엔드만 상시 실행 가능한 플랫폼으로 분리한다.

## 3. 배포 전 저장소 점검

2026-12-28 기준:

- [x] 백엔드 pytest 187개와 Ruff를 통과시킨다.
- [x] 프론트 `pnpm typecheck`, `pnpm test` 76개, `pnpm test:e2e` 46개, `pnpm build`를 통과시킨다.
- [x] `.env`, API 키, 원문 사용자 답변이 Git에 포함되지 않았는지 확인한다.
- [x] 배포할 변경을 `main`에 합친다.

## 4. 백엔드 Vercel 프로젝트

- [x] 동일 저장소를 새 Vercel 프로젝트로 가져온다.
- [x] Root Directory를 `backend`로 설정한다.
- [x] Vercel이 `app/main.py`의 `app`을 FastAPI 엔트리포인트로 감지하는지 확인한다.
- [ ] 자동 감지가 불명확하면 `pyproject.toml`의 `[tool.vercel]`에 `entrypoint = "app.main:app"`을 명시한다.
- [ ] Python 3.12와 런타임 의존성 설치가 성공하는지 확인한다.
- [x] Production의 `/api/health`와 `/docs`가 응답하는지 확인한다.
- [x] Production의 `/api/catalog/movies/search?query=ㅎㅇㅈ&scope=index`가 헤어질 결심을 돌려주는지 확인한다(2026-12-27 확인). `app/data/films.tsv`가 Function에 들어 있다는 뜻이다. 이 파일이 없으면 서버가 시작하지 못한다. Vercel 문서상 Python Function은 프로젝트 파일을 모두 포함하고, 패키지로 설치해도 들어가도록 `pyproject.toml`의 package-data에 넣어 두었다.
- [ ] Python Runtime이 현재 Beta라는 점을 발표용 운영 위험으로만 기록하고 실제 장애 여부는 smoke test로 판단한다.

## 5. 백엔드 환경 변수

Vercel Dashboard의 Production 환경 변수에 등록한다. `.env` 파일 자체를 배포하지 않는다.

- [x] `APP_ENV=production`
- [ ] `APP_NAME=Taste Report API`
- [ ] `API_PREFIX=/api`
- [x] `ANTHROPIC_API_KEY` (2026-12-27에 새 키로 교체, 카드와 추천이 Claude로 나오는 것을 확인)
- [ ] `ANTHROPIC_MODEL=claude-haiku-5-5`
- [ ] `FAN_LINE_ENABLED`는 비워 두면 켜진다. 끄려면 `false`를 넣는다.
- [ ] `FAN_LINE_MODEL`은 비워 두면 `claude-sonnet-5-6`이다. 이 한 문장은 처음 묻는 작품마다 약 $0.007이 든다(2026-12-28에 비교 시험의 토큰 수로 계산).
- [ ] `ANALYSIS_EFFORT=low`
- [ ] `ANALYSIS_MAX_RETRIES=0`
- [ ] `AI_DAILY_BUDGET_USD`, `AI_MONTHLY_BUDGET_USD`, `AI_HOURLY_REQUESTS_PER_IP`, `AI_DAILY_REQUESTS_PER_IP`. 비워 두면 $1, $10, 60회, 200회다. 급하면 `AI_ENABLED=false`로 Claude만 끈다
- [ ] `WIKIMEDIA_USER_AGENT`에 실제 배포 URL 또는 연락처 포함. 온라인 영화 검색의 한도가 분당 10회에서 200회로 늘어난다. 빠져 있으면 서버가 시작할 때 로그에 경고를 남긴다.
- [ ] `CATALOG_TIMEOUT_SECONDS=8`
- [ ] `CATALOG_MAX_RETRIES=1`
- [x] 직접 교차 출처 호출을 사용하므로 `FRONTEND_ORIGINS`에 실제 프론트 Production URL 등록
- [x] 환경 변수 변경 뒤 새 Production 배포를 실행한다.

예전 안내에 있던 `ANALYSIS_MAX_TOKENS`와 `ANALYSIS_TIMEOUT_SECONDS`는 더 읽지 않는다. 이미 등록했다면 남겨 두어도 영향이 없다.

키를 만들 때는 다음을 지킨다([공식 문서](https://platform.claude.com/docs/en/manage-claude/api-keys)).

- Expires는 `Never`나 교체할 날짜로 정한다. 만들 때만 정할 수 있고, 만료된 키는 되살릴 수 없다. 만료된 키로 부르면 401이 돌아온다.
- Scope는 작업 공간 하나로 정한다. 조직 전체로 정하면 요청마다 작업 공간 ID를 보내야 해서 지금 코드로는 400이 난다.
- 서버의 비용 한도는 인스턴스마다 따로 세므로 Console의 Spend limits에서 월 한도를 함께 정한다.

키를 교체한 뒤에는 `/api/health`만으로 끝내지 않는다. health는 외부 AI 인증을 확인하지 않으므로 영화·음악의 카드와 추천을 각각 한 번 실제 호출하고 `generated_by: claude`, 추천 1개 이상을 확인한다. 만료·무효 키는 `fallback_reason: not_configured`인 규칙 카드와 `retryable: false`인 추천 응답으로 나타난다.

`ANTHROPIC_API_KEY`는 백엔드 프로젝트에만 둔다. `VITE_` 변수에는 비밀값을 넣지 않는다.

## 6. 프론트엔드 Vercel 프로젝트(2026-12-30에 지움)

화면은 6-1번의 Firebase로 옮겼다. 아래는 지난 기록이다.

- [x] 동일 저장소를 두 번째 Vercel 프로젝트로 가져온다.
- [x] Root Directory를 `frontend`로 설정한다.
- [ ] Framework Preset이 Vite인지 확인한다.
- [ ] Build Command가 `pnpm build`, Output Directory가 `dist`인지 확인한다.
- [x] rewrite를 쓰지 않으므로 `VITE_API_BASE_URL=https://<backend>/api`를 설정하고 CORS를 확인한다.
- [ ] 이용 기록을 켤 때 `VITE_POSTHOG_KEY`를 넣는다. EU가 아닌 지역이면 `VITE_POSTHOG_HOST`도 넣고 `privacy.html`을 고친다.
- [x] 새 버전 배포 뒤 HTML에 `og:image` 주소가 들어 있는지 확인한다. Vercel이 알려 주는 운영 주소를 쓰므로 `VITE_SITE_URL`은 비워 두어도 된다.
- [x] 테마 선택부터 질문지, 검색, 분석, 추천, PNG 저장까지 Production URL에서 확인한다. (2026-12-28, 데스크톱 Chrome의 휴대폰·데스크톱 크기)

## 6-1. Firebase Hosting의 화면

프로젝트 `tastereport-ce41d` 안의 사이트 `tastereport`다. 공개 설정은 `frontend/.env.firebase`, 배포 설정은 `frontend/firebase.json`에 있다.

`.github/workflows/frontend.yml`이 PR에서는 테스트와 빌드만 하고, `main`에서는 통과한 화면을 배포한다. 배포 키는 GitHub Secret `FIREBASE_SERVICE_ACCOUNT_TASTEREPORT_CE41D`에만 둔다. 아래는 Actions를 쓸 수 없을 때 직접 배포하는 방법이다.

```powershell
cd frontend
pnpm build:firebase
npx firebase-tools deploy --only hosting
```

- [x] 백엔드의 `FRONTEND_ORIGINS`에 `https://tastereport.web.app`을 넣고 다시 배포했다(2026-12-30).
- [x] 새 주소에서 영화와 음악의 분석, 추천, 카드 저장을 확인했다(2026-12-30, 휴대폰 크기의 Chrome).
- [ ] 이용 기록을 켤 때 `VITE_POSTHOG_KEY`를 `.env.firebase`에도 넣는다.
- 무료(Spark) 전송량은 [월 10GB](https://firebase.google.com/docs/hosting/usage-quotas-pricing)이고, 넘으면 다음 달까지 화면이 꺼진다. 첫 방문이 약 264KB라 월 약 3만 8천 명분이다.

## 7. 비용·보안·운영 주의점

- [ ] Vercel Hobby가 비상업 개인 과제 용도에 맞는지 유지한다. 수익화·광고·상시 상업 운영으로 바뀌면 플랜을 재검토한다.
- [ ] Vercel 무료 배포와 별개로 Anthropic API 비용이 발생함을 확인한다.
- [ ] Anthropic 계정에 사용량 또는 결제 한도를 설정한다.
- [ ] 공개 분석 API의 무단 반복 호출 위험을 확인한다.
- [ ] 발표 기간과 예상 사용자 수를 정하고, 필요하면 간단한 rate limit·CAPTCHA·배포 보호 중 하나를 적용한다.
- [ ] 사용자 답변과 API 키가 Vercel 로그에 출력되지 않는지 확인한다.
- [ ] Hobby 런타임 로그 보존이 짧으므로 발표 전에 오류 재현과 확인 절차를 준비한다.
- [ ] 발표 종료 뒤 링크를 계속 공개할지, 배포를 일시 중지하거나 제거할지 결정한다.

## 8. 발표 직전 점검

- [ ] Production URL을 시크릿 창과 모바일에서 연다.
- [ ] 영화와 음악 흐름을 각각 한 번 완주한다.
- [ ] Claude 실패 시 규칙 카드와 그 이유가 표시되는지 확인한다.
- [ ] 추천 실패가 카드 결과를 막지 않는지 확인한다.
- [ ] PNG 저장 결과를 확인한다.
- [ ] 발표용 예비 스크린샷 또는 녹화본을 준비한다.
- [ ] 발표 직전 health와 대표 검색을 호출해 상태를 확인한다.
- [ ] 발표 직전 영화·음악 카드와 추천을 실제 호출해 Anthropic 키 만료·권한 문제를 확인한다.
- [ ] 장애 시 보여줄 로컬 실행 또는 녹화 대안을 준비한다.

## 9. Vercel에서 옮기기

> 2026-12-29에 상업 운영을 전제로 다시 비교했다. 사업화를 보류해 서버는 옮기지 않기로 했다. 화면은 주소 때문에 2026-12-30에 Firebase로 옮겼다(6-1번). 비교 결과는 `docs/operations/infrastructure.md`에 있다.

Vercel을 떠나 무료이고 품질이 더 나은 곳에 계속 배포하기로 했다. 옮길 곳은 정하지 않았다. 아래는 2026-12-27에 확인한 내용이다.

지금 배포에서 느린 쪽은 화면이 아니라 서버다. 한국의 개발 컴퓨터에서 다섯 번씩 부른 첫 응답의 가운데 값이다.

| 대상 | 첫 응답 |
|---|---|
| Vercel의 화면 HTML | 68ms |
| Cloudflare Pages의 서울 엣지 | 78ms |
| Vercel의 API(미국 동부) | 271ms |

서버를 옮길 곳은 다음을 감당해야 한다. 개발 컴퓨터에서 잰 값이다.

- 메모리 133MB, 시작 4.4초, 영화 검색 한 번에 CPU 약 9ms
- 카드 요청 하나가 Claude를 최대 25초 기다린다.

| 후보 | 맞는 점 | 걸리는 점 |
|---|---|---|
| Cloudflare(화면) | 정적 파일 요청이 무료이고 횟수 제한이 없다 | 서버 코드는 요청당 CPU 10ms까지라 지금의 Python 서버를 그대로 옮길 수 없다 |
| Google Cloud Run(서버) | 서울 리전이 있다. 달마다 요청 200만 번, 18만 vCPU초, 36만 GiB초가 무료다 | 결제 카드가 필요하다. 서울은 단가가 높아 무료 몫이 더 빨리 줄고, 무료 통신량은 북미 안에서만 준다 |
| Render(서버) | 카드 없이 쓸 수 있다 | 15분 동안 요청이 없으면 잠들고 깨는 데 1분쯤 걸린다. 운영용으로 쓰지 말라고 안내한다 |

옮길 때 함께 할 일:

- [ ] 공개 분석 API의 호출 제한을 먼저 정한다. 호스팅이 무료여도 Claude 호출 비용은 따로 나간다.
- [ ] 주소가 바뀌면 `FRONTEND_ORIGINS`, `VITE_API_BASE_URL`, `VITE_SITE_URL`과 README의 링크를 함께 바꾼다.
- [ ] Vercel 프로젝트를 끄고, 거기에 등록한 키가 있으면 지운다. 끄기 전까지는 `main`에 합칠 때마다 Vercel에도 배포된다.

## 10. 참고한 공식 문서

- Vercel Functions: https://vercel.com/docs/functions
- Fluid Compute: https://vercel.com/docs/fluid-compute
- Python Runtime: https://vercel.com/docs/functions/runtimes/python
- FastAPI 배포: https://vercel.com/kb/guide/ship-a-fastapi-app-on-vercel
- Function region: https://vercel.com/docs/functions/configuring-functions/region
- Hobby 플랜: https://vercel.com/docs/plans/hobby
- 환경 변수: https://vercel.com/docs/environment-variables
- 모노레포: https://vercel.com/docs/monorepos
- Cloudflare 정적 파일 요금과 한도: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- Cloudflare Workers 한도: https://developers.cloudflare.com/workers/platform/limits/
- Google Cloud Run 요금: https://cloud.google.com/run/pricing
- Render 무료 서버: https://render.com/docs/free
