/** モデルの答えを正解と比べて、合った数を数える。見る点と合格点は仕様書のとおり */
import { mainVerbOf } from '../src/shared/tree'
import type { Reading, Token } from '../src/shared/types'
import { rangeOf, sameTarget } from './compare'

export type Score = {
  sentences: number
  /** 9 つの検査を全部通った文 */
  passed: number
  /** 前置詞句の働きとかかり先 */
  phrases: number
  phrasesRight: number
  /** 文型 */
  verbs: number
  verbsRight: number
  /** 括弧の範囲と種類 */
  brackets: number
  bracketsFound: number
  bracketsRight: number
  /** 典型構文 */
  patterns: number
  patternsFound: number
  patternsRight: number
}

export const NOTHING: Score = {
  sentences: 0,
  passed: 0,
  phrases: 0,
  phrasesRight: 0,
  verbs: 0,
  verbsRight: 0,
  brackets: 0,
  bracketsFound: 0,
  bracketsRight: 0,
  patterns: 0,
  patternsFound: 0,
  patternsRight: 0,
}

export const add = (a: Score, b: Score): Score =>
  Object.fromEntries(
    Object.keys(NOTHING).map((k) => [k, a[k as keyof Score] + b[k as keyof Score]]),
  ) as Score

/** 両方にあるものの数。同じものが 2 つあれば、2 つまで数える */
function shared(a: readonly string[], b: readonly string[]): number {
  const rest = [...b]
  return a.filter((x) => {
    const at = rest.indexOf(x)
    if (at >= 0) rest.splice(at, 1)
    return at >= 0
  }).length
}

/** 正解の読み 1 つと比べる。答えが検査を通らなかったら null を渡し、全部外れたとみなす */
function against(tokens: readonly Token[], gold: Reading, answer: Reading | null): Score {
  const shapes = (r: Reading | null) =>
    (r?.brackets ?? []).map((b) => `${rangeOf(tokens, b)} ${b.kind}`)
  const phrases = (r: Reading | null) =>
    (r?.brackets ?? []).filter((b) => b.kind === '前置詞句' && b.func !== null)
  const verbs = (r: Reading | null) =>
    (r?.brackets ?? [])
      .filter((b) => b.role === 'V' && b.pattern !== null)
      .map((b) => `${mainVerbOf(tokens, b)} ${b.pattern}`)
  const patterns = (r: Reading | null) => [
    ...new Set((r?.hits ?? []).filter((h) => h.id !== '熟語').map((h) => h.id)),
  ]
  return {
    sentences: 1,
    passed: answer ? 1 : 0,
    phrases: phrases(gold).length,
    phrasesRight: phrases(gold).filter((g) =>
      phrases(answer).some(
        (a) =>
          rangeOf(tokens, a) === rangeOf(tokens, g) &&
          a.func === g.func &&
          sameTarget(a.target, g.target, gold),
      ),
    ).length,
    verbs: verbs(gold).length,
    verbsRight: shared(verbs(gold), verbs(answer)),
    brackets: shapes(gold).length,
    bracketsFound: shapes(answer).length,
    bracketsRight: shared(shapes(gold), shapes(answer)),
    patterns: patterns(gold).length,
    patternsFound: patterns(answer).length,
    patternsRight: shared(patterns(gold), patterns(answer)),
  }
}

/** 答えの読み 1 を採点する。正解の読みが 2 つあれば、近いほうと比べる */
export function measure(
  tokens: readonly Token[],
  gold: readonly Reading[],
  answer: Reading | null,
): Score {
  const scores = gold.map((g) => against(tokens, g, answer))
  const right = (s: Score) => s.bracketsRight + s.phrasesRight + s.verbsRight
  return scores.sort((a, b) => right(b) - right(a))[0] ?? NOTHING
}

const rate = (part: number, whole: number): number => (whole === 0 ? 1 : part / whole)

type Rate = { name: string; value: number; mark: number; goal: '以上' | '以下' }

/** 見る点ごとの割合と合格点 */
export const rates = (s: Score): Rate[] => [
  { name: '検査を通る', value: rate(s.passed, s.sentences), mark: 0.99, goal: '以上' },
  {
    name: '前置詞句の働きとかかり先',
    value: rate(s.phrasesRight, s.phrases),
    mark: 0.95,
    goal: '以上',
  },
  { name: '文型', value: rate(s.verbsRight, s.verbs), mark: 0.95, goal: '以上' },
  {
    // 足りない括弧と余分な括弧の、両方を数える(F 値)
    name: '括弧の範囲と種類',
    value: rate(2 * s.bracketsRight, s.brackets + s.bracketsFound),
    mark: 0.9,
    goal: '以上',
  },
  {
    name: '典型構文の見逃し',
    value: 1 - rate(s.patternsRight, s.patterns),
    mark: 0.05,
    goal: '以下',
  },
  {
    name: 'ない構文を出す誤り',
    value: 1 - rate(s.patternsRight, s.patternsFound),
    mark: 0.05,
    goal: '以下',
  },
]
