/** Shells on the device, and the keys that a phone's keyboard lacks. */
import '@xterm/xterm/css/xterm.css'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal as Xterm } from '@xterm/xterm'
import { useEffect, useLayoutEffect, useRef, useState, type SyntheticEvent } from 'react'
import { create } from 'zustand'
import { say } from '../../src/language'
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
  const more = () => showActions({ title: say('apps.terminal'), items: [
    { label: say('terminal.copyWhatMarked'), icon: 'copy', run: () => { const text = terms.get(shown!)?.xterm.getSelection(); text ? copy(text) : tell({ text: say('terminal.nothingMarkedDoubleTap') }) } },
    { label: say('terminal.copyAllScreen'), icon: 'log', run: () => { const x = terms.get(shown!)?.xterm; if (!x) return; x.selectAll(); copy(x.getSelection().trimEnd()); x.clearSelection() } },
    { label: say('clipboard.paste'), icon: 'paste', run: () => void pasted().then((t) => terms.get(shown!)?.xterm.paste(t), () => tell({ bad: true, text: say('terminal.phoneDidNotLet') })) },
    null,
    { label: say('terminal.largerText'), icon: 'plus', disabled: get().font >= 22, run: () => setFont(get().font + 1) },
    { label: say('terminal.smallerText'), icon: 'list', disabled: get().font <= 9, run: () => setFont(get().font - 1) },
    { label: say('homeMenus.newShellAsRoot'), icon: 'key', run: () => addShell('root') },
  ] })
  return (
    <div className="terminal">
      <header className="shell-bar">
        <div role="tablist" aria-label={say('terminal.shells')} {...keepKeyboard}>
          {all.map((t, i) => (
            <span key={t.id} className={t.id === shown ? 'shell-tab on' : 'shell-tab'}>
              <button role="tab" aria-selected={t.id === shown} onClick={() => set({ shown: t.id })}><i className={(t.as ?? user) === 'root' ? 'root' : ''} />{t.as ?? user} {i + 1}</button>
              {t.id === shown && <button aria-label={say('terminal.closeShell')} onClick={() => closeShell(t.id)}><Icon name="close" size={16} /></button>}
            </span>
          ))}
        </div>
        <IconButton icon="plus" label={say('homeMenus.newShell')} onClick={() => addShell()} />
        <IconButton icon="dots" label={say('files.more')} onClick={more} />
      </header>
      {all.map((t) => <Shell key={t.id} tab={t} shown={t.id === shown} />)}
      {!all.length && <Empty icon="keyboard" title={say('terminal.noShellOpen')}><button className="strong" onClick={() => addShell()}>{say('terminal.openShell')}</button></Empty>}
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
    <div className="keys-row" role="toolbar" aria-label={say('terminal.moreKeys')} {...keepKeyboard}>
      <button onClick={() => press('\x1b')}>{say('terminal.esc')}</button>
      <button onClick={() => press('\t')}>{say('terminal.tab')}</button>
      <button aria-pressed={ctrl} onClick={() => { buzz(6); set({ ctrl: !ctrl }) }}>{say('terminal.ctrl')}</button>
      <button aria-pressed={alt} onClick={() => { buzz(6); set({ alt: !alt }) }}>{say('terminal.alt')}</button>
      {Object.entries(ARROWS).map(([sign, letter]) => <button key={sign} aria-label={{ A: say('monitor.up'), B: say('terminal.down'), C: say('terminal.right'), D: say('terminal.left') }[letter]} onClick={() => arrow(letter)}>{sign}</button>)}
      <button onClick={() => press('\x03')}>^C</button>
      {['/', '-', '|', '~', '*', '$', '&', '"', "'"].map((k) => <button key={k} onClick={() => press(k)}>{k}</button>)}
      <button onClick={() => press('\x1b[H')}>{say('terminal.home')}</button><button onClick={() => press('\x1b[F')}>{say('terminal.end')}</button>
      <button onClick={() => press('\x1b[5~')}>{say('terminal.pgup')}</button><button onClick={() => press('\x1b[6~')}>{say('terminal.pgdn')}</button>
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
        xterm.write(`\r\n\x1b[2m${say('terminal.pressEnter', { text })}\x1b[0m\r\n`)
      }
      try {
        const next = await backend.openShell({ id: device, as }, xterm.cols, xterm.rows, (d) => { if (!gone) setOpening(false); xterm.write(d) }, () => end(say('terminal.shellEnded')))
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
      {opening && <p className="shell-wait"><i className="spinner" /> {say('terminal.openingShell')}</p>}
      <div ref={place} onClick={() => term.current?.focus()} />
    </div>
  )
}
