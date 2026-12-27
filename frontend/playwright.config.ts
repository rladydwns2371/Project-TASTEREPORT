import { defineConfig, devices } from '@playwright/test'

const URL = 'http://localhost:5180'

/** Uses the installed Chrome. `e2e/fakeApi.ts` answers for the server, so no backend is needed. */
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
    command: 'node node_modules/vite/bin/vite.js --configLoader native --port 5180 --strictPort',
    url: URL,
    reuseExistingServer: true,
  },
})
