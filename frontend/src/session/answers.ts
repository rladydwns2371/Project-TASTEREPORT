import { cut } from '../shared/cut'
import { withJosa } from '../shared/josa'
import type { Answer, Answers, ChoiceQuestion, Question, Theme, Work, WorkType } from '../themes'

export type AnswerState = 'answered' | 'skipped' | 'empty'

const WORK_NAMES: Record<WorkType, string> = { movie: '영화', artist: '가수', track: '노래' }

function isFilled(question: Question, answer: Answer): boolean {
  switch (question.input) {
    case 'choices':
      return Boolean(answer.options?.length)
    case 'text':
      return Boolean(answer.text?.trim())
    case 'works':
      return Boolean(answer.works?.length) && (!question.text || Boolean(answer.text?.trim()))
  }
}

export function answerState(question: Question, answer: Answer | undefined): AnswerState {
  if (!answer) return 'empty'
  if (answer.skip) return answer.skip === 'none' ? 'skipped' : 'answered'
  return isFilled(question, answer) ? 'answered' : 'empty'
}

/** What is still missing, as a request to the user. `null` when they can go on. */
export function missingPart(question: Question, answer: Answer | undefined): string | null {
  if (question.optional || answerState(question, answer) !== 'empty') return null
  if (question.input === 'choices') return '하나 이상 골라주세요'
  if (question.input === 'works' && question.text && answer?.works?.length) {
    return `${withJosa(question.text.unit, '을')} 적어주세요`
  }
  return question.input === 'works'
    ? `${withJosa(WORK_NAMES[question.workType], '을')} 골라주세요`
    : null
}

/** Position of the first question that still needs an answer, or -1. */
export function firstMissing(theme: Theme, answers: Answers): number {
  return theme.questions.findIndex((question) => missingPart(question, answers[question.id]))
}

export function countMissing(theme: Theme, answers: Answers): number {
  return theme.questions.filter((question) => missingPart(question, answers[question.id])).length
}

/** Questions the user has dealt with, including the ones they chose to skip. */
export function countDone(theme: Theme, answers: Answers): number {
  return theme.questions.filter((q) => answerState(q, answers[q.id]) !== 'empty').length
}

export function describeAnswer(question: Question, answer: Answer | undefined): string {
  if (!answer) return '아직 답하지 않았어요'
  if (answer.skip) {
    const reason = question.skips?.find((item) => item.reason === answer.skip)
    return reason?.label ?? '건너뛰었어요'
  }
  const parts: string[] = []
  if (question.input === 'choices') {
    const custom = answer.text?.trim()
    parts.push(
      ...(answer.options ?? []).map((option) =>
        option === question.other.option ? custom || '기타' : option,
      ),
    )
  } else {
    const ranked = question.input === 'works' && question.ranked && (answer.works?.length ?? 0) > 1
    parts.push(...(answer.works ?? []).map((work, i) => (ranked ? `${i + 1}. ${work.title}` : work.title)))
    if (answer.text?.trim()) parts.push(answer.text.trim())
  }
  return parts.join(' · ') || '아직 답하지 않았어요'
}

/** Returns `null` when the limit is reached, so the caller can explain it. */
export function toggleOption(
  question: ChoiceQuestion,
  answer: Answer | undefined,
  option: string,
): Answer | null {
  const selected = answer?.options ?? []
  let options: string[]
  if (selected.includes(option)) {
    options = selected.filter((item) => item !== option)
  } else if (option === question.exclusive) {
    options = [option]
  } else {
    options = [...selected.filter((item) => item !== question.exclusive), option]
    if (question.max && options.length > question.max) return null
  }
  const text = options.includes(question.other.option) ? answer?.text : undefined
  return { options, text }
}

const workKey = (work: Work) => `${work.provider}:${work.id}`

export function isSameWork(a: Work, b: Work): boolean {
  return workKey(a) === workKey(b)
}

/** Works of this kind picked in the other questions, each listed once. */
export function worksElsewhere(
  theme: Theme,
  answers: Answers,
  questionId: string,
  type: WorkType,
): Work[] {
  const works = new Map<string, Work>()
  for (const question of theme.questions) {
    if (question.id === questionId) continue
    for (const work of answers[question.id]?.works ?? []) {
      if (work.type === type && !works.has(workKey(work))) works.set(workKey(work), work)
    }
  }
  return [...works.values()]
}

/** A title the user typed. The analysis is told that nothing else is known about it. */
export function manualWork(title: string, type: WorkType): Work {
  const name = cut(title.trim().replace(/\s+/g, ' '), 80)
  return { provider: 'manual', id: `manual:${name.toLowerCase()}`, type, title: name }
}
