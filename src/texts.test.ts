/** The app also works with other Linux machines. So only pages that are about Raspberry Pis say "the Pi". */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '..')
const ABOUT_PIS = /ardware\.tsx?$|HardwarePage|demo/i

it('calls a device a Pi only where it has to be one', () => {
  const files = ['src', 'src/probe', 'src/ui', 'src/ui/manager', 'src/ui/settings', 'android/page'].flatMap((f) => readdirSync(join(ROOT, f)).filter((n) => /\.tsx?$/.test(n) && !n.includes('.test.') && !ABOUT_PIS.test(n)).map((n) => `${f}/${n}`))
  const wrong = files.flatMap((f) => readFileSync(join(ROOT, f), 'utf8').split('\n').flatMap((line, i) => {
    const code = line.replace(/^\s*(\/\/|\/\*|\*).*|\s\/\/ .*|\/\*.*?\*\//g, '')
    return !line.includes('className="welcome"') && /\b(the|this|your) Pi\b(?! Remote| Zero| \d)/i.test(code) ? [`${f}:${i + 1}`] : []
  }))
  expect(files.length).toBeGreaterThan(100)
  expect(wrong).toEqual([])
})
