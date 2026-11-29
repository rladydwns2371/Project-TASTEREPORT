import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MusicFlow } from './MusicFlow'
import { MOVIE_QUESTIONS } from './questionnaire'
import { analyzeMovie, recommendMovie, type MovieReport, type Recommendation } from './reportApi'
import type { CatalogItem, MovieAnswer, MovieQuestion } from './types'
import { useMovieCatalogSearch } from './useCatalogSearch'
import { MOVIE_STORAGE_KEY, readAppRoute, returnHome, routeHash } from './navigation'

type Screen = 'theme' | 'questionnaire' | 'music' | 'review' | 'analyzing' | 'report'

function readDraft(): MovieAnswer[] {
  try {
    const value = window.sessionStorage.getItem(MOVIE_STORAGE_KEY)
    return value ? (JSON.parse(value) as MovieAnswer[]) : []
  } catch {
    return []
  }
}

function movieAnswer(question: MovieQuestion, answers: MovieAnswer[]) {
  return answers.find((answer) => answer.questionId === question.id)
}

function answerLabel(question: MovieQuestion, answer?: MovieAnswer) {
  if (!answer || answer.skipped) return '선택하지 않았어요'
  if (answer.options) return answer.options.join(' · ')
  if (answer.option) return answer.option
  if (answer.contents) return answer.contents.map((movie) => movie.title).join(' · ') || '추가 작품 없음'
  if (answer.content && answer.userText) return `${answer.content.title} · ${answer.userText}`
  if (answer.content) return answer.content.title
  if (answer.userText) return answer.userText
  return question.optional ? '입력하지 않았어요' : '아직 답하지 않았어요'
}

export default function App() {
  const initialRoute = useRef(readAppRoute())
  const [screen, setScreen] = useState<Screen>(() => {
    if (initialRoute.current.theme === 'music') return 'music'
    if (initialRoute.current.theme === 'movie') {
      if (initialRoute.current.view === 'report' || initialRoute.current.view === 'analyzing') return 'review'
      return initialRoute.current.view === 'questionnaire' ? 'questionnaire' : initialRoute.current.view
    }
    return 'theme'
  })
  const [step, setStep] = useState(initialRoute.current.step)
  const [answers, setAnswers] = useState<MovieAnswer[]>(readDraft)
  const [report, setReport] = useState<MovieReport | null>(null)
  const [analysisError, setAnalysisError] = useState<string | null>(null)
  const [recommendations, setRecommendations] = useState<Recommendation[]>([])
  const [recommendationLoading, setRecommendationLoading] = useState(false)
  const [recommendationError, setRecommendationError] = useState<string | null>(null)

  useEffect(() => {
    window.sessionStorage.setItem(MOVIE_STORAGE_KEY, JSON.stringify(answers))
  }, [answers])

  useEffect(() => {
    const onHistory = () => {
      const route = readAppRoute()
      if (route.theme === 'home') {
        setScreen('theme')
        setStep(0)
      } else if (route.theme === 'music') {
        setScreen('music')
      } else {
        setStep(route.step)
        setScreen(route.view === 'questionnaire' ? 'questionnaire' : route.view)
      }
    }
    window.addEventListener('popstate', onHistory)
    return () => window.removeEventListener('popstate', onHistory)
  }, [])

  const historyReady = useRef(false)
  useEffect(() => {
    if (screen === 'music') {
      historyReady.current = true
      return
    }
    const nextHash = screen === 'theme' ? '#/' : routeHash('movie', screen, step)
    if (window.location.hash !== nextHash) {
      const method = historyReady.current ? 'pushState' : 'replaceState'
      window.history[method](null, '', nextHash)
    }
    historyReady.current = true
  }, [screen, step])

  const saveAnswer = (answer: MovieAnswer) => {
    setAnswers((current) => [
      ...current.filter((item) => item.questionId !== answer.questionId),
      answer,
    ])
  }

  const runAnalysis = useCallback(async () => {
    setAnalysisError(null)
    setRecommendations([])
    setRecommendationError(null)
    setRecommendationLoading(true)
    void recommendMovie(answers).then((result) => {
      setRecommendations(result.items)
      setRecommendationError(result.complete ? null : result.message ?? null)
    }).catch(() => setRecommendationError('추천을 잠시 준비하지 못했어요.')).finally(() => setRecommendationLoading(false))
    try {
      const nextReport = await analyzeMovie(answers)
      setReport(nextReport)
      setScreen('report')
    } catch (error) {
      setAnalysisError(error instanceof Error ? error.message : 'AI 분석 중 문제가 생겼습니다.')
    }
  }, [answers])

  const restart = () => {
    window.sessionStorage.removeItem(MOVIE_STORAGE_KEY)
    setAnswers([])
    setRecommendations([])
    setStep(0)
    setScreen('theme')
  }

  if (screen === 'theme') {
    return <ThemeSelection onSelect={(theme) => setScreen(theme === 'movie' ? 'questionnaire' : 'music')} />
  }
  if (screen === 'music') return <MusicFlow onExit={() => setScreen('theme')} />
  if (screen === 'analyzing') return <AnalyzingScreen error={analysisError} onAnalyze={runAnalysis} onBack={() => setScreen('review')} />
  if (screen === 'report' && report) {
    return <ReportScreen recommendationError={recommendationError} recommendationLoading={recommendationLoading} recommendations={recommendations} report={report} onEdit={() => setScreen('review')} onRestart={restart} onRetryRecommendations={() => {
      setRecommendationLoading(true)
      setRecommendationError(null)
      void recommendMovie(answers).then((result) => { setRecommendations(result.items); setRecommendationError(result.complete ? null : result.message ?? null) }).catch(() => setRecommendationError('추천을 잠시 준비하지 못했어요.')).finally(() => setRecommendationLoading(false))
    }} />
  }
  if (screen === 'review') {
    return (
      <ReviewScreen
        answers={answers}
        onAnalyze={() => setScreen('analyzing')}
        onEdit={(index) => {
          setStep(index)
          setScreen('questionnaire')
        }}
      />
    )
  }

  return (
    <QuestionScreen
      key={MOVIE_QUESTIONS[step].id}
      answer={movieAnswer(MOVIE_QUESTIONS[step], answers)}
      answers={answers}
      onAnswer={saveAnswer}
      onBack={() => setStep((current) => Math.max(0, current - 1))}
      onNext={() => {
        if (step === MOVIE_QUESTIONS.length - 1) setScreen('review')
        else setStep((current) => current + 1)
      }}
      question={MOVIE_QUESTIONS[step]}
      step={step}
    />
  )
}

function ThemeSelection({ onSelect }: { onSelect: (theme: 'movie' | 'music') => void }) {
  return (
    <main className="theme-page">
      <TopBar />
      <section className="theme-intro">
        <span className="theme-doodle">✦</span>
        <h1>오늘은 어떤 취향을<br />꺼내볼까요?</h1>
        <p>몇 가지 질문에 답하면, 취향을 성적표와 캐릭터로 만들어드려요.</p>
      </section>
      <section className="theme-cards">
        <button className="theme-card movie-theme" onClick={() => onSelect('movie')} type="button">
          <span className="theme-card-number">01</span>
          <div className="theme-icon film-icon"><i /><i /><i /></div>
          <div><small>MOVIE TASTE</small><h2>영화 취향<br />성적표</h2><p>오래 남은 장면과 최애 캐릭터로 알아보는 나의 영화 취향</p></div>
          <strong>시작하기 →</strong>
        </button>
        <button className="theme-card music-theme" onClick={() => onSelect('music')} type="button">
          <span className="theme-card-number">02</span>
          <div className="theme-icon music-icon">♪</div>
          <div><small>MUSIC TASTE</small><h2>음악 취향<br />성적표</h2><p>반복해서 듣는 곡과 선곡 습관으로 알아보는 나의 음악 취향</p></div>
          <strong>시작하기 →</strong>
        </button>
      </section>
    </main>
  )
}

type QuestionScreenProps = {
  question: MovieQuestion
  answer?: MovieAnswer
  answers: MovieAnswer[]
  step: number
  onAnswer: (answer: MovieAnswer) => void
  onBack: () => void
  onNext: () => void
}

function QuestionScreen({ question, answer, answers, step, onAnswer, onBack, onNext }: QuestionScreenProps) {
  const [draft, setDraft] = useState<MovieAnswer>(() => answer ?? {
    questionId: question.id,
    role: question.role,
  })

  useEffect(() => {
    setDraft(answer ?? { questionId: question.id, role: question.role })
  }, [answer, question.id, question.role])

  const isComplete = useMemo(() => {
    if (draft.skipped || question.optional) return true
    if (question.kind === 'choice') return Boolean(draft.option)
    if (question.kind === 'multiChoice') return Boolean(draft.options?.length)
    if (question.kind === 'text') return Boolean(draft.userText?.trim())
    if (question.kind === 'movie') return Boolean(draft.content)
    if (question.kind === 'movies') return true
    return Boolean(draft.content && draft.userText?.trim())
  }, [draft, question.kind, question.optional])

  const selectedGenres = answers.find((item) => item.questionId === 'movie_primary_genre')?.options ?? []
  const displayTitle = question.id === 'movie_outside_taste' && selectedGenres.length
    ? `${selectedGenres.join('·')} 장르에는 속하지 않지만,\n가장 재미있었던 영화는 뭐예요?`
    : question.title

  const update = (patch: Partial<MovieAnswer>) => {
    setDraft((current) => ({ ...current, ...patch, skipped: false }))
  }

  const continueFlow = () => {
    onAnswer(draft)
    onNext()
  }

  const skip = () => {
    const skipped = { questionId: question.id, role: question.role, skipped: true }
    onAnswer(skipped)
    onNext()
  }

  return (
    <main className="question-page">
      <TopBar />
      <div className="progress" aria-label={`전체 ${MOVIE_QUESTIONS.length}개 중 ${step + 1}번째 질문`}>
        <span style={{ width: `${((step + 1) / MOVIE_QUESTIONS.length) * 100}%` }} />
      </div>

      <section className="question-shell">
        <aside className="question-count" aria-hidden="true">
          <strong>{question.number}</strong>
          <i />
          <span>{MOVIE_QUESTIONS.length}</span>
        </aside>

        <article className="question-content">
          <header>
            <h1>{displayTitle.split('\n').map((line) => <span key={line}>{line}</span>)}</h1>
          </header>

          <div className="answer-zone">
            {question.kind === 'choice' && (
              <ChoiceAnswer
                options={question.options ?? []}
                selected={draft.option}
                onSelect={(option) => update({ option })}
              />
            )}
            {question.kind === 'multiChoice' && (
              <>
                <MultiChoiceAnswer
                  options={question.options ?? []}
                  selected={draft.options ?? []}
                  onChange={(options) => update({ options })}
                />
                {draft.options?.includes('기타 · 좋아하는 장르가 여기에 없어요') && (
                  <label className="other-genre-field">
                    <span>좋아하는 장르를 직접 적어주세요</span>
                    <input
                      maxLength={40}
                      onChange={(event) => update({ userText: event.target.value })}
                      placeholder="예: 뮤지컬 영화, 스포츠 영화"
                      value={draft.userText ?? ''}
                    />
                  </label>
                )}
              </>
            )}
            {question.kind === 'text' && (
              <TextAnswer
                maxLength={question.maxLength}
                placeholder={question.placeholder}
                value={draft.userText ?? ''}
                onChange={(userText) => update({ userText })}
              />
            )}
            {(question.kind === 'movie' || question.kind === 'movieText') && (
              <MovieSearch
                placeholder={question.placeholder}
                selected={draft.content}
                usedMovies={answers.flatMap((item) => item.content ? [item.content] : item.contents ?? [])}
                onSelect={(content) => update({ content })}
              />
            )}
            {question.kind === 'movieText' && draft.content && (
              <label className="text-answer compact">
                <span>{question.textLabel}</span>
                <textarea
                  maxLength={question.maxLength}
                  onChange={(event) => update({ userText: event.target.value })}
                  placeholder={question.textPlaceholder}
                  rows={3}
                  value={draft.userText ?? ''}
                />
                <small>{draft.userText?.length ?? 0} / {question.maxLength}</small>
              </label>
            )}
            {question.kind === 'movies' && (
              <MultiMovieSearch
                selected={draft.contents ?? []}
                usedMovies={answers.flatMap((item) => item.content ? [item.content] : [])}
                onChange={(contents) => update({ contents })}
              />
            )}
          </div>

          <footer className="question-footer">
            <button className="back-button" disabled={step === 0} onClick={onBack} type="button">← 이전</button>
            <div>
              {(question.allowNone || question.optional) && (
                <button className="skip-button" onClick={skip} type="button">
                  {question.allowNone ? '딱히 없어요' : '건너뛰기'}
                </button>
              )}
              <button className="primary-button" disabled={!isComplete} onClick={continueFlow} type="button">
                {step === MOVIE_QUESTIONS.length - 1 ? '답변 확인하기' : '다음 질문'} <span>→</span>
              </button>
            </div>
          </footer>
        </article>
      </section>
    </main>
  )
}

function TopBar({ dark = false }: { dark?: boolean }) {
  return (
    <header className={dark ? 'top-bar dark' : 'top-bar'}>
      <button className="logo" onClick={returnHome} type="button" aria-label="홈으로 돌아가기">TASTE <b>REPORT</b></button>
      <span className="theme-label"><i /> MOVIE TEST · PREVIEW</span>
    </header>
  )
}

function ChoiceAnswer({ options, selected, onSelect }: { options: string[], selected?: string, onSelect: (option: string) => void }) {
  return (
    <div className="choice-grid">
      {options.map((option, index) => (
        <button className={selected === option ? 'choice selected' : 'choice'} key={option} onClick={() => onSelect(option)} type="button">
          <span>{String.fromCharCode(65 + index)}</span>
          <strong>{option}</strong>
          <i>{selected === option ? '✓' : '↗'}</i>
        </button>
      ))}
    </div>
  )
}

function MultiChoiceAnswer({ options, selected, onChange }: { options: string[], selected: string[], onChange: (options: string[]) => void }) {
  return (
    <div className="multi-choice-wrap">
      <p><strong>{selected.length}</strong>개 선택 · 제한 없이 골라도 괜찮아요</p>
      <div className="choice-grid">
        {options.map((option, index) => {
          const isSelected = selected.includes(option)
          return (
            <button
              className={isSelected ? 'choice selected' : 'choice'}
              key={option}
              onClick={() => onChange(isSelected ? selected.filter((item) => item !== option) : [...selected, option])}
              type="button"
            >
              <span>{String.fromCharCode(65 + index)}</span><strong>{option}</strong><i>{isSelected ? '✓' : '+'}</i>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function TextAnswer({ value, placeholder, maxLength, onChange }: { value: string, placeholder?: string, maxLength?: number, onChange: (value: string) => void }) {
  return (
    <label className="text-answer">
      <textarea autoFocus maxLength={maxLength} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} rows={5} value={value} />
      <small>{value.length} / {maxLength}</small>
    </label>
  )
}

type MovieSearchProps = {
  selected?: CatalogItem
  usedMovies: CatalogItem[]
  placeholder?: string
  onSelect: (movie?: CatalogItem) => void
}

function MovieSearch({ selected, usedMovies, placeholder, onSelect }: MovieSearchProps) {
  const [query, setQuery] = useState('')
  const { items: results, loading, error, attribution, retry } = useMovieCatalogSearch(query)

  if (selected) {
    return (
      <div className="selected-movie">
        <Poster movie={selected} />
        <div>
          <small>선택한 영화</small><strong>{selected.title}</strong><span>{movieMeta(selected)}</span>
          {selected.imageCredit && <ImageCredit movie={selected} className="selected-image-credit" />}
        </div>
        <button onClick={() => { setQuery(''); onSelect(undefined) }} type="button">다시 고르기</button>
      </div>
    )
  }

  return (
    <div className="movie-search">
      <label>
        <span>⌕</span>
        <input autoFocus onChange={(event) => setQuery(event.target.value)} placeholder={placeholder} value={query} />
        {query && <button onClick={() => setQuery('')} type="button">×</button>}
      </label>
      {!query && usedMovies.length > 0 && (
        <div className="previous-picks">
          <small>앞에서 고른 영화</small>
          <div>{usedMovies.slice(0, 4).map((movie) => <button key={movie.providerId} onClick={() => onSelect(movie)} type="button">{movie.title}</button>)}</div>
        </div>
      )}
      {query.trim().length === 1 && <div className="search-hint">두 글자 이상 입력하면 검색해요.</div>}
      {query.trim().length >= 2 && (
        <div className="search-results">
          <p><strong>검색 결과</strong><span>{loading ? 'Wikidata에서 찾는 중…' : `${results.length}개 찾음`}</span></p>
          {loading ? <div className="search-status">영화 카탈로그를 검색하고 있어요.</div> : error ? (
            <div className="search-error"><span>{error}</span><button onClick={retry} type="button">다시 시도</button></div>
          ) : results.length ? results.map((movie) => (
            <MovieResult key={movie.providerId} movie={movie} onChoose={() => onSelect(movie)} verb="선택" />
          )) : <div className="empty-result">검색 결과가 없어요. 원제나 다른 제목으로 다시 찾아보세요.</div>}
          {attribution && !loading && !error && <CatalogCredit label={attribution.label} notice={attribution.notice} url={attribution.url} />}
        </div>
      )}
    </div>
  )
}

function MultiMovieSearch({ selected, usedMovies, onChange }: { selected: CatalogItem[], usedMovies: CatalogItem[], onChange: (movies: CatalogItem[]) => void }) {
  const [query, setQuery] = useState('')
  const excludedIds = new Set([...selected, ...usedMovies].map((movie) => movie.providerId))
  const { items, loading, error, attribution, retry } = useMovieCatalogSearch(query)
  const results = items.filter((movie) => !excludedIds.has(movie.providerId))

  return (
    <div className="multi-search">
      <div className="selection-count"><strong>{selected.length}</strong> / 5 선택</div>
      {selected.length > 0 && (
        <div className="selected-list">
          {selected.map((movie) => (
            <button key={movie.providerId} onClick={() => onChange(selected.filter((item) => item.providerId !== movie.providerId))} type="button">
              {movie.title} <span>×</span>
            </button>
          ))}
        </div>
      )}
      {selected.length < 5 && (
        <div className="movie-search">
          <label><span>⌕</span><input onChange={(event) => setQuery(event.target.value)} placeholder="영화를 검색해 추가해 주세요" value={query} /></label>
          {query.trim().length === 1 && <div className="search-hint">두 글자 이상 입력하면 검색해요.</div>}
          {query.trim().length >= 2 && <div className="search-results compact-results">
            <p><strong>검색 결과</strong><span>{loading ? 'Wikidata에서 찾는 중…' : `${results.length}개 찾음`}</span></p>
            {loading ? <div className="search-status">영화 카탈로그를 검색하고 있어요.</div> : error ? (
              <div className="search-error"><span>{error}</span><button onClick={retry} type="button">다시 시도</button></div>
            ) : results.length ? results.map((movie) => (
              <MovieResult key={movie.providerId} movie={movie} onChoose={() => { onChange([...selected, movie]); setQuery('') }} verb="추가" />
            )) : <div className="empty-result">추가할 수 있는 영화를 찾지 못했어요.</div>}
            {attribution && !loading && !error && <CatalogCredit label={attribution.label} notice={attribution.notice} url={attribution.url} />}
          </div>}
        </div>
      )}
      {usedMovies.length > 0 && <p className="already-picked">앞서 고른 {usedMovies.length}편은 이미 분석에 포함돼요.</p>}
    </div>
  )
}

function Poster({ movie }: { movie: CatalogItem }) {
  if (movie.imageUrl) return <span className="poster poster-image"><img alt={`${movie.title} 관련 이미지`} src={movie.imageUrl} /></span>
  return <span className="poster" style={{ background: movie.accent }}><b>{movie.title.slice(0, 2)}</b><i>FILM</i></span>
}

function MovieResult({ movie, onChoose, verb }: { movie: CatalogItem, onChoose: () => void, verb: '선택' | '추가' }) {
  return (
    <div className="movie-result">
      <button className="movie-result-choice" onClick={onChoose} type="button">
        <Poster movie={movie} />
        <span><strong>{movie.title}</strong><small>{movieMeta(movie)}</small></span>
        <i>{verb} +</i>
      </button>
      {movie.imageCredit && <ImageCredit movie={movie} className="image-credit" />}
    </div>
  )
}

function ImageCredit({ movie, className }: { movie: CatalogItem, className: string }) {
  if (!movie.imageCredit) return null
  return (
    <a className={className} href={movie.imageCredit.sourceUrl} rel="noreferrer" target="_blank">
      이미지 {movie.imageCredit.creator} · {movie.imageCredit.license}
    </a>
  )
}

function movieMeta(movie: CatalogItem) {
  return [movie.year, movie.subtitle, movie.detail].filter(Boolean).join(' · ') || '상세 정보 없음'
}

function CatalogCredit({ label, notice, url }: { label: string, notice: string, url: string }) {
  return <div className="catalog-credit"><a href={url} rel="noreferrer" target="_blank">{label}</a><span>{notice}</span></div>
}

function ReviewScreen({ answers, onEdit, onAnalyze }: { answers: MovieAnswer[], onEdit: (index: number) => void, onAnalyze: () => void }) {
  return (
    <main className="review-page">
      <TopBar />
      <section className="review-heading">
        <p className="kicker">READY TO READ YOUR TASTE</p>
        <h1>이 답변들로<br />취향을 읽어볼게요.</h1>
        <p>질문마다 다른 의미를 그대로 보존해서 분석해요.<br />바꾸고 싶은 답이 있다면 지금 수정할 수 있어요.</p>
      </section>
      <section className="review-list">
        {MOVIE_QUESTIONS.map((question, index) => (
          <button key={question.id} onClick={() => onEdit(index)} type="button">
            <span>{question.number}</span>
            <span><small>{question.title.replace('\n', ' ')}</small><strong>{answerLabel(question, movieAnswer(question, answers))}</strong></span>
            <i>수정 ↗</i>
          </button>
        ))}
      </section>
      <footer className="review-footer">
        <div><strong>11개의 취향 질문 완료</strong><small>새로고침해도 이 탭이 열려 있는 동안 답변이 유지돼요.</small></div>
        <button className="primary-button big" onClick={onAnalyze} type="button">내 취향 분석하기 <span>→</span></button>
      </footer>
    </main>
  )
}

function AnalyzingScreen({ error, onAnalyze, onBack }: { error: string | null, onAnalyze: () => Promise<void>, onBack: () => void }) {
  const stages = ['답변의 역할을 정리하고 있어요', '영화 사이의 공통점을 찾고 있어요', '의외의 선택을 비교하고 있어요', '취향 성적표를 완성하고 있어요']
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
    <main className="analyzing-page">
      <TopBar />
      <section className="analysis-layout">
        <div className="analysis-visual" aria-hidden="true">
          <span className="orbit one" /><span className="orbit two" /><span className="orbit three" />
          <span className="analysis-core">TR</span>
          <em className="floating-word word-one">CONTEXT</em><em className="floating-word word-two">PATTERN</em><em className="floating-word word-three">SURPRISE</em>
        </div>
        <div className="analysis-copy">
          <p className="kicker">AI TASTE LAB · CLAUDE</p>
          <h1>취향의 모양을<br />찾고 있어요.</h1>
          <ul>{stages.map((stage, index) => <li className={index <= active ? 'active' : ''} key={stage}><span>{index < active ? '✓' : index === active ? '●' : '○'}</span>{stage}</li>)}</ul>
          <p className="analysis-elapsed">분석 시작 후 {elapsed}초 · 보통 5~12초 안에 카드가 먼저 완성돼요.</p>
          <p className="disclaimer">이번 결과는 재미를 위한 취향 콘텐츠예요.<br />성격이나 능력을 진단하지 않아요.</p>
          {error && <div className="analysis-error"><strong>{error}</strong><div><button onClick={() => void onAnalyze()} type="button">다시 분석하기</button><button onClick={onBack} type="button">답변 확인</button></div></div>}
        </div>
      </section>
    </main>
  )
}

function ReportScreen({ report, recommendations, recommendationLoading, recommendationError, onRetryRecommendations, onEdit, onRestart }: { report: MovieReport, recommendations: Recommendation[], recommendationLoading: boolean, recommendationError: string | null, onRetryRecommendations: () => void, onEdit: () => void, onRestart: () => void }) {
  return (
    <main className="report-page">
      <TopBar dark />
      <section className="report-hero">
        <div className="score-block"><span>AI TASTE SCORE</span><strong>{report.score}</strong><small>/ 100</small><em>{report.grade} · {report.character.name}</em></div>
        <div className="hero-report-copy">
          <p className="kicker">YOUR MOVIE TASTE</p>
          <h1>{report.character.emoji} {report.one_liner}</h1>
          <p>{report.character.tagline}</p>
          <div className="tag-row">{report.character.keywords.map((keyword) => <span key={keyword}>#{keyword}</span>)}</div>
          <small className={report.generated_by === 'fallback' ? 'analysis-source-notice fallback' : 'analysis-source-notice'}>{report.generated_by === 'fallback' ? '현재 AI 연결을 사용하지 못해 답변 기반 안전 카드가 표시됐어요. 서로 다른 답변도 결과가 비슷할 수 있어요.' : 'Claude가 이번 답변을 읽고 만든 재미용 취향 카드예요.'}</small>
        </div>
      </section>

      <ShareCardSection recommendations={recommendations} report={report} />

      <section className="character-section report-section compact-insight">
        <span className="section-index">01</span>
        <div className="character-art"><img alt="취향 캐릭터" src={`/characters/${report.character.visual_id}.svg`} /><i /><b>{report.representative_title}</b></div>
        <div><p className="kicker">WHAT AI FOUND</p><h2>{report.highlight}</h2><ul>{report.evidence.map((item, index) => <li key={item.question_id}><span>0{index + 1}</span>{item.observation}</li>)}</ul></div>
      </section>

      <section className="dna-section report-section light-section">
        <div className="section-heading"><span className="section-index">02</span><div><p className="kicker">CINEMA DNA</p><h2>취향을 이루는<br />다섯 개의 축</h2></div></div>
        <div className="dna-list">
          {report.axes.map(({ left, right, score }) => <div key={left}><p><span>{left}</span><b>{right}</b></p><i><em style={{ left: `${score}%` }} /></i></div>)}
        </div>
        <blockquote>“{report.one_liner}”</blockquote>
      </section>

      <section className="recommend-section report-section light-section">
        <div className="section-heading"><span className="section-index">03</span><div><p className="kicker">AI GUESSED IT</p><h2>취향 카드 다음에 도착한<br />영화 추천</h2><p>카드를 기다리게 하지 않고, 실제 작품인지 따로 확인했어요.</p></div></div>
        {recommendationLoading && <div className="recommend-loading">추천 후보의 제목과 실제 작품 여부를 확인하고 있어요…</div>}
        {recommendations.length > 0 && <div className="recommend-grid">{recommendations.map((item, index) => <article key={`${item.title}-${index}`}><span>0{index + 1}</span><div className={item.image_url ? 'fake-poster has-image' : 'fake-poster'}>{item.image_url ? <img alt={`${item.display_title} 관련 이미지`} src={item.image_url} /> : <b>{item.display_title.slice(0, 2)}</b>}</div>{item.image_credit_url && <small className="poster-credit"><a href={item.image_credit_url} rel="noreferrer" target="_blank">{item.image_credit_label}</a></small>}<small>{item.origin === 'korea' ? '국내' : '해외'} · {item.genre}{item.release_year ? ` · ${item.release_year}` : ''}</small><h3>{item.display_title}</h3>{item.display_title !== item.title && <p className="original-title">원제 · {item.title}</p>}<p>{item.reason}</p></article>)}</div>}
        {recommendationError && !recommendationLoading && <div className="recommend-retry"><span>{recommendationError}</span><button onClick={onRetryRecommendations} type="button">추천 다시 받기</button></div>}
      </section>

      <footer className="report-footer"><div><strong>이번 답변만으로 만든 재미용 취향 콘텐츠예요.</strong><small>성격이나 능력을 진단하는 결과가 아니에요.</small><a className="openmoji-credit" href="https://openmoji.org/" rel="noreferrer" target="_blank">Character by OpenMoji · CC BY-SA 4.0</a></div><div><button onClick={onEdit} type="button">답변 수정</button><button className="accent-button" onClick={onRestart} type="button">처음부터 다시 ↗</button></div></footer>
    </main>
  )
}

function ShareCardSection({ report, recommendations }: { report: MovieReport, recommendations: Recommendation[] }) {
  const [saved, setSaved] = useState(false)

  const saveCard = async () => {
    const didSave = await downloadShareCard(report, recommendations)
    if (didSave) {
      setSaved(true)
      window.setTimeout(() => setSaved(false), 1800)
    }
  }

  return (
    <section className="share-card-section">
      <div className="share-card-copy">
        <p className="kicker">SHARE YOUR SCORE</p>
        <h2>한 장에 담아보는<br />나의 영화 취향 성적표</h2>
        <p>점수와 캐릭터뿐 아니라 AI 핵심 발견, 답변 근거, 취향의 다섯 축과 추천까지 현재 리포트의 정보를 한 장에 담았어요.</p>
        <span>버튼을 누르면 휴대폰에서 보기 좋은 9:16 PNG 이미지로 저장돼요.</span>
      </div>
      <div className="story-card-column">
        <div className={`story-card movie-story-full palette-${report.palette_id}`} aria-label="공유용 영화 취향 성적표 미리보기">
          <header><span>TASTE REPORT</span><small>MOVIE · 2026</small></header>
          <section className="movie-story-summary"><div><small>MY MOVIE SCORE</small><strong>{report.score}<em>점</em></strong><b>{report.grade} · {report.character.name}</b></div><img alt="영화 취향 캐릭터" src={`/characters/${report.character.visual_id}.svg`} /></section>
          <section className="movie-story-character"><h3>{report.one_liner}</h3><p>{report.character.tagline}</p></section>
          <div className="story-meta">{report.character.keywords.map((keyword) => <span key={keyword}>#{keyword}</span>)}</div>
          <section className="movie-story-finding"><small>WHAT AI FOUND</small><p>{report.highlight}</p><ul>{report.evidence.map((item) => <li key={item.question_id}>{item.observation}</li>)}</ul></section>
          <section className="movie-story-axes"><small>CINEMA DNA · 5 AXES</small>{report.axes.map((axis) => <div key={axis.left}><span>{axis.left}</span><i><em style={{ left: `${axis.score}%` }} /></i><b>{axis.right}</b></div>)}</section>
          <section className="movie-story-picks"><small>AI RECOMMENDS</small>{recommendations.length ? <ol>{recommendations.slice(0, 3).map((item) => <li key={item.title}>{item.display_title}</li>)}</ol> : <p>추천 작품을 확인하고 있어요.</p>}</section>
          <footer><span>대표 선택 · {report.representative_title}</span><b>{report.generated_by === 'fallback' ? '답변 기반 안전 카드' : 'CLAUDE AI 분석'}</b></footer>
        </div>
        <button className="save-card-button" onClick={() => void saveCard()} type="button">
          {saved ? '저장 완료 ✓' : '카드 이미지로 저장 ↓'}
        </button>
      </div>
    </section>
  )
}

async function downloadShareCard(report: MovieReport, recommendations: Recommendation[]) {
  await document.fonts.ready
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1920
  const context = canvas.getContext('2d')
  if (!context) return false

  const ink = '#ffffff'
  const palette = movieCardPalette(report.palette_id)
  const lime = palette.accent
  const coral = palette.sticker
  context.fillStyle = palette.background
  context.fillRect(0, 0, canvas.width, canvas.height)

  context.strokeStyle = 'rgba(255,255,255,.12)'
  context.lineWidth = 3
  for (const radius of [230, 350, 470]) {
    context.beginPath()
    context.arc(1010, 630, radius, 0, Math.PI * 2)
    context.stroke()
  }

  context.fillStyle = ink
  context.font = '700 32px "DM Sans", sans-serif'
  context.fillText('TASTE REPORT', 76, 92)
  context.textAlign = 'right'
  context.font = '500 24px "DM Sans", sans-serif'
  context.fillText('MOVIE · 2026', 1004, 92)
  context.textAlign = 'left'

  const characterImage = await loadCardImage(`/characters/${report.character.visual_id}.svg`)
  if (characterImage) context.drawImage(characterImage, 770, 150, 230, 230)

  context.fillStyle = lime
  context.font = '700 21px "DM Sans", sans-serif'
  context.fillText('MY MOVIE SCORE', 76, 175)
  context.font = '700 190px "DM Sans", sans-serif'
  context.fillText(String(report.score), 66, 360)
  context.fillStyle = ink
  context.font = '400 30px "Jua", "Malgun Gothic", sans-serif'
  context.fillText(`점  ·  ${report.grade}  ·  ${report.character.name}`, 390, 338)
  context.fillStyle = coral
  context.fillRect(76, 410, 928, 8)

  context.fillStyle = ink
  context.font = '400 43px "Jua", "Malgun Gothic", sans-serif'
  drawMovieWrappedText(context, report.one_liner, 76, 475, 928, 55, 2)
  context.fillStyle = 'rgba(255,255,255,.72)'
  context.font = '400 25px "Jua", "Malgun Gothic", sans-serif'
  drawMovieWrappedText(context, report.character.tagline, 76, 590, 928, 36, 2)
  context.fillStyle = lime
  context.font = '400 24px "Jua", "Malgun Gothic", sans-serif'
  context.fillText(report.character.keywords.map((keyword) => `#${keyword}`).join('   '), 76, 685)

  context.fillStyle = 'rgba(18,18,24,.38)'
  context.fillRect(76, 730, 928, 300)
  context.fillStyle = lime
  context.font = '700 19px "DM Sans", sans-serif'
  context.fillText('WHAT AI FOUND', 104, 775)
  context.fillStyle = ink
  context.font = '400 27px "Jua", "Malgun Gothic", sans-serif'
  drawMovieWrappedText(context, report.highlight, 104, 825, 850, 38, 3)
  context.fillStyle = 'rgba(255,255,255,.72)'
  context.font = '400 22px "Jua", "Malgun Gothic", sans-serif'
  report.evidence.slice(0, 2).forEach((item, index) => drawMovieWrappedText(context, `0${index + 1}  ${item.observation}`, 104, 940 + index * 46, 850, 31, 1))

  context.fillStyle = lime
  context.font = '700 19px "DM Sans", sans-serif'
  context.fillText('CINEMA DNA · 5 AXES', 76, 1095)
  report.axes.forEach((axis, index) => {
    const y = 1140 + index * 66
    context.fillStyle = ink
    context.font = '400 20px "Jua", "Malgun Gothic", sans-serif'
    context.fillText(axis.left, 76, y)
    context.textAlign = 'right'
    context.fillText(axis.right, 1004, y)
    context.textAlign = 'left'
    context.fillStyle = 'rgba(255,255,255,.22)'
    context.fillRect(310, y - 12, 460, 8)
    context.fillStyle = lime
    context.fillRect(310, y - 12, 460 * axis.score / 100, 8)
  })

  context.fillStyle = lime
  context.font = '700 19px "DM Sans", sans-serif'
  context.fillText('AI RECOMMENDS', 76, 1500)
  context.fillStyle = ink
  context.font = '400 24px "Jua", "Malgun Gothic", sans-serif'
  if (recommendations.length) {
    recommendations.slice(0, 3).forEach((item, index) => context.fillText(`${index + 1}. ${item.display_title}`.slice(0, 34), 76, 1545 + index * 40))
  } else {
    context.fillStyle = 'rgba(255,255,255,.66)'
    context.fillText('추천 작품을 확인하고 있어요.', 76, 1545)
  }

  context.strokeStyle = 'rgba(255,255,255,.35)'
  context.beginPath(); context.moveTo(76, 1705); context.lineTo(1004, 1705); context.stroke()
  context.fillStyle = ink
  context.font = '400 22px "Jua", "Malgun Gothic", sans-serif'
  context.fillText(`대표 선택 · ${report.representative_title}`.slice(0, 40), 76, 1760)
  context.textAlign = 'right'
  context.fillStyle = lime
  context.fillText(report.generated_by === 'fallback' ? '답변 기반 안전 카드' : 'CLAUDE AI 분석', 1004, 1760)
  context.textAlign = 'left'
  context.fillStyle = 'rgba(255,255,255,.55)'
  context.font = '400 17px "DM Sans", sans-serif'
  context.fillText('Character by OpenMoji · CC BY-SA 4.0', 76, 1870)

  return await new Promise<boolean>((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) { resolve(false); return }
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'taste-report-movie-score.png'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
      resolve(true)
    }, 'image/png')
  })
}

function movieCardPalette(paletteId: string) {
  const palettes: Record<string, { background: string, accent: string, sticker: string }> = {
    electric_blue: { background: '#5a73ff', accent: '#d9ff43', sticker: '#ff6b4a' },
    coral_night: { background: '#2b1723', accent: '#ffb36b', sticker: '#ff5f57' },
    lime_cinema: { background: '#253329', accent: '#d9ff43', sticker: '#ff765e' },
    violet_dusk: { background: '#6658c9', accent: '#ffe36b', sticker: '#ff7a99' },
  }
  return palettes[paletteId] ?? palettes.electric_blue
}

function loadCardImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => resolve(null)
    image.src = src
  })
}

function drawMovieWrappedText(context: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number, maxLines: number) {
  const characters = [...text]
  let line = ''
  let lineIndex = 0
  for (const character of characters) {
    const candidate = line + character
    if (context.measureText(candidate).width > maxWidth && line) {
      context.fillText(line, x, y + lineIndex * lineHeight)
      line = character
      lineIndex += 1
      if (lineIndex >= maxLines) return
    } else {
      line = candidate
    }
  }
  if (line && lineIndex < maxLines) context.fillText(line, x, y + lineIndex * lineHeight)
}

