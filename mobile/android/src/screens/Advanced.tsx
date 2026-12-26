import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Platform, Pressable, ScrollView, Text, View } from 'react-native'
import { useNav } from '../app/Nav'
import { useStore } from '../app/Store'
import { delay } from '../core/L'
import {
  Account,
  EngineStatus,
  HarnessMcp,
  LocalSkill,
  LoginScreen,
  at,
  bool,
  obj,
  plain,
  utf8Decode,
  type JSON,
} from '../core/Models'
import { BigButton, Icon, Icons, Pill, PillButton, type IconName } from '../ui/Design'
import { L10n, t } from '../ui/L10n'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Confirm, Screen, Sheet } from '../ui/Scaffolds'
import { alpha, body, useDark, useTheme } from '../ui/Theme'
import { shareFiles, youSharedFile } from './WebView'
import {
  YouAction,
  YouDivider,
  YouErrorLine,
  YouField,
  YouList,
  YouLoading,
  YouPicker,
  YouRow,
  YouRows,
  YouSection,
  YouSmallButton,
  YouSpinner,
  YouSwipe,
  YouSwipeRow,
  YouText,
  YouUnavailable,
  rememberYouSuccess,
  youCopy,
  youOpenInApp,
  youPickDocument,
  youReadPicked,
  youSection,
  youWords,
} from './YouForms'

const MONO = Platform.OS === 'ios' ? 'Menlo' : 'monospace'

const engineNames: Record<string, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode',
  pi: 'Pi',
  gemini: 'Gemini',
  cursor: 'Cursor',
  grok: 'Grok',
  antigravity: 'Antigravity CLI',
  cline: 'Cline CLI',
  hermes: 'Hermes',
  dsh: 'DeepSeek Harness',
}
const testModel: Record<string, string> = { claude: 'sonnet', codex: 'gpt-5.6-luna' }

/** Bytes as base64, no line breaks (Kotlin's Base64.encodeToString(data, NO_WRAP)). */
function base64(data: Uint8Array): string {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let out = ''
  let i = 0
  for (; i + 2 < data.length; i += 3) {
    const n = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
    out += A[(n >> 18) & 63] + A[(n >> 12) & 63] + A[(n >> 6) & 63] + A[n & 63]
  }
  const rest = data.length - i
  if (rest === 1) {
    const n = data[i] << 16
    out += A[(n >> 18) & 63] + A[(n >> 12) & 63] + '=='
  } else if (rest === 2) {
    const n = (data[i] << 16) | (data[i + 1] << 8)
    out += A[(n >> 18) & 63] + A[(n >> 12) & 63] + A[(n >> 6) & 63] + '='
  }
  return out
}

/** A LoginScreen from what the server sent, or null when it isn't one. */
function loginScreenOf(j: JSON | undefined | null): LoginScreen | null {
  if (j === undefined || j === null) return null
  try {
    return LoginScreen.decode(j)
  } catch {
    return null
  }
}

/**
 * What the agents run on (Claude Code, Codex…), their logins, and the services the Tucano talks to:
 * GitHub, Telegram, Jev. Plus the team as a file, and a backup. (Advanced.swift)
 */
export function AdvancedScreen() {
  const store = useStore()
  const nav = useNav()
  const T = useTheme()
  const [pendingImport, preview] = useState<{message:string; confirm:()=>void} | null>(null)
  const key = 'backup-' + store.server.id
  const [lastBackup, setLastBackup] = useState('')
  useEffect(() => {
    let active = true
    void AsyncStorage.getItem(key).then(value => { if (active) setLastBackup(value ?? '') }).catch(() => {})
    return () => { active = false }
  }, [key])
  const [command, setCommand] = useState<string | null>(null) // a command to run on the server, shown to copy
  const [signingIn, setSigningIn] = useState<LoginScreen | null>(null) // a sign-in in the server's own terminal, shown here
  const [testing, setTesting] = useState<string | null>(null)
  const [tested, setTested] = useState<Record<string, string>>({})
  const [addingAccount, setAddingAccount] = useState(false)
  const [token, setToken] = useState<string | null>(null) // the kind whose token is asked
  const [removingAccount, setRemovingAccount] = useState<Account | null>(null) // asked first
  const [disconnecting, setDisconnecting] = useState<[string, string] | null>(null) // kind, name: asked first

  const load = (data: Uint8Array, send: (data: Uint8Array) => Promise<string | null>) => {
    store.launch(async () => {
      try {
        store.notice = (await send(data)) ?? t('Importado')
      } catch (e) {
        store.problem = youWords(e)
      }
    })
  }
  /** The system's file picker, then the file read (Kotlin's OpenDocument launcher and its result). */
  const importing = (types: string[], send: (data: Uint8Array) => Promise<string | null>) => {
    store.launch(async () => {
      const uri = await youPickDocument(types)
      if (uri == null) return
      const picked = await youReadPicked(uri)
      if (picked == null) {
        store.problem = t('Não consegui ler o arquivo.')
        return
      }
      const [name, data] = picked
      const sample = types.includes('application/zip') ? t('Os agentes do ZIP serão importados para este espaço.') : utf8Decode(data.slice(0,320))
      const message = [store.settings.workspaceName, store.server.name, name + ' · ' + Math.ceil(data.length / 1024) + ' KB', sample].filter(Boolean).join('\n\n')
      preview({message, confirm: () => load(data,send)})
    })
  }

  /** A sign-in: on a server it runs in its own terminal and shows here (LoginSheet); else a command to run there. */
  const signIn = (method: string, params: Record<string, JSON>) => {
    store.launch(async () => {
      try {
        const o = obj(await store.request(method, params))
        if (o === undefined) return
        const sc = loginScreenOf(at(o, 'screen'))
        if (sc != null) {
          setSigningIn(sc)
          return
        }
        if (bool(at(o, 'opened')) !== true) setCommand(plain(at(o, 'command')) ?? null)
      } catch (e) {
        store.problem = youWords(e)
      }
    })
  }

  const test = (id: string, model: string) => {
    setTesting(id)
    store.launch(async () => {
      try {
        const o = obj(await store.request('testEngine', { model }))
        if (o === undefined) return
        const message = plain(at(o, 'message')) ?? ''
        const words = bool(at(o, 'ok')) === true ? t('Funcionou: %@', message) : t('Falhou: %@', message)
        setTested((m) => ({ ...m, [id]: words }))
      } catch (e) {
        const words = youWords(e)
        setTested((m) => ({ ...m, [id]: words }))
      } finally {
        setTesting(null)
      }
    })
  }

  const disconnect = (kind: string) => {
    store.launch(async () => {
      try {
        switch (kind) {
          case 'github':
            await store.request('setGithubToken', { token: null })
            break
          case 'telegram':
            await store.request('unpairTelegram')
            await store.request('setTelegramToken', { token: null })
            break
          default:
            await store.request('setJevKey', { key: null })
        }
      } catch (e) {
        store.problem = t('Não consegui desconectar. %@', youWords(e))
      }
    })
  }

  const s = store.settings.raw
  const accountList = accounts(s)
  return (
    <Screen title={t('Contas e integrações')} onBack={() => nav.back()}>
      <YouList>
        {bool(at(s, 'managedLlm')) === true ? (
          youSection(
            { header: t('Inteligência artificial') },
            <YouRow>
              <Icon name={Icons.AutoAwesome} size={20} color={T.accent} />
              <Text style={[body(15), { color: T.text, flex: 1 }]}>{t('A IA já vem com este Tucano: sem login, sem chave e nada pra instalar.')}</Text>
            </YouRow>,
          )
        ) : (
          <>
            {youSection(
              { header: t('Onde os agentes rodam') },
              <>
                <YouRows
                  items={engines(s)}
                  keyOf={([id]) => id}
                  row={([id, e]) => {
                    const ok = e.installed === true && e.loggedIn === true
                    const m = testModel[id]
                    return (
                      <View style={{ alignSelf: 'stretch', paddingHorizontal: 16, paddingVertical: 10, gap: 6 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <Text style={[body(16, 'semibold'), { color: T.text, flex: 1 }]}>{id === 'endpoint' ? t('Endpoint próprio') : (engineNames[id] ?? id)}</Text>
                          {/* An endpoint is set up, not installed (an address and a key, in Settings on the computer or in the browser). */}
                          <Pill
                            text={e.installed !== true ? (id === 'endpoint' ? t('não configurado') : t('não instalado')) : e.loggedIn === true ? t('conectado') : t('sem login')}
                            color={ok ? T.good : T.warn}
                          />
                        </View>
                        {e.account != null ? <Text style={[body(12), { color: T.text2 }]}>{e.account}</Text> : null}
                        {e.warning != null ? <Text style={[body(12), { color: T.warn }]}>{e.warning}</Text> : null}
                        {e.version != null ? <Text style={[body(11), { color: T.text3 }]}>{t('versão %@', e.version)}</Text> : null}
                        {tested[id] != null ? <Text style={[body(12), { color: T.text2 }]}>{tested[id]}</Text> : null}
                        {id === 'endpoint' && e.loggedIn !== true ? (
                          <Text style={[body(12), { color: T.text3 }]}>
                            {t('OpenRouter, OmniRoute, Ollama… sem instalar nada. Configure em Configurações › Modelos, no computador ou no navegador.')}
                          </Text>
                        ) : null}
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          {id === 'endpoint' ? null : e.installed !== true ? (
                            <YouSmallButton title={t('Instalar')} onClick={() => signIn('installEngine', { engine: id })} />
                          ) : e.loggedIn !== true ? (
                            <YouSmallButton title={t('Entrar')} onClick={() => signIn('loginEngine', { engine: id, screen: true })} />
                          ) : null}
                          {e.installed === true && m != null ? (
                            <YouSmallButton title={testing === id ? t('Testando…') : t('Testar')} enabled={testing == null} onClick={() => test(id, m)} />
                          ) : null}
                        </View>
                      </View>
                    )
                  }}
                />
                <YouDivider />
                <YouAction title={t('Verificar de novo')} icon={Icons.Refresh} onClick={() => store.launch(() => store.perform('refreshEngines', {}, t('Não consegui verificar.')))} />
              </>,
            )}
            {youSection(
              { header: t('Contas'), footer: t('Outro login do Claude Code ou do Codex (o do trabalho, por exemplo), pra um agente usar.') },
              <>
                <YouRows
                  items={accountList}
                  keyOf={(a) => a.id}
                  row={(a) => (
                    <YouSwipeRow end={YouSwipe(t('Remover'), Icons.Delete, T.danger, () => setRemovingAccount(a))}>
                      <YouRow>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={[body(15, 'medium'), { color: T.text }]}>{a.name}</Text>
                          <Text style={[body(12), { color: T.text3 }]}>{`${engineNames[a.engine] ?? a.engine} · ${a.loggedIn === true ? (a.detail ?? t('conectada')) : t('sem login')}`}</Text>
                        </View>
                        {a.loggedIn !== true ? <YouSmallButton title={t('Entrar')} onClick={() => signIn('loginAccount', { id: a.id, screen: true })} /> : null}
                      </YouRow>
                    </YouSwipeRow>
                  )}
                />
                {accountList.length > 0 ? <YouDivider /> : null}
                <YouAction title={t('Adicionar conta')} icon={Icons.Add} onClick={() => setAddingAccount(true)} />
              </>,
            )}
          </>
        )}
        {youSection(
          { header: t('Integrações') },
          <>
            <IntegrationRow name="GitHub" state={github(s)} onConnect={() => setToken('github')} onDisconnect={() => setDisconnecting(['github', 'GitHub'])} />
            <YouDivider />
            <IntegrationRow name="Telegram" state={telegram(s)} onConnect={() => setToken('telegram')} onDisconnect={() => setDisconnecting(['telegram', 'Telegram'])} />
            {(() => {
              const code = plain(at(obj(at(s, 'telegram')), 'code'))
              return code !== undefined ? <YouText text={t('Pra parear, mande /start %@ pro bot.', code)} size={12} selectable /> : null
            })()}
            <YouDivider />
            <IntegrationRow
              name="Jev (TypeSafe)"
              state={bool(at(s, 'jevKey')) === true ? t('chave salva') : null}
              onConnect={() => setToken('jev')}
              onDisconnect={() => setDisconnecting(['jev', 'Jev (TypeSafe)'])}
            />
          </>,
        )}
        {youSection(
          { header: t('Time e backup') },
          <>
            <YouAction
              title={t('Exportar o time')}
              icon={Icons.Upload}
              onClick={() =>
                store.launch(async () => {
                  try {
                    const text = plain(await store.request('exportTeam')) ?? ''
                    await shareFiles([await youSharedFile(t('time-tucano.md'), text)])
                  } catch (e) {
                    store.problem = youWords(e)
                  }
                })
              }
            />
            <YouDivider />
            <YouAction
              title={t('Importar um time (Markdown)')}
              icon={Icons.Download}
              onClick={() =>
                importing(['text/markdown', 'text/plain', 'text/*', 'application/octet-stream'], async (data) => plain(await store.request('importTeam', { text: utf8Decode(data) })) ?? null)
              }
            />
            <YouDivider />
            <YouAction
              title={t('Importar agentes de outro app (.zip)')}
              icon={Icons.FolderZip}
              onClick={() => importing(['application/zip', 'application/x-zip-compressed'], async (data) => plain(await store.request('importAgents', { data: base64(data) })) ?? null)}
            />
            <YouDivider />
            <YouAction
              title={t('Fazer backup agora')}
              icon={Icons.Save}
              onClick={() =>
                store.launch(async () => {
                  try {
                    const done = plain(await store.request('backupNow')) ?? ''
                    const saved = [new Date().toLocaleString(L10n.locale), done].filter(Boolean).join(' · ')
                    setLastBackup(saved)
                    void AsyncStorage.setItem(key,saved).catch(() => {})
                    store.notice = t('Backup feito')
                  } catch (e) {
                    store.problem = youWords(e)
                  }
                })
              }
            />
            {lastBackup.length > 0 && <YouText text={t('Último backup feito por aqui') + ' · ' + lastBackup} size={13} selectable />}
          </>,
        )}
      </YouList>
      {pendingImport && <Confirm title={t('Confirmar importação')} message={pendingImport.message} action={t('Importar')}
        onDismiss={() => preview(null)} onConfirm={() => { pendingImport.confirm(); preview(null) }} />}

      {command != null ? (
        <Confirm
          title={t('Rode no servidor')}
          message={t('O servidor não tem tela: rode este comando no terminal dele (ssh) e volte aqui.\n\n%@', command)}
          action={t('Copiar comando')}
          cancel="OK"
          onDismiss={() => setCommand(null)}
          onConfirm={() => youCopy(command)}
        />
      ) : null}
      {removingAccount != null ? (
        <Confirm
          title={t('Remover a conta %@?', removingAccount.name)}
          message={t('Os agentes que usam essa conta voltam pra conta principal.')}
          action={t('Remover')}
          destructive
          onDismiss={() => setRemovingAccount(null)}
          onConfirm={() => store.launch(() => store.perform('removeAccount', { id: removingAccount.id }, t('Não consegui remover.')))}
        />
      ) : null}
      {disconnecting != null ? (
        <Confirm
          title={t('Desconectar %@?', disconnecting[1])}
          message={t('O token salvo é apagado. Pra conectar de novo, cole outro.')}
          action={t('Desconectar')}
          destructive
          onDismiss={() => setDisconnecting(null)}
          onConfirm={() => disconnect(disconnecting[0])}
        />
      ) : null}
      {addingAccount ? <AddAccountSheet onDismiss={() => setAddingAccount(false)} /> : null}
      {signingIn != null ? <LoginSheet screen={signingIn} name={engineNames[signingIn.engine] ?? signingIn.engine} onDismiss={() => setSigningIn(null)} /> : null}
      {token != null ? <TokenSheet kind={token} onDismiss={() => setToken(null)} /> : null}
    </Screen>
  )
}

/** A service the Tucano talks to: its state, connect or change; swiped, disconnect. */
function IntegrationRow({ name, state, onConnect, onDisconnect }: { name: string; state: string | null; onConnect: () => void; onDisconnect: () => void }) {
  const T = useTheme()
  return (
    <YouSwipeRow end={state != null ? YouSwipe(t('Desconectar'), Icons.LinkOff, T.danger, onDisconnect) : null}>
      <YouRow>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[body(15, 'medium'), { color: T.text }]}>{name}</Text>
          <Text style={[body(12), { color: state == null ? T.text3 : T.text2 }]}>{state ?? t('não conectado')}</Text>
        </View>
        <YouSmallButton title={state == null ? t('Conectar') : t('Trocar')} onClick={onConnect} />
      </YouRow>
    </YouSwipeRow>
  )
}

function github(s: Record<string, JSON>): string | null {
  const o = obj(at(s, 'github'))
  if (o === undefined) return null
  const user = plain(at(o, 'user'))
  return user !== undefined ? `@${user}` : (plain(at(o, 'error')) ?? null)
}

function telegram(s: Record<string, JSON>): string | null {
  const o = obj(at(s, 'telegram'))
  if (o === undefined) return null
  const chat = plain(at(o, 'chat'))
  if (chat !== undefined) return t('com %@', chat)
  const bot = plain(at(o, 'bot'))
  return bot !== undefined ? t('%@, falta parear', bot) : null
}

function engines(s: Record<string, JSON>): [string, EngineStatus][] {
  const o = obj(at(s, 'engines'))
  if (o === undefined) return []
  const order = ['claude', 'codex', 'opencode', 'pi', 'gemini', 'cursor', 'grok']
  const out: [string, EngineStatus][] = []
  for (const k of Object.keys(o)) {
    try {
      out.push([k, EngineStatus.decode(o[k])])
    } catch {}
  }
  const rank = (k: string) => {
    const i = order.indexOf(k)
    return i < 0 ? 9 : i
  }
  return out.sort((a, b) => rank(a[0]) - rank(b[0]))
}

function accounts(s: Record<string, JSON>): Account[] {
  const j = at(s, 'accounts')
  if (j === undefined) return []
  try {
    return Account.list(j)
  } catch {
    return []
  }
}

/** A sheet's form, scrolling, with room under it. */
function SheetColumn({ children }: { children?: ReactNode }) {
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
      {children}
    </ScrollView>
  )
}

/** Another login of Claude Code or Codex. Closes once the server added it; a refusal or no connection shows here. */
export function AddAccountSheet({ onDismiss }: { onDismiss: () => void }) {
  const store = useStore()
  const [engine, setEngine] = useState('claude')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <Sheet
      onDismiss={onDismiss}
      title={t('Nova conta')}
      confirm={t('Adicionar')}
      confirmEnabled={name.trim().length > 0}
      busy={busy}
      dismissable={!busy}
      onCancel={() => {
        if (!busy) onDismiss()
      }}
      onConfirm={() => {
        setBusy(true)
        setError(null)
        store.launch(async () => {
          try {
            await store.request('addAccount', { engine, name })
            onDismiss()
          } catch (e) {
            setError(t('Não consegui adicionar. %@', youWords(e)))
          } finally {
            setBusy(false)
          }
        })
      }}
    >
      <SheetColumn>
        <YouSection>
          <YouPicker
            title={t('De')}
            options={[
              ['claude', 'Claude Code'],
              ['codex', 'Codex'],
            ]}
            selected={engine}
            onSelect={setEngine}
          />
          <YouDivider />
          <YouField placeholder={t('Nome (ex.: Trabalho)')} value={name} onChange={setName} capitalization="words" />
        </YouSection>
        {error != null ? <YouErrorLine text={error} /> : null}
      </SheetColumn>
    </Sheet>
  )
}

/** A token for GitHub, Telegram's bot or Jev: checked by the service before it's kept. */
export function TokenSheet({ kind, onDismiss }: { kind: string; onDismiss: () => void }) {
  const store = useStore()
  const success = rememberYouSuccess()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const help =
    kind === 'github'
      ? t('Com ele o Tucano faz push e abre PRs. Use um token com acesso aos repositórios que o time mexe.')
      : kind === 'telegram'
        ? t('Crie um bot com o @BotFather e cole o token. Depois mande /start com o código que aparece.')
        : t('A chave da TypeSafe, pro Jev rotear e achar o que clicar.')
  return (
    <Sheet
      onDismiss={onDismiss}
      title={kind === 'github' ? 'GitHub' : kind === 'telegram' ? 'Telegram' : 'Jev'}
      confirm={t('Salvar')}
      confirmEnabled={value.length > 0 && !busy}
      busy={busy}
      onConfirm={() => {
        setBusy(true)
        store.launch(async () => {
          try {
            switch (kind) {
              case 'github':
                await store.request('setGithubToken', { token: value })
                break
              case 'telegram':
                await store.request('setTelegramToken', { token: value })
                break
              default:
                await store.request('setJevKey', { key: value })
            }
            success()
            onDismiss()
          } catch (e) {
            setError(youWords(e))
          } finally {
            setBusy(false)
          }
        })
      }}
    >
      <SheetColumn>
        <YouSection footer={help}>
          <YouField
            placeholder={kind === 'telegram' ? t('Token do bot (do @BotFather)') : kind === 'github' ? t('Token do GitHub') : t('Chave da TypeSafe')}
            value={value}
            onChange={setValue}
            secret
          />
        </YouSection>
        {error != null ? <YouErrorLine text={error} /> : null}
      </SheetColumn>
    </Sheet>
  )
}

/** Whether the screen is still there, for what an async step sets after it. */
function useAlive() {
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  return alive
}

/** The server's own Claude Code and Codex skills, to link: the agents read them from there. */
export function LocalSkillsSheet({ onDismiss }: { onDismiss: () => void }) {
  const store = useStore()
  const T = useTheme()
  const alive = useAlive()
  const [list, setList] = useState<LocalSkill[] | null>(null)
  const [linking, setLinking] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null) // shown here, inside the sheet
  const load = async () => {
    try {
      const l = await store.request('localSkills', {}, LocalSkill.list)
      if (!alive.current) return
      setList(l)
      setError(null)
    } catch (e) {
      if (alive.current) setError(youWords(e))
    }
  }
  useEffect(() => {
    void load()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const items = list ?? []
  return (
    <Sheet onDismiss={onDismiss} title={t('Do Claude Code e Codex')} cancel={null} confirm={t('Pronto')} onConfirm={onDismiss}>
      <View style={{ flex: 1 }}>
        <YouList refresh={load}>
          {error != null ? youSection(<YouErrorLine text={error} />) : null}
          {items.length > 0
            ? youSection(
                <YouRows
                  items={items}
                  keyOf={(sk) => sk.source}
                  row={(sk) => {
                    const linked = store.skills.some((x) => x.source === sk.source)
                    return (
                      <YouRow>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={[body(15, 'semibold'), { fontFamily: MONO, color: T.text }]}>{sk.name}</Text>
                          <Text numberOfLines={2} style={[body(12), { color: T.text2 }]}>{sk.description ?? ''}</Text>
                          <Text style={[body(11), { color: T.text3 }]}>{sk.origin ?? ''}</Text>
                        </View>
                        {linked ? (
                          <Icon name={Icons.Check} color={T.good} accessibilityLabel={t('Ligada')} />
                        ) : linking === sk.source ? (
                          <YouSpinner size={18} />
                        ) : (
                          <YouSmallButton
                            title={t('Ligar')}
                            enabled={linking == null}
                            onClick={() => {
                              setLinking(sk.source)
                              store.launch(async () => {
                                try {
                                  await store.request('linkSkill', { source: sk.source, agents: [] })
                                  setError(null)
                                } catch (e) {
                                  setError(t('Não consegui ligar %@. %@', sk.name, youWords(e)))
                                } finally {
                                  setLinking(null)
                                }
                              })
                            }}
                          />
                        )}
                      </YouRow>
                    )
                  }}
                />,
              )
            : null}
        </YouList>
        {list == null && error == null ? (
          <YouLoading />
        ) : list != null && list.length === 0 ? (
          <Centered>
            <YouUnavailable title={t('Nenhuma skill no servidor')} icon={Icons.AutoFixHigh} />
          </Centered>
        ) : null}
      </View>
    </Sheet>
  )
}

/** In the middle of what's around it, over it (Kotlin's `Modifier.align(Alignment.Center)` in a Box). */
function Centered({ children }: { children?: ReactNode }) {
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, justifyContent: 'center' }}>
      {children}
    </View>
  )
}

/** The MCP servers set up in the server's Claude Code, Codex or OpenCode, to bring in as connectors. */
export function HarnessMcpsSheet({ onDismiss }: { onDismiss: () => void }) {
  const store = useStore()
  const T = useTheme()
  const alive = useAlive()
  const [list, setList] = useState<HarnessMcp[] | null>(null)
  const [bringing, setBringing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null) // shown here, inside the sheet
  const load = async () => {
    try {
      const l = await store.request('harnessMcps', {}, HarnessMcp.list)
      if (!alive.current) return
      setList(l)
      setError(null)
    } catch (e) {
      if (alive.current) setError(youWords(e))
    }
  }
  useEffect(() => {
    void load()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const items = list ?? []
  return (
    <Sheet onDismiss={onDismiss} title={t('Do Claude Code e Codex')} cancel={null} confirm={t('Pronto')} onConfirm={onDismiss}>
      <View style={{ flex: 1 }}>
        <YouList refresh={load}>
          {error != null ? youSection(<YouErrorLine text={error} />) : null}
          {items.length > 0
            ? youSection(
                <YouRows
                  items={items}
                  keyOf={(m) => m.key}
                  row={(m) => (
                    <YouRow>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[body(15, 'semibold'), { color: T.text }]}>{m.name}</Text>
                        <Text numberOfLines={1} style={[body(12), { fontFamily: MONO, color: T.text3 }]}>{m.address ?? ''}</Text>
                        {m.missing != null && m.missing.length > 0 ? <Text style={[body(11), { color: T.warn }]}>{t('Precisa de: %@', m.missing.join(', '))}</Text> : null}
                      </View>
                      {m.added === true ? (
                        <Icon name={Icons.Check} color={T.good} accessibilityLabel={t('Trazido')} />
                      ) : bringing === m.key ? (
                        <YouSpinner size={18} />
                      ) : (
                        <YouSmallButton
                          title={t('Trazer')}
                          enabled={bringing == null}
                          onClick={() => {
                            setBringing(m.key)
                            store.launch(async () => {
                              try {
                                await store.request('importHarnessMcp', { key: m.key })
                                setError(null)
                                await load()
                              } catch (e) {
                                setError(t('Não consegui trazer %@. %@', m.name, youWords(e)))
                              } finally {
                                setBringing(null)
                              }
                            })
                          }}
                        />
                      )}
                    </YouRow>
                  )}
                />,
              )
            : null}
        </YouList>
        {list == null && error == null ? (
          <YouLoading />
        ) : list != null && list.length === 0 ? (
          <Centered>
            <YouUnavailable title={t('Nada configurado no servidor')} icon={Icons.Extension} />
          </Centered>
        ) : null}
      </View>
    </Sheet>
  )
}

/**
 * A harness's sign-in on a Tucano server (Claude Code, Codex, Gemini…): the server runs the CLI's
 * own login in a terminal of its own, and this shows its screen, the page to open and the code to
 * type there, and sends back what the person types. (LoginSheet.swift)
 */
export function LoginSheet({ screen, name, onDismiss }: { screen: LoginScreen; name: string; onDismiss: () => void }) {
  const store = useStore()
  const T = useTheme()
  const dark = useDark()
  const alive = useAlive()
  const [sc, setScState] = useState(screen)
  const scRef = useRef(sc)
  const setSc = (v: LoginScreen) => {
    scRef.current = v
    setScState(v)
  }
  // A new screen given (another sign-in): this one starts from it.
  const given = useRef(screen.id)
  if (given.current !== screen.id) {
    given.current = screen.id
    scRef.current = screen
    setScState(screen)
  }
  const [text, setText] = useState('')
  const [copied, setCopied] = useState(false)
  const running = sc.state === 'running'
  const accent = T.panel

  const input = (p: Record<string, JSON>) => {
    const params: Record<string, JSON> = { ...p, id: scRef.current.id }
    store.launch(async () => {
      try {
        const now = loginScreenOf(await store.request('loginInput', params))
        if (now != null && alive.current) setSc(now)
      } catch (e) {
        store.problem = youWords(e)
      }
    })
  }
  const send = (value: string) => {
    const v = value.trim()
    setText('')
    input(v.length === 0 ? { enter: true } : { text: v, enter: true })
  }
  const again = () => {
    const cur = scRef.current
    const method = cur.account == null ? 'loginEngine' : 'loginAccount'
    const params: Record<string, JSON> = cur.account != null ? { id: cur.account, screen: true } : { engine: cur.engine, screen: true }
    store.launch(async () => {
      try {
        const o = obj(await store.request(method, params))
        if (o === undefined) return
        const next = loginScreenOf(at(o, 'screen'))
        if (next == null || !alive.current) return
        setCopied(false)
        setSc(next)
      } catch (e) {
        store.problem = youWords(e)
      }
    })
  }

  // How it goes, every second while it runs; once in, the harnesses are checked again.
  useEffect(() => {
    let active = true
    void (async () => {
      while (active && scRef.current.state === 'running') {
        await delay(1000)
        if (!active) return
        let now: LoginScreen | null = null
        try {
          now = loginScreenOf(await store.request('loginScreen'))
        } catch {
          now = null
        }
        if (!active) return
        if (now == null) continue
        // Another sign-in started (one at a time): this one is over.
        if (now.id !== scRef.current.id) {
          setSc(scRef.current.copy({ state: 'cancelled', error: t('Outro login começou no lugar deste.') }))
          break
        }
        setSc(now)
      }
      if (active && scRef.current.state === 'done') await store.perform('refreshEngines', {}, t('Não consegui verificar.'))
    })()
    return () => {
      active = false
    }
  }, [sc.id, store])

  // The terminal: dark in both looks, as a terminal is.
  const terminal = dark ? T.raised : T.ink
  const ink = dark ? T.text : T.onInk
  const screenLabel = t('A tela do login')

  return (
    <Sheet
      onDismiss={onDismiss}
      title={t('Entrar no %@', name)}
      cancel={null}
      confirm={running ? t('Cancelar') : t('Fechar')}
      onConfirm={() => {
        if (running) {
          const id = sc.id
          store.launch(async () => {
            try {
              await store.request('stopLogin', { id })
            } catch {}
          })
        }
        onDismiss()
      }}
      dismissable={!running}
      onCancel={() => {
        if (!running) onDismiss()
      }}
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 16 }}>
        {sc.state === 'done' ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name={Icons.CheckCircle} color={T.good} />
            <Text style={[body(17, 'semibold'), { color: T.good, flexShrink: 1 }]}>{t('Pronto: o %@ está conectado.', name)}</Text>
          </View>
        ) : running ? (
          <>
            <Text style={[body(15), { color: T.text2 }]}>
              {sc.hint ??
                (sc.code != null
                  ? t('Abra a página, entre na sua conta e digite o código abaixo.')
                  : t('Abra a página e entre na sua conta. Se ela mostrar um código no fim, copie e cole aqui embaixo.'))}
            </Text>
            {sc.url != null ? <BigButton title={t('Abrir a página de login')} icon={Icons.Language} onClick={() => youOpenInApp(sc.url ?? '', accent)} /> : null}
            {sc.code != null
              ? (() => {
                  const code = sc.code
                  return (
                    <Pressable
                      onPress={() => {
                        youCopy(code)
                        setCopied(true)
                      }}
                      accessible
                      accessibilityRole="button"
                      accessibilityLabel={t('Código %@. Toque para copiar.', code)}
                      android_ripple={{ color: alpha(T.text, 0.12) }}
                      style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', borderRadius: 12, overflow: 'hidden', backgroundColor: T.panel, padding: 12 }}
                    >
                      <Text style={[body(22, 'semibold'), { fontFamily: MONO, color: T.text, flex: 1 }]}>{code}</Text>
                      <Icon name={copied ? Icons.Check : Icons.ContentCopy} size={18} color={T.actionText} />
                      <View style={{ width: 6 }} />
                      <Text style={[body(15), { color: T.actionText }]}>{copied ? t('Copiado') : t('Copiar')}</Text>
                    </Pressable>
                  )
                })()
              : null}
          </>
        ) : null}

        <Text
          selectable
          accessibilityLabel={screenLabel}
          style={[body(11), { fontFamily: MONO, color: ink, alignSelf: 'stretch', backgroundColor: terminal, borderRadius: 10, overflow: 'hidden', padding: 10 }]}
        >
          {sc.lines.length === 0 ? t('Abrindo…') : sc.lines.join('\n')}
        </Text>

        {running ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1, borderRadius: 10, overflow: 'hidden', backgroundColor: T.panel }}>
                <YouField
                  placeholder={t('Cole o código ou digite aqui')}
                  value={text}
                  onChange={setText}
                  mono
                  capitalization="none"
                  autocorrect={false}
                  imeAction="send"
                  onDone={() => send(text)}
                />
              </View>
              <YouSmallButton title={t('Enviar')} onClick={() => send(text)} />
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <KeyButton icon={Icons.ArrowUpward} label={t('Para cima')} onClick={() => input({ key: 'up' })} />
              <KeyButton icon={Icons.ArrowDownward} label={t('Para baixo')} onClick={() => input({ key: 'down' })} />
              <KeyButton icon={Icons.AutoMirrored.Rounded.KeyboardReturn} label="Enter" onClick={() => input({ key: 'enter' })} />
              <KeyButton icon={null} label="Esc" onClick={() => input({ key: 'esc' })} />
            </View>
          </>
        ) : null}

        {sc.state === 'failed' || sc.state === 'cancelled' ? (
          <>
            <Text style={[body(15), { color: T.warn }]}>{sc.error ?? t('O login foi interrompido.')}</Text>
            <View style={{ alignSelf: 'flex-start' }}>
              <PillButton title={t('Tentar de novo')} icon={Icons.Refresh} fill={T.action} text={T.onAction} onClick={again} />
            </View>
          </>
        ) : null}
      </ScrollView>
    </Sheet>
  )
}

/** A key of the terminal's (↑, ↓, Enter, Esc). */
function KeyButton({ icon, label, onClick }: { icon: IconName | null; label: string; onClick: () => void }) {
  const T = useTheme()
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{ flex: 1, minHeight: 34, borderRadius: 999, overflow: 'hidden', backgroundColor: T.chip, alignItems: 'center', justifyContent: 'center' }}
    >
      {icon != null ? <Icon name={icon} size={16} color={T.actionText} /> : <Text style={[body(13, 'semibold'), { color: T.actionText }]}>{label}</Text>}
    </Pressable>
  )
}
