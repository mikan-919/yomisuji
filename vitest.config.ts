import { readFileSync } from 'node:fs'
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig, type Plugin } from 'vitest/config'

/** Workers と同じように、.txt を文字列として読み込む */
const text: Plugin = {
  name: 'text',
  enforce: 'pre',
  load: (id) =>
    id.endsWith('.txt') ? `export default ${JSON.stringify(readFileSync(id, 'utf8'))}` : undefined,
}

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [text],
        test: {
          name: 'unit',
          include: ['test/{shared,client,scripts}/**/*.test.ts'],
          environment: 'node',
        },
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
