/** 離れた語どうしの関係。括弧の並びと、語の形から決まる */
import { COMPARATIVE } from './defaults'
import { keyOf } from './tokenize'
import { childrenOf, verbGroups, wordIndexes } from './tree'
import type { Bracket, Link, Token } from './types'

type Range = [number, number]
type Span = { from: number; to: number }
const rangeOf = (b: Span): Range => [b.from, b.to]

export function findLinks(tokens: readonly Token[], brackets: readonly Bracket[]): Link[] {
  const links: Link[] = []
  const keyAt = (i: number): string => keyOf(tokens[i]?.text ?? '')
  const keys = (b: Span): string => wordIndexes(tokens, b.from, b.to).map(keyAt).join(' ')
  const lastBefore = (i: number, words: RegExp): number | undefined =>
    wordIndexes(tokens, 0, i - 1).findLast((n) => words.test(keyAt(n)))
  const add = (type: Link['type'], ...parts: (Span | number | undefined)[]) => {
    const found = parts.flatMap((p): Range[] =>
      p === undefined ? [] : [typeof p === 'number' ? [p, p] : rangeOf(p)],
    )
    if (found.length === parts.length && found.length > 1)
      links.push({ type, parts: found.sort((a, b) => a[0] - b[0]) })
  }

  for (const parent of [null, ...brackets.map((b) => b.id)]) {
    const level = childrenOf(brackets, parent)
    for (const { parts } of verbGroups(tokens, level)) add('離れた動詞', ...parts)

    for (const role of ['S', 'O']) {
      const it = level.find((b) => b.role === role && keys(b) === 'it')
      const real = level.find((b) => b.role === role && it && b.from > it.from && NAMED.has(b.kind))
      if (it && real) add('形式主語・形式目的語', it, real)
    }

    const joints = level.filter((b) => b.role === 'つなぎ')
    const first = joints[0]
    const second = joints.find((b) => first && b.from > first.from)
    if (first && second) {
      if (/^it \S+/.test(keys(first))) add('強調構文の枠', first, second)
      else if (PAIRED.test(keys(first))) add('組になる語', first, second)
    }

    // The + 比較級, the + 比較級
    const compared = level
      .flatMap((b) => [b, ...childrenOf(brackets, b.id)])
      .filter((b) => {
        const [the, word] = keys(b).split(' ')
        return the === 'the' && COMPARATIVE.test(word ?? '') && b.kind !== '副詞節'
      })
    if (compared.length === 2) add('組になる語', ...compared)
  }

  for (const b of brackets.filter((x) => x.role === 'M')) {
    const [head = ''] = keys(b).split(' ')
    const joint = childrenOf(brackets, b.id).find((x) => x.role === 'つなぎ')
    const degree = typeof b.target === 'number' ? b.target : -1
    if (b.kind === '不定詞句') {
      if (/^(?:too|enough)$/.test(keyAt(degree)))
        add(
          '組になる語',
          degree,
          wordIndexes(tokens, b.from, b.to).find((i) => keyAt(i) === 'to'),
        )
    } else if (head === 'that') {
      if (/^(?:so|such)$/.test(keyAt(degree))) add('組になる語', degree, joint)
    } else if (/^(?:than|when|before)$/.test(head) && joint) {
      const negative = brackets.find((x) => x.to < b.from && NEGATIVE.test(keys(x)))
      const inside = lastBefore(b.from, /^(?:hardly|scarcely|barely)$/)
      if (negative && (head === 'than') === /^no sooner/.test(keys(negative)))
        add('組になる語', negative, joint)
      else if (inside !== undefined && head !== 'than') add('組になる語', inside, joint)
    } else if (head === 'as') {
      const as = lastBefore(b.from, /^(?:as|so)$/)
      if (as !== undefined && as === degree - 1) add('組になる語', as, joint ?? b.from)
    }
  }
  return links.sort((a, b) => (a.parts[0]?.[0] ?? 0) - (b.parts[0]?.[0] ?? 0))
}

/** 形式主語・形式目的語の it が指すもの */
const NAMED: ReadonlySet<Bracket['kind']> = new Set(['不定詞句', '名詞節', '動名詞句'])
/** 2 つ目のつなぎと組になる語 */
const PAIRED = /^(?:both|either|neither|not|not (?:only|just|merely|simply))$/
/** 文頭に出て、すぐあとのことを言う than や when と組になる語 */
const NEGATIVE = /^(?:no sooner|hardly|scarcely|barely)$/
