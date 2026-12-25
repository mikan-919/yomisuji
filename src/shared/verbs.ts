/** 動詞のまとまりの時制と態。助動詞の並びから決まるものは、コードが決める */
import { PASSIVE } from './grammar'
import { keyOf } from './tokenize'

const words = (s: string): ReadonlySet<string> => new Set(s.split(' '))

const BE_NOW = words('am is are m re s')
const BE_PAST = words('was were')
const BE = new Set([...BE_NOW, ...BE_PAST, 'be', 'been', 'being'])
const HAVE = words('have has had having ve s d')
const MODALS = words('can ca cannot could may might must shall should would ought need dare d')
const WILL = words('will ll wo')
const DO = words('do does did')

/** 助動詞と動詞のあいだにはさまる語 */
const BETWEEN = words(
  'not nt never always often usually sometimes seldom rarely hardly scarcely barely just already ' +
    'still also even ever only almost nearly soon now then quite once again yet first both all',
)
const isBetween = (w: string): boolean => BETWEEN.has(w) || /....ly$/.test(w)

/** 小文字にして、助動詞と動詞のあいだの語を除く */
function plain(texts: readonly string[]): string[] {
  const list = texts.map(keyOf).filter((w) => w !== '')
  return list.every(isBetween) ? list : list.filter((w) => !isBetween(w))
}

/** 助動詞だけでできている(Did you see it? の Did)。be、have、do が動詞のときも含む */
export const onlyAuxiliaries = (texts: readonly string[]): boolean => {
  const list = plain(texts)
  return (
    list.length > 0 &&
    list.every((w) => BE.has(w) || HAVE.has(w) || MODALS.has(w) || WILL.has(w) || DO.has(w))
  )
}

/** 過去分詞らしい形 */
export const isParticiple = (w: string): boolean =>
  /(?:ed|en|wn|one|ght|lt|pt|ft|nt|ade|aid|eard|ood|ung|unk|ost|gun|run|old|und|come|hit|put|cut|set|read|hurt)$/.test(
    w,
  )

/** to の前までを 1 つの助動詞とみなす形。to の次の場所と、時制を返す */
function semiModal(list: readonly string[]): { next: number; tense: string } | null {
  const [a = '', b = '', c = ''] = list
  const isBe = BE_NOW.has(a) || BE_PAST.has(a)
  if (isBe && b === 'going' && c === 'to' && list.length > 3)
    return { next: 3, tense: BE_PAST.has(a) ? '過去' : '未来' }
  if (isBe && /^(?:able|about|supposed)$/.test(b) && c === 'to')
    return { next: 3, tense: '助動詞つき' }
  if (/^(?:have|has|had|used|ought|need)$/.test(a) && b === 'to' && list.length > 2)
    return { next: 2, tense: '助動詞つき' }
  if ((a === 'had' || a === 'd') && b === 'better') return { next: 2, tense: '助動詞つき' }
  return null
}

/**
 * 動詞のまとまりの時制と態。to 〜 や -ing のように時制のない形は、進行・完了・受動態だけを言い、
 * どれでもなければ null。動詞が 1 語だけで、形から決められなければ undefined
 */
export function tenseOf(texts: readonly string[]): string | null | undefined {
  const list = plain(texts)
  let at = 0
  let tense: string | null | undefined

  const to = list.indexOf('to')
  if (to === 0 || (to > 0 && /^(?:in|so)$/.test(list[0] ?? ''))) {
    tense = null
    at = to + 1
  } else {
    const semi = semiModal(list)
    if (semi) {
      tense = semi.tense
      at = semi.next
    }
  }
  const rest = (n = 0): string => list[at + n] ?? ''
  const more = (): boolean => at + 1 < list.length

  if (tense === undefined && more()) {
    const first = rest()
    const isWould = first !== 'd' || !isParticiple(rest(1))
    if (DO.has(first)) tense = first === 'did' ? '過去' : '現在'
    else if (WILL.has(first)) tense = '未来'
    else if (MODALS.has(first) && isWould) tense = '助動詞つき'
    if (tense !== undefined) at++
  }

  let aspect = ''
  const hasPerfect = HAVE.has(rest()) && (rest() !== 's' || /^(?:been|got)$/.test(rest(1)))
  if (more() && hasPerfect) {
    if (tense === undefined)
      tense = rest() === 'having' ? null : /^(?:had|d)$/.test(rest()) ? '過去' : '現在'
    aspect = '完了'
    at++
  }

  let passive = false
  if (BE.has(rest())) {
    if (tense === undefined && !/^(?:be|been|being)$/.test(rest()))
      tense = BE_PAST.has(rest()) ? '過去' : '現在'
    if (more()) {
      const next = rest(1)
      if (/..ing$/.test(next)) {
        aspect += '進行'
        passive = next === 'being' && at + 2 < list.length
      } else passive = true
      if (tense === undefined) tense = null
    }
  }

  if (tense === undefined) return undefined
  // 「助動詞つき・完了進行」は表にないので、完了にまとめる
  const name =
    tense === '助動詞つき' && aspect !== ''
      ? `${tense}・${aspect.slice(0, 2)}`
      : `${tense ?? ''}${aspect}`
  return [name, passive ? PASSIVE : ''].filter((s) => s !== '').join('・') || null
}

/** 事実と違う想像を言う節の、動詞の形。had known なら過去完了、had や were なら過去 */
export function imagined(texts: readonly string[], sense: string | null): string | null {
  const [first = '', second = ''] = plain(texts)
  const passive = sense?.endsWith(PASSIVE) ? `・${PASSIVE}` : ''
  if (/^(?:would|could|might|should|d)$/.test(first) && second !== '')
    return `仮定法過去${second === 'have' ? '完了' : ''}${passive}`
  if (sense?.startsWith('過去完了')) return `仮定法過去完了${passive}`
  if (sense?.startsWith('過去') || first === 'were') return `仮定法過去${passive}`
  return null
}
