import { Icon } from '../icons'

/** A window with a page in it: a website that is just files. */
export const SiteTile = ({ size }: { size: number }) => (
  <span className="fl-website" style={{ width: size, height: size }}>
    <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2.500" y="4" width="19" height="16" rx="3" /><path d="M2.500 9h19M5.700 6.500h.01M8.500 6.500h.01M6.500 13h6M6.500 16h4M15.500 13h2v3h-2z" /></svg>
  </span>
)

/** What people type, in front of the wire. */
export const NameSign = ({ safe }: { safe: boolean }) => <span className={safe ? 'fl-sign safe' : 'fl-sign'}><Icon name={safe ? 'lock' : 'network'} size={17} /></span>

/** The way from an address to what it opens. Dots run faster the more goes on. */
export function Line({ much = 0, look = '' }: { much?: number; look?: '' | 'dead' }) {
  return (
    <span className={`fl-line ${look}`} aria-hidden="true">
      <svg viewBox="0 0 100 12" preserveAspectRatio="none"><path d="M0 6H100" />{much > 0 && !look && <path className="run" d="M0 6H100" pathLength={100} style={{ animationDuration: `${Math.max(0.9, 3.6 - Math.log2(1 + much))}s` }} />}</svg>
      <Icon name="chevron" size={13} />
    </span>
  )
}
