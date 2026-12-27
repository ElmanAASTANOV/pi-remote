/** The files of a release that the app updates itself from, and the names under which it looks for them. */
export const BUILDS = {
  'Pi-Remote.app.tar.gz': ['darwin-aarch64'],
  'Pi-Remote.AppImage': ['linux-x86_64-appimage', 'linux-x86_64'],
  'Pi-Remote.deb': ['linux-x86_64-deb'],
  'Pi-Remote-Setup.exe': ['windows-x86_64-nsis', 'windows-x86_64'],
}

export function stop(why) {
  console.error(why)
  process.exit(1)
}

/** The three numbers of "1.2.3" or "v1.2.3". */
export const numbers = (version) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number)
export const isNewer = (a, b) => {
  const at = a.findIndex((n, i) => n !== b[i])
  return at >= 0 && a[at] > b[at]
}
