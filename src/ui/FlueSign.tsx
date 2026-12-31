import { rich, say } from '../language'
import { useFlue } from '../flue'
import { showInStore, useUpdateOf } from '../shop'
import { Icon } from './icons'

/** A pipe that leads up and out, which is what a flue is. */
export const FlueSign = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M7 27v-6a6 6 0 0 1 6-6h6a6 6 0 0 0 6-6V5" /><path d="M7 27v-4M16 27v-12M25 27v-6a6 6 0 0 0-6-6" opacity=".55" /><path d="m21 8 4-4 4 4" />
  </svg>
)

/** Stays until the new version is on the device, wherever Flue shows up. */
export function FlueUpdate() {
  const { flue, doing } = useFlue()
  const newer = useUpdateOf('flue')
  if (!flue?.version || !newer) return null
  if (doing) return <p className="sm-strip fl-new" role="status"><span className="spinner" /><span>{doing.step}…</span></p>
  return <p className="sm-strip fl-new"><Icon name="download" size={16} /><span>{rich('flueSign.flueHereDeviceHas', { version: newer.version, version2: flue.version })}</span><button onClick={() => showInStore('flue')}>{say('flueSign.showStore')}</button></p>
}
