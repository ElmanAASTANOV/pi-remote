/** The Store: all apps there are, and one of them in full. */
import { useState } from 'react'
import { useThere, type StoreApp } from '../apps'
import { bytes } from '../format'
import { askToDelete, getApp, lookAtStore, openStoreApp, rightsOf, stopApp, updateAll, useShop, useStoreList, useUpdateOf, useUpdates, versionThere, whyNot } from '../shop'
import { Icon, StoreIcon } from './icons'

export function Store() {
  useStoreList()
  const { list, looking, problem } = useShop()
  const updates = useUpdates()
  const coming = useThere((s) => s.coming)
  const [open, setOpen] = useState<string | null>(null)
  const app = list?.find((a) => a.id === open)
  if (app) return <Page app={app} back={() => setOpen(null)} />
  const waiting = updates.filter((id) => !coming[id] || coming[id].state === 'failed')
  return (
    <div className="st-app">
      <header className="st-head">
        <div><h2>Apps for your device</h2><p>They come from GitHub, signed. This computer gets them and brings them over, so the device needs no internet.</p></div>
        <button title="Look for new apps" aria-label="Look for new apps" disabled={looking} onClick={() => void lookAtStore(true)}>{looking ? <span className="spinner" /> : <Icon name="refresh" size={17} />}</button>
      </header>
      {problem && <p className="st-note" role="alert"><Icon name="warning" size={16} /><span>{problem}{list && ' You see the list from the last time.'}</span></p>}
      {waiting.length > 0 && <p className="st-note new"><Icon name="download" size={16} /><span><b>{waiting.length === 1 ? '1 app has' : `${waiting.length} apps have`}</b> a newer version.</span><button onClick={() => void updateAll(waiting)}>{waiting.length === 1 ? 'Update' : 'Update all'}</button></p>}
      {!list ? !problem && <p className="st-wait"><span className="spinner" /> Looking at the Store…</p> : (
        <ul className="st-list">
          {list.map((a, i) => (
            <li key={a.id} style={{ animationDelay: `${i * 35}ms` }}>
              <button className="st-more" aria-label={`About ${a.name}`} onClick={() => setOpen(a.id)} />
              <StoreIcon id={a.id} icon={a.icon} plain />
              <div><b>{a.name}</b><p>{a.about}</p></div>
              <Do app={a} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The one button of an app: get it, see how far it is, update it or open it. */
function Do({ app }: { app: StoreApp }) {
  const has = useThere((s) => versionThere(app.id, s))
  const known = useThere((s) => s.known)
  const machine = useThere((s) => s.machine)
  const coming = useThere((s) => s.coming[app.id])
  const newer = useUpdateOf(app.id)
  if (coming?.state === 'failed') return <span className="st-do bad"><small title={coming.says}>{coming.says}</small><button className="st-get" onClick={() => void getApp(app.id)}>Try again</button></span>
  if (coming) return (
    <span className="st-do" role="status">
      <small>{coming.says}</small>
      <button className="st-stop" aria-label={`Stop getting ${app.name}`} title="Stop" onClick={() => stopApp(app.id)}>
        <svg viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="14" /><circle className="way" cx="17" cy="17" r="14" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - coming.part} /><rect x="12.500" y="12.500" width="9" height="9" rx="2" /></svg>
      </button>
    </span>
  )
  const why = has ? null : whyNot(app, machine)
  if (why) return <span className="st-do"><small>{why}</small></span>
  return <span className="st-do"><button className={has && !newer ? 'st-get open' : 'st-get'} disabled={!known} onClick={() => (has && !newer ? openStoreApp(app.id) : void getApp(app.id))}>{!has ? 'Get' : newer ? 'Update' : 'Open'}</button></span>
}

function Page({ app, back }: { app: StoreApp; back: () => void }) {
  const has = useThere((s) => versionThere(app.id, s))
  const names = useShop((s) => s.list)
  const size = Object.values(app.files ?? {})[0]?.size
  return (
    <div className="st-app st-page">
      <button className="st-back" onClick={back}><Icon name="back" size={16} />All apps</button>
      <header><StoreIcon id={app.id} icon={app.icon} plain /><div><h2>{app.name}</h2><p>{app.about}</p></div><Do app={app} /></header>
      <div className="st-cards">
        <section><h3>What it may do</h3><ul>{rightsOf(app).map((r) => <li key={r}><Icon name="check" size={14} />{r}</li>)}</ul>{app.type === 'window' && <p>It has no network of its own and reaches nothing else on your device.</p>}</section>
        <section><h3>New in {app.version}</h3><ul>{app.changes?.map((c) => <li key={c}>{c}</li>)}</ul></section>
        <section><h3>Facts</h3><dl>
          <dt>On your device</dt><dd>{has ?? 'Not yet'}</dd>
          <dt>Newest</dt><dd>{app.version}</dd>
          {size !== undefined && <><dt>Size</dt><dd>{bytes(size)}</dd></>}
          {app.needs.length > 0 && <><dt>Needs</dt><dd>{app.needs.map((n) => names?.find((a) => a.id === n)?.name ?? n).join(', ')}</dd></>}
        </dl></section>
      </div>
      {has && <button className="st-drop" onClick={() => askToDelete(app.id)}><Icon name="trash" size={15} />Delete from the device…</button>}
    </div>
  )
}
