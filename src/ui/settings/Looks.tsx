import { useEffect, useRef, useState } from 'react'
import { backend, toSshError, type Look } from '../../backend'
import { chooseTextSize, TEXT_SIZES, useTextSize } from '../../textSize'
import { BUILT_IN, chooseWallpaper, useOwnPicture, useWallpaper } from '../../wallpaper'
import { Picture } from '../Wallpaper'
import { Page } from './parts'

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
    <Page icon="picture" tint="orange" title="Appearance" about="How this app looks on your Mac, for all devices">
      <LightOrDark />
      <TextSize />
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
      <h3 className="over">Light or dark <small>Automatic uses the same setting as your Mac</small></h3>
      <div className="tiles looks" role="radiogroup" aria-label="Light or dark">
        {LOOKS.map((l) => <button key={l.id} role="radio" aria-checked={look === l.id} onClick={() => choose(l.id)}><LookPicture look={l.id} />{l.name}</button>)}
      </div>
      {problem && <p className="problem" role="alert">{problem}</p>}
    </>
  )
}

function TextSize() {
  const { scale } = useTextSize()
  return (
    <>
      <h3 className="over">Text size <small>{TEXT_SIZES.find((s) => s.scale === scale)?.name}</small></h3>
      <div className="text-sizes">
        <span aria-hidden="true">A</span>
        <div role="radiogroup" aria-label="Text size">
          {TEXT_SIZES.map((s) => <input key={s.scale} type="radio" name="text-size" aria-label={s.name} title={s.name} checked={s.scale === scale} onChange={() => chooseTextSize(s.scale)} />)}
        </div>
        <span aria-hidden="true">A</span>
      </div>
    </>
  )
}

function Wallpapers() {
  const { id, ownUrl } = useWallpaper()
  const [problem, setProblem] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <h3 className="over">Wallpaper <button className="pill" onClick={() => input.current!.click()}>Choose picture…</button></h3>
      <div className="tiles" role="radiogroup" aria-label="Wallpaper">
        {BUILT_IN.map((w) => (
          <button key={w.id} role="radio" aria-checked={id === w.id} onClick={() => chooseWallpaper(w.id)}><Picture id={w.id} small />{w.name}</button>
        ))}
        {ownUrl && <button role="radio" aria-checked={id === 'own'} onClick={() => chooseWallpaper('own')}><img className="thumb" src={ownUrl} alt="" draggable={false} />Your picture</button>}
      </div>
      <input ref={input} type="file" accept="image/*" hidden aria-label="Picture"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = '' // so the same picture can be chosen again
          setProblem(null)
          if (file) useOwnPicture(file).catch((err) => setProblem(err instanceof Error ? err.message : toSshError(err).message))
        }} />
      {problem && <p className="problem" role="alert">{problem}</p>}
      <p className="hint">The app keeps its own copy of a picture you choose on this Mac.</p>
    </>
  )
}
