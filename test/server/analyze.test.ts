import { describe, expect, it } from 'vitest'
import patterns from '../../data/patterns.txt'
import shots from '../../data/shots.txt'
import { attempt } from '../../src/server/analyze'
import { MAIN } from '../../src/server/models'
import { readCorpus } from '../../src/shared/corpus'
import type { AnalyzeEvent } from '../../src/shared/events'
import { writeAnswer } from '../../src/shared/sketch'
import type { Bracket, Reading } from '../../src/shared/types'
import structures from '../shared/structures.txt'
import { fakeAi } from './fake'

const entries = [patterns, structures, shots].flatMap(readCorpus)

describe('正しい答えは、検査に落ちずに、全部の値がそろう', () => {
  it.each(entries.map((e) => [e.id, e] as const))('%s', async (_, e) => {
    const ai = fakeAi(writeAnswer(e.tokens, e))
    const events: AnalyzeEvent[] = []
    const used = { neurons: 0 }
    const result = await attempt(ai, MAIN, e.tokens, undefined, (x) => events.push(x), used)
    expect(result.issues).toEqual([])
    const plain = (r: Reading) => ({ brackets: r.brackets, words: r.words, links: r.links })
    expect(result.analysis?.readings.map(plain)).toEqual(e.readings.map(plain))
    expect(used.neurons).toBe(80)

    // 画面が受け取ったものを重ねると、保存した結果と同じになる
    const drawn = e.readings.map((): Bracket[] => [])
    for (const x of events) if (x.type === 'bracket') drawn[x.reading]?.push(x.bracket)
    expect(drawn).toEqual(e.readings.map((r) => r.brackets))
  })
})
