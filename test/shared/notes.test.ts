import { describe, expect, it } from 'vitest'
import more from '../../data/gold/patterns.txt'
import home from '../../data/home.txt'
import exampleNotes from '../../data/notes.txt'
import patterns from '../../data/patterns.txt'
import shotNotes from '../../data/shot-notes.txt'
import shots from '../../data/shots.txt'
import { type Entry, readCorpus } from '../../src/shared/corpus'
import { NOTE_MAX, noteTargets, readNotes, unknownTerms } from '../../src/shared/notes'
import type { Notes } from '../../src/shared/types'

const written = readNotes(exampleNotes)
const main = [patterns, home].flatMap(readCorpus)

const isComplete = (e: Entry, notes: Notes | undefined) => {
  const { tokens, readings, why } = e
  const keys = noteTargets({ version: '', tokens, readings, why }).map((t) => t.key)
  expect(Object.keys(notes?.notes ?? {})).toEqual(keys)
  expect(notes?.translation).toMatch(/。$/)
  for (const [key, text = ''] of Object.entries(notes?.notes ?? {})) {
    expect(text.length, key).toBeLessThanOrEqual(NOTE_MAX)
    expect(unknownTerms(text), key).toEqual([])
  }
}

describe('手で書いた解説は、全部の括弧と語にあり、短く、用語がそろう', () => {
  it.each(main.map((e) => [e.id, e] as const))('例文 %s', (id, e) => isComplete(e, written.get(id)))
  it('指示に入れる手本', () => {
    for (const [id, notes] of readNotes(shotNotes)) {
      const e = readCorpus(shots).find((x) => x.id === id)
      expect(e).toBeDefined()
      if (e) isComplete(e, notes)
    }
  })
})

it('同じ構文の例文には、訳がある', () => {
  const ids = readCorpus(more).map((e) => e.id)
  for (const id of ids) expect(written.get(id)?.translation, id).toMatch(/。$/)
  expect([...written.keys()]).toEqual([...main.map((e) => e.id), ...ids])
})
