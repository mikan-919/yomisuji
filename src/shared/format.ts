/**
 * 解析結果を文字で書く形。手本、例文、採点用の正解を、この形で data/ に置く。
 *
 *   S:NP[A storm] V:3:過去[hit] O:NP[the town], M:PCON:結果[V:5[leaving] O:NP[many people] C:PP>people[without power]].
 *   A art ある
 *   many adj 多くの >people
 *   P01 leaving..power そして多くの人が停電した
 *
 * 1 行目が構造で、括弧の中に内側の括弧をそのまま書く。語は英文と照らし合わせるだけで、画面には元の文を出す。
 * モデルに書かせるのは、これより項目の少ない下書き(sketch.ts)
 */
import { defaultFunc, defaultTarget } from './defaults'
import {
  FUNC_CODES,
  type Func,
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
import { childrenOf } from './tree'
import type { Bracket, Hit, Issue, Reading, Token, Word } from './types'

// ---------------------------------------------------------------------------
// 1 行を部品に分ける
// ---------------------------------------------------------------------------

type Chunk = { key: string; marks: string[] }
type Group = { label: string; parts: Part[] }
type Part = Chunk | Group

const isGroup = (p: Part): p is Group => 'parts' in p
const MARK = /#((?:verb|it|cleft|pair)\d*)/g

/** 「札[語 札[語] 語]」を木にする。閉じていなければ open */
function parseParts(line: string): Part[] | 'open' {
  const root: Part[] = []
  const stack = [root]
  for (const [part, label] of line.matchAll(/([^\s[\]]*)\[|\]|[^\s[\]]+/g)) {
    const level = stack.at(-1) as Part[]
    if (part === ']') {
      // 閉じすぎた分は数えない。語の過不足は、あとで英文と比べて見つける
      if (stack.length > 1) stack.pop()
    } else if (label !== undefined) {
      const group: Group = { label, parts: [] }
      level.push(group)
      stack.push(group.parts)
    } else {
      const marks = [...part.matchAll(MARK)].map((m) => m[1] as string)
      level.push({ key: keyOf(part.replace(MARK, '')), marks })
    }
  }
  return stack.length === 1 ? root : 'open'
}

const keyOfParts = (parts: Part[]): string =>
  parts.map((p) => (isGroup(p) ? keyOfParts(p.parts) : p.key)).join('')

export type Label = {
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
// 部品を、語の番号の付いた括弧にする
// ---------------------------------------------------------------------------

export type Placed = {
  brackets: { bracket: Bracket; label: Label }[]
  /** つながりの印と、付いていた範囲 */
  marks: Map<string, [number, number][]>
  issues: Issue[]
}

/**
 * 構造の行を読む。外側の段から順に番号を付ける。
 * 途中までしか書かれていなければ open、英文と合わなければ issues だけを返す
 */
export function placeBrackets(tokens: readonly Token[], line: string): Placed | 'open' {
  const placed: Placed = { brackets: [], marks: new Map(), issues: [] }
  const fail = (check: number, message: string) => {
    placed.issues.push({ check, message })
    return placed
  }
  const parts = parseParts(line)
  if (parts === 'open') return 'open'

  const text = tokens.map((t) => keyOf(t.text)).join('')
  const key = keyOfParts(parts)
  /** 記号を除いた文字の並びの、どこで語が始まり、どこで終わるか */
  const startAt = new Map<number, number>()
  const endAt = new Map<number, number>()
  let at = 0
  for (const t of tokens) {
    const size = keyOf(t.text).length
    if (size === 0) continue
    startAt.set(at, t.i)
    at += size
    endAt.set(at, t.i)
  }
  if (key !== text) {
    if (key !== '' && text.startsWith(key)) return 'open'
    let same = 0
    while (same < key.length && key[same] === text[same]) same++
    const near = [...startAt].findLast(([start]) => start <= same)?.[1] ?? 0
    const rest = spacedText(tokens, near)
    const check = key.length < text.length ? 3 : 1
    return fail(check, `語の順番か数が英文と違う。ここから先を、英文のとおりに写す: ${rest}`)
  }

  const mark = (name: string, from: number, to: number) =>
    placed.marks.set(name, [...(placed.marks.get(name) ?? []), [from, to]])
  let level: { parts: Part[]; start: number; parent: number | null }[] = [
    { parts, start: 0, parent: null },
  ]
  while (level.length > 0) {
    const next: typeof level = []
    for (const { parts, start, parent } of level) {
      let at = start
      for (const part of parts) {
        const size = isGroup(part) ? keyOfParts(part.parts).length : part.key.length
        const from = startAt.get(at)
        const to = endAt.get(at + size)
        const inside = { start: at, parent }
        at += size
        if (!isGroup(part)) {
          for (const name of part.marks) {
            if (from === undefined || to === undefined)
              fail(9, `#${name} の付いた語が、語の切れ目と合わない`)
            else mark(name, from, to)
          }
          continue
        }
        const label = parseLabel(part.label)
        if (from === undefined || to === undefined || from > to) {
          fail(1, `「${part.label}」の括弧が、語の切れ目と合わない`)
          continue
        }
        for (const name of label.marks) {
          if (LINK_CODES.toLabel.has(name.replace(/\d+$/, ''))) mark(name, from, to)
          else fail(4, `「#${name}」は表にない`)
        }
        const id = placed.brackets.length + 1
        const { kind, role, func, sense, pattern } = label
        placed.brackets.push({
          bracket: {
            id,
            parent,
            from,
            to,
            // 種類が読めなかった括弧は、呼んだ側が断る
            kind: kind ?? '名詞句',
            role,
            func,
            target: null,
            sense,
            pattern,
            objectAt: null,
          },
          label,
        })
        next.push({ ...inside, parts: part.parts, parent: id })
      }
    }
    level = next
  }
  return placed
}

/**
 * かかり先などの語を番号に直す。同じ語がいくつもあるときは、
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
// 語と典型構文の行
// ---------------------------------------------------------------------------

const problem = (check: number, message: string): Issue[] => [{ check, message }]

/** 「語 品詞 意味 >かかる語」。next は、次に来るはずの語の番号 */
function readWord(tokens: readonly Token[], line: string, next: number): Word | Issue[] {
  const [text = '', code = '', ...rest] = line.split(/\s+/)
  const last = rest.at(-1) ?? ''
  const target = rest.length > 1 && last.startsWith('>') ? last.slice(1) : null
  const gloss = (target === null ? rest : rest.slice(0, -1)).join('')
  if (code === '' || gloss === '') return problem(4, `読めない行: ${line}`)
  const i = tokens.find((t) => t.i >= next && !isPunct(t) && keyOf(t.text) === keyOf(text))?.i
  if (i === undefined) return problem(1, `英文にない語: ${text}`)
  const to = target === null ? null : resolveWord(tokens, target, i, i, 'after')
  if (target !== null && to === null)
    return problem(1, `「${text}」のかかり先「${target}」が英文にない`)
  return { i, pos: POS_CODES.toLabel.get(code) ?? (code as Pos), gloss, target: to }
}

const HIT = /^(P\d+|idiom|熟語)\s+(\S+?)(?:\.\.+|…)(\S+)\s+(.+)$/

/** 「P01 最初の語..最後の語 意味」。ほかの行なら null */
export function readHit(tokens: readonly Token[], line: string): Hit | Issue[] | null {
  const [, code = '', first = '', last = '', meaning = ''] = line.match(HIT) ?? []
  if (code === '') return null
  const find = (word: string, start: number) => {
    const same = tokens.find((t) => t.i >= start && !isPunct(t) && keyOf(t.text) === keyOf(word))
    return same?.i ?? (/^\d+$/.test(word) ? Number(word) : undefined)
  }
  const from = find(first, 0)
  const to = from === undefined ? undefined : find(last, from)
  if (from === undefined || to === undefined)
    return problem(1, `${code} の範囲「${first}..${last}」が英文にない`)
  const id = code === 'idiom' ? '熟語' : code
  if (id !== '熟語' && !isPatternId(id)) return problem(4, `「${code}」は典型構文の表にない`)
  return { id, from, to, meaning }
}

// ---------------------------------------------------------------------------
// 読む
// ---------------------------------------------------------------------------

export type Read = { readings: Reading[]; why: string | null; issues: Issue[] }

export function readAnalysis(tokens: readonly Token[], text: string): Read {
  const out: Read = { readings: [], why: null, issues: [] }
  for (const block of text.split(/^\s*=+\s*$/m)) {
    const reading: Reading = { brackets: [], words: [], links: [], hits: [] }
    for (const raw of block.split('\n')) {
      const line = raw.trim()
      if (line === '') continue
      const hit = readHit(tokens, line)
      if (/^[?？]/.test(line)) out.why = line.slice(1).trim()
      else if (Array.isArray(hit)) out.issues.push(...hit)
      else if (hit) reading.hits.push(hit)
      else if (/[[\]]/.test(line)) out.issues.push(...readStructure(tokens, reading, line))
      else {
        const word = readWord(tokens, line, (reading.words.at(-1)?.i ?? -1) + 1)
        if (Array.isArray(word)) out.issues.push(...word)
        else reading.words.push(word)
      }
    }
    out.readings.push(reading)
  }
  shareWords(out.readings)
  return out
}

/** 読み 2 で書かれなかった語は、読み 1 と同じ意味とみなす */
export function shareWords([first, second]: Reading[]): Word[] {
  if (!first || !second) return []
  const missing = first.words.filter((w) => !second.words.some((x) => x.i === w.i))
  second.words = [...second.words, ...missing].sort((a, b) => a.i - b.i)
  return missing
}

function readStructure(tokens: readonly Token[], reading: Reading, line: string): Issue[] {
  if (reading.brackets.length > 0) return problem(1, `構造の行が 2 つある: ${line}`)
  const placed = placeBrackets(tokens, line)
  if (placed === 'open') return problem(2, `括弧の数か語が足りない: ${line}`)
  const { issues } = placed
  const brackets = placed.brackets.map((x) => x.bracket)
  for (const { bracket: b, label } of placed.brackets) {
    for (const value of label.unknown) issues.push(...problem(4, `「${value}」は表にない`))
    if (!label.kind && label.unknown.length === 0)
      issues.push(...problem(4, `「${tokens[b.from]?.text} …」に種類がない`))
    b.func ??= defaultFunc(b, brackets)
  }
  for (const { bracket: b, label } of placed.brackets) {
    if (label.target === 'main') b.target = '主節'
    else if (label.target !== null) {
      b.target = resolveWord(tokens, label.target, b.from, b.to, 'before')
      if (b.target === null)
        issues.push(...problem(6, `かかり先「${label.target}」が、括弧の外にない`))
    }
    if (label.objectAt !== null) {
      b.objectAt = resolveWord(tokens, label.objectAt, b.from, b.to, 'before')
      if (b.objectAt === null)
        issues.push(...problem(1, `目的語「${label.objectAt}」が、括弧の外にない`))
    }
  }
  for (const { bracket: b, label } of placed.brackets)
    if (label.target === null) b.target = defaultTarget(tokens, brackets, b)
  reading.brackets = brackets
  reading.links = [...placed.marks].map(([name, parts]) => ({
    type: LINK_CODES.toLabel.get(name.replace(/\d+$/, '')) as LinkType,
    parts: parts.sort((a, b) => a[0] - b[0]),
  }))
  return issues
}

// ---------------------------------------------------------------------------
// 書く
// ---------------------------------------------------------------------------

/** モデルに渡す英文。縮約形だけを空白で分ける(do n’t) */
export function spacedText(tokens: readonly Token[], from = 0, to = tokens.length - 1): string {
  return tokens
    .slice(from, to + 1)
    .map((t, n) => (n === 0 || isTight(tokens, t) ? '' : ' ') + safe(t))
    .join('')
}

/** 前の語と空けずに書く句読点と、開く引用符やかっこのすぐ後ろの語 */
const isTight = (tokens: readonly Token[], t: Token): boolean =>
  t.glue && (isPunct(t) || isPunct(tokens[t.i - 1] ?? ''))

/** 札の [ ] と取り違えないように、英文の角かっこは丸かっこにする */
const safe = (t: Token): string => t.text.replace(/\[/g, '(').replace(/\]/g, ')')

/** 構造の行。札と、語の後ろに付ける印は、呼ぶ側が決める */
export function writeStructure(
  tokens: readonly Token[],
  brackets: readonly Bracket[],
  labelOf: (b: Bracket) => string,
  markOf: (i: number) => string = () => '',
): string {
  const gap = (i: number): string => {
    const t = tokens[i]
    const opening = t?.glue && isPunct(tokens[i - 1] ?? '')
    return i === 0 || opening ? '' : ' '
  }
  const plain = (from: number, to: number): string =>
    tokens
      .slice(from, Math.max(from, to + 1))
      .map((t) => (isTight(tokens, t) ? '' : ' ') + safe(t) + markOf(t.i))
      .join('')
  const level = (parent: number | null, from: number, to: number): string => {
    let out = ''
    let at = from
    for (const b of childrenOf(brackets, parent)) {
      out += `${plain(at, b.from - 1)}${gap(b.from)}${labelOf(b)}[${level(b.id, b.from, b.to)}]`
      at = b.to + 1
    }
    return (out + plain(at, to)).trim()
  }
  return level(null, 0, tokens.length - 1)
}

/** つながりの印。括弧の範囲と同じなら札に、そうでなければ語に付ける */
function markNames({ brackets, links }: Reading) {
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

/** 札の、役割と種類の部分 */
export const shapeOf = (b: Bracket): string => {
  if (b.kind === '動詞のまとまり') return 'V'
  if (b.kind === 'つなぎ') return 'J'
  const kind = KIND_CODES.toCode.get(b.kind) ?? b.kind
  return b.role ? `${ROLE_CODES.toCode.get(b.role) ?? b.role}:${kind}` : kind
}

function labelOf(tokens: readonly Token[], { brackets }: Reading, b: Bracket): string {
  const parts = [shapeOf(b)]
  if (b.func !== defaultFunc(b, brackets) && b.func !== null)
    parts.push(FUNC_CODES.toCode.get(b.func) ?? b.func)
  if (b.pattern) parts.push(String(b.pattern))
  if (b.sense) parts.push(b.sense)
  let label = parts.join(':')
  // 前置詞句のかかり先は、決まりきっているときも必ず書く
  const isUsual = b.kind !== '前置詞句' && b.target === defaultTarget(tokens, brackets, b)
  if (b.target !== null && !isUsual)
    label += `>${b.target === '主節' ? 'main' : wordFor(tokens, b.target, b.from, b.to, 'before')}`
  if (b.objectAt !== null) label += `@${wordFor(tokens, b.objectAt, b.from, b.to, 'before')}`
  return label
}

/** 番号を語に直す。同じ語が近くにあって取り違えるときは、番号のまま書く */
export function wordFor(
  tokens: readonly Token[],
  target: number,
  from: number,
  to: number,
  prefer: 'before' | 'after',
): string {
  const text = tokens[target]?.text ?? String(target)
  return resolveWord(tokens, text, from, to, prefer) === target ? text : String(target)
}

/** 典型構文と熟語の行 */
export function writeHits(tokens: readonly Token[], hits: readonly Hit[]): string[] {
  const name = (i: number, start: number): string => {
    const text = tokens[i]?.text ?? String(i)
    const first = tokens.find((t) => t.i >= start && keyOf(t.text) === keyOf(text))
    return first?.i === i ? text : String(i)
  }
  return hits.map((h) => {
    const id = h.id === '熟語' ? 'idiom' : h.id
    return `${id} ${name(h.from, 0)}..${name(h.to, h.from)} ${h.meaning}`
  })
}

/** 読み 2 では、読み 1 と違う語だけを書く */
export const wordsToWrite = (readings: readonly Reading[], n: number): Word[] =>
  (readings[n]?.words ?? []).filter((w) => {
    const same = n === 0 ? undefined : readings[0]?.words.find((x) => x.i === w.i)
    return !same || JSON.stringify(same) !== JSON.stringify(w)
  })

/** 解析結果の全体 */
export function writeAnalysis(
  tokens: readonly Token[],
  { readings, why }: Pick<Read, 'readings' | 'why'>,
): string {
  const blocks = readings.map((reading, n) => {
    const names = markNames(reading)
    const words = wordsToWrite(readings, n).map((w) => {
      const line = `${tokens[w.i]?.text} ${POS_CODES.toCode.get(w.pos) ?? w.pos} ${w.gloss}`
      return w.target === null ? line : `${line} >${wordFor(tokens, w.target, w.i, w.i, 'after')}`
    })
    const structure = writeStructure(
      tokens,
      reading.brackets,
      (b) => labelOf(tokens, reading, b) + (names.labels.get(b.id) ?? ''),
      (i) => names.words.get(i) ?? '',
    )
    return [structure, ...words, ...writeHits(tokens, reading.hits)].join('\n')
  })
  return [...(why && readings.length > 1 ? [`? ${why}`] : []), blocks.join('\n=\n')].join('\n')
}
