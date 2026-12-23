import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Keyboard, LayoutAnimation, Platform, Pressable, ScrollView, Switch, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { delay } from '../core/L';
import { type Approval, type JSON, type Message, encodeJSON, plain } from '../core/Models';
import { accessChoices, approvalsFor, isOpen, needsFullApp, type AccessChoice } from '../core/Cards';
import { youOpenInApp } from './YouForms';
import { Route, useNav } from '../app/Nav';
import { Refusal, useStore, type Store } from '../app/Store';
import { Emphasized, markdownSafe } from '../app/TabBar';
import { AgentFace } from '../ui/Components';
import { BigButton, Field, HoldToApprove, Icon, Icons, Pill, QuietButton, SoftButton, card } from '../ui/Design';
import { t } from '../ui/L10n';
import { Screen, Sheet } from '../ui/Scaffolds';
import { alpha, body, display, useTheme, type Color } from '../ui/Theme';
import { When } from '../ui/When';

// An agent's request to act: the card that shows it (Components.swift's ApprovalCard), the sheet that
// decides it (ApprovalSheet.swift), and the list of all of them (Screens.swift's ApprovalsScreen).

const WHITE: Color = '#ffffff';

/** Compose's animateContentSize / AnimatedVisibility: the next layout change, eased. */
function animateNext(): void {
  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
}

/** HapticFeedbackType.Confirm / Reject. */
function haptic(kind: 'confirm' | 'reject'): void {
  if (Platform.OS === 'android') {
    void Haptics.performAndroidHapticsAsync(kind === 'confirm' ? Haptics.AndroidHaptics.Confirm : Haptics.AndroidHaptics.Reject).catch(() => {});
  } else {
    void Haptics.notificationAsync(kind === 'confirm' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error).catch(() => {});
  }
}

/** A legacy or unsupported request still has an authenticated route to the full app. */
export function FullAppButton() {
  const store = useStore();
  return <SoftButton title={t('Abrir no Tucano completo')} onClick={() => { store.page = store.server.origin.replace(/\/+$/, '') + '/'; }} />;
}

export function MessageApprovals({ message }: { message: Message }) {
  const store = useStore();
  const T = useTheme();
  const approvals = approvalsFor(message, store.approvals);
  if (!approvals.length && message.run?.status === 'waiting_approval') return (
    <View style={[card(T), { alignSelf: 'stretch', gap: 8 }]}>
      <Text style={[body(15), { color: T.text2 }]}>{t('Esta aprovação ainda não está disponível aqui.')}</Text>
      <FullAppButton />
    </View>
  );
  return <>{approvals.map((a) => <ApprovalCard key={a.id} approval={a} />)}</>;
}

export const specialApproval = (a: Approval) =>
  a.tool === 'request_access' || a.tool === 'connect_account' || needsFullApp(a);

function AccessCard({ approval: a }: { approval: Approval }) {
  const store = useStore();
  const T = useTheme();
  const agent = store.agent(a.agentId);
  const name = agent?.name ?? t('Um agente');
  const [token, setToken] = useState('');
  const [started, setStarted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = store.canDecide(a);
  const busy = store.isDeciding('approval:' + a.id);
  const choices = accessChoices(a);
  const connector = store.connectors.find((c) => c.id === a.connectorId);
  const byToken = connector?.kind === 'remote' && connector.auth === 'token';
  const connect = a.tool === 'connect_account';
  const write = a.args.level === 'read_write';
  const context = approvalContext(store, a);
  const labels: Record<AccessChoice, string> = {
    ask: t('Perguntar a cada uso'), allow: t('Liberar sempre'), read: t('Liberar a consulta'), refuse: t('Agora não'),
  };

  function answer(choice: AccessChoice | 'connect') {
    if (busy || !mine) return;
    setError(null);
    store.launch(async () => {
      try {
        if (choice === 'connect') {
          const url = await store.connectApproval(a, byToken ? token : undefined);
          setToken('');
          if (url) {
            if (!/^https?:\/\//i.test(url)) throw new Refusal(t('Resposta inesperada do servidor.'));
            youOpenInApp(url);
          }
          setStarted(true);
        } else {
          await store.decide(a, choice !== 'refuse', null, false, choice === 'ask');
          haptic('confirm');
        }
      } catch (e) {
        setError(e instanceof Refusal ? e.why : t('Não consegui registrar a decisão. %@', String(e)));
        haptic('reject');
      }
    });
  }
  return (
    <View style={[card(T), { alignSelf: 'stretch', gap: 10 }]}>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <AgentFace agent={agent} size={36} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[body(16, 'bold'), { color: T.text }]}>{connect ? t('Conectar %@', a.connectorName) : t('%@ quer usar %@', name, a.connectorName)}</Text>
          <Text style={[body(13), { color: T.text3 }]}>{context}</Text>
        </View>
      </View>
      {!!a.why && <Text style={[body(15), { color: T.text }]}>{a.why}</Text>}
      {!mine ? <Text style={[body(14), { color: T.text2 }]}>{t('Esperando outra pessoa decidir.')}</Text> : (
        <>
          {needsFullApp(a) || (connect && !a.connectorId) || (!connect && choices.length < 2) ? (
            <>
              <FullAppButton />
              <QuietButton title={labels.refuse} enabled={!busy} onClick={() => answer('refuse')} />
            </>
          ) : connect ? (
            <>
              {byToken && !started && (
                <Field value={token} onValueChange={setToken} singleLine secureTextEntry autoCorrect={false} autoComplete="off"
                  accessibilityLabel={t('Cole seu token')} placeholder={t('Cole seu token')}
                  style={{ backgroundColor: T.sunk, borderRadius: 14, padding: 12 }} />
              )}
              {started && <Text style={[body(14), { color: T.text2 }]}>{t('Aguardando a conexão da sua conta.')}</Text>}
              <SoftButton title={t('Conectar minha conta')} color={T.action} text={WHITE} enabled={!busy && (!byToken || !!token.trim())} onClick={() => answer('connect')} />
              <QuietButton title={labels.refuse} enabled={!busy} onClick={() => answer('refuse')} />
            </>
          ) : (
            <>
              <Text style={[body(14), { color: a.args.noReadOnly ? T.warn : T.text2 }]}>
                {write ? a.args.noReadOnly ? t('%@ não tem modo de só leitura. O agente também poderá fazer alterações.', a.connectorName)
                  : t('Para consultar e fazer alterações.') : t('Só para consultar, sem fazer alterações.')}
              </Text>
              {choices.map((choice, i) => (
                <SoftButton key={choice} title={labels[choice]} enabled={!busy} onClick={() => answer(choice)}
                  color={i === 0 ? T.action : T.chip} text={i === 0 ? WHITE : T.text} />
              ))}
            </>
          )}
          {error && <Text accessibilityRole="alert" style={[body(14), { color: T.danger }]}>{error}</Text>}
        </>
      )}
    </View>
  );
}

/** An approval waiting: who wants to do what, and the two ways to answer it, each opening the sheet. */
export function ApprovalCard({ approval }: { approval: Approval }) {
  const store = useStore();
  const T = useTheme();
  const [deciding, setDeciding] = useState(false);
  const [refusing, setRefusing] = useState(false);
  const agent = store.agent(approval.agentId);
  const mine = store.canDecide(approval);
  const risk = t('alto risco');
  if (!isOpen(approval)) return (
    <View style={{ alignSelf: 'stretch', gap: 5 }}>
      <Text style={[body(14, 'semibold'), { color: T.text2 }]}>{approval.connectorName || approval.toolWords} · {stateLabel(approval.isPending ? 'expired' : approval.state)}</Text>
      {!!approval.result && approval.result !== 'done' && <Text style={[body(14), { color: T.warn }]}>{approval.result === 'error' ? t('Falhou') : t('Não executado')}</Text>}
      {!!approval.outcome && <Text style={[body(14), { color: T.text2 }]}>{approval.outcome}</Text>}
    </View>
  );
  if (specialApproval(approval)) return <AccessCard approval={approval} />;
  return (
    <>
      <View style={[card(T), { alignSelf: 'stretch', gap: 12 }]}>
        <Pressable
          disabled={!mine}
          onPress={() => {
            setRefusing(false);
            setDeciding(true);
          }}
          accessibilityRole="button"
          style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}
        >
          <AgentFace agent={agent} size={36} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[body(16, 'bold'), { color: T.text }]}>{t('%@ quer %@', agent?.name ?? t('Um agente'), approval.toolWords)}</Text>
            <Text numberOfLines={2} ellipsizeMode="tail" style={[body(14), { color: T.text2 }]}>
              {approval.why.length > 0 ? approval.why : approval.connectorName}
            </Text>
          </View>
          {approval.highRisk ? <Icon name={Icons.GppMaybe} size={22} color={T.danger} accessibilityLabel={risk} /> : null}
        </Pressable>
        {!mine ? (
          // Someone else decides: say who, with no buttons (the core would refuse them).
          <Text style={[body(14), { color: T.text2 }]}>
            {approval.computerOwner != null
              ? t('Roda no computador de %@: só essa pessoa decide.', store.person(approval.computerOwner)?.name ?? t('outra pessoa'))
              : t('Esperando outra pessoa decidir.')}
          </Text>
        ) : (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <CardChoice
              title={t('Recusar')}
              fill={T.chip}
              text={T.danger}
              style={{ flex: 1 }}
              onClick={() => {
                setRefusing(true);
                setDeciding(true);
              }}
            />
            <CardChoice
              title={t('Ver e aprovar')}
              fill={T.ink}
              text={T.onInk}
              style={{ flex: 1 }}
              onClick={() => {
                setRefusing(false);
                setDeciding(true);
              }}
            />
          </View>
        )}
      </View>
      {deciding ? <ApprovalSheet approval={approval} refusingAtStart={refusing} onDismiss={() => setDeciding(false)} /> : null}
    </>
  );
}

function CardChoice({ title, fill, text, style, onClick }: { title: string; fill: Color; text: Color; style: StyleProp<ViewStyle>; onClick: () => void }) {
  const T = useTheme();
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="button"
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={[{ minHeight: 44, borderRadius: 999, overflow: 'hidden', backgroundColor: fill, alignItems: 'center', justifyContent: 'center' }, style]}
    >
      <Text style={[body(15, 'semibold'), { color: text }]}>{title}</Text>
    </Pressable>
  );
}

/**
 * Deciding an agent's request to act (Aprovacao.dc.html): who asks and for whom, what it wants to
 * do, with which values, and the decision: approve (holding, when it can't be undone), ask for a
 * change in the conversation where it asked, or decline with an optional reason.
 */
export function ApprovalSheet({
  approval,
  refusingAtStart = false,
  openConversation = null,
  onDismiss,
}: {
  approval: Approval;
  refusingAtStart?: boolean;
  openConversation?: ((id: string) => void) | null;
  onDismiss: () => void;
}) {
  const store = useStore();
  const T = useTheme();
  const [always, setAlways] = useState(false);
  const [refusing, setRefusing] = useState(refusingAtStart);
  const [reason, setReason] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const agent = store.agent(approval.agentId);
  const name = agent?.name ?? t('Um agente');

  // Decided elsewhere (another phone, the page, someone covering): nothing left to do here.
  const open = store.canDecide(approval) && !specialApproval(approval);
  const canAlways = store.canRemember(approval);
  useEffect(() => {
    if (!open) onDismiss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function decide(approve: boolean) {
    if (busy || !open) return;
    animateNext();
    setBusy(true);
    setError(null);
    store.launch(async () => {
      try {
        await store.decide(approval, approve, approve ? null : reason.trim(), approve && always && canAlways);
        if (approve && !approval.highRisk) haptic('confirm');
        setBusy(false);
        onDismiss();
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        animateNext();
        setBusy(false);
        setError(t('Não consegui registrar a decisão. %@', e.why));
        haptic('reject');
      }
    });
  }

  // Back to the conversation it asked in, to say what to change (the approval keeps waiting).
  function adjust() {
    const c = approval.conversationId;
    onDismiss();
    if (c.length === 0 || store.openConversation === c) return; // already there: the composer is under the sheet
    store.launch(async () => {
      await delay(350); // the sheet goes first, then the push
      if (openConversation != null) openConversation(c);
      else store.go(Route.Chat(c));
    });
  }

  const context = approvalContext(store, approval);
  const args = useMemo(() => approvalArgs(approval), [approval.args]);

  return (
    <Sheet onDismiss={onDismiss} onCancel={() => { if (!busy) onDismiss(); }} cancel={null} dismissable={!busy}>
      <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <AgentFace agent={agent} size={48} />
          <View style={{ flex: 1, gap: 2 }}>
            <Emphasized text={t('**%@** pede sua aprovação', markdownSafe(name))} style={body(14)} />
            {context.length > 0 ? <Text style={[body(14), { color: T.text2 }]}>{context}</Text> : null}
          </View>
          {approval.highRisk ? <Pill text={t('alto risco')} color={T.danger} /> : null}
        </View>
        <Text style={[display(28, 'black'), { color: T.text, marginTop: 16 }]}>{t('%@ quer %@', name, approval.toolWords)}</Text>
        {approval.why.length > 0 ? <Text style={[body(15, 'normal', 21), { color: T.text2, paddingTop: 8 }]}>{approval.why}</Text> : null}
        {approval.checked && <Text selectable style={[body(15, 'normal', 21), { color: T.text2, paddingTop: 8 }]}>{approval.checked}</Text>}
        {approval.sources.length > 0 && (
          <View style={{ marginTop: 10, gap: 4 }}>
            <Text style={[body(13, 'semibold'), { color: T.text2 }]}>{t('Fontes')}</Text>
            {approval.sources.map((source, i) => (
              <Text key={i} selectable style={[body(14), { color: T.text2 }]}>
                {source.link ? source.name + ' · ' + source.link : source.name}
              </Text>
            ))}
          </View>
        )}
        {args.length > 0 ? (
          <ArgsCard
            all={args}
            expanded={expanded}
            toggle={() => {
              animateNext();
              setExpanded(!expanded);
            }}
            style={{ marginTop: 16 }}
          />
        ) : null}
        {approval.highRisk ? (
          <View style={{ marginTop: 14, alignSelf: 'stretch', backgroundColor: T.sunk, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', gap: 10 }}>
            <Icon name={Icons.GppMaybe} size={18} color={T.text2} />
            <Text style={[body(14), { color: T.text2, flex: 1 }]}>{t('Vale só pra esta ação, com estes valores. Ações de alto risco sempre perguntam.')}</Text>
          </View>
        ) : !canAlways ? null : (
          <>
            <Pressable
              onPress={() => {
                animateNext();
                setAlways(!always);
              }}
              accessibilityRole="switch"
              accessibilityState={{ checked: always }}
              style={{ marginTop: 14, alignSelf: 'stretch', borderRadius: 20, overflow: 'hidden', backgroundColor: T.sunk, paddingHorizontal: 16, paddingVertical: 10, flexDirection: 'row', alignItems: 'center' }}
            >
              <Text style={[body(14), { color: T.text, flex: 1 }]}>{t('Não perguntar mais pra %@', approval.toolWords)}</Text>
              <Switch
                value={always}
                onValueChange={(v) => {
                  animateNext();
                  setAlways(v);
                }}
                trackColor={{ false: T.track, true: T.action }}
                thumbColor={WHITE}
                ios_backgroundColor={T.track}
              />
            </Pressable>
            {always ? (
              <Text style={[body(13), { color: T.text3, paddingHorizontal: 8, paddingTop: 6 }]}>{t('%@ vai usar %@ sem pedir de novo.', name, approval.toolWords)}</Text>
            ) : null}
          </>
        )}
      </ScrollView>
      {/* The decision, always in reach under what scrolls. */}
      <View style={{ alignSelf: 'stretch', backgroundColor: T.bg, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 12 }}>
        {error != null ? (
          <View style={{ alignSelf: 'stretch', paddingBottom: 8, flexDirection: 'row', gap: 8 }}>
            <Icon name={Icons.Warning} size={18} color={T.danger} />
            <Text style={[body(14), { color: T.danger, flex: 1 }]}>{error}</Text>
          </View>
        ) : null}
        {refusing ? (
          <View style={{ gap: 8 }}>
            <View style={{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 14 }}>
              <Field
                value={reason}
                onValueChange={setReason}
                placeholder={t('Por que não? (opcional)')}
                textStyle={body(16)}
                maxLines={4}
                capitalization="sentences"
                autoFocus
                style={{ alignSelf: 'stretch' }}
              />
            </View>
            <BigButton title={t('Recusar')} color={T.danger} enabled={!busy} busy={busy} onClick={() => decide(false)} />
            <QuietButton
              title={t('Voltar')}
              enabled={!busy}
              onClick={() => {
                animateNext();
                setRefusing(false);
                Keyboard.dismiss();
              }}
            />
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            {busy ? (
              <View style={{ alignSelf: 'stretch', minHeight: 58, borderRadius: 999, overflow: 'hidden', backgroundColor: T.action, alignItems: 'center', justifyContent: 'center' }}>
                <ActivityIndicator color={WHITE} size="small" style={{ width: 20, height: 20 }} />
              </View>
            ) : approval.highRisk ? (
              <HoldToApprove onApprove={() => decide(true)} />
            ) : (
              <BigButton title={t('Aprovar')} onClick={() => decide(true)} />
            )}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <SoftButton title={t('Pedir ajuste')} style={{ flex: 1 }} enabled={!busy} onClick={adjust} />
              <SoftButton
                title={t('Recusar')}
                style={{ flex: 1 }}
                text={T.danger}
                enabled={!busy}
                onClick={() => {
                  animateNext();
                  setError(null);
                  setRefusing(true);
                }}
              />
            </View>
          </View>
        )}
      </View>
    </Sheet>
  );
}

/** Who asks, for whom, when: "a pedido de Ana · Gmail · há 5 min". */
function approvalContext(store: Store, approval: Approval): string {
  const parts: string[] = [];
  const p = approval.requestedBy;
  if (p != null && p !== store.you) parts.push(t('a pedido de %@', store.name(p)));
  else if (approval.behalf != null && approval.behalf.length > 0) parts.push(approval.behalf);
  if (approval.connectorName.length > 0) parts.push(approval.connectorName);
  if (approval.createdAt > 0) parts.push(When.ago(approval.createdAt));
  return parts.join(' · ');
}

class Arg {
  constructor(
    readonly key: string,
    readonly value: string,
  ) {}

  get long(): boolean {
    return this.value.length > 64 || this.value.includes('\n');
  }
}

/** The arguments as words: short ones first (to, subject), the long ones (a body) after. */
function approvalArgs(approval: Approval): Arg[] {
  const all = Object.entries(approval.args)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .flatMap(([k, v]) => {
      const text = plain(v) ?? compact(v);
      if (text == null || text.length === 0) return [];
      const key = k.replaceAll('_', ' ');
      return [new Arg(key.charAt(0).toUpperCase() + key.slice(1), text)];
    });
  return [...all.filter((a) => !a.long), ...all.filter((a) => a.long)];
}

function compact(v: JSON): string | null {
  const s = encodeJSON(v);
  return s !== 'null' ? s : null;
}

function newlines(s: string): number {
  let n = 0;
  for (const c of s) if (c === '\n') n++;
  return n;
}

function ArgsCard({ all, expanded, toggle, style }: { all: Arg[]; expanded: boolean; toggle: () => void; style: StyleProp<ViewStyle> }) {
  const T = useTheme();
  const short = all.filter((a) => !a.long);
  const long = all.filter((a) => a.long);
  const shownShort = expanded ? short : short.slice(0, 3);
  const shownLong = expanded ? long : long.slice(0, 1);
  const first = long[0];
  const more = !expanded && (short.length > 3 || long.length > 1 || (first != null && (first.value.length > 180 || newlines(first.value) > 3)));
  return (
    <View style={[{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 24, padding: 16, gap: 10 }, style]}>
      {shownShort.map((a, i) => (
        <View key={`s${i}`} style={{ flexDirection: 'row', gap: 10 }}>
          <Text numberOfLines={2} style={[body(14), { color: T.text3, width: 76 }]}>
            {a.key}
          </Text>
          <Text selectable numberOfLines={expanded ? undefined : 2} ellipsizeMode="tail" style={[body(14), { color: T.text, flex: 1 }]}>
            {a.value}
          </Text>
        </View>
      ))}
      {shownLong.map((a, i) => (
        <View key={`l${i}`} style={{ gap: 10 }}>
          {shownShort.length > 0 || i > 0 ? <View style={{ height: 1, alignSelf: 'stretch', backgroundColor: T.chip }} /> : null}
          <View style={{ gap: 4 }}>
            <Text style={[body(13), { color: T.text3 }]}>{a.key}</Text>
            <Text selectable numberOfLines={expanded ? undefined : 4} ellipsizeMode="tail" style={[body(14, 'normal', 20), { color: T.text2 }]}>
              {a.value}
            </Text>
          </View>
        </View>
      ))}
      {more || expanded ? (
        <Pressable onPress={toggle} accessibilityRole="button" style={{ minHeight: 32, justifyContent: 'center', alignSelf: 'flex-start' }}>
          <Text style={[body(14, 'semibold'), { color: T.actionText }]}>{expanded ? t('Ver menos') : t('Ver tudo')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Every approval this Tucano has seen, newest first, and how each ended. */
export function ApprovalsScreen() {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const all = [...store.approvals].sort((a, b) => b.createdAt - a.createdAt);
  return (
    <Screen title={t('Aprovações')} onBack={() => nav.back()}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 12 }}>
        {all.length > 0 ? (
          <View style={{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 22 }}>
            {all.map((a, i) => (
              <View key={a.id}>
                {i > 0 ? <View style={{ height: 1, backgroundColor: T.border, marginLeft: 58 }} /> : null}
                {isOpen(a) ? <ApprovalCard approval={a} /> : <View style={{ alignSelf: 'stretch', paddingHorizontal: 16, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <AgentFace agent={store.agent(a.agentId)} size={30} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text numberOfLines={1} ellipsizeMode="tail" style={[body(15, 'medium'), { color: T.text }]}>
                      {`${a.toolWords} · ${a.connectorName}`}
                    </Text>
                    <Text numberOfLines={2} ellipsizeMode="tail" style={[body(12), { color: T.text3 }]}>
                      {a.outcome ?? a.why}
                    </Text>
                  </View>
                  <Pill text={stateLabel(a.isPending ? 'expired' : a.state)} color={a.state === 'approved' ? T.good : T.text2} />
                </View>}
              </View>
            ))}
          </View>
        ) : null}
        <View style={{ height: 24 }} />
      </ScrollView>
    </Screen>
  );
}

function stateLabel(s: string): string {
  switch (s) {
    case 'approved':
      return t('aprovada');
    case 'refused':
      return t('recusada');
    case 'pending':
      return t('esperando');
    case 'expired':
      return t('venceu');
    default:
      return s;
  }
}
