import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { sentenceLine } from '../shared/describe'
import { FUNCS, RULES_VERSION } from '../shared/grammar'
import { changedBrackets, hitKey } from '../shared/notes'
import { Diagram, type Selection } from './diagram'
import { Explanation } from './Explanation'
import { canRetry, errorText } from './messages'
import { Panel, scrolling } from './Panel'
import { Patterns } from './Patterns'
import { ReportButton, ShareButton } from './Send'
import { analysisOf, type Session } from './session'
import type { Entry } from './storage'

export function Result({
  session,
  entry,
  choices,
  easy,
  onEasy,
  onOpen,
  onExample,
  onNotes,
  onShare,
}: {
  session: Session
  entry: Entry | undefined
  choices: string[]
  easy: boolean
  onEasy: (on: boolean) => void
  onOpen: (sentence: string) => void
  onExample: (id: string) => void
  onNotes: () => void
  onShare: (share: Entry['share'] | null) => void
}): ReactNode {
  const [shown, setShown] = useState(0)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [translated, setTranslated] = useState(false)
  const article = useRef<HTMLElement>(null)
  const { tokens, readings, status, error, notes, notesStatus, why } = session
  const analysis = useMemo(() => analysisOf(session, RULES_VERSION), [session])
  const n = Math.min(shown, Math.max(0, readings.length - 1))
  const reading = readings[n] ?? { brackets: [], words: [], links: [], hits: [] }
  const [first, second] = readings
  const changed = useMemo(() => {
    if (!first || !second) return undefined
    return n === 0 ? changedBrackets(second, first) : changedBrackets(first, second)
  }, [first, second, n])
  const done = status === 'done' && !error

  useEffect(() => {
    if (selection && article.current) reveal(article.current)
  }, [selection])

  return (
    <article className="result" ref={article}>
      <div className="column heading">
        <h1 aria-live="polite">
          {error
            ? error.code === 'gone'
              ? '開けませんでした'
              : '解析できませんでした'
            : status === 'retrying'
              ? '読み直し中…'
              : done
                ? sentenceLine(tokens, reading)
                : '解析中…'}
        </h1>
        {done && readings.length > 1 && (
          <fieldset className="switch">
            <legend className="hidden">読み</legend>
            {readings.map((_, i) => (
              <button
                // biome-ignore lint/suspicious/noArrayIndexKey: 読みは順番で決まる
                key={i}
                type="button"
                aria-pressed={i === n}
                onClick={() => {
                  setShown(i)
                  setSelection(null)
                }}
              >
                読み {i + 1}
              </button>
            ))}
          </fieldset>
        )}
        {!error && (
          <ul className="colors" aria-label="色の意味">
            {FUNCS.map((f) => (
              <li key={f.code} data-color={f.color}>
                {f.label}
              </li>
            ))}
            <li data-color="verb">動詞</li>
          </ul>
        )}
        {done && why && readings.length > 1 && <p className="why">{why}。</p>}
      </div>

      <Diagram
        tokens={tokens}
        reading={reading}
        selection={selection}
        onSelect={setSelection}
        {...(changed && { changed })}
        faded={status === 'retrying'}
      />

      <div className="column">
        {error ? (
          <>
            <p className="problem" role="alert">
              {errorText(error, session.sentence)}
            </p>
            {canRetry(error) && (
              <button type="button" onClick={() => onOpen(session.sentence)}>
                もう一度
              </button>
            )}
          </>
        ) : (
          <Explanation
            analysis={analysis}
            reading={n}
            selection={selection}
            notes={notes}
            notesStatus={notesStatus}
            easy={easy}
            onNotes={onNotes}
          />
        )}
        {reading.hits.length > 0 && (
          <Patterns
            sentence={session.sentence}
            hits={reading.hits}
            tokens={tokens}
            meaningOf={(hit) => hit.meaning || notes.notes[hitKey(analysis, n, hit)]}
            onExample={onExample}
          />
        )}
        {done && (
          <div className="actions">
            <button
              type="button"
              aria-pressed={translated}
              onClick={() => setTranslated(!translated)}
            >
              訳を見る
            </button>
            {translated && (
              <Panel>
                {notes.translation ??
                  (notesStatus === 'waiting' ? '訳は準備中…' : '訳はまだありません。')}
              </Panel>
            )}
            <button type="button" aria-pressed={easy} onClick={() => onEasy(!easy)}>
              やさしい言い方
            </button>
            {session.id !== null && (
              <>
                <ShareButton id={session.id} share={entry?.share} onShare={onShare} />
                <ReportButton id={session.id} reading={n} />
              </>
            )}
          </div>
        )}
        {choices.length > 1 && (
          <nav className="list" aria-label="ほかの文">
            <h2>ほかの文</h2>
            <ol lang="en">
              {choices.map((sentence, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: 同じ文が 2 回出ることがある
                <li key={i}>
                  <button
                    type="button"
                    disabled={sentence === session.sentence}
                    onClick={() => onOpen(sentence)}
                  >
                    {sentence}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        )}
      </div>
    </article>
  )
}

/** 横にしたスマホでも、押したところと解説の両方が見えるように、足りない分だけ縦に動かす */
function reveal(article: HTMLElement) {
  const pressed = article.querySelector('.dg [aria-pressed="true"]')
  const box = article.querySelector('.explanation')
  if (!pressed || !box) return
  const hidden = box.getBoundingClientRect().bottom + 12 - innerHeight
  const room = pressed.getBoundingClientRect().top - 8
  const top = Math.min(hidden, room)
  if (top > 0) scrollBy({ top, behavior: scrolling() })
}
