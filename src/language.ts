/**
 * The language of the app. Every text the user sees has a name and stands in src/texts, one file for each language.
 *
 *   say('files.moved', { n, name })   a text
 *   rich('clock.sets', { zone: <b>{zone}</b>, more: (words) => <button>{words}</button> })   a text with elements in it
 *
 * A text may hold {values}, <b>marks</b> and forms for one and many: { one: '{n} file', other: '{n} files' }. `n` picks the
 * form and is written as a number of this language. {computer} is always there: "Mac", "computer" or "phone". A text can
 * also differ by system: { mac: '…', other: '…' }.
 *
 * Always give a text the whole sentence. Never put one together from parts, since the order of words differs.
 * The language is known before any other file runs, so constants may hold texts. A new choice loads the page again.
 */
import { createElement, Fragment, type ReactNode } from 'react'
import { HERE } from './system'
import { azerbaijaniDates, azerbaijaniList } from './azerbaijani'
import { az } from './texts/az'
import { de } from './texts/de'
import { en } from './texts/en'

export type Language = 'en' | 'de' | 'az' | 'test'
type Form = 'zero' | 'one' | 'two' | 'few' | 'many' | 'mac' | 'linux' | 'windows' | 'phone'
export type Text = string | ({ other: string } & { [F in Form]?: string })
export type Name = keyof typeof en
/** What a language has so far. The rest shows in English. */
export type Texts = { [N in Name]?: Text }

type Plain = 'b' | 'em' | 'i' | 'u' | 'code' | 'small' | 'strong' | 'span' | 'kbd' | 'br'
const PLAIN: ReadonlySet<string> = new Set<Plain>(['b', 'em', 'i', 'u', 'code', 'small', 'strong', 'span', 'kbd', 'br'])
type Holes<S> = S extends `${string}{${infer H}}${infer Rest}` ? Exclude<H, 'computer'> | Holes<Rest> : never
type Marks<S> = S extends `${string}<${infer M}>${infer Rest}` ? (M extends Plain | `/${string}` ? never : M) | Marks<Rest> : never
type Said<N extends Name> = (typeof en)[N] extends infer T ? (T extends string ? T : T[keyof T]) : never
/** Forms for one and many need the number, also if no form shows it. */
type Counted<N extends Name> = (typeof en)[N] extends { one: string } ? 'n' : never
type Given<H extends string, V, M extends string = never> = [H | M] extends [never] ? [] : [{ [K in H]: K extends 'n' ? number : V } & { [K in M]: (words: ReactNode) => ReactNode }]

const LOCALES: Record<Language, string> = { en: 'en-GB', de: 'de-DE', az: 'az-Latn-AZ', test: 'de-DE' }
const KEY = 'language'

/** The languages one can choose, each by its own name. The page of the phone still has texts of its own in English only. */
export const LANGUAGES: { id: Language; name: string }[] = HERE === 'phone' ? [{ id: 'en', name: 'English' }] : [{ id: 'en', name: 'English' }, { id: 'de', name: 'Deutsch' }, { id: 'az', name: 'Azərbaycanca' }]
/** What somebody chose. "auto" is the language of the computer. */
export type LanguageChoice = 'auto' | Language

/** A made-up language: each text is a third longer and marked, so one sees at once what is still in the code and what has no room. */
const stretch = (text: string) => {
  const letters: Record<string, string> = { a: 'á', e: 'ë', i: 'ï', o: 'ö', u: 'ü', A: 'Á', E: 'Ë', I: 'Ï', O: 'Ö', U: 'Ü' }
  const words = text.split(/(\{\w+\}|<\/?\w+>)/).map((part, i) => (i % 2 ? part : part.replace(/[aeiou]/gi, (l) => letters[l]!))).join('')
  return `[${words}${'~'.repeat(Math.ceil(text.replace(/\{\w+\}|<\/?\w+>/g, '').length / 3))}]`
}
const testTexts = () => Object.fromEntries(Object.entries<Text>(en).map(([name, text]) =>
  [name, typeof text === 'string' ? stretch(text) : Object.fromEntries(Object.entries(text).map(([form, words]) => [form, stretch(words)]))])) as Texts

const has = (id: string | null | undefined): id is Language => id === 'test' || LANGUAGES.some((l) => l.id === id)
export function languageChoice(): LanguageChoice {
  const saved = localStorage.getItem(KEY)
  return has(saved) ? saved : 'auto'
}
/** The first of these languages, such as "de-AT", that the app speaks. */
export const languageOf = (wanted: readonly string[]) => wanted.map((w) => w.split('-')[0]!.toLowerCase()).find((w) => w !== 'test' && has(w)) as Language | undefined ?? 'en'
export const languageFor = (choice: LanguageChoice) => (choice === 'auto' ? languageOf(navigator.languages) : choice)

/** Tests run without a page, and in English. */
export const LANGUAGE: Language = typeof document === 'undefined' ? 'en' : languageFor(languageChoice())
if (typeof document !== 'undefined') document.documentElement.lang = LANGUAGE === 'test' ? 'en' : LANGUAGE

/** Keeps the choice. True if the page has to load again to show it. */
export function keepLanguage(choice: LanguageChoice): boolean {
  localStorage.setItem(KEY, choice)
  return languageFor(choice) !== LANGUAGE
}

/** For capital letters and the names of countries. Dates and numbers have functions below. */
export const LOCALE = LOCALES[LANGUAGE]
const texts: Texts = { en, de, az, get test() { return testTexts() } }[LANGUAGE]
/** Chrome does not know Azerbaijani. It writes numbers as German does, and has the same forms for one and many. */
const NUMBERS = LANGUAGE === 'az' ? 'de-DE' : LOCALE
const forms = new Intl.PluralRules(NUMBERS)
const whole = new Intl.NumberFormat(NUMBERS)

/** Dates and times in this language. The options are those of Intl.DateTimeFormat. */
export const dates = (options: Intl.DateTimeFormatOptions): { format: (at: number | Date) => string } => (LANGUAGE === 'az' ? azerbaijaniDates(options) : new Intl.DateTimeFormat(LOCALE, options))

/** A number as this language writes it: 1,234 or 1.234. Not for ports and the like, which are names made of digits. */
export const count = (n: number) => whole.format(n)

/** With this many places after the point: 3.5 or 3,5. */
export const digits = (n: number, places: number) => n.toLocaleString(NUMBERS, { minimumFractionDigits: places, maximumFractionDigits: places, useGrouping: false })

const and = new Intl.ListFormat(LOCALE, { type: 'conjunction' })
/** "a", "a and b", "a, b and c" */
export const list = (words: (string | number)[]) => (LANGUAGE === 'az' ? azerbaijaniList(words.map(String), 'və') : and.format(words.map(String)))
const or = new Intl.ListFormat(LOCALE, { type: 'disjunction' })
/** "a", "a or b", "a, b or c" */
export const either = (words: string[]) => (LANGUAGE === 'az' ? azerbaijaniList(words, 'və ya') : or.format(words))
/** Puts whole sentences after each other, and leaves out those that are not there. */
export const sentences = (...all: (string | false | null | undefined)[]) => all.filter(Boolean).join(' ')

function find(name: Name, n: unknown): string {
  const text: Text = texts[name] ?? en[name]
  if (typeof text === 'string') return text
  return text[HERE] ?? (typeof n === 'number' ? text[forms.select(n)] : undefined) ?? text.other
}
const COMPUTER = find('word.computer', null)
const fill = (values: Record<string, unknown>, hole: string) => {
  const value = hole === 'computer' ? COMPUTER : values[hole]
  return hole === 'n' && typeof value === 'number' ? count(value) : value
}

export function say<N extends Name>(name: N, ...given: Given<Holes<Said<N>> | Counted<N>, string | number | null | undefined>): string {
  const values = (given[0] ?? {}) as Record<string, unknown>
  return find(name, values.n).replace(/\{(\w+)\}/g, (_, hole: string) => String(fill(values, hole)))
}

/** The same with elements as values, and with marks. Those that are more than <b> and the like get what they stand for as a function. */
export function rich<N extends Name>(name: N, ...given: Given<Holes<Said<N>> | Counted<N>, ReactNode, Marks<Said<N>>>): ReactNode {
  const values = (given[0] ?? {}) as Record<string, unknown>
  const open: { mark: string; inside: ReactNode[] }[] = [{ mark: '', inside: [] }]
  const add = (...what: ReactNode[]) => open.at(-1)!.inside.push(...what)
  for (const part of find(name, values.n).split(/(\{\w+\}|<\/?\w+>)/)) {
    const [, hole, end, mark] = /^(?:\{(\w+)\}|<(\/?)(\w+)>)$/.exec(part) ?? []
    if (hole) add(fill(values, hole) as ReactNode)
    else if (mark === 'br') add(createElement('br'))
    else if (mark && !end) open.push({ mark, inside: [] })
    else if (mark && open.length > 1) {
      const { mark: opened, inside } = open.pop()!
      const words = createElement(Fragment, null, ...inside)
      add(PLAIN.has(opened) ? createElement(opened, null, words) : (values[opened] as (words: ReactNode) => ReactNode)(words))
    } else if (part) add(part)
  }
  return createElement(Fragment, null, ...open[0]!.inside)
}
