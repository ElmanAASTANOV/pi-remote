import { useState } from 'react'
import { say } from '../language'
import { changeMode } from '../actions'
import { toSshError, type Entry } from '../backend'
import { flipRight, hasRight, modeText, type Right, type Who } from '../files'
import { useApp } from '../store'

const WHO: { id: Who; name: (e: Entry) => string }[] = [
  { id: 'owner', name: (e) => e.owner },
  { id: 'group', name: (e) => say('permissions.group', { group: e.group }) },
  { id: 'others', name: () => say('permissions.everyoneElse') },
]
const RIGHTS: Right[] = ['read', 'write', 'run']

const shellQuote = (s: string) => (/^[\w./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`)

/** Who may do what with an item. A part of the panel beside the list. */
export function Permissions({ entry, path, as, actAs }: { entry: Entry; path: string; as: string | null; actAs: (who: string) => void }) {
  const signedIn = useApp((s) => s.info!.user)
  const user = as ?? signedIn
  const [mode, setMode] = useState(entry.mode)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const isFolder = entry.kind === 'folder'
  const isLink = entry.kind === 'link'
  const mine = entry.owner === user || user === 'root'
  const canChange = mine && !isLink && entry.usable && !saving
  // An owner without a name shows as a number, and sudo can't act as that.
  const helper = mine || isLink ? null : /^\d+$|^UNKNOWN$/.test(entry.owner) ? 'root' : entry.owner
  const rightName = (r: Right) => (r === 'read' ? say('permissions.read') : r === 'write' ? say('permissions.write') : isFolder ? say('permissions.enter') : say('permissions.run'))

  async function apply() {
    setSaving(true)
    setProblem(null)
    try {
      await changeMode(path, mode, as)
    } catch (e) {
      setProblem(toSshError(e).message)
    }
    setSaving(false)
  }

  return (
    <section className="fs-rights">
      <h4>{say('permissions.permissions')}</h4>
      {isLink ? (
        <p>{say('permissions.linkHasNoneOwn')}</p>
      ) : (
        <>
          <table>
            <thead><tr><th /><th>{rightName('read')}</th><th>{rightName('write')}</th><th>{rightName('run')}</th></tr></thead>
            <tbody>
              {WHO.map((w) => (
                <tr key={w.id}>
                  <th scope="row">{w.name(entry)}{w.id === 'owner' && <small> {say('permissions.owner')}</small>}</th>
                  {RIGHTS.map((r) => (
                    <td key={r}><input type="checkbox" aria-label={`${w.name(entry)}: ${rightName(r)}`} checked={hasRight(mode, w.id, r)} disabled={!canChange} onChange={() => setMode(flipRight(mode, w.id, r))} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mode">{modeText(mode)} ({mode})</p>
          {!mine && <p>{say('permissions.onlyCanChangeThese', { owner: entry.owner })}</p>}
          {!mine && helper && <div className="buttons left"><button onClick={() => actAs(helper)}>{say('permissions.actAs', { helper })}</button></div>}
          {hasRight(mode, 'others', 'write') && <p className="caution">{say('permissions.everyoneDeviceCanChange')}</p>}
          {mine && !hasRight(mode, 'owner', isFolder ? 'run' : 'read') && <p className="caution">{say('permissions.wontBeAbleOpen')}</p>}
          {mode !== entry.mode && (
            <>
              <p>{say('permissions.willRun')}</p>
              <code>{say('permissions.chmod', { mode, path: shellQuote(path) })}</code>
              <div className="buttons left">
                <button className="primary" disabled={saving} onClick={() => void apply()}>{say('permissions.apply')}</button>
                <button disabled={saving} onClick={() => setMode(entry.mode)}>{say('permissions.undo')}</button>
              </div>
            </>
          )}
          {problem && <p className="problem" role="alert">{problem}</p>}
        </>
      )}
    </section>
  )
}
