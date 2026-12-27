import { useEffect, useRef, type ReactNode } from 'react'
import { useManager } from '../../manager'
import { useApp } from '../../store'
import { Icon, type IconName } from '../icons'
import { usePageVisible } from '../Monitor'

/** Reads now and then again every few seconds, as long as somebody can see it. */
export function useReading(read: () => Promise<unknown>, seconds: number) {
  const hidden = useApp((s) => !s.windows.some((w) => w.app === 'services' && !w.minimized))
  const seen = usePageVisible() && !hidden
  const device = useApp((s) => s.device?.id)
  const run = useRef(read)
  run.current = read
  useEffect(() => {
    if (!seen) return
    let over = false
    let timer: ReturnType<typeof setTimeout>
    // The next one waits for the answer, so a slow Pi never gets two at once.
    const again = () => void run.current().finally(() => { if (!over) timer = setTimeout(again, seconds * 1000) })
    again()
    return () => {
      over = true
      clearTimeout(timer)
    }
  }, [seen, seconds, device])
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
