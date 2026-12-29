import { ApiError, isAbort } from '../api/client'
import { requestFanLine, requestRecommendations, requestReport, type FanLine } from '../api/reports'
import { measure } from '../shared/measure'
import { createStore, useStore, type Store } from '../shared/store'
import { THEMES, type Answers, type ThemeId } from '../themes'
import { EMPTY_SESSION, saveFanLine, savePicks, saveResult, sessions, type Picks } from './store'

export type Analysis =
  | { status: 'idle' }
  | { status: 'running'; startedAt: number }
  | { status: 'failed'; message: string }

/** The server gives Claude this long before it answers with the rule-based card. */
export const ANALYSIS_LIMIT_MS = 25_000
/** Longer than that, so a server that just woke up can still send its card. */
const REQUEST_LIMIT_MS = 35_000
/** The rule-based card can be back in milliseconds. A screen that only flashes is unsettling. */
const MIN_STAGE_MS = 1_600

const IDLE: Analysis = { status: 'idle' }
const LOADING_PICKS: Picks = { status: 'loading', items: [], retryable: true }
const NOTHING_BETTER = '이번에는 더 찾지 못했어요. 다시 받아볼까요?'

const analyses: Record<ThemeId, Store<Analysis>> = {
  movie: createStore<Analysis>(IDLE),
  music: createStore<Analysis>(IDLE),
}
const cardRequests: Partial<Record<ThemeId, AbortController>> = {}
const picksRequests: Partial<Record<ThemeId, AbortController>> = {}
const fanLineRequests: Partial<Record<ThemeId, AbortController>> = {}

export const useAnalysis = (themeId: ThemeId) => useStore(analyses[themeId])
export const getAnalysis = (themeId: ThemeId) => analyses[themeId].get()

/** Resolves to true when a new report is ready, false when it failed or was cancelled. */
export async function startAnalysis(themeId: ThemeId): Promise<boolean> {
  cancelAnalysis(themeId)
  const { answers } = sessions[themeId].get()
  const card = new AbortController()
  cardRequests[themeId] = card
  const startedAt = Date.now()
  const seconds = () => Math.round((Date.now() - startedAt) / 100) / 10
  analyses[themeId].set({ status: 'running', startedAt })
  measure('analysis_start', { theme: themeId })
  // All requests start together, but only the card decides when the report opens.
  const picks = requestPicks(themeId, answers)
  const fanLine = askFanLine(themeId, answers)
  const timer = window.setTimeout(
    () => card.abort(new ApiError('TIMEOUT', '분석이 너무 오래 걸려서 멈췄어요. 다시 시도해 주세요.')),
    REQUEST_LIMIT_MS,
  )
  try {
    const [report] = await Promise.all([
      requestReport(THEMES[themeId], answers, card.signal),
      new Promise((resolve) => window.setTimeout(resolve, MIN_STAGE_MS)),
    ])
    if (card.signal.aborted) return false
    const reason = report.fallbackReason
    measure('analysis_done', {
      theme: themeId,
      seconds: seconds(),
      by: reason ? 'rules' : 'ai',
      reason: reason ?? 'none',
    })
    saveResult(themeId, { report, answers, picks: LOADING_PICKS, createdAt: Date.now() })
    void settlePicks(themeId, picks)
    void settleFanLine(themeId, fanLine)
    analyses[themeId].set(IDLE)
    return true
  } catch (error) {
    // Stop only what belongs to this analysis. A newer one may be running by now.
    if (picksRequests[themeId] === picks.controller) abortPicks(themeId)
    if (fanLineRequests[themeId] === fanLine.controller) abortFanLine(themeId)
    if (cardRequests[themeId] !== card || isAbort(error)) return false
    const message = error instanceof ApiError ? error.message : '분석 중에 문제가 생겼어요. 다시 시도해 주세요.'
    measure('analysis_failed', { theme: themeId, seconds: seconds() })
    analyses[themeId].set({ status: 'failed', message })
    return false
  } finally {
    window.clearTimeout(timer)
    if (cardRequests[themeId] === card) delete cardRequests[themeId]
  }
}

export function cancelAnalysis(themeId: ThemeId) {
  if (analyses[themeId].get().status === 'running') {
    abortPicks(themeId)
    abortFanLine(themeId)
  }
  cardRequests[themeId]?.abort()
  delete cardRequests[themeId]
  analyses[themeId].set(IDLE)
}

/** Loads recommendations again, on request or when a reload interrupted them. */
export function reloadPicks(themeId: ThemeId) {
  const { result } = sessions[themeId].get()
  if (!result) return
  savePicks(themeId, { ...LOADING_PICKS, items: result.picks.items })
  void settlePicks(themeId, requestPicks(themeId, result.answers))
}

export const isLoadingPicks = (themeId: ThemeId) => Boolean(picksRequests[themeId])

export function resetTheme(themeId: ThemeId) {
  cancelAnalysis(themeId)
  abortPicks(themeId)
  abortFanLine(themeId)
  sessions[themeId].set(EMPTY_SESSION)
}

/** Forgets the request as well, so the report knows that nobody is loading any more. */
function abortPicks(themeId: ThemeId) {
  picksRequests[themeId]?.abort()
  delete picksRequests[themeId]
}

type PicksRequest = { controller: AbortController; done: Promise<Picks | null> }

function requestPicks(themeId: ThemeId, answers: Answers): PicksRequest {
  abortPicks(themeId)
  const controller = new AbortController()
  picksRequests[themeId] = controller
  const done = requestRecommendations(THEMES[themeId], answers, controller.signal).then(
    (result): Picks => ({
      status: result.items.length || !result.message ? 'ready' : 'failed',
      items: result.items,
      message: result.complete ? undefined : result.message,
      retryable: result.retryable,
    }),
    (error: unknown): Picks | null =>
      isAbort(error)
        ? null
        : {
            status: 'failed',
            items: [],
            message: '추천을 잠시 준비하지 못했어요. 다시 시도해 주세요.',
            retryable: true,
          },
  )
  return { controller, done }
}

async function settlePicks(themeId: ThemeId, { controller, done }: PicksRequest) {
  const picks = await done
  if (picksRequests[themeId] !== controller) return
  delete picksRequests[themeId]
  if (!picks) return
  measure('picks_done', { theme: themeId, count: picks.items.length })
  // Asking again must not cost what is already there.
  const shown = sessions[themeId].get().result?.picks.items ?? []
  const isWorse = picks.items.length < shown.length
  savePicks(themeId, isWorse ? { ...picks, status: 'ready', items: shown, message: NOTHING_BETTER } : picks)
}

/** Asks for the line of a report that has none yet, because a reload or a new analysis stopped it. */
export function loadFanLine(themeId: ThemeId) {
  const { result } = sessions[themeId].get()
  if (!result || result.fanLine !== undefined || fanLineRequests[themeId]) return
  void settleFanLine(themeId, askFanLine(themeId, result.answers))
}

function abortFanLine(themeId: ThemeId) {
  fanLineRequests[themeId]?.abort()
  delete fanLineRequests[themeId]
}

type FanLineRequest = { controller: AbortController; done: Promise<FanLine | null> }

function askFanLine(themeId: ThemeId, answers: Answers): FanLineRequest {
  abortFanLine(themeId)
  const controller = new AbortController()
  fanLineRequests[themeId] = controller
  // The report is complete without the line, so a failure only leaves it out.
  const done = requestFanLine(THEMES[themeId], answers, controller.signal).catch(() => null)
  return { controller, done }
}

async function settleFanLine(themeId: ThemeId, { controller, done }: FanLineRequest) {
  const fanLine = await done
  if (fanLineRequests[themeId] !== controller) return
  delete fanLineRequests[themeId]
  saveFanLine(themeId, fanLine)
}
