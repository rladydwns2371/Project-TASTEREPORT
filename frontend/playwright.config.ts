import { defineConfig, devices } from '@playwright/test'

const URL = 'http://localhost:5180'
const SITE = 'node_modules/.cache/e2e-site'
const VITE = 'node node_modules/vite/bin/vite.js'
const OPTIONS = `--configLoader native --outDir ${SITE}`

/**
 * Tests the production build in the installed Chrome. On the development server React runs every
 * effect twice, which can hide a mistake that visitors would meet. `e2e/fakeApi.ts` answers for the
 * server, so no backend is needed.
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  outputDir: 'node_modules/.cache/e2e',
  fullyParallel: true,
  workers: 4,
  reporter: 'list',
  use: { baseURL: URL, channel: 'chrome', locale: 'ko-KR' },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'] },
    { name: 'phone', use: devices['Pixel 7'] },
  ],
  webServer: {
    command: `${VITE} build ${OPTIONS} --emptyOutDir --logLevel warn && ${VITE} preview ${OPTIONS} --port 5180 --strictPort`,
    // Counted visits go to an address of the test server, never to PostHog.
    env: { VITE_API_BASE_URL: '/api', VITE_POSTHOG_KEY: 'phc_test', VITE_POSTHOG_HOST: '/measured' },
    url: URL,
  },
})
