/**
 * モデルに書かせる下書き。解析結果のうち、モデルにしか決められないものだけを書く。
 *
 *   S:NP[A storm] V:過去[hit] O:NP[the town], M:PCON:結果[V[leaving] O:NP[many people] C:PP[without power]].
 *   A art ある
 *   storm n 嵐が
 *   idiom look..after 〜の世話をする
 *
 * 文型、助動詞のある時制、かかり先、つながり、典型構文は、complete.ts と detect.ts が足す。
 * 見出しを付ける、行を分けるなど、意味の変わらない書き方の違いは受け止める
 */
import { checkReading, GLOSS_MAX } from './check'
import { complete } from './complete'
import { defaultWordTarget } from './defaults'
import { findPatterns } from './detect'
import {
  type Label,
  placeBrackets,
  readHit,
  resolveWord,
  shapeOf,
  shareWords,
  spacedText,
  wordFor,
  wordsToWrite,
  writeHits,
  writeStructure,
} from './format'
import { isSense, isTense, KIND_CODES, type Kind, POS_CODES, type Pos } from './grammar'
import { isPunct, keyOf } from './tokenize'
import { childrenOf, innermostAt, verbGroups } from './tree'
import type { Bracket, Hit, Issue, Link, Reading, Token, Word } from './types'
import { onlyAuxiliaries, tenseOf } from './verbs'

export type ReaderEvent =
  | { type: 'reading'; reading: number }
  | { type: 'bracket'; reading: number; bracket: Bracket }
  | { type: 'links'; reading: number; links: Link[] }
  | { type: 'word'; reading: number; word: Word }
  | { type: 'hit'; reading: number; hit: Hit }
  | { type: 'why'; why: string }
  | { type: 'refused'; reason: string }

// ---------------------------------------------------------------------------
// 言い方の違いを、表の言葉に直す
// ---------------------------------------------------------------------------

const table = <T extends string>(rows: Record<T, string>): ReadonlyMap<string, T> =>
  new Map(
    (Object.entries(rows) as [T, string][]).flatMap(([to, from]) =>
      from.split(' ').map((x): [string, T] => [x, to]),
    ),
  )

const KIND_ALIASES = table<string>({
  NP: 'N NOUN PRON DP n noun pron pronoun',
  ADJP: 'ADJ adj adjective AdjP',
  ADVP: 'ADV adv adverb AdvP',
  PP: 'P PREP prep',
  INF: 'TO TOINF INFP to',
  GER: 'GERUND GERP ger',
  PART: 'PARTP PTCP ved ving',
  J: 'CONJ conj',
})

const SENSE_ALIASES = table<string>({
  時: '時間 期間 時期 日時 時点',
  場所: '方向 起点 終点 目的地 出発点 到達点 着点 位置 範囲',
  様態: '状態 様子 仕方 方法 資格 役割 立場',
  手段: '道具 材料 方式',
  程度: '度合い 強調 差',
  相手: '同伴 受け手 受益者',
  動作主: '行為者 主体',
  対象: '話題 内容 関連 妨害 関係',
  理由: '根拠',
  条件: '仮定',
  譲歩: '逆接 対比',
  比較: '基準',
  頻度: '回数',
  判断: '感想 話し手の判断 評価',
  結果: '帰結',
  追加: '付加',
})

const POS_ALIASES = table<string>({
  n: 'noun N NOUN propn PROPN num 数詞',
  pron: 'pronoun PRON',
  art: 'article det DET ART',
  adj: 'adjective ADJ',
  adv: 'adverb ADV',
  v: 'verb V VERB',
  aux: 'modal AUX be',
  ving: 'participle pres',
  ved: 'pp past',
  ger: 'gerund',
  prep: 'preposition PREP P',
  conj: 'conjunction CONJ J',
  rel: 'relative',
  wh: 'interrogative',
  intj: 'interjection INTJ',
})

/** 札に種類がなければ、語の形と役割から決める */
function kindFor(label: Label, first: string, size: number): Kind | null {
  const code = label.unknown.map((x) => KIND_ALIASES.get(x)).find((x) => x)
  const known = label.kind ?? (code ? KIND_CODES.toLabel.get(code) : undefined)
  if (known) return known
  if (!label.role) return null
  if (first === 'to' && size > 1) return '不定詞句'
  if (label.role === 'S' || label.role === 'O') return '名詞句'
  if (label.role === 'M' && size === 1) return '副詞句'
  return null
}

/** 品詞の「rel」を札に書いた関係詞や疑問詞に、節の中での役割を付ける */
function asRelative(label: Label, word: string, next: Label['role']) {
  if (label.kind || label.role || !label.unknown.some((x) => /^(?:rel|wh)$/i.test(x))) return
  const [, sense] = word.match(/^(?:where|when|why|how)$/) ? [word, ADVERBIAL[word]] : []
  label.role = sense ? 'M' : next === 'V' ? 'S' : 'O'
  label.kind = sense ? '副詞句' : '名詞句'
  label.sense = sense ?? null
}
const ADVERBIAL: Readonly<Record<string, string>> = {
  where: '場所',
  when: '時',
  why: '理由',
  how: '様態',
}

const senseFor = (label: Label): string | null =>
  label.sense ?? label.unknown.map((x) => SENSE_ALIASES.get(x)).find((x) => x) ?? null

// ---------------------------------------------------------------------------
// 読む
// ---------------------------------------------------------------------------

/** 届いた行を順に読んで、解析結果を組み立てる */
export class SketchReader {
  readonly readings: Reading[] = []
  /** 読み 1 の、読めなかったところ */
  readonly issues: Issue[] = []
  /** 読み 2 の、読めなかったところ。あれば読み 2 を出さない */
  private readonly doubts: Issue[] = []
  why: string | null = null
  refused: string | null = null
  /** 途中で改行された構造の行 */
  private pending = ''

  constructor(readonly tokens: readonly Token[]) {}

  private get now(): Reading {
    if (this.readings.length === 0) this.startReading()
    return this.readings.at(-1) as Reading
  }

  private startReading() {
    this.readings.push({ brackets: [], words: [], links: [], hits: [] })
  }

  private fail(check: number, message: string): [] {
    const list = this.readings.length > 1 ? this.doubts : this.issues
    list.push({ check, message })
    return []
  }

  /** 1 行を読む。読み 2 は、全部そろって検査に通るまで出さない */
  push(raw: string): ReaderEvent[] {
    const events = this.read(raw)
    return this.readings.length > 1 ? [] : events
  }

  private read(raw: string): ReaderEvent[] {
    const line = raw.trim().replace(/^(?:[-*・]|\d+[.)])\s+/, '')
    if (line === '' || line.startsWith('```')) return []
    const { now } = this
    if (/^=+$/.test(line)) {
      if (now.brackets.length === 0 || this.readings.length > 1) return []
      this.startReading()
      return []
    }
    if (/^[?？]\s*\S/.test(line)) {
      this.why = line.slice(1).trim().replace(/。$/, '')
      return []
    }
    if (/^!\s*\S/.test(line)) {
      this.refused = line.slice(1).trim()
      return [{ type: 'refused', reason: this.refused }]
    }
    const reading = this.readings.length - 1
    const hit = readHit(this.tokens, line)
    // 熟語の範囲が英文になければ、書かなかったものとみなす
    if (Array.isArray(hit)) return []
    if (hit) {
      if (hit.id !== '熟語') return []
      now.hits.push(hit)
      return [{ type: 'hit', reading, hit }]
    }
    if (now.brackets.length === 0) {
      if (/[[\]]/.test(line) || this.pending !== '') return this.readStructure(line)
      return []
    }
    return this.readWords(line).map((word) => ({ type: 'word', reading, word }))
  }

  /** 全部の行が届いたあとに 1 回呼ぶ */
  finish(): ReaderEvent[] {
    if (this.refused) return []
    if (this.pending !== '') this.fail(2, `括弧が閉じていないか、語が足りない: ${this.pending}`)
    const [first, second] = this.readings
    if (!first || !second) return this.dropSecond()
    shareWords(this.readings)
    const shape = (r: Reading) => JSON.stringify([r.brackets, r.words])
    const isGood =
      this.why !== null &&
      this.doubts.length === 0 &&
      checkReading(this.tokens, second).length === 0 &&
      shape(first) !== shape(second)
    if (!isGood) return this.dropSecond()
    return [
      { type: 'why', why: this.why ?? '' },
      { type: 'reading', reading: 1 },
      ...this.structureEvents(second, 1),
      ...second.words.map((word): ReaderEvent => ({ type: 'word', reading: 1, word })),
    ]
  }

  private dropSecond(): [] {
    this.readings.length = Math.min(1, this.readings.length)
    this.why = null
    return []
  }

  private structureEvents({ brackets, links, hits }: Reading, reading: number): ReaderEvent[] {
    return [
      ...brackets.map((bracket): ReaderEvent => ({ type: 'bracket', reading, bracket })),
      ...(links.length > 0 ? [{ type: 'links' as const, reading, links }] : []),
      ...hits.map((hit): ReaderEvent => ({ type: 'hit', reading, hit })),
    ]
  }

  // --- 構造 -----------------------------------------------------------------

  private readStructure(line: string): ReaderEvent[] {
    const { tokens, now } = this
    const text = `${this.pending} ${line}`.trim()
    const placed = placeBrackets(tokens, text)
    if (placed === 'open') {
      this.pending = text
      return []
    }
    this.pending = ''
    for (const { check, message } of placed.issues) this.fail(check, message)
    const brackets: Bracket[] = []
    for (const [n, { bracket: b, label }] of placed.brackets.entries()) {
      const words = tokens.slice(b.from, b.to + 1).filter((t) => !isPunct(t))
      const next = placed.brackets[n + 1]
      asRelative(label, keyOf(words[0]?.text ?? ''), next?.label.role ?? null)
      const kind = kindFor(label, keyOf(words[0]?.text ?? ''), words.length)
      if (!kind) this.fail(4, `「${words.map((t) => t.text).join(' ')}」に、役割と種類の札がない`)
      const sense = senseFor(label)
      const isVerb = kind === '動詞のまとまり'
      const at = label.objectAt
      const to = label.target
      brackets.push({
        ...b,
        kind: kind ?? '名詞句',
        role: isVerb ? 'V' : kind === 'つなぎ' ? 'つなぎ' : label.role,
        func: null,
        sense: sense && (isVerb ? isTense(sense) : isSense(sense)) ? sense : null,
        pattern: null,
        target: to === null ? null : resolveWord(tokens, to, b.from, b.to, 'before'),
        objectAt: at && isVerb ? resolveWord(tokens, at, b.from, b.to, 'before') : null,
      })
    }
    if (this.issues.length > 0 || this.doubts.length > 0) return []

    const done = complete(tokens, brackets)
    now.brackets = done.brackets
    now.links = done.links
    now.hits = findPatterns(tokens, now).map((f) => ({ ...f, meaning: '' }))
    return this.structureEvents(now, this.readings.length - 1)
  }

  // --- 語 -------------------------------------------------------------------

  /** 「語 品詞 意味」。not only のように 2 語をまとめて書いた行は、どちらの語にも同じ意味を付ける */
  private readWords(line: string): Word[] {
    const { tokens, now } = this
    const fields = line.split(/\s+/)
    const next = (now.words.at(-1)?.i ?? -1) + 1
    const rest = tokens.filter((t) => t.i >= next && !isPunct(t))
    const from = rest.findIndex((t) => keyOf(fields[0] ?? '').startsWith(keyOf(t.text)))
    if (from < 0) return []
    const found: number[] = []
    let used = 0
    for (let key = keyOf(fields[0] ?? ''); used < fields.length; key = keyOf(fields[used] ?? '')) {
      let at = from + found.length
      const start = found.length
      // couldn’t のように、分けた語をつないで書いたものも受け止める
      while (key !== '' && rest[at] && key.startsWith(keyOf(rest[at]?.text ?? ''))) {
        key = key.slice(keyOf(rest[at]?.text ?? '').length)
        found.push(rest[at]?.i ?? 0)
        at++
      }
      if (key !== '' || found.length === start) {
        found.length = start
        break
      }
      used++
    }
    const code = fields[used] ?? ''
    const gloss = shorten(
      fields
        .slice(used + 1)
        .filter((x) => !x.startsWith('>'))
        .join(''),
    )
    if (found.length === 0 || code === '' || gloss === '') return []
    const pos = POS_CODES.toLabel.get(POS_ALIASES.get(code) ?? code) ?? (code as Pos)
    const words = found.map((i): Word => {
      const word = { i, pos: posInVerb(tokens, now, i) ?? pos, gloss, target: null }
      return { ...word, target: defaultWordTarget(tokens, now, word) }
    })
    now.words.push(...words)
    return words
  }
}

/** 意味を 1 つにしぼる。「〜を残す、放置する」なら前だけ */
function shorten(gloss: string): string {
  const whole = gloss.replace(/[。.]$/, '')
  if ([...whole].length <= GLOSS_MAX) return whole
  const plain = whole
    .replace(/[(（][^)）]*[)）]/g, '')
    .split(/[、,/・;；]/)
    .find((x) => x !== '')
    ?.replace(/ありますか$/, 'あるか')
    .replace(/ました(か?)$/, 'た$1')
    .replace(/ますか$/, 'るか')
    .replace(/でした$/, 'だった')
    .replace(/です$/, 'だ')
  const short = [...(plain ?? whole)]
  return short.length <= GLOSS_MAX ? short.join('') : `${short.slice(0, GLOSS_MAX - 1).join('')}…`
}

/** V の中の語の品詞は、並び順から決まる。前置詞か副詞か迷うものは undefined */
export function posInVerb(
  tokens: readonly Token[],
  { brackets }: Pick<Reading, 'brackets'>,
  i: number,
): Pos | undefined {
  const v = innermostAt(brackets, i)
  if (v?.role !== 'V') return undefined
  const level = childrenOf(brackets, v.parent)
  const group = verbGroups(tokens, level).find((g) => g.parts.includes(v))
  const all = (group?.parts ?? [v]).flatMap((b) =>
    tokens.slice(b.from, b.to + 1).filter((t) => !isPunct(t)),
  )
  const at = all.findIndex((t) => t.i === i)
  const key = keyOf(all[at]?.text ?? '')
  if (/^(?:not|nt)$/.test(key)) return '副詞'
  const after = all.slice(at + 1).map((t) => keyOf(t.text))
  const isLastAuxiliary = onlyAuxiliaries([key]) && after.every((x) => /^(?:not|nt)$/.test(x))
  if (key === 'to') return after.length > 0 ? '不定詞の to' : undefined
  if (onlyAuxiliaries([key]) && !isLastAuxiliary) {
    // look after のように、後ろが前置詞か副詞だけなら、これが動詞
    const verbAfter = after.some((x) => !/^(?:up|down|in|on|off|out|to|for|at|with|of|by)$/.test(x))
    if (verbAfter) return '助動詞'
  }
  return undefined
}

// ---------------------------------------------------------------------------
// 書く。指示に入れる手本に使う
// ---------------------------------------------------------------------------

/** コードが足せるものを省いた、構造の行 */
export function writeSketch(tokens: readonly Token[], { brackets }: Reading): string {
  const groupOf = (b: Bracket) =>
    verbGroups(tokens, childrenOf(brackets, b.parent)).find((g) => g.main === b)
  return writeStructure(tokens, brackets, (b) => {
    const parts = [shapeOf(b)]
    if (b.role !== 'V') {
      if (b.sense) parts.push(b.sense)
      return parts.join(':')
    }
    const texts = groupOf(b)?.parts.flatMap((x) =>
      tokens.slice(x.from, x.to + 1).map((t) => t.text),
    )
    if (texts && tenseOf(texts) === undefined && b.sense && !b.sense.endsWith('受動態'))
      parts.push(b.sense.replace(/^仮定法/, ''))
    const parent = brackets.find((x) => x.id === b.parent)
    const isHidden = b.objectAt !== null && parent?.kind !== '形容詞節'
    return isHidden && b.objectAt !== null
      ? `${parts.join(':')}@${wordFor(tokens, b.objectAt, b.from, b.to, 'before')}`
      : parts.join(':')
  })
}

export function writeAnswer(
  tokens: readonly Token[],
  { readings, why }: { readings: readonly Reading[]; why: string | null },
): string {
  const blocks = readings.map((r, n) => [
    writeSketch(tokens, r),
    ...wordsToWrite(readings, n).map(
      (w) => `${tokens[w.i]?.text} ${POS_CODES.toCode.get(w.pos) ?? w.pos} ${w.gloss}`,
    ),
    ...writeHits(
      tokens,
      r.hits.filter((h) => h.id === '熟語'),
    ),
  ])
  const text = blocks.map((lines) => lines.join('\n')).join('\n=\n')
  return why && readings.length > 1 ? `${text}\n? ${why}` : text
}

export { spacedText }
