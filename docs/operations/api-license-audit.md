# 외부 자원 이용 조건 검토

조사일 2026-12-29. 공식 원문 기준이며 법률 자문이 아니다. **[해석]**은 원문이 아니라 우리의 읽기다.

## 0. 고친 것과 남은 것(2026-12-29)

| # | 상태 |
|---|---|
| L-1 앨범 아트 | **해결.** 서버가 더는 가져오지 않고 그린 표지를 쓴다 |
| L-2 Apple 검색 | **남음.** 이름과 링크만 쓰고 출처를 적는다. 약관이 재미용 이용을 분명히 허락하지는 않는다. 문제가 되면 음악 테마를 닫거나 직접 입력만 받는다 |
| L-3 AI 표시 | **해결.** 첫 화면과 분석 전 화면에서 알리고, 저장한 카드 안에도 "AI 생성 결과"를 적는다 |
| L-4 Commons 사진 | **해결.** 사진을 모두 뺐다 |
| L-5 "Claude" 문구 | **해결.** 화면에서는 "생성형 AI"라고 쓴다 |

글꼴 라이선스 전문은 첫 화면 아래에서 열 수 있다.

## 1. 조사 때의 결론: 이대로 광고를 붙일 수 없는 것

| # | 문제 | 심각도 | 고치는 방법 |
|---|---|---|---|
| L-1 | **Apple 앨범 아트**를 퀴즈 검색과 추천에 쓴다 | 막힘 | 모두 뺀다. 이미 있는 그린 표지로 바꾼다 |
| L-2 | **Apple 검색**으로 퀴즈를 돌린다(글자만 써도 애매함) | 막힘에 가까움 | MusicBrainz 공개 자료(CC0)로 자체 목록을 만든다 |
| L-3 | **공유 카드에 AI 생성 표시가 없다** | 법 위반 위험 | PNG 안에 "AI 생성 결과"를 넣는다. 시작 전에 안내한다 |
| L-4 | Commons 사진을 라이선스 종류와 관계없이 쓴다. 배우 사진도 나올 수 있다 | 높음 | 허용 목록만 통과. 인물 사진은 뺀다 |
| L-5 | 결과 화면에 "Claude"를 쓴다 | 낮음 | "AI"로 바꾼다. 처리방침에는 사업자 이름을 적는다 |

## 2. 한눈에 보기

| 자원 | 상업 | 광고 | 저장 | 출처 표기 | 무료 한도 | 트래픽 위험 | 인스타그램 |
|---|---|---|---|---|---|---|---|
| Apple 앨범 아트 | 그 곡을 알리는 목적만 | **불가** | 미리듣기는 금지, 아트는 언급 없음 | 스토어 배지 | 분당 약 20회 | 높음 | **불가** |
| Apple 곡·가수 이름 | 애매함 | 바꾸면 가능 | 큰 사이트에 캐시 권장 | 배지 | 같음 | 높음 | 제목 글자는 위험 낮음 [해석] |
| Wikidata(내장 영화 목록) | 가능(CC0) | 가능 | 가능 | 의무 아님 | 내장이라 무관 | 낮음 | 가능 |
| 한국어 위키백과(제목 찾기) | 가능 | 가능 | 가능 | 본문을 쓰면 필요 | 분당 10 / 200회 | 중간 | 본문을 쓰지 않음 |
| Wikimedia Commons 사진 | 파일마다 다름 | 거르면 가능 | 직접 보관 권장 | 파일마다 | 동시 2개 | 중간 | 인물은 피함 |
| Claude 출력 | 가능 | 가능 | 가능 | AI 표시 | 유료 | 비용 | 가능, AI 표시 |
| OpenMoji | 가능 | 가능 | 가능 | **필수**, 고치면 같은 조건 | 없음 | 없음 | 캡션에 출처 |
| 글꼴 3종 | 가능 | 가능 | 가능 | 글꼴 파일과 함께 라이선스 | 없음 | 없음 | 가능 |
| React, FastAPI 등 라이브러리 | 하나씩 확인하지 않음 | | | | | | |

## 3. 근거

### Apple iTunes Search API

[공식 문서](https://performance-partners.apple.com/search-api): 앨범 아트를 포함한 홍보물은 "only to promote store content and not for entertainment purposes". 또 그 콘텐츠를 알리는 페이지에만, 배지 가까이에, 다른 상품이나 서비스를 알리지 않게 써야 한다. 우리는 재미용 퀴즈이고 광고를 붙이려 하므로 배지를 달아도 맞지 않는다.

- 이름은 홍보물 목록에 없지만 "other assets from the API must be proximate to a store badge"가 어디까지인지 애매하다.
- 분당 약 20회다. 서버 주소 하나가 나눠 쓰므로 **동시에 음악 테스트를 하는 사람이 두세 명만 돼도 막힐 수 있다** [해석]. 라이선스가 아니어도 바꿔야 할 이유다.

### 음악 검색을 대신할 것

| 후보 | 판정 | 이유 |
|---|---|---|
| **MusicBrainz 핵심 자료** | **추천** | [CC0](https://musicbrainz.org/doc/About/Data_License). 내려받아 자체 목록으로 만든다 |
| MusicBrainz 실시간 API | 불가 | [무료는 비상업](https://musicbrainz.org/doc/MusicBrainz_API), 초당 1회. 조사 중에도 503이 잦았다 |
| Cover Art Archive | 피함 | [이미지 권리를 주지 않는다](https://musicbrainz.org/doc/Cover_Art_Archive) |
| Spotify | 불가 | [퀴즈 금지](https://developer.spotify.com/policy), AI에 넣는 것도 금지 |
| Deezer | 불가 | [광고 수익 금지](https://developers.deezer.com/termsofuse) |
| Last.fm | 불가 | [작은 비상업 개인용만](https://www.last.fm/api/tos) |

MusicBrainz에서 `아이유`, `에스파`, `뉴진스`는 가수로 바로 찾았다. 가수 이름과 곡 제목을 함께 넣으면 잘 못 찾았다. 가수를 먼저 정하고 그 가수의 곡에서 고르는 화면이 맞다. 내려받는 파일은 7GB다. 비상업 조건의 `mbdump-derived`는 쓰지 않는다. **한국 곡이 얼마나 들어 있는지는 만들어 봐야 안다.** 모자란 곡은 이미 있는 "적은 그대로 답하기"가 받는다.

추천 확인(`songs_by`)도 Apple을 쓰므로 함께 옮겨야 한다.

### Wikimedia

- 2026년부터 연락처 없는 요청은 분당 10회, 있으면 [200회](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits). `WIKIMEDIA_USER_AGENT`를 꼭 넣는다.
- 내장 목록 28,585편은 [CC0](https://www.wikidata.org/wiki/Wikidata:Licensing)라 문제가 없다. 영화 테마의 기본 흐름은 안전하다.
- 사진 필터: CC0, 공공영역, CC BY, CC BY-SA만 통과. 종류를 모르거나 `Restrictions` 값이 있으면 버린다. 지금 코드(`wikidata.py:528`)는 이름이 있기만 하면 통과시킨다.
- CC 라이선스는 [초상권을 다루지 않는다](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia). 한국 부정경쟁방지법 [2조 1호 타목](https://www.law.go.kr/법령/부정경쟁방지및영업비밀보호에관한법률/제2조)도 걸린다.
- 가장 간단한 답은 **영화 사진을 아예 빼고 그린 표지만 쓰는 것**이다. 화면이 더 고르고 심사와 릴스 녹화도 쉬워진다.

### 영화 자료의 다른 후보

지금 목록으로 충분하다. TMDB는 [광고 수익이 있으면 별도 계약](https://www.themoviedb.org/api-terms-of-use)이 필요하고, KOBIS는 [저장과 섞어 쓰기를 막는다](https://www.kobis.or.kr/kobisopenapi/homepg/board/findProvisionInfo.do). KMDb 약관은 열지 못했다.

### OpenMoji

[상업 이용 가능](https://openmoji.org/faq/). 고친 그림은 같은 조건(CC BY-SA 4.0)으로 공개해야 한다. 고치지 않은 캐릭터를 카드에 얹는 것은 개작이 아니라고 본다 [해석]. 카드의 출처 문구는 이미 있다. 릴스에서 캐릭터를 움직이게 만들면 개작 위험이 커지므로 그대로 얹기만 한다. 부담되면 [Fluent Emoji(MIT)](https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/LICENSE)로 바꿀 수 있다.

### 글꼴

최신 코드는 Black Han Sans, Archivo, Pretendard를 잘라 쓴다. 저장소의 `OFL.txt`에 세 글꼴의 저작권과 라이선스가 있고, 이름을 예약한 Pretendard는 이름을 바꿨다. 남은 일은 배포되는 사이트에도 이 파일을 함께 올리는 것이다. 나머지 글자는 Google Fonts와 jsDelivr에서 받으므로 그쪽에 방문자 IP가 간다. 처리방침에 적는다.

### Anthropic

- [상업 약관](https://www.anthropic.com/legal/commercial-terms): 출력은 고객의 것이고 고객 제품에 쓸 수 있다.
- [상표 지침](https://www.anthropic.com/legal/trademark-guidelines): 이름은 미리 허락받은 자료에만 쓴다. 모델 이름을 밝힐 의무는 없다. 지금 남은 곳은 결과 화면 아래 한 문장이다(`ReportScreen.tsx:173`).

### 인공지능기본법

2026-01-22부터 시행. 다른 회사의 AI로 서비스를 제공하면 무료여도 [이용사업자](https://www.msit.go.kr/bbs/view.do?sCode=user&mId=102&mPid=100&bbsSeqNo=81&nttSeqNo=3148988)다.

- [31조](https://www.law.go.kr/법령/인공지능발전과신뢰기반조성등에관한기본법/제31조): 생성형 AI를 쓴다고 **미리** 알리고, 결과물에 AI가 만들었다고 표시한다.
- 내려받거나 공유하는 결과물은 화면 안내만으로 부족하고 **파일 안에** 표시해야 한다. 공유 카드가 여기에 든다.
- 과태료는 최대 3천만 원이다. 유예는 [최소 1년](https://m.korea.kr/news/policyNewsView.do?newsId=148954629)이라 **빠르면 2027-01-22에 끝난다.** 정확한 날은 확인하지 못했다.

## 4. 확인하지 못한 것

Discogs와 KMDb 약관, 라이브러리별 라이선스, MusicBrainz의 한국 곡 수, 인공지능기본법 유예의 정확한 끝, 인물 사진과 포스터의 개별 권리.
