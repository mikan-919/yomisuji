/**
 * 手元で動かすサーバー。モデルの代わりに、data/ と test/ にある正しい解析を、本物に近い速さで返す。
 * 失敗の画面を試せるように、文の中の言葉で動きを変える。
 *
 *   reached the limit  無料枠を使い切る。その日の残りは、どの新しい文も断るようになる
 *   very busy          モデルが混んでいる
 *   phone              解説だけ、1 回目に失敗する
 *   data/ にない文     検査に通らない
 *   test/shared/structures.txt の long   1 回目は検査に落ちて、書き直す
 */
import home from '../data/home.txt'
import notes from '../data/notes.txt'
import patterns from '../data/patterns.txt'
import shots from '../data/shots.txt'
import worker from '../src/server'
import { readCorpus } from '../src/shared/corpus'
import { spacedText } from '../src/shared/format'
import { readNotes } from '../src/shared/notes'
import { writeAnswer } from '../src/shared/sketch'
import structures from '../test/shared/structures.txt'

const entries = [patterns, home, shots, structures].flatMap(readCorpus)
const written = readNotes(notes)

/** 解説に 1 回失敗した文 */
const failed = new Set<string>()

/** speed は、1 秒に届く文字の数 */
function reply(answer: string, speed: number): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  const parts = answer.match(/[\s\S]{1,6}/g) ?? []
  return new ReadableStream({
    async pull(controller) {
      const content = parts.shift()
      if (content === undefined) return controller.close()
      await new Promise((resolve) => setTimeout(resolve, (content.length / speed) * 1000))
      const chunk = { choices: [{ delta: { content } }] }
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`))
    },
  })
}

const fakeModel = (speed: number) => ({
  async run(_model: string, { messages }: { messages: { content: string }[] }) {
    const user = messages.findLast((m) => m.content.startsWith('英文: '))?.content ?? ''
    const isRetry = messages.at(-1)?.content !== user
    const sentence = user.match(/^英文: (.*)$/m)?.[1] ?? ''
    const isNotes = /^w\d+ .* = /m.test(user)
    await new Promise((resolve) => setTimeout(resolve, 600))
    if (/reached the limit/.test(sentence)) throw new Error('3036: daily free allocation')
    if (
      /very busy/.test(sentence) ||
      (isNotes && /phone/.test(sentence) && !failed.has(sentence))
    ) {
      failed.add(sentence)
      throw new Error('3040: Capacity temporarily exceeded')
    }

    const entry = entries.find((e) => [e.sentence, spacedText(e.tokens)].includes(sentence))
    if (!entry) return reply('S:NP[手元では解析できない] V[文]', speed)
    if (!isNotes) {
      const answer = writeAnswer(entry.tokens, entry)
      // 長い文では、1 回目を途中で間違えて、読み直し中の画面を出す
      const broken = entry.id === 'long' && !isRetry
      return reply(broken ? answer.replace(/(\n\w+) v /, '$1 表にない品詞 ') : answer, speed)
    }
    const known = written.get(entry.id)
    const keys = [...user.matchAll(/^(2?[bwp]\d+) (.*?) = /gm)]
    const hits = entry.readings[0]?.hits ?? []
    const lines = keys.map(([, key = '', text]) => {
      const hit = key.startsWith('p') ? hits[Number(key.slice(1)) - 1]?.meaning : undefined
      const note = hit ?? known?.notes[key as keyof typeof known.notes]
      return `${key} ${note ?? `「${text}」の解説。手元で動かすときの、仮の文`}`
    })
    const translation = `T ${known?.translation ?? '手元で動かすときの、仮の訳。'}`
    return reply([...lines, translation].join('\n'), speed)
  },
})

export default {
  // Gemma 4 での 1 秒 50 トークンは、150 文字くらい
  fetch: (request, { SPEED = '150', ...env }, ctx) =>
    worker.fetch(request, { ...env, AI: fakeModel(Number(SPEED)) as unknown as Env['AI'] }, ctx),
} satisfies ExportedHandler<Env & { SPEED?: string }>
