import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as Application from 'expo-application'
import * as IntentLauncher from 'expo-intent-launcher'
import { useKeyboardHeight } from '../ui/Scaffolds'
import { AppState, Keyboard, Linking, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native'
import { Image } from 'expo-image'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Notifications } from '../app/Notifications'
import { Help } from '../app/Help'
import { Links, useAppearance, useSkin, type Appearance } from '../app/Links'
import { SKINS, skinColors, type Skin } from '../core/Skins'
import { Route, useNav } from '../app/Nav'
import { Secrets } from '../app/Secrets'
import type { Server } from '../app/Servers'
import { type Store, useStore } from '../app/Store'
import { PersonFace } from '../ui/Components'
import { Landscape } from '../ui/Landscape'
import { GroupLabel, Icon, IconTile, Icons, type IconName } from '../ui/Design'
import { L10n, t } from '../ui/L10n'
import { BarAction, Sheet } from '../ui/Scaffolds'
import { alpha, body, display, useTheme } from '../ui/Theme'
import { ServerWebView, shareFiles } from './WebView'
import { YouDropdownItem, YouMenuAnchor, youOpenOutside } from './YouForms'

const toucan = require('../../assets/toucan.png')

/**
 * You: who you are on this Tucano, and the rest of it (people, routines, memory, approvals, the
 * admins' connectors, skills and settings, this phone's look and language, help, the servers).
 * (MoreScreen, Root.swift)
 */
export function MoreScreen({ switchServer }: { switchServer: () => void }) {
  const store = useStore()
  const nav = useNav()
  const insets = useSafeAreaInsets()
  const T = useTheme()
  const [diagnostics, setDiagnostics] = useState(false)
  const [themes, setThemes] = useState(false)
  const [full, setFull] = useState(false)
  // The app's language may have changed in the system's settings while away: read the phone's again.
  const [, setLanguageSeen] = useState(0)
  const wentToSettings = useRef(false)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && wentToSettings.current) {
        wentToSettings.current = false
        L10n.refresh()
        setLanguageSeen((n) => n + 1)
      }
    })
    return () => sub.remove()
  }, [])

  const out = Icons.AutoMirrored.Rounded.OpenInNew
  const pending = store.memories.filter((m) => m.state === 'pending').length
  const approvals = store.pendingApprovals.length
  const skillsPending = store.skills.filter((s) => s.state === 'pending').length

  return (
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: T.bg }}
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingLeft: 20, paddingRight: 20, paddingBottom: 28, gap: 22 }}
      >
        <View style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text accessibilityRole="header" style={[display(34, 'black'), { color: T.text }]}>{t('Você')}</Text>
        </View>
        <Header store={store} />
        {store.you != null ? (
          <Group>
            <Link title={t('Pessoas')} icon={Icons.Group} detail={store.isShared ? `${store.people.length}` : t('só você')} onClick={() => nav.open(Route.People)} />
          </Group>
        ) : null}
        <Group>
          <Link title={t('Rotinas')} icon={Icons.Update} detail={t('%lld ligadas', store.routines.filter((r) => r.enabled).length)} onClick={() => nav.open(Route.Routines)} />
          <Link
            title={t('Memória')}
            icon={Icons.Psychology}
            detail={pending > 0 ? t('%lld esperando', pending) : `${store.memories.filter((m) => m.state === 'active').length}`}
            onClick={() => nav.open(Route.Memory)}
          />
          <Link title={t('Aprovações')} icon={Icons.VerifiedUser} detail={approvals === 0 ? '' : t('%lld esperando', approvals)} onClick={() => nav.open(Route.Approvals)} />
        </Group>
        {/* The Tucano itself (its connectors, skills, settings, the wiki's decisions) is the admins'. */}
        {store.isAdmin ? (
          <View style={{ gap: 8 }}>
            <GroupLabel text={t('O Tucano')} style={{ paddingHorizontal: 6 }} />
            <Group>
              <Link
                title={t('Conectores')}
                icon={Icons.Extension}
                detail={`${store.connectors.filter((c) => c.status === 'connected').length}/${store.connectors.length}`}
                onClick={() => nav.open(Route.Connectors)}
              />
              <Link
                title={t('Skills')}
                icon={Icons.AutoFixHigh}
                detail={skillsPending > 0 ? t('%lld esperando', skillsPending) : `${store.skills.filter((s) => s.state === 'active').length}`}
                onClick={() => nav.open(Route.Skills)}
              />
              <Link title={t('Mudanças na wiki')} icon={Icons.Inbox} detail="" onClick={() => nav.open(Route.WikiChanges)} />
              <Link title={t('Uso')} icon={Icons.BarChart} detail="" onClick={() => nav.open(Route.Usage)} />
              <Link title={t('Configurações')} icon={Icons.Settings} detail="" onClick={() => nav.open(Route.Settings)} />
              <Link title={t('Contas e integrações')} icon={Icons.Key} detail="" onClick={() => nav.open(Route.Advanced)} />
            </Group>
          </View>
        ) : null}
        <View style={{ gap: 8 }}>
          <GroupLabel text={t('Este celular')} style={{ paddingHorizontal: 6 }} />
          <Group>
            <AppearanceRow />
            <ThemeRow onOpen={() => setThemes(true)} />
            <Line title={t('Notificações')} icon={Icons.Notifications} detail={store.pushReady ? t('Registrado') : t('Sem registro')} trailing={Icons.ChevronRight} onClick={() => setDiagnostics(true)} />
            {/* English or Portuguese: Android 13+ keeps each app's language in the system's settings. */}
            <Line
              title={t('Idioma do app')}
              icon={Icons.Language}
              detail={appLanguage()}
              trailing={out}
              onClick={() => {
                wentToSettings.current = true
                openAppLanguageSettings()
              }}
            />
          </Group>
          <Footnote text={t('O idioma muda nas configurações do Android, na página do Tucano. Os agentes respondem no idioma do Tucano.')} />
        </View>
        <View style={{ gap: 8 }}>
          <Group>
            <Line title={t('Ajuda e suporte')} icon={Icons.AutoMirrored.Rounded.Help} detail="" trailing={out} onClick={() => youOpenOutside(Help.support)} />
            <Line title={t('Política de privacidade')} icon={Icons.PanTool} detail="" trailing={out} onClick={() => youOpenOutside(Help.privacy)} />
            <Line title={t('Denunciar um problema')} icon={Icons.Flag} detail="" trailing={out} onClick={() => void Linking.openURL(Help.contact).catch(() => {})} />
          </Group>
          <Footnote text={t('Pra denunciar uma resposta ou mensagem, toque e segure nela. A gente responde em até 24 horas.')} />
        </View>
        <View style={{ gap: 8 }}>
          <Group>
            <Line title={t('Tucano completo')} icon={Icons.Web} detail="" trailing={Icons.ChevronRight} onClick={() => setFull(true)} />
            <Line title={t('Trocar de servidor')} icon={Icons.Layers} detail="" trailing={Icons.ChevronRight} onClick={switchServer} />
          </Group>
          <Footnote text={t('O Tucano completo é a tela do seu Tucano, como no computador.')} />
        </View>
        {/* Room for the tab bar, drawn by the Root under this. */}
        <View style={{ minHeight: 8 }} />
      </ScrollView>

      {diagnostics && <PushDetails close={() => setDiagnostics(false)} />}
      {themes && <ThemeSheet close={() => setThemes(false)} />}
      {full ? <FullTucano server={store.server} onClose={() => setFull(false)} /> : null}
    </>
  )
}

/** Who you are here: your face, your name, your role, and which Tucano (live or not). */
function Header({ store }: { store: Store }) {
  const T = useTheme()
  const me = store.me
  const workspace = store.settings.workspaceName.length > 0 ? store.settings.workspaceName : 'Tucano'
  const line = me != null ? [role(me.role), me.about.length > 0 ? me.about : null].filter((x): x is string => x != null).join(' · ') : ''
  const tucano = tucanoLine(store)
  return (
    <View style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 16, backgroundColor: T.panel, borderRadius: 30, padding: 18 }}>
      {me != null ? (
        <PersonFace person={me} size={64} />
      ) : (
        <Image source={toucan} contentFit="cover" style={{ width: 64, height: 64, borderRadius: 20 }} accessible={false} />
      )}
      <View style={{ flex: 1, gap: 3 }}>
        <Text numberOfLines={2} ellipsizeMode="tail" style={[display(24, 'black'), { color: T.text }]}>
          {me != null ? (me.name.length > 0 ? me.name : t('Você')) : workspace}
        </Text>
        {me != null && line.length > 0 ? (
          <Text numberOfLines={2} ellipsizeMode="tail" style={[body(15), { color: T.text2 }]}>{line}</Text>
        ) : null}
        <View accessible accessibilityLabel={tucano} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: store.phase === 'live' ? T.good : T.warn }} />
          <Text numberOfLines={1} ellipsizeMode="tail" style={[body(14, 'semibold'), { color: T.text3, flexShrink: 1 }]}>{tucano}</Text>
        </View>
      </View>
    </View>
  )
}

/** The Tucano's name, and the server's when it says something else. */
function tucanoLine(store: Store): string {
  const name = store.settings.workspaceName.length > 0 ? store.settings.workspaceName : 'Tucano'
  if (store.me == null) return store.server.name.length > 0 ? store.server.name : name // the title already says the Tucano's name
  return name === store.server.name || store.server.name.length === 0 ? name : `${name} · ${store.server.name}`
}

function role(r: string): string | null {
  switch (r) {
    case 'owner': return t('dono')
    case 'admin': return t('admin')
    case 'member': return t('membro')
    case '': return null
    default: return r
  }
}

/** The language the app is in, in its own words: "Português", "English". */
function appLanguage(): string {
  const tag = L10n.locale
  const language = tag.split(/[-_]/)[0] ?? tag
  let name: string | undefined
  try {
    name = new Intl.DisplayNames([tag], { type: 'language' }).of(language)
  } catch {
    name = undefined
  }
  if (name == null || name.length === 0 || name === language) name = language === 'pt' ? 'português' : language === 'en' ? 'English' : language
  return name.charAt(0).toLocaleUpperCase(tag) + name.slice(1)
}

/** Light, dark, or as the phone: this phone's, not the Tucano's. */
function AppearanceRow() {
  const T = useTheme()
  const [open, setOpen] = useState(false)
  const options: [Appearance, string][] = [
    ['system', t('Igual ao celular')],
    ['light', t('Claro')],
    ['dark', t('Escuro')],
    ['oled', t('Preto OLED')],
  ]
  const chosen = useAppearance()
  return (
    <YouMenuAnchor
      expanded={open}
      onDismiss={() => setOpen(false)}
      containerColor={T.raised}
      menu={options.map(([value, label]) => (
        <YouDropdownItem
          key={value}
          text={label}
          trailingIcon={value === chosen ? Icons.Check : null}
          trailingColor={T.actionText}
          onClick={() => {
            setOpen(false)
            Links.setAppearance(value)
          }}
        />
      ))}
    >
      <Line title={t('Aparência')} icon={Icons.Contrast} detail={(options.find(([v]) => v === chosen) ?? options[0])[1]} trailing={Icons.UnfoldMore} onClick={() => setOpen(true)} />
    </YouMenuAnchor>
  )
}

function skinName(skin: Skin): string {
  switch (skin) {
    case 'mata': return t('Mata')
    case 'praia': return t('Praia')
    case 'ipe': return t('Ipê')
    case 'sertao': return t('Sertão')
    case 'serra': return t('Serra')
    case 'cidade': return t('Cidade')
    case 'olinda': return t('Olinda')
    case 'papel': return t('Papel')
  }
}

/** The person's color look, synced with desktop/server and cached on this phone. */
function ThemeRow({ onOpen }: { onOpen: () => void }) {
  const skin = useSkin()
  return <Line title={t('Tema')} icon={Icons.Palette} detail={skinName(skin)} trailing={Icons.ChevronRight} onClick={onOpen} />
}

/** Two-column grid of the eight looks, previewed in the phone's current light/dark/OLED mode. */
function ThemeSheet({ close }: { close: () => void }) {
  const store = useStore()
  const T = useTheme()
  const chosen = useSkin()
  const oled = useAppearance() === 'oled'
  const [saving, setSaving] = useState<Skin | null>(null)

  const pick = (id: Skin) => {
    if (id === chosen || saving != null) return
    const previous = chosen
    Links.setSkin(id)
    setSaving(id)
    void store.setSkin(id).then((ok) => {
      if (ok) Links.setServerSkin(store.server.id, id)
      else Links.setSkin(previous)
      setSaving(null)
    })
  }

  return (
    <Sheet onDismiss={close} cancel={t('Fechar')}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <View style={{ gap: 6 }}>
          <Text style={[display(24, 'bold'), { color: T.text }]}>{t('Tema')}</Text>
          <Text style={[body(14), { color: T.text2 }]}>
            {t('Vale pra você no celular e no computador. Claro, escuro e Preto OLED continuam só neste aparelho.')}
          </Text>
        </View>
        <View style={{ gap: 12 }}>
          {[0, 2, 4, 6].map((start) => (
            <View key={start} style={{ flexDirection: 'row', gap: 12 }}>
              {SKINS.slice(start, start + 2).map((id) => {
                const c = skinColors(id, T.dark, oled)
                const selected = id === chosen
                return (
                  <Pressable
                    key={id}
                    onPress={() => pick(id)}
                    disabled={saving != null}
                    accessibilityRole="radio"
                    accessibilityLabel={skinName(id)}
                    accessibilityState={{ selected, disabled: saving != null }}
                    style={{
                      flex: 1,
                      borderRadius: 20,
                      overflow: 'hidden',
                      backgroundColor: T.panel,
                      borderWidth: 2,
                      borderColor: selected ? T.action : T.border,
                      opacity: saving != null && saving !== id ? 0.65 : 1,
                    }}
                  >
                    {id !== 'papel' ? (
                      <View style={{ height: 80, backgroundColor: c.bg, justifyContent: 'flex-end' }}>
                        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 56 }}>
                          <Landscape skin={id} dark={T.dark} ground={c.bg} height={56} />
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingBottom: 8 }}>
                          <View style={{ height: 18, width: '66%', borderRadius: 9, backgroundColor: c.ink, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, gap: 4 }}>
                            <View style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: c.onInk }} />
                            <View style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: alpha(c.onInk, 0.55) }} />
                            <View style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: alpha(c.onInk, 0.55) }} />
                          </View>
                          <View style={{ height: 18, width: 28, borderRadius: 9, backgroundColor: c.action, alignItems: 'center', justifyContent: 'center' }}>
                            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.onAction }} />
                          </View>
                        </View>
                      </View>
                    ) : (
                      <View style={{ height: 80, backgroundColor: c.bg, padding: 10, justifyContent: 'space-between' }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                          <View style={{ height: 14, width: '58%', borderRadius: 7, backgroundColor: c.panel, paddingHorizontal: 5, justifyContent: 'center' }}>
                            <View style={{ height: 4, width: '68%', borderRadius: 2, backgroundColor: c.text2 }} />
                          </View>
                          <View style={{ height: 14, width: 28, borderRadius: 7, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.actionText }} />
                          </View>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                          <View style={{ height: 18, width: '66%', borderRadius: 9, backgroundColor: c.ink, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, gap: 4 }}>
                            <View style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: c.onInk }} />
                            <View style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: alpha(c.onInk, 0.55) }} />
                            <View style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: alpha(c.onInk, 0.55) }} />
                          </View>
                          <View style={{ height: 18, width: 28, borderRadius: 9, backgroundColor: c.action, alignItems: 'center', justifyContent: 'center' }}>
                            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.onAction }} />
                          </View>
                        </View>
                      </View>
                    )}
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10 }}>
                      <Text numberOfLines={1} style={[body(15, selected ? 'bold' : 'semibold'), { color: T.text }]}>
                        {skinName(id)}
                      </Text>
                      {selected ? <Icon name={Icons.Check} size={18} color={T.actionText} /> : null}
                    </View>
                  </Pressable>
                )
              })}
            </View>
          ))}
        </View>
      </ScrollView>
    </Sheet>
  )
}

/** A soft group of rows, on the panel. */
function Group({ children }: { children?: ReactNode }) {
  const T = useTheme()
  return <View style={{ alignSelf: 'stretch', borderRadius: 26, overflow: 'hidden', backgroundColor: T.panel, paddingVertical: 6 }}>{children}</View>
}

function Footnote({ text }: { text: string }) {
  const T = useTheme()
  return <Text style={[body(13), { color: T.text3, paddingHorizontal: 8 }]}>{text}</Text>
}

function Link({ title, icon, detail, onClick }: { title: string; icon: IconName; detail: string; onClick: () => void }) {
  return <Line title={title} icon={icon} detail={detail} trailing={Icons.ChevronRight} onClick={onClick} />
}

function Line({ title, icon, detail, trailing, onClick }: { title: string; icon: IconName; detail: string; trailing: IconName; onClick: () => void }) {
  const T = useTheme()
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="button"
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={({ pressed }) => [
        { alignSelf: 'stretch', minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14 },
        Platform.OS === 'ios' && pressed ? { backgroundColor: alpha(T.text, 0.06) } : null,
      ]}
    >
      <IconTile icon={icon} tint={T.actionText} fill={T.accentSoft} size={34} />
      <Text style={[body(16, 'medium'), { color: T.text, flex: 1 }]}>{title}</Text>
      {detail.length > 0 ? <Text numberOfLines={1} style={[body(15), { color: T.text3, flexShrink: 1 }]}>{detail}</Text> : null}
      <Icon name={trailing} size={16} color={T.text3} />
    </Pressable>
  )
}


/**
 * The server's own page, for what the app doesn't draw (ServerWebView: no bridge of the app's),
 * over the whole screen with Fechar on top. A preview it opens comes up in a sheet of its own; a
 * file it downloads, in the share sheet. (FullTucano, Root.swift)
 */
export function FullTucano({ server, onClose }: { server: Server; onClose: () => void }) {
  const T = useTheme()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardHeight()
  const token = useMemo(() => Secrets.get(server.id), [server.id])
  const [preview, setPreview] = useState<string | null>(null)
  return (
    <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: T.bg }}>
        <CoverBar title={server.name} close={onClose} />
        {token != null ? (
          <ServerWebView
            server={server}
            token={token}
            onOpenWindow={(url) => setPreview(url)}
            onDownloaded={(file) => void shareFiles([file])}
            style={{ flex: 1, alignSelf: 'stretch', marginBottom: Math.max(insets.bottom, keyboard) }}
          />
        ) : null}
      </View>
      {preview != null && token != null ? (
        <Sheet onDismiss={() => setPreview(null)} cancel={t('Fechar')}>
          <ServerWebView server={server} token={token} start={preview} style={{ flex: 1, marginBottom: insets.bottom }} />
        </Sheet>
      ) : null}
    </Modal>
  )
}

/** A cover's bar: Fechar on the left, the title in the middle. */
function CoverBar({ title, close }: { title: string; close: () => void }) {
  const T = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View style={{ alignSelf: 'stretch', backgroundColor: T.bg, paddingTop: insets.top }}>
      <View style={{ minHeight: 52, paddingHorizontal: 4, justifyContent: 'center' }}>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          ellipsizeMode="tail"
          style={[body(17, 'bold'), { color: T.text, textAlign: 'center', paddingHorizontal: 96 }]}
        >
          {title}
        </Text>
        <View style={{ position: 'absolute', left: 4, top: 0, bottom: 0, justifyContent: 'center' }}>
          <BarAction title={t('Fechar')} onClick={close} />
        </View>
      </View>
    </View>
  )
}

/**
 * The app's language page in the system's settings (Android 13+), or the app's page before that,
 * as the Kotlin's intents. Not awaited: the promise ends only when the person comes back.
 */
function openAppLanguageSettings() {
  const data = `package:${Application.applicationId ?? 'sh.tucano.android'}`
  const action = typeof Platform.Version === 'number' && Platform.Version >= 33
    ? 'android.settings.APP_LOCALE_SETTINGS'
    : IntentLauncher.ActivityAction.APPLICATION_DETAILS_SETTINGS
  IntentLauncher.startActivityAsync(action, { data }).catch(() => {
    void Linking.openSettings().catch(() => {})
  })
}

function PushDetails({close}:{close:()=>void}) {
  const store = useStore()
  const T = useTheme()
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [result, report] = useState('')
  useEffect(() => {
    const check = () => void Notifications.allowed().then(setAllowed)
    check()
    const sub = AppState.addEventListener('change', state => { if (state === 'active') check() })
    return () => sub.remove()
  }, [])
  return <Sheet onDismiss={close} cancel={t('Fechar')}>
    <ScrollView contentContainerStyle={{padding:20, gap:14}}>
      <Text style={[display(24,'bold'),{color:T.text}]}>{t('Notificações')}</Text>
      <Text style={[body(15),{color:T.text2}]}>{store.server.name}</Text>
      <Group>
        <Line title={t('Permissão do aparelho')} icon={Icons.Notifications} detail={allowed == null ? '…' : allowed ? t('Ativada') : t('Desativada')} trailing={Icons.OpenInNew} onClick={async () => {
          try {
            await Notifications.request()
            const on = await Notifications.allowed()
            setAllowed(on)
            if (on) store.renewPush()
            else await Linking.openSettings()
          } catch { report(t('Não consegui abrir as configurações.')) }
        }} />
        <Line title={t('Renovar registro')} icon={Icons.Refresh} detail={store.pushReady ? t('Registrado') : t('Sem registro')} trailing={Icons.ChevronRight} onClick={() => store.renewPush()} />
        <Line title={t('Enviar teste local')} icon={Icons.NotificationsActive} detail="" trailing={Icons.ChevronRight} onClick={async () => {
          if (!allowed) { report(t('Ative as notificações primeiro.')); return }
          try { await Notifications.testLocal(); report(t('Teste solicitado. Confira a central de notificações.')) }
          catch { report(t('Falha no teste local.')) }
        }} />
      </Group>
      <Footnote text={result || t('O teste local verifica os avisos do aparelho. A entrega pelo servidor precisa de um teste remoto.')} />
      {store.muted.length > 0 && <Footnote text={t('Sem registro, o filtro só funciona com o app aberto.')} />}
      {store.muted.map(id => <Pressable key={id} accessibilityRole="button" onPress={() => store.toggleMute(id)}>
        <Text style={[body(15,'semibold'),{color:T.actionText}]}>{t('Ativar avisos da conversa')} · {store.conversation(id)?.name ?? id}</Text>
      </Pressable>)}
    </ScrollView>
  </Sheet>
}
