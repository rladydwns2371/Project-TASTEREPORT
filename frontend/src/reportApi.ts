import type { MovieAnswer, MusicAnswer } from './types'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api'

export type Evidence = { question_id: string, observation: string }
export type Axis = { left: string, right: string, score: number }
export type Character = { name: string, emoji: string, tagline: string, keywords: string[], visual_id: 'cat' | 'fox' | 'robot' | 'alien' | 'bear' | 'unicorn' }
export type Recommendation = {
  title: string
  creator?: string
  release_year?: number
  reason: string
  image_url?: string
  external_url?: string
  image_credit_label?: string
  image_credit_url?: string
  origin: 'korea' | 'global'
  genre: string
  display_title: string
}

export type MovieReport = {
  theme: 'movie'
  generated_by: 'claude' | 'fallback'
  score: number
  grade: string
  character: Character
  one_liner: string
  axes: Axis[]
  highlight: string
  evidence: Evidence[]
  representative_title: string
  palette_id: string
}

export type MusicReport = {
  theme: 'music'
  generated_by: 'claude' | 'fallback'
  character: Character
  one_liner: string
  rarity_percent: number
  axes: Axis[]
  highlight: string
  evidence: Evidence[]
  representative_title: string
  palette_id: string
  taste_age: number
  taste_age_label: string
  teto_percent: number
  egen_percent: number
  energy_reason: string
}

export type RecommendationResponse = { items: Recommendation[], complete: boolean, message?: string }

type ApiErrorBody = { error?: { message?: string } }

function serializeMovieAnswers(answers: MovieAnswer[]) {
  return answers.map((answer) => ({
    question_id: answer.questionId,
    role: answer.role,
    options: answer.options ?? (answer.option ? [answer.option] : []),
    contents: [...(answer.content ? [answer.content] : []), ...(answer.contents ?? [])].map((item) => ({
      provider: item.provider,
      provider_id: item.providerId,
      item_type: 'movie',
      title: item.title,
      subtitle: item.subtitle,
      detail: item.detail,
      release_year: item.year,
      external_url: item.sourceUrl,
    })),
    user_text: answer.userText,
    skipped: answer.skipped ?? false,
  }))
}

function serializeMusicAnswers(answers: MusicAnswer[]) {
  return answers.map((answer) => ({
    question_id: answer.questionId,
    role: answer.role,
    options: answer.options ?? [],
    contents: (answer.contents ?? []).map((item) => ({
      provider: item.provider === 'mock' ? 'itunes' : item.provider,
      provider_id: item.providerId,
      item_type: item.itemType,
      title: item.title,
      subtitle: item.subtitle,
      detail: item.detail,
      release_year: item.releaseYear,
      external_url: item.sourceUrl,
    })),
    user_text: answer.userText,
    skip_reason: answer.skipReason,
    skipped: answer.skipped ?? false,
  }))
}

async function postReport<T>(theme: 'movie' | 'music', path: 'analyze' | 'recommendations', answers: unknown[]): Promise<T> {
  const response = await fetch(`${API_BASE_URL}/reports/${theme}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ theme, answers }),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as ApiErrorBody
    throw new Error(body.error?.message ?? 'AI 분석 중 문제가 생겼습니다. 다시 시도해 주세요.')
  }
  return await response.json() as T
}

export const analyzeMovie = (answers: MovieAnswer[]) => postReport<MovieReport>('movie', 'analyze', serializeMovieAnswers(answers))
export const analyzeMusic = (answers: MusicAnswer[]) => postReport<MusicReport>('music', 'analyze', serializeMusicAnswers(answers))
export const recommendMovie = (answers: MovieAnswer[]) => postReport<RecommendationResponse>('movie', 'recommendations', serializeMovieAnswers(answers))
export const recommendMusic = (answers: MusicAnswer[]) => postReport<RecommendationResponse>('music', 'recommendations', serializeMusicAnswers(answers))
