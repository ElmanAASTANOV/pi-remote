/** Made-up names at home for the browser demo. ?names=clash has a second pi-zero, ?names=off and ?names=missing a Pi without a working Avahi. With ?names=quiet nothing listens at its own name. */
import type { Backend, SshError } from './backend'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const failWith = (kind: SshError['kind'], message: string) => Promise.reject({ kind, message } satisfies SshError)
const ME = '192.168.1.42'
const ROUTER = '192.168.1.1'
const PUBLIC = '84.112.7.93'

/** `flueNames` are the addresses Flue tells the home network. `renamed` changes the name everywhere else in the demo. */
export function demoNames(needsRoot: (on: Parameters<Backend['tool']>[0]) => [SshError['kind'], string] | null, flueNames: () => string[], renamed: (name: string) => void, web: () => boolean) {
  const how = new URLSearchParams(location.search).get('names')
  let own = 'pi-zero'
  let avahi = how === 'off' || how === 'missing' ? how : 'on'
  const hand = new Map([['printer.local', '192.168.1.8'], ['garden-camera.local', '192.168.1.33'], ['files.local', ME]])
  const near = [[ROUTER, 'a4:91:b1:00:00:01', ''], ['192.168.1.5', 'f0:18:98:00:00:05', 'annas-macbook.local'], ['192.168.1.8', '3c:4a:92:00:00:08', 'hp3c4a92.local'], ['192.168.1.21', '9e:12:ac:00:00:21', 'iphone-12.local'], ['192.168.1.33', 'b8:27:eb:00:00:33', ''], ['192.168.1.40', '00:11:32:00:00:40', 'nas.local']]
  const called = () => (how === 'clash' && own === 'pi-zero' ? 'pi-zero-2.local' : `${own}.local`)
  const answerOf = (name: string) => (avahi === 'on' && name === called() ? ME : flueNames().includes(name) ? ME : (hand.get(name) ?? near.find((n) => n[2] === name)?.[0] ?? null))
  const tool = async (...[on, name, args]: Parameters<Backend['tool']>): Promise<string | null> => {
    const [a = '', b = '', c = ''] = args
    const no = needsRoot(on)
    switch (name) {
      case 'names-facts':
        return [`@own ${own}`, `@avahi ${avahi}`, `@called ${avahi === 'on' ? called() : ''}`, `@way ${ME} ${ROUTER}`, `@web ${web() ? 'yes' : 'no'}`, ...[...hand].map(([n, ip]) => `@name ${ip} ${n}`), ...[...hand.values()].map((ip) => `${ip.endsWith('.33') ? '@down' : '@up'} ${ip}`)].join('\n')
      case 'names-near':
        await wait(1500)
        return near.map((n) => `@near ${n.join(' ')}`).join('\n')
      case 'name-ask':
        await wait(900)
        return answerOf(a) ?? ''
      case 'name-set':
        if (no) return failWith(...no)
        await wait(900)
        if (a) hand.delete(a)
        if (b) hand.set(b, c)
        return ''
      case 'host-name':
        if (no) return failWith(...no)
        await wait(2600)
        own = b
        renamed(b)
        return ''
      case 'domain-look': {
        await wait(1600)
        const leads = a.startsWith('new') ? [] : a.startsWith('old') ? ['93.184.216.34'] : [PUBLIC]
        return [...leads.map((l) => `@leads ${l}`), `@home ${PUBLIC}`, `@back ${a.startsWith('home') ? 'yes' : 'no'}`].join('\n')
      }
      case 'unit':
        if (b === 'avahi-daemon.service' && a === 'start' && !no) avahi = 'on'
        return null // the services answer that
    }
    return null
  }
  const findName: NonNullable<Backend['findName']> = async (name) => {
    const at = answerOf(name)
    const millis = 6 + Math.round(Math.random() * 30)
    await wait(at ? 350 + millis * 8 : 2400)
    return { addresses: at ? [at] : [], millis: at ? millis : 2400 }
  }
  return { tool, findName }
}
