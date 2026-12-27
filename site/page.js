// The picture at the top turns into the app itself. Without this script, the same links open it in a tab of its own.
const screen = document.getElementById('screen')
let frame = null

/** The app needs a wide window. On a smaller page it is drawn at that width and made to fit. */
function fit() {
  if (!frame) return
  const width = Math.max(screen.clientWidth, 1200)
  const scale = screen.clientWidth / width
  frame.style.width = `${width}px`
  frame.style.height = `${screen.clientHeight / scale}px`
  frame.style.transform = `scale(${scale})`
  screen.style.setProperty('--scale', scale)
}

for (const link of document.querySelectorAll('[data-demo]')) {
  link.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return
    e.preventDefault()
    frame?.remove()
    frame = document.createElement('iframe')
    frame.title = 'Pi Remote with a made-up Pi'
    frame.allow = 'clipboard-write'
    frame.src = `${link.href}&macbuttons` // this page draws the window's buttons over the frame
    screen.classList.add('live')
    screen.querySelector('.start')?.remove()
    screen.querySelector('picture').after(frame)
    fit()
    frame.addEventListener('load', () => frame.contentWindow.focus())
    screen.scrollIntoView({ block: 'center' })
  })
}
new ResizeObserver(fit).observe(screen)

for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', async () => {
    await navigator.clipboard.writeText(button.previousElementSibling.textContent)
    button.textContent = 'Copied'
    setTimeout(() => (button.textContent = 'Copy'), 1400)
  })
}

/** The system of the visitor, if the app has a version for it. An iPhone or a Chromebook gets none. */
function systemHere() {
  const agent = navigator.userAgent
  if (/CrOS/.test(agent)) return null
  if (/Android/.test(agent)) return 'android'
  if (/iPhone|iPad|Mobile/.test(agent)) return null
  if (/Windows/.test(agent)) return 'windows'
  if (/Macintosh/.test(agent)) return navigator.maxTouchPoints > 1 ? null : 'mac' // an iPad says it is a Mac
  return /Linux|X11/.test(agent) ? 'linux' : null
}

// Without this script, the buttons lead to the list of all downloads.
const system = systemHere()
if (system) {
  document.getElementById(system).checked = true
  const name = { mac: 'Mac', linux: 'Linux', windows: 'Windows', android: 'Android' }[system]
  for (const button of document.querySelectorAll('[data-download]')) {
    button.textContent = `Download for ${name}`
    // Linux has two files to choose from, so its button stays a link to them.
    if (system !== 'linux') button.href = document.querySelector(`.get.for-${system} a`).href
  }
  document.getElementById('fits').textContent = { mac: '6 MB, for Macs with an Apple chip.', linux: 'For 64-bit Intel or AMD chips.', windows: '3 MB, for Windows 10 or 11 on Intel or AMD.', android: '12 MB, for Android 10 or newer on a 64-bit ARM chip.' }[system]
  document.getElementById('others').hidden = false
}
