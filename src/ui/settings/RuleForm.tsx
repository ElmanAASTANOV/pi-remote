import { useState } from 'react'
import { saveRule } from '../../firewall'
import { holderIn, placesOf, portsText, readPorts, type Firewall, type Kind, type Rule } from '../../probe/firewall'
import { Icon } from '../icons'
import { Choice } from '../Monitor'
import { RuleWays } from './FirewallPage'

/** Ports that people often need. */
const KNOWN: { title: string; port: number; kind: Kind }[] = [
  { title: 'Website', port: 80, kind: 'tcp' }, { title: 'Secure website', port: 443, kind: 'tcp' }, { title: 'Shared folders', port: 445, kind: 'tcp' },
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
    void saveRule({ ...r, title: r.title.trim() || known.find((k) => k.port === r.from && r.to === r.from)?.title || `Port ${portsText(r)}` })
    onShow(r.id)
  }
  return (
    <form className="fw-form" aria-label={old ? 'Edit rule' : 'New rule'} onSubmit={(e) => { e.preventDefault(); save() }}>
      <header>
        <button type="button" className="round" title="Back to the list" aria-label="Back to the list" onClick={() => set(null)}><Icon name="back" size={17} /></button>
        <h3>{old ? 'Edit rule' : 'New rule'}</h3><small>For a port that is not in the list</small>
      </header>
      {!old && (
        <div className="fw-known" role="group" aria-label="Often used">
          {known.map((k, i) => <button key={k.port} type="button" style={{ animationDelay: `${i * 35}ms` }} aria-pressed={r.from === k.port && r.to === k.port} onClick={() => { setText(String(k.port)); set({ ...r, title: k.title, from: k.port, to: k.port, kind: k.kind }) }}>{k.title} <b>{k.port}</b></button>)}
        </div>
      )}
      <div className="fw-fields">
        <label className={(tried && wrong) || holder ? 'bad' : ''}><span>Port</span><input value={text} inputMode="numeric" placeholder="8123" autoFocus autoComplete="off" aria-invalid={!!holder || (tried && !!wrong)} onChange={(e) => type(e.target.value)} /></label>
        <label><span>Name</span><input value={r.title} placeholder="What is it for?" maxLength={40} autoComplete="off" onChange={(e) => set({ ...r, title: e.target.value })} /></label>
        <div><span>Type</span><Choice label="Type" value={r.kind} options={[{ value: 'tcp', name: 'TCP' }, { value: 'udp', name: 'UDP' }, { value: 'both', name: 'Both' }]} onChange={(kind) => set({ ...r, kind })} /></div>
      </div>
      <p className="fw-hint" role="alert">
        {holder ? <><Icon name="warning" size={15} /><span>Port {holder.port} belongs to {holder.title}. Change it there.</span><button type="button" className="pill" onClick={() => onShow(holder.key)}>Show it</button></>
          : tried && wrong ? <><Icon name="warning" size={15} /><span>{wrong}</span></>
            : <span className="calm">Most apps use TCP. Games, calls and WireGuard often use UDP. For several ports, type a range like 5000-5010.</span>}
      </p>
      <div className="fw-ways still"><RuleWays rule={r} set={set} places={placesOf(f)} /></div>
      <footer><button type="button" className="pill" onClick={() => set(null)}>Cancel</button><button className="fw-go">{old ? 'Save rule' : 'Add rule'}</button></footer>
    </form>
  )
}
