import { defineConfig } from '@playwright/test'

const DIAGRAM = 'http://localhost:5199'
const SITE = 'http://localhost:8788'
const DATA = 'dev/.wrangler/e2e'
const phone = { isMobile: true, hasTouch: true }

/** 同じテストを、スマホの横と縦、PC の大きさで動かす。diagram は図だけ、site はサイト全体 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  use: {
    reducedMotion: 'reduce',
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    trace: 'off',
  },
  projects: [
    { name: 'landscape', use: { ...phone, viewport: { width: 667, height: 375 } } },
    { name: 'portrait', use: { ...phone, viewport: { width: 375, height: 667 } } },
    { name: 'pc', use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: [
    {
      command: 'bunx vite --port 5199 --strictPort',
      url: `${DIAGRAM}/e2e/diagram.html`,
      reuseExistingServer: !process.env.CI,
    },
    {
      // 保存先を毎回空にして、モデルの代わりに正しい解析を速く返すサーバーで動かす
      command: [
        `rm -rf ${DATA}`,
        'bunx vite build',
        `bunx wrangler d1 migrations apply yomisuji --local -c dev/wrangler.jsonc --persist-to ${DATA}`,
        `bunx wrangler dev -c dev/wrangler.jsonc --port 8788 --persist-to ${DATA} --var SPEED:1500`,
      ].join(' && '),
      url: SITE,
      timeout: 60_000,
    },
  ],
})
