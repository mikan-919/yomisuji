import { AnalysisReader } from './format'
import { tokenize } from './tokenize'
import type { Issue, Reading, Token } from './types'

/** data/ の文の 1 つ。見出し(## 番号)、英文、空行、モデルと同じ形の解析、の順に並ぶ */
export type Entry = {
  id: string
  sentence: string
  tokens: Token[]
  readings: Reading[]
  why: string | null
  /** 読めなかった行 */
  issues: Issue[]
  /** 解析の部分をそのまま */
  body: string
}

/** 見出しで区切られたファイルを読む。最初の見出しより前は説明とみなす */
export function readCorpus(file: string): Entry[] {
  return file
    .split(/^## /m)
    .slice(1)
    .map((block) => {
      const [id = '', sentence = '', ...rest] = block.split('\n').map((s) => s.trim())
      const tokens = tokenize(sentence)
      const reader = new AnalysisReader(tokens)
      for (const line of rest) reader.push(line)
      reader.finish()
      const { readings, why, issues } = reader
      return { id, sentence, tokens, readings, why, issues, body: rest.join('\n').trim() }
    })
}
