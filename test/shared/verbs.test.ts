import { describe, expect, it } from 'vitest'
import { tokenize } from '../../src/shared/tokenize'
import { tenseOf } from '../../src/shared/verbs'

const tense = (text: string) => tenseOf(tokenize(text).map((t) => t.text))

describe('助動詞の並びから、時制と態を決める', () => {
  it.each([
    ['is playing', '現在進行'],
    ['was being repaired', '過去進行・受動態'],
    ['has never been', '現在完了'],
    ['has been repaired', '現在完了・受動態'],
    ['have been waiting', '現在完了進行'],
    ['had already left', '過去完了'],
    ['will have finished', '未来完了'],
    ['won’t go', '未来'],
    ['’ll be waiting', '未来進行'],
    ['is going to play', '未来'],
    ['is going', '現在進行'],
    ['can’t be seen', '助動詞つき・受動態'],
    ['must have been', '助動詞つき・完了'],
    ['had better go', '助動詞つき'],
    ['has to be done', '助動詞つき・受動態'],
    ['used to live', '助動詞つき'],
    ['’d like', '助動詞つき'],
    ['’d seen', '過去完了'],
    ['’s been working', '現在完了進行'],
    ['’s broken', '現在・受動態'],
    ['did not come', '過去'],
    ['does really look', '現在'],
    ['was', '過去'],
    ['’re not', '現在'],
    ['is looked after', '現在・受動態'],
  ])('%s は「%s」', (text, expected) => expect(tense(text)).toBe(expected))

  it.each([
    ['to be read', '受動態'],
    ['to have been', '完了'],
    ['having been told', '完了・受動態'],
    ['being repaired', '受動態'],
    ['to go', null],
    ['in order to win', null],
  ])('時制のない %s は「%s」', (text, expected) => expect(tense(text)).toBe(expected))

  it.each(['hit', 'plays', 'turned over', 'had', 'did', 'leaving'])(
    '%s は、形だけでは決めない',
    (text) => expect(tense(text)).toBeUndefined(),
  )
})
