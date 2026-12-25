import { defineConfig } from '@playwright/test'

const url = 'http://localhost:5199'
const phone = { isMobile: true, hasTouch: true }

/** 図のテスト(e2e/)。同じテストを、スマホの横と縦、PC の大きさで動かす */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  use: { baseURL: url, reducedMotion: 'reduce', trace: 'off' },
  projects: [
    { name: 'landscape', use: { ...phone, viewport: { width: 667, height: 375 } } },
    { name: 'portrait', use: { ...phone, viewport: { width: 375, height: 667 } } },
    { name: 'pc', use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: 'bunx vite --port 5199 --strictPort',
    url: `${url}/e2e/diagram.html`,
    reuseExistingServer: !process.env.CI,
  },
})
