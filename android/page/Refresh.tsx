/** How often a page reads the device. Those with live numbers share one choice, and each of those that change seldom has its own. */
import type { ReactNode } from 'react'
import { RATES, setEvery, useMonitor } from '../../src/monitor'
import { SELDOM, usePageVisible, useSeldom, type Seldom } from '../../src/pace'
import { Icon } from '../../src/ui/icons'
import { buzz } from './parts'

const nameOf = (seconds: number) => (seconds < 60 ? `${seconds} s` : `${seconds / 60} min`)
const sayOf = (seconds: number) => (seconds < 60 ? `${seconds} ${seconds === 1 ? 'second' : 'seconds'}` : `${seconds / 60} ${seconds === 60 ? 'minute' : 'minutes'}`)

function Pace({ text = 'Refresh every', rates, every, choose, paused = false, children }: { text?: string; rates: number[]; every: number; choose: (every: number) => void; paused?: boolean; children: ReactNode }) {
  return (
    <div className={paused ? 'refresh is-paused' : 'refresh'}>
      <span>{text}</span>
      <div role="radiogroup" aria-label="Refresh every" style={{ ['--at' as string]: rates.indexOf(every), ['--of' as string]: rates.length }}>
        <i aria-hidden="true" />
        {rates.map((r) => <button key={r} role="radio" aria-checked={r === every} aria-label={sayOf(r)} onClick={() => { buzz(8); choose(r) }}>{nameOf(r)}</button>)}
      </div>
      {children}
    </div>
  )
}

export function RefreshBar() {
  const { every, paused } = useMonitor()
  return (
    <Pace text={paused ? 'Paused' : undefined} rates={RATES} every={every} paused={paused} choose={(r) => { useMonitor.setState({ paused: false }); setEvery(r) }}>
      <button className="refresh-hold" aria-label={paused ? 'Go on' : 'Pause'} onClick={() => { buzz(8); useMonitor.setState({ paused: !paused }) }}><Icon name={paused ? 'play' : 'pause'} size={20} /></button>
    </Pace>
  )
}

/** Reads a page that changes seldom, and gives back the bar to choose how often. */
export function useReading(page: Seldom, read: () => Promise<unknown>): ReactNode {
  const { every, choose, reading, again } = useSeldom(page, read, usePageVisible())
  return (
    <Pace rates={SELDOM} every={every} choose={choose}>
      <button className="refresh-hold" aria-label="Read now" disabled={reading} onClick={() => { buzz(8); again() }}>{reading ? <i className="spinner" /> : <Icon name="refresh" size={20} />}</button>
    </Pace>
  )
}
