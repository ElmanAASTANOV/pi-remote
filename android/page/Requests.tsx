/** The requests of one app: the way they take to its copies, or a list of them. */
import { Fragment, useState } from 'react'
import { say } from '../../src/language'
import { useFlue } from '../../src/flue'
import { addressOf, keyOfPort, shownBy, urlOf } from '../../src/probe/flue'
import { copyPorts, titleOf } from '../../src/probe/services'
import { webAddress, webHost } from '../../src/services'
import { useApp } from '../../src/store'
import { Requests, useRequests, Ways } from '../../src/ui/manager/CopiesLive'
import { Icon } from '../../src/ui/icons'
import { Bar, buzz, Empty, Restarting, Scroll, Spinner } from './parts'
import { RefreshBar } from './Refresh'
import { useList } from './Services'
import { UpdateStrip, useApps, useFlueLive } from './WebParts'

const bare = (url: string) => url.replace(/^https?:\/\//, '')

export function RequestsPage({ name }: { name: string }) {
  useList(true)
  useFlueLive(true)
  const { settings: f, status, problem, locked } = useFlue()
  const away = useApp((s) => !!s.away)
  const apps = useApps()
  const app = apps.find((a) => a.name === name)
  const title = app ? titleOf(app) : name
  if (away) return <><Bar title={title} /><Restarting /></>
  if (!f || !status || !app) return <><Bar title={title} />{problem || locked ? <Empty icon="network" title={say('requests.flueGaveNoAnswer')} text={problem ?? say('requests.addressesAreAdministratorsOpen')} /> : <Spinner text={say('desktop.reading')} />}</>
  const by = shownBy(f, [], apps.map(copyPorts)).apps[apps.indexOf(app)]!
  const ways = [
    ...by.sites.map((s) => ({ at: s.host, name: bare(urlOf(f, s, webHost())), safe: !!s.certificate && f.https > 0 })),
    ...by.forwards.map((x) => ({ at: keyOfPort(x.port), name: bare(webAddress(x.port)), safe: false })),
  ]
  if (!ways.length) return <><Bar title={title} /><Empty icon="network" title={say('requests.noAddressLeadsHere')} text={say('requests.giveAppAddressRequests')} /></>
  return <Live key={ways.map((w) => w.at).join()} title={title} ways={ways} to={copyPorts(app).map(addressOf)} />
}

function Live({ title, ways, to }: { title: string; ways: { at: string; name: string; safe: boolean }[]; to: string[] }) {
  const [list, setList] = useState(false)
  const ats = ways.map((w) => w.at)
  const { rows, tone, toneFor, onRead } = useRequests(to, ats)
  return (
    <>
      <Bar title={title} note={to.length > 1 ? say('service.copies', { n: to.length }) : say('requests.oneCopy')} />
      <Scroll className={list ? 'requests is-list' : 'requests'}>
        <UpdateStrip />
        <RefreshBar />
        <button className="soft cl-turn" onClick={() => { buzz(6); onRead(false); setList(!list) }}><Icon name={list ? 'fork' : 'list'} size={18} /> {list ? say('copiesLive.showArrows') : say('copiesLive.showEachRequest')}</button>
        {list
          ? <Requests rows={rows} ats={ats} names={ways.map((w) => w.name)} tone={toneFor} onRead={onRead} />
          : <Ways to={to} ats={ats} rows={rows} tone={tone} plates={ways.map((w) => <li key={w.at} className="cl-name"><span className={w.safe ? 'leads-sign safe' : 'leads-sign'}><Icon name={w.safe ? 'lock' : 'network'} size={16} /></span><b>{w.name.split('.').map((part, i) => <Fragment key={i}>{i > 0 && <><wbr />.</>}{part}</Fragment>)}</b></li>)} />}
      </Scroll>
    </>
  )
}
