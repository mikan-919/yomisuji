/** 1 つの文を開いてから読み終わるまでの状態。サーバーから届いた出来事を順に重ねていく */
import type { AnalyzeEvent, ErrorEvent, NoteEvent } from '../shared/events'
import { tokenize } from '../shared/tokenize'
import type { Analysis, Notes, Reading, Token } from '../shared/types'

export type Session = {
  sentence: string
  tokens: Token[]
  /** 解説・共有・報告に使う番号。例文では null */
  id: string | null
  /** retrying は、検査で落ちて作り直しを待っているところ */
  status: 'analyzing' | 'retrying' | 'done'
  readings: Reading[]
  why: string | null
  notes: Notes
  notesStatus: 'waiting' | 'done' | 'failed'
  error: ErrorEvent | null
}

const NO_NOTES: Notes = { notes: {}, translation: null }
const EMPTY: Reading = { brackets: [], words: [], links: [], hits: [] }

export const startSession = (sentence: string): Session => ({
  sentence,
  tokens: tokenize(sentence),
  id: null,
  status: 'analyzing',
  readings: [],
  why: null,
  notes: NO_NOTES,
  notesStatus: 'waiting',
  error: null,
})

/** 保存済みの結果や例文を開く。解説をあとから作れるのは、番号のあるものだけ */
export const openSession = (
  sentence: string,
  id: string | null,
  { tokens, readings, why }: Analysis,
  notes: Notes | null,
): Session => ({
  ...startSession(sentence),
  id,
  tokens,
  readings,
  why,
  status: 'done',
  notes: notes ?? NO_NOTES,
  notesStatus: notes || id === null ? 'done' : 'waiting',
})

export function onAnalyze(s: Session, e: AnalyzeEvent): Session {
  switch (e.type) {
    case 'start':
      return { ...s, id: e.id, tokens: e.tokens }
    case 'saved':
      return openSession(s.sentence, e.id, e.analysis, e.notes)
    case 'retry':
      return { ...s, status: 'retrying' }
    case 'done':
      return { ...s, status: 'done' }
    case 'error':
      // 検査を通らなかった括弧は、間違っているので残さない
      return { ...s, status: 'done', readings: [], why: null, error: e }
  }
  // 作り直した結果が届きはじめたら、薄くしてあった前の結果を捨てる
  const now: Session =
    s.status === 'retrying' ? { ...s, status: 'analyzing', readings: [], why: null } : s
  if (e.type === 'why') return { ...now, why: e.why }
  if (e.type === 'reading') return { ...now, readings: [...now.readings, EMPTY] }
  const readings = [...now.readings]
  while (readings.length <= e.reading) readings.push(EMPTY)
  readings[e.reading] = addTo(readings[e.reading] ?? EMPTY, e)
  return { ...now, readings }
}

function addTo(
  r: Reading,
  e: Extract<AnalyzeEvent, { type: 'bracket' | 'word' | 'links' | 'hit' }>,
): Reading {
  switch (e.type) {
    case 'bracket': {
      const at = r.brackets.findIndex((b) => b.id === e.bracket.id)
      const brackets = at < 0 ? [...r.brackets, e.bracket] : r.brackets.with(at, e.bracket)
      return { ...r, brackets }
    }
    case 'word':
      return { ...r, words: [...r.words, e.word].sort((a, b) => a.i - b.i) }
    case 'links':
      return { ...r, links: e.links }
    case 'hit':
      return { ...r, hits: [...r.hits, e.hit] }
  }
}

export function onNote(s: Session, e: NoteEvent): Session {
  switch (e.type) {
    case 'note':
      return { ...s, notes: { ...s.notes, notes: { ...s.notes.notes, [e.key]: e.text } } }
    case 'translation':
      return { ...s, notes: { ...s.notes, translation: e.text } }
    case 'done':
      return { ...s, notesStatus: 'done' }
    case 'error':
      return { ...s, notesStatus: 'failed' }
  }
}

export const analysisOf = (s: Session, version: string): Analysis => ({
  version,
  tokens: s.tokens,
  readings: s.readings,
  why: s.why,
})
