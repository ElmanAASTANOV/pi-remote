/** Where the apps lie on the home screen of this phone, and which of them share a group. */
import { create } from 'zustand'
import { say } from '../../src/language'
import { useThere } from '../../src/apps'
import { useApp } from '../../src/store'
import { ALL, fromStore, isApp, isOurs, kindOf, type AppId } from './apps'

/** Three rows of four, and the dock below them. */
export const COLUMNS = 4
export const DOCK = 12
export const PLACES = 16
export const MOST_GROUPS = 6
export const LONGEST_NAME = 16

export type GroupId = `g${number}`
export type Item = AppId | GroupId
export interface Group { name: string; apps: AppId[] }
export interface Layout {
  /** Who lies at which place. An app in a group has none. */
  at: Partial<Record<Item, number>>
  groups: Record<GroupId, Group>
}

export const isGroup = (id: string): id is GroupId => /^g\d+$/.test(id)

/** Close to the thumb. The rows above are free. */
export const FIRST: Layout = {
  at: { disks: 4, names: 5, logs: 6, store: 7, settings: 8, web: 9, schedule: 10, g0: 11, files: 12, monitor: 13, services: 14, terminal: 15 },
  groups: { g0: { name: say('look.safety'), apps: ['backup', 'trash'] } },
}

export const groupOf = (l: Layout, app: AppId) => (Object.keys(l.groups) as GroupId[]).find((g) => l.groups[g]!.apps.includes(app)) ?? null
export const itemAt = (l: Layout, place: number) => (Object.keys(l.at) as Item[]).find((i) => l.at[i] === place) ?? null

/** Fills from the lowest row up, since the thumb is there. */
const ORDER = [8, 9, 10, 11, 4, 5, 6, 7, 0, 1, 2, 3, 12, 13, 14, 15]
export const freePlace = (l: Layout) => ORDER.find((n) => itemAt(l, n) === null) ?? null

const copy = (l: Layout): Layout => ({ at: { ...l.at }, groups: Object.fromEntries(Object.entries(l.groups).map(([g, { name, apps }]) => [g, { name, apps: [...apps] }])) })

/** One app alone is no group. */
function tidy(l: Layout): Layout {
  for (const g of Object.keys(l.groups) as GroupId[]) {
    const { apps } = l.groups[g]!
    if (apps.length > 1) continue
    if (apps[0]) l.at[apps[0]] = l.at[g]
    delete l.groups[g]
    delete l.at[g]
  }
  return l
}

function takeAway(l: Layout, item: Item) {
  const g = isApp(item) ? groupOf(l, item) : null
  if (g) l.groups[g]!.apps = l.groups[g]!.apps.filter((a) => a !== item)
  delete l.at[item]
}

/** Puts something at a place. Whoever lies there already changes places with it. */
export function moveTo(before: Layout, item: Item, place: number): Layout {
  const l = copy(before)
  const from = l.at[item]
  const other = itemAt(l, place)
  if (other === item) return before
  takeAway(l, item)
  if (other) {
    const free = from ?? freePlace(l)
    if (free === null) return before
    l.at[other] = free
  }
  l.at[item] = place
  return tidy(l)
}

/** Lays an app onto another one or onto a group. Null if there are too many groups already. */
export function join(before: Layout, app: AppId, onto: Item): Layout | null {
  if (app === onto || (isGroup(onto) && before.groups[onto]?.apps.includes(app))) return before
  const l = copy(before)
  let g = isGroup(onto) ? onto : null
  if (!g) {
    const free = Array.from({ length: MOST_GROUPS }, (_, i): GroupId => `g${i}`).find((id) => !l.groups[id])
    if (!free) return null
    g = free
    const name = kindOf(app) === kindOf(onto as AppId) ? kindOf(app) : say('services.myApps')
    l.groups[g] = { name, apps: [onto as AppId] }
    l.at[g] = l.at[onto]
    delete l.at[onto]
  }
  takeAway(l, app)
  l.groups[g]!.apps.push(app)
  return tidy(l)
}

/** Takes an app out of its group. Without a place, it goes to a free one. */
export function takeOut(before: Layout, app: AppId, place?: number): Layout {
  const l = copy(before)
  const g = groupOf(l, app)
  if (!g) return before
  // The place of the group gets free if only one is left, but that one needs it.
  const to = place !== undefined && itemAt(l, place) === null ? place : freePlace(l)
  if (to === null) return before
  takeAway(l, app)
  l.at[app] = to
  return tidy(l)
}

/** All apps of a group go to places of their own. */
export function split(before: Layout, g: GroupId): Layout {
  let l = copy(before)
  const apps = l.groups[g]?.apps ?? []
  const place = l.at[g]
  delete l.groups[g]
  delete l.at[g]
  for (const [i, app] of apps.entries()) {
    const to = i === 0 ? place : freePlace(l)
    if (to === null || to === undefined) return before
    l.at[app] = to
  }
  return l
}

export function rename(before: Layout, g: GroupId, name: string): Layout {
  const text = name.trim().slice(0, LONGEST_NAME)
  if (!text || !before.groups[g] || before.groups[g]!.name === text) return before
  return { ...before, groups: { ...before.groups, [g]: { ...before.groups[g]!, name: text } } }
}

/** Where apps from the Store lay that this device does not have. Another one may have them. A group stands for a place in it. */
export type Away = Record<string, number | GroupId>

/** Gives each app of the Store that the device has a place, and takes away the others. Theirs is kept for when they come back. */
export function settle(before: Layout, away: Away, have: AppId[]): { layout: Layout; away: Away } {
  let l = copy(before)
  const kept = { ...away }
  const here = [...(Object.keys(l.at) as Item[]).filter((i): i is AppId => isApp(i)), ...Object.values(l.groups).flatMap((g) => g.apps)]
  for (const app of here) if (!isOurs(app) && !have.includes(app)) {
    kept[app] = groupOf(l, app) ?? l.at[app]!
    takeAway(l, app)
  }
  l = tidy(l)
  for (const app of have) if (!here.includes(app)) {
    const place = kept[app]
    if (typeof place === 'string' && l.groups[place]) { l.groups[place]!.apps.push(app); continue }
    const to = typeof place === 'number' && itemAt(l, place) === null ? place : freePlace(l)
    if (to !== null) { l.at[app] = to; continue }
    // The screen is full, so it shares a place, with others from the Store if it can.
    const groups = Object.keys(l.groups) as GroupId[]
    const onto = groups.find((g) => l.groups[g]!.apps.some((a) => !isOurs(a))) ?? (Object.keys(l.at) as Item[]).find((i) => isApp(i) && !isOurs(i)) ?? groups[0]
    l = (onto && join(l, app, onto)) || l
  }
  return { layout: l, away: kept }
}

/** Makes sense of what was kept: an older version of the app may not have known all apps, and a newer one more. */
export function mend(kept: unknown): Layout {
  const l: Layout = { at: {}, groups: {} }
  const { at, groups } = (kept ?? {}) as Partial<Layout>
  if (!at || typeof at !== 'object') return copy(FIRST)
  const seen = new Set<string>()
  for (const [g, group] of Object.entries(groups ?? {})) {
    if (!isGroup(g) || !Array.isArray(group?.apps)) continue
    const apps = group.apps.filter((a): a is AppId => typeof a === 'string' && isApp(a) && !seen.has(a) && !!seen.add(a))
    if (apps.length) l.groups[g] = { name: String(group.name || say('homeMenus.group')).slice(0, LONGEST_NAME), apps }
  }
  const lies = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < PLACES && itemAt(l, n as number) === null
  for (const [item, n] of Object.entries(at)) {
    if (isGroup(item) ? !l.groups[item] : !isApp(item) || seen.has(item)) continue
    if (lies(n)) l.at[item as Item] = n
  }
  // Whoever has no place gets one: groups first, then apps that are new.
  for (const item of [...(Object.keys(l.groups) as GroupId[]), ...ALL.filter((a) => !seen.has(a))]) if (l.at[item] === undefined) {
    const free = freePlace(l)
    if (free !== null) l.at[item] = free
  }
  return tidy(l)
}

const KEY = 'home-screen'
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null } }
export const usePlaces = create<Layout>(() => mend(read()))
export function arrange(next: Layout) {
  if (next === usePlaces.getState()) return
  usePlaces.setState(next, true)
  localStorage.setItem(KEY, JSON.stringify(next))
}

const AWAY = 'home-away'
/** Tasks had its place here when it was a part of Pi Remote. */
let away: Away = (() => { try { return JSON.parse(localStorage.getItem(AWAY) ?? 'null') ?? { tasks: 4 } } catch { return {} } })()
useThere.subscribe(() => {
  if (!useApp.getState().info) return // no device, no home screen
  const now = settle(usePlaces.getState(), away, fromStore())
  if (JSON.stringify(now.away) !== JSON.stringify(away)) localStorage.setItem(AWAY, JSON.stringify((away = now.away)))
  if (JSON.stringify(now.layout) !== JSON.stringify(usePlaces.getState())) arrange(now.layout)
})
