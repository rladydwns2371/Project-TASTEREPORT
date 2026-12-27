import { movieTheme } from './movie'
import { musicTheme } from './music'
import type { Theme, ThemeId } from './types'

export const THEMES: Record<ThemeId, Theme> = { movie: movieTheme, music: musicTheme }

export type * from './types'
