import { useState } from 'react'
import { say } from '../language'

const plain = { autoComplete: 'off', autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false } as const

/** A password with a button to see it. `fetch` gets a saved one first, which may take a yes from the user. */
export function PasswordBox({ label, value, hint, focus, required, onChange, fetch }: {
  label: string; value: string; hint?: string; focus?: boolean; required?: boolean; onChange: (text: string) => void; fetch?: () => Promise<void>
}) {
  const [shown, setShown] = useState(false)
  return (
    <label>{label}
      <span className="with-eye">
        <input className="field" name="password" aria-label={label || say('passwordBox.password')} type={shown ? 'text' : 'password'} value={value} placeholder={hint} autoFocus={focus} required={required} onChange={(e) => onChange(e.target.value)} {...plain} />
        {(value || fetch) && <button type="button" className="link" onClick={() => { if (!shown) void fetch?.(); setShown(!shown) }}>{shown ? say('passwordBox.hide') : say('passwordBox.show')}</button>}
      </span>
    </label>
  )
}

export const Remember = ({ on, set }: { on: boolean; set: (on: boolean) => void }) => (
  <label className="remember"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /> {say('passwordBox.saveItIn')}</label>
)
