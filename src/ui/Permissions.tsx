import { useState } from 'react'
import { changeMode } from '../actions'
import { toSshError, type Entry } from '../backend'
import { flipRight, hasRight, modeText, opensAs, type Right, type Who } from '../files'
import { bytes } from '../format'
import { useApp } from '../store'

const WHO: { id: Who; name: (e: Entry) => string }[] = [
  { id: 'owner', name: (e) => e.owner },
  { id: 'group', name: (e) => `Group ${e.group}` },
  { id: 'others', name: () => 'Everyone else' },
]
const RIGHTS: Right[] = ['read', 'write', 'run']

const shellQuote = (s: string) => (/^[\w./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`)

/** The panel beside the list: what the selected item is, and who may do what with it. */
export function Permissions({ entry, path, as, actAs, open, rename, remove }: {
  entry: Entry; path: string; as: string | null; actAs: (who: string) => void; open: () => void; rename: (() => void) | null; remove: (() => void) | null
}) {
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
  const rightName = (r: Right) => (r === 'read' ? 'Read' : r === 'write' ? 'Write' : isFolder ? 'Enter' : 'Run')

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
    <aside className="info" aria-label="Details">
      <h3>{entry.name}</h3>
      <p>{isLink ? `Link to ${entry.target}` : isFolder ? 'Folder' : entry.kind === 'file' ? `File, ${bytes(entry.size)}` : 'Special file'}</p>
      <div className="buttons left">
        <button onClick={open}>{opensAs(entry) === 'file' ? 'Edit' : 'Open'}</button>
        <button disabled={!rename} title={rename ? undefined : 'Your user may not rename things in this folder'} onClick={() => rename?.()}>Rename</button>
        <button disabled={!remove} title={remove ? 'Move to Trash' : 'Your user may not delete things in this folder'} onClick={() => remove?.()}>Delete</button>
      </div>
      <h4>Permissions</h4>
      {isLink ? (
        <p>A link has none of its own. Open what it points to and change them there.</p>
      ) : (
        <>
          <table>
            <thead><tr><th /><th>{rightName('read')}</th><th>{rightName('write')}</th><th>{rightName('run')}</th></tr></thead>
            <tbody>
              {WHO.map((w) => (
                <tr key={w.id}>
                  <th scope="row">{w.name(entry)}{w.id === 'owner' && <small> owner</small>}</th>
                  {RIGHTS.map((r) => (
                    <td key={r}><input type="checkbox" aria-label={`${w.name(entry)}: ${rightName(r)}`} checked={hasRight(mode, w.id, r)} disabled={!canChange} onChange={() => setMode(flipRight(mode, w.id, r))} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mode">{modeText(mode)} ({mode})</p>
          {!mine && <p>Only {entry.owner} can change these.</p>}
          {!mine && helper && <div className="buttons left"><button onClick={() => actAs(helper)}>Act as {helper}</button></div>}
          {hasRight(mode, 'others', 'write') && <p className="caution">Everyone on the device can change this.</p>}
          {mine && !hasRight(mode, 'owner', isFolder ? 'run' : 'read') && <p className="caution">You won't be able to open this yourself.</p>}
          {mode !== entry.mode && (
            <>
              <p>This will run:</p>
              <code>chmod {mode} {shellQuote(path)}</code>
              <div className="buttons left">
                <button className="primary" disabled={saving} onClick={() => void apply()}>Apply</button>
                <button disabled={saving} onClick={() => setMode(entry.mode)}>Undo</button>
              </div>
            </>
          )}
          {problem && <p className="problem" role="alert">{problem}</p>}
        </>
      )}
    </aside>
  )
}
