import { describe, expect, it } from 'vitest'
import { quoted, withJosa } from './josa'

describe('withJosa', () => {
  it.each([
    ['기생충', '기생충을'],
    ['라라랜드', '라라랜드를'],
    ['Pokemon', 'Pokemon을'],
    ['Rolling in the Deep Song', 'Rolling in the Deep Song을'],
    ['Joker', 'Joker를'],
    ['VR', 'VR을'],
    ['범죄도시 2', '범죄도시 2를'],
    ['범죄도시 3', '범죄도시 3을'],
    ['가라!', '가라!를'],
  ])('%s → %s', (word, expected) => {
    expect(withJosa(word, '을')).toBe(expected)
  })

  it('ignores the quotes around a title', () => {
    expect(quoted('기생충', '이')).toBe('‘기생충’이')
    expect(quoted('라라랜드', '은')).toBe('‘라라랜드’는')
  })
})
