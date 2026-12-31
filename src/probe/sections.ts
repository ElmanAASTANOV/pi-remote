import { say } from '../language'
export interface Section {
  name: string
  /** What follows the name on the marker line, such as a file path or a user. */
  detail: string
  body: string
}

/** Splits what src-tauri/src/probe.sh sent back. The first line carries the marker for this run. */
export function splitSections(text: string): Section[] {
  const marker = text.slice(0, text.indexOf(' '))
  if (!marker.startsWith('==pi:')) throw new Error(say('sections.deviceSentSomethingApp'))
  const sections: Section[] = []
  let lines: string[] = []
  const close = () => {
    const last = sections.at(-1)
    if (last) last.body = lines.join('\n').trim()
    lines = []
  }
  for (const line of text.split('\n')) {
    if (line.startsWith(marker + ' ')) {
      close()
      const [name = '', ...detail] = line.slice(marker.length + 1).split(' ')
      sections.push({ name, detail: detail.join(' '), body: '' })
    } else {
      lines.push(line)
    }
  }
  close()
  return sections
}
