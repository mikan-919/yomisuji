import type { ErrorEvent } from '../shared/events'
import { countWords, MAX_WORDS, tokenize } from '../shared/tokenize'

/** 上限が戻る時刻。「明日の朝 9 時」「1 月 1 日の朝 9 時」 */
export function resetText(resetAt: string, now = new Date()): string {
  const at = new Date(resetAt)
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((day(at) - day(now)) / (24 * 60 * 60 * 1000))
  const date = ['今日', '明日'][days] ?? `${at.getMonth() + 1} 月 ${at.getDate()} 日`
  const hour = at.getHours()
  return `${date}の${hour >= 5 && hour < 11 ? '朝' : ''} ${hour} 時`
}

const STILL_OPEN = '例文と履歴、すでに解析された文は、今も開けます。'

/** 解析できない理由と、次にできること */
export function errorText({ code, resetAt }: ErrorEvent, sentence: string): string {
  const reset = resetAt ? `${resetText(resetAt)}に戻ります。` : ''
  switch (code) {
    case 'empty':
      return '英文を 1 文入れてください。'
    case 'not_english':
      return '英文ではないようです。英語の文を入れてください。'
    case 'too_long':
      return `長すぎます(${countWords(tokenize(sentence))} 語)。1 文は ${MAX_WORDS} 語までなので、短く区切って入れてください。`
    case 'unreadable':
      return 'この文は、うまく解析できませんでした。つづりを確かめるか、短く区切って入れてください。'
    case 'busy':
      return 'AI が混んでいます。少し待ってから、もう一度押してください。'
    case 'limit_you':
      return `1 日に新しく解析できる数に達しました。${reset}${STILL_OPEN}`
    case 'limit_day':
      return `今日はサイト全体の上限に達しました。${reset}${STILL_OPEN}`
    case 'limit_month':
      return `今月はサイト全体の上限に達しました。${reset}${STILL_OPEN}`
    case 'gone':
      return 'この結果は、消されたか、期限が過ぎています。'
    case 'failed':
      return 'うまくつながりませんでした。通信を確かめて、もう一度押してください。'
  }
}

/** もう一度押せば通るかもしれないもの */
export const canRetry = ({ code }: ErrorEvent): boolean =>
  code === 'busy' || code === 'failed' || code === 'unreadable'
