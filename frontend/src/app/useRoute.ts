import { createStore, useStore } from '../shared/store'
import { parseRoute, routeOrder, toHash, type Route } from './routes'

export type Location = { route: Route; direction: 'forward' | 'back'; isFirst: boolean }

const location = createStore<Location>({
  route: parseRoute(window.location.hash),
  direction: 'forward',
  isFirst: true,
})

function update() {
  const { route: previous } = location.get()
  const route = parseRoute(window.location.hash)
  if (toHash(route) === toHash(previous)) return
  const direction = routeOrder(route) < routeOrder(previous) ? 'back' : 'forward'
  location.set({ route, direction, isFirst: false })
}

// Links, the back button and edits of the address bar all end up here.
window.addEventListener('popstate', update)
window.addEventListener('hashchange', update)

export const useLocation = () => useStore(location)
export const currentRoute = () => location.get().route

export function navigate(route: Route, options: { replace?: boolean } = {}) {
  window.history[options.replace ? 'replaceState' : 'pushState'](null, '', toHash(route))
  update()
}
