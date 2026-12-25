/**
 * 言語モデルが返す形の読み書き。手本・採点用の正解も同じ形で書く。
 *
 *   S:NP[A storm] V:3:過去[hit] O:NP[the town], M:PCON:結果[leaving many people without power].
 *   V:5[leaving] O:NP[many people] C:PP[without power]
 *   A art ある
 *   many adj 多くの >people
 *   P01 leaving..power そして多くの人が停電した
 *
 * 1 行目がいちばん外側の段。中に括弧がある部分は、次の行から 1 行に 1 つずつ同じ語をもう一度書いて開く。
 * 1 行の中に入れ子で書いてもよい。語は英文と照らし合わせるだけで、画面には元の文を出す。
 */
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
  type LinkType,
  POS_CODES,
  type Pos,
  ROLE_CODES,
  type Role,
} from './grammar'
import { isPunct, keyOf } from './tokenize'
import { childrenOf, headOf, isCoordinated, mainVerbOf } from './tree'
import type { Bracket, Hit, Issue, Link, Reading, Token, Word } from './types'

export type ReaderEvent =
  | { type: 'reading'; reading: number }
  /** 同じ番号の括弧がもう一度届いたら、置き換える */
  | { type: 'bracket'; reading: number; bracket: Bracket }
  | { type: 'links'; reading: number; links: Link[] }
  | { type: 'word'; reading: number; word: Word }
  | { type: 'hit'; reading: number; hit: Hit }
  | { type: 'why'; why: string }
  | { type: 'refused'; reason: string }

// ---------------------------------------------------------------------------
// 1 行を部品に分ける
// ---------------------------------------------------------------------------

type Chunk = { key: string; marks: string[] }
type Group = { label: string; parts: Part[]; from: number; to: number }
type Part = Chunk | Group

const isGroup = (p: Part): p is Group => 'parts' in p
const MARK = /#((?:verb|it|cleft|pair)\d*)/g

/** 「札[語 札[語] 語]」を木にする。括弧の数が合わなければ null */
function parseParts(line: string): Part[] | null {
  const root: Part[] = []
  const stack = [root]
  for (const [part, label] of line.matchAll(/([^\s[\]]*)\[|\]|[^\s[\]]+/g)) {
    const level = stack.at(-1) as Part[]
    if (part === ']') {
      if (stack.length === 1) return null
      stack.pop()
    } else if (label !== undefined) {
      const group: Group = { label, parts: [], from: -1, to: -1 }
      level.push(group)
      stack.push(group.parts)
    } else {
      const marks = [...part.matchAll(MARK)].map((m) => m[1] as string)
      level.push({ key: keyOf(part.replace(MARK, '')), marks })
    }
  }
  return stack.length === 1 ? root : null
}

const keyOfParts = (parts: Part[]): string =>
  parts.map((p) => (isGroup(p) ? keyOfParts(p.parts) : p.key)).join('')

type Label = {
  role: Role | null
  kind: Kind | null
  func: Func | null
  pattern: Bracket['pattern']
  sense: string | null
  target: string | null
  objectAt: string | null
  marks: string[]
  unknown: string[]
}

/** 札を読む。値はどれも別の言葉なので、順番は問わない */
function parseLabel(raw: string): Label {
  const label: Label = {
    role: null,
    kind: null,
    func: null,
    pattern: null,
    sense: null,
    target: null,
    objectAt: null,
    marks: [],
    unknown: [],
  }
  for (const [, op, value] of raw.replace(/^[^\p{L}]+/u, '').matchAll(/([:>@#]?)([^:>@#]+)/gu)) {
    if (value === undefined) continue
    if (op === '>') label.target = value
    else if (op === '@') label.objectAt = value
    else if (op === '#') label.marks.push(value)
    else readValue(label, value)
  }
  return label
}

function readValue(label: Label, value: string) {
  if (value === 'V') {
    label.role = 'V'
    label.kind = '動詞のまとまり'
  } else if (value === 'J') {
    label.role = 'つなぎ'
    label.kind = 'つなぎ'
  } else if (/^[1-5]$/.test(value)) label.pattern = Number(value) as Bracket['pattern']
  else if (KIND_CODES.toLabel.has(value)) label.kind = KIND_CODES.toLabel.get(value) ?? null
  else if (ROLE_CODES.toLabel.has(value)) label.role = ROLE_CODES.toLabel.get(value) ?? null
  else if (FUNC_CODES.toLabel.has(value)) label.func = FUNC_CODES.toLabel.get(value) ?? null
  else if (KIND_CODES.toCode.has(value)) label.kind = value as Kind
  else if (ROLE_CODES.toCode.has(value)) label.role = value as Role
  else if (FUNC_CODES.toCode.has(value)) label.func = value as Func
  else if (isSense(value) || isTense(value)) label.sense = value
  else label.unknown.push(value)
}

// ---------------------------------------------------------------------------
// 省いてよい値。書かれていなければ、ここで決める
// ---------------------------------------------------------------------------

const NOUNY: ReadonlySet<Kind> = new Set<Kind>(['名詞句', '動名詞句', '名詞節'])

function defaultFunc(
  b: Bracket,
  parent: Bracket | undefined,
  inCoordination: boolean,
): Func | null {
  if (b.kind === '動詞のまとまり' || b.kind === 'つなぎ' || b.kind === '主節') return null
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
      if (inCoordination) return parent?.func ?? null
      if (NOUNY.has(b.kind)) return '名詞的'
      if (parent?.kind === '形容詞句' || parent?.kind === '副詞句' || parent?.role === 'V')
        return '副詞的'
      return '形容詞的'
    default:
      return null
  }
}

/** 文の形だけから決まるかかり先。決まらなければ null */
export function defaultTarget(
  tokens: readonly Token[],
  brackets: readonly Bracket[],
  b: Bracket,
): Bracket['target'] {
  const parent = brackets.find((x) => x.id === b.parent)
  if (parent && b.role === null && isCoordinated(brackets, parent)) return parent.target
  if (b.role === '同格') return parent ? headOf(tokens, brackets, parent) : null
  if (b.func === null || b.func === '名詞的') return null
  if (b.role === 'C') return subjectOf(tokens, brackets, b)
  if (b.role === 'M' && (b.kind === '副詞節' || b.kind === '分詞構文')) {
    if (!parent || parent.kind === '主節') return '主節'
    const v = childrenOf(brackets, parent.id).find((x) => x.role === 'V' && x.pattern !== null)
    return v ? mainVerbOf(tokens, v) : null
  }
  if (b.role === null && parent) return headOf(tokens, brackets, parent)
  return null
}

/** C が説明する語。第 5 文型なら O、それ以外は S。S が外側にあるときは、外へたどる */
function subjectOf(
  tokens: readonly Token[],
  brackets: readonly Bracket[],
  c: Bracket,
): number | null {
  const level = childrenOf(brackets, c.parent)
  const verbs = level.filter((x) => x.role === 'V' && x.pattern !== null)
  const v = verbs.filter((x) => x.from < c.from).at(-1) ?? verbs[0]
  if (!v || (v.pattern === 5 && !isPassive(v.sense))) {
    const start = v && v !== verbs[0] ? v.from : 0
    const o = level.find((x) => x.role === 'O' && x.from >= start)
    if (o) return headOf(tokens, brackets, o)
    if (v && v.objectAt !== null) return v.objectAt
  }
  const s = level.find((x) => x.role === 'S')
  if (s) return headOf(tokens, brackets, s)

  const parent = brackets.find((x) => x.id === c.parent)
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
  const parent = brackets.find((x) => x.id === b.parent)
  return parent ? outerSubject(tokens, brackets, parent) : null
}

// ---------------------------------------------------------------------------
// 語を番号に直す
// ---------------------------------------------------------------------------

/**
 * かかり先の語を番号に直す。同じ語がいくつもあるときは、
 * 括弧なら前のいちばん近いもの、語なら後ろのいちばん近いものを選ぶ
 */
export function resolveWord(
  tokens: readonly Token[],
  word: string,
  from: number,
  to: number,
  prefer: 'before' | 'after',
): number | null {
  const key = keyOf(word)
  const same = tokens.filter((t) => key !== '' && keyOf(t.text) === key)
  const before = same.filter((t) => t.i < from).at(-1)?.i
  const after = same.find((t) => t.i > to)?.i
  const found = prefer === 'before' ? (before ?? after) : (after ?? before)
  if (found !== undefined) return found
  return /^\d+$/.test(word) ? Number(word) : null
}

// ---------------------------------------------------------------------------
// 読む
// ---------------------------------------------------------------------------

/** 届いた行を順に読んで、解析結果を組み立てる */
export class AnalysisReader {
  readonly readings: Reading[] = []
  readonly issues: Issue[] = []
  why: string | null = null
  refused: string | null = null

  /** 記号を除いた語をつないだもの */
  private readonly text: string
  private readonly startAt = new Map<number, number>()
  private readonly endAt = new Map<number, number>()
  private readonly wordList: number[] = []
  /** 次に意味が届くはずの語 */
  private nextWord = 0
  private opened = new Set<number>()
  /** かかり先が省かれていた括弧。内側の括弧が届くと、中心の語が変わることがある */
  private implicit = new Set<number>()
  private marks = new Map<string, [number, number][]>()

  constructor(readonly tokens: readonly Token[]) {
    let at = 0
    for (const t of tokens) {
      const key = keyOf(t.text)
      if (key === '') continue
      this.wordList.push(t.i)
      this.startAt.set(at, t.i)
      at += key.length
      this.endAt.set(at, t.i)
    }
    this.text = tokens.map((t) => keyOf(t.text)).join('')
  }

  private get n(): number {
    return this.readings.length - 1
  }

  private get now(): Reading {
    if (this.readings.length === 0) this.startReading()
    return this.readings.at(-1) as Reading
  }

  private startReading() {
    this.readings.push({ brackets: [], words: [], links: [], hits: [] })
    this.nextWord = 0
    this.opened = new Set()
    this.implicit = new Set()
    this.marks = new Map()
  }

  private fail(check: number, message: string): [] {
    this.issues.push({ check, message })
    return []
  }

  /** 1 行を読む。読めなかったときは issues に足す */
  push(raw: string): ReaderEvent[] {
    const line = raw.trim()
    if (line === '' || line.startsWith('```')) return []
    if (/^=+$/.test(line)) {
      if (this.now.brackets.length === 0) return []
      const closing = this.closeReading()
      this.startReading()
      return [...closing, { type: 'reading', reading: this.n }]
    }
    if (/^[?？]\s*\S/.test(line)) {
      this.why = line.replace(/^[?？]\s*/, '')
      return [{ type: 'why', why: this.why }]
    }
    if (/^!\s*\S/.test(line)) {
      this.refused = line.replace(/^!\s*/, '')
      return [{ type: 'refused', reason: this.refused }]
    }
    const hit = line.match(/^(P\d+|idiom|熟語)\s+(\S+?)(?:\.\.+|…)(\S+)\s+(.+)$/)
    if (hit) return this.readHit(hit[1] ?? '', hit[2] ?? '', hit[3] ?? '', hit[4] ?? '')
    if (/[[\]]/.test(line)) return this.readStructure(line)
    return this.readWord(line)
  }

  /** 全部の行が届いたあとに 1 回呼ぶ */
  finish(): ReaderEvent[] {
    if (this.refused) return []
    const events = this.closeReading()
    // 読み 2 で書かれなかった語は、読み 1 と同じ意味とみなす
    const [first, ...others] = this.readings
    for (const [n, reading] of others.entries()) {
      for (const word of first?.words ?? []) {
        if (reading.words.some((w) => w.i === word.i)) continue
        reading.words.push(word)
        events.push({ type: 'word', reading: n + 1, word })
      }
      reading.words.sort((a, b) => a.i - b.i)
    }
    return events
  }

  private closeReading(): ReaderEvent[] {
    const links: Link[] = [...this.marks].map(([mark, parts]) => ({
      type: LINK_CODES.toLabel.get(mark.replace(/\d+$/, '')) as LinkType,
      parts: parts.sort((a, b) => a[0] - b[0]),
    }))
    this.now.links = links
    return links.length > 0 ? [{ type: 'links', reading: this.n, links }] : []
  }

  // --- 括弧 ---------------------------------------------------------------

  private readStructure(line: string): ReaderEvent[] {
    const parts = parseParts(line)
    if (!parts) return this.fail(2, `括弧の数が合わない: ${line}`)
    const reading = this.now
    const key = keyOfParts(parts)
    let parent: Bracket | null = null
    let at = 0
    if (reading.brackets.length === 0) {
      if (key !== this.text) return this.fail(...this.mismatch(key))
    } else {
      const found = reading.brackets.find(
        (b) => !this.opened.has(b.id) && this.keyBetween(b.from, b.to) === key,
      )
      if (!found) return this.fail(1, `どの括弧の中身でもない行: ${line}`)
      parent = found
      at = this.offsetOf(found.from)
      this.opened.add(found.id)
    }
    this.measure(parts, at)
    return this.place(parts, parent)
  }

  private mismatch(key: string): [number, string] {
    let same = 0
    while (same < key.length && key[same] === this.text[same]) same++
    const near = this.wordList.findLast((i) => this.offsetOf(i) <= same) ?? 0
    const word = this.tokens[near]?.text ?? ''
    return key.length < this.text.length
      ? [3, `いちばん外側の段で、「${word}」の近くの語が抜けている`]
      : [1, `「${word}」の近くに、英文にない語がある`]
  }

  private offsetOf(token: number): number {
    for (const [at, i] of this.startAt) if (i === token) return at
    return -1
  }

  private keyBetween(from: number, to: number): string {
    return this.tokens
      .slice(from, to + 1)
      .map((t) => keyOf(t.text))
      .join('')
  }

  /** 括弧と印が、文字の並びのどこにあるかを測る */
  private measure(parts: Part[], start: number): number {
    let at = start
    for (const part of parts) {
      if (isGroup(part)) {
        part.from = at
        at = this.measure(part.parts, at)
        part.to = at
      } else {
        for (const mark of part.marks) {
          const from = this.startAt.get(at)
          const to = this.endAt.get(at + part.key.length)
          if (from === undefined || to === undefined)
            this.fail(9, `#${mark} の付いた語が、語の切れ目と合わない`)
          else this.addMark(mark, from, to)
        }
        at += part.key.length
      }
    }
    return at
  }

  private addMark(mark: string, from: number, to: number) {
    const parts = this.marks.get(mark) ?? []
    if (!parts.some(([a, b]) => a === from && b === to)) parts.push([from, to])
    this.marks.set(mark, parts)
  }

  /** 部品を括弧にする。外側の段から順に並べる */
  private place(parts: Part[], parent: Bracket | null): ReaderEvent[] {
    const reading = this.now
    const events: ReaderEvent[] = []
    let level: { parts: Part[]; parent: Bracket | null }[] = [{ parts, parent }]
    while (level.length > 0) {
      const next: typeof level = []
      for (const { parts, parent } of level) {
        const added: { bracket: Bracket; label: Label }[] = []
        for (const group of parts.filter(isGroup)) {
          const bracket = this.toBracket(group, parent)
          if (!bracket) continue
          reading.brackets.push(bracket.bracket)
          added.push(bracket)
          if (group.parts.some(isGroup)) {
            this.opened.add(bracket.bracket.id)
            next.push({ parts: group.parts, parent: bracket.bracket })
          }
        }
        for (const x of added) this.fill(x.bracket, x.label, parent)
        for (const { bracket } of added) events.push({ type: 'bracket', reading: this.n, bracket })
      }
      level = next
    }
    for (const b of reading.brackets.filter((x) => this.implicit.has(x.id))) {
      const target = defaultTarget(this.tokens, reading.brackets, b)
      if (target === b.target) continue
      b.target = target
      const sent = events.some((e) => e.type === 'bracket' && e.bracket.id === b.id)
      if (!sent) events.push({ type: 'bracket', reading: this.n, bracket: b })
    }
    return events
  }

  private toBracket(
    group: Group,
    parent: Bracket | null,
  ): { bracket: Bracket; label: Label } | null {
    const label = parseLabel(group.label)
    const from = this.startAt.get(group.from)
    const to = this.endAt.get(group.to)
    if (from === undefined || to === undefined || from > to) {
      this.fail(1, `「${group.label}」の括弧が、語の切れ目と合わない`)
      return null
    }
    for (const value of label.unknown) this.fail(4, `「${value}」は表にない`)
    if (!label.kind) {
      if (label.unknown.length === 0) this.fail(4, `「${group.label}」に種類がない`)
      return null
    }
    const bracket: Bracket = {
      id: this.now.brackets.length + 1,
      parent: parent?.id ?? null,
      from,
      to,
      kind: label.kind,
      role: label.role,
      func: label.func,
      target: null,
      sense: label.sense,
      pattern: label.pattern,
      objectAt: null,
    }
    for (const mark of label.marks) {
      if (LINK_CODES.toLabel.has(mark.replace(/\d+$/, ''))) this.addMark(mark, from, to)
      else this.fail(4, `「#${mark}」は表にない`)
    }
    return { bracket, label }
  }

  /** 省かれた働きとかかり先を決め、語で書かれたかかり先を番号に直す */
  private fill(b: Bracket, label: Label, parent: Bracket | null) {
    const { brackets } = this.now
    b.func ??= defaultFunc(
      b,
      parent ?? undefined,
      parent !== null && isCoordinated(brackets, parent),
    )
    if (label.target === null) {
      b.target = defaultTarget(this.tokens, brackets, b)
      this.implicit.add(b.id)
    } else if (label.target === 'main' || label.target === '主節') b.target = '主節'
    else {
      b.target = resolveWord(this.tokens, label.target, b.from, b.to, 'before')
      if (b.target === null) this.fail(6, `かかり先「${label.target}」が、括弧の外にない`)
    }
    if (label.objectAt !== null) {
      b.objectAt = resolveWord(this.tokens, label.objectAt, b.from, b.to, 'before')
      if (b.objectAt === null) this.fail(1, `目的語「${label.objectAt}」が、括弧の外にない`)
    }
  }

  // --- 語 -----------------------------------------------------------------

  private readWord(line: string): ReaderEvent[] {
    const [text = '', code = '', ...rest] = line.split(/\s+/)
    const last = rest.at(-1) ?? ''
    const target = rest.length > 1 && last.startsWith('>') ? last.slice(1) : null
    const gloss = (target === null ? rest : rest.slice(0, -1)).join('')
    if (code === '' || gloss === '') return this.fail(4, `読めない行: ${line}`)
    const key = keyOf(text)
    const at = this.wordList.findIndex(
      (i, n) => n >= this.nextWord && keyOf(this.tokens[i]?.text ?? '') === key,
    )
    const i = this.wordList[at]
    if (key === '') return []
    if (i === undefined) return this.fail(1, `英文にない語: ${text}`)
    this.nextWord = at + 1
    const pos = POS_CODES.toLabel.get(code) ?? (code as Pos)
    const word: Word = { i, pos, gloss, target: null }
    if (target !== null) {
      word.target = resolveWord(this.tokens, target, i, i, 'after')
      if (word.target === null) this.fail(1, `「${text}」のかかり先「${target}」が英文にない`)
    }
    this.now.words.push(word)
    return [{ type: 'word', reading: this.n, word }]
  }

  // --- 典型構文 -------------------------------------------------------------

  private readHit(code: string, first: string, last: string, meaning: string): ReaderEvent[] {
    const find = (word: string, start: number) => {
      const key = keyOf(word)
      const same = this.tokens.find((t) => t.i >= start && key !== '' && keyOf(t.text) === key)
      return same?.i ?? (/^\d+$/.test(word) ? Number(word) : undefined)
    }
    const from = find(first, 0)
    const to = from === undefined ? undefined : find(last, from)
    if (from === undefined || to === undefined)
      return this.fail(1, `${code} の範囲「${first}..${last}」が英文にない`)
    const id = code === 'idiom' ? '熟語' : code
    if (id !== '熟語' && !isPatternId(id)) return this.fail(4, `「${code}」は典型構文の表にない`)
    const hit: Hit = { id, from, to, meaning }
    this.now.hits.push(hit)
    return [{ type: 'hit', reading: this.n, hit }]
  }
}

/** まとめて読む */
export function readAnalysis(tokens: readonly Token[], text: string): AnalysisReader {
  const reader = new AnalysisReader(tokens)
  for (const line of text.split('\n')) reader.push(line)
  reader.finish()
  return reader
}

// ---------------------------------------------------------------------------
// 書く
// ---------------------------------------------------------------------------

/** モデルに渡す英文。縮約形だけを空白で分ける(do n’t) */
export function spacedText(tokens: readonly Token[], from = 0, to = tokens.length - 1): string {
  return tokens
    .slice(from, to + 1)
    .map(
      (t, n) =>
        (n === 0 || (t.glue && (isPunct(t) || afterOpening(tokens, t))) ? '' : ' ') + safe(t),
    )
    .join('')
}

/** 開く引用符やかっこの直後かどうか */
const afterOpening = (tokens: readonly Token[], t: Token): boolean =>
  isPunct(tokens[t.i - 1] ?? '') && t.glue

/** 札の [ ] と取り違えないように、英文の角かっこは丸かっこにする */
const safe = (t: Token): string => t.text.replace(/\[/g, '(').replace(/\]/g, ')')

export type WriteOptions = {
  /** 入れ子を 1 行で書くか、段ごとに行を分けるか */
  style: 'nested' | 'levels'
}

/** 構造だけを書く */
export function writeStructure(
  tokens: readonly Token[],
  reading: Reading,
  { style }: WriteOptions,
): string {
  const { brackets } = reading
  const queue: Bracket[] = []
  const names = linkNames(reading)

  const level = (parent: number | null, from: number, to: number): string => {
    const out: string[] = []
    let at = from
    for (const b of childrenOf(brackets, parent)) {
      out.push(plain(at, b.from - 1))
      const inside = childrenOf(brackets, b.id)
      const deep = style === 'nested' && inside.length > 0
      if (style === 'levels' && inside.length > 0) queue.push(b)
      // 段ごとに書くときは、語の印を開いた行だけに付ける
      const body = deep ? level(b.id, b.from, b.to) : plain(b.from, b.to, inside.length === 0)
      out.push(gap(b.from), `${labelOf(tokens, reading, b, names)}[${body.trim()}]`)
      at = b.to + 1
    }
    out.push(plain(at, to))
    return out.join('').trim()
  }

  const gap = (i: number): string => {
    const t = tokens[i]
    return i === 0 || (t && afterOpening(tokens, t)) ? '' : ' '
  }

  const plain = (from: number, to: number, marked = true): string => {
    let out = ''
    for (const t of tokens.slice(from, Math.max(from, to + 1))) {
      const joined = t.glue && (isPunct(t) || afterOpening(tokens, t))
      out += (joined ? '' : ' ') + safe(t) + (marked ? (names.words.get(t.i) ?? '') : '')
    }
    return out
  }

  const lines = [level(null, 0, tokens.length - 1)]
  for (let b = queue.shift(); b; b = queue.shift()) lines.push(level(b.id, b.from, b.to))
  return lines.join('\n')
}

/** つながりの印。括弧の範囲と同じなら札に、そうでなければ語に付ける */
function linkNames({ brackets, links }: Reading) {
  const words = new Map<number, string>()
  const labels = new Map<number, string>()
  const seen = new Map<string, number>()
  for (const link of links) {
    const code = LINK_CODES.toCode.get(link.type) ?? ''
    const n = (seen.get(code) ?? 0) + 1
    seen.set(code, n)
    const mark = `#${code}${n > 1 ? n : ''}`
    for (const [from, to] of link.parts) {
      const b = brackets.find((x) => x.from === from && x.to === to)
      if (b) labels.set(b.id, (labels.get(b.id) ?? '') + mark)
      else words.set(from, (words.get(from) ?? '') + mark)
    }
  }
  return { words, labels }
}

function labelOf(
  tokens: readonly Token[],
  { brackets }: Reading,
  b: Bracket,
  names: ReturnType<typeof linkNames>,
): string {
  const parent = brackets.find((x) => x.id === b.parent)
  const segments: string[] = []
  if (b.kind === '動詞のまとまり') segments.push('V')
  else if (b.kind === 'つなぎ') segments.push('J')
  else {
    if (b.role) segments.push(ROLE_CODES.toCode.get(b.role) ?? b.role)
    segments.push(KIND_CODES.toCode.get(b.kind) ?? b.kind)
  }
  const usual = defaultFunc(b, parent, parent !== undefined && isCoordinated(brackets, parent))
  if (b.func !== usual) segments.push(b.func ? (FUNC_CODES.toCode.get(b.func) ?? b.func) : '')
  if (b.pattern) segments.push(String(b.pattern))
  if (b.sense) segments.push(b.sense)
  let label = segments.filter((s) => s !== '').join(':')
  // 前置詞句のかかり先は、決まりきっているときも必ず書く
  if (
    b.target !== null &&
    (b.kind === '前置詞句' || b.target !== defaultTarget(tokens, brackets, b))
  )
    label += `>${b.target === '主節' ? 'main' : wordFor(tokens, b.target, b.from, b.to, 'before')}`
  if (b.objectAt !== null) label += `@${wordFor(tokens, b.objectAt, b.from, b.to, 'before')}`
  return label + (names.labels.get(b.id) ?? '')
}

/** 番号を語に直す。同じ語が近くにあって取り違えるときは、番号のまま書く */
function wordFor(
  tokens: readonly Token[],
  target: number,
  from: number,
  to: number,
  prefer: 'before' | 'after',
): string {
  const text = tokens[target]?.text ?? String(target)
  return resolveWord(tokens, text, from, to, prefer) === target ? text : String(target)
}

/** 語の行 */
export function writeWords(tokens: readonly Token[], words: readonly Word[]): string {
  return words
    .map((w) => {
      const line = `${tokens[w.i]?.text} ${POS_CODES.toCode.get(w.pos) ?? w.pos} ${w.gloss}`
      return w.target === null ? line : `${line} >${wordFor(tokens, w.target, w.i, w.i, 'after')}`
    })
    .join('\n')
}

/** 典型構文の行 */
export function writeHits(tokens: readonly Token[], hits: readonly Hit[]): string {
  const name = (i: number, start: number): string => {
    const text = tokens[i]?.text ?? String(i)
    const first = tokens.find((t) => t.i >= start && keyOf(t.text) === keyOf(text))
    return first?.i === i ? text : String(i)
  }
  return hits
    .map((h) => {
      const id = h.id === '熟語' ? 'idiom' : h.id
      return `${id} ${name(h.from, 0)}..${name(h.to, h.from)} ${h.meaning}`
    })
    .join('\n')
}

/** 解析結果の全体を、モデルが返す形で書く */
export function writeAnalysis(
  tokens: readonly Token[],
  { readings, why }: { readings: readonly Reading[]; why: string | null },
  options: WriteOptions,
): string {
  const blocks = readings.map((reading, n) => {
    const first = readings[0]
    const words =
      n === 0
        ? reading.words
        : reading.words.filter((w) => {
            const same = first?.words.find((x) => x.i === w.i)
            return !same || JSON.stringify(same) !== JSON.stringify(w)
          })
    return [
      writeStructure(tokens, reading, options),
      writeWords(tokens, words),
      writeHits(tokens, reading.hits),
    ]
      .filter((s) => s !== '')
      .join('\n')
  })
  return [...(why && readings.length > 1 ? [`? ${why}`] : []), blocks.join('\n=\n')].join('\n')
}
