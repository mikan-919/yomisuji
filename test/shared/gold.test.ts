import { describe, expect, it } from 'vitest'
import others from '../../data/gold/others.txt'
import patternFile from '../../data/gold/patterns.txt'
import samples from '../../data/patterns.txt'
import shots from '../../data/shots.txt'
import { checkAnalysis, isMissingMeaning } from '../../src/shared/check'
import { type Entry, readCorpus } from '../../src/shared/corpus'
import { PATTERNS } from '../../src/shared/grammar'

const byPattern = readCorpus(patternFile)
const rest = readCorpus(others)
const all = [...byPattern, ...rest]

const issues = ({ tokens, readings, why, ...e }: Entry) => [
  ...e.issues,
  ...checkAnalysis({ version: '', tokens, readings, why }),
]

describe('採点用の正解', () => {
  it('150 文あり、同じ文がなく、モデルに見せる手本とも重ならない', () => {
    expect(all).toHaveLength(150)
    const sentences = all.map((e) => e.sentence)
    expect(new Set(sentences).size).toBe(150)
    for (const e of [...readCorpus(shots), ...readCorpus(samples)])
      expect(sentences).not.toContain(e.sentence)
  })

  it('典型構文ごとに 3 文あり、その構文が当てはまる', () => {
    for (const { id } of PATTERNS) {
      const three = byPattern.filter((e) => e.id.startsWith(`${id}-`))
      expect(three.map((e) => e.id)).toEqual([`${id}-1`, `${id}-2`, `${id}-3`])
      for (const e of three) expect(e.readings[0]?.hits.map((h) => h.id)).toContain(id)
    }
  })

  it.each(byPattern.map((e) => [e.id, e] as const))('%s は 9 つの検査に通る', (_, e) => {
    expect(issues(e)).toEqual([])
  })

  it.each(rest.map((e) => [e.id, e] as const))('%s は、語の意味のほかの検査に通る', (_, e) => {
    expect(issues(e).filter((i) => !isMissingMeaning(i))).toEqual([])
    if (e.readings.length > 1) expect(e.why).not.toBeNull()
  })
})
