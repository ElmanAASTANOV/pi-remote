/** The clock of the device, its time zone, and who sets it. */
import { useEffect, useState } from 'react'
import { loadTime, macZone, setAuto, setClock, setZone, useClock } from '../../src/clock'
import { deviceTime } from '../../src/format'
import { asText, findZones, onTheWall, placeOf, utc } from '../../src/probe/time'
import { useApp } from '../../src/store'
import { Icon } from '../../src/ui/icons'
import { back, open } from './nav'
import { Badge, Bar, Empty, Group, Next, Row, Scroll, SwitchRow } from './parts'

function useDeviceClock() {
  const { clock } = useApp((s) => s.info!)
  const takenAt = useApp((s) => s.takenAt)
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer) }, [])
  return { clock, at: clock.now + now - takenAt }
}
const two = (n: number) => String(n).padStart(2, '0')
const TRIES = 8

export function TimePage() {
  const { clock, at } = useDeviceClock()
  const { facts, problem, waiting } = useClock()
  useEffect(() => void loadTime(true), [])
  // After it is turned on, a time server needs a few seconds to answer.
  const [tries, setTries] = useState(0)
  const unsure = !!facts?.auto && !facts.synced
  useEffect(() => {
    if (!unsure || tries >= TRIES) return
    const timer = setTimeout(() => { setTries(tries + 1); void loadTime(true) }, 6000)
    return () => clearTimeout(timer)
  }, [unsure, tries])
  const now = onTheWall(at, clock)
  const apart = Math.round((at - Date.now()) / 1000)
  const zone = placeOf(clock.zone ?? 'UTC')
  // What nobody touched follows the clock.
  const [day, setDay] = useState<string | null>(null)
  const [time, setTime] = useState<string | null>(null)
  const forget = () => { setDay(null); setTime(null) }
  const [d, t] = [day ?? `${now.year}-${two(now.month + 1)}-${two(now.day)}`, time ?? `${two(now.hour)}:${two(now.minute)}`]
  const set = () => {
    const [year, month, date] = d.split('-').map(Number) as [number, number, number]
    const [hour, minute] = t.split(':').map(Number) as [number, number]
    void setClock(asText({ year, month: month - 1, day: date }, hour, minute)).then((done) => done && forget())
  }
  return (
    <>
      <Bar title="Date and time" />
      <Scroll onRefresh={() => loadTime(true)}>
        <section className="hero green clock">
          <Dial hour={now.hour} minute={now.minute} second={now.second} />
          <h2>{two(now.hour)}:{two(now.minute)}<small>:{two(now.second)}</small></h2>
          <p>{deviceTime(at, clock, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
          <p className="tags"><span>{zone.place}, {utc(now.offset)}</span>{Math.abs(apart) > 5 && <span className="bad">{Math.abs(apart) > 7200 ? `${Math.round(Math.abs(apart) / 3600)} hours` : Math.abs(apart) > 120 ? `${Math.round(Math.abs(apart) / 60)} minutes` : `${Math.abs(apart)} seconds`} {apart > 0 ? 'ahead of' : 'behind'} this phone</span>}</p>
        </section>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className="card list">
          <SwitchRow lead={<Badge icon="network" tint="blue" />} title="Set from the internet" on={waiting?.what === 'auto' ? !facts?.auto : (facts?.auto ?? false)} disabled={!facts || facts.auto === null || waiting !== null} busy={waiting?.what === 'auto'} onChange={(on) => { setTries(0); void setAuto(on) }}
            note={!facts ? 'Reading…' : facts.auto === null ? 'This device has no program for that' : !facts.auto ? 'Off. The time stays as you set it' : facts.synced ? 'On, and a time server confirmed it' : 'On. No time server has answered yet'} />
          <Row lead={<Badge icon="clock" tint="amber" />} title="Time zone" note={[zone.place, zone.region].filter(Boolean).join(', ')} end={waiting?.what === 'zone' ? <i className="spinner" /> : <Next />} onClick={() => open({ is: 'zones' })} />
        </div>
        {facts && !facts.auto && (
          <Group title="Set it by hand" note={`${facts.ownClock ? '' : 'The device has no clock that goes on without power. '}With a wrong date, https and updates fail.`}>
            <div className="pickers">
              <label className="field"><span>Date</span><input type="date" min="2000-01-01" max="2037-12-31" value={d} required onChange={(e) => e.target.value && setDay(e.target.value)} /></label>
              <label className="field"><span>Time</span><input type="time" value={t} required onChange={(e) => e.target.value && setTime(e.target.value)} /></label>
            </div>
            <div className="answers">
              <button className="soft" disabled={waiting !== null} onClick={() => void setClock(null).then((done) => done && forget())}>As this phone</button>
              <button className="strong" disabled={(!day && !time) || waiting !== null} onClick={set}>{waiting?.what === 'clock' && <i className="spinner" />}Set it</button>
            </div>
          </Group>
        )}
        <p className="footnote">Programs that run already may keep the old time zone until they start again. Scheduled jobs follow the new one.</p>
      </Scroll>
    </>
  )
}

const Dial = ({ hour, minute, second }: { hour: number; minute: number; second: number }) => (
  <svg className="dial" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="47" />
    {Array.from({ length: 12 }, (_, i) => <line key={i} x1="50" y1="8" x2="50" y2={i % 3 ? 11 : 15} transform={`rotate(${i * 30} 50 50)`} />)}
    <line className="hour" x1="50" y1="53" x2="50" y2="28" transform={`rotate(${(hour % 12) * 30 + minute / 2} 50 50)`} />
    <line className="minute" x1="50" y1="55" x2="50" y2="17" transform={`rotate(${minute * 6} 50 50)`} />
    <line className="second" x1="50" y1="58" x2="50" y2="14" transform={`rotate(${second * 6} 50 50)`} /><circle className="hub" cx="50" cy="50" r="2.6" />
  </svg>
)

const SHOWN = 60
/** The time in a zone, or nothing if this phone does not know it. */
function timeIn(at: number, zone: string): string {
  try {
    const there = { now: 0, offsetMinutes: NaN, zone }
    return `${deviceTime(at, there, { hour: '2-digit', minute: '2-digit' })}, ${utc(onTheWall(at, there).offset)}`
  } catch {
    return ''
  }
}

export function ZonesPage() {
  const { clock, at } = useDeviceClock()
  const { zones, waiting } = useClock()
  const [words, setWords] = useState('')
  useEffect(() => { if (!useClock.getState().zones.length) void loadTime(true) }, [])
  const mine = macZone()
  const found = words.trim() ? findZones(zones, words) : [...new Set([clock.zone, mine, 'UTC'])].filter((z): z is string => !!z && (z === clock.zone || zones.includes(z)))
  return (
    <>
      <Bar title="Time zone" />
      <Scroll>
        <label className="search-box"><input type="search" placeholder="Search for a city or region" aria-label="Search for a time zone" value={words} autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" onChange={(e) => setWords(e.target.value)} /></label>
        <div className="card list after-search">
          {found.slice(0, SHOWN).map((z) => {
            const { place, region } = placeOf(z)
            return <Row key={z} title={place} note={[region, z === mine && 'as this phone', timeIn(at, z)].filter(Boolean).join(', ')} end={waiting?.zone === z ? <i className="spinner" /> : z === clock.zone && <Icon name="check" size={22} />} onClick={z === clock.zone || waiting ? undefined : () => void setZone(z).then((done) => done && back())} />
          })}
        </div>
        {words.trim() && zones.length > 0 && !found.length && <Empty icon="search" title="No such time zone" text="Try a large city nearby." />}
        {found.length > SHOWN && <p className="footnote">{found.length - SHOWN} more. Type a longer name.</p>}
      </Scroll>
    </>
  )
}
