import { useEffect } from 'react'
import { toHash } from '../../app/routes'
import type { FallbackReason, Report } from '../../api/reports'
import { isLoadingPicks, loadFanLine, reloadPicks } from '../../session/analysis'
import { measure } from '../../shared/measure'
import { nextStep } from '../../session/nextStep'
import { isResultCurrent, useSession, type Result } from '../../session/store'
import { PALETTES, toneStyle } from '../../shared/palettes'
import { Icon } from '../../shared/ui/Icon'
import { RestartButton } from '../../shared/ui/RestartButton'
import { TopBar } from '../../shared/ui/TopBar'
import { useDocumentTitle } from '../../shared/useDocumentTitle'
import { useScreenFocus } from '../../shared/useScreenFocus'
import { THEMES, type Theme } from '../../themes'
import { analyze } from '../analysis/analyze'
import { SharePanel } from '../share-card/SharePanel'
import { AxisList } from './AxisList'
import { EvidenceList } from './EvidenceList'
import { FanLine } from './FanLine'
import { MovieScore } from './MovieScore'
import { MusicProfile } from './MusicProfile'
import { PickList } from './PickList'
import styles from './ReportScreen.module.css'

export function ReportScreen({ theme }: { theme: Theme }) {
  const session = useSession(theme.id)
  const { result } = session
  // The app shell sends visitors without a result to the review.
  return result ? <ReportPage isCurrent={isResultCurrent(session)} result={result} theme={theme} /> : null
}

type ReportPageProps = { theme: Theme; result: Result; isCurrent: boolean }

function ReportPage({ theme, result, isCurrent }: ReportPageProps) {
  const { report, picks, fanLine } = result
  const { character } = report
  const hasNotice = !isCurrent || report.fallbackReason !== null
  const headingRef = useScreenFocus<HTMLHeadingElement>()
  useDocumentTitle(`${character.name} · ${theme.name} 취향 성적표`)

  // A reload in the middle of the recommendation request leaves nobody to finish it.
  useEffect(() => {
    if (picks.status === 'loading' && !isLoadingPicks(theme.id)) reloadPicks(theme.id)
  }, [picks.status, theme.id])
  useEffect(() => {
    if (fanLine === undefined) loadFanLine(theme.id)
  }, [fanLine, theme.id])

  return (
    <div className={styles.page} style={toneStyle(PALETTES[report.palette])}>
      <div className={styles.band}>
        <TopBar>
          <a className={styles.edit} href={toHash({ page: 'review', theme: theme.id })}>
            <Icon name="pencil" size={17} /> 답변 고치기
          </a>
        </TopBar>
      </div>
      <main className={styles.layout}>
        <header className={styles.hero}>
          <img
            alt=""
            className={styles.character}
            height="176"
            src={`/characters/${character.id}.svg`}
            width="176"
          />
          <p className={styles.theme}>내 {theme.name} 취향은</p>
          <h1 ref={headingRef} tabIndex={-1}>
            {character.name}
          </h1>
          <p className={styles.tagline}>{character.tagline}</p>
          <ul aria-label="키워드" className={styles.keywords}>
            {character.keywords.map((keyword) => (
              <li key={keyword}>#{keyword}</li>
            ))}
          </ul>
          <FanLine fanLine={fanLine} />
        </header>

        <div className={styles.body}>
          {hasNotice ? (
            <Notice isCurrent={isCurrent} reason={report.fallbackReason} theme={theme} />
          ) : null}
          {report.theme === 'movie' ? (
            <MovieScore report={report} />
          ) : (
            <MusicProfile hasRecord={!hasNotice} report={report} />
          )}

          <section className={styles.section}>
            <h2>이 답변에서 읽었어요</h2>
            <EvidenceList answers={result.answers} evidence={report.evidence} theme={theme} />
          </section>

          <section className={styles.section}>
            <h2>취향을 이루는 다섯 축</h2>
            <AxisList axes={report.axes} />
          </section>

          <section className={styles.section}>
            <h2>다음에 {theme.id === 'movie' ? '볼 영화' : '들을 노래'}</h2>
            <PickList onRetry={() => reloadPicks(theme.id)} picks={picks} theme={theme} />
          </section>
        </div>

        <SharePanel picks={picks.items.map((item) => item.title)} report={report} />

        <footer className={styles.footer}>
          <OtherTheme theme={THEMES[theme.id === 'movie' ? 'music' : 'movie']} />
          <Disclaimer hasFanLine={Boolean(fanLine)} report={report} />
          <RestartButton theme={theme} />
        </footer>
      </main>
    </div>
  )
}

const FALLBACK_REASONS: Record<FallbackReason, string> = {
  not_configured: 'AI가 연결되지 않아서',
  timeout: 'AI 답이 제때 오지 않아서',
  rate_limited: 'AI 요청이 몰려서',
  unavailable: 'AI에 연결하지 못해서',
  invalid_output: 'AI 답을 카드로 옮기지 못해서',
}

type NoticeProps = { theme: Theme; reason: FallbackReason | null; isCurrent: boolean }

function Notice({ theme, reason, isCurrent }: NoticeProps) {
  return (
    <div className={styles.notice}>
      <p>
        {isCurrent && reason
          ? `${FALLBACK_REASONS[reason]} 답변 규칙으로 만든 카드예요.`
          : '이 결과를 받은 뒤에 답변이 바뀌었어요.'}
      </p>
      {isCurrent && reason === 'not_configured' ? null : (
        <button className="button" onClick={() => analyze(theme)} type="button">
          <Icon name="refresh" size={18} /> {isCurrent ? 'AI로 다시 분석' : '바뀐 답변으로 분석'}
        </button>
      )}
    </div>
  )
}

function OtherTheme({ theme }: { theme: Theme }) {
  const step = nextStep(theme, useSession(theme.id))
  return (
    <a className={styles.other} data-kind={theme.id} href={toHash(step.route)} onClick={() => measure('other_theme', { to: theme.id })}>
      <span>
        <strong>{theme.name} 취향도 꺼내볼까요?</strong>
        <small>
          질문 {theme.questions.length}개
          {step.done ? ` 중 ${step.done}개 답했어요` : '에 답하면 돼요'}
        </small>
      </span>
      <b>
        {step.label} <Icon name="arrow-right" size={18} />
      </b>
    </a>
  )
}

function Disclaimer({ report, hasFanLine }: { report: Report; hasFanLine: boolean }) {
  return (
    <div className={styles.disclaimer}>
      <p>
        <b>이번 답변만으로 만든 재미용 취향 콘텐츠예요.</b>{' '}
        {report.theme === 'movie'
          ? '성격이나 능력을 진단하지 않아요. 점수는 취향의 색이 얼마나 뚜렷한지를 재미로 매긴 숫자예요.'
          : '실제 나이나 성별, 성격을 판정하지 않아요. 희소성은 사용자 통계가 아니라 재미용 추정이에요.'}
        {hasFanLine ? ' 팬끼리 통하는 이야기는 조사한 결과가 아니라 AI가 쓴 농담이에요.' : null}{' '}
        <a href="/about.html">결과 읽는 법</a>
      </p>
      <p>
        {report.fallbackReason ? '이 카드는 AI 없이 만들었어요. ' : '이 카드는 생성형 AI가 답변을 읽고 만들었어요. '}
        캐릭터와 아이콘:{' '}
        <a href="https://openmoji.org/" rel="noreferrer" target="_blank">
          OpenMoji
        </a>{' '}
        (CC BY-SA 4.0)
      </p>
    </div>
  )
}
