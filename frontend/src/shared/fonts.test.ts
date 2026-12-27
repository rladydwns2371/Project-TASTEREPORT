import { describe, expect, it } from 'vitest'
import { hasLetter } from './fonts'

describe('hasLetter', () => {
  it('reads single letters and ranges', () => {
    const range = 'U+20-7E, U+AC00, U+ACE0-ACE1'
    expect(['A', '가', '고', '곡'].map((letter) => hasLetter(range, letter))).toEqual([true, true, true, true])
    expect(['곱', '각', '👾'].map((letter) => hasLetter(range, letter))).toEqual([false, false, false])
  })
})
