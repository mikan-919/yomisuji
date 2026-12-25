import { useRef, useState } from 'react'
import type { ErrorEvent } from '../shared/events'
import { isError, report, share, unshare } from './api'
import { errorText } from './messages'
import { Panel } from './Panel'
import type { Entry } from './storage'

/** 押したときだけ公開用のリンクを作る。作った端末からは、いつでも消せる */
export function ShareButton({
  id,
  share: current,
  onShare,
}: {
  id: string
  share: Entry['share'] | undefined
  onShare: (share: Entry['share'] | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<ErrorEvent | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const url = current ? `${location.origin}/s/${current.id}` : ''

  const run = async (work: () => Promise<ErrorEvent | null>) => {
    setBusy(true)
    setError(await work())
    setBusy(false)
  }
  const create = () =>
    run(async () => {
      const made = await share(id)
      if (isError(made)) return made
      onShare(made)
      return null
    })
  const remove = () =>
    run(async () => {
      if (!current) return null
      const gone = await unshare(current.id, current.key)
      // もう消えているなら、消せたのと同じ
      if (isError(gone) && gone.code !== 'gone') return gone
      onShare(null)
      setOpen(false)
      return null
    })
  const copy = () =>
    navigator.clipboard.writeText(url).then(
      () => setCopied(true),
      () => field.current?.select(),
    )

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open)
          setCopied(false)
          if (!open && !current) create()
        }}
      >
        共有
      </button>
      {open && (
        <Panel>
          {busy && <p className="muted">少し待ってください…</p>}
          {!busy && error && <p role="alert">{errorText(error, '')}</p>}
          {!busy && !error && current && (
            <>
              <p>このリンクを知っている人は、だれでもこの結果を開けます。</p>
              <div className="row">
                <input
                  ref={field}
                  readOnly
                  value={url}
                  aria-label="共有リンク"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <button type="button" className="primary" onClick={copy}>
                  {copied ? 'コピーしました' : 'コピー'}
                </button>
              </div>
              <button type="button" className="quiet" onClick={remove}>
                共有をやめて、リンクを消す
              </button>
            </>
          )}
        </Panel>
      )}
    </>
  )
}

/** 間違いの報告。採点用の文に加える候補になる */
export function ReportButton({ id, reading }: { id: string; reading: number }) {
  const [state, setState] = useState<'closed' | 'open' | 'sending' | 'sent'>('closed')
  const [error, setError] = useState<ErrorEvent | null>(null)
  const [message, setMessage] = useState('')

  const send = async () => {
    setState('sending')
    const result = await report(id, reading, message)
    setError(isError(result) ? result : null)
    setState(isError(result) ? 'open' : 'sent')
    if (!isError(result)) setMessage('')
  }

  return (
    <>
      <button
        type="button"
        aria-expanded={state !== 'closed'}
        onClick={() => setState(state === 'closed' ? 'open' : 'closed')}
      >
        間違いを知らせる
      </button>
      {state === 'sent' && (
        <Panel>
          <p role="status">受け取りました。直す参考にします。</p>
        </Panel>
      )}
      {(state === 'open' || state === 'sending') && (
        <Panel>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              send()
            }}
          >
            <label>
              どこが違いますか
              <textarea
                rows={2}
                maxLength={500}
                value={message}
                placeholder="例: with a telescope は the man にかかると思います"
                onChange={(e) => setMessage(e.currentTarget.value)}
              />
            </label>
            {error && <p role="alert">{errorText(error, '')}</p>}
            <button
              type="submit"
              className="primary"
              disabled={state === 'sending' || message.trim() === ''}
            >
              送る
            </button>
          </form>
        </Panel>
      )}
    </>
  )
}
