/** 1 人・1 日・1 か月の上限 */
import { and, eq, gte, sql } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'
import type { ErrorEvent } from '../shared/events'
import { BUDGET } from './models'
import { usage, visitors } from './schema'

export type Db = DrizzleD1Database

/** 1 日に新しく解析できる文の数。家族や学校で回線を分け合う分だけ、回線の上限を広くする */
const PER_DAY = { device: 20, ip: 40, share: 60, report: 20 } as const
type Counted = keyof typeof PER_DAY

const DAY = 24 * 60 * 60 * 1000

/** 1 日の区切りは日本時間の朝 9 時(UTC の 0 時)。モデルの無料枠もこの時刻に戻る */
export const dayOf = (now: number): string => new Date(now).toISOString().slice(0, 10)
export const daysAgo = (now: number, days: number): string => dayOf(now - days * DAY)

const nextDay = (now: number): string => new Date((Math.floor(now / DAY) + 1) * DAY).toISOString()
const nextMonth = (now: number): string => {
  const d = new Date(now)
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString()
}

/** 今日の行がなければ作る。salt は、その日の訪問者のハッシュに混ぜる値 */
export const openDay = (db: Db, now: number) =>
  db
    .insert(usage)
    .values({ day: dayOf(now), salt: crypto.randomUUID() })
    .onConflictDoNothing()

/** 今月の使用量 */
export const thisMonth = (db: Db, now: number) =>
  db
    .select()
    .from(usage)
    .where(gte(usage.day, `${dayOf(now).slice(0, 7)}-01`))

/** 1 日か 1 か月の上限に達していれば、そのことを返す */
export function budgetProblem(
  month: (typeof usage.$inferSelect)[],
  now: number,
): ErrorEvent | null {
  const today = month.find((u) => u.day === dayOf(now))
  if (month.reduce((sum, u) => sum + u.cost, 0) >= BUDGET.month)
    return { type: 'error', code: 'limit_month', resetAt: nextMonth(now) }
  if (today?.stopped || (today?.cost ?? 0) >= BUDGET.day)
    return { type: 'error', code: 'limit_day', resetAt: nextDay(now) }
  return null
}

export const dayLimit = (now: number): ErrorEvent => ({
  type: 'error',
  code: 'limit_day',
  resetAt: nextDay(now),
})

/** 今日の使用量に足す */
export const addUsage = (
  db: Db,
  now: number,
  add: Partial<Record<'analyses' | 'retries' | 'failures' | 'notes' | 'cost', number>> & {
    stopped?: boolean
  },
) => {
  const { stopped, ...counts } = add
  const set = Object.fromEntries(
    Object.entries(counts).map(([name, n]) => [name, sql`${sql.identifier(name)} + ${n}`]),
  )
  return db
    .update(usage)
    .set(stopped ? { ...set, stopped } : set)
    .where(eq(usage.day, dayOf(now)))
}

/** 訪問者。端末の番号と IP アドレスは、その日だけの値を混ぜたハッシュにする */
export type Visitor = { device: string; ip: string }

export async function visitorOf(headers: Headers, salt: string): Promise<Visitor> {
  const ip = network(headers.get('cf-connecting-ip') ?? 'unknown')
  const sent = headers.get('x-device') ?? ''
  // 番号を送ってこなければ、回線を端末とみなす
  const device = /^[\w-]{16,64}$/.test(sent) ? sent : ip
  return { device: await hash(`${salt}:${device}`), ip: await hash(`${salt}:${ip}`) }
}

/** IPv6 は、1 つの回線に割り当てられる範囲(前半の 64 ビット)をまとめて数える */
function network(ip: string): string {
  if (!ip.includes(':')) return ip
  const [head = '', tail] = ip.split('::')
  const left = head === '' ? [] : head.split(':')
  const right = tail ? tail.split(':') : []
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length)
  return [...left, ...Array(zeros).fill('0'), ...right]
    .slice(0, 4)
    .map((part) => part.toLowerCase().replace(/^0+(?=.)/, ''))
    .join(':')
}

export async function hash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return base64url(new Uint8Array(digest)).slice(0, 22)
}

export const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

const count = (db: Db, day: string, kind: Counted, who: string, add: 1 | -1) =>
  db
    .insert(visitors)
    .values({ day, kind, hash: who, count: 1 })
    .onConflictDoUpdate({
      target: [visitors.day, visitors.kind, visitors.hash],
      set: { count: sql`${visitors.count} + ${add}` },
    })
    .returning({ count: visitors.count })

/** 新しい文を 1 つ数える。上限を超えていれば、そのことを返す */
export async function countAnalysis(db: Db, now: number, who: Visitor): Promise<ErrorEvent | null> {
  const day = dayOf(now)
  const [device, ip] = await db.batch([
    count(db, day, 'device', who.device, 1),
    count(db, day, 'ip', who.ip, 1),
  ])
  const over = (device[0]?.count ?? 0) > PER_DAY.device || (ip[0]?.count ?? 0) > PER_DAY.ip
  return over ? { type: 'error', code: 'limit_you', resetAt: nextDay(now) } : null
}

/** 解析できなかった文は、1 人の上限に数えない */
export const uncountAnalysis = (db: Db, now: number, who: Visitor) =>
  db.batch([
    count(db, dayOf(now), 'device', who.device, -1),
    count(db, dayOf(now), 'ip', who.ip, -1),
  ])

/** 共有と報告の数。表がいたずらで埋まるのを防ぐ */
export async function countOther(
  db: Db,
  now: number,
  kind: 'share' | 'report',
  who: Visitor,
): Promise<ErrorEvent | null> {
  const [row] = await count(db, dayOf(now), kind, who.ip, 1)
  return (row?.count ?? 0) > PER_DAY[kind]
    ? { type: 'error', code: 'limit_you', resetAt: nextDay(now) }
    : null
}

/** 今日の salt */
export async function saltOf(db: Db, now: number): Promise<string> {
  const [, rows] = await db.batch([
    openDay(db, now),
    db
      .select({ salt: usage.salt })
      .from(usage)
      .where(and(eq(usage.day, dayOf(now)))),
  ])
  return rows[0]?.salt ?? ''
}
