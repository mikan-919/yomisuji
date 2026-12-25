/** 解析済みの例文。最初の画面に出すものと、典型構文ごとのもの。使うときまで読み込まない */
import type { PatternId } from '../shared/grammar'
import type { Analysis, Notes } from '../shared/types'

/** 最初の画面に出す例文 */
export const HOME_EXAMPLES = [
  { id: 'P01', sentence: 'A storm hit the town, leaving many people without power.' },
  { id: 'telescope', sentence: 'I saw the man with a telescope.' },
  { id: 'reading', sentence: 'My hobby is reading.' },
  { id: 'secretary', sentence: 'I made her my secretary.' },
] as const

type Example = { id: string; sentence: string; analysis: Analysis; notes: Notes | null }

let loading: Promise<Map<string, Example>> | null = null

async function load(): Promise<Map<string, Example>> {
  const [{ readCorpus }, { readNotes }, notes, ...files] = await Promise.all([
    import('../shared/corpus'),
    import('../shared/notes'),
    import('../../data/notes.txt?raw'),
    import('../../data/patterns.txt?raw'),
    import('../../data/gold/patterns.txt?raw'),
    import('../../data/home.txt?raw'),
  ])
  const written = readNotes(notes.default)
  return new Map(
    files
      .flatMap((f) => readCorpus(f.default))
      .map(({ id, sentence, tokens, readings, why }) => [
        id,
        {
          id,
          sentence,
          analysis: { version: 'example', tokens, readings, why },
          notes: written.get(id) ?? null,
        },
      ]),
  )
}

const all = (): Promise<Map<string, Example>> => {
  loading ??= load()
  return loading
}

export const example = async (id: string): Promise<Example | undefined> => (await all()).get(id)

/** 番号は P01、P01-1、P01-2、… */
export const examplesOf = async (id: PatternId): Promise<Example[]> =>
  [...(await all()).values()].filter((e) => e.id === id || e.id.startsWith(`${id}-`))
