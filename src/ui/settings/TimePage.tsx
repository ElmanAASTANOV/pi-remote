import { useEffect, useState } from 'react'
import { LOCALE, say, sentences } from '../../language'
import { loadTime, macZone, setAuto, setClock, setZone, useClock } from '../../clock'
import { deviceTime } from '../../format'
import { asText, findZones, onTheWall, placeOf, utc, type Clock, type Day } from '../../probe/time'
import { useApp } from '../../store'
import { Calendar, Differences, Now, useDeviceNow } from '../Clock'
import { Icon } from '../icons'
import { Page, Switch } from './parts'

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
  const state = !facts ? say('time.readingHowTimeGets')
    : facts.auto === null ? say('time.deviceHasNoProgram')
      : !facts.auto ? say('time.offTimeStaysAs')
        : facts.synced ? say('time.timeServerHasConfirmed') : say('time.noTimeServerHas')
  return (
    <Page icon="clock" tint="green" title={say('time.dateTime')} about={say('time.clockDeviceNot')}>
      <section className="time-card">
        <Now at={at} clock={clock} />
        <Differences at={at} clock={clock} />
      </section>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="group">
        <div className="row time-auto">
          <div><b>{say('time.setFromInternet')}</b><small>{state}</small></div>
          {(reading && !facts) || waiting?.what === 'auto' ? <span className="spinner" /> : null}
          <Switch on={auto} label={say('time.setTimeFromInternet')} disabled={!facts || facts.auto === null || waiting !== null} onChange={(on) => { setTries(0); void setAuto(on) }} />
        </div>
      </div>
      {facts && !facts.auto && <ByHand at={at} clock={clock} ownClock={facts.ownClock} />}
      <Zones at={at} clock={clock} />
      <p className="hint">{say('time.programsRunAlreadyMay')}</p>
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
  const problem = !/^\d{1,2}$/.test(h) || Number(h) > 23 ? say('time.hoursGoFrom0') : !/^\d{1,2}$/.test(m) || Number(m) > 59 ? say('time.minutesGoFrom0') : to.year < 2000 || to.year > 2037 ? say('time.chooseYearFrom2000') : null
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
      <div className="over"><h3>{say('time.setByHand')}</h3></div>
      <form className="time-set" onSubmit={(e) => { e.preventDefault(); if (touched && !problem) void setClock(asText(to, Number(h), Number(m))).then((done) => done && forget()) }}>
        <Calendar today={now} picked={to} onPick={setDay} />
        <div>
          <div className="time-fields">{field(say('time.hour'), h, setHour, 23)}<span>:</span>{field(say('time.minute'), m, setMinute, 59)}</div>
          <p>{new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(to.year, to.month, to.day))}</p>
          {problem && <p className="problem" role="alert">{problem}</p>}
          <button className="primary" disabled={!touched || problem !== null || waiting !== null}>{waiting?.what === 'clock' ? <><span className="spinner" /> {say('time.setting')}</> : say('time.setDateTime')}</button>
          {touched && !waiting && <button type="button" className="link" onClick={forget}>{say('time.backClocksOwnTime')}</button>}
          <button type="button" className="pill" disabled={waiting !== null} onClick={() => void setClock(null).then((done) => done && forget())}><Icon name="mac" size={15} /> {say('time.useTime')}</button>
        </div>
      </form>
      <p className="hint">{sentences(!ownClock && say('time.noClock'), say('time.wrongDate'))}</p>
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
      <div className="over"><h3>{say('time.timeZone')}</h3></div>
      <div className="group zones">
        <label className="zone-search"><Icon name="search" size={15} /><input type="search" placeholder={say('time.searchCityOrRegion')} aria-label={say('time.searchTimeZone')} value={search} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setSearch(e.target.value)} /></label>
        <div className="zone-list" role="listbox" aria-label={say('time.timeZones')}>
          {list.map((zone) => {
            const { place, region } = placeOf(zone)
            const current = zone === clock.zone
            const there = { now: 0, offsetMinutes: current ? clock.offsetMinutes : NaN, zone }
            const known = current || isKnown(zone)
            return (
              <button key={zone} type="button" role="option" aria-selected={current} disabled={waiting !== null} onClick={() => !current && void setZone(zone).then((done) => done && setSearch(''))}>
                <span><b>{place}</b><small>{[region, zone === mac && say('time.asYour')].filter(Boolean).join(', ')}</small></span>
                {known && <small>{deviceTime(at, there, { hour: '2-digit', minute: '2-digit' })}, {utc(onTheWall(at, there).offset)}</small>}
                <i>{waiting?.zone === zone ? <span className="spinner" /> : current && <Icon name="check" size={15} />}</i>
              </button>
            )
          })}
          {search.trim() && zones.length > 0 && found.length === 0 && <p>{say('time.noTimeZoneWith')}</p>}
          {found.length > SHOWN && <p>{say('time.moreTypeLongerName', { n: found.length - SHOWN })}</p>}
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
      new Intl.DateTimeFormat(LOCALE, { timeZone: zone })
      known.set(zone, true)
    } catch {
      known.set(zone, false)
    }
  }
  return known.get(zone)!
}
