import type { ErrorEvent } from '../shared/events'

const HEADERS = {
  'content-type': 'application/x-ndjson; charset=utf-8',
  // no-transform がないと、圧縮のために途中でためられることがある
  'cache-control': 'no-store, no-transform',
}

const toLine = (event: unknown): string => `${JSON.stringify(event)}\n`

/** 1 つの出来事だけを返す */
export const single = (event: unknown, status = 200): Response =>
  new Response(toLine(event), { status, headers: HEADERS })

export const failure = (event: ErrorEvent): Response =>
  single(event, event.code.startsWith('limit_') ? 429 : event.code === 'gone' ? 404 : 400)

/** 出来事を届いた順に流す。画面が閉じられても、最後まで作って保存する */
export function streaming<E>(
  ctx: Pick<ExecutionContext, 'waitUntil'>,
  run: (send: (event: E) => void) => Promise<void>,
): Response {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
  const writer = writable.getWriter()
  const encoder = new TextEncoder()
  let open = true
  const send = (event: unknown) => {
    if (open) writer.write(encoder.encode(toLine(event))).catch(() => (open = false))
  }
  const work = run(send)
    .catch((error) => {
      console.error(error)
      send({ type: 'error', code: 'failed' } satisfies ErrorEvent)
    })
    .then(() => writer.close())
    .catch(() => {})
  ctx.waitUntil(work)
  return new Response(readable, { headers: HEADERS })
}
