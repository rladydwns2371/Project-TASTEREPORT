import { useEffect } from 'react'
import { toHash } from '../../app/routes'
import { nextStep } from '../../session/nextStep'
import { useSession } from '../../session/store'
import fontLicense from '../../styles/fonts/OFL.txt?url'
import { Icon } from '../../shared/ui/Icon'
import { TopBar } from '../../shared/ui/TopBar'
import { useDocumentTitle } from '../../shared/useDocumentTitle'
import { THEMES, type ThemeId } from '../../themes'
import styles from './HomeScreen.module.css'
import { SampleCards } from './SampleCards'

/** Answers weigh more the larger they are written here. The prompts give Claude the same order. */
const WEIGHTS = ['인생 영화', '요즘 반복하는 노래', '친구에게 건넨 영화', '마지막으로 들은 노래']

export function HomeScreen() {
  useDocumentTitle('Taste Report · 영화와 음악 취향 성적표')
  useEffect(() => {
    // Without the braces, the promise that newer browsers return would count as a cleanup.
    window.scrollTo(0, 0)
  }, [])

  return (
    <div className={styles.page}>
      <TopBar />
      <main>
        <header className={styles.intro}>
          <h1>
            오늘은 어떤 취향을 <span>꺼내볼까요?</span>
          </h1>
          <p>몇 가지 질문에 답하면, 생성형 AI가 취향을 성적표와 캐릭터로 만들어드려요.</p>
        </header>

        <div className={styles.shelf}>
          <Entry themeId="movie">오래 남은 장면과 최애 캐릭터로 알아보는 나의 영화 취향</Entry>
          <Entry themeId="music">반복해서 듣는 곡과 선곡 습관으로 알아보는 나의 음악 취향</Entry>
        </div>

        <section className={styles.samples}>
          <div>
            <h2>이런 카드를 받아요</h2>
            <p>캐릭터와 숫자를 한 장에 담아요. 스토리에 바로 올릴 수 있는 크기예요.</p>
          </div>
          <SampleCards />
        </section>

        <section className={styles.how}>
          <div>
            <h2>답마다 무게를 다르게 읽어요</h2>
            <ul className={styles.weights}>
              {WEIGHTS.map((weight) => (
                <li key={weight}>{weight}</li>
              ))}
            </ul>
            <p>
              친구에게 추천한 영화를 내 인생 영화와 똑같이 세지 않아요. 별로였던 영화의 이유를 넘겨짚지도
              않아요.
            </p>
          </div>
          <div className={styles.promises}>
            <h2>실제로 있는 작품만 추천해요</h2>
            <p>AI가 고른 제목은 영화 목록과 Apple 카탈로그에서 한 번 더 확인한 뒤에 보여드려요.</p>
            <h2>답변은 이 탭에만 남아요</h2>
            <p>
              로그인이 없고, 탭을 닫으면 답변도 사라져요. 분석할 때만 서버를 거쳐 AI에게 보내고 우리 서버에는
              저장하지 않아요. 이용 기록에는 답변을 넣지 않아요.
            </p>
          </div>
        </section>
      </main>
      <footer className={styles.footer}>
        <p>재미로 보는 취향 콘텐츠예요. 성격이나 능력을 진단하지 않아요.</p>
        <p>
          영화 정보 <a href="https://www.wikidata.org/">Wikidata</a>, 음악 정보{' '}
          <a href="https://music.apple.com/">Apple</a>, 캐릭터와 아이콘{' '}
          <a href="https://openmoji.org/">OpenMoji</a> (CC BY-SA 4.0)
        </p>
        <p>
          <a href="/movie">영화 테스트 소개</a> · <a href="/music">음악 테스트 소개</a> ·{' '}
          <a href="/about.html">소개와 결과 읽는 법</a> · <a href="/privacy.html">개인정보와 이용 기록</a> ·{' '}
          <a href={fontLicense}>글꼴 라이선스</a>
        </p>
      </footer>
    </div>
  )
}

/** The movie entry is a ticket with a stub to tear off, the music entry a record in its sleeve. */
function Entry({ themeId, children }: { themeId: ThemeId; children: string }) {
  const theme = THEMES[themeId]
  const session = useSession(themeId)
  const step = nextStep(theme, session)
  const character = session.result?.report.character
  const total = theme.questions.length
  const isStarted = step.done > 0 && !character

  return (
    <a className={`${styles.entry} ${styles[themeId]}`} href={toHash(step.route)}>
      <span className={styles.front}>
        <strong>
          {theme.name} 취향 <span>성적표</span>
        </strong>
        <span className={styles.about}>{character ? `지난 결과: ${character.name}` : children}</span>
        <span className={styles.go}>
          {step.label} <Icon name="arrow-right" />
        </span>
        {isStarted ? (
          <span className={styles.meter}>
            <i style={{ width: `${(step.done / total) * 100}%` }} />
          </span>
        ) : null}
      </span>
      <span className={styles.back}>
        <span className={styles.badge} data-started={isStarted}>
          {character ? (
            <img alt="" src={`/characters/${character.id}.svg`} />
          ) : (
            <>
              <b>{isStarted ? `${step.done}/${total}` : total}</b>
              <small>{isStarted ? '답변' : '질문'}</small>
            </>
          )}
        </span>
      </span>
    </a>
  )
}
