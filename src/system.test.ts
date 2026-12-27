import { expect, test } from 'vitest'
import { itemFor } from './shortcuts'
import { systemOf } from './system'

test('knows the system from the web view', () => {
  expect(systemOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)')).toBe('mac')
  expect(systemOf('Mozilla/5.0 (X11; Ubuntu; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Safari/605.1.15')).toBe('linux')
  expect(systemOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0')).toBe('windows')
})

test('leaves the keys of the shell alone', () => {
  const press = (key: string, more = {}) => ({ key, ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, ...more })
  expect(itemFor(press('w'), false)).toBe('close')
  expect(itemFor(press('w'), true)).toBeNull()
  expect(itemFor(press('W', { shiftKey: true }), true)).toBe('close')
  expect(itemFor(press('N', { shiftKey: true }), false)).toBeNull() // a new folder in Files
  expect(itemFor(press('c', { shiftKey: true }), true)).toBeNull()
  expect(itemFor(press('r', { altKey: true }), false)).toBeNull() // AltGr on Windows
  expect(itemFor(press('r', { ctrlKey: false }), false)).toBeNull()
  expect(itemFor(press('F5', { ctrlKey: false }), true)).toBe('refresh')
})
