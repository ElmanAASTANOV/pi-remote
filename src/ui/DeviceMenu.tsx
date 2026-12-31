import { say } from '../language'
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
    <Popup name={say('deviceMenu.device')} title={host} side="left" onOpen={() => {}} sign={<Logo />}>
      {(close) => {
        const item = (icon: IconName, label: string, run: () => void, disabled = false) => (
          <button className="more with-icon" role="menuitem" disabled={disabled} onClick={() => { close(); run() }}><Icon name={icon} size={16} />{label}</button>
        )
        return (
          <div role="menu" className="device-menu">
            {item('board', say('deviceMenu.about', { host }), () => openSettings('about'))}
            <hr />
            {item('gear', say('deviceMenu.systemSettings'), () => openSettings(useApp.getState().settingsPage))}
            <hr />
            {item('refresh', say('deviceMenu.restart'), askToRestart, !live)}
            {item('power', say('deviceMenu.shutDown'), askToShutDown, !live)}
            <hr />
            {item('leave', say('deviceMenu.disconnectFrom', { host }), leaveDevice)}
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
      <h2>{trial ? say('deviceMenu.tryingNewSpeed', { host }) : say('deviceMenu.restarting', { host })}</h2>
      <p>{trial && seconds > TRIAL_LONG ? say('deviceMenu.speedSeemsBeToo') : seconds > LONG ? say('deviceMenu.hasNotAnsweredWhile') : gone ? say('deviceMenu.startingAppGoesAs') : say('deviceMenu.stoppingPrograms')}</p>
      <time>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</time>
      <button onClick={leaveDevice}>{say('deviceMenu.stopWaiting')}</button>
    </div>
  )
}
