/**
 * 採点用の正解を扱う道具。
 *
 *   bun scripts/gold.ts rules             正解を作る人に渡す規則を出す
 *   bun scripts/gold.ts check <ファイル>   正解が形と検査を満たすかを調べる
 */
import { readFileSync } from 'node:fs'
import { ANNOTATION_GUIDE } from '../src/server/prompt'
import { checkAnalysis } from '../src/shared/check'
import { type Entry, readCorpus } from '../src/shared/corpus'
import { joinTokens, tokenize } from '../src/shared/tokenize'
import type { Issue } from '../src/shared/types'

/** 採点用の文。番号と英文 */
export const sentences = (): Map<string, string> =>
  new Map(
    readFileSync('data/gold/sentences.tsv', 'utf8')
      .trim()
      .split('\n')
      .map((line) => line.split('\t') as [string, string]),
  )

/** 正解には語の意味を書かないので、意味がないことは数えない */
export function goldIssues(e: Entry): Issue[] {
  const { tokens, readings, why } = e
  const found = checkAnalysis({ version: '', tokens, readings, why })
  return [...e.issues, ...found.filter((i) => !i.message.endsWith('に意味がない'))]
}

function check(file: string): boolean {
  const all = sentences()
  const entries = readCorpus(readFileSync(file, 'utf8'))
  let bad = 0
  const report = (id: string, message: string) => {
    bad++
    console.log(`${id}: ${message}`)
  }
  for (const e of entries) {
    const sentence = all.get(e.id)
    if (sentence === undefined) report(e.id, '採点用の文にない番号')
    else if (joinTokens(tokenize(sentence)) !== joinTokens(e.tokens))
      report(e.id, `英文が違う: ${e.sentence}`)
    for (const i of goldIssues(e)) report(e.id, `検査 ${i.check}: ${i.message}`)
    if (e.readings.length > 1 && !e.why) report(e.id, '読みが 2 つあるのに、理由(? の行)がない')
  }
  const missing = [...all.keys()].filter((id) => !entries.some((e) => e.id === id))
  console.log(`${entries.length} 文、問題 ${bad} 件、まだない文 ${missing.length} 件`)
  if (missing.length > 0 && missing.length < 40) console.log(`まだない: ${missing.join(' ')}`)
  return bad === 0 && missing.length === 0
}

if (import.meta.main) {
  const [command, file = ''] = process.argv.slice(2)
  if (command === 'rules') console.log(ANNOTATION_GUIDE)
  else if (command === 'check') process.exitCode = check(file) ? 0 : 1
  else console.log('使い方: bun scripts/gold.ts rules | check <ファイル>')
}
