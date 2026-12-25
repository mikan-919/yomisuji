/** 言語モデルへの指示。用語と規則は、すべて grammar.ts から入れる */
import forms from '../../data/forms.txt'
import exampleNotes from '../../data/notes.txt'
import patterns from '../../data/patterns.txt'
import shotNotes from '../../data/shot-notes.txt'
import shots from '../../data/shots.txt'
import { type Entry, readCorpus } from '../shared/corpus'
import { spacedText } from '../shared/format'
import {
  FUNC_RULES,
  FUNCS,
  KINDS,
  POS,
  ROLES,
  RULES,
  SECOND_READING_RULE,
  SENSES,
} from '../shared/grammar'
import { NOTE_MAX, noteTargets, readNotes } from '../shared/notes'
import { writeAnswer, writeSketch } from '../shared/sketch'
import { joinTokens } from '../shared/tokenize'
import type { Analysis, Issue, Token } from '../shared/types'
import type { Message } from './ask'

const list = (items: readonly string[]): string => items.map((s) => `- ${s}`).join('\n')
const code = (x: { code: string; label: string }): string => `${x.code} ${x.label}`

const FORMAT = `# 返す形

1 行目は構造。英文をはじめから終わりまで 1 回だけ写しながら、まとまりを「札[語句]」で囲む。中に S や V があるまとまりは、その中も同じように囲む。語は英文のとおりに写し、足さない、抜かさない、順番を変えない。

札は「役割:種類」と書く。
- S、O、C は「S:NP」のように書く。
- M には、意味を下の言葉から 1 つ選んで付ける。「M:PP:場所」。
- 動詞のまとまりは V とだけ書く。動詞が 1 語なら時制を付けて「V:現在」「V:過去」とする。
- つなぎの語は J とだけ書く。
- 名詞を後ろから説明する句や節は、その名詞の括弧の中に入れて、役割を書かずに種類だけを書く。NP[the book PP[on the desk]]
- 節(NCL ADJCL ADVCL)と INF・GER・PART・PCON の中は、必ず S・V・O・C・M・J に分ける。the mountain PART[V[covered] M:PP:手段[with snow]]

2 行目からは語。品詞の略号は、この行だけに使う。句読点のほかの全部の語を、左から順に 1 行に 1 語ずつ「語 品詞 意味」と書く。意味は、この文での意味を 10 字以内の日本語で書く。冠詞や前置詞にも付ける。
熟語があれば、最後に「idiom 最初の語..最後の語 意味」と書く。

${SECOND_READING_RULE}出すときは、「=」だけの行のあとに、読み 2 の構造の行と、意味が変わる語の行、「? 読みが分かれる理由」の行を書く。

見出しや説明は書かない。英文でなければ「! not_english」とだけ書く。文法の間違いがある英文は、直さずにそのまま解析する。`

/** 役割と種類で同じ略号を使うもの(V と J)は、種類の表から省く */
const TABLES = `# 札に使う言葉

役割: ${ROLES.map((r) => `${r.code} ${r.name}`).join('、')}
種類:
${list(
  KINDS.filter((k) => !ROLES.some((r) => r.code === k.code)).map((k) => `${code(k)}: ${k.how}`),
)}
意味: ${SENSES.map((s) => `${s.label}(${s.ask})`).join('、')}
品詞: ${POS.map((p) => `${code(p)}${'how' in p ? `(${p.how})` : ''}`).join('、')}`

const GRAMMAR = `# 括弧の付け方

${RULES.map((r, n) => `${n + 1}. ${r.text}\n${r.details.map((d) => `   - ${d}`).join('\n')}`).join('\n')}

# 働きの見分け方

${list(FUNC_RULES.map((r) => `${r.form}: ${r.how}。${r.example}`))}`

/** 手本。全部の行を会話の形で見せる文と、構造の行だけを見せる文 */
export const SHOTS = readCorpus(shots)
const TALK = ['letter', 'turn-off', 'rain', 'telescope']
const FORMS = [
  ...[patterns, forms].flatMap(readCorpus),
  ...SHOTS.filter((e) => !TALK.includes(e.id)),
]

const EXAMPLES = `# 構造の行の例

${FORMS.flatMap((e) => e.readings.slice(0, 1).map((r) => writeSketch(e.tokens, r))).join('\n')}`

/** 構造を返させる指示 */
export const STRUCTURE_PROMPT = [
  '英文 1 つの構造を、日本の学校文法で解析する。',
  FORMAT,
  TABLES,
  GRAMMAR,
  EXAMPLES,
].join('\n\n')

/** 縮約形は「do n’t」のように分けて渡す */
export const structureInput = (tokens: readonly Token[]): string => `英文: ${spacedText(tokens)}`

const asTurns = (e: Entry): Message[] => [
  { role: 'user', content: structureInput(e.tokens) },
  { role: 'assistant', content: writeAnswer(e.tokens, e) },
]

/** モデルに送る会話。検査に落ちた答えがあれば、それを見せて、間違いを直させる */
export function structureMessages(
  tokens: readonly Token[],
  failed?: { answer: string; issues: readonly Issue[] },
): Message[] {
  const start: Message[] = [
    { role: 'system', content: STRUCTURE_PROMPT },
    ...SHOTS.filter((e) => TALK.includes(e.id)).flatMap(asTurns),
    { role: 'user', content: structureInput(tokens) },
  ]
  if (!failed) return start
  const problems = [...new Set(failed.issues.map((i) => i.message))].slice(0, 5)
  return [
    ...start,
    { role: 'assistant', content: failed.answer },
    {
      role: 'user',
      content: `この答えには間違いがある。直して、1 行目から全部書き直す。\n${list(problems)}`,
    },
  ]
}

// ---------------------------------------------------------------------------
// 解説
// ---------------------------------------------------------------------------

/** 解説を書く対象を並べたもの */
export const notesInput = (analysis: Analysis): string =>
  `英文: ${joinTokens(analysis.tokens)}
${analysis.why ? `読みが分かれる理由: ${analysis.why}\n` : ''}
${noteTargets(analysis)
  .map((t) => `${t.key} ${t.text} = ${t.fixed}`)
  .join('\n')}`

const NOTES = new Map([...readNotes(shotNotes), ...readNotes(exampleNotes)])

/** 解説の手本。典型構文の意味は、例文に書いてあるものを答えに移す */
function noteExample(id: string): string {
  const e = [patterns, shots].flatMap(readCorpus).find((x) => x.id === id)
  const answer = NOTES.get(id)
  if (!e || !answer) return ''
  const hits = e.readings[0]?.hits ?? []
  const readings = e.readings.map((r) => ({
    ...r,
    hits: r.hits.map((h) => ({ ...h, meaning: '' })),
  }))
  return [
    notesInput({ version: '', tokens: e.tokens, readings, why: e.why }),
    '',
    '答え:',
    ...Object.entries(answer.notes).map(([key, text]) => `${key} ${text}`),
    ...hits.map((h, n) => `p${n + 1} ${h.meaning}`),
    `T ${answer.translation}`,
  ].join('\n')
}

const labels = (items: readonly { label: string }[]): string => items.map((x) => x.label).join('、')

/** 解説を書かせる指示 */
export const NOTES_PROMPT = `英文 1 つと、その解析結果を渡す。単語は調べたのに文の組み立てが分からない日本の読者に向けて、そう読む理由を 1 行に 1 つずつ書く。

# 返す形

b3 その括弧を、そう読む理由
w3 その語の、この文での働き
p1 その構文を当てはめて、この文の言葉で読んだ意味
T 全文の訳

- 渡した番号を全部、渡した順に 1 行ずつ書く。最後に T の行を 1 つ書く。前置きや見出しは書かない。
- 1 行は ${NOTE_MAX} 字以内。「です」「ます」を使わずに言い切る。
- 「=」の右の内容(役割・種類・かかり先・意味)は、画面にもう出ている。同じことを書かずに、その先を書く。
- b には、そう読める手がかり(前後の語の形、並び順、意味のつながり)を書く。前置詞句では、ほかの語ではなくその語にかかる理由を書く。
- w には、この文での使い方(もとの形、組になる語、熟語、なぜその形か)を書く。
- p には、説明ではなく、この文に合わせた日本語の訳を書く。
- 解析結果と食い違うことは書かない。
- 訳は、自然な日本語で書く。

文法の用語は、次の言葉だけを使う: ${labels(KINDS)}、${labels(FUNCS)}、${labels(POS)}、${ROLES.map((r) => r.name).join('、')}、第 1〜5 文型

# 例

${['gate', 'P07'].map(noteExample).join('\n\n')}`
