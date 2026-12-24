import { hideUpload, stopUpload } from '../actions'
import { bytes } from '../format'
import { tell, useApp } from '../store'
import { Icon } from './icons'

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

/** Uploads that take a while, with a way to stop them, and those that failed. One that worked says nothing. */
export function Uploads() {
  const all = useApp((s) => s.uploads)
  const uploads = all.filter((u) => u.slow || u.state === 'failed')
  if (uploads.length === 0) return null
  return (
    <section className="uploads" aria-label="Uploads">
      {uploads.map((u) => (
        <div key={u.id} className={u.state}>
          <div>
            <b title={u.title}>{u.title}</b>
            {u.state === 'failed' ? (
              <button className="x" aria-label="Hide" title="Hide" onClick={() => hideUpload(u.id)}><Icon name="close" size={12} /></button>
            ) : (
              <button onClick={() => stopUpload(u)}>Stop</button>
            )}
          </div>
          {u.state !== 'failed' && <div className={u.total && u.sent < u.total ? 'meter' : 'meter busy'}><i style={{ width: `${u.total ? (u.sent / u.total) * 100 : 0}%` }} /></div>}
          <small>
            {u.state === 'waiting' && 'Waiting for the one before'}
            {u.state === 'running' && (!u.total ? 'Counting…' : u.sent >= u.total ? 'All sent. The device is putting it in place…' : `${bytes(u.sent)} of ${bytes(u.total)} to ${u.folder}`)}
            {u.state === 'failed' && `Not uploaded. ${u.message}`}
          </small>
          {u.retry && <button className="retry" onClick={u.retry}>Try again</button>}
        </div>
      ))}
    </section>
  )
}
