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

const copy = document.getElementById('copy')
copy.addEventListener('click', async () => {
  await navigator.clipboard.writeText(document.getElementById('command').textContent)
  copy.textContent = 'Copied'
  setTimeout(() => (copy.textContent = 'Copy'), 1400)
})
