import { useEffect, useState } from 'react'
import { loadTime, macZone, setAuto, setClock, setZone, useClock } from '../../clock'
import { deviceTime } from '../../format'
import { asText, findZones, onTheWall, placeOf, utc, type Clock, type Day } from '../../probe/time'
import { useApp } from '../../store'
import { Calendar, Differences, Now, useDeviceNow } from '../Clock'
import { Icon } from '../icons'
import { Page, Switch } from './parts'
import { COMPUTER } from '../../system'

const TRIES = 8

export function TimePage() {
  const clock = useApp((s) => s.info!.clock)
  const takenAt = useApp((s) => s.takenAt)
  const { facts, reading, problem, waiting } = useClock()
  const at = useDeviceNow(clock, takenAt)
  useEffect(() => void loadTime(true), [])
  // After it is turned on, a time server needs a few seconds to answer.
  const [tries, setTries] = useState(0)
  const open = !!facts?.auto && !facts.synced
  useEffect(() => {
    if (!open || tries >= TRIES) return
    const timer = setTimeout(() => { setTries(tries + 1); void loadTime(true) }, 6000)
    return () => clearTimeout(timer)
  }, [open, tries])
  const auto = waiting?.what === 'auto' ? !facts?.auto : (facts?.auto ?? false)
  const state = !facts ? 'Reading how the time gets set…'
    : facts.auto === null ? 'This device has no program for that. On Raspberry Pi OS and Debian, systemd-timesyncd does it.'
      : !facts.auto ? 'Off. The time stays as you set it.'
        : facts.synced ? 'On, and a time server has confirmed the time. Turn it off to set the time by hand.' : 'On. No time server has answered yet.'
  return (
    <Page icon="clock" tint="green" title="Date & Time" about={`The clock of the device, not of your ${COMPUTER}`}>
      <section className="time-card">
        <Now at={at} clock={clock} />
        <Differences at={at} clock={clock} />
      </section>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="group">
        <div className="row time-auto">
          <div><b>Set from the internet</b><small>{state}</small></div>
          {(reading && !facts) || waiting?.what === 'auto' ? <span className="spinner" /> : null}
          <Switch on={auto} label="Set the time from the internet" disabled={!facts || facts.auto === null || waiting !== null} onChange={(on) => { setTries(0); void setAuto(on) }} />
        </div>
      </div>
      {facts && !facts.auto && <ByHand at={at} clock={clock} ownClock={facts.ownClock} />}
      <Zones at={at} clock={clock} />
      <p className="hint">Programs that run already may keep the old time zone until they start again. The app starts cron again, so your scheduled jobs follow the new one.</p>
    </Page>
  )
}

function ByHand({ at, clock, ownClock }: { at: number; clock: Clock; ownClock: boolean }) {
  const waiting = useClock((s) => s.waiting)
  const now = onTheWall(at, clock)
  // What the user has not touched follows the clock.
  const [day, setDay] = useState<Day | null>(null)
  const [hour, setHour] = useState<string | null>(null)
  const [minute, setMinute] = useState<string | null>(null)
  const two = (n: number) => String(n).padStart(2, '0')
  const [h, m] = [hour ?? two(now.hour), minute ?? two(now.minute)]
  const to = day ?? now
  const problem = !/^\d{1,2}$/.test(h) || Number(h) > 23 ? 'Hours go from 0 to 23.' : !/^\d{1,2}$/.test(m) || Number(m) > 59 ? 'Minutes go from 0 to 59.' : to.year < 2000 || to.year > 2037 ? 'Choose a year from 2000 to 2037.' : null
  const touched = day !== null || hour !== null || minute !== null
  const forget = () => { setDay(null); setHour(null); setMinute(null) }
  const digits = (text: string) => text.replace(/\D/g, '').slice(0, 2)
  const field = (name: string, text: string, set: (text: string) => void, last: number) => (
    <input className="field" aria-label={name} inputMode="numeric" value={text} onChange={(e) => set(digits(e.target.value))} onFocus={(e) => e.target.select()} onBlur={() => /^\d$/.test(text) && set(`0${text}`)}
      onKeyDown={(e) => {
        const by = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
        if (!by) return
        e.preventDefault()
        set(two((Number(text) + by + last + 1) % (last + 1)))
      }} />
  )
  return (
    <>
      <div className="over"><h3>Set it by hand</h3></div>
      <form className="time-set" onSubmit={(e) => { e.preventDefault(); if (touched && !problem) void setClock(asText(to, Number(h), Number(m))).then((done) => done && forget()) }}>
        <Calendar today={now} picked={to} onPick={setDay} />
        <div>
          <div className="time-fields">{field('Hour', h, setHour, 23)}<span>:</span>{field('Minute', m, setMinute, 59)}</div>
          <p>{new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(to.year, to.month, to.day))}</p>
          {problem && <p className="problem" role="alert">{problem}</p>}
          <button className="primary" disabled={!touched || problem !== null || waiting !== null}>{waiting?.what === 'clock' ? <><span className="spinner" /> Setting…</> : 'Set date and time'}</button>
          {touched && !waiting && <button type="button" className="link" onClick={forget}>Back to the clock's own time</button>}
          <button type="button" className="pill" disabled={waiting !== null} onClick={() => void setClock(null).then((done) => done && forget())}><Icon name="mac" size={15} /> Use the time of this {COMPUTER}</button>
        </div>
      </form>
      <p className="hint">{ownClock ? '' : 'The device has no clock that goes on without power. After a power cut it starts with an old time, until you or the internet set it. '}With a wrong date, secure connections fail, such as https and updates.</p>
    </>
  )
}

const SHOWN = 40

function Zones({ at, clock }: { at: number; clock: Clock }) {
  const { zones, waiting } = useClock()
  const [search, setSearch] = useState('')
  const mac = macZone()
  const found = findZones(zones, search)
  const list = search.trim() ? found.slice(0, SHOWN) : [...new Set([clock.zone, mac, 'UTC'])].filter((z): z is string => !!z && (z === clock.zone || zones.includes(z)))
  return (
    <>
      <div className="over"><h3>Time zone</h3></div>
      <div className="group zones">
        <label className="zone-search"><Icon name="search" size={15} /><input type="search" placeholder="Search for a city or region" aria-label="Search for a time zone" value={search} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setSearch(e.target.value)} /></label>
        <div className="zone-list" role="listbox" aria-label="Time zones">
          {list.map((zone) => {
            const { place, region } = placeOf(zone)
            const current = zone === clock.zone
            const there = { now: 0, offsetMinutes: current ? clock.offsetMinutes : NaN, zone }
            const known = current || isKnown(zone)
            return (
              <button key={zone} type="button" role="option" aria-selected={current} disabled={waiting !== null} onClick={() => !current && void setZone(zone).then((done) => done && setSearch(''))}>
                <span><b>{place}</b><small>{[region, zone === mac && `as your ${COMPUTER}`].filter(Boolean).join(', ')}</small></span>
                {known && <small>{deviceTime(at, there, { hour: '2-digit', minute: '2-digit' })}, {utc(onTheWall(at, there).offset)}</small>}
                <i>{waiting?.zone === zone ? <span className="spinner" /> : current && <Icon name="check" size={15} />}</i>
              </button>
            )
          })}
          {search.trim() && zones.length > 0 && found.length === 0 && <p>No time zone with this name. Try a large city nearby.</p>}
          {found.length > SHOWN && <p>{found.length - SHOWN} more. Type a longer name.</p>}
        </div>
      </div>
    </>
  )
}

const known = new Map<string, boolean>()
/** If this Mac can tell the time there. The device may know zones the Mac does not. */
function isKnown(zone: string): boolean {
  if (!known.has(zone)) {
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: zone })
      known.set(zone, true)
    } catch {
      known.set(zone, false)
    }
  }
  return known.get(zone)!
}
