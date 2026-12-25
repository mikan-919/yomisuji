import { isPassive, type Kind, SKELETON_KINDS } from './grammar'
import { isPunct, keyOf } from './tokenize'
import type { Bracket, Token, Word } from './types'
import { onlyAuxiliaries } from './verbs'

/** 同じ段の括弧を、文の左から順に返す */
export const childrenOf = (brackets: readonly Bracket[], parent: number | null): Bracket[] =>
  brackets.filter((b) => b.parent === parent).sort((a, b) => a.from - b.from || a.to - b.to)

export const bracketById = (
  brackets: readonly Bracket[],
  id: number | null,
): Bracket | undefined => (id === null ? undefined : brackets.find((b) => b.id === id))

/** 外側へ順にたどった括弧。いちばん近い親が先頭 */
export function ancestorsOf(brackets: readonly Bracket[], b: Bracket): Bracket[] {
  const out: Bracket[] = []
  let at = bracketById(brackets, b.parent)
  while (at && out.length < brackets.length) {
    out.push(at)
    at = bracketById(brackets, at.parent)
  }
  return out
}

/** S′ の印を付ける種類。主節と、主節の中の骨組みには付けない */
const SUBORDINATE: ReadonlySet<Kind> = new Set<Kind>([
  '名詞節',
  '形容詞節',
  '副詞節',
  '不定詞句',
  '動名詞句',
  '分詞句',
  '分詞構文',
])

const PRIMES = ['', '′', '″', '‴', '⁗']

/** S′ や V″ の印。内側の節やまとまりに入るたびに 1 つ増える。with + O + C の中も数える */
export function primesOf(brackets: readonly Bracket[], b: Bracket): string {
  const depth = ancestorsOf(brackets, b).filter(
    (a) =>
      SUBORDINATE.has(a.kind) ||
      (a.kind === '前置詞句' && childrenOf(brackets, a.id).some((c) => c.role === 'C')),
  ).length
  return '⁗'.repeat(Math.floor(depth / 4)) + PRIMES[depth % 4]
}

/** 語を含む、いちばん内側の括弧 */
export function innermostAt(brackets: readonly Bracket[], word: number): Bracket | undefined {
  const around = brackets.filter((b) => b.from <= word && word <= b.to)
  return around.sort((a, b) => ancestorsOf(brackets, b).length - ancestorsOf(brackets, a).length)[0]
}

/** 句読点を除いた語の番号 */
export function wordIndexes(tokens: readonly Token[], from: number, to: number): number[] {
  return tokens.filter((t) => t.i >= from && t.i <= to && !isPunct(t)).map((t) => t.i)
}

/** つなぎで並べた括弧(Tom and Mary)かどうか */
export const isCoordinated = (brackets: readonly Bracket[], b: Bracket): boolean => {
  const inner = childrenOf(brackets, b.id)
  return (
    inner.some((c) => c.kind === 'つなぎ') &&
    inner.some((c) => c.kind === b.kind) &&
    inner.every((c) => c.kind === 'つなぎ' || c.kind === b.kind)
  )
}

/**
 * 句の中心の語。名詞句と形容詞句では、内側の括弧が始まる前の最後の語、
 * 節や不定詞句では、骨組みの動詞になる
 */
export function headOf(
  tokens: readonly Token[],
  brackets: readonly Bracket[],
  b: Bracket,
): number | null {
  if (b.kind === '動詞のまとまり') return mainVerbOf(tokens, b)
  const inner = childrenOf(brackets, b.id)
  if (SKELETON_KINDS.has(b.kind) && inner.length > 0) {
    const verbs = inner.filter((c) => c.role === 'V')
    const v = verbs.find((c) => c.pattern !== null) ?? verbs[0]
    return v ? mainVerbOf(tokens, v) : null
  }
  if (isCoordinated(brackets, b)) {
    const first = inner.find((c) => c.kind === b.kind)
    return first ? headOf(tokens, brackets, first) : null
  }
  const end = inner[0] ? inner[0].from - 1 : b.to
  const words = wordIndexes(tokens, b.from, end)
  // kind enough の中心は kind
  const last = words.at(-1)
  if (last !== undefined && words.length > 1 && keyOf(tokens[last]?.text ?? '') === 'enough')
    return words.at(-2) ?? null
  return last ?? null
}

const words = (s: string): ReadonlySet<string> => new Set(s.split(' '))

/** 動詞のまとまりの後ろに付く副詞と前置詞 */
const PARTICLES = words(
  'up down in on off out over away back forward along around about by through to for with at of ' +
    'into from apart together aside ahead across after upon without against onto under like',
)
/** 動詞のまとまりにはさまる副詞 */
const MID_ADVERBS = words(
  'not nt never always often usually sometimes seldom rarely hardly scarcely barely just already ' +
    'still also even ever only almost nearly soon now then quite too so all both once again yet ' +
    'better rather',
)

/** ly で終わる動詞。副詞と取り違えないため */
const LY_VERBS = words('apply supply reply rely imply comply multiply rally ally bully tally')

/** 動詞のまとまりの中心になる動詞。take off なら take、has never been なら been */
export function mainVerbOf(
  tokens: readonly Token[],
  v: Pick<Bracket, 'from' | 'to'>,
  glosses: readonly Word[] = [],
): number | null {
  const inside = wordIndexes(tokens, v.from, v.to)
  const verbs = inside.filter((i) => {
    const pos = glosses.find((w) => w.i === i)?.pos
    return pos === '動詞' || pos === '現在分詞' || pos === '過去分詞' || pos === '動名詞'
  })
  if (verbs.length > 0) return verbs.at(-1) ?? null
  const rest = inside.filter((i) => {
    const key = keyOf(tokens[i]?.text ?? '')
    if (PARTICLES.has(key) || MID_ADVERBS.has(key)) return false
    return !/..ly$/.test(key) || LY_VERBS.has(key)
  })
  return rest.at(-1) ?? inside[0] ?? null
}

/** 1 つの動詞。main が文型と時制を持ち、parts には離れた助動詞や副詞も入る */
export type VerbGroup = { main: Bracket; parts: Bracket[] }

/** 同じ段の V を、離れていても 1 つの動詞になるものどうしでまとめる */
export function verbGroups(tokens: readonly Token[], level: readonly Bracket[]): VerbGroup[] {
  const textsOf = (b: Bracket) => tokens.slice(b.from, b.to + 1).map((t) => t.text)
  const groups: VerbGroup[] = []
  /** 疑問文や倒置で前に出た助動詞。Did you see it? の Did */
  let ahead: Bracket[] = []
  for (const [n, b] of level.entries()) {
    if (b.role !== 'V') continue
    const last = groups.at(-1)
    if (last && textsOf(b).every((t) => PARTICLES.has(keyOf(t)))) {
      last.parts.push(b)
      continue
    }
    const next = level.findIndex((x, m) => m > n && x.role === 'V')
    const between = level.slice(n + 1, Math.max(n + 1, next))
    if (
      next > 0 &&
      onlyAuxiliaries(textsOf(b)) &&
      between.some((x) => x.role === 'S') &&
      between.every((x) => x.role !== 'つなぎ')
    )
      ahead.push(b)
    else {
      groups.push({ main: b, parts: [...ahead, b] })
      ahead = []
    }
  }
  return groups
}

/** 動詞の O と C の数。受動態は O を 1 つ足し、括弧の外の目的語も数える */
export function countObjects(
  tokens: readonly Token[],
  level: readonly Bracket[],
  v: Bracket,
): { o: number; c: number } {
  const objects = level.filter((b) => b.role === 'O')
  const isIt = (b: Bracket) =>
    wordIndexes(tokens, b.from, b.to)
      .map((i) => keyOf(tokens[i]?.text ?? ''))
      .join() === 'it'
  // 形式目的語の it と、それが指す不定詞句や名詞節は、合わせて 1 つと数える
  const formal = objects.length > 1 && objects.some(isIt) && level.some((b) => b.role === 'C')
  const o =
    objects.length - (formal ? 1 : 0) + (v.objectAt === null ? 0 : 1) + (isPassive(v.sense) ? 1 : 0)
  return { o, c: level.filter((b) => b.role === 'C').length }
}
