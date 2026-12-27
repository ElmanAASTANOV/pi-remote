// Works out which version a release is and what is new in it, for .github/workflows/release.yml.
// Takes TAG, the tag of a release made on GitHub, or KIND: patch, minor, major, or this for the
// number that is in package.json already. NOTES may be empty.
// Writes `version` to $GITHUB_OUTPUT and the text to notes.txt. Needs the whole history with its tags.
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { isNewer, numbers, stop } from './builds.mjs'

const { TAG, KIND, NOTES = '', GITHUB_OUTPUT } = process.env
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

if (TAG && !numbers(TAG)?.length) stop(`The tag is "${TAG}". It has to be a version, such as v1.2.3.`)
if (TAG && !TAG.startsWith('v')) stop(`The tag is "${TAG}". It has to start with a v: v${TAG}.`)
const before = git('tag', '--list', 'v*').split('\n').filter((t) => t !== TAG && numbers(t))
const last = before.sort((a, b) => (isNewer(numbers(a), numbers(b)) ? 1 : -1)).at(-1)
const [a, b, c] = last ? numbers(last) : [0, 0, 0]
const next = { patch: [a, b, c + 1], minor: [a, b + 1, 0], major: [a + 1, 0, 0], this: numbers(JSON.parse(readFileSync('package.json', 'utf8')).version) }
const version = TAG ? numbers(TAG) : next[KIND]
if (!version) stop(`"${KIND}" is not patch, minor, major or this.`)
// The app only ever goes up, so nobody would get this one.
if (!isNewer(version, [a, b, c])) stop(`${TAG || `Version ${version.join('.')} in package.json`} is not newer than ${last}.`)

// GitHub can write the notes too. Of those, the app shows only the titles.
const said = NOTES.replaceAll('\r', '').split('\n')
  .filter((l) => !/^(#|<!--|\*\*Full Changelog\*\*)/.test(l.trim()))
  .map((l) => l.replace(/ by @\S+ in https:\S+$/, '').trimEnd()).join('\n').trim()
const titles = () => git('log', '--no-merges', '--format=%s', last ? `${last}..HEAD` : 'HEAD').split('\n').filter((l) => !/^Release \d/.test(l)).join('\n')
const notes = said || titles()
if (!notes) stop(`Nothing has changed since ${last}.`)

writeFileSync('notes.txt', `${notes}\n`)
if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `version=${version.join('.')}\n`)
console.log(`Version ${version.join('.')}, after ${last ?? 'none'}. What is new:\n${notes}`)
