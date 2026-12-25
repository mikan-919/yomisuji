/** 構造の解析。答えを読みながら検査し、落ちたら 1 回だけ直させる */
import { checkAnalysis, checkStructure, checkWord } from '../shared/check'
import type { AnalyzeEvent } from '../shared/events'
import { RULES_VERSION } from '../shared/grammar'
import { type ReaderEvent, SketchReader } from '../shared/sketch'
import type { Analysis, Issue, Token } from '../shared/types'
import { ask, ModelError, type Runner, type Used } from './ask'
import { MAIN, type Model } from './models'
import { structureMessages } from './prompt'

export type Send = (event: AnalyzeEvent) => void

/** 1 回の呼び出しの結果。analysis は、検査を全部通ったときだけ入る */
export type Attempt = {
  analysis: Analysis | null
  /** モデルが書いたもの。検査に落ちたら、そこで読むのをやめる */
  answer: string
  issues: Issue[]
  /** 英文ではないと、モデルが答えた */
  refused: boolean
}

/** モデルを 1 回呼ぶ。使った量は、途中で失敗しても used に残る */
export async function attempt(
  ai: Runner,
  model: Model,
  tokens: Token[],
  failed: Attempt | undefined,
  send: Send,
  used: Used,
): Promise<Attempt> {
  const reader = new SketchReader(tokens)
  const lines: string[] = []
  const result = (issues: Issue[], analysis: Analysis | null = null): Attempt => ({
    analysis,
    answer: lines.join('\n'),
    issues,
    refused: reader.refused !== null,
  })
  const pass = (events: ReaderEvent[]) => {
    for (const e of events) if (e.type !== 'refused') send(e)
  }
  for await (const line of ask(ai, model, structureMessages(tokens, failed), used)) {
    lines.push(line)
    const events = reader.push(line)
    if (reader.refused) return result([])
    // 構造は 1 行で届くので、画面に出す前に全部調べられる
    const [first] = reader.readings
    const isStructure = events.some((e) => e.type === 'bracket')
    const issues = [
      ...reader.issues,
      ...(isStructure && first ? checkStructure(tokens, first) : []),
      ...events.flatMap((e) => (e.type === 'word' ? checkWord(tokens, e.word) : [])),
    ]
    if (issues.length > 0) return result(issues)
    pass(events)
  }
  const rest = reader.finish()
  const { readings, why } = reader
  const analysis: Analysis = { version: RULES_VERSION, tokens, readings, why }
  const issues = [...reader.issues, ...checkAnalysis(analysis)]
  if (issues.length > 0) return result(issues)
  pass(rest)
  return result([], analysis)
}

export type Outcome = {
  analysis: Analysis | null
  model: string
  /** 使ったニューロン */
  cost: number
  retried: boolean
  /** 解析できなかった理由 */
  error: 'not_english' | 'unreadable' | 'busy' | 'quota' | 'failed' | null
}

/** モデルを順に試す。2 回目からは、前の答えと間違いを見せて直させる */
export async function analyze(
  ai: Runner,
  tokens: Token[],
  send: Send,
  models: readonly Model[] = [MAIN, MAIN],
): Promise<Outcome> {
  const used: Used = { neurons: 0 }
  let failed: Attempt | undefined
  let error: Outcome['error'] = null
  for (const [n, model] of models.entries()) {
    const retried = n > 0
    if (retried) send({ type: 'retry' })
    try {
      const result = await attempt(ai, model, tokens, failed, send, used)
      if (result.analysis)
        return {
          analysis: result.analysis,
          model: model.id,
          cost: used.neurons,
          retried,
          error: null,
        }
      error = result.refused ? 'not_english' : 'unreadable'
      failed = result
      // 英文そのものはログに残さない
      console.log({ model: model.id, failedChecks: result.issues.map((i) => i.check), error })
    } catch (e) {
      if (!(e instanceof ModelError)) throw e
      console.error({ model: model.id, reason: e.reason, message: e.message })
      error = e.reason
    }
    // 無料枠はどのモデルでも同じなので、使い切っていたら作り直さない
    if (error === 'not_english' || error === 'quota') break
  }
  const last = models.at(-1)?.id ?? ''
  return { analysis: null, model: last, cost: used.neurons, retried: models.length > 1, error }
}
