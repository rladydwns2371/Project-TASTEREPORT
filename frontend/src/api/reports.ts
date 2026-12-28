import { cut } from '../shared/cut'
import type { Answer, Answers, Question, Theme, ThemeId, Work } from '../themes'
import { ApiError, requestJson } from './client'

export type CharacterId = 'cat' | 'fox' | 'robot' | 'alien' | 'bear' | 'unicorn'

export type Axis = { left: string; right: string; score: number }

export type FallbackReason =
  | 'not_configured'
  | 'timeout'
  | 'rate_limited'
  | 'unavailable'
  | 'invalid_output'

type CardBase = {
  /** `null` when Claude wrote the card. Otherwise why the rule-based card is shown. */
  fallbackReason: FallbackReason | null
  character: {
    id: CharacterId
    emoji: string
    name: string
    tagline: string
    keywords: string[]
  }
  oneLiner: string
  highlight: string
  evidence: Array<{ questionId: string; observation: string }>
  axes: Axis[]
  representativeTitle: string
}

export type MoviePalette = 'electric_blue' | 'coral_night' | 'lime_cinema' | 'violet_dusk'
export type MusicPalette = 'midnight_violet' | 'neon_lime' | 'sunset_pop' | 'silver_wave'

export type MovieReport = CardBase & {
  theme: 'movie'
  palette: MoviePalette
  score: number
  grade: string
}

export type MusicReport = CardBase & {
  theme: 'music'
  palette: MusicPalette
  rarityPercent: number
  tasteAge: number
  tasteAgeLabel: string
  tetoPercent: number
  egenPercent: number
  energyReason: string
}

export type Report = MovieReport | MusicReport

export type Recommendation = {
  title: string
  originalTitle?: string
  creator?: string
  year?: number
  genre: string
  origin: 'korea' | 'global'
  reason: string
  imageUrl?: string
  imageCredit?: { label: string; url?: string }
  url?: string
}

export type RecommendationResult = {
  items: Recommendation[]
  complete: boolean
  message?: string
  retryable: boolean
}

/** What fans of the visitor's favourite recognise themselves in. */
export type FanLine = { about: string; line: string }

type ApiCard = {
  generated_by: 'claude' | 'fallback'
  fallback_reason: FallbackReason | null
  character: {
    name: string
    emoji: string
    tagline: string
    keywords: string[]
    visual_id: CharacterId
  }
  one_liner: string
  highlight: string
  evidence: Array<{ question_id: string; observation: string }>
  axes: Axis[]
  representative_title: string
}

type ApiReport =
  | (ApiCard & { theme: 'movie'; palette_id: MoviePalette; score: number; grade: string })
  | (ApiCard & {
      theme: 'music'
      palette_id: MusicPalette
      rarity_percent: number
      taste_age: number
      taste_age_label: string
      teto_percent: number
      egen_percent: number
      energy_reason: string
    })

type ApiRecommendations = {
  items: Array<{
    title: string
    display_title: string
    creator?: string | null
    release_year?: number | null
    genre: string
    origin: 'korea' | 'global'
    reason: string
    image_url?: string | null
    image_credit_label?: string | null
    image_credit_url?: string | null
    external_url?: string | null
  }>
  complete: boolean
  message?: string | null
  retryable: boolean
}

/** The server accepts no longer texts. Catalogs have some: titles of classical works list every movement. */
function toApiContent(work: Work) {
  return {
    provider: work.provider,
    provider_id: cut(work.id, 100),
    item_type: work.type,
    title: cut(work.title, 200),
    subtitle: work.subtitle && cut(work.subtitle, 200),
    detail: work.detail && cut(work.detail, 300),
    release_year: work.year,
  }
}

function toApiAnswer(question: Question, answer: Answer = {}) {
  const text = answer.text?.trim()
  const isEmpty = !answer.options?.length && !answer.works?.length && !text
  const reason = answer.skip === 'none' ? undefined : answer.skip
  return {
    question_id: question.id,
    role: question.role,
    options: answer.options ?? [],
    contents: (answer.works ?? []).map(toApiContent),
    user_text: text || undefined,
    skip_reason: reason,
    skipped: isEmpty && !reason,
  }
}

/** The server needs every question of the theme, including the skipped ones. */
export function toReportRequest(theme: Theme, answers: Answers) {
  return {
    theme: theme.id,
    answers: theme.questions.map((question) => toApiAnswer(question, answers[question.id])),
  }
}

export function toReport(card: ApiReport): Report {
  const base: CardBase = {
    fallbackReason: card.generated_by === 'claude' ? null : (card.fallback_reason ?? 'unavailable'),
    character: {
      id: card.character.visual_id,
      emoji: card.character.emoji,
      name: card.character.name,
      tagline: card.character.tagline,
      keywords: card.character.keywords,
    },
    oneLiner: card.one_liner,
    highlight: card.highlight,
    evidence: card.evidence.map((item) => ({
      questionId: item.question_id,
      observation: item.observation,
    })),
    axes: card.axes,
    representativeTitle: card.representative_title,
  }
  if (card.theme === 'movie') {
    return { ...base, theme: 'movie', palette: card.palette_id, score: card.score, grade: card.grade }
  }
  return {
    ...base,
    theme: 'music',
    palette: card.palette_id,
    rarityPercent: card.rarity_percent,
    tasteAge: card.taste_age,
    tasteAgeLabel: card.taste_age_label,
    tetoPercent: card.teto_percent,
    egenPercent: card.egen_percent,
    energyReason: card.energy_reason,
  }
}

function post<T>(themeId: ThemeId, path: string, theme: Theme, answers: Answers, signal: AbortSignal) {
  return requestJson<T>(`/reports/${themeId}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(toReportRequest(theme, answers)),
    signal,
  })
}

export async function requestReport(theme: Theme, answers: Answers, signal: AbortSignal) {
  const card = await post<ApiReport>(theme.id, 'analyze', theme, answers, signal)
  if (card.theme !== theme.id || !Array.isArray(card.axes)) {
    throw new ApiError('INVALID_RESPONSE', '결과를 읽지 못했어요. 다시 시도해 주세요.')
  }
  return toReport(card)
}

export async function requestRecommendations(
  theme: Theme,
  answers: Answers,
  signal: AbortSignal,
): Promise<RecommendationResult> {
  const body = await post<ApiRecommendations>(theme.id, 'recommendations', theme, answers, signal)
  return {
    items: body.items.map((item) => ({
      title: item.display_title,
      originalTitle: item.title === item.display_title ? undefined : item.title,
      creator: item.creator ?? undefined,
      year: item.release_year ?? undefined,
      genre: item.genre,
      origin: item.origin,
      reason: item.reason,
      imageUrl: item.image_url ?? undefined,
      imageCredit: item.image_credit_label
        ? { label: item.image_credit_label, url: item.image_credit_url ?? undefined }
        : undefined,
      url: item.external_url ?? undefined,
    })),
    complete: body.complete,
    message: body.message ?? undefined,
    retryable: body.retryable,
  }
}

/** `null` when the server has nothing to say about the favourite. */
export async function requestFanLine(
  theme: Theme,
  answers: Answers,
  signal: AbortSignal,
): Promise<FanLine | null> {
  const { about, line } = await post<Partial<FanLine>>(theme.id, 'fan-line', theme, answers, signal)
  return about && line ? { about, line } : null
}
