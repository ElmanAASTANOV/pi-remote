/** React breaks a page that calls a hook after it may have returned: the first draw has fewer hooks than the next one. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseSync } from 'vite'
import { expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '..')
const files = ['src', 'src/ui', 'src/ui/manager', 'src/ui/settings', 'android/page'].flatMap((f) => readdirSync(join(ROOT, f)).filter((n) => /\.tsx?$/.test(n) && !n.includes('.test.')).map((n) => `${f}/${n}`))

type Node = { type: string; start: number; [key: string]: unknown }
const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null && typeof (v as Node).type === 'string'
const childrenOf = (n: Node) => Object.values(n).flat().filter(isNode)
const isFunction = (n: Node) => /Function/.test(n.type) && isNode(n.body)
const nameOf = (n: unknown) => (isNode(n) && n.type === 'Identifier' ? String(n.name) : '')

function late(name: string, text: string): string[] {
  const { program, errors } = parseSync(name, text)
  if (errors.length) throw new Error(`${name}: ${errors[0]!.message}`)
  const wrong: string[] = []
  const inside = (body: Node) => {
    let left = false
    const look = (n: Node, branch: boolean): void => {
      if (isFunction(n)) return each(n, '')
      const called = n.type === 'CallExpression' ? nameOf(n.callee) : ''
      if (/^use[A-Z]/.test(called) && (left || branch)) wrong.push(`${name}:${text.slice(0, n.start).split('\n').length} ${called}`)
      const forks = n.type === 'IfStatement' || n.type === 'ConditionalExpression'
      for (const c of childrenOf(n)) look(c, branch || (forks && c !== n.test))
      if (n.type === 'ReturnStatement') left = true
    }
    look(body, false)
  }
  // Only what React draws, and hooks themselves.
  const each = (n: Node, own: string): void => {
    if (isFunction(n) && /^([A-Z]|use[A-Z])/.test(nameOf(n.id) || own)) return inside(n.body as Node)
    for (const c of childrenOf(n)) each(c, n.type === 'VariableDeclarator' && c === n.init ? nameOf(n.id) : '')
  }
  each(program as unknown as Node, '')
  return wrong
}

it('finds a hook after a return', () => {
  expect(late('a.tsx', 'function A() { const a = useB(); if (!a) return null; const c = useC(); return c }')).toEqual(['a.tsx:1 useC'])
  expect(late('a.tsx', 'function A() { const a = useB(); const f = () => { return 1 }; useC(); return a }')).toEqual([])
})
it('no page calls a hook after it may have returned', () => {
  expect(files.length).toBeGreaterThan(100)
  expect(files.flatMap((f) => late(f, readFileSync(join(ROOT, f), 'utf8')))).toEqual([])
})
