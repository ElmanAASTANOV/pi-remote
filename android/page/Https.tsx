/** Addresses with https for your apps, over Tailscale, and the certificates on the device. */
import { useEffect, useState } from 'react'
import { loadHttps, openPage, renew, setHttps, useHttps } from '../../src/https'
import { deviceNow } from '../../src/manager'
import { daysLeft, type Certificate } from '../../src/probe/https'
import { titleOf } from '../../src/probe/services'
import { leaveServices, openServices, useServices } from '../../src/services'
import { useApp } from '../../src/store'
import { Icon } from '../../src/ui/icons'
import { open } from './nav'
import { Badge, Bar, copy, Field, FormSheet, Group, Next, Row, Scroll, showActions, Spinner, SwitchRow, TextButton, useEvery } from './parts'

const SOON = 30

export function HttpsPage() {
  const { facts, problem, ask, busy } = useHttps()
  const list = useServices((s) => s.list)
  const live = useApp((s) => s.live)
  const [adding, setAdding] = useState(false)
  useEvery(loadHttps, 30)
  // The apps come from Stoker. If it is not there, the list stays empty.
  useEffect(() => {
    if (!live) return
    void openServices()
    return leaveServices
  }, [live])
  const now = deviceNow()
  const apps = (list?.services ?? []).flatMap((s) => s.ports.map((port) => ({ title: titleOf(s), node: s.runner === 'node', port, many: s.ports.length > 1 })))
  const others = facts?.addresses.filter((a) => !apps.some((x) => x.port === a.to)) ?? []
  const late = facts?.certificates.filter((c) => daysLeft(c, now) < SOON).length ?? 0
  const safe = facts?.addresses.length ?? 0
  const address = (url: string, everybody: boolean) => showActions({ title: url.replace('https://', ''), note: everybody ? 'Everybody on the internet can open it' : 'For your devices in Tailscale', items: [{ label: 'Open it', icon: 'network', run: () => openPage(url) }, { label: 'Copy the address', icon: 'copy', run: () => copy(url, 'Address copied') }] })
  return (
    <>
      <Bar title="Secure addresses" />
      <Scroll onRefresh={() => loadHttps()}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!facts ? !problem && <Spinner text="Looking for certificates…" /> : (
          <>
            <section className={late ? 'hero brick' : safe ? 'hero green' : 'hero none'}>
              <span className={safe && !late ? 'big-lock on' : 'big-lock'} aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 11V7.500a4 4 0 0 1 8 0V11" /><rect x="5" y="11" width="14" height="9.500" rx="2.400" /><circle cx="12" cy="15.700" r="1.400" /></svg></span>
              <h2>{late ? `${late === 1 ? 'One certificate ends' : `${late} certificates end`} soon` : safe ? `${safe} ${safe === 1 ? 'address' : 'addresses'} with https` : facts.name ? 'https for your apps' : 'Certificates on this Pi'}</h2>
              <p>{facts.name ? 'Nobody on the way can read along, and the browser shows a lock.' : 'A web server needs one for https. Here you see how long each one lasts.'}</p>
            </section>
            {ask && <div className="strip"><p><b>Tailscale wants your yes first.</b> Allow https for your network on its page, then try {ask.title} again.</p><span><button className="soft" onClick={() => openPage(ask.link)}>Open the page</button><button className="soft" disabled={busy.has(ask.port)} onClick={() => void setHttps(ask.title, ask.port, true)}>Try again</button></span></div>}
            {facts.name && (
              <Group title="Your apps" note="For your devices in Tailscale, at home and away" action={<TextButton onClick={() => setAdding(true)}>Add</TextButton>}>
                <div className="card list">
                  {apps.map((a) => {
                    const at = facts.addresses.find((x) => x.to === a.port)
                    return (
                      <div key={`${a.title}${a.port}`}>
                        <SwitchRow lead={<Badge icon={a.node ? 'node' : 'program'} tint={a.node ? 'green' : 'amber'} />} title={`${a.title}${a.many ? `, port ${a.port}` : ''}`} note={at ? 'Has https' : busy.has(a.port) ? 'Setting it up…' : `Only http, on port ${a.port}`} on={!!at} busy={busy.has(a.port)} onChange={(on) => void setHttps(a.title, a.port, on)} />
                        {at && <button className="row url" onClick={() => address(at.url, at.open)}><Icon name="lock" size={17} /><span>{at.url.replace('https://', '')}</span>{at.open && <span className="tag bad">Internet</span>}</button>}
                      </div>
                    )
                  })}
                  {others.map((a) => (
                    <div key={a.port}>
                      {a.to ? <SwitchRow lead={<Badge icon="program" tint="slate" />} title={`Port ${a.to}`} note="Has https" on busy={busy.has(a.to)} onChange={() => void setHttps(`Port ${a.to}`, a.to!, false)} /> : <Row lead={<Badge icon="lock" tint="slate" />} title="Something else" />}
                      <button className="row url" onClick={() => address(a.url, a.open)}><Icon name="lock" size={17} /><span>{a.url.replace('https://', '')}</span>{a.open && <span className="tag bad">Internet</span>}</button>
                    </div>
                  ))}
                  {!apps.length && !others.length && <Row title="No app yet" note="Add a program by its port." />}
                </div>
              </Group>
            )}
            <Group title="Certificates on the Pi" action={facts.hidden && <TextButton onClick={() => void loadHttps(true)}>Show all</TextButton>}>
              <div className="card list">
                {facts.certificates.map((c) => <Cert key={c.path} cert={c} now={now} canRenew={facts.canRenew} />)}
                {!facts.certificates.length && <Row title={facts.hidden ? 'Only an administrator can see them' : 'None here'} note={facts.hidden ? 'Show all asks for your password.' : 'A web server or certbot puts them here.'} />}
              </div>
            </Group>
          </>
        )}
      </Scroll>
      {adding && facts && <Another ports={facts.ports} taken={[...apps.map((a) => a.port), ...others.flatMap((a) => a.to ?? [])]} onClose={() => setAdding(false)} />}
    </>
  )
}

/** For what runs without Stoker, such as Home Assistant. */
function Another({ ports, taken, onClose }: { ports: number[]; taken: number[]; onClose: () => void }) {
  const [text, setText] = useState('')
  const port = Number(text)
  return (
    <FormSheet title="https for another program" text={text && !ports.includes(port) ? 'Nothing uses this port right now.' : text ? 'Something uses this port. Good.' : 'Type the port it uses on the Pi.'} button="Add https" off={!text} onClose={onClose}
      run={() => (port < 1 || port > 65_535 ? 'A port is a number up to 65535.' : taken.includes(port) ? 'It is on the list already.' : void setHttps(`Port ${port}`, port, true))}>
      <Field label="Port" value={text} onChange={(t) => setText(t.replace(/\D/g, '').slice(0, 5))} kind="numeric" hint="8123" focus />
    </FormSheet>
  )
}

function Cert({ cert: c, now, canRenew }: { cert: Certificate; now: number; canRenew: boolean }) {
  const busy = useHttps((s) => s.busy.has(c.certbot ?? ''))
  const left = daysLeft(c, now)
  const part = Math.min(1, Math.max(0, (c.until - now) / Math.max(1, c.until - c.from)))
  const until = new Date(c.until).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  const more = () => showActions({ title: c.names[0]!, note: [c.names.slice(1).join(', '), c.by === 'itself' ? 'Signed by itself. Browsers warn about it.' : `By ${c.by}`].filter(Boolean).join('. '), items: [
    ...(c.certbot && canRenew ? [{ label: 'Renew now', icon: 'refresh' as const, note: left < SOON ? undefined : 'certbot does it by itself in time', disabled: busy, run: () => void renew(c.certbot!) }] : []),
    { label: 'Show the file', icon: 'folder', run: () => open({ is: 'folder', path: c.path.slice(0, c.path.lastIndexOf('/')), as: c.certbot ? 'root' : null }, 'files') },
  ] })
  return (
    <Row lead={<span className={`ring ${left < 7 ? 'bad' : left < SOON ? 'soon' : 'good'}`} role="img" aria-label={left < 0 ? 'Ended' : `${left} days left`}><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" /><circle className="run" cx="50" cy="50" r="44" pathLength={100} strokeDasharray={`${part * 100} 100`} /></svg><b>{left < 0 ? 0 : left > 999 ? '999' : left}</b></span>}
      title={c.names[0]} note={`${left < 0 ? 'Ended' : 'Until'} ${until}`} end={busy ? <i className="spinner" /> : <Next />} onClick={more} />
  )
}
