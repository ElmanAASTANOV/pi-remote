import { useEffect, useLayoutEffect, useRef } from 'react'
import { useApp } from '../store'
import { keysHere } from '../system'
import { Icon } from './icons'

const close = () => useApp.setState({ menu: null })

/** The right-click menu. There is only ever one. */
export function Menu() {
  const menu = useApp((s) => s.menu)
  const box = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!menu || !box.current) return
    const { width, height } = box.current.getBoundingClientRect()
    box.current.style.left = `${Math.max(4, Math.min(menu.x, innerWidth - width - 6))}px`
    box.current.style.top = `${Math.max(4, Math.min(menu.y, innerHeight - height - 6))}px`
  }, [menu])

  useEffect(() => {
    if (!menu) return
    const before = document.activeElement as HTMLElement | null
    const outside = (e: Event) => !box.current?.contains(e.target as Node) && close()
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return close()
      const buttons = [...box.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
      if (e.key === 'ArrowDown') buttons[(at + 1) % buttons.length]?.focus()
      if (e.key === 'ArrowUp') buttons.at(at <= 0 ? -1 : at - 1)?.focus()
      if (e.key === 'Enter' && at >= 0) buttons[at]!.click()
    }
    addEventListener('pointerdown', outside, true)
    addEventListener('keydown', onKey, true)
    addEventListener('blur', close)
    return () => {
      removeEventListener('pointerdown', outside, true)
      removeEventListener('keydown', onKey, true)
      removeEventListener('blur', close)
      if (!document.activeElement || document.activeElement === document.body) before?.focus()
    }
  }, [menu])

  if (!menu) return null
  // Where some rows have a sign, the words of all of them line up.
  const signs = menu.items.some((i) => i && 'icon' in i && i.icon)
  return (
    <div className={menu.items.some((i) => i && 'on' in i) ? 'menu ticks' : 'menu'} role="menu" ref={box}>
      {menu.items.map((item, i) =>
        item && 'head' in item ? (
          <h5 key={i}>{item.head}</h5>
        ) : item ? (
          <button key={i} role={item.on === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={item.on} disabled={item.disabled} onClick={() => { close(); item.run() }}>
            {item.on && <i className="tick"><Icon name="check" size={13} /></i>}
            {item.icon ? <Icon name={item.icon} size={15} /> : signs && item.on === undefined && <i className="no-sign" />}
            <span>{item.label}</span>
            {item.keys && <kbd>{keysHere(item.keys)}</kbd>}
          </button>
        ) : (
          <hr key={i} />
        ),
      )}
    </div>
  )
}
