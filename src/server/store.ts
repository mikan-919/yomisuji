/** 解析結果の保存 */
import { and, eq, isNull, lt, ne, notInArray, or, sql } from 'drizzle-orm'
import { normalizeText } from '../shared/tokenize'
import type { Analysis, Notes } from '../shared/types'
import { type Db, dayOf, daysAgo, hash } from './limits'
import { analyses, reports, shares, usage, visitors } from './schema'

export type Row = typeof analyses.$inferSelect

/** 作り始めてからこの時間が過ぎたら、途中で止まったとみなす */
const LOCK_MS = 90_000

/** 文と規則の版から作る番号。引用符の形の違いは、同じ文とみなす */
export const idOf = async (sentence: string, version: string): Promise<string> => {
  const same = normalizeText(sentence).replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
  return (await hash(`${version}\n${same}`)).slice(0, 16)
}

export const find = (db: Db, id: string) =>
  db.select().from(analyses).where(eq(analyses.id, id)).limit(1)

/** 開かれた日を残す。書き込みを減らすため、1 日に 1 回だけ */
export const touch = (db: Db, id: string, now: number) =>
  db
    .update(analyses)
    .set({ openedOn: dayOf(now) })
    .where(and(eq(analyses.id, id), ne(analyses.openedOn, dayOf(now))))

/** 同じ文を 2 か所で同時に解析しないように、先に行を作る。取れなければ false */
export async function lockAnalysis(
  db: Db,
  now: number,
  row: Pick<Row, 'id' | 'text' | 'version'>,
): Promise<boolean> {
  const taken = await db
    .insert(analyses)
    .values({ ...row, lockedAt: now, createdAt: now, openedOn: dayOf(now) })
    .onConflictDoUpdate({
      target: analyses.id,
      set: { lockedAt: now },
      setWhere: and(isNull(analyses.analysis), free(now)),
    })
    .returning({ id: analyses.id })
  return taken.length > 0
}

export async function lockNotes(db: Db, now: number, id: string): Promise<boolean> {
  const taken = await db
    .update(analyses)
    .set({ lockedAt: now })
    .where(and(eq(analyses.id, id), isNull(analyses.notes), free(now)))
    .returning({ id: analyses.id })
  return taken.length > 0
}

const free = (now: number) => or(isNull(analyses.lockedAt), lt(analyses.lockedAt, now - LOCK_MS))

export const saveAnalysis = (db: Db, id: string, analysis: Analysis, model: string) =>
  db.update(analyses).set({ analysis, model, lockedAt: null }).where(eq(analyses.id, id))

export const saveNotes = (db: Db, id: string, notes: Notes) =>
  db.update(analyses).set({ notes, lockedAt: null }).where(eq(analyses.id, id))

/** 作れなかったときに、行を片付ける */
export const dropAnalysis = (db: Db, id: string) =>
  db.delete(analyses).where(and(eq(analyses.id, id), isNull(analyses.analysis)))

export const unlock = (db: Db, id: string) =>
  db.update(analyses).set({ lockedAt: null }).where(eq(analyses.id, id))

/** ほかで作っている結果を待つ。失敗して消えたか、長くかかりすぎたら undefined */
export async function waitFor(
  db: Db,
  id: string,
  ready: (row: Row) => boolean,
): Promise<Row | undefined> {
  for (let n = 0; n < LOCK_MS / 1000; n++) {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    const [row] = await find(db, id)
    if (!row || ready(row)) return row
    if (row.lockedAt === null) return undefined
  }
  return undefined
}

/** 毎日 1 回、期限の過ぎたものを消す */
export async function cleanUp(db: Db, now: number): Promise<void> {
  const shared = db.select({ id: shares.analysisId }).from(shares)
  const reported = db.select({ id: reports.analysisId }).from(reports)
  await db.batch([
    // 共有しているものと、対応していない報告のあるものは残す
    db
      .delete(analyses)
      .where(
        and(
          lt(analyses.openedOn, daysAgo(now, 90)),
          notInArray(analyses.id, shared),
          notInArray(analyses.id, reported),
        ),
      ),
    db.delete(analyses).where(and(isNull(analyses.analysis), lt(analyses.lockedAt, now - LOCK_MS))),
    db.delete(visitors).where(lt(visitors.day, daysAgo(now, 1))),
    db.delete(usage).where(lt(usage.day, daysAgo(now, 365))),
    db
      .update(usage)
      .set({ salt: null })
      .where(and(lt(usage.day, dayOf(now)), sql`${usage.salt} is not null`)),
  ])
}
