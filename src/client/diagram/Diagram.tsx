import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { bracketAria, bracketLabel, coordinationAt, targetText } from '../../shared/describe'
import { joinTokens } from '../../shared/tokenize'
import type { Bracket, Reading, Token } from '../../shared/types'
import {
  bracketColor,
  type Column,
  columnsOf,
  type End,
  endsOf,
  flatten,
  isMove,
  joinOf,
  keyOf,
  LEVELS,
  lineOf,
  moveFrom,
  type Node,
  nameOf,
  othersOf,
  type Selection,
  spanOf,
  treeOf,
  wordColor,
} from './layout'
import { holdView, reveal } from './scroll'
import './diagram.css'

export type DiagramProps = {
  tokens: Token[]
  reading: Reading
  selection: Selection | null
  onSelect: (s: Selection | null) => void
  /** 読み 1 と読み 2 で違う括弧。線を太くする */
  changed?: ReadonlySet<number>
  /** 読み直し中。薄く出す */
  faded?: boolean
}

/** 1 文と、その下に重なる括弧。語と括弧は、押すか矢印キーで選ぶ */
export function Diagram(props: DiagramProps): ReactNode {
  // 別の文になったら、開いた括弧と横の位置をはじめに戻す
  return <Chart key={joinTokens(props.tokens)} {...props} />
}

function Chart({ tokens, reading, selection, onSelect, changed, faded = false }: DiagramProps) {
  const box = useRef<HTMLElement>(null)
  /** 内側を開いた括弧 */
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set())
  /** 最後にフォーカスがあったもの */
  const [last, setLast] = useState<string | null>(null)
  /** 来た道にあった語の列 */
  const came = useRef(0)
  /** 描いたあとにフォーカスを移すもの。pressed は、押して選んだとき */
  const wanted = useRef<{ key: string; pressed: boolean } | null>(null)

  const columns = columnsOf(tokens)
  const words = new Map(reading.words.map((w) => [w.i, w]))
  const top = treeOf(columns, reading.brackets)
  const nodes = flatten(top)
  const isOpen = (n: Node) => n.depth + 1 < LEVELS || opened.has(nameOf(n))
  const shown = flatten(top, isOpen)

  /** 括弧の内側を、その括弧が見えるところまで含めて開く */
  const open = (n: Node | null) => {
    const closed = lineOf(n).filter((x) => !isOpen(x))
    if (closed.length > 0) setOpened(new Set([...opened, ...closed.map(nameOf)]))
  }
  const nodeOf = (s: Selection | null) =>
    (s?.kind === 'bracket' && nodes.find((n) => n.b.id === s.id)) || null

  const node = nodeOf(selection)
  const word = selection?.kind === 'word' ? words.get(selection.i) : undefined
  // 選んだ括弧の内側は、選び終わっても開いたままにする
  open(node)

  // --- 選んだものと結びついているところ ---
  const color = node ? bracketColor(node.b) : wordColor(word)
  const target = (node?.b ?? word)?.target
  const goal = typeof target === 'number' ? goalOf(columns, tokens, reading, target) : null

  const ends = endsOf(columns, nodes, reading.links)
  const others = othersOf(
    ends,
    selection?.kind === 'word' ? columns.findIndex((c) => c.i === selection.i) : node,
  )
  const linked = new Set(others.map((e) => e.no))
  /** 番号を札に付ける端かどうか。括弧が閉じているあいだは、語に付ける */
  const onLabel = (e: End) => e.node !== null && shown.includes(e.node)

  const tintOf = (c: number) => {
    if (goal && goal.first <= c && c <= goal.last) return color
    return others.some((e) => !onLabel(e) && e.first <= c && c <= e.last) ? 'verb' : undefined
  }

  // --- 操作 ---
  const find = (key: string) => box.current?.querySelector<HTMLElement>(`[data-key="${key}"]`)

  /** フォーカスを移す。隠れている括弧なら、開いてから移る */
  const focusOn = (s: Selection, pressed = false) => {
    wanted.current = { key: keyOf(s), pressed }
    open(nodeOf(s)?.parent ?? null)
    find(keyOf(s))?.focus({ preventScroll: true, focusVisible: !pressed })
  }

  const restore = holdView(box.current)
  useLayoutEffect(() => {
    restore()
    const want = wanted.current
    const el = want && find(want.key)
    wanted.current = null
    if (!el || !box.current) return
    if (document.activeElement !== el) el.focus({ preventScroll: true, focusVisible: true })
    // 画面より長い括弧を押したときは、指の下から動かさない
    if (!want.pressed || el.offsetWidth < box.current.clientWidth) reveal(box.current, el)
  })

  const onKeyDown = (s: Selection, e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    if (e.key === 'Escape' && selection) {
      e.preventDefault()
      onSelect(null)
    }
    if (!isMove(e.key)) return
    e.preventDefault()
    const next = moveFrom(columns, shown, s, e.key, came.current)
    if (!next) return
    focusOn(next)
    onSelect(next)
  }

  /** should|n’t|’ve の真ん中の意味が、語の幅からはみ出す長さ。その分、両隣の意味を離す */
  const overhang = (n: number): string | undefined => {
    const c = columns[n]
    if (!c || joinOf(columns, n) !== 'both') return undefined
    const gloss = words.get(c.i)?.gloss ?? ''
    return `${Math.max(0, (gloss.length - c.text.length * 0.55) / 2)}em`
  }

  const keys = new Set([
    ...columns.map((c) => keyOf({ kind: 'word', i: c.i })),
    ...shown.map((n) => keyOf({ kind: 'bracket', id: n.b.id })),
  ])
  /** Tab で入る場所。選んだもの、最後にいたところ、最初の語の順に探す */
  const stop = [selection && keyOf(selection), last].find((k) => k && keys.has(k)) ?? [...keys][0]

  /** 語と括弧に共通の属性 */
  const itemProps = (s: Selection, first: number, end: number) => {
    const key = keyOf(s)
    const on = selection !== null && keyOf(selection) === key
    return {
      'data-key': key,
      'aria-pressed': on,
      tabIndex: key === stop ? 0 : -1,
      onClick: () => {
        // Safari は、ボタンを押してもフォーカスを移さない
        focusOn(s, true)
        onSelect(on ? null : s)
      },
      onFocus: () => {
        setLast(key)
        if (came.current < first || came.current > end) came.current = first
      },
      onKeyDown: (e: KeyboardEvent) => onKeyDown(s, e),
      onKeyUp: (e: KeyboardEvent) => {
        // Tab で入ってきたときも、矢印キーと同じように選ぶ
        if (e.key === 'Tab' && !on) onSelect(s)
      },
    }
  }

  if (columns.length === 0) return null
  return (
    <figure
      ref={box}
      className="dg"
      aria-label={joinTokens(tokens)}
      lang="en"
      tabIndex={-1}
      data-faded={faded || undefined}
    >
      <div className="dg-grid" lang="ja" style={gridStyle(columns)}>
        {columns.map((c, n) => {
          const word = words.get(c.i)
          const tint = tintOf(n)
          const join = joinOf(columns, n)
          const numbers = (
            <Numbers ends={ends.filter((e) => !onLabel(e) && e.last === n)} active={linked} />
          )
          return (
            <button
              key={c.i}
              type="button"
              className="dg-word"
              style={{ gridColumn: n + 1 }}
              data-color={tint ?? wordColor(word)}
              data-tint={tint}
              data-run={runOf(tint, tintOf(n - 1), tintOf(n + 1))}
              data-join={join}
              {...itemProps({ kind: 'word', i: c.i }, n, n)}
            >
              <span className="dg-face">
                <span className="dg-text" lang="en">
                  {join === 'next' && numbers}
                  {c.before && <span aria-hidden="true">{c.before}</span>}
                  {c.text}
                  {c.after && <span aria-hidden="true">{c.after}</span>}
                  {join !== 'next' && numbers}
                </span>
                <span
                  className="dg-gloss"
                  style={{ paddingLeft: overhang(n - 1), paddingRight: overhang(n + 1) }}
                >
                  {word?.gloss}
                </span>
              </span>
            </button>
          )
        })}
        {shown.map((n) => {
          const { main, sub } = bracketLabel(tokens, reading, n.b)
          return (
            <button
              key={`b${n.b.id}`}
              type="button"
              className="dg-bracket"
              style={{ gridColumn: `${n.first + 1} / ${n.last + 2}`, gridRow: n.depth + 2 }}
              data-color={bracketColor(n.b)}
              data-tint={others.some((e) => e.node === n) || undefined}
              data-changed={changed?.has(n.b.id) || undefined}
              aria-label={bracketAria(tokens, reading, n.b)}
              aria-expanded={n.children.length > 0 && n.depth + 1 >= LEVELS ? isOpen(n) : undefined}
              {...itemProps({ kind: 'bracket', id: n.b.id }, n.first, n.last)}
            >
              <span className="dg-hold">
                <span className="dg-label">
                  <span className="dg-main">
                    {main}
                    <Numbers ends={ends.filter((e) => e.node === n)} active={linked} />
                    {n.children.length > 0 && !isOpen(n) && <span className="dg-more" />}
                  </span>
                  <span className="dg-sub">{sub && subText(sub, tokens, reading, n.b)}</span>
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </figure>
  )
}

/** つながりの番号 */
function Numbers({ ends, active }: { ends: End[]; active: ReadonlySet<number> }): ReactNode {
  return ends.map((e) => (
    <span
      key={e.no}
      className="dg-no"
      data-active={active.has(e.no) || undefined}
      aria-hidden="true"
    >
      {e.no}
    </span>
  ))
}

/** 「形容詞的 → people」の people だけを英語にする */
function subText(sub: string, tokens: Token[], reading: Reading, b: Bracket): ReactNode {
  const word = typeof b.target === 'number' ? targetText(tokens, reading, b.target) : ''
  if (word === '' || !sub.endsWith(word)) return sub
  return (
    <>
      {sub.slice(0, -word.length)}
      <span lang="en">{word}</span>
    </>
  )
}

const gridStyle = (columns: readonly Column[]): CSSProperties => ({
  gridTemplateColumns: columns
    .map((_, n) => (joinOf(columns, n) === 'both' ? 'minmax(0, max-content)' : 'max-content'))
    .join(' '),
})

/** かかり先の列。並んだ語句の全体にかかるときは、その全部 */
function goalOf(columns: readonly Column[], tokens: Token[], reading: Reading, target: number) {
  const whole = coordinationAt(tokens, reading, target)
  return spanOf(columns, whole?.from ?? target, whole?.to ?? target)
}

/** 塗りが何語も続くときの、その中での位置 */
function runOf(tint: unknown, prev: unknown, next: unknown): string | undefined {
  if (tint === undefined || (tint !== prev && tint !== next)) return undefined
  return tint !== prev ? 'first' : tint !== next ? 'last' : 'mid'
}
