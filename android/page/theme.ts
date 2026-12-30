/** Light, dark, or as the phone has it. The styles ask the phone, so another choice answers for it. */
import { create } from 'zustand'
import { ground } from './phone'

export type Look = 'auto' | 'light' | 'dark'
const KEY = 'look'
const phone = matchMedia('(prefers-color-scheme: dark)')
const kept = localStorage.getItem(KEY)
const first: Look = kept === 'light' || kept === 'dark' ? kept : 'auto'
export const useLook = create<{ look: Look; dark: boolean }>(() => ({ look: first, dark: first === 'auto' ? phone.matches : first === 'dark' }))

const ASKS = /\(prefers-color-scheme: ?(dark|light)\)/
/** The rules that ask, with what they asked at first. */
const asking = new Map<CSSMediaRule, string>()
function collect(rules: CSSRuleList) {
  for (const rule of rules) {
    if (rule instanceof CSSMediaRule && ASKS.test(rule.media.mediaText)) asking.set(rule, rule.media.mediaText)
    if ('cssRules' in rule) collect(rule.cssRules as CSSRuleList)
  }
}
function apply() {
  const { look, dark } = useLook.getState()
  for (const sheet of document.styleSheets) collectOnce(sheet)
  for (const [rule, first] of asking) {
    const text = look === 'auto' ? first : first.replace(ASKS, (_, of) => ((of === 'dark') === dark ? 'all' : 'not all'))
    if (rule.media.mediaText !== text) rule.media.mediaText = text
  }
  document.documentElement.style.colorScheme = look === 'auto' ? '' : look
  tint()
}
const read = new WeakSet<CSSStyleSheet>()
function collectOnce(sheet: CSSStyleSheet) {
  if (read.has(sheet)) return
  read.add(sheet)
  collect(sheet.cssRules)
}

export function chooseLook(look: Look) {
  localStorage.setItem(KEY, look)
  useLook.setState({ look, dark: look === 'auto' ? phone.matches : look === 'dark' })
  apply()
}
export function watchLook() {
  phone.addEventListener('change', () => { if (useLook.getState().look === 'auto') { useLook.setState({ dark: phone.matches }); tint() } })
  if (useLook.getState().look !== 'auto') apply()
}

/** The bar of Android gets light signs over a dark page. Null means that the page looks as chosen. */
let page: boolean | null = null
const tint = () => ground(page ?? useLook.getState().dark)
export function groundOf(dark: boolean | null) {
  page = dark
  tint()
}
