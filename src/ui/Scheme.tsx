/** The start of an address. The "s" slides in when it gets encrypted, which says more than any sign. */
export const Scheme = ({ on }: { on: boolean }) => <span className={on ? 'scheme on' : 'scheme'}>{'http'}<i aria-hidden={!on}>s</i>://</span>
