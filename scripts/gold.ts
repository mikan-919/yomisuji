/**
 * 採点用の正解を扱う道具。
 *
 *   bun scripts/gold.ts rules          正解を作る人に渡す規則を出す
 *   bun scripts/gold.ts diff <A> <B>   2 つの正解の食い違いを並べる
 */
import { readFileSync } from 'node:fs'
import { ANNOTATION_GUIDE } from '../src/server/prompt'
import { type Entry, readCorpus } from '../src/shared/corpus'
import { differences } from './compare'

const read = (file: string): Entry[] => readCorpus(readFileSync(file, 'utf8'))

/** 採点用の 150 文 */
export const gold = (): Entry[] => [
  ...read('data/gold/patterns.txt'),
  ...read('data/gold/others.txt'),
]

/** 食い違った文だけを、違うところと並べて出す */
function diff(fileA: string, fileB: string) {
  const other = new Map(read(fileB).map((e) => [e.id, e]))
  const counts = new Map<string, number>()
  const count = (what: string) => counts.set(what, (counts.get(what) ?? 0) + 1)
  let same = 0
  for (const a of read(fileA)) {
    const b = other.get(a.id)
    if (!b) continue
    const lines: string[] = []
    if (a.readings.length !== b.readings.length) {
      lines.push(`読みの数: ${a.readings.length} | ${b.readings.length}`)
      count('読みの数')
    }
    a.readings.forEach((r, n) => {
      const against = b.readings[n]
      if (!against) return
      for (const d of differences(a.tokens, r, against)) {
        lines.push(`${n > 0 ? '(読み 2) ' : ''}${d.what} [${d.where}] ${d.left} | ${d.right}`)
        count(d.what)
      }
    })
    if (lines.length === 0) same++
    else console.log(`\n${a.id} ${a.sentence}\n${lines.map((l) => `  ${l}`).join('\n')}`)
  }
  console.log(`\n同じ ${same} 文。違い: ${[...counts].map(([k, v]) => `${k} ${v}`).join('、')}`)
}

if (import.meta.main) {
  const [command, a = '', b = ''] = process.argv.slice(2)
  if (command === 'rules') console.log(ANNOTATION_GUIDE)
  else if (command === 'diff') diff(a, b)
  else console.log('使い方: bun scripts/gold.ts rules | diff <A> <B>')
}
