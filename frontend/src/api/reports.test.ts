import { describe, expect, it } from 'vitest'
import { THEMES, type Answers } from '../themes'
import { toReport, toReportRequest } from './reports'

describe('toReportRequest', () => {
  it('sends every question with its role, also without an answer', () => {
    const { theme, answers } = toReportRequest(THEMES.music, {})
    expect(theme).toBe('music')
    expect(answers.map(({ question_id, role }) => [question_id, role])).toEqual(
      THEMES.music.questions.map(({ id, role }) => [id, role]),
    )
    expect(answers.every((answer) => answer.skipped)).toBe(true)
  })

  it('keeps the reasons for a skip apart', () => {
    const answers: Answers = {
      music_last_played: { skip: 'forgot' },
      music_study_song: { skip: 'no_music' },
      music_additional_favorites: { skip: 'none' },
    }
    const sent = new Map(toReportRequest(THEMES.music, answers).answers.map((item) => [item.question_id, item]))
    expect(sent.get('music_last_played')).toMatchObject({ skip_reason: 'forgot', skipped: false })
    expect(sent.get('music_study_song')).toMatchObject({ skip_reason: 'no_music', skipped: false })
    expect(sent.get('music_additional_favorites')).toMatchObject({ skipped: true })
    expect(sent.get('music_additional_favorites')?.skip_reason).toBeUndefined()
  })

  it('sends the same film once for each role it was picked in', () => {
    const work = { provider: 'wikidata', id: 'Q1', type: 'movie', title: '인터스텔라' } as const
    const { answers } = toReportRequest(THEMES.movie, {
      movie_life_movie: { works: [work] },
      movie_friend_recommendation: { works: [work] },
    })
    const roles = answers.filter((answer) => answer.contents.length).map((answer) => answer.role)
    expect(roles).toEqual(['core_positive_preference', 'social_recommendation'])
  })

  it('leaves out text that is only spaces', () => {
    const { answers } = toReportRequest(THEMES.movie, { movie_life_movie_pitch: { text: '  ' } })
    const pitch = answers.find((answer) => answer.question_id === 'movie_life_movie_pitch')
    expect(pitch).toMatchObject({ skipped: true, user_text: undefined })
  })
})

describe('toReport', () => {
  const card = {
    theme: 'movie',
    generated_by: 'fallback',
    fallback_reason: 'timeout',
    character: { name: '이름', emoji: '👾', tagline: '소개', keywords: ['하나'], visual_id: 'alien' },
    one_liner: '한 줄',
    highlight: '설명',
    evidence: [{ question_id: 'movie_life_movie', observation: '근거' }],
    axes: [{ left: '왼쪽', right: '오른쪽', score: 40 }],
    representative_title: '인터스텔라',
    palette_id: 'coral_night',
    score: 71,
    grade: 'B+',
  } as const

  it('says why the rule-based card is shown', () => {
    const copy = structuredClone(card) as unknown as Parameters<typeof toReport>[0]
    expect(toReport(copy)).toMatchObject({ theme: 'movie', fallbackReason: 'timeout', score: 71 })
    expect(toReport({ ...copy, generated_by: 'claude', fallback_reason: null }).fallbackReason).toBeNull()
  })
})
