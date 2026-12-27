import { describe, expect, it } from 'vitest'
import { THEMES } from '../themes'
import { nextStep } from './nextStep'
import { EMPTY_SESSION, isResultCurrent, parseSession, type Result } from './store'

const answers = { movie_primary_genre: { options: ['SF'] } }
const result = { answers, picks: { status: 'ready', items: [], retryable: false }, report: {} } as unknown as Result

describe('parseSession', () => {
  it('starts empty when the stored data is missing or damaged', () => {
    for (const raw of [null, '', '{', '[]', '{"answers":null}', '"text"']) {
      expect(parseSession(raw)).toBe(EMPTY_SESSION)
    }
  })

  it('keeps the answers when only the result cannot be read', () => {
    const raw = JSON.stringify({ answers, result: { report: null } })
    expect(parseSession(raw)).toEqual({ answers, result: null })
  })
})

describe('isResultCurrent', () => {
  it('notices an answer that changed after the report', () => {
    expect(isResultCurrent({ answers, result })).toBe(true)
    expect(isResultCurrent({ answers: { movie_primary_genre: { options: ['공포'] } }, result })).toBe(false)
    expect(isResultCurrent({ answers, result: null })).toBe(false)
  })
})

describe('nextStep', () => {
  const { movie } = THEMES

  it('continues at the first question without an answer', () => {
    expect(nextStep(movie, EMPTY_SESSION)).toMatchObject({ label: '시작하기', route: { index: 0 } })
    expect(nextStep(movie, { answers, result: null })).toMatchObject({
      label: '이어서 하기',
      done: 1,
      route: { page: 'question', index: 1 },
    })
  })

  it('goes to the review when nothing required is missing', () => {
    const complete = Object.fromEntries(movie.questions.map(({ id }) => [id, { skip: 'none' as const }]))
    expect(nextStep(movie, { answers: complete, result: null }).route.page).toBe('review')
  })

  it('opens an existing report', () => {
    expect(nextStep(movie, { answers, result }).route.page).toBe('report')
  })
})
