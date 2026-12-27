/** How often the pages with live numbers read the device. One choice for all of them, as in the System Monitor of the desktop. */
import { backend } from '../../src/backend'
import { RATES, setEvery, useMonitor } from '../../src/monitor'
import { Icon } from '../../src/ui/icons'
import { buzz } from './parts'

// The list of services knows only one speed on the desktop. Here it keeps to the same choice.
const follow = backend.stokerWatch
backend.stokerWatch = (id, watch, _seconds, onList) => follow(id, watch, useMonitor.getState().every, onList)

export function RefreshBar() {
  const { every, paused } = useMonitor()
  return (
    <div className={paused ? 'refresh is-paused' : 'refresh'}>
      <span>{paused ? 'Paused' : 'Refresh every'}</span>
      <div role="radiogroup" aria-label="Refresh every" style={{ ['--at' as string]: RATES.indexOf(every), ['--of' as string]: RATES.length }}>
        <i aria-hidden="true" />
        {RATES.map((r) => <button key={r} role="radio" aria-checked={r === every} aria-label={r === 1 ? '1 second' : `${r} seconds`} onClick={() => { buzz(8); useMonitor.setState({ paused: false }); setEvery(r) }}>{r} s</button>)}
      </div>
      <button className="refresh-hold" aria-label={paused ? 'Go on' : 'Pause'} onClick={() => { buzz(8); useMonitor.setState({ paused: !paused }) }}><Icon name={paused ? 'play' : 'pause'} size={20} /></button>
    </div>
  )
}
