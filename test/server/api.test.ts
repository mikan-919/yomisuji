import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import patterns from '../../data/patterns.txt'
import { BUDGET, MAIN, STRONG } from '../../src/server/models'
import { analyses, reports, shares, usage, visitors } from '../../src/server/schema'
import { cleanUp } from '../../src/server/store'
import { readCorpus } from '../../src/shared/corpus'
import type { AnalyzeEvent, NoteEvent } from '../../src/shared/events'
import { noteTargets } from '../../src/shared/notes'
import { writeAnswer } from '../../src/shared/sketch'
import { analyze, call, eventsOf, fakeAi, migrate } from './fake'

const entry = readCorpus(patterns).find((e) => e.id === 'P01')
if (!entry) throw new Error('P01 がない')
const { sentence } = entry
const good = writeAnswer(entry.tokens, entry)
/** 主節に V がない(検査 7) */
const bad = good.replace('V:過去[hit]', 'M:ADVP:様態[hit]')
const targets = noteTargets({
  version: '',
  ...entry,
  readings: entry.readings.map((r) => ({
    ...r,
    hits: r.hits.map((h) => ({ ...h, meaning: '' })),
  })),
})
const notes = `${targets.map((t) => `${t.key} ${t.text}の説明`).join('\n')}\nT 嵐が町を襲った。`

const db = drizzle(env.DB)
const types = (events: { type: string }[]) => events.map((e) => e.type)
const last = <T>(items: T[]): T | undefined => items.at(-1)

beforeEach(async () => {
  await migrate()
  for (const table of [shares, reports, analyses, usage, visitors]) await db.delete(table)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

const idOf = (events: AnalyzeEvent[]): string => {
  const [first] = events
  return first && 'id' in first ? first.id : ''
}

describe('解析', () => {
  it('外側の括弧から順に届き、保存される。2 回目はモデルを呼ばない', async () => {
    const ai = fakeAi(good)
    const events = await analyze(ai, sentence)
    expect(events[0]?.type).toBe('start')
    expect(events[1]).toMatchObject({ type: 'bracket', bracket: { from: 0, to: 1, role: 'S' } })
    expect(last(events)).toEqual({ type: 'done' })
    expect(types(events).filter((t) => t === 'word')).toHaveLength(10)

    const [saved] = await analyze(ai, sentence)
    expect(saved).toMatchObject({ type: 'saved', id: idOf(events), notes: null })
    // 典型構文の、この文での意味は、解説と一緒に届く
    expect(saved?.type === 'saved' && saved.analysis.readings).toEqual(
      entry.readings.map((r) => ({ ...r, hits: r.hits.map((h) => ({ ...h, meaning: '' })) })),
    )
    expect(ai.calls).toHaveLength(1)
    expect(ai.calls[0]?.model).toBe(MAIN.id)
    expect(await db.select().from(usage)).toMatchObject([{ analyses: 1, retries: 0, failures: 0 }])
  })

  it('空白と引用符の違いは、同じ文とみなす', async () => {
    const ai = fakeAi(
      'S:NP[I] V[do n’t know], M:ADVP:譲歩[though].\nI pron 私は\ndo aux 〜する\nn’t adv 〜ない\nknow v 知る\nthough adv でも',
    )
    await analyze(ai, "I don't know, though.")
    const [saved] = await analyze(ai, ' I  don’t know, though. ')
    expect(saved?.type).toBe('saved')
    expect(ai.calls).toHaveLength(1)
  })

  it('検査で落ちたら、間違いを添えて 1 回だけ作り直す', async () => {
    const ai = fakeAi(bad, good)
    const events = await analyze(ai, sentence)
    expect(types(events)).toContain('retry')
    expect(last(events)).toEqual({ type: 'done' })
    expect(ai.calls.map((c) => c.model)).toEqual([MAIN.id, STRONG.id])
    expect(ai.calls[1]?.user).toContain('いちばん外側の段に、V がない')
    expect(await db.select().from(usage)).toMatchObject([{ analyses: 1, retries: 1, failures: 0 }])
  })

  it('2 回とも落ちたら、理由を返して何も残さない。1 人の上限にも数えない', async () => {
    const ai = fakeAi(bad, bad)
    const events = await analyze(ai, sentence)
    expect(last(events)).toEqual({ type: 'error', code: 'unreadable' })
    expect(await db.select().from(analyses)).toEqual([])
    expect((await db.select().from(visitors)).map((v) => v.count)).toEqual([0, 0])
    const [today] = await db.select().from(usage)
    expect(today).toMatchObject({ analyses: 0, retries: 1, failures: 1 })
    // 途中で読むのをやめても、指示を読ませた分(1 回 60)は 2 回とも数に入る
    expect(today?.cost).toBeGreaterThan(120)
    expect(today?.cost).toBeLessThan(160)
  })

  it('途中で切れた答えは、検査 3 で落ちる', async () => {
    const ai = fakeAi(good.split('\n').slice(0, 5).join('\n'), good)
    const events = await analyze(ai, sentence)
    expect(ai.calls[1]?.user).toContain('に意味がない')
    expect(last(events)).toEqual({ type: 'done' })
  })

  it('混んでいたら、もう一方のモデルを試す', async () => {
    const ai = fakeAi(new Error('3040: Capacity temporarily exceeded'), good)
    expect(last(await analyze(ai, sentence))).toEqual({ type: 'done' })
  })

  it('英文ではないとモデルが答えたら、作り直さない', async () => {
    const ai = fakeAi('! not_english')
    expect(last(await analyze(ai, 'La vie est belle.'))).toEqual({
      type: 'error',
      code: 'not_english',
    })
    expect(ai.calls).toHaveLength(1)
  })

  it.each([
    ['', 'empty'],
    ['これは日本語の文です。', 'not_english'],
    [`${'very '.repeat(60)}long.`, 'too_long'],
  ])('「%s」はモデルを呼ばずに断る', async (text, code) => {
    const ai = fakeAi()
    expect(await analyze(ai, text)).toEqual([{ type: 'error', code }])
    expect(ai.calls).toHaveLength(0)
  })

  it('同じ文が同時に来ても、モデルを呼ぶのは 1 回だけ', async () => {
    const ai = fakeAi(good)
    const [a, b] = await Promise.all([analyze(ai, sentence), analyze(ai, sentence)])
    expect(ai.calls).toHaveLength(1)
    expect([last(a)?.type, last(b)?.type].sort()).toEqual(['done', 'saved'])
  })
})

describe('上限', () => {
  const again = (n: number) => `${sentence.slice(0, -1)} number ${n}.`

  it('端末ごとに 1 日 20 文、回線ごとに 40 文まで', async () => {
    const refuse = (n: number, device: string) =>
      analyze(fakeAi('! not_english'), again(n), { 'x-device': `device-000000000000${device}` })
    for (let n = 0; n < 20; n++)
      expect(last(await refuse(n, 'a'))).toMatchObject({ code: 'not_english' })
    expect(await refuse(20, 'a')).toMatchObject(
      [{ code: 'limit_you', resetAt: /T00:00:00.000Z$/ }].map((e) => ({ code: e.code })),
    )
    for (let n = 21; n < 40; n++)
      expect(last(await refuse(n, 'b'))).toMatchObject({ code: 'not_english' })
    expect(await refuse(40, 'c')).toMatchObject([{ code: 'limit_you' }])
  })

  it('無料枠を使い切った日は、次からモデルを呼ばない。保存済みの文は開ける', async () => {
    await analyze(fakeAi(good), sentence)
    const quota = fakeAi(new Error('3036: You have used up your daily free allocation'))
    expect(last(await analyze(quota, again(1)))).toMatchObject({ type: 'error', code: 'limit_day' })
    const ai = fakeAi(good)
    expect(await analyze(ai, again(2))).toMatchObject([{ code: 'limit_day' }])
    expect(await analyze(ai, sentence)).toMatchObject([{ type: 'saved' }])
    expect(ai.calls).toHaveLength(0)
  })

  it.each([
    ['1 日', { cost: BUDGET.day }, 'limit_day'],
    ['1 か月', { cost: BUDGET.month }, 'limit_month'],
  ])('%sの費用の上限で止まる', async (_, { cost }, code) => {
    await db.insert(usage).values({ day: new Date().toISOString().slice(0, 10), cost })
    const ai = fakeAi(good)
    expect(await analyze(ai, sentence)).toMatchObject([{ type: 'error', code }])
    expect(ai.calls).toHaveLength(0)
  })

  it('ほかのサイトのページからは使えない', async () => {
    const ai = fakeAi(good)
    const response = await call(ai, '/api/analyze', {
      headers: { 'sec-fetch-site': 'cross-site', 'content-type': 'text/plain' },
      body: { text: sentence },
    })
    expect(response.status).toBe(403)
    expect(ai.calls).toHaveLength(0)
  })

  it('IP アドレスと端末の番号は、そのまま残さない', async () => {
    await analyze(fakeAi(good), sentence)
    const rows = JSON.stringify(await db.select().from(visitors))
    expect(rows).not.toContain('192.0.2.1')
    expect(rows).not.toContain('device-0')
  })
})

describe('解説', () => {
  it('順に届いて、保存される', async () => {
    const id = idOf(await analyze(fakeAi(good), sentence))
    const ai = fakeAi(notes)
    const first = await eventsOf<NoteEvent>(await call(ai, `/api/notes/${id}`))
    expect(types(first).filter((t) => t === 'note')).toHaveLength(targets.length)
    expect(last(first)).toEqual({ type: 'done' })
    const second = await eventsOf<NoteEvent>(await call(ai, `/api/notes/${id}`))
    expect(second).toEqual(first)
    expect(ai.calls).toHaveLength(1)
    const [saved] = await analyze(ai, sentence)
    expect(saved).toMatchObject({ type: 'saved', notes: { translation: '嵐が町を襲った。' } })
  })

  it('失敗したら、もう一度頼める', async () => {
    const id = idOf(await analyze(fakeAi(good), sentence))
    const ai = fakeAi(new Error('3040: Capacity temporarily exceeded'), notes)
    expect(await eventsOf(await call(ai, `/api/notes/${id}`))).toEqual([
      { type: 'error', code: 'busy' },
    ])
    expect(last(await eventsOf(await call(ai, `/api/notes/${id}`)))).toEqual({ type: 'done' })
  })

  it('解析がなければ 404', async () => {
    const response = await call(fakeAi(), '/api/notes/none')
    expect(response.status).toBe(404)
  })
})

describe('共有と報告', () => {
  it('作った人だけが消せる', async () => {
    const id = idOf(await analyze(fakeAi(good), sentence))
    const share: { id: string; key: string } = await (
      await call(null, '/api/shares', { body: { id } })
    ).json()

    const page = await call(null, `/s/${share.id}`)
    const html = await page.text()
    expect(page.status).toBe(200)
    expect(page.headers.get('x-robots-tag')).toBe('noindex')
    expect(html).toContain('<meta name="robots" content="noindex">')
    expect(html).toContain('A storm hit the town, leaving many people without power. — 読み筋')
    const json = html.match(/id="shared">(.*?)<\/script>/)?.[1] ?? ''
    expect(JSON.parse(json)).toMatchObject({ type: 'saved', id })

    const remove = (key: string) =>
      call(null, `/api/shares/${share.id}`, { method: 'DELETE', headers: { 'x-share-key': key } })
    expect((await remove('wrong')).status).toBe(404)
    expect((await call(null, `/s/${share.id}`)).status).toBe(200)
    expect((await remove(share.key)).status).toBe(200)
    expect((await call(null, `/s/${share.id}`)).status).toBe(404)
  })

  it('ない解析は共有できない', async () => {
    expect((await call(null, '/api/shares', { body: { id: 'none' } })).status).toBe(404)
  })

  it('報告を残す', async () => {
    const id = idOf(await analyze(fakeAi(good), sentence))
    const body = { id, reading: 0, message: ' power は C では? ' }
    expect((await call(null, '/api/reports', { body })).status).toBe(200)
    expect(await db.select().from(reports)).toMatchObject([
      { analysisId: id, reading: 0, message: 'power は C では?' },
    ])
  })
})

describe('毎日の片付け', () => {
  const now = Date.UTC(2026, 11, 25, 18)
  const row = (id: string, openedOn: string) => ({
    id,
    text: id,
    version: '1',
    analysis: { version: '1', tokens: [], readings: [], why: null },
    createdAt: 0,
    openedOn,
  })

  it('90 日開かれていないものを消し、共有しているものと報告のあるものは残す', async () => {
    await db
      .insert(analyses)
      .values([
        row('old', '2026-09-20'),
        row('shared', '2026-09-20'),
        row('reported', '2026-09-20'),
        row('new', '2026-10-01'),
      ])
    await db.insert(shares).values({ id: 's', analysisId: 'shared', keyHash: '', createdAt: 0 })
    await db
      .insert(reports)
      .values({ analysisId: 'reported', reading: 0, message: '', createdAt: 0 })
    await cleanUp(db, now)
    const left = await db.select({ id: analyses.id }).from(analyses)
    expect(left.map((r) => r.id).sort()).toEqual(['new', 'reported', 'shared'])
  })

  it('途中で止まった解析、古い使用量、おとといの訪問者を消し、終わった日の salt を捨てる', async () => {
    await db.insert(analyses).values({
      ...row('stuck', '2026-12-25'),
      analysis: null,
      lockedAt: now - 600_000,
    })
    await db.insert(usage).values([
      { day: '2025-12-24', salt: null },
      { day: '2026-12-24', salt: 'x' },
      { day: '2026-12-25', salt: 'y' },
    ])
    await db.insert(visitors).values([
      { day: '2026-12-23', kind: 'ip', hash: 'a', count: 1 },
      { day: '2026-12-25', kind: 'ip', hash: 'a', count: 1 },
    ])
    await cleanUp(db, now)
    expect(await db.select().from(analyses)).toEqual([])
    expect(await db.select().from(usage)).toMatchObject([
      { day: '2026-12-24', salt: null },
      { day: '2026-12-25', salt: 'y' },
    ])
    expect(await db.select().from(visitors)).toMatchObject([{ day: '2026-12-25' }])
  })
})
