import { HOME_EXAMPLES } from './examples'
import type { Entry } from './storage'

export function Home({
  choices,
  entries,
  onOpen,
  onExample,
  onForget,
  onClear,
}: {
  choices: string[]
  entries: Entry[]
  onOpen: (sentence: string) => void
  onExample: (id: string) => void
  onForget: (sentence: string) => void
  onClear: () => void
}) {
  if (choices.length > 0)
    return (
      <section className="list">
        <h2>読む文を選んでください</h2>
        <ol lang="en">
          {choices.map((sentence, n) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 同じ文が 2 回出ることがある
            <li key={n}>
              <button type="button" onClick={() => onOpen(sentence)}>
                {sentence}
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className="quiet" onClick={onClear}>
          一覧を閉じる
        </button>
      </section>
    )
  return (
    <>
      <section className="list">
        <h2>例文</h2>
        <ul lang="en">
          {HOME_EXAMPLES.map(({ id, sentence }) => (
            <li key={id}>
              <button type="button" onClick={() => onExample(id)}>
                {sentence}
              </button>
            </li>
          ))}
        </ul>
      </section>
      {entries.length > 0 && (
        <section className="list">
          <h2>履歴</h2>
          <ul lang="en">
            {entries.map((e) => (
              <li key={e.sentence}>
                <button type="button" onClick={() => onOpen(e.sentence)}>
                  {e.sentence}
                </button>
                <button
                  type="button"
                  className="remove"
                  aria-label={`履歴から消す: ${e.sentence}`}
                  onClick={() => onForget(e.sentence)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <p className="muted">履歴はこの端末の中だけに、30 件まで残ります。</p>
        </section>
      )}
    </>
  )
}
