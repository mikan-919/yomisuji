/**
 * 図だけを出す見本。/e2e/diagram.html?id=P01&reading=2&faded=1
 * うしろに #5 と付けると、解析が 5 行目まで届いたところを出す
 */
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import patterns from '../data/patterns.txt?raw'
import { Diagram, type Selection } from '../src/client/diagram'
import { type Entry, readCorpus } from '../src/shared/corpus'
import { changedBrackets } from '../src/shared/notes'
import structures from '../test/shared/structures.txt?raw'
import rare from './rare.txt?raw'
import '../src/client/theme.css'

const query = new URLSearchParams(location.search)
const n = Number(query.get('reading') ?? 1) - 1

/** 解析のはじめの数行だけが届いたところ */
function arrived(entry: Entry, lines: number): Entry | undefined {
  const body = entry.body.split('\n').slice(0, lines).join('\n')
  return readCorpus(`## ${entry.id}\n${entry.sentence}\n\n${body}`)[0]
}

function Preview({ entry }: { entry: Entry }) {
  const [hash, setHash] = useState(location.hash)
  const [selection, setSelection] = useState<Selection | null>(null)
  useEffect(() => {
    const change = () => setHash(location.hash)
    addEventListener('hashchange', change)
    return () => removeEventListener('hashchange', change)
  }, [])

  const { tokens, readings } = (hash && arrived(entry, Number(hash.slice(1)))) || entry
  const [first] = readings
  const reading = readings[n] ?? { brackets: [], words: [], links: [], hits: [] }
  return (
    <Diagram
      tokens={tokens}
      reading={reading}
      selection={selection}
      onSelect={setSelection}
      {...(first && n > 0 && { changed: changedBrackets(first, reading) })}
      faded={query.has('faded')}
    />
  )
}

const entry = [patterns, structures, rare].flatMap(readCorpus).find((e) => e.id === query.get('id'))
const root = document.getElementById('root')
if (root) createRoot(root).render(entry ? <Preview entry={entry} /> : <p>この id の文はない</p>)
