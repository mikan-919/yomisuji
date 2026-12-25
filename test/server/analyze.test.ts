import { describe, expect, it } from 'vitest'
import patterns from '../../data/patterns.txt'
import shots from '../../data/shots.txt'
import { attempt } from '../../src/server/analyze'
import { MAIN } from '../../src/server/models'
import { readCorpus } from '../../src/shared/corpus'
import type { AnalyzeEvent } from '../../src/shared/events'
import { writeAnalysis } from '../../src/shared/format'
import type { Bracket } from '../../src/shared/types'
import structures from '../shared/structures.txt'
import { fakeAi } from './fake'

const entries = [patterns, structures, shots].flatMap(readCorpus)

describe.each(['levels', 'nested'] as const)(
  '正しい解析は、届くたびの検査でも落ちない(%s)',
  (style) => {
    it.each(entries.map((e) => [e.id, e] as const))('%s', async (_, e) => {
      const ai = fakeAi(writeAnalysis(e.tokens, e, { style }))
      const events: AnalyzeEvent[] = []
      const used = { input: 0, output: 0 }
      const result = await attempt(ai, MAIN, e.tokens, [], (x) => events.push(x), used)
      expect(result.issues).toEqual([])
      expect(result.analysis?.readings).toEqual(
        e.readings.map((r) => ({ ...r, brackets: expect.any(Array) })),
      )
      // 画面は、同じ番号の括弧を置き換えていくだけで、保存した結果と同じになる
      const drawn = e.readings.map(() => new Map<number, Bracket>())
      for (const x of events)
        if (x.type === 'bracket') drawn[x.reading]?.set(x.bracket.id, x.bracket)
      expect(drawn.map((m) => [...m.values()])).toEqual(
        result.analysis?.readings.map((r) => r.brackets),
      )
      expect(used).toEqual({ input: 1000, output: 100 })
    })
  },
)
