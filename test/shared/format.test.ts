import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkAnalysis } from '../../src/shared/check'
import { readCorpus } from '../../src/shared/corpus'
import { AnalysisReader, readAnalysis, spacedText, writeAnalysis } from '../../src/shared/format'
import { RULES_VERSION } from '../../src/shared/grammar'
import { tokenize } from '../../src/shared/tokenize'

const patterns = readCorpus(readFileSync('data/patterns.txt', 'utf8'))
const storm = tokenize('A storm hit the town, leaving many people without power.')

describe('手本の 24 文', () => {
  it('24 個そろっている', () => {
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

  it.each(['nested', 'levels'] as const)('%s で書いて読み直すと、同じ解析に戻る', (style) => {
    for (const { id, tokens, readings, why } of patterns) {
      const text = writeAnalysis(tokens, { readings, why }, { style })
      const again = readAnalysis(tokens, text)
      expect(again.issues, id).toEqual([])
      expect(again.readings, id).toEqual(readings)
    }
  })
})

describe('仕様書の例', () => {
  const lines = [
    'S:NP[A storm] V:3:過去[hit] O:NP[the town], M:PCON:結果[leaving many people without power].',
    'V:5[leaving] O:NP[many people] C:PP>people[without power]',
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

  it('1 行届くごとに、外側の括弧から順に出てくる', () => {
    const reader = new AnalysisReader(storm)
    const kinds = lines.map((line) =>
      reader.push(line).map((e) => (e.type === 'bracket' ? e.bracket.id : e.type)),
    )
    expect(kinds).toEqual([[1, 2, 3, 4], [5, 6, 7], ['word'], ['hit']])
  })
})

describe('書き方のゆれ', () => {
  const read = (sentence: string, ...lines: string[]) =>
    readAnalysis(tokenize(sentence), lines.join('\n'))

  it('句読点、引用符の形、大文字と小文字、空白の違いを気にしない', () => {
    const { readings, issues } = read(
      '“I don’t know,” she said.',
      '```',
      'o:ncl'.toUpperCase() +
        "[s:np[i] V:1:現在[don't know]] S:NP[SHE] V:3:過去[said]".replace('s:np', 'S:NP'),
      '',
      '```',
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

  it('内側の括弧が届くと、かかり先の中心の語を決め直す', () => {
    const tokens = tokenize('The man in the park is happy.')
    const reader = new AnalysisReader(tokens)
    reader.push('S:NP[The man in the park] V:2:現在[is] C:ADJP[happy].')
    expect(reader.readings[0]?.brackets.at(2)?.target).toBe(4)
    const events = reader.push('The man PP>man[in the park]')
    expect(reader.readings[0]?.brackets.at(2)?.target).toBe(1)
    expect(events.map((e) => e.type === 'bracket' && e.bracket.id)).toEqual([4, 3])
  })

  it('読みが 2 つあるとき、読み 2 では変わった語だけを書けばよい', () => {
    const { readings, why, issues } = read(
      'I saw the man with a telescope.',
      '? with 以下が saw と man のどちらにもかかる',
      'S:NP[I] V:3:過去[saw] O:NP[the man] M:PP:手段>saw[with a telescope].',
      'I pron 私は',
      'saw v 見た',
      'the art その',
      'man n 男の人を',
      'with prep 〜を使って',
      'a art 1つの',
      'telescope n 望遠鏡',
      '=',
      'S:NP[I] V:3:過去[saw] O:NP[the man PP>man[with a telescope]].',
      'with prep 〜を持った',
    )
    expect(issues).toEqual([])
    expect(why).toBe('with 以下が saw と man のどちらにもかかる')
    expect(readings).toHaveLength(2)
    expect(readings[1]?.words.map((w) => w.gloss)).toEqual([
      '私は',
      '見た',
      'その',
      '男の人を',
      '〜を持った',
      '1つの',
      '望遠鏡',
    ])
    expect(readings[0]?.words[4]?.gloss).toBe('〜を使って')
  })

  it('並べた前置詞句は、外側と同じ働きとかかり先を持つ', () => {
    const { readings, issues } = read(
      'He lives in Tokyo and in Osaka.',
      'S:NP[He] V:1:現在[lives] M:PP:場所>lives[PP[in Tokyo] J[and] PP[in Osaka]].',
    )
    expect(issues).toEqual([])
    expect(
      readings[0]?.brackets.filter((b) => b.kind === '前置詞句').map((b) => [b.func, b.target]),
    ).toEqual([
      ['副詞的', 1],
      ['副詞的', 1],
      ['副詞的', 1],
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

  it('英文でないときの行を読む', () => {
    expect(read('Asdf qwer.', '! not_english').refused).toBe('not_english')
  })

  it('モデルに渡す英文では、縮約形だけを空白で分ける', () => {
    expect(spacedText(tokenize('“I don’t know,” she said (quietly).'))).toBe(
      '“I do n’t know,” she said (quietly).',
    )
  })
})

describe('読めない行', () => {
  const checks = (...lines: string[]) =>
    readAnalysis(storm, lines.join('\n')).issues.map((i) => i.check)
  const first = lines0()
  function lines0() {
    return 'S:NP[A storm] V:3:過去[hit] O:NP[the town], M:PCON:結果[leaving many people without power].'
  }

  it.each([
    ['括弧の数が合わない', [2], 'S:NP[A storm V:3:過去[hit]'],
    ['語が抜けている', [3], 'S:NP[A storm] V:3:過去[hit] O:NP[the town].'],
    ['英文にない語がある', [1], first.replace('storm', 'typhoon')],
    ['表にない種類', [4], first.replace('PCON', 'VP')],
    ['表にない意味', [4], first.replace('結果', '大変')],
    ['かかり先の語がない', [6], first.replace('PCON:結果', 'PCON:結果>city')],
  ])('%s', (_, expected, line) => expect(checks(line)).toEqual(expected))

  it('どの括弧にも合わない続きの行、読めない語の行、表にない構文も知らせる', () => {
    expect(checks(first, 'V:5[leaving] O:NP[the people]')).toEqual([1])
    expect(checks(first, 'storm')).toEqual([4])
    expect(checks(first, 'typhoon n 台風が')).toEqual([1])
    expect(checks(first, 'P99 leaving..power ない構文')).toEqual([4])
    expect(checks(first, 'P01 leaving..city 範囲がない')).toEqual([1])
  })

  it('片方だけのつながりは、全部そろってから 9 で落ちる', () => {
    const { tokens, readings, why } = patterns[3] ?? { tokens: [], readings: [], why: null }
    const text = writeAnalysis(tokens, { readings, why }, { style: 'levels' }).replace(
      'S:NP#it',
      'S:NP',
    )
    const again = readAnalysis(tokens, text)
    expect(again.issues).toEqual([])
    const found = checkAnalysis({ version: '1', tokens, readings: again.readings, why })
    expect(found.map((i) => i.check)).toEqual([9])
  })
})
