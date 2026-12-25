/** 図の並べ方。どの語と括弧がどこに来て、矢印キーでどこへ動くかを、画面に触れずに決める */
import { type FUNCS, funcOf, LINK_CODES, POS_CODES } from '../../shared/grammar'
import { isPunct, joinTokens } from '../../shared/tokenize'
import { childrenOf } from '../../shared/tree'
import type { Bracket, Link, Token, Word } from '../../shared/types'

export type Selection = { kind: 'bracket'; id: number } | { kind: 'word'; i: number }

/** 選べるものの名前。解説の NoteKey と同じで、b3 は括弧 3、w3 は語 3 */
export const keyOf = (s: Selection): string => (s.kind === 'word' ? `w${s.i}` : `b${s.id}`)

/** はじめに見せる段の数 */
export const LEVELS = 3

// ---------------------------------------------------------------------------
// 語の列
// ---------------------------------------------------------------------------

/** 語の列。句読点は列を持たず、となりの語に付く */
export type Column = {
  i: number
  text: string
  /** 語の前と後ろに付く句読点 */
  before: string
  after: string
  /** 前の列と空白なしでつながる(do と n’t) */
  joined: boolean
}

export function columnsOf(tokens: readonly Token[]): Column[] {
  const columns: Column[] = []
  /** 次の語に付く句読点 */
  let lead: Token[] = []
  for (const t of tokens) {
    const last = columns.at(-1)
    if (!isPunct(t)) {
      const before = joinTokens([...lead, t]).slice(0, -t.text.length)
      const joined = last !== undefined && (lead[0] ?? t).glue
      columns.push({ i: t.i, text: t.text, before, after: '', joined })
      lead = []
    } else if (!last || lead.length > 0 || opens(tokens, t)) lead.push(t)
    else last.after += t.glue ? t.text : ` ${t.text}`
  }
  const last = columns.at(-1)
  if (last && lead[0]) last.after += (lead[0].glue ? '' : ' ') + joinTokens(lead)
  return columns
}

/** 後ろの語に付く句読点かどうか */
function opens(tokens: readonly Token[], t: Token): boolean {
  if (/^[\p{Ps}\p{Pi}¿¡]/u.test(t.text)) return true
  const next = tokens[t.i + 1]?.glue ?? false
  if (t.glue !== next) return next
  // 向きのない引用符は、奇数個目を開く側とみなす
  if (!/^["'`]/.test(t.text)) return false
  return tokens.filter((x) => x.i < t.i && x.text === t.text).length % 2 === 0
}

/** となりの列とつながっている向き。don’t の do は next、n’t は prev */
export function joinOf(
  columns: readonly Column[],
  n: number,
): 'both' | 'prev' | 'next' | undefined {
  const prev = columns[n]?.joined
  const next = columns[n + 1]?.joined
  return prev && next ? 'both' : prev ? 'prev' : next ? 'next' : undefined
}

/** 範囲に入る列。両端を含む。語が 1 つもなければ null */
export function spanOf(columns: readonly Column[], from: number, to: number): Span | null {
  const first = columns.findIndex((c) => c.i >= from)
  const last = columns.findLastIndex((c) => c.i <= to)
  return first < 0 || last < first ? null : { first, last }
}

export type Span = { first: number; last: number }

const covers = (s: Span, column: number): boolean => s.first <= column && column <= s.last

// ---------------------------------------------------------------------------
// 括弧の段
// ---------------------------------------------------------------------------

/** 括弧と、図の中での位置 */
export type Node = Span & {
  b: Bracket
  /** 段。いちばん外側が 0 */
  depth: number
  parent: Node | null
  children: Node[]
}

export function treeOf(columns: readonly Column[], brackets: readonly Bracket[]): Node[] {
  const level = (parent: Node | null): Node[] =>
    childrenOf(brackets, parent?.b.id ?? null).flatMap((b) => {
      const span = spanOf(columns, b.from, b.to)
      if (!span) return []
      const node: Node = { ...span, b, depth: parent ? parent.depth + 1 : 0, parent, children: [] }
      node.children = level(node)
      return [node]
    })
  return level(null)
}

/** 親のあとに子が続く順に並べる。enter が false を返した括弧の中には入らない */
export const flatten = (nodes: readonly Node[], enter: (n: Node) => boolean = () => true): Node[] =>
  nodes.flatMap((n) => [n, ...(enter(n) ? flatten(n.children, enter) : [])])

/** 自分から外側へ順にたどる */
export const lineOf = (n: Node | null): Node[] => (n ? [n, ...lineOf(n.parent)] : [])

/** 開いた括弧の覚え方。番号は読み直すと変わるので、範囲と種類で覚える */
export const nameOf = ({ b }: Node): string => `${b.from}-${b.to} ${b.kind}`

// ---------------------------------------------------------------------------
// 色
// ---------------------------------------------------------------------------

/** 働きの色。verb は動詞・つなぎ・主節と、形容詞と副詞のほかの語 */
export type Color = (typeof FUNCS)[number]['color'] | 'verb'

export const bracketColor = (b: Bracket): Color => (b.func === null ? 'verb' : funcOf(b.func).color)

export function wordColor(w: Word | undefined): Color {
  const code = w && POS_CODES.toCode.get(w.pos)
  return code === 'adj' || code === 'adv' ? code : 'verb'
}

// ---------------------------------------------------------------------------
// つながり
// ---------------------------------------------------------------------------

/** つながりの端。ちょうど同じ範囲の括弧があれば、番号はその札に付く */
export type End = Span & { no: number; node: Node | null }

export function endsOf(
  columns: readonly Column[],
  nodes: readonly Node[],
  links: readonly Link[],
): End[] {
  return links
    .filter((link) => link.parts.length > 1)
    .flatMap((link, n) =>
      link.parts.flatMap(([from, to]) => {
        const span = spanOf(columns, from, to)
        if (!span) return []
        const same = nodes.filter((x) => x.first === span.first && x.last === span.last)
        const verb = LINK_CODES.toCode.get(link.type) === 'verb'
        const node = (verb && same.find((x) => x.b.role === 'V')) || same[0] || null
        return [{ ...span, no: n + 1, node }]
      }),
    )
}

/** 選んだものが端になっているつながりの、ほかの端 */
export function othersOf(ends: readonly End[], at: Node | number | null): End[] {
  const mine = ends.filter((e) => {
    if (typeof at !== 'number') return at !== null && e.node === at
    return covers(e, at) && (e.node === null || e.first === e.last)
  })
  return ends.filter((e) => !mine.includes(e) && mine.some((m) => m.no === e.no))
}

// ---------------------------------------------------------------------------
// 矢印キー
// ---------------------------------------------------------------------------

const MOVES = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'] as const
export type Move = (typeof MOVES)[number]

export const isMove = (key: string): key is Move => (MOVES as readonly string[]).includes(key)

/**
 * 動く先。行き止まりなら null。
 * came は来た道にあった語の列で、下りるときはその語を含む子を選び、文まで上がるときはその語に戻る
 */
export function moveFrom(
  columns: readonly Column[],
  shown: readonly Node[],
  at: Selection,
  key: Move,
  came: number,
): Selection | null {
  const word = (c: Column | undefined): Selection | null => (c ? { kind: 'word', i: c.i } : null)
  const bracket = (n: Node | undefined): Selection | null =>
    n ? { kind: 'bracket', id: n.b.id } : null

  if (at.kind === 'word') {
    const c = columns.findIndex((x) => x.i === at.i)
    if (key === 'ArrowUp') return null
    if (key === 'ArrowDown') return bracket(shown.find((n) => n.depth === 0 && covers(n, c)))
    return word(columns[neighbour(key, c, columns.length)])
  }

  const node = shown.find((n) => n.b.id === at.id)
  if (!node) return null
  if (key === 'ArrowUp')
    return node.parent
      ? bracket(node.parent)
      : word(columns[covers(node, came) ? came : node.first])
  if (key === 'ArrowDown')
    return bracket(node.children.find((n) => covers(n, came)) ?? node.children[0])
  const row = shown.filter((n) => n.depth === node.depth).sort((a, b) => a.first - b.first)
  return bracket(row[neighbour(key, row.indexOf(node), row.length)])
}

/** 同じ段での行き先の番号。端を越えたら、どこも指さない番号になる */
function neighbour(key: 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End', at: number, count: number) {
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return key === 'ArrowLeft' ? at - 1 : at + 1
}
