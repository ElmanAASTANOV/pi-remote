/** The desktop background: one of ours, or the user's own picture. The same for all devices. */
import { create } from 'zustand'
import { say } from './language'
import { backend } from './backend'

export const BUILT_IN = [
  { id: 'dusk', name: say('wallpaper.dusk') },
  { id: 'forest', name: say('wallpaper.forest') },
  { id: 'sea', name: say('wallpaper.sea') },
  { id: 'berry', name: say('wallpaper.berry') },
  { id: 'plain', name: say('wallpaper.plain') },
] as const

/** Those that show what the device does, see living.ts. Not in the list above, which the phone app shares. */
export const LIVING = [
  { id: 'volcano', name: say('wallpaper.volcano') },
  { id: 'harbour', name: say('wallpaper.harbour') },
  { id: 'station', name: say('wallpaper.spaceStation') },
  { id: 'motherboard', name: say('wallpaper.motherboard') },
  { id: 'baku', name: say('wallpaper.baku') },
  { id: 'munich', name: say('wallpaper.munich') },
  { id: 'park', name: say('wallpaper.olympicPark') },
  { id: 'wiesn', name: say('wallpaper.oktoberfest') },
] as const

export type LivingId = (typeof LIVING)[number]['id']
export type WallpaperId = (typeof BUILT_IN)[number]['id'] | LivingId | 'own'
export const isLiving = (id: string | null): id is LivingId => LIVING.some((w) => w.id === id)

const KEY = 'wallpaper'
const MAX_SIDE = 3200

export const useWallpaper = create<{ id: WallpaperId; ownUrl: string | null }>(() => ({ id: 'dusk', ownUrl: null }))

function showOwn(jpeg: BlobPart) {
  const old = useWallpaper.getState().ownUrl
  useWallpaper.setState({ ownUrl: URL.createObjectURL(new Blob([jpeg], { type: 'image/jpeg' })) })
  if (old) URL.revokeObjectURL(old)
}

export function chooseWallpaper(id: WallpaperId) {
  localStorage.setItem(KEY, id)
  useWallpaper.setState({ id })
}

export async function loadWallpaper() {
  const id = localStorage.getItem(KEY)
  const known = id === 'own' || isLiving(id) || BUILT_IN.some((w) => w.id === id)
  if (known) useWallpaper.setState({ id: id as WallpaperId })
  await backend.loadWallpaper().then(showOwn, () => id === 'own' && useWallpaper.setState({ id: 'dusk' }))
}

/** Makes a smaller JPEG copy, so a huge photo does not slow the desktop, and keeps that. The original stays as it is. */
export async function useOwnPicture(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const picture = new Image()
    picture.src = url
    await picture.decode().catch(() => Promise.reject(new Error(say('wallpaper.cantReadPictureTry'))))
    const scale = Math.min(1, MAX_SIDE / Math.max(picture.naturalWidth, picture.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(picture.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(picture.naturalHeight * scale))
    canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.88))
    if (!blob) throw new Error(say('wallpaper.pictureCantBeUsed'))
    const jpeg = new Uint8Array(await blob.arrayBuffer())
    await backend.saveWallpaper(jpeg)
    showOwn(jpeg)
    chooseWallpaper('own')
  } finally {
    URL.revokeObjectURL(url)
  }
}
