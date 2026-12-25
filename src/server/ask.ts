import type { Model, Tokens } from './models'

export type Message = { role: 'system' | 'user'; content: string }

/** quota は今日の無料枠を使い切ったとき、busy はモデルが混んでいるとき */
export class ModelError extends Error {
  constructor(
    readonly reason: 'quota' | 'busy' | 'failed',
    message: string,
  ) {
    super(message)
  }
}

/** 使う機能だけを書いた、Workers AI の型。試験では REST API で同じ形を作る */
export type Runner = {
  run(
    model: string,
    input: Record<string, unknown>,
    options?: { signal?: AbortSignal; extraHeaders?: Record<string, string> },
  ): Promise<unknown>
}

type Chunk = {
  response?: string
  choices?: { delta?: { content?: string | null } }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null
}

/** 使ったトークンの数が返らなかったときに、文字の数から見積もる。日本語と英語が混ざった文での実測 */
const CHARS_PER_TOKEN = 3

/**
 * モデルに聞いて、答えを 1 行ずつ返す。途中で読むのをやめると、モデルも止まる。
 * 終わるか途中でやめたときに、使ったトークンの数を tokens に入れる
 */
export async function* ask(
  ai: Runner,
  model: Model,
  messages: Message[],
  tokens: Tokens,
): AsyncGenerator<string> {
  tokens.input += Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / CHARS_PER_TOKEN)
  const guess = { ...tokens }
  let line = ''
  try {
    const answer = await ai.run(
      model.id,
      {
        messages,
        stream: true,
        stream_options: { include_usage: true },
        temperature: 0,
        max_completion_tokens: 6_000,
        ...model.options,
      },
      // 同じ指示を続けて使うので、同じ機械に送ると、指示を読み直す時間が省ける
      { extraHeaders: { 'x-session-affinity': 'yomisuji' } },
    )
    for await (const chunk of readEvents(answer as ReadableStream<Uint8Array>)) {
      if (chunk.usage) {
        tokens.input = guess.input = chunk.usage.prompt_tokens ?? guess.input
        tokens.output = chunk.usage.completion_tokens ?? tokens.output
      }
      const text = textOf(chunk)
      if (text === '') continue
      line += text
      if (!chunk.usage) tokens.output += text.length / CHARS_PER_TOKEN
      for (let at = line.indexOf('\n'); at >= 0; at = line.indexOf('\n')) {
        yield line.slice(0, at)
        line = line.slice(at + 1)
      }
    }
  } catch (error) {
    throw error instanceof ModelError ? error : new ModelError(reasonOf(error), String(error))
  }
  if (line !== '') yield line
}

/** モデルによって、OpenAI と同じ形か、response だけの形で届く */
export const textOf = (chunk: Chunk): string =>
  chunk.choices?.[0]?.delta?.content ?? chunk.response ?? ''

/** SSE の data: の行を JSON として読む */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<Chunk> {
  const decoder = new TextDecoder()
  let rest = ''
  for await (const bytes of body) {
    const rows = (rest + decoder.decode(bytes, { stream: true })).split('\n')
    rest = rows.pop() ?? ''
    for (const row of rows) {
      const data = row.startsWith('data:') ? row.slice(5).trim() : ''
      if (data !== '' && data !== '[DONE]') yield JSON.parse(data) as Chunk
    }
  }
}

/** https://developers.cloudflare.com/workers-ai/platform/errors/ の番号と文で見分ける */
function reasonOf(error: unknown): ModelError['reason'] {
  const text = String(error)
  if (/\b(?:3036|4006)\b|daily free allocation/i.test(text)) return 'quota'
  if (/\b(?:3040|3007|3008)\b|capacity|timeout|timed out/i.test(text)) return 'busy'
  return 'failed'
}
