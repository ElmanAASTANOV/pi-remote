// Writes the version into all files that hold it: set-version.mjs 1.2.3
// The number of a release comes from plan-release.mjs. What the files on main say counts only for `pnpm release this`.
import { readFileSync, writeFileSync } from 'node:fs'
import { numbers, stop } from './builds.mjs'

const now = process.argv[2]
if (!numbers(now) || now.startsWith('v')) stop(`"${now}" is not a version such as 1.2.3.`)
const old = JSON.parse(readFileSync('package.json', 'utf8')).version
const change = (file, text) => {
  const parts = readFileSync(file, 'utf8').split(text(old))
  if (parts.length !== 2) stop(`${file} does not hold version ${old} once.`)
  writeFileSync(file, parts.join(text(now)))
}
for (const file of ['src-tauri/tauri.conf.json', 'package.json', 'android/tauri.conf.json', 'android/package.json']) change(file, (v) => `"version": "${v}"`)
for (const file of ['src-tauri/Cargo.toml', 'src-tauri/Cargo.lock', 'android/Cargo.toml', 'android/Cargo.lock']) change(file, (v) => `name = "pi-remote"\nversion = "${v}"`)
console.log(`This is version ${now} now.`)
