import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useNav, Route } from '../app/Nav';
import { Refusal, useStore, type Store } from '../app/Store';
import { arr, bool, obj, plain, str, type Connector, type ConnectorTool, type JSON } from '../core/Models';
import { Field, Icon, Icons, Pill, PillButton } from '../ui/Design';
import { Confirm, Screen, Sheet } from '../ui/Scaffolds';
import { alpha, body, display, Theme, useTheme, type Color, type Palette } from '../ui/Theme';
import { t, tpAt } from '../ui/L10n';
import {
  rememberYouSuccess,
  YouAction,
  YouBarMenu,
  YouDivider,
  YouErrorLine,
  YouField,
  YouList,
  YouLoading,
  YouMenuItem,
  YouPicker,
  YouRow,
  YouRows,
  YouSection,
  YouSpinner,
  YouSwitch,
  YouToggle,
  YouText,
  YouUnavailable,
  youOpenInApp,
  youOpenOutside,
  youPaste,
  youWords,
} from './YouForms';
import { HarnessMcpsSheet } from './Advanced';

const Mono = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

/** Java's String.CASE_INSENSITIVE_ORDER: each character up, then down, compared. */
function caseInsensitive(a: string, b: string): number {
  const x = a.toUpperCase().toLowerCase();
  const y = b.toUpperCase().toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
}

/** The connectors: what each can reach, and whether it's on. (ConnectorScreens.swift) */
export function ConnectorsScreen() {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [shopping, setShopping] = useState(false);

  const list = [...store.connectors].sort((a, b) => caseInsensitive(a.name, b.name));
  return (
    <>
      <Screen
        title={t('Conectores')}
        onBack={() => nav.back()}
        actions={
          <YouBarMenu
            icon={Icons.Add}
            label={t('Conectar um serviço')}
            items={[
              new YouMenuItem(t('Conectar um serviço'), Icons.Apps, false, () => setShopping(true)),
              new YouMenuItem(t('Pelo endereço'), Icons.Link, false, () => setAdding(true)),
              new YouMenuItem(t('Trazer do Claude Code ou Codex'), Icons.Download, false, () => setImporting(true)),
            ]}
            onTap={() => setShopping(true)}
          />
        }
      >
        <YouList>
          {list.length > 0 ? (
            <YouSection>
              <YouRows
                items={list}
                row={(c: Connector) => {
                  const color = connectorColor(T, c.status);
                  const fresh = c.tools.filter((x) => x.isNew).length;
                  const n = c.tools.filter((x) => x.enabled).length;
                  return (
                    <YouRow onClick={() => nav.open(Route.Connector(c.id))}>
                      <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: alpha(color, 0.12), alignItems: 'center', justifyContent: 'center' }}>
                        <Icon name={Icons.Extension} size={19} color={color} />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[body(16, 'medium'), { color: T.text }]}>{c.name}</Text>
                        <Text style={[body(12), { color: T.text3 }]}>
                          {c.tools.length === 0 ? connectorWord(c.status) : tpAt('%@ · %lld ferramentas', n, connectorWord(c.status), n)}
                        </Text>
                      </View>
                      {fresh > 0 ? <Pill text={t('%lld novas', fresh)} color={T.accent} /> : null}
                      <Icon name={Icons.ChevronRight} size={18} color={T.text3} />
                    </YouRow>
                  );
                }}
              />
            </YouSection>
          ) : null}
          {list.length === 0 ? (
            <View style={{ paddingTop: 40 }}>
              <YouUnavailable
                title={t('Nenhum conector')}
                icon={Icons.Extension}
                detail={t('Conectores dão ao time acesso a outros serviços: Gmail, Agenda, Notion, GitHub…')}
                action={t('Conectar um serviço')}
                onAction={() => setShopping(true)}
              />
            </View>
          ) : null}
        </YouList>
      </Screen>
      {adding ? <AddConnectorSheet onDismiss={() => setAdding(false)} /> : null}
      {shopping ? <ConnectorStoreSheet onDismiss={() => setShopping(false)} /> : null}
      {importing ? <HarnessMcpsSheet onDismiss={() => setImporting(false)} /> : null}
    </>
  );
}

/** The words for a connector's state. */
function connectorWord(s: string): string {
  switch (s) {
    case 'connected': return t('Conectado');
    case 'connecting': return t('Conectando…');
    case 'needs_auth': return t('Precisa entrar');
    case 'error': return t('Com erro');
    case 'disconnected': return t('Desconectado');
    default: return s;
  }
}

function connectorColor(T: Palette, s: string): Color {
  return s === 'connected' ? T.good : s === 'error' ? T.danger : T.warn;
}

/** One connector: its state, signing in again, its token, its tools (on or off, which ones are risky). */
export function ConnectorScreen({ id }: { id: string }) {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const success = rememberYouSuccess();
  const [token, setToken] = useState('');
  const [signingIn, setSigningIn] = useState<ConnectorSignIn | null>(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [authorizingNow, setAuthorizingNow] = useState(false);
  const c = store.connectors.find((x) => x.id === id) ?? null;

  const addr = c != null ? (c.url ?? c.command) : null;
  return (
    <>
      <Screen title={c?.name ?? ''} onBack={() => nav.back()}>
        {c == null ? null : (
          <YouList>
            <YouSection>
              <YouRow>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: connectorColor(T, c.status) }} />
                <Text style={[body(17, 'semibold'), { color: T.text, flex: 1 }]}>{connectorWord(c.status)}</Text>
                <Text style={[body(12), { color: T.text3 }]}>{c.kind === 'stdio' ? t('comando') : t('remoto')}</Text>
              </YouRow>
              {addr != null ? (
<YouText text={addr} size={12} mono selectable />
              ) : null}
              {c.error != null ? <YouText text={c.error} color={T.danger} /> : null}
              {(c.status === 'error' || c.status === 'needs_auth') && <YouText text={c.auth === 'oauth'
                ? t('Entre novamente para renovar o acesso. Depois, reconecte o serviço.')
                : c.auth === 'token' ? t('Confira o token e reconecte o serviço.') : t('Confira o endereço ou comando antes de reconectar.')} />}
              {c.auth === 'oauth' ? (
                <>
                  <YouDivider />
                  <YouAction
                    title={c.status === 'needs_auth' ? t('Entrar') : t('Entrar de novo')}
                    icon={Icons.VpnKey}
                    enabled={!authorizingNow}
                    onClick={() => {
                      setAuthorizingNow(true);
                      setError(null);
                      setInfo(null);
                      store.launch(async () => {
                        try {
                          const url = await store.authorizeConnector(c.id);
                          if (url != null) setSigningIn(new ConnectorSignIn(c.id, url));
                          else setInfo(ConnectorSignIn.noPage(store, c.id));
                        } catch (e) {
                          setError(youWords(e));
                        } finally {
                          setAuthorizingNow(false);
                        }
                      });
                    }}
                  />
                  {info != null ? <YouText text={info} /> : null}
                </>
              ) : null}
              <YouDivider />
              <YouAction
                title={t('Reconectar')}
                icon={Icons.Refresh}
                onClick={() => {
                  store.launch(() => store.perform('reconnectConnector', { id: c.id }, t('Não consegui reconectar.')));
                }}
              />
            </YouSection>
            {c.auth === 'token' ? (
              <YouSection header={t('Token')} footer={t('O token fica guardado no seu Tucano; o app não mostra o atual.')}>
                <YouField placeholder={t('Novo token')} value={token} onChange={setToken} secret />
                <YouDivider />
                <YouAction
                  title={t('Trocar token')}
                  enabled={token.length > 0}
                  onClick={() => {
                    store.launch(async () => {
                      try {
                        await store.setConnectorToken(c.id, token);
                        setToken('');
                        success();
                      } catch (e) {
                        setError(youWords(e));
                      }
                    });
                  }}
                />
              </YouSection>
            ) : null}
            {error != null ? (
              <YouSection>
                <YouText text={error} color={T.danger} />
              </YouSection>
            ) : null}
            {c.views != null ? (
              <YouSection
                footer={[
                  t('Mostra os resultados deste conector como páginas embaixo da resposta, quando ele tem uma. Desligado, as respostas são só texto.'),
                  ...(c.views.domains.length > 0 ? [t('Pode carregar de: %@.', c.views.domains.join(', '))] : []),
                ].join('\n')}
              >
                <YouToggle title={t('Telas interativas')} checked={c.views.on} onChange={(on: boolean) => store.launch(() => store.setConnectorViews(c.id, on))} />
              </YouSection>
            ) : null}
            {c.tools.length > 0 ? (
              <YouSection
                header={t('Ferramentas')}
                footer={t('Desligada, nenhum agente usa. Arriscada: pede pra você segurar o botão pra aprovar, toda vez.')}
              >
                <YouRows items={c.tools} row={(tool: ConnectorTool) => <ToolRow store={store} c={c} tool={tool} />} />
              </YouSection>
            ) : null}
            <YouSection>
              <YouAction title={t('Remover conector')} color={T.danger} onClick={() => setRemoving(true)} />
            </YouSection>
          </YouList>
        )}
      </Screen>
      {signingIn != null ? <ConnectorSignInSheet signIn={signingIn} onDismiss={() => setSigningIn(null)} /> : null}
      {removing && c != null ? (
        <Confirm
          title={t('Remover %@?', c.name)}
          message={t('Os agentes perdem o acesso ao que ele alcança.')}
          action={t('Remover')}
          destructive
          onDismiss={() => setRemoving(false)}
          onConfirm={() => {
            store.launch(() => store.perform('removeConnector', { id: c.id }, t('Não consegui remover.')));
            nav.back();
          }}
        />
      ) : null}
    </>
  );
}

function ToolRow({ store, c, tool }: { store: Store; c: Connector; tool: ConnectorTool }) {
  const T = useTheme();
  const cls = tool.cls === 'read' ? t('lê') : tool.cls === 'write' ? t('escreve') : tool.cls === 'sensitive' ? t('sensível') : tool.cls;
  return (
    <View style={{ alignSelf: 'stretch', paddingHorizontal: 16, paddingVertical: 10, gap: 6 }}>
      <Pressable
        onPress={() => store.launch(() => store.updateTool(c.id, tool.name, { enabled: !tool.enabled }))}
        style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 6 }}
      >
        <Text style={[body(15, 'medium'), { fontFamily: Mono, color: T.text, flexShrink: 1 }]}>{tool.name}</Text>
        {tool.isNew ? <Pill text={t('nova')} color={T.accent} /> : null}
        <View style={{ flex: 1 }} />
        <YouSwitch checked={tool.enabled} onChange={(on: boolean) => store.launch(() => store.updateTool(c.id, tool.name, { enabled: on }))} />
      </Pressable>
      {tool.description.length > 0 ? (
        <Text numberOfLines={3} style={[body(12), { color: T.text3 }]}>{tool.description}</Text>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pill text={cls} color={tool.cls === 'read' ? T.good : tool.cls === 'sensitive' ? T.danger : T.warn} />
        <View style={{ flex: 1 }} />
        {tool.cls !== 'read' ? (
          <PillButton
            title={tool.highRisk ? t('Arriscada') : t('Marcar arriscada')}
            icon={tool.highRisk ? Icons.GppMaybe : Icons.Shield}
            fill={T.chip}
            text={tool.highRisk ? T.danger : T.text3}
            onClick={() => store.launch(() => store.updateTool(c.id, tool.name, { highRisk: !tool.highRisk }))}
          />
        ) : null}
      </View>
    </View>
  );
}

/** java.net.URI(s).scheme: null when it isn't a URI at all (a space, a quote…) or has no scheme. */
function uriScheme(s: string): string | null {
  if (/[\s"<>{}|\\^`]/.test(s)) return null;
  const m = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(s);
  return m ? m[1] : null;
}

/** A new connector: an address (or a command on the server), and how it signs in. */
export function AddConnectorSheet({ onDismiss }: { onDismiss: () => void }) {
  const store = useStore();
  const T = useTheme();
  const success = rememberYouSuccess();
  const [name, setName] = useState('');
  const [kind, setKind] = useState('remote');
  const [url, setUrl] = useState('');
  const [command, setCommand] = useState('');
  const [auth, setAuth] = useState('none');
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<string | null>(null); // already on the server: a retry only signs in, it doesn't add a second one
  const [signingIn, setSigningIn] = useState<ConnectorSignIn | null>(null);

  const canAdd = name.trim().length > 0 && (kind === 'remote'
    ? (uriScheme(url.trim())?.startsWith('http') === true) && (auth !== 'token' || token.length > 0)
    : command.trim().length > 0);

  const add = () => {
    setBusy(true);
    const input: Record<string, JSON> = { name: name.trim(), kind };
    if (kind === 'remote') {
      input.url = url.trim();
      input.auth = auth;
      if (auth === 'token') input.token = token;
    } else {
      const parts = command.split(' ').filter((p) => p.length > 0);
      input.command = parts[0] ?? '';
      input.args = parts.slice(1);
    }
    setError(null);
    // `added`, as this call sees it (the state changes only on the next render).
    let id: string | null = added;
    store.launch(async () => {
      try {
        if (id == null) {
          id = (await store.addConnector(input)) ?? '';
          setAdded(id);
          success();
        }
        if (auth !== 'oauth' || kind !== 'remote' || id.length === 0) { onDismiss(); return; }
        const page = await store.authorizeConnector(id);
        const words = page == null ? ConnectorSignIn.noPage(store, id) : null;
        if (page != null) setSigningIn(new ConnectorSignIn(id, page));
        else if (words != null) setInfo(words);
        else onDismiss();
      } catch (e) {
        setError(id == null ? youWords(e) : t('O conector foi adicionado, mas não consegui abrir a página pra entrar. %@', youWords(e)));
      } finally {
        setBusy(false);
      }
    });
  };

  const isNew = added == null;
  return (
    <>
      <Sheet
        onDismiss={onDismiss}
        title={t('Novo conector')}
        cancel={isNew ? t('Cancelar') : t('Fechar')}
        confirm={isNew ? t('Adicionar') : info == null ? t('Entrar') : null}
        confirmEnabled={isNew ? canAdd : true}
        busy={busy}
        dismissable={!busy}
        onCancel={() => { if (!busy) onDismiss(); }}
        onConfirm={add}
      >
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
          <YouSection>
            <YouField placeholder={t('Nome (ex.: Linear)')} value={name} onChange={setName} enabled={isNew} capitalization="words" />
            <YouDivider />
            <YouPicker
              title={t('Tipo')}
              options={[['remote', t('Endereço (remoto)')], ['stdio', t('Comando no servidor')]]}
              selected={kind}
              enabled={isNew}
              onSelect={setKind}
            />
          </YouSection>
          {kind === 'remote' ? (
            <YouSection header={t('Endereço')} footer={auth === 'oauth' ? t('Depois de adicionar, abre a página do serviço pra você entrar.') : null}>
              <YouField
                placeholder="https://mcp.exemplo.com/mcp"
                value={url}
                onChange={setUrl}
                enabled={isNew}
                keyboard="uri"
                capitalization="none"
                autocorrect={false}
              />
              <YouDivider />
              <YouPicker
                title={t('Login')}
                options={[['none', t('Nenhum')], ['token', t('Token')], ['oauth', t('Entrar com a conta (OAuth)')]]}
                selected={auth}
                enabled={isNew}
                onSelect={setAuth}
              />
              {auth === 'token' ? (
                <>
                  <YouDivider />
                  <YouField placeholder={t('Token')} value={token} onChange={setToken} secret enabled={isNew} />
                </>
              ) : null}
            </YouSection>
          ) : (
            <YouSection header={t('Comando')} footer={t('Roda no seu servidor. Variáveis com segredos se ajustam no Tucano completo.')}>
              <YouField placeholder="npx -y @exemplo/mcp" value={command} onChange={setCommand} mono size={15} capitalization="none" autocorrect={false} />
            </YouSection>
          )}
          {info != null ? (
            <YouSection>
              <YouText text={info} />
            </YouSection>
          ) : null}
          {error != null ? (
            <YouSection>
              <YouText text={error} color={T.danger} />
            </YouSection>
          ) : null}
        </ScrollView>
      </Sheet>
      {signingIn != null ? <ConnectorSignInSheet signIn={signingIn} onDismiss={() => { setSigningIn(null); onDismiss(); }} /> : null}
    </>
  );
}

/** A connector to sign in, and the service's page for it. */
export class ConnectorSignIn {
  constructor(readonly id: string, readonly url: string) {}

  /**
   * What to say when authorizeConnector brought no page: a Tucano on a computer opens it there,
   * in that computer's browser; a connector that renewed its sign-in needs nothing. Null: it's on.
   */
  static noPage(store: Store, id: string): string | null {
    const c = store.connectors.find((x) => x.id === id);
    if (c?.status === 'connected') return null;
    if (c?.status === 'error' && c.error != null && c.error.length > 0) return c.error;
    return t('A página pra entrar abriu no computador onde o Tucano está. Entre por lá: o conector liga sozinho.');
  }
}

/**
 * Signing a connector in from the phone (as the web page's OAuthDialog). On a server with its https
 * address, the service sends the person back to the server, and this closes once the connector is on.
 * Otherwise the service ends on the server's own 127.0.0.1, which the phone can't open: that address
 * is copied from the browser and pasted here (finishConnectorAuth).
 */
export function ConnectorSignInSheet({ signIn, onDismiss }: { signIn: ConnectorSignIn; onDismiss: () => void }) {
  const store = useStore();
  const T = useTheme();
  const success = rememberYouSuccess();
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = store.connectors.find((x) => x.id === signIn.id) ?? null;
  const panel = T.panel;

  // The service sends the person back to the server itself: its https address, not 127.0.0.1.
  const automatic = useMemo(() => {
    let host: string | null = null;
    try {
      const redirect = new URL(signIn.url).searchParams.get('redirect_uri');
      if (redirect != null) host = new URL(redirect).hostname || null;
    } catch {
      host = null;
    }
    return host != null && !['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host);
  }, [signIn.url]);

  // Connected some other way (the server got the answer itself): nothing left to paste.
  const status = c?.status;
  const lastStatus = useRef(status);
  const latest = useRef({ success, onDismiss });
  latest.current = { success, onDismiss };
  useEffect(() => {
    if (status === lastStatus.current) return;
    lastStatus.current = status;
    if (status === 'connected') { latest.current.success(); latest.current.onDismiss(); }
  }, [status]);

  const finish = () => {
    setBusy(true);
    setError(null);
    store.launch(async () => {
      try {
        if ((await store.request('finishConnectorAuth', { url: pasted.trim() })) === true) {
          success();
          onDismiss();
        } else {
          setError(t('Esse pedido de autorização expirou. Feche e toque em Entrar de novo.'));
        }
      } catch (e) {
        setError(youWords(e));
      } finally {
        setBusy(false);
      }
    });
  };

  return (
    <Sheet
      onDismiss={onDismiss}
      title={t('Conectar %@', c?.name ?? t('o conector'))}
      confirm={automatic ? null : t('Concluir')}
      confirmEnabled={pasted.trim().length > 0}
      busy={busy}
      dismissable={!busy}
      onCancel={() => { if (!busy) onDismiss(); }}
      onConfirm={finish}
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
        <YouSection>
          <YouText text={t('1. Abra a página de autorização e permita o acesso.')} color={T.text} />
          <YouDivider />
          <YouAction
            title={t('Abrir a página de autorização')}
            icon={Icons.Language}
            onClick={() => {
              // The browser itself when the address has to be copied: its bar shows it whole.
              if (automatic) youOpenInApp(signIn.url, panel);
              else youOpenOutside(signIn.url);
            }}
          />
        </YouSection>
        {automatic ? (
          <YouSection>
            <YouText text={t('2. Depois de permitir, volte pra cá: o Tucano conecta sozinho e esta tela fecha.')} color={T.text} />
          </YouSection>
        ) : (
          <YouSection
            header={t('2. Cole aqui o endereço em que ela terminou')}
            footer={t('Depois de permitir, o navegador vai pra um endereço que começa com http://127.0.0.1 e diz que não consegue abrir a página. É normal: o Tucano está no servidor. Toque na barra de endereço, copie o endereço inteiro e cole aqui.')}
          >
            <YouField
              placeholder="http://127.0.0.1:…/oauth/callback?code=…"
              value={pasted}
              onChange={setPasted}
              mono
              size={15}
              singleLine={false}
              minLines={2}
              keyboard="uri"
              capitalization="none"
              autocorrect={false}
            />
            <YouDivider />
            <YouAction
              title={t('Colar')}
              icon={Icons.ContentPaste}
              onClick={() => { void youPaste().then((s) => { if (s != null) setPasted(s); }); }}
            />
          </YouSection>
        )}
        {error != null ? (
          <YouSection>
            <YouText text={error} color={T.danger} />
          </YouSection>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

// MARK: the store

/** The connector store's list, as the Tucano sends it (connectorCatalog). */
class Catalog {
  constructor(readonly categories: [string, string][], readonly entries: CatalogItem[], readonly added: string[]) {}

  static decode(json: JSON): Catalog {
    const o = obj(json);
    if (o === undefined) throw new Error('catalog');
    const catList = arr(o.categories);
    if (catList === undefined) throw new Error('categories');
    const cats: [string, string][] = [];
    for (const c of catList) {
      const co = obj(c);
      if (co === undefined) continue;
      const cid = str(co.id);
      if (cid === undefined) continue;
      cats.push([cid, str(co.name) ?? '']);
    }
    const entryList = arr(o.entries);
    if (entryList === undefined) throw new Error('entries');
    const entries = entryList.map((e) => CatalogItem.decode(e));
    const added = (arr(o.added) ?? []).map((a) => str(a)).filter((a): a is string => a !== undefined);
    return new Catalog(cats, entries, added);
  }
}

class CatalogField {
  constructor(readonly id: string, readonly label: string, readonly placeholder: string, readonly hint: string | null, readonly secret: boolean | null) {}
}

class CatalogItem {
  constructor(
    readonly id: string,
    readonly name: string,
    readonly category: string,
    readonly about: string,
    readonly auth: string,
    readonly fields: CatalogField[] | null,
    readonly app: string | null,
    readonly warning: string | null,
    readonly note: string | null,
    readonly runs: string | null,
  ) {}

  static decode(json: JSON): CatalogItem {
    const o = obj(json);
    if (o === undefined) throw new Error('entry');
    const need = (k: string): string => {
      const v = str(o[k]);
      if (v === undefined) throw new Error(k);
      return v;
    };
    const fieldList = arr(o.fields);
    return new CatalogItem(
      need('id'), need('name'), need('category'), need('about'), need('auth'),
      fieldList === undefined ? null : fieldList.map((f) => {
        const fo = obj(f);
        if (fo === undefined) throw new Error('field');
        return new CatalogField(str(fo.id) ?? '', str(fo.label) ?? '', str(fo.placeholder) ?? '', str(fo.hint) ?? null, bool(fo.secret) ?? null);
      }),
      str(o.app) ?? null, str(o.warning) ?? null, str(o.note) ?? null, str(o.runs) ?? null,
    );
  }
}

class OwnAppGuide {
  constructor(
    readonly title: string,
    readonly lead: string,
    readonly steps: [string, string | null, string | null][], // text, link, linkText
    readonly idLabel: string,
    readonly idPlaceholder: string,
    readonly secretLabel: string,
    readonly secretPlaceholder: string,
    readonly notes: string[],
  ) {}

  static decode(json: JSON): OwnAppGuide {
    const o = obj(json);
    if (o === undefined) throw new Error('guide');
    const s = (k: string): string => str(o[k]) ?? '';
    return new OwnAppGuide(
      s('title'), s('lead'),
      (arr(o.steps) ?? []).map((st): [string, string | null, string | null] => {
        const so = obj(st);
        return [str(so?.text) ?? '', str(so?.link) ?? null, str(so?.linkText) ?? null];
      }),
      s('idLabel'), s('idPlaceholder'), s('secretLabel'), s('secretPlaceholder'),
      (arr(o.notes) ?? []).map((n) => str(n)).filter((n): n is string => n !== undefined),
    );
  }
}

/** The marks over letters (\p{Mn}); the combining block where the engine has no Unicode classes. */
const marks: RegExp = (() => {
  try {
    return new RegExp('\\p{Mn}+', 'gu');
  } catch {
    return /[̀-ͯ]+/g;
  }
})();

function fold(s: string): string {
  return s.normalize('NFD').replace(marks, '').toLowerCase();
}

/**
 * The connector store, as on the computer: Gmail, Agenda, Notion, Linear… found by name or by what
 * they do, and connected with a tap: the service's own sign-in opens here (in a Custom Tab). The
 * list comes from the Tucano (connectorCatalog), so it's always the one it can connect. (ConnectorStore.swift)
 */
export function ConnectorStoreSheet({ onDismiss }: { onDismiss: () => void }) {
  const store = useStore();
  const T = useTheme();
  const success = rememberYouSuccess();
  const [catalog, setCatalogState] = useState<Catalog | null>(null);
  const catalogNow = useRef<Catalog | null>(null);
  const setCatalog = (c: Catalog | null) => { catalogNow.current = c; setCatalogState(c); };
  const [failed, setFailed] = useState(false); // an older Tucano, without the store
  const [offline, setOffline] = useState<string | null>(null); // the store wasn't reached: not the same as no store
  const [query, setQuery] = useState('');
  const [setup, setSetup] = useState<CatalogItem | null>(null); // asks something (or says something) first
  const [ownApp, setOwnApp] = useState<CatalogItem | null>(null); // needs the person's Google or Slack app first
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState<ConnectorSignIn | null>(null);
  const [byAddress, setByAddress] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const load = async (): Promise<void> => {
    setOffline(null);
    try {
      const r = await store.request('connectorCatalog');
      if (!alive.current) return;
      if (r == null) { setFailed(true); return; }
      setCatalog(Catalog.decode(r));
    } catch (e) {
      if (!alive.current) return;
      if (e instanceof Refusal) {
        if (e.offline) { if (catalogNow.current == null) setOffline(e.why); } else setFailed(true);
      } else {
        setFailed(true);
      }
    }
  };

  /** The service's page to sign in, here; on a Tucano on a computer it opens there instead. True when the page is up. */
  const signInTo = async (id: string): Promise<boolean> => {
    setError(null);
    setInfo(null);
    setBusy(id);
    try {
      const page = await store.authorizeConnector(id);
      if (page != null) { setSigningIn(new ConnectorSignIn(id, page)); return true; }
      setInfo(ConnectorSignIn.noPage(store, id));
    } catch (e) {
      setError(t('Não consegui abrir a página pra entrar. %@', youWords(e)));
    } finally {
      setBusy(null);
    }
    return false;
  };

  /** Added: a service that signs in with its account opens its page here. */
  const connected = async (item: CatalogItem, id: string | null): Promise<void> => {
    success();
    if (item.auth === 'oauth' && id != null && (await signInTo(id))) return;
    await load();
  };

  /** Straight in when nothing is asked; else the person's app first (Google, Slack), or the form. */
  const connect = async (item: CatalogItem, skipApp = false): Promise<void> => {
    setError(null);
    setInfo(null);
    const provider = item.app;
    if (provider != null && !skipApp) {
      let has: string | undefined;
      try {
        has = plain(obj(await store.request('ownApp', { provider }))?.clientId);
      } catch {
        has = undefined;
      }
      if (has === undefined) { setOwnApp(item); return; }
    }
    if ((item.fields != null && item.fields.length > 0) || item.warning != null || item.note != null || item.runs != null) { setSetup(item); return; }
    setBusy(item.id);
    try {
      const id = plain(await store.request('addCatalogConnector', { id: item.id })) ?? null;
      setBusy(null);
      await connected(item, id);
    } catch (e) {
      setError(youWords(e));
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    void load();
    // Once, when it opens (LaunchedEffect(Unit)).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cat = catalog;
  let found: CatalogItem[] = [];
  if (cat != null) {
    const words = fold(query).split(' ').filter((w) => w.length > 0);
    found = words.length === 0 ? cat.entries : cat.entries.filter((e) => {
      const catName = cat.categories.find((x) => x[0] === e.category)?.[1] ?? '';
      const text = fold(`${e.name} ${e.about} ${catName}`);
      return words.every((w) => text.includes(w));
    });
  }

  return (
    <>
      <Sheet onDismiss={onDismiss} title={t('Conectar um serviço')} cancel={null} confirm="OK" onConfirm={onDismiss}>
        <YouSearchField placeholder={t('Buscar: Gmail, agenda, tarefas…')} value={query} onChange={setQuery} style={{ marginHorizontal: 16, marginVertical: 6 }} />
        <View style={{ flex: 1 }}>
          <YouList>
            {error != null ? (
              <YouSection>
                <YouText text={error} color={T.danger} />
              </YouSection>
            ) : null}
            {info != null ? (
              <YouSection>
                <YouText text={info} />
              </YouSection>
            ) : null}
            {cat != null ? (
              <>
                {cat.categories.map(([catId, catName]) => {
                  const items = found.filter((x) => x.category === catId);
                  if (items.length === 0) return null;
                  return (
                    <YouSection key={`cat:${catId}`} header={catName}>
                      <YouRows
                        items={items}
                        row={(item: CatalogItem) => (
                          <CatalogRow
                            store={store}
                            item={item}
                            added={cat.added.includes(item.id)}
                            busy={busy}
                            tap={(mine, unsigned) => {
                              store.launch(async () => { if (mine != null && unsigned) await signInTo(mine.id); else await connect(item); });
                            }}
                          />
                        )}
                      />
                    </YouSection>
                  );
                })}
                {found.length === 0 ? (
                  <View style={{ paddingTop: 20 }}>
                    <YouUnavailable title={t('Nada encontrado pra “%@”.', query)} icon={Icons.Search} />
                  </View>
                ) : null}
                <YouSection footer={t('Um servidor MCP que não está na loja: o endereço dele e como entra.')}>
                  <YouAction title={t('Outro serviço, pelo endereço')} icon={Icons.Link} onClick={() => setByAddress(true)} />
                </YouSection>
              </>
            ) : null}
          </YouList>
          {cat == null ? (
            offline != null ? (
              <Centered>
                <YouUnavailable title={t('Não consegui abrir a loja')} icon={Icons.WifiOff} detail={offline} action={t('Tentar de novo')} onAction={() => store.launch(load)} />
              </Centered>
            ) : failed ? (
              <Centered>
                <YouUnavailable
                  title={t('Sem loja neste Tucano')}
                  icon={Icons.Extension}
                  detail={t('Ele é de uma versão anterior. Dá pra adicionar pelo endereço.')}
                  action={t('Adicionar pelo endereço')}
                  onAction={() => setByAddress(true)}
                />
              </Centered>
            ) : (
              <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
                <YouLoading />
              </View>
            )
          ) : null}
        </View>
      </Sheet>

      {setup != null ? (
        <CatalogSetupSheet
          item={setup}
          onDismiss={() => setSetup(null)}
          done={(id) => {
            const item = setup;
            setSetup(null);
            store.launch(() => connected(item, id));
          }}
        />
      ) : null}
      {ownApp != null ? (
        <OwnAppSheet
          provider={ownApp.app ?? 'google'}
          onDismiss={() => setOwnApp(null)}
          saved={() => {
            const item = ownApp;
            setOwnApp(null);
            store.launch(() => connect(item, true));
          }}
        />
      ) : null}
      {signingIn != null ? <ConnectorSignInSheet signIn={signingIn} onDismiss={() => { setSigningIn(null); store.launch(load); }} /> : null}
      {byAddress ? <AddConnectorSheet onDismiss={() => setByAddress(false)} /> : null}
    </>
  );
}

/** Over what's left of the sheet, in its middle (Modifier.align(Alignment.Center) in the Box). */
function Centered({ children }: { children: ReactNode }) {
  return <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, justifyContent: 'center' }}>{children}</View>;
}

function CatalogRow({
  store,
  item,
  added,
  busy,
  tap,
}: {
  store: Store;
  item: CatalogItem;
  added: boolean;
  busy: string | null;
  tap: (mine: Connector | null, unsigned: boolean) => void;
}) {
  const T = useTheme();
  // Added, but not signed in yet (the sign-in was left halfway): it says so, and a tap signs in.
  const mine = added ? (store.connectors.find((c) => c.name === item.name) ?? null) : null;
  const unsigned = mine?.status === 'needs_auth';
  const hint = unsigned ? t('Precisa entrar') : added ? t('Já conectado') : item.about;
  const enabled = !(added && !unsigned) && busy == null;
  // YouRow, with its state for TalkBack (stateDescription): the same row, its words in accessibilityValue.
  return (
    <Pressable
      onPress={() => tap(mine, unsigned)}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !enabled }}
      accessibilityValue={{ text: hint }}
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={({ pressed }) => [
        { alignSelf: 'stretch', minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10 },
        Platform.OS === 'ios' && pressed ? { backgroundColor: alpha(T.text, 0.06) } : null,
      ]}
    >
      <CatalogMark name={item.name} category={item.category} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[body(16, 'medium'), { color: T.text }]}>{item.name}</Text>
        <Text numberOfLines={2} style={[body(12), { color: T.text3 }]}>{item.about}</Text>
      </View>
      {busy === item.id || (mine != null && busy === mine.id) ? (
        <YouSpinner size={18} />
      ) : unsigned ? (
        <Text style={[body(12, 'semibold'), { color: T.warn }]}>{t('Entrar')}</Text>
      ) : added ? (
        <Icon name={Icons.CheckCircle} color={T.good} accessibilityLabel={t('Conectado')} />
      ) : (
        <Text style={[body(12, 'semibold'), { color: T.actionText }]}>{t('Conectar')}</Text>
      )}
    </Pressable>
  );
}

/** A service's mark: its initial, in a color of its kind. */
function CatalogMark({ name, category }: { name: string; category: string }) {
  const T = useTheme();
  const color = (() => {
    switch (category) {
      case 'google': return Theme.agent('sky');
      case 'dev': return Theme.agent('indigo');
      case 'work': return Theme.agent('amber');
      case 'business': return Theme.agent('teal');
      case 'design': return Theme.agent('rose');
      case 'research': return Theme.agent('violet');
      case 'finance': return Theme.agent('green');
      default: return T.accent;
    }
  })();
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: alpha(color, 0.13), alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={[display(17, 'bold'), { color }]}>{name.slice(0, 1)}</Text>
    </View>
  );
}

/** A search field on its soft capsule, with a way to clear it. */
export function YouSearchField({
  placeholder,
  value,
  onChange,
  style,
  modifier,
}: {
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  style?: StyleProp<ViewStyle>;
  /** Kotlin's `modifier`: the same as `style`. */
  modifier?: StyleProp<ViewStyle>;
}) {
  const T = useTheme();
  const clear = t('Limpar a busca');
  return (
    <View
      style={[
        { alignSelf: 'stretch', minHeight: 44, borderRadius: 999, overflow: 'hidden', backgroundColor: T.sunk, paddingLeft: 14, paddingRight: 6, flexDirection: 'row', alignItems: 'center', gap: 8 },
        modifier,
        style,
      ]}
    >
      <Icon name={Icons.Search} size={18} color={T.text3} />
      <Field
        value={value}
        onValueChange={onChange}
        placeholder={placeholder}
        singleLine
        numberOfLines={1}
        textStyle={[body(16), { color: T.text }]}
        autoCorrect={false}
        capitalization="none"
        imeAction="search"
        style={{ flex: 1, minHeight: 44 }}
      />
      {value.length > 0 ? (
        <Pressable
          onPress={() => onChange('')}
          accessibilityRole="button"
          accessibilityLabel={clear}
          style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name={Icons.Close} size={18} color={T.text3} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** What a service asks before connecting (the address of your own instance, a token, an account), and what it warns about. */
function CatalogSetupSheet({ item, onDismiss, done }: { item: CatalogItem; onDismiss: () => void; done: (id: string | null) => void }) {
  const store = useStore();
  const T = useTheme();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fields = item.fields ?? [];
  return (
    <Sheet
      onDismiss={onDismiss}
      title={item.name}
      confirm={item.warning != null ? t('Entendi, conectar') : t('Conectar')}
      confirmEnabled={!busy && fields.every((f) => (values[f.id] ?? '').trim().length > 0)}
      busy={busy}
      onConfirm={() => {
        setBusy(true);
        store.launch(async () => {
          try {
            const id = plain(await store.request('addCatalogConnector', { id: item.id, values })) ?? null;
            done(id);
          } catch (e) {
            setError(youWords(e));
          } finally {
            setBusy(false);
          }
        });
      }}
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
        <YouSection>
          <YouText text={item.about} />
        </YouSection>
        {item.note != null ? (
          <YouSection>
            <YouText text={item.note} />
          </YouSection>
        ) : null}
        {item.warning != null ? (
          <YouSection header={t('Seus dados passam por terceiros')}>
            <YouRow>
              <Icon name={Icons.Language} size={20} color={T.accent} />
              <Text style={[body(15), { color: T.text, flex: 1 }]}>{item.warning}</Text>
            </YouRow>
          </YouSection>
        ) : null}
        {item.runs != null ? (
          <YouSection footer={t('Roda o servidor oficial do serviço no seu Tucano.')}>
            <YouText text={item.runs} color={T.text} mono />
          </YouSection>
        ) : null}
        {fields.map((f) => (
          <YouSection key={f.id} header={f.label} footer={f.hint}>
            <YouField
              placeholder={f.placeholder}
              value={values[f.id] ?? ''}
              onChange={(v: string) => setValues((m) => ({ ...m, [f.id]: v }))}
              secret={f.secret === true}
              capitalization="none"
              autocorrect={false}
            />
          </YouSection>
        ))}
        {error != null ? (
          <YouSection>
            <YouText text={error} color={T.danger} />
          </YouSection>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

/** Kotlin's `trim(':', ',', ' ')`: those characters off both ends. */
function trimChars(s: string, chars: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && chars.includes(s[a])) a++;
  while (b > a && chars.includes(s[b - 1])) b--;
  return s.slice(a, b);
}

/**
 * The person's own Google or Slack app, step by step (the Tucano's ownAppGuide): Google and Slack
 * sign in only apps registered with them. Made once, it serves all of that provider's connectors.
 */
function OwnAppSheet({ provider, onDismiss, saved }: { provider: string; onDismiss: () => void; saved: () => void }) {
  const store = useStore();
  const T = useTheme();
  const [guide, setGuide] = useState<OwnAppGuide | null>(null);
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panel = T.panel;
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const o = obj(await store.request('ownAppGuide', { provider }));
        if (!alive || o === undefined) return;
        const g = o.guide;
        setGuide(g !== undefined ? OwnAppGuide.decode(g) : null);
        setClientId(plain(o.clientId) ?? '');
      } catch (e) {
        if (alive) setError(youWords(e));
      }
    })();
    return () => { alive = false; };
  }, [provider, store]);

  const g = guide;
  return (
    <Sheet
      onDismiss={onDismiss}
      title={guide?.title ?? ''}
      confirm={t('Salvar e conectar')}
      confirmEnabled={!busy && clientId.trim().length > 0 && secret.trim().length > 0}
      busy={busy}
      onConfirm={() => {
        setBusy(true);
        store.launch(async () => {
          try {
            await store.request('setOwnApp', { provider, clientId, clientSecret: secret });
            saved();
          } catch (e) {
            setError(youWords(e));
          } finally {
            setBusy(false);
          }
        });
      }}
    >
      {g == null ? (
        error == null ? (
          <View style={{ flex: 1, minHeight: 200 }}>
            <YouLoading />
          </View>
        ) : (
          <YouErrorLine text={error} />
        )
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
          <YouSection>
            <YouText text={g.lead} />
          </YouSection>
          <YouSection>
            {g.steps.map(([text, link, linkText], i) => {
              const line = trimChars(text, ':, ');
              return (
                <View key={i}>
                  {i > 0 ? <YouDivider /> : null}
                  <View style={{ alignSelf: 'stretch', flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingVertical: 10 }}>
                    <Text style={[body(12, 'bold'), { color: T.actionText, width: 18, paddingTop: 2 }]}>{`${i + 1}`}</Text>
                    <View style={{ flex: 1, gap: 4 }}>
                      {link != null && linkText != null ? (
                        <Text onPress={() => youOpenInApp(link, panel)} accessibilityRole="link" style={[body(15, 'semibold'), { color: T.actionText }]}>
                          {linkText}
                        </Text>
                      ) : null}
                      <Text style={[body(15), { color: T.text }]}>{line.length > 0 ? line[0].toUpperCase() + line.slice(1) : line}</Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </YouSection>
          <YouSection header={g.idLabel}>
            <YouField placeholder={g.idPlaceholder} value={clientId} onChange={setClientId} capitalization="none" autocorrect={false} />
          </YouSection>
          <YouSection header={g.secretLabel}>
            <YouField placeholder={g.secretPlaceholder.length > 0 ? g.secretPlaceholder : g.secretLabel} value={secret} onChange={setSecret} secret />
          </YouSection>
          {g.notes.map((n, i) => (
            <Text key={i} style={[body(13), { color: T.text3, paddingHorizontal: 24, paddingVertical: 4 }]}>{n}</Text>
          ))}
          {error != null ? (
            <YouSection>
              <YouText text={error} color={T.danger} />
            </YouSection>
          ) : null}
        </ScrollView>
      )}
    </Sheet>
  );
}
