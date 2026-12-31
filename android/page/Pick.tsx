/** Chooses a file on the device for an app from the Store, or a place and a name for a new one. */
import { useLayoutEffect, useRef } from 'react'
import { crumbs, joinPath, opensAs } from '../../src/files'
import { usePick, usePicking } from '../../src/pick'
import { EntryIcon, Icon } from '../../src/ui/icons'
import { useBack } from './nav'
import { Bar, Field, Next, Row, Scroll, Spinner } from './parts'

export function PickLayer() {
  const asked = usePicking((s) => s.asked)
  return asked && <Pick key={`${asked.title} ${asked.path}`} asked={asked} />
}

function Pick({ asked }: { asked: Parameters<typeof usePick>[0] }) {
  const f = usePick(asked)
  const way = useRef<HTMLOListElement>(null)
  useBack(true, f.close)
  useLayoutEffect(() => { if (way.current) way.current.scrollLeft = way.current.scrollWidth }, [f.folder])
  const all = crumbs(f.folder)
  return (
    <section className="page pick" role="dialog" aria-label={asked.title}>
      <Bar title={asked.title} onBack={f.close} />
      <nav className="crumbs" aria-label="Folder"><ol ref={way}>{all.map((c, i) => <li key={c.path}>{i > 1 && <i>/</i>}<button type="button" aria-current={i === all.length - 1 ? 'page' : undefined} onClick={() => f.setFolder(c.path)}>{c.name}</button></li>)}</ol></nav>
      <Scroll>
        {f.unread ? <p className="problem">{f.unread}</p> : !f.now ? <Spinner text="Reading…" /> : !f.shown.length ? <p className="footnote">{f.only ? 'No such file in here' : 'No folders in here'}</p> : (
          <div className="card list">{f.shown.map((e) => {
            const folder = opensAs(e) === 'folder'
            return <Row key={e.name} lead={<span className="sheet-icon"><EntryIcon entry={e} /></span>} title={e.name} note={!folder && e.name === f.file ? 'Chosen' : undefined} end={folder ? <Next /> : e.name === f.file && <Icon name="check" size={20} />}
              onClick={() => (folder ? f.setFolder(joinPath(f.folder, e.name)) : f.setName(f.bare(e.name)))} />
          })}</div>
        )}
      </Scroll>
      <footer className="thumb pick-name">
        {!f.only && <Field label="Name of the file" value={f.name} onChange={f.setName} end={<span className="peek">{f.ending}</span>} />}
        <p className={f.bad ? 'bad' : ''} role="status">{f.says}</p>
        <button className="strong wide" disabled={f.off} onClick={f.save}>{f.does}</button>
      </footer>
    </section>
  )
}
