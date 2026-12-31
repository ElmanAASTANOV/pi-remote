import type { ReactNode } from 'react'
import { say } from '../../language'
import { useManager } from '../../manager'
import { SELDOM, useSeldom, type Seldom } from '../../pace'
import { Icon, type IconName } from '../icons'
import { PaceBar, useSeen } from '../Monitor'

/** Reads now and then again every so often, as long as somebody can see it. Gives back the bar to choose how often. */
export function useReading(page: Seldom, read: () => Promise<unknown>): ReactNode {
  const { at, reading, again, every, choose } = useSeldom(page, read, useSeen('services'))
  return (
    <PaceBar readAt={at} live={at > 0} own={{ rates: SELDOM, every, choose }}>
      <button className="round" aria-label={say('shared.readNow')} title={say('shared.readNow')} disabled={reading} onClick={again}>{reading && at > 0 ? <span className="spinner" /> : <Icon name="refresh" size={14} />}</button>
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
