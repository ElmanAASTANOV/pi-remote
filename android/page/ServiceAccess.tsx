/** Who gets to a service, and how: its addresses, https in Tailscale, and what the firewall lets through. */
import { useEffect } from 'react'
import { say } from '../../src/language'
import { askToStart } from '../../src/firewall'
import { addressesOf, knowsFlue, openSite, useFlue, useKnown } from '../../src/flue'
import { loadHttps, openPage, setHttps, useHttps } from '../../src/https'
import { placesOf } from '../../src/probe/firewall'
import { copyPorts, titleOf, type Service } from '../../src/probe/services'
import { openUrl, webAddress } from '../../src/services'
import { Icon } from '../../src/ui/icons'
import { useWall } from '../../src/ui/ServiceReach'
import { AppWays } from './Firewall'
import { open } from './nav'
import { Badge, copy, Group, IconButton, Next, Row, TextButton } from './parts'

type Way = ReturnType<typeof addressesOf>[number]

export function Address({ address: { url, inside, way }, on, copies, more = 0, show }: { address: Way; on: boolean; copies: number; more?: number; show?: () => void }) {
  return (
    <div className="address">
      <button disabled={!on} onClick={() => openUrl(url)}><Icon name={url.startsWith('https') ? 'lock' : 'network'} size={20} /><span className="row-text"><b>{url.replace(/^https?:\/\//, '')}</b>{inside !== null && <small>{copies > 1 && way ? say('serviceAccess.goesCopies', { copies }) : say('service.goesPort', { inside })}</small>}</span></button>
      {more > 0 && <TextButton onClick={show!}>{say('serviceAccess.more', { more })}</TextButton>}
      <IconButton icon="copy" label={say('serviceAccess.copy', { url })} onClick={() => copy(url, say('https.addressCopied'))} />
      {!show && way?.at === 'site' && <IconButton icon="edit" label={say('service.change', { url })} onClick={() => void openSite({ host: way.site.host })} />}
    </div>
  )
}

export function Access({ service: s, on, give }: { service: Service; on: boolean; give: () => void }) {
  const known = useKnown()
  const flue = useFlue((x) => x.flue)
  const f = useWall(s.pid)
  const { facts, busy } = useHttps()
  useEffect(() => { if (!useHttps.getState().facts) void loadHttps() }, [])
  const ways = addressesOf(s, known, webAddress)
  const ports = copyPorts(s)
  const app = f?.apps.find((a) => a.service === s.name)
  return (
    <>
      <Group title={say('web.addresses')} action={knowsFlue() && flue && s.ports.length > 0 && <TextButton onClick={give}>{say('localNames.addName')}</TextButton>}>
        {ways.map((w) => <Address key={w.key} address={w} on={on} copies={ports.length} />)}
        {!ways.length && <p className="hint">{say('serviceAccess.hasNoPortSo')}</p>}
        {facts?.name && s.ports.length > 0 && (
          <div className="card list">{s.ports.map((port) => {
            const safe = facts.addresses.find((a) => a.to === port)
            return safe
              ? <Row key={port} lead={<Badge icon="lock" tint="violet" />} title={safe.url.replace('https://', '')} note={say('serviceAccess.httpsDevicesTailscale')} end={<Next />} onClick={on ? () => openPage(safe.url) : undefined} />
              : <div key={port} className="row"><Badge icon="mesh" tint="violet" /><span className="row-text"><b>{s.ports.length > 1 ? say('serviceAccess.httpsPort', { port }) : 'https'}</b><small>{say('https.devicesTailscale')}</small></span><button className="soft" disabled={busy.has(port)} onClick={() => void setHttps(titleOf(s), port, true)}>{busy.has(port) && <i className="spinner" />}{say('serviceAccess.add')}</button></div>
          })}</div>
        )}
      </Group>
      {f && !f.on ? (
        <div className="strip"><Icon name="shield" size={22} /><p>{say('serviceAccess.firewallOffSoEverybody')}</p><button className="soft" onClick={askToStart}>{say('jobs.turnItOn')}</button></div>
      ) : f && app ? <div className="access"><AppWays app={app} places={placesOf(f)} /></div>
        : f && <Row lead={<Badge icon="shield" tint="berry" />} title={say('gates.firewall')} note={say('serviceAccess.doesNotKnowApp')} end={<Next />} onClick={() => open({ is: 'firewall' })} />}
    </>
  )
}
