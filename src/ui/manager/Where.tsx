/** Where an address shall work: under a name at home, or under a domain from everywhere. */
export const Where = ({ real, set, disabled }: { real: boolean; set: (real: boolean) => void; disabled: boolean }) => (
  <div className="nm-where" role="radiogroup" aria-label="Where should it work?">
    <button type="button" role="radio" aria-checked={!real} disabled={disabled} onClick={() => set(false)}>
      <span className="nm-house" aria-hidden="true"><svg viewBox="0 0 64 44"><path d="M8 21 32 4l24 17M14 18v22h36V18" /><path className="ring" d="M24 33a11 11 0 0 1 16 0M28 36.500a5.500 5.500 0 0 1 8 0" /></svg></span>
      <span><b>At home</b><small>Ready at once, nothing to set up</small></span>
    </button>
    <button type="button" role="radio" aria-checked={real} disabled={disabled} onClick={() => set(true)}>
      <span className="nm-world" aria-hidden="true"><svg viewBox="0 0 64 44"><circle cx="32" cy="22" r="17" /><path d="M15 22h34" /><ellipse cx="32" cy="22" rx="8" ry="17" /><g className="orbit"><circle cx="32" cy="5" r="3.200" /></g></svg></span>
      <span><b>On the internet</b><small>Needs a domain of your own</small></span>
    </button>
  </div>
)

/** The same choice in a form that has little room. */
export const homeOrDomain = [{ value: 'home', name: 'At home' }, { value: 'domain', name: 'My own domain' }] as const
