/** Checks and turns around the addresses a person types for the device. */

/** An address for the device that the user chose, instead of one from the router. */
export interface ByHand {
  /** With its size, such as "192.168.1.50/24". */
  address: string
  router: string
  dns: string[]
}

export interface TypedAddress { address: string; mask: string; router: string; dns: string }

function numberOf(text: string): number | null {
  const parts = text.split('.')
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p) || Number(p) > 255)) return null
  return parts.reduce((sum, p) => sum * 256 + Number(p), 0)
}

/** 24 becomes "255.255.255.0". */
export const maskOf = (size: number) => [0, 1, 2, 3].map((i) => 256 - 2 ** (8 - Math.min(8, Math.max(0, size - i * 8)))).join('.')

/** "255.255.255.0", "24" and "/24" all become 24. */
export function sizeOf(mask: string): number | null {
  const short = /^\/?(\d{1,2})$/.exec(mask.trim())
  if (short) return Number(short[1]) >= 1 && Number(short[1]) <= 32 ? Number(short[1]) : null
  for (let size = 1; size <= 32; size++) if (maskOf(size) === mask.trim()) return size
  return null
}

/** Gives back what to save, or a sentence about what is wrong. */
export function readAddress(typed: TypedAddress): ByHand | string {
  const [address, router] = [typed.address.trim(), typed.router.trim()]
  const [own, way, size] = [numberOf(address), numberOf(router), sizeOf(typed.mask)]
  if (own === null) return 'Type an IP address such as 192.168.1.50'
  if (size === null) return 'The subnet mask is not right. Most are 255.255.255.0'
  if (way === null) return 'Type the address of the router, such as 192.168.1.1'
  if (own === way) return 'The device needs another address than the router'
  const room = 2 ** (32 - size)
  const start = Math.floor(own / room) * room
  if (Math.floor(way / room) * room !== start) return `The router ${router} is not in the same network as ${address}`
  if (size < 31 && (own === start || own === start + room - 1)) return `${address} is kept for the network itself. Take one in between`
  const dns = typed.dns.split(/[\s,;]+/).filter(Boolean)
  const wrong = dns.find((d) => numberOf(d) === null)
  if (wrong) return `"${wrong}" is not the address of a DNS server`
  return { address: `${address}/${size}`, router, dns: dns.length ? dns : [router] }
}
