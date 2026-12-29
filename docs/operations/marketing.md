# 인스타그램 마케팅 운영

조사일 2026-12-29. 표시: **[공식]** 공식 문서로 확인, **[외부]** 제3자 보고, **[판단]** 운영상 판단, **[미확인]** 확인하지 못함.
계정 개설, 게시, 예약은 아직 하지 않았다. 릴스 30개의 제작안은 [reels-production.md](./reels-production.md)에 있다.

## 1. 결론

1. 릴스는 Remotion(또는 ffmpeg)으로 우리 화면, 우리 카드, 글자만 써서 만든다. 무료이고 상업 이용이 가능하며 전부 스크립트로 돌릴 수 있다. AI 영상은 선택 사항이다.
2. 음악은 Meta Sound Collection이나 직접 만든 소리만 쓴다. 유행 음원은 홍보용으로 쓸 허락이 없다.
3. 가장 약한 고리는 "릴스를 본 사람이 사이트까지 오는 비율"이다. 믿을 만한 기준값을 찾지 못했다. 첫 20~30개로 직접 잰다.
4. 저장한 카드에 사이트 주소와 "나도 해보기"를 넣었다. 공유할 때 함께 가는 링크에는 `utm_medium=card`가 붙는다. 카드로 온 사람을 릴스로 온 사람과 나눠 볼 수 있다.
5. 다른 프로젝트에도 쓸 수 있는 순서와 양식은 [marketing-playbook.md](./marketing-playbook.md)에 따로 있다.

## 2. 비슷한 서비스에서 가져올 것

| 서비스 | 유입 | 공유 형식 | 수익 | 공개된 수치 |
|---|---|---|---|---|
| Spotify Wrapped | 앱 안의 연말 행사 | 스토리 카드, "listening age" | 구독 유지 [판단] | 2025년 24시간에 [2억 명](https://www.musicbusinessworldwide.com/spotify-wrapped-campaign-hit-200m-engaged-users-in-24-hours-a-19-yoy-increase), [공유 5억 회](https://www.ibtimes.com/record-breaking-spotify-wrapped-2025-sees-200m-engage-500m-shares-day-3792059) [외부] |
| Receiptify | 트위터, 공유된 이미지 | 영수증 PNG | 소액 지원금 | 첫 몇 달 [100만 회 이상](https://studioforcreativeinquiry.org/?p=15552) [외부] |
| The Pudding의 음악 취향 놀리기 | SNS, 언론 | 놀림 문장 스크린샷 | 발행사 프로젝트 | [약 700만 조회](https://fastcompanyme.com/?p=30144) [외부, 출처 하나] |
| 푸망 | 브랜드 게시물, X, 카카오톡 | 시스템 공유, 주소 복사 | 협찬 테스트, 결과 화면 광고 | 한 캠페인 2주 [177,390회 참여](https://letter.wepick.kr/post/24527) [외부, 대행사 발표] |
| 케이테스트 | 직접 방문과 구글(추정) | 공유 버튼, 다른 테스트 | [광고, 쿠팡 파트너스](https://www.inflearn.com/course/mbti테스트-수익형-웹사이트-코배투) | 2025년 11월 [14.5만 방문 추정](https://www.semrush.com/website/ktestone.com/overview) [외부] |
| 스모어 | 기업용 퀴즈 제작 도구 | 브랜드 퀴즈 | [구독](https://home.smore.im/en/pricing) | 확인하지 못함 |
| 테토·에겐 테스트 | 2025년의 밈과 언론 | 네 가지 유형 이름표 | [미확인] | 2025-05-22까지 [69만 명](https://v.daum.net/v/20250525090002051?f=p) [외부] |

푸망 캠페인의 세부 수치(브랜드 하나, 대행사 발표)는 우리 퍼널의 비교 대상으로 쓸 만하다: 12단계의 단계별 이탈이 최대 3.29%, 완료 100회당 공유 약 6.4회(계산값), 인스타그램 게시물 노출 3,262회에 참여 414회.

**가져올 것 [판단]**

1. 모든 카드에 짧은 주소와 "나도 해보기". 넣었다.
2. 말다툼이 생기는 이름표 하나와 숫자 하나("음악 나이 47세"). 이미 있다.
3. 친구 비교. 결과를 주소에 담으면 데이터베이스 없이 된다. 데이터로 공유 수요를 확인한 뒤 만든다.
4. 가볍게 놀리되 깎아내리지 않는다.
5. 시즌판("2027 상반기 취향 결산").

## 3. 인스타그램에서 할 수 있는 것과 없는 것

| 항목 | 확인한 내용 |
|---|---|
| API 게시 | 프로페셔널 계정이면 가능. 자기 계정에는 앱 심사가 필요 없다([Standard Access](https://developers.facebook.com/docs/instagram-platform/overview/)). [24시간에 100개](https://developers.facebook.com/docs/instagram-platform/content-publishing/) [공식] |
| 예약 | API에 예약 값이 없어 직접 타이머를 돌려야 한다. [인스타그램 앱](https://help.instagram.com/iphone-app/439971288310029)은 75일 뒤까지 무료로 예약된다 [공식] |
| 음악 | [Audio API](https://developers.facebook.com/docs/instagram-platform/content-publishing/audio-api/)로 붙일 수 있다. Facebook Login과 연결된 페이지가 필요하다 [공식] |
| 홍보와 음원 | [Meta 음악 지침](https://www.facebook.com/legal/music_guidelines)은 허락 없는 상업적 사용을 막는다 [공식]. 크리에이터 계정이라고 허락이 생기지 않는다 [판단] |
| 릴스별 지표 | 조회, 도달, 평균 시청 시간, 3초 이탈률, 좋아요, 저장, 공유, 댓글 [공식]. 프로필 방문은 릴스별로 나오지 않는다 |
| AI 표시 | 2026-12-02부터 표시하지 않은 [사실적인 AI 영상](https://techcrunch.com/2026/12/02/instagram-cracks-down-on-undisclosed-realistic-ai-generated-content/)은 추천에서 빠진다 [외부]. 그림체가 분명한 것은 예외. AI 영상을 쓰면 늘 표시한다 |
| 링크 | 캡션 링크는 눌리지 않는다. 프로필 링크, 스토리 링크 스티커, 댓글 단 사람에게 보내는 DM을 쓴다 |
| 댓글 자동 DM | [Private Replies](https://developers.facebook.com/docs/instagram-platform/private-replies/): 댓글 하나에 한 번, 7일 안 [공식]. ManyChat 무료는 [월 25명](https://manychat.com/pricing?so=1)이라 릴스 하나만 잘돼도 넘는다 |
| 독창성 | [남의 콘텐츠를 옮기는 계정](https://creators.instagram.com/blog/rewarding-original-creators-on-instagram)은 추천에서 빠진다 [공식]. 틀만 같은 영상을 찍어내는 것도 위험하다 [판단] |

순위에 가장 크게 쓰이는 신호는 [시청 시간, 좋아요, 공유(보내기)](https://www.socialmediatoday.com/news/instagram-shares-algorithm-insights-for-2025/738034/)다(2025년 1월 발언, 외부). 2026년 하반기 한국 릴스의 성공 형식을 다룬 믿을 만한 자료는 찾지 못했다. "유행 형식"은 게시 직전에 앱에서 직접 본다.

## 4. 지킬 것(법률 자문이 아님)

- 브랜드 계정으로 올리고 "제가 만든"이라고 밝힌다. 가짜 사용자 후기를 쓰지 않는다.
- 유명인의 얼굴, 목소리, 닮은 사람을 쓰지 않는다(부정경쟁방지법 2조 1호 타목).
- 영화 장면, 포스터, 제목 로고, 가사, 앨범 커버를 쓰지 않는다. 작품 이름을 글자로 적는 것은 위험이 낮다고 본다 [판단].
- 앱 화면에는 이제 남의 사진이 없으므로 그대로 녹화해도 된다. 근거는 [api-license-audit.md](./api-license-audit.md).
- AI가 만든 가상 인물이 추천하는 영상에는 2026-06-01부터 ["가상인물" 표시](https://www.korea.kr/news/policyNewsView.do?newsId=148969359)가 필요하다 [공식]. 우리는 AI 인물을 쓰지 않는다.

## 5. 제작 과정과 자동화 범위

| 단계 | 맡는 쪽 | 도구 |
|---|---|---|
| 트렌드 살피기 | 사람 10분 | 인스타그램 앱에서 직접 |
| 주제, 첫 문장, 대본, 캡션 | AI가 쓰고 사람이 고름 | Claude |
| 화면 녹화와 카드 | 자동 | Playwright로 우리 사이트를 휴대폰 크기로 녹화(이미 테스트에 씀) |
| 편집, 자막 | 자동 | Remotion(개인 무료, 상업 가능) 또는 ffmpeg |
| 목소리(선택) | 자동 | 처음에는 없이. 쓰면 Google Cloud TTS(약관 확인 뒤) |
| AI 영상(선택) | 사람 | 성과가 난 것만 |
| **게시 승인** | **사람** | 사실, 권리, 말투 확인. 자동으로 넘기지 않는다 |
| 게시와 예약 | 처음 8주는 앱에서 직접, 그 뒤 API 검토 | |
| 지표 모으기, 주간 정리 | 자동 가능 | Instagram Insights API |

처음부터 API 자동 게시를 만들지 않는다. 주 3개를 앱에서 예약하는 데 10분이면 되고, 무엇이 통하는지 모르는 때의 자동화는 개발로 도망가는 일이다 [판단].

## 6. 도구 선택

| 도구 | 무료로 상업 이용 | 워터마크 | 판단 |
|---|---|---|---|
| Remotion | [가능](https://www.remotion.dev/docs/license/faq) (개인, 3인 이하) | 없음 | **기본 도구** |
| ffmpeg | 가능(라이선스 원문은 확인하지 않음) | 없음 | 보조 |
| CapCut | [소재마다 다름](https://www.capcut.com/clause/material-license-agreement?lang=en) | 기본 내보내기는 없음 | 소재 없이 자르기와 자막만 |
| Canva | 음악은 [곡마다 확인](https://www.canva.com/policies/popular-music-license/) | [미확인] | 표지 정도 |
| Runway | [제한 문구 없음](https://help.runwayml.com/hc/en-us/articles/18927776141715-Usage-rights) | [무료는 있음](https://help.runwayml.com/hc/en-us/articles/50404627334547-Free-plan-details) | 유료가 필요하면 첫 후보($15/월) |
| Google Flow(Veo) | 명시한 허락을 찾지 못함 | [한국은 최고 요금제 아니면 있음](https://support.google.com/flow/answer/16353333?hl=en) | 쓰지 않음 |
| Kling | [서면 허락 없이는 불가](https://kling.ai/docs/user-policy) | 있음 [외부] | 쓰지 않음 |
| Hailuo | [유료 콘텐츠에만 권리 명시](https://hailuoai.video/doc/payment-policy.html) | 있음 | 쓰지 않음 |
| Pika | [개인·비상업](https://pika.art/terms-of-service)(요금제가 허락하지 않으면) | [미확인] | 쓰지 않음 |
| Higgsfield | 제한하지 않음, 단 [무료 크레딧 0](https://higgsfield.ai/pricing.md) | [미확인] | 비용 대비 나쁨($19~/월) |
| Sora | [종료됨](https://help-lb.openai.com/en/articles/20001152-what-to-know-about-the-sora-discontinuation) | | 제외 |
| Typecast / ElevenLabs / CLOVA Dubbing | 모두 무료는 상업 불가 | 출처 표기 | 월 9,900원 / $6부터 |

영상 품질은 직접 시험하지 않았다.

**세 가지 예산**

1. **0원(기본):** Remotion, 우리 화면, 글자, Sound Collection. 주 3개씩 8주.
2. **월 1~2만 원:** 목소리 하나만 더한다(ElevenLabs Starter 또는 Typecast Basic).
3. **성과 난 것에만:** 우리 중앙값의 3배를 넘고 **설문 시작까지 이어진** 릴스만 Runway 한 달($15)로 다시 만들거나 광고로 민다.

## 7. 측정

### UTM 규칙

`https://taste-report-web.vercel.app/?utm_source=instagram&utm_medium=<경로>&utm_campaign=<연월-묶음>&utm_content=<릴스번호-주제>`

| 값 | 규칙 | 예 |
|---|---|---|
| `utm_medium` | `bio`, `story`, `dm`, `kakao`. `card`는 앱이 공유 링크에 스스로 붙인다(`utm_source=share`) | `story` |
| `utm_campaign` | `YYYYMM-묶음` | `202701-launch` |
| `utm_content` | `r번호-영문주제` | `r03-music-age` |

- 영문, 숫자, 하이픈, 밑줄, 점만 60자까지. 다른 글자가 들어간 값은 앱이 버린다. 주소의 물음표 부분은 `#` 앞에 와야 한다. 이 앱은 `#/`로 화면을 나눈다.
- **한계:** 프로필 링크는 하나라 어느 릴스에서 왔는지 알 수 없다. 릴스별 전환은 스토리 링크와 DM 링크로만 정확하다. 프로필 유입은 게시 뒤 48시간의 방문 증가로 추정하고, 추정이라고 적는다.

### 기준값(약한 근거)

팔로워 1천 명 미만 계정의 릴스 조회 중앙값은 자료마다 [478회](https://getreelyze.com/research/instagram-reel-view-benchmarks), [344회](https://www.sozee.ai/resources/instagram-reels-average-views/), [134회](https://contentdrips.com/blog/2026/06/instagram-reels-vs-carousels-2026-guide/)다. 모두 업체 자료이고 한국 자료가 아니다. **릴스 하나에 100~500회를 예상하고, 1,500회를 넘으면 성공으로 본다** [판단].

이 숫자는 솔직히 작다. 주 3개면 한 달 1,200~6,000회 조회이고, 그중 1%가 와도 방문자는 12~60명이다. 그래서 목표는 릴스의 평균이 아니라 (1) 드물게 터지는 하나를 찾는 것과 (2) 온 사람이 카드를 퍼뜨리게 하는 것이다.

### 8주 실험의 판단 기준

| 시점 | 보는 것 | 다음 행동 |
|---|---|---|
| 게시 48시간 | 3초 이탈률, 평균 시청 시간 | 첫 문장만 바꿔 다시 만들기 |
| 게시 7일 | 공유, 저장, 설문 시작(UTM) | 중앙값 3배면 같은 주제로 세 개 더 |
| 12개 뒤 | 유형별 중앙값 | 아래 절반 유형을 버림 |
| 24개 뒤 | 방문자 1명을 얻는 데 든 시간 | 월 방문 300명이 안 되면 채널을 바꿈(유튜브 쇼츠, X, 커뮤니티) |

유튜브 쇼츠는 10대부터 50대까지 [모든 나이에서 시청 1위](https://www.newstree.kr/article/view/ntr202612290010)로 조사됐다 [외부]. 같은 영상을 함께 올리되, Sound Collection 음악은 Meta 밖에서 쓸 수 없으므로 소리를 바꾼다.
