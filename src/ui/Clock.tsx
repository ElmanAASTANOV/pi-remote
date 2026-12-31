import { useState } from 'react'
import { LOCALE, say } from '../language'
import { loadTime, macZone } from '../clock'
import { deviceTime, span } from '../format'
import { distance, monthDays, onTheWall, placeOf, sameDay, utc, weekOf, zoneGap, type Clock, type Day } from '../probe/time'
import { openSettings } from '../store'
import { useNow } from './Desktop'
import { Icon } from './icons'
import { Popup } from './WifiMenu'

/** A clock with hands. */
export function Face({ hour, minute, second }: { hour: number; minute: number; second: number }) {
  const turn = (degrees: number) => ({ transform: `rotate(${degrees}deg)` })
  return (
    <svg className="face" viewBox="-50 -50 100 100" aria-hidden="true">
      <circle className="plate" r="48" />
      {Array.from({ length: 60 }, (_, i) => <path key={i} className={i % 5 ? 'tick' : 'tick big'} d={i % 5 ? 'M0-44.5v2.2' : 'M0-44.5v5.5'} style={turn(i * 6)} />)}
      <path className="hand" strokeWidth="4.4" d="M0 0V-23" style={turn(((hour % 12) + minute / 60) * 30)} />
      <path className="hand" strokeWidth="3" d="M0 0V-36" style={turn((minute + second / 60) * 6)} />
      <path className="hand quick" strokeWidth="1.3" d="M0 9V-39" style={turn(second * 6)} />
      <circle className="pin" r="2.6" />
    </svg>
  )
}

/** The day a week starts with where the user lives, 1 for Monday to 7. */
function firstDay(): number {
  const locale = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } }
  return (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1
}

const named = (d: Day, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(LOCALE, { ...options, timeZone: 'UTC' }).format(Date.UTC(d.year, d.month, d.day))

const MONTHS = Array.from({ length: 12 }, (_, month) => month)

/**
 * A calendar to page through. A click on its title goes from days to months, and from months to years, so a far date
 * is a few clicks away. `picked` is the chosen day.
 */
export function Calendar({ today, picked = null, onPick }: { today: Day; picked?: Day | null; onPick: (day: Day) => void }) {
  const [shown, setShown] = useState<{ year: number; month: number } | null>(null) // null follows the date of the device
  const [view, setView] = useState<'days' | 'months' | 'years'>('days')
  const { year, month } = shown ?? picked ?? today
  const firstYear = Math.floor(year / 12) * 12
  const show = (year: number, month: number) => {
    const to = new Date(Date.UTC(year, month, 1))
    setShown({ year: to.getUTCFullYear(), month: to.getUTCMonth() })
  }
  const go = (by: number) => (view === 'days' ? show(year, month + by) : show(year + by * (view === 'years' ? 12 : 1), month))
  const title = view === 'days' ? named({ year, month, day: 1 }, { month: 'long', year: 'numeric' }) : view === 'months' ? String(year) : `${firstYear} – ${firstYear + 11}`
  return (
    <div className="calendar">
      <header>
        {view === 'years' ? <b className="title">{title}</b> : (
          <button type="button" className="title" title={view === 'days' ? say('clock.chooseMonthOrYear') : say('clock.chooseYear')} onClick={() => setView(view === 'days' ? 'months' : 'years')}><b aria-live="polite">{title}</b><Icon name="chevron" size={12} /></button>
        )}
        <button type="button" className="step" aria-label={say(view === 'days' ? 'clock.backMonth' : view === 'months' ? 'clock.backYear' : 'clock.back12Years')} onClick={() => go(-1)}><Icon name="back" size={14} /></button>
        <button type="button" className="step to-today" aria-label={say('clock.backToday')} title={say('clock.backToday')} onClick={() => { setView('days'); show(today.year, today.month) }}><i /></button>
        <button type="button" className="step" aria-label={say(view === 'days' ? 'clock.onMonth' : view === 'months' ? 'clock.onYear' : 'clock.on12Years')} onClick={() => go(1)}><Icon name="chevron" size={14} /></button>
      </header>
      {view === 'days' && <Days year={year} month={month} today={today} picked={picked} pick={(d) => { onPick(d); show(d.year, d.month) }} />}
      {view === 'months' && (
        <div className="large">
          {MONTHS.map((m) => <button key={m} type="button" aria-label={named({ year, month: m, day: 1 }, { month: 'long', year: 'numeric' })} className={year === today.year && m === today.month ? 'today' : m === month ? 'picked' : ''} onClick={() => { show(year, m); setView('days') }}>{named({ year, month: m, day: 1 }, { month: 'long' }).slice(0, 3)}</button>)}
        </div>
      )}
      {view === 'years' && (
        <div className="large">
          {MONTHS.map((i) => firstYear + i).map((y) => <button key={y} type="button" className={y === today.year ? 'today' : y === year ? 'picked' : ''} onClick={() => { show(y, month); setView('months') }}>{y}</button>)}
        </div>
      )}
    </div>
  )
}

function Days({ year, month, today, picked, pick }: { year: number; month: number; today: Day; picked: Day | null; pick: (day: Day) => void }) {
  const days = monthDays(year, month, firstDay())
  return (
    <div className="days">
      {days.slice(0, 7).map((d) => <small key={d.day}>{named(d, { weekday: 'short' }).slice(0, 2)}</small>)}
      {days.map((d) => {
        const weekend = [0, 6].includes(new Date(Date.UTC(d.year, d.month, d.day)).getUTCDay())
        return (
          <button key={`${d.month}-${d.day}`} type="button" aria-pressed={sameDay(d, picked)} aria-current={sameDay(d, today) ? 'date' : undefined}
            className={[d.month !== month && 'other', weekend && 'weekend', sameDay(d, today) && 'today', sameDay(d, picked) && 'picked'].filter(Boolean).join(' ')}
            aria-label={named(d, { day: 'numeric', month: 'long', year: 'numeric' })} onClick={() => pick(d)}>{d.day}</button>
        )
      })}
    </div>
  )
}

/** Says so if the device and this Mac do not show the same time. */
export function Differences({ at, clock }: { at: number; clock: Clock }) {
  const mac = Date.now()
  const gap = onTheWall(at, clock).offset + new Date(mac).getTimezoneOffset()
  const off = at - mac
  return (
    <>
      {Math.abs(off) > 30_000 && <p className="clock-off"><Icon name="warning" size={15} /><span>{say(off < 0 ? 'clock.isBehind' : 'clock.isAhead', { time: Math.abs(off) < 60_000 ? say('clock.halfMinute') : span(Math.abs(off)) })}</span></p>}
      {gap !== 0 && <p className="clock-zone">{say('clock.isYourIn', { place: clock.zone ? placeOf(clock.zone).place : say('clock.theDevice'), gap: zoneGap(gap), place2: placeOf(macZone()).place })}</p>}
    </>
  )
}

/** The device's time in the menu bar, with a clock and a calendar behind it. */
export function ClockMenu({ at, clock }: { at: number; clock: Clock }) {
  return (
    <Popup name={say('clock.dateTime')} title={clock.zone ? say('clock.timeDevice', { zone: clock.zone }) : say('clock.timeDevice2')} onOpen={() => void loadTime()}
      sign={<time>{deviceTime(at, clock, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</time>}>
      {(close) => (
        <div className="clock-panel">
          <Now at={at} clock={clock} />
          <Differences at={at} clock={clock} />
          <PanelCalendar today={onTheWall(at, clock)} />
          <hr />
          <button className="more" onClick={() => { close(); openSettings('time') }}>{say('clock.dateTimeSettings')}</button>
        </div>
      )}
    </Popup>
  )
}

/** Here a chosen day only tells where it lies. */
function PanelCalendar({ today }: { today: Day }) {
  const [picked, setPicked] = useState<Day | null>(null)
  const day = picked ?? today
  return (
    <>
      <Calendar today={today} picked={day} onPick={setPicked} />
      <p className="day-note"><b>{named(day, { weekday: 'long', day: 'numeric', month: 'long', year: day.year === today.year ? undefined : 'numeric' })}</b><span>{say('clock.week', { day: weekOf(day), day2: distance(day, today) })}</span></p>
    </>
  )
}

export function Now({ at, clock }: { at: number; clock: Clock }) {
  const wall = onTheWall(at, clock)
  const time = deviceTime(at, clock, { hour: '2-digit', minute: '2-digit' })
  return (
    <div className="clock-now">
      <Face {...wall} />
      <div>
        <b>{time}<small>{String(wall.second).padStart(2, '0')}</small></b>
        <span>{deviceTime(at, clock, { weekday: 'long' })}</span>
        <span>{deviceTime(at, clock, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
        <small>{clock.zone ? `${placeOf(clock.zone).place}, ` : ''}{utc(wall.offset)}</small>
      </div>
    </div>
  )
}

/** The device's time right now, counted on from when we read it. */
export const useDeviceNow = (clock: Clock, takenAt: number) => clock.now + (useNow(1000) - takenAt)
