import { Component, type ReactNode } from 'react'
import { backend } from '../backend'
import { Icon } from './icons'

interface Props { children: ReactNode; /** The app in this window. Without it, this holds the whole page. */ name?: string }

/** React takes the whole page away when a part of it fails. This keeps the fault inside one window and says what to do. */
export class Safe extends Component<Props, { fault: string | null }> {
  state = { fault: null as string | null }
  static getDerivedStateFromError = (e: unknown) => ({ fault: e instanceof Error ? e.message : String(e) })
  componentDidCatch(e: unknown) {
    backend.report(`${this.props.name ?? 'The page'} failed: ${e instanceof Error ? e.stack : e}`)
  }
  render() {
    const { fault } = this.state
    const { name, children } = this.props
    if (fault === null) return children
    return (
      <div className={name ? 'fault' : 'fault whole'} role="alert">
        <Icon name="warning" size={34} />
        <h3>{name ? `${name} ran into a problem` : 'Pi Remote ran into a problem'}</h3>
        <p>Your device is fine. This is a fault in the app.</p>
        <code>{fault}</code>
        <button className="pill" onClick={() => (name ? this.setState({ fault: null }) : location.reload())}>{name ? 'Open it again' : 'Load again'}</button>
      </div>
    )
  }
}
