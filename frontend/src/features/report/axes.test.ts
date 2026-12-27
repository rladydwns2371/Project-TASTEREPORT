import { describe, expect, it } from 'vitest'
import { describeLean, strongestAxes } from './axes'

const axis = (score: number) => ({ left: '현실 밀착', right: '상상 확장', score })

describe('axes', () => {
  it.each([
    [50, '현실 밀착, 상상 확장 사이'],
    [54, '현실 밀착, 상상 확장 사이'],
    [60, '상상 확장 쪽으로 살짝'],
    [30, '현실 밀착 쪽'],
    [8, '현실 밀착 쪽으로 뚜렷하게'],
  ])('puts %i into words', (score, words) => {
    expect(describeLean(axis(score))).toBe(words)
  })

  it('ranks by distance from the middle, not by the number', () => {
    const axes = [axis(70), axis(10), axis(55)]
    expect(strongestAxes(axes, 2).map(({ score }) => score)).toEqual([10, 70])
    expect(axes.map(({ score }) => score)).toEqual([70, 10, 55])
  })
})
