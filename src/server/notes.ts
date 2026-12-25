/** 解説を作る。構造より時間がかかるので、括弧と意味が出たあとに分けて頼む */
import type { ErrorCode, NoteEvent } from '../shared/events'
import { noteTargets, readNote, unknownTerms } from '../shared/notes'
import type { Analysis, NoteKey, Notes } from '../shared/types'
import { ask, ModelError, type Runner } from './ask'
import { costOf, MAIN, type Model, type Tokens } from './models'
import { NOTES_PROMPT, notesInput } from './prompt'

export type Explained = {
  /** 半分より多く書けていれば入る。書けなかったところは、決まった部分だけを画面に出す */
  notes: Notes | null
  /** 書けなかった番号 */
  missing: NoteKey[]
  cost: number
  error: Extract<ErrorCode, 'busy' | 'failed'> | 'quota' | null
}

export async function explain(
  ai: Runner,
  analysis: Analysis,
  send: (event: NoteEvent) => void,
  model: Model = MAIN,
): Promise<Explained> {
  const targets = noteTargets(analysis)
  const wanted = new Set<string>(targets.map((t) => t.key))
  const notes: Notes = { notes: {}, translation: null }
  const used: Tokens = { input: 0, output: 0 }
  let error: Explained['error'] = null
  try {
    const messages = [
      { role: 'system' as const, content: NOTES_PROMPT },
      { role: 'user' as const, content: notesInput(analysis) },
    ]
    for await (const line of ask(ai, model, messages, used)) {
      const note = readNote(line)
      if (!note) continue
      const { key, text } = note
      if (key === 'T') {
        notes.translation = text
        send({ type: 'translation', text })
      } else if (wanted.has(key) && unknownTerms(text).length === 0) {
        notes.notes[key] = text
        send({ type: 'note', key, text })
      }
    }
  } catch (e) {
    if (!(e instanceof ModelError)) throw e
    console.error({ model: model.id, reason: e.reason, message: e.message })
    error = e.reason
  }
  const missing = targets.map((t) => t.key).filter((key) => !notes.notes[key])
  const enough = missing.length <= targets.length / 2 && notes.translation !== null
  if (missing.length > 0)
    console.log({ model: model.id, notes: targets.length, missing: missing.length })
  return {
    notes: error === null && enough ? notes : null,
    missing,
    cost: costOf(model, used),
    error: error ?? (enough ? null : 'failed'),
  }
}
