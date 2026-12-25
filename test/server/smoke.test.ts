import { env, exports } from 'cloudflare:workers'
import { expect, it } from 'vitest'

it('health', async () => {
  const r = await exports.default.fetch('https://example.com/api/health')
  expect(await r.json()).toEqual({ ok: true })
  const x = await env.DB.prepare('select 1 as a').first()
  expect(x).toEqual({ a: 1 })
})
