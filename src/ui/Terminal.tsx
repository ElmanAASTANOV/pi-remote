import { FitAddon } from '@xterm/addon-fit'
import { Terminal as Xterm } from '@xterm/xterm'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { say } from '../language'
import { backend, toSshError, type Shell as Line } from '../backend'
import { showMenu, useApp, type Win } from '../store'
import { useTextSize } from '../textSize'
import { addTab, closeTab, nameTab, showTab, stepTab, useTabs, type Tab } from '../tabs'
import { Icon } from './icons'
import { isMac, shortcut } from '../system'

const FONT = 13

/** A window with one or more shells, each in a tab. */
export function Terminal({ win, active }: { win: Win; active: boolean }) {
  const tabs = useTabs((s) => s[win.id])
  const user = useApp((s) => s.info!.user)
  useEffect(() => {
    if (!useTabs.getState()[win.id]) addTab(win.id, win.as)
  }, [win.id, win.as])
  if (!tabs) return null

  function onKey(e: KeyboardEvent) {
    const by = (e.ctrlKey && e.key === 'Tab') ? (e.shiftKey ? -1 : 1) : e.metaKey && e.shiftKey && (e.key === ']' || e.key === '}') ? 1 : e.metaKey && e.shiftKey && (e.key === '[' || e.key === '{') ? -1 : 0
    // Ctrl and a number mean something to the shell, so elsewhere it is Alt, as in other terminals.
    const number = (isMac ? e.metaKey : e.altKey && !e.ctrlKey) && !e.shiftKey && /^[1-9]$/.test(e.key) ? tabs!.all[Number(e.key) - 1] : undefined
    if (by) stepTab(win.id, by)
    else if (number) showTab(win.id, number.id)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <div className="shells" onKeyDownCapture={onKey}>
      <div className="tabs" role="tablist" aria-label={say('terminal.shells')}>
        {tabs.all.map((t, i) => (
          <div key={t.id} className={t.id === tabs.shown ? 'tab shown' : 'tab'}
            onContextMenu={(e) => showMenu(e, [{ label: say('terminal.newTab'), run: () => addTab(win.id, t.as) }, { label: say('terminal.closeTab'), run: () => closeTab(win.id, t.id) }])}>
            <button role="tab" aria-selected={t.id === tabs.shown} title={t.title || undefined} onClick={() => showTab(win.id, t.id)}>
              <span className={t.as === 'root' || (!t.as && user === 'root') ? 'badge root' : 'badge'}>{t.as ?? user}</span>
              <span>{t.title.replace(/^[^:]*: ?/, '') || say('terminal.shell', { name: i + 1 })}</span>
            </button>
            {tabs.all.length > 1 && <button className="x" aria-label={say('terminal.closeTab')} title={say('terminal.closeTab2', { shortcut: shortcut(isMac ? 'W' : 'Shift+W') })} onClick={() => closeTab(win.id, t.id)}><Icon name="close" size={11} /></button>}
          </div>
        ))}
        <button className="new" aria-label={say('terminal.newTab')} title={say('terminal.newTab2', { shortcut: shortcut(isMac ? 'T' : 'Shift+T') })} onClick={() => addTab(win.id, win.as)}><Icon name="plus" size={14} /></button>
      </div>
      {tabs.all.map((t) => <Shell key={t.id} win={win.id} tab={t} shown={t.id === tabs.shown} active={active && t.id === tabs.shown} />)}
    </div>
  )
}

function Shell({ win, tab, shown, active }: { win: number; tab: Tab; shown: boolean; active: boolean }) {
  const place = useRef<HTMLDivElement>(null)
  const term = useRef<Xterm>(null)
  const device = useApp((s) => s.device!.id)
  const [opening, setOpening] = useState(true)
  const { as, id } = tab

  useEffect(() => {
    const xterm = new Xterm({
      fontFamily: 'ui-monospace, "SF Mono", Menlo, "Cascadia Mono", Consolas, monospace',
      fontSize: FONT * useTextSize.getState().scale,
      lineHeight: 1.15,
      cursorBlink: true,
      macOptionIsMeta: true,
      scrollback: 5000,
      theme: { background: '#14202a', foreground: '#dfe7ec', cursor: '#f2a65a', selectionBackground: '#3b5568' },
    })
    const fit = new FitAddon()
    xterm.loadAddon(fit)
    // The Mac's menu bar copies and pastes. Elsewhere Ctrl-C belongs to the shell. The web view pastes with Ctrl-Shift-V by itself.
    xterm.attachCustomKeyEventHandler((e) => {
      if (isMac || !e.ctrlKey || !e.shiftKey || !/^[cv]$/i.test(e.key)) return true
      if (e.type === 'keydown' && e.key.toLowerCase() === 'c') {
        e.preventDefault()
        if (xterm.hasSelection()) void navigator.clipboard.writeText(xterm.getSelection())
      }
      return false
    })
    xterm.open(place.current!)
    fit.fit()
    xterm.onTitleChange((title) => nameTab(win, id, title))
    term.current = xterm

    let gone = false
    let line: Line | null = null
    let starting = false
    let received = 0
    let early = ''
    const opened = performance.now()
    async function start() {
      starting = true
      setOpening(true)
      let ended = false
      const end = (text: string) => {
        ended = true
        line = null
        if (gone) return
        setOpening(false)
        xterm.write(`\r\n\x1b[2m${say('terminal.pressReturn', { text })}\x1b[0m\r\n`)
      }
      try {
        const show = (d: Uint8Array) => {
          if (!received) backend.report(`shell answered after ${Math.round(performance.now() - opened)} ms`)
          received += d.length
          if (!gone) setOpening(false)
          xterm.write(d)
        }
        const next = await backend.openShell({ id: device, as }, xterm.cols, xterm.rows, show, () => end(say('terminal.shellEnded')))
        if (gone) next.close()
        else if (!ended) {
          line = next
          line.resize(xterm.cols, xterm.rows) // the window may have changed while it opened
          if (early) line.write(early)
          early = ''
        }
      } catch (e) {
        end(toSshError(e).message)
      }
      starting = false
    }
    xterm.onData((data) => {
      if (line) line.write(data)
      else if (starting) early += data // typed before the device answered
      else if (data === '\r') void start()
    })
    xterm.onResize(({ cols, rows }) => line?.resize(cols, rows))
    const watcher = new ResizeObserver(([entry]) => {
      if (entry!.contentRect.width > 0) fit.fit() // a hidden one has no size
    })
    watcher.observe(place.current!)
    const ignoreSize = useTextSize.subscribe(({ scale }) => {
      xterm.options.fontSize = FONT * scale
      if (place.current!.clientWidth > 0) fit.fit()
    })
    void start()
    const total = setTimeout(() => backend.report(`shell sent ${received} bytes, cursor on line ${xterm.buffer.active.baseY + xterm.buffer.active.cursorY + 1}`), 2000)
    return () => {
      gone = true
      clearTimeout(total)
      watcher.disconnect()
      ignoreSize()
      line?.close()
      xterm.dispose()
    }
  }, [device, as, id, win])

  useEffect(() => {
    if (active) term.current?.focus()
  }, [active])

  return (
    <div className="shell-place" hidden={!shown} role="tabpanel">
      {opening && <p className="opening"><span className="spinner" /> {as ? say('terminal.openingShellAs', { name: as }) : say('terminal.openingShell')}</p>}
      <div className="shell" ref={place} />
    </div>
  )
}
