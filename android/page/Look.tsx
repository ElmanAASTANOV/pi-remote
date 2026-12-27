/** How the app looks on this phone, and what it asks before it does something. */
import { useRef, useState, type ReactNode } from 'react'
import { toSshError } from '../../src/backend'
import { BUILT_IN, chooseWallpaper, useOwnPicture, useWallpaper } from '../../src/wallpaper'
import { Icon } from '../../src/ui/icons'
import { Picture } from '../../src/ui/Wallpaper'
import { Badge, Bar, buzz, Group, Scroll, Spinner, SwitchRow } from './parts'
import { checksOwner, setChecksOwner } from './phone'

export function LookPage() {
  const { id, ownUrl } = useWallpaper()
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [owner, setOwner] = useState(checksOwner)
  const input = useRef<HTMLInputElement>(null)
  const tile = (key: string, name: string, on: boolean, run: () => void, picture: ReactNode) => <button key={key} role="radio" aria-checked={on} onClick={() => { buzz(6); run() }}><span>{picture}{on && <i><Icon name="check" size={20} /></i>}</span>{name}</button>
  return (
    <>
      <Bar title="Look" />
      <Scroll>
        <section className="look-now" aria-hidden="true">{id === 'own' && ownUrl ? <img src={ownUrl} alt="" /> : <Picture id={id === 'own' ? 'dusk' : id} small />}</section>
        <Group title="Background">
          <div className="tiles" role="radiogroup" aria-label="Background">
            {BUILT_IN.map((w) => tile(w.id, w.name, id === w.id, () => chooseWallpaper(w.id), <Picture id={w.id} small />))}
            {ownUrl && tile('own', 'Your picture', id === 'own', () => chooseWallpaper('own'), <img src={ownUrl} alt="" />)}
            <button onClick={() => input.current!.click()}><span className="add">{busy ? <i className="spinner" /> : <Icon name="plus" size={28} />}</span>{ownUrl ? 'Another one' : 'Your picture'}</button>
          </div>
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
        </Group>
        <Group title="Safety"><div className="card list"><SwitchRow lead={<Badge icon="lock" tint="berry" />} title="Ask for your fingerprint" note="Or the code of the phone, before a change that can do harm" on={owner} onChange={(on) => void setChecksOwner(on).then((done) => done && setOwner(on))} /></div></Group>
        <p className="footnote">Light or dark and the text size follow the settings of your phone.</p>
      </Scroll>
    </>
  )
}
