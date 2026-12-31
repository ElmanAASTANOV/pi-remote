import { useEffect, useRef, useState } from 'react'
import { LANGUAGE, languageChoice, LANGUAGES, say } from '../../language'
import { backend, toSshError, type Look } from '../../backend'
import { chooseDock, DOCK_MODES, useDockMode, type DockMode } from '../../dock'
import { chooseLanguage, useApp } from '../../store'
import { en } from '../../texts/en'
import { chooseTextSize, TEXT_SIZES, useTextSize } from '../../textSize'
import { BUILT_IN, chooseWallpaper, LIVING, useOwnPicture, useWallpaper, type LivingId } from '../../wallpaper'
import { Icon } from '../icons'
import { Choice } from '../Monitor'
import { Picture } from '../Picture'
import { ALIVE } from '../Wallpaper'
import { Page } from './parts'

const LOOKS: { id: Look; name: string }[] = [
  { id: 'auto', name: say('looks.automatic') },
  { id: 'light', name: say('looks.light') },
  { id: 'dark', name: say('looks.dark') },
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
    <Page icon="picture" tint="orange" title={say('looks.appearance')} about={say('looks.howAppLooksAll')}>
      <LightOrDark />
      <LanguageOfApp />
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
      <h3 className="over">{say('looks.lightOrDark')} <small>{say('looks.automaticUsesSameSetting')}</small></h3>
      <div className="tiles looks" role="radiogroup" aria-label={say('looks.lightOrDark')}>
        {LOOKS.map((l) => <button key={l.id} role="radio" aria-checked={look === l.id} onClick={() => choose(l.id)}><LookPicture look={l.id} />{l.name}</button>)}
      </div>
      {problem && <p className="problem" role="alert">{problem}</p>}
    </>
  )
}

/** Each language stands here by its own name, and the English word beside the other one, so nobody gets lost in a language they can't read. */
function LanguageOfApp() {
  const [choice, setChoice] = useState(languageChoice)
  const title = say('looks.language')
  return (
    <>
      <h3 className="over">{title}{LANGUAGE !== 'en' && ` / ${en['looks.language']}`} <small>{say('looks.automaticUsesLanguage')}</small></h3>
      <Choice label={title} value={choice} options={[{ value: 'auto', name: say('looks.automatic') }, ...LANGUAGES.map((l) => ({ value: l.id, name: l.name }))]}
        onChange={(to) => chooseLanguage(to, () => setChoice(to))} />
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
      <h3 className="over">{say('looks.textSize')} <small>{near.name}</small></h3>
      <div className="text-sizes">
        <span aria-hidden="true">A</span>
        <div>
          {TEXT_SIZES.map((s) => <i key={s.scale} />)}
          <input type="range" min={0} max={last} step={0.01} value={at ?? chosen} aria-label={say('looks.textSize')} aria-valuetext={near.name}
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
      <h3 className="over">{say('looks.dock')} <small>{DOCK_MODES.find((m) => m.id === mode)!.about}</small></h3>
      <div className="tiles looks" role="radiogroup" aria-label={say('looks.dock')}>
        {DOCK_MODES.map((m) => <button key={m.id} role="radio" aria-checked={mode === m.id} title={m.about} onClick={() => chooseDock(m.id)}><DockPicture mode={m.id} />{m.name}</button>)}
      </div>
      {mode !== 'always' && <p className="hint">{say('looks.bringBackMovePointer')}</p>}
    </>
  )
}

const LiveMark = () => <span className="live-mark"><i />{say('looks.live')}</span>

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
    <button ref={tile} className="live-tile" role="radio" aria-checked={chosen} aria-label={say('looks.live2', { name })} onClick={() => chooseWallpaper(id)}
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
      <h3 className="over">{say('looks.wallpaper')} <small>{say('looks.oneTheseOrAny')}</small></h3>
      <div className="walls">
        <div className="tiles" role="radiogroup" aria-label={say('looks.wallpaper')}>
          {LIVING.map((w) => <LiveTile key={w.id} {...w} chosen={id === w.id} />)}
          {BUILT_IN.map((w) => (
            <button key={w.id} role="radio" aria-checked={id === w.id} onClick={() => chooseWallpaper(w.id)}><Picture id={w.id} small />{w.name}</button>
          ))}
          {ownUrl && <button role="radio" aria-checked={id === 'own'} onClick={() => chooseWallpaper('own')}><img className="thumb" src={ownUrl} alt="" draggable={false} />{say('looks.yourPicture')}</button>}
          <button className="add-picture" aria-label={ownUrl ? say('looks.chooseAnotherPicture') : say('looks.addPicture')} onClick={() => input.current!.click()}><span className="thumb"><Icon name="plus" size={24} /></span>{ownUrl ? say('looks.anotherPicture') : say('looks.addPicture2')}</button>
        </div>
        <div className="live-cost">
          <p className="live-what"><LiveMark />{say('looks.theseMoveWithWhat', { host })}</p>
          <div><Icon name="mac" size={19} /><p><b>{say('looks.yourDrawsIt')}</b>{say('looks.takesSomeProcessorBattery', { host })}</p></div>
          <div><Icon name="board" size={19} /><p><b>{say('looks.reportsForIt', { host })}</b>{say('looks.oneShortReadingEvery')}</p></div>
          <p className="live-rest"><Icon name="pause" size={14} />{say('looks.bothStopWhileUse')}</p>
        </div>
      </div>
      <input ref={input} type="file" accept="image/*" hidden aria-label={say('looks.picture')}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = '' // so the same picture can be chosen again
          setProblem(null)
          if (file) useOwnPicture(file).catch((err) => setProblem(err instanceof Error ? err.message : toSshError(err).message))
        }} />
      {problem && <p className="problem" role="alert">{problem}</p>}
      <p className="hint">{say('looks.appKeepsOwnCopy')}</p>
    </>
  )
}
