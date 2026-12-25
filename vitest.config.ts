import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'shared', include: ['test/shared/**/*.test.ts'], environment: 'node' } },
      {
        plugins: [
          cloudflareTest({ remoteBindings: false, wrangler: { configPath: './wrangler.jsonc' } }),
        ],
        test: { name: 'server', include: ['test/server/**/*.test.ts'] },
      },
    ],
  },
})
