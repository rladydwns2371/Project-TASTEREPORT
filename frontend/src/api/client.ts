const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api'

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    /** Seconds to wait before asking again. */
    readonly retryAfter?: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

type ErrorBody = { error?: { code?: string; message?: string; retry_after?: number } }

/**
 * The server falls asleep when nobody has used it for a while and needs seconds to start. Calling it
 * during the first question keeps that wait away from the first search.
 */
export function wakeServer() {
  fetch(`${API_BASE_URL}/health`).catch(() => undefined)
}

export function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

export async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, init)
  } catch (error) {
    if (isAbort(error) || error instanceof ApiError) throw error
    throw new ApiError('NETWORK_ERROR', '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.')
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as ErrorBody
    throw new ApiError(
      body.error?.code ?? `HTTP_${response.status}`,
      body.error?.message ?? '잠시 문제가 생겼어요. 다시 시도해 주세요.',
      body.error?.retry_after,
    )
  }
  return (await response.json()) as T
}
