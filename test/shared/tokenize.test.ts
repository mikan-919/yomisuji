import { describe, expect, it } from 'vitest'
import {
  countWords,
  inputProblem,
  isPunct,
  joinTokens,
  normalizeText,
  splitSentences,
  tokenize,
} from '../../src/shared/tokenize'

/** 元の文と、分けたあとの語。語は空白で区切って書く */
const SENTENCES: [string, string][] = [
  // 縮約形
  ['Don’t touch it.', 'Do n’t touch it .'],
  ["I don't know what you're talking about.", "I do n't know what you 're talking about ."],
  ["We can't go, and they won't come.", "We ca n't go , and they wo n't come ."],
  ["It's Ken's bike, isn't it?", "It 's Ken 's bike , is n't it ?"],
  ["I'd've told you if I'd known.", "I 'd 've told you if I 'd known ."],
  ["You shouldn't've done that.", "You should n't 've done that ."],
  ["Let's go home.", "Let 's go home ."],
  ["She'll be here by 5 o'clock.", "She 'll be here by 5 o'clock ."],
  ["I'm sure he's finished.", "I 'm sure he 's finished ."],
  ['You cannot be too careful.', 'You cannot be too careful .'],
  ["I'm gonna miss you.", "I 'm gonna miss you ."],
  ["Who's there?", "Who 's there ?"],
  ["The students' books are new.", "The students' books are new ."],
  ["We were just talkin' about you.", "We were just talkin' about you ."],
  ["Tell 'em I said hi.", "Tell 'em I said hi ."],
  ["I grew up in the '90s.", "I grew up in the '90s ."],
  ["He loves rock 'n' roll.", "He loves rock 'n' roll ."],
  ["O'Brien ate the dog's food.", "O'Brien ate the dog 's food ."],
  // 略語
  ['Mr. Smith met Dr. Lee at 5 p.m.', 'Mr. Smith met Dr. Lee at 5 p.m.'],
  ['The U.S. economy grew by 3.5% last year.', 'The U.S. economy grew by 3.5% last year .'],
  ['J. K. Rowling wrote it.', 'J. K. Rowling wrote it .'],
  ['Bring pens, paper, etc.', 'Bring pens , paper , etc.'],
  ['See Fig. 3 on p. 12.', 'See Fig. 3 on p. 12 .'],
  ['Smith et al. found the answer.', 'Smith et al. found the answer .'],
  ['She has a Ph.D. in physics.', 'She has a Ph.D. in physics .'],
  ['Is it No. 1?', 'Is it No. 1 ?'],
  ['He lives on Baker St. in London.', 'He lives on Baker St. in London .'],
  ['Many animals, e.g. dogs, are smart.', 'Many animals , e.g. dogs , are smart .'],
  // 引用符とかっこ
  ['“I’m tired,” she said.', '“ I ’m tired , ” she said .'],
  ['"Are you OK?" he asked.', '" Are you OK ? " he asked .'],
  ["He said, 'I like cats.'", "He said , ' I like cats . '"],
  ['She called it ‘the best day’ ever.', 'She called it ‘ the best day ’ ever .'],
  ['He read “The Old Man and the Sea” twice.', 'He read “ The Old Man and the Sea ” twice .'],
  ['The word (a noun) is rare.', 'The word ( a noun ) is rare .'],
  ['“Stop!” he shouted.', '“ Stop ! ” he shouted .'],
  ['She asked, "Didn\'t you see it?"', 'She asked , " Did n\'t you see it ? "'],
  // ハイフンとダッシュ
  ['He is a well-known writer.', 'He is a well-known writer .'],
  ['My ten-year-old son can swim.', 'My ten-year-old son can swim .'],
  ['The answer—if there is one—is hard.', 'The answer — if there is one — is hard .'],
  ['The answer -- I think -- is no.', 'The answer -- I think -- is no .'],
  ['It lasted from 1990–2000.', 'It lasted from 1990–2000 .'],
  ['A state-of-the-art, low-cost phone arrived.', 'A state-of-the-art , low-cost phone arrived .'],
  ['Her mother-in-law’s car broke down.', 'Her mother-in-law ’s car broke down .'],
  // 数字と記号
  ['It costs $1,299.99, or about €1,100.', 'It costs $1,299.99 , or about €1,100 .'],
  ['The train leaves at 10:30.', 'The train leaves at 10:30 .'],
  ['He came in 3rd on 12/25/2026.', 'He came in 3rd on 12/25/2026 .'],
  ['AT&T sells phones and/or plans.', 'AT&T sells phones and/or plans .'],
  ['Visit https://example.com/a?b=1.', 'Visit https://example.com/a?b=1 .'],
  ['Write to info@example.com, please.', 'Write to info@example.com , please .'],
  ['Well... I think so!', 'Well ... I think so !'],
  ['What?! You ate it…', 'What ?! You ate it …'],
  ['Cats & dogs are friends.', 'Cats & dogs are friends .'],
  ['The café’s naïve owner smiled.', 'The café ’s naïve owner smiled .'],
]

describe('語に分ける', () => {
  it('50 文以上ある', () => expect(SENTENCES.length).toBeGreaterThanOrEqual(50))

  it.each(SENTENCES)('%s', (sentence, expected) => {
    const tokens = tokenize(sentence)
    expect(tokens.map((t) => t.text).join(' ')).toBe(expected)
    expect(joinTokens(tokens)).toBe(sentence)
    expect(tokens.map((t) => t.i)).toEqual(tokens.map((_, i) => i))
  })

  it('句読点を見分ける', () => {
    const puncts = tokenize('“Well,” he said—quietly… ‘No!’ (100% & $5)').filter(isPunct)
    expect(puncts.map((t) => t.text).join(' ')).toBe('“ , ” — … ‘ ! ’ ( )')
    for (const t of ['n’t', '’s', '&', '50%', 'I']) expect(isPunct(t)).toBe(false)
  })

  it('全角の英数字と空白をそろえる', () => {
    expect(normalizeText('　Ｉ　ｈａｖｅ  ３　ｃａｔｓ．\n')).toBe('I have 3 cats.')
  })

  it('語の数には句読点を入れず、縮約形は 2 語と数える', () => {
    expect(countWords(tokenize('Yes, I don’t.'))).toBe(4)
  })
})

describe('文に分ける', () => {
  const cases: [string, string[]][] = [
    ['He came. She left.', ['He came.', 'She left.']],
    ['Mr. Smith met Dr. Lee. They talked.', ['Mr. Smith met Dr. Lee.', 'They talked.']],
    ['He left at 5 p.m. She stayed.', ['He left at 5 p.m.', 'She stayed.']],
    ['The U.S. Army came. We ran.', ['The U.S. Army came.', 'We ran.']],
    ['It rose by 3.5 percent. Why?', ['It rose by 3.5 percent.', 'Why?']],
    ['“Are you OK?” she asked.', ['“Are you OK?” she asked.']],
    ['“Stop!” He ran away.', ['“Stop!”', 'He ran away.']],
    ['“Go home. It’s late,” he said.', ['“Go home. It’s late,” he said.']],
    [
      'He said, “Go home. It’s late.” Then he left.',
      ['He said, “Go home. It’s late.”', 'Then he left.'],
    ],
    ['Really?! I didn’t know… But thanks.', ['Really?!', 'I didn’t know…', 'But thanks.']],
    ['This line\nis broken. This is not.', ['This line is broken.', 'This is not.']],
    ['A title\n\nThe first sentence.', ['A title', 'The first sentence.']],
    ['See p. 12. It helps.', ['See p. 12.', 'It helps.']],
    ['J. K. Rowling wrote it. I read it.', ['J. K. Rowling wrote it.', 'I read it.']],
    ['It was I. He knew.', ['It was I.', 'He knew.']],
    ['Just one sentence', ['Just one sentence']],
    ['', []],
  ]
  it.each(cases)('%s', (text, expected) => expect(splitSentences(text)).toEqual(expected))
})

describe('入力の確かめ', () => {
  it('英文でないもの、長すぎるもの、空のものを断る', () => {
    expect(inputProblem('')).toBe('empty')
    expect(inputProblem(' … ')).toBe('empty')
    expect(inputProblem('これは英文ではありません。')).toBe('not_english')
    expect(inputProblem('私は apple を食べる')).toBe('not_english')
    expect(inputProblem('123 456')).toBe('not_english')
    expect(inputProblem('Привет, как дела?')).toBe('not_english')
    expect(inputProblem(`${'very '.repeat(61)}long`)).toBe('too_long')
  })
  it('英文なら通す', () => {
    expect(inputProblem('The café’s naïve owner smiled at 10:30.')).toBeNull()
    expect(inputProblem('He said “ありがとう” to me with a smile.')).toBeNull()
    expect(inputProblem(`${'very '.repeat(59)}long`)).toBeNull()
  })
})
