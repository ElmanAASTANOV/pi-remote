/** Addresses with https for your apps, over Tailscale, and the certificates on the device. */
import { dates, rich, say } from '../../src/language'
import { useUpdateOf } from '../../src/shop'
import { useEffect, useRef, useState } from 'react'
import { addCertificate, askToRemoveCertificate, dayOf, guideAt, knowsFlue, loadExtras, loadFlue, lockOf, openSite, readCertificate, saveHomeCertificate, setLock, SOON, unlock, useFlue, type GivenCertificate } from '../../src/flue'
import { loadHttps, openPage, renew, setHttps, useHttps } from '../../src/https'
import { deviceNow } from '../../src/manager'
import { urlOf, type FlueSettings, type FlueSite } from '../../src/probe/flue'
import { daysLeft, type Certificate } from '../../src/probe/https'
import { idFor, titleOf } from '../../src/probe/services'
import { leaveServices, openServices, openUrl, useServices, webHost } from '../../src/services'
import { useApp } from '../../src/store'
import { Code } from '../../src/ui/Code'
import { Icon } from '../../src/ui/icons'
import { Scheme } from '../../src/ui/Scheme'
import { open } from './nav'
import { Badge, Bar, copy, Field, FormSheet, Group, Next, Row, Scroll, Sheet, showActions, Spinner, SwitchRow, TextButton } from './parts'
import { useReading } from './Refresh'
import { SiteBadge, AppBadge, UpdateStrip, useApps, WallHints } from './WebParts'

export function HttpsPage() {
  const { facts, problem, ask, busy } = useHttps()
  const list = useServices((s) => s.list)
  const live = useApp((s) => s.live)
  const [adding, setAdding] = useState(false)
  const [giving, setGiving] = useState(false)
  const flue = useFlue()
  const old = useUpdateOf('flue')
  const running = useApps()
  const pace = useReading('certs', loadHttps)
  // The apps come from Stoker. If it is not there, the list stays empty.
  useEffect(() => {
    if (!live) return
    void openServices()
    if (knowsFlue()) void loadFlue().then((there) => { if (there) void loadExtras() })
    return leaveServices
  }, [live])
  const now = deviceNow()
  const apps = (list?.services ?? []).filter((s) => s.name !== 'flue').flatMap((s) => s.ports.map((port) => ({ title: titleOf(s), node: s.runner === 'node', port, many: s.ports.length > 1 })))
  const others = facts?.addresses.filter((a) => !apps.some((x) => x.port === a.to)) ?? []
  // Flue renews its own in time.
  const given = flue.certificates.filter((c) => !c.home)
  const late = [...(facts?.certificates ?? []).map((c) => c.until), ...given.map((c) => c.until * 1000)].filter((until) => daysLeft({ until }, now) < SOON).length
  const sites = flue.settings?.site ?? []
  const locked = flue.settings?.https ? sites.filter((s) => s.host !== '*' && s.certificate) : []
  const safe = (facts?.addresses.length ?? 0) + locked.length
  const ways = !!facts?.name || !!flue.settings
  const address = (url: string, everybody: boolean) => showActions({ title: url.replace('https://', ''), note: everybody ? say('https.everybodyInternetCanOpen') : say('https.devicesTailscale'), items: [{ label: say('https.openIt'), icon: 'network', run: () => openPage(url) }, { label: say('https.copyAddress'), icon: 'copy', run: () => copy(url, say('https.addressCopied')) }] })
  return (
    <>
      <Bar title={say('find.secureAddresses')} />
      <Scroll onRefresh={async () => { await loadHttps(); if (await loadFlue()) await loadExtras() }}>
        {pace}
        {[problem, flue.problem].filter(Boolean).map((p) => <p key={p} className="problem" role="alert">{p}</p>)}
        {!facts ? !problem && <Spinner text={say('certificates.lookingCertificates')} /> : (
          <>
            <section className={late ? 'hero brick' : safe ? 'hero green' : 'hero none'}>
              <span className={safe && !late ? 'big-lock on' : 'big-lock'} aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 11V7.500a4 4 0 0 1 8 0V11" /><rect x="5" y="11" width="14" height="9.500" rx="2.400" /><circle cx="12" cy="15.700" r="1.400" /></svg></span>
              <h2>{late ? say('certificates.endSoon', { n: late }) : safe ? say('https.withHttps', { n: safe }) : ways ? say('find.httpsApps') : say('https.certificatesDevice')}</h2>
              <p>{ways ? say('certificates.httpsAlsoCalledTls') : say('https.webServerNeedsOne')}</p>
            </section>
            <AtHome f={flue.settings} sites={sites} />
            {flue.settings && locked.length > 0 && <WallHints f={flue.settings} apps={running} only={[flue.settings.https]} />}
            {locked.some((s) => s.certificate === 'home') && <Trust old={!!old} />}
            {ask && <div className="strip"><p>{rich('certificates.tailscaleWantsYesFirst', { title: ask.title })}</p><span><button className="soft" onClick={() => openPage(ask.link)}>{say('certificates.openPage')}</button><button className="soft" disabled={busy.has(ask.port)} onClick={() => void setHttps(ask.title, ask.port, true)}>{say('appWindow.tryAgain')}</button></span></div>}
            {facts.name && (
              <Group title={say('certificates.homeAway')} note={say('https.ownDevicesTailscaleThey')} action={<TextButton onClick={() => setAdding(true)}>{say('backup.add')}</TextButton>}>
                <div className="card list">
                  {apps.map((a) => {
                    const at = facts.addresses.find((x) => x.to === a.port)
                    return (
                      <div key={`${a.title}${a.port}`}>
                        <SwitchRow lead={<Badge icon={a.node ? 'node' : 'program'} tint={a.node ? 'green' : 'amber'} />} title={a.many ? say('https.titlePort', { title: a.title, port: a.port }) : a.title} note={at ? say('certificateParts.encrypted') : busy.has(a.port) ? say('certificates.settingUp') : say('https.notEncryptedPort', { port: a.port })} on={!!at} busy={busy.has(a.port)} onChange={(on) => void setHttps(a.title, a.port, on)} />
                        {at && <button className="row url" onClick={() => address(at.url, at.open)}><Icon name="lock" size={17} /><span><Scheme on />{at.url.replace('https://', '')}</span>{at.open && <span className="tag bad">{say('firewall.internet')}</span>}</button>}
                      </div>
                    )
                  })}
                  {others.map((a) => (
                    <div key={a.port}>
                      {a.to ? <SwitchRow lead={<Badge icon="program" tint="slate" />} title={say('certificates.port', { to: a.to })} note={say('https.hasHttps')} on busy={busy.has(a.to)} onChange={() => void setHttps(say('certificates.port', { to: a.to }), a.to!, false)} /> : <Row lead={<Badge icon="lock" tint="slate" />} title={say('certificates.somethingElse')} />}
                      <button className="row url" onClick={() => address(a.url, a.open)}><Icon name="lock" size={17} /><span><Scheme on />{a.url.replace('https://', '')}</span>{a.open && <span className="tag bad">{say('firewall.internet')}</span>}</button>
                    </div>
                  ))}
                  {!apps.length && !others.length && <Row title={say('https.noAppYet')} note={say('https.addProgramByPort')} />}
                </div>
              </Group>
            )}
            {(given.length > 0 || sites.length > 0) && <Group title={say('https.ownCertificates')} note={say('https.namesInternetSuchAs')} action={<TextButton onClick={() => setGiving(true)}>{say('backup.add')}</TextButton>}>
              <div className="card list">{given.map((c) => <Row key={c.name} lead={<DaysLeft from={c.from * 1000} until={c.until * 1000} now={now} />} title={c.hosts[0] ?? c.name} note={say(c.until * 1000 < now ? 'https.endedDay' : 'https.untilDay', { day: dayOf(c.until * 1000) })} end={<Next />} onClick={() => showActions({ title: c.hosts.join(', ') || c.name, note: say('certificates.addedByAs', { name: c.name }), items: [{ label: say('https.removeIt'), icon: 'trash', bad: true, run: () => askToRemoveCertificate(c.name) }] })} />)}{!given.length && <Row title={say('https.noneYet')} note={say('https.namesHomeNeedNone')} />}</div>
            </Group>}
            <Group title={say('https.certificatesDevice2')} action={facts.hidden && <TextButton onClick={() => void loadHttps(true)}>{say('https.showAll')}</TextButton>}>
              <div className="card list">
                {facts.certificates.map((c) => <Cert key={c.path} cert={c} now={now} canRenew={facts.canRenew} />)}
                {!facts.certificates.length && <Row title={facts.hidden ? say('https.onlyAdministratorCanSee') : say('certificates.noneHere')} note={facts.hidden ? say('https.showAllAsksPassword') : say('https.webServerOrCertbot')} />}
              </div>
            </Group>
          </>
        )}
      </Scroll>
      {giving && <GiveCertificate onClose={() => setGiving(false)} />}
      {adding && facts && <Another ports={facts.ports} taken={[...apps.map((a) => a.port), ...others.flatMap((a) => a.to ?? [])]} onClose={() => setAdding(false)} />}
    </>
  )
}

function DaysLeft({ from, until, now }: { from: number; until: number; now: number }) {
  const left = daysLeft({ until }, now)
  const part = Math.min(1, Math.max(0, (until - now) / Math.max(1, until - from)))
  return <span className={`ring ${left < 7 ? 'bad' : left < SOON ? 'soon' : 'good'}`} role="img" aria-label={left < 0 ? say('certificateParts.ended') : say('certificateParts.daysLeft', { left })}><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" /><circle className="run" cx="50" cy="50" r="44" pathLength={100} strokeDasharray={`${part * 100} 100`} /></svg><b>{left < 0 ? 0 : left > 999 ? '999' : left}</b></span>
}

/** The names that Flue leads by, each with a lock to turn on and off. */
function AtHome({ f, sites }: { f: FlueSettings | null; sites: FlueSite[] }) {
  const { flue, locked } = useFlue()
  if (!flue) return null
  const one = (title: string, note: string, run: () => void) => <div className="card list"><Row lead={<Badge icon={locked ? 'key' : 'lock'} tint="green" />} title={title} note={note} end={<Next />} onClick={run} /></div>
  return (
    <Group title={say('homeLocks.atHome')} note={sites.length ? say('homeLocks.everybodyNetwork') : undefined} action={f && sites.length > 0 && <TextButton onClick={() => void openSite({ host: null })}>{say('https.new')}</TextButton>}>
      {!flue.version ? one(say('https.addressWithLock'), say('https.suchAsPhotosLocal'), () => open({ is: 'web' }))
        : locked ? one(say('homeLocks.showAddresses'), say('https.typePasswordOnce'), unlock)
          : !f ? <Spinner /> : !sites.length ? one(say('homeLocks.makeFirstAddress'), say('https.suchAsPhotosLocal2'), () => void openSite({ host: null }))
            : <div className="card list">{sites.toSorted((a, b) => Number(a.host === '*') - Number(b.host === '*')).map((s) => <HomeLock key={s.host} f={f} site={s} />)}</div>}
    </Group>
  )
}

function HomeLock({ f, site }: { f: FlueSettings; site: FlueSite }) {
  const certificates = useFlue((s) => s.certificates)
  const apps = useServices((s) => s.list)?.services ?? []
  const [busy, setBusy] = useState<'on' | 'off' | null>(null)
  const [giving, setGiving] = useState(false)
  const { app, opens, on, late, every, home, own, says } = lockOf(f, site, certificates, apps, deviceNow())
  async function put(certificate: string | null) {
    setBusy(certificate ? 'on' : 'off')
    await setLock(site.host, certificate)
    setBusy(null)
  }
  const change = (to: boolean) => void (!to ? put(null) : home || own ? put(home ? 'home' : own!.name) : setGiving(true))
  const lead = app ? <AppBadge runner={app.runner} /> : <SiteBadge />
  // It changes with the tap, as making the certificate takes a moment.
  const shown = busy ? busy === 'on' : on
  const url = urlOf(f, site, webHost())
  const title = <><Scheme on={shown} />{url.replace(/^https?:\/\//, '')}</>
  const note = busy === 'on' ? say('homeLocks.makingCertificate') : busy === 'off' ? say('homeLocks.turningOff') : say('homeLocks.opens', { opens })
  const give = () => void openSite({ host: null, ...(app ? { app: app.name } : site.files ? { website: true, folder: site.files } : {}) })
  return (
    <div className="home-lock">
      {every ? <Row lead={lead} title={title} note={note} />
        : <SwitchRow lead={lead} title={title} note={note} on={shown} busy={!!busy} onChange={change} />}
      <button className={late ? 'row url late' : 'row url'} onClick={() => (every ? give() : late ? setGiving(true) : openUrl(url))}><Icon name={every ? 'plus' : late ? 'warning' : on ? 'lock' : 'network'} size={17} /><span className={on || late || every ? '' : 'plain'}>{late ? say('https.addNewOne', { says }) : every ? say('https.giveNameOwnSo') : on ? say('https.encrypted', { says }) : say('https.notEncrypted', { says })}</span></button>
      {giving && <GiveCertificate host={site.host} name={late ? site.certificate : undefined} onClose={(name) => { setGiving(false); if (name && name !== site.certificate) void put(name) }} />}
    </div>
  )
}

/** Browsers know nothing of a certificate made at home until somebody tells them. The guide of Flue shows each step. */
function Trust({ old }: { old: boolean }) {
  const [others, setOthers] = useState(false)
  const guide = old ? null : guideAt()
  return (
    <Group title={say('trustDevices.stopBrowsersWarning')} note={say('trustDevices.onceEachDevice')}>
      {old && <><UpdateStrip /><p className="hint">{say('https.withNewFluePage')}</p></>}
      <div className="card list">
        {guide ? <><Row lead={<Badge icon="phone" tint="teal" />} title={say('https.thisPhone')} note={say('https.pageShowsEachStep')} end={<Next />} onClick={() => openUrl(guide.code)} /><Row lead={<Badge icon="mac" tint="blue" />} title={say('localNames.anotherDevice')} note={say('https.showCodeScan')} end={<Next />} onClick={() => setOthers(true)} /></>
          : <Row lead={<Badge icon="download" tint="teal" />} title={say('trustDevices.saveCertificate')} note={say('https.thenOpenSettingsAndroid')} onClick={() => void saveHomeCertificate()} />}
      </div>
      <p className="hint under">{say('trustDevices.countsOnlyNamesHome')}</p>
      {others && guide && (
        <Sheet label={say('localNames.anotherDevice')} onClose={() => setOthers(false)}>
          <div className="sheet-form"><h2>{say('https.pointCameraHere')}</h2><p>{say('https.orTypeAddressThere')}</p><Code text={guide.code} />
            <button className="made-key" onClick={() => copy(guide.text, say('https.addressCopied'))}><code>{guide.text.replace('http://', '')}</code><Icon name="copy" size={20} /></button>
            <div className="answers"><button className="soft" onClick={() => setOthers(false)}>{say('bluetooth.done')}</button></div></div>
        </Sheet>
      )}
    </Group>
  )
}

/** A certificate from elsewhere, for a name that is not at home. `host` is the address that waits for it. */
function GiveCertificate({ host, name: old = '', onClose }: { host?: string; name?: string; onClose: (added: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const added = useRef<string | null>(null)
  const [name, setName] = useState(old || (host ? idFor(host) : ''))
  const [files, setFiles] = useState<GivenCertificate | null>(null)
  async function take(list: FileList | null) {
    if (!list?.length) return
    const given = await readCertificate([...list])
    setFiles(given)
    if (!name) setName(given.name)
  }
  async function save() {
    const refused = await addCertificate(idFor(name), files!.pem)
    if (!refused) added.current = idFor(name)
    return refused
  }
  return (
    <FormSheet title={host ? say('https.aCertificateFor', { host }) : say('https.ownCertificate')} text={host ? say('https.nameInternetSoFlue') : say('https.nameInternetSuchAs')} button={host ? say('https.addLock') : say('certificateParts.addIt')} off={!files?.pem || !!files.wrong || !name.trim()} onClose={() => onClose(added.current)} run={save}>
      <button type="button" className="pick-files" onClick={() => input.current!.click()}><span><Icon name={files?.pem && !files.wrong ? 'check' : 'lock'} size={28} /></span><b>{files?.names.join(', ') ?? say('certificateParts.chooseCertificateKey')}</b><small>{files ? say('serviceForm.chooseOthers') : say('https.twoFilesOrOne')}</small></button>
      <input ref={input} type="file" multiple hidden aria-label={say('certificateParts.certificateKey')} onChange={(e) => { void take(e.target.files); e.target.value = '' }} />
      {files?.wrong && <p className="problem" role="alert">{files.wrong}</p>}
      {!host && !old && <Field label={say('https.nameFindList')} value={name} hint="my-domain" onChange={setName} />}
    </FormSheet>
  )
}

/** For what runs without Stoker, such as Home Assistant. */
function Another({ ports, taken, onClose }: { ports: number[]; taken: number[]; onClose: () => void }) {
  const [text, setText] = useState('')
  const port = Number(text)
  return (
    <FormSheet title={say('https.httpsAnotherProgram')} text={text && !ports.includes(port) ? say('https.nothingUsesPortRight') : text ? say('https.somethingUsesPortGood') : say('https.typePortUsesDevice')} button={say('certificates.addHttps')} off={!text} onClose={onClose}
      run={() => (port < 1 || port > 65_535 ? say('https.portNumberUp65535') : taken.includes(port) ? say('https.listAlready') : void setHttps(say('certificates.port3', { port }), port, true))}>
      <Field label={say('devicePicker.port')} value={text} onChange={(t) => setText(t.replace(/\D/g, '').slice(0, 5))} kind="numeric" hint="8123" focus />
    </FormSheet>
  )
}

function Cert({ cert: c, now, canRenew }: { cert: Certificate; now: number; canRenew: boolean }) {
  const busy = useHttps((s) => s.busy.has(c.certbot ?? ''))
  const left = daysLeft(c, now)
  const until = dates({ day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(c.until))
  const more = () => showActions({ title: c.names[0]!, note: [c.names.slice(1).join(', '), c.by === 'itself' ? say('https.signedByItselfBrowsers') : say('certificates.by', { by: c.by })].filter(Boolean).join('. '), items: [
    ...(c.certbot && canRenew ? [{ label: say('certificates.renewNow'), icon: 'refresh' as const, note: left < SOON ? undefined : say('https.certbotDoesByItself'), disabled: busy, run: () => void renew(c.certbot!) }] : []),
    { label: say('certificates.showFile'), icon: 'folder', run: () => open({ is: 'folder', path: c.path.slice(0, c.path.lastIndexOf('/')), as: c.certbot ? 'root' : null }, 'files') },
  ] })
  return (
    <Row lead={<DaysLeft from={c.from} until={c.until} now={now} />}
      title={c.names[0]} note={`${left < 0 ? say('certificateParts.ended') : say('https.until')} ${until}`} end={busy ? <i className="spinner" /> : <Next />} onClick={more} />
  )
}
