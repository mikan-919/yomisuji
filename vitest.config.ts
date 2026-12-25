import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig, type Plugin } from 'vitest/config'

/** Workers と同じように、.txt を文字列として読み込む */
const text: Plugin = {
  name: 'text',
  enforce: 'pre',
  transform: (code, id) =>
    id.endsWith('.txt') ? `export default ${JSON.stringify(code)}` : undefined,
}

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [text],
        test: { name: 'shared', include: ['test/shared/**/*.test.ts'], environment: 'node' },
      },
      {
        plugins: [
          text,
          cloudflareTest(async () => ({
            remoteBindings: false,
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: { bindings: { MIGRATIONS: await readD1Migrations('./migrations') } },
          })),
        ],
        test: { name: 'server', include: ['test/server/**/*.test.ts'] },
      },
    ],
  },
})
