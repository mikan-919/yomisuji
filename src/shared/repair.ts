/**
 * モデルの書き方のゆれを、括弧の付け方の規則どおりの形にそろえる。
 * 規則に合っている括弧は変えない。直しきれないものは、そのまま検査に任せる
 */
import { type Kind, SKELETON_KINDS } from './grammar'
import { isPerson } from './people'
import { startsWithPreposition } from './prepositions'
import { keyOf } from './tokenize'
import { bracketById, childrenOf, headOf, isCoordinated, wordIndexes } from './tree'
import type { Bracket, Token } from './types'
import { onlyAuxiliaries } from './verbs'

const set = (words: string): ReadonlySet<string> => new Set(words.split(' '))

const CLAUSES: ReadonlySet<Kind> = new Set<Kind>(['名詞節', '形容詞節', '副詞節'])
const NOUN_HOLDERS: ReadonlySet<Kind> = new Set<Kind>(['名詞句', '前置詞句'])

const NON_FINITE: ReadonlySet<Kind> = new Set<Kind>(['不定詞句', '動名詞句', '分詞句', '分詞構文'])
const ADVERBS = set('how when where why whether')
/** 名詞なのに、副詞句と書かれやすい時の言い方の最後の語 */
const TIME_NOUNS = set(
  'day days night nights morning afternoon evening week weeks month months year years time times ' +
    'hour hours minute minutes moment summer winter spring fall autumn weekend century decade ' +
    'monday tuesday wednesday thursday friday saturday sunday',
)
/** 後ろの前置詞句を強める副詞。all over the world の all */
const FOCUS = set('all right just even only shortly soon long immediately well far deep high')

/** 動詞と組になって、1 つの動詞になる副詞 */
const PARTICLES = set('up down out off away back over on along')
/** 節の頭に来る接続詞。いくつか続けて 1 つの接続詞になることもある */
const CONJUNCTIONS = set(
  'that if whether because since although though while when whenever before after until till unless ' +
    'as than so and but or nor even once lest provided',
)

/** 目的語になる不定詞を取る動詞、主語を説明する不定詞を取る動詞、「人に〜するよう」の動詞 */
const TO_OBJECT = set(
  'want hope wish decide plan promise refuse agree begin start continue like love hate prefer try ' +
    'learn manage fail expect choose offer need intend mean pretend forget remember',
)
const TO_COMPLEMENT = set('seem appear happen tend prove')
const TO_PERSON = set(
  'ask tell want allow enable force help make let get cause order advise encourage expect persuade ' +
    'permit require teach urge warn invite remind believe have see hear watch feel',
)
/** 目的語が前にあるとはみなさない、自動詞と、中身を取る名詞 */
const NO_OBJECT = set(
  'go come live sleep work run fall grow last happen stay stand sit walk swim die arrive talk speak ' +
    'listen wait rest move wake smile laugh cry travel rain snow fit succeed survive exist matter',
)
const CONTENT_NOUNS = set(
  'time way chance reason place right need ability decision plan desire effort attempt opportunity ' +
    'permission order wish hope promise power courage freedom tendency failure refusal intention ' +
    'moment day age habit choice',
)
const IRREGULAR: Readonly<Record<string, string>> = {
  began: 'begin',
  begun: 'begin',
  chose: 'choose',
  chosen: 'choose',
  forgot: 'forget',
  told: 'tell',
  taught: 'teach',
  made: 'make',
  got: 'get',
  felt: 'feel',
  saw: 'see',
  seen: 'see',
  heard: 'hear',
  had: 'have',
  has: 'have',
  meant: 'mean',
  took: 'take',
  taken: 'take',
}

/** 動詞の辞書の形として考えられるもの */
const baseForms = (w: string): string[] => [
  w,
  IRREGULAR[w] ?? w,
  w.replace(/(?:es|s)$/, ''),
  w.replace(/s$/, ''),
  w.replace(/(?:ed|ing)$/, ''),
  w.replace(/(?:d|ing)$/, ''),
  w.replace(/ing$/, 'e'),
  w.replace(/ie[ds]$/, 'y'),
  w.replace(/(.)\1(?:ed|ing)$/, '$1'),
]
export const isForm = (w: string, verbs: ReadonlySet<string>): boolean =>
  baseForms(w).some((x) => verbs.has(x))

export function repair(tokens: readonly Token[], sketch: readonly Bracket[]): Bracket[] {
  const fix = new Repair(
    tokens,
    sketch.map((b) => ({ ...b })),
  )
  return fix.run()
}

class Repair {
  private nextId = 10_000
  constructor(
    private readonly tokens: readonly Token[],
    private list: Bracket[],
  ) {}

  run(): Bracket[] {
    this.unwrap()
    this.flattenMain()
    this.openWhPhrases()
    this.wrapClauses()
    this.dropRoles()
    this.endAbsolutes()
    this.addJoints()
    this.openPhrases()
    for (const parent of this.levels()) this.joinVerbs(parent)
    for (const parent of this.levels()) this.frameCleft(parent)
    for (const parent of this.levels()) this.attachModifiers(parent)
    for (const parent of this.levels()) this.mergePairs(parent)
    for (const parent of this.levels()) this.fixRoles(parent)
    this.fixPhrases()
    this.addVerbs()
    this.addObjects()
    return this.list
  }

  // --- 道具 -----------------------------------------------------------------

  private key = (i: number | undefined): string => keyOf(this.tokens[i ?? -1]?.text ?? '')
  private words = (b: { from: number; to: number }): number[] =>
    wordIndexes(this.tokens, b.from, b.to)
  private keys = (b: { from: number; to: number }): string[] => this.words(b).map(this.key)
  private level = (parent: number | null): Bracket[] => childrenOf(this.list, parent)

  /** 骨組みのある段。主節・節・不定詞句などの中。並んだ語句をまとめただけの括弧は除く */
  private levels(): (number | null)[] {
    const inside = this.list.filter(
      (b) => SKELETON_KINDS.has(b.kind) && !isCoordinated(this.list, b),
    )
    return [null, ...inside.map((b) => b.id)]
  }

  private add(parent: number | null, from: number, to: number, values: Partial<Bracket>): Bracket {
    this.nextId++
    const b: Bracket = {
      id: this.nextId,
      parent,
      from,
      to,
      kind: '名詞句',
      role: null,
      func: null,
      target: null,
      sense: null,
      pattern: null,
      objectAt: null,
      ...values,
    }
    this.list.push(b)
    return b
  }

  private remove(b: Bracket) {
    this.list = this.list.filter((x) => x !== b)
    for (const x of this.list) if (x.parent === b.id) x.parent = b.parent
  }

  /** b を parent の中へ移し、外側の括弧を広げる */
  private moveInto(b: Bracket, parent: Bracket) {
    b.parent = parent.id
    for (let p: Bracket | undefined = parent; p; p = bracketById(this.list, p.parent)) {
      p.from = Math.min(p.from, b.from)
      p.to = Math.max(p.to, b.to)
    }
  }

  // --- 余分な括弧を外す -------------------------------------------------------

  /** 前置詞句や分詞句を、もう 1 つの括弧で包んだもの。near the sea を形容詞節で包むなど */
  private unwrap() {
    for (const b of [...this.list]) {
      const [only, ...others] = this.level(b.id)
      if (!only || others.length > 0 || this.keys(only).join() !== this.keys(b).join()) continue
      if (only.role === 'V' || b.kind === '前置詞句') continue
      // NCL[NP[What I like]] のように、中の括弧が節の骨組みを持っていれば、中の括弧のほうを外す
      const holdsClause = only.kind === '名詞句' && this.level(only.id).some((x) => x.role === 'V')
      if (CLAUSES.has(b.kind) && holdsClause) {
        this.remove(only)
        continue
      }
      const clause = CLAUSES.has(b.kind) && !CLAUSES.has(only.kind)
      if (!clause && b.kind !== only.kind) continue
      only.role = b.role
      if (b.role !== 'M') only.sense = null
      this.remove(b)
    }
  }

  /** 文が並んでいないのに付けた主節の括弧を外し、中身を 1 つ外の段へ出す */
  private flattenMain() {
    const isMain = (b: Bracket) => b.kind === '主節' && b.role === null
    for (const b of this.list.filter(isMain))
      if (!this.list.some((x) => x !== b && x.parent === b.parent && isMain(x))) this.remove(b)
  }

  // --- 足りない括弧を足す -----------------------------------------------------

  /** 名詞句の中に S や V をじかに書いたものを、節や分詞句にまとめる */
  private wrapClauses() {
    for (const np of this.list.filter((b) => b.kind === '名詞句')) {
      const inner = this.level(np.id)
      const v = inner.find((b) => b.role === 'V')
      if (!v) continue
      const first = inner.find((b) => b.role !== null) ?? v
      const last = inner.at(-1) ?? v
      const [verb = ''] = this.keys(v)
      const kind: Kind = first !== v ? '形容詞節' : verb === 'to' ? '不定詞句' : '分詞句'
      const wrapper = this.add(np.id, first.from, last.to, { kind })
      for (const b of inner) if (b !== wrapper && b.from >= first.from) b.parent = wrapper.id
    }
  }

  /** how to 〜 や what to 〜 を、疑問詞も含めて 1 つの不定詞句にする */
  private openWhPhrases() {
    for (const b of this.list.filter((x) => x.kind === '名詞句' || x.kind === '名詞節')) {
      const [wh, inf, ...more] = this.level(b.id)
      const isWh = wh && /^(?:how|what|when|where|which|who|whom|whether)$/.test(this.key(wh.from))
      if (!isWh || inf?.kind !== '不定詞句' || more.length > 0) continue
      b.kind = '不定詞句'
      wh.role ??= ADVERBS.has(this.key(wh.from)) ? 'M' : 'O'
      this.remove(inf)
    }
  }

  /** With the deadline approaching, the team worked. で、文の残りまで with の括弧に入れたもの */
  private endAbsolutes() {
    for (const b of this.list.filter((x) => x.kind === '前置詞句')) {
      const inner = this.level(b.id)
      const c = inner.find((x) => x.role === 'C')
      const rest = inner.filter((x) => c && x.from > c.to)
      if (!c || !rest.some((x) => x.role === 'V')) continue
      for (const x of rest) x.parent = b.parent
      b.to = c.to
    }
  }

  /** covered with snow のように、中を分け忘れた短い不定詞句や分詞句を、V と O か M に分ける */
  private openPhrases() {
    for (const b of [...this.list]) {
      if (!NON_FINITE.has(b.kind) || this.level(b.id).length > 0) continue
      const words = this.words(b)
      const keys = this.keys(b)
      const start = keys.indexOf('to') + 1
      if (start === 0 && startsWithPreposition(keys)) continue
      const size = start + 1 + (PARTICLES.has(keys[start + 1] ?? '') ? 1 : 0)
      const from = words[size]
      const last = words.at(-1)
      if (from === undefined || last === undefined || words.length - size > 5) continue
      const hasClause = keys.slice(size).some((w) => CONJUNCTIONS.has(w) && w !== 'as')
      if (hasClause) continue
      this.add(b.id, words[0] ?? b.from, words[size - 1] ?? b.from, {
        kind: '動詞のまとまり',
        role: 'V',
      })
      const isPhrase = last > from && startsWithPreposition(keys.slice(size))
      if (isPhrase) this.add(b.id, from, last, { kind: '前置詞句', role: 'M' })
      else this.add(b.id, from, last, { kind: '名詞句', role: 'O' })
    }
  }

  /** It was … that 〜 の強調構文で、It と was を S と V に分けたもの */
  private frameCleft(parent: number | null) {
    const level = this.level(parent)
    const [it, be, focus] = level
    const that = level.findIndex((b) => b.role === 'つなぎ' && this.key(b.from) === 'that')
    const isCleft =
      it?.role === 'S' &&
      be?.role === 'V' &&
      this.keys(it).join() === 'it' &&
      /^(?:is|was|s)$/.test(this.keys(be).join()) &&
      focus &&
      focus.role !== 'C' &&
      that > 2 &&
      level.slice(that).some((b) => b.role === 'V')
    if (!isCleft) return
    this.remove(be)
    Object.assign(it, { role: 'つなぎ', kind: 'つなぎ', to: be.to })
  }

  /** 名詞句と前置詞句の中では、後ろからかかる句や節に役割を付けない */
  private dropRoles() {
    for (const b of this.list) {
      const parent = bracketById(this.list, b.parent)
      if (!parent || !NOUN_HOLDERS.has(parent.kind) || b.role === null) continue
      const isAbsolute = this.level(parent.id).some((x) => x.role === 'C')
      if (isAbsolute || b.role === '同格' || b.role === 'つなぎ' || b.role === 'V') continue
      b.role = null
      b.sense = null
    }
  }

  /** 節の中で、どの括弧にも入れ忘れた接続詞に、つなぎの括弧を付ける */
  private addJoints() {
    for (const parent of this.levels()) {
      const level = this.level(parent)
      if (level.length === 0) continue
      const range = bracketById(this.list, parent) ?? { from: 0, to: this.tokens.length - 1 }
      const free = this.words(range).filter((i) => !level.some((b) => b.from <= i && i <= b.to))
      const joints = free.filter((i) => CONJUNCTIONS.has(this.key(i)))
      if (joints.length !== free.length) continue
      for (const [n, i] of joints.entries()) {
        const before = this.list.at(-1)
        if (n > 0 && joints[n - 1] === i - 1 && before) before.to = i
        else this.add(parent, i, i, { kind: 'つなぎ', role: 'つなぎ' })
      }
    }
  }

  /** to cook や going out のように動詞だけのまとまりの中に、V の括弧を足す */
  private addVerbs() {
    for (const b of [...this.list]) {
      if (!NON_FINITE.has(b.kind) || this.level(b.id).length > 0) continue
      const words = this.words(b)
      const keys = this.keys(b)
      const [, particle, ...more] = keys.slice(keys.indexOf('to') + 1)
      if (words.length < 2 || more.length > 0) continue
      if (particle !== undefined && !PARTICLES.has(particle)) continue
      this.add(b.id, words[0] ?? b.from, words.at(-1) ?? b.to, {
        kind: '動詞のまとまり',
        role: 'V',
      })
    }
  }

  // --- 動詞 -----------------------------------------------------------------

  /** 助動詞と動詞のあいだの副詞と、動詞と組になる副詞を V に入れ、fall asleep の asleep は C にする */
  private joinVerbs(parent: number | null) {
    for (const v of this.level(parent).filter((b) => b.role === 'V')) {
      const words = this.words(v)
      const last = words.at(-1)
      const before = words.at(-2)
      if (last === undefined || before === undefined) continue
      if (!/^(?:asleep|awake|alive)$/.test(this.key(last))) continue
      v.to = before
      this.add(parent, last, last, { kind: '形容詞句', role: 'C' })
    }
    const isVerb = (b: Bracket | undefined): b is Bracket => b?.role === 'V'
    const isAux = (b: Bracket) =>
      onlyAuxiliaries(this.tokens.slice(b.from, b.to + 1).map((t) => t.text))
    const isAdverb = (b: Bracket | undefined): b is Bracket =>
      b?.kind === '副詞句' && b.role === 'M' && this.words(b).length === 1
    const extend = (v: Bracket, by: Bracket) => {
      v.from = Math.min(v.from, by.from)
      v.to = Math.max(v.to, by.to)
      this.remove(by)
    }
    for (const adverb of this.level(parent).filter(isAdverb)) {
      const level = this.level(parent)
      const at = level.indexOf(adverb)
      const [before, after] = [level[at - 1], level[at + 1]]
      const isParticle = PARTICLES.has(this.key(adverb.from))
      const verbs = level.slice(0, at).filter(isVerb)
      const last = verbs.at(-1)
      if (isVerb(before) && isParticle && !isAux(before)) extend(before, adverb)
      else if (isVerb(after) && last && isAux(last) && after === level.slice(at).find(isVerb)) {
        // had already left や、Have you ever eaten
        extend(after, adverb)
        if (last === before) extend(after, last)
      } else if (isParticle && last && before?.role === 'O' && !adverb.sense) {
        adverb.role = 'V'
        adverb.kind = '動詞のまとまり'
      }
    }
  }

  // --- 名詞にかかるもの -------------------------------------------------------

  /** 名詞のすぐ後ろに、役割なしで置かれた句や節を、その名詞句の中へ移す */
  private attachModifiers(parent: number | null) {
    for (const b of this.level(parent)) {
      if (b.kind === '主節' || b.kind === 'つなぎ' || b.kind === '動詞のまとまり') continue
      const level = this.level(parent)
      const before = level[level.indexOf(b) - 1]
      const [first = ''] = this.keys(b)
      // , where 〜 や , who 〜 は、前の文全体ではなく名詞にかかる
      const isRelative =
        b.kind === '形容詞節' &&
        b.role === 'M' &&
        /^(?:where|when|who|whom|whose|that)$/.test(first)
      if (b.role !== null && !isRelative) continue
      const holder = before && this.nounEndingAt(before)
      if (holder) {
        b.role = null
        b.sense = null
        this.moveInto(b, holder)
      } else if (b.role === null && b.kind !== '名詞句') b.role = 'M'
    }
  }

  /** 右端が名詞で終わる括弧の、いちばん内側の名詞句か前置詞句 */
  private nounEndingAt(b: Bracket): Bracket | undefined {
    if (!NOUN_HOLDERS.has(b.kind) || b.role === null) return undefined
    return b
  }

  // --- 並んだ語句 -------------------------------------------------------------

  /** X and Y を別々の括弧で書いたものを、1 つの括弧にまとめる */
  private mergePairs(parent: number | null) {
    for (let n = 0; n < this.level(parent).length; n++) {
      const level = this.level(parent)
      const [x, j, y] = [level[n], level[n + 1], level[n + 2]]
      if (!x || !y || j?.role !== 'つなぎ' || x.role !== y.role || x.kind !== y.kind) continue
      if (x.role === null || x.kind === 'つなぎ' || x.kind === '主節') continue
      if (!/^(?:and|or|but|but also|nor|as well as)$/.test(this.keys(j).join(' '))) continue
      const before = level[n - 1]
      const isPair =
        before?.role === 'つなぎ' &&
        /^(?:both|either|neither|not|not (?:only|just|merely))$/.test(this.keys(before).join(' '))
      // He came and left early. のように、後ろの動詞だけに O や M が付くときは、分けたままにする
      const next = level[n + 3]
      if (x.role === 'V' && next && next.role !== 'つなぎ' && next.role !== 'O') continue
      const first = isPair ? before : x
      const { role, kind, sense } = x
      const whole = this.add(parent, first.from, y.to, { role, kind, sense })
      for (const b of isPair ? [before, x, j, y] : [x, j, y]) {
        b.parent = whole.id
        if (b.role !== 'つなぎ') {
          b.role = b.role === 'V' ? 'V' : null
          b.sense = null
        }
      }
    }
  }

  // --- 役割 -----------------------------------------------------------------

  private fixRoles(parent: number | null) {
    const level = this.level(parent)
    const verbs = level.filter((b) => b.role === 'V')
    const v = verbs[0]
    const s = level.find((b) => b.role === 'S')
    const verb = this.keys(v ?? { from: 1, to: 0 }).filter((w) => w !== 'not' && w !== 'nt')
    const isBe = /^(?:be|am|is|are|was|were|been|m|s|re)$/.test(verb.at(-1) ?? '')

    for (const b of level) {
      // 形容詞や分詞は O にならない。be の後ろにも O は来ない
      if (b.role === 'O' && (b.kind === '形容詞句' || b.kind === '分詞句')) b.role = 'C'
      const others = level.filter((x) => x.role === 'O' || x.role === 'C')
      if (b.role === 'O' && isBe && verbs.length === 1 && others.length === 1) b.role = 'C'
      if (b.kind === '名詞句' && b.role === null) b.role = 'M'
    }

    const c = level.find((b) => b.role === 'C')
    const last = level.findLast((b) => b.kind === '不定詞句')
    const objects = level.filter((b) => b.role === 'O' && b !== last)
    if (last && v && verbs.length === 1) {
      const is = (list: ReadonlySet<string>) => verb.some((w) => isForm(w, list))
      if (objects.length === 0 && last.role !== 'S' && is(TO_OBJECT)) last.role = 'O'
      else if (objects.length === 0 && last.role !== 'S' && is(TO_COMPLEMENT)) last.role = 'C'
      else if (objects.length === 1 && !c && last.role === 'O' && is(TO_PERSON)) last.role = 'C'
      if (last.role !== 'M') last.sense = null
    }

    // It is … to 〜、It takes … to 〜 の、本当の主語
    const real = level.findLast((b) => b.kind === '不定詞句' || b.kind === '名詞節')
    if (s && real && real.role === 'M' && this.keys(s).join() === 'it') {
      const isDegree = this.keys(c ?? { from: 1, to: 0 }).some((w) => w === 'too' || w === 'enough')
      if ((isBe && c && !isDegree) || verb.some((w) => isForm(w, set('take cost')))) {
        real.role = 'S'
        real.sense = null
      }
    }
  }

  /** 句の種類と意味を、語の形に合わせる */
  private fixPhrases() {
    for (const b of [...this.list]) {
      const keys = this.keys(b)
      const [first = '', second = ''] = keys
      const level = this.level(b.parent)
      const next = level[level.indexOf(b) + 1]
      if (b.sense === '意味上の主語' && first === 'for') {
        b.kind = '前置詞句'
        if (next?.kind === '不定詞句') this.moveInto(b, next)
      }
      if (b.role === 'M' && b.kind === '副詞句' && keys.length > 1) {
        const isPhrase = startsWithPreposition(keys) && !/^(?:as|than|over|near)$/.test(first)
        if (TIME_NOUNS.has(keys.at(-1) ?? '') && !startsWithPreposition(keys)) b.kind = '名詞句'
        else if (isPhrase && !/^(?:there|here|now|then|once|all|far)$/.test(keys.at(-1) ?? ''))
          b.kind = '前置詞句'
        else if (FOCUS.has(first) && startsWithPreposition(keys.slice(1))) {
          const [at = b.from, start = b.from] = this.words(b)
          this.add(b.parent, at, at, { kind: '副詞句', role: 'M', sense: '程度' })
          Object.assign(b, { kind: '前置詞句', from: start })
        }
      }
      if (b.role === 'M' && b.kind === '副詞句') {
        if (first === 'there' && next?.role === 'V' && keys.length === 1) b.sense = '場所'
        // as planned や when asked は、S と be が省かれた副詞節
        const isShort = /^(?:as|when|while|if|unless|though|once|until|than)$/.test(first)
        if (isShort && keys.length === 2 && /(?:ed|en|ing|wn)$/.test(second)) {
          const [from, to] = this.words(b)
          b.kind = '副詞節'
          this.add(b.id, from ?? b.from, from ?? b.from, { kind: 'つなぎ', role: 'つなぎ' })
          this.add(b.id, to ?? b.to, to ?? b.to, { kind: '動詞のまとまり', role: 'V' })
        }
      }
    }
  }

  /** a book to read や too heavy to carry の、前に出ている目的語 */
  private addObjects() {
    for (const b of this.list.filter((x) => x.kind === '不定詞句')) {
      const inner = this.level(b.id)
      const v = inner.find((x) => x.role === 'V')
      if (!v || v.objectAt !== null || inner.some((x) => x.role === 'O' || x.role === 'C')) continue
      const verb = this.keys(v).filter((w) => w !== 'to')
      const isStranded = verb.length > 1 && !PARTICLES.has(verb.at(-1) ?? '')
      if (!isStranded && verb.some((w) => isForm(w, NO_OBJECT))) continue
      const parent = bracketById(this.list, b.parent)
      if (b.role === null && parent && NOUN_HOLDERS.has(parent.kind)) {
        const head = headOf(this.tokens, this.list, parent)
        if (head !== null && !CONTENT_NOUNS.has(this.key(head))) v.objectAt = head
      }
      const level = this.level(b.parent)
      const s = level.find((x) => x.role === 'S')
      const c = level.find((x) => x.role === 'C' && x.kind === '形容詞句' && x.to < b.from)
      if (b.role === 'M' && s && c && this.keys(s).join() !== 'it') {
        const head = headOf(this.tokens, this.list, s)
        if (head !== null && !isPerson(this.key(head))) v.objectAt = head
      }
    }
  }
}
