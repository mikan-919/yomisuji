import { expect, it } from 'vitest'
import patterns from '../../data/patterns.txt'
import { add, measure, NOTHING, rates, type Score } from '../../scripts/measure'
import { readCorpus } from '../../src/shared/corpus'
import type { Bracket, Reading } from '../../src/shared/types'

const load = (id: string) => {
  const e = readCorpus(patterns).find((x) => x.id === id)
  if (!e?.readings[0]) throw new Error(`${id} がない`)
  return { tokens: e.tokens, reading: e.readings[0] }
}
const table = (s: Score) => Object.fromEntries(rates(s).map((r) => [r.name, r.value]))
const change = (r: Reading, at: (b: Bracket) => boolean, to: Partial<Bracket>): Reading => ({
  ...r,
  brackets: r.brackets.map((b) => (at(b) ? { ...b, ...to } : b)),
})

const { tokens, reading } = load('P01')

it('正解と同じ答えは、全部の点が満点になる', () => {
  const total = readCorpus(patterns)
    .map((e) => measure(e.tokens, e.readings, e.readings[0] ?? null))
    .reduce(add, NOTHING)
  expect(total.sentences).toBe(24)
  expect(Object.values(table(total))).toEqual([1, 1, 1, 1, 0, 0])
})

it('検査を通らなかった文は、全部外れたとみなす', () => {
  const s = measure(tokens, [reading], null)
  expect(s).toMatchObject({ sentences: 1, passed: 0, phrases: 1, phrasesRight: 0, verbsRight: 0 })
  expect(table(s).典型構文の見逃し).toBe(1)
})

it('前置詞句は、働きとかかり先の両方が合って正解になる', () => {
  const isPhrase = (b: Bracket) => b.kind === '前置詞句'
  const right = (to: Partial<Bracket>) =>
    measure(tokens, [reading], change(reading, isPhrase, to)).phrasesRight
  expect(right({})).toBe(1)
  expect(right({ target: 7 })).toBe(0)
  expect(right({ func: '副詞的' })).toBe(0)
})

it('文型の違いと、足りない括弧や余分な括弧を数える', () => {
  const isMain = (b: Bracket) => b.role === 'V' && b.pattern === 3
  expect(measure(tokens, [reading], change(reading, isMain, { pattern: 1 })).verbsRight).toBe(1)

  const fewer = { ...reading, brackets: reading.brackets.slice(0, -1) }
  expect(measure(tokens, [reading], fewer)).toMatchObject({ brackets: 7, bracketsRight: 6 })
  const kinds = change(reading, (b) => b.kind === '分詞構文', { kind: '分詞句' })
  expect(measure(tokens, [reading], kinds).bracketsRight).toBe(6)
})

it('典型構文は、見逃しと、ない構文を出した誤りを分ける', () => {
  const [hit] = reading.hits
  if (!hit) throw new Error('P01 に構文がない')
  const extra = { ...reading, hits: [hit, { ...hit, id: 'P02' as const }] }
  expect(measure(tokens, [reading], extra)).toMatchObject({
    patterns: 1,
    patternsFound: 2,
    patternsRight: 1,
  })
  expect(table(measure(tokens, [reading], { ...reading, hits: [] }))).toMatchObject({
    典型構文の見逃し: 1,
    ない構文を出す誤り: 0,
  })
})

it('正解の読みが 2 つあれば、近いほうと比べる', () => {
  const other = change(reading, () => true, { kind: '名詞句', pattern: null })
  expect(measure(tokens, [other, reading], reading)).toMatchObject({
    brackets: 7,
    bracketsRight: 7,
  })
})
