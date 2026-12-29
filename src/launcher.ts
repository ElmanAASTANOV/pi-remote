/** The view of all apps that rises from the Dock. */
import { create } from 'zustand'

export const useLauncher = create<{ open: boolean }>(() => ({ open: false }))
export const closeLauncher = () => useLauncher.setState({ open: false })
