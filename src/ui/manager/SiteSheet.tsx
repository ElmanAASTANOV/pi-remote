import { useEffect, useRef, type ReactNode } from 'react'
import { takers } from '../../drag'
import { askToDropSite, chooseWebsite, closeSite, nameOf, newApp, type SiteAsk } from '../../flue'
import { bytes } from '../../format'
import { BALANCES, fullHost, hostTrouble, websiteName, WEBSITES, type Balance, type FlueSettings } from '../../probe/flue'
import { titleOf, type Service } from '../../probe/services'
import { stopSending, webHost } from '../../services'
import { FRESH, last, useSite, type Wrong } from '../../site'
import { showNames } from '../../names'
import { openApp, useApp } from '../../store'
import { COMPUTER } from '../../system'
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
    ? !folder ? 'The files stay in the folder you choose.'
      : copy ? <>Flue may not read this folder, so it gets a copy in <b>{spot(last(folder).replace(/[^a-zA-Z0-9]/g, '-'))}</b>, without hidden files. Later changes in the first folder do not show.</>
        : 'The files stay there. What you change in that folder shows at once.'
    : <>Your files go to the device, into <b>{pages ? spot(pages.name) : `${WEBSITES}/`}</b>{!pages && ' and a folder with their name'}.</>
  const what = (
    <>
          <h3>{moving ? 'What should it open?' : spare ? 'Your website' : 'People see'}{first && <small>Not needed now. You can connect it later</small>}</h3>
          {moving ? (
            <div className="fl-groups" role="radiogroup" aria-label="What should it open?">
              <h4>My apps</h4>
              <div className="fl-pick">
                {leads.map((x) => choice(x.id, <RunnerTile runner={x.s.runner} size={30} />, titleOf(x.s), names(x).join(', ') || (x.ports.length > 1 ? `${x.ports.length} copies` : `port ${x.port}`)))}
                <button type="button" className="new" disabled={!!busy} onClick={() => newApp(typed && name && name !== '*' ? name : undefined)}><i><Icon name="plus" size={16} /></i><span><b>New app</b><small>Set it up in My apps</small></span><Icon name="chevron" size={14} /></button>
              </div>
              <h4>My websites</h4>
              <div className="fl-pick">
                {websites.map((w) => choice(`web:${w}`, <SiteTile size={30} />, last(w), online(w).join(', ') || 'offline'))}
                {choice(FRESH, <i><Icon name="plus" size={16} /></i>, 'New website', `From this ${COMPUTER} or the device`, 'new')}
              </div>
            </div>
          ) : !web && (
            <div className="fl-chosen">{lead ? <RunnerTile runner={lead.s.runner} size={34} /> : <SiteTile size={34} />}<p><b>{lead ? titleOf(lead.s) : 'Something else'}</b><small>{lead ? (lead.ports.length > 1 ? `${lead.ports.length} copies` : `port ${lead.port}`) : root?.to[0]}</small></p></div>
          )}
          {web && (
            <div className="fl-files">
              {chosen === null && !busy && <Choice label="Where are the files?" value={onPi ? 'pi' : 'here'} options={[{ value: 'here', name: `Upload from this ${COMPUTER}` }, { value: 'pi', name: 'Folder on the device' }]} onChange={(v) => fromPi(v === 'pi')} />}
              {busy?.part != null ? <div className="fl-chosen"><SiteTile size={34} /><div><Sending text="Sending your website" part={busy.part} /></div><button type="button" className="pill" onClick={stopSending}>Stop</button></div>
                : pages ? <div className="fl-chosen"><SiteTile size={34} /><p><b>{pages.name}{pages.inside && `/${pages.inside}`}</b><small>{pages.files} {pages.files === 1 ? 'file' : 'files'}, {bytes(pages.size)}{chosen && websiteName(chosen) && `. Takes the place of the files in ${last(chosen)}`}</small></p><button type="button" className="pill" onClick={() => chooseWebsite((paths) => void take(paths, chosen !== null))}>Choose another</button></div>
                  : onPi ? (folder ? <div className="fl-chosen"><SiteTile size={34} /><p><b>{last(folder)}</b><small>{folder}</small></p><button type="button" className="pill" onClick={() => setFolder('')}>Choose another</button></div> : <PiFolder start={useApp.getState().home ?? ''} use={(path) => void usePi(path)} />)
                    : chosen ? <div className="fl-chosen"><SiteTile size={34} /><p><b>{last(chosen)}</b><small>{links[chosen] ?? chosen}</small></p><button type="button" className="pill" onClick={() => { closeSite(); openApp('files', true, links[chosen] ?? chosen) }}>Show files</button>{!links[chosen] && <button type="button" className="pill" disabled={looking} onClick={() => chooseWebsite((paths) => void take(paths, true))}><Icon name="upload" size={13} /> New version</button>}</div>
                      : <button type="button" className="fl-drop" disabled={looking} onClick={() => chooseWebsite((paths) => void take(paths))}><Icon name="upload" size={22} /><b>{looking ? 'Looking through the files…' : 'Drop your website here'}</b><small>A folder with an index.html. Or <u>choose it</u>.</small></button>}
              {bad('files')}
              {!busy && chosen === null && <p className="fl-says fl-where" role="status">{where}</p>}
              {!busy && !pages && !moving && site?.files && <button type="button" className="fl-fold" onClick={otherFolder}>{chosen ? 'Use another folder' : 'Keep the folder it has'}</button>}
              {(pages || at) && (name || !spare) && <div className="sm-row"><span>One page for all addresses<small>For sites made with React, Vue and the like</small></span><Switch on={single} label="One page for all addresses" onChange={setSingle} /></div>}
              {key && <p className="fl-says bad">So far this address asked for a key. Everybody who opens it sees a website.</p>}
            </div>
          )}
          {!web && bad('files')}
          {!moving && site && <button type="button" className="fl-fold" onClick={() => setMoving(true)}>Move this address to something else…</button>}
    </>
  )
  const naming = (
    <>
          <h3>{first ? 'Name' : 'Its address'}{spare && <small>Not needed now. You can connect one later</small>}</h3>
          <Where real={real && name !== '*'} set={move} disabled={!!busy} />
          {name === '*' ? (
            <div className="fl-type"><Icon name="network" size={16} /><b>{webHost()}</b><button type="button" className="pill" onClick={() => { type(lead?.s.name ?? pages?.name ?? ''); setTimeout(() => field.current?.focus()) }}>Use a name instead</button></div>
          ) : (
            <label className={wrong?.at === 'name' ? 'fl-type bad' : 'fl-type'}><Icon name={safe ? 'lock' : 'network'} size={16} /><input ref={field} autoFocus={!web} aria-label="Name" value={host} placeholder={real ? 'photos.example.com' : web ? 'my-site' : 'weather'} aria-invalid={wrong?.at === 'name'} onChange={(e) => type(e.target.value)} {...plain} />{!real && !host.trim().includes('.') && <span>.local</span>}</label>
          )}
          {spare && (pages || folder) && !name && <button type="button" className="fl-fold" onClick={() => type(offered)}><Icon name="plus" size={13} /> Use {fullHost(offered)}</button>}
          {bad('name') || (idle ? <p className="fl-says held" role="status"><b>{nameOf(name)}</b> is there already and opens nothing yet.</p> : holds ? <p className="fl-says held" role="status">{same ? <><b>{nameOf(name)}</b> opens this already. Choose another name.</> : <><b>{nameOf(name)}</b> opens <b>{holds.name}</b> now. Move it here, or type another name.</>}</p> : home && free.is !== 'nothing' && free.is !== 'unknown' ? <FreeSign free={free} name={name} /> : (name || !spare) && <p className="fl-says">{hint}</p>)}
          {real && name !== '*' && <DomainCheck f={f} name={hostTrouble(name) ? '' : name} safe={!!safe} fit={!!fit} />}
          {!real && name !== '*' && mayBeAll && (name || !spare) && <button type="button" className="fl-fold" onClick={() => type('*')}>Use the device's own name, {webHost()}</button>}
          {f.https > 0 && name !== '*' && (name || !spare) && (!real || certificates.length > 0) && (
            <>
              <div className="sm-row"><span>Encrypt it with https<small>{home ? 'Flue makes the certificate. Each device has to trust it once' : fit ? 'With a certificate of yours' : 'None of your certificates is for this domain'}</small></span>
                <Switch on={!!safe} label="Encrypt it with https" disabled={!home && !fit && !safe} onChange={(on) => setCertificate(on ? (home ? 'home' : fit) : '')} /></div>
              {safe && certificates.length > 0 && <label className="sm-row"><span>Certificate</span><select className="sm-field" value={safe} onChange={(e) => setCertificate(e.target.value)}>{home && <option value="home">Made by Flue</option>}{certificates.map((c) => <option key={c.name} value={c.name}>{c.name}, for {c.hosts[0]}</option>)}</select></label>}
            </>
          )}
    </>
  )
  return (
    <OverAll>
      <form className="sheet fl-sheet" role="dialog" aria-modal="true" aria-label={site ? 'Change address' : 'New address'} data-take="website" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void save() }}>
        <header className={real && name !== '*' ? `far${safe ? ' safe' : ''}` : safe ? 'safe' : ''}>
          <p className={name ? '' : 'none'}><NameSign safe={!!safe && !!name} /><span><b>{name ? <><Scheme on={!!safe} />{url.replace(/^https?:\/\//, '')}</> : spare ? 'No address yet' : 'Your address'}</b><small>{!name ? (spare ? 'connect one at any time' : 'type a name') : safe ? 'encrypted' : 'not encrypted'}</small></span></p>
          <Line much={(web ? pages || at : lead) && host.trim() ? 2 : 0} />
          <p className={web || lead || root ? '' : 'none'}>{web ? <SiteTile size={34} /> : lead ? <RunnerTile runner={lead.s.runner} size={34} /> : <SiteTile size={34} />}<span><b>{chosen ? last(chosen) : web ? (pages?.name ?? (last(at) || 'New website')) : lead ? titleOf(lead.s) : root ? 'Something else' : 'Nothing yet'}</b><small>{web ? (pages ? `${pages.files} ${pages.files === 1 ? 'file' : 'files'}` : at ? 'website' : 'no files yet') : lead ? (lead.ports.length > 1 ? `${lead.ports.length} copies` : `port ${lead.port}`) : (root?.to[0] ?? 'connect it at any time')}</small></span></p>
        </header>
        <div className="fl-body">
          {first ? <>{naming}{what}</> : <>{what}{naming}</>}
          {!web && (lead || root) && <button type="button" className="fl-fold" aria-expanded={more} onClick={() => setMore(!more)}><Icon name="chevron" size={13} /> Limits, keys and speed</button>}
          {!web && (lead || root) && more && (
            <div className="fl-extra">
              {(lead?.ports.length ?? 0) > 1 && <div className="sm-row"><span>Share visitors<small>{BALANCES[balance].about}</small></span><select className="sm-field" value={balance} onChange={(e) => setBalance(e.target.value as Balance)}>{Object.entries(BALANCES).map(([id, b]) => <option key={id} value={id}>{b.name}</option>)}</select></div>}
              <div className="sm-row"><span>Ask for an API key<small>Only programs with a key get answers</small></span><Switch on={key} label="Ask for an API key" onChange={setKey} /></div>
              <div className="sm-row"><span>Keep answers in memory<small>Only those the app marks as fit for it</small></span><Switch on={cache} label="Keep answers in memory" onChange={setCache} /></div>
              <label className="sm-row"><span>Requests a minute<small>For each visitor{key && ' or key'}</small></span><input className="sm-field" inputMode="numeric" value={limit} placeholder="no limit" onChange={(e) => setLimit(e.target.value)} /></label>
              <label className="sm-row"><span>Largest upload<small>In MB</small></span><input className="sm-field" inputMode="numeric" value={size} placeholder="no limit" onChange={(e) => setSize(e.target.value)} /></label>
              <label className="sm-row"><span>Page that says it is fine<small>Without one, Flue only looks if the app takes a call</small></span><input className="sm-field" value={health} placeholder="/health" onChange={(e) => setHealth(e.target.value)} {...plain} /></label>
              {bad('more')}
            </div>
          )}
        </div>
        <footer>
          {site && <button type="button" className="fl-away" disabled={!!busy} onClick={() => askToDropSite(site, closeSite)}>Take it away</button>}
          <button type="button" className="pill" disabled={!!busy} onClick={closeSite}>Cancel</button>
          <button className="sm-go fl-go" disabled={!!busy || looking}>{busy ? (busy.part !== null ? 'Sending…' : 'Saving…') : button}</button>
        </footer>
      </form>
    </OverAll>
  )
}
