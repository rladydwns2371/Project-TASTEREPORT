import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MUSIC_QUESTIONS } from './musicQuestionnaire'
import { analyzeMusic, recommendMusic, type MusicReport as MusicReportData, type Recommendation } from './reportApi'
import type { MusicAnswer, MusicCatalogItem, MusicQuestion } from './types'
import { useMusicCatalogSearch } from './useCatalogSearch'
import { MUSIC_STORAGE_KEY, readAppRoute, returnHome, routeHash } from './navigation'

type MusicScreen = 'questionnaire' | 'review' | 'analyzing' | 'report'

const SKIP_LABELS: Record<NonNullable<MusicAnswer['skipReason']>, string> = {
  forgot: '기억이 안 나요',
  no_music: '공부할 땐 음악을 안 들어요',
  no_specific_song: '딱히 정해 둔 곡은 없어요',
}

function readMusicDraft(): MusicAnswer[] {
  try {
    const value = window.sessionStorage.getItem(MUSIC_STORAGE_KEY)
    return value ? (JSON.parse(value) as MusicAnswer[]) : []
  } catch {
    return []
  }
}

function findMusicAnswer(question: MusicQuestion, answers: MusicAnswer[]) {
  return answers.find((answer) => answer.questionId === question.id)
}

function musicAnswerLabel(question: MusicQuestion, answer?: MusicAnswer) {
  if (!answer || answer.skipped) return '선택하지 않았어요'
  if (answer.skipReason) return SKIP_LABELS[answer.skipReason]
  if (answer.options?.length) {
    const custom = answer.userText ? ` · ${answer.userText}` : ''
    return `${answer.options.join(' · ')}${custom}`
  }
  if (answer.contents?.length) {
    return answer.contents.map((item, index) => question.kind === 'rankedTracks' ? `${index + 1}. ${item.title}` : item.title).join(' · ')
  }
  return question.optional ? '추가한 곡이 없어요' : '아직 답하지 않았어요'
}

export function MusicFlow({ onExit }: { onExit: () => void }) {
  const initialRoute = useRef(readAppRoute())
  const [screen, setScreen] = useState<MusicScreen>(() => {
    if (initialRoute.current.theme !== 'music') return 'questionnaire'
    if (initialRoute.current.view === 'report' || initialRoute.current.view === 'analyzing') return 'review'
    return initialRoute.current.view
  })
  const [step, setStep] = useState(initialRoute.current.theme === 'music' ? initialRoute.current.step : 0)
  const [answers, setAnswers] = useState<MusicAnswer[]>(readMusicDraft)
  const [report, setReport] = useState<MusicReportData | null>(null)
  const [analysisError, setAnalysisError] = useState<string | null>(null)
  const [recommendations, setRecommendations] = useState<Recommendation[]>([])
  const [recommendationLoading, setRecommendationLoading] = useState(false)
  const [recommendationError, setRecommendationError] = useState<string | null>(null)

  useEffect(() => {
    window.sessionStorage.setItem(MUSIC_STORAGE_KEY, JSON.stringify(answers))
  }, [answers])

  useEffect(() => {
    const onHistory = () => {
      const route = readAppRoute()
      if (route.theme !== 'music') return
      setStep(route.step)
      setScreen(route.view === 'report' && !report ? 'review' : route.view)
    }
    window.addEventListener('popstate', onHistory)
    return () => window.removeEventListener('popstate', onHistory)
  }, [report])

  const historyReady = useRef(false)
  useEffect(() => {
    const nextHash = routeHash('music', screen, step)
    if (window.location.hash !== nextHash) {
      const method = historyReady.current ? 'pushState' : 'replaceState'
      window.history[method](null, '', nextHash)
    }
    historyReady.current = true
  }, [screen, step])

  const saveAnswer = (answer: MusicAnswer) => {
    setAnswers((current) => [...current.filter((item) => item.questionId !== answer.questionId), answer])
  }

  const restart = () => {
    window.sessionStorage.removeItem(MUSIC_STORAGE_KEY)
    setAnswers([])
    setRecommendations([])
    setStep(0)
    setScreen('questionnaire')
  }

  const runAnalysis = useCallback(async () => {
    setAnalysisError(null)
    setRecommendations([])
    setRecommendationError(null)
    setRecommendationLoading(true)
    void recommendMusic(answers).then((result) => {
      setRecommendations(result.items)
      setRecommendationError(result.complete ? null : result.message ?? null)
    }).catch(() => setRecommendationError('추천을 잠시 준비하지 못했어요.')).finally(() => setRecommendationLoading(false))
    try {
      const nextReport = await analyzeMusic(answers)
      setReport(nextReport)
      setScreen('report')
    } catch (error) {
      setAnalysisError(error instanceof Error ? error.message : 'AI 분석 중 문제가 생겼습니다.')
    }
  }, [answers])

  if (screen === 'review') {
    return (
      <MusicReview
        answers={answers}
        onAnalyze={() => setScreen('analyzing')}
        onBackToThemes={onExit}
        onEdit={(index) => { setStep(index); setScreen('questionnaire') }}
      />
    )
  }
  if (screen === 'analyzing') return <MusicAnalyzing error={analysisError} onAnalyze={runAnalysis} onBack={() => setScreen('review')} />
  if (screen === 'report' && report) {
    return <MusicReport recommendationError={recommendationError} recommendationLoading={recommendationLoading} recommendations={recommendations} report={report} onEdit={() => setScreen('review')} onExit={onExit} onRestart={restart} onRetryRecommendations={() => {
      setRecommendationLoading(true)
      setRecommendationError(null)
      void recommendMusic(answers).then((result) => { setRecommendations(result.items); setRecommendationError(result.complete ? null : result.message ?? null) }).catch(() => setRecommendationError('추천을 잠시 준비하지 못했어요.')).finally(() => setRecommendationLoading(false))
    }} />
  }

  const question = MUSIC_QUESTIONS[step]
  return (
    <MusicQuestionScreen
      key={question.id}
      answer={findMusicAnswer(question, answers)}
      answers={answers}
      onAnswer={saveAnswer}
      onBack={() => step === 0 ? onExit() : setStep((current) => current - 1)}
      onNext={() => step === MUSIC_QUESTIONS.length - 1 ? setScreen('review') : setStep((current) => current + 1)}
      question={question}
      step={step}
    />
  )
}

function MusicTopBar({ dark = false }: { dark?: boolean }) {
  return (
    <header className={dark ? 'top-bar dark' : 'top-bar'}>
      <button className="logo" onClick={returnHome} type="button" aria-label="홈으로 돌아가기">TASTE <b>REPORT</b></button>
      <span className="theme-label music-label"><i /> MUSIC TEST · PREVIEW</span>
    </header>
  )
}

type MusicQuestionScreenProps = {
  question: MusicQuestion
  answer?: MusicAnswer
  answers: MusicAnswer[]
  step: number
  onAnswer: (answer: MusicAnswer) => void
  onBack: () => void
  onNext: () => void
}

function MusicQuestionScreen({ question, answer, answers, step, onAnswer, onBack, onNext }: MusicQuestionScreenProps) {
  const [draft, setDraft] = useState<MusicAnswer>(() => answer ?? { questionId: question.id, role: question.role })

  useEffect(() => {
    setDraft(answer ?? { questionId: question.id, role: question.role })
  }, [answer, question.id, question.role])

  const isComplete = useMemo(() => {
    if (question.optional || draft.skipped || draft.skipReason) return true
    if (question.kind === 'multiChoice') return Boolean(draft.options?.length)
    return Boolean(draft.contents?.length)
  }, [draft, question.kind, question.optional])

  const update = (patch: Partial<MusicAnswer>) => {
    setDraft((current) => ({ ...current, ...patch, skipped: false, skipReason: undefined }))
  }

  const usedTracks = answers
    .filter((item) => item.questionId !== question.id)
    .flatMap((item) => item.contents ?? [])
    .filter((item) => item.itemType === 'track')

  const submit = () => {
    onAnswer(draft)
    onNext()
  }

  const chooseSkipReason = (skipReason: NonNullable<MusicAnswer['skipReason']>) => {
    onAnswer({ questionId: question.id, role: question.role, skipReason })
    onNext()
  }

  const skip = () => {
    onAnswer({ questionId: question.id, role: question.role, skipped: true })
    onNext()
  }

  const isCustomSelected = draft.options?.includes('기타')

  return (
    <main className="question-page music-question-page">
      <MusicTopBar />
      <div className="progress music-progress" aria-label={`전체 ${MUSIC_QUESTIONS.length}개 중 ${step + 1}번째 질문`}>
        <span style={{ width: `${((step + 1) / MUSIC_QUESTIONS.length) * 100}%` }} />
      </div>
      <section className="question-shell">
        <aside className="question-count" aria-hidden="true"><strong>{question.number}</strong><i /><span>{MUSIC_QUESTIONS.length}</span></aside>
        <article className="question-content">
          <header>
            <h1>{question.title.split('\n').map((line) => <span key={line}>{line}</span>)}</h1>
            <p className="question-guide">{question.guide}</p>
          </header>
          <div className="answer-zone">
            {draft.skipReason && (
              <div className="music-skip-selection">
                <span>현재 답변</span><strong>{SKIP_LABELS[draft.skipReason]}</strong>
                <button onClick={() => setDraft({ questionId: question.id, role: question.role })} type="button">곡으로 답하기</button>
              </div>
            )}
            {question.kind === 'multiChoice' && (
              <>
                <LimitedMultiChoice
                  exclusiveOption={question.exclusiveOption}
                  max={question.maxSelections ?? 3}
                  onChange={(options) => update({ options, userText: options.includes('기타') ? draft.userText : undefined })}
                  options={question.options ?? []}
                  selected={draft.options ?? []}
                />
                {question.allowCustom && isCustomSelected && (
                  <label className="other-genre-field">
                    <span>직접 적어주세요</span>
                    <input maxLength={40} onChange={(event) => update({ userText: event.target.value })} placeholder="예: OST, 시티팝" value={draft.userText ?? ''} />
                  </label>
                )}
              </>
            )}
            {question.kind === 'artists' && (
              <MusicCatalogSearch
                entity="artist"
                max={question.maxSelections ?? 3}
                onChange={(contents) => update({ contents })}
                placeholder="가수 이름을 검색해 주세요"
                selected={draft.contents ?? []}
              />
            )}
            {question.kind === 'rankedTracks' && (
              <MusicCatalogSearch
                entity="track"
                max={question.maxSelections ?? 3}
                onChange={(contents) => update({ contents })}
                placeholder="곡명이나 가수 이름을 검색해 주세요"
                ranked
                selected={draft.contents ?? []}
              />
            )}
            {question.kind === 'track' && (
              <MusicCatalogSearch
                entity="track"
                max={1}
                onChange={(contents) => update({ contents })}
                placeholder="곡명이나 가수 이름을 검색해 주세요"
                previous={usedTracks}
                selected={draft.contents ?? []}
              />
            )}
            {question.kind === 'tracks' && (
              <MusicCatalogSearch
                entity="track"
                excluded={usedTracks}
                max={question.maxSelections ?? 5}
                onChange={(contents) => update({ contents })}
                placeholder="추천하고 싶은 곡을 검색해 주세요"
                selected={draft.contents ?? []}
              />
            )}
          </div>
          <footer className="question-footer">
            <button className="back-button" onClick={onBack} type="button">← {step === 0 ? '테마 선택' : '이전'}</button>
            <div>
              {question.skipOptions?.map((option) => (
                <button className="skip-button music-skip" key={option.value} onClick={() => chooseSkipReason(option.value)} type="button">{option.label}</button>
              ))}
              {question.optional && <button className="skip-button" onClick={skip} type="button">건너뛰기</button>}
              <button className="primary-button music-primary" disabled={!isComplete} onClick={submit} type="button">
                {step === MUSIC_QUESTIONS.length - 1 ? '답변 확인하기' : '다음 질문'} <span>→</span>
              </button>
            </div>
          </footer>
        </article>
      </section>
    </main>
  )
}

function LimitedMultiChoice({ options, selected, max, exclusiveOption, onChange }: {
  options: string[]
  selected: string[]
  max: number
  exclusiveOption?: string
  onChange: (options: string[]) => void
}) {
  const toggle = (option: string) => {
    if (selected.includes(option)) {
      onChange(selected.filter((item) => item !== option))
      return
    }
    if (option === exclusiveOption) {
      onChange([option])
      return
    }
    const withoutExclusive = selected.filter((item) => item !== exclusiveOption)
    if (withoutExclusive.length < max) onChange([...withoutExclusive, option])
  }

  return (
    <div className="multi-choice-wrap">
      <p><strong>{selected.length}</strong> / {max} 선택</p>
      <div className="choice-grid">
        {options.map((option, index) => {
          const active = selected.includes(option)
          const disabled = !active && option !== exclusiveOption && selected.filter((item) => item !== exclusiveOption).length >= max
          return (
            <button className={active ? 'choice selected' : 'choice'} disabled={disabled} key={option} onClick={() => toggle(option)} type="button">
              <span>{String.fromCharCode(65 + index)}</span><strong>{option}</strong><i>{active ? '✓' : '+'}</i>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function MusicCatalogSearch({ entity, selected, max, onChange, placeholder, previous = [], excluded = [], ranked = false }: {
  entity: 'artist' | 'track'
  selected: MusicCatalogItem[]
  max: number
  onChange: (items: MusicCatalogItem[]) => void
  placeholder: string
  previous?: MusicCatalogItem[]
  excluded?: MusicCatalogItem[]
  ranked?: boolean
}) {
  const [query, setQuery] = useState('')
  const excludedIds = new Set([...selected, ...excluded].map((item) => item.providerId))
  const { items, loading, error, attribution, retry } = useMusicCatalogSearch(query, entity)
  const results = items.filter((item) => !excludedIds.has(item.providerId))

  const add = (item: MusicCatalogItem) => {
    if (selected.length >= max || selected.some((current) => current.providerId === item.providerId)) return
    onChange([...selected, item])
    setQuery('')
  }

  const move = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction
    if (nextIndex < 0 || nextIndex >= selected.length) return
    const next = [...selected]
    ;[next[index], next[nextIndex]] = [next[nextIndex], next[index]]
    onChange(next)
  }

  const previousChoices = previous.filter((item, index, all) => all.findIndex((candidate) => candidate.providerId === item.providerId) === index && !excludedIds.has(item.providerId)).slice(0, 6)

  return (
    <div className="multi-search music-search">
      <div className="selection-count"><strong>{selected.length}</strong> / {max} 선택{ranked && ' · 위에서부터 1위예요'}</div>
      {selected.length > 0 && (
        <div className={ranked ? 'music-selected-list ranked' : 'music-selected-list'}>
          {selected.map((item, index) => (
            <div key={item.providerId}>
              {ranked && <b>{index + 1}</b>}
              <AlbumTile item={item} />
              <span><strong>{item.title}</strong><small>{item.subtitle}{item.detail ? ` · ${item.detail}` : ''}</small></span>
              {ranked && <span className="rank-controls"><button disabled={index === 0} onClick={() => move(index, -1)} type="button">↑</button><button disabled={index === selected.length - 1} onClick={() => move(index, 1)} type="button">↓</button></span>}
              <button className="remove-music" onClick={() => onChange(selected.filter((current) => current.providerId !== item.providerId))} type="button">×</button>
            </div>
          ))}
        </div>
      )}
      {selected.length < max && (
        <div className="movie-search">
          <label><span>⌕</span><input onChange={(event) => setQuery(event.target.value)} placeholder={placeholder} value={query} />{query && <button onClick={() => setQuery('')} type="button">×</button>}</label>
          {!query && previousChoices.length > 0 && (
            <div className="previous-picks"><small>앞에서 고른 곡</small><div>{previousChoices.map((item) => <button key={item.providerId} onClick={() => add(item)} type="button">{item.title}</button>)}</div></div>
          )}
          {query.trim().length === 1 && <div className="search-hint">두 글자 이상 입력하면 검색해요.</div>}
          {query.trim().length >= 2 && (
            <div className="search-results compact-results">
              <p><strong>검색 결과</strong><span>{loading ? 'Apple 카탈로그에서 찾는 중…' : `${results.length}개 찾음`}</span></p>
              {loading ? <div className="search-status">음악 카탈로그를 검색하고 있어요.</div> : error ? (
                <div className="search-error"><span>{error}</span><button onClick={retry} type="button">다시 시도</button></div>
              ) : results.length ? results.map((item) => (
                <button key={item.providerId} onClick={() => add(item)} type="button">
                  <AlbumTile item={item} /><span><strong>{item.title}</strong><small>{item.subtitle}{item.detail ? ` · ${item.detail}` : ''}</small></span><i>추가 +</i>
                </button>
              )) : <div className="empty-result">검색 결과가 없어요. 곡명이나 가수명을 바꿔 다시 찾아보세요.</div>}
              {attribution && !loading && !error && <div className="catalog-credit"><a href={attribution.url} rel="noreferrer" target="_blank">{attribution.label}</a><span>{attribution.notice}</span></div>}
            </div>
          )}
        </div>
      )}
      {excluded.length > 0 && <p className="already-picked">앞서 고른 {excluded.length}곡은 이미 분석에 포함돼요.</p>}
    </div>
  )
}

function AlbumTile({ item }: { item: MusicCatalogItem }) {
  if (item.imageUrl) return <span className="album-tile has-image"><img alt="" src={item.imageUrl} /></span>
  return <span className="album-tile" style={{ background: item.accent }}><b>{item.title.slice(0, 1)}</b><i>{item.itemType === 'artist' ? 'ARTIST' : 'TRACK'}</i></span>
}

function MusicReview({ answers, onEdit, onAnalyze, onBackToThemes }: {
  answers: MusicAnswer[]
  onEdit: (index: number) => void
  onAnalyze: () => void
  onBackToThemes: () => void
}) {
  return (
    <main className="review-page music-review-page">
      <MusicTopBar />
      <section className="review-heading">
        <p className="kicker">READY TO READ YOUR PLAYLIST</p>
        <h1>이 선곡들로<br />취향을 읽어볼게요.</h1>
        <p>최애와 상황별 선곡을 같은 의미로 섞지 않고 분석해요.<br />바꾸고 싶은 답이 있다면 지금 수정할 수 있어요.</p>
      </section>
      <section className="review-list">
        {MUSIC_QUESTIONS.map((question, index) => (
          <button key={question.id} onClick={() => onEdit(index)} type="button">
            <span>{question.number}</span>
            <span><small>{question.title.replace('\n', ' ')}</small><strong>{musicAnswerLabel(question, findMusicAnswer(question, answers))}</strong></span>
            <i>수정 ↗</i>
          </button>
        ))}
      </section>
      <footer className="review-footer">
        <button className="back-button" onClick={onBackToThemes} type="button">← 테마 선택</button>
        <div><strong>10개의 음악 취향 질문 완료</strong><small>이 탭의 세션 동안 답변이 유지돼요.</small></div>
        <button className="primary-button big music-primary" onClick={onAnalyze} type="button">내 음악 취향 분석하기 <span>→</span></button>
      </footer>
    </main>
  )
}

function MusicAnalyzing({ error, onAnalyze, onBack }: { error: string | null, onAnalyze: () => Promise<void>, onBack: () => void }) {
  const stages = ['선곡마다 맡은 역할을 구분하고 있어요', '반복되는 음악적 결을 찾고 있어요', '최근 취향과 본진을 비교하고 있어요', '음악 DNA 리포트를 완성하고 있어요']
  const [active, setActive] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const started = useRef(false)

  useEffect(() => {
    const startedAt = Date.now()
    const interval = window.setInterval(() => {
      const seconds = Math.floor((Date.now() - startedAt) / 1000)
      setElapsed(seconds)
      setActive(seconds < 3 ? 0 : seconds < 7 ? 1 : seconds < 10 ? 2 : 3)
    }, 1000)
    if (!started.current) {
      started.current = true
      void onAnalyze()
    }
    return () => { window.clearInterval(interval) }
  }, [onAnalyze, stages.length])

  return (
    <main className="analyzing-page music-analyzing-page">
      <MusicTopBar />
      <section className="analysis-layout">
        <div className="analysis-visual music-analysis-visual" aria-hidden="true"><span className="orbit one" /><span className="orbit two" /><span className="orbit three" /><span className="analysis-core">♪</span><em className="floating-word word-one">RHYTHM</em><em className="floating-word word-two">MOOD</em><em className="floating-word word-three">VOICE</em></div>
        <div className="analysis-copy"><p className="kicker">AI MUSIC LAB · CLAUDE</p><h1>플레이리스트의<br />공통점을 찾고 있어요.</h1><ul>{stages.map((stage, index) => <li className={index <= active ? 'active' : ''} key={stage}><span>{index < active ? '✓' : index === active ? '●' : '○'}</span>{stage}</li>)}</ul><p className="analysis-elapsed">분석 시작 후 {elapsed}초 · 보통 5~12초 안에 카드가 먼저 완성돼요.</p><p className="disclaimer">이번 결과는 재미를 위한 취향 콘텐츠예요.<br />성격이나 음악 수준을 진단하지 않아요.</p>{error && <div className="analysis-error"><strong>{error}</strong><div><button onClick={() => void onAnalyze()} type="button">다시 분석하기</button><button onClick={onBack} type="button">답변 확인</button></div></div>}</div>
      </section>
    </main>
  )
}

function MusicReport({ report, recommendations, recommendationLoading, recommendationError, onRetryRecommendations, onEdit, onRestart, onExit }: { report: MusicReportData, recommendations: Recommendation[], recommendationLoading: boolean, recommendationError: string | null, onRetryRecommendations: () => void, onEdit: () => void, onRestart: () => void, onExit: () => void }) {
  return (
    <main className="report-page music-report-page">
      <MusicTopBar dark />
      <section className="music-report-hero">
        <div><img className="report-character-image" alt="음악 취향 캐릭터" src={`/characters/${report.character.visual_id}.svg`} /><p className="kicker">YOUR MUSIC DNA</p><h1>{report.character.name}</h1><p>{report.character.tagline}</p><div className="music-keywords">{report.character.keywords.map((keyword) => <span key={keyword}>#{keyword}</span>)}</div><small className={report.generated_by === 'fallback' ? 'analysis-source-notice fallback' : 'analysis-source-notice'}>{report.generated_by === 'fallback' ? '현재 AI 연결을 사용하지 못해 답변 기반 안전 카드가 표시됐어요. 서로 다른 답변도 결과가 비슷할 수 있어요.' : 'Claude가 이번 답변을 읽고 만든 카드예요.'}</small></div>
        <div className="rarity-card profile-card"><small>PLAYLIST PROFILE</small><strong>{report.taste_age}<em>세</em></strong><b>{report.taste_age_label}</b><div className="energy-profile"><span>테토력 {report.teto_percent}</span><i><em style={{ width: `${report.teto_percent}%` }} /></i><span>에겐력 {report.egen_percent}</span></div><p>{report.energy_reason}</p><span>실제 나이·성별·성격 판정이 아닌 선곡 에너지 기반 재미용 지표예요.</span></div>
      </section>

      <MusicShareCard recommendations={recommendations} report={report} />

      <section className="report-section light-section music-dna-report">
        <div className="section-heading"><span className="section-index">01</span><div><p className="kicker">MUSIC DNA COORDINATES</p><h2>플레이리스트를 움직이는<br />다섯 개의 축</h2></div></div>
        <div className="music-axis-grid">
          {report.axes.map(({ left, right, score }) => (
            <div key={left}><p><span>{left}</span><b>{right}</b></p><i><em style={{ left: `${score}%` }} /></i></div>
          ))}
        </div>
        <blockquote>“{report.one_liner}”</blockquote>
      </section>

      <section className="report-section music-discovery-section compact-insight">
        <span className="section-index">02</span>
        <div><p className="kicker">WHAT AI FOUND</p><h2>{report.highlight}</h2></div>
        <div className="music-compare-cards">{report.evidence.map((item, index) => <article key={item.question_id}><small>답변 근거 0{index + 1}</small><strong>{index === 0 ? report.representative_title : report.character.keywords[index]}</strong><p>{item.observation}</p></article>)}</div>
      </section>

      <section className="report-section light-section music-predictions">
        <div className="section-heading"><span className="section-index">03</span><div><p className="kicker">AI GUESSED IT</p><h2>취향 카드 다음에 도착한<br />노래 추천</h2><p>카드를 기다리게 하지 않고, 실제 곡인지 따로 확인했어요.</p></div></div>
        {recommendationLoading && <div className="recommend-loading">추천 후보의 곡명과 아티스트를 확인하고 있어요…</div>}
        {recommendations.length > 0 && <div className="music-pick-grid">{recommendations.map((item, index) => <article key={`${item.title}-${index}`}>{item.image_url && item.external_url ? <a className="music-cover" href={item.external_url} rel="noreferrer" target="_blank"><img alt={`${item.title} 앨범 아트`} src={item.image_url} /></a> : <span><b>{item.display_title.slice(0, 1)}</b></span>}<small>0{index + 1} · {item.origin === 'korea' ? '국내' : '해외'} · {item.genre}</small><h3>{item.origin === 'korea' ? item.display_title : item.title}</h3>{item.origin === 'korea' && item.display_title !== item.title && <p className="original-title">원제 · {item.title}</p>}<p>{item.creator}</p><p>{item.reason}</p>{item.external_url && <a className="apple-link" href={item.external_url} rel="noreferrer" target="_blank">Apple에서 보기 ↗</a>}{item.image_credit_label && <small className="album-credit">{item.image_credit_label}</small>}</article>)}</div>}
        {recommendationError && !recommendationLoading && <div className="recommend-retry"><span>{recommendationError}</span><button onClick={onRetryRecommendations} type="button">추천 다시 받기</button></div>}
      </section>

      <footer className="report-footer"><div><strong>이번 답변만으로 만든 재미용 취향 콘텐츠예요.</strong><small>음악 취향 나이와 테토·에겐력은 실제 나이·성별·성격 판정이 아니에요.</small><a className="openmoji-credit" href="https://openmoji.org/" rel="noreferrer" target="_blank">Character by OpenMoji · CC BY-SA 4.0</a></div><div><button onClick={onExit} type="button">테마 선택</button><button onClick={onEdit} type="button">답변 수정</button><button className="accent-button" onClick={onRestart} type="button">다시 답하기 ↗</button></div></footer>
    </main>
  )
}

function MusicShareCard({ report, recommendations }: { report: MusicReportData, recommendations: Recommendation[] }) {
  const [saved, setSaved] = useState(false)
  const save = async () => {
    const didSave = await downloadMusicShareCard(report, recommendations)
    if (didSave) { setSaved(true); window.setTimeout(() => setSaved(false), 1800) }
  }
  return (
    <section className="share-card-section music-share-section">
      <div className="share-card-copy"><p className="kicker">SHARE YOUR MUSIC DNA</p><h2>보는 순간<br />내 결과도 궁금하게.</h2><p>취향 나이와 캐릭터만 보여주는 대신, AI가 발견한 핵심 취향·선곡 에너지·추천곡까지 한 장의 작은 결과 리포트로 구성했어요.</p><span>수치는 실제 사용자 통계가 아닌 AI 추정 재미용 지표예요.</span></div>
      <div className="story-card-column">
        <div className={`story-card music-story-card music-story-v2 palette-${report.palette_id}`}>
          <header><span>TASTE REPORT</span><small>AI MUSIC TASTE TEST</small></header>
          <section className="story-hook"><span>내 플레이리스트를 AI가 읽는다면?</span><h3>내 음악 취향은<br />몇 살일까?</h3></section>
          <section className="story-profile-stage">
            <div className="music-card-rarity"><small>MY MUSIC AGE</small><strong>{report.taste_age}<em>세</em></strong><b>{report.taste_age_label}</b></div>
            <img className="story-character-image" alt="음악 취향 캐릭터" src={`/characters/${report.character.visual_id}.svg`} />
          </section>
          <section className="story-character"><small>AI가 발견한 나의 MUSIC DNA</small><h3>{report.character.name}</h3><p>{report.one_liner}</p></section>
          <div className="story-meta">{report.character.keywords.map((keyword) => <span key={keyword}>#{keyword}</span>)}</div>
          <div className="energy-profile"><span>테토력 {report.teto_percent}</span><i><em style={{ width: `${report.teto_percent}%` }} /></i><span>에겐력 {report.egen_percent}</span></div>
          <section className="story-ai-finding"><small>AI TASTE FINDING</small><p>{report.highlight}</p></section>
          <section className="story-picks"><small>취향 저격 추천</small>{recommendations.length > 0 ? <ol>{recommendations.slice(0, 3).map((item) => <li key={item.title}><b>{item.origin === 'korea' ? item.display_title : item.title}</b><span>{item.creator}</span></li>)}</ol> : <p>당신의 취향과 닮은 3곡을 찾는 중…</p>}</section>
          <footer><span>결과는 재미용 AI 분석이에요</span><b>내 음악 취향도 분석하기 ↗</b></footer>
        </div>
        <button className="save-card-button music-save-button" onClick={() => void save()} type="button">{saved ? '저장 완료 ✓' : '카드 이미지로 저장 ↓'}</button>
      </div>
    </section>
  )
}

async function downloadMusicShareCard(report: MusicReportData, recommendations: Recommendation[]) {
  await document.fonts.ready
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1920
  const context = canvas.getContext('2d')
  if (!context) return false
  const palette = musicCardPalette(report.palette_id)
  const violet = palette.background
  const ink = '#17151e'
  const lime = palette.accent
  context.fillStyle = violet
  context.fillRect(0, 0, 1080, 1920)
  context.strokeStyle = 'rgba(255,255,255,.2)'
  context.lineWidth = 3
  for (let y = 300; y < 1550; y += 130) {
    context.beginPath(); context.moveTo(70, y); context.bezierCurveTo(300, y - 100, 500, y + 100, 1010, y - 10); context.stroke()
  }
  context.fillStyle = '#fff'
  context.font = '700 32px "DM Sans", sans-serif'
  context.fillText('TASTE REPORT', 76, 95)
  context.textAlign = 'right'; context.font = '500 22px "DM Sans", sans-serif'; context.fillText('AI MUSIC TASTE TEST', 1004, 95); context.textAlign = 'left'
  context.fillStyle = lime; context.font = '700 22px "DM Sans", sans-serif'; context.fillText('내 플레이리스트를 AI가 읽는다면?', 76, 180)
  context.fillStyle = '#fff'; context.font = '400 58px "Jua", "Malgun Gothic", sans-serif'; context.fillText('내 음악 취향은 몇 살일까?', 76, 252)
  const characterImage = await loadMusicCardImage(`/characters/${report.character.visual_id}.svg`)
  if (characterImage) context.drawImage(characterImage, 700, 305, 300, 300)
  context.fillStyle = 'rgba(255,255,255,.68)'; context.font = '700 22px "DM Sans", sans-serif'; context.fillText('MY MUSIC AGE', 76, 355)
  context.fillStyle = lime; context.font = '700 280px "DM Sans", sans-serif'; context.fillText(`${report.taste_age}`, 55, 625)
  context.font = '400 42px "Jua", "Malgun Gothic", sans-serif'; context.fillText('세', 410, 600)
  context.fillStyle = '#fff'; context.font = '400 31px "Jua", "Malgun Gothic", sans-serif'; context.fillText(report.taste_age_label, 76, 685)
  context.fillStyle = ink; context.fillRect(76, 745, 575, 70)
  context.fillStyle = '#fff'; context.font = '400 27px "Jua", "Malgun Gothic", sans-serif'; context.fillText('AI가 발견한 나의 MUSIC DNA', 102, 790)
  context.fillStyle = lime; context.font = '700 22px "DM Sans", sans-serif'; context.fillText('TASTE CHARACTER', 76, 900)
  context.fillStyle = '#fff'; context.font = '400 84px "Jua", "Malgun Gothic", sans-serif'; context.fillText(report.character.name.slice(0, 11), 76, 995)
  context.font = '400 34px "Jua", "Malgun Gothic", sans-serif'; context.fillStyle = 'rgba(255,255,255,.82)'
  drawWrappedText(context, report.one_liner, 76, 1060, 900, 48, 2)
  context.fillStyle = '#fff'; context.font = '400 26px "Jua", "Malgun Gothic", sans-serif'; context.fillText(report.character.keywords.map((keyword) => `#${keyword}`).join('   '), 76, 1175)
  context.fillStyle = 'rgba(255,255,255,.18)'; context.fillRect(76, 1220, 928, 12)
  context.fillStyle = lime; context.fillRect(76, 1220, 928 * report.teto_percent / 100, 12)
  context.fillStyle = '#fff'; context.font = '700 24px "DM Sans", "Malgun Gothic", sans-serif'; context.fillText(`테토력 ${report.teto_percent}`, 76, 1278); context.textAlign = 'right'; context.fillText(`에겐력 ${report.egen_percent}`, 1004, 1278); context.textAlign = 'left'
  context.fillStyle = 'rgba(23,21,30,.72)'; context.fillRect(76, 1330, 928, 175)
  context.fillStyle = lime; context.font = '700 19px "DM Sans", sans-serif'; context.fillText('AI TASTE FINDING', 104, 1372)
  context.fillStyle = '#fff'; context.font = '400 28px "Jua", "Malgun Gothic", sans-serif'; drawWrappedText(context, report.highlight, 104, 1420, 860, 39, 2)
  context.fillStyle = lime; context.font = '700 20px "DM Sans", sans-serif'; context.fillText('취향 저격 추천 3', 76, 1570)
  context.fillStyle = '#fff'; context.font = '400 26px "Jua", "Malgun Gothic", sans-serif'
  recommendations.slice(0, 3).forEach((item, index) => {
    const title = item.origin === 'korea' ? item.display_title : item.title
    context.fillText(`${index + 1}. ${title}${item.creator ? ` · ${item.creator}` : ''}`.slice(0, 40), 76, 1620 + index * 42)
  })
  if (recommendations.length === 0) { context.fillStyle = 'rgba(255,255,255,.7)'; context.fillText('당신의 취향과 닮은 3곡을 찾는 중…', 76, 1620) }
  context.strokeStyle = 'rgba(255,255,255,.4)'; context.beginPath(); context.moveTo(76, 1760); context.lineTo(1004, 1760); context.stroke()
  context.fillStyle = 'rgba(255,255,255,.68)'; context.font = '500 22px "DM Sans", "Malgun Gothic", sans-serif'; context.fillText('결과는 재미용 AI 분석이에요', 76, 1820); context.textAlign = 'right'; context.fillStyle = lime; context.font = '700 25px "DM Sans", "Malgun Gothic", sans-serif'; context.fillText('내 음악 취향도 분석하기 ↗', 1004, 1820)
  context.textAlign = 'left'; context.fillStyle = 'rgba(255,255,255,.55)'; context.font = '400 17px "DM Sans", sans-serif'; context.fillText('Character by OpenMoji · CC BY-SA 4.0', 76, 1870)
  return await new Promise<boolean>((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) { resolve(false); return }
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'taste-report-music-dna.png'
      document.body.appendChild(link)
      link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1_000); resolve(true)
    }, 'image/png')
  })
}

function musicCardPalette(paletteId: string) {
  const palettes: Record<string, { background: string, accent: string }> = {
    midnight_violet: { background: '#7568df', accent: '#d9ff43' },
    neon_lime: { background: '#26342a', accent: '#caff4a' },
    sunset_pop: { background: '#d95f73', accent: '#ffe36b' },
    silver_wave: { background: '#4d6070', accent: '#bff4ff' },
  }
  return palettes[paletteId] ?? palettes.midnight_violet
}

function loadMusicCardImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
    image.src = src
  })
}

function drawWrappedText(context: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number, maxLines: number) {
  const characters = [...text]
  let line = ''
  let lineIndex = 0
  for (const character of characters) {
    const testLine = line + character
    if (context.measureText(testLine).width > maxWidth && line) {
      context.fillText(line, x, y + lineIndex * lineHeight)
      line = character
      lineIndex += 1
      if (lineIndex >= maxLines) return
    } else {
      line = testLine
    }
  }
  if (lineIndex < maxLines && line) context.fillText(line, x, y + lineIndex * lineHeight)
}
