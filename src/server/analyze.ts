/** 構造の解析。答えを読みながら検査し、落ちたら上位のモデルで 1 回だけ作り直す */
import { checkAnalysis, checkBracket, checkHit, checkWord } from '../shared/check'
import type { AnalyzeEvent } from '../shared/events'
import { AnalysisReader, type ReaderEvent } from '../shared/format'
import { RULES_VERSION } from '../shared/grammar'
import type { Analysis, Issue, Token } from '../shared/types'
import { ask, ModelError, type Runner } from './ask'
import { costOf, MAIN, type Model, STRONG, type Tokens } from './models'
import { retryInput, STRUCTURE_PROMPT, structureInput } from './prompt'

export type Send = (event: AnalyzeEvent) => void

/** 1 回の呼び出しの結果。analysis は、検査を全部通ったときだけ入る */
export type Attempt = {
  analysis: Analysis | null
  issues: Issue[]
  /** 英文ではないと、モデルが答えた */
  refused: boolean
}

/** モデルを 1 回呼ぶ。使ったトークンの数は、途中で失敗しても tokens に残る */
export async function attempt(
  ai: Runner,
  model: Model,
  tokens: Token[],
  previous: Issue[],
  send: Send,
  used: Tokens,
): Promise<Attempt> {
  const reader = new AnalysisReader(tokens)
  const messages = [
    { role: 'system' as const, content: STRUCTURE_PROMPT },
    {
      role: 'user' as const,
      content: previous.length === 0 ? structureInput(tokens) : retryInput(tokens, previous),
    },
  ]
  for await (const line of ask(ai, model, messages, used)) {
    const events = reader.push(line)
    if (reader.refused) return { analysis: null, issues: [], refused: true }
    const issues = [...reader.issues, ...events.flatMap((e) => checkEvent(reader, e))]
    if (issues.length > 0) return { analysis: null, issues, refused: false }
    for (const e of events) if (e.type !== 'refused') send(e)
  }
  for (const e of reader.finish()) if (e.type !== 'refused') send(e)

  const { readings, why } = reader
  const analysis: Analysis = { version: RULES_VERSION, tokens, readings, why }
  const issues = [...reader.issues, ...checkAnalysis(analysis)]
  return { analysis: issues.length === 0 ? analysis : null, issues, refused: false }
}

/** 届くたびに調べられる検査(1・2・4・5・6・8)。3・7・9 は全部そろってから調べる */
function checkEvent(reader: AnalysisReader, e: ReaderEvent): Issue[] {
  if (e.type === 'bracket')
    return checkBracket(reader.tokens, reader.readings[e.reading]?.brackets ?? [], e.bracket)
  if (e.type === 'word') return checkWord(reader.tokens, e.word)
  if (e.type === 'hit') return checkHit(reader.tokens, e.hit)
  return []
}

export type Outcome = {
  analysis: Analysis | null
  model: string
  cost: number
  retried: boolean
  /** 解析できなかった理由 */
  error: 'not_english' | 'unreadable' | 'busy' | 'quota' | 'failed' | null
}

/** 2 つ目のモデルは、1 つ目が検査で落ちたときだけ使う */
export async function analyze(
  ai: Runner,
  tokens: Token[],
  send: Send,
  [first, second]: readonly [Model, Model] = [MAIN, STRONG],
): Promise<Outcome> {
  let cost = 0
  let issues: Issue[] = []
  let error: Outcome['error'] = null
  for (const model of [first, second]) {
    const retried = model === second
    if (retried) send({ type: 'retry' })
    const used: Tokens = { input: 0, output: 0 }
    try {
      const result = await attempt(ai, model, tokens, issues, send, used)
      if (result.analysis)
        return {
          analysis: result.analysis,
          model: model.id,
          cost: cost + costOf(model, used),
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
    cost += costOf(model, used)
    // 無料枠はどのモデルでも同じなので、使い切っていたら作り直さない
    if (error === 'not_english' || error === 'quota') break
  }
  return { analysis: null, model: second.id, cost, retried: true, error }
}
