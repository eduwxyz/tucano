import { useEffect, useState } from 'react'
import { DeviceGate } from './src/app/DeviceGate'
import { View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { Http, xhrHttp } from './src/core/Http'
import { Links, useAppearance } from './src/app/Links'
import { Notifications } from './src/app/Notifications'
import { installPlatform } from './src/app/Platform'
import { Servers } from './src/app/Servers'
import { Home } from './src/screens/Home'
import { AvatarArtHost } from './src/ui/Avatars'
import { installCoreTranslation } from './src/ui/L10n'
import { ThemeProvider, useTheme, useTucanoFonts } from './src/ui/Theme'

// What the core needs from the phone (MainActivity.onCreate): its HTTP, the pins of the computers
// at home, its words in the app's language.
Http.setDefault(xhrHttp)
installPlatform()
installCoreTranslation()

/**
 * The app: Home takes it from here (the Tucano, the list to pick one, or how to connect one).
 * Every way in arrives there too: a tucano:// link, a tapped notification. (TucanoApp.swift)
 */
export default function App() {
  const fonts = useTucanoFonts()
  const [servers, setServers] = useState<Servers | null>(null)
  const appearance = useAppearance()

  useEffect(() => {
    let stopLinks: (() => void) | null = null
    let alive = true
    void Links.start().then((stop) => {
      if (alive) stopLinks = stop
      else stop()
    })
    const stopNotifications = Notifications.start()
    void Servers.load().then((s) => alive && setServers(s))
    return () => {
      alive = false
      stopLinks?.()
      stopNotifications()
    }
  }, [])

  return (
    <SafeAreaProvider>
      <ThemeProvider appearance={appearance}>
        <Frame>{fonts && servers ? <DeviceGate><Home servers={servers} /></DeviceGate> : null}</Frame>
        <AvatarArtHost />
      </ThemeProvider>
    </SafeAreaProvider>
  )
}

/** On a tablet the app is a column in the middle: lines as long as on a phone, easy to read. */
function Frame({ children }: { children: React.ReactNode }) {
  const T = useTheme()
  return (
    <View style={{ flex: 1, backgroundColor: T.bg, alignItems: 'center' }}>
      <StatusBar style={T.dark ? 'light' : 'dark'} />
      <View style={{ flex: 1, width: '100%', maxWidth: 760 }}>{children}</View>
    </View>
  )
}
