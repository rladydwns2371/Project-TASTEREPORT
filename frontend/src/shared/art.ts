/** A drawn cover for works without a picture. The same title always gets the same cover. */
export type CoverDesign = {
  background: string
  shape: string
  accent: string
  /** Title colour, readable on the background. */
  ink: string
  motif: number
  turn: number
}

const COLOURS: Array<Pick<CoverDesign, 'background' | 'shape' | 'accent' | 'ink'>> = [
  { background: '#ffb8d2', shape: '#5a1235', accent: '#ffffff', ink: '#181a20' },
  { background: '#3c49c9', shape: '#d5ef54', accent: '#1d1a4b', ink: '#ffffff' },
  { background: '#181a20', shape: '#f4f5f7', accent: '#5a5e69', ink: '#ffffff' },
  { background: '#d5ef54', shape: '#181a20', accent: '#3c49c9', ink: '#181a20' },
  { background: '#0f4434', shape: '#8fd6b4', accent: '#d5ef54', ink: '#ffffff' },
  { background: '#c6d0da', shape: '#3c49c9', accent: '#181a20', ink: '#181a20' },
  { background: '#b9abf7', shape: '#1d1a4b', accent: '#ffffff', ink: '#181a20' },
  { background: '#5a1235', shape: '#ffb8d2', accent: '#a83467', ink: '#ffffff' },
  { background: '#ffffff', shape: '#181a20', accent: '#d5ef54', ink: '#181a20' },
  { background: '#0e4f63', shape: '#c6e6ee', accent: '#d5ef54', ink: '#ffffff' },
]

export const MOTIF_COUNT = 9

function hash(text: string): number {
  let value = 0x811c9dc5
  for (const character of text) {
    value = Math.imul(value ^ (character.codePointAt(0) ?? 0), 0x01000193)
  }
  // Mix the high bits down, or short titles would share a motif. These constants gave the most
  // even spread over the 400 best known films.
  value ^= value >>> 17
  return Math.imul(value, 0x1b873593) >>> 0
}

export function coverDesign(title: string): CoverDesign {
  const seed = hash(title.trim().toLowerCase())
  return {
    ...COLOURS[seed % COLOURS.length],
    motif: (seed >>> 8) % MOTIF_COUNT,
    turn: (seed >>> 16) % 4,
  }
}
