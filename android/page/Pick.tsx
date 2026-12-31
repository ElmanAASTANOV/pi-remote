/** Chooses a file on the device for an app from the Store, or a place and a name for a new one. */
import { useLayoutEffect, useRef } from 'react'
import { say } from '../../src/language'
import { mounted } from '../../src/disks'
import { crumbs, joinPath, mountOf, opensAs } from '../../src/files'
import { pinName, pinSign } from '../../src/pins'
import { usePick, usePicking } from '../../src/pick'
import { useApp } from '../../src/store'
import { EntryIcon, Icon } from '../../src/ui/icons'
import { usePinsHere } from './FileDetails'
import { noteOf } from './FileItems'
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
      <Places here={f.folder} go={f.setFolder} />
      <nav className="crumbs" aria-label={say('kinds.folder')}><ol ref={way}>{all.map((c, i) => <li key={c.path}>{i > 1 && <i>/</i>}<button type="button" aria-current={i === all.length - 1 ? 'page' : undefined} onClick={() => f.setFolder(c.path)}>{c.name}</button></li>)}</ol></nav>
      <Scroll>
        {f.unread ? <p className="problem">{f.unread}</p> : !f.now ? <Spinner text={say('desktop.reading')} /> : !f.shown.length ? <p className="footnote">{!f.others ? say('pick.folderEmpty') : say('pick.othersOnly', { n: f.others })}</p> : (
          <div className="card list">{f.shown.map((e) => {
            const folder = opensAs(e) === 'folder'
            return <Row key={e.name} lead={<span className="sheet-icon"><EntryIcon entry={e} /></span>} title={e.name} note={noteOf(e)} end={folder ? <Next /> : e.name === f.file && <Icon name="check" size={20} />}
              onClick={() => (folder ? f.setFolder(joinPath(f.folder, e.name)) : f.setName(f.bare(e.name)))} />
          })}</div>
        )}
      </Scroll>
      <footer className="thumb pick-name">
        {!f.only && <Field label={say('pick.nameFile')} value={f.name} onChange={f.setName} end={<span className="peek">{f.ending}</span>} />}
        <p className={f.bad ? 'bad' : ''} role="status">{f.says}</p>
        <button className="strong wide" disabled={f.off} onClick={f.save}>{f.does}</button>
      </footer>
    </section>
  )
}

/** The favourites and disks of Files, to get there with one tap. */
function Places({ here, go }: { here: string; go: (path: string) => void }) {
  const info = useApp((s) => s.info!)
  const { pins, home } = usePinsHere()
  const disks = mounted(info)
  const lit = mountOf(here, ['/', ...pins, ...disks.map((d) => d.volume.mount)])
  const place = (path: string, name: string, icon: Parameters<typeof Icon>[0]['name']) => <button key={path} type="button" aria-pressed={path === lit} onClick={() => go(path)}><Icon name={icon} size={19} />{name}</button>
  return <nav className="chips" aria-label={say('sidebar.places')}>{pins.map((p) => place(p, p === home ? say('pick.home') : pinName(p), pinSign(p, home)))}{place('/', info.host, 'board')}{disks.map((d) => place(d.volume.mount, d.name, d.icon))}</nav>
}
