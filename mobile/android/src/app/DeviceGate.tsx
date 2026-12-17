import { createContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, AppState, Button, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { authenticateAsync } from 'expo-local-authentication'
import { t } from '../ui/L10n'
import { useTheme } from '../ui/Theme'

const key = 'app:device-lock'
export const GateContext = createContext<{ enabled: boolean; toggle(): void } | null>(null)

export function DeviceGate({ children }: { children: ReactNode }) {
  const T = useTheme()
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [locked, setLocked] = useState(true)
  const [failed, setFailed] = useState(false)
  const busy = useRef(false)
  async function load() {
    setFailed(false)
    try { setEnabled((await AsyncStorage.getItem(key)) === 'on') }
    catch { setFailed(true) }
  }
  useEffect(() => {
    void load()
    const sub = AppState.addEventListener('change', state => {
      if (state === 'background') setLocked(true)
    })
    return () => sub.remove()
  }, [])
  async function authenticate(toggle: boolean) {
    if (busy.current || enabled == null) return
    busy.current = true
    try {
      const result = await authenticateAsync({ promptMessage: t('Desbloquear Tucano'), biometricsSecurityLevel: 'strong' })
      if (!result.success) {
        if (result.error !== 'user_cancel') Alert.alert(t('Não foi possível autenticar.'))
        return
      }
      if (toggle) {
        await AsyncStorage.setItem(key, enabled ? 'off' : 'on')
        setEnabled(!enabled)
      }
      // A successful prompt can finish after the app has already left the foreground.
      setLocked(AppState.currentState === 'background')
    } catch { Alert.alert(t('Não foi possível autenticar.')) }
    finally { busy.current = false }
  }
  if (enabled == null || (enabled && locked)) {
    return <View style={{ flex: 1, justifyContent: 'center', backgroundColor: T.bg }}>
      {failed ? <Button title={t('Tentar novamente')} onPress={load} /> :
        enabled && <Button title={t('Desbloquear Tucano')} onPress={() => void authenticate(false)} />}
    </View>
  }
  return <GateContext.Provider value={{ enabled, toggle: () => Alert.alert(t('Bloqueio do app'),
    t('Ao voltar, o app reabre na tela inicial.'), [
      { text: t('Cancelar'), style: 'cancel' },
      { text: enabled ? t('Desativar') : t('Ativar'), onPress: () => void authenticate(true) },
    ]) }}>{children}</GateContext.Provider>
}
