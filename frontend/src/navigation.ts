export type RouteTheme = 'home' | 'movie' | 'music'
export type RouteView = 'questionnaire' | 'review' | 'analyzing' | 'report'

export type AppRoute = {
  theme: RouteTheme
  view: RouteView
  step: number
}

export const MOVIE_STORAGE_KEY = 'taste-report:movie-draft:v3'
export const MUSIC_STORAGE_KEY = 'taste-report:music-draft:v2'

export function readAppRoute(): AppRoute {
  const hash = window.location.hash
  const question = hash.match(/^#\/(movie|music)\/question\/(\d+)$/)
  if (question) {
    return {
      theme: question[1] as 'movie' | 'music',
      view: 'questionnaire',
      step: Math.max(0, Number(question[2]) - 1),
    }
  }
  const page = hash.match(/^#\/(movie|music)\/(review|analyzing|report)$/)
  if (page) {
    return {
      theme: page[1] as 'movie' | 'music',
      view: page[2] as RouteView,
      step: 0,
    }
  }
  return { theme: 'home', view: 'questionnaire', step: 0 }
}

export function routeHash(theme: 'movie' | 'music', view: RouteView, step: number) {
  return view === 'questionnaire'
    ? `#/${theme}/question/${step + 1}`
    : `#/${theme}/${view}`
}

export function returnHome() {
  const hasDraft = Boolean(
    window.sessionStorage.getItem(MOVIE_STORAGE_KEY)
    || window.sessionStorage.getItem(MUSIC_STORAGE_KEY),
  )
  if (hasDraft && !window.confirm('홈으로 돌아가면 지금까지 작성한 영화·음악 답변이 모두 사라져요. 홈으로 돌아갈까요?')) {
    return
  }
  window.sessionStorage.removeItem(MOVIE_STORAGE_KEY)
  window.sessionStorage.removeItem(MUSIC_STORAGE_KEY)
  window.location.replace(`${window.location.pathname}#/`)
}
