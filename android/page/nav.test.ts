import { beforeEach, expect, test, vi } from 'vitest'

vi.hoisted(() => { for (const name of ['localStorage', 'sessionStorage']) Object.assign(globalThis, { [name]: { getItem: () => null, setItem: () => {} } }) })
import { back, canGoBack, drop, goHome, open, openApp, resetNav, useNav } from './nav'

const where = () => { const { app, stacks } = useNav.getState(); return app ? [app, ...(stacks[app] ?? []).map((p) => p.is)] : ['home'] }
beforeEach(resetNav)

test('back goes page by page, then to the home screen', () => {
  openApp('settings')
  open({ is: 'users' })
  open({ is: 'person', name: 'lena' })
  expect(where()).toEqual(['settings', 'users', 'person'])
  back()
  expect(useNav.getState().gone).toMatchObject({ app: 'settings', at: 1, page: { is: 'person' } })
  back()
  expect(where()).toEqual(['settings'])
  back()
  expect(where()).toEqual(['home'])
  expect(canGoBack()).toBe(false)
})

test('an app stays as it was left', () => {
  open({ is: 'wallpaper' })
  goHome()
  openApp('files')
  goHome()
  openApp('settings')
  expect(where()).toEqual(['settings', 'wallpaper'])
  expect(useNav.getState().order).toEqual(['settings', 'files'])
})

test('from outside, a page opens in the app it belongs to', () => {
  open({ is: 'service', name: 'door-bell' })
  expect(where()).toEqual(['services', 'service'])
  goHome()
  open({ is: 'service', name: 'door-bell' })
  expect(where()).toEqual(['services', 'service']) // not twice
  goHome()
  open({ is: 'bluetooth' })
  expect(where()).toEqual(['settings', 'bluetooth'])
})

test('an app that led to another gets you back', () => {
  open({ is: 'network' })
  open({ is: 'monitor' })
  expect(where()).toEqual(['monitor'])
  back()
  expect(where()).toEqual(['settings', 'network'])
  open({ is: 'service', name: 'a' }, 'services')
  open({ is: 'service-settings', name: 'a' })
  back()
  expect(where()).toEqual(['services', 'service'])
  back()
  expect(where()).toEqual(['settings', 'network'])
  // From the home screen it is an app like any other.
  goHome()
  openApp('services')
  back()
  expect(where()).toEqual(['home'])
})

test('one kind of page goes, wherever it lies', () => {
  openApp('web')
  open({ is: 'site' })
  drop('site')
  expect(where()).toEqual(['web'])
  open({ is: 'site' })
  openApp('files')
  drop('site')
  openApp('web')
  expect(where()).toEqual(['web'])
})
