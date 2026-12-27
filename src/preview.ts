/**
 * Shows what is in a file before you open it. The device only sends its bytes. This Mac turns them into a picture or
 * text and keeps the last few, so going back to one costs the device nothing.
 */
import { useEffect, useState } from 'react'
import { backend, toSshError, type Entry } from './backend'
import { joinPath, opensAs } from './files'
import { kindOf, pictureType, type Drawing } from './kinds'
import { onDevice } from './store'

export type Peek = { is: 'none' } | { is: 'loading' } | { is: 'picture'; url: string } | { is: 'text'; text: string; more: boolean } | { is: 'failed'; why: string }

const MOST_PICTURE = 25 * 1024 * 1024
const MOST_TEXT = 32 * 1024
/** So that running through a list with the arrow keys asks for nothing on the way. */
const REST = 170
const KEEP = 14
const READS: Drawing[] = ['text', 'code', 'settings', 'web', 'plain']
const seen = new Map<string, Peek>()

function keep(key: string, peek: Peek) {
  seen.delete(key)
  seen.set(key, peek)
  if (seen.size <= KEEP) return
  const [old, was] = seen.entries().next().value!
  seen.delete(old)
  if (was.is === 'picture') URL.revokeObjectURL(was.url)
}

/** What the preview could show, from the name and size alone. */
export function canPeek(e: Entry): 'picture' | 'text' | null {
  if (!e.usable || opensAs(e) !== 'file') return null
  if (pictureType(e.name)) return e.size <= MOST_PICTURE ? 'picture' : null
  return e.size > 0 && READS.includes(kindOf(e).drawing) ? 'text' : null
}

async function read(as: string | null, path: string, e: Entry): Promise<Peek> {
  const type = pictureType(e.name)
  const bytes = await onDevice(as, (on) => backend.peek(on, path, type ? MOST_PICTURE : MOST_TEXT, !!type))
  if (type) return { is: 'picture', url: URL.createObjectURL(new Blob([bytes], { type })) }
  const text = new TextDecoder().decode(bytes)
  return text.includes('\0') ? { is: 'none' } : { is: 'text', text, more: e.size > MOST_TEXT }
}

export function usePeek(folder: string, e: Entry | null, as: string | null): Peek {
  const what = e && canPeek(e)
  const key = e && what ? `${as ?? ''}:${joinPath(folder, e.name)}:${e.modified}:${e.size}` : null
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!key || !e || seen.has(key)) return
    let current = true
    const timer = setTimeout(() => {
      read(as, joinPath(folder, e.name), e)
        .catch((x): Peek => ({ is: 'failed', why: toSshError(x).message }))
        .then((peek) => {
          keep(key, peek)
          if (current) redraw((n) => n + 1)
        })
    }, REST)
    return () => {
      current = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key says all of it
  }, [key])
  return key ? (seen.get(key) ?? { is: 'loading' }) : { is: 'none' }
}
