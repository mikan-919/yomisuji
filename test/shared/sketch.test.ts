import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkAnalysis } from '../../src/shared/check'
import { type Entry, readCorpus } from '../../src/shared/corpus'
import { SketchReader, writeAnswer, writeSketch } from '../../src/shared/sketch'
import { tokenize } from '../../src/shared/tokenize'
import type { Reading } from '../../src/shared/types'

const files = [
  'data/patterns.txt',
  'data/forms.txt',
  'data/home.txt',
  'data/shots.txt',
  'data/gold/patterns.txt',
  'data/gold/others.txt',
  'test/shared/structures.txt',
]
const entries = files.flatMap((f) => readCorpus(readFileSync(f, 'utf8')))

const read = (sentence: string, text: string): SketchReader => {
  const reader = new SketchReader(tokenize(sentence))
  for (const line of text.split('\n')) reader.push(line)
  reader.finish()
  return reader
}

/**
 * 並びだけでは決まらず、手で書いた正解と違うままにしてあるもの。
 * a night は「1 晩に」、than は 2 つの比較級の両方、in other parts は go にかかる
 */
const UNDECIDED = ['LONG-02', 'LONG-11', 'LONG-18']

describe('モデルが書かないものを、コードが足す', () => {
  const plain = (r: Reading) => ({
    brackets: r.brackets,
    links: r.links,
    hits: r.hits.filter((h) => h.id !== '熟語').map((h) => ({ ...h, meaning: '' })),
  })
  const complete = (e: Entry) => {
    // 正解に語の意味がない文では、読み 2 の検査に通らないので、1 つずつ読む
    return e.readings.map((r) => {
      const reader = new SketchReader(e.tokens)
      reader.push(writeSketch(e.tokens, r))
      return reader
    })
  }

  it.each(
    entries
      .filter((e) => !UNDECIDED.includes(e.id))
      .map((e) => [`${e.id} ${e.sentence}`, e] as const),
  )('%s', (_, e) => {
    const readers = complete(e)
    expect(readers.flatMap((r) => r.issues)).toEqual([])
    expect(readers.map((r) => plain(r.readings[0] as Reading))).toEqual(e.readings.map(plain))
  })

  it('語の品詞とかかり先も、正解と同じになる', () => {
    for (const e of entries.filter((x) => x.readings[0]?.words.length)) {
      const { readings, why } = read(e.sentence, writeAnswer(e.tokens, e))
      expect(
        readings.map((r) => r.words),
        e.id,
      ).toEqual(e.readings.map((r) => r.words))
      expect(why, e.id).toBe(e.why)
    }
  })
})

describe('書き方のゆれを、規則どおりの形にそろえる', () => {
  /** 括弧と、足した値を 1 行にする */
  const shape = (sentence: string, line: string) => {
    const reader = read(sentence, line)
    const [reading] = reader.readings
    expect(reader.issues).toEqual([])
    return reading ? writeSketch(reader.tokens, reading) : ''
  }

  it.each([
    [
      '前置詞句を節で包む',
      'They live in a small house near the sea.',
      'S:NP[They] V:現在[live] M:PP:場所[in a small house ADJCL[M:PP:場所[near the sea]]].',
      'S:NP[They] V:現在[live] M:PP:場所[in a small house PP[near the sea]].',
    ],
    [
      '分詞句を名詞句の外に置き、括弧を閉じすぎる',
      'A truck carrying fruit had turned over.',
      'S:NP[A truck] ADJCL[PART[V[carrying] O:NP[fruit]]] V:過去完了[had turned over]].',
      'S:NP[A truck PART[V[carrying] O:NP[fruit]]] V[had turned over].',
    ],
    [
      '関係詞に品詞の札を付ける',
      'We went to Kyoto, where we stayed for three days.',
      'S:NP[We] V:過去[went] M:PP:場所[to Kyoto], M:ADJCL[rel[where] S:NP[we] V:過去[stayed] M:PP:期間[for three days]]].',
      'S:NP[We] V:過去[went] M:PP:場所[to Kyoto, ADJCL[M:ADVP:場所[where] S:NP[we] V:過去[stayed] M:PP:時[for three days]]].',
    ],
    [
      '並んだ前置詞句を別々に書く',
      'The song is popular not only in Japan but also in Korea.',
      'S:NP[The song] V[is] C:ADJP[popular] J[not only] M:PP:場所[in Japan] J[but also] M:PP:場所[in Korea].',
      'S:NP[The song] V[is] C:ADJP[popular] M:PP:場所[J[not only] PP[in Japan] J[but also] PP[in Korea]].',
    ],
    [
      'for 〜 を不定詞句の外に置く',
      'The box is too heavy for me to carry.',
      'S:NP[The box] V[is] C:ADJP[too heavy] M:INF:意味上の主語[for me] M:INF:程度[V[to carry]].',
      'S:NP[The box] V[is] C:ADJP[too heavy] M:INF:程度[M:PP:意味上の主語[for me] V@box[to carry]].',
    ],
    [
      '本当の主語を修飾語とみなす',
      'It took me two hours to finish the report.',
      'S:NP[It] V:過去[took] O:NP[me] O:NP[two hours] M:INF:目的[V[to finish] O:NP[the report]].',
      'S:NP[It] V:過去[took] O:NP[me] O:NP[two hours] S:INF[V[to finish] O:NP[the report]].',
    ],
    [
      'S と be が省かれた節を、副詞句とみなす',
      'They held the festival as planned.',
      'S:NP[They] V:過去[held] O:NP[the festival] M:ADVP:様態[as planned].',
      'S:NP[They] V:過去[held] O:NP[the festival] M:ADVCL:様態[J[as] V[planned]].',
    ],
    [
      '助動詞と動詞のあいだの副詞を、外に出す',
      'The bus had already left when I arrived.',
      'S:NP[The bus] V[had] M:ADVP:時[already] V[left] M:ADVCL:時[when S:NP[I] V:過去[arrived]].',
      'S:NP[The bus] V[had already left] M:ADVCL:時[J[when] S:NP[I] V:過去[arrived]].',
    ],
    [
      '文が 1 つなのに、主節で包む',
      'If I had time, I would join you.',
      'M:ADVCL:条件[J[If] S:NP[I] V:過去[had] O:NP[time]], MAIN[S:NP[I] V[would join] O:NP[you]].',
      'M:ADVCL:条件[J[If] S:NP[I] V:過去[had] O:NP[time]], S:NP[I] V[would join] O:NP[you].',
    ],
    [
      '名詞句の中に、節をじかに書く',
      'The letter she sent me was long.',
      'S:NP[The letter S:NP[she] V:過去[sent] O:NP[me]] V[was] C:ADJP[long].',
      'S:NP[The letter ADJCL[S:NP[she] V:過去[sent] O:NP[me]]] V[was] C:ADJP[long].',
    ],
    [
      'be の後ろを O とみなす',
      'My father is a doctor.',
      'S:NP[My father] V[is] O:NP[a doctor].',
      'S:NP[My father] V[is] C:NP[a doctor].',
    ],
  ])('%s', (_, sentence, given, expected) => {
    expect(shape(sentence, given)).toBe(expected)
  })
})

describe('行の読み方', () => {
  const sentence = 'I don’t know.'
  const structure = 'S:NP[I] V[do n’t know].'
  const words = 'I pron 私は\ndo aux 〜し\nn’t adv ない\nknow v 知ってい'

  it('見出し、記号、空行、行の分かれた構造を受け止める', () => {
    const { readings, issues } = read(
      sentence,
      `# 構造\n\`\`\`\nS:NP[I]\nV[do n’t know].\n\`\`\`\n\n- ${words.replaceAll('\n', '\n- ')}`,
    )
    expect(issues).toEqual([])
    expect(readings[0]?.brackets).toHaveLength(2)
    expect(readings[0]?.words.map((w) => w.gloss)).toEqual(['私は', '〜し', 'ない', '知ってい'])
  })

  it('分けた語をつないで書いた行と、2 語をまとめた行を受け止める', () => {
    const { readings } = read(
      sentence,
      `${structure}\nI pron 私は\ndon’t aux 〜しない\nknow v 知る`,
    )
    expect(readings[0]?.words.map((w) => [w.i, w.pos, w.gloss])).toEqual([
      [0, '代名詞', '私は'],
      [1, '助動詞', '〜しない'],
      [2, '副詞', '〜しない'],
      [3, '動詞', '知る'],
    ])
    const both = read(
      'She speaks not only English but also French.',
      'S:NP[She] V:現在[speaks] O:NP[J[not only] NP[English] J[but also] NP[French]].\nShe pron 彼女は\nspeaks v 話す\nnot only conj 〜だけでなく\nEnglish n 英語',
    )
    expect(both.readings[0]?.words.map((w) => w.gloss)).toEqual([
      '彼女は',
      '話す',
      '〜だけでなく',
      '〜だけでなく',
      '英語',
    ])
  })

  it.each([
    ['〜したことがありますか', '〜したことがあるか'],
    ['そのままにする、放置する', 'そのままにする'],
    ['持ち上げる(重いものを)', '持ち上げる'],
    ['どうしても我慢できなくなってしまう', 'どうしても我慢でき…'],
  ])('長すぎる意味「%s」を短くする', (gloss, short) => {
    const { readings } = read(sentence, `${structure}\nI pron ${gloss}`)
    expect(readings[0]?.words[0]?.gloss).toBe(short)
  })

  it('英文でないときの行を読む', () => {
    expect(read('Asdf qwer.', '! not_english').refused).toBe('not_english')
  })

  it('括弧が閉じていなければ、終わったときに知らせる', () => {
    const { issues } = read(sentence, 'S:NP[I] V[do n’t')
    expect(issues.map((i) => i.check)).toEqual([2])
  })
})

describe('読み 2', () => {
  const sentence = 'I saw the man with a telescope.'
  const entry = entries.find((e) => e.id === 'telescope')
  const good = entry ? writeAnswer(entry.tokens, entry) : ''

  it('全部そろって検査に通ってから、まとめて出す', () => {
    const reader = new SketchReader(tokenize(sentence))
    const lines = good.split('\n')
    const early = lines.flatMap((l) => reader.push(l))
    expect(early.every((e) => !('reading' in e) || e.reading === 0)).toBe(true)
    const late = reader.finish()
    expect(late.map((e) => e.type).slice(0, 3)).toEqual(['why', 'reading', 'bracket'])
    expect(reader.readings).toHaveLength(2)
  })

  it.each([
    ['検査に落ちた', good.replace('O:NP[the man PP[with a telescope]]', 'O:NP[the man]')],
    ['読み 1 と同じ', good.replace(/(=\n).*\n.*\n/, `$1${good.split('\n')[0]}\n`)],
    ['理由がない', good.replace(/\?.*$/, '')],
  ])('%sなら、読み 1 だけを残す', (_, text) => {
    const reader = read(sentence, text)
    expect(reader.readings).toHaveLength(1)
    expect(reader.why).toBeNull()
    const { tokens, readings, issues } = reader
    expect(issues).toEqual([])
    expect(checkAnalysis({ version: '', tokens: [...tokens], readings, why: null })).toEqual([])
  })
})
