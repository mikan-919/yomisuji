import { type Read, readAnalysis } from './format'
import { tokenize } from './tokenize'
import type { Token } from './types'

/** data/ の文の 1 つ。見出し(## 番号)、英文、空行、解析、の順に並ぶ */
export type Entry = Read & {
  id: string
  sentence: string
  tokens: Token[]
  /** 解析の部分をそのまま */
  body: string
}

/** 見出しで区切られたファイルを読む。最初の見出しより前は説明とみなす */
export const readCorpus = (file: string): Entry[] =>
  file
    .split(/^## /m)
    .slice(1)
    .map((block) => {
      const [id = '', sentence = '', ...rest] = block.split('\n').map((s) => s.trim())
      const tokens = tokenize(sentence)
      const body = rest.join('\n').trim()
      return { id, sentence, tokens, body, ...readAnalysis(tokens, body) }
    })
