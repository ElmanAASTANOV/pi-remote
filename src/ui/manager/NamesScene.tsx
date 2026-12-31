import { useEffect, useState } from 'react'
import { say } from '../../language'
import { isResting } from '../../rest'
import type { FoundName } from '../../backend'
import { useApp } from '../../store'
import { BoardView } from '../BoardView'
import { Icon, type IconName } from '../icons'

/** One question and its answer, in ms. The same as in names.css. */
const TALK = 6400
const ASKERS: IconName[] = ['phone', 'mac', 'tablet']
const OTHERS: IconName[] = ['printer', 'speaker', 'camera']

export interface Talk { name: string; address: string | null; mine: boolean }
/** What this computer asked for on purpose, with the true answer. */
export interface Asked { name: string; answer: FoundName | 'asking'; turn: number }

/** How a name finds its device: somebody asks everybody at home, and the Pi is the one that answers. */
export function NamesScene({ talks, asked, silent }: { talks: Talk[]; asked: Asked | null; silent: boolean }) {
  const model = useApp((s) => s.info?.model ?? null)
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    if (asked || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = setInterval(() => { if (!document.hidden && !isResting()) setTurn((t) => t + 1) }, TALK)
    return () => clearInterval(timer)
  }, [asked, talks.length])
  const talk = asked ? talks.find((t) => t.name === asked.name) : talks[turn % Math.max(1, talks.length)]
  const name = asked?.name ?? talk?.name
  const waits = asked?.answer === 'asking'
  const got = asked && asked.answer !== 'asking' ? asked.answer : null
  const none = silent || (!!got && got.addresses.length === 0)
  const address = got?.addresses[0] ?? talk?.address
  return (
    <div className={`nm-scene${asked ? ' real' : ''}${waits ? ' waits' : ''}${none ? ' none' : ''}`} aria-hidden="true">
      <div className="nm-air" key={asked ? `asked ${asked.turn}` : turn}>
        <span className="nm-who"><i /><i /><i /><b><Icon name={asked ? 'mac' : ASKERS[turn % ASKERS.length]!} size={26} /></b></span>
        <p className="nm-ask">{say('namesScene.whoIs')} <b>{name ?? 'photos.local'}</b>?</p>
        <span className="nm-others">{OTHERS.map((o) => <Icon key={o} name={o} size={20} />)}</span>
        <span className="nm-back"><i /></span>
        {!waits && <p className="nm-says">{none ? say('namesScene.nobodyAnswers') : <>{!talk || talk.mine ? say('namesScene.thatsMe') : say('namesScene.iKnowOne')}{address && <b>{address}</b>}{got && <small>{`${got.millis} ms`}</small>}</>}</p>}
      </div>
      <span className="nm-pi"><BoardView model={model} /></span>
    </div>
  )
}
