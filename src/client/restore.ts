/** サーバーで解析しなくても開ける文。履歴、例文、共有されたページ */
import type { AnalyzeEvent } from '../shared/events'
import { joinTokens } from '../shared/tokenize'
import { example } from './examples'
import { onAnalyze, openSession, type Session, startSession } from './session'
import { isCurrent, loadHistory } from './storage'

export function openSaved(sentence: string): Session | null {
  const saved = loadHistory().find((e) => e.sentence === sentence && isCurrent(e))
  return saved ? openSession(sentence, saved.id, saved.analysis, saved.notes) : null
}

export async function openExample(id: string): Promise<Session | null> {
  const found = await example(id)
  return found ? openSession(found.sentence, null, found.analysis, found.notes) : null
}

/** 共有されたページには、サーバーが結果を埋め込んでいる */
function openShared(): Session | null {
  const json = document.getElementById('shared')?.textContent
  if (!json) return null
  const event = JSON.parse(json) as Extract<AnalyzeEvent, { type: 'saved' | 'error' }>
  const sentence = event.type === 'saved' ? joinTokens(event.analysis.tokens) : ''
  return onAnalyze(startSession(sentence), event)
}

/** 今の URL と、ブラウザの履歴に書いてある文を開く。再読み込みや、閉じられたタブに戻ったときのため */
export async function restore(): Promise<Session | null> {
  if (location.pathname.startsWith('/s/')) return openShared()
  const id = new URLSearchParams(location.search).get('example')
  if (id) return openExample(id)
  const { sentence } = history.state ?? {}
  return typeof sentence === 'string' ? openSaved(sentence) : null
}
