/** How the app looks on this phone, and what it asks before it does something. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { LANGUAGE, languageChoice, languageFor, LANGUAGES, say } from '../../src/language'
import { toSshError } from '../../src/backend'
import { chooseLanguage, useApp } from '../../src/store'
import { en } from '../../src/texts/en'
import { BUILT_IN, chooseWallpaper, LIVING, useOwnPicture, useWallpaper, type LivingId } from '../../src/wallpaper'
import { Icon } from '../../src/ui/icons'
import { Badge, Bar, buzz, Chips, Group, Scroll, Spinner, SwitchRow } from './parts'
import { checksOwner, setChecksOwner } from './phone'
import { useShells } from './Terminal'
import { chooseLook, useLook, type Look } from './theme'
import { Scenery, setWallMoves, wallMoves } from './Wall'

const SHOWS: Record<LivingId, string> = { volcano: say('look.smokesMoreWhenProcessor'), harbour: say('look.shipsComeGoWith'), station: say('look.lightsUpWithWhat'), motherboard: say('look.showsHeatChip'), baku: say('look.fireRunsUpTowers'), munich: say('look.lightClimbsTower'), park: say('look.lightClimbsTower'), wiesn: say('look.wheelTurnsFaster') }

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
      <Bar title={say('looks.wallpaper')} note={say('services.behindApps')} />
      <Scroll>
        <Group title={say('look.largeScenes')}><div className="walls two-wide" role="radiogroup" aria-label={say('look.largeScenes')}>{LIVING.map((w, i) => pick(w.id, w.name, () => chooseWallpaper(w.id), i < drawn && <Scenery id={w.id} still moves={moves && id === w.id} />, moves ? SHOWS[w.id] : undefined))}</div></Group>
        <div className="card list after-map"><SwitchRow title={say('look.letLargeScenesMove')} note={say('look.theyShowWhatDevice')} on={moves} onChange={(on) => { setMoves(on); setWallMoves(on) }} /></div>
        <Group title={say('look.simpleOnes')}><div className="walls" role="radiogroup" aria-label={say('look.simpleOnes')}>
          {BUILT_IN.map((w) => pick(w.id, w.name, () => chooseWallpaper(w.id), <Scenery id={w.id} still />))}
          {ownUrl && pick('own', say('looks.yourPicture'), () => chooseWallpaper('own'), <img src={ownUrl} alt="" />)}
          <button onClick={() => input.current!.click()}><span className="add">{busy ? <em className="spinner" /> : <Icon name="plus" size={28} />}</span><b>{ownUrl ? say('look.anotherOne') : say('looks.yourPicture')}</b></button>
        </div></Group>
        <input ref={input} type="file" accept="image/*" hidden aria-label={say('looks.picture')} onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = '' // so the same picture can be chosen again
          setProblem(null)
          if (!file) return
          setBusy(true)
          useOwnPicture(file).catch((err) => setProblem(err instanceof Error ? err.message : toSshError(err).message)).finally(() => setBusy(false))
        }} />
        {busy && <Spinner text={say('look.makingSmallerCopy')} />}
        {problem && <p className="problem after-map" role="alert">{problem}</p>}
      </Scroll>
    </>
  )
}

const LOOKS: { value: Look; name: string }[] = [{ value: 'auto', name: say('look.asPhone') }, { value: 'light', name: say('looks.light') }, { value: 'dark', name: say('looks.dark') }]

/** Where the app goes on once the page has loaded again in the new language: this device, with the page Look open. */
const COMES_BACK = 'comes-back'
export function comesBack(): string | null {
  const device = sessionStorage.getItem(COMES_BACK)
  sessionStorage.removeItem(COMES_BACK)
  return device
}

/** Each language stands here by its own name, and the English word beside the other one, so nobody gets lost in a language they can't read. */
function LanguageOfApp() {
  const [choice, setChoice] = useState(languageChoice)
  const title = LANGUAGE === 'en' ? say('looks.language') : `${say('looks.language')} / ${en['looks.language']}`
  const choose = (to: typeof choice) => {
    buzz(6)
    chooseLanguage(to, () => { if (languageFor(to) !== LANGUAGE) sessionStorage.setItem(COMES_BACK, useApp.getState().device?.id ?? ''); setChoice(to) }, useShells.getState().all.length > 0)
  }
  return <Group title={title}><Chips label={title} value={choice} options={[{ value: 'auto', name: say('look.asPhone') }, ...LANGUAGES.map((l) => ({ value: l.id, name: l.name }))]} onChange={choose} /></Group>
}

export function LookPage() {
  const look = useLook((s) => s.look)
  const [owner, setOwner] = useState(checksOwner)
  return (
    <>
      <Bar title={say('find.lookSafety')} />
      <Scroll>
        <Group title={say('looks.lightOrDark')} note={say('look.controlPanelSwitchesToo')}><Chips label={say('looks.lightOrDark')} value={look} options={LOOKS} onChange={(to) => { buzz(6); chooseLook(to) }} /></Group>
        <LanguageOfApp />
        <Group title={say('look.safety')}><div className="card list"><SwitchRow lead={<Badge icon="lock" tint="berry" />} title={say('look.askFingerprint')} note={say('look.orCodePhoneBefore')} on={owner} onChange={(on) => void setChecksOwner(on).then((done) => done && setOwner(on))} /></div></Group>
        <p className="footnote">{say('look.sizeTextFollowsSettings')}</p>
      </Scroll>
    </>
  )
}
