/** Live readings, one subject at a time. They stop as soon as this page is out of sight. */
import { useEffect, useMemo, useState } from 'react'
import { bytes, percent, rate, span } from '../../src/format'
import { cannotEnd, startWatching, stopWatching, useMonitor, type MonitorPage } from '../../src/monitor'
import type { Observed, Process } from '../../src/probe/monitor'
import { useApp } from '../../src/store'
import { Chart, Legend, type Series } from '../../src/ui/Chart'
import { askToEndProcess } from './careful'
import { Bar, Chips, Empty, IconButton, Restarting, Row, Scroll, showActions, Spinner } from './parts'
import { RefreshBar } from './Refresh'

const PAGES: { value: MonitorPage; name: string }[] = [{ value: 'cpu', name: 'Processor' }, { value: 'memory', name: 'Memory' }, { value: 'storage', name: 'Storage' }, { value: 'network', name: 'Network' }, { value: 'processes', name: 'Processes' }]
const RANGES = [30, 120, 600]

export function MonitorPageView() {
  const { now, page, live, problem, range, paused } = useMonitor()
  const away = useApp((s) => !!s.away)
  const shown = PAGES.some((p) => p.value === page) ? page : 'cpu'
  useEffect(() => {
    const check = () => (document.hidden || paused || away ? stopWatching() : startWatching())
    check()
    document.addEventListener('visibilitychange', check)
    return () => { document.removeEventListener('visibilitychange', check); stopWatching() }
  }, [paused, away])
  const spans = () => showActions({ title: 'Show the last', items: RANGES.map((r) => ({ label: r < 60 ? `${r} seconds` : `${r / 60} minutes`, icon: r === range ? 'check' : 'clock', run: () => useMonitor.setState({ range: r }) })) })
  return (
    <>
      <Bar title="Monitor" note={paused ? 'Paused' : live ? <><i className="dot is-running" />Live</> : 'Waiting for the device'}>{shown !== 'processes' && <IconButton icon="clock" label="How far the charts reach back" onClick={spans} />}</Bar>
      <Chips turns label="Show" value={shown} options={PAGES} onChange={(p) => useMonitor.setState({ page: p })} />
      <Scroll>
        <RefreshBar />
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!now ? away ? <Restarting /> : paused ? <Empty icon="pause" title="Paused" text="Tap the button above to read the device." /> : !problem && <Spinner text="Reading…" /> : <div className="stack">{shown === 'cpu' ? <Cpu now={now} /> : shown === 'memory' ? <Memory now={now} /> : shown === 'storage' ? <Storage now={now} /> : shown === 'network' ? <Network now={now} /> : <Processes now={now} />}</div>}
      </Scroll>
    </>
  )
}

function Big({ now, title, value, note, series, format, max, atLeast }: { now: Observed; title: string; value: string; note?: string; series: Series[]; format: (n: number) => string; max?: number; atLeast?: number }) {
  const longest = useMonitor((s) => s.range)
  // What there is so far fills the chart, and it grows from there.
  const known = (now.samples.at(-1)?.at ?? 0) - (now.samples[0]?.at ?? 0)
  const range = Math.min(longest, RANGES.find((r) => known <= r) ?? longest)
  return (
    <section className="card chart-card">
      <div className="reading"><small>{title}</small><b>{value}</b>{note && <span>{note}</span>}</div>
      {series.length > 1 && <Legend items={series.map((s) => ({ name: s.name, tone: s.tone, value: format(s.values.at(-1) ?? 0) }))} />}
      <Chart label={title} series={series} times={now.samples.map((s) => s.at)} range={range} height={170} format={format} max={max} atLeast={atLeast} />
    </section>
  )
}

function Cpu({ now }: { now: Observed }) {
  const last = now.samples.at(-1)
  return (
    <>
      <Big now={now} title="In use" value={last ? percent(last.cpu) : '…'} note={`on for ${span(now.uptime * 1000)}`} series={[{ name: 'Processor', tone: 1, values: now.samples.map((s) => s.cpu) }]} format={percent} max={100} />
      <section className="card">
        <div className="card-head"><h2>Cores</h2></div>
        <div className="cores">{last?.cores.map((c, i) => <div key={i} style={{ ['--part' as string]: c / 100 }}><i /><b>{percent(c)}</b><small>{now.clocks[i] ? `${Math.round(now.clocks[i]!)} MHz` : `Core ${i + 1}`}</small></div>)}</div>
      </section>
      <dl className="facts">
        {now.sensors.map((s) => <div key={s.name}><dt>Heat, {s.name}</dt><dd>{s.degrees.toFixed(1)} °C</dd></div>)}
        <div><dt>Load over 1, 5, 15 min</dt><dd>{now.load.map((l) => l.toFixed(2)).join('  ')}</dd></div>
        <div><dt>Waits for the disk</dt><dd>{percent(now.split.waiting)}</dd></div>
      </dl>
    </>
  )
}

function Memory({ now }: { now: Observed }) {
  const { memory: m, swap } = now
  const part = (n: number) => ({ flexGrow: n / m.total })
  return (
    <>
      <Big now={now} title="In use" value={bytes(m.used, 1024)} note={`of ${bytes(m.total, 1024)}`} series={[{ name: 'Memory', tone: 1, values: now.samples.map((s) => s.memory) }]} format={(n) => bytes(n, 1024)} max={m.total} />
      <section className="card">
        <div className="card-head"><h2>Where it goes</h2></div>
        <div className="split" aria-hidden="true"><i className="used" style={part(m.used)} /><i className="cache" style={part(m.cache)} /><i className="free" style={part(m.free)} /></div>
        <dl className="facts plain">
          <div><dt><i className="used" />Programs</dt><dd>{bytes(m.used, 1024)}</dd></div>
          <div><dt><i className="cache" />Kept for speed</dt><dd>{bytes(m.cache, 1024)}</dd></div>
          <div><dt><i className="free" />Free</dt><dd>{bytes(m.free, 1024)}</dd></div>
          {swap.total > 0 && <div><dt>Swap</dt><dd>{bytes(swap.used, 1024)} of {bytes(swap.total, 1024)}</dd></div>}
        </dl>
      </section>
    </>
  )
}

function Storage({ now }: { now: Observed }) {
  return (
    <>
      <Big now={now} title="Reading and writing" value={rate((now.samples.at(-1)?.read ?? 0) + (now.samples.at(-1)?.write ?? 0))} series={[{ name: 'Read', tone: 1, values: now.samples.map((s) => s.read) }, { name: 'Written', tone: 2, values: now.samples.map((s) => s.write) }]} format={rate} atLeast={1000} />
      {now.volumes.map((v) => {
        const part = v.used / (v.used + v.free)
        return <section key={v.mount} className="card disk"><div className="card-head"><h2>{v.mount === '/' ? 'System' : v.mount}</h2><small>{bytes(v.free)} free</small></div><div className={part > 0.9 ? 'meter high' : 'meter'} role="meter" aria-valuenow={Math.round(part * 100)} aria-label={`${v.mount} is ${Math.round(part * 100)}% full`}><i style={{ transform: `scaleX(${part})` }} /></div><small>{bytes(v.used)} of {bytes(v.size)} used</small></section>
      })}
    </>
  )
}

function Network({ now }: { now: Observed }) {
  const last = now.samples.at(-1)
  return (
    <>
      <Big now={now} title="In and out" value={rate((last?.down ?? 0) + (last?.up ?? 0))} series={[{ name: 'In', tone: 1, values: now.samples.map((s) => s.down) }, { name: 'Out', tone: 2, values: now.samples.map((s) => s.up) }]} format={rate} atLeast={1000} />
      <dl className="facts">{now.cards.map((c) => <div key={c.name}><dt>{c.name}</dt><dd>↓ {rate(c.in)}  ↑ {rate(c.out)}<small>{bytes(c.totalIn)} in, {bytes(c.totalOut)} out since the start</small></dd></div>)}</dl>
    </>
  )
}

type Order = 'cpu' | 'memory' | 'name'
function Processes({ now }: { now: Observed }) {
  const { ending, limited } = useMonitor()
  const [order, setOrder] = useState<Order>('cpu')
  const [words, setWords] = useState('')
  const all = useMemo(() => {
    const find = words.trim().toLowerCase()
    return now.processes.filter((p) => p.kind !== 'kernel' && (!find || p.name.toLowerCase().includes(find) || p.command.toLowerCase().includes(find)))
      .toSorted((a, b) => (order === 'name' ? a.name.localeCompare(b.name) : b[order] - a[order]))
  }, [now, order, words])
  const more = (p: Process) => showActions({
    title: p.name, note: [p.user, `number ${p.pid}`, p.service?.name].filter(Boolean).join(', '),
    items: [
      { label: `${percent(p.cpu)} CPU, ${bytes(p.memory, 1024)} memory`, icon: 'gauge', note: p.command, run: () => {} },
      null,
      { label: 'End it', icon: 'close', bad: true, disabled: !!cannotEnd(p), note: cannotEnd(p) ?? undefined, run: () => askToEndProcess(p) },
    ],
  })
  return (
    <>
      <label className="search-box"><input type="search" enterKeyHint="search" placeholder={`Search ${now.processes.length} processes`} aria-label="Search the processes" value={words} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setWords(e.target.value)} /></label>
      <Chips label="Sort by" value={order} onChange={setOrder} options={[{ value: 'cpu', name: 'Most CPU' }, { value: 'memory', name: 'Most memory' }, { value: 'name', name: 'Name' }]} />
      {limited && <button className="strip" onClick={() => startWatching(true)}><span>You see your own processes in full. Show all as root</span></button>}
      <section className="card list">
        {all.slice(0, 80).map((p) => <Row key={`${p.pid}:${p.start}`} title={p.name} note={`${p.user ?? 'unknown'}${ending.has(`${p.pid}:${p.start}`) ? ', ending…' : ''}`} end={<span className="numbers"><b>{order === 'memory' ? bytes(p.memory, 1024) : percent(p.cpu)}</b><small>{order === 'memory' ? percent(p.cpu) : bytes(p.memory, 1024)}</small></span>} onClick={() => more(p)} />)}
        {!all.length && <Empty icon="search" title="Nothing matches" />}
      </section>
    </>
  )
}
