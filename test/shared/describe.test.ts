import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readCorpus } from '../../src/shared/corpus'
import {
  bracketAria,
  bracketLabel,
  bracketSentence,
  sentenceLine,
  textOf,
  wordSentence,
} from '../../src/shared/describe'
import type { Bracket, Reading } from '../../src/shared/types'

const entries = ['data/patterns.txt', 'test/shared/structures.txt'].flatMap((f) =>
  readCorpus(readFileSync(f, 'utf8')),
)

function load(id: string, { words = true } = {}) {
  const e = entries.find((x) => x.id === id)
  if (!e?.readings[0]) throw new Error(`${id} がない`)
  const { tokens } = e
  const reading: Reading = words ? e.readings[0] : { ...e.readings[0], words: [] }
  const at = (text: string, nth = 0): Bracket => {
    const found = reading.brackets.filter((b) => textOf(tokens, b.from, b.to) === text)[nth]
    if (!found) throw new Error(`${text} の括弧がない`)
    return found
  }
  return {
    label: (text: string, nth?: number) => bracketLabel(tokens, reading, at(text, nth)),
    aria: (text: string, nth?: number) => bracketAria(tokens, reading, at(text, nth)),
    sentence: (text: string, nth?: number) => bracketSentence(tokens, reading, at(text, nth)),
    word: (i: number) => {
      const word = reading.words.find((w) => w.i === i)
      return word ? wordSentence(tokens, reading, word) : ''
    },
    line: sentenceLine(tokens, reading),
  }
}

describe('仕様書の図と同じ言い方になる', () => {
  const p01 = load('P01')

  it('文型の 1 行', () => expect(p01.line).toBe('第 3 文型 + 分詞構文(結果)'))

  it('括弧の札', () => {
    expect(p01.label('A storm')).toEqual({ main: 'S 名詞句', sub: null })
    expect(p01.label('hit')).toEqual({ main: 'V 動詞', sub: '過去' })
    expect(p01.label('leaving many people without power')).toEqual({
      main: 'M 分詞構文(結果)',
      sub: '副詞的 → 主節',
    })
    expect(p01.label('leaving')).toEqual({ main: 'V′ 現在分詞', sub: null })
    expect(p01.label('without power')).toEqual({ main: 'C′ 前置詞句', sub: '形容詞的 → people' })
  })

  it('解説の決まった部分', () => {
    expect(p01.sentence('without power')).toBe('C′ の前置詞句。形容詞的で、people にかかる。')
    expect(p01.word(7)).toMatch(/^形容詞。people にかかる。/)
  })

  it('読み上げ', () => {
    expect(p01.aria('leaving many people without power')).toBe(
      '修飾語、分詞構文、結果、leaving から power まで',
    )
  })
})

it('品詞が届くまで、1 語だけの括弧には役割だけを出す', () => {
  const p01 = load('P01', { words: false })
  expect(p01.label('hit')).toEqual({ main: 'V', sub: '過去' })
  expect(p01.label('the town').main).toBe('O 名詞句')
})

describe('いろいろな文', () => {
  it.each([
    ['clauses', '第 1 文型 / 第 1 文型'],
    ['passive4', '第 4 文型の受動態'],
    ['coordination', '第 3 文型 + 第 3 文型 + 第 1 文型'],
    ['P13', '第 2 文型 + 名詞節(S)'],
    ['P15', '第 3 文型 + 副詞節(条件)'],
    ['question', '第 3 文型'],
    ['fragment', '文ではなく名詞句'],
  ])('%s の文型は「%s」', (id, line) => expect(load(id).line).toBe(line))

  it('内側へ入るたびに印が増える', () => {
    const long = load('long')
    expect(long.label('the team').main).toBe('S″ 名詞句')
    expect(long.label('to watch').main).toBe('V‴ 動詞のまとまり')
    expect(long.label('they').main).toBe('S⁗ 代名詞')
    expect(long.label('water').main).toBe('O⁗′ 名詞')
  })

  it('括弧の中での語の位置を言う', () => {
    const p01 = load('P01')
    expect(p01.word(4)).toBe('名詞。O の名詞句「the town」の中心の語。')
    expect(p01.word(9)).toBe('前置詞。C′ の前置詞句「without power」を作る語。')
    expect(p01.word(10)).toBe('名詞。前置詞 without の目的語。')
    expect(load('P08').word(3)).toBe('接続詞。つなぎ「so that」の語。')
  })

  it('離れた語どうしの関係を言う', () => {
    expect(load('question').sentence('are')).toBe(
      'V の助動詞。looking at と合わせて 1 つの V になる。',
    )
    expect(load('P04').sentence('It')).toBe('S の代名詞。to sleep well を指す。')
    expect(load('P23').sentence('that he won')).toBe('同格の名詞節。news の中身を言いかえる。')
    expect(load('relative').sentence('live in')).toContain('目的語は、前にある house。')
    expect(load('which').sentence('which made me angry')).toContain('形容詞的で、主節にかかる。')
    expect(load('being').sentence('rich')).toBe(
      'C′ の形容詞。形容詞的で、文に出ていない主語を説明する。',
    )
  })
})
