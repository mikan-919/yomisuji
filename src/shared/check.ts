import {
  FUNC_CODES,
  type Func,
  isPassive,
  isPatternId,
  isSense,
  isTense,
  KIND_CODES,
  LINK_CODES,
  POS_CODES,
  ROLE_CODES,
  SENTENCE_PATTERNS,
  SKELETON_KINDS,
} from './grammar'
import { isPunct, keyOf } from './tokenize'
import { ancestorsOf, bracketById, childrenOf, wordIndexes } from './tree'
import type { Analysis, Bracket, Hit, Issue, Reading, Token, Word } from './types'

/** 語の意味に使える字数 */
export const GLOSS_MAX = 10

const textOf = (tokens: readonly Token[], from: number, to = from): string =>
  tokens
    .slice(from, to + 1)
    .map((t) => t.text)
    .join(' ')

const inside = (tokens: readonly Token[], ...indexes: (number | null)[]): boolean =>
  indexes.every((i) => i === null || (Number.isInteger(i) && i >= 0 && i < tokens.length))

// ---------------------------------------------------------------------------
// 前置詞
// ---------------------------------------------------------------------------

/** 1 語で前置詞になる語。than と as は、後ろに動詞がなければ前置詞とみなす */
const PREPOSITIONS = new Set(
  (
    'aboard about above across after against along alongside amid among amongst around as at ' +
    'before behind below beneath beside besides between beyond but by circa concerning considering ' +
    'depending despite down during except excepting excluding following for from given in including ' +
    'inside into like minus near nearer nearest notwithstanding of off on onto opposite out outside ' +
    'over past per plus regarding round save since than through throughout till to toward towards ' +
    'under underneath unlike until unto up upon versus vs via with within without worth'
  ).split(' '),
)
/** 2 語以上で 1 つの前置詞になるものの、最初の語(because of、according to) */
const PREPOSITION_STARTS = new Set(
  (
    'according ahead apart because contrary due instead next owing prior rather regardless such ' +
    'thanks together along close relative subsequent irrespective courtesy'
  ).split(' '),
)

// ---------------------------------------------------------------------------
// 1 つずつ調べる検査
// ---------------------------------------------------------------------------

/** 括弧が 1 つ届くたびに調べる(1・2・4・5・6) */
export function checkBracket(
  tokens: readonly Token[],
  brackets: readonly Bracket[],
  b: Bracket,
): Issue[] {
  const issues: Issue[] = []
  const fail = (check: number, message: string) =>
    issues.push({ check, message: `「${textOf(tokens, b.from, b.to)}」${message}` })

  const target = typeof b.target === 'number' ? b.target : null
  if (!inside(tokens, b.from, b.to, target, b.objectAt) || b.from > b.to) {
    return [{ check: 1, message: `${b.from}-${b.to} は、文にある語の番号ではない` }]
  }

  for (const other of brackets) {
    if (other.id === b.id) continue
    const apart = b.to < other.from || other.to < b.from
    const within = other.from <= b.from && b.to <= other.to
    const around = b.from <= other.from && other.to <= b.to
    if (!apart && !within && !around)
      fail(2, `が、「${textOf(tokens, other.from, other.to)}」と交差している`)
    else if (!apart && other.parent === b.parent)
      fail(2, `が、同じ段の「${textOf(tokens, other.from, other.to)}」と重なっている`)
  }
  if (b.parent !== null) {
    const parent = bracketById(brackets, b.parent)
    if (!parent || b.from < parent.from || parent.to < b.to) fail(2, 'が、親の括弧に収まらない')
    else if (parent.id === b.id || ancestorsOf(brackets, b).some((a) => a.id === b.id))
      fail(2, 'の親をたどると、自分に戻る')
  }

  for (const message of valueProblems(b)) fail(4, message)

  if (b.kind === '前置詞句') {
    const words = wordIndexes(tokens, b.from, b.to)
    if (words.length < 2) fail(5, 'は 1 語しかないので、前置詞句ではない')
    else if (!startsWithPreposition(tokens, brackets, b)) fail(5, 'が、前置詞で始まっていない')
    if (b.func !== '形容詞的' && b.func !== '副詞的') fail(5, 'の働きが、形容詞的か副詞的ではない')
  }

  if (needsTarget(b.func)) {
    if (b.target === null) {
      if (!hiddenSubject(brackets, b)) fail(6, 'に、かかり先がない')
    } else if (target !== null && b.from <= target && target <= b.to)
      fail(6, 'のかかり先が、自分の中にある')
    else if (target !== null && isPunct(tokens[target] ?? ''))
      fail(6, 'のかかり先が、句読点になっている')
  }
  return issues
}

const needsTarget = (func: Func | null): boolean => func === '形容詞的' || func === '副詞的'

/**
 * 不定詞句や動名詞句の中の C は、意味の上での主語が文の中にないことがある。
 * Being rich is not everything. の rich など
 */
function hiddenSubject(brackets: readonly Bracket[], b: Bracket): boolean {
  if (b.role !== 'C') return false
  const parent = bracketById(brackets, b.parent)
  if (!parent || !['不定詞句', '動名詞句', '分詞句', '分詞構文'].includes(parent.kind)) return false
  return !childrenOf(brackets, parent.id).some((x) => x.role === 'O' || x.role === 'S')
}

/** 表にない値と、組み合わせられない値 */
function valueProblems(b: Bracket): string[] {
  const out: string[] = []
  if (!KIND_CODES.toCode.has(b.kind)) out.push(`の種類「${b.kind}」は表にない`)
  if (b.role !== null && !ROLE_CODES.toCode.has(b.role)) out.push(`の役割「${b.role}」は表にない`)
  if (b.func !== null && !FUNC_CODES.toCode.has(b.func)) out.push(`の働き「${b.func}」は表にない`)
  if (b.pattern !== null && ![1, 2, 3, 4, 5].includes(b.pattern))
    out.push(`の文型「${b.pattern}」は表にない`)
  if (out.length > 0) return out

  const verb = b.kind === '動詞のまとまり'
  if (verb !== (b.role === 'V')) out.push(' は、動詞のまとまりと V の組み合わせが合わない')
  if ((b.kind === 'つなぎ') !== (b.role === 'つなぎ')) out.push(' は、つなぎの役割が合わない')
  if (b.kind === '主節' && b.role !== null && b.role !== '挿入')
    out.push(' は主節なので、役割を付けない')
  if (!verb && (b.pattern !== null || b.objectAt !== null))
    out.push(' は動詞のまとまりではないので、文型を付けない')
  if (b.sense !== null && !(verb ? isTense(b.sense) : isSense(b.sense)))
    out.push(`の${verb ? '時制' : '意味'}「${b.sense}」は表にない`)
  if (b.sense !== null && !verb && b.func !== '副詞的')
    out.push(' は副詞的ではないので、意味を付けない')
  if (b.target === '主節' && b.func !== '副詞的' && b.kind !== '形容詞節')
    out.push(' は副詞的ではないので、主節にかからない')
  return out
}

/** both in Tokyo and in Osaka のように、つなぎで始まるときは次の括弧を見る */
function startsWithPreposition(
  tokens: readonly Token[],
  brackets: readonly Bracket[],
  b: Bracket,
): boolean {
  const first = childrenOf(brackets, b.id)[0]
  const from = first?.kind === 'つなぎ' && first.from === b.from ? first.to + 1 : b.from
  const [head, next] = wordIndexes(tokens, from, b.to).map((i) => keyOf(tokens[i]?.text ?? ''))
  if (head === undefined || next === undefined) return false
  return PREPOSITIONS.has(head) || (PREPOSITION_STARTS.has(head) && PREPOSITIONS.has(next))
}

/** 語の意味が 1 つ届くたびに調べる(1・4・8) */
export function checkWord(tokens: readonly Token[], w: Word): Issue[] {
  const text = textOf(tokens, w.i)
  if (!inside(tokens, w.i, w.target))
    return [{ check: 1, message: `${w.i} は、文にある語の番号ではない` }]
  const issues: Issue[] = []
  if (!POS_CODES.toCode.has(w.pos))
    issues.push({ check: 4, message: `${text} の品詞「${w.pos}」は表にない` })
  const length = [...w.gloss].length
  if (length < 1 || length > GLOSS_MAX)
    issues.push({ check: 8, message: `${text} の意味「${w.gloss}」が ${length} 字ある` })
  return issues
}

/** 典型構文が 1 つ届くたびに調べる(1・4) */
export function checkHit(tokens: readonly Token[], h: Hit): Issue[] {
  if (!inside(tokens, h.from, h.to) || h.from > h.to)
    return [{ check: 1, message: `${h.id} の範囲が、文にある語の番号ではない` }]
  if (h.id !== '熟語' && !isPatternId(h.id))
    return [{ check: 4, message: `「${h.id}」は典型構文の表にない` }]
  return []
}

// ---------------------------------------------------------------------------
// 全部そろってから調べる検査
// ---------------------------------------------------------------------------

/** 全部そろってから調べる(3・7・9) */
export function checkWhole(tokens: readonly Token[], reading: Reading): Issue[] {
  return [
    ...checkCoverage(tokens, reading),
    ...checkPatterns(tokens, reading),
    ...checkLinks(tokens, reading),
  ]
}

function checkCoverage(tokens: readonly Token[], { brackets, words }: Reading): Issue[] {
  const issues: Issue[] = []
  const cover = (parent: Bracket | null) => {
    const level = childrenOf(brackets, parent?.id ?? null)
    for (const i of wordIndexes(tokens, parent?.from ?? 0, parent?.to ?? tokens.length - 1)) {
      const count = level.filter((b) => b.from <= i && i <= b.to).length
      if (count === 1) continue
      const where = parent ? `「${textOf(tokens, parent.from, parent.to)}」の中` : 'いちばん外側'
      const problem = count === 0 ? 'どの括弧にも入っていない' : '2 つ以上の括弧に入っている'
      issues.push({ check: 3, message: `${textOf(tokens, i)} が、${where}で${problem}` })
    }
  }
  cover(null)
  for (const b of brackets) {
    if (SKELETON_KINDS.has(b.kind) && wordIndexes(tokens, b.from, b.to).length > 1) cover(b)
  }
  for (const i of wordIndexes(tokens, 0, tokens.length - 1)) {
    if (!words.some((w) => w.i === i && w.gloss !== ''))
      issues.push({ check: 3, message: `${textOf(tokens, i)} に意味がない` })
  }
  return issues
}

function checkPatterns(tokens: readonly Token[], reading: Reading): Issue[] {
  const { brackets, links } = reading
  const issues: Issue[] = []
  /** 形式目的語が指している、本当の目的語 */
  const real = new Set(
    links
      .filter((l) => l.type === '形式主語・形式目的語')
      .flatMap((l) => l.parts.slice(1).map(([from, to]) => `${from}-${to}`)),
  )
  const parents = new Set(brackets.map((b) => b.parent))
  for (const parent of parents) {
    const level = childrenOf(brackets, parent)
    const verbs = level.filter((b) => b.role === 'V' && b.pattern !== null)
    for (const [n, v] of verbs.entries()) {
      const start = n === 0 ? 0 : v.from
      const end = verbs[n + 1]?.from ?? Number.POSITIVE_INFINITY
      const mine = level.filter((b) => b.from >= start && b.from < end)
      const o =
        mine.filter((b) => b.role === 'O' && !real.has(`${b.from}-${b.to}`)).length +
        (v.objectAt === null ? 0 : 1) +
        (isPassive(v.sense) ? 1 : 0)
      const c = mine.filter((b) => b.role === 'C').length
      const want = SENTENCE_PATTERNS.find((p) => p.n === v.pattern)
      if (!want || (o === want.o && c === want.c)) continue
      const passive = isPassive(v.sense) ? '(受動態の分を足した数)' : ''
      issues.push({
        check: 7,
        message: `「${textOf(tokens, v.from, v.to)}」は第 ${v.pattern} 文型なのに、O が ${o} つ${passive}、C が ${c} つある`,
      })
    }
  }
  for (const level of [null, ...brackets.filter((b) => b.kind === '主節' && b.role === null)]) {
    const verbs = childrenOf(brackets, level?.id ?? null).filter((b) => b.role === 'V')
    if (verbs.length > 0 && verbs.every((v) => v.pattern === null))
      issues.push({ check: 7, message: '主節の動詞に、文型がない' })
  }
  return issues
}

function checkLinks(tokens: readonly Token[], { links }: Reading): Issue[] {
  const issues: Issue[] = []
  for (const link of links) {
    if (!LINK_CODES.toCode.has(link.type))
      issues.push({ check: 4, message: `つながり「${link.type}」は表にない` })
    if (link.parts.some(([from, to]) => !inside(tokens, from, to) || from > to))
      issues.push({ check: 1, message: `${link.type}の範囲が、文にある語の番号ではない` })
    if (link.parts.length < 2)
      issues.push({ check: 9, message: `${link.type}が、1 か所しか示していない` })
  }
  return issues
}

// ---------------------------------------------------------------------------

/** 1 つの読みを全部調べる */
export function checkReading(tokens: readonly Token[], reading: Reading): Issue[] {
  const each = [
    ...reading.brackets.flatMap((b) => checkBracket(tokens, reading.brackets, b)),
    ...reading.words.flatMap((w) => checkWord(tokens, w)),
    ...reading.hits.flatMap((h) => checkHit(tokens, h)),
  ]
  return [...each, ...checkWhole(tokens, reading)]
}

/** 解析結果を全部調べる。空なら合格 */
export const checkAnalysis = ({ tokens, readings }: Analysis): Issue[] =>
  readings.length === 0
    ? [{ check: 3, message: '括弧が 1 つもない' }]
    : readings.flatMap((r) => checkReading(tokens, r))
