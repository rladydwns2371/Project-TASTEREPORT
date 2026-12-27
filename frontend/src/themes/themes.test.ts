import { describe, expect, it } from 'vitest'
import serverSchema from '../../../backend/app/schemas/reports.py?raw'
import { THEMES, type ThemeId } from './index'

/** The server rejects a request whose questions or roles differ, so both sides are compared here. */
function serverRoles(themeId: ThemeId): Array<[string, string]> {
  const block = serverSchema.split(`${themeId.toUpperCase()}_ROLES = {`)[1].split('}')[0]
  return [...block.matchAll(/"(\w+)": "(\w+)"/g)].map(([, id, role]) => [id, role])
}

describe.each(['movie', 'music'] as const)('%s questions', (themeId) => {
  const theme = THEMES[themeId]
  const ids = theme.questions.map((question) => question.id)

  it('match the ids and roles that the server expects', () => {
    expect(theme.questions.map(({ id, role }) => [id, role])).toEqual(serverRoles(themeId))
  })

  it('appear exactly once in the groups of the review', () => {
    const grouped = theme.groups.flatMap((group) => group.questionIds)
    expect([...grouped].sort()).toEqual([...ids].sort())
  })

  it('only refer to questions that have a pick', () => {
    for (const question of theme.questions) {
      if (question.input !== 'text') continue
      expect(theme.questions.find(({ id }) => id === question.about)?.input).toBe('works')
    }
  })

  it('offer "기타" as one of the options', () => {
    for (const question of theme.questions) {
      if (question.input !== 'choices') continue
      expect(question.options.map(({ value }) => value)).toContain(question.other.option)
    }
  })
})

describe('the question about films outside the usual genres', () => {
  const question = THEMES.movie.questions.find(({ id }) => id === 'movie_outside_taste')

  it('names the genres the user picked', () => {
    const title = question?.personalTitle?.({ movie_primary_genre: { options: ['SF', '드라마'] } })
    expect(title).toContain('SF, 드라마 장르에는 속하지 않지만')
  })

  it('uses the typed genre in place of "기타", and shortens long lists', () => {
    const other = '기타 · 좋아하는 장르가 여기에 없어요'
    const custom = { movie_primary_genre: { options: [other], text: '뮤지컬' } }
    expect(question?.personalTitle?.(custom)).toContain('뮤지컬 장르')
    const many = { movie_primary_genre: { options: ['SF', '드라마', '공포', '액션'] } }
    expect(question?.personalTitle?.(many)).toContain('SF, 드라마 등 4개')
  })

  it('falls back to the plain title without a genre', () => {
    expect(question?.personalTitle?.({})).toBeNull()
  })
})
