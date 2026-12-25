import type { AnalyzeEvent, ErrorEvent, NoteEvent } from '../shared/events'
import { deviceId } from './storage'

const FAILED: ErrorEvent = { type: 'error', code: 'failed' }

const send = (method: string, path: string, body?: unknown, headers?: Record<string, string>) =>
  fetch(path, {
    method,
    headers: { 'content-type': 'application/json', 'x-device': deviceId(), ...headers },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  })

/**
 * 1 行に 1 つの JSON を、届いた分ずつまとめて渡す。
 * 通信が途中で切れたら、最後に失敗の出来事を足す
 */
async function stream<E extends { type: string }>(
  request: Promise<Response>,
  signal: AbortSignal,
  receive: (events: (E | ErrorEvent)[]) => void,
): Promise<void> {
  let ended = false
  const pass = (lines: string[]) => {
    const events = lines.filter((l) => l !== '').map((l) => JSON.parse(l) as E | ErrorEvent)
    ended ||= events.some((e) => e.type === 'done' || e.type === 'saved' || e.type === 'error')
    if (events.length > 0 && !signal.aborted) receive(events)
  }
  try {
    const response = await request
    const reader = response.body?.getReader()
    const decoder = new TextDecoder()
    let rest = ''
    while (reader && !signal.aborted) {
      const { done, value } = await reader.read()
      const lines = (rest + decoder.decode(value, { stream: !done })).split('\n')
      rest = lines.pop() ?? ''
      pass(lines)
      if (done) break
    }
    if (signal.aborted) reader?.cancel().catch(() => {})
    else pass([rest])
  } catch (error) {
    if (!signal.aborted) console.error(error)
  }
  if (!ended && !signal.aborted) receive([FAILED])
}

export const analyze = (
  text: string,
  signal: AbortSignal,
  receive: (events: AnalyzeEvent[]) => void,
) => stream<AnalyzeEvent>(send('POST', '/api/analyze', { text }), signal, receive)

export const explain = (id: string, signal: AbortSignal, receive: (events: NoteEvent[]) => void) =>
  stream<NoteEvent>(send('GET', `/api/notes/${id}`), signal, receive)

/** 結果か、失敗の理由を返す */
async function ask<T>(request: Promise<Response>): Promise<T | ErrorEvent> {
  try {
    const response = await request
    return (await response.json()) as T | ErrorEvent
  } catch {
    return FAILED
  }
}

export const isError = (x: unknown): x is ErrorEvent =>
  typeof x === 'object' && x !== null && 'type' in x && x.type === 'error'

export const share = (id: string) =>
  ask<{ id: string; key: string }>(send('POST', '/api/shares', { id }))

export const unshare = (id: string, key: string) =>
  ask<{ ok: true }>(send('DELETE', `/api/shares/${id}`, undefined, { 'x-share-key': key }))

export const report = (id: string, reading: number, message: string) =>
  ask<{ ok: true }>(send('POST', '/api/reports', { id, reading, message }))
