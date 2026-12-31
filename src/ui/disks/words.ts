import { say } from '../../language'
import { healthOf, warningsOf, type useDisks } from '../../disks'
import { whole } from '../../format'
import type { DiskDetails, FileSystem } from '../../probe/disks'

/** What a new disk is for, in the words of its owner. The file system follows from that. */
export const WAYS: Record<FileSystem, { name: string; text: string }> = {
  ext4: { name: say('setUp.staysHere'), text: say('setUp.staysHereText') },
  exfat: { name: say('setUp.travels'), text: say('setUp.travelsText') },
  vfat: { name: say('setUp.travels'), text: say('setUp.travelsOldText') },
}

/** How a disk is, in words, for both apps. `offer` is what somebody can do to learn more. */
export function healthWords(d: DiskDetails, { facts, health: all, healthLocked, asking }: Pick<ReturnType<typeof useDisks.getState>, 'facts' | 'health' | 'healthLocked' | 'asking'>) {
  const { mood, heat, hot, health } = healthOf(d, all)
  // Memory cards don't speak SMART.
  const speaks = d.kind !== 'card'
  const worn = health?.worn ?? d.worn?.part ?? null
  const state = mood === 'failing' ? say('health.stateFailing') : mood === 'aging' ? say('health.stateAging') : mood === 'good' ? say('health.stateGood') : null
  const why = !speaks ? say('health.cardDoesNotTell') : health?.asleep ? say('health.sleeps') : health ? say('health.doesNotTell')
    : facts && !facts.canAsk ? say('health.needsProgram') : healthLocked ? say('health.needsPassword') : asking ? say('health.asking') : say('health.doesNotTell')
  const numbers: [string, string, boolean?][] = [
    ...(heat !== null ? [[say('health.temperature'), `${Math.round(heat)} °C`, hot] as [string, string, boolean]] : []),
    ...(health?.hours ? [[say('health.running'), health.hours < 48 ? say('health.hours', { n: health.hours }) : say('health.days', { n: Math.round(health.hours / 24) })] as [string, string]] : []),
    ...(worn !== null ? [[say('health.lifeUsed'), say('health.upTo', { percent: whole(worn * 100) })] as [string, string]] : []),
    ...(health?.bad ? [[say('health.badPlaces'), String(health.bad), true] as [string, string, boolean]] : []),
  ]
  const offer = !speaks || !facts || asking ? null : !facts.canAsk ? 'install' as const : health ? 'again' as const : 'check' as const
  return { mood, title: state ?? say('health.health'), text: state ? say('health.whatItSays') : why, warnings: warningsOf(d, all), numbers, offer }
}
