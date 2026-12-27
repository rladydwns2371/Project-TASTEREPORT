import { describe, expect, it } from 'vitest'
import { coverDesign } from './art'

const FILMS = [
  '인터스텔라', '기생충', '라라랜드', '헤어질 결심', '어바웃 타임', '타이타닉', '올드보이', '괴물', '아가씨', '벌새',
  '그녀', '위플래쉬', '조커', '듄', '노트북', '아바타', '탑건', '업', '코코', '소울',
]

describe('coverDesign', () => {
  it('always draws the same cover for a title', () => {
    expect(coverDesign('기생충')).toEqual(coverDesign('  기생충 '))
  })

  it('keeps films that people often pick together apart', () => {
    const looks = new Set(FILMS.map((title) => coverDesign(title)).map((design) => `${design.background}${design.motif}`))
    expect(looks.size).toBeGreaterThanOrEqual(18)
  })
})
