/** What the Rust part and the scripts of the device say: the name of a text and its values. See src-tauri/src/said.rs. */
import { say } from './language'
import { en } from './texts/en'

// eslint-disable-next-line no-control-regex
const ONE = /\x0e(said\.\w+)((?:\x1f[^\x0e\x0f]*)?)\x0f/g

/** The sentence in the language of the user. A value may hold another one. */
export function sentenceOf(text: string): string {
  if (!text.includes('\x0e')) return text
  for (let was = ''; was !== text; ) {
    was = text
    text = text.replace(ONE, (all, name: string, rest: string) => {
      if (!(name in en)) return all
      const values: Record<string, string | number> = {}
      for (const part of rest.split('\x1f').slice(1)) {
        const [key, ...value] = part.split('=')
        values[key!] = key === 'n' ? Number(value.join('=')) : value.join('=').trim()
      }
      return (say as (name: string, values: object) => string)(name, values).trim()
    })
  }
  return text
}

/** The same for all texts in an answer. Changes the answer itself, which nobody else has. */
export function heard<T>(answer: T): T {
  if (typeof answer === 'string') return sentenceOf(answer) as T
  if (Array.isArray(answer) || Object.prototype.toString.call(answer) === '[object Object]') {
    const parts = answer as Record<string, unknown>
    for (const key in parts) {
      const part = parts[key]
      if (typeof part === 'string' ? part.includes('\x0e') : typeof part === 'object' && part !== null) parts[key] = heard(part)
    }
  }
  return answer
}
