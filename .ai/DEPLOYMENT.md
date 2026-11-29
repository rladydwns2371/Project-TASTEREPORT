# Deployment Checklist

마지막 갱신: 2026-11-17

이 문서는 Taste Report를 공개 배포할 때 한 항목씩 확인하기 위한 체크리스트다. 현재 배포 목적은 수익화나 상시 운영이 아니라 전공과목 발표와 과제 검수용 링크 제공이다. 실제 배포를 시작하기 전까지 항목을 완료로 표시하지 않는다.

## 1. 확정된 배포 방향

- [x] 1차 배포 목적은 비상업 개인 과제 발표다.
- [x] 초기 후보는 Vercel Hobby 플랜이다.
- [x] 같은 Git 저장소를 프론트엔드와 백엔드의 Vercel 프로젝트 2개로 연결한다.
- [x] 프론트엔드는 `frontend/`의 Vite 정적 빌드로 배포한다.
- [x] 백엔드는 `backend/`의 FastAPI 앱을 Vercel Python Function으로 배포한다.
- [x] 데이터베이스, 회원가입, 영구 결과 URL은 이번 배포 범위에 넣지 않는다.
- [ ] 실제 배포 후 측정 결과가 발표 UX 기준을 충족하는지 확인한다.

권장 연결 형태:

```text
Browser
  -> frontend Vercel project
       -> /api rewrite
            -> backend Vercel project
                 -> Wikidata / Wikimedia Commons / Apple / Claude
```

프론트가 백엔드 주소를 직접 호출하는 방식도 가능하지만, 첫 배포는 프론트의 `/api`를 백엔드 프로젝트로 rewrite해 브라우저 CORS와 Preview URL 관리를 단순화하는 방향을 우선 검토한다.

## 2. 콜드 스타트 조사 결과

### 확인된 동작

- Vercel Function은 요청이 없으면 0으로 축소될 수 있어 낮은 트래픽 이후 첫 요청에 콜드 스타트가 발생할 수 있다.
- 직전 요청 뒤 인스턴스가 남아 있거나 이미 처리 중인 인스턴스에 여유가 있으면 같은 인스턴스를 재사용한다. 모든 요청이 새 Python 프로세스를 시작하는 것은 아니다.
- 신규 프로젝트에는 Fluid Compute가 기본 활성화되며 Python 런타임을 지원한다. 기존 인스턴스 우선 사용, 동시 요청 처리, 프로덕션 배포 사전 워밍으로 콜드 스타트 빈도와 영향을 줄인다.
- Vercel은 FastAPI 앱 전체를 하나의 Function으로 제공한다. 따라서 `/api/health`가 같은 배포의 Python 런타임을 먼저 초기화하는 워밍 요청으로 작용할 가능성이 있다.
- 정확한 Python 콜드 스타트 시간과 인스턴스 유휴 유지 시간은 보장값으로 공개되어 있지 않다. 로컬 실행 시간으로 추정하지 않고 실제 Production 배포에서 측정해야 한다.
- 정적 프론트 HTML·CSS·JavaScript는 CDN에서 제공되므로 콜드 스타트 우려는 백엔드 API 첫 호출에 한정된다.

### 현재 프로젝트에 미치는 영향

- 첫 영화·음악 검색은 `Python 초기화 + 외부 카탈로그 호출` 시간이 합쳐질 수 있다.
- 카드 생성은 `Python 초기화 + Claude 호출`이 합쳐질 수 있지만 Claude 자체 제한은 12초이며 실패 시 안전 카드로 전환한다.
- 카드와 추천 요청은 동시에 시작하므로 차가운 상태에서 동시 요청이 들어올 때 실제로 같은 인스턴스를 재사용하는지 배포 환경에서 확인해야 한다.
- 영화 5분·음악 60초 인메모리 캐시는 인스턴스가 유지되는 동안에만 유효하다. 새 인스턴스나 다른 인스턴스와 공유되지 않으며 정확성에는 영향이 없지만 외부 호출량은 늘 수 있다.

### 배포 후 측정 절차

- [ ] Vercel Production 배포에서 Fluid Compute 활성 상태를 확인한다.
- [ ] `GET /api/health`의 한동안 요청이 없던 뒤 첫 응답 시간을 기록한다.
- [ ] 바로 이어서 `GET /api/health`를 5회 호출해 웜 응답 시간을 기록한다.
- [ ] 영화 검색 1회차와 동일 검색 2회차 시간을 구분해 기록한다.
- [ ] 음악 검색 1회차와 동일 검색 2회차 시간을 구분해 기록한다.
- [ ] 실제 영화 답변으로 카드와 추천 완료 시간을 각각 기록한다.
- [ ] 실제 음악 답변으로 카드와 추천 완료 시간을 각각 기록한다.
- [ ] Production과 Preview의 체감 차이를 혼동하지 않고 발표 링크는 Production URL로 검증한다.
- [ ] 브라우저 모바일 네트워크와 교실 Wi-Fi에서 최소 한 번씩 전체 흐름을 확인한다.

초기 발표 UX 기준은 다음처럼 두고 실제 측정 후 조정한다.

- 웜 `health`: 1초 이내
- 첫 검색 결과 표시: 4초 이내를 목표
- 카드 결과 화면: 기존 목표인 15초 이내 또는 안전 카드 전환
- 추천: 카드 화면을 막지 않고 늦게 도착해도 독립 표시

### 지연이 클 때 적용할 순서

1. Fluid Compute 활성 여부와 Production 배포 여부를 먼저 확인한다.
2. Vercel 로그에서 Function 시작 지연과 외부 API 대기 시간을 분리한다.
3. 한국 발표 사용자를 기준으로 Function region을 `icn1`로 둘지, 외부 API 접근이 유리한 기본 `iad1`을 유지할지 실제 측정으로 비교한다.
4. 사용자가 질문을 푸는 동안 백엔드를 준비할 수 있도록 첫 화면에서 `/api/health`를 한 번 호출하는 워밍 전략을 전후 측정 후 적용한다.
5. 발표 직전 수동 health 호출은 보조 수단으로만 사용하며 인스턴스 유지 보장으로 간주하지 않는다.
6. 그래도 첫 API 지연이 발표 UX를 해치면 백엔드만 상시 실행 가능한 플랫폼으로 분리한다.

## 3. 배포 전 저장소 점검

- [ ] 현재 작업 트리의 AI 분석·추천 변경을 검토한다.
- [x] 백엔드 전체 테스트를 통과시킨다. 2026-11-17 기준 16개 통과.
- [x] 백엔드 Ruff를 통과시킨다.
- [x] 프론트 `pnpm typecheck`와 `pnpm build`를 통과시킨다.
- [ ] 배포할 변경을 커밋하고 원격 Git 저장소에 푸시한다.
- [ ] `.env`, API 키, 원문 사용자 답변이 Git에 포함되지 않았는지 확인한다.

## 4. 백엔드 Vercel 프로젝트

- [ ] 동일 저장소를 새 Vercel 프로젝트로 가져온다.
- [ ] Root Directory를 `backend`로 설정한다.
- [ ] Vercel이 `app/main.py`의 `app`을 FastAPI 엔트리포인트로 감지하는지 확인한다.
- [ ] 자동 감지가 불명확하면 `pyproject.toml`의 `[tool.vercel]`에 `entrypoint = "app.main:app"`을 명시한다.
- [ ] Python 3.12와 런타임 의존성 설치가 성공하는지 확인한다.
- [ ] Production의 `/api/health`와 `/docs`가 응답하는지 확인한다.
- [ ] Python Runtime이 현재 Beta라는 점을 발표용 운영 위험으로만 기록하고 실제 장애 여부는 smoke test로 판단한다.

## 5. 백엔드 환경 변수

Vercel Dashboard의 Production 환경 변수에 등록한다. `.env` 파일 자체를 배포하지 않는다.

- [ ] `APP_ENV=production`
- [ ] `APP_NAME=Taste Report API`
- [ ] `API_PREFIX=/api`
- [ ] `ANTHROPIC_API_KEY`
- [ ] `ANTHROPIC_MODEL=claude-haiku-5-5`
- [ ] `ANALYSIS_EFFORT=low`
- [ ] `ANALYSIS_MAX_TOKENS=1200`
- [ ] `ANALYSIS_TIMEOUT_SECONDS=12`
- [ ] `ANALYSIS_MAX_RETRIES=0`
- [ ] `WIKIMEDIA_USER_AGENT`에 실제 배포 URL 또는 연락처 포함
- [ ] `CATALOG_TIMEOUT_SECONDS=8`
- [ ] `CATALOG_MAX_RETRIES=1`
- [ ] 직접 교차 출처 호출을 사용한다면 `FRONTEND_ORIGINS`에 실제 프론트 Production URL 등록
- [ ] 환경 변수 변경 뒤 새 Production 배포를 실행한다.

키를 교체한 뒤에는 `/api/health`만으로 끝내지 않는다. health는 외부 AI 인증을 확인하지 않으므로 영화·음악의 카드와 추천을 각각 한 번 실제 호출하고 `generated_by: claude`, 추천 1개 이상을 확인한다. 만료·무효 키는 카드의 안전 결과와 추천 실패 메시지로 보일 수 있다.

`ANTHROPIC_API_KEY`는 백엔드 프로젝트에만 둔다. `VITE_` 변수에는 비밀값을 넣지 않는다.

## 6. 프론트엔드 Vercel 프로젝트

- [ ] 동일 저장소를 두 번째 Vercel 프로젝트로 가져온다.
- [ ] Root Directory를 `frontend`로 설정한다.
- [ ] Framework Preset이 Vite인지 확인한다.
- [ ] Build Command가 `pnpm build`, Output Directory가 `dist`인지 확인한다.
- [ ] 백엔드 Production URL이 정해지면 `/api/:path*` rewrite를 설정한다.
- [ ] rewrite를 쓰지 않으면 `VITE_API_BASE_URL=https://<backend>/api`를 설정하고 CORS를 확인한다.
- [ ] 테마 선택부터 질문지, 검색, 분석, 추천, PNG 저장까지 Production URL에서 확인한다.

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
- [ ] Claude 실패 시 안전 카드가 표시되는지 확인한다.
- [ ] 추천 실패가 카드 결과를 막지 않는지 확인한다.
- [ ] PNG 저장 결과를 확인한다.
- [ ] 발표용 예비 스크린샷 또는 녹화본을 준비한다.
- [ ] 발표 직전 health와 대표 검색을 호출해 상태를 확인한다.
- [ ] 발표 직전 영화·음악 카드와 추천을 실제 호출해 Anthropic 키 만료·권한 문제를 확인한다.
- [ ] 장애 시 보여줄 로컬 실행 또는 녹화 대안을 준비한다.

## 9. 참고한 공식 문서

- Vercel Functions: https://vercel.com/docs/functions
- Fluid Compute: https://vercel.com/docs/fluid-compute
- Python Runtime: https://vercel.com/docs/functions/runtimes/python
- FastAPI 배포: https://vercel.com/kb/guide/ship-a-fastapi-app-on-vercel
- Function region: https://vercel.com/docs/functions/configuring-functions/region
- Hobby 플랜: https://vercel.com/docs/plans/hobby
- 환경 변수: https://vercel.com/docs/environment-variables
- 모노레포: https://vercel.com/docs/monorepos
