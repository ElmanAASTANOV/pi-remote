import { askToRestart, askToShutDown } from '../power'
import { leaveDevice, openSettings, useApp } from '../store'
import { useNow } from './Desktop'
import { Icon, Logo, type IconName } from './icons'
import { Popup } from './WifiMenu'

/** The menu behind the app's sign, for the device as a whole. */
export function DeviceMenu() {
  const host = useApp((s) => s.info!.host)
  const live = useApp((s) => s.live)
  return (
    <Popup name="Device" title={host} side="left" onOpen={() => {}} sign={<Logo />}>
      {(close) => {
        const item = (icon: IconName, label: string, run: () => void, disabled = false) => (
          <button className="more with-icon" role="menuitem" disabled={disabled} onClick={() => { close(); run() }}><Icon name={icon} size={16} />{label}</button>
        )
        return (
          <div role="menu" className="device-menu">
            {item('board', `About ${host}`, () => openSettings('about'))}
            <hr />
            {item('gear', 'System settings…', () => openSettings(useApp.getState().settingsPage))}
            <hr />
            {item('refresh', 'Restart…', askToRestart, !live)}
            {item('power', 'Shut down…', askToShutDown, !live)}
            <hr />
            {item('leave', `Disconnect from ${host}…`, leaveDevice)}
          </div>
        )
      }}
    </Popup>
  )
}

/** Lies over the desktop while the device restarts. */
export function Away() {
  const away = useApp((s) => s.away)
  return away && <Waiting {...away} />
}

const LONG = 4 * 60

/** A normal start takes less than this, also on a first Zero. */
const TRIAL_LONG = 3 * 60

function Waiting({ since, gone, trial }: { since: number; gone: boolean; trial?: boolean }) {
  const host = useApp((s) => s.info!.host)
  const seconds = Math.max(0, Math.floor((useNow(1000) - since) / 1000))
  return (
    <div className="away" role="status" data-tauri-drag-region>
      <div className="away-sign"><Logo /><span className="spinner" /></div>
      <h2>{trial ? `Trying the new speed on ${host}` : `Restarting ${host}`}</h2>
      <p>{trial && seconds > TRIAL_LONG ? 'This speed seems to be too much for it. Unplug the device and plug it in again. It then starts at its old speed, and the app finds it by itself.' : seconds > LONG ? 'It has not answered for a while. Check if it has power and a network. The app keeps looking for it.' : gone ? 'It is starting. The app goes on as soon as it answers.' : 'It is stopping its programs.'}</p>
      <time>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</time>
      <button onClick={leaveDevice}>Stop waiting</button>
    </div>
  )
}
