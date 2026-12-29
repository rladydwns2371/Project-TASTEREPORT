import type { ThemeId } from '../themes'

/*
 * Counts what visitors do, never what they say. The types below are the whole list of what can be
 * sent: no search text, no title, no written answer and nothing that the AI wrote. A new event needs
 * a line here, and public/privacy.html has to stay true.
 *
 * Events go to PostHog's public endpoint. Its own script would weigh 120 KB and could record more.
 * Without `VITE_POSTHOG_KEY` nothing is sent.
 */
type Events = {
  visit: Record<string, never>
  quiz_start: { theme: ThemeId }
  question_done: { theme: ThemeId; question: string; step: number; skipped: boolean }
  /** Somebody gave up on the search and kept what they had typed. */
  search_missed: { kind: string; had_results: boolean }
  search_error: { kind: string; code: string }
  analysis_start: { theme: ThemeId }
  analysis_done: { theme: ThemeId; seconds: number; by: 'ai' | 'rules'; reason: string }
  analysis_failed: { theme: ThemeId; seconds: number }
  picks_done: { theme: ThemeId; count: number }
  pick_click: { theme: ThemeId; position: number }
  share_open: { theme: ThemeId }
  share_done: { theme: ThemeId }
  card_save: { theme: ThemeId }
  text_copy: { theme: ThemeId }
  other_theme: { to: ThemeId }
}

const KEY = import.meta.env.VITE_POSTHOG_KEY
const HOST = import.meta.env.VITE_POSTHOG_HOST || 'https://eu.i.posthog.com'
const VISIT_KEY = 'taste-report:visit'
const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'] as const

const APPS = {
  instagram: /Instagram/i,
  threads: /Barcelona/i,
  kakaotalk: /KAKAOTALK/i,
  facebook: /FBA[NV]/,
  naver: /NAVER\(/,
  line: /\bLine\//,
}

/** The app whose built-in browser shows the page. Those browsers often refuse downloads. */
export function inAppBrowser(userAgent = navigator.userAgent): string | null {
  return Object.entries(APPS).find(([, pattern]) => pattern.test(userAgent))?.[0] ?? null
}

/** Where a link was placed. Anything longer than a tag of ours is not one. */
export function campaignOf(search: string): Record<string, string> {
  const params = new URLSearchParams(search)
  return Object.fromEntries(
    UTM.flatMap((name) => {
      const value = params.get(name)
      return value && /^[\w.-]{1,60}$/.test(value) ? [[name, value]] : []
    }),
  )
}

const asksNotToBeCounted = () =>
  navigator.doNotTrack === '1' ||
  (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true

type Visit = { id: string; campaign: Record<string, string> }
let visit: Visit | undefined

/** One number for one tab. It disappears with the tab, so nobody is recognised on another day. */
function openVisit(): { visit: Visit; isNew: boolean } {
  if (visit) return { visit, isNew: false }
  try {
    const saved = window.sessionStorage.getItem(VISIT_KEY)
    if (saved) {
      visit = JSON.parse(saved) as Visit
      return { visit, isNew: false }
    }
  } catch {
    // Storage can be blocked. A reload then counts as another visit.
  }
  visit = { id: crypto.randomUUID(), campaign: campaignOf(window.location.search) }
  try {
    window.sessionStorage.setItem(VISIT_KEY, JSON.stringify(visit))
  } catch {
    // Same as above.
  }
  return { visit, isNew: true }
}

/** Counting must never get in the way of the quiz, so nothing in here can throw. */
export function measure<Name extends keyof Events>(event: Name, details: Events[Name]) {
  if (!KEY) return
  try {
    if (asksNotToBeCounted()) return
    const current = openVisit()
    if (event === 'visit' && !current.isNew) return
    const body = {
      api_key: KEY,
      event,
      distinct_id: current.visit.id,
      timestamp: new Date().toISOString(),
      properties: {
        ...details,
        ...current.visit.campaign,
        in_app: inAppBrowser() ?? 'none',
        $process_person_profile: false,
        $geoip_disable: true,
      },
    }
    // `keepalive` lets the request finish when the visitor leaves through a link.
    fetch(`${HOST}/i/v0/e/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      keepalive: true,
    }).catch(() => undefined)
  } catch {
    // An old browser without `randomUUID`, for example.
  }
}
