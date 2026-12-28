import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type Reply = { path: string; signal: AbortSignal; send: (status: number, body: unknown) => void }

const CARD = {
  theme: 'movie',
  generated_by: 'claude',
  fallback_reason: null,
  character: { name: '이름', emoji: '👾', tagline: '소개', keywords: ['하나'], visual_id: 'alien' },
  one_liner: '한 줄',
  highlight: '설명',
  evidence: [],
  axes: [],
  representative_title: '',
  palette_id: 'electric_blue',
  score: 80,
  grade: 'A',
}
const film = (title: string) => ({ title, display_title: title, genre: 'SF', origin: 'global', reason: '이유' })
const picksOf = (...titles: string[]) => ({
  items: titles.map(film),
  complete: titles.length === 3,
  message: null,
  retryable: true,
})

let replies: Reply[] = []

/** Answers nothing until the test does, and fails like a browser when the request is aborted. */
const fetchMock = vi.fn(
  (url: string, init: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const signal = init.signal as AbortSignal
      signal.addEventListener('abort', () => reject(signal.reason))
      replies.push({
        path: url.split('/').pop() ?? '',
        signal,
        send: (status, body) => resolve(new Response(JSON.stringify(body), { status })),
      })
    }),
)

let analysis: typeof import('./analysis')
let store: typeof import('./store')

const reply = (path: string, nth = 0) => replies.filter((item) => item.path === path)[nth]
const settle = () => vi.advanceTimersByTimeAsync(0)

beforeAll(async () => {
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('fetch', fetchMock)
  analysis = await import('./analysis')
  store = await import('./store')
})

beforeEach(() => {
  vi.useFakeTimers()
  replies = []
  analysis.resetTheme('movie')
})

afterEach(() => vi.useRealTimers())

describe('startAnalysis', () => {
  it('opens the report with the card and adds the recommendations when they arrive', async () => {
    const done = analysis.startAnalysis('movie')
    reply('analyze').send(200, CARD)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(await done).toBe(true)
    expect(store.sessions.movie.get().result?.picks.status).toBe('loading')

    reply('recommendations').send(200, picksOf('컨택트', '벌새', '그래비티'))
    await settle()
    expect(store.sessions.movie.get().result?.picks).toMatchObject({ status: 'ready' })
    expect(store.sessions.movie.get().result?.picks.items).toHaveLength(3)
  })

  it('keeps the report when only the recommendations fail', async () => {
    const done = analysis.startAnalysis('movie')
    reply('recommendations').send(500, {})
    reply('analyze').send(200, CARD)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(await done).toBe(true)
    await settle()
    expect(store.sessions.movie.get().result?.report.character.name).toBe('이름')
    expect(store.sessions.movie.get().result?.picks).toMatchObject({ status: 'failed', retryable: true })
  })

  it('shows the message of the server and stops the recommendations when the card fails', async () => {
    const done = analysis.startAnalysis('movie')
    reply('analyze').send(422, { error: { code: 'VALIDATION_ERROR', message: '답변을 확인해 주세요.' } })
    await vi.advanceTimersByTimeAsync(2_000)
    expect(await done).toBe(false)
    expect(analysis.getAnalysis('movie')).toEqual({ status: 'failed', message: '답변을 확인해 주세요.' })
    expect(reply('recommendations').signal.aborted).toBe(true)
    expect(analysis.isLoadingPicks('movie')).toBe(false)
  })

  it('gives up after a while instead of waiting forever', async () => {
    const done = analysis.startAnalysis('movie')
    await vi.advanceTimersByTimeAsync(35_000)
    expect(await done).toBe(false)
    expect(analysis.getAnalysis('movie')).toMatchObject({ status: 'failed' })
  })

  it('leaves no trace when the visitor goes back', async () => {
    const done = analysis.startAnalysis('movie')
    analysis.cancelAnalysis('movie')
    await vi.advanceTimersByTimeAsync(2_000)
    expect(await done).toBe(false)
    expect(replies.every((item) => item.signal.aborted)).toBe(true)
    expect(analysis.getAnalysis('movie')).toEqual({ status: 'idle' })
    expect(store.sessions.movie.get().result).toBeNull()
    // The report asks this to find out whether it has to load the recommendations again.
    expect(analysis.isLoadingPicks('movie')).toBe(false)
  })

  it('uses only the newest of two analyses', async () => {
    const first = analysis.startAnalysis('movie')
    const second = analysis.startAnalysis('movie')
    // The end of the first one must not stop the recommendations of the second.
    await settle()
    expect(reply('recommendations', 1).signal.aborted).toBe(false)
    reply('analyze', 1).send(200, { ...CARD, score: 91 })
    reply('recommendations', 1).send(200, picksOf('벌새'))
    await vi.advanceTimersByTimeAsync(2_000)
    expect([await first, await second]).toEqual([false, true])
    await settle()
    expect(store.sessions.movie.get().result?.report).toMatchObject({ score: 91 })
    expect(store.sessions.movie.get().result?.picks.items.map(({ title }) => title)).toEqual(['벌새'])
  })
})

describe('the line for fans', () => {
  const FAN_LINE = { about: '컨택트', line: '원만 보면 읽으려고 해요.' }
  const fanLine = () => store.sessions.movie.get().result?.fanLine
  const openReport = async () => {
    const done = analysis.startAnalysis('movie')
    reply('analyze').send(200, CARD)
    await vi.advanceTimersByTimeAsync(2_000)
    await done
  }

  it('does not hold up the report and is added when it arrives', async () => {
    await openReport()
    expect(fanLine()).toBeUndefined()
    // The report asks for it when it opens. One request is enough.
    analysis.loadFanLine('movie')
    expect(reply('fan-line', 1)).toBeUndefined()
    reply('fan-line').send(200, FAN_LINE)
    await settle()
    expect(fanLine()).toEqual(FAN_LINE)
  })

  it('is left out when it fails or when there is none', async () => {
    for (const [status, body] of [[500, {}], [200, { about: null, line: null }]] as const) {
      replies = []
      await openReport()
      reply('fan-line').send(status, body)
      await settle()
      expect(fanLine()).toBeNull()
    }
  })

  it('can be asked for again after a second analysis was stopped', async () => {
    await openReport()
    void analysis.startAnalysis('movie')
    expect(reply('fan-line').signal.aborted).toBe(true)
    analysis.cancelAnalysis('movie')
    await settle()
    expect(fanLine()).toBeUndefined()
    analysis.loadFanLine('movie')
    reply('fan-line', 2).send(200, FAN_LINE)
    await settle()
    expect(fanLine()).toEqual(FAN_LINE)
  })
})

describe('reloadPicks', () => {
  it('keeps what is there until something better arrives', async () => {
    const done = analysis.startAnalysis('movie')
    reply('analyze').send(200, CARD)
    reply('recommendations').send(200, picksOf('컨택트', '벌새'))
    await vi.advanceTimersByTimeAsync(2_000)
    await done
    const picks = () => store.sessions.movie.get().result?.picks
    const titles = () => picks()?.items.map(({ title }) => title)

    analysis.reloadPicks('movie')
    expect(picks()?.status).toBe('loading')
    expect(titles()).toEqual(['컨택트', '벌새'])
    reply('recommendations', 1).send(500, {})
    await settle()
    expect(picks()).toMatchObject({ status: 'ready', retryable: true })
    expect(picks()?.message).toContain('더 찾지 못했어요')
    expect(titles()).toEqual(['컨택트', '벌새'])

    analysis.reloadPicks('movie')
    reply('recommendations', 2).send(200, picksOf('그래비티', '마션', '애드 아스트라'))
    await settle()
    expect(titles()).toEqual(['그래비티', '마션', '애드 아스트라'])
  })

  it('asks with the answers of the report, not with later edits', async () => {
    store.saveAnswer('movie', 'movie_primary_genre', { options: ['SF'] })
    const done = analysis.startAnalysis('movie')
    reply('analyze').send(200, CARD)
    await vi.advanceTimersByTimeAsync(2_000)
    await done
    store.saveAnswer('movie', 'movie_primary_genre', { options: ['공포'] })

    analysis.reloadPicks('movie')
    const calls = fetchMock.mock.calls.filter(([url]) => url.endsWith('/recommendations'))
    expect(String(calls[calls.length - 1][1].body)).toContain('"SF"')
    // Asking twice cancels the first request. Its end must not count as the end of the second.
    analysis.reloadPicks('movie')
    await settle()
    expect(analysis.isLoadingPicks('movie')).toBe(true)

    reply('recommendations', 2).send(200, picksOf('벌새'))
    await settle()
    expect(analysis.isLoadingPicks('movie')).toBe(false)
    expect(store.sessions.movie.get().result?.picks.items.map(({ title }) => title)).toEqual(['벌새'])
  })
})
