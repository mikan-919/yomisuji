/** サーバーから画面へ、1 行に 1 つずつ JSON で送るもの */
import type { ReaderEvent } from './sketch'
import type { InputProblem } from './tokenize'
import type { Analysis, NoteKey, Notes, Token } from './types'

export type ErrorCode =
  | InputProblem
  /** 作り直しても検査を通らない */
  | 'unreadable'
  /** モデルが混んでいる */
  | 'busy'
  /** 1 人・1 日・1 か月の上限 */
  | 'limit_you'
  | 'limit_day'
  | 'limit_month'
  /** 消されたか、もともとない */
  | 'gone'
  | 'failed'

/** resetAt は、上限が戻る時刻 */
export type ErrorEvent = { type: 'error'; code: ErrorCode; resetAt?: string }

export type AnalyzeEvent =
  /** 新しい文。このあと括弧と意味が順に届く */
  | { type: 'start'; id: string; tokens: Token[] }
  /** 保存済みの文。全部まとめて届く */
  | { type: 'saved'; id: string; analysis: Analysis; notes: Notes | null }
  | Exclude<ReaderEvent, { type: 'refused' }>
  /** 検査で落ちた。届いたものを捨てて、もう一度はじめから届く */
  | { type: 'retry' }
  | { type: 'done' }
  | ErrorEvent

export type NoteEvent =
  | { type: 'note'; key: NoteKey; text: string }
  | { type: 'translation'; text: string }
  | { type: 'done' }
  | ErrorEvent
