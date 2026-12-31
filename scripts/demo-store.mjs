/** Puts the list of the Store and the windows of its apps beside the demo, from test/store. Vite uses this for `pnpm dev:demo` and the website. */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const from = path.join(import.meta.dirname, '../test/store')
const KINDS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' }

function files() {
  if (!fs.existsSync(path.join(from, 'catalog.json'))) throw new Error('The demo needs the apps of the Store. Get them with: node scripts/get-store.mjs')
  const { list } = JSON.parse(fs.readFileSync(path.join(from, 'catalog.json'), 'utf8'))
  const all = new Map([['store/list.json', list]])
  const { apps } = JSON.parse(list)
  for (const { name } of apps.flatMap((a) => Object.values(a.pictures ?? {}))) all.set(`store/${name}`, fs.readFileSync(path.join(from, name)))
  for (const app of apps.filter((a) => a.sum)) {
    const packed = path.join(from, (app.files.all ?? app.files.arm64).name)
    for (const name of execFileSync('tar', ['-tzf', packed], { encoding: 'utf8' }).split('\n')) {
      if (name.startsWith('window/') && !name.endsWith('/')) all.set(`store/${app.sum}/${name.slice(7)}`, execFileSync('tar', ['-xzOf', packed, name]))
    }
  }
  return all
}

/** @returns {import('vite').Plugin} */
export const demoStore = () => ({
  name: 'demo-store',
  configureServer(server) {
    const all = files()
    server.middlewares.use((request, answer, next) => {
      const name = request.url.split('?')[0].slice(1)
      if (!all.has(name)) return next()
      answer.setHeader('Content-Type', KINDS[path.extname(name)] ?? 'application/octet-stream')
      answer.end(all.get(name))
    })
  },
  generateBundle() {
    for (const [fileName, source] of files()) this.emitFile({ type: 'asset', fileName, source })
  },
})
