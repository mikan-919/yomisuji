import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkAnalysis } from '../../src/shared/check'
import { readCorpus } from '../../src/shared/corpus'
import { readAnalysis, spacedText, writeAnalysis } from '../../src/shared/format'
import { RULES_VERSION } from '../../src/shared/grammar'
import { tokenize } from '../../src/shared/tokenize'

const patterns = readCorpus(readFileSync('data/patterns.txt', 'utf8'))
const forms = readCorpus(readFileSync('data/forms.txt', 'utf8'))
const storm = tokenize('A storm hit the town, leaving many people without power.')

describe('手本', () => {
  it('典型構文の 24 個がそろっている', () => {
    expect(patterns.map((e) => e.id)).toEqual(
      Array.from({ length: 24 }, (_, n) => `P${String(n + 1).padStart(2, '0')}`),
    )
  })

  it.each(patterns.map((e) => [e.id, e] as const))('%s は 9 つの検査を通る', (id, e) => {
    expect(e.issues).toEqual([])
    const { tokens, readings, why } = e
    expect(checkAnalysis({ version: RULES_VERSION, tokens, readings, why })).toEqual([])
    expect(readings.some((r) => r.hits.some((h) => h.id === id))).toBe(true)
  })

  it('書いて読み直すと、同じ解析に戻る', () => {
    for (const { id, tokens, readings, why, issues } of [...patterns, ...forms]) {
      expect(issues, id).toEqual([])
      const again = readAnalysis(tokens, writeAnalysis(tokens, { readings, why }))
      expect(again.issues, id).toEqual([])
      expect(again.readings, id).toEqual(readings)
    }
  })
})

describe('仕様書の例', () => {
  const lines = [
    'S:NP[A storm] V:3:過去[hit] O:NP[the town], M:PCON:結果[V:5[leaving] O:NP[many people] C:PP>people[without power]].',
    'many adj 多くの >people',
    'P01 leaving..power そして多くの人が停電した',
  ]

  it('仕様書の表と同じ値になる', () => {
    const { readings, issues } = readAnalysis(storm, lines.join('\n'))
    expect(issues).toEqual([])
    const rows = readings[0]?.brackets.map((b) =>
      [
        b.id,
        b.parent ?? 0,
        `${b.from}-${b.to}`,
        b.kind,
        b.role,
        b.func,
        b.target,
        b.sense,
        b.pattern,
      ].join(' '),
    )
    expect(rows).toEqual([
      '1 0 0-1 名詞句 S 名詞的   ',
      '2 0 2-2 動詞のまとまり V   過去 3',
      '3 0 3-4 名詞句 O 名詞的   ',
      '4 0 6-10 分詞構文 M 副詞的 主節 結果 ',
      '5 4 6-6 動詞のまとまり V    5',
      '6 4 7-8 名詞句 O 名詞的   ',
      '7 4 9-10 前置詞句 C 形容詞的 8  ',
    ])
    expect(readings[0]?.words).toEqual([{ i: 7, pos: '形容詞', gloss: '多くの', target: 8 }])
    expect(readings[0]?.hits).toEqual([
      { id: 'P01', from: 6, to: 10, meaning: 'そして多くの人が停電した' },
    ])
  })
})

describe('書き方のゆれ', () => {
  const read = (sentence: string, ...lines: string[]) =>
    readAnalysis(tokenize(sentence), lines.join('\n'))

  it('句読点、引用符の形、大文字と小文字、空白の違いを気にしない', () => {
    const { readings, issues } = read(
      '“I don’t know,” she said.',
      "O:NCL[S:NP[i] V:1:現在[don't know]] S:NP[SHE] V:3:過去[said]",
    )
    expect(issues).toEqual([])
    expect(readings[0]?.brackets.map((b) => [b.from, b.to])).toEqual([
      [1, 4],
      [7, 7],
      [8, 8],
      [1, 1],
      [2, 4],
    ])
  })

  it('読み 2 で書かれなかった語は、読み 1 と同じ意味とみなす', () => {
    const { readings, why, issues } = read(
      'I saw the man with a telescope.',
      '? with 以下が saw と man のどちらにもかかる',
      'S:NP[I] V:3:過去[saw] O:NP[the man] M:PP:手段>saw[with a telescope].',
      'saw v 見た',
      'with prep 〜を使って',
      '=',
      'S:NP[I] V:3:過去[saw] O:NP[the man PP>man[with a telescope]].',
      'with prep 〜を持った',
    )
    expect(issues).toEqual([])
    expect(why).toBe('with 以下が saw と man のどちらにもかかる')
    expect(readings.map((r) => r.words.map((w) => w.gloss))).toEqual([
      ['見た', '〜を使って'],
      ['見た', '〜を持った'],
    ])
  })

  it('同じ語が 2 つあるときは、前の近いほうを選び、番号でも指せる', () => {
    const sentence = 'The man saw the man in the park.'
    const near = read(sentence, 'S:NP[The man] V:3:過去[saw] O:NP[the man PP>man[in the park]].')
    expect(near.readings[0]?.brackets.at(-1)?.target).toBe(4)
    const far = read(
      sentence,
      'S:NP[The man] V:3:過去[saw] O:NP[the man] M:PP:場所>1[in the park].',
    )
    expect(far.readings[0]?.brackets.at(-1)?.target).toBe(1)
  })

  it('モデルに渡す英文では、縮約形だけを空白で分ける', () => {
    expect(spacedText(tokenize('“I don’t know,” she said (quietly).'))).toBe(
      '“I do n’t know,” she said (quietly).',
    )
  })
})

describe('読めない行', () => {
  const first =
    'S:NP[A storm] V:3:過去[hit] O:NP[the town], M:PCON:結果[leaving many people without power].'
  const checks = (...lines: string[]) =>
    readAnalysis(storm, lines.join('\n')).issues.map((i) => i.check)

  it.each([
    ['括弧が閉じていない', [2], 'S:NP[A storm V:3:過去[hit]'],
    ['語が足りない', [2], 'S:NP[A storm] V:3:過去[hit] O:NP[the town].'],
    ['途中の語が抜けている', [3], first.replace('hit', '')],
    ['英文にない語がある', [1], first.replace('storm', 'typhoon')],
    ['表にない種類', [4], first.replace('PCON', 'VP')],
    ['表にない意味', [4], first.replace('結果', '大変')],
    ['かかり先の語がない', [6], first.replace('PCON:結果', 'PCON:結果>city')],
  ])('%s', (_, expected, line) => expect(checks(line)).toEqual(expected))

  it('余分な構造の行、読めない語の行、表にない構文も知らせる', () => {
    expect(checks(first, first)).toEqual([1])
    expect(checks(first, 'storm')).toEqual([4])
    expect(checks(first, 'typhoon n 台風が')).toEqual([1])
    expect(checks(first, 'P99 leaving..power ない構文')).toEqual([4])
    expect(checks(first, 'P01 leaving..city 範囲がない')).toEqual([1])
  })
})
