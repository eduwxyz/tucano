import { useRef, useState } from 'react'
import { Pressable, ScrollView, Switch, Text, View } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { useStore } from '../app/Store'
import { t } from '../ui/L10n'
import { Sheet } from '../ui/Scaffolds'
import { body, useTheme } from '../ui/Theme'
import layers from './iconLayers.json'
import backgrounds from './iconBackgrounds.json'
const art: Record<string, { d: string; fill: string; opacity: number }[]> = layers

/** The studio indices are part of the launcher resource names. Keep their order stable. */
export function IconStudio({ close, launcher }: {
  close: () => void
  launcher: { current(): string; seasonalBase(): string | null; schedule(name: string): Promise<void>; select(name: string): Promise<void> } | null
}) {
  const T = useTheme()
  const store = useStore()
  const svg = useRef<Svg>(null)
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState(() => launcher?.current() ?? 'Original')
  const [base, setBase] = useState(() => launcher?.seasonalBase() ?? null)
  const [automatic, setAutomatic] = useState(base !== null)
  const initial = base ?? selected
  const [choice, setChoice] = useState(() =>
    /^Tuca[0-8]{3}$/.test(initial) ? initial.slice(4).split('').map(Number) : [0, 0, 0])
  const icon = 'Tuca' + choice.join('')
  const applied = (name: string) => automatic && name === icon ? base === name : base === null && selected === name
  async function apply(name: string) {
    if (busy || !launcher || applied(name)) return
    setBusy(true)
    try {
      if (automatic && name === icon) await launcher.schedule(name)
      else await launcher.select(name)
      setBase(launcher.seasonalBase())
      if (name === 'Original') setAutomatic(false)
      setSelected(launcher.current())
    } catch {
      store.problem = t('Não consegui trocar o ícone.')
    } finally {
      setBusy(false)
    }
  }
  const [style, background, beak] = choice
  const titles = [t('Estilo'), t('Fundo'), t('Bico')]
  const palette = [t('Menta'), t('Lilás'), t('Céu'), t('Neon'), t('Coral'), t('Mel')]
  const options = [
    [t('Clássico'), t('Natal'), t('Pixel'), t('Fones'), t('Coração'), t('Festa'), t('Ninja'), t('Coroa'), t('Bruxo')],
    [t('Rosa'), t('Chumbo'), t('Creme'), ...palette],
    [t('Rosa'), t('Pétala'), t('Laranja'), ...palette],
  ]
  async function share() {
    const view = svg.current
    if (busy || !view) return
    setBusy(true)
    try {
      if (!(await Sharing.isAvailableAsync())) throw new Error('No share sheet')
      const png = await new Promise<string>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('PNG timeout')), 8000)
        view.toDataURL(data => { clearTimeout(timeout); resolve(data) }, { width: 512, height: 512 })
      })
      if (!png) throw new Error('Empty PNG')
      const file = new File(Paths.cache, 'Tuca-' + choice.join('-') + '.png')
      file.write(png, { encoding: 'base64' })
      await Sharing.shareAsync(file.uri, { mimeType: 'image/png' })
    } catch {
      store.problem = t('Não consegui criar ou compartilhar o PNG.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet title={t('Estúdio de ícones')} onDismiss={close} cancel={t('Fechar')}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <View style={{ alignSelf: 'center', borderRadius: 40, overflow: 'hidden' }}>
          <Svg ref={svg} width={164} height={164} viewBox="0 0 100 100">
            <Rect width="100" height="100" fill={backgrounds[background]} />
            {['ArtBase' + style, 'ArtBeak' + beak, 'ArtExtra' + style].map(key =>
              art[key].map((path, j) => <Path key={key + '-' + j} {...path} />))}
          </Svg>
        </View>
        {options.map((items, group) => (
          <View key={group} style={{ gap: 8 }}>
            <Text style={[body(17, 'semibold'), { color: T.text }]}>{titles[group]}</Text>
            <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
              {items.map((name, index) => {
                const selected = choice[group] === index
                return <Pressable key={name} disabled={busy} accessibilityRole="button" accessibilityState={{ selected }}
                  onPress={() => setChoice(old => old.map((v, j) => j === group ? index : v))}
                  style={{ padding: 13, borderRadius: 20, backgroundColor: selected ? T.text : T.panel }}>
                  <Text style={[body(16), { color: selected ? T.bg : T.text }]}>{name}</Text>
                </Pressable>
              })}
            </ScrollView>
          </View>
        ))}
        {launcher && <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Text style={[body(16), { flex: 1, color: T.text }]}>{t('Usar estilos festivos ao abrir o app')}</Text>
          <Switch accessibilityLabel={t('Usar estilos festivos ao abrir o app')} disabled={busy}
            value={automatic} onValueChange={setAutomatic} />
        </View>}
        {launcher && [icon, 'Original'].map(name => (
          <Pressable key={name} accessibilityRole="button" disabled={busy || applied(name)}
            accessibilityState={{ selected: applied(name) }}
            onPress={() => void apply(name)}
            style={{ padding: 14, backgroundColor: T.panel, borderRadius: 20, opacity: applied(name) ? 0.6 : 1 }}>
            <Text style={[body(17, 'semibold'), { textAlign: 'center', color: T.actionText }]}>
              {name === icon ? t('Aplicar ícone') : t('Ícone original')}{applied(name) ? ' ✓' : ''}
            </Text>
          </Pressable>
        ))}
        <Text style={[body(15), { color: T.text2 }]}>{t('Compartilhar o PNG não muda o ícone instalado.')}</Text>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void share()}
          style={{ backgroundColor: T.text, borderRadius: 26, padding: 16, opacity: busy ? 0.5 : 1 }}>
          <Text style={[body(17, 'semibold'), { color: T.bg, textAlign: 'center' }]}>{t('Compartilhar PNG')}</Text>
        </Pressable>
      </ScrollView>
    </Sheet>
  )
}
