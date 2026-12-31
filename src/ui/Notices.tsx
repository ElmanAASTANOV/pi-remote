import { useEffect, useRef, useState } from 'react'
import { say } from '../language'
import { hideUpload, stopUpload } from '../actions'
import { backend } from '../backend'
import { bytes, rate, span } from '../format'
import { fileName, tell, useApp, type Upload } from '../store'
import { Icon } from './icons'
import { localName } from '../system'

/** One short message above the dock, with a way to undo where there is one. */
export function Toast() {
  const notice = useApp((s) => s.notice)
  if (!notice) return null
  return (
    <div className={notice.bad ? 'toast bad' : 'toast'} role={notice.bad ? 'alert' : 'status'}>
      {notice.bad && <Icon name="warning" />}
      <p>{notice.text}</p>
      {notice.action && <button onClick={() => { tell(null); notice.action!.run() }}>{notice.action.label}</button>}
      <button className="x" aria-label={say('notices.hideMessage')} onClick={() => tell(null)}><Icon name="close" size={13} /></button>
    </div>
  )
}

const WORDS = {
  upload: { doing: 'notices.of', last: say('notices.allSentDevicePutting'), not: 'notices.notUploaded', done: 'notices.uploadedTo', icon: 'upload' },
  download: { doing: 'notices.of', last: say('notices.allHerePuttingPlace'), not: 'notices.notSaved', done: 'notices.savedTo', icon: 'download' },
  backup: { doing: 'notices.of', last: say('notices.almostDone'), not: 'notices.notBackedUp', done: 'notices.backedUp', icon: 'backup' },
  restore: { doing: 'notices.of', last: say('notices.allSentDevicePutting'), not: 'notices.notPutBack', done: 'notices.putBackInto', icon: 'backup' },
  copy: { doing: 'notices.copiedOf', last: say('notices.almostDone'), not: 'notices.notCopied', done: 'notices.copiedTo', icon: 'copy' },
  move: { doing: 'notices.movedOf', last: say('notices.almostDone'), not: 'notices.notMoved', done: 'notices.movedTo', icon: 'cut' },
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

const left = (s: number) => (s < 60 ? say('notices.sLeft', { value: Math.max(1, Math.ceil(s)) }) : say('notices.left', { span: span(s * 1000) }))

function Transfer({ u }: { u: Upload }) {
  const words = WORDS[u.kind]
  const speed = useRate(u)
  const place = u.folder === '/' ? say('notices.topFolder') : (u.kind === 'download' || u.kind === 'backup' ? localName : fileName)(u.folder) || u.folder
  const part = u.total ? Math.min(1, u.sent / u.total) : 0
  const moving = u.state === 'running' && u.total > 0 && part < 1
  return (
    <div className={u.state}>
      <span className="up-icon"><Icon name={u.state === 'done' ? 'check' : u.state === 'failed' ? 'warning' : words.icon} size={15} /></span>
      <div className="up-top">
        <b title={u.title}>{u.title}</b>
        {moving && <em>{say('format.percent', { value: Math.floor(part * 100) })}</em>}
        {u.state === 'failed' || u.state === 'done' ? (
          <button className="x" aria-label={say('notices.hide')} title={say('notices.hide')} onClick={() => hideUpload(u.id)}><Icon name="close" size={12} /></button>
        ) : (
          <button onClick={() => stopUpload(u)}>{say('notices.stop')}</button>
        )}
      </div>
      {(u.state === 'waiting' || u.state === 'running') && (
        <div className={moving ? 'up-bar' : `up-bar ${u.state === 'running' ? 'busy' : ''}`} role="progressbar" aria-label={u.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={moving ? Math.floor(part * 100) : undefined}>
          <i style={{ transform: `translateX(${part * 100 - 100}%)` }} />
        </div>
      )}
      <small>
        {u.state === 'waiting' && say('notices.waitingOneBefore')}
        {u.state === 'running' && (moving ? <span title={u.folder}>{say(words.doing, { sent: bytes(u.sent), total: bytes(u.total), place })}</span> : u.total ? words.last : say('notices.counting'))}
        {moving && speed !== null && speed > 0 && <span>{rate(speed)}, {left((u.total - u.sent) / speed)}</span>}
        {u.state === 'done' && <span title={u.folder}>{say(words.done, { place })}</span>}
        {u.state === 'failed' && say(words.not, { message: u.message })}
      </small>
      {u.paths && <button className="retry" onClick={() => void backend.showInFinder(u.paths!)}>{say('notices.showFile')}</button>}
      {u.retry && <button className="retry" onClick={u.retry}>{say('notices.tryAgain')}</button>}
    </div>
  )
}

/** Uploads and downloads from the first moment on, copies once they take a while, and what failed. */
export function Uploads() {
  const all = useApp((s) => s.uploads)
  const uploads = all.filter((u) => u.shown || u.state === 'failed')
  if (uploads.length === 0) return null
  return <section className="uploads" aria-label={say('notices.copying')}>{uploads.map((u) => <Transfer key={u.id} u={u} />)}</section>
}
