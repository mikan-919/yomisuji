/** 言語モデルへの指示。用語と規則は、すべて grammar.ts から作る */
import shotNotes from '../../data/shot-notes.txt'
import shots from '../../data/shots.txt'
import { readCorpus } from '../shared/corpus'
import { spacedText, writeAnalysis } from '../shared/format'
import {
  FUNC_RULES,
  FUNCS,
  KINDS,
  LINK_TYPES,
  PATTERNS,
  POS,
  ROLES,
  RULES,
  SECOND_READING_RULE,
  SENSES,
  SENTENCE_PATTERNS,
  TARGET_RULES,
  TENSES,
} from '../shared/grammar'
import { NOTE_MAX, noteTargets, readNotes } from '../shared/notes'
import { joinTokens } from '../shared/tokenize'
import type { Analysis, Issue, Token } from '../shared/types'

const list = (items: readonly string[]): string => items.map((s) => `- ${s}`).join('\n')
const code = (x: { code: string; label: string }): string => `${x.code} ${x.label}`

/** 役割と種類で同じ略号を使うもの(V と J)は、種類の表から省く */
const KINDS_TO_SHOW = KINDS.filter((k) => !ROLES.some((r) => r.code === k.code))

const FORMAT = `# 返す形

英文の語を角かっこで囲み、前に札を付ける。語は英文のとおりに写し、足したり直したりしない。

1. 構造の行
   - 1 行目に、いちばん外側の段を書く。英文の全部の語を左から順に写し、括弧に分ける。
   - 2 行目からは、中にも括弧がある括弧を、外側のものから順に 1 行に 1 つずつ開く。その括弧の語を全部もう一度写し、中の段の札を付ける。
2. 語の行。句読点のほかの全部の語を、左から順に「語 品詞 意味」と書く。
   - 意味は、この文での意味を 10 字以内の日本語で書く。冠詞や前置詞にも付ける。
   - 名詞句などの中にある形容詞と副詞には、後ろに「 >かかる語」を付ける。
3. 典型構文の行。下の表に当てはまるものだけを「番号 最初の語..最後の語 この文での意味」と書く。熟語は番号のかわりに idiom と書く。なければ何も書かない。

札は「役割:種類:意味>かかり先」の順に書き、いらないものは省く。
- 動詞のまとまりは「V:文型:時制」。to 不定詞や -ing のように時制がなければ「V:文型」。目的語が括弧の外にあれば「V:3:現在@目的語」。
- つなぎは「J」だけ。主節は「MAIN」だけ。
- 前置詞句・副詞句・不定詞句の M には、必ず「>かかる語」を付ける。文全体にかかるときは「>main」。
- 副詞的なら、意味を下の言葉から選んで付ける。
- 働き(n adj adv)は、役割から決まるので省く。C の不定詞句が名詞的なとき(My dream is to 〜)だけ「C:INF:n」と書く。
- 離れた語どうしの関係は、両方の札か語の後ろに同じ印を付ける。
${LINK_TYPES.map((l) => `   - #${l.code} ${l.label}(${l.example}): ${l.how}`).join('\n')}

読みが 2 つあるときは、最初に「? 分かれる理由」を書き、読み 1 のあとに「=」だけの行を置いて、読み 2 の構造の行と、意味が変わる語の行だけを書く。${SECOND_READING_RULE}

英文でなければ「! not_english」とだけ書く。文法の間違いがある英文は、直さずにそのまま解析する。`

const TABLES = `# 札に使う言葉

役割: ${ROLES.map((r) => `${r.code} ${r.name}`).join('、')}
種類:
${list(KINDS_TO_SHOW.map((k) => `${code(k)}: ${k.how}`))}
働き: ${FUNCS.map(code).join('、')}
意味: ${SENSES.map((s) => `${s.label}(${s.ask})`).join('、')}
時制: ${TENSES.map((t) => t.label).join('、')}。受動態は後ろに「・受動態」を付ける(過去・受動態)。時制がなければ「受動態」
文型: ${SENTENCE_PATTERNS.map((p) => `${p.n} ${p.form}`).join('、')}。受動態は、能動態に戻したときの番号
品詞: ${POS.map((p) => `${code(p)}${'how' in p ? `(${p.how})` : ''}`).join('、')}`

const GRAMMAR = `# 括弧の付け方

${RULES.map((r, n) => `${n + 1}. ${r.text}\n${r.details.map((d) => `   - ${d}`).join('\n')}`).join('\n')}

# 働きの決め方

${list(FUNC_RULES.map((r) => `${r.form}: ${r.how}。${r.example}`))}

# かかり先の決め方

${list(TARGET_RULES)}`

const PATTERN_TABLE = `# 典型構文

${PATTERNS.map((p) => `${p.id} ${p.form}: ${p.meaning}。${p.spot}。`).join('\n')}
24 個にない構文には、近い番号を付けない。`

/** 手本。英文と、返す行 */
export const SHOTS = readCorpus(shots)

const EXAMPLES = `# 例

${SHOTS.map(
  (e) => `英文: ${spacedText(e.tokens)}\n${writeAnalysis(e.tokens, e, { style: 'levels' })}`,
).join('\n\n')}`

/** 構造を返させる指示 */
export const STRUCTURE_PROMPT = [
  '英文 1 つの構造を、日本の学校文法で解析する。返すのは下の形の行だけで、前置きや説明は書かない。',
  FORMAT,
  TABLES,
  GRAMMAR,
  PATTERN_TABLE,
  EXAMPLES,
].join('\n\n')

/** 縮約形は「do n’t」のように分けて渡す */
export const structureInput = (tokens: readonly Token[]): string => `英文: ${spacedText(tokens)}`

/** 検査で落ちたあとの、作り直しの指示。落ちた検査の番号と内容を添える */
export const retryInput = (tokens: readonly Token[], issues: readonly Issue[]): string => {
  const problems = [...new Set(issues.map((i) => `検査 ${i.check}: ${i.message}`))].slice(0, 5)
  return `${structureInput(tokens)}

前に作った解析は、次の検査で落ちた。同じ間違いをせずに、はじめから作り直す。
${list(problems)}`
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

const noteExample = SHOTS.find((e) => e.id === 'gate')
const noteAnswer = readNotes(shotNotes).get('gate')
const NOTE_EXAMPLE =
  noteExample && noteAnswer
    ? `${notesInput({ version: '', ...noteExample })}

答え:
${Object.entries(noteAnswer.notes)
  .map(([key, text]) => `${key} ${text}`)
  .join('\n')}
T ${noteAnswer.translation}`
    : ''

const labels = (items: readonly { label: string }[]): string => items.map((x) => x.label).join('、')

/** 解説を書かせる指示 */
export const NOTES_PROMPT = `英文 1 つと、その解析結果を渡す。単語は調べたのに文の組み立てが分からない日本の読者に向けて、そう読む理由を 1 行に 1 つずつ書く。

# 返す形

b3 その括弧を、そう読む理由
w3 その語の、この文での働き
T 全文の訳

- 渡した番号を全部、渡した順に 1 行ずつ書く。最後に T の行を 1 つ書く。前置きや見出しは書かない。
- 1 行は ${NOTE_MAX} 字以内。「です」「ます」を使わずに言い切る。
- 「=」の右の内容(役割・種類・かかり先・意味)は、画面にもう出ている。同じことを書かずに、その先を書く。
- b には、そう読める手がかり(前後の語の形、並び順、意味のつながり)を書く。前置詞句では、ほかの語ではなくその語にかかる理由を書く。
- w には、この文での使い方(もとの形、組になる語、熟語、なぜその形か)を書く。
- 解析結果と食い違うことは書かない。
- 訳は、自然な日本語で書く。

文法の用語は、次の言葉だけを使う: ${labels(KINDS)}、${labels(FUNCS)}、${labels(POS)}、${ROLES.map((r) => r.name).join('、')}、第 1〜5 文型

# 例

${NOTE_EXAMPLE}`

/** 採点用の正解を作る人に渡す説明。規則はモデルへの指示と同じものを使う */
export const ANNOTATION_GUIDE = `# 採点用の正解の書き方

英文 1 つの構造を、日本の学校文法で解析する。用語と規則は、下に書いてあるものだけを使う。

1 文を次の形で書く。

\`\`\`
## 番号
英文(渡されたとおり)

構造の行
典型構文の番号と範囲
\`\`\`

- 構造は、入れ子にして 1 行で書く。括弧の中に、そのまま内側の括弧を書く。
- 語の行(品詞と意味)は書かない。
- 典型構文の行は「P01 最初の語..最後の語 意味」の形で、当てはまるものを全部書く。なければ書かない。
- 読みが 2 つある文では、理由の行を最初に書き、読み 1、「=」だけの行、読み 2 の順に書く。読み 2 の構造は全部書く。

例:

\`\`\`
${SHOTS.map((e) => {
  const bare = e.readings.map((r) => ({ ...r, words: [] }))
  const body = writeAnalysis(e.tokens, { readings: bare, why: e.why }, { style: 'nested' })
  return `## ${e.id}\n${e.sentence}\n\n${body}`
}).join('\n\n')}
\`\`\`

下の「返す形」のうち、行を分けて開く書き方と語の行は、読み飛ばしてよい。札の書き方は同じ。

${[FORMAT, TABLES, GRAMMAR, PATTERN_TABLE].join('\n\n')}`
