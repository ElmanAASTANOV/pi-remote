import type { Device, SshError } from '../backend'
import { COMPUTER, SYSTEM, isMac } from '../system'

/** What went wrong and what to do about it. The raw ssh text stays available below it. */
export function explain(error: SshError, device: Device): { title: string; advice: string; known: boolean } {
  const text = words(error, device)
  return text ? { ...text, known: true } : { title: 'The connection failed', advice: 'The text from ssh below may say why.', known: false }
}

function words(error: SshError, device: Device): { title: string; advice: string } | null {
  const { target, user, port } = device
  const login = `${port ? `-p ${port} ` : ''}${user ? `${user}@` : ''}${target}`
  switch (error.kind) {
    case 'hostKeyChanged':
      return {
        title: 'This is not the device you trusted before',
        advice: `Its host key has changed. If you reinstalled the device, remove the old key with "ssh-keygen -R ${port ? `[${target}]:${port}` : target}" and connect again. If you didn't, someone may be posing as it.`,
      }
    case 'hostKeyUnknown':
      return { title: 'You have not trusted this device yet', advice: 'Try again to see its key.' }
    case 'auth':
      return {
        title: 'The device refused your SSH key',
        advice: 'It does not offer to sign in with a password. Check the user name, and that your key is in ~/.ssh/authorized_keys on the device.',
      }
    case 'needsLogin':
      return {
        title: 'The device wants a password',
        advice: `Try again to type it. To go without one, ${SYSTEM === 'windows' ? 'set up a key in Settings, SSH, once you are in.' : `copy your SSH key to the device once with "ssh-copy-id ${login}" in Terminal.`}`,
      }
    case 'wrongPassword':
      return { title: 'The device did not take this password', advice: 'Check it and the user name, then try again.' }
    case 'notFound':
      return { title: `No device called ${target}`, advice: 'Check the name, or use its IP address.' }
    case 'unreachable':
      return {
        title: `${target} doesn't answer`,
        // macOS says the same when it keeps an app out of the local network.
        advice: isMac && error.message.includes('No route to host')
          ? 'Check that it is on and in the same network. Your Mac may also be keeping this app out of your network: allow Pi Remote under System Settings, Privacy & Security, Local Network. If you started it from another app, such as Terminal or an editor, allow that one.'
          : 'Check that it is on, on the same network, and has SSH turned on.',
      }
    case 'dropped':
      return { title: 'The device closed the connection', advice: `It may be starting up, or blocking this ${COMPUTER} after many tries. Wait a minute and try again.` }
    default:
      return null
  }
}
