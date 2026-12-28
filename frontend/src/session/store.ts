import type { FanLine, Recommendation, Report } from '../api/reports'
import { createStore, useStore, type Store } from '../shared/store'
import type { Answer, Answers, ThemeId } from '../themes'

/** Recommendations arrive after the card, so they carry their own state. */
export type Picks = {
  status: 'loading' | 'ready' | 'failed'
  items: Recommendation[]
  message?: string
  retryable: boolean
}

export type Result = {
  report: Report
  /** The answers this report was made from. Later edits do not change it. */
  answers: Answers
  picks: Picks
  /** `null` when there is none, missing until that is known. */
  fanLine?: FanLine | null
  createdAt: number
}

export type Session = { answers: Answers; result: Result | null }

/** Raise the version when the stored shape changes, so old data is ignored. */
const STORAGE_KEYS: Record<ThemeId, string> = {
  movie: 'taste-report:movie:v4',
  music: 'taste-report:music:v3',
}

export const EMPTY_SESSION: Session = { answers: {}, result: null }

export function parseSession(raw: string | null): Session {
  try {
    const value = JSON.parse(raw ?? 'null') as Partial<Session> | null
    if (!value || typeof value.answers !== 'object' || !value.answers) return EMPTY_SESSION
    const result = value.result?.report && value.result.answers && value.result.picks ? value.result : null
    return { answers: value.answers, result }
  } catch {
    return EMPTY_SESSION
  }
}

function openSession(themeId: ThemeId): Store<Session> {
  const key = STORAGE_KEYS[themeId]
  let saved: string | null = null
  try {
    saved = window.sessionStorage.getItem(key)
  } catch {
    // Storage can be blocked. The answers then live in memory only.
  }
  return createStore(parseSession(saved), (session) => {
    try {
      if (session === EMPTY_SESSION) window.sessionStorage.removeItem(key)
      else window.sessionStorage.setItem(key, JSON.stringify(session))
    } catch {
      // Same as above: losing the copy must not stop the questionnaire.
    }
  })
}

export const sessions: Record<ThemeId, Store<Session>> = {
  movie: openSession('movie'),
  music: openSession('music'),
}

export const useSession = (themeId: ThemeId) => useStore(sessions[themeId])

/** False once an answer changed after the report was made. */
export function isResultCurrent({ answers, result }: Session): boolean {
  return result !== null && JSON.stringify(result.answers) === JSON.stringify(answers)
}

export function saveAnswer(themeId: ThemeId, questionId: string, answer: Answer) {
  const session = sessions[themeId].get()
  sessions[themeId].set({ ...session, answers: { ...session.answers, [questionId]: answer } })
}

export function saveResult(themeId: ThemeId, result: Result) {
  sessions[themeId].set({ ...sessions[themeId].get(), result })
}

export function savePicks(themeId: ThemeId, picks: Picks) {
  const { result } = sessions[themeId].get()
  if (result) saveResult(themeId, { ...result, picks })
}

export function saveFanLine(themeId: ThemeId, fanLine: FanLine | null) {
  const { result } = sessions[themeId].get()
  if (result) saveResult(themeId, { ...result, fanLine })
}
