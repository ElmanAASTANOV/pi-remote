/** Reads what src-tauri/src/tools/https-facts.sh prints: addresses with https over Tailscale, and certificates on the device. */

import { say } from '../language'

export interface SafeAddress {
  /** The port in the address. */
  port: number
  /** The port of the app behind it on the device. Null if it leads elsewhere. */
  to: number | null
  url: string
  /** Everybody on the internet can open it. */
  open: boolean
}
export interface Certificate {
  path: string
  /** For which names it stands. */
  names: string[]
  by: string
  from: number
  until: number
  /** What certbot calls it, if certbot looks after it. */
  certbot: string | null
}
export interface Https {
  /** The name of the device in Tailscale. Null if Tailscale is not there or not signed in. */
  name: string | null
  addresses: SafeAddress[]
  certificates: Certificate[]
  /** There are more, which only root may see. */
  hidden: boolean
  /** What something on the device listens on. */
  ports: number[]
  canRenew: boolean
}

type Json = any // what tailscale prints. Every use allows for missing fields.
const json = (lines: string[] | undefined): Json => {
  try {
    return JSON.parse((lines ?? []).join('\n')) ?? {}
  } catch {
    return {}
  }
}

export const safeUrl = (name: string, port: number) => `https://${name}${port === 443 ? '' : `:${port}`}`

export function readHttps(text: string): Https {
  const parts = new Map<string, string[]>()
  const certs: [string, string[]][] = []
  let into: string[] = []
  for (const line of text.split('\n')) {
    const cert = /^@cert (.+)$/.exec(line)?.[1]
    const part = /^@(tailscale|serve|ports|tools|hidden)$/.exec(line)?.[1]
    if (cert) certs.push([cert, (into = [])])
    else if (part) parts.set(part, (into = []))
    else into.push(line)
  }
  const status = json(parts.get('tailscale'))
  const name = status.BackendState === 'Running' ? String(status.Self?.DNSName ?? '').replace(/\.$/, '') || null : null
  const serve = json(parts.get('serve'))
  const addresses = Object.entries<Json>(serve.Web ?? {}).map(([place, web]): SafeAddress => {
    const port = Number(place.slice(place.lastIndexOf(':') + 1))
    const to = /^http:\/\/(?:127\.0\.0\.1|localhost):(\d+)/.exec(web?.Handlers?.['/']?.Proxy ?? '')?.[1]
    return { port, to: to ? Number(to) : null, url: safeUrl(place.slice(0, place.lastIndexOf(':')), port), open: serve.AllowFunnel?.[place] === true }
  }).sort((a, b) => a.port - b.port)
  const certificates = certs.flatMap(([path, lines]): Certificate[] => {
    const value = (key: string) => lines.find((l) => l.startsWith(`${key}=`))?.slice(key.length + 1).trim() ?? ''
    const common = (s: string) => /CN\s*=\s*([^,/]+)/.exec(s)?.[1]?.trim() ?? ''
    const until = Date.parse(value('notAfter'))
    if (!until) return []
    const names = [...lines.join(' ').matchAll(/(?:DNS|IP Address):([^\s,]+)/g)].map((m) => m[1]!)
    const issuer = value('issuer')
    return [{
      path, names: names.length ? names : [common(value('subject')) || path], until, from: Date.parse(value('notBefore')) || 0,
      by: issuer === value('subject') ? say('https.itself') : (/O\s*=\s*"?([^,/"]+)/.exec(issuer)?.[1]?.trim() ?? (common(issuer) || say('https.somebodyUnknown'))), certbot: /^\/etc\/letsencrypt\/live\/([^/]+)\//.exec(path)?.[1] ?? null,
    }]
  }).sort((a, b) => a.until - b.until)
  return { name, addresses, certificates, hidden: parts.has('hidden'), ports: (parts.get('ports') ?? []).map(Number).filter(Boolean), canRenew: (parts.get('tools') ?? []).includes('certbot') }
}

/** The next port for an address: first the one that needs no number, then those that look like it. */
export function freePort(https: Https): number {
  const used = new Set([...https.addresses.map((a) => a.port), ...https.ports])
  return [443, 8443, 10_000, ...Array.from({ length: 90 }, (_, i) => 8444 + i)].find((p) => !used.has(p))!
}
export const daysLeft = (c: Pick<Certificate, 'until'>, now: number) => Math.floor((c.until - now) / 86_400_000)
