/**
 * 届いた「間違いを知らせる」を読む。公開中のデータベースに wrangler でつなぐ。
 *
 *   bun scripts/reports.ts              届いているものを、解析と一緒に並べる
 *   bun scripts/reports.ts done <番号>  対応が済んだものを消す
 *
 * 後ろに付けた言葉は、そのまま wrangler に渡す(手元のデータなら -c dev/wrangler.jsonc --local)
 */
import { execFileSync } from 'node:child_process'
import { writeAnalysis } from '../src/shared/format'
import type { Analysis } from '../src/shared/types'

type Report = {
  id: number
  reading: number
  message: string
  created_at: number
  text: string
  model: string
  analysis: string
}

const args = process.argv.slice(2)
const split = args.findIndex((a) => a.startsWith('-'))
const [command, id] = split < 0 ? args : args.slice(0, split)
const extra = split < 0 ? ['--remote'] : args.slice(split)

function query<T>(sql: string): T[] {
  const options = ['d1', 'execute', 'yomisuji', '--json', '--command', sql, ...extra]
  const out = execFileSync('bunx', ['wrangler', ...options], { encoding: 'utf8' })
  const [first] = JSON.parse(out) as { results: T[] }[]
  return first?.results ?? []
}

if (command === 'done') {
  const gone = query(`DELETE FROM reports WHERE id = ${Number(id) || 0} RETURNING id`)
  console.log(gone.length > 0 ? `報告 ${id} を消した` : `報告 ${id} はない`)
} else {
  const reports = query<Report>(
    `SELECT r.id, r.reading, r.message, r.created_at, a.text, a.model, a.analysis
     FROM reports r JOIN analyses a ON a.id = r.analysis_id ORDER BY r.id`,
  )
  for (const r of reports) {
    const { tokens, ...analysis } = JSON.parse(r.analysis) as Analysis
    const day = new Date(r.created_at).toLocaleDateString('ja-JP')
    // data/gold/others.txt に足して直せるように、同じ形で出す
    console.log(`報告 ${r.id}(${day}、読み ${r.reading + 1}、${r.model})
${r.message}

## R-${r.id}
${r.text}

${writeAnalysis(tokens, analysis, { style: 'nested' })}
`)
  }
  console.log(`${reports.length} 件`)
}
