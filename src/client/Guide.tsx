/** 「このサイトの読み方」。中身はすべて grammar.ts から作る */
import {
  CHECKS,
  EASY_COMBOS,
  FUNC_RULES,
  FUNCS,
  KINDS,
  LINK_TYPES,
  PATTERNS,
  POS,
  PRINCIPLE_CONFLICTS,
  PRINCIPLES,
  ROLES,
  RULES,
  SECOND_READING_RULE,
  SENSES,
  SENTENCE_PATTERNS,
  TARGET_RULES,
  TENSES,
} from '../shared/grammar'
import './guide.css'

const SECTIONS = [
  ['principles', '5 つの原則'],
  ['rules', '括弧の付け方'],
  ['functions', '働きとかかり先'],
  ['terms', '用語'],
  ['links', 'つながり'],
  ['patterns', '典型構文'],
  ['checks', '検査'],
  ['data', '入れた文の扱い'],
] as const

export function Guide() {
  return (
    <div className="page guide">
      <header className="top">
        <p className="brand">
          <a href="/">読み筋</a>
        </p>
        <a className="guide-link" href="/">
          英文を入れる
        </a>
      </header>
      <main className="column">
        <h1>このサイトの読み方</h1>
        <p>
          英文の下に括弧を重ねて、どの語がどの語にどうかかるかを見せます。外側のまとまりほど文に近く、下の段ほど細かくなります。色は働きだけを表します。
        </p>
        <ul className="legend">
          {FUNCS.map((f) => (
            <li key={f.code} data-color={f.color}>
              <b>{f.label}</b> {f.easy}
            </li>
          ))}
          <li data-color="verb">
            <b>動詞とつなぎ</b> 骨組みの V と、語や文をつなぐ部分
          </li>
        </ul>
        <nav aria-label="目次">
          <ol className="toc">
            {SECTIONS.map(([id, title]) => (
              <li key={id}>
                <a href={`#${id}`}>{title}</a>
              </li>
            ))}
          </ol>
        </nav>

        <Section id="principles">
          <p>
            このサイトの作りは、すべて次の 5
            つから決めています。ぶつかったときは、番号の小さいほうを優先します。
          </p>
          <ol>
            {PRINCIPLES.map((p) => (
              <li key={p.title}>
                <b>{p.title}</b> {p.text}
              </li>
            ))}
          </ol>
          <Table
            head={['ぶつかる原則', '場面', '決まること']}
            rows={PRINCIPLE_CONFLICTS.map((c) => [c.between, c.scene, c.decision])}
          />
        </Section>

        <Section id="rules">
          <ol>
            {RULES.map((r) => (
              <li key={r.text}>
                <b>{r.text}</b>
                <ul>
                  {[...r.details, ...(r.derived ?? [])].map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </Section>

        <Section id="functions">
          <Table
            head={['形', '働きの決め方', '例']}
            rows={FUNC_RULES.map((r) => [r.form, r.how, r.example])}
          />
          <h3>かかり先</h3>
          <ul>
            {TARGET_RULES.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <h3>読みが 2 つあるとき</h3>
          <p>{SECOND_READING_RULE}</p>
        </Section>

        <Section id="terms">
          <h3>役割</h3>
          <Table
            head={['印', '名前', 'やさしい言い方']}
            rows={ROLES.map((r) => [r.label, r.name, r.easy])}
          />
          <h3>文型</h3>
          <Table
            head={['文型', '形', 'やさしい言い方']}
            rows={SENTENCE_PATTERNS.map((p) => [`第 ${p.n} 文型`, p.form, p.easy])}
          />
          <h3>種類</h3>
          <Table
            head={['種類', '見分け方', 'やさしい言い方']}
            rows={KINDS.map((k) => [k.label, k.how, k.easy])}
          />
          <h3>種類と働きの組み合わせ</h3>
          <Table head={['種類', '働き', 'やさしい言い方']} rows={EASY_COMBOS.map((c) => [...c])} />
          <h3>副詞的なときの意味</h3>
          <Table head={['意味', '何に答えるか']} rows={SENSES.map((s) => [s.label, s.ask])} />
          <h3>時制</h3>
          <Table head={['時制', '例']} rows={TENSES.map((t) => [t.label, t.example])} />
          <h3>品詞</h3>
          <Table
            head={['品詞', '補足']}
            rows={POS.map((p) => [p.label, 'how' in p ? p.how : ''])}
          />
        </Section>

        <Section id="links">
          <p>離れた語どうしの関係は括弧にせず、両端に同じ番号を付けます。</p>
          <Table
            head={['つながり', '例', '示し方']}
            rows={LINK_TYPES.map((l) => [l.label, l.example, l.how])}
          />
        </Section>

        <Section id="patterns">
          <ul className="pattern-list">
            {PATTERNS.map((p) => (
              <li key={p.id} id={p.id}>
                <h3>
                  {p.id} {p.form}
                </h3>
                <p>{p.meaning}。</p>
                <p className="muted">見分け方: {p.spot}。</p>
                <a href={`/?example=${p.id}`} lang="en">
                  {p.example}
                </a>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="checks">
          <p>
            まとまりの範囲と種類、役割、語の意味は AI
            が書きます。文型、時制、かかり先、典型構文は、それをもとにコードが決めます。できた結果は次の
            9 つを調べ、1 つでも落ちたら直させます。それでも、読み方を間違えることがあります。
          </p>
          <ol>
            {CHECKS.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ol>
        </Section>

        <Section id="data">
          <ul>
            <li>入れた文は解析のため外部の AI に送り、結果と一緒に保存します。</li>
            <li>保存した結果は、最後に開かれてから 90 日で消えます。共有したものは残ります。</li>
            <li>履歴は端末の中だけに残り、サーバーには送りません。</li>
            <li>
              IP アドレスは、1
              日の回数を数えるために、日ごとに変わる値を混ぜて元に戻せない形にして、2 日で消します。
            </li>
            <li>個人情報は入れないでください。</li>
          </ul>
        </Section>
      </main>
    </div>
  )
}

function Section({
  id,
  children,
}: {
  id: (typeof SECTIONS)[number][0]
  children: React.ReactNode
}) {
  return (
    <section id={id}>
      <h2>{SECTIONS.find(([x]) => x === id)?.[1]}</h2>
      {children}
    </section>
  )
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="table">
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.join()}>
              {row.map((cell, i) =>
                i === 0 ? (
                  <th key={head[i]} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={head[i]}>{cell}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
