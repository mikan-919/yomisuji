/** 構造の解析。答えを読みながら検査し、落ちたら上位のモデルで 1 回だけ作り直す */
import { checkAnalysis, checkStructure, checkWord } from '../shared/check'
import type { AnalyzeEvent } from '../shared/events'
import { RULES_VERSION } from '../shared/grammar'
import { type ReaderEvent, SketchReader } from '../shared/sketch'
import type { Analysis, Issue, Token } from '../shared/types'
import { ask, ModelError, type Runner, type Used } from './ask'
import { MAIN, type Model, STRONG } from './models'
import { structureMessages } from './prompt'

export type Send = (event: AnalyzeEvent) => void

/** 1 回の呼び出しの結果。analysis は、検査を全部通ったときだけ入る */
export type Attempt = {
  analysis: Analysis | null
  issues: Issue[]
  /** 英文ではないと、モデルが答えた */
  refused: boolean
}

/** モデルを 1 回呼ぶ。使った量は、途中で失敗しても used に残る */
export async function attempt(
  ai: Runner,
  model: Model,
  tokens: Token[],
  previous: Issue[],
  send: Send,
  used: Used,
): Promise<Attempt> {
  const reader = new SketchReader(tokens)
  const pass = (events: ReaderEvent[]) => {
    for (const e of events) if (e.type !== 'refused') send(e)
  }
  for await (const line of ask(ai, model, structureMessages(tokens, previous), used)) {
    const events = reader.push(line)
    if (reader.refused) return { analysis: null, issues: [], refused: true }
    // 構造は 1 行で届くので、画面に出す前に全部調べられる
    const [first] = reader.readings
    const isStructure = events.some((e) => e.type === 'bracket')
    const issues = [
      ...reader.issues,
      ...(isStructure && first ? checkStructure(tokens, first) : []),
      ...events.flatMap((e) => (e.type === 'word' ? checkWord(tokens, e.word) : [])),
    ]
    if (issues.length > 0) return { analysis: null, issues, refused: false }
    pass(events)
  }
  const rest = reader.finish()
  const { readings, why } = reader
  const analysis: Analysis = { version: RULES_VERSION, tokens, readings, why }
  const issues = [...reader.issues, ...checkAnalysis(analysis)]
  if (issues.length > 0) return { analysis: null, issues, refused: false }
  pass(rest)
  return { analysis, issues, refused: false }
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

/** モデルを順に試す。2 つ目からは、前のモデルが検査で落ちたときだけ使う */
export async function analyze(
  ai: Runner,
  tokens: Token[],
  send: Send,
  models: readonly Model[] = [MAIN, STRONG],
): Promise<Outcome> {
  const used: Used = { neurons: 0 }
  let issues: Issue[] = []
  let error: Outcome['error'] = null
  for (const [n, model] of models.entries()) {
    const retried = n > 0
    if (retried) send({ type: 'retry' })
    try {
      const result = await attempt(ai, model, tokens, issues, send, used)
      if (result.analysis)
        return {
          analysis: result.analysis,
          model: model.id,
          cost: used.neurons,
          retried,
          error: null,
        }
      error = result.refused ? 'not_english' : 'unreadable'
      issues = result.issues
      // 英文そのものはログに残さない
      console.log({ model: model.id, failedChecks: issues.map((i) => i.check), error })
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
