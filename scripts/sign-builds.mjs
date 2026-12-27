// Signs the builds, for .github/workflows/release.yml: sign-builds.mjs <folder> <version>
// Then checks each signature the way the app does. A wrong key would leave everybody with an update they can't install.
import { spawnSync } from 'node:child_process'
import { createHash, createPublicKey, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BUILDS, stop } from './builds.mjs'

const [folder, version] = process.argv.slice(2)
const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
if (!process.env.TAURI_SIGNING_PRIVATE_KEY) stop('The secret TAURI_SIGNING_PRIVATE_KEY is missing. It is what is in ~/.tauri/pi-remote.key. Add it in the settings of the repository, under Secrets and variables, Actions.')

/** Both files are text in base64, and hold base64 again in their second line. */
const decode = (text) => Buffer.from(text, 'base64').toString().split('\n')
const key = Buffer.from(decode(config.plugins.updater.pubkey)[1], 'base64')
// The same key in the form that Node takes: a fixed start, then the 32 bytes.
const trusted = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), key.subarray(10)]), format: 'der', type: 'spki' })

for (const name of Object.keys(BUILDS)) {
  const file = join(folder, name)
  // In an environment without a password the signer would ask for one and wait.
  const env = { ...process.env, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? '' }
  const signed = spawnSync(process.execPath, ['node_modules/@tauri-apps/cli/tauri.js', 'signer', 'sign', '--app-version', version, file], { env, stdio: ['ignore', 'ignore', 'inherit'] })
  if (signed.status !== 0) stop(`${name} could not be signed.`)
  const signature = Buffer.from(decode(readFileSync(`${file}.sig`, 'utf8'))[1], 'base64')
  const hash = createHash('blake2b512').update(readFileSync(file)).digest()
  if (!signature.subarray(2, 10).equals(key.subarray(2, 10)) || !verify(null, hash, trusted, signature.subarray(10))) {
    stop('The secret is not the key that the app trusts, so nobody could install the update.')
  }
  console.log(`${name} is signed for version ${version}`)
}
