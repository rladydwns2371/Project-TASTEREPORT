import type { CSSProperties } from 'react'
import type { MoviePalette, MusicPalette } from '../api/reports'

/** Colours of a result, shared by the report page and the picture that people save. */
export type Palette = {
  background: string
  /** Readable on the background at any size. */
  text: string
  /** Large type and shapes on the background. */
  accent: string
  /** Readable on the accent. */
  onAccent: string
}

const INK = '#1d1d1b'

export const PALETTES: Record<MoviePalette | MusicPalette, Palette> = {
  electric_blue: { background: '#4458e8', text: '#ffffff', accent: '#d9ff43', onAccent: INK },
  coral_night: { background: '#2b1723', text: '#fbfaf4', accent: '#ffa26b', onAccent: INK },
  lime_cinema: { background: '#253329', text: '#fbfaf4', accent: '#d9ff43', onAccent: INK },
  violet_dusk: { background: '#6658c9', text: '#ffffff', accent: '#ffe16b', onAccent: INK },
  midnight_violet: { background: '#33297a', text: '#ffffff', accent: '#d9ff43', onAccent: INK },
  neon_lime: { background: '#caff4a', text: INK, accent: INK, onAccent: '#caff4a' },
  sunset_pop: { background: '#b5304d', text: '#ffffff', accent: '#ffd84d', onAccent: INK },
  silver_wave: { background: '#4d6070', text: '#ffffff', accent: '#9be7ff', onAccent: INK },
}

export function toneStyle(palette: Palette): CSSProperties {
  return {
    '--tone': palette.background,
    '--tone-text': palette.text,
    '--tone-accent': palette.accent,
    '--tone-on-accent': palette.onAccent,
  } as CSSProperties
}
