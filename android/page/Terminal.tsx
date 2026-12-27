/** Shells on the device, and the keys that a phone's keyboard lacks. */
import '@xterm/xterm/css/xterm.css'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal as Xterm } from '@xterm/xterm'
import { useEffect, useLayoutEffect, useRef, useState, type SyntheticEvent } from 'react'
import { create } from 'zustand'
import { backend, toSshError, type Shell as Line } from '../../src/backend'
import { tell, useApp } from '../../src/store'
import { Icon } from '../../src/ui/icons'
import { pasted } from './phone'
import { buzz, copy, Empty, IconButton, showActions } from './parts'

interface Tab { id: number; as: string | null }
interface Shells { all: Tab[]; shown: number | null; ctrl: boolean; alt: boolean; font: number }
const FONT = 'phone-terminal-font'
export const useShells = create<Shells>(() => ({ all: [], shown: null, ctrl: false, alt: false, font: Number(localStorage.getItem(FONT)) || 13 }))
const { getState: get, setState: set } = useShells
const terms = new Map<number, { xterm: Xterm; send: (text: string) => void }>()
useApp.subscribe((now, before) => now.device !== before.device && set({ all: [], shown: null }))

let next = 1
export const addShell = (as: string | null = useApp.getState().as) => set((s) => ({ all: [...s.all, { id: next, as }], shown: next++ }))
const closeShell = (id: number) => set((s) => {
  const at = s.all.findIndex((t) => t.id === id)
  const all = s.all.filter((t) => t.id !== id)
  return { all, shown: s.shown === id ? (all[Math.min(at, all.length - 1)]?.id ?? null) : s.shown }
})
const setFont = (font: number) => { localStorage.setItem(FONT, String(font)); set({ font }) }

/** What the sticky keys make of a typed letter. They count for one key. */
function held(text: string): string {
  const { ctrl, alt } = get()
  if (!ctrl && !alt) return text
  set({ ctrl: false, alt: false })
  const code = text.toUpperCase().charCodeAt(0)
  const out = ctrl && text.length === 1 && code >= 64 && code < 96 ? String.fromCharCode(code - 64) : text
  return alt ? `\x1b${out}` : out
}
/** For buttons that must not take the keyboard away. */
const keepKeyboard = { onPointerDown: (e: SyntheticEvent) => e.preventDefault(), onMouseDown: (e: SyntheticEvent) => e.preventDefault() }
/** Goes the same way as typed text. */
const press = (text: string) => { buzz(6); const t = terms.get(get().shown!); t?.send(text) }

export function TerminalPage({ active }: { active: boolean }) {
  const { all, shown } = useShells()
  const user = useApp((s) => s.info?.user)
  useEffect(() => { if (active && !get().all.length) addShell() }, [active])
  // The keyboard comes only with a tap on the shell. If it is there already, it goes along to another shell.
  useLayoutEffect(() => {
    const typing = document.activeElement as HTMLElement | null
    if (!typing?.closest('.shell')) return
    if (active) terms.get(shown!)?.xterm.focus()
    else typing.blur()
  }, [active, shown])
  const more = () => showActions({ title: 'Terminal', items: [
    { label: 'Copy what is marked', icon: 'copy', run: () => { const text = terms.get(shown!)?.xterm.getSelection(); text ? copy(text) : tell({ text: 'Nothing is marked. Double-tap a word first.' }) } },
    { label: 'Copy all of the screen', icon: 'log', run: () => { const x = terms.get(shown!)?.xterm; if (!x) return; x.selectAll(); copy(x.getSelection().trimEnd()); x.clearSelection() } },
    { label: 'Paste', icon: 'paste', run: () => void pasted().then((t) => terms.get(shown!)?.xterm.paste(t), () => tell({ bad: true, text: 'The phone did not let the app paste.' })) },
    null,
    { label: 'Larger text', icon: 'plus', disabled: get().font >= 22, run: () => setFont(get().font + 1) },
    { label: 'Smaller text', icon: 'list', disabled: get().font <= 9, run: () => setFont(get().font - 1) },
    { label: 'New shell as root', icon: 'key', run: () => addShell('root') },
  ] })
  return (
    <div className="terminal">
      <header className="shell-bar">
        <div role="tablist" aria-label="Shells" {...keepKeyboard}>
          {all.map((t, i) => (
            <span key={t.id} className={t.id === shown ? 'shell-tab on' : 'shell-tab'}>
              <button role="tab" aria-selected={t.id === shown} onClick={() => set({ shown: t.id })}><i className={(t.as ?? user) === 'root' ? 'root' : ''} />{t.as ?? user} {i + 1}</button>
              {t.id === shown && <button aria-label="Close this shell" onClick={() => closeShell(t.id)}><Icon name="close" size={16} /></button>}
            </span>
          ))}
        </div>
        <IconButton icon="plus" label="New shell" onClick={() => addShell()} />
        <IconButton icon="dots" label="More" onClick={more} />
      </header>
      {all.map((t) => <Shell key={t.id} tab={t} shown={t.id === shown} />)}
      {!all.length && <Empty icon="keyboard" title="No shell is open"><button className="strong" onClick={() => addShell()}>Open a shell</button></Empty>}
      {!!all.length && <Keys />}
    </div>
  )
}

const ARROWS = { '←': 'D', '↓': 'B', '↑': 'A', '→': 'C' }
/** Stays above the keyboard. A tap must not take the keyboard away, so none of these takes the focus. */
function Keys() {
  const { ctrl, alt } = useShells()
  const arrow = (letter: string) => press(terms.get(get().shown!)?.xterm.modes.applicationCursorKeysMode ? `\x1bO${letter}` : `\x1b[${letter}`)
  return (
    <div className="keys-row" role="toolbar" aria-label="More keys" {...keepKeyboard}>
      <button onClick={() => press('\x1b')}>Esc</button>
      <button onClick={() => press('\t')}>Tab</button>
      <button aria-pressed={ctrl} onClick={() => { buzz(6); set({ ctrl: !ctrl }) }}>Ctrl</button>
      <button aria-pressed={alt} onClick={() => { buzz(6); set({ alt: !alt }) }}>Alt</button>
      {Object.entries(ARROWS).map(([sign, letter]) => <button key={sign} aria-label={{ A: 'Up', B: 'Down', C: 'Right', D: 'Left' }[letter]} onClick={() => arrow(letter)}>{sign}</button>)}
      <button onClick={() => press('\x03')}>^C</button>
      {['/', '-', '|', '~', '*', '$', '&', '"', "'"].map((k) => <button key={k} onClick={() => press(k)}>{k}</button>)}
      <button onClick={() => press('\x1b[H')}>Home</button><button onClick={() => press('\x1b[F')}>End</button>
      <button onClick={() => press('\x1b[5~')}>PgUp</button><button onClick={() => press('\x1b[6~')}>PgDn</button>
    </div>
  )
}

function Shell({ tab: { id, as }, shown }: { tab: Tab; shown: boolean }) {
  const place = useRef<HTMLDivElement>(null)
  const term = useRef<Xterm>(null)
  const [opening, setOpening] = useState(true)

  useEffect(() => {
    const device = useApp.getState().device!.id
    const xterm = new Xterm({
      fontFamily: '"Roboto Mono", "Droid Sans Mono", ui-monospace, Menlo, monospace', fontSize: get().font, lineHeight: 1.18, cursorBlink: true, scrollback: 4000,
      theme: { background: '#101a21', foreground: '#dfe7ec', cursor: '#f2a65a', selectionBackground: '#3b5568' },
    })
    const fit = new FitAddon()
    xterm.loadAddon(fit)
    xterm.open(place.current!)
    // No guesses or capitals from the phone's keyboard in here.
    for (const [k, v] of Object.entries({ autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false' })) xterm.textarea?.setAttribute(k, v)
    fit.fit()
    term.current = xterm

    let gone = false
    let line: Line | null = null
    let starting = false
    let early = ''
    async function start() {
      starting = true
      setOpening(true)
      let ended = false
      const end = (text: string) => {
        ended = true
        line = null
        if (gone) return
        setOpening(false)
        xterm.write(`\r\n\x1b[2m${text} Press Enter to start a new shell.\x1b[0m\r\n`)
      }
      try {
        const next = await backend.openShell({ id: device, as }, xterm.cols, xterm.rows, (d) => { if (!gone) setOpening(false); xterm.write(d) }, () => end('The shell ended.'))
        if (gone) next.close()
        else if (!ended) {
          line = next
          line.resize(xterm.cols, xterm.rows)
          if (early) line.write(early)
          early = ''
        }
      } catch (e) {
        end(toSshError(e).message)
      }
      starting = false
    }
    const send = (data: string) => {
      const text = held(data)
      if (line) line.write(text)
      else if (starting) early += text
      else if (text === '\r') void start()
    }
    xterm.onData(send)
    xterm.onResize(({ cols, rows }) => line?.resize(cols, rows))
    const watcher = new ResizeObserver(([entry]) => { if (entry!.contentRect.width > 0) fit.fit() })
    watcher.observe(place.current!)
    const font = useShells.subscribe((s, before) => {
      if (s.font === before.font) return
      xterm.options.fontSize = s.font
      if (place.current!.clientWidth > 0) fit.fit()
    })
    terms.set(id, { xterm, send })
    void start()
    return () => {
      gone = true
      terms.delete(id)
      watcher.disconnect()
      font()
      line?.close()
      xterm.dispose()
    }
  }, [as, id])

  return (
    <div className="shell" hidden={!shown} role="tabpanel">
      {opening && <p className="shell-wait"><i className="spinner" /> Opening a shell…</p>}
      <div ref={place} onClick={() => term.current?.focus()} />
    </div>
  )
}
