import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { AnalyzeEvent, ErrorCode, ErrorEvent, NoteEvent } from '../shared/events'
import { RULES_VERSION } from '../shared/grammar'
import { inputProblem, normalizeText, tokenize } from '../shared/tokenize'
import { analyze } from './analyze'
import type { Runner } from './ask'
import {
  addUsage,
  base64url,
  budgetProblem,
  countAnalysis,
  countOther,
  type Db,
  dayLimit,
  hash,
  openDay,
  saltOf,
  thisMonth,
  uncountAnalysis,
  visitorOf,
} from './limits'
import { explain } from './notes'
import { analyses, reports, shares } from './schema'
import { sharePage } from './share'
import {
  cleanUp,
  dropAnalysis,
  find,
  idOf,
  lockAnalysis,
  lockNotes,
  saveAnalysis,
  saveNotes,
  touch,
  unlock,
  waitFor,
} from './store'
import { failure, single, streaming } from './stream'

const app = new Hono<{ Bindings: Env }>()

const error = (code: ErrorCode): ErrorEvent => ({ type: 'error', code })

app.use('/api/*', bodyLimit({ maxSize: 8 * 1024 }))

/** ほかのサイトのページから、見ている人の回数や無料枠を使われないようにする */
app.use('/api/*', async (c, next) => {
  if (c.req.header('sec-fetch-site') === 'cross-site') return single(error('failed'), 403)
  await next()
})

/** 送られてきた JSON。読めなければ空とみなす */
const bodyOf = async (c: Context): Promise<Record<string, unknown>> => {
  const body = await c.req.json().catch(() => null)
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
}

/** 文を受け取り、括弧と意味を順に返す */
app.post('/api/analyze', async (c) => {
  const { text } = await bodyOf(c)
  const sentence = normalizeText(typeof text === 'string' ? text : '')
  const problem = inputProblem(sentence)
  if (problem) return failure(error(problem))

  const now = Date.now()
  const db = drizzle(c.env.DB)
  const id = await idOf(sentence, RULES_VERSION)
  const [rows, , month] = await db.batch([find(db, id), openDay(db, now), thisMonth(db, now)])
  const saved = rows[0]
  if (saved?.analysis) {
    c.executionCtx.waitUntil(touch(db, id, now))
    const { analysis, notes } = saved
    return single({ type: 'saved', id, analysis, notes } satisfies AnalyzeEvent)
  }

  const over = budgetProblem(month, now)
  if (over) return failure(over)
  const salt = month.find((u) => u.salt)?.salt ?? ''
  const who = await visitorOf(c.req.raw.headers, salt)
  const tooMany = await countAnalysis(db, now, who)
  if (tooMany) return failure(tooMany)

  const tokens = tokenize(sentence)
  return streaming<AnalyzeEvent>(c.executionCtx, async (send) => {
    send({ type: 'start', id, tokens })
    if (!(await lockAnalysis(db, now, { id, text: sentence, version: RULES_VERSION }))) {
      const row = await waitFor(db, id, (r) => r.analysis !== null)
      if (row?.analysis) send({ type: 'saved', id, analysis: row.analysis, notes: row.notes })
      else send(error('failed'))
      return
    }
    try {
      const result = await analyze(c.env.AI as unknown as Runner, tokens, send)
      const { analysis, model, cost, retried } = result
      const done = analysis !== null
      await db.batch([
        analysis ? saveAnalysis(db, id, analysis, model) : dropAnalysis(db, id),
        addUsage(db, now, {
          analyses: done ? 1 : 0,
          retries: retried ? 1 : 0,
          failures: done ? 0 : 1,
          cost,
          stopped: result.error === 'quota',
        }),
      ])
      if (done) return send({ type: 'done' })
      if (result.error !== 'not_english') await uncountAnalysis(db, now, who)
      send(result.error === 'quota' ? dayLimit(now) : error(result.error ?? 'failed'))
    } catch (e) {
      await dropAnalysis(db, id)
      throw e
    }
  })
})

/** 解説を順に返す */
app.get('/api/notes/:id', async (c) => {
  const now = Date.now()
  const db = drizzle(c.env.DB)
  const id = c.req.param('id')
  const [rows, , month] = await db.batch([find(db, id), openDay(db, now), thisMonth(db, now)])
  const row = rows[0]
  if (!row?.analysis) return failure(error('gone'))
  const { analysis } = row
  if (!row.notes) {
    const over = budgetProblem(month, now)
    if (over) return failure(over)
  }

  return streaming<NoteEvent>(c.executionCtx, async (send) => {
    let notes = row.notes
    if (!notes && !(await lockNotes(db, now, id)))
      notes = (await waitFor(db, id, (r) => r.notes !== null))?.notes ?? null
    if (notes) {
      for (const [key, text] of Object.entries(notes.notes))
        send({ type: 'note', key, text } as NoteEvent)
      if (notes.translation) send({ type: 'translation', text: notes.translation })
      return send({ type: 'done' })
    }
    try {
      const result = await explain(c.env.AI as unknown as Runner, analysis, send)
      await db.batch([
        result.notes ? saveNotes(db, id, result.notes) : unlock(db, id),
        addUsage(db, now, {
          notes: result.notes ? 1 : 0,
          cost: result.cost,
          stopped: result.error === 'quota',
        }),
      ])
      if (result.notes) return send({ type: 'done' })
      send(result.error === 'quota' ? dayLimit(now) : error(result.error ?? 'failed'))
    } catch (e) {
      await unlock(db, id)
      throw e
    }
  })
})

const random = (bytes: number): string => base64url(crypto.getRandomValues(new Uint8Array(bytes)))

/** 解析があるかを確かめてから、回数を数える。共有と報告で使う */
async function guard(
  c: Context<{ Bindings: Env }>,
  db: Db,
  kind: 'share' | 'report',
  id: unknown,
): Promise<ErrorEvent | null> {
  const now = Date.now()
  const [row] = typeof id === 'string' ? await find(db, id) : []
  if (!row?.analysis) return error('gone')
  const who = await visitorOf(c.req.raw.headers, await saltOf(db, now))
  return countOther(db, now, kind, who)
}

/** 共有リンクを作り、消すための鍵を返す */
app.post('/api/shares', async (c) => {
  const db = drizzle(c.env.DB)
  const { id: analysisId } = await bodyOf(c)
  const problem = await guard(c, db, 'share', analysisId)
  if (problem) return failure(problem)
  const share = { id: random(9), key: random(18) }
  await db.insert(shares).values({
    id: share.id,
    analysisId: String(analysisId),
    keyHash: await hash(share.key),
    createdAt: Date.now(),
  })
  return c.json(share)
})

app.delete('/api/shares/:id', async (c) => {
  const db = drizzle(c.env.DB)
  const keyHash = await hash(c.req.header('x-share-key') ?? '')
  const gone = await db
    .delete(shares)
    .where(and(eq(shares.id, c.req.param('id')), eq(shares.keyHash, keyHash)))
    .returning({ id: shares.id })
  return gone.length > 0 ? c.json({ ok: true }) : failure(error('gone'))
})

/** 共有された結果を開く */
app.get('/s/:id', async (c) => {
  const db = drizzle(c.env.DB)
  const [row] = await db
    .select({ id: analyses.id, analysis: analyses.analysis, notes: analyses.notes })
    .from(shares)
    .innerJoin(analyses, eq(analyses.id, shares.analysisId))
    .where(eq(shares.id, c.req.param('id')))
    .limit(1)
  const page = await c.env.ASSETS.fetch(new URL('/', c.req.url))
  return sharePage(
    page,
    row?.analysis
      ? { type: 'saved', id: row.id, analysis: row.analysis, notes: row.notes }
      : { type: 'error', code: 'gone' },
  )
})

/** 間違いの報告を受け取る */
app.post('/api/reports', async (c) => {
  const db = drizzle(c.env.DB)
  const { id, reading, message } = await bodyOf(c)
  const problem = await guard(c, db, 'report', id)
  if (problem) return failure(problem)
  await db.insert(reports).values({
    analysisId: String(id),
    reading: reading === 1 ? 1 : 0,
    message: (typeof message === 'string' ? message : '').trim().slice(0, 500),
    createdAt: Date.now(),
  })
  return c.json({ ok: true })
})

app.notFound(() => failure(error('gone')))
app.onError((e) => {
  console.error(e)
  return single(error('failed'), 500)
})

export default {
  fetch: app.fetch,
  scheduled: (_event, env, ctx) => ctx.waitUntil(cleanUp(drizzle(env.DB), Date.now())),
} satisfies ExportedHandler<Env>
