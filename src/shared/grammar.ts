/**
 * 文法の規則。画面の用語、言語モデルへの指示、検査、「このサイトの読み方」は、
 * すべてこのファイルから作る。言い方を変えるときは、ここだけを直す。
 *
 * 規則・表・典型構文のどれかを変えたら RULES_VERSION を上げる。
 * 古い版で作った解析は、次に開かれたときに作り直される(共有したものは残る)。
 */
export const RULES_VERSION = '1'

// ---------------------------------------------------------------------------
// 値の表。code は言語モデルが返す略号、label は画面に出す用語、
// easy は「やさしい言い方」、how は見分け方
// ---------------------------------------------------------------------------

/** 種類。中身の形 */
export const KINDS = [
  {
    code: 'NP',
    label: '名詞句',
    easy: '人・物・ことを表すまとまり',
    how: '名詞か代名詞が中心。1 語でもよい',
  },
  {
    code: 'ADJP',
    label: '形容詞句',
    easy: 'ようすや状態を表すまとまり',
    how: '形容詞が中心。1 語でもよい',
  },
  {
    code: 'ADVP',
    label: '副詞句',
    easy: 'いつ・どのように・どのくらいを足すまとまり',
    how: '副詞が中心。1 語でもよい',
  },
  {
    code: 'PP',
    label: '前置詞句',
    easy: '前置詞から名詞までのひとまとまり',
    how: '前置詞 + 名詞。動詞のない than 〜、as 〜 もこれ',
  },
  {
    code: 'INF',
    label: '不定詞句',
    easy: 'to + 動詞の原形で始まるまとまり',
    how: 'to + 動詞の原形。使役・知覚の動詞のあとでは、to のない原形',
  },
  {
    code: 'GER',
    label: '動名詞句',
    easy: '「〜すること」と読める -ing のまとまり',
    how: '名詞の働きをする -ing',
  },
  {
    code: 'PART',
    label: '分詞句',
    easy: '「〜している」「〜された」と名詞を説明するまとまり',
    how: '名詞の状態を表す現在分詞か過去分詞',
  },
  {
    code: 'PCON',
    label: '分詞構文',
    easy: '分詞で始まり、文に時・理由・結果などを足すまとまり',
    how: '文全体にかかる現在分詞か過去分詞',
  },
  {
    code: 'V',
    label: '動詞のまとまり',
    easy: '「〜する」「〜である」にあたる部分',
    how: '助動詞・be・have・not と動詞',
  },
  {
    code: 'MAIN',
    label: '主節',
    easy: 'それだけで 1 つの文になる部分',
    how: '文が並ぶときの、それぞれの文',
  },
  {
    code: 'NCL',
    label: '名詞節',
    easy: '主語と動詞を含み、全体で 1 つの名詞になるまとまり',
    how: 'S・O・C・同格になる節',
  },
  {
    code: 'ADJCL',
    label: '形容詞節',
    easy: '主語と動詞を含み、前の名詞を説明するまとまり',
    how: '名詞にかかる節(関係詞の節)',
  },
  {
    code: 'ADVCL',
    label: '副詞節',
    easy: '主語と動詞を含み、時・理由・条件などを足すまとまり',
    how: 'S・O・C にならず、名詞にもかからない節',
  },
  {
    code: 'J',
    label: 'つなぎ',
    easy: '語や文をつなぐ言葉',
    how: '接続詞など。強調構文の It is と that もこれ',
  },
] as const

/** 役割。文の骨組みでの位置 */
export const ROLES = [
  { code: 'S', label: 'S', name: '主語', easy: '「〜は」「〜が」にあたる部分' },
  { code: 'V', label: 'V', name: '動詞', easy: '「〜する」「〜である」にあたる部分' },
  { code: 'O', label: 'O', name: '目的語', easy: '「〜を」「〜に」にあたる部分' },
  { code: 'C', label: 'C', name: '補語', easy: 'S や O が何か、どんなようすかを言う部分' },
  { code: 'M', label: 'M', name: '修飾語', easy: '骨組みに情報を足す部分。なくても文は成り立つ' },
  { code: 'J', label: 'つなぎ', name: 'つなぎ', easy: '語や文をつなぐ部分' },
  { code: 'AP', label: '同格', name: '同格', easy: '前の名詞の中身を言いかえる部分' },
  { code: 'INS', label: '挿入', name: '挿入', easy: '文の途中や端に割り込む部分' },
] as const

/** 働き。ほかの語との関係 */
export const FUNCS = [
  { code: 'n', label: '名詞的', easy: '「何が」「何を」に答える', color: 'noun' },
  { code: 'adj', label: '形容詞的', easy: '「どんな」に答えて、名詞を説明する', color: 'adj' },
  {
    code: 'adv',
    label: '副詞的',
    easy: '「いつ・どこで・なぜ・どのように」に答えて、名詞以外を説明する',
    color: 'adv',
  },
] as const

/** 種類と働きを組み合わせたときの、やさしい言い方。ここにない組は種類の easy を使う */
export const EASY_COMBOS = [
  ['前置詞句', '副詞的', 'いつ・どこで・どうやってを足すまとまり'],
  ['前置詞句', '形容詞的', '「どんな」を足して名詞を説明するまとまり'],
  ['不定詞句', '名詞的', '「〜すること」と読めるまとまり'],
  ['不定詞句', '形容詞的', '「〜するための」「〜する」と名詞を説明するまとまり'],
  ['不定詞句', '副詞的', '「〜するために」「〜して」などを足すまとまり'],
  ['名詞句', '副詞的', '名詞の形で、いつ・どのくらいを足すまとまり'],
] as const

/** 副詞的なときの意味 */
export const SENSES = [
  { label: '時', ask: 'いつ' },
  { label: '場所', ask: 'どこで・どこへ・どこから' },
  { label: '頻度', ask: 'どのくらいの回数' },
  { label: '程度', ask: 'どのくらい' },
  { label: '様態', ask: 'どのように' },
  { label: '手段', ask: '何を使って' },
  { label: '付帯状況', ask: '何をしながら・どんな状態で' },
  { label: '相手', ask: '誰に・誰と' },
  { label: '動作主', ask: '受動態で、誰によって・何によって' },
  { label: '意味上の主語', ask: '不定詞の動作を、誰がするか' },
  { label: '対象', ask: '何に・何について・どの点で' },
  { label: '理由', ask: 'なぜ(〜なので)' },
  { label: '原因', ask: '何がその気持ちや出来事を起こしたか' },
  { label: '目的', ask: '何のために' },
  { label: '結果', ask: 'その結果どうなったか' },
  { label: '条件', ask: 'もしどうなら' },
  { label: '譲歩', ask: '〜だけれども・たとえ〜でも' },
  { label: '比較', ask: '何と比べて' },
  { label: '比例', ask: '何につれて' },
  { label: '判断', ask: '話し手がどう思っているか' },
  { label: '追加', ask: '〜もまた・そのうえ' },
  { label: '限定', ask: '〜だけ・〜さえ' },
] as const

/** 動詞のまとまりの時制。受動態なら、後ろに「・受動態」を付ける */
export const TENSES = [
  { label: '現在', example: 'plays / is' },
  { label: '過去', example: 'played / was' },
  { label: '未来', example: 'will play / is going to play' },
  { label: '現在進行', example: 'is playing' },
  { label: '過去進行', example: 'was playing' },
  { label: '未来進行', example: 'will be playing' },
  { label: '現在完了', example: 'has played' },
  { label: '過去完了', example: 'had played' },
  { label: '未来完了', example: 'will have played' },
  { label: '現在完了進行', example: 'has been playing' },
  { label: '過去完了進行', example: 'had been playing' },
  { label: '未来完了進行', example: 'will have been playing' },
  { label: '仮定法現在', example: 'I suggest that he play. の play' },
  { label: '仮定法過去', example: 'If I had time, I would go. の had と would go' },
  {
    label: '仮定法過去完了',
    example: 'If I had known, I would have gone. の had known と would have gone',
  },
  { label: '命令', example: "Play. / Let's play." },
  { label: '助動詞つき', example: 'can play / must play / have to play / used to play' },
  { label: '助動詞つき・進行', example: 'must be playing' },
  { label: '助動詞つき・完了', example: 'must have played' },
  { label: '進行', example: 'to be playing(時制のない形だけ)' },
  { label: '完了', example: 'to have played / having played(時制のない形だけ)' },
  { label: '完了進行', example: 'to have been playing(時制のない形だけ)' },
] as const

/** 受動態の書き方。時制のない形(to be played)は「受動態」だけを書く */
export const PASSIVE = '受動態'

/** 5 つの文型。受動態は、能動態に戻したときの文型で呼ぶ */
export const SENTENCE_PATTERNS = [
  { n: 1, form: 'S + V', easy: 'S は V する', o: 0, c: 0 },
  { n: 2, form: 'S + V + C', easy: 'S は C だ', o: 0, c: 1 },
  { n: 3, form: 'S + V + O', easy: 'S は O を V する', o: 1, c: 0 },
  { n: 4, form: 'S + V + O + O', easy: 'S は O に O を V する', o: 2, c: 0 },
  { n: 5, form: 'S + V + O + C', easy: 'S は O を C にする(C と思う)', o: 1, c: 1 },
] as const

/** 品詞 */
export const POS = [
  { code: 'n', label: '名詞' },
  { code: 'pron', label: '代名詞', how: 'my などの所有格もこれ' },
  { code: 'art', label: '冠詞' },
  { code: 'adj', label: '形容詞', how: 'this book の this、many もこれ' },
  { code: 'adv', label: '副詞', how: "not、n't、文頭の There もこれ" },
  { code: 'v', label: '動詞' },
  {
    code: 'aux',
    label: '助動詞',
    how: '進行形・受動態の be、完了形の have、疑問文・否定文の do もこれ',
  },
  { code: 'ving', label: '現在分詞' },
  { code: 'ved', label: '過去分詞' },
  { code: 'ger', label: '動名詞' },
  { code: 'to', label: '不定詞の to' },
  { code: 'prep', label: '前置詞' },
  { code: 'conj', label: '接続詞' },
  { code: 'rel', label: '関係詞' },
  { code: 'wh', label: '疑問詞' },
  { code: 'poss', label: '所有格の ’s' },
  { code: 'intj', label: '間投詞' },
] as const

/** 入れ子で表せない、離れた語どうしの関係 */
export const LINK_TYPES = [
  {
    code: 'verb',
    label: '離れた動詞',
    example: 'Did you see it?',
    how: 'Did と see を結び、合わせて 1 つの V とする。turn the light off の turn と off も同じ',
  },
  {
    code: 'it',
    label: '形式主語・形式目的語',
    example: 'It is important to sleep well.',
    how: 'It と、それが指す to sleep well を結ぶ',
  },
  {
    code: 'cleft',
    label: '強調構文の枠',
    example: 'It was Ken that broke the window.',
    how: 'It was と that を結び、残りの語に元の文の S・V・O を付ける',
  },
  {
    code: 'pair',
    label: '組になる語',
    example: 'The box was so heavy that I couldn’t lift it.',
    how: 'so と that を結ぶ。too と to、enough と to、not only と but also、the + 比較級どうし、no sooner と than も同じ',
  },
] as const

// ---------------------------------------------------------------------------
// 規則
// ---------------------------------------------------------------------------

/** 5 つの原則。番号の小さいほうを優先する */
export const PRINCIPLES = [
  {
    title: '文は一度しか書かない',
    text: '元の文を 1 回だけ表示し、構造はその下に重ねる。同じ語を 2 か所に出さない。',
  },
  {
    title: '語を残さない',
    text: '冠詞や前置詞も含めて、すべての語に意味と働きを付ける。',
  },
  {
    title: '働きを言い切る',
    text: '「前置詞句」のような名前で終わらせず、何にどうかかるかまで書く。',
  },
  {
    title: '分かれる読みは隠さない',
    text: '1 つに決まらない文は、分かれることとその理由を見せる。',
  },
  {
    title: '入れたらすぐ出る',
    text: '入力欄 1 つで始まり、設定も登録もない。時間がかかるものは、できた分から出す。',
  },
] as const

/** 原則どうしがぶつかる場面 */
export const PRINCIPLE_CONFLICTS = [
  {
    between: '1 と 2',
    scene: 'don’t は 1 語の中に 2 つの働きがある',
    decision: '表示は 1 語のまま、解説だけを 2 つに分ける',
  },
  {
    between: '2 と 5',
    scene: '全部の語の解説を作ると時間がかかる',
    decision: '解説は減らさず、括弧と意味を先に出す',
  },
  {
    between: '3 と 4',
    scene: 'I saw the man with a telescope. は 2 通りに読める',
    decision: '有力な読みを言い切って出し、もう 1 つは切り替えで見せる',
  },
] as const

/** 括弧の付け方。details は迷いやすいところの決まり */
export const RULES: readonly {
  text: string
  /** モデルが括弧を付けるときに守ること */
  details: readonly string[]
  /** できた括弧から、コードが決めること。モデルには伝えない */
  derived?: readonly string[]
}[] = [
  {
    text: 'いちばん外側の段は主節の骨組みで、すべての語がどれか 1 つの括弧に入る。',
    details: [
      'S・V・O・C・M・つなぎ・挿入を、文の左から順に並べる。句読点は、括弧に入れなくてよい。',
      'There is 〜 は、There を M の副詞句、be のあとの名詞句を S とし、第 1 文型とする。',
      '呼びかけ、Yes や Oh、付加疑問(, isn’t it?)、途中に割り込む I think などは「挿入」にする。',
      '前置詞句や節のすぐ前で、それを強めたり限ったりする副詞(right behind you の right、only when it rains の only)は、別の M の副詞句にする。',
    ],
  },
  {
    text: '従属節と、不定詞・動名詞・分詞のまとまりの中も、同じように骨組みをすべて括弧にする。主節と区別するため、S′ のように印を付ける。',
    details: [
      'to は V′ に入れる。in order to と so as to も同じ。to cook のように中身が動詞だけでも、V′ を付ける。',
      '1 語だけの括弧の中には、括弧を作らない。',
      '疑問詞と関係詞には、節の中での役割(S′・O′・C′・M′)を付ける。接続詞は「つなぎ」にする。',
      '動名詞や分詞の前にある意味上の主語(his smoking の his、The sun having set の The sun)は、S′ として中に入れる。不定詞の for 〜 も中に入れ、M の前置詞句にする。',
      '引用符の中の文は、名詞節として O にする。',
    ],
    derived: ['もう 1 つ内側の節やまとまりでは、S″ のように印を増やす。'],
  },
  {
    text: '名詞句の中は、後ろからかかる句や節だけを括弧にする。冠詞と形容詞は語のまま残す。',
    details: [
      'その括弧に役割は付けない。前の名詞の中身を言う that 節や名詞句だけは、役割を「同格」にする。',
      '前置詞句の中も同じ。前置詞の後ろが動名詞句か名詞節なら、それも役割のない括弧にする。',
      'with + O + C(with her eyes closed)だけは、前置詞句の中に O′ と C′ を作る。',
      '補語の形容詞の後ろに続く部分は、形容詞と分けて外側に M として置く。afraid / of dogs、glad / to see you、taller / than me、too tired / to cook、so heavy / that 〜 のように分ける。',
      'very tall や kind enough の副詞は、形容詞句の中に語のまま残す。a lot of、plenty of、a number of も形容詞と同じに扱い、後ろの名詞を中心にする。',
    ],
  },
  {
    text: '動詞のまとまりには助動詞・be・have・not を含め、時制と態を書く。has been repaired は「現在完了・受動態」。',
    details: [
      '助動詞と動詞のあいだにはさまった副詞も入れる(has never been)。動詞の前に置いただけの副詞(I still use it)は、別の M にする。',
      'be going to、be able to、have to、used to、had better、be about to、ought to は助動詞と同じに扱い、後ろの動詞までを 1 つの V にする。go shopping も 1 つの V にする。',
      '動詞と組になる副詞は V に入れる(get up、take off)。',
      '疑問文や倒置で助動詞が離れたとき、turn the light off のように副詞が離れたときは、V を 2 つに分ける。',
      'be + 過去分詞は、動作を受けていれば受動態の V にする。interested や tired のように状態を表す形容詞なら、V と C に分ける。',
      'want to do や begin to do は、V と、O の不定詞句に分ける。seem to do や happen to do は V と C の不定詞句、keep doing は V と C の分詞句に分ける。',
    ],
    derived: [
      '2 つに分けた V は「離れた動詞」で結び、文型と時制は、意味の中心になる動詞のほうにだけ書く。',
    ],
  },
  {
    text: '後ろに名詞が残っていない前置詞は、動詞のまとまりに入れる。the house I live in では、live in が V′ になる。',
    details: [
      '前置詞の後ろに名詞があるときは、熟語でも前置詞句にする。look after the baby は、look と after the baby に分ける。',
    ],
    derived: [
      '前置詞を入れた V は、目的語を取る動詞とみなす。目的語が括弧の外にあれば、その語を示す。',
    ],
  },
  {
    text: '並ぶ語句は、役割が同じなら 1 つの括弧に入れて中で分ける。He washed and dried the dishes. の V は 1 つ。',
    details: [
      '中で分けた括弧には、つなぎと V のほかは役割を付けない。',
      '主語が同じで、動詞ごとに O・C・M が違うときは、まとめずに同じ段へ並べる。He opened the door and left. は、S・V・O・つなぎ・V の順になる。',
      'both 〜 and、either 〜 or、not only 〜 but also、not 〜 but は、どちらの語も「つなぎ」の括弧にする。',
    ],
    derived: [
      '文型と時制は、外側の V にだけ書く。',
      'both と and のように 2 つでひと組の語は、「組になる語」で結ぶ。',
    ],
  },
  {
    text: 'He came and she left. のように文が並ぶときは、それぞれを主節の括弧にする。主節の括弧に役割は付けない。',
    details: [
      'つなぎの語は、主節の外に置く。主節の中の印は、S や V のままにする。',
      'The + 比較級, the + 比較級 は、前半を副詞節、後半を主節の骨組みとする。',
    ],
  },
  {
    text: '節の括弧には、先頭の接続詞・関係詞・疑問詞まで入れる。',
    details: [
      'as soon as、so that、as if、even if のように 2 語以上で 1 つの接続詞になるものは、1 つの「つなぎ」にする。',
      'in which のような前置詞 + 関係詞は、節の中の前置詞句にする。',
      'than や as の後ろに動詞があれば副詞節、なければ前置詞句とする。',
    ],
  },
  {
    text: '省略された語は書き足さない。「that が省略されている」と解説で書く。',
    details: ['when driving のように主語と be が省略されたものも、副詞節とする。'],
    derived: ['付加疑問の did のように、続きが省略された動詞には、文型を書かない。'],
  },
]

/** 働きの決め方 */
export const FUNC_RULES = [
  {
    form: '前置詞句',
    how: '名詞にかかれば形容詞的、動詞・形容詞・文全体にかかれば副詞的。補語になるときは形容詞的',
    example: 'the book on the desk は形容詞的で、book にかかる',
  },
  {
    form: 'be + 前置詞句',
    how: '場所を表せば第 1 文型で副詞的、状態を表せば第 2 文型で形容詞的',
    example: 'She is in the kitchen. は副詞的、She is in good health. は形容詞的',
  },
  {
    form: '動詞 + -ing',
    how: '名詞の働きなら動名詞、名詞の状態を表せば現在分詞、文全体にかかれば分詞構文',
    example:
      'My hobby is reading. は「趣味 = 読むこと」で動名詞、He is reading. は「彼 = 読んでいる状態」で現在分詞',
  },
  {
    form: 'to + 動詞',
    how: '名詞的・形容詞的・副詞的のどれか。副詞的なら目的・原因・結果・程度まで書く',
    example: 'He grew up to be a doctor. は副詞的で、結果',
  },
  {
    form: '節',
    how: 'S・O・C・同格になれば名詞節、名詞にかかれば形容詞節、それ以外は副詞節',
    example: 'I know that he left. の that 以下は名詞節で O',
  },
  {
    form: '受動態',
    how: '能動態に戻したときの文型で呼ぶ',
    example: 'I was given a book. は「第 4 文型の受動態」',
  },
  {
    form: 'O のあとの C',
    how: '名詞句なら名詞的。形容詞・分詞・不定詞・原形・前置詞句なら、O の状態や動作を表すので形容詞的で、O にかかる',
    example:
      'I want you to go. の to go は形容詞的で、you にかかる(参考書によっては名詞的用法と呼ぶ)',
  },
] as const

/** かかり先の決め方 */
export const TARGET_RULES = [
  '形容詞的と副詞的には、かかり先の語を必ず 1 つ付ける。名詞的には付けない。ただし同格には、中身を言いかえている名詞を付ける。',
  '句にかかるときは、その中心の語を選ぶ。名詞句なら中心の名詞、動詞のまとまりなら意味の中心になる動詞。並んだ語句の全体にかかるときは、最初の語を選ぶ。',
  '補語になる形容詞的なものは、説明している S か O にかかる。It is important to 〜 では It にかかる。to be happy のように、S にあたる語が文の中にないときは付けない。',
  '名詞のすぐ後ろの of 〜 は、その名詞にかかる形容詞的とする。take care of the baby の of the baby は care にかかる。',
  'そのほかの前置詞句・副詞句・不定詞句は、動詞・形容詞・副詞のうち、実際に説明している語にかかる。',
  '副詞節と分詞構文は、いちばん外側の段にあれば「主節」、ほかの節の中にあればその節の動詞にかかる。',
  '話し手の判断(Fortunately、In my opinion)と、前の文とのつながり(However、For example)は「主節」にかかる。前の文全体を受ける , which 〜 も「主節」にかかる。',
  'too 〜 to は too、so 〜 that は so、〜 enough to は enough、比較の than や as は比較されている形容詞か副詞にかかる。',
] as const

/** 読み 2 を出す条件 */
export const SECOND_READING_RULE =
  '2 通りの読みがどちらも自然なときだけ、読み 2 を出す。文法では可能でも、意味が不自然な読みは出さない。読みは多くて 2 つ。'

/** 9 つの検査。番号は 1 から */
export const CHECKS = [
  '語の番号が文の中に収まる。',
  '括弧どうしは入れ子か別々のどちらかで、交差しない。子は親の中に収まる。',
  '句読点以外の語は、いちばん外側の括弧のどれか 1 つに入り、意味を持つ。節や不定詞句などの中でも、内側の括弧のどれか 1 つに入る。',
  '種類・役割・働き・構文の番号が、表にある値だけである。',
  '前置詞句は前置詞で始まる 2 語以上で、働きは形容詞的か副詞的。',
  '形容詞的・副詞的なら、かかり先が自分の範囲の外にある。',
  '文型と、同じ段にある O と C の数が合う。受動態は O が 1 つ少なく、目的語が括弧の外にあればそれも数える。',
  '語の意味は 1〜10 字。',
  'つながりは 2 か所以上を結ぶ。',
] as const

// ---------------------------------------------------------------------------
// 典型構文
// ---------------------------------------------------------------------------

/**
 * form は形、gist は名前のように使う短い言葉、meaning は出す意味、spot は見分け方。
 * star は 10 月の試作からあるもの
 */
export const PATTERNS = [
  {
    id: 'P01',
    star: true,
    form: '主節 + カンマ + -ing',
    gist: '結果',
    meaning: '結果「そして〜する」。「〜しながら」とも読めるときは、別の読みに出す',
    spot: 'カンマのあとの -ing が、前の出来事から起きたことを続けて述べている',
    example: 'A storm hit the town, leaving many people without power.',
  },
  {
    id: 'P02',
    star: false,
    form: '文頭の分詞構文',
    gist: '時・理由・条件・譲歩',
    meaning: '時・理由・条件・譲歩のどれか',
    spot: '文が -ing か過去分詞で始まり、カンマのあとに S + V が続く。分詞の主語は、主節の S と同じ',
    example: 'Seeing the police, he ran away.',
  },
  {
    id: 'P03',
    star: false,
    form: 'with + O + 分詞・形容詞・副詞',
    gist: '付帯状況',
    meaning: '付帯状況「O が〜の状態で」',
    spot: 'with のあとの名詞と、その後ろの語のあいだに「O が〜している」「O が〜である」の関係がある。後ろが前置詞句のこともある',
    example: 'She was listening with her eyes closed.',
  },
  {
    id: 'P04',
    star: false,
    form: 'It is … to 〜 / that 〜',
    gist: '形式主語',
    meaning: '形式主語。it は後ろの部分を指す',
    spot: 'It に指すものがなく、後ろの to 以下か that 以下を It の位置に入れると意味が通る',
    example: 'It is important to sleep well.',
  },
  {
    id: 'P05',
    star: false,
    form: 'It is A that 〜',
    gist: '強調構文',
    meaning: '強調構文「〜なのは A だ」。it is と that を消しても文になる',
    spot: 'It is と that を消すと、残りの語だけで 1 つの文になる',
    example: 'It was Ken that broke the window.',
  },
  {
    id: 'P06',
    star: false,
    form: 'find / think / make + it … to 〜',
    gist: '形式目的語',
    meaning: '形式目的語。it は後ろの to 以下を指す',
    spot: '動詞のすぐ後ろの it に指すものがなく、C のあとに to 以下か that 以下が続く',
    example: 'I found it hard to wake up early.',
  },
  {
    id: 'P07',
    star: false,
    form: 'so … that 〜 / such … that 〜',
    gist: '結果・程度',
    meaning: '結果・程度「とても…なので〜」',
    spot: 'so のあとは形容詞か副詞、such のあとは名詞で、その後ろに that 節が続く',
    example: 'The box was so heavy that I couldn’t lift it.',
  },
  {
    id: 'P08',
    star: false,
    form: 'so that + S + can 〜',
    gist: '目的',
    meaning: '目的「〜できるように」',
    spot: 'so と that が隣り合っていて、that 節の中に can や will がある',
    example: 'Speak louder so that everyone can hear you.',
  },
  {
    id: 'P09',
    star: false,
    form: 'too … to 〜',
    gist: '程度',
    meaning: '「…すぎて〜できない」',
    spot: 'too + 形容詞・副詞のあとに to + 動詞の原形が続く。not がなくても「できない」と読む',
    example: 'I was too tired to cook.',
  },
  {
    id: 'P10',
    star: false,
    form: '… enough to 〜',
    gist: '程度',
    meaning: '「〜するほど…」',
    spot: '形容詞・副詞の後ろに enough があり、to + 動詞の原形が続く',
    example: 'He was kind enough to show me the way.',
  },
  {
    id: 'P11',
    star: false,
    form: 'The + 比較級, the + 比較級',
    gist: '比例',
    meaning: '「…すればするほど〜」',
    spot: 'the + 比較級で始まる部分が 2 つ並ぶ。前半が「すればするほど」、後半が文の中心',
    example: 'The more you practice, the better you get.',
  },
  {
    id: 'P12',
    star: false,
    form: 'not only A but also B',
    gist: '追加',
    meaning: '「A だけでなく B も」',
    spot: 'not only と but のあとに、同じ形の語句が並ぶ。also は省かれることがある',
    example: 'She speaks not only English but also French.',
  },
  {
    id: 'P13',
    star: false,
    form: 'not A but B',
    gist: '対比',
    meaning: '「A ではなく B」',
    spot: 'not と but のあとに、同じ形の語句が並ぶ。but を「しかし」と読むと続かない',
    example: 'What matters is not speed but accuracy.',
  },
  {
    id: 'P14',
    star: false,
    form: '否定の語が文頭',
    gist: '倒置',
    meaning: '倒置。否定を強める',
    spot: 'Never・Little・Rarely などが文頭にあり、そのあとが「助動詞 + S + 動詞」の順になる。No sooner と Hardly は P20 とする',
    example: 'Never have I seen such a view.',
  },
  {
    id: 'P15',
    star: false,
    form: 'If + 過去形, would 〜',
    gist: '仮定法過去',
    meaning: '仮定法過去。今の事実と違う想像',
    spot: 'if 節が過去形なのに今の話をしていて、主節に would・could・might がある',
    example: 'If I had time, I would join you.',
  },
  {
    id: 'P16',
    star: false,
    form: 'If + had + 過去分詞, would have 〜',
    gist: '仮定法過去完了',
    meaning: '仮定法過去完了。過去の事実と違う想像',
    spot: 'if 節が had + 過去分詞、主節が would have + 過去分詞になっている',
    example: 'If I had known, I would have told you.',
  },
  {
    id: 'P17',
    star: false,
    form: 'as if + 過去形・過去完了',
    gist: '仮定法',
    meaning: '「まるで〜かのように」',
    spot: 'as if か as though のあとが、過去形か過去完了になっている',
    example: 'He talks as if he knew everything.',
  },
  {
    id: 'P18',
    star: false,
    form: 'カンマ + 関係詞',
    gist: '補足',
    meaning: '補足の説明「そしてそれは〜」',
    spot: '関係詞の前にカンマがあり、その節を取っても文が成り立つ',
    example: 'He gave me a watch, which I still use.',
  },
  {
    id: 'P19',
    star: false,
    form: '使役・知覚の動詞 + O + 原形・分詞',
    gist: '使役・知覚',
    meaning: '「O に〜させる」「O が〜するのを見る」',
    spot: 'make・let・have・help・see・hear などのあとが「名詞 + to のない動詞か分詞」になっている',
    example: 'I saw him cross the street.',
  },
  {
    id: 'P20',
    star: false,
    form: 'no sooner … than 〜 / hardly … when 〜',
    gist: '直後',
    meaning: '「…するとすぐに〜」',
    spot: 'no sooner・hardly・scarcely の側が過去完了、than か when の側が過去形になっている',
    example: 'No sooner had I sat down than the phone rang.',
  },
  {
    id: 'P21',
    star: false,
    form: 'not + all / always / every',
    gist: '部分否定',
    meaning: '部分否定「〜とは限らない」',
    spot: 'not と、「すべて」「いつも」を表す語が組になっている',
    example: 'Not all birds can fly.',
  },
  {
    id: 'P22',
    star: false,
    form: 'cannot … too 〜',
    gist: '強調',
    meaning: '「いくら〜してもしすぎることはない」',
    spot: 'cannot のあとに too + 形容詞・副詞がある',
    example: 'You cannot be too careful when driving.',
  },
  {
    id: 'P23',
    star: false,
    form: '名詞 + that 節',
    gist: '同格',
    meaning: '同格「〜という…」',
    spot: 'that 節の中に欠けた語がなく、前の名詞(news・fact・idea など)の中身を言っている',
    example: 'The news that he won surprised us.',
  },
  {
    id: 'P24',
    star: false,
    form: '物事が主語 + 人が目的語',
    gist: '無生物主語',
    meaning: '「S のせいで」「S のおかげで」と、主語を理由として読む',
    spot: 'S が物事、O が人で、そのまま訳すと不自然になる。make・keep・enable・prevent・take などの動詞が多い',
    example: 'The heavy snow kept us from going out.',
  },
] as const

// ---------------------------------------------------------------------------
// 型と引き当て
// ---------------------------------------------------------------------------

export type Kind = (typeof KINDS)[number]['label']
export type KindCode = (typeof KINDS)[number]['code']
export type Role = (typeof ROLES)[number]['label']
export type RoleCode = (typeof ROLES)[number]['code']
export type Func = (typeof FUNCS)[number]['label']
export type FuncCode = (typeof FUNCS)[number]['code']
export type Sense = (typeof SENSES)[number]['label']
export type Tense = (typeof TENSES)[number]['label']
export type PatternNo = (typeof SENTENCE_PATTERNS)[number]['n']
export type Pos = (typeof POS)[number]['label']
export type PosCode = (typeof POS)[number]['code']
export type LinkType = (typeof LINK_TYPES)[number]['label']
export type LinkCode = (typeof LINK_TYPES)[number]['code']
export type PatternId = (typeof PATTERNS)[number]['id']

/** 中に骨組み(S′ や V′)を持つ種類 */
export const SKELETON_KINDS: ReadonlySet<Kind> = new Set<Kind>([
  '主節',
  '名詞節',
  '形容詞節',
  '副詞節',
  '不定詞句',
  '動名詞句',
  '分詞句',
  '分詞構文',
])

function byCode<T extends { code: string; label: string }>(table: readonly T[]) {
  return {
    toLabel: new Map<string, T['label']>(table.map((x) => [x.code, x.label])),
    toCode: new Map<string, T['code']>(table.map((x) => [x.label, x.code])),
  }
}

export const KIND_CODES = byCode(KINDS)
export const ROLE_CODES = byCode(ROLES)
export const FUNC_CODES = byCode(FUNCS)
export const POS_CODES = byCode(POS)
export const LINK_CODES = byCode(LINK_TYPES)

const SENSE_SET: ReadonlySet<string> = new Set(SENSES.map((s) => s.label))
const TENSE_SET: ReadonlySet<string> = new Set([
  ...TENSES.flatMap((t) => [t.label, `${t.label}・${PASSIVE}`]),
  PASSIVE,
])
const PATTERN_MAP = new Map<string, (typeof PATTERNS)[number]>(PATTERNS.map((p) => [p.id, p]))

export const isSense = (s: string): s is Sense => SENSE_SET.has(s)
/** 時制と態。「現在完了・受動態」のような組み合わせも含む */
export const isTense = (s: string): boolean => TENSE_SET.has(s)
export const isPassive = (tense: string | null): boolean => tense?.endsWith(PASSIVE) ?? false
export const isPatternId = (s: string): s is PatternId => PATTERN_MAP.has(s)
export const patternOf = (id: PatternId) => PATTERN_MAP.get(id) as (typeof PATTERNS)[number]

export const sentencePattern = (n: PatternNo) =>
  SENTENCE_PATTERNS[n - 1] as (typeof SENTENCE_PATTERNS)[number]
export const kindOf = (label: Kind) =>
  KINDS.find((k) => k.label === label) as (typeof KINDS)[number]
export const roleOf = (label: Role) =>
  ROLES.find((r) => r.label === label) as (typeof ROLES)[number]
export const funcOf = (label: Func) =>
  FUNCS.find((f) => f.label === label) as (typeof FUNCS)[number]

/** 種類と働きから、やさしい言い方を引く */
export function easyWords(kind: Kind, func: Func | null): string {
  return EASY_COMBOS.find(([k, f]) => k === kind && f === func)?.[2] ?? kindOf(kind).easy
}
