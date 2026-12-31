import { useEffect, useState } from 'react'
import { say } from '../../language'
import { goToDisks } from '../../disks'
import { hasFirewall } from '../../firewall'
import { addressesOf, type Share } from '../../probe/shares'
import { installSamba, loadSharePeople, loadShares, removeShare, useShareForm, useShares } from '../../shares'
import { openApp } from '../../store'
import { Icon } from '../icons'
import { PasswordBox } from '../PasswordBox'
import { Copy, Page, State, Switch } from '../settings/parts'
import { FolderBox } from './FolderBox'

/** The folders that others at home can open, and the way to a new one. `folder` is one to share right away. */
export function Shares({ folder }: { folder?: string | undefined }) {
  const { facts, problem, busy } = useShares()
  const [form, setForm] = useState<{ old: Share | null; folder: string } | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => void loadShares(), [])
  // Who has a password is known only to the administrator, so that comes first.
  const edit = (old: Share | null, at = '') => void loadSharePeople().then((may) => may && setForm({ old, folder: at }))
  const there = facts?.samba === 'on' || facts?.samba === 'off'
  useEffect(() => {
    if (!folder || !there) return
    goToDisks({ at: 'shares' })
    edit(null, folder)
  }, [folder, there])
  return (
    <Page icon="network" tint="blue" title={say('shares.sharedFolders')} about={facts?.ours.length ? say('shares.foundAs', { host: facts.host }) : say('shares.about')}
      actions={there && !form && <button className="pill go" disabled={!!busy} onClick={() => edit(null)}><Icon name="plus" size={13} /> {say('shares.shareFolder')}</button>}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {busy && <div className="reading"><span className="spinner" /> {busy}</div>}
      {!facts && !problem && <div className="reading"><span className="spinner" /> {say('shares.reading')}</div>}
      {facts?.samba === 'none' && <p className="sh-note"><Icon name="warning" size={16} /><span>{say('shares.cantInstall')}</span></p>}
      {facts?.samba === 'missing' && !busy && (
        <section className="nas-start">
          <Icon name="network" size={34} />
          <div><h3>{say('shares.needsSamba')}</h3><p>{say('shares.needsSambaText')}</p></div>
          <button className="pill go" onClick={installSamba}>{say('shares.install')}</button>
        </section>
      )}
      {form && <ShareForm key={form.old?.name ?? ''} old={form.old} folder={form.folder} close={() => setForm(null)} done={(name) => { setForm(null); setOpen(name) }} />}
      {there && !form && !facts.ours.length && !busy && <p className="sh-none"><Icon name="folder" size={26} /><span>{say('shares.nothingShared')}</span></p>}
      {!form && facts?.ours.map((s) => (
        <section key={s.name} className="dk-panel nas-share">
          <header>
            <Icon name="folder" size={24} />
            <div><h3>{s.name}</h3><small>{s.folder}</small></div>
            {s.away ? <State good={false}>{say('shares.diskAway')}</State> : <State good={facts.samba === 'on'}>{say(facts.samba === 'on' ? 'shares.isShared' : 'shares.isOff')}</State>}
          </header>
          <p className="chips"><span>{s.guests ? say('shares.everybody') : say('shares.only', { value: s.people.join(', ') })}</span><span>{say(s.change ? 'shares.mayChange' : 'shares.onlyRead')}</span></p>
          {(open === s.name || facts.ours.length === 1) && <Addresses host={facts.host} name={s.name} />}
          <div className="dk-do">
            {open !== s.name && facts.ours.length > 1 && <button className="pill" onClick={() => setOpen(s.name)}>{say('shares.howToOpen')}</button>}
            <button className="pill" onClick={() => openApp('files', true, s.folder)}><Icon name="folder" size={14} /> {say('diskView.showFiles')}</button>
            <span />
            <button className="pill" disabled={!!busy} onClick={() => edit(s)}>{say('shares.change')}</button>
            <button className="pill danger" disabled={!!busy} onClick={() => removeShare(s)}>{say('shares.stopIt')}</button>
          </div>
        </section>
      ))}
      {!form && !!facts?.others.length && (
        <section className="dk-panel">
          <header><div><h3>{say('shares.madeByHand')}</h3><small>{say('shares.madeByHandText')}</small></div></header>
          <ul className="nas-others">{facts.others.map((s) => <li key={s.name}><b>{s.name}</b><small>{s.folder}</small></li>)}</ul>
        </section>
      )}
    </Page>
  )
}

function Addresses({ host, name }: { host: string; name: string }) {
  const at = addressesOf(host, name)
  return (
    <dl className="nas-at">
      <div><dt>{say('shares.onMac')}</dt><dd><code>{at.mac}</code><Copy text={at.mac} /></dd><dd><small>{say('shares.onMacHow')}</small></dd></div>
      <div><dt>{say('shares.onWindows')}</dt><dd><code>{at.windows}</code><Copy text={at.windows} /></dd><dd><small>{say('shares.onWindowsHow')}</small></dd></div>
      <div><dt>{say('shares.onAndroid')}</dt><dd><code>{at.mac}</code><Copy text={at.mac} /></dd><dd><small>{say('shares.onAndroidHow')}</small></dd></div>
    </dl>
  )
}

function ShareForm({ old, folder, close, done }: { old: Share | null; folder: string; close: () => void; done: (name: string) => void }) {
  const f = useShareForm(old, folder, done)
  return (
    <form className="su-steps" onSubmit={(e) => { e.preventDefault(); void f.save() }}>
      <section>
        <h3><i>1</i>{say('shares.whichFolder')}</h3>
        <FolderBox folder={f.folder} set={f.setFolder} />
      </section>
      <section>
        <h3><i>2</i>{say('shares.whatName')}</h3>
        <label className="dk-name"><span>{say('diskView.name')}</span><input className="field" value={f.name} maxLength={40} spellCheck={false} autoComplete="off" autoCorrect="off" onChange={(e) => f.setName(e.target.value)} />{f.clean && f.clean !== f.name && <small>{say('shares.willBeCalled', { value: f.clean })}</small>}</label>
      </section>
      <section>
        <h3><i>3</i>{say('shares.whoMayOpen')}</h3>
        {!f.guests && <ul className="nas-people">{f.people.map((p) => (
          <li key={p.name}>
            <label><input type="checkbox" checked={p.on} onChange={() => f.toggle(p.name)} /><b>{p.name}</b>{p.about && <small>{p.about}</small>}</label>
            {p.on && (p.asks ? <PasswordBox label="" value={p.password} hint={say('shares.newPassword')} onChange={(v) => f.setPassword(p.name, v)} /> : <button type="button" className="link" onClick={() => f.renew(p.name)}>{say('shares.changePassword')}</button>)}
          </li>
        ))}</ul>}
        {!f.guests && f.people.some((p) => p.on && p.asks) && <small>{say('shares.passwordOnlyHere')}</small>}
        <div className="with-switch"><span>{say('shares.withoutPassword')}<small>{say('shares.withoutPasswordText')}</small></span><Switch on={f.guests} label={say('shares.withoutPassword')} onChange={f.setGuests} /></div>
        <div className="with-switch"><span>{say('shares.mayChange')}<small>{say('shares.mayChangeText')}</small></span><Switch on={f.change} label={say('shares.mayChange')} onChange={f.setChange} /></div>
      </section>
      <footer>
        <small>{f.wrong ?? (hasFirewall() ? say('shares.onlyAtHome') : '')}</small>
        <button type="button" className="pill" onClick={close}>{say('shares.cancel')}</button>
        <button className="pill go" disabled={!!f.wrong || f.busy}>{old ? say('shares.save') : say('shares.shareIt')}</button>
      </footer>
    </form>
  )
}
