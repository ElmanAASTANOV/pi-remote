/** What is new in a version: as a page on GitHub, with a heading and titles, and as plain lines for the app. */

/** In this order. A release has only those that have something below them. */
const TITLES = ['Added', 'Changed', 'Fixed', 'Removed', 'Security']

/** The changes below each title. Those below another title, or below none, stand under ''. GitHub can write notes too, and of those only the names of the changes count. */
function read(text) {
  const all = new Map(['', ...TITLES].map((t) => [t, []]))
  let title = ''
  for (const line of text.replaceAll('\r', '').split('\n')) {
    const heading = /^\s*#{1,6}\s+(.*?)\s*$/.exec(line)?.[1].toLowerCase()
    if (heading !== undefined) { title = TITLES.find((t) => t.toLowerCase() === heading) ?? ''; continue }
    if (/^\s*(<!--|\*\*Full Changelog\*\*)/.test(line)) continue
    const change = line.replace(/^\s*[-*]\s+/, '').replace(/ by @\S+ in https:\S+$/, '').trim()
    if (change) all.get(title).push(change)
  }
  return [...all].filter(([, changes]) => changes.length)
}

export const isEmpty = (text) => !read(text).length
export const forGitHub = (text, version) => [`# Pi Remote ${version}`, ...read(text).map(([title, changes]) => [...(title ? [`## ${title}`] : []), ...changes.map((c) => `- ${c}`)].join('\n'))].join('\n\n') + '\n'
/** The app shows each line as a change of its own, and knows no titles. So the line says it, unless something is new. */
export const forApp = (text) => read(text).flatMap(([title, changes]) => changes.map((c) => (title && title !== 'Added' ? `${title}: ${c}` : c))).join('\n')
