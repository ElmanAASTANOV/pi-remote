/** The Store: all apps there are, and one of them in full. */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type PointerEvent } from 'react'
import { say } from '../language'
import { useThere, type StoreApp } from '../apps'
import { bytes } from '../format'
import { askToRemove, boxOf, categoryOf, checkForUpdates, colorOf, getApp, heedOf, lookAtStore, openStoreApp, percent, rightsOf, sizeOf, choiceOf, starOf, stopApp, updateAll, updateOf, usePicture, useShop, useStoreList, useSteps, useUpdateOf, useUpdates, tiesOf, versionThere, wantApp, whyNot } from '../shop'
import { showMenu } from '../store'
import { Icon, StoreIcon } from './icons'

const night = matchMedia('(prefers-color-scheme: dark)')
const useNight = () => useSyncExternalStore((f) => (night.addEventListener('change', f), () => night.removeEventListener('change', f)), () => night.matches)

/** Where the icon was when somebody clicked it. It glides from there to its new place. */
let left: { id: string; box: DOMRect } | null = null
const leave = (id: string, from: Element | null | undefined) => { left = from ? { id, box: from.getBoundingClientRect() } : null }
function Gliding({ app }: { app: StoreApp }) {
  const el = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (left?.id !== app.id || !el.current) return
    const [a, b] = [left.box, el.current.getBoundingClientRect()]
    left = null
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    el.current.animate([{ transformOrigin: '0 0', transform: `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(${a.width / b.width})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2, .9, .25, 1)' })
  }, [])
  return <span className="st-sign" ref={el}><StoreIcon id={app.id} icon={app.icon} plain /></span>
}

export function Store() {
  useStoreList()
  const { list, looking, problem } = useShop()
  const updates = useUpdates()
  const coming = useThere((s) => s.coming)
  const known = useThere((s) => s.known)
  const open = useShop((s) => s.page)
  const setOpen = (page: string | null) => useShop.setState({ page })
  useEffect(() => () => useShop.setState({ page: null }), [])
  const [category, setCategory] = useState('')
  const top = useRef(0)
  const page = useRef<HTMLDivElement>(null)
  // It keeps its place while its app is on the way.
  const star = useRef<string>(undefined)
  if (list && (!known || !list.some((a) => a.id === star.current))) star.current = starOf(list)?.id
  useLayoutEffect(() => { if (!open && page.current) page.current.scrollTop = top.current }, [open])
  const app = list?.find((a) => a.id === open)
  const { choices, value, apps } = choiceOf(list ?? [], category)
  if (app) return <Page app={app} from={choices.find((c) => c.value === value)?.name ?? say('store.allApps')} back={(sign) => { leave(app.id, sign); setOpen(null) }} show={setOpen} choose={(c) => { top.current = 0; setCategory(c); setOpen(null) }} />
  const waiting = updates.filter((id) => !coming[id] || coming[id].state === 'failed')
  const show = (id: string, sign?: Element | null) => { top.current = page.current?.scrollTop ?? 0; leave(id, sign); setOpen(id) }
  const first = list?.find((a) => a.id === star.current)
  return (
    <div className="st-app" ref={page}>
      <header className="st-head">
        <h2>{say('store.appsDevice')}</h2>
        <button disabled={looking} onClick={() => void checkForUpdates()}>{looking ? say('store.checking') : say('store.checkUpdates')}</button>
      </header>
      {problem && !list && <div className="st-none" role="alert"><Icon name="network" size={34} /><h3>{say('store.storeDoesNotAnswer')}</h3><p>{problem}</p><button className="st-get" disabled={looking} onClick={() => void lookAtStore(true)}>{looking ? say('store.looking') : say('store.tryAgain')}</button></div>}
      {problem && list && <p className="st-note" role="alert"><Icon name="warning" size={16} /><span>{say('store.seeListFromLast', { problem })}</span></p>}
      {waiting.length > 0 && <p className="st-note new"><Icon name="download" size={16} /><span><b>{waiting.length === 1 ? say('store.n1AppHas') : say('store.appsHave', { n: waiting.length })}</b> {say('store.newerVersion')}</span><button onClick={() => void updateAll(waiting)}>{waiting.length === 1 ? say('store.update') : say('store.updateAll')}</button></p>}
      {!list ? !problem && <p className="st-wait"><span className="spinner" /> {say('store.lookingStore')}</p> : <>
        {first && <Star app={first} show={(e) => show(first.id, e.currentTarget.closest('.st-star')?.querySelector('.st-sign'))} />}
        {choices.length ? <div className="st-kinds" role="group" aria-label={say('store.category')}>{choices.map((c) => <button key={c.value} aria-pressed={c.value === value} onClick={() => setCategory(c.value)}>{c.name}</button>)}</div> : <h3 className="st-title">{say('store.allApps')}</h3>}
        <ul className="st-list">{apps.map((a, i) => <Card key={a.id} app={a} at={i} show={(sign) => show(a.id, sign)} />)}</ul>
        <p className="st-foot"><Icon name="lock" size={14} />{say('store.appsComeFromGithub')}</p>
      </>}
    </div>
  )
}

function Star({ app, show }: { app: StoreApp; show: (e: MouseEvent) => void }) {
  const has = useThere((s) => versionThere(app.id, s))
  const newer = useUpdateOf(app.id)
  return (
    <section className="st-star st-ground" style={colorOf(app)} aria-label={app.name}>
      <button className="st-more" aria-label={say('store.about', { name: app.name })} onClick={show} />
      <Ghost app={app} />
      <div className="st-words">
        <small>{newer ? say('store.versionOut', { version: newer.version }) : has ? say('store.onYourDevice') : say('store.newDevice')}</small>
        <div className="st-name"><Gliding app={app} /><h2>{app.name}</h2></div>
        <p>{app.points?.[0] ?? app.about}</p>
        <div className="st-row"><Do app={app} large /><button className="st-glass" onClick={show}>{say('store.details')}</button></div>
      </div>
      <Shot app={app} />
    </section>
  )
}
/** Its own sign once more, large and faint. */
const Ghost = ({ app }: { app: StoreApp }) => <span className="st-ghost" aria-hidden="true"><StoreIcon id={app.id} icon={app.icon} plain /></span>
function Shot({ app }: { app: StoreApp }) {
  const at = usePicture(app, useNight())
  const [ready, setReady] = useState('')
  return <span className="st-shot">{at && <img key={at} className={ready === at ? 'ready' : ''} src={at} alt={say('store.theWindowOf', { name: app.name })} draggable={false} onLoad={() => setReady(at)} />}</span>
}

/** What a right click and the three dots offer. */
const itemsOf = (app: StoreApp, about: () => void) => {
  const has = versionThere(app.id)
  return [
    has ? { label: say('store.open'), run: () => openStoreApp(app.id) } : { label: say('store.get'), disabled: !!whyNot(app) || !!useThere.getState().coming[app.id], run: () => wantApp(app.id) },
    ...(updateOf(app.id) ? [{ label: say('store.update'), run: () => void getApp(app.id) }] : []),
    { label: say('store.about', { name: app.name }), run: about },
  ]
}

function Card({ app, at, show }: { app: StoreApp; at: number; show: (sign?: Element | null) => void }) {
  const has = useThere((s) => versionThere(app.id, s))
  const list = useShop((s) => s.list)
  const el = useRef<HTMLLIElement>(null)
  const about = () => show(el.current?.querySelector('.st-sign'))
  const size = sizeOf(app)
  // A light follows the pointer over the card.
  const light = (e: PointerEvent<HTMLLIElement>) => { const b = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty('--x', `${Math.round(e.clientX - b.x)}px`); e.currentTarget.style.setProperty('--y', `${Math.round(e.clientY - b.y)}px`) }
  return (
    <li ref={el} style={{ ...colorOf(app), animationDelay: `${60 + at * 45}ms` }} onPointerMove={light} onContextMenu={(e) => showMenu(e, itemsOf(app, about))}>
      <button className="st-more" aria-label={say('store.about', { name: app.name })} onClick={about} />
      <div className="st-top"><Ghost app={app} /><Gliding app={app} />{categoryOf(app) && <small>{categoryOf(app)!.name}</small>}</div>
      <b>{app.name}</b>
      <p>{app.about}</p>
      <footer>
        <span className={has ? 'st-state has' : 'st-state'}>{has ? <><Icon name="check" size={13} />{say('store.onYourDevice')}</> : [size !== undefined && bytes(size), app.needs.length > 0 && say('store.needsApps', { names: app.needs.map((n) => list?.find((a) => a.id === n)?.name ?? n).join(', ') })].filter(Boolean).join(', ')}</span>
        <Do app={app} />
        <button className="st-dots" title={say('store.more')} aria-label={say('store.moreFor', { name: app.name })} onClick={(e) => showMenu(e, itemsOf(app, about))}><Icon name="dots" size={17} /></button>
      </footer>
    </li>
  )
}

/** The one button of an app: get it, see how far it is, update it or open it. */
function Do({ app, large }: { app: StoreApp; large?: boolean }) {
  const has = useThere((s) => versionThere(app.id, s))
  const known = useThere((s) => s.known)
  const machine = useThere((s) => s.machine)
  const coming = useThere((s) => s.coming[app.id])
  const newer = useUpdateOf(app.id)
  const came = useRef(false)
  if (coming) came.current = coming.state !== 'failed'
  if (coming?.state === 'failed') return <span className="st-do bad"><small title={coming.says}>{coming.says}</small><button className="st-get" onClick={() => void getApp(app.id)}>{say('store.tryAgain')}</button></span>
  if (coming && large) return (
    <span className="st-do" role="status">
      <button className="st-way" aria-label={say('store.stopGetting', { name: app.name })} title={say('store.stop')} onClick={() => stopApp(app.id)}><i style={{ transform: `scaleX(${coming.part})` }} /><span>{coming.says}{percent(coming)}</span><b>{say('store.stop')}</b></button>
    </span>
  )
  if (coming) return (
    <span className="st-do" role="status">
      <small>{coming.says}{percent(coming)}</small>
      <button className="st-stop" aria-label={say('store.stopGetting', { name: app.name })} title={say('store.stop')} onClick={() => stopApp(app.id)}>
        <svg viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="14" /><circle className="way" cx="17" cy="17" r="14" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - coming.part} /><rect x="12.500" y="12.500" width="9" height="9" rx="2" /></svg>
      </button>
    </span>
  )
  const why = has ? null : whyNot(app, machine)
  if (why) return <span className="st-do"><small>{why}</small></span>
  const opens = has && !newer
  return <span className="st-do"><button className={`st-get${opens ? ' open' : ''}${opens && came.current ? ' came' : ''}`} disabled={!known} onClick={() => (opens ? openStoreApp(app.id) : wantApp(app.id))}>{!has ? say('store.get') : newer ? say('store.update') : say('store.open')}</button></span>
}

function Page({ app, from, back, show, choose }: { app: StoreApp; /** What the button back leads to. */ from: string; back: (sign?: Element | null) => void; show: (id: string) => void; choose: (category: string) => void }) {
  const has = useThere((s) => versionThere(app.id, s))
  const list = useShop((s) => s.list)
  const page = useRef<HTMLDivElement>(null)
  const size = sizeOf(app)
  const category = categoryOf(app)
  const steps = useSteps(app)
  const heed = heedOf(app, useThere())
  useLayoutEffect(() => { page.current!.scrollTop = 0 }, [app.id])
  return (
    <div className="st-app st-page" ref={page} style={colorOf(app)} onKeyDown={(e) => { if (e.key === 'Escape') back(page.current?.querySelector('.st-sign')) }}>
      <header className="st-hero st-ground">
        <Ghost app={app} />
        <div className="st-words">
          <button className="st-back" autoFocus onClick={() => back(page.current?.querySelector('.st-sign'))}><Icon name="back" size={16} />{from}</button>
          <Gliding key={app.id} app={app} />
          <h2>{app.name}</h2>
          <p>{app.about}</p>
          <div className="st-row"><Do app={app} large />{has && <button className="st-glass" onClick={() => void askToRemove(app.id)}><Icon name="trash" size={15} />{say('store.remove')}</button>}</div>
          {heed && !steps && <small className="st-heed">{heed}</small>}
        </div>
        <Shot app={app} />
      </header>
      {steps ? <Steps steps={steps} /> : <dl className="st-facts">
        <div><dt>{say('store.onYourDevice')}</dt><dd>{has ?? say('store.notYet')}</dd></div>
        <div><dt>{say('store.newestVersion')}</dt><dd>{app.version}</dd></div>
        {size !== undefined && <div><dt>{say('store.size')}</dt><dd>{bytes(size)}</dd></div>}
        {category && <div><dt>{say('store.category')}</dt><dd><button onClick={() => choose(category.value)}>{category.name}</button></dd></div>}
        <div><dt>{say('store.needs')}</dt><dd>{app.needs.length ? app.needs.map((n) => <button key={n} onClick={() => show(n)}>{list?.find((a) => a.id === n)?.name ?? n}</button>) : say('store.nothingElse')}</dd></div>
      </dl>}
      <Ties app={app} show={show} />
      {!!app.points?.length && <ul className="st-points">{app.points.map((p) => <li key={p}><i><Icon name="check" size={16} /></i>{p}</li>)}</ul>}
      <div className="st-cards">
        <section><h3>{say('store.whatMayDo')}</h3><ul>{rightsOf(app).map((r) => <li key={r}><Icon name="check" size={14} />{r}</li>)}</ul>{boxOf(app) && <p>{boxOf(app)}</p>}</section>
        <section><h3>{say('store.newIn', { version: app.version })}</h3><ul>{app.changes?.map((c) => <li key={c}>{c}</li>)}</ul></section>
      </div>
    </div>
  )
}

/** Which app needs which. */
function Ties({ app, show }: { app: StoreApp; show: (id: string) => void }) {
  const there = useThere()
  const ties = tiesOf(app, useShop((s) => s.list) ?? [], there)
  return ties.length > 0 && <div className="st-ties">{ties.map(({ a, title, says }) => <button key={a.id} style={colorOf(a)} onClick={() => show(a.id)}><span className="st-sign"><StoreIcon id={a.id} icon={a.icon} plain /></span><span><b>{title}</b><small>{says}</small></span><Icon name="chevron" size={15} /></button>)}</div>
}

/** Where an app is on its way: from GitHub to this computer, on to the device, and into its place there. */
function Steps({ steps }: { steps: NonNullable<ReturnType<typeof useSteps>> }) {
  return (
    <ol className="st-steps">
      {steps.map((s, i) => (
        <li key={s.title} className={s.is} aria-current={s.is === 'now' ? 'step' : undefined}>
          <i>{s.is === 'done' ? <Icon name="check" size={17} /> : <Icon name={(['download', 'upload', 'gear'] as const)[i]!} size={17} />}</i>
          <span><b>{s.title}</b><small>{s.says}</small></span>
          <em><u style={{ transform: `scaleX(${s.is === 'done' ? 1 : s.is === 'now' ? Math.max(s.at, 0.04) : 0})` }} className={s.is === 'now' && i === 2 ? 'open' : ''} /></em>
        </li>
      ))}
    </ol>
  )
}
