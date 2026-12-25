import { bracketSentence, easySentences, textOf, wordSentence } from '../shared/describe'
import { bracketKey, wordKey } from '../shared/notes'
import type { Analysis, Notes } from '../shared/types'
import { bracketColor, type Selection, wordColor } from './diagram'
import type { Session } from './session'

/** 押した語か括弧の、働き・かかり先・そう読む理由 */
export function Explanation({
  analysis,
  reading: n,
  selection,
  notes,
  notesStatus,
  easy,
  onNotes,
}: {
  analysis: Analysis
  reading: number
  selection: Selection | null
  notes: Notes
  notesStatus: Session['notesStatus']
  easy: boolean
  onNotes: () => void
}) {
  const { tokens, readings } = analysis
  const reading = readings[n]
  if (!reading) return null
  const bracket =
    selection?.kind === 'bracket' ? reading.brackets.find((b) => b.id === selection.id) : undefined
  const word =
    selection?.kind === 'word' ? reading.words.find((w) => w.i === selection.i) : undefined
  if (!bracket && !word)
    return (
      <p className="hint">
        語か括弧を押すと、働きと、そう読む理由が出ます。
        {tokens.length > 7 && <span className="turn">スマホを横にすると、広く読めます。</span>}
      </p>
    )

  const title = bracket ? textOf(tokens, bracket.from, bracket.to) : tokens[word?.i ?? 0]?.text
  const fixed = bracket
    ? bracketSentence(tokens, reading, bracket)
    : word && wordSentence(tokens, reading, word)
  const key = bracket ? bracketKey(analysis, n, bracket) : word && wordKey(analysis, n, word)
  const note = key && notes.notes[key]
  const color = bracket ? bracketColor(bracket) : wordColor(word)

  return (
    <section className="explanation" data-color={color} aria-live="polite">
      <h2>
        <span lang="en">{title}</span>
        {word && <small>{word.gloss}</small>}
      </h2>
      <p>{fixed}</p>
      {note && <p>{note}</p>}
      {!note && notesStatus === 'waiting' && <p className="muted">そう読む理由は準備中…</p>}
      {!note && notesStatus === 'failed' && (
        <p className="muted">
          そう読む理由を作れませんでした。
          <button type="button" className="quiet" onClick={onNotes}>
            もう一度
          </button>
        </p>
      )}
      {easy && bracket && (
        <ul className="easy">
          {easySentences(bracket).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </section>
  )
}
