/** 2 つの解析の違いを数える。正解どうしの突き合わせと、モデルの採点に使う */
import { roleMark, targetText, textOf } from '../src/shared/describe'
import { wordIndexes } from '../src/shared/tree'
import type { Bracket, Link, Reading, Token } from '../src/shared/types'

/** left は 1 つ目だけ、right は 2 つ目だけにあるもの */
export type Difference = { what: string; where: string; left: string; right: string }

/** 端の句読点を除いた範囲。[the town,] と [the town] を同じとみなす */
export function rangeOf(tokens: readonly Token[], { from, to }: { from: number; to: number }) {
  const words = wordIndexes(tokens, from, to)
  return `${words[0] ?? from}-${words.at(-1) ?? to}`
}

/** 範囲ごとの括弧。同じ範囲に重なるときは、外側から */
function bySpan(tokens: readonly Token[], r: Reading): Map<string, Bracket[]> {
  const out = new Map<string, Bracket[]>()
  for (const b of [...r.brackets].sort((a, b) => a.id - b.id)) {
    const key = rangeOf(tokens, b)
    out.set(key, [...(out.get(key) ?? []), b])
  }
  return out
}

/** 同じ動詞のまとまりの中の語にかかっていれば、同じかかり先とみなす */
export function sameTarget(a: Bracket['target'], b: Bracket['target'], r: Reading): boolean {
  if (a === b) return true
  if (typeof a !== 'number' || typeof b !== 'number') return false
  return r.brackets.some(
    (v) => v.role === 'V' && v.from <= Math.min(a, b) && Math.max(a, b) <= v.to,
  )
}

const linkText = (tokens: readonly Token[], l: Link): string =>
  `${l.type} ${[...l.parts]
    .sort((a, b) => a[0] - b[0])
    .map(([from, to]) => textOf(tokens, from, to))
    .join(' … ')}`

export function differences(tokens: readonly Token[], a: Reading, b: Reading): Difference[] {
  const out: Difference[] = []
  const left = bySpan(tokens, a)
  const right = bySpan(tokens, b)
  const show = (r: Reading, x: Bracket) =>
    [roleMark(r, x), x.kind, x.func, x.sense].filter((s) => s).join(' ')

  for (const span of new Set([...left.keys(), ...right.keys()])) {
    const l = left.get(span) ?? []
    const r = right.get(span) ?? []
    for (let n = 0; n < Math.max(l.length, r.length); n++) {
      const [x, y] = [l[n], r[n]]
      const some = (x ?? y) as Bracket
      const where = textOf(tokens, some.from, some.to)
      if (!x || !y) {
        const text = x ? show(a, x) : show(b, some)
        out.push({ what: '括弧', where, left: x ? text : '-', right: x ? '-' : text })
        continue
      }
      const add = (what: string, l: unknown, r: unknown) =>
        out.push({ what, where, left: String(l ?? '-'), right: String(r ?? '-') })
      if (x.kind !== y.kind) add('種類', x.kind, y.kind)
      if (x.role !== y.role) add('役割', x.role, y.role)
      if (x.func !== y.func) add('働き', x.func, y.func)
      if (!sameTarget(x.target, y.target, a)) {
        const name = (r: Reading, t: Bracket['target']) =>
          t === null ? '-' : `${targetText(tokens, r, t)}${t === '主節' ? '' : `(${t})`}`
        add('かかり先', name(a, x.target), name(b, y.target))
      }
      if (x.sense !== y.sense) add(x.role === 'V' ? '時制' : '意味', x.sense, y.sense)
      if (x.pattern !== y.pattern) add('文型', x.pattern, y.pattern)
      if (x.objectAt !== y.objectAt) add('外の目的語', x.objectAt, y.objectAt)
    }
  }

  const compareSets = (what: string, l: string[], r: string[]) => {
    for (const x of l) if (!r.includes(x)) out.push({ what, where: x, left: 'あり', right: '-' })
    for (const x of r) if (!l.includes(x)) out.push({ what, where: x, left: '-', right: 'あり' })
  }
  compareSets(
    'つながり',
    a.links.map((x) => linkText(tokens, x)),
    b.links.map((x) => linkText(tokens, x)),
  )
  compareSets(
    '典型構文',
    a.hits.filter((h) => h.id !== '熟語').map((h) => h.id),
    b.hits.filter((h) => h.id !== '熟語').map((h) => h.id),
  )
  return out
}
