/** Everything the shared page may ask for is either there or left out on purpose. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'

const read = (file: string) => readFileSync(resolve(import.meta.dirname, '..', file), 'utf8')
/** A phone has no Finder, no windows to drag out of, no way to quit, and gets new versions another way. Flue comes to it later. */
const NOT_HERE = ['auto_open', 'drag_out', 'dragged_out', 'flue_adopt', 'flue_call', 'flue_folder', 'flue_install', 'flue_publish', 'flue_state', 'flue_uninstall', 'flue_watch', 'flue_websites', 'home_trust', 'install_update', 'look_at_site', 'look_for_update', 'quit', 'restart_app', 'set_home_trust', 'show_in_finder']

test('knows every command of the shared page', () => {
  const asked = new Set([...read('../src/backend.ts').matchAll(/(?:invoke|call)(?:<[^>]*>)?\('([a-z_]+)'/g)].map((m) => m[1]!))
  const known = new Set([...read('src/lib.rs').matchAll(/commands::([a-z_]+)/g)].map((m) => m[1]!))
  expect(asked.size).toBeGreaterThan(60)
  expect([...asked].filter((c) => !known.has(c)).sort()).toEqual(NOT_HERE)
})
