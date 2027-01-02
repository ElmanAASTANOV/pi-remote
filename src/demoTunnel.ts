/**
 * A made-up Cloudflare Tunnel for the demo. ?tunnel=on has three addresses, =lost has no internet, =gone was deleted at Cloudflare, =ready has the
 * program and the sign-in, =left has an entry to delete by hand, =other has one that somebody set up, =taken finds the name in use, =old does not count its traffic yet, =none does not fit.
 */
import type { Backend, SshError, Target } from './backend'

const fail = (message: string, kind: SshError['kind'] = 'other') => Promise.reject({ kind, message } satisfies SshError)
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

export function demoTunnel(needsRoot: (on: Target) => [SshError['kind'], string] | null) {
  const how = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('tunnel')
  const has = /^(on|lost|gone|left|old)$/.test(how ?? '')
  let program = has || how === 'ready' || how === 'taken'
  let signedAt = how === 'ready' || how === 'taken' ? 1 : 0
  let tunnel = has
  let on = has
  let names = has ? ['music.example.com http 9001 on', 'plants.example.com http 3000 on', 'nas.example.com https 8443 off'] : []
  let left = how === 'left' ? ['photos.example.com'] : []
  let counts = how !== 'old'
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
    if (name === 'tunnel-traffic') return counts ? demoTraffic(names.map((n) => n.split(' ')[0]!), Number(args[0]) - 1440) : 'off\n'
    const [a = '', b = '', c = '', d = ''] = args
    if (name === 'tunnel-speed') {
      await wait(1200)
      const way = on && how !== 'lost' && how !== 'gone' ? 'way 17.6\nerrors 3 4871\n' : ''
      if (a.startsWith('plants')) return `cpu 0.3\nmemory 61000000\ntotal 512000000\nanswer 0.021\nanswer 0.019\nanswer 0.024\nanswer 0.034\nanswer 0.020\n${way}`
      if (a.startsWith('nas')) return `answer -\n${way}`
      return `cpu 2.4\nmemory 84000000\ntotal 512000000\nanswer 0.0094\nanswer 0.0081\nanswer 0.0123\nanswer 0.0088\nanswer 0.0310\n${way}`
    }
    if (name === 'tunnel-check') {
      await wait(1500)
      const n = names.find((x) => x.startsWith(`${a} `))
      return how === 'lost' || how === 'gone' ? 'no tunnel\n' : n?.endsWith('off') ? 'yes 503\n' : a.startsWith('plants') ? 'no app\n' : 'yes 200\n'
    }
    const no = needsRoot(to)
    if (no) return fail(no[1], no[0])
    await wait(name === 'tunnel-install' ? 2500 : 900)
    switch (name) {
      case 'tunnel-count': counts = true; return ''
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

/** A month of visitors: more in the evening and at the weekend. What is asked through https stays unknown. */
function demoTraffic(names: string[], ahead: number): string {
  const now = Math.floor(Date.now() / 1000)
  const hour = Math.floor(now / 3600)
  const out = [`now ${now}`]
  names.forEach((name, i) => {
    if (i > 2) return
    const days = new Map<number, [number, number, number]>()
    for (let h = hour - 24 * 31; h <= hour; h++) {
      const local = h + ahead / 60
      const clock = ((local % 24) + 24) % 24
      const wave = Math.max(0, Math.sin(((clock - 7) / 17) * Math.PI)) * (1 + (Math.floor(local / 24) % 7 > 4 ? 0.6 : 0)) * (0.55 + 0.45 * Math.sin(h * 12.9898 + i * 4))
      const asks = Math.round(wave * [64, 22, 9][i]!)
      const [from, to] = [asks * 900, asks * [310_000, 24_000, 90_000][i]!]
      const day = Math.floor((h * 60 + ahead) / 1440)
      const sum = days.get(day) ?? [0, 0, 0]
      days.set(day, [sum[0] + asks, sum[1] + from, sum[2] + to])
      if (asks && h > hour - 50) out.push(`h ${h} ${name} ${i === 2 ? '-' : asks} ${from} ${to}`)
    }
    for (const [day, [asks, from, to]] of days) out.push(`d ${day} ${name} ${i === 2 ? '-' : asks} ${from} ${to}`)
  })
  return out.join('\n')
}
