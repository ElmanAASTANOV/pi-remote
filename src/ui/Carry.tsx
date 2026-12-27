import { useCarried } from '../carry'
import { opensAs } from '../files'
import { ItemIcon } from './icons'

/** The items under the pointer while you drag them: up to three in a pile, their number, and what letting go would do. */
export function Carry() {
  const { load, x, y, says, shown, ends } = useCarried()
  if (!load || !shown) return null
  const pile = load.entries.slice(0, 3)
  const n = load.entries.length
  return (
    <div className={`carry${ends ? ` ${ends}` : ''}${says ? ' ready' : ''}`} style={{ transform: `translate(${x}px, ${y}px)` }} aria-hidden="true">
      <div className="carry-pile">
        {pile.map((e) => <ItemIcon key={e.name} folder={opensAs(e) === 'folder'} link={e.kind === 'link'} />).reverse()}
        {n > 1 && <b>{n}</b>}
      </div>
      <span className="carry-name">{says ?? (n === 1 ? load.entries[0]!.name : `${n} items`)}</span>
    </div>
  )
}
