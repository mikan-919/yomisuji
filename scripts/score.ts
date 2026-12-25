/**
 * モデルを、正解の付いた文で採点する。
 *
 *   bun scripts/score.ts run <名前> [--set dev|gold] [--models gemma,gemma] [--notes]
 *   bun scripts/score.ts show <名前>... [--details] [--again]
 *
 * gold は採点用の 150 文、dev はそのうちの 24 文で、指示文を直すときに使う。
 * models は試す順に並べる。2 つ目からは、検査に落ちた答えを直すときだけ使う。
 * again を付けると、保存してある答えを今のコードで読み直して採点する。読む側だけを直したときに使う。
 * run は、1 文ごとの結果を results/<名前>.jsonl に足す。無料枠を使い切って止まったら、
 * 枠が戻ってから同じコマンドを動かすと、残りの文から続ける
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { analyze } from '../src/server/analyze'
import { type Runner, readEvents, textOf } from '../src/server/ask'
import { BUDGET, MAIN, type Model } from '../src/server/models'
import { explain } from '../src/server/notes'
import { checkAnalysis, isMissingMeaning } from '../src/shared/check'
import type { Entry } from '../src/shared/corpus'
import { SketchReader } from '../src/shared/sketch'
import type { Analysis, Notes } from '../src/shared/types'
import { differences } from './compare'
import { gold } from './gold'
import { add, measure, NOTHING, rates } from './measure'
import { restRunner } from './rest'

const oss = (size: string, input: number, output: number): Model => ({
  id: `@cf/openai/gpt-oss-${size}`,
  input,
  output,
  options: { reasoning_effort: 'low' },
})

/** 試すモデル */
const MODELS: Record<string, Model> = {
  gemma: MAIN,
  'gpt-oss-20b': oss('20b', 18_182, 27_273),
  'gpt-oss-120b': oss('120b', 31_818, 68_182),
  'glm-flash': {
    id: '@cf/zai-org/glm-4.7-flash',
    input: 5_500,
    output: 36_400,
    options: { chat_template_kwargs: { enable_thinking: false } },
  },
}

/** 指示文を直すときに見る文。ほかの 126 文は、直した指示文の効き目を確かめるまで見ない */
const DEV =
  'P02-2 P03-1 P04-3 P05-3 P07-2 P09-3 P12-3 P14-3 P16-3 P18-2 P19-2 P20-3 P24-2 S1-3 S3-4 S4-3 ' +
  'PP-02 PP-10 PP-16 LONG-03 LONG-12 LONG-16 ING-05 AMB-2'

const SETS: Record<string, () => Entry[]> = {
  dev: () => gold().filter((e) => DEV.split(' ').includes(e.id)),
  gold,
}

type Row = {
  id: string
  analysis: Analysis | null
  error: string | null
  retried: boolean
  /** 最初の括弧が届くまでと、全部届くまでの時間 */
  firstMs: number | null
  ms: number
  cost: number
  notes?: { notes: Notes | null; ms: number; cost: number }
  /** モデルが返した文字を、呼んだ順にそのまま */
  answers: string[]
}

const fileOf = (name: string): string => `results/${name}.jsonl`

const load = (name: string): Row[] =>
  existsSync(fileOf(name))
    ? readFileSync(fileOf(name), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as Row)
    : []

/** 届いたものを写しながら、そのまま渡す */
const recording = (ai: Runner, calls: Uint8Array<ArrayBuffer>[][]): Runner => ({
  async run(...args) {
    const copy: Uint8Array<ArrayBuffer>[] = []
    calls.push(copy)
    const body = (await ai.run(...args)) as ReadableStream<Uint8Array<ArrayBuffer>>
    return body.pipeThrough(
      new TransformStream({
        transform(bytes, controller) {
          copy.push(bytes)
          controller.enqueue(bytes)
        },
      }),
    )
  },
})

async function readCall(call: Uint8Array<ArrayBuffer>[]): Promise<string> {
  let text = ''
  for await (const chunk of readEvents(new Blob(call).stream())) text += textOf(chunk)
  return text
}

async function runOne(ai: Runner, entry: Entry, models: Model[], withNotes: boolean): Promise<Row> {
  const calls: Uint8Array<ArrayBuffer>[][] = []
  const start = performance.now()
  const since = () => Math.round(performance.now() - start)
  let firstMs: number | null = null
  const { analysis, error, retried, cost } = await analyze(
    recording(ai, calls),
    entry.tokens,
    (e) => {
      if (e.type === 'bracket') firstMs ??= since()
      if (e.type === 'retry') firstMs = null
    },
    models,
  )
  const ms = since()
  const row = { id: entry.id, analysis, error, retried, firstMs, ms, cost }
  if (!withNotes || !analysis) return { ...row, answers: await Promise.all(calls.map(readCall)) }
  const { notes, cost: notesCost } = await explain(
    recording(ai, calls),
    analysis,
    () => {},
    models[0] ?? MAIN,
  )
  return {
    ...row,
    notes: { notes, ms: since() - ms, cost: notesCost },
    answers: await Promise.all(calls.map(readCall)),
  }
}

async function run(name: string, set: string, models: Model[], withNotes: boolean) {
  const done = new Set(load(name).map((r) => r.id))
  const waiting = (SETS[set]?.() ?? []).filter((e) => !done.has(e.id))
  console.log(`${name}: ${models.map((m) => m.id).join(' → ')}、残り ${waiting.length} 文`)
  const ai = await restRunner()
  mkdirSync('results', { recursive: true })
  let stopped = false
  const worker = async () => {
    for (let e = waiting.shift(); e && !stopped; e = waiting.shift()) {
      const row = await runOne(ai, e, models, withNotes)
      if (row.error === 'quota') {
        stopped = true
        console.log('無料枠を使い切った。日本時間の朝 9 時を過ぎてから、同じコマンドで続ける')
      } else if (row.error === 'busy' || row.error === 'failed') {
        console.log(`${e.id}: ${row.error}。次に動かしたときに、もう一度試す`)
      } else {
        appendFileSync(fileOf(name), `${JSON.stringify(row)}\n`)
        console.log(`${e.id}: ${row.error ?? 'ok'}${row.retried ? '(作り直し)' : ''} ${row.ms} ms`)
      }
    }
  }
  await Promise.all([worker(), worker(), worker()])
}

const percent = (x: number): string => `${(x * 100).toFixed(1)}%`

/** 小さいほうから数えて、割合 at の位置にある値 */
const quantile = (values: number[], at: number): number =>
  [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * at))] ??
  0

/** 保存してある答えを、今のコードで読み直す。検査に落ちたところで止めた答えには、語の意味がなくてもよい */
function readAgain(entry: Entry, answers: string[]): Analysis | null {
  for (const text of answers) {
    const reader = new SketchReader(entry.tokens)
    for (const line of text.split('\n')) reader.push(line)
    reader.finish()
    const { readings, why, issues } = reader
    const analysis: Analysis = { version: '', tokens: entry.tokens, readings, why }
    const found = checkAnalysis(analysis).filter((i) => !isMissingMeaning(i))
    if (issues.length === 0 && found.length === 0) return analysis
  }
  return null
}

function show(name: string, details: boolean, again: boolean) {
  const rows = load(name)
  const answers = new Map(Object.values(SETS).flatMap((set) => set().map((e) => [e.id, e])))
  let total = NOTHING
  for (const row of rows) {
    const entry = answers.get(row.id)
    if (!entry) continue
    const analysis = again ? readAgain(entry, row.answers) : row.analysis
    const answer = analysis?.readings[0] ?? null
    total = add(total, measure(entry.tokens, entry.readings, answer))
    if (!details) continue
    const lists = entry.readings.map((g) => (answer ? differences(entry.tokens, g, answer) : []))
    const best = lists.sort((a, b) => a.length - b.length)[0] ?? []
    if (best.length === 0 && answer) continue
    console.log(`\n${row.id} ${entry.sentence}${answer ? '' : `\n  解析できない(${row.error})`}`)
    for (const d of best) console.log(`  ${d.what} [${d.where}] 正解 ${d.left} | 答え ${d.right}`)
  }

  console.log(
    `\n## ${name}(${total.sentences} 文)\n\n| 見る点 | 点 | 合格点 | |\n|---|---|---|---|`,
  )
  for (const { name, value, mark, goal } of rates(total)) {
    const passed = goal === '以上' ? value >= mark : value <= mark
    console.log(
      `| ${name} | ${percent(value)} | ${percent(mark)} ${goal} | ${passed ? '合格' : '**不合格**'} |`,
    )
  }
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length)
  const cost = mean(rows.map((r) => r.cost + (r.notes?.cost ?? 0)))
  const first = rows.flatMap((r) => (r.firstMs === null ? [] : [r.firstMs]))
  const all = rows.map((r) => r.ms)
  const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} 秒`
  console.log(`
- 作り直した文: ${rows.filter((r) => r.retried).length}
- 最初の括弧まで: 半分の文で ${seconds(quantile(first, 0.5))}、9 割の文で ${seconds(quantile(first, 0.9))}
- 括弧と意味がそろうまで: 半分の文で ${seconds(quantile(all, 0.5))}、9 割の文で ${seconds(quantile(all, 0.9))}
- 1 文あたり ${cost.toFixed(0)} ニューロン。無料枠で 1 日 ${Math.floor(BUDGET.day / Math.max(1, cost))} 文`)
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    set: { type: 'string', default: 'dev' },
    models: { type: 'string', default: 'gemma,gemma' },
    notes: { type: 'boolean', default: false },
    details: { type: 'boolean', default: false },
    again: { type: 'boolean', default: false },
  },
})
const [command, ...names] = positionals
const models = values.models.split(',').flatMap((name) => MODELS[name] ?? [])
if (command === 'run' && names[0] && models.length > 0 && SETS[values.set])
  await run(names[0], values.set, models, values.notes)
else if (command === 'show' && names.length > 0)
  for (const name of names) show(name, values.details, values.again)
else
  console.log(
    `使い方はこのファイルの先頭にある。モデル: ${Object.keys(MODELS).join('、')}。文: ${Object.keys(SETS).join('、')}`,
  )
