import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  analysisOf,
  onAnalyze,
  onNote,
  openSession,
  type Session,
  startSession,
} from '../../src/client/session'
import { readCorpus } from '../../src/shared/corpus'
import type { AnalyzeEvent } from '../../src/shared/events'
import { RULES_VERSION } from '../../src/shared/grammar'
import { SketchReader, writeAnswer } from '../../src/shared/sketch'

const entries = ['data/patterns.txt', 'data/home.txt', 'test/shared/structures.txt'].flatMap((f) =>
  readCorpus(readFileSync(f, 'utf8')),
)
const entryOf = (id: string) => {
  const e = entries.find((x) => x.id === id)
  if (!e) throw new Error(`${id} がない`)
  return e
}

/** サーバーが送る順に並べた出来事 */
function eventsOf(id: string): AnalyzeEvent[] {
  const e = entryOf(id)
  const reader = new SketchReader(e.tokens)
  const lines = writeAnswer(e.tokens, e).split('\n')
  const events = [...lines.flatMap((l) => reader.push(l)), ...reader.finish()]
  return events.filter((x) => x.type !== 'refused')
}

const play = (start: Session, events: AnalyzeEvent[]) => events.reduce(onAnalyze, start)

describe('解析中の状態', () => {
  it.each(entries.map((e) => e.id))('%s は、届いた順に重ねると正しい解析になる', (id) => {
    const { sentence, tokens, readings, why } = entryOf(id)
    const s = play(startSession(sentence), [
      { type: 'start', id: 'x', tokens },
      ...eventsOf(id),
      { type: 'done' },
    ])
    expect(s).toMatchObject({ id: 'x', status: 'done', error: null })
    expect(analysisOf(s, RULES_VERSION)).toEqual({
      version: RULES_VERSION,
      tokens,
      why,
      // 典型構文の、この文での意味は、解説と一緒に届く
      readings: readings.map((r) => ({
        ...r,
        hits: r.hits.map((h) => ({ ...h, meaning: '' })),
      })),
    })
  })

  it('文は、サーバーの答えを待たずに出る', () => {
    const s = startSession('I made her my secretary.')
    expect(s.tokens.map((t) => t.text)).toEqual(['I', 'made', 'her', 'my', 'secretary', '.'])
    expect(s.status).toBe('analyzing')
  })

  it('読み直し中は前の括弧を残し、次の括弧が届いたら捨てる', () => {
    const events = eventsOf('P01')
    const before = play(startSession('x'), events.slice(0, 6))
    const waiting = onAnalyze(before, { type: 'retry' })
    expect(waiting.status).toBe('retrying')
    expect(waiting.readings).toEqual(before.readings)
    const after = onAnalyze(waiting, events[0] as AnalyzeEvent)
    expect(after.status).toBe('analyzing')
    expect(after.readings[0]?.brackets).toHaveLength(1)
    expect(after.readings[0]?.words).toHaveLength(0)
  })

  it('読み直して読みが 1 つに減ったら、前の理由も消す', () => {
    const waiting = play(startSession('x'), [...eventsOf('telescope'), { type: 'retry' }])
    expect(waiting.why).not.toBeNull()
    const after = play(waiting, [...eventsOf('P01'), { type: 'done' }])
    expect(after.readings).toHaveLength(1)
    expect(after.why).toBeNull()
  })

  it('作り直しても通らなければ、間違った括弧は残さない', () => {
    const waiting = play(startSession('x'), [...eventsOf('telescope'), { type: 'retry' }])
    const failed = onAnalyze(waiting, { type: 'error', code: 'unreadable' })
    expect(failed).toMatchObject({ readings: [], why: null, error: { code: 'unreadable' } })
  })

  it('保存済みなら 1 回で全部そろう', () => {
    const { sentence, tokens, readings, why } = entryOf('P01')
    const analysis = { version: RULES_VERSION, tokens, readings, why }
    const s = onAnalyze(startSession(sentence), { type: 'saved', id: 'x', analysis, notes: null })
    expect(s).toMatchObject({ id: 'x', status: 'done', readings, notesStatus: 'waiting' })
  })
})

describe('解説の状態', () => {
  const { sentence, tokens, readings, why } = entryOf('P01')
  const analysis = { version: RULES_VERSION, tokens, readings, why }

  it('届いた分から入り、最後まで届いたら完了にする', () => {
    const start = openSession(sentence, 'x', analysis, null)
    const half = onNote(start, { type: 'note', key: 'b4', text: '理由' })
    expect(half.notes.notes).toEqual({ b4: '理由' })
    expect(half.notesStatus).toBe('waiting')
    const all = onNote(onNote(half, { type: 'translation', text: '訳' }), { type: 'done' })
    expect(all).toMatchObject({ notesStatus: 'done', notes: { translation: '訳' } })
  })

  it('失敗しても、届いた分は残す', () => {
    const start = openSession(sentence, 'x', analysis, null)
    const half = onNote(start, { type: 'note', key: 'b4', text: '理由' })
    const failed = onNote(half, { type: 'error', code: 'failed' })
    expect(failed).toMatchObject({ notesStatus: 'failed', notes: { notes: { b4: '理由' } } })
    expect(failed.readings).toEqual(readings)
  })

  it('例文の解説は、あとから作りにいかない', () => {
    expect(openSession(sentence, null, analysis, null).notesStatus).toBe('done')
  })
})
