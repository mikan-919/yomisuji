import { expect, it } from 'vitest'
import { columnsOf } from '../../src/client/diagram/layout'
import { tokenize } from '../../src/shared/tokenize'

/** 前の列と空白なしでつながる列には + を付ける */
const columns = (sentence: string): string[] =>
  columnsOf(tokenize(sentence)).map(
    ({ before, text, after, joined }) => (joined ? '+' : '') + before + text + after,
  )

it.each([
  ['“I’m afraid of dogs,” he said.', ['“I', '+’m', 'afraid', 'of', 'dogs,”', 'he', 'said.']],
  ['He (the boss) said, "No!"', ['He', '(the', 'boss)', 'said,', '"No!"']],
  ['"Stop!" he said. "Now."', ['"Stop!"', 'he', 'said.', '"Now."']],
  ["'Yes,' he said.", ["'Yes,'", 'he', 'said.']],
  ['“‘Yes,’ he said,” she recalled.', ['“‘Yes,’', 'he', 'said,”', 'she', 'recalled.']],
  ['It was late—too late.', ['It', 'was', 'late—', '+too', 'late.']],
  ['It was late — too late …', ['It', 'was', 'late —', 'too', 'late …']],
  ['She said (“Go!”).', ['She', 'said', '(“Go!”).']],
])('句読点を、となりの語に付ける: %s', (sentence, expected) => {
  expect(columns(sentence)).toEqual(expected)
})
