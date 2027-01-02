import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseSync } from 'vite'
import { expect, test } from 'vitest'
import { az } from './az'
import { de } from './de'
import { en } from './en'

const root = path.join(import.meta.dirname, '../..')
const LEFT_OUT = /\.test\.tsx?$|\.d\.ts$|\/demo\w*\.ts$|\/texts\/|\/fixtures\/|\/language\.ts$/
const files = ['src', 'android/page'].flatMap((dir) => readdirSync(path.join(root, dir), { recursive: true, encoding: 'utf8' }).map((f) => `${dir}/${f}`)).filter((f) => /\.tsx?$/.test(f) && !LEFT_OUT.test(`/${f}`))
const code = new Map(files.map((f) => [f, readFileSync(path.join(root, f), 'utf8')]))

/** Names of things, which are the same in every language. */
const NAMES = /^(Bluetooth|SSH|VPN|GPU|CPU|RAM|DNS|IP|IPv6|PID|UDP|TCP|SPI|SSID|Stoker|Flue|Tailscale|WireGuard|Cloudflare Tunnel|OpenVPN|ZeroTier|Pi Remote|GitHub|FAT32|exFAT|NAME|Berlin|Minecraft|MQTT|Home Assistant|Pi-hole DNS|[\w.-]+\.(local|com)|my-domain|pi|Raspberry Pi .*)$/
/** Attributes and properties with words that somebody reads. */
const READ = /^(aria-label|title|placeholder|label|alt|about|note|text|name|button|hint|says|points)$/
/** A sentence that nobody sees in the app, but the programs of the device, the log or another part of the code. */
const UNSEEN = /^(No route to host|allow-scripts allow-forms|Somebody else|crontab of |a type without an end|cut off|it stayed( in the Trash)?|it did not arrive|The page|The download is not signed with the key of this app, so it was not installed\.)$/

type Node = { type: string; start: number; [key: string]: unknown }
const isNode = (x: unknown): x is Node => typeof x === 'object' && x !== null && typeof (x as Node).type === 'string'

/** Texts in the code that have no name yet: words between elements, in what people read, and sentences anywhere. */
function unnamed(file: string, text: string): string[] {
  const found: string[] = []
  const add = (node: Node, words: string) => found.push(`${file}:${text.slice(0, node.start).split('\n').length} ${words.trim().replace(/\s+/g, ' ')}`)
  const look = (node: unknown, place: string) => {
    if (Array.isArray(node)) return node.forEach((x) => look(x, place))
    if (!isNode(node)) return
    if (/^Import|^TS(Type|Interface|Literal|Union)/.test(node.type)) return
    if (node.type === 'JSXText' && /[a-z]{2}/i.test((node.value as string).replaceAll('&nbsp;', '')) && !NAMES.test((node.value as string).trim())) add(node, node.value as string)
    const words = node.type === 'Literal' && typeof node.value === 'string' ? node.value
      : node.type === 'TemplateLiteral' ? (node.quasis as { value: { raw: string } }[]).map((q) => q.value.raw).join('{}') : null
    if (words !== null && !NAMES.test(words) && !UNSEEN.test(words)) {
      if (READ.test(place) ? /^[A-Z][a-z]+( |$|\{)/.test(words) && !(words in en) : /^[A-Z][a-z]+,? [a-z]{2,}/.test(words)) add(node, words)
    }
    const callee = node.type === 'CallExpression' ? (node.callee as Node).name : null
    const inside = node.type === 'JSXAttribute' || node.type === 'Property' ? String((node.name as Node | undefined)?.name ?? (node.key as Node | undefined)?.name ?? '') : /^(Conditional|Logical|Array|JSXExpression|TemplateLiteral)/.test(node.type) ? place : ''
    for (const key of Object.keys(node)) if (!/^(type|start|end|test)$/.test(key) || (key === 'test' && isNode(node.test))) look(callee === 'say' || callee === 'rich' ? (key === 'arguments' ? (node.arguments as unknown[]).slice(1) : null) : node[key], key === 'test' ? '' : inside)
  }
  look(parseSync(file, text).program, '')
  return found
}

test('every text of the app has a name', () => {
  expect(unnamed('a.tsx', `const a = <p title="Your files">Two words{b ? 'Not this one' : ''}</p>`)).toEqual(['a.tsx:1 Your files', 'a.tsx:1 Two words', 'a.tsx:1 Not this one'])
  expect([...code].flatMap(([file, text]) => unnamed(file, text))).toEqual([])
})

/** The {values} of a text, and its <marks>. A form for one thing may leave out the number. */
const holes = (text: string) => [...new Set(text.match(/\{\w+\}|<\w+>/g))].sort()
const formsOf = (entry: unknown) => (typeof entry === 'string' ? [entry] : Object.values(entry as Record<string, string>))

/** The Rust parts of both apps, the Android part and the scripts of the device. */
const rust = ['src-tauri/src', 'android/src', 'android/gen/android/app/src/main/java/dev/piremote/android'].flatMap((dir) => readdirSync(path.join(root, dir), { recursive: true, encoding: 'utf8' }).filter((f) => /\.(rs|sh|kt)$/.test(f)).map((f) => readFileSync(path.join(root, dir, f), 'utf8'))).join('\n')

/** The names of texts in there, and the values that come with each. See src-tauri/src/said.rs. */
function* spoken(text: string): Generator<[string, string[]]> {
  const all = (what: string, sign: RegExp) => [...what.matchAll(sign)].map((m) => m[1]!)
  for (const [, name, rest] of text.matchAll(/said!\(\s*"(said\.\w+)"((?:[^()"]|"[^"]*"|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))*)\)/g)) yield [name!, all(rest!, /,\s*(\w+) = /g)]
  for (const [, name, rest] of text.matchAll(/said\("(said\.\w+)"((?:, "\w+" to (?:\((?:[^()]|\([^()]*\))*\)|[\w.]+))*)\)/g)) yield [name!, all(rest!, /, "(\w+)" to /g)]
  for (const [, name, rest] of text.matchAll(/\\016(said\.\w+)((?:\\037\w+=%s)*)\\017/g)) yield [name!, all(rest!, /037(\w+)=/g)]
  for (const [, name, rest] of text.matchAll(/\b(?:say |no |first=)(said\.\w+)((?: \w+ "(?:[^"\\$]|\\.|\$\((?:[^()"]|"[^"]*"|\([^()]*\))*\)|\$\{[^}]*\}|\$)*")*)/g)) yield [name!, all(rest!, / (\w+) "/g)]
}

test('the Rust part and the scripts name texts with their values', () => {
  expect([...spoken('said!("said.a"), said!("said.b", port = l.port, why = f(e, "x")); say said.c says "$(line "$x")" n "$1"')]).toEqual([['said.a', []], ['said.b', ['port', 'why']], ['said.c', ['says', 'n']]])
  const texts: Record<string, unknown> = en
  const wrong = [...spoken(rust)].filter(([name, values]) => !(name in texts) || formsOf(texts[name]).flatMap(holes).some((h) => h !== '{computer}' && !values.includes(h.slice(1, -1))))
  expect(wrong).toEqual([])
  expect([...spoken(rust)].length).toBeGreaterThan(400)
})

test('every text is in use', () => {
  const all = [...code.values(), readFileSync(path.join(root, 'src/language.ts'), 'utf8')].join('\n')
  const named = new Set([...all.match(/(?<=['"`])[a-zA-Z0-9]+\.[a-zA-Z0-9]+(?=['"`])/g)!, ...[...spoken(rust)].map(([name]) => name)])
  const built = [...new Set(all.match(/(?<=`)[a-zA-Z0-9]+\.[a-zA-Z0-9]*(?=\$\{)/g))]
  expect(Object.keys(en).filter((name) => !named.has(name) && !built.some((b) => name.startsWith(b)))).toEqual([])
})


test.each([['German', de], ['Azerbaijani', az]])('%s has the values and marks of the English texts', (_, texts: Record<string, unknown>) => {
  const wrong: string[] = []
  for (const [name, entry] of Object.entries(texts)) {
    const english = (en as Record<string, unknown>)[name]
    if (english === undefined) { wrong.push(`${name} has no English text`); continue }
    const wanted = new Set(formsOf(english).flatMap(holes))
    const found = new Set(formsOf(entry).flatMap(holes))
    for (const x of wanted) if (x !== '{computer}' && !found.has(x)) wrong.push(`${name} lost ${x}`)
    for (const x of found) if (x !== '{computer}' && !wanted.has(x)) wrong.push(`${name} does not know ${x}`)
    for (const text of formsOf(entry)) for (const mark of text.match(/<\w+>/g) ?? []) if (formsOf(english).some((x) => x.includes(mark.replace('<', '</'))) && !text.includes(mark.replace('<', '</'))) wrong.push(`${name} does not close ${mark}`)
  }
  expect(wrong).toEqual([])
})
