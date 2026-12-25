/** 解説の対象と、言語モデルが書いた解説の確かめ */
import { bracketSentence, inReadingOrder, textOf, wordSentence } from './describe'
import {
  FUNCS,
  KINDS,
  LINK_TYPES,
  POS,
  patternOf,
  ROLES,
  SENSES,
  SENTENCE_PATTERNS,
  TENSES,
} from './grammar'
import type { Analysis, Bracket, Hit, NoteKey, Notes, Reading, Word } from './types'

/** 1 つの解説に使える字数 */
export const NOTE_MAX = 60

const sameBracket = (a: Bracket, b: Bracket): boolean =>
  a.from === b.from &&
  a.to === b.to &&
  a.kind === b.kind &&
  a.role === b.role &&
  a.func === b.func &&
  a.target === b.target &&
  a.sense === b.sense &&
  a.pattern === b.pattern &&
  a.objectAt === b.objectAt

const sameWord = (a: Word, b: Word): boolean =>
  a.i === b.i && a.pos === b.pos && a.gloss === b.gloss && a.target === b.target

/** 読み 2 の括弧のうち、読み 1 と違うもの */
export const changedBrackets = (first: Reading, second: Reading): Set<number> =>
  new Set(
    second.brackets.filter((b) => !first.brackets.some((a) => sameBracket(a, b))).map((b) => b.id),
  )

export function bracketKey({ readings }: Analysis, reading: number, b: Bracket): NoteKey {
  const same = reading === 0 ? b : readings[0]?.brackets.find((a) => sameBracket(a, b))
  return same ? `b${same.id}` : `2b${b.id}`
}

export function wordKey({ readings }: Analysis, reading: number, w: Word): NoteKey {
  return reading === 0 || readings[0]?.words.some((a) => sameWord(a, w)) ? `w${w.i}` : `2w${w.i}`
}

export function hitKey({ readings }: Analysis, reading: number, hit: Hit): NoteKey {
  const [first, ...others] = readings
  const same = first?.hits.findIndex((h) => h.id === hit.id && h.from === hit.from) ?? -1
  return reading === 0 || same >= 0
    ? `p${same + 1}`
    : `2p${(others[0]?.hits.indexOf(hit) ?? 0) + 1}`
}

/** 解説を書く対象。fixed は、コードが書く決まった部分 */
export type NoteTarget = { key: NoteKey; text: string; fixed: string }

/** 括弧を外側から順に、語を左から順に、最後に典型構文を並べる。読み 2 は、読み 1 と違うところだけ */
export function noteTargets(analysis: Analysis): NoteTarget[] {
  const { tokens, readings } = analysis
  const out = new Map<NoteKey, NoteTarget>()
  const add = (key: NoteKey, text: string, fixed: string) => {
    if (!out.has(key)) out.set(key, { key, text, fixed })
  }
  for (const [n, reading] of readings.entries())
    for (const b of inReadingOrder(reading))
      add(
        bracketKey(analysis, n, b),
        textOf(tokens, b.from, b.to),
        bracketSentence(tokens, reading, b),
      )
  for (const [n, reading] of readings.entries())
    for (const w of reading.words)
      add(
        wordKey(analysis, n, w),
        tokens[w.i]?.text ?? '',
        `${wordSentence(tokens, reading, w)}意味は「${w.gloss}」。`,
      )
  // 例文では、構文の意味を先に書いてある
  for (const [n, reading] of readings.entries())
    for (const h of reading.hits) {
      if (h.id === '熟語' || h.meaning !== '') continue
      const { form, meaning } = patternOf(h.id)
      add(hitKey(analysis, n, h), textOf(tokens, h.from, h.to), `${form}。${meaning}。`)
    }
  return [...out.values()]
}

// ---------------------------------------------------------------------------
// 用語をそろえる
// ---------------------------------------------------------------------------

/** 参考書によって呼び方が違う言葉を、表の言い方に直す */
const SYNONYMS: readonly [RegExp, string][] = [
  [/(?:不)?定冠詞/g, '冠詞'],
  [/(?:等位|従属|従位)接続詞/g, '接続詞'],
  [/関係(?:代名|副|形容)詞/g, '関係詞'],
  [/疑問(?:代名|副|形容)詞/g, '疑問詞'],
  [/(?:人称|指示|所有|不定|再帰)代名詞/g, '代名詞'],
  [/(?:述語|本|主)動詞/g, '動詞'],
  [/to\s*不定詞(?!句|の)/g, '不定詞句'],
  [/関係(?:代名|副)?詞節/g, '形容詞節'],
  [/(名詞|形容詞|副詞)的用法/g, '$1的'],
  [/(?:主格|目的格)補語/g, '補語'],
  [/(?:直接|間接)目的語/g, '目的語'],
]

/** 表にある用語と、規則の文章で使っている用語 */
const TERMS = new Set<string>([
  ...[...KINDS, ...FUNCS, ...POS, ...SENSES, ...TENSES, ...LINK_TYPES].map((x) => x.label),
  ...ROLES.flatMap((r) => [r.label, r.name]),
  ...SENTENCE_PATTERNS.map((p) => `第 ${p.n} 文型`),
  ...'不定詞 分詞 語 単語 英語 日本語 熟語 主語 節 句 文 比較級 最上級 原形 過去形 過去分詞形 受動態 能動態 所有格 強調構文 典型構文 倒置'.split(
    ' ',
  ),
])

export const plainTerms = (text: string): string =>
  SYNONYMS.reduce((s, [from, to]) => s.replace(from, to), text)

/** 表にない用語。「〜詞」「〜節」のように、文法の用語の形をした言葉だけを調べる */
export const unknownTerms = (text: string): string[] =>
  (
    text.match(/[\p{Script=Han}ー]*(?:詞|詞句|節|補語|目的語|主語|修飾語|文型|構文|用法)/gu) ?? []
  ).filter((term) => !TERMS.has(term) && ![...TERMS].some((t) => t.length > 1 && term.endsWith(t)))

// ---------------------------------------------------------------------------
// 解説の行を読む
// ---------------------------------------------------------------------------

/** 「b3 解説」「T 訳」の 1 行を読む。形が違えば null */
export function readNote(line: string): { key: NoteKey | 'T'; text: string } | null {
  const m = line.trim().match(/^[-*・\s]*(2?[bwp]\d+|T)\s*[:：=]?\s+(.+)$/)
  if (!m?.[1] || !m[2]) return null
  return { key: m[1] as NoteKey | 'T', text: plainTerms(m[2].trim()) }
}

/** data/ の解説を、文の番号ごとに読む */
export function readNotes(file: string): Map<string, Notes> {
  const out = new Map<string, Notes>()
  for (const block of file.split(/^## /m).slice(1)) {
    const [id = '', ...lines] = block.split('\n')
    const notes: Notes = { notes: {}, translation: null }
    for (const line of lines) {
      const note = readNote(line)
      if (note?.key === 'T') notes.translation = note.text
      else if (note) notes.notes[note.key] = note.text
    }
    out.set(id.trim(), notes)
  }
  return out
}
