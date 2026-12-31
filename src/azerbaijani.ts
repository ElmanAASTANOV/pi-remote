/**
 * Dates and lists in Azerbaijani. Chrome and Android have no words for them, and would show "2026 M12 31, Thu". So the app
 * makes them itself, and they look the same everywhere: 31 dekabr 2026, cümə axşamı.
 */
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avqust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr']
const SHORT_MONTHS = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avq', 'sen', 'okt', 'noy', 'dek']
const DAYS = ['bazar', 'bazar ertəsi', 'çərşənbə axşamı', 'çərşənbə', 'cümə axşamı', 'cümə', 'şənbə']
const SHORT_DAYS = ['B.', 'B.e.', 'Ç.a.', 'Ç.', 'C.a.', 'C.', 'Ş.']

type Options = Intl.DateTimeFormatOptions
/** What the short words for a style stand for. */
const styles = ({ dateStyle, timeStyle, ...rest }: Options): Options => ({
  ...(dateStyle && { day: 'numeric', month: dateStyle === 'medium' ? 'short' : 'long', year: 'numeric' }),
  ...(dateStyle === 'full' && { weekday: 'long' }),
  ...(timeStyle && { hour: '2-digit', minute: '2-digit', ...(timeStyle !== 'short' && { second: '2-digit' }) }),
  ...rest,
})

export function azerbaijaniDates(given: Options): { format: (at: number | Date) => string } {
  const o = styles(given)
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: o.timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
  return {
    format(at) {
      const p = Object.fromEntries(parts.formatToParts(at).map((x) => [x.type, x.value])) as Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', string>
      const month = +p.month - 1, weekday = new Date(Date.UTC(+p.year, month, +p.day)).getUTCDay()
      const inWords = o.month === 'long' || o.month === 'short'
      const date = [o.day && (o.day === '2-digit' || !inWords ? p.day : String(+p.day)), o.month && (inWords ? (o.month === 'long' ? MONTHS : SHORT_MONTHS)[month] : p.month), o.year && p.year].filter(Boolean).join(inWords ? ' ' : '.')
      const day = o.weekday && (o.weekday === 'long' ? DAYS[weekday]! : o.weekday === 'short' ? SHORT_DAYS[weekday]! : SHORT_DAYS[weekday]![0]!)
      const time = [o.hour && p.hour, o.minute && p.minute, o.second && p.second].filter(Boolean).join(':')
      const words = [[date, day].filter(Boolean).join(', '), time].filter(Boolean).join(' ')
      // Without a number in front it stands alone, as a title does.
      return words[0]!.toLocaleUpperCase('az') + words.slice(1)
    },
  }
}

/** "a", "a və b", "a, b və c" */
export const azerbaijaniList = (words: string[], last: 'və' | 'və ya') => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} ${last} ${words.at(-1)}`)
