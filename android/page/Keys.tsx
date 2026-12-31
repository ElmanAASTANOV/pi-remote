/** Keys for programs that may use an app. Each one shows once. */
import { useState } from 'react'
import { say } from '../../src/language'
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
      <Bar title={say('web.apiKeys')} />
      <Scroll>
        {made && (
          <section className="hero green" role="status">
            <span className="disc"><Icon name="key" size={40} /></span><h2>{say('web.theKeyOf', { name: made.name })}</h2>
            <button className="made-key" onClick={() => copy(made.key, say('keys.keyCopied'))}><code>{made.key}</code><Icon name="copy" size={20} /></button>
            <p>{say('web.copyNowNobodyCan')}</p>
            <button className="soft" onClick={() => setMade(null)}>{say('web.iHave')}</button>
          </section>
        )}
        {!settings ? locked ? <Empty icon="key" title={say('keys.forAdministrators')} text={say('keys.typePasswordOnceSee')}><button className="strong" onClick={unlock}>{say('keys.showThem')}</button></Empty> : <Spinner text={say('keys.readingKeys')} />
          : keys.length ? <><div className="card list">{keys.map((k) => <Row key={k.name} lead={<Badge icon="key" tint="violet" />} title={k.name} note={say('keys.since', { created: dayOf(k.created * 1000) })} end={<IconButton icon="trash" label={say('web.takeKeyAway', { name: k.name })} onClick={() => askToRemoveKey(k.name)} />} />)}</div>
            {!used && <p className="footnote">{say('keys.noAddressAsksKey')}</p>}</>
            : !made && <Empty icon="key" title={say('keys.noKeysYet')} text={say('keys.addressCanAskPrograms')} />}
      </Scroll>
      {settings && <button className="fab wide" onClick={() => { setMade(null); setName('') }}><Icon name="plus" size={26} /> {say('web.newKey')}</button>}
      {name !== null && (
        <FormSheet title={say('keys.whoGetsKey')} text={say('keys.nameSoKnowLater')} button={say('web.makeKey')} off={!name.trim()} onClose={() => setName(null)} run={add}>
          <Field label={say('bluetooth.name')} value={name} onChange={(t) => setName(t.slice(0, 60))} hint={say('web.kitchenTablet')} focus />
        </FormSheet>
      )}
    </>
  )
}
