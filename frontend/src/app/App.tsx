import { useEffect, useLayoutEffect } from 'react'
import { AnalyzingScreen } from '../features/analysis/AnalyzingScreen'
import { HomeScreen } from '../features/home/HomeScreen'
import { QuestionScreen } from '../features/questionnaire/QuestionScreen'
import { ReportScreen } from '../features/report/ReportScreen'
import { ReviewScreen } from '../features/review/ReviewScreen'
import { cancelAnalysis, getAnalysis } from '../session/analysis'
import { sessions } from '../session/store'
import { THEMES } from '../themes'
import { ErrorBoundary } from './ErrorBoundary'
import type { Route } from './routes'
import { navigate, useLocation } from './useRoute'

/** Sends addresses that need missing data, such as a report after a new visit, to the review. */
function availableRoute(route: Route): Route {
  const needsReview =
    (route.page === 'analyzing' && getAnalysis(route.theme).status === 'idle') ||
    (route.page === 'report' && !sessions[route.theme].get().result)
  return needsReview ? { page: 'review', theme: route.theme } : route
}

export function App() {
  const { route: requested, direction, isFirst } = useLocation()
  const route = availableRoute(requested)
  const isRedirected = route !== requested
  const themeId = route.page === 'home' ? 'home' : route.theme

  useEffect(() => {
    if (isRedirected) navigate(route, { replace: true })
  })

  useEffect(() => {
    document.documentElement.dataset.theme = themeId
    // The bar of the browser continues the coloured bar at the top of the page.
    const brand = window.getComputedStyle(document.documentElement).getPropertyValue('--brand')
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', brand.trim())
  }, [themeId])

  // Leaving the analysis, also with the back button, stops it. This has to happen before the effects
  // of the new screen: the report asks whether its recommendations are still being loaded.
  useLayoutEffect(() => {
    if (requested.page === 'analyzing') return
    for (const id of ['movie', 'music'] as const) {
      if (getAnalysis(id).status !== 'idle') cancelAnalysis(id)
    }
  }, [requested])

  return <ErrorBoundary>{renderScreen(route, direction, isFirst)}</ErrorBoundary>
}

function renderScreen(route: Route, direction: 'forward' | 'back', isFirst: boolean) {
  switch (route.page) {
    case 'home':
      return <HomeScreen />
    case 'question':
      return (
        <QuestionScreen
          direction={direction}
          index={route.index}
          isFirst={isFirst}
          theme={THEMES[route.theme]}
        />
      )
    case 'review':
      return <ReviewScreen key={route.theme} theme={THEMES[route.theme]} />
    case 'analyzing':
      return <AnalyzingScreen key={route.theme} theme={THEMES[route.theme]} />
    case 'report':
      return <ReportScreen key={route.theme} theme={THEMES[route.theme]} />
  }
}
