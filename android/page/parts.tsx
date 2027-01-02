/** The pieces all pages are made of. Everything you tap is at least 48 dots high and wide. */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as Touch, type ReactNode, type TouchEvent } from 'react'
import { create } from 'zustand'
import { say } from '../../src/language'
import { Icon, type IconName } from '../../src/ui/icons'
import { usePageVisible, useReadings } from '../../src/pace'
import { tell } from '../../src/store'
import { buzz } from './buzz'
import { showRecents } from './layers'
import { move, whileMoving } from './move'
import { back, goHome, useBack } from './nav'

export { buzz }

export type Tint = 'teal' | 'blue' | 'green' | 'amber' | 'berry' | 'slate' | 'brick' | 'violet'
export const Badge = ({ icon, tint }: { icon: IconName; tint: Tint }) => <span className={`badge ${tint}`}><Icon name={icon} size={22} /></span>

export const IconButton = ({ icon, label, onClick, className = '', disabled }: { icon: IconName; label: string; onClick: () => void; className?: string; disabled?: boolean }) => (
  <button type="button" className={`icon-button ${className}`} aria-label={label} disabled={disabled} onClick={onClick}><Icon name={icon} size={24} /></button>
)

export const Spinner = ({ text }: { text?: string }) => <span className="wait" role="status"><i className="spinner" />{text}</span>

/** True inside of the first page of an app. */
export const IsFirst = createContext(false)
/** The way to the home screen from the first page of an app. A long press shows all open apps. */
export function HomeButton() {
  const press = usePress(() => { buzz(6); goHome() }, showRecents)
  return <button type="button" className="icon-button round" aria-label={say('parts.homeScreenHoldOpen')} {...press}><Icon name="icons" size={21} /></button>
}

/** The strip at the top of a page. The first page of an app leads to the home screen, all others back. */
export function Bar({ title, note, onBack = back, children }: { title: ReactNode; note?: ReactNode; /** For a page that no app holds. */ onBack?: (() => void) | undefined; children?: ReactNode }) {
  return (
    <header className="bar">
      {useContext(IsFirst) ? <HomeButton /> : <IconButton icon="back" label={say('devicePicker.back')} className="round" onClick={onBack} />}
      <div className="bar-title"><h1>{title}</h1>{note && <small>{note}</small>}</div>
      {children}
    </header>
  )
}

const FAR = 76
/** The part of a page that scrolls. Pulled down from its top, it reads again. */
export function Scroll({ children, onRefresh, className = '' }: { children: ReactNode; onRefresh?: () => Promise<unknown>; className?: string }) {
  const [pull, setPull] = useState(0)
  const [busy, setBusy] = useState(false)
  const from = useRef<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const start = (e: TouchEvent) => void (from.current = onRefresh && !busy && box.current!.scrollTop <= 0 ? e.touches[0]!.clientY : null)
  function move(e: TouchEvent) {
    if (from.current === null) return
    const way = e.touches[0]!.clientY - from.current
    if (way < 0 || box.current!.scrollTop > 0) return setPull(0)
    const next = Math.min(FAR * 1.4, way * 0.45)
    if (next >= FAR && pull < FAR) buzz()
    setPull(next)
  }
  function end() {
    from.current = null
    if (pull >= FAR && onRefresh) {
      setBusy(true)
      void onRefresh().finally(() => setBusy(false))
    }
    setPull(0)
  }
  const shown = busy ? 56 : pull
  return (
    <div className={`scroll ${className}`} ref={box} onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}>
      {onRefresh && shown > 0 && (
        <span className={busy ? 'pull busy' : 'pull'} style={{ transform: `translate(-50%, ${shown}px)`, opacity: Math.min(1, shown / 40) }}>
          {busy ? <i className="spinner" /> : <span style={{ transform: `rotate(${pull * 3.4}deg)` }}><Icon name="refresh" size={20} /></span>}
        </span>
      )}
      {children}
    </div>
  )
}

/** A line of a list. */
export function Row({ lead, title, note, end, onClick, bad }: { lead?: ReactNode; title: ReactNode; note?: ReactNode; end?: ReactNode; onClick?: () => void; bad?: boolean }) {
  const inside = <>{lead}<span className="row-text"><b className={bad ? 'bad' : ''}>{title}</b>{note && <small>{note}</small>}</span>{end}</>
  return onClick ? <button type="button" className="row" onClick={onClick}>{inside}</button> : <div className="row">{inside}</div>
}
export const Next = () => <span className="next"><Icon name="chevron" size={18} /></span>

export function Switch({ on, label, disabled, onChange }: { on: boolean; label: string; disabled?: boolean; onChange: (on: boolean) => void }) {
  return <button type="button" className="switch" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => { buzz(); onChange(!on) }}><i /></button>
}

/** What lies below `row`, or on its page if that does not scroll, comes in from the side it turns to. */
function turnPage(row: Element, way: number) {
  const scroll = row.closest('.scroll')
  let mine: Element = row
  while (scroll && mine.parentElement !== scroll) mine = mine.parentElement!
  const all = [...(scroll ?? row.closest('.page')?.querySelector('.scroll'))?.children ?? []]
  const below = (scroll ? all.slice(all.indexOf(mine) + 1) : all).filter((e) => !e.classList.contains('refresh'))
  void whileMoving(below.slice(0, 7).map((e) => move(e, [{ transform: `translateX(${way * 56}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], 340)))
}

/** The bar at the lower end of an app that has several sides. */
export function Tabs<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; name: string; icon: IconName }[]; onChange: (value: T) => void }) {
  const bar = useRef<HTMLElement>(null)
  const at = options.findIndex((o) => o.value === value)
  const was = useRef(at)
  useLayoutEffect(() => {
    const way = Math.sign(at - was.current)
    was.current = at
    if (way) turnPage(bar.current!, way)
  }, [at])
  return (
    <nav ref={bar} className="tabs" aria-label={label} style={{ '--at': at, '--of': options.length } as CSSProperties}>
      <i aria-hidden="true" />
      {options.map((o) => <button key={o.value} type="button" aria-current={o.value === value ? 'page' : undefined} onClick={() => { buzz(6); onChange(o.value) }}><Icon name={o.icon} size={20} />{o.name}</button>)}
    </nav>
  )
}

/** One of two or three, side by side. */
export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; name: string }[]; onChange: (value: T) => void }) {
  return (
    <div className="segments" role="radiogroup" aria-label={label} style={{ '--at': options.findIndex((o) => o.value === value), '--of': options.length } as CSSProperties}>
      <i aria-hidden="true" />
      {options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => { buzz(6); onChange(o.value) }}>{o.name}</button>)}
    </div>
  )
}

/** Chips to choose one of a few. They scroll sideways when there are more than fit. */
export function Chips<T extends string>({ label, value, options, onChange, turns = false }: { label: string; value: T; /** What lies below is another page for each of them, and comes in from their side. */ turns?: boolean; options: { value: T; name: string; icon?: IconName }[]; onChange: (value: T) => void }) {
  const here = useRef<HTMLButtonElement>(null)
  const at = options.findIndex((o) => o.value === value)
  const was = useRef(at)
  useLayoutEffect(() => {
    const way = Math.sign(at - was.current)
    was.current = at
    const row = here.current?.parentElement
    if (!turns || !way || !row) return
    turnPage(row, way)
  }, [at, turns])
  // Only sideways: scrollIntoView would move the page too.
  useEffect(() => {
    const chip = here.current
    const row = chip?.parentElement
    row?.scrollTo({ left: chip!.offsetLeft - row.offsetLeft - (row.clientWidth - chip!.clientWidth) / 2, behavior: 'smooth' })
  }, [value])
  return (
    <div className="chips" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button type="button" key={o.value} ref={o.value === value ? here : undefined} role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>
          {o.icon && <Icon name={o.icon} size={18} />}{o.name}
        </button>
      ))}
    </div>
  )
}

export const Empty = ({ icon, title, text, children }: { icon: IconName; title: string; text?: string; children?: ReactNode }) => (
  <div className="nothing"><span><Icon name={icon} size={34} /></span><h2>{title}</h2>{text && <p>{text}</p>}{children}</div>
)

/** In place of readings, as long as the device is away. */
export const Restarting = () => <div className="turns"><Empty icon="refresh" title={say('backend.restarting')} text={say('parts.numbersStartAgainOnce')} /></div>

export function copy(text: string, what = say('parts.copied')) {
  buzz()
  void navigator.clipboard.writeText(text).then(() => tell({ text: `${what}.` }), () => tell({ bad: true, text: say('parts.phoneDidNotLet') }))
}

// ---- a tap and a long press

const LONG = 420
/** A long press stands for the right click of a desktop. It stops when the finger moves, so scrolling never sets it off. */
export function usePress(tap: () => void, long: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const from = useRef<[number, number]>([0, 0])
  const done = useRef(false)
  const stop = () => clearTimeout(timer.current)
  useEffect(() => stop, [])
  return {
    onPointerDown: (e: Touch) => {
      done.current = false
      from.current = [e.clientX, e.clientY]
      stop()
      timer.current = setTimeout(() => { done.current = true; buzz(18); long() }, LONG)
    },
    onPointerMove: (e: Touch) => { if (Math.hypot(e.clientX - from.current[0], e.clientY - from.current[1]) > 10) stop() },
    onPointerUp: stop,
    onPointerCancel: stop,
    // Else a tap would follow, and hit what the long press has just opened.
    onTouchEnd: (e: TouchEvent) => { if (done.current && e.cancelable) e.preventDefault() },
    onContextMenu: (e: { preventDefault(): void }) => e.preventDefault(),
    onClick: () => { if (!done.current) tap(); done.current = false },
  }
}

// ---- sheets that come up from the bottom, close to the thumb

/** Goes away by its scrim, the back gesture, or a pull down on its top. */
export function Sheet({ children, onClose, label, role = 'dialog', solid = false }: { children: ReactNode; onClose: () => void; label: string; role?: 'dialog' | 'alertdialog'; /** Needs an answer, so a tap beside it does nothing. */ solid?: boolean }) {
  const [down, setDown] = useState(0)
  const from = useRef<number | null>(null)
  const box = useRef<HTMLElement>(null)
  useBack(true, onClose)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    if (!box.current!.contains(document.activeElement)) box.current!.focus({ preventScroll: true })
    return () => before?.focus?.({ preventScroll: true })
  }, [])
  const drag = {
    onPointerDown: (e: Touch<HTMLElement>) => { from.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId) },
    onPointerMove: (e: Touch) => { if (from.current !== null) setDown(Math.max(0, e.clientY - from.current)) },
    onPointerUp: () => { if (down > 90) onClose(); from.current = null; setDown(0) },
    onPointerCancel: () => { from.current = null; setDown(0) },
  }
  return (
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && !solid && onClose()}>
      <section ref={box} tabIndex={-1} className={down ? 'sheet held' : 'sheet'} role={role} aria-modal="true" aria-label={label} style={{ '--down': `${down}px` } as CSSProperties}>
        <div className="grip" {...drag}><i /></div>
        {children}
      </section>
    </div>
  )
}

export interface Action { label: string; icon: IconName; run: () => void; note?: string; bad?: boolean; disabled?: boolean }
interface Actions { title: string; note?: string; lead?: ReactNode; items: (Action | null)[]; /** Runs when it goes away, after what was chosen. */ onClose?: () => void }
const useActions = create<{ shown: Actions | null }>(() => ({ shown: null }))
/** What a desktop puts into a menu. Null draws a line. */
export const showActions = (shown: Actions) => useActions.setState({ shown })

export function ActionSheet() {
  const shown = useActions((s) => s.shown)
  const close = () => { useActions.setState({ shown: null }); if (shown?.onClose) setTimeout(shown.onClose) }
  if (!shown) return null
  return (
    <Sheet label={shown.title} onClose={close}>
      <header className="sheet-head">{shown.lead}<div><h2>{shown.title}</h2>{shown.note && <small>{shown.note}</small>}</div></header>
      <div className="actions">
        {shown.items.map((a, i) => a === null ? <hr key={i} /> : (
          <button key={a.label} className={a.bad ? 'row bad' : 'row'} disabled={a.disabled} onClick={() => { close(); a.run() }}>
            <Icon name={a.icon} size={22} /><span className="row-text"><b>{a.label}</b>{a.note && <small>{a.note}</small>}</span>
          </button>
        ))}
      </div>
    </Sheet>
  )
}

/** Asks for one line of text, with the keyboard up at once. `check` says what is wrong, or null once it is done. */
export function NameSheet({ title, start = '', button, onClose, check }: { title: string; start?: string; button: string; onClose: () => void; check: (name: string) => string | null }) {
  const [name, setName] = useState(start)
  const [wrong, setWrong] = useState<string | null>(null)
  return (
    <Sheet label={title} onClose={onClose}>
      <form className="sheet-form" onSubmit={(e) => { e.preventDefault(); const w = check(name.trim()); if (w) setWrong(w); else onClose() }}>
        <h2>{title}</h2>
        <Field label={say('bluetooth.name')} value={name} onChange={(v) => { setName(v); setWrong(null) }} focus problem={wrong} mark={start.lastIndexOf('.') > 0 ? start.lastIndexOf('.') : undefined} />
        <div className="answers"><button type="button" className="soft" onClick={onClose}>{say('actions.cancel')}</button><button className="strong">{button}</button></div>
      </form>
    </Sheet>
  )
}

type Kind = 'text' | 'url' | 'numeric' | 'decimal' | 'password'
/** A text box with its name inside. The keyboard fits what goes in, and never corrects a name or an address. */
export function Field({ label, value, onChange, kind = 'text', hint, focus, problem, name, mark, end, required }: {
  label: string; value: string; onChange: (text: string) => void; kind?: Kind; hint?: string; focus?: boolean; problem?: string | null; name?: string; /** Marks the text up to here. */ mark?: number; end?: ReactNode; required?: boolean
}) {
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!focus) return
    box.current!.focus()
    if (mark) box.current!.setSelectionRange(0, mark)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only as it opens
  }, [])
  return (
    <div className={problem ? 'field bad' : 'field'}>
      <label><span>{label}</span>
        <input ref={box} name={name} value={value} type={kind === 'password' ? 'password' : 'text'} inputMode={kind === 'password' ? 'text' : kind} placeholder={hint} required={required}
          autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-invalid={!!problem} onChange={(e) => onChange(e.target.value)} />
      </label>
      {end}
      {problem && <small role="alert">{problem}</small>}
    </div>
  )
}

export function PasswordField({ label = say('devicePicker.password'), value, onChange, hint, focus, fetch }: { label?: string; value: string; onChange: (text: string) => void; hint?: string; focus?: boolean; /** Gets the saved one before it shows. */ fetch?: () => Promise<void> }) {
  const [shown, setShown] = useState(false)
  return (
    <Field label={label} value={value} onChange={onChange} hint={hint} focus={focus} kind={shown ? 'text' : 'password'}
      end={(value || fetch) && <button type="button" className="peek" aria-pressed={shown} onClick={() => { if (!shown) void fetch?.(); setShown(!shown) }}>{shown ? say('parts.hide') : say('dockApps.show')}</button>} />
  )
}

// ---- what the pages of the device settings share

/** Reads now and then, but only while its page is in sight and the app is in front. See src/pace.ts. */
export function useEvery(run: () => unknown, seconds: number) {
  useReadings(async () => { await run() }, seconds, usePageVisible())
}

export const Group = ({ title, note, action, children }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode }) => (
  <section className="group"><div className="group-head"><div><h2>{title}</h2>{note && <small>{note}</small>}</div>{action}</div>{children}</section>
)
export const TextButton = ({ children, onClick, disabled, busy, bad }: { children: ReactNode; onClick: () => void; disabled?: boolean; busy?: boolean; bad?: boolean }) => (
  <button type="button" className={bad ? 'text-button bad' : 'text-button'} disabled={disabled || busy} onClick={onClick}>{busy && <i className="spinner small" />}{children}</button>
)

/** A line with a switch. A tap anywhere on it turns it. */
export function SwitchRow({ lead, title, note, on, disabled, busy, onChange }: { lead?: ReactNode; title: ReactNode; note?: ReactNode; on: boolean; disabled?: boolean; busy?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" className="row switch-row" role="switch" aria-checked={on} disabled={disabled || busy} onClick={() => { buzz(); onChange(!on) }}>
      {lead}<span className="row-text"><b>{title}</b>{note && <small>{note}</small>}</span>{busy && <i className="spinner" />}<span className="switch" aria-checked={on}><i /></span>
    </button>
  )
}

export type Fact = [name: string, value: ReactNode, copies?: boolean]
/** Names and values. One without a value stays out, and a tap copies those that are worth it. */
export function Facts({ facts }: { facts: Fact[] }) {
  return (
    <dl className="facts">
      {facts.filter(([, v]) => v !== null && v !== undefined && v !== false && v !== '').map(([k, v, copies], i) => (
        <div key={`${k}${i}`}><dt>{k}</dt><dd>{copies && typeof v === 'string' ? <button type="button" className="copies" aria-label={say('vpn.copy', { name: v })} onClick={() => copy(v)}>{v}<Icon name="copy" size={16} /></button> : v}</dd></div>
      ))}
    </dl>
  )
}

/** Counts down while the device tries a change that could lock everybody out. */
export function Trial({ until, text }: { until: number | null; text: string }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!until) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [until])
  if (!until) return null
  return (
    <div className="trial" role="status">
      <span><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" /><circle key={until} className="run" cx="18" cy="18" r="15" /></svg><b>{Math.max(0, Math.ceil((until - now) / 1000))}</b></span>
      <p><b>{text}</b><small>{say('ssh.ifNotDeviceTakes')}</small></p>
    </div>
  )
}

/** Seconds left to think, 0 at the end. */
export function useCountdown(seconds: number) {
  const [left, setLeft] = useState(seconds)
  useEffect(() => {
    if (!seconds) return
    const end = Date.now() + seconds * 1000
    const timer = setInterval(() => {
      const now = Math.max(0, Math.ceil((end - Date.now()) / 1000))
      setLeft(now)
      if (now === 0) { clearInterval(timer); buzz(20) }
    }, 200)
    return () => clearInterval(timer)
  }, [seconds])
  return left
}

/** A form in a sheet. `run` gets the button that was pressed and gives back what is wrong, or null when all is done. */
export function FormSheet({ title, text, sign, button, leave = say('actions.cancel'), other, off, wait = 0, start = null, onClose, run, children }: {
  title: string; text?: ReactNode; sign?: ReactNode; button: string; /** The button that closes it. */ leave?: string; other?: string; off?: boolean; /** Seconds before the button works. */ wait?: number; /** What was wrong before it opened. */ start?: string | null
  onClose: () => void; /** False keeps it open without a word. */ run: (button: string) => string | null | undefined | void | false | Promise<string | null | undefined | void | false>; children?: ReactNode
}) {
  const [problem, setProblem] = useState(start)
  const [busy, setBusy] = useState<string | null>(null)
  const left = useCountdown(wait)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const pressed = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ?? 'main'
    const answer = run(pressed)
    let wrong = answer
    if (answer instanceof Promise) { setProblem(null); setBusy(pressed); wrong = await answer; setBusy(null) }
    if (wrong === false) return
    if (!wrong) return onClose()
    buzz(40)
    setProblem(wrong as string)
  }
  return (
    <Sheet label={title} onClose={onClose}>
      <form className="sheet-form" onSubmit={(e) => void submit(e)} onInput={() => setProblem(null)}>
        {sign}
        <h2>{title}</h2>
        {text && <p>{text}</p>}
        {children}
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className={other ? 'answers tall' : 'answers'}>
          {!other && <button type="button" className="soft" onClick={onClose}>{leave}</button>}
          <button className="strong" value="main" disabled={off || left > 0 || busy !== null}>{busy === 'main' && <i className="spinner" />}{left ? say('guard.in', { button, left }) : button}</button>
          {other && <button className="soft" value="other" disabled={off || left > 0 || busy !== null}>{busy === 'other' && <i className="spinner" />}{other}</button>}
          {other && <button type="button" className="text-button" onClick={onClose}>{say('actions.cancel')}</button>}
        </div>
      </form>
    </Sheet>
  )
}

/** Room for several lines, with a button that takes what was copied. */
export function LongField({ label, value, onChange, hint, rows = 4, focus, onPaste }: { label: string; value: string; onChange: (text: string) => void; hint?: string; rows?: number; focus?: boolean; onPaste?: () => void }) {
  return (
    <div className="field long">
      <label><span>{label}</span><textarea rows={rows} value={value} placeholder={hint} autoFocus={focus} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => onChange(e.target.value)} /></label>
      {onPaste && <button type="button" className="peek" onClick={onPaste}>{say('clipboard.paste')}</button>}
    </div>
  )
}
