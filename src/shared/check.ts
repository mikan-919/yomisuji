import {
  FUNC_CODES,
  type Func,
  isPassive,
  isPatternId,
  isSense,
  isTense,
  KIND_CODES,
  type Kind,
  LINK_CODES,
  POS_CODES,
  ROLE_CODES,
  SENTENCE_PATTERNS,
  SKELETON_KINDS,
} from './grammar'
import { isPunct, keyOf } from './tokenize'
import {
  ancestorsOf,
  bracketById,
  childrenOf,
  countObjects,
  isCoordinated,
  verbGroups,
  wordIndexes,
} from './tree'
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
    else if (!startsWithPreposition(tokens, b)) fail(5, 'が、前置詞で始まっていない')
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

/** 並んだ前置詞句の前に付くつなぎ(both in Tokyo and in Osaka) */
const PAIR_STARTS = new Set(['both', 'either', 'neither', 'not', 'only'])

function startsWithPreposition(tokens: readonly Token[], b: Bracket): boolean {
  const keys = wordIndexes(tokens, b.from, b.to).map((i) => keyOf(tokens[i]?.text ?? ''))
  const [head, next] = keys.slice(keys.findIndex((key) => !PAIR_STARTS.has(key)))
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

/** 構造がそろったら調べる(1〜7・9) */
export function checkStructure(tokens: readonly Token[], reading: Reading): Issue[] {
  return [
    ...reading.brackets.flatMap((b) => checkBracket(tokens, reading.brackets, b)),
    ...checkCoverage(tokens, reading),
    ...checkPatterns(tokens, reading),
    ...checkLinks(tokens, reading),
    ...reading.hits.flatMap((h) => checkHit(tokens, h)),
  ]
}

function checkCoverage(tokens: readonly Token[], { brackets }: Reading): Issue[] {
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
  return issues
}

/** 語の意味がそろったら調べる(1・3・4・8) */
export function checkWords(tokens: readonly Token[], { words }: Reading): Issue[] {
  const missing = wordIndexes(tokens, 0, tokens.length - 1).filter(
    (i) => !words.some((w) => w.i === i && w.gloss !== ''),
  )
  return [
    ...words.flatMap((w) => checkWord(tokens, w)),
    ...missing.map((i) => ({ check: 3, message: `${textOf(tokens, i)} に意味がない` })),
  ]
}

/** 節や分詞句の中に、必ず 1 つはある V */
const NEEDS_VERB: ReadonlySet<Kind> = new Set<Kind>([
  '主節',
  '名詞節',
  '形容詞節',
  '副詞節',
  '不定詞句',
  '動名詞句',
  '分詞句',
  '分詞構文',
])

function checkPatterns(tokens: readonly Token[], { brackets }: Reading): Issue[] {
  const issues: Issue[] = []
  for (const parent of [undefined, ...brackets]) {
    if (parent && (parent.role === 'V' || isCoordinated(brackets, parent))) continue
    const level = childrenOf(brackets, parent?.id ?? null)
    const groups = verbGroups(tokens, level)
    // いちばん外側に V がなくてよいのは、文ではないものを入れたときだけ
    const needsVerb = parent
      ? NEEDS_VERB.has(parent.kind) && level.length > 0
      : level.length > 1 && level.some((b) => b.role === 'S')
    if (groups.length === 0 && needsVerb) {
      const where = parent
        ? `「${textOf(tokens, parent.from, parent.to)}」の中`
        : 'いちばん外側の段'
      issues.push({ check: 7, message: `${where}に、V がない` })
    }
    for (const [n, { main, parts }] of groups.entries()) {
      // 付加疑問(isn't it?)は、続きが省かれている
      if (main.pattern === null && parent?.role === '挿入') continue
      const start = n === 0 ? 0 : (parts[0]?.from ?? main.from)
      const end = groups[n + 1]?.parts[0]?.from ?? Number.POSITIVE_INFINITY
      const mine = level.filter((b) => b.from >= start && b.from < end)
      const { o, c } = countObjects(tokens, mine, main)
      const want = SENTENCE_PATTERNS.find((p) => p.n === main.pattern)
      if (want && o === want.o && c === want.c) continue
      const verb = textOf(tokens, main.from, main.to)
      const passive = isPassive(main.sense) ? '(受動態の分を足した数)' : ''
      issues.push({
        check: 7,
        message: `「${verb}」は、O が ${o} つ${passive}、C が ${c} つあり、${want ? `第 ${want.n} 文型` : '5 つの文型'}に合わない`,
      })
    }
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
export const checkReading = (tokens: readonly Token[], reading: Reading): Issue[] => [
  ...checkStructure(tokens, reading),
  ...checkWords(tokens, reading),
]

/** 解析結果を全部調べる。空なら合格 */
export const checkAnalysis = ({ tokens, readings }: Analysis): Issue[] =>
  readings.length === 0
    ? [{ check: 3, message: '括弧が 1 つもない' }]
    : readings.flatMap((r) => checkReading(tokens, r))
