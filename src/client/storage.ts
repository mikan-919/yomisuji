/** 端末の中だけに残すもの。使えない環境(プライベートブラウズなど)では、開いているあいだだけ覚える */
import { RULES_VERSION } from '../shared/grammar'
import type { Analysis, Notes } from '../shared/types'

const memory = new Map<string, string>()

function read<T>(key: string, fallback: T): T {
  let raw = memory.get(key)
  try {
    raw = localStorage.getItem(key) ?? raw
  } catch {
    // 使えない環境。memory にあるものを返す
  }
  return raw === undefined ? fallback : (JSON.parse(raw) as T)
}

function write(key: string, value: unknown) {
  const raw = JSON.stringify(value)
  memory.set(key, raw)
  try {
    localStorage.setItem(key, raw)
  } catch {
    // 容量がいっぱいか、使えない。memory のほうに残っている
  }
}

/** 1 人の上限を数えるための番号。この端末で作り、ほかには使わない */
export function deviceId(): string {
  const saved = read<string | null>('device', null)
  if (saved) return saved
  const id = crypto.randomUUID()
  write('device', id)
  return id
}

export type Entry = {
  sentence: string
  id: string
  analysis: Analysis
  notes: Notes | null
  /** 共有しているあいだだけ持つ、リンクの番号と消すための鍵 */
  share?: { id: string; key: string }
}

const HISTORY_MAX = 30

/** 新しい順に並んだ履歴。古い規則で作ったものは、開いたときに作り直す */
export const loadHistory = (): Entry[] => read<Entry[]>('history', [])

export const isCurrent = (entry: Entry): boolean => entry.analysis.version === RULES_VERSION

/** 履歴に入れる。同じ文があれば先頭に移す */
export function remember(entry: Entry): Entry[] {
  const before = loadHistory()
  const same = before.find((e) => e.sentence === entry.sentence)
  const share = entry.share ?? (same?.id === entry.id ? same.share : undefined)
  const next = [
    {
      ...entry,
      notes: entry.notes ?? (same?.id === entry.id ? same.notes : null),
      ...(share && { share }),
    },
    ...before.filter((e) => e.sentence !== entry.sentence),
  ].slice(0, HISTORY_MAX)
  write('history', next)
  return next
}

/** 共有の状態だけを書き換える */
export function setShare(id: string, share: Entry['share'] | null): Entry[] {
  const next = loadHistory().map((e) => {
    if (e.id !== id) return e
    const { share: _, ...rest } = e
    return share ? { ...rest, share } : rest
  })
  write('history', next)
  return next
}

export function forget(sentence: string): Entry[] {
  const next = loadHistory().filter((e) => e.sentence !== sentence)
  write('history', next)
  return next
}

export const loadEasy = (): boolean => read('easy', false)
export const saveEasy = (on: boolean) => write('easy', on)
