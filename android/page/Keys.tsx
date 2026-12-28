/** Keys for programs that may use an app. Each one shows once. */
import { useState } from 'react'
import { addKey, askToRemoveKey, dayOf, unlock, useFlue } from '../../src/flue'
import { Icon } from '../../src/ui/icons'
import { Badge, Bar, copy, Empty, Field, FormSheet, IconButton, Row, Scroll, Spinner } from './parts'
import { useFlueLive } from './WebParts'

export function KeysPage() {
  useFlueLive()
  const { keys, settings, locked } = useFlue()
  const [name, setName] = useState<string | null>(null)
  const [made, setMade] = useState<{ name: string; key: string } | null>(null)
  const used = settings?.site?.some((s) => s.route?.some((r) => r.api_key))
  async function add() {
    const who = name!.trim()
    const answer = await addKey(who)
    if ('wrong' in answer) return answer.wrong
    setMade({ name: who, key: answer.key })
  }
  return (
    <>
      <Bar title="API keys" />
      <Scroll>
        {made && (
          <section className="hero green" role="status">
            <span className="disc"><Icon name="key" size={40} /></span><h2>The key of {made.name}</h2>
            <button className="made-key" onClick={() => copy(made.key, 'Key copied')}><code>{made.key}</code><Icon name="copy" size={20} /></button>
            <p>Copy it now. Nobody can show it a second time. Programs send it as the header X-API-Key.</p>
            <button className="soft" onClick={() => setMade(null)}>I have it</button>
          </section>
        )}
        {!settings ? locked ? <Empty icon="key" title="For administrators" text="Type your password once to see the keys."><button className="strong" onClick={unlock}>Show them</button></Empty> : <Spinner text="Reading the keys…" />
          : keys.length ? <><div className="card list">{keys.map((k) => <Row key={k.name} lead={<Badge icon="key" tint="violet" />} title={k.name} note={`Since ${dayOf(k.created * 1000)}`} end={<IconButton icon="trash" label={`Take the key of ${k.name} away`} onClick={() => askToRemoveKey(k.name)} />} />)}</div>
            {!used && <p className="footnote">No address asks for a key yet. Turn that on in the settings of an address.</p>}</>
            : !made && <Empty icon="key" title="No keys yet" text="An address can ask programs for a key. Whoever has none gets no answer." />}
      </Scroll>
      {settings && <button className="fab wide" onClick={() => { setMade(null); setName('') }}><Icon name="plus" size={26} /> New key</button>}
      {name !== null && (
        <FormSheet title="Who gets the key?" text="A name for you, so you know later which one to take away." button="Make a key" off={!name.trim()} onClose={() => setName(null)} run={add}>
          <Field label="Name" value={name} onChange={(t) => setName(t.slice(0, 60))} hint="Kitchen tablet" focus />
        </FormSheet>
      )}
    </>
  )
}
