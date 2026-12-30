/** How the app looks on this phone, and what it asks before it does something. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { toSshError } from '../../src/backend'
import { BUILT_IN, chooseWallpaper, LIVING, useOwnPicture, useWallpaper, type LivingId } from '../../src/wallpaper'
import { Icon } from '../../src/ui/icons'
import { Badge, Bar, buzz, Chips, Group, Scroll, Spinner, SwitchRow } from './parts'
import { checksOwner, setChecksOwner } from './phone'
import { chooseLook, useLook, type Look } from './theme'
import { Scenery, setWallMoves, wallMoves } from './Wall'

const SHOWS: Record<LivingId, string> = { volcano: 'Smokes more when the processor works', harbour: 'Ships come and go with the network', station: 'Lights up with what runs', motherboard: 'Shows the heat on the chip' }

/** These drawings are large. One after the other, they keep nobody waiting. */
function useOneByOne(all: number) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (n >= all) return
    const timer = setTimeout(() => setN(n + 1), n ? 60 : 520)
    return () => clearTimeout(timer)
  }, [n, all])
  return n
}

export function WallpaperPage() {
  const { id, ownUrl } = useWallpaper()
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const [moves, setMoves] = useState(wallMoves)
  const drawn = useOneByOne(LIVING.length)
  const pick = (key: string, name: string, run: () => void, picture: ReactNode, note?: string) => (
    <button key={key} role="radio" aria-checked={id === key} onClick={() => { buzz(8); run() }}><span>{picture}<i><Icon name="check" size={18} /></i></span><b>{name}</b>{note && <small>{note}</small>}</button>
  )
  return (
    <>
      <Bar title="Wallpaper" note="Behind your apps" />
      <Scroll>
        <Group title="Large scenes"><div className="walls two-wide" role="radiogroup" aria-label="Large scenes">{LIVING.map((w, i) => pick(w.id, w.name, () => chooseWallpaper(w.id), i < drawn && <Scenery id={w.id} still moves={moves && id === w.id} />, moves ? SHOWS[w.id] : undefined))}</div></Group>
        <div className="card list after-map"><SwitchRow title="Let the large scenes move" note="They show what the device does. It takes more battery, and older phones may get slow" on={moves} onChange={(on) => { setMoves(on); setWallMoves(on) }} /></div>
        <Group title="Simple ones"><div className="walls" role="radiogroup" aria-label="Simple ones">
          {BUILT_IN.map((w) => pick(w.id, w.name, () => chooseWallpaper(w.id), <Scenery id={w.id} still />))}
          {ownUrl && pick('own', 'Your picture', () => chooseWallpaper('own'), <img src={ownUrl} alt="" />)}
          <button onClick={() => input.current!.click()}><span className="add">{busy ? <em className="spinner" /> : <Icon name="plus" size={28} />}</span><b>{ownUrl ? 'Another one' : 'Your picture'}</b></button>
        </div></Group>
        <input ref={input} type="file" accept="image/*" hidden aria-label="Picture" onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = '' // so the same picture can be chosen again
          setProblem(null)
          if (!file) return
          setBusy(true)
          useOwnPicture(file).catch((err) => setProblem(err instanceof Error ? err.message : toSshError(err).message)).finally(() => setBusy(false))
        }} />
        {busy && <Spinner text="Making a smaller copy…" />}
        {problem && <p className="problem after-map" role="alert">{problem}</p>}
      </Scroll>
    </>
  )
}

const LOOKS: { value: Look; name: string }[] = [{ value: 'auto', name: 'As the phone' }, { value: 'light', name: 'Light' }, { value: 'dark', name: 'Dark' }]

export function LookPage() {
  const look = useLook((s) => s.look)
  const [owner, setOwner] = useState(checksOwner)
  return (
    <>
      <Bar title="Look and safety" />
      <Scroll>
        <Group title="Light or dark" note="The control panel switches it too"><Chips label="Light or dark" value={look} options={LOOKS} onChange={(to) => { buzz(6); chooseLook(to) }} /></Group>
        <Group title="Safety"><div className="card list"><SwitchRow lead={<Badge icon="lock" tint="berry" />} title="Ask for your fingerprint" note="Or the code of the phone, before a change that can do harm" on={owner} onChange={(on) => void setChecksOwner(on).then((done) => done && setOwner(on))} /></div></Group>
        <p className="footnote">The size of the text follows the settings of your phone.</p>
      </Scroll>
    </>
  )
}
