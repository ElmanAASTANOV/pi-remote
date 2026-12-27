import { expect, test } from 'vitest'
import { daysLeft, freePort, readHttps } from './https'

const TEXT = `@tailscale
{"BackendState":"Running","Self":{"DNSName":"pi.tail1234.ts.net."}}
@serve
{ "TCP": {"443": {"HTTPS": true}},
  "Web": {"pi.tail1234.ts.net:8443": {"Handlers": {"/": {"Path": "/srv"}}}, "pi.tail1234.ts.net:443": {"Handlers": {"/": {"Proxy": "http://127.0.0.1:3000"}}}},
  "AllowFunnel": {"pi.tail1234.ts.net:443": true} }
@ports
22
10000
3000
@tools
certbot
openssl
@hidden
/etc/letsencrypt
@cert /etc/letsencrypt/live/example.org/fullchain.pem
subject=CN = example.org
issuer=C = US, O = Let's Encrypt, CN = R11
notAfter=Jan 20 10:00:00 2027 GMT
notBefore=Oct 22 10:00:00 2026 GMT
X509v3 Subject Alternative Name: 
    DNS:example.org, DNS:www.example.org
@cert /etc/nginx/own.pem
subject=CN=attic
issuer=CN=attic
notAfter=Dec 28 09:00:00 2026 GMT
notBefore=Dec 28 09:00:00 2025 GMT
@cert /etc/nginx/broken.pem
`

test('reads safe addresses and certificates', () => {
  const h = readHttps(TEXT)
  expect(h).toMatchObject({ name: 'pi.tail1234.ts.net', hidden: true, canRenew: true })
  expect(h.addresses).toEqual([{ port: 443, to: 3000, url: 'https://pi.tail1234.ts.net', open: true }, { port: 8443, to: null, url: 'https://pi.tail1234.ts.net:8443', open: false }])
  expect(h.certificates.map((c) => [c.names, c.by, c.certbot, daysLeft(c, Date.parse('2026-12-27T10:00:00Z'))])).toEqual([[['attic'], 'itself', null, 0], [['example.org', 'www.example.org'], "Let's Encrypt", 'example.org', 24]])
  expect([freePort(h), freePort({ ...h, ports: [] }), freePort({ ...h, addresses: [], ports: [443] })]).toEqual([8444, 10_000, 8443])
})

test('says nothing of Tailscale where there is none', () => {
  expect(readHttps('@tailscale\n@tools\nopenssl\n')).toEqual({ name: null, addresses: [], certificates: [], hidden: false, ports: [], canRenew: false })
  expect(readHttps('@tailscale\n{"BackendState":"NeedsLogin","Self":{"DNSName":""}}\n@serve\n{}\n').name).toBeNull()
})
