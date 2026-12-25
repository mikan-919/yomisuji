/**
 * Workers AI を REST API で呼ぶ。本番と同じコードで試せるように、env.AI と同じ形にする。
 * 鍵は CLOUDFLARE_API_TOKEN に入れる。クラウドの環境では、Network secrets の鍵が自動で付く
 */
import type { Runner } from '../src/server/ask'

const API = 'https://api.cloudflare.com/client/v4'

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const key = process.env.CLOUDFLARE_API_TOKEN
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(key && { authorization: `Bearer ${key}` }),
      ...init.headers,
    },
  })
  if (response.ok) return response
  throw new Error(`${response.status} ${await response.text()}`)
}

async function accountId(): Promise<string> {
  const known = process.env.CLOUDFLARE_ACCOUNT_ID
  if (known) return known
  const { result } = (await (await call('/accounts')).json()) as { result: { id: string }[] }
  if (!result[0]) throw new Error('アカウントの番号が分からない。CLOUDFLARE_ACCOUNT_ID に入れる')
  return result[0].id
}

export async function restRunner(): Promise<Runner> {
  const account = await accountId()
  return {
    async run(model, input, { signal, extraHeaders } = {}) {
      const response = await call(`/accounts/${account}/ai/run/${model}`, {
        method: 'POST',
        body: JSON.stringify(input),
        ...(extraHeaders && { headers: extraHeaders }),
        ...(signal && { signal }),
      })
      return response.body
    },
  }
}
