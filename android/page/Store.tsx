/** The Store on a phone: all apps there are, and one of them in full. */
import { useThere, type StoreApp } from '../../src/apps'
import { bytes } from '../../src/format'
import { askToDelete, getApp, lookAtStore, rightsOf, stopApp, updateAll, useShop, useStoreList, useUpdateOf, useUpdates, versionThere, whyNot } from '../../src/shop'
import { StoreIcon } from '../../src/ui/icons'
import { buzz } from './buzz'
import { open, openApp } from './nav'
import { Bar, Empty, Facts, Group, Scroll, Spinner } from './parts'

export function StoreHome() {
  useStoreList()
  const { list, looking, problem } = useShop()
  const coming = useThere((s) => s.coming)
  const updates = useUpdates().filter((id) => !coming[id] || coming[id].state === 'failed')
  return (
    <>
      <Bar title="Store" note="Apps for your device" />
      <Scroll className="stack" onRefresh={() => lookAtStore(true)}>
        {problem && <p className="problem" role="alert">{problem}{list && ' You see the list from the last time.'}</p>}
        {updates.length > 0 && <div className="strip"><p><b>{updates.length === 1 ? '1 app has' : `${updates.length} apps have`} a newer version</b></p><button className="soft" onClick={() => { buzz(); void updateAll(updates) }}>{updates.length === 1 ? 'Update' : 'Update all'}</button></div>}
        {!list ? (looking || !problem ? <Spinner text="Looking at the Store…" /> : <Empty icon="warning" title="No list yet" />) : list.map((a) => (
          <div key={a.id} className="card shop">
            <button className="shop-more" aria-label={`About ${a.name}`} onClick={() => open({ is: 'store-app', id: a.id })} />
            <span className="shop-sign"><StoreIcon id={a.id} icon={a.icon} plain /></span>
            <span className="row-text"><b>{a.name}</b><small>{a.about}</small></span>
            <Do app={a} />
          </div>
        ))}
        <p className="footnote">Apps come from GitHub, signed. This phone gets them and brings them over, so the device needs no internet.</p>
      </Scroll>
    </>
  )
}

/** Stoker and Flue have their place in Services and Web. */
const show = (id: string) => (id === 'stoker' ? openApp('services') : id === 'flue' ? open({ is: 'web' }) : openApp(id))

function Do({ app, wide }: { app: StoreApp; wide?: boolean }) {
  const has = useThere((s) => versionThere(app.id, s))
  const known = useThere((s) => s.known)
  const machine = useThere((s) => s.machine)
  const coming = useThere((s) => s.coming[app.id])
  const newer = useUpdateOf(app.id)
  if (coming && coming.state !== 'failed') return (
    <span className="shop-way" role="status"><small>{coming.says}</small>
      <button aria-label={`Stop getting ${app.name}`} onClick={() => stopApp(app.id)}><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="17" /><circle className="way" cx="24" cy="24" r="17" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - coming.part} /><rect x="18.500" y="18.500" width="11" height="11" rx="2.500" /></svg></button>
    </span>
  )
  const why = has ? null : whyNot(app, machine)
  if (why) return <small className="shop-why">{why}</small>
  const opens = has && !newer
  return <button className={`${opens ? 'soft' : 'strong'}${wide ? ' wide' : ' shop-do'}`} disabled={!known} onClick={() => { buzz(); if (opens) show(app.id); else void getApp(app.id) }}>{coming ? 'Try again' : !has ? 'Get' : newer ? 'Update' : 'Open'}</button>
}

export function StoreAppPage({ id }: { id: string }) {
  const list = useShop((s) => s.list)
  const app = list?.find((a) => a.id === id)
  const has = useThere((s) => versionThere(id, s))
  const coming = useThere((s) => s.coming[id])
  if (!app) return <><Bar title="Store" /><Empty icon="warning" title="The Store has no such app" /></>
  const size = Object.values(app.files ?? {})[0]?.size
  return (
    <>
      <Bar title={app.name} />
      <Scroll className="stack">
        <div className="shop-head"><span className="shop-sign"><StoreIcon id={id} icon={app.icon} plain /></span><p>{app.about}</p></div>
        {coming?.state === 'failed' && <p className="problem" role="alert">{coming.says}</p>}
        <Do app={app} wide />
        <Group title="What it may do"><ul className="card shop-list">{rightsOf(app).map((r) => <li key={r}>{r}</li>)}</ul>{app.type === 'window' && <p className="footnote">It has no network of its own and reaches nothing else on your device.</p>}</Group>
        {!!app.changes?.length && <Group title={`New in ${app.version}`}><ul className="card shop-list">{app.changes.map((c) => <li key={c}>{c}</li>)}</ul></Group>}
        <Group title="Facts"><div className="card"><Facts facts={[['On your device', has ?? 'Not yet'], ['Newest', app.version], ['Size', size && bytes(size)], ['Needs', app.needs.map((n) => list?.find((a) => a.id === n)?.name ?? n).join(', ')]]} /></div></Group>
        {has && <button className="text-button bad" onClick={() => askToDelete(id)}>Delete from the device</button>}
      </Scroll>
    </>
  )
}
