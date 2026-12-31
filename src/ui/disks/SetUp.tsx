import { useEffect, useState } from 'react'
import { say } from '../../language'
import { contentsOf, goToDisks, isNew, loadDisks, purposesOf, setUpDisk, spareDisks, useDisks } from '../../disks'
import { bytes } from '../../format'
import { usePageVisible, useReadings } from '../../pace'
import { cleanLabel, type FileSystem } from '../../probe/disks'
import { openApp } from '../../store'
import { Icon } from '../icons'
import { Page } from '../settings/parts'
import { DiskSign } from './DiskSign'
import { LabelField } from './DiskView'
import { WAYS } from './words'

/** From a disk in its box to a folder that is there at each start: which one, what for, and a name. */
export function SetUp({ name }: { name: string | null }) {
  const { facts, problem, busy } = useDisks()
  const [picked, setPicked] = useState<string | null>(name)
  const [kind, setKind] = useState<FileSystem | null>(null)
  const [label, setLabel] = useState('')
  const [ready, setReady] = useState<{ folder: string; label: string } | null>(null)
  useEffect(() => { if (name) setPicked(name) }, [name])
  // Whoever is here is about to plug one in.
  useReadings(async () => { if (!useDisks.getState().busy) await loadDisks() }, 4, usePageVisible() && !ready)
  const spare = facts ? spareDisks(facts) : []
  const fresh = spare.filter(isNew)
  const d = spare.find((x) => x.name === picked) ?? (spare.length === 1 ? spare[0] : fresh.length === 1 ? fresh[0] : undefined)
  const ways = facts ? purposesOf(facts) : []
  const way = kind ?? ways[0]
  const clean = cleanLabel(label)
  const go = async () => {
    if (!d || !way || !clean) return
    const folder = await setUpDisk(d, { kind: way, label: clean })
    if (folder) setReady({ folder, label: clean })
  }
  if (ready) return (
    <Page icon="storage" tint="green" title={say('setUp.isReady', { label: ready.label })} about={say('setUp.opensAtEachStart', { folder: ready.folder })}>
      <section className="su-ready">
        <span className="su-check"><Icon name="check" size={34} /></span>
        <h3>{say('setUp.whatNow')}</h3>
        <div>
          <button className="su-next" onClick={() => goToDisks({ at: 'shares', folder: ready.folder })}><Icon name="network" size={22} /><b>{say('setUp.shareIt')}</b><small>{say('setUp.shareItText')}</small></button>
          <button className="su-next" onClick={() => openApp('files', true, ready.folder)}><Icon name="folder" size={22} /><b>{say('diskView.showFiles')}</b><small>{ready.folder}</small></button>
        </div>
        <button className="link" onClick={() => goToDisks({ at: 'disk', name: d?.name ?? null })}>{say('setUp.done')}</button>
      </section>
    </Page>
  )
  return (
    <Page icon="plus" tint="green" title={say('setUp.setUpNewDisk')} about={say('setUp.about')}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!facts && !problem && <div className="reading"><span className="spinner" /> {say('diskView.lookingDisk')}</div>}
      {facts && !facts.canDivide && <p className="sh-note"><Icon name="warning" size={16} /><span>{say('diskView.deviceLacksSfdiskOr')}</span></p>}
      {facts && !spare.length && <p className="sh-none"><Icon name="usb" size={26} /><span>{say('setUp.plugOneIn')}</span></p>}
      {facts?.canDivide && spare.length > 0 && (
        <form className="su-steps" onSubmit={(e) => { e.preventDefault(); void go() }}>
          <section>
            <h3><i>1</i>{say('setUp.whichDisk')}</h3>
            <div className="su-disks" role="radiogroup" aria-label={say('setUp.whichDisk')}>
              {spare.map((x) => (
                <button key={x.name} type="button" role="radio" aria-checked={x === d} disabled={!!busy} onClick={() => setPicked(x.name)}>
                  <DiskSign kind={x.kind} />
                  <span><b>{x.label} {isNew(x) && <em>{say('setUp.new')}</em>}</b><small>{[x.model, bytes(x.size), x.name].filter(Boolean).join(', ')}</small><small>{contentsOf(x)}</small></span>
                </button>
              ))}
            </div>
          </section>
          <section>
            <h3><i>2</i>{say('setUp.whatIsItFor')}</h3>
            <div className="dk-kinds" role="radiogroup" aria-label={say('setUp.whatIsItFor')}>
              {ways.map((k) => <button key={k} type="button" role="radio" aria-checked={k === way} disabled={!!busy} onClick={() => setKind(k)}><b>{WAYS[k].name}</b><small>{WAYS[k].text}</small></button>)}
            </div>
          </section>
          <section>
            <h3><i>3</i>{say('setUp.whatIsItCalled')}</h3>
            <LabelField value={label} set={setLabel} hint={say('setUp.suchAsPhotos')} />
          </section>
          <footer>
            <small>{busy ? <><span className="spinner" /> {busy.text}</> : d && (isNew(d) ? say('setUp.nothingLost') : say('setUp.everythingGoes', { label: d.label }))}</small>
            <button className="pill go" disabled={!d || !way || !clean || !!busy}>{say('setUp.setItUp')}</button>
          </footer>
        </form>
      )}
    </Page>
  )
}
