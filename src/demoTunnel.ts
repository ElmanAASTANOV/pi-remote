/**
 * A made-up Cloudflare Tunnel for the demo. ?tunnel=on has three addresses, =lost has no internet, =gone was deleted at Cloudflare, =ready has the
 * program and the sign-in, =left has an entry to delete by hand, =other has one that somebody set up, =taken finds the name in use, =none does not fit.
 */
import type { Backend, SshError, Target } from './backend'

const fail = (message: string, kind: SshError['kind'] = 'other') => Promise.reject({ kind, message } satisfies SshError)
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

export function demoTunnel(needsRoot: (on: Target) => [SshError['kind'], string] | null) {
  const how = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('tunnel')
  const has = /^(on|lost|gone|left)$/.test(how ?? '')
  let program = has || how === 'ready' || how === 'taken'
  let signedAt = how === 'ready' || how === 'taken' ? 1 : 0
  let tunnel = has
  let on = has
  let names = has ? ['music.example.com http 9001 on', 'plants.example.com http 3000 on', 'nas.example.com https 8443 off'] : []
  let left = how === 'left' ? ['photos.example.com'] : []
  const signed = () => signedAt > 0 && Date.now() > signedAt
  const facts = () => [
    ...(how === 'none' ? ['@board no'] : []), ...(program ? ['@program 2026.12.2'] : []),
    ...(tunnel ? ['@domain example.com', `@state ${on && names.length ? 'active enabled' : 'inactive disabled'}`, `@lines ${how === 'lost' || how === 'gone' ? 0 : 4}`, ...(how === 'gone' ? ['@gone'] : []), '@addresses', ...names, '@left', ...left] : []),
    ...(signed() ? ['@signed example.com'] : signedAt ? ['@signing'] : []),
    ...(how === 'other' ? ['@other cloudflared.service active', 'blog.example.org'] : []),
    '@ports', '22 sshd', '3000 node', '8443 nas-web', '9001 door-bell', '5432 postgres',
  ].join('\n')

  const tool: Backend['tool'] = async (to, name, args) => {
    if (name === 'tunnel-facts') return facts()
    const [a = '', b = '', c = '', d = ''] = args
    if (name === 'tunnel-check') {
      await wait(1500)
      const n = names.find((x) => x.startsWith(`${a} `))
      return how === 'lost' || how === 'gone' ? 'no tunnel\n' : n?.endsWith('off') ? 'yes 503\n' : a.startsWith('plants') ? 'no app\n' : 'yes 200\n'
    }
    const no = needsRoot(to)
    if (no) return fail(no[1], no[0])
    await wait(name === 'tunnel-install' ? 2500 : 900)
    switch (name) {
      case 'tunnel-install': program = true; return ''
      case 'tunnel-signin':
        if (a === 'forget') { signedAt = 0; return '' }
        if (signed()) return ''
        signedAt = Date.now() + 7000
        return 'https://dash.cloudflare.com/argotunnel?aud=&callback=https%3A%2F%2Flogin.cloudflareaccess.org%2Fdemo%3D\n'
      case 'tunnel-look': return b === '' && Number(a) === 9001 ? 'scheme http\nlogin no\ntitle Door bell\n' : Number(a) === 22 ? fail('This port is SSH') : 'scheme http\nlogin yes\ntitle Sign in\n'
      case 'tunnel-add':
        if (how === 'taken' && d === 'no') return 'taken\n'
        tunnel = on = true
        names.push(`${a} ${c} ${b} on`)
        return ''
      case 'tunnel-remove': {
        const out = signed() ? '' : [...names.map((n) => `left ${n.split(' ')[0]}`), 'tunnel 1b2c3d4e-0000-4000-8000-123456789abc', ''].join('\n')
        program = tunnel = on = false; names = []; left = []; signedAt = 0
        return out
      }
    }
    if (a === 'on' || a === 'off') on = a === 'on'
    else if (a === 'pause' || a === 'resume') names = names.map((n) => (n.startsWith(`${b} `) ? n.replace(/\w+$/, a === 'pause' ? 'off' : 'on') : n))
    else {
      names = names.filter((n) => !n.startsWith(`${b} `))
      left = left.filter((n) => n !== b)
      if (a === 'remove' && !signed()) { left.push(b); return `left ${b}\n` }
    }
    return ''
  }
  return tool
}
