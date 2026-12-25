import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Entry } from '../../src/client/storage'
import { RULES_VERSION } from '../../src/shared/grammar'

const analysis = { version: RULES_VERSION, tokens: [], readings: [], why: null }
const entry = (sentence: string, more?: Partial<Entry>): Entry => ({
  sentence,
  id: `id-${sentence}`,
  analysis,
  notes: null,
  ...more,
})

/** localStorage の代わり。broken なら、触っただけで失敗する */
function fakeStorage(broken = false) {
  const items = new Map<string, string>()
  const fail = () => {
    throw new Error('使えない')
  }
  vi.stubGlobal('localStorage', {
    getItem: broken ? fail : (k: string) => items.get(k) ?? null,
    setItem: broken ? fail : (k: string, v: string) => items.set(k, v),
  })
}

const load = () => import('../../src/client/storage')

beforeEach(() => {
  vi.resetModules()
  fakeStorage()
})

describe('履歴', () => {
  it('新しい順に 30 件だけ残す', async () => {
    const { remember, loadHistory } = await load()
    for (let n = 1; n <= 31; n++) remember(entry(`s${n}`))
    expect(loadHistory()).toHaveLength(30)
    expect(loadHistory()[0]?.sentence).toBe('s31')
    expect(loadHistory().at(-1)?.sentence).toBe('s2')
  })

  it('同じ文は 1 つにまとめ、解説と共有の鍵を引き継ぐ', async () => {
    const { remember, setShare } = await load()
    const notes = { notes: {}, translation: '訳' }
    remember(entry('a', { notes }))
    remember(entry('b'))
    setShare('id-a', { id: 'link', key: 'secret' })
    const [first, second] = remember(entry('a'))
    expect(first).toEqual(entry('a', { notes, share: { id: 'link', key: 'secret' } }))
    expect(second?.sentence).toBe('b')
  })

  it('解析し直した文には、前の解説と共有を付けない', async () => {
    const { remember, setShare } = await load()
    remember(entry('a', { notes: { notes: {}, translation: '訳' } }))
    setShare('id-a', { id: 'link', key: 'secret' })
    expect(remember(entry('a', { id: 'new' }))[0]).toEqual(entry('a', { id: 'new' }))
  })

  it('消せる', async () => {
    const { remember, forget, setShare } = await load()
    remember(entry('a'))
    expect(setShare('id-a', null)[0]).toEqual(entry('a'))
    expect(forget('a')).toEqual([])
  })

  it('保存できない環境でも、開いているあいだは覚えている', async () => {
    fakeStorage(true)
    const { remember, loadHistory, deviceId } = await load()
    remember(entry('a'))
    expect(loadHistory()).toHaveLength(1)
    expect(deviceId()).toBe(deviceId())
  })
})
