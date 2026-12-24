import type { Device, SshError } from '../backend'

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
        advice: `Copy your key to it once with "ssh-copy-id ${login}" in Terminal, and check the user name.`,
      }
    case 'notFound':
      return { title: `No device called ${target}`, advice: 'Check the name, or use its IP address.' }
    case 'unreachable':
      return { title: `${target} doesn't answer`, advice: 'Check that it is on, on the same network, and has SSH turned on.' }
    case 'dropped':
      return { title: 'The device closed the connection', advice: 'It may be starting up, or blocking this Mac after many tries. Wait a minute and try again.' }
    default:
      return null
  }
}
