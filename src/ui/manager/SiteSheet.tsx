import { useEffect, useRef, type ReactNode } from 'react'
import { rich, say } from '../../language'
import { takers } from '../../drag'
import { askToDropSite, chooseWebsite, closeSite, nameOf, newApp, type SiteAsk } from '../../flue'
import { bytes } from '../../format'
import { BALANCES, fullHost, hostTrouble, websiteName, WEBSITES, type Balance, type FlueSettings } from '../../probe/flue'
import { titleOf, type Service } from '../../probe/services'
import { stopSending, webHost } from '../../services'
import { FRESH, last, useSite, type Wrong } from '../../site'
import { showNames } from '../../names'
import { openApp, useApp } from '../../store'
import { Icon } from '../icons'
import { Scheme } from '../Scheme'
import { Sending } from '../ServiceForm'
import { RunnerTile } from '../ServiceParts'
import { OverAll, Switch } from '../settings/parts'
import { Choice } from '../Monitor'
import { DomainCheck } from './DomainCheck'
import { useFree } from '../../freeName'
import { FreeSign } from './NameSheet'
import { PiFolder } from './PiFolder'
import { Where } from './Where'
import { Line, NameSign, SiteTile } from './WebParts'

const plain = { autoComplete: 'off', autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false } as const

/** Two questions: what people see, and under which name. The top shows the answer as it grows. */
export function SiteSheet({ f, asked, apps }: { f: FlueSettings; asked: SiteAsk; apps: Service[] }) {
  // An answer from the Pi itself takes no name away from anybody.
  const ours = useApp((s) => s.info?.network?.cards.flatMap((c) => c.ipv4).join() ?? '').split(',')
  const {
    site, root, leads, lead, to, pick, web, chosen, at, websites, links, online, names, first, spare, moving, setMoving,
    host, name, type, typed, home, real, where: move, fit, safe, url, mayBeAll, holds, idle, same, hint, offered, free: spot,
    certificates, setCertificate, pages, take, looking, onPi, fromPi, folder, setFolder, usePi, copy, otherFolder, single, setSingle,
    more, setMore, balance, setBalance, key, setKey, cache, setCache, limit, setLimit, size, setSize, health, setHealth, wrong, busy, save, button,
  } = useSite(f, asked, apps, showNames)
  const free = useFree(name, !home || !name || !!site || !!holds || idle || !!hostTrouble(name), ours)
  const field = useRef<HTMLInputElement>(null)
  const taking = useRef(take)
  taking.current = take
  useEffect(() => {
    takers.set('website', (paths) => void taking.current(paths))
    return () => void takers.delete('website')
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !busy && closeSite()
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [busy])

  const bad = (at: Wrong['at']) => wrong?.at === at && <p className="fl-says bad" role="alert">{wrong.text}</p>
  const choice = (id: string, tile: ReactNode, title: string, note: string, look = '') => (
    <button key={id} type="button" className={look} role="radio" aria-checked={to === id} disabled={!!busy} title={note} onClick={() => pick(id)}>{tile}<span><b>{title}</b><small>{note}</small></span></button>
  )
  const where = onPi
    ? !folder ? say('site.filesStayFolderChoose')
      : copy ? <>{rich('site.flueMayNotRead', { spot: spot(last(folder).replace(/[^a-zA-Z0-9]/g, '-')) })}</>
        : say('site.filesStayThereWhat')
    : rich(pages ? 'site.filesGoDeviceInto' : 'site.folderWithTheirName', { name: pages ? spot(pages.name) : `${WEBSITES}/` })
  const what = (
    <>
          <h3>{moving ? say('site.whatShouldOpen') : spare ? say('site.yourWebsite') : say('site.peopleSee')}{first && <small>{say('site.notNeededNowCan')}</small>}</h3>
          {moving ? (
            <div className="fl-groups" role="radiogroup" aria-label={say('site.whatShouldOpen')}>
              <h4>{say('site.myApps')}</h4>
              <div className="fl-pick">
                {leads.map((x) => choice(x.id, <RunnerTile runner={x.s.runner} size={30} />, titleOf(x.s), names(x).join(', ') || (x.ports.length > 1 ? say('site.copies', { n: x.ports.length }) : say('site.port', { port: x.port }))))}
                <button type="button" className="new" disabled={!!busy} onClick={() => newApp(typed && name && name !== '*' ? name : undefined)}><i><Icon name="plus" size={16} /></i><span><b>{say('site.newApp')}</b><small>{say('site.setUpMyApps')}</small></span><Icon name="chevron" size={14} /></button>
              </div>
              <h4>{say('site.myWebsites')}</h4>
              <div className="fl-pick">
                {websites.map((w) => choice(`web:${w}`, <SiteTile size={30} />, last(w), online(w).join(', ') || say('site.offline')))}
                {choice(FRESH, <i><Icon name="plus" size={16} /></i>, say('site.newWebsite'), say('site.fromOrDevice'), 'new')}
              </div>
            </div>
          ) : !web && (
            <div className="fl-chosen">{lead ? <RunnerTile runner={lead.s.runner} size={34} /> : <SiteTile size={34} />}<p><b>{lead ? titleOf(lead.s) : say('site.somethingElse')}</b><small>{lead ? (lead.ports.length > 1 ? say('site.copies', { n: lead.ports.length }) : say('site.port', { port: lead.port })) : root?.to[0]}</small></p></div>
          )}
          {web && (
            <div className="fl-files">
              {chosen === null && !busy && <Choice label={say('site.whereAreFiles')} value={onPi ? 'pi' : 'here'} options={[{ value: 'here', name: say('site.uploadFrom') }, { value: 'pi', name: say('site.folderDevice') }]} onChange={(v) => fromPi(v === 'pi')} />}
              {busy?.part != null ? <div className="fl-chosen"><SiteTile size={34} /><div><Sending text={say('site.sendingWebsite')} part={busy.part} /></div><button type="button" className="pill" onClick={stopSending}>{say('site.stop')}</button></div>
                : pages ? <div className="fl-chosen"><SiteTile size={34} /><p><b>{pages.name}{pages.inside && `/${pages.inside}`}</b><small>{say('files.filesSize', { n: pages.files, size: bytes(pages.size) })}{chosen && websiteName(chosen) && `. ${say('site.takesPlaceFiles', { chosen: last(chosen) })}`}</small></p><button type="button" className="pill" onClick={() => chooseWebsite((paths) => void take(paths, chosen !== null))}>{say('site.chooseAnother')}</button></div>
                  : onPi ? (folder ? <div className="fl-chosen"><SiteTile size={34} /><p><b>{last(folder)}</b><small>{folder}</small></p><button type="button" className="pill" onClick={() => setFolder('')}>{say('site.chooseAnother')}</button></div> : <PiFolder start={useApp.getState().home ?? ''} use={(path) => void usePi(path)} />)
                    : chosen ? <div className="fl-chosen"><SiteTile size={34} /><p><b>{last(chosen)}</b><small>{links[chosen] ?? chosen}</small></p><button type="button" className="pill" onClick={() => { closeSite(); openApp('files', true, links[chosen] ?? chosen) }}>{say('site.showFiles')}</button>{!links[chosen] && <button type="button" className="pill" disabled={looking} onClick={() => chooseWebsite((paths) => void take(paths, true))}><Icon name="upload" size={13} /> {say('site.newVersion')}</button>}</div>
                      : <button type="button" className="fl-drop" disabled={looking} onClick={() => chooseWebsite((paths) => void take(paths))}><Icon name="upload" size={22} /><b>{looking ? say('site.lookingThroughFiles') : say('site.dropWebsiteHere')}</b><small>{rich('site.folderWithIndexHtml')}</small></button>}
              {bad('files')}
              {!busy && chosen === null && <p className="fl-says fl-where" role="status">{where}</p>}
              {!busy && !pages && !moving && site?.files && <button type="button" className="fl-fold" onClick={otherFolder}>{chosen ? say('site.useAnotherFolder') : say('site.keepFolderHas')}</button>}
              {(pages || at) && (name || !spare) && <div className="sm-row"><span>{say('site.onePageAllAddresses')}<small>{say('site.sitesMadeWithReact')}</small></span><Switch on={single} label={say('site.onePageAllAddresses')} onChange={setSingle} /></div>}
              {key && <p className="fl-says bad">{say('site.soFarAddressAskedKey')}</p>}
            </div>
          )}
          {!web && bad('files')}
          {!moving && site && <button type="button" className="fl-fold" onClick={() => setMoving(true)}>{say('site.moveAddressSomethingElse')}</button>}
    </>
  )
  const naming = (
    <>
          <h3>{first ? say('site.name') : say('site.itsAddress')}{spare && <small>{say('site.notNeededNowCanConnect')}</small>}</h3>
          <Where real={real && name !== '*'} set={move} disabled={!!busy} />
          {name === '*' ? (
            <div className="fl-type"><Icon name="network" size={16} /><b>{webHost()}</b><button type="button" className="pill" onClick={() => { type(lead?.s.name ?? pages?.name ?? ''); setTimeout(() => field.current?.focus()) }}>{say('site.useNameInstead')}</button></div>
          ) : (
            <label className={wrong?.at === 'name' ? 'fl-type bad' : 'fl-type'}><Icon name={safe ? 'lock' : 'network'} size={16} /><input ref={field} autoFocus={!web} aria-label={say('site.name')} value={host} placeholder={real ? 'photos.example.com' : web ? say('site.mySite') : say('site.weather')} aria-invalid={wrong?.at === 'name'} onChange={(e) => type(e.target.value)} {...plain} />{!real && !host.trim().includes('.') && <span>{'.local'}</span>}</label>
          )}
          {spare && (pages || folder) && !name && <button type="button" className="fl-fold" onClick={() => type(offered)}><Icon name="plus" size={13} /> {say('site.use', { offered: fullHost(offered) })}</button>}
          {bad('name') || (idle ? <p className="fl-says held" role="status">{rich('site.thereAlreadyOpensNothing', { name: nameOf(name) })}</p> : holds ? <p className="fl-says held" role="status">{same ? <>{rich('site.opensAlreadyChooseAnotherName', { name: nameOf(name) })}</> : <>{rich('site.opensNowMoveHere', { name: nameOf(name), name2: holds.name })}</>}</p> : home && free.is !== 'nothing' && free.is !== 'unknown' ? <FreeSign free={free} name={name} /> : (name || !spare) && <p className="fl-says">{hint}</p>)}
          {real && name !== '*' && <DomainCheck f={f} name={hostTrouble(name) ? '' : name} safe={!!safe} fit={!!fit} />}
          {!real && name !== '*' && mayBeAll && (name || !spare) && <button type="button" className="fl-fold" onClick={() => type('*')}>{say('site.useDevicesOwnName', { webHost: webHost() })}</button>}
          {f.https > 0 && name !== '*' && (name || !spare) && (!real || certificates.length > 0) && (
            <>
              <div className="sm-row"><span>{say('site.encryptWithHttps')}<small>{home ? say('site.flueMakesCertificateEach') : fit ? say('site.withCertificateYours') : say('site.noneCertificatesDomain')}</small></span>
                <Switch on={!!safe} label={say('site.encryptWithHttps')} disabled={!home && !fit && !safe} onChange={(on) => setCertificate(on ? (home ? 'home' : fit) : '')} /></div>
              {safe && certificates.length > 0 && <label className="sm-row"><span>{say('site.certificate')}</span><select className="sm-field" value={safe} onChange={(e) => setCertificate(e.target.value)}>{home && <option value="home">{say('site.madeByFlue')}</option>}{certificates.map((c) => <option key={c.name} value={c.name}>{say('site.for', { name: c.name, hosts: c.hosts[0] })}</option>)}</select></label>}
            </>
          )}
    </>
  )
  return (
    <OverAll>
      <form className="sheet fl-sheet" role="dialog" aria-modal="true" aria-label={site ? say('site.changeAddress') : say('site.newAddress')} data-take="website" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void save() }}>
        <header className={real && name !== '*' ? `far${safe ? ' safe' : ''}` : safe ? 'safe' : ''}>
          <p className={name ? '' : 'none'}><NameSign safe={!!safe && !!name} /><span><b>{name ? <><Scheme on={!!safe} />{url.replace(/^https?:\/\//, '')}</> : spare ? say('site.noAddressYet') : say('site.yourAddress')}</b><small>{!name ? (spare ? say('site.connectOneAnyTime') : say('site.typeName')) : safe ? say('site.encrypted') : say('site.notEncrypted')}</small></span></p>
          <Line much={(web ? pages || at : lead) && host.trim() ? 2 : 0} />
          <p className={web || lead || root ? '' : 'none'}>{web ? <SiteTile size={34} /> : lead ? <RunnerTile runner={lead.s.runner} size={34} /> : <SiteTile size={34} />}<span><b>{chosen ? last(chosen) : web ? (pages?.name ?? (last(at) || say('site.newWebsite'))) : lead ? titleOf(lead.s) : root ? say('site.somethingElse') : say('site.nothingYet')}</b><small>{web ? (pages ? say('files.files', { n: pages.files }) : at ? say('site.website') : say('site.noFilesYet')) : lead ? (lead.ports.length > 1 ? say('site.copies', { n: lead.ports.length }) : say('site.port', { port: lead.port })) : (root?.to[0] ?? say('site.connectAnyTime'))}</small></span></p>
        </header>
        <div className="fl-body">
          {first ? <>{naming}{what}</> : <>{what}{naming}</>}
          {!web && (lead || root) && <button type="button" className="fl-fold" aria-expanded={more} onClick={() => setMore(!more)}><Icon name="chevron" size={13} /> {say('site.limitsKeysSpeed')}</button>}
          {!web && (lead || root) && more && (
            <div className="fl-extra">
              {(lead?.ports.length ?? 0) > 1 && <div className="sm-row"><span>{say('site.shareVisitors')}<small>{BALANCES[balance].about}</small></span><select className="sm-field" value={balance} onChange={(e) => setBalance(e.target.value as Balance)}>{Object.entries(BALANCES).map(([id, b]) => <option key={id} value={id}>{b.name}</option>)}</select></div>}
              <div className="sm-row"><span>{say('site.askApiKey')}<small>{say('site.onlyProgramsWithKey')}</small></span><Switch on={key} label={say('site.askApiKey')} onChange={setKey} /></div>
              <div className="sm-row"><span>{say('site.keepAnswersMemory')}<small>{say('site.onlyThoseAppMarks')}</small></span><Switch on={cache} label={say('site.keepAnswersMemory')} onChange={setCache} /></div>
              <label className="sm-row"><span>{say('site.requestsMinute')}<small>{key ? say('site.eachVisitorKey') : say('site.eachVisitor')}</small></span><input className="sm-field" inputMode="numeric" value={limit} placeholder={say('site.noLimit')} onChange={(e) => setLimit(e.target.value)} /></label>
              <label className="sm-row"><span>{say('site.largestUpload')}<small>{say('site.inMb')}</small></span><input className="sm-field" inputMode="numeric" value={size} placeholder={say('site.noLimit')} onChange={(e) => setSize(e.target.value)} /></label>
              <label className="sm-row"><span>{say('site.pageSaysFine')}<small>{say('site.withoutOneFlueOnly')}</small></span><input className="sm-field" value={health} placeholder="/health" onChange={(e) => setHealth(e.target.value)} {...plain} /></label>
              {bad('more')}
            </div>
          )}
        </div>
        <footer>
          {site && <button type="button" className="fl-away" disabled={!!busy} onClick={() => askToDropSite(site, closeSite)}>{say('site.takeAway')}</button>}
          <button type="button" className="pill" disabled={!!busy} onClick={closeSite}>{say('site.cancel')}</button>
          <button className="sm-go fl-go" disabled={!!busy || looking}>{busy ? (busy.part !== null ? say('site.sending') : say('site.saving')) : button}</button>
        </footer>
      </form>
    </OverAll>
  )
}
