import { say } from '../language'
import type { Device, SshError } from '../backend'
import { SYSTEM, isMac } from '../system'

/** What went wrong and what to do about it. The raw ssh text stays available below it. */
export function explain(error: SshError, device: Device): { title: string; advice: string; known: boolean } {
  const text = words(error, device)
  return text ? { ...text, known: true } : { title: say('errors.connectionFailed'), advice: say('errors.textFromSshBelow'), known: false }
}

function words(error: SshError, device: Device): { title: string; advice: string } | null {
  const { target, user, port } = device
  const login = `${port ? `-p ${port} ` : ''}${user ? `${user}@` : ''}${target}`
  switch (error.kind) {
    case 'hostKeyChanged':
      return {
        title: say('errors.notDeviceTrustedBefore'),
        advice: say('errors.hostKeyHasChanged', { value: port ? `[${target}]:${port}` : target }),
      }
    case 'hostKeyUnknown':
      return { title: say('errors.haveNotTrustedDevice'), advice: say('errors.tryAgainSeeKey') }
    case 'auth':
      return {
        title: say('errors.deviceRefusedSshKey'),
        advice: say('errors.doesNotOfferSign'),
      }
    case 'needsLogin':
      return {
        title: say('errors.deviceWantsPassword'),
        advice: SYSTEM === 'windows' ? say('errors.setUpKeyWindows') : say('errors.copyKey', { login }),
      }
    case 'wrongPassword':
      return { title: say('errors.deviceDidNotTake'), advice: say('errors.checkUserNameThen') }
    case 'notFound':
      return { title: say('errors.noDeviceCalled', { target }), advice: say('errors.checkNameOrUse') }
    case 'unreachable':
      return {
        title: say('errors.doesntAnswer', { target }),
        // macOS says the same when it keeps an app out of the local network.
        advice: isMac && error.message.includes('No route to host')
          ? say('errors.checkSameNetworkMac')
          : say('errors.checkSameNetworkHas'),
      }
    case 'dropped':
      return { title: say('errors.deviceClosedConnection'), advice: say('errors.mayBeStartingUp') }
    default:
      return null
  }
}
