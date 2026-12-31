import { say } from './language'
import { isCommand, isMac } from './system'

/**
 * The name of a key press, such as "cmd+shift+n". "cmd" is Ctrl on Linux and Windows, and Delete alone moves to the Trash
 * there. With ⌥ held, a Mac types other letters, so there the place of the key counts.
 */
export function keyName(e: { key: string; code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }): string {
  if (!isMac && e.key === 'Delete' && !e.shiftKey) return 'cmd+Backspace'
  const key = e.code === 'Period' ? '.' : e.altKey && e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.key === ' ' ? say('keys.space') : e.key.length === 1 ? e.key.toLowerCase() : e.key
  return [isCommand(e) && 'cmd', e.altKey && 'alt', e.shiftKey && 'shift', key].filter(Boolean).join('+')
}
