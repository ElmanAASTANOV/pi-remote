/** How the app looks on this phone, and what it asks before it does something. */
import { useRef, useState, type ReactNode } from 'react'
import { toSshError } from '../../src/backend'
import { BUILT_IN, chooseWallpaper, LIVING, useOwnPicture, useWallpaper, type LivingId } from '../../src/wallpaper'
import { Icon } from '../../src/ui/icons'
import { Badge, Bar, buzz, Chips, Group, Scroll, Spinner, SwitchRow } from './parts'
import { checksOwner, setChecksOwner } from './phone'
import { chooseLook, useLook, type Look } from './theme'
import { Scenery } from './Wall'

const SHOWS: Record<LivingId, string> = { volcano: 'Smokes more when the processor works', harbour: 'Ships come and go with the network', station: 'Lights up with what runs', motherboard: 'Shows the heat on the chip' }

export function WallpaperPage() {
  const { id, ownUrl } = useWallpaper()
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const pick = (key: string, name: string, run: () => void, picture: ReactNode, note?: string) => (
    <button key={key} role="radio" aria-checked={id === key} onClick={() => { buzz(8); run() }}><span>{picture}<i><Icon name="check" size={18} /></i></span><b>{name}</b>{note && <small>{note}</small>}</button>
  )
  return (
    <>
      <Bar title="Wallpaper" note="Moving ones show what the device does" />
      <Scroll>
        <Group title="Moving"><div className="walls two-wide" role="radiogroup" aria-label="Moving">{LIVING.map((w) => pick(w.id, w.name, () => chooseWallpaper(w.id), <Scenery id={w.id} still moves={id === w.id} />, SHOWS[w.id]))}</div></Group>
        <Group title="Still"><div className="walls" role="radiogroup" aria-label="Still">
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
