import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { LOCALE, say } from '../../language'
import { useFlue } from '../../flue'
import { useMonitor } from '../../monitor'
import { loadsOf, paceText, portIn, type FlueVisit } from '../../probe/flue'
import { Icon } from '../icons'
import { toneOf, TONES } from '../ServiceCopies'

/** The requests of one reading come one after the other, but nobody waits longer than this many seconds for one. */
const SPREAD = 3
/** Up to so many copies get a card each. More become small tiles. */
const CARDS = 6
const ACROSS = 4
/** So many dots at once are still easy to follow. The numbers and the list have all requests. */
const DOTS = 8
const KEPT = 200
/** While somebody reads older ones, none of them may go from under their eyes. */
const KEPT_READING = 1000
/** Who scrolls down this close to the end is there. New ones may have come in meanwhile. */
const NEAR = 60

/** Each new request to these addresses, one after the other as they came in. */
function useVisits(ats: string[], each: (v: FlueVisit) => void, most = Infinity) {
  const status = useFlue((s) => s.status)
  const last = useRef<number | null>(null)
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  const now = useRef(each)
  now.current = each
  useEffect(() => {
    if (!status?.visits) return
    if (last.current === null) { last.current = Math.max(0, ...status.visits.map((v) => v.n)); return }
    if (status.visits.length === 0) return
    const top = Math.max(...status.visits.map((v) => v.n))
    // Flue counts from 1 again after a start.
    const from = top < last.current ? 0 : last.current
    last.current = top
    const fresh = status.visits.filter((v) => v.n > from && ats.includes(v.at)).slice(-most)
    fresh.forEach((v, i) => {
      const timer = setTimeout(() => { timers.current.delete(timer); now.current(v) }, (i * 1000 * Math.min(SPREAD, useMonitor.getState().every)) / fresh.length)
      timers.current.add(timer)
    })
  }, [status])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
}

interface Spot { x: number; y: number }
/** From an address to a copy, first straight and then to its height. */
const curve = (a: Spot, b: Spot) => { const m = (b.x - a.x) * 0.5; return [a, { x: a.x + m, y: a.y }, { x: b.x - m, y: b.y }, b] as const }
const draw = (a: Spot, b: Spot) => { const [, c, d] = curve(a, b); return `M${a.x} ${a.y}C${c.x} ${c.y} ${d.x} ${d.y} ${b.x} ${b.y}` }

interface Live { to: string[]; ats: string[]; /** One for each address, in the same order. */ names: string[]; plates: ReactNode[]; close: () => void; children: ReactNode }

/** The requests to these addresses since you came, and the colour of the copy that got each one. */
export function useRequests(to: string[], ats: string[]) {
  /** True while somebody looks at older ones. */
  const reading = useRef(false)
  const [rows, setRows] = useState<FlueVisit[]>(() => (useFlue.getState().status?.visits ?? []).filter((v) => ats.includes(v.at)))
  useVisits(ats, (v) => setRows((r) => [...r, v].slice(-(reading.current ? KEPT_READING : KEPT))))
  const tone = (i: number) => (i < 0 ? 'none' : to.length <= TONES ? `tone${toneOf(i)}` : 'plain')
  return { rows, tone, toneFor: (address: string | null) => tone(to.indexOf(address ?? '')), onRead: (on: boolean) => { reading.current = on } }
}

/** An app that is open. It shows either the way of its requests to its copies, or a list of them. */
export function CopiesLive(p: Live) {
  const [list, setList] = useState(false)
  const { rows, tone, toneFor, onRead } = useRequests(p.to, p.ats)
  return (
    <section className="cl-open" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); p.close() } }}>
      <header onClick={(e) => (e.target as Element).closest('button') || p.close()}>
        {p.children}
        <button className="pill cl-turn" title={list ? say('copiesLive.showArrows') : say('copiesLive.showEachRequest')} onClick={() => { onRead(false); setList(!list) }}><Icon name={list ? 'fork' : 'list'} size={15} /><span>{list ? say('copiesLive.showArrows') : say('copiesLive.showEachRequest')}</span></button>
        <button className="cl-close" title={say('copiesLive.close')} aria-label={say('copiesLive.close')} onClick={p.close}><Icon name="chevron" size={18} /></button>
      </header>
      {list
        ? <Requests rows={rows} ats={p.ats} names={p.names} tone={toneFor} onRead={onRead} />
        : <Ways {...p} rows={rows} tone={tone} />}
    </section>
  )
}

/** Its addresses on the left, its copies on the right, and each request on its way between them. */
export function Ways({ to, ats, plates, rows, tone }: Pick<Live, 'to' | 'ats' | 'plates'> & { rows: FlueVisit[]; tone: (i: number) => string }) {
  const readings = useFlue((s) => s.readings)
  const [newest, setNewest] = useState<Record<string, FlueVisit>>(() => Object.fromEntries(rows.flatMap((v) => (v.to ? [[v.to, v]] : []))))
  const [lines, setLines] = useState<{ from: Spot[]; to: Spot[] }>({ from: [], to: [] })
  const box = useRef<HTMLDivElement>(null)
  const left = useRef<HTMLUListElement>(null)
  const right = useRef<HTMLUListElement>(null)
  const loads = loadsOf(readings, to)
  const small = to.length > CARDS
  const across = small ? ACROSS : 1
  useLayoutEffect(() => {
    const look = () => {
      const zero = box.current!.getBoundingClientRect()
      const spots = (list: HTMLUListElement, side: 'left' | 'right') => [...list.children].map((el) => { const r = el.getBoundingClientRect(); return { x: r[side] - zero.left, y: r.top + r.height / 2 - zero.top } })
      setLines({ from: spots(left.current!, 'right'), to: spots(right.current!, 'left') })
    }
    const seen = new ResizeObserver(look)
    ;[box, left, right].forEach((r) => seen.observe(r.current!))
    return () => seen.disconnect()
  }, [to.length, ats.length])

  useVisits(ats, (v) => {
    const i = to.indexOf(v.to ?? '')
    if (i < 0 || document.hidden) return
    const copy = right.current?.children[i]
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    const land = () => {
      setNewest((n) => ({ ...n, [to[i]!]: v }))
      if (!calm) copy?.firstElementChild?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 750, easing: 'ease-out' })
    }
    const [a, first] = [lines.from[ats.indexOf(v.at)], lines.to[i - (i % across)]]
    if (calm || !a || !first || !box.current) return land()
    const dot = document.createElement('i')
    dot.className = `cl-dot ${tone(i)}`
    box.current.append(dot)
    const [p, q, r, s] = curve(a, first)
    const steps = Array.from({ length: 21 }, (_, k): Keyframe => {
      const t = k / 20
      const at = (w: 'x' | 'y') => (1 - t) ** 3 * p[w] + 3 * (1 - t) ** 2 * t * q[w] + 3 * (1 - t) * t ** 2 * r[w] + t ** 3 * s[w]
      return { transform: `translate(${at('x')}px, ${at('y')}px)` }
    })
    const end = lines.to[i]!
    if (i % across) steps.push({ transform: `translate(${end.x}px, ${end.y}px)` })
    dot.animate(steps, { duration: 1000, easing: 'cubic-bezier(.4, .1, .5, 1)' }).finished.then(land, () => {}).finally(() => dot.remove())
  }, DOTS)

  return (
    <article className={small ? 'cl small' : 'cl'} ref={box}>
      <svg aria-hidden="true">
        {lines.from.flatMap((a, f) => lines.to.map((b, i) => i % across === 0 && <path key={`${f}-${i}`} className={`${tone(i)}${!small && loads[i]?.down ? ' down' : ''}`} d={draw(a, b)} />))}
      </svg>
      <ul className="cl-from" ref={left}>{plates}</ul>
      <ul className="cl-to" ref={right}>
        {to.map((address, i) => {
          const l = loads[i]!
          const v = newest[address]
          const pace = l.down ? say('copiesLive.noAnswer') : l.pace ? paceText(l.pace) : say('copiesLive.quiet')
          return (
            <li key={address} className={`${tone(i)}${l.down ? ' down' : ''}`} title={`${say('copiesLive.portPace', { port: portIn(address), pace })}${v ? `. ${say('copiesLive.last', { request: `${v.method} ${v.path}` })}` : ''}`}>
              <i />
              {!small && <em><Icon name="chevron" size={11} /></em>}
              <b>{portIn(address)}</b>
              {!small && <><span>{pace}</span><small key={v?.n}>{l.down ? say('copiesLive.visitorsGoOthers') : v ? v.path : say('copiesLive.waitsRequest')}</small></>}
            </li>
          )
        })}
      </ul>
    </article>
  )
}

/** Every request, the newest at the bottom. The list follows them until somebody scrolls up. */
export function Requests({ rows, ats, names, tone, onRead }: { rows: FlueVisit[]; ats: string[]; names: string[]; tone: (to: string | null) => string; onRead: (on: boolean) => void }) {
  const knows = useFlue((s) => !s.status || !!s.status.visits)
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const was = useRef(0)
  const finger = useRef(0)
  const slide = useRef<Animation>(undefined)
  /** The newest request at the moment when it stopped, or null while it follows. */
  const [held, setHeld] = useState<FlueVisit | null>(null)
  const newest = rows.at(-1)
  const last = useRef(newest)
  const hold = (on: boolean) => { onRead(on); slide.current?.cancel(); setHeld((h) => (on ? (h ?? newest ?? null) : null)) }
  const toEnd = () => box.current!.scrollHeight - box.current!.clientHeight - box.current!.scrollTop
  // It jumps to the end at once and then slides the rows there, so only a person ever scrolls up.
  useLayoutEffect(() => {
    if (held || !box.current || !list.current) return
    // Somebody just scrolled up, and the news of it is still on its way.
    if (box.current.scrollTop < was.current && toEnd() > 6) return hold(true)
    const left = new DOMMatrix(getComputedStyle(list.current).transform).m42
    slide.current?.cancel()
    const end = () => list.current!.lastElementChild!.getBoundingClientRect().bottom - box.current!.getBoundingClientRect().bottom
    const far = last.current === newest && was.current === 0 ? 0 : Math.min(box.current.clientHeight, Math.max(0, end()) + left)
    last.current = newest
    box.current.scrollTop = box.current.scrollHeight
    was.current = box.current.scrollTop
    if (far > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches) slide.current = list.current.animate([{ transform: `translateY(${far}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2, .8, .3, 1)' })
  }, [newest, held])
  function scrolled() {
    const { scrollTop } = box.current!
    if (toEnd() < (scrollTop > was.current ? NEAR : 6)) { if (held) hold(false) } else if (scrollTop < was.current) hold(true)
    was.current = scrollTop
  }
  /** At the first sign of a scroll, before the next request moves the list. */
  const up = () => { if (!held && box.current!.scrollTop > 0) hold(true) }
  const more = held ? rows.length - 1 - rows.lastIndexOf(held) : 0
  return (
    <section className="cl-list" aria-label={say('copiesLive.requests')}>
      {!knows ? <p>{say('copiesLive.flueDoesNotTell')}</p> : rows.length === 0 ? <p>{say('copiesLive.noRequestsYetOpen')}</p> : (
        <div className="cl-scroll" ref={box} tabIndex={0} onScroll={scrolled} onWheel={(e) => { if (e.deltaY < 0) up() }} onTouchStart={(e) => { finger.current = e.touches[0]!.clientY }} onTouchMove={(e) => { if (e.touches[0]!.clientY > finger.current + 4) up() }}><ol ref={list}>{rows.map((v) => (
          <li key={`${v.time}-${v.n}`} className={tone(v.to)}>
            <time>{new Date(v.time).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })}</time>
            {ats.length > 1 && <span className="cl-host">{names[ats.indexOf(v.at)]}</span>}
            <b>{v.method && <small>{v.method}</small>}<span title={v.path}>{v.path || say('copiesLive.aConnection')}</span></b>
            {v.status > 0 && <em className={v.status >= 400 ? 'bad' : ''} title={ANSWERS[v.status]}>{v.status}</em>}
            <span className="cl-took">{`${v.millis} ms`}</span>
            <u title={v.to ? say('copiesLive.portAnswered', { to: portIn(v.to) }) : say('copiesLive.flueAnsweredByItself')}>{v.to ? portIn(v.to) : 'Flue'}</u>
          </li>
        ))}</ol>
          {held && <div className="cl-more"><button onClick={() => hold(false)}><Icon name="chevron" size={12} /> {more ? say('copiesLive.newFollow', { more }) : say('copiesLive.follow')}</button></div>}
        </div>
      )}
    </section>
  )
}

/** What the numbers mean that people meet most. */
const ANSWERS: Record<number, string> = {
  200: say('copiesLive.fine'), 204: say('copiesLive.fineWithNothingSend'), 206: say('copiesLive.partFile'), 301: say('copiesLive.moved'), 302: say('copiesLive.sentOn'), 304: say('copiesLive.nothingNewSinceLast'), 308: say('copiesLive.sentHttps'),
  400: say('copiesLive.appDidNotUnderstand'), 401: say('copiesLive.notSignedOrNo'), 403: say('copiesLive.notAllowed'), 404: say('copiesLive.nothingThere'), 413: say('copiesLive.tooLarge'), 422: say('copiesLive.appCouldNotUse'), 429: say('copiesLive.tooManyRequests'), 500: say('copiesLive.appMadeMistake'), 502: say('copiesLive.appDidNotAnswer'), 503: say('copiesLive.appBusy'), 504: say('copiesLive.appTookTooLong'),
}
