#!/usr/bin/env node
/**
 * Puts the Store into test/store, for the tests: the signed list, its key and all files it names.
 *
 * If ../pi-remote-apps is there and was built and signed (see scripts/sign.mjs there), it comes from there, so that both
 * repositories can be changed together. Otherwise, and with --online, it is what everybody gets.
 */
import { createHash, createPublicKey, verify } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const root = path.dirname(import.meta.dirname)
const to = path.join(root, 'test/store')
const near = path.join(root, '../pi-remote-apps/dist')
const online = process.argv.includes('--online') || !fs.existsSync(path.join(near, 'catalog.json'))
const ADDRESS = /ADDRESS: &str = "(.*)"/.exec(fs.readFileSync(path.join(root, 'src-tauri/src/store.rs'), 'utf8'))[1]
const key = fs.readFileSync(online ? path.join(root, 'src-tauri/src/store.pub') : path.join(near, 'store.pub'), 'utf8').trim()

async function get(name) {
  if (!online) return fs.readFileSync(path.join(near, name))
  for (let n = 1; ; n++) {
    try {
      const answer = await fetch(ADDRESS + name)
      if (!answer.ok) throw new Error(`${ADDRESS}${name}: ${answer.status}`)
      return Buffer.from(await answer.arrayBuffer())
    } catch (e) {
      if (n === 4) throw e
      await new Promise((done) => setTimeout(done, 2000 * n))
    }
  }
}

fs.mkdirSync(to, { recursive: true })
const catalog = await get('catalog.json')
const { list, signature } = JSON.parse(catalog)
const known = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(key, 'base64')]), format: 'der', type: 'spki' })
if (!verify(null, Buffer.from(list), known, Buffer.from(signature, 'base64'))) throw new Error('The list is not signed with the key of the Store')
const { apps } = JSON.parse(list)
const all = apps.flatMap((a) => [...Object.values(a.files), ...Object.values(a.pictures ?? {})])
for (const file of all) {
  const at = path.join(to, file.name)
  const fits = (bytes) => createHash('sha256').update(bytes).digest('hex') === file.sha256
  if (fs.existsSync(at) && fits(fs.readFileSync(at))) continue
  const bytes = await get(file.name)
  if (!fits(bytes)) throw new Error(`${file.name} is not the one the list names`)
  fs.writeFileSync(at, bytes)
}
const names = all.map((f) => f.name)
for (const old of fs.readdirSync(to)) if (/-[0-9a-f]{8}(\.tar\.gz|\.webp)?$/.test(old) && !names.includes(old)) fs.rmSync(path.join(to, old))
fs.writeFileSync(path.join(to, 'catalog.json'), catalog)
fs.writeFileSync(path.join(to, 'store.pub'), key)
console.log(`test/store has ${apps.map((a) => `${a.name} ${a.version}`).join(', ')}, from ${online ? 'GitHub' : near}`)
