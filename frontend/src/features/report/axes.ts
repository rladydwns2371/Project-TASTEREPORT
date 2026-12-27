import type { Axis } from '../../api/reports'

/** Axes run from 0 (left word) to 100 (right word). The middle means no lean. */
export const NEUTRAL = 50

export function lean(axis: Axis): { word: string; strength: number } {
  return {
    word: axis.score < NEUTRAL ? axis.left : axis.right,
    strength: Math.abs(axis.score - NEUTRAL),
  }
}

export function describeLean(axis: Axis): string {
  const { word, strength } = lean(axis)
  if (strength < 5) return `${axis.left}, ${axis.right} 사이`
  if (strength < 15) return `${word} 쪽으로 살짝`
  if (strength < 30) return `${word} 쪽`
  return `${word} 쪽으로 뚜렷하게`
}

export function strongestAxes(axes: Axis[], count: number): Axis[] {
  return [...axes].sort((a, b) => lean(b).strength - lean(a).strength).slice(0, count)
}
