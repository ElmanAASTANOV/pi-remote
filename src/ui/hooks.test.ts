import { expect, test } from 'vitest'

const files = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

// React takes the whole page away if a hook runs in one drawing and not in the next. "a() && useB()" does just that.
test('no hook hangs on a condition', () => {
  const found = Object.entries(files).flatMap(([path, text]) =>
    text.split('\n').flatMap((line, i) => (/(&&|\|\||\?) *!?use(?!Of\b)[A-Z]\w*\(/.test(line) && !path.endsWith('hooks.test.ts') ? [`${path}:${i + 1} ${line.trim()}`] : [])))
  expect(found).toEqual([])
})

// Each reading holds a session on the device. A page that asks only `document.hidden` keeps reading in a minimized window.
test('whatever reads again and again stops in a minimized window', () => {
  const found = Object.entries(files).flatMap(([path, text]) =>
    text.split('\n').flatMap((line, i) => (/document\.hidden.*\b(load|read|follow|watch|open)[A-Z]/.test(line) && !path.endsWith('hooks.test.ts') ? [`${path}:${i + 1} ${line.trim()}`] : [])))
  expect(found).toEqual([])
})
