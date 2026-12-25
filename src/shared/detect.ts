/** 典型構文を、括弧と語の形から見つける。番号は grammar.ts の PATTERNS と同じ */
import { COMPARATIVE } from './defaults'
import type { PatternId } from './grammar'
import { isPerson } from './people'
import { keyOf } from './tokenize'
import { childrenOf, headOf, verbGroups, wordIndexes } from './tree'
import type { Bracket, Reading, Token } from './types'

export type Found = { id: PatternId; from: number; to: number }

const words = (s: string): ReadonlySet<string> => new Set(s.split(' '))

/** 使役と知覚の動詞。あとに「名詞 + 原形か分詞」が来る */
const CAUSE_OR_SENSE = words(
  'make makes made making let lets letting have has had having get gets got getting help helps helped ' +
    'helping see sees saw seen seeing watch watches watched watching hear hears heard hearing feel ' +
    'feels felt feeling notice notices noticed noticing observe observes observed observing smell ' +
    'smells smelled listen listens listened look looks looked',
)
/** all と一緒に使うと「すべてが〜とは限らない」となる語 */
const WHOLE = words(
  'all every always everything everyone everybody everywhere both necessarily entirely completely altogether',
)
const NEGATIVE = words('never little rarely seldom nowhere neither nor no not few')

/** 物事が主語のときに、「S のせいで」「S のおかげで」と読むと自然になる動詞 */
const BY_THINGS = words(
  'make keep enable prevent stop take bring allow permit cause force compel lead help remind drive ' +
    'save cost show tell teach give deprive rob send leave let encourage discourage free please ' +
    'surprise shock amaze astonish excite disappoint frighten scare worry annoy upset hurt move ' +
    'touch bore tire confuse interest satisfy relieve impress strike keep convince inspire cheer',
)
/** 辞書の形に戻せない過去形 */
const PAST: Record<string, string> = {
  made: 'make',
  kept: 'keep',
  took: 'take',
  brought: 'bring',
  led: 'lead',
  drove: 'drive',
  told: 'tell',
  taught: 'teach',
  gave: 'give',
  sent: 'send',
  left: 'leave',
  struck: 'strike',
}
const isByThings = (w: string): boolean =>
  [w, PAST[w] ?? '', w.replace(/s$/, ''), w.replace(/ing$/, ''), w.replace(/ing$/, 'e')]
    .concat([
      w.replace(/ed$/, ''),
      w.replace(/d$/, ''),
      w.replace(/i?ed$/, 'y'),
      w.replace(/pped$/, 'p'),
    ])
    .some((x) => BY_THINGS.has(x))

export function findPatterns(
  tokens: readonly Token[],
  { brackets, links }: Pick<Reading, 'brackets' | 'links'>,
): Found[] {
  const found: Found[] = []
  const add = (id: PatternId, from: number | undefined, to: number | undefined) => {
    if (
      from !== undefined &&
      to !== undefined &&
      !found.some((f) => f.id === id && f.from === from)
    )
      found.push({ id, from, to })
  }
  const keyAt = (i: number | undefined): string => keyOf(tokens[i ?? -1]?.text ?? '')
  const range = (b: Bracket): number[] => wordIndexes(tokens, b.from, b.to)
  const keys = (b: Bracket): string => range(b).map(keyAt).join(' ')
  const first = (b: Bracket | undefined) => b && range(b)[0]
  const last = (b: Bracket | undefined) => b && range(b).at(-1)
  const jointOf = (b: Bracket): string => {
    const j = childrenOf(brackets, b.id).find((x) => x.role === 'つなぎ')
    return j ? keys(j) : ''
  }

  for (const parent of [undefined, ...brackets]) {
    const level = childrenOf(brackets, parent?.id ?? null)
    if (level.length === 0) continue
    const groups = verbGroups(tokens, level)
    const main = groups[0]
    const s = level.find((b) => b.role === 'S')
    const end = last(level.at(-1))

    // --- it と、強調構文 ---
    for (const link of links) {
      const [a, b] = link.parts
      const own = level.find((x) => x.from === a?.[0] && x.to === a[1])
      if (!own || !b) continue
      if (link.type === '強調構文の枠') add('P05', first(own), end)
      if (link.type !== '形式主語・形式目的語') continue
      if (own.role === 'S') add('P04', first(own), last({ ...own, from: b[0], to: b[1] }))
      else add('P06', first(main?.main), last({ ...own, from: b[0], to: b[1] }))
    }

    // --- 並び順で決まるもの ---
    const [start, next, third] = level.filter((b) => b.role !== '挿入')
    if (
      start?.role === 'M' &&
      next?.role === 'V' &&
      third?.role === 'S' &&
      main?.parts.includes(next)
    ) {
      const [head = ''] = keys(start).split(' ')
      const isNegative = range(start).some((i) => NEGATIVE.has(keyAt(i)))
      if (
        isNegative &&
        !/^no sooner$/.test(keys(start)) &&
        !/^(?:hardly|scarcely|barely)$/.test(head)
      )
        add('P14', first(start), end)
    }
    const compared = links.find(
      (l) =>
        l.type === '組になる語' &&
        l.parts.length === 2 &&
        l.parts.every(([a]) => keyAt(a) === 'the' && COMPARATIVE.test(keyAt(a + 1))) &&
        level.some((b) => b.from <= (l.parts[0]?.[0] ?? -1) && (l.parts[0]?.[0] ?? -1) <= b.to),
    )
    if (compared && !parent) add('P11', compared.parts[0]?.[0], end)

    for (const [n, b] of level.entries()) {
      if (b.role === 'M' && b.kind === '分詞構文') {
        const own = childrenOf(brackets, b.id).some((x) => x.role === 'S')
        if (s && b.from > s.from && b.sense === '結果') add('P01', first(b), last(b))
        if (s && b.from < s.from && !own) add('P02', first(b), last(b))
      }
      if (b.kind === '副詞節') {
        const joint = jointOf(b)
        const head = childrenOf(brackets, b.id)
        const verb = verbGroups(tokens, head)[0]?.main
        if (/^as (?:if|though)$/.test(joint) && verb?.sense?.startsWith('仮定法'))
          add('P17', first(b), last(b))
        if (joint === 'so that' && b.sense !== '結果') add('P08', first(b), last(b))
        if (
          /(?:^| )if$/.test(joint) &&
          !joint.startsWith('as') &&
          verb?.sense?.startsWith('仮定法過去')
        )
          add(verb.sense.startsWith('仮定法過去完了') ? 'P16' : 'P15', level[0]?.from, end)
      }
      const degree = typeof b.target === 'number' ? b.target : undefined
      if (
        b.role === 'M' &&
        b.kind === '副詞節' &&
        /^(?:so|such)$/.test(keyAt(degree)) &&
        jointOf(b) === 'that'
      )
        add('P07', degree, last(b))
      if (b.kind === '不定詞句' && keyAt(degree) === 'too') add('P09', degree, last(b))
      if (b.kind === '不定詞句' && keyAt(degree) === 'enough') {
        const before = level[n - 1]
        add('P10', before ? (headOf(tokens, brackets, before) ?? degree) : degree, last(b))
      }
      if (
        b.kind === '前置詞句' &&
        keyAt(first(b)) === 'with' &&
        childrenOf(brackets, b.id).some((c) => c.role === 'C')
      )
        add('P03', first(b), last(b))
      if (b.kind === '形容詞節') {
        const comma = tokens[b.from - 1]?.text === ',' || tokens[b.from]?.text === ','
        if (comma) add('P18', first(b), last(b))
      }
      if (b.role === '同格' && b.kind === '名詞節') {
        const noun = typeof b.target === 'number' ? b.target : b.from
        add('P23', noun, last(b))
      }
      // not only A but also B、not A but B
      const [x, , y] = childrenOf(brackets, b.id)
      if (x?.role === 'つなぎ' && y?.role === 'つなぎ' && keyAt(first(y)) === 'but') {
        if (/^not (?:only|just|merely|simply)$/.test(keys(x))) add('P12', first(x), last(b))
        if (keys(x) === 'not') add('P13', first(x), last(b))
      }
    }

    for (const { main: v, parts } of groups) {
      const c = level.find((b) => b.role === 'C' && b.from > v.from)
      const o = level.find((b) => b.role === 'O' && b.from > v.from)
      const verb = range(v).find((i) => CAUSE_OR_SENSE.has(keyAt(i)))
      const isBare = c?.kind === '分詞句' || (c?.kind === '不定詞句' && keyAt(first(c)) !== 'to')
      if (o && c && c.from > o.from && isBare && verb !== undefined) add('P19', verb, last(c))

      // 物事が主語で、人が目的語
      const subject = s && first(s)
      const isRelative = subject !== undefined && /^(?:that|which)$/.test(keyAt(subject))
      const thing =
        isRelative && typeof parent?.target === 'number'
          ? parent.target
          : s && headOf(tokens, brackets, s)
      const isAsked = keyAt(subject) === 'what' && tokens.at(-1)?.text === '?'
      const isIt = s !== undefined && (keys(s) === 'it' || (keyAt(subject) === 'what' && !isAsked))
      const person = o && headOf(tokens, brackets, o)
      if (
        s &&
        o &&
        !isIt &&
        s.from < v.from &&
        !v.sense?.endsWith('受動態') &&
        !isPerson(keyAt(thing ?? undefined)) &&
        isPerson(keyAt(person ?? undefined)) &&
        range(v).some((i) => isByThings(keyAt(i)))
      )
        add('P24', subject, last(c && c.from > o.from ? c : level.at(-1)))

      // cannot 〜 too …。否定と too が、同じ動詞の節にある
      const text = parts.flatMap(range)
      const cannot = text.find((i) => /^(?:can|ca|cannot|could)$/.test(keyAt(i)))
      const isNegative = text.some((i) => /^(?:not|nt|cannot|never)$/.test(keyAt(i)))
      const too = level.find((b) => b.from > v.from && b.role !== 'S' && keyAt(first(b)) === 'too')
      const isDegree = too && !level.some((b) => b.kind === '不定詞句' && b.target === first(too))
      if (cannot !== undefined && isNegative && isDegree) add('P22', cannot, last(too))
    }

    // 「すべて」の語を打ち消す not。同じ節の中だけを見る
    const own = level.filter((b) => b.kind !== '副詞節' && b.kind !== '名詞節' && b.kind !== '主節')
    const flat = own
      .flatMap(range)
      .filter((i) => !brackets.some((x) => x.from <= i && i <= x.to && x.kind === '形容詞節'))
    const not = flat.find((i) => /^(?:not|nt|cannot|never)$/.test(keyAt(i)))
    const whole = flat.find((i) => not !== undefined && i > not && WHOLE.has(keyAt(i)))
    if (groups.length > 0 && not !== undefined && whole !== undefined) add('P21', not, whole)
  }

  // no sooner … than、hardly … when
  for (const link of links) {
    const [a, b] = link.parts
    if (link.type !== '組になる語' || !a || !b) continue
    const head = keyAt(a[0])
    const isSoon =
      (head === 'no' && keyAt(a[1]) === 'sooner') || /^(?:hardly|scarcely|barely)$/.test(head)
    const clause = brackets.find((x) => x.kind === '副詞節' && x.from <= b[0] && b[1] <= x.to)
    if (isSoon) add('P20', a[0], last(clause))
  }
  return found.sort((a, b) => a.id.localeCompare(b.id) || a.from - b.from)
}
