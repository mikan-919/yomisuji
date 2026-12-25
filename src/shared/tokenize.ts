import type { Token } from './types'

/** 1 回に解析できる語の数 */
export const MAX_WORDS = 60

/**
 * 記号と大文字・小文字の違いを除いた形。モデルが返した語と元の語を比べるときに使う。
 * 空になる語は句読点とみなす。
 */
export const keyOf = (text: string): string =>
  text.toLowerCase().replace(/[^\p{L}\p{N}&%$€£¥+=#@°]/gu, '')

export const isPunct = (token: Token | string): boolean =>
  keyOf(typeof token === 'string' ? token : token.text) === ''

/** 空白を 1 つにまとめ、全角の英数字と記号を半角に直す */
export function normalizeText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, '')
    .replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, ' ')
    .trim()
}

// ---------------------------------------------------------------------------
// 語に分ける
// ---------------------------------------------------------------------------

/** 後ろのピリオドまで含めて 1 語になる略語 */
const ABBREVIATIONS = new Set(
  (
    'Mr. Mrs. Ms. Mx. Dr. Prof. St. Jr. Sr. Mt. Ave. Blvd. Rd. Gen. Col. Capt. Lt. Sgt. Rev. Hon. ' +
    'Gov. Sen. Rep. Pres. Inc. Ltd. Co. Corp. Bros. Dept. Univ. vs. etc. approx. est. ' +
    'Jan. Feb. Mar. Apr. Jun. Jul. Aug. Sep. Sept. Oct. Nov. Dec.'
  ).split(' '),
)
/** 数字の前にあるときだけ略語になるもの */
const BEFORE_NUMBER = new Set(
  'No. Nos. no. nos. Fig. Figs. fig. p. pp. Vol. vol. Ch. ch.'.split(' '),
)
/** 人の名前や地名の前に付き、文の終わりにはならない略語 */
const TITLES = new Set(
  'Mr. Mrs. Ms. Mx. Dr. Prof. St. Mt. Gen. Col. Capt. Lt. Sgt. Rev. Hon. Gov. Sen. Rep. Pres. vs. approx.'.split(
    ' ',
  ),
)
/** 前の文字が省かれた語。アポストロフィは引用符ではない */
const CLIPPED =
  /^['’](?:em|cause|til|till|bout|round|tis|twas|twere|twill|n|\d0s)(?![\p{L}\p{N}])/iu

const OPEN_QUOTE = /[\s([{"“—–-]$/

/** 1 語の縮約形を、働きごとに分ける。don’t は do と n’t、I’d’ve は I と ’d と ’ve */
function splitContraction(word: string): string[] {
  const m =
    word.match(/^(.*[\p{L}\p{N}.])(['’](?:s|m|re|ve|ll|d))$/iu) ??
    word.match(/^(\p{L}+)(n['’]t)$/iu)
  if (!m?.[1] || !m[2]) return [word]
  return [...splitContraction(m[1]), m[2]]
}

const WORD = new RegExp(
  `^(?:${[
    // URL とメールアドレス
    '(?:https?://|www\\.)[^\\s"“”<>]+',
    '[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+',
    // U.S. や a.m.
    '(?:\\p{L}\\.){2,}',
    'Ph\\.D\\.',
    // 1,000 や $5.99、10:30、1990–2000、50%、3rd
    "[$€£¥]?\\d+(?:[.,:/–]\\d+)*(?:%|°?\\p{L}+)?(?:['’-][\\p{L}\\p{N}]+)*",
    // well-known や o’clock、and/or、Node.js
    "[\\p{L}\\p{N}\\p{M}]+(?:(?:['’&/_-]|\\.(?=\\p{Ll}))[\\p{L}\\p{N}\\p{M}]+)*",
  ].join('|')})`,
  'u',
)

/** 文を語に分ける。空白で切り、句読点と縮約形を離す */
export function tokenize(input: string): Token[] {
  const text = normalizeText(input)
  const tokens: Token[] = []
  let at = 0
  let glue = false
  let openSingle = false

  const add = (part: string) => {
    tokens.push({ i: tokens.length, text: part, glue })
    glue = true
    at += part.length
  }

  while (at < text.length) {
    if (text[at] === ' ') {
      at++
      glue = false
      continue
    }
    const rest = text.slice(at)
    const before = text.slice(0, at)

    const clipped = rest.match(CLIPPED)?.[0]
    if (clipped && (before === '' || OPEN_QUOTE.test(before))) {
      // ’n’ は後ろのアポストロフィまで 1 語
      add(/^['’]n$/i.test(clipped) && /^['’]n['’]/i.test(rest) ? rest.slice(0, 3) : clipped)
      continue
    }

    let word = rest.match(WORD)?.[0]
    if (word) {
      const next = rest[word.length] ?? ''
      const after = rest.slice(word.length + 1)
      if (/^(?:https?:|www\.)/.test(word)) {
        word = word.replace(/[.,;:!?)\]'’]+$/, '')
      } else if (next === '.') {
        const dotted = `${word}.`
        const initial = /^\p{Lu}$/u.test(word) && /^ ?\p{Lu}/u.test(after)
        if (
          ABBREVIATIONS.has(dotted) ||
          initial ||
          (BEFORE_NUMBER.has(dotted) && /^ ?\d/.test(after)) ||
          (dotted === 'al.' && /\bet $/.test(before))
        )
          word = dotted
      } else if (
        /['’]/.test(next) &&
        !openSingle &&
        /(?:s|in)$/i.test(word) &&
        !/^\w/.test(after)
      ) {
        // students’ や goin’ の、最後のアポストロフィ
        word += next
      }
      for (const part of splitContraction(word)) add(part)
      continue
    }

    const mark =
      rest.match(/^(?:\.{2,}|…+|-{2,}|—+|[!?]+)/)?.[0] ??
      String.fromCodePoint(rest.codePointAt(0) ?? 32)
    if (mark === '‘' || (mark === "'" && (before === '' || OPEN_QUOTE.test(before))))
      openSingle = true
    else if (mark === '’' || mark === "'") openSingle = false
    add(mark)
  }
  return tokens
}

/** 語をつなぎ直して、元の文に戻す */
export const joinTokens = (tokens: readonly Token[]): string =>
  tokens.map((t, n) => (n === 0 || t.glue ? t.text : ` ${t.text}`)).join('')

/** 句読点を除いた語の数 */
export const countWords = (tokens: readonly Token[]): number =>
  tokens.filter((t) => !isPunct(t)).length

// ---------------------------------------------------------------------------
// 文に分ける
// ---------------------------------------------------------------------------

/** U.S. や p.m. の後ろにあれば、新しい文の始まりとみなす語 */
const STARTERS =
  /^["“‘']?(?:The|A|An|He|She|It|They|We|I|You|This|That|These|Those|There|But|And|So|In|On|At|If|When|While|After|Before|However|What|Who|How|Why|My|His|Her|Our|Their|Its|No|Yes)\b/

/** 文章を文ごとに分ける。1 文だけなら要素は 1 つ */
export function splitSentences(input: string): string[] {
  return input
    .split(/\n\s*\n/)
    .flatMap((paragraph) => splitParagraph(normalizeText(paragraph)))
    .filter((s) => s !== '')
}

function splitParagraph(text: string): string[] {
  const out: string[] = []
  let start = 0
  for (const m of text.matchAll(/(?:[.!?]+|…)["”’')\]]*(?= |$)/g)) {
    const end = m.index + m[0].length
    const next = text.slice(end + 1)
    const sentence = text.slice(start, end)
    if (next !== '') {
      // 次が大文字・数字・開く引用符で始まらなければ、まだ文の途中
      if (!/^["“‘'([]*[\p{Lu}\p{N}]/u.test(next)) continue
      if (insideQuote(text, start, end)) continue
      const last = sentence.match(/\S+$/)?.[0].replace(/^["“‘'(]+/, '') ?? ''
      if (TITLES.has(last)) continue
      if (BEFORE_NUMBER.has(last) && /^\d/.test(next)) continue
      if (/^\p{Lu}\.$/u.test(last) && last !== 'I.') continue
      if (/^(?:\p{L}\.){2,}$/u.test(last) && !STARTERS.test(next)) continue
      if (/^\.{2,}$|…$/.test(m[0]) && !STARTERS.test(next)) continue
    }
    out.push(sentence.trim())
    start = end
  }
  out.push(text.slice(start).trim())
  return out.filter((s) => s !== '')
}

/**
 * end が引用の途中で、引用の外にも同じ文の語があるかどうか。
 * “Go home. It’s late,” he said. は、引用の中で切らない
 */
function insideQuote(text: string, start: number, end: number): boolean {
  const before = text.slice(start, end)
  const straight = (before.match(/"/g)?.length ?? 0) % 2 === 1
  const curly = before.lastIndexOf('“') > before.lastIndexOf('”')
  if (!straight && !curly) return false
  const open = straight ? before.lastIndexOf('"') : before.lastIndexOf('“')
  if (keyOf(before.slice(0, open)) !== '') return true
  const close = text.slice(end).search(/["”]/)
  if (close < 0) return false
  // 閉じたあとに小文字が続くなら、引用の外に he said などがある
  return /^["”]\s+\p{Ll}/u.test(text.slice(end + close))
}

// ---------------------------------------------------------------------------
// 入力の確かめ
// ---------------------------------------------------------------------------

export type InputProblem = 'empty' | 'not_english' | 'too_long'

/** モデルを呼ぶ前に、1 文として解析できるかを確かめる */
export function inputProblem(sentence: string): InputProblem | null {
  const tokens = tokenize(sentence)
  const words = tokens.filter((t) => !isPunct(t))
  if (words.length === 0) return 'empty'
  const latin = words.filter((t) => /^[\p{Script=Latin}\p{N}\p{P}\p{S}]+$/u.test(t.text))
  const letters = words.filter((t) => /\p{Script=Latin}/u.test(t.text))
  if (letters.length === 0 || latin.length < words.length * 0.7) return 'not_english'
  if (words.length > MAX_WORDS) return 'too_long'
  return null
}
