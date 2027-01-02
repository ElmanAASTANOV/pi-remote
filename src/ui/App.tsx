import { useApp } from '../store'
import { Desktop } from './Desktop'
import { DevicePicker } from './DevicePicker'
import { Menu } from './Menu'
import { LoginSheet, PasswordSheet } from './PasswordSheet'
import { PickSheet } from './PickSheet'
import { GuardSheet } from './GuardSheet'
import { QuestionSheet } from './QuestionSheet'
import { TrustSheet } from './TrustSheet'
import { UpdateCard } from './UpdateCard'
import { Wallpaper } from './Wallpaper'
import { BluetoothSheet } from './BluetoothSheet'
import { FirewallSheet } from './FirewallSheet'
import { StatsSheet } from './StatsSheet'
import { TunnelSheet } from './TunnelSheet'
import { VpnSheet } from './VpnSheet'
import { WifiSheet } from './WifiSheet'

export function App() {
  const ready = useApp((s) => s.info !== null)
  return (
    <>
      <Wallpaper />
      {ready ? <Desktop /> : <DevicePicker />}
      <UpdateCard />
      <TrustSheet />
      <LoginSheet />
      <WifiSheet />
      <BluetoothSheet />
      <VpnSheet />
      <TunnelSheet />
      <StatsSheet />
      <FirewallSheet />
      <PickSheet />
      <PasswordSheet />
      <QuestionSheet />
      <GuardSheet />
      <Menu />
    </>
  )
}
