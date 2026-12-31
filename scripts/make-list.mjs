// Writes latest.json, the list where the app looks for a new version, for .github/workflows/release.yml:
// make-list.mjs <folder with the signed builds> <version> <file with what is new> <owner/repository>
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BUILDS } from './builds.mjs'
import { forApp } from './notes.mjs'

const [folder, version, notes, repo] = process.argv.slice(2)
const platforms = {}
for (const [name, systems] of Object.entries(BUILDS)) {
  const signature = readFileSync(join(folder, `${name}.sig`), 'utf8').trim()
  for (const system of systems) platforms[system] = { signature, url: `https://github.com/${repo}/releases/download/v${version}/${name}` }
}
const list = { version, notes: forApp(readFileSync(notes, 'utf8')), pub_date: new Date().toISOString(), platforms }
writeFileSync(join(folder, 'latest.json'), `${JSON.stringify(list, null, 2)}\n`)
