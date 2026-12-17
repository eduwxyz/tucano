import { useRef, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { useStore } from '../app/Store'
import { t } from '../ui/L10n'
import { Sheet } from '../ui/Scaffolds'
import { body, useTheme } from '../ui/Theme'
import layers from './iconLayers.json'

const backgrounds = ['#ffe0ea', '#3c4045', '#f1ece2', '#bcf6e6', '#ded2ff', '#c9e8ff', '#19142e', '#ffe2c6', '#fff1a2']
const art: Record<string, { d: string; fill: string; opacity: number }[]> = layers

/** A local PNG for sharing. Launcher icons have to be registered at build time. */
export function IconStudio({ close }: { close: () => void }) {
  const T = useTheme()
  const store = useStore()
  const svg = useRef<Svg>(null)
  const [busy, setBusy] = useState(false)
  const [choice, setChoice] = useState([0, 0, 0])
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
        <Text style={[body(15), { color: T.text2 }]}>{t('Crie uma imagem sem mudar o ícone instalado.')}</Text>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void share()}
          style={{ backgroundColor: T.text, borderRadius: 26, padding: 16, opacity: busy ? 0.5 : 1 }}>
          <Text style={[body(17, 'semibold'), { color: T.bg, textAlign: 'center' }]}>{t('Compartilhar PNG')}</Text>
        </Pressable>
      </ScrollView>
    </Sheet>
  )
}
