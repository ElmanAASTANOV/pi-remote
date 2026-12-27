/** The name of a key press, such as "cmd+shift+n". With ⌥ held, a Mac types other letters, so there the place of the key counts. */
export function keyName(e: { key: string; code: string; metaKey: boolean; altKey: boolean; shiftKey: boolean }): string {
  const key = e.code === 'Period' ? '.' : e.altKey && e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toLowerCase() : e.key
  return [e.metaKey && 'cmd', e.altKey && 'alt', e.shiftKey && 'shift', key].filter(Boolean).join('+')
}
