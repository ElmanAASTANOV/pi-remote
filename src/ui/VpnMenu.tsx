import { say } from '../language'
import { connected } from '../probe/vpn'
import { openSettings } from '../store'
import { connect, disconnect, loadVpns, useVpn } from '../vpn'
import { canSwitch, isOn, mainOf, sayState, SIGNS } from '../vpnWords'
import { Icon } from './icons'
import { Switch } from './settings/parts'
import { Popup } from './WifiMenu'

/** The VPN or virtual network in use, in the menu bar. It only shows up if the device has one. */
export function VpnMenu() {
  const { vpns, busy } = useVpn()
  if (!vpns || vpns.all.length === 0) return null
  const on = connected(vpns)
  const first = mainOf(on)
  const names = on.map((v) => v.name).join(', ')
  return (
    <Popup name="VPN" title={first ? say('vpnMenu.vpn', { names }) : say('vpnMenu.vpnNotConnected')} onOpen={() => void loadVpns()}
      sign={<>{busy?.what === 'up' || busy?.what === 'down' ? <span className="spinner" /> : <span className={first ? 'vp-sign' : 'vp-sign off'}><Icon name={first ? SIGNS[first.kind] : 'vpn'} size={16} /></span>}{first && <span className="vp-name">{first.name}{on.length > 1 && ` +${on.length - 1}`}</span>}</>}>
      {(close) => (
        <>
          <header><b>{say('vpnMenu.vpn2')}</b><small>{on.length ? say('vpnMenu.connected', { n: on.length }) : say('vpnMenu.notConnected')}</small></header>
          {vpns.all.map((v) => {
            const doing = busy?.id === v.id ? busy.what : null
            return (
              <div key={v.id} className={isOn(v) ? 'net now' : 'net now vp-off'}>
                <span className="disc"><Icon name={SIGNS[v.kind]} size={15} /></span>
                <span><b>{v.name}</b><small>{sayState(v, doing)}</small></span>
                {canSwitch(v) && <Switch on={doing === 'up' || (doing !== 'down' && isOn(v))} label={say('vpnMenu.connect', { name: v.name })} disabled={!!busy} onChange={(to) => void (to ? connect(v) : disconnect(v))} />}
              </div>
            )
          })}
          <hr />
          <button className="more" onClick={() => { close(); openSettings('vpn') }}>{say('vpnMenu.vpnSettings')}</button>
        </>
      )}
    </Popup>
  )
}
