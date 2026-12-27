import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { navigate } from '../../app/useRoute'
import { ANALYSIS_LIMIT_MS, useAnalysis } from '../../session/analysis'
import { useSession } from '../../session/store'
import { Cover } from '../../shared/ui/Cover'
import { Icon } from '../../shared/ui/Icon'
import { TopBar } from '../../shared/ui/TopBar'
import { useDocumentTitle } from '../../shared/useDocumentTitle'
import { useScreenFocus } from '../../shared/useScreenFocus'
import type { Theme, Work } from '../../themes'
import { analyze } from './analyze'
import styles from './AnalyzingScreen.module.css'
import { readingLines } from './readingLines'

const TICK_MS = 500
const TICKS_PER_LINE = 2
const VISIBLE_LINES = 3

export function AnalyzingScreen({ theme }: { theme: Theme }) {
  const analysis = useAnalysis(theme.id)
  // Two components, so that the title of each one takes the focus when it appears.
  return analysis.status === 'failed' ? (
    <Failed message={analysis.message} theme={theme} />
  ) : (
    <Running startedAt={analysis.status === 'running' ? analysis.startedAt : null} theme={theme} />
  )
}

function backToAnswers(theme: Theme) {
  navigate({ page: 'review', theme: theme.id }, { replace: true })
}

function Failed({ theme, message }: { theme: Theme; message: string }) {
  const headingRef = useScreenFocus<HTMLHeadingElement>()
  useDocumentTitle(`분석하지 못했어요 · ${theme.name} 취향 성적표`)
  return (
    <div className={styles.screen}>
      <TopBar />
      <main className={styles.failed}>
        <img alt="" height="96" src="/openmoji/thinking.svg" width="96" />
        <h1 ref={headingRef} tabIndex={-1}>
          아직 다 읽지 못했어요
        </h1>
        <p role="alert">{message}</p>
        <p>답변은 그대로 남아 있어요.</p>
        <div className={styles.failedActions}>
          <button className="button" onClick={() => backToAnswers(theme)} type="button">
            답변으로 돌아가기
          </button>
          <button className="button button-primary" onClick={() => analyze(theme)} type="button">
            다시 분석하기
          </button>
        </div>
      </main>
    </div>
  )
}

function Running({ theme, startedAt }: { theme: Theme; startedAt: number | null }) {
  const { answers } = useSession(theme.id)
  const headingRef = useScreenFocus<HTMLHeadingElement>()
  const lines = useMemo(() => readingLines(theme, answers), [theme, answers])
  const elapsed = useElapsed(startedAt)
  useDocumentTitle(`취향 분석 중 · ${theme.name} 취향 성적표`)

  const current = Math.min(Math.floor(elapsed / (TICK_MS * TICKS_PER_LINE)), lines.length - 1)
  const progress = Math.min(elapsed / ANALYSIS_LIMIT_MS, 1)
  const withWork = [...lines.slice(0, current + 1).reverse(), ...lines].find((line) => line.work)

  return (
    <div className={styles.screen}>
      <TopBar />
      <main className={styles.main} style={{ '--progress': progress } as CSSProperties}>
        {theme.id === 'movie' ? <Projector work={withWork?.work} /> : <Turntable work={withWork?.work} />}
        <div className={styles.status}>
          <h1 ref={headingRef} tabIndex={-1}>
            취향의 모양을 찾고 있어요.
          </h1>
          <ol aria-hidden="true" className={styles.lines}>
            {lines.slice(Math.max(current - VISIBLE_LINES + 1, 0), current + 1).map((line) => (
              <li className={line === lines[current] ? styles.now : undefined} key={line.text}>
                {line === lines[current] ? <i /> : <Icon name="check" size={17} />}
                {line.text}
              </li>
            ))}
          </ol>
          <div
            aria-label="분석 진행"
            aria-valuemax={ANALYSIS_LIMIT_MS / 1000}
            aria-valuemin={0}
            aria-valuenow={Math.round((progress * ANALYSIS_LIMIT_MS) / 1000)}
            aria-valuetext={`${Math.round(elapsed / 1000)}초 지남`}
            className={styles.meter}
            role="progressbar"
          >
            <i />
          </div>
          <p className={styles.hint}>
            카드는 다 되는 대로 열려요. 길어도 {ANALYSIS_LIMIT_MS / 1000}초예요. 추천{' '}
            {theme.id === 'movie' ? '영화' : '노래'}는 카드 다음에 도착해요.
          </p>
          <button className="text-button" onClick={() => backToAnswers(theme)} type="button">
            멈추고 답변으로 돌아가기
          </button>
        </div>
      </main>
    </div>
  )
}

function useElapsed(startedAt: number | null): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (startedAt === null) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS)
    return () => window.clearInterval(timer)
  }, [startedAt])
  return startedAt === null ? 0 : Math.max(now - startedAt, 0)
}

/** The countdown that films start with. Its hand shows how much of the time limit has passed. */
function Projector({ work }: { work: Work | undefined }) {
  return (
    <div aria-hidden="true" className={styles.projector}>
      <div className={styles.leader}>
        <i className={styles.sweep} />
        <i className={styles.rings} />
        {work ? (
          <Cover
            className={styles.poster}
            imageUrl={work.imageUrl}
            key={work.id}
            note={work.year}
            shape="poster"
            title={work.title}
          />
        ) : null}
      </div>
    </div>
  )
}

/** The tonearm moves towards the middle of the record as the time limit passes. */
function Turntable({ work }: { work: Work | undefined }) {
  return (
    <div aria-hidden="true" className={styles.turntable}>
      <div className={styles.record}>
        {work ? (
          <Cover
            className={styles.label}
            imageUrl={work.imageUrl}
            key={work.id}
            shape="square"
            title={work.title}
          />
        ) : null}
      </div>
      <svg className={styles.arm} viewBox="0 0 60 200">
        <circle cx="30" cy="24" fill="var(--ink)" r="20" />
        <circle cx="30" cy="24" fill="var(--accent)" r="8" />
        <path d="M30 24V150l-12 22" fill="none" stroke="var(--ink)" strokeWidth="7" />
        <path d="m22 164-13 24 10 6 13-24Z" fill="var(--ink)" />
      </svg>
    </div>
  )
}
