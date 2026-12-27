import type { Route } from '../app/routes'
import type { Theme } from '../themes'
import { answerState, countDone, countMissing } from './answers'
import type { Session } from './store'

export type NextStep = { route: Route; label: string; done: number }

/** Where a visitor should go on with a theme, and what to call it. */
export function nextStep(theme: Theme, { answers, result }: Session): NextStep {
  const done = countDone(theme, answers)
  if (result) return { route: { page: 'report', theme: theme.id }, label: '내 결과 보기', done }
  if (done === 0) {
    return { route: { page: 'question', theme: theme.id, index: 0 }, label: '시작하기', done }
  }
  const index = theme.questions.findIndex((q) => answerState(q, answers[q.id]) === 'empty')
  if (index < 0 || countMissing(theme, answers) === 0) {
    return { route: { page: 'review', theme: theme.id }, label: '답변 확인하기', done }
  }
  return { route: { page: 'question', theme: theme.id, index }, label: '이어서 하기', done }
}
