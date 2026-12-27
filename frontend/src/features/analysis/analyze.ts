import { currentRoute, navigate } from '../../app/useRoute'
import { startAnalysis } from '../../session/analysis'
import type { Theme } from '../../themes'

/** Starts the analysis from the click, so it runs exactly once, and follows it to the report. */
export function analyze(theme: Theme) {
  const analysis = startAnalysis(theme.id)
  navigate({ page: 'analyzing', theme: theme.id }, { replace: currentRoute().page === 'analyzing' })
  void analysis.then((isReady) => {
    // Replace the waiting screen, so Back leads to the answers.
    if (isReady) navigate({ page: 'report', theme: theme.id }, { replace: true })
  })
}
