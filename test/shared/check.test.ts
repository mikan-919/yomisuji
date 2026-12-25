import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkAnalysis } from '../../src/shared/check'
import { readCorpus } from '../../src/shared/corpus'
import type { Analysis, Bracket, Reading } from '../../src/shared/types'

const files = ['data/patterns.txt', 'test/shared/structures.txt']
const entries = files.flatMap((f) => readCorpus(readFileSync(f, 'utf8')))

const analysisOf = (id: string): Analysis => {
  const e = entries.find((x) => x.id === id)
  if (!e) throw new Error(`${id} がない`)
  return structuredClone({ version: '1', tokens: e.tokens, readings: e.readings, why: e.why })
}

describe('正しい解析', () => {
  it('20 件以上ある', () => expect(entries.length).toBeGreaterThanOrEqual(20))
  it.each(entries.map((e) => [`${e.id} ${e.sentence}`, e.id] as const))('%s', (_, id) => {
    expect(entries.find((e) => e.id === id)?.issues).toEqual([])
    expect(checkAnalysis(analysisOf(id))).toEqual([])
  })
})

type Break = (r: Reading, at: (n: number) => Bracket) => void

/** 正しい解析を 1 か所だけ壊すと、その番号の検査で落ちる */
const BROKEN: Record<number, [string, string, Break][]> = {
  1: [
    ['P01', '括弧の終わりが文の外', (_, b) => Object.assign(b(7), { to: 99 })],
    ['P01', 'かかり先が文の外', (_, b) => Object.assign(b(7), { target: 40 })],
    ['P01', '始まりと終わりが逆', (_, b) => Object.assign(b(1), { from: 1, to: 0 })],
    ['P01', '語の番号が文の外', (r) => Object.assign(r.words[0] ?? {}, { i: -1 })],
    ['P01', '典型構文の範囲が文の外', (r) => Object.assign(r.hits[0] ?? {}, { to: 30 })],
    ['P04', 'つながりの範囲が文の外', (r) => r.links[0]?.parts.push([50, 51])],
  ],
  2: [
    ['P01', '同じ段の括弧が重なる', (_, b) => Object.assign(b(1), { to: 2 })],
    ['P01', '子が親からはみ出す', (_, b) => Object.assign(b(5), { from: 4 })],
    ['P01', '親が別の場所にある', (_, b) => Object.assign(b(6), { parent: 1 })],
    ['P01', '親がない番号', (_, b) => Object.assign(b(6), { parent: 77 })],
    ['P23', '括弧が交差する', (_, b) => Object.assign(b(4), { to: 5 })],
  ],
  3: [
    ['P01', 'O が抜けている', (r) => r.brackets.splice(2, 1)],
    ['P01', '語の意味が抜けている', (r) => r.words.splice(3, 1)],
    ['P01', '分詞構文の中の語が抜けている', (r) => r.brackets.splice(5, 1)],
    ['P01', '意味が空', (r) => Object.assign(r.words[2] ?? {}, { gloss: '' })],
    ['P01', '括弧が 1 つもない', (r) => r.brackets.splice(0)],
  ],
  4: [
    ['P01', '表にない種類', (_, b) => Object.assign(b(1), { kind: '主語句' })],
    ['P01', '表にない役割', (_, b) => Object.assign(b(1), { role: 'X' })],
    ['P01', '表にない働き', (_, b) => Object.assign(b(4), { func: '動詞的' })],
    ['P01', '表にない意味', (_, b) => Object.assign(b(4), { sense: '大変' })],
    ['P01', '表にない時制', (_, b) => Object.assign(b(2), { sense: '大過去' })],
    ['P01', '表にない構文の番号', (r) => Object.assign(r.hits[0] ?? {}, { id: 'P25' })],
    ['P01', '表にない品詞', (r) => Object.assign(r.words[0] ?? {}, { pos: '限定詞' })],
    ['P01', '表にない文型', (_, b) => Object.assign(b(2), { pattern: 6 })],
    ['P04', '表にないつながり', (r) => Object.assign(r.links[0] ?? {}, { type: '仲間' })],
    ['P01', '名詞句なのに V', (_, b) => Object.assign(b(1), { role: 'V' })],
    ['P01', '名詞句なのに文型', (_, b) => Object.assign(b(1), { pattern: 1 })],
  ],
  5: [
    ['P01', '1 語だけの前置詞句', (_, b) => Object.assign(b(7), { to: 9 })],
    [
      'P01',
      '前置詞で始まらない',
      (_, b) => Object.assign(b(1), { kind: '前置詞句', func: '副詞的', target: 2 }),
    ],
    ['P01', '働きが名詞的', (_, b) => Object.assign(b(7), { func: '名詞的', target: null })],
    ['P24', '働きがない', (_, b) => Object.assign(b(4), { func: null, sense: null })],
  ],
  6: [
    ['P01', 'かかり先がない', (_, b) => Object.assign(b(7), { target: null })],
    ['P01', 'かかり先が自分の中', (_, b) => Object.assign(b(7), { target: 10 })],
    ['P01', 'かかり先が句読点', (_, b) => Object.assign(b(7), { target: 5 })],
    ['P04', '副詞句にかかり先がない', (_, b) => Object.assign(b(6), { target: null })],
  ],
  7: [
    ['P01', '第 4 文型なのに O が 1 つ', (_, b) => Object.assign(b(2), { pattern: 4 })],
    ['P01', '第 3 文型なのに C がある', (_, b) => Object.assign(b(5), { pattern: 3 })],
    [
      'P01',
      '受動態なのに O が残っている',
      (_, b) => Object.assign(b(2), { sense: '過去・受動態' }),
    ],
    ['P01', '外の目的語を数えると O が多い', (_, b) => Object.assign(b(2), { objectAt: 1 })],
    ['P01', '主節の V に文型がない', (_, b) => Object.assign(b(2), { pattern: null })],
  ],
  8: [
    [
      'P01',
      '11 字ある',
      (r) => Object.assign(r.words[2] ?? {}, { gloss: '激しい勢いで襲いかかる' }),
    ],
    ['P01', '空', (r) => Object.assign(r.words[2] ?? {}, { gloss: '' })],
    [
      'P24',
      '説明が付いている',
      (r) => Object.assign(r.words[3] ?? {}, { gloss: '妨げた(keep の過去)' }),
    ],
  ],
  9: [
    ['P04', '片方だけ', (r) => r.links[0]?.parts.splice(1)],
    ['P05', '枠の that がない', (r) => r.links[0]?.parts.pop()],
    ['P14', '範囲が 1 つもない', (r) => r.links[0]?.parts.splice(0)],
  ],
}

describe.each(Object.entries(BROKEN))('検査 %s で落ちる', (check, cases) => {
  it('壊した例が 3 件以上ある', () => expect(cases.length).toBeGreaterThanOrEqual(3))
  it.each(cases)('%s: %s', (id, _, damage) => {
    const analysis = analysisOf(id)
    const reading = analysis.readings[0] as Reading
    damage(reading, (n) => reading.brackets.find((b) => b.id === n) as Bracket)
    expect(checkAnalysis(analysis).map((i) => i.check)).toContain(Number(check))
  })
})
