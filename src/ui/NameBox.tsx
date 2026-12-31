import { useEffect, useRef } from 'react'
import { say } from '../language'

/** A name being typed in place. `finish` returns false when the name was refused, so the box stays open. */
export function NameBox({ start, fresh = false, finish, cancel }: { start: string; fresh?: boolean; finish: (name: string) => boolean; cancel: () => void }) {
  const box = useRef<HTMLInputElement>(null)
  const busy = useRef(false)
  useEffect(() => {
    // Select the name without its ending, as Finder does. A new file gets the ending that is typed.
    const dot = fresh ? 0 : start.lastIndexOf('.')
    box.current!.focus()
    box.current!.setSelectionRange(0, dot > 0 ? dot : start.length)
  }, [start, fresh])
  function done() {
    if (busy.current) return // Return also takes the focus away, which would end up here twice
    busy.current = true
    const accepted = finish(box.current!.value)
    busy.current = false
    if (!accepted) box.current?.focus()
  }
  return (
    <input ref={box} className="name-box" aria-label={say('nameBox.name')} defaultValue={start} autoCorrect="off" autoCapitalize="off" spellCheck={false}
      onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()} onBlur={done}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') done()
        if (e.key === 'Escape') {
          busy.current = true
          cancel()
        }
      }} />
  )
}
