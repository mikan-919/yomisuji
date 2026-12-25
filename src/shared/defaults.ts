/** 書かれていなければ、括弧の並びから決まる値。働き、かかり先、語のかかり先 */
import { type Func, isPassive, type Kind } from './grammar'
import { keyOf } from './tokenize'
import {
  bracketById,
  childrenOf,
  headOf,
  innermostAt,
  isCoordinated,
  mainVerbOf,
  verbGroups,
  wordIndexes,
} from './tree'
import type { Bracket, Reading, Token, Word } from './types'

const NOUNY: ReadonlySet<Kind> = new Set<Kind>(['名詞句', '動名詞句', '名詞節'])

export function defaultFunc(b: Bracket, brackets: readonly Bracket[]): Func | null {
  if (b.kind === '動詞のまとまり' || b.kind === 'つなぎ' || b.kind === '主節') return null
  const parent = bracketById(brackets, b.parent)
  switch (b.role) {
    case 'S':
    case 'O':
    case '同格':
      return '名詞的'
    case 'C':
      return NOUNY.has(b.kind) ? '名詞的' : '形容詞的'
    case 'M':
      return b.kind === '形容詞節' ? '形容詞的' : '副詞的'
    case null:
      if (parent && isCoordinated(brackets, parent)) return parent.func
      if (NOUNY.has(b.kind)) return '名詞的'
      if (parent?.kind === '形容詞句' || parent?.kind === '副詞句' || parent?.role === 'V')
        return '副詞的'
      return '形容詞的'
    default:
      return null
  }
}

export function defaultTarget(
  tokens: readonly Token[],
  brackets: readonly Bracket[],
  b: Bracket,
): Bracket['target'] {
  const parent = bracketById(brackets, b.parent)
  if (parent && b.role === null && isCoordinated(brackets, parent)) return parent.target
  if (b.role === '同格') return parent ? headOf(tokens, brackets, parent) : null
  if (b.func === null || b.func === '名詞的') return null
  if (b.role === 'C') return subjectOf(tokens, brackets, b)
  if (b.role === 'M') return modifiedBy(tokens, brackets, b)
  if (b.role === null && parent) return headOf(tokens, brackets, parent)
  return null
}

/** C が説明する語。O があれば O、なければ S。S が外側にあるときは、外へたどる */
function subjectOf(
  tokens: readonly Token[],
  brackets: readonly Bracket[],
  c: Bracket,
): number | null {
  const level = childrenOf(brackets, c.parent)
  const groups = verbGroups(tokens, level)
  const at = Math.max(
    0,
    groups.findLastIndex((g) => g.main.from < c.from),
  )
  const v = groups[at]?.main
  if (!isPassive(v?.sense ?? null)) {
    const start = at === 0 ? 0 : (v?.from ?? 0)
    const o = level.find((x) => x.role === 'O' && x.from >= start && x.from < c.from)
    if (o) return headOf(tokens, brackets, o)
    if (v?.pattern === 5 && v.objectAt !== null) return v.objectAt
  }
  const s = level.find((x) => x.role === 'S')
  if (s) return headOf(tokens, brackets, s)

  const parent = bracketById(brackets, c.parent)
  if (!parent || parent.role === 'S') return null
  if (parent.role === null && typeof parent.target === 'number') return parent.target
  // 外側の段で、このまとまりを C とみなしたときと同じ語が、意味の上での主語になる
  return parent.role === 'C'
    ? subjectOf(tokens, brackets, parent)
    : outerSubject(tokens, brackets, parent)
}

function outerSubject(
  tokens: readonly Token[],
  brackets: readonly Bracket[],
  b: Bracket,
): number | null {
  const s = childrenOf(brackets, b.parent).find((x) => x.role === 'S' && x.id !== b.id)
  if (s) return headOf(tokens, brackets, s)
  const parent = bracketById(brackets, b.parent)
  return parent ? outerSubject(tokens, brackets, parent) : null
}

export const COMPARATIVE =
  /^(?:more|less|fewer|better|worse|further|farther|sooner|(?!other|either|neither|whether|never|ever|over|under|after|however|rather|together|further|her|per|were|there|where|here)..+er)$/

/** M がかかる語。程度の語、すぐ前の形容詞、同じ段の動詞の順に探す */
function modifiedBy(
  tokens: readonly Token[],
  brackets: readonly Bracket[],
  b: Bracket,
): Bracket['target'] {
  if (b.kind === '形容詞節') return '主節'
  const level = childrenOf(brackets, b.parent)
  const keyAt = (i: number) => keyOf(tokens[i]?.text ?? '')
  const first = keyAt(wordIndexes(tokens, b.from, b.to)[0] ?? b.from)
  const start = level[0]?.from ?? 0
  /** 同じ段で、この括弧より前にある語。後ろから探す */
  const last = (words: RegExp) =>
    wordIndexes(tokens, start, b.from - 1).findLast((i) => words.test(keyAt(i)))

  if (first === 'than') {
    const i = last(COMPARATIVE)
    const next = i === undefined ? undefined : i + 1
    // more likely than の中心は likely
    if (i !== undefined && next !== undefined && /^(?:more|less)$/.test(keyAt(i)) && next < b.from)
      return isDescribed(brackets, next) ? next : i
    if (i !== undefined) return i
  }
  if (first === 'as') {
    const i = last(/^(?:as|so|such|same)$/)
    if (i !== undefined && i + 1 < b.from) return keyAt(i) === 'same' ? i : i + 1
  }
  const before = level.filter((x) => x.to < b.from).at(-1)
  if (b.kind === '副詞節') {
    const i = first === 'that' ? last(/^(?:so|such)$/) : undefined
    if (i !== undefined) return i
    // glad that 〜 や not sure if 〜
    if (before?.kind === '形容詞句' && (first === 'that' || b.sense === '対象'))
      return headOf(tokens, brackets, before)
  }
  if (b.kind === '副詞節' || b.kind === '分詞構文') {
    const parent = bracketById(brackets, b.parent)
    return !parent || parent.kind === '主節' ? '主節' : verbNear(tokens, brackets, level, b)
  }
  const text = wordIndexes(tokens, b.from, b.to).map(keyAt).join(' ')
  if (b.sense === '判断' || CONNECTING.test(text)) return '主節'

  // right behind you の right のように、すぐ後ろの句や節を強めたり限ったりする副詞
  const after = level.find((x) => x.from > b.to)
  const isFocus = b.kind === '副詞句' && (b.sense === '程度' || b.sense === '限定')
  if (isFocus && after?.role === 'M' && !text.includes(' ') && after.kind !== '副詞句')
    return wordIndexes(tokens, after.from, after.to)[0] ?? null

  if (b.kind === '不定詞句' && before) {
    const i = last(/^(?:too|enough)$/)
    if (i !== undefined && i >= before.from) return i
  }
  const isPhrase = b.kind === '不定詞句' || b.kind === '前置詞句'
  if (before?.kind === '形容詞句' && isPhrase && b.sense !== '時' && b.sense !== '付帯状況')
    return headOf(tokens, brackets, before)
  return verbNear(tokens, brackets, level, b)
}

/** 前の文とのつながりを言う語句 */
const CONNECTING =
  /^(?:however|therefore|moreover|nevertheless|nonetheless|thus|hence|consequently|furthermore|besides|meanwhile|otherwise|for (?:example|instance)|in (?:fact|addition|short|other words|conclusion|contrast)|on the (?:other hand|contrary)|as a result|after all|of course|first of all|at first|at last)$/

/** 同じ段で、前にあるいちばん近い動詞。なければ後ろの動詞。並んだ動詞なら、最初のもの */
function verbNear(
  tokens: readonly Token[],
  brackets: readonly Bracket[],
  level: readonly Bracket[],
  b: Bracket,
): number | null {
  const groups = verbGroups(tokens, level)
  const v = groups.findLast((g) => (g.parts[0]?.from ?? 0) < b.from) ?? groups[0]
  if (!v) return null
  return mainVerbOf(tokens, childrenOf(brackets, v.main.id).find((x) => x.role === 'V') ?? v.main)
}

/** more の後ろの語が、名詞ではなく形容詞か副詞か。more likely は同じ形容詞句の中にある */
const isDescribed = (brackets: readonly Bracket[], i: number): boolean => {
  const around = innermostAt(brackets, i)
  return around?.kind === '形容詞句' || around?.kind === '副詞句'
}

/** 名詞句などの中にある形容詞と副詞が、どの語にかかるか */
export function defaultWordTarget(
  tokens: readonly Token[],
  { brackets }: Reading,
  w: Pick<Word, 'i' | 'pos'>,
): number | null {
  if (w.pos !== '形容詞' && w.pos !== '副詞') return null
  const around = innermostAt(brackets, w.i)
  if (!around || around.role === 'V' || around.kind === 'つなぎ') return null
  const inside = wordIndexes(tokens, around.from, around.to).filter(
    (i) => innermostAt(brackets, i) === around,
  )
  const at = inside.indexOf(w.i)
  const head = headOf(tokens, brackets, around)
  if (at < 0 || head === w.i) return null
  if (w.pos === '形容詞') return head !== null && head > w.i ? head : null
  if (keyOf(tokens[w.i]?.text ?? '') === 'enough' && at > 0) return inside[at - 1] ?? null
  return inside[at + 1] ?? null
}
