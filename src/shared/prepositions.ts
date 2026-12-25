/** 前置詞の表。前置詞句が、前置詞で始まっているかを調べるのに使う */

/** 1 語で前置詞になる語。than と as は、後ろに動詞がなければ前置詞とみなす */
const PREPOSITIONS = new Set(
  (
    'aboard about above across after against along alongside amid among amongst around as at ' +
    'before behind below beneath beside besides between beyond but by circa concerning considering ' +
    'depending despite down during except excepting excluding following for from given in including ' +
    'inside into like minus near nearer nearest notwithstanding of off on onto opposite out outside ' +
    'over past per plus regarding round save since than through throughout till to toward towards ' +
    'under underneath unlike until unto up upon versus vs via with within without worth'
  ).split(' '),
)
/** 2 語以上で 1 つの前置詞になるものの、最初の語(because of、according to) */
const PREPOSITION_STARTS = new Set(
  (
    'according ahead apart because contrary due instead next owing prior rather regardless such ' +
    'thanks together along close relative subsequent irrespective courtesy'
  ).split(' '),
)

/** 並んだ前置詞句の前に付くつなぎ(both in Tokyo and in Osaka) */
const PAIR_STARTS = new Set(['both', 'either', 'neither', 'not', 'only'])

/** 小文字にした語の並びが、前置詞で始まっているか */
export function startsWithPreposition(keys: readonly string[]): boolean {
  const [head, next] = keys.slice(keys.findIndex((key) => !PAIR_STARTS.has(key)))
  if (head === undefined || next === undefined) return false
  return PREPOSITIONS.has(head) || (PREPOSITION_STARTS.has(head) && PREPOSITIONS.has(next))
}
