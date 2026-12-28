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

/** Colours of the brand for the canvas, the same as in `tokens.css`. */
export const BRAND = {
  ink: '#181a20',
  inkSoft: '#5a5e69',
  line: '#d8dbe1',
  surface: '#ffffff',
  film: '#181a20',
  groove: '#2b2e37',
} as const

/** The spine names the edition and never changes with the result. */
export const EDITIONS = {
  movie: { spine: '#d5ef54', onSpine: BRAND.ink },
  music: { spine: '#3c49c9', onSpine: '#ffffff' },
} as const

const { ink: INK, surface: WHITE } = BRAND

/*
 * A result changes the colour of the cover, not of the brand. No background may look like one of the
 * two spines, because acid always means films and cobalt always means music. The names come from the
 * server and only describe a mood.
 */
export const PALETTES: Record<MoviePalette | MusicPalette, Palette> = {
  electric_blue: { background: '#0a56e8', text: WHITE, accent: '#d5ef54', onAccent: INK },
  coral_night: { background: '#5a1235', text: WHITE, accent: '#ffb8d2', onAccent: INK },
  lime_cinema: { background: '#0f4434', text: WHITE, accent: '#d5ef54', onAccent: INK },
  violet_dusk: { background: '#b9abf7', text: INK, accent: INK, onAccent: WHITE },
  midnight_violet: { background: '#1d1a4b', text: WHITE, accent: '#c5caff', onAccent: INK },
  neon_lime: { background: '#7fe3a6', text: INK, accent: INK, onAccent: WHITE },
  sunset_pop: { background: '#ff8fb4', text: INK, accent: INK, onAccent: WHITE },
  silver_wave: { background: '#c6d0da', text: INK, accent: '#2c37ab', onAccent: WHITE },
}

export function toneStyle(palette: Palette): CSSProperties {
  return {
    '--tone': palette.background,
    '--tone-text': palette.text,
    '--tone-accent': palette.accent,
    '--tone-on-accent': palette.onAccent,
  } as CSSProperties
}
