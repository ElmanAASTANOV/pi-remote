import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useManager, type ManagerPage } from '../../manager'
import { useApp } from '../../store'
import { Icon, type IconName } from '../icons'
import { PaceBar, useSeen } from '../Monitor'

/** Seconds between two readings of a page whose facts change seldom. Some of them cost a small Pi a lot. */
const SELDOM = [10, 30, 60, 300]
const USUAL = { units: 30, names: 60, jobs: 60, startup: 60, certs: 300 } satisfies Partial<Record<ManagerPage, number>>
type Seldom = keyof typeof USUAL
const placeOf = (page: Seldom) => `manager-every-${page}`
function savedPace(page: Seldom) {
  const saved = Number(localStorage.getItem(placeOf(page)))
  return SELDOM.includes(saved) ? saved : USUAL[page]
}

/** Reads now and then again every so often, as long as somebody can see it. Gives back the bar to choose how often. */
export function useReading(page: Seldom, read: () => Promise<unknown>): ReactNode {
  const seen = useSeen('services')
  const device = useApp((s) => s.device?.id)
  const [every, setEvery] = useState(() => savedPace(page))
  const [last, setLast] = useState<{ at: number; device: string | undefined }>({ at: 0, device })
  const [asked, setAsked] = useState(0)
  const [reading, setReading] = useState(false)
  const run = useRef(read)
  run.current = read
  const at = last.device === device ? last.at : 0
  const lastAt = useRef(at)
  lastAt.current = at
  const now = useRef(asked)
  useEffect(() => {
    if (!seen) return
    let over = false
    let timer: ReturnType<typeof setTimeout>
    // The next one waits for the answer, so a slow Pi never gets two at once.
    const again = () => {
      setReading(true)
      void run.current().finally(() => {
        if (over) return
        setReading(false)
        setLast({ at: Date.now(), device })
        timer = setTimeout(again, every * 1000)
      })
    }
    // Whoever only looks away for a moment gets the next reading when it is due, and not one more.
    const wait = now.current === asked ? Math.max(0, lastAt.current + every * 1000 - Date.now()) : 0
    now.current = asked
    timer = setTimeout(again, wait)
    return () => {
      over = true
      setReading(false)
      clearTimeout(timer)
    }
  }, [seen, every, device, asked])
  const choose = (seconds: number) => {
    localStorage.setItem(placeOf(page), String(seconds))
    setEvery(seconds)
  }
  return (
    <PaceBar readAt={at} live={at > 0} own={{ rates: SELDOM, every, choose }}>
      <button className="round" aria-label="Read now" title="Read now" disabled={reading} onClick={() => setAsked((n) => n + 1)}>{reading && at > 0 ? <span className="spinner" /> : <Icon name="refresh" size={14} />}</button>
    </PaceBar>
  )
}

export function Hero({ tone, icon, title, about, children, below }: { tone: string; icon: IconName; title: ReactNode; about: ReactNode; children?: ReactNode; below?: ReactNode }) {
  return (
    <header className={`mg-hero ${tone}`}>
      <span className="mg-glow" aria-hidden="true" />
      <div className="mg-hero-top">
        <span className="mg-sign"><Icon name={icon} size={25} /></span>
        <div><h2>{title}</h2><p>{about}</p></div>
        {children}
      </div>
      {below}
    </header>
  )
}

export function Trouble() {
  const problem = useManager((s) => s.problem)
  return problem && <p className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>{problem}</span></p>
}

export const Loading = ({ text }: { text: string }) => <div className="mg-loading" role="status"><i /><i /><i /><i /><span>{text}</span></div>

export const Empty = ({ icon, title, text, children }: { icon: IconName; title: string; text: string; children?: ReactNode }) => (
  <div className="mg-empty"><Icon name={icon} size={30} /><b>{title}</b><p>{text}</p>{children}</div>
)
