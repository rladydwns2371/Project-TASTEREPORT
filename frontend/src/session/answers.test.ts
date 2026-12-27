import { describe, expect, it } from 'vitest'
import { THEMES, type ChoiceQuestion, type Question, type ThemeId, type Work } from '../themes'
import {
  answerState,
  countDone,
  countMissing,
  describeAnswer,
  firstMissing,
  manualWork,
  missingPart,
  toggleOption,
  worksElsewhere,
} from './answers'

const film = (id: string, title = id): Work => ({ provider: 'wikidata', id, type: 'movie', title })

function question(themeId: ThemeId, id: string): Question {
  const found = THEMES[themeId].questions.find((item) => item.id === id)
  if (!found) throw new Error(`No question ${id}`)
  return found
}

const genre = question('movie', 'movie_primary_genre') as ChoiceQuestion
const character = question('movie', 'movie_favorite_character')

describe('answer state', () => {
  it('treats blank text and empty lists as no answer', () => {
    expect(answerState(question('movie', 'movie_life_movie_pitch'), { text: '   ' })).toBe('empty')
    expect(answerState(genre, { options: [] })).toBe('empty')
  })

  it('separates a plain skip from an answer such as "기억이 안 나요"', () => {
    const last = question('music', 'music_last_played')
    expect(answerState(last, { skip: 'none' })).toBe('skipped')
    expect(answerState(last, { skip: 'forgot' })).toBe('answered')
  })

  it('asks for the part that is still missing', () => {
    expect(missingPart(genre, undefined)).toBe('하나 이상 골라주세요')
    expect(missingPart(character, undefined)).toBe('영화를 골라주세요')
    expect(missingPart(character, { works: [film('Q1')] })).toContain('적어주세요')
    expect(missingPart(character, { works: [film('Q1')], text: '쿠퍼' })).toBeNull()
  })

  it('lets optional questions pass without counting them as done', () => {
    const { movie } = THEMES
    const required = movie.questions.filter((item) => !item.optional).length
    expect(countMissing(movie, {})).toBe(required)
    expect(countDone(movie, {})).toBe(0)
    expect(firstMissing(movie, {})).toBe(0)
  })
})

describe('toggleOption', () => {
  const importance = question('music', 'music_decisive_element') as ChoiceQuestion

  it('adds and removes an option', () => {
    const once = toggleOption(genre, undefined, 'SF')
    expect(once?.options).toEqual(['SF'])
    expect(toggleOption(genre, once ?? undefined, 'SF')?.options).toEqual([])
  })

  it('refuses one option too many, so the screen can explain the limit', () => {
    const values = importance.options.map((option) => option.value)
    const full = { options: values.slice(0, importance.max) }
    expect(importance.max).toBeGreaterThan(0)
    expect(toggleOption(importance, full, values[importance.max ?? 0])).toBeNull()
  })

  it('forgets the typed text when "기타" is taken back', () => {
    const { option } = genre.other
    const answer = { options: ['SF', option], text: '뮤지컬' }
    expect(toggleOption(genre, answer, option)).toEqual({ options: ['SF'], text: undefined })
  })

  it('clears the others when an exclusive option is picked, and the reverse', () => {
    const exclusive = [...THEMES.movie.questions, ...THEMES.music.questions].find(
      (item): item is ChoiceQuestion => item.input === 'choices' && Boolean(item.exclusive),
    )
    if (!exclusive?.exclusive) return
    const [first] = exclusive.options.filter((option) => option.value !== exclusive.exclusive)
    expect(toggleOption(exclusive, { options: [first.value] }, exclusive.exclusive)?.options).toEqual([
      exclusive.exclusive,
    ])
    expect(toggleOption(exclusive, { options: [exclusive.exclusive] }, first.value)?.options).toEqual([
      first.value,
    ])
  })
})

describe('works', () => {
  it('offers each work from other answers once', () => {
    const answers = {
      movie_life_movie: { works: [film('Q1')] },
      movie_recent_favorite: { works: [film('Q2')] },
      movie_friend_recommendation: { works: [film('Q1')] },
    }
    const works = worksElsewhere(THEMES.movie, answers, 'movie_recent_favorite', 'movie')
    expect(works.map((work) => work.id)).toEqual(['Q1'])
  })

  it('gives the same typed title the same id', () => {
    expect(manualWork('  콜  미 ', 'movie')).toMatchObject({ id: 'manual:콜 미', title: '콜 미' })
    expect(manualWork('HER', 'movie').id).toBe(manualWork('her', 'movie').id)
  })

  it('never cuts an emoji in half', () => {
    const { title } = manualWork(`a${'👾'.repeat(100)}`, 'movie')
    expect([...title]).toHaveLength(80)
    // Fails on half an emoji, just like the server.
    expect(() => encodeURIComponent(title)).not.toThrow()
  })
})

describe('describeAnswer', () => {
  it('shows what the user wrote in place of "기타"', () => {
    const answer = { options: ['SF', genre.other.option], text: '뮤지컬' }
    expect(describeAnswer(genre, answer)).toBe('SF · 뮤지컬')
  })

  it('numbers a ranked list', () => {
    const songs = ['밤편지', 'Ditto'].map((title): Work => ({ provider: 'itunes', id: title, type: 'track', title }))
    const top = question('music', 'music_recent_repeat')
    expect(describeAnswer(top, { works: songs })).toBe('1. 밤편지 · 2. Ditto')
  })
})
