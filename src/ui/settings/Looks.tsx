import { useEffect, useRef, useState } from 'react'
import { backend, toSshError, type Look } from '../../backend'
import { chooseDock, DOCK_MODES, useDockMode, type DockMode } from '../../dock'
import { useApp } from '../../store'
import { chooseTextSize, TEXT_SIZES, useTextSize } from '../../textSize'
import { BUILT_IN, chooseWallpaper, LIVING, useOwnPicture, useWallpaper, type LivingId } from '../../wallpaper'
import { Icon } from '../icons'
import { Picture } from '../Picture'
import { ALIVE } from '../Wallpaper'
import { Page } from './parts'
import { COMPUTER } from '../../system'

const LOOKS: { id: Look; name: string }[] = [
  { id: 'auto', name: 'Automatic' },
  { id: 'light', name: 'Light' },
  { id: 'dark', name: 'Dark' },
]

/** A small window on a desktop. Automatic shows half of each. */
function LookPicture({ look }: { look: Look }) {
  const scene = (dark: boolean) => (
    <>
      <rect width="136" height="86" fill={dark ? '#1f3f55' : '#a9cbd0'} />
      <path d="M0 62c30-14 56 4 84-6s36-6 52-2v32H0z" fill={dark ? '#0b1d28' : '#3f6670'} />
      <rect x="26" y="18" width="84" height="50" rx="5" fill={dark ? '#20272d' : '#f6f4ef'} />
      <g fill={dark ? '#ffffff30' : '#0000001f'}><rect x="34" y="34" width="20" height="4" rx="2" /><rect x="34" y="42" width="16" height="4" rx="2" /><rect x="60" y="34" width="42" height="26" rx="3" /></g>
      <circle cx="33" cy="25" r="2" fill="#ee6a5f" /><circle cx="39" cy="25" r="2" fill="#f5bd4f" /><circle cx="45" cy="25" r="2" fill="#61c454" />
    </>
  )
  return (
    <svg className="thumb" viewBox="0 0 136 86" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {scene(look === 'dark')}
      {look === 'auto' && <><clipPath id="dark-half"><path d="M68 0h68v86H68z" /></clipPath><g clipPath="url(#dark-half)">{scene(true)}</g></>}
    </svg>
  )
}

/** How the app itself looks: light or dark, and the picture behind the windows. */
export function LookPage() {
  return (
    <Page icon="picture" tint="orange" title="Appearance" about={`How this app looks on your ${COMPUTER}, for all devices`}>
      <LightOrDark />
      <TextSize />
      <DockChoice />
      <Wallpapers />
    </Page>
  )
}

function LightOrDark() {
  const [look, setLook] = useState<Look | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => void backend.look().then(setLook, () => setLook('auto')), [])
  const choose = (to: Look) => {
    setLook(to)
    setProblem(null)
    backend.setLook(to).catch((e) => setProblem(toSshError(e).message))
  }
  return (
    <>
      <h3 className="over">Light or dark <small>Automatic uses the same setting as your {COMPUTER}</small></h3>
      <div className="tiles looks" role="radiogroup" aria-label="Light or dark">
        {LOOKS.map((l) => <button key={l.id} role="radio" aria-checked={look === l.id} onClick={() => choose(l.id)}><LookPicture look={l.id} />{l.name}</button>)}
      </div>
      {problem && <p className="problem" role="alert">{problem}</p>}
    </>
  )
}

/** The text changes when you let go. Before that, the line would move away under the pointer. */
function TextSize() {
  const { scale } = useTextSize()
  const chosen = Math.max(0, TEXT_SIZES.findIndex((s) => s.scale === scale))
  const [at, setAt] = useState<number | null>(null)
  const near = TEXT_SIZES[Math.round(at ?? chosen)]!
  const last = TEXT_SIZES.length - 1
  const choose = (n: number) => { setAt(null); chooseTextSize(TEXT_SIZES[Math.max(0, Math.min(last, Math.round(n)))]!.scale) }
  const letGo = () => at !== null && choose(at)
  const keys: Record<string, number> = { ArrowLeft: chosen - 1, ArrowDown: chosen - 1, ArrowRight: chosen + 1, ArrowUp: chosen + 1, Home: 0, End: last }
  return (
    <>
      <h3 className="over">Text size <small>{near.name}</small></h3>
      <div className="text-sizes">
        <span aria-hidden="true">A</span>
        <div>
          {TEXT_SIZES.map((s) => <i key={s.scale} />)}
          <input type="range" min={0} max={last} step={0.01} value={at ?? chosen} aria-label="Text size" aria-valuetext={near.name}
            onChange={(e) => setAt(Number(e.target.value))} onPointerUp={letGo} onPointerCancel={letGo} onBlur={letGo}
            onKeyDown={(e) => { if (e.key in keys) { e.preventDefault(); choose(keys[e.key]!) } }} />
        </div>
        <span aria-hidden="true">A</span>
      </div>
    </>
  )
}

/** A small desktop that plays what the Dock does. */
function DockPicture({ mode }: { mode: DockMode }) {
  return (
    <svg className={`thumb dock-play ${mode}`} viewBox="0 0 136 68" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <rect className="sky" width="136" height="86" /><path className="hill" d="M0 44c30-14 56 4 84-6s36-6 52-2v32H0z" />
      <g className="pane"><rect width="84" height="38" rx="5" /><path className="lines" d="M9 17h26M9 24h40M9 31h18" /><circle cx="7" cy="7" r="2" fill="#ee6a5f" /><circle cx="13" cy="7" r="2" fill="#f5bd4f" /><circle cx="19" cy="7" r="2" fill="#61c454" /></g>
      <g className="bar"><rect x="38" y="50" width="60" height="14" rx="5" />{['#d98d3a', '#3f8f94', '#5d7480', '#e0705a'].map((c, i) => <rect key={c} x={42.5 + i * 13.5} y="52.5" width="9.5" height="9" rx="2.6" style={{ fill: c }} />)}</g>
      {mode !== 'always' && <path className="hand" d="M0 0v11l3-2.6 2 4.4 2-.9-2-4.3h4z" />}
    </svg>
  )
}

function DockChoice() {
  const { mode } = useDockMode()
  return (
    <>
      <h3 className="over">Dock <small>{DOCK_MODES.find((m) => m.id === mode)!.about}</small></h3>
      <div className="tiles looks" role="radiogroup" aria-label="Dock">
        {DOCK_MODES.map((m) => <button key={m.id} role="radio" aria-checked={mode === m.id} title={m.about} onClick={() => chooseDock(m.id)}><DockPicture mode={m.id} />{m.name}</button>)}
      </div>
      {mode !== 'always' && <p className="hint">To bring it back, move the pointer to the bottom edge.</p>}
    </>
  )
}

const LiveMark = () => <span className="live-mark"><i />Live</span>

/** The small picture moves for a moment when it comes in sight, and while the pointer is on it, so one can see that it is alive. */
function LiveTile({ id, name, chosen }: { id: LivingId; name: string; chosen: boolean }) {
  const [moves, setMoves] = useState(false)
  const tile = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    let end: ReturnType<typeof setTimeout> | undefined
    const sight = new IntersectionObserver(([now]) => {
      if (!now!.isIntersecting) return
      sight.disconnect()
      setMoves(true)
      end = setTimeout(() => setMoves(tile.current!.matches(':hover')), 6000)
    }, { threshold: 0.6 })
    sight.observe(tile.current!)
    return () => { sight.disconnect(); clearTimeout(end) }
  }, [])
  const Alive = ALIVE[id]
  return (
    <button ref={tile} className="live-tile" role="radio" aria-checked={chosen} aria-label={`${name}, live`} onClick={() => chooseWallpaper(id)}
      onMouseEnter={() => setMoves(true)} onMouseLeave={() => setMoves(false)}>
      <Alive small moves={moves && !matchMedia('(prefers-reduced-motion: reduce)').matches} /><LiveMark />{name}
    </button>
  )
}

function Wallpapers() {
  const { id, ownUrl } = useWallpaper()
  const host = useApp((s) => s.info!.host)
  const [problem, setProblem] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <h3 className="over">Wallpaper <small>One of these, or any picture from your {COMPUTER}</small></h3>
      <div className="walls">
        <div className="tiles" role="radiogroup" aria-label="Wallpaper">
          {LIVING.map((w) => <LiveTile key={w.id} {...w} chosen={id === w.id} />)}
          {BUILT_IN.map((w) => (
            <button key={w.id} role="radio" aria-checked={id === w.id} onClick={() => chooseWallpaper(w.id)}><Picture id={w.id} small />{w.name}</button>
          ))}
          {ownUrl && <button role="radio" aria-checked={id === 'own'} onClick={() => chooseWallpaper('own')}><img className="thumb" src={ownUrl} alt="" draggable={false} />Your picture</button>}
          <button className="add-picture" aria-label={ownUrl ? 'Choose another picture' : 'Add your picture'} onClick={() => input.current!.click()}><span className="thumb"><Icon name="plus" size={24} /></span>{ownUrl ? 'Another picture…' : 'Add your picture…'}</button>
        </div>
        <div className="live-cost">
          <p className="live-what"><LiveMark />These move with what {host} does right now.</p>
          <div><Icon name="mac" size={19} /><p><b>Your {COMPUTER} draws it</b>That takes some processor and battery, and more while {host} is busy.</p></div>
          <div><Icon name="board" size={19} /><p><b>{host} reports for it</b>One short reading every 5 seconds takes a little processor and network.</p></div>
          <p className="live-rest"><Icon name="pause" size={14} />Both stop while you use another app or a window fills the screen.</p>
        </div>
      </div>
      <input ref={input} type="file" accept="image/*" hidden aria-label="Picture"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = '' // so the same picture can be chosen again
          setProblem(null)
          if (file) useOwnPicture(file).catch((err) => setProblem(err instanceof Error ? err.message : toSshError(err).message))
        }} />
      {problem && <p className="problem" role="alert">{problem}</p>}
      <p className="hint">The app keeps its own copy of a picture you choose on this {COMPUTER}.</p>
    </>
  )
}
