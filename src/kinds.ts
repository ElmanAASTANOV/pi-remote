/** What a file is, worked out on this Mac from its name alone. The device is never asked to look inside. */
import { say } from './language'
import type { Entry } from './backend'
import { opensAs } from './files'

/** What an icon shows. */
export type Drawing = 'folder' | 'picture' | 'film' | 'sound' | 'archive' | 'code' | 'text' | 'settings' | 'pdf' | 'program' | 'image' | 'data' | 'web' | 'key' | 'plain'
export interface Kind {
  drawing: Drawing
  /** For one file, such as "JPG picture". */
  name: string
  /** For a group of them, such as "Pictures". */
  group: string
  /** The letters on the icon. */
  tag: string | null
}

const KINDS = {
  picture: { one: 'kinds.endPicture', all: say('kinds.pictures'), ends: 'jpg jpeg png gif webp svg heic heif avif bmp ico tif tiff raw dng cr2 nef' },
  film: { one: 'kinds.endFilm', all: say('kinds.films'), ends: 'mp4 mkv mov avi webm m4v mpg mpeg h264 h265 ts' },
  sound: { one: 'kinds.endSound', all: say('kinds.musicSounds'), ends: 'mp3 flac wav ogg m4a aac opus aiff mid' },
  archive: { one: 'kinds.endArchive', all: say('kinds.archives'), ends: 'zip gz tgz xz bz2 7z rar tar zst deb rpm whl jar' },
  code: { one: 'kinds.endCode', all: say('kinds.code'), ends: 'py js ts tsx jsx mjs cjs rs c h cpp hpp cc go java kt rb php pl lua swift sh bash zsh fish ino sql vue svelte' },
  web: { one: 'kinds.endWeb', all: say('kinds.webPages'), ends: 'html htm css scss xhtml' },
  text: { one: 'kinds.endText', all: say('kinds.texts'), ends: 'txt md log rst rtf doc docx odt csv tsv tex' },
  settings: { one: 'kinds.endSettings', all: say('kinds.settingsFiles'), ends: 'conf cfg ini toml yaml yml json jsonc xml env service timer socket mount rules list properties plist lock' },
  pdf: { one: 'kinds.endPdf', all: say('kinds.pdfDocuments'), ends: 'pdf epub' },
  program: { one: 'kinds.endProgram', all: say('kinds.programs'), ends: 'bin so appimage elf run out ko' },
  image: { one: 'kinds.endImage', all: say('kinds.diskImages'), ends: 'img iso dmg qcow2 vdi vmdk' },
  data: { one: 'kinds.endData', all: say('kinds.data'), ends: 'db sqlite sqlite3 dat bak parquet mdb dump' },
  key: { one: 'kinds.endKey', all: say('kinds.keysCertificates'), ends: 'pem key crt cer pub gpg asc p12 pfx' },
} as const satisfies Record<Exclude<Drawing, 'folder' | 'plain'>, { /** For "JPG picture". */ one: string; all: string; ends: string }>
const BY_END = new Map<string, Exclude<Drawing, 'folder' | 'plain'>>()
for (const [drawing, { ends }] of Object.entries(KINDS)) for (const end of ends.split(' ')) BY_END.set(end, drawing as Exclude<Drawing, 'folder' | 'plain'>)
/** Files that Linux names without an ending. */
const BY_NAME: Record<string, 'code' | 'text' | 'settings' | 'key'> = {
  makefile: 'code', dockerfile: 'code', readme: 'text', license: 'text', changelog: 'text', hostname: 'settings', hosts: 'settings', fstab: 'settings', passwd: 'settings', group: 'settings',
  '.bashrc': 'settings', '.profile': 'settings', '.bash_logout': 'settings', '.gitconfig': 'settings', '.gitignore': 'settings', '.bash_history': 'text', authorized_keys: 'key', known_hosts: 'key', syslog: 'text', messages: 'text',
}
const ALONE = { code: say('kinds.oneCode'), text: say('kinds.oneText'), settings: say('kinds.oneSettings'), key: say('kinds.oneKey') }

export const endOf = (name: string) => {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

const FOLDER: Kind = { drawing: 'folder', name: say('kinds.folder'), group: say('kinds.folders'), tag: null }

export function kindOfName(name: string, mode = '644'): Kind {
  const end = endOf(name)
  const drawing = BY_END.get(end)
  if (drawing) return { drawing, name: say(KINDS[drawing].one, { end: end.toUpperCase() }), group: KINDS[drawing].all, tag: end.length < 6 ? end.toUpperCase() : null }
  const alone = BY_NAME[name.toLowerCase()]
  if (alone) return { drawing: alone, name: ALONE[alone], group: KINDS[alone].all, tag: null }
  if (!end && parseInt(mode, 8) & 0o111) return { drawing: 'program', name: say('kinds.program'), group: say('kinds.programs'), tag: null }
  return { drawing: 'plain', name: say('kinds.file'), group: say('kinds.otherFiles'), tag: end && end.length < 5 && /^[a-z0-9]+$/.test(end) ? end.toUpperCase() : null }
}

export function kindOf(e: Pick<Entry, 'name' | 'kind' | 'targetKind' | 'mode'>): Kind {
  const goes = opensAs(e)
  if (goes === 'folder') return e.kind === 'link' ? { ...FOLDER, name: say('kinds.linkFolder') } : FOLDER
  if (goes === null) return { drawing: 'plain', name: say('kinds.linkNothing'), group: say('kinds.otherFiles'), tag: null }
  if (goes === 'other') return { drawing: 'plain', name: say('kinds.specialFile'), group: say('kinds.otherFiles'), tag: null }
  // A link always says rwx for all, so its mode tells nothing about the file.
  const kind = kindOfName(e.name, e.kind === 'link' ? undefined : e.mode)
  return e.kind === 'link' ? { ...kind, name: kind.drawing === 'plain' ? say('kinds.linkToFile') : say('kinds.linkTo', { name: kind.name }) } : kind
}

/** What the preview can show, and the type it needs to say. */
const SHOWS: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', heic: 'image/heic', heif: 'image/heif', avif: 'image/avif',
  bmp: 'image/bmp', ico: 'image/x-icon', tif: 'image/tiff', tiff: 'image/tiff', pdf: 'application/pdf',
}
export const pictureType = (name: string): string | null => SHOWS[endOf(name)] ?? null
