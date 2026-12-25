import type { AnalyzeEvent } from '../shared/events'
import { joinTokens } from '../shared/tokenize'

/**
 * 共有された結果のページ。いつもの画面に、解析結果を埋め込んで返す。
 * 検索結果に出ないように noindex を付ける
 */
export function sharePage(
  page: Response,
  shared: Extract<AnalyzeEvent, { type: 'saved' | 'error' }>,
): Response {
  const found = shared.type === 'saved'
  const title = found ? `${joinTokens(shared.analysis.tokens)} — 読み筋` : '読み筋'
  // </script> で閉じられないように、< を書き換える
  const json = JSON.stringify(shared).replace(/</g, '\\u003c')
  const headers = new Headers(page.headers)
  headers.set('x-robots-tag', 'noindex')
  headers.set('cache-control', 'no-store')
  headers.delete('etag')
  return new HTMLRewriter()
    .on('title', {
      element: (e) => {
        e.setInnerContent(title)
      },
    })
    .on('meta[property="og:title"]', {
      element: (e) => {
        e.setAttribute('content', title)
      },
    })
    .on('head', {
      element: (e) => {
        e.append('<meta name="robots" content="noindex">', { html: true })
        e.append(`<script type="application/json" id="shared">${json}</script>`, { html: true })
      },
    })
    .transform(new Response(page.body, { status: found ? 200 : 404, headers }))
}
