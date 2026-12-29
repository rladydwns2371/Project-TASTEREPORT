# 배포와 도메인

> **보류(2026-12-29).** 사업화를 다시 검토할 때 쓰는 자료다. 지금 따르는 계획은 [2027-strategy.md](./2027-strategy.md)와 [backlog.md](./backlog.md)다.

조사일 2026-12-29. 가격은 따로 적지 않으면 부가세 전 USD. "계산"은 공개 단가로 셈한 값이고 청구서로 확인하지 않았다.
**아직 아무것도 옮기거나 사지 않았다.** 운영은 지금도 Vercel Hobby다.

## 1. 결론

| 자리 | 추천 | 월 비용 |
|---|---|---|
| 화면 | Cloudflare Workers 정적 파일 | $0 |
| 서버 | Google Cloud Run 서울, 512MiB·1vCPU, 동시 80, **최대 2대**, 지출 상한 | 완료 1만 회까지 약 $0~5 |
| 서버 예비 | Railway Hobby 싱가포르(같은 Docker 이미지) | $5 |
| 도메인 | `tastereport.kr` | 연 1.4만~2.4만 원 |

**첫 광고가 붙기 전에 Vercel Hobby를 떠나야 한다.** [약관](https://vercel.com/legal/terms)이 Hobby를 "personal or non-commercial use"로 한정하고, 알리지 않고 중단할 수 있다고 적는다. 광고를 콕 집은 현재의 공식 문장은 찾지 못했지만, 광고 수익은 "금전적 이득"에 들어간다고 읽는 것이 안전하다.

## 2. 지금 상태(직접 확인)

- 화면 `taste-report-web.vercel.app`, 서버 `taste-report-api.vercel.app`. 서버는 미국 동부(`iad1`)에서 돈다.
- 오래 쉰 뒤 첫 health 6.83초, 이어서 0.89초와 1.03초(2026-12-29).
- `/docs`와 `/openapi.json`이 누구에게나 열려 있다. 호출 제한은 없다.
- 화면의 `robots.txt`, `sitemap.xml`, `ads.txt`는 모두 404다.
- GitHub 저장소는 공개이고 라이선스 파일이 없다. 프롬프트도 함께 공개되어 있다.

## 3. 후보 비교

| 후보 | 상업·광고 | 고정비 | FastAPI·메모리·시간 | 콜드 스타트 | 가까운 곳 | 넘치면 |
|---|---|---|---|---|---|---|
| Vercel Hobby | **불가** | $0 | 가능, 300초 | 5~7초(실측) | 서울 가능 | 중단 |
| [Vercel Pro](https://vercel.com/pricing) | 가능 | $20 | 가능 | 비슷 | 서울 | 과금. 상한은 [직접 켜야](https://vercel.com/docs/spend-management) 멈춤 |
| [Cloudflare 정적 파일](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) | 막는 조항을 찾지 못함 | $0 | 정적만 | 없음 | 전 세계 | 무제한 무료 |
| Cloudflare Workers Python | 같음 | $0 | **128MB, CPU 10ms** | 약 1초 | 전 세계 | 오류 |
| [Cloud Run](https://cloud.google.com/run/pricing) | 약관은 확인하지 않음 | $0 | 어떤 컨테이너든, 60분 | 4~5초 예상 | **서울** | 과금, 상한 가능 |
| [Render 무료](https://render.com/docs/free) | 운영용으로 쓰지 말라고 안내 | $0 | 512MB | 약 1분 | 싱가포르 | 중단 |
| [Render 유료](https://render.com/pricing) | 막는 조항을 찾지 못함 | $7 | 512MB | 없음 | 싱가포르 | 통신량 과금 |
| [Netlify](https://www.netlify.com/pricing/) | 막는 조항을 찾지 못함 | $0/$9/$20 | Python을 찾지 못함 | | CDN | 사이트 전체 중단 |
| [Fly.io](https://docs.fly.io/about/free-plan) | 막는 조항을 찾지 못함 | 약 $4.8 | 가능 | 2초 이상 | 도쿄 | 상한 없음 |
| [Railway](https://docs.railway.com/pricing/plans) | 막는 조항을 찾지 못함 | $5 | 가능 | 없음 | 싱가포르 | [상한에서 멈춤](https://docs.railway.com/pricing/cost-control) |
| [Oracle 무료](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | 확인하지 않음 | $0 | 가능 | 없음 | 서울 | 서버 관리를 직접 함 |

"막는 조항을 찾지 못함"은 허락받았다는 뜻이 아니다.

- Workers Python은 제외한다. 서버가 메모리 133MB를 쓰고 검색 한 번에 CPU 9ms를 쓴다.
- Vercel Pro는 **옮기는 일이 0에 가까운 대안**이다. 한 해 약 $240이다. 이전에 이틀 이상 쓸 수 없다면 1월에는 Pro로 바꾸고 나중에 옮겨도 된다.

### Cloud Run 비용(계산)

서울은 vCPU초당 $0.0000336, GiB초당 $0.0000035이다. 한 달 무료 몫(18만 vCPU초 등)은 비싼 지역에서 더 빨리 준다. 요청이 겹치면 비용을 나눈다.

| 월 완료 | 전혀 겹치지 않음 | 10개씩 겹침 |
|---|---|---|
| 1만, 영화 / 음악 | $2.2 / $4.6 | $0 / $0 |
| 10만, 영화 / 음악 | $64 / $89 | $2.6 / $4.6 |

고르게 들어오는 손님을 가정하면 실제 겹침은 10만 회에서 1.6쯤이라 약 $54로 본다. 한 대를 한 달 내내 돌리면 약 $86이다.

### 최대 2대인 이유

비용 한도([cost-model.md](./cost-model.md) 5번)는 서버 메모리에서 센다. 서버가 여러 대면 한도도 대수만큼 늘어난다. 2대면 최악이 두 배에서 끝나므로 Redis를 붙이지 않아도 된다. 요청 대부분이 Claude를 기다리는 시간이라 한 대가 동시에 80개를 받는다. 3대 이상이 필요해지면 그때 Upstash Redis(도쿄, 월 50만 명령 무료)를 붙인다. 부하 시험은 하지 않았다.

- 최대 대수는 잠깐 넘을 수 있다고 [문서](https://docs.cloud.google.com/run/docs/configuring/max-instances)가 적는다.
- [지출 상한](https://docs.cloud.google.com/billing/docs/how-to/budgets-spend-caps)을 월 $30으로 둔다. 즉시 멈추지는 않는다. 알림만 있는 예산은 멈추지 않는다.
- 서울 리전은 [도메인 연결을 지원하지 않는다](https://docs.cloud.google.com/run/docs/mapping-custom-domains). 화면이 `run.app` 주소를 직접 부르면 되고, 이미 그 방식(CORS)이다.

## 4. 도메인

| 선택 | 판단 |
|---|---|
| 1. `vercel.app` 유지 | 불가. Hobby를 떠나야 한다 |
| 2. 다른 무료 주소(`pages.dev`, `workers.dev`) | 비추천. 광고 심사에 불리하거나 막힐 수 있다([ad-review.md](./ad-review.md)) |
| **3. 새 도메인** | **추천.** 배포처를 바꿔도 주소가 남아 심사를 다시 받을 일이 없다 |
| 4. 이미 가진 도메인의 서브도메인 | 가진 도메인이 있는지 알려 주면 비교한다. 브랜드와 무관하면 3이 낫다 |

### 가격(첫해 / 갱신)

| | Cloudflare¹ | Porkbun | 가비아² | 호스팅케이알³ |
|---|---|---|---|---|
| .com | $11.17 / 11.17 | $11.81 / 11.81 | 19,800 / 27,500원 | 18,000 / 23,000원 |
| .kr | 취급 안 함 | 취급 안 함 | 16,500 / 24,200원 | 14,000 / 20,000원 |
| .co.kr | 취급 안 함 | 취급 안 함 | 16,500원 / 미확인 | 14,000 / 20,000원 |
| .me | $16.56 / 16.56 | $17.27 / 17.27 | 8,800원 / 미확인 | 미확인 |
| .app | $8.20 / 14.20 | $8.75 / 14.93 | 미확인 | 미확인 |
| .site | $4.99 / **27.70** | $1.96 / **28.84** | 미확인 | 미확인 |
| .fun | $4.99 / **30.20** | $2.57 / **31.41** | 미확인 | 미확인 |
| .io | $32 / 50 | $28.12 / 51.80 | 미확인 | 미확인 |

¹ 제3자 추적 사이트 값. ² 첫해는 할인가, 갱신은 부가세를 넣은 정가. ³ 정가를 갱신가로 본 추정이다. 결제 화면에서 다시 확인한다.

### 이름 후보

2026-12-29 등록 조회(RDAP, KISA whois). "비어 있음"은 살 수 있다는 보장이 아니다.

| 이름 | 상태 | 판단 |
|---|---|---|
| **tastereport.kr** | 비어 있음 | **1순위.** 짧고 브랜드와 같다 |
| tastereport.co.kr | 비어 있음 | 회사 느낌, 길다 |
| mytastereport.com | 비어 있음 | .com이 필요하면 |
| tastereport.app | 비어 있음 | 2순위 |
| 취향성적표.kr | 비어 있음 | 부르기 좋지만 복사하면 `xn--`으로 깨질 수 있다 |
| mytastereport.kr | 비어 있음 | |
| tastescore.kr | 비어 있음 | |
| tastereportcard.com | 비어 있음 | 길다 |
| tastereport.me / .io / .club | 비어 있음 | |
| tastereport.site / .fun | 비어 있음 | 갱신이 비싸다 |
| tastereport.com | **등록됨**(2028-01까지) | 캐나다의 음식·여행 사이트가 쓰는 중 |

**이름 위험은 중간이다.** [tastereport.com](https://www.tastereport.com/)이 같은 이름으로 활동하고, 같은 이름의 뉴스레터도 있다. 분야가 달라 당장 막히지는 않는다고 보지만, KIPRIS에서 `TASTE REPORT`와 `취향 성적표`를 직접 검색한 뒤 산다. 영문 검색에서 밀릴 것이므로 한국어 이름 "취향 성적표"를 앞에 세운다.

## 5. 옮기는 순서(승인 뒤)

1. [사용자] 도메인 구매, Cloudflare와 Google Cloud 계정 생성, 결제 카드 등록, 지출 상한 $30
2. Dockerfile과 Cloudflare 설정 작성, 로컬에서 이미지 실행 확인
3. Cloud Run 배포. 환경 변수 등록(`TRUSTED_PROXY_HOPS=1`, 비용 한도 3개 포함)
4. Cloudflare에 화면 배포. `VITE_API_BASE_URL`, `VITE_SITE_URL` 설정
5. 새 주소에서 전체 흐름, CORS, 콜드 스타트 측정
6. 도메인 연결과 HTTPS 확인
7. `taste-report-web.vercel.app`은 새 주소로 넘기는 안내만 남긴다. 발표 자료의 QR이 이 주소를 가리킨다
8. Vercel의 API 프로젝트를 끄고 키를 지운다

문제가 생기면 도메인의 DNS만 되돌리면 된다. Vercel 프로젝트는 새 환경이 일주일 안정된 뒤에 끈다.
