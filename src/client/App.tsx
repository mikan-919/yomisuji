import { type MouseEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import type { ErrorEvent } from '../shared/events'
import { RULES_VERSION } from '../shared/grammar'
import { inputProblem, splitSentences } from '../shared/tokenize'
import { analyze, explain } from './api'
import { Home } from './Home'
import { errorText } from './messages'
import { Result } from './Result'
import { openExample, openSaved, restore } from './restore'
import { analysisOf, onAnalyze, onNote, type Session, startSession } from './session'
import { type Entry, forget, loadEasy, loadHistory, remember, saveEasy, setShare } from './storage'

/** ブラウザの履歴 1 つずつに付けた番号。開き直したページでも、同じ番号で探せる */
const keyNow = (): string => history.state?.key ?? ''

export function App({ initial }: { initial: Session | null }): ReactNode {
  const [current, setCurrent] = useState(keyNow)
  /** 開いた文。「戻る」で前の文に戻れるように、全部持っておく */
  const [sessions, setSessions] = useState<ReadonlyMap<string, Session>>(
    () => new Map(initial ? [[current, initial]] : []),
  )
  const [text, setText] = useState('')
  const [choices, setChoices] = useState<string[]>([])
  const [problem, setProblem] = useState<ErrorEvent | null>(null)
  const [entries, setEntries] = useState<Entry[]>(loadHistory)
  const [easy, setEasy] = useState(loadEasy)
  const running = useRef<AbortController | null>(null)
  const opened = useRef(sessions)
  opened.current = sessions
  const session = sessions.get(current)

  const put = useCallback((key: string, s: Session) => {
    setSessions((all) => new Map(all).set(key, s))
  }, [])

  /** 読み終わったものを、端末の履歴へ入れる */
  const keep = useCallback((s: Session) => {
    if (s.id === null || s.status !== 'done' || s.error) return
    const notes = s.notesStatus === 'done' ? s.notes : null
    const analysis = analysisOf(s, RULES_VERSION)
    setEntries(remember({ sentence: s.sentence, id: s.id, analysis, notes }))
  }, [])

  const begin = useCallback((): AbortSignal => {
    running.current?.abort()
    running.current = new AbortController()
    return running.current.signal
  }, [])

  const loadNotes = useCallback(
    (key: string, start: Session) => {
      if (start.id === null || start.notesStatus === 'done') return
      let s: Session = { ...start, notesStatus: 'waiting' }
      put(key, s)
      explain(start.id, begin(), (events) => {
        s = events.reduce(onNote, s)
        put(key, s)
        if (s.notesStatus === 'done') keep(s)
      })
    },
    [put, keep, begin],
  )

  useEffect(() => {
    if (initial) loadNotes(keyNow(), initial)
    const back = async () => {
      running.current?.abort()
      const key = keyNow()
      const s = opened.current.get(key) ?? (await restore())
      setCurrent(key)
      setProblem(null)
      if (!s) return
      put(key, s)
      if (s.status === 'done' && !s.error) loadNotes(key, s)
    }
    addEventListener('popstate', back)
    return () => {
      removeEventListener('popstate', back)
      running.current?.abort()
    }
  }, [initial, loadNotes, put])

  /** 画面を切り替えて、その番号を返す */
  const show = useCallback(
    (s: Session | null, url = '/', replace = false): string => {
      running.current?.abort()
      const key = crypto.randomUUID()
      const state = { key, sentence: s?.sentence }
      if (replace) history.replaceState(state, '', url)
      else history.pushState(state, '', url)
      if (s) put(key, s)
      setCurrent(key)
      setProblem(null)
      scrollTo(0, 0)
      return key
    },
    [put],
  )

  const open = (sentence: string) => {
    // 失敗した画面は、「戻る」で通らなくてよい
    const replace = session?.error != null
    const saved = openSaved(sentence)
    if (saved) return loadNotes(show(saved, '/', replace), saved)

    let s = startSession(sentence)
    const key = show(s, '/', replace)
    analyze(sentence, begin(), (events) => {
      s = events.reduce(onAnalyze, s)
      put(key, s)
      if (s.error) setText((typed) => typed || sentence)
      else if (s.status === 'done') {
        keep(s)
        loadNotes(key, s)
      }
    })
  }

  const showExample = async (id: string) => {
    const s = await openExample(id)
    if (s) show(s, `/?example=${id}`)
  }

  const goHome = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return
    // 結果の画面も URL は / なので、リンクのままでは再読み込みになり、同じ文が開いてしまう
    e.preventDefault()
    setChoices([])
    show(null)
  }

  const submit = () => {
    const sentences = splitSentences(text)
    const code = sentences.length > 1 ? null : inputProblem(sentences[0] ?? '')
    if (code) return setProblem({ type: 'error', code })
    setText('')
    setChoices(sentences.length > 1 ? sentences : [])
    if (sentences.length > 1) show(null)
    else open(sentences[0] as string)
  }

  const Name = session ? 'p' : 'h1'
  return (
    <div className="page" data-view={session ? 'result' : 'home'}>
      <header className="top">
        <Name className="brand">
          <a href="/" onClick={goHome}>
            読み筋
          </a>
        </Name>
        {!session && <p className="lead">英文の組み立てを、文の下の括弧で見せます。</p>}
        <Ask text={text} onText={setText} onSubmit={submit} compact={session !== undefined} />
        <a className="guide-link" href="/guide">
          読み方
        </a>
        {problem && (
          <p className="problem" role="alert">
            {errorText(problem, text)}
          </p>
        )}
        {(!session || text !== '') && (
          <p className="notice">
            入れた文は解析のため外部の AI に送り、結果と一緒に保存します。最後に開かれてから 90
            日で消えます(共有したものは残ります)。個人情報は入れないでください。
          </p>
        )}
      </header>
      <main>
        {session ? (
          <Result
            key={current}
            session={session}
            entry={entries.find((e) => e.id === session.id)}
            choices={choices}
            easy={easy}
            onEasy={(on) => {
              setEasy(on)
              saveEasy(on)
            }}
            onOpen={open}
            onExample={showExample}
            onNotes={() => loadNotes(current, session)}
            onShare={(share) => {
              keep(session)
              if (session.id !== null) setEntries(setShare(session.id, share))
            }}
          />
        ) : (
          <Home
            choices={choices}
            entries={entries}
            onOpen={open}
            onExample={showExample}
            onForget={(sentence) => setEntries(forget(sentence))}
            onClear={() => setChoices([])}
          />
        )}
      </main>
    </div>
  )
}

function Ask({
  text,
  onText,
  onSubmit,
  compact,
}: {
  text: string
  onText: (text: string) => void
  onSubmit: () => void
  compact: boolean
}) {
  const box = useRef<HTMLTextAreaElement>(null)
  return (
    <form
      className="ask"
      onSubmit={(e) => {
        e.preventDefault()
        // スマホで、結果をキーボードが隠さないようにする
        if (matchMedia('(pointer: coarse)').matches) box.current?.blur()
        onSubmit()
      }}
    >
      <textarea
        ref={box}
        aria-label="英文"
        placeholder={compact ? '次の英文' : '英文を 1 文入れてください'}
        lang="en"
        rows={1}
        autoCapitalize="off"
        spellCheck={false}
        value={text}
        onChange={(e) => onText(e.currentTarget.value)}
        onKeyDown={(e) => {
          // 日本語入力の確定と重なるので、Enter だけでは送らない
          if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.nativeEvent.isComposing) return
          e.preventDefault()
          e.currentTarget.form?.requestSubmit()
        }}
      />
      <button type="submit" className="primary">
        解析する
      </button>
    </form>
  )
}
