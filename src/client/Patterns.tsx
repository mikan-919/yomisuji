import { type ReactNode, useState } from 'react'
import { textOf } from '../shared/describe'
import { type PatternId, patternOf } from '../shared/grammar'
import type { Hit, Token } from '../shared/types'
import { examplesOf } from './examples'

/** 典型構文と熟語。名前、この文での意味、見分け方 */
export function Patterns({
  sentence,
  tokens,
  hits,
  meaningOf,
  onExample,
}: {
  sentence: string
  tokens: Token[]
  hits: Hit[]
  /** この文での意味。解説と一緒に届くまでは undefined */
  meaningOf: (hit: Hit) => string | undefined
  onExample: (id: string) => void
}): ReactNode {
  return (
    <section aria-label="典型構文">
      {hits.map((hit) => {
        const key = `${hit.id}-${hit.from}-${hit.to}`
        if (hit.id === '熟語')
          return (
            <div className="card" key={key}>
              <h2>
                熟語 <span lang="en">{textOf(tokens, hit.from, hit.to)}</span>
              </h2>
              <p>{hit.meaning}</p>
            </div>
          )
        const { id, form, gist, meaning, spot } = patternOf(hit.id)
        return (
          <div className="card" key={key}>
            <h2>
              {id} {form} → {gist}
            </h2>
            <p>{meaningOf(hit) ?? meaning}</p>
            <p className="muted">{spot}。</p>
            <Examples id={id} except={sentence} onExample={onExample} />
          </div>
        )
      })}
    </section>
  )
}

/** 同じ構文の、解析済みの例文 */
function Examples({
  id,
  except,
  onExample,
}: {
  id: PatternId
  except: string
  onExample: (id: string) => void
}) {
  const [list, setList] = useState<{ id: string; sentence: string }[] | null>(null)
  if (!list)
    return (
      <button type="button" className="quiet" onClick={async () => setList(await examplesOf(id))}>
        同じ構文の例文
      </button>
    )
  return (
    <ul className="examples" lang="en">
      {list
        .filter((e) => e.sentence !== except)
        .map((e) => (
          <li key={e.id}>
            <button type="button" className="quiet" onClick={() => onExample(e.id)}>
              {e.sentence}
            </button>
          </li>
        ))}
    </ul>
  )
}
