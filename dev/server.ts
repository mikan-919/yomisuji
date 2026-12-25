/**
 * 手元で動かすサーバー。モデルの代わりに、data/ と test/ にある正しい解析を、本物に近い速さで返す。
 * 失敗の画面を試せるように、文の中の言葉で動きを変える。
 */
import home from '../data/home.txt'
import notes from '../data/notes.txt'
import patterns from '../data/patterns.txt'
import shots from '../data/shots.txt'
import worker from '../src/server'
import { MAIN } from '../src/server/models'
import { readCorpus } from '../src/shared/corpus'
import { spacedText, writeAnalysis } from '../src/shared/format'
import { readNotes } from '../src/shared/notes'
import structures from '../test/shared/structures.txt'

const entries = [patterns, home, shots, structures].flatMap(readCorpus)
const written = readNotes(notes)

/** 1 秒に届く文字の数。Gemma 4 での 1 秒 50 トークンくらい */
const SPEED = 150

function reply(answer: string): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  const parts = answer.match(/[\s\S]{1,6}/g) ?? []
  return new ReadableStream({
    async pull(controller) {
      const content = parts.shift()
      if (content === undefined) return controller.close()
      await new Promise((resolve) => setTimeout(resolve, (content.length / SPEED) * 1000))
      const chunk = { choices: [{ delta: { content } }] }
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`))
    },
  })
}

const AI = {
  async run(model: string, { messages }: { messages: { content: string }[] }) {
    const user = messages.at(-1)?.content ?? ''
    const sentence = user.match(/^英文: (.*)$/m)?.[1] ?? ''
    const isNotes = /^w\d+ .* = /m.test(user)
    await new Promise((resolve) => setTimeout(resolve, 600))
    if (/reached the limit/.test(sentence)) throw new Error('3036: daily free allocation')
    if (/very busy/.test(sentence)) throw new Error('3040: Capacity temporarily exceeded')

    const entry = entries.find((e) => [e.sentence, spacedText(e.tokens)].includes(sentence))
    if (!entry) return reply(isNotes ? 'T 手元では作れない訳' : 'S:NP[手元では解析できない]')
    if (!isNotes) {
      const answer = writeAnalysis(entry.tokens, entry, { style: 'levels' })
      // 長い文では、1 回目を途中で間違えて、読み直し中の画面を出す
      const broken = entry.id === 'long' && model === MAIN.id
      return reply(broken ? answer.replace(/\n(?=\w+ v )/, '\n読めない行\n') : answer)
    }
    const known = written.get(entry.id)
    const keys = [...user.matchAll(/^(2?[bw]\d+) (.*?) = /gm)]
    const lines = keys.map(([, key = '', text]) => {
      const note = known?.notes[key as keyof typeof known.notes]
      return `${key} ${note ?? `「${text}」の解説。手元で動かすときの、仮の文`}`
    })
    return reply([...lines, `T ${known?.translation ?? '手元で動かすときの、仮の訳。'}`].join('\n'))
  },
}

export default {
  fetch: (request, env, ctx) =>
    worker.fetch(request, { ...env, AI: AI as unknown as Env['AI'] }, ctx),
} satisfies ExportedHandler<Env>
