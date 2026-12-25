import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { Analysis, Notes } from '../shared/types'

/** 解析結果。文と規則の版が同じなら、同じ行を使う。最後に開かれてから 90 日で消す */
export const analyses = sqliteTable(
  'analyses',
  {
    id: text('id').primaryKey(),
    text: text('text').notNull(),
    version: text('version').notNull(),
    /** 構造を作ったモデル */
    model: text('model'),
    /** できるまでは null */
    analysis: text('analysis', { mode: 'json' }).$type<Analysis>(),
    notes: text('notes', { mode: 'json' }).$type<Notes>(),
    /** 構造か解説を作り始めた時刻。作っていなければ null */
    lockedAt: integer('locked_at'),
    createdAt: integer('created_at').notNull(),
    openedOn: text('opened_on').notNull(),
  },
  (t) => [index('analyses_opened_on').on(t.openedOn)],
)

/** 共有リンク。消すための鍵は、ハッシュだけを持つ */
export const shares = sqliteTable(
  'shares',
  {
    id: text('id').primaryKey(),
    analysisId: text('analysis_id')
      .notNull()
      .references(() => analyses.id),
    keyHash: text('key_hash').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('shares_analysis_id').on(t.analysisId)],
)

/** 日ごとの解析数と費用。1 年で消す */
export const usage = sqliteTable('usage', {
  day: text('day').primaryKey(),
  analyses: integer('analyses').notNull().default(0),
  /** 上位のモデルで作り直した数 */
  retries: integer('retries').notNull().default(0),
  /** 作り直しても解析できなかった数 */
  failures: integer('failures').notNull().default(0),
  notes: integer('notes').notNull().default(0),
  /** 単位は models.ts の BUDGET と同じ */
  cost: real('cost').notNull().default(0),
  /** モデルの側で、その日の枠がなくなった */
  stopped: integer('stopped', { mode: 'boolean' }).notNull().default(false),
  /** 訪問者のハッシュに混ぜる値。日が変わったら消す */
  salt: text('salt'),
})

/** 1 人の上限を数える表。2 日で消す。hash から元の値には戻せない */
export const visitors = sqliteTable(
  'visitors',
  {
    day: text('day').notNull(),
    kind: text('kind', { enum: ['device', 'ip', 'share', 'report'] }).notNull(),
    hash: text('hash').notNull(),
    count: integer('count').notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.kind, t.hash] })],
)

/** 間違いの報告。対応が済んだら消す */
export const reports = sqliteTable(
  'reports',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    analysisId: text('analysis_id')
      .notNull()
      .references(() => analyses.id),
    /** 0 が読み 1、1 が読み 2 */
    reading: integer('reading').notNull(),
    message: text('message').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('reports_analysis_id').on(t.analysisId)],
)
