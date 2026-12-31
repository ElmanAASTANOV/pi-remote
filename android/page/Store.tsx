/** The Store on a phone: all apps there are, and one of them in full. */
import { useRef, useState } from 'react'
import { say } from '../../src/language'
import { useThere, type StoreApp } from '../../src/apps'
import { bytes } from '../../src/format'
import { askToRemove, boxOf, categoryOf, checkForUpdates, colorOf, heedOf, lookAtStore, percent, rightsOf, sizeOf, choiceOf, starOf, stopApp, updateAll, usePicture, useShop, useStoreList, useSteps, useUpdateOf, useUpdates, tiesOf, versionThere, wantApp, whyNot } from '../../src/shop'
import { Icon, StoreIcon } from '../../src/ui/icons'
import { buzz } from './buzz'
import { open, openApp } from './nav'
import { Bar, Chips, Empty, Group, Scroll, Spinner } from './parts'
import { useLook } from './theme'

export function StoreHome() {
  useStoreList()
  const { list, looking, problem } = useShop()
  const coming = useThere((s) => s.coming)
  const known = useThere((s) => s.known)
  const updates = useUpdates().filter((id) => !coming[id] || coming[id].state === 'failed')
  // It keeps its place while its app is on the way.
  const star = useRef<string>(undefined)
  if (list && (!known || !list.some((a) => a.id === star.current))) star.current = starOf(list)?.id
  const first = list?.find((a) => a.id === star.current)
  const [category, setCategory] = useState('')
  const { choices, value, apps } = choiceOf(list ?? [], category)
  return (
    <>
      <Bar title={say('apps.store')} note={say('store.appsDevice')} />
      <Scroll className="stack" onRefresh={checkForUpdates}>
        {problem && list && <p className="problem" role="alert">{say('store.seeListFromLast', { problem })}</p>}
        {updates.length > 0 && <div className="strip"><p><b>{say('store.newer', { n: updates.length })}</b></p><button className="soft" onClick={() => { buzz(); void updateAll(updates) }}>{updates.length === 1 ? say('store.update') : say('store.updateAll')}</button></div>}
        {!list ? (looking || !problem ? <Spinner text={say('store.lookingStore')} /> : <Empty icon="network" title={say('store.storeDoesNotAnswer')} text={problem}><button className="strong" onClick={() => void lookAtStore(true)}>{say('store.tryAgain')}</button></Empty>) : <>
          {first && <Star app={first} />}
          <div className="shop-head"><h2 className="shop-title">{say('store.allApps')}</h2><button className="soft" disabled={looking} onClick={() => { buzz(); void checkForUpdates() }}>{looking ? say('store.checking') : say('store.checkUpdates')}</button></div>
          {choices.length > 0 && <Chips label={say('store.category')} value={value} options={choices} onChange={(to) => { buzz(6); setCategory(to) }} />}
          {apps.map((a, i) => <Row key={a.id} app={a} at={i} />)}
        </>}
        <p className="footnote">{say('store.appsComeFromGithubSigned')}</p>
      </Scroll>
    </>
  )
}

function Star({ app }: { app: StoreApp }) {
  const has = useThere((s) => versionThere(app.id, s))
  const newer = useUpdateOf(app.id)
  return (
    <section className="shop-star shop-ground" style={colorOf(app)} aria-label={app.name}>
      <button className="shop-more" aria-label={say('store.about', { name: app.name })} onClick={() => open({ is: 'store-app', id: app.id })} />
      <small>{newer ? say('store.versionOut', { version: newer.version }) : has ? say('store.onYourDevice') : say('store.newDevice')}</small>
      <div className="shop-name"><Sign app={app} /><h2>{app.name}</h2></div>
      <p>{app.points?.[0] ?? app.about}</p>
      <Shot app={app} />
    </section>
  )
}
const Sign = ({ app }: { app: StoreApp }) => <span className="shop-sign"><StoreIcon id={app.id} icon={app.icon} plain /></span>
function Shot({ app }: { app: StoreApp }) {
  const at = usePicture(app, useLook((s) => s.dark))
  const [ready, setReady] = useState('')
  return <span className="shop-shot">{at && <img key={at} className={ready === at ? 'ready' : ''} src={at} alt={say('store.theWindowOf', { name: app.name })} draggable={false} onLoad={() => setReady(at)} />}</span>
}

function Row({ app, at }: { app: StoreApp; at: number }) {
  const has = useThere((s) => versionThere(app.id, s))
  const coming = useThere((s) => s.coming[app.id])
  return (
    <div className="card shop" style={{ ...colorOf(app), animationDelay: `${40 + at * 40}ms` }}>
      <button className="shop-more" aria-label={say('store.about', { name: app.name })} onClick={() => open({ is: 'store-app', id: app.id })} />
      <Sign app={app} />
      <span className="row-text"><b>{app.name}</b><small>{app.about}</small>{categoryOf(app) && <small className="shop-kind">{categoryOf(app)!.name}</small>}{coming ? <small className="shop-state">{coming.says}{coming.state !== 'failed' && percent(coming)}</small> : has && <small className="shop-state"><Icon name="check" size={14} />{say('store.onYourDevice')}</small>}</span>
      <Do app={app} />
    </div>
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
  if (coming && coming.state !== 'failed' && wide) return (
    <button className="shop-bar" role="status" aria-label={say('store.stopGetting2', { says: coming.says, name: app.name })} onClick={() => stopApp(app.id)}><i style={{ transform: `scaleX(${coming.part})` }} /><span>{coming.says}{percent(coming)}</span><b>{say('store.stop')}</b></button>
  )
  if (coming && coming.state !== 'failed') return (
    <span className="shop-way" role="status"><small>{coming.says}</small>
      <button aria-label={say('store.stopGetting', { name: app.name })} onClick={() => stopApp(app.id)}><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="17" /><circle className="way" cx="24" cy="24" r="17" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - coming.part} /><rect x="18.500" y="18.500" width="11" height="11" rx="2.500" /></svg></button>
    </span>
  )
  const why = has ? null : whyNot(app, machine)
  if (why) return <small className="shop-why">{why}</small>
  const opens = has && !newer
  return <button className={`${opens ? 'soft' : 'strong'}${wide ? ' wide' : ' shop-do'}`} disabled={!known} onClick={() => { buzz(); if (opens) show(app.id); else wantApp(app.id) }}>{coming ? say('store.tryAgain') : !has ? say('store.get') : newer ? say('store.update') : say('store.open')}</button>
}

export function StoreAppPage({ id }: { id: string }) {
  const app = useShop((s) => s.list)?.find((a) => a.id === id)
  return app ? <AppInStore app={app} /> : <><Bar title={say('apps.store')} /><Empty icon="warning" title={say('store.storeHasNoSuch')} /></>
}

function AppInStore({ app }: { app: StoreApp }) {
  const { id } = app
  const list = useShop((s) => s.list)
  const steps = useSteps(app)
  const heed = heedOf(app, useThere())
  const has = useThere((s) => versionThere(id, s))
  const coming = useThere((s) => s.coming[id])
  const size = sizeOf(app)
  return (
    <>
      <Bar title="" />
      <Scroll className="stack">
        <section className="shop-hero shop-ground" style={colorOf(app)}>
          <Sign app={app} />
          {categoryOf(app) && <small>{categoryOf(app)!.name}</small>}
          <h2>{app.name}</h2>
          <p>{app.about}</p>
          {coming?.state === 'failed' && <p className="shop-wrong" role="alert"><Icon name="warning" size={18} />{coming.says}</p>}
          <div className="shop-row"><Do app={app} wide />{has && !coming && <button className="shop-glass" onClick={() => { buzz(); void askToRemove(id) }}><Icon name="trash" size={18} />{say('store.remove')}</button>}</div>
          {heed && !steps && <p className="shop-heed">{heed}</p>}
          <Shot app={app} />
        </section>
        {steps ? <Steps steps={steps} color={colorOf(app)} /> : <dl className="shop-facts">
          <div><dt>{has ? say('store.onYourDevice') : say('store.newestVersion')}</dt><dd>{has ?? app.version}</dd></div>
          {has && has !== app.version && <div><dt>{say('services.newest')}</dt><dd>{app.version}</dd></div>}
          {size !== undefined && <div><dt>{say('store.size')}</dt><dd>{bytes(size)}</dd></div>}
          <div><dt>{say('store.needs')}</dt><dd>{app.needs.map((n) => list?.find((a) => a.id === n)?.name ?? n).join(', ') || say('fileDetails.nothing')}</dd></div>
        </dl>}
        <Ties app={app} />
        {!!app.points?.length && <ul className="shop-points" style={colorOf(app)}>{app.points.map((p) => <li key={p} className="card"><i><Icon name="check" size={18} /></i>{p}</li>)}</ul>}
        <Group title={say('store.whatMayDo')}><ul className="card shop-list">{rightsOf(app).map((r) => <li key={r}>{r}</li>)}</ul>{boxOf(app) && <p className="footnote">{boxOf(app)}</p>}</Group>
        {!!app.changes?.length && <Group title={say('store.newIn', { version: app.version })}><ul className="card shop-list">{app.changes.map((c) => <li key={c}>{c}</li>)}</ul></Group>}
      </Scroll>
    </>
  )
}

/** Which app needs which. */
function Ties({ app }: { app: StoreApp }) {
  const there = useThere()
  const ties = tiesOf(app, useShop((s) => s.list) ?? [], there)
  return ties.map(({ a, title, says }) => (
    <button key={a.id} className="card shop tie" style={colorOf(a)} onClick={() => open({ is: 'store-app', id: a.id })}><Sign app={a} /><span className="row-text"><b>{title}</b><small>{says}</small></span><Icon name="chevron" size={18} /></button>
  ))
}

/** Where an app is on its way: from GitHub to this phone, on to the device, and into its place there. */
function Steps({ steps, color }: { steps: NonNullable<ReturnType<typeof useSteps>>; color: ReturnType<typeof colorOf> }) {
  return (
    <ol className="card shop-steps" style={color}>
      {steps.map((s, i) => (
        <li key={s.title} className={s.is} aria-current={s.is === 'now' ? 'step' : undefined}>
          <i>{s.is === 'done' ? <Icon name="check" size={20} /> : <Icon name={(['download', 'upload', 'gear'] as const)[i]!} size={20} />}</i>
          <span><b>{s.title}</b><small>{s.says}</small></span>
          <em><u style={{ transform: `scaleX(${s.is === 'done' ? 1 : s.is === 'now' ? Math.max(s.at, 0.04) : 0})` }} className={s.is === 'now' && i === 2 ? 'open' : ''} /></em>
        </li>
      ))}
    </ol>
  )
}
