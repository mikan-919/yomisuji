/** 解析結果を日本語で言い表す。用語はすべて grammar.ts の表から取る */
import {
  easyWords,
  isPassive,
  kindOf,
  type PatternNo,
  type Pos,
  roleOf,
  sentencePattern,
} from './grammar'
import { ancestorsOf, childrenOf, headOf, isCoordinated, primesOf, wordIndexes } from './tree'
import type { Bracket, Link, Reading, Token, Word } from './types'

/** 範囲の英文。前後の句読点は落とす */
export function textOf(tokens: readonly Token[], from: number, to: number): string {
  const words = wordIndexes(tokens, from, to)
  const start = words[0] ?? from
  const end = words.at(-1) ?? to
  return tokens
    .slice(start, end + 1)
    .map((t, n) => (n === 0 || t.glue ? t.text : ` ${t.text}`))
    .join('')
}

/** 英字で終わる言葉のあとにだけ、空白を入れてつなぐ */
const join = (word: string, rest: string): string =>
  /[\p{Script=Latin}\p{N}′″‴⁗.]$/u.test(word) ? `${word} ${rest}` : word + rest

/** S′ のような役割の印 */
export const roleMark = (reading: Reading, b: Bracket): string =>
  b.role === null ? '' : roleOf(b.role).label + (hasMark(b) ? primesOf(reading.brackets, b) : '')

const hasMark = (b: Bracket): boolean =>
  b.role !== 'つなぎ' && b.role !== '同格' && b.role !== '挿入'

/** 1 語だけの括弧なら、その語の品詞。まだ届いていなければ undefined */
function onlyPos(tokens: readonly Token[], reading: Reading, b: Bracket): Pos | null | undefined {
  const words = wordIndexes(tokens, b.from, b.to)
  return words.length === 1 ? reading.words.find((w) => w.i === words[0])?.pos : null
}

/** 種類。1 語だけの括弧では品詞を使う */
export const kindLabel = (tokens: readonly Token[], reading: Reading, b: Bracket): string =>
  onlyPos(tokens, reading, b) ?? b.kind

/** 括弧の下に出す札。main は太字、sub は灰色の 2 行目 */
export function bracketLabel(
  tokens: readonly Token[],
  reading: Reading,
  b: Bracket,
): { main: string; sub: string | null } {
  const mark = roleMark(reading, b)
  // 品詞が届くまでは役割だけを出す。長い種類の名前を出すと、届いたときに語が横に動く
  const waiting = mark !== '' && onlyPos(tokens, reading, b) === undefined
  const kind = waiting ? mark : kindLabel(tokens, reading, b)
  const sense = b.func === '副詞的' && b.sense ? `(${b.sense})` : ''
  const main = mark === kind ? kind : [mark, `${kind}${sense}`].filter((s) => s !== '').join(' ')
  if (b.role === 'V') return { main, sub: b.sense }
  if (b.target === null) return { main, sub: b.func === '名詞的' ? null : b.func }
  return { main, sub: `${b.func} → ${targetText(tokens, reading, b.target)}` }
}

/** かかり先の言い方。並んだ語句の全体にかかるときは、全体を出す */
export function targetText(
  tokens: readonly Token[],
  reading: Reading,
  target: number | '主節',
): string {
  if (target === '主節') return '主節'
  const whole = coordinationAt(tokens, reading, target)
  return whole ? textOf(tokens, whole.from, whole.to) : (tokens[target]?.text ?? '')
}

/** 語が、並んだ語句(Tom and Mary)の最初の中心の語なら、その全体の括弧 */
export function coordinationAt(
  tokens: readonly Token[],
  { brackets }: Reading,
  word: number,
): Bracket | undefined {
  return brackets.find(
    (b) => b.role !== 'V' && isCoordinated(brackets, b) && headOf(tokens, brackets, b) === word,
  )
}

/** 読み上げ用。「修飾語、分詞構文、結果、leaving から power まで」 */
export function bracketAria(tokens: readonly Token[], reading: Reading, b: Bracket): string {
  const words = wordIndexes(tokens, b.from, b.to)
  const first = tokens[words[0] ?? b.from]?.text ?? ''
  const last = tokens[words.at(-1) ?? b.to]?.text ?? ''
  const range = words.length > 1 ? `${first} から ${last} まで` : first
  const role = b.role === null ? null : roleOf(b.role).name
  const kind = kindLabel(tokens, reading, b)
  return [role === kind ? null : role, kind, b.sense, range].filter((s) => s).join('、')
}

// ---------------------------------------------------------------------------
// 文型の 1 行
// ---------------------------------------------------------------------------

const patternName = (n: PatternNo, passive: boolean): string =>
  `第 ${n} 文型${passive ? 'の受動態' : ''}`

/** 文の組み立てを 1 行で言う。「第 3 文型 + 分詞構文(結果)」 */
export function sentenceLine(tokens: readonly Token[], reading: Reading): string {
  const top = childrenOf(reading.brackets, null)
  if (top.length === 0) return ''
  const clauses = top.filter((b) => b.kind === '主節' && b.role === null)
  if (clauses.length > 0) {
    const lines = clauses.map((c) => levelLine(childrenOf(reading.brackets, c.id)))
    const extra = levelLine(top.filter((b) => !clauses.includes(b)))
    return lines.join(' / ') + (extra === '' ? '' : ` + ${extra}`)
  }
  const line = levelLine(top)
  if (top.some((b) => b.role === 'V')) return line
  const first = top.find((b) => b.role !== '挿入' && b.role !== 'つなぎ') ?? top[0]
  return first ? `文ではなく${kindLabel(tokens, { ...reading, words: [] }, first)}` : line
}

function levelLine(level: readonly Bracket[]): string {
  const parts: string[] = []
  for (const b of level) {
    if (b.role === 'V' && b.pattern !== null) parts.push(patternName(b.pattern, isPassive(b.sense)))
  }
  for (const b of level) {
    if (!/節$|^分詞構文$/.test(b.kind) || b.role === '挿入' || b.role === null) continue
    const detail = b.role === 'M' ? b.sense : roleOf(b.role).label
    parts.push(`${b.kind}${detail ? `(${detail})` : ''}`)
  }
  return parts.join(' + ')
}

// ---------------------------------------------------------------------------
// 解説の決まった部分
// ---------------------------------------------------------------------------

/** 括弧の解説の 1 行目。「C′ の前置詞句。形容詞的で、people にかかる。」 */
export function bracketSentence(tokens: readonly Token[], reading: Reading, b: Bracket): string {
  const out: string[] = []
  const mark = roleMark(reading, b)
  const kind = kindLabel(tokens, reading, b)
  out.push(mark === '' || mark === kind ? `${kind}。` : `${join(mark, 'の')}${kind}。`)
  if (b.role === '同格' && b.target !== null) {
    out.push(join(targetText(tokens, reading, b.target), 'の中身を言いかえる。'))
  } else if (b.func !== null && b.func !== '名詞的') {
    out.push(
      b.target === null
        ? `${b.func}で、文に出ていない主語を説明する。`
        : `${b.func}で、${join(targetText(tokens, reading, b.target), 'にかかる。')}`,
    )
    if (b.sense) out.push(`意味は「${b.sense}」。`)
  }
  if (b.role === 'V') {
    if (b.sense) out.push(`${b.sense}の形。`)
    if (b.pattern !== null) {
      const { form } = sentencePattern(b.pattern)
      out.push(`${patternName(b.pattern, isPassive(b.sense))}(${form})。`)
    }
    if (b.objectAt !== null) out.push(`目的語は、前にある ${tokens[b.objectAt]?.text}。`)
  }
  for (const link of reading.links) {
    const line = linkSentence(tokens, link, b)
    if (line) out.push(line)
  }
  return out.join('')
}

function linkSentence(tokens: readonly Token[], link: Link, b: Bracket): string | null {
  const at = link.parts.findIndex(([from, to]) => from >= b.from && to <= b.to)
  const others = link.parts
    .filter((_, n) => n !== at)
    .map(([from, to]) => textOf(tokens, from, to))
    .join('、')
  const exact = link.parts[at]?.[0] === b.from && link.parts[at]?.[1] === b.to
  if (at < 0 || others === '' || (!exact && link.type !== '組になる語')) return null
  switch (link.type) {
    case '離れた動詞':
      return `${others} と合わせて 1 つの V になる。`
    case '形式主語・形式目的語':
      return at === 0 ? `${others} を指す。` : `${others} が指している中身。`
    case '強調構文の枠':
      return `${others} と組になって、あいだの語を強める。`
    case '組になる語':
      return exact ? `${others} と組になる。` : null
  }
}

/** 語の解説の 1 行目。「形容詞。people にかかる。」 */
export function wordSentence(tokens: readonly Token[], reading: Reading, w: Word): string {
  const out = [`${w.pos}。`]
  if (w.target !== null) out.push(`${tokens[w.target]?.text} にかかる。`)
  const pair = reading.links
    .filter((l) => l.type === '組になる語' && l.parts.some(([a, b]) => a === w.i && b === w.i))
    .flatMap((l) => l.parts.filter(([a]) => a !== w.i))
    .map(([a, b]) => textOf(tokens, a, b))
  if (pair.length > 0) out.push(`${pair.join('、')} と組になる。`)
  const around = innermostAt(reading, w.i)
  if (around && wordIndexes(tokens, around.from, around.to).length > 1)
    out.push(placeInBracket(tokens, reading, w, around))
  return out.join('')
}

/** 括弧の中での語の位置。「O の名詞句「the town」の中心の語。」「without の目的語。」 */
function placeInBracket(
  tokens: readonly Token[],
  reading: Reading,
  w: Word,
  around: Bracket,
): string {
  const mark = roleMark(reading, around)
  const kind = mark === '' || mark === around.kind ? around.kind : join(mark, 'の') + around.kind
  const name = `${kind}「${textOf(tokens, around.from, around.to)}」`
  if (around.kind === 'つなぎ') return `${name}の語。`
  const head = headOf(tokens, reading.brackets, around) === w.i
  if (around.kind === '前置詞句') {
    if (w.pos === '前置詞') return `${name}を作る語。`
    const before = reading.words
      .filter((x) => x.pos === '前置詞' && around.from <= x.i && x.i < w.i)
      .map((x) => tokens[x.i]?.text)
    if (head && before.length > 0) return `前置詞 ${before.join(' ')} の目的語。`
  }
  return `${name}の${head ? '中心' : '中'}の語。`
}

/** 語を含む、いちばん内側の括弧 */
export function innermostAt({ brackets }: Reading, word: number): Bracket | undefined {
  const around = brackets.filter((b) => b.from <= word && word <= b.to)
  return around.sort((a, b) => ancestorsOf(brackets, b).length - ancestorsOf(brackets, a).length)[0]
}

/** やさしい言い方。役割と、種類と働きの 2 つを言う */
export function easySentences(b: Bracket): string[] {
  const out: string[] = []
  if (b.role !== null && b.role !== 'つなぎ') {
    const { label, easy } = roleOf(b.role)
    out.push(`${label}(${roleOf(b.role).name}): ${easy}`)
  }
  if (b.role !== 'V') out.push(`${nameWithFunc(b)}: ${easyWords(b.kind, b.func)}`)
  if (b.pattern !== null) {
    const { n, form, easy } = sentencePattern(b.pattern)
    out.push(`第 ${n} 文型(${form}): ${easy}`)
  }
  return out
}

const nameWithFunc = (b: Bracket): string =>
  b.func !== null && b.func !== '名詞的' ? `${kindOf(b.kind).label}(${b.func})` : b.kind

/** 外側の段から順に、親のあとに子が並ぶ形で返す */
export function inReadingOrder(reading: Reading, parent: number | null = null): Bracket[] {
  return childrenOf(reading.brackets, parent).flatMap((b) => [b, ...inReadingOrder(reading, b.id)])
}
