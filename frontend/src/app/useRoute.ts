import { createStore, useStore } from '../shared/store'
import { parseRoute, routeOrder, toHash, type Route } from './routes'

export type Location = { route: Route; direction: 'forward' | 'back'; isFirst: boolean }

const location = createStore<Location>({
  route: parseRoute(window.location.hash),
  direction: 'forward',
  isFirst: true,
})

function show(route: Route) {
  const { route: previous } = location.get()
  if (toHash(route) === toHash(previous)) return
  const direction = routeOrder(route) < routeOrder(previous) ? 'back' : 'forward'
  location.set({ route, direction, isFirst: false })
}

// Links, the back button and edits of the address bar all end up here.
const followAddress = () => show(parseRoute(window.location.hash))
window.addEventListener('popstate', followAddress)
window.addEventListener('hashchange', followAddress)
// Every screen opens at its top, so the browser must not scroll to where an earlier one was left.
window.history.scrollRestoration = 'manual'

export const useLocation = () => useStore(location)
export const currentRoute = () => location.get().route

/** Kept with each step that `navigate` adds to the history: the address it came from. */
type Step = { from?: string } | null

export function navigate(route: Route, { replace = false }: { replace?: boolean } = {}) {
  const { history } = window
  const hash = toHash(route)
  if (!replace) history.pushState({ from: window.location.hash } satisfies Step, '', hash)
  // This screen is also the one before. With two steps in a row for it, Back would seem to do nothing.
  else if ((history.state as Step)?.from === hash) history.back()
  else history.replaceState(history.state, '', hash)
  show(route)
}
