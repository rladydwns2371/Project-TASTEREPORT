import { describe, expect, it } from 'vitest'
import { wrapText } from './text'

/** Every letter is ten wide, which is close to how Korean type behaves. */
const measure = (text: string) => [...text].length * 10
const TEXT = '스케일은 우주까지 키우고 눈물은 꼭 사람 앞에서 흘리는 취향이에요'

describe('wrapText', () => {
  it('breaks between words and loses none of them', () => {
    const { lines, isCut } = wrapText(TEXT, 200, 4, measure)
    expect(isCut).toBe(false)
    expect(lines.join(' ')).toBe(TEXT)
    expect(lines.every((line) => measure(line) <= 200)).toBe(true)
  })

  it('makes lines of about the same length, without a single word at the end', () => {
    const lengths = wrapText(TEXT, 300, 4, measure).lines.map(measure)
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThanOrEqual(60)
  })

  it('marks a text that does not fit', () => {
    const { lines, isCut } = wrapText(TEXT, 120, 2, measure)
    expect(isCut).toBe(true)
    expect(lines).toHaveLength(2)
    expect(lines[1].endsWith('…')).toBe(true)
    expect(measure(lines[1])).toBeLessThanOrEqual(120)
  })

  it('splits only a word that is wider than the line', () => {
    const { lines } = wrapText('가나다라마바사아자차카타', 50, 5, measure)
    expect(lines.join('')).toBe('가나다라마바사아자차카타')
    expect(lines.every((line) => measure(line) <= 50)).toBe(true)
  })
})
