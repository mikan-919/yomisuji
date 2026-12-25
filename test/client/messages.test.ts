import { describe, expect, it } from 'vitest'
import { errorText, resetText } from '../../src/client/messages'

const at = (month: number, day: number, hour: number, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute)

describe('上限が戻る時刻', () => {
  it.each([
    ['今日の朝 9 時', at(12, 25, 9), at(12, 25, 0, 30)],
    ['明日の朝 9 時', at(12, 26, 9), at(12, 25, 23)],
    ['1 月 1 日の朝 9 時', new Date(2027, 0, 1, 9), at(12, 25, 12)],
    ['明日の 0 時', at(12, 26, 0), at(12, 25, 12)],
    ['今日の 19 時', at(12, 25, 19), at(12, 25, 12)],
  ])('%s', (text, reset, now) => expect(resetText(reset.toISOString(), now)).toBe(text))
})

describe('解析できない理由', () => {
  it('長すぎるときは、語数と上限を言う', () => {
    const text = errorText({ type: 'error', code: 'too_long' }, 'word '.repeat(61))
    expect(text).toContain('61 語')
    expect(text).toContain('60 語まで')
  })

  it.each(['limit_you', 'limit_day', 'limit_month'] as const)(
    '%s では、使えるものと戻る時刻を言う',
    (code) => {
      const text = errorText({ type: 'error', code, resetAt: at(12, 26, 9).toISOString() }, '')
      expect(text).toMatch(/時に戻ります。例文と履歴、.*今も開けます。$/)
    },
  )
})
