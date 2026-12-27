import { useCallback, useEffect, useState } from 'react'
import { searchMovies, searchMusic, type Attribution, type SearchResult } from '../../api/catalog'
import { ApiError, isAbort } from '../../api/client'
import type { Work, WorkType } from '../../themes'
import { dropPartialSyllable, isSearchable, tidyQuery } from './query'

const INDEX_DELAY_MS = 60
const ONLINE_DELAY_MS = 450
const MAX_CACHED = 80
/** As long as the server keeps an answer with a missing part. Later it can have a better one. */
const CACHED_MS = 30_000

type State = {
  /** The query these works belong to. While loading it can be the previous one. */
  query: string
  works: Work[]
  status: 'idle' | 'loading' | 'ready' | 'failed'
  canSearchMore: boolean
  attribution?: Attribution
  error?: ApiError
}

const IDLE: State = { query: '', works: [], status: 'idle', canSearchMore: false }

const cache = new Map<string, { result: SearchResult; expires: number }>()

function recall(key: string): SearchResult | undefined {
  const cached = cache.get(key)
  return cached && cached.expires > Date.now() ? cached.result : undefined
}

function remember(key: string, result: SearchResult) {
  cache.set(key, { result, expires: Date.now() + CACHED_MS })
  const oldest = cache.keys().next()
  if (cache.size > MAX_CACHED && !oldest.done) cache.delete(oldest.value)
}

/**
 * Films are looked up twice: at once in the server's own list, and online only when the list has
 * nothing or the user asks for more. Songs and artists always need the online catalog.
 */
export function useWorkSearch(type: WorkType, input: string) {
  const [state, setState] = useState<State>(IDLE)
  const [onlineQuery, setOnlineQuery] = useState('')
  const [attempt, setAttempt] = useState(0)

  const typed = tidyQuery(input)
  const wantsOnline = type !== 'movie' || onlineQuery === typed
  const query = wantsOnline ? dropPartialSyllable(typed) : typed

  useEffect(() => {
    if (!isSearchable(type, query)) {
      setState(IDLE)
      return
    }
    const controller = new AbortController()
    let timer = 0

    const load = async (scope: 'index' | 'all') => {
      const text = scope === 'all' ? dropPartialSyllable(query) : query
      const key = `${type}:${scope}:${text.toLowerCase()}`
      const cached = recall(key)
      if (!cached) setState((current) => ({ ...current, status: 'loading', error: undefined }))
      try {
        const result =
          cached ??
          (type === 'movie'
            ? await searchMovies(text, scope, controller.signal)
            : await searchMusic(text, type, controller.signal))
        if (controller.signal.aborted) return
        if (!cached) remember(key, result)
        if (scope === 'index' && !result.works.length && result.hasMore && dropPartialSyllable(query)) {
          setState({ ...IDLE, query, status: 'loading' })
          timer = window.setTimeout(() => void load('all'), ONLINE_DELAY_MS)
          return
        }
        setState({
          query,
          works: result.works,
          status: 'ready',
          canSearchMore: result.hasMore,
          attribution: result.attribution,
        })
      } catch (error) {
        if (isAbort(error)) return
        setState((current) => ({
          ...(current.query === query ? current : { ...IDLE, query }),
          status: 'failed',
          error: error instanceof ApiError ? error : new ApiError('UNKNOWN', '검색하지 못했어요.'),
        }))
      }
    }

    const isFromList = type === 'movie' && !wantsOnline
    timer = window.setTimeout(
      () => void load(isFromList ? 'index' : 'all'),
      isFromList || onlineQuery === typed ? INDEX_DELAY_MS : ONLINE_DELAY_MS,
    )
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [type, typed, query, wantsOnline, onlineQuery, attempt])

  const searchMore = useCallback(() => setOnlineQuery(typed), [typed])
  const retry = useCallback(() => setAttempt((value) => value + 1), [])
  /** False for a moment after each key, while the list still belongs to the text before it. */
  const isCurrent = state.status === 'ready' && state.query === query
  return { ...state, typed, isCurrent, searchMore, retry }
}
