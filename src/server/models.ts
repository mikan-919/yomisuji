/** 使うモデルと費用の上限。モデルを変えたら、必ず採点し直す */

export type Model = {
  id: string
  /** 100 万トークンあたりのニューロン。入力と出力 */
  input: number
  output: number
  /** 答える前の推論を切るなど、モデルごとの設定 */
  options: Record<string, unknown>
}

/** 構造と解説を作る */
export const MAIN: Model = {
  id: '@cf/google/gemma-4-26b-a4b-it',
  input: 9_091,
  output: 27_273,
  options: { chat_template_kwargs: { enable_thinking: false } },
}

/** 検査で落ちたときに、1 回だけ構造を作り直す */
export const STRONG: Model = {
  id: '@cf/openai/gpt-oss-120b',
  input: 31_818,
  output: 68_182,
  options: { reasoning_effort: 'low' },
}

/**
 * 費用の上限。単位はニューロン(Workers AI の計算の量)。無料枠は 1 日 10,000 で、
 * 日本時間の朝 9 時に戻る。超えた分が請求されるプランでも 0 円で済むように、少し手前で止める
 */
export const BUDGET = { day: 9_500, month: 300_000 }

export type Tokens = { input: number; output: number }

export const costOf = (model: Model, tokens: Tokens): number =>
  (tokens.input * model.input + tokens.output * model.output) / 1_000_000
