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
  { background: '#ff6b4a', shape: '#1d1d1b', accent: '#ffd9a0', ink: '#1d1d1b' },
  { background: '#4458e8', shape: '#d9ff43', accent: '#1d2a7a', ink: '#ffffff' },
  { background: '#1d1d1b', shape: '#ff6b4a', accent: '#5b554a', ink: '#fbfaf4' },
  { background: '#d9ff43', shape: '#1d1d1b', accent: '#ff6b4a', ink: '#1d1d1b' },
  { background: '#253329', shape: '#8fd694', accent: '#f3c64b', ink: '#fbfaf4' },
  { background: '#f3c64b', shape: '#b8371a', accent: '#1d1d1b', ink: '#1d1d1b' },
  { background: '#a9b7ff', shape: '#5146b6', accent: '#fbfaf4', ink: '#1d1d1b' },
  { background: '#2b1723', shape: '#ffb36b', accent: '#c8415c', ink: '#fbfaf4' },
  { background: '#f6d7de', shape: '#c8415c', accent: '#1d1d1b', ink: '#1d1d1b' },
  { background: '#0f4c5c', shape: '#f6d7de', accent: '#ff6b4a', ink: '#ffffff' },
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
