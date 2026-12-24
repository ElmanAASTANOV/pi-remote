import { square } from './icons'

/** Colours that white letters can be read on. */
const COLOURS = [['#2f8f9d', '#1d6673'], ['#cf6f3a', '#a34d20'], ['#5b7bd0', '#3f59a3'], ['#3d9a6b', '#28714c'], ['#b45c86', '#883f62'], ['#8a7440', '#655428']] as const

/** A disc with the first letters of a name. The colour belongs to the name. */
export function Avatar({ name, about = '', size = 40 }: { name: string; about?: string; size?: number }) {
  const words = (about || name).split(/[\s_-]+/).filter(Boolean)
  const letters = (words.length > 1 ? words[0]![0]! + words.at(-1)![0]! : (words[0] ?? '?').slice(0, 1)).toUpperCase()
  const [top, low] = name === 'root' ? ['#5c6770', '#363f46'] : COLOURS[[...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % COLOURS.length]!
  return <span className="avatar" aria-hidden="true" style={{ ...square(size), fontSize: `calc(${size * 0.4} * var(--px))`, background: `linear-gradient(160deg, ${top}, ${low})` }}>{letters}</span>
}
