import { useEffect, useRef, useState } from 'react'
import { hideUpload, stopUpload } from '../actions'
import { backend } from '../backend'
import { bytes, rate, span } from '../format'
import { fileName, tell, useApp, type Upload } from '../store'
import { Icon } from './icons'
import { COMPUTER, localName, SHOW_FILE } from '../system'

/** One short message above the dock, with a way to undo where there is one. */
export function Toast() {
  const notice = useApp((s) => s.notice)
  if (!notice) return null
  return (
    <div className={notice.bad ? 'toast bad' : 'toast'} role={notice.bad ? 'alert' : 'status'}>
      {notice.bad && <Icon name="warning" />}
      <p>{notice.text}</p>
      {notice.action && <button onClick={() => { tell(null); notice.action!.run() }}>{notice.action.label}</button>}
      <button className="x" aria-label="Hide message" onClick={() => tell(null)}><Icon name="close" size={13} /></button>
    </div>
  )
}

const WORDS = {
  upload: { doing: 'to', last: 'All sent. The device is putting it in place…', not: 'uploaded', done: 'Uploaded to', icon: 'upload' },
  download: { doing: 'to', last: `All here. This ${COMPUTER} is putting it in place…`, not: 'saved', done: 'Saved to', icon: 'download' },
  backup: { doing: 'to', last: 'Almost done…', not: 'backed up', done: 'Backed up to', icon: 'backup' },
  restore: { doing: 'to', last: 'All sent. The device is putting it in place…', not: 'put back', done: 'Put back into', icon: 'backup' },
  copy: { doing: 'copied to', last: 'Almost done…', not: 'copied', done: 'Copied to', icon: 'copy' },
  move: { doing: 'moved to', last: 'Almost done…', not: 'moved', done: 'Moved to', icon: 'cut' },
} as const

/** How fast it went over the last few seconds, in bytes per second. Null until that says something. */
export function useRate({ state, sent }: Pick<Upload, 'state' | 'sent'>): number | null {
  const seen = useRef<{ at: number; sent: number }[]>([])
  const [speed, setSpeed] = useState<number | null>(null)
  const last = useRef(sent)
  last.current = sent
  useEffect(() => {
    if (state !== 'running') return
    const look = setInterval(() => {
      const all = seen.current
      all.push({ at: performance.now(), sent: last.current })
      if (all.length > 8) all.shift()
      const [a, z] = [all[0]!, all.at(-1)!]
      if (all.length > 2) setSpeed(((z.sent - a.sent) / (z.at - a.at)) * 1000)
    }, 500)
    return () => clearInterval(look)
  }, [state])
  return speed
}

const left = (s: number) => (s < 60 ? `${Math.max(1, Math.ceil(s))} s left` : `${span(s * 1000)} left`)

function Transfer({ u }: { u: Upload }) {
  const words = WORDS[u.kind]
  const speed = useRate(u)
  const place = u.folder === '/' ? 'the top folder' : (u.kind === 'download' || u.kind === 'backup' ? localName : fileName)(u.folder) || u.folder
  const part = u.total ? Math.min(1, u.sent / u.total) : 0
  const moving = u.state === 'running' && u.total > 0 && part < 1
  return (
    <div className={u.state}>
      <span className="up-icon"><Icon name={u.state === 'done' ? 'check' : u.state === 'failed' ? 'warning' : words.icon} size={15} /></span>
      <div className="up-top">
        <b title={u.title}>{u.title}</b>
        {moving && <em>{Math.floor(part * 100)}%</em>}
        {u.state === 'failed' || u.state === 'done' ? (
          <button className="x" aria-label="Hide" title="Hide" onClick={() => hideUpload(u.id)}><Icon name="close" size={12} /></button>
        ) : (
          <button onClick={() => stopUpload(u)}>Stop</button>
        )}
      </div>
      {(u.state === 'waiting' || u.state === 'running') && (
        <div className={moving ? 'up-bar' : `up-bar ${u.state === 'running' ? 'busy' : ''}`} role="progressbar" aria-label={u.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={moving ? Math.floor(part * 100) : undefined}>
          <i style={{ transform: `translateX(${part * 100 - 100}%)` }} />
        </div>
      )}
      <small>
        {u.state === 'waiting' && 'Waiting for the one before'}
        {u.state === 'running' && (moving ? <span title={u.folder}>{bytes(u.sent)} of {bytes(u.total)} {words.doing} {place}</span> : u.total ? words.last : 'Counting…')}
        {moving && speed !== null && speed > 0 && <span>{rate(speed)}, {left((u.total - u.sent) / speed)}</span>}
        {u.state === 'done' && <span title={u.folder}>{words.done} {place}</span>}
        {u.state === 'failed' && `Not ${words.not}. ${u.message}`}
      </small>
      {u.paths && <button className="retry" onClick={() => void backend.showInFinder(u.paths!)}>{SHOW_FILE}</button>}
      {u.retry && <button className="retry" onClick={u.retry}>Try again</button>}
    </div>
  )
}

/** Uploads and downloads from the first moment on, copies once they take a while, and what failed. */
export function Uploads() {
  const all = useApp((s) => s.uploads)
  const uploads = all.filter((u) => u.shown || u.state === 'failed')
  if (uploads.length === 0) return null
  return <section className="uploads" aria-label="Copying">{uploads.map((u) => <Transfer key={u.id} u={u} />)}</section>
}
