# 출시 점검표

갱신 2026-12-29. 직접 확인한 것만 완료로 표시한다. **[사용자]**는 계정과 결제처럼 본인이 해야 하는 일이다.

## 1. 배포 전

- [x] 자동 테스트와 운영 빌드
- [x] 로컬 서버와 실제 Claude로 영화와 음악의 카드, 추천, 카드 저장(휴대폰 크기의 Chrome)
- [x] 카드에 주소와 AI 표시, 외부 이미지 요청 0건
- [x] 이용 기록에 한글(작품, 검색어, 답변, 결과)이 하나도 들어가지 않는 자동 테스트
- [ ] [사용자] Anthropic Console → Settings → Limits에서 월 한도(추천 $15)
- [ ] [사용자] PostHog 가입, **EU** 지역. Settings → Project → General의 IP data capture configuration을 discard로. 개인정보 안내에 그렇게 적었으므로 꼭 한다
- [ ] [사용자] Vercel 화면 프로젝트의 Production 환경 변수에 `VITE_POSTHOG_KEY`(`phc_`로 시작하는 공개 키)
- [ ] [사용자] Vercel 서버 프로젝트에 `WIKIMEDIA_USER_AGENT=TasteReport/1.0 (https://taste-report-web.vercel.app)`
- [ ] [사용자] `privacy.html`의 문의처(GitHub 이슈)가 괜찮은지 확인

## 2. 배포

- [x] `launch-2027`을 `main`에 합쳐 화면과 서버를 배포(2026-12-29)
- [x] 운영에서 음악은 화면으로 카드, 추천, 저장까지, 영화는 API로 검색과 카드를 확인
- [ ] 운영에서 영화의 추천
- [ ] PostHog의 Activity에 `visit`부터 `card_save`까지 들어오는지
- [x] 카드에 `taste-report-web.vercel.app`이 적히는지

문제가 생기면: Vercel → Deployments에서 바로 앞 배포를 Promote(되돌리기). AI만 끄려면 서버의 `AI_ENABLED=false`를 넣고 다시 배포.

## 3. 실제 휴대폰(배포 뒤 20분)

확인하지 않았다. 자동 테스트는 인앱 브라우저를 이름만 흉내 낸다.

| | 완주 | 이미지 저장 | 길게 눌러 저장 | 공유하기 버튼 | 한글 검색 입력 |
|---|---|---|---|---|---|
| iPhone Safari | | | | | |
| iPhone 인스타그램 안 | | | | | |
| iPhone 카카오톡 안 | | | | | |
| Android Chrome | | | | | |
| Android 인스타그램 안 | | | | | |
| Android 카카오톡 안 | | | | | |

인스타그램 안에서 여는 방법: 자기 DM으로 `https://taste-report-web.vercel.app/?utm_source=test`를 보내고 누른다. **저장, 길게 누르기, 공유가 모두 안 되는 칸이 있으면** 릴스를 시작하기 전에 고친다.

## 4. 마케팅 시작

- [ ] [사용자] 인스타그램 프로페셔널 계정, 프로필 링크에 `utm_medium=bio` 주소
- [ ] 릴스 틀 하나로 첫 3개
- [ ] [실험 기록](./experiment-log.csv)에 첫 줄
