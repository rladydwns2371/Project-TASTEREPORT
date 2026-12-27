import { describe, expect, it } from 'vitest'
import { parseRoute, routeOrder, toHash, type Route } from './routes'

describe('routes', () => {
  it('reads back every address it writes', () => {
    const routes: Route[] = [
      { page: 'home' },
      { page: 'question', theme: 'movie', index: 0 },
      { page: 'question', theme: 'music', index: 9 },
      { page: 'review', theme: 'movie' },
      { page: 'analyzing', theme: 'music' },
      { page: 'report', theme: 'movie' },
    ]
    for (const route of routes) expect(parseRoute(toHash(route))).toEqual(route)
  })

  it('keeps question numbers inside the questionnaire', () => {
    expect(parseRoute('#/movie/question/99')).toEqual({ page: 'question', theme: 'movie', index: 10 })
    expect(parseRoute('#/music/question/0')).toEqual({ page: 'question', theme: 'music', index: 0 })
  })

  it('opens the home page for addresses it does not know', () => {
    const unknown = ['', '#/', '#/books/review', '#/movie', '#/movie/question/two', '#/movie/review/1']
    for (const hash of unknown) expect(parseRoute(hash)).toEqual({ page: 'home' })
  })

  it('orders the pages the way a visitor walks through them', () => {
    const flow = ['#/', '#/movie/question/1', '#/movie/question/11', '#/movie/review']
    const orders = [...flow, '#/movie/analyzing', '#/movie/report'].map((hash) => routeOrder(parseRoute(hash)))
    expect(orders).toEqual([...orders].sort((a, b) => a - b))
  })
})
