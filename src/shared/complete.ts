/**
 * モデルの下書きを仕上げる。モデルに頼むのは、まとまりの範囲・種類・役割・意味だけで、
 * 括弧の並びから決まるもの(文型、助動詞のある時制、つながり、いつものかかり先)はコードが決める
 */
import { defaultFunc, defaultTarget } from './defaults'
import { type Kind, PASSIVE, SENTENCE_PATTERNS } from './grammar'
import { findLinks } from './links'
import { isPerson } from './people'
import { repair } from './repair'
import { keyOf } from './tokenize'
import {
  ancestorsOf,
  bracketById,
  childrenOf,
  countObjects,
  headOf,
  isCoordinated,
  type VerbGroup,
  verbGroups,
  wordIndexes,
} from './tree'
import type { Bracket, Link, Token } from './types'
import { imagined, isParticiple, tenseOf } from './verbs'

/** 括弧の形をそろえ、書かれていない値を足す。モデルが書いたかかり先は、決まりと合えば残す */
export function complete(
  tokens: readonly Token[],
  sketch: readonly Bracket[],
): { brackets: Bracket[]; links: Link[] } {
  const brackets = renumber(repair(tokens, sketch))
  // 外側から順に決める。内側の括弧の働きは、外側の括弧の値を使う
  for (const b of brackets)
    b.func ??= namesSubject(tokens, brackets, b) ? '名詞的' : defaultFunc(b, brackets)
  fillVerbs(tokens, brackets)
  for (const b of brackets) {
    if (b.role !== 'M' || !isPossible(tokens, brackets, b))
      b.target = defaultTarget(tokens, brackets, b)
  }
  fillImagined(tokens, brackets)
  return { brackets, links: findLinks(tokens, brackets) }
}

/** My dream is to travel. のように、「S = 〜すること」となる不定詞句 */
function namesSubject(tokens: readonly Token[], brackets: readonly Bracket[], b: Bracket): boolean {
  if (b.role !== 'C' || b.kind !== '不定詞句') return false
  const level = childrenOf(brackets, b.parent)
  const s = level.find((x) => x.role === 'S')
  const head = s && headOf(tokens, brackets, s)
  const isBe = level.some(
    (x) => x.role === 'V' && x.from === x.to && BE.test(tokens[x.from]?.text ?? ''),
  )
  return isBe && typeof head === 'number' && !isPerson(keyOf(tokens[head]?.text ?? ''))
}
const BE = /^(?:am|is|are|was|were|[’']s|[’']re)$/i

/** 外側の段から順に、左から番号を振り直す */
function renumber(brackets: Bracket[]): Bracket[] {
  const sorted = brackets
    .map((b) => ({ b, depth: ancestorsOf(brackets, b).length }))
    .sort((x, y) => x.depth - y.depth || x.b.from - y.b.from)
    .map(({ b }) => b)
  const ids = new Map(sorted.map((b, n) => [b.id, n + 1]))
  for (const b of sorted) {
    b.id = ids.get(b.id) ?? b.id
    b.parent = b.parent === null ? null : (ids.get(b.parent) ?? null)
  }
  return sorted
}

// ---------------------------------------------------------------------------
// 文型と時制
// ---------------------------------------------------------------------------

/** 離れた部分も合わせた、V の語 */
const wordsOf = (tokens: readonly Token[], { parts }: VerbGroup): string[] =>
  parts.flatMap((b) => tokens.slice(b.from, b.to + 1).map((t) => t.text))

function fillVerbs(tokens: readonly Token[], brackets: Bracket[]) {
  for (const b of brackets) if (b.kind === '動詞のまとまり' && b.role === 'V') b.pattern = null
  for (const parent of [undefined, ...brackets]) {
    if (parent && (parent.role === 'V' || isCoordinated(brackets, parent))) continue
    const level = childrenOf(brackets, parent?.id ?? null)
    const groups = verbGroups(tokens, level)
    for (const [n, group] of groups.entries()) {
      const { main, parts } = group
      const tense = tenseOf(wordsOf(tokens, group))
      if (isCommand(parent, level, main)) main.sense = '命令'
      else if (tense !== undefined) main.sense = tense
      else if (parent && !hasTense(parent, level))
        main.sense = parent.kind !== '不定詞句' && isPastParticiple(tokens, main) ? PASSIVE : null
      if (parent && hidesObject(tokens, brackets, parent, level)) {
        const noun = headOf(tokens, brackets, bracketById(brackets, parent.parent) ?? parent)
        // something I need to tell you の something は、need ではなく to tell の目的語
        const inner = level.find((b) => b.role === 'O' && b.kind === '不定詞句')
        const verb = inner && childrenOf(brackets, inner.id).find((b) => b.role === 'V')
        const holder = verb ?? main
        holder.objectAt ??= noun
      }
      const start = n === 0 ? 0 : (parts[0]?.from ?? main.from)
      const end = groups[n + 1]?.parts[0]?.from ?? Number.POSITIVE_INFINITY
      const mine = level.filter((b) => b.from >= start && b.from < end)
      const { o, c } = countObjects(tokens, mine, main)
      // 付加疑問(isn't it?)は、続きが省かれているので文型を付けない
      if (parent?.role !== '挿入')
        main.pattern = SENTENCE_PATTERNS.find((p) => p.o === o && p.c === c)?.n ?? null
      for (const b of parts) if (b !== main) b.sense = null
    }
  }
}

/** 「〜された」と読む分詞(Written in simple English、as planned) */
const isPastParticiple = (tokens: readonly Token[], v: Bracket): boolean => {
  const words = wordIndexes(tokens, v.from, v.to).map((i) => keyOf(tokens[i]?.text ?? ''))
  return words.some((w) => isParticiple(w)) && !words.some((w) => w.endsWith('ing') || w === 'to')
}

/** 中に骨組みがあるのに、時制のない形 */
const NON_FINITE: ReadonlySet<Kind> = new Set<Kind>(['不定詞句', '動名詞句', '分詞句', '分詞構文'])

/** 不定詞や分詞と、when driving のように S が省かれた副詞節には、時制がない */
const hasTense = (parent: Bracket, level: readonly Bracket[]): boolean =>
  !NON_FINITE.has(parent.kind) &&
  (parent.kind !== '副詞節' || level.some((b) => b.role === 'S' || b.kind === '主節'))

/** 主語がなく、動詞で始まる文 */
const isCommand = (parent: Bracket | undefined, level: readonly Bracket[], v: Bracket): boolean =>
  (!parent || parent.kind === '主節') &&
  !level.some((b) => b.role === 'S') &&
  level.every((b) => b.from >= v.from || b.role === 'M' || b.role === '挿入' || b.role === 'つなぎ')

/** 関係詞が省かれていて、目的語が前の名詞になる節(the food we throw away) */
function hidesObject(
  tokens: readonly Token[],
  brackets: readonly Bracket[],
  b: Bracket,
  level: readonly Bracket[],
): boolean {
  const parent = bracketById(brackets, b.parent)
  const head = parent && headOf(tokens, brackets, parent)
  const noun = keyOf(tokens[head ?? -1]?.text ?? '')
  const [first] = level
  const starts = keyOf(tokens[first?.from ?? -1]?.text ?? '')
  return (
    b.kind === '形容詞節' &&
    first?.role === 'S' &&
    !/^(?:who|which|that|whose|what)$/.test(starts) &&
    !/^(?:way|time|day|moment|reason|place|year|minute|instant)$/.test(noun)
  )
}

/** モデルが書いたかかり先が、副詞的なものとしてありえるか。名詞にはかからない */
function isPossible(tokens: readonly Token[], brackets: readonly Bracket[], b: Bracket): boolean {
  if (b.target === null) return false
  if (b.target === '主節') return true
  const { target } = b
  if (b.from <= target && target <= b.to) return false
  return !brackets.some(
    (x) =>
      (x.kind === '名詞句' || x.kind === '前置詞句') &&
      x.from <= target &&
      target <= x.to &&
      headOf(tokens, brackets, x) === target,
  )
}

// ---------------------------------------------------------------------------
// 仮定法
// ---------------------------------------------------------------------------

/** if、as if、wish のあとの過去形と、それに合わせた would などを、仮定法に直す */
function fillImagined(tokens: readonly Token[], brackets: Bracket[]) {
  const verbsIn = (parent: number | null): VerbGroup[] =>
    verbGroups(tokens, childrenOf(brackets, parent))
  const imagine = (group: VerbGroup): string | null =>
    imagined(wordsOf(tokens, group), group.main.sense)
  const set = (groups: VerbGroup[]) => {
    for (const g of groups) g.main.sense = imagine(g) ?? g.main.sense
  }

  for (const b of brackets) {
    const joint = childrenOf(brackets, b.id).find((x) => x.role === 'つなぎ')
    const words = tokens
      .slice(joint?.from ?? 0, joint ? joint.to + 1 : 0)
      .map((t) => keyOf(t.text))
      .join(' ')
    if (b.kind === '副詞節' && /^as (?:if|though)$/.test(words)) set(verbsIn(b.id))
    if (b.kind === '副詞節' && /^(?:even |only )?(?:if|unless)$/.test(words)) {
      const beside = verbsIn(b.parent)
      const mains = childrenOf(brackets, b.parent).filter((x) => x.kind === '主節')
      const main = beside.length > 0 ? beside : mains.flatMap((m) => verbsIn(m.id))
      const would = main.filter((g) =>
        /^(?:would|could|might|’d|'d)$/i.test(tokens[g.parts[0]?.from ?? -1]?.text ?? ''),
      )
      const past = verbsIn(b.id).filter((g) => imagine(g) !== null)
      if (would.length > 0 && past.length > 0) {
        set(past)
        set(would)
      }
    }
    if (b.kind === '名詞節' && b.role === 'O') {
      const wish = verbsIn(b.parent).some((g) =>
        /^wish(?:es)?$/i.test(tokens[g.main.to]?.text ?? ''),
      )
      if (wish) set(verbsIn(b.id))
    }
  }
}
