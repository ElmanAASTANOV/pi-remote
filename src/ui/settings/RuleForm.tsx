import { useState } from 'react'
import { say } from '../../language'
import { saveRule } from '../../firewall'
import { holderIn, placesOf, portsText, readPorts, type Firewall, type Kind, type Rule } from '../../probe/firewall'
import { Icon } from '../icons'
import { Choice } from '../Monitor'
import { RuleWays } from './FirewallPage'

/** Ports that people often need. */
const KNOWN: { title: string; port: number; kind: Kind }[] = [
  { title: say('ruleForm.website'), port: 80, kind: 'tcp' }, { title: say('ruleForm.secureWebsite'), port: 443, kind: 'tcp' }, { title: say('ruleForm.sharedFolders'), port: 445, kind: 'tcp' },
  { title: 'Home Assistant', port: 8123, kind: 'tcp' }, { title: 'MQTT', port: 1883, kind: 'tcp' }, { title: 'Pi-hole DNS', port: 53, kind: 'both' },
  { title: 'Minecraft', port: 25565, kind: 'tcp' }, { title: 'WireGuard', port: 51820, kind: 'udp' },
]

/** Both ways are open at first. Only the internet has to be let in by hand. */
export const newRule = (f: Firewall): Rule => ({ id: `rule-${Date.now().toString(36)}`, title: '', from: 0, to: 0, kind: 'tcp', in: placesOf(f).filter((p) => p !== 'internet'), out: placesOf(f) })

/** Makes a rule for a port by hand. `set(null)` leaves the page. */
export function RuleForm({ f, rule: r, set, onShow }: { f: Firewall; rule: Rule; set: (rule: Rule | null) => void; onShow: (key: string) => void }) {
  const [text, setText] = useState(r.from ? portsText(r) : '')
  const [tried, setTried] = useState(false)
  const old = f.own.some((x) => x.id === r.id)
  const ports = readPorts(text)
  const wrong = typeof ports === 'string' ? ports : null
  const holder = typeof ports === 'string' ? null : holderIn(f, { ...ports, kind: r.kind }, r.id)
  const known = KNOWN.filter((k) => !holderIn(f, { from: k.port, to: k.port, kind: k.kind }, r.id))
  const type = (value: string) => {
    setText(value)
    const read = readPorts(value)
    set({ ...r, ...(typeof read === 'string' ? { from: 0, to: 0 } : read) })
  }
  function save() {
    setTried(true)
    if (wrong || holder) return
    void saveRule({ ...r, title: r.title.trim() || known.find((k) => k.port === r.from && r.to === r.from)?.title || say('ruleForm.port', { portsText: portsText(r) }) })
    onShow(r.id)
  }
  return (
    <form className="fw-form" aria-label={old ? say('ruleForm.editRule') : say('ruleForm.newRule')} onSubmit={(e) => { e.preventDefault(); save() }}>
      <header>
        <button type="button" className="round" title={say('ruleForm.backList')} aria-label={say('ruleForm.backList')} onClick={() => set(null)}><Icon name="back" size={17} /></button>
        <h3>{old ? say('ruleForm.editRule') : say('ruleForm.newRule')}</h3><small>{say('ruleForm.portNotList')}</small>
      </header>
      {!old && (
        <div className="fw-known" role="group" aria-label={say('ruleForm.oftenUsed')}>
          {known.map((k, i) => <button key={k.port} type="button" style={{ animationDelay: `${i * 35}ms` }} aria-pressed={r.from === k.port && r.to === k.port} onClick={() => { setText(String(k.port)); set({ ...r, title: k.title, from: k.port, to: k.port, kind: k.kind }) }}>{k.title} <b>{k.port}</b></button>)}
        </div>
      )}
      <div className="fw-fields">
        <label className={(tried && wrong) || holder ? 'bad' : ''}><span>{say('ruleForm.port2')}</span><input value={text} inputMode="numeric" placeholder="8123" autoFocus autoComplete="off" aria-invalid={!!holder || (tried && !!wrong)} onChange={(e) => type(e.target.value)} /></label>
        <label><span>{say('ruleForm.name')}</span><input value={r.title} placeholder={say('ruleForm.whatIsItFor')} maxLength={40} autoComplete="off" onChange={(e) => set({ ...r, title: e.target.value })} /></label>
        <div><span>{say('ruleForm.type')}</span><Choice label={say('ruleForm.type')} value={r.kind} options={[{ value: 'tcp', name: 'TCP' }, { value: 'udp', name: 'UDP' }, { value: 'both', name: say('ruleForm.both') }]} onChange={(kind) => set({ ...r, kind })} /></div>
      </div>
      <p className="fw-hint" role="alert">
        {holder ? <><Icon name="warning" size={15} /><span>{say('ruleForm.portBelongsChangeThere', { port: holder.port, title: holder.title })}</span><button type="button" className="pill" onClick={() => onShow(holder.key)}>{say('ruleForm.showIt')}</button></>
          : tried && wrong ? <><Icon name="warning" size={15} /><span>{wrong}</span></>
            : <span className="calm">{say('ruleForm.mostAppsUseTcp')}</span>}
      </p>
      <div className="fw-ways still"><RuleWays rule={r} set={set} places={placesOf(f)} /></div>
      <footer><button type="button" className="pill" onClick={() => set(null)}>{say('ruleForm.cancel')}</button><button className="fw-go">{old ? say('ruleForm.saveRule') : say('ruleForm.addRule')}</button></footer>
    </form>
  )
}
