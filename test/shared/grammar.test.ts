import { describe, expect, it } from 'vitest'
import * as g from '../../src/shared/grammar'

const labels = (table: readonly { label: string }[]) => table.map((x) => x.label)
const unique = (list: readonly unknown[]) => expect(new Set(list).size).toBe(list.length)

describe('仕様書の表と項目の数', () => {
  it('種類・役割・働き', () => {
    expect(labels(g.KINDS).sort()).toEqual(
      [
        '名詞句',
        '形容詞句',
        '副詞句',
        '前置詞句',
        '不定詞句',
        '動名詞句',
        '分詞句',
        '分詞構文',
        '動詞のまとまり',
        '主節',
        '名詞節',
        '形容詞節',
        '副詞節',
        'つなぎ',
      ].sort(),
    )
    expect(labels(g.ROLES)).toEqual(['S', 'V', 'O', 'C', 'M', 'つなぎ', '同格', '挿入'])
    expect(labels(g.FUNCS)).toEqual(['名詞的', '形容詞的', '副詞的'])
  })

  it('原則 5 つと、ぶつかる場面 3 つ', () => {
    expect(g.PRINCIPLES).toHaveLength(5)
    expect(g.PRINCIPLE_CONFLICTS).toHaveLength(3)
  })

  it('括弧の付け方 9 つ、働きの決め方 6 つと O のあとの C、つながり 4 つ', () => {
    expect(g.RULES).toHaveLength(9)
    expect(g.FUNC_RULES).toHaveLength(7)
    expect(g.LINK_TYPES).toHaveLength(4)
  })

  it('典型構文 24 個、検査 9 つ、文型 5 つ', () => {
    expect(g.PATTERNS.map((p) => p.id)).toEqual(
      Array.from({ length: 24 }, (_, n) => `P${String(n + 1).padStart(2, '0')}`),
    )
    expect(g.CHECKS).toHaveLength(9)
    expect(g.SENTENCE_PATTERNS.map((p) => p.n)).toEqual([1, 2, 3, 4, 5])
  })
})

describe('表の値', () => {
  it('略号と用語が重ならない', () => {
    for (const table of [g.KINDS, g.ROLES, g.FUNCS, g.POS, g.LINK_TYPES]) {
      unique(table.map((x) => x.code))
      unique(labels(table))
    }
    unique(labels(g.SENSES))
    unique(labels(g.TENSES))
    // V とつなぎは、種類と役割を同じ略号で書く
    const shared = g.KINDS.map((k) => k.code).filter((c) => g.ROLES.some((r) => r.code === c))
    expect(shared).toEqual(['V', 'J'])
  })

  it('時制は、受動態と組み合わせられる', () => {
    expect(g.isTense('現在完了・受動態')).toBe(true)
    expect(g.isTense('受動態')).toBe(true)
    expect(g.isTense('受動態・現在完了')).toBe(false)
    expect(g.isPassive('現在完了・受動態')).toBe(true)
    expect(g.isPassive('現在完了')).toBe(false)
    expect(g.isPassive(null)).toBe(false)
  })

  it('種類と働きから、やさしい言い方を引ける', () => {
    expect(g.easyWords('前置詞句', '副詞的')).toBe('いつ・どこで・どうやってを足すまとまり')
    for (const kind of g.KINDS) {
      for (const func of [...g.FUNCS.map((f) => f.label), null])
        expect(g.easyWords(kind.label, func)).not.toBe('')
    }
  })
})
