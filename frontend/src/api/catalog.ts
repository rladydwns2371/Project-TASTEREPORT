import type { Work, WorkType } from '../themes'
import { ApiError, requestJson } from './client'

export type Attribution = { label: string; notice: string; url: string }

export type SearchResult = {
  works: Work[]
  /** Another, slower search could still find more. */
  hasMore: boolean
  attribution: Attribution
}

type ApiItem = {
  provider: 'wikidata' | 'itunes'
  provider_id: string
  item_type: WorkType
  title: string
  subtitle?: string | null
  detail?: string | null
  release_year?: number | null
  image_url?: string | null
  image_credit?: {
    creator: string
    license: string
    source_url: string
    license_url?: string | null
  } | null
  external_url?: string | null
}

type ApiResponse = { items: ApiItem[]; has_more: boolean; attribution: Attribution }

function toWork(item: ApiItem): Work {
  const credit = item.image_credit
  return {
    provider: item.provider,
    id: item.provider_id,
    type: item.item_type,
    title: item.title,
    subtitle: item.subtitle ?? undefined,
    detail: item.detail ?? undefined,
    year: item.release_year ?? undefined,
    imageUrl: item.image_url ?? undefined,
    imageCredit: credit
      ? {
          creator: credit.creator,
          license: credit.license,
          sourceUrl: credit.source_url,
          licenseUrl: credit.license_url ?? undefined,
        }
      : undefined,
    url: item.external_url ?? undefined,
  }
}

async function search(path: string, params: Record<string, string>, signal: AbortSignal) {
  const body = await requestJson<ApiResponse>(`${path}?${new URLSearchParams(params)}`, { signal })
  if (!Array.isArray(body.items)) {
    throw new ApiError('INVALID_RESPONSE', '검색 결과를 읽지 못했어요. 다시 시도해 주세요.')
  }
  const result: SearchResult = {
    works: body.items.map(toWork),
    hasMore: body.has_more,
    attribution: body.attribution,
  }
  return result
}

/** `index` answers from the server's own film list. `all` also asks Wikidata and Wikipedia. */
export function searchMovies(query: string, scope: 'index' | 'all', signal: AbortSignal) {
  return search('/catalog/movies/search', { query, scope }, signal)
}

export function searchMusic(query: string, entity: 'artist' | 'track', signal: AbortSignal) {
  return search('/catalog/music/search', { query, entity, limit: '15' }, signal)
}
