import type { CSSProperties } from 'react'
import { digits, say } from '../../language'
import { bytes, deviceTime, whole } from '../../format'
import { openMonitor } from '../../monitor'
import { loadInWords, readKernel, sshCommand } from '../../probe/about'
import type { DeviceInfo } from '../../probe/read'
import { onTheWall, placeOf, utc, type Clock } from '../../probe/time'
import { openSettings, useApp } from '../../store'
import { Avatar } from '../Avatar'
import { Face, useDeviceNow } from '../Clock'
import { Copy, Tile } from './parts'

const LENGTH = 2 * Math.PI * 38
const PINS = [30, 40, 50, 60, 70]
const TRENDS = { up: say('aboutCards.goingUp'), down: say('aboutCards.goingDown'), even: say('aboutCards.steady') }

/** The lower part of the About page. A card is left out when the device gave no value for it. */
export function AboutCards({ info }: { info: DeviceInfo }) {
  const { live, takenAt } = useApp()
  return (
    <>
      <div className="about-two">
        <SignedIn info={info} />
        {info.load.length === 3 && <LoadCard load={info.load} cores={info.cores ?? 1} />}
      </div>
      <div className="about-three">
        {info.swap && <SwapCard {...info.swap} />}
        {info.kernel && <KernelCard text={info.kernel} />}
        {live ? <LiveZone clock={info.clock} takenAt={takenAt} /> : <ZoneCard clock={info.clock} />}
      </div>
    </>
  )
}

function SignedIn({ info }: { info: DeviceInfo }) {
  const device = useApp((s) => s.device)
  const command = device && sshCommand(device)
  return (
    <section className="sign-card">
      <div className="sign-who">
        <Avatar name={info.user} size={44} />
        <div><small>{say('aboutCards.signedAs')}</small><b>{info.user}<i>@</i>{info.host}</b></div>
      </div>
      {command && (
        <div>
          <small>{say('aboutCards.fromTerminal')}</small>
          <p className="sign-line"><i aria-hidden="true">$</i><code>{command}</code><Copy text={command} /></p>
        </div>
      )}
    </section>
  )
}

function LoadCard({ load, cores }: { load: number[]; cores: number }) {
  const { now, trend } = loadInWords(load, cores)
  const spans = [[15, load[2]!], [5, load[1]!], [1, load[0]!]] as const
  return (
    <button className="about-card load-card blue" title={say('aboutCards.openSystemMonitor')} onClick={() => openMonitor('cpu')}>
      <span className="load-text">
        <small>{say('aboutCards.loadOverTime')}</small>
        <b>{now}</b>
        <span className={`trend ${trend}`}>
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6h8M6.5 2.5 10 6 6.5 9.5" /></svg>{TRENDS[trend]}
        </span>
        <small>{load[0]! > cores ? say('aboutCards.someWorkHasWait') : cores === 1 ? say('aboutCards.fullBarBusyCore') : say('aboutCards.fullBarAllCores', { cores })}</small>
      </span>
      <span className="load-bars">
        {spans.map(([minutes, value]) => (
          <span key={minutes} className={value > cores ? 'beyond' : undefined}>
            <b>{digits(value, 2)}</b>
            <i style={{ '--part': `${Math.min(1, value / cores) * 100}%` } as CSSProperties} />
            <small>{say('aboutCards.min', { minutes })}</small>
          </span>
        ))}
      </span>
    </button>
  )
}

function SwapCard({ total, free }: { total: number; free: number }) {
  const used = total - free
  const part = used / total
  return (
    <button className="about-card berry" title={say('aboutCards.openSystemMonitor')} onClick={() => openMonitor('memory')}>
      <span className={part >= 0.5 ? 'dial high' : 'dial'}>
        <svg viewBox="0 0 92 92" aria-hidden="true">
          <circle className="track" cx="46" cy="46" r="38" />
          {used > 0 && <circle className="fill" cx="46" cy="46" r="38" strokeDasharray={LENGTH} strokeDashoffset={LENGTH * (1 - part)} />}
        </svg>
        <b>{part > 0 && part < 0.01 && '<'}{whole(part > 0 && part < 0.01 ? 1 : part * 100)}</b>
      </span>
      <small>{say('aboutCards.swap')}</small>
      <b>{bytes(used, 1024)}</b>
      <small>{say(part < 0.1 ? 'aboutCards.hardlyUsed' : part < 0.5 ? 'aboutCards.inUse' : 'aboutCards.memoryRanShort', { total: bytes(total, 1024) })}</small>
    </button>
  )
}

function KernelCard({ text }: { text: string }) {
  const kernel = readKernel(text)
  return (
    <section className="about-card indigo" title={text}>
      {kernel ? (
        <svg className="kernel-chip" viewBox="0 0 100 100" aria-hidden="true">
          {PINS.map((at) => <path key={at} d={`M${at} 8v84M8 ${at}h84`} />)}
          <rect x="18" y="18" width="64" height="64" rx="13" />
          <circle cx="28" cy="28" r="2.6" />
          <text x="50" y="55">{kernel.bits}</text><text className="unit" x="50" y="69">{say('aboutCards.bit')}</text>
        </svg>
      ) : <Tile icon="cpu" tint="indigo" size={44} />}
      <small>{say('aboutCards.kernel')}</small>
      <b>{kernel?.version ?? text}</b>
      {kernel && <small>{say('aboutCards.for', { system: kernel.system, chip: kernel.chip })}{kernel.build && <><br />{kernel.build}</>}</small>}
      <Copy text={text} />
    </section>
  )
}

const LiveZone = ({ clock, takenAt }: { clock: Clock; takenAt: number }) => <ZoneCard clock={clock} at={useDeviceNow(clock, takenAt)} />

/** Without `at`, as in a saved copy, it can't tell the time. */
function ZoneCard({ clock, at }: { clock: Clock; at?: number }) {
  const wall = onTheWall(at ?? clock.now, clock)
  const zone = clock.zone ? placeOf(clock.zone) : null
  const offset = utc(wall.offset)
  return (
    <button className="about-card green" title={say('aboutCards.openDateAmpTime')} onClick={() => openSettings('time')}>
      {at === undefined ? <Tile icon="clock" tint="green" size={44} /> : <Face {...wall} />}
      <small>{say('aboutCards.timeZone')}</small>
      <b>{zone?.place ?? offset}</b>
      {zone && <small>{[zone.region, offset].filter(Boolean).join(', ')}</small>}
      {at !== undefined && <time>{deviceTime(at, clock, { hour: '2-digit', minute: '2-digit' })}</time>}
    </button>
  )
}
