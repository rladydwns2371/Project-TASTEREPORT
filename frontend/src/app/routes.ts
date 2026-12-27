import { THEMES, type ThemeId } from '../themes'

export type Route =
  | { page: 'home' }
  | { page: 'question'; theme: ThemeId; index: number }
  | { page: 'review' | 'analyzing' | 'report'; theme: ThemeId }

export function parseRoute(hash: string): Route {
  const [, theme, page, number, ...rest] = hash.replace(/^#/, '').split('/')
  if ((theme !== 'movie' && theme !== 'music') || rest.length) return { page: 'home' }
  if (page === 'question' && /^\d+$/.test(number ?? '')) {
    const last = THEMES[theme].questions.length - 1
    return { page, theme, index: Math.min(Math.max(Number(number) - 1, 0), last) }
  }
  if ((page === 'review' || page === 'analyzing' || page === 'report') && number === undefined) {
    return { page, theme }
  }
  return { page: 'home' }
}

export function toHash(route: Route): string {
  if (route.page === 'home') return '#/'
  if (route.page === 'question') return `#/${route.theme}/question/${route.index + 1}`
  return `#/${route.theme}/${route.page}`
}

/** Place of a route in the flow. Moving to a higher one slides forward. */
export function routeOrder(route: Route): number {
  if (route.page === 'home') return -1
  if (route.page === 'question') return route.index
  return { review: 100, analyzing: 101, report: 102 }[route.page]
}
