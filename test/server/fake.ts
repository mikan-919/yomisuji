import { applyD1Migrations, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import worker from '../../src/server'
import type { AnalyzeEvent, NoteEvent } from '../../src/shared/events'

/** 決まった答えを順に返す、偽の言語モデル。Error を渡すと、呼び出しが失敗する */
export function fakeAi(...answers: (string | Error)[]) {
  const calls: { model: string; user: string }[] = []
  const run = async (model: string, input: Record<string, unknown>) => {
    const messages = input.messages as { content: string }[]
    calls.push({ model, user: messages.at(-1)?.content ?? '' })
    const answer = answers.shift()
    if (answer === undefined) throw new Error('答えが足りない')
    if (answer instanceof Error) throw answer
    return sse(answer)
  }
  return { run, calls }
}

/**
 * 答えを数文字ずつに切って、SSE の形で流す。行や文字の途中でも切れるようにする。
 * 使った量は、指示を読んだ分の 60 が最初に、続きが届くたびに少しずつ、合計の 80 が最後に届く
 */
function sse(answer: string): ReadableStream<Uint8Array> {
  const parts = answer.match(/[\s\S]{1,7}/g) ?? []
  const events = [
    { choices: [{ delta: { role: 'assistant', content: '' } }], usage: { neurons: 60 } },
    ...parts.map((content) => ({
      choices: [{ delta: { content } }],
      usage: { neurons: 20 / parts.length },
    })),
    { response: '', usage: { neurons: 80 } },
  ]
  const text = `${events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('')}data: [DONE]\n\n`
  const bytes = new TextEncoder().encode(text)
  let at = 0
  return new ReadableStream({
    pull(controller) {
      if (at >= bytes.length) return controller.close()
      controller.enqueue(bytes.slice(at, at + 101))
      at += 101
    },
  })
}

const page = '<!doctype html><html><head><title>読み筋</title></head><body></body></html>'
const ASSETS = {
  fetch: async () => new Response(page, { headers: { 'content-type': 'text/html' } }),
}

export const migrate = () =>
  applyD1Migrations(env.DB, (env as unknown as { MIGRATIONS: never }).MIGRATIONS)

/** サーバーに 1 回送る。waitUntil に渡した処理が終わるまで待つ */
export async function call(
  ai: unknown,
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<Response> {
  const ctx = createExecutionContext()
  const request = new Request<unknown, IncomingRequestCfProperties>(`https://example.com${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: {
      'content-type': 'application/json',
      'cf-connecting-ip': '192.0.2.1',
      'x-device': 'device-0000000000000001',
      ...init.headers,
    },
    body: init.body === undefined ? null : JSON.stringify(init.body),
  })
  const response = await worker.fetch(request, { ...env, AI: ai, ASSETS } as unknown as Env, ctx)
  const body = await response.arrayBuffer()
  await waitOnExecutionContext(ctx)
  return new Response(body, response)
}

export const eventsOf = async <E = AnalyzeEvent | NoteEvent>(response: Response): Promise<E[]> =>
  new TextDecoder()
    .decode(await response.arrayBuffer())
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as E)

export const analyze = async (ai: unknown, text: string, headers?: Record<string, string>) =>
  eventsOf<AnalyzeEvent>(
    await call(ai, '/api/analyze', { body: { text }, ...(headers && { headers }) }),
  )
