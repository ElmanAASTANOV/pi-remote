// The page around the box, as src/box.ts sets it up in Pi Remote.
const call = (name, data) => window.__TAURI_INTERNALS__.invoke(name, data)
const note = (line) => call('note', { line })
const frame = document.createElement('iframe')
const http = /Android|Windows/.test(navigator.userAgent)
let hung = 0, last = performance.now()
setInterval(() => { const now = performance.now(); hung = Math.max(hung, now - last); last = now }, 20)
window.addEventListener('message', async ({ data, source, origin }) => {
  if (data.child) return note(data.child)
  if (source !== frame.contentWindow) return note('LEAK a message from somewhere else')
  if (data.line) await note(data.line)
  if (data.end) {
    await note(`the box has the origin ${origin}, and the page hung ${Math.round(hung)} ms while the box ran in a circle for 800`)
    if (location.pathname.length > 12) await note('LEAK the page around the box is another one now')
    setTimeout(() => call('done'), 500)
  }
})
;(async () => {
  // Otherwise nothing below would prove a thing.
  if ((await call('secret')) !== 'the device') return note('LEAK the test itself is broken')
  if (!(await call('open'))) frame.setAttribute('sandbox', 'allow-scripts allow-forms')
  // The Mac needs a moment to put up its second wall. Until then the box stays empty.
  await new Promise((done) => setTimeout(done, 1000))
  frame.src = `${http ? 'http://box.localhost' : 'box://localhost'}/bad/index.html`
  document.body.append(frame)
})()
