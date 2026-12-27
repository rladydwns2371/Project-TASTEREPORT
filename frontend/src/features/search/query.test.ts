import { describe, expect, it } from 'vitest'
import { describeWork, dropPartialSyllable, isSearchable, splitMatch, tidyQuery } from './query'

describe('search text', () => {
  it('drops a syllable that is still being typed', () => {
    expect(dropPartialSyllable('인터ㅅ')).toBe('인터')
    expect(dropPartialSyllable('밤편지')).toBe('밤편지')
    expect(dropPartialSyllable('ㅇㅌㅅㅌㄹ')).toBe('')
  })

  it('searches films from one letter, and music from one syllable', () => {
    expect(isSearchable('movie', 'ㅇ')).toBe(true)
    expect(isSearchable('artist', '비')).toBe(true)
    expect(isSearchable('track', '숨')).toBe(true)
    expect(isSearchable('artist', 'b')).toBe(false)
    expect(isSearchable('track', 'ㅅ')).toBe(false)
  })

  it('joins repeated spaces', () => {
    expect(tidyQuery('  콜  미 ')).toBe('콜 미')
  })
})

describe('results', () => {
  it('splits a title around the typed part, whatever the case', () => {
    expect(splitMatch('The Avengers', 'aveng')).toEqual(['The ', 'Aveng', 'ers'])
    expect(splitMatch('기생충', 'ㄱㅅㅊ')).toEqual(['기생충', '', ''])
  })

  it('describes each kind of work with what tells it apart', () => {
    const base = { provider: 'itunes', id: '1' } as const
    expect(
      describeWork({ ...base, provider: 'wikidata', type: 'movie', title: '기생충', year: 2019, detail: '봉준호' }),
    ).toBe('2019 · 봉준호')
    expect(describeWork({ ...base, type: 'artist', title: '비', subtitle: 'K-Pop', detail: '깡' })).toBe(
      'K-Pop · 노래 ‘깡’',
    )
    expect(describeWork({ ...base, provider: 'manual', type: 'track', title: '비' })).toBe('직접 입력한 제목')
  })
})
