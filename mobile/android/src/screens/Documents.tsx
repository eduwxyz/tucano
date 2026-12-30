import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Refusal, useStore } from '../app/Store';
import { Emphasized, markdownSafe } from '../app/TabBar';
import { arr, obj, num, str, type WaitingDocument } from '../core/Models';
import { AgentFace } from '../ui/Components';
import { BigButton, Field, Icon, IconTile, Icons } from '../ui/Design';
import { t } from '../ui/L10n';
import { Sheet } from '../ui/Scaffolds';
import { body, display, useTheme } from '../ui/Theme';
import { absolute, ArtifactKinds } from './Artifacts';
import { useHapticFeedback } from './Chat';

// Documents waiting for this person's yes (the server's Documentos, from 0.2.49): an agent saved a
// file in a folder that asks for approval. Here they are read, approved, or sent back with what to
// change; the folders themselves stay on the computer's screen. (Documents.swift on the iPhone.)

/** The document's card, inside a frame of the caller's (Hoje's card, the inbox's list). `big`: Hoje's larger words. */
export function DocumentReview({ document, big = false }: { document: WaitingDocument; big?: boolean }) {
  const store = useStore();
  const T = useTheme();
  const haptic = useHapticFeedback();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [lastRead, setRead] = useState(document.version);
  const [expanded, setExpanded] = useState(false);
  const [attempt, retry] = useState(0);
  const [history, setHistory] = useState<{ n: number; note: string; size: number }[] | null>(null);
  const stale = lastRead !== document.version;
  useEffect(() => { if (stale) setAsking(false); }, [stale]);
  useEffect(() => {
    if (!expanded) return;
    let alive = true;
    setHistory(null);
    void store.request('docHistory', {id:document.id}).then(result => {
      if (!alive) return;
      const versions = (arr(obj(result)?.versions) ?? []).flatMap(value => {
        const v = obj(value);
        const n = num(v?.n);
        return n ? [{n, note: str(v?.note) ?? '', size:num(v?.size) ?? 0}] : [];
      });
      setHistory(versions.sort((a,b) => b.n - a.n));
    }).catch(() => { if (alive) setHistory([]); });
    return () => { alive = false; };
  }, [expanded, document.id, document.version, attempt, store]);
  const open = (n: number) => {
    setRead(n);
    store.page = absolute(store, document.path + '?v=' + n);
  };
  const agentId = document.agentId;
  const personId = document.personId;
  const saver = agentId != null ? (store.agent(agentId)?.name ?? t('Um agente')) : personId != null ? store.name(personId) : t('Alguém');

  const approve = () => {
    setBusy(true);
    store.launch(async () => {
      try {
        await store.decideDocument(document, true);
        haptic.performHapticFeedback('confirm');
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        store.problem = e.why;
      }
      setBusy(false);
    });
  };

  return (
    <>
      <View style={{ alignSelf: 'stretch' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {agentId != null ? <AgentFace agent={store.agent(agentId)} size={34} /> : <IconTile icon={ArtifactKinds.icon(document.kind)} size={34} />}
          <Emphasized
            text={t('**%@** guardou um documento pra você aprovar', markdownSafe(saver))}
            style={[body(14), { flexShrink: 1 }]}
            numberOfLines={2}
          />
        </View>
        {/* The gap on a view around it: the title's own margins trim its line height (Theme's display). */}
        <View style={{ marginTop: big ? 14 : 10 }}>
          <Text numberOfLines={3} ellipsizeMode="tail" style={[big ? display(22, 'extrabold', 28) : body(17, 'bold'), { color: T.text }]}>
            {document.name} · v{document.version}
          </Text>
        </View>
        {document.folder.length > 0 ? (
          <View style={{ marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name={Icons.Folder} size={15} color={T.text3} />
            <Text numberOfLines={1} ellipsizeMode="tail" style={[body(13), { color: T.text3, flexShrink: 1 }]}>
              {document.folder.join(' › ')}
            </Text>
          </View>
        ) : null}
        {document.summary.length > 0 ? (
          <Text numberOfLines={3} ellipsizeMode="tail" style={[body(15), { color: T.text2, marginTop: 6 }]}>
            {document.summary}
          </Text>
        ) : null}
        {document.version > 1 && <Pressable accessibilityRole="button" onPress={() => setExpanded(!expanded)} style={{paddingTop:12}}>
          <Text style={[body(14,'semibold'),{color:T.actionText}]}>{t('Versões')}</Text>
        </Pressable>}
        {expanded && (history === null ? <Text style={{color:T.text2}}>{t('Carregando…')}</Text> : history.length === 0 ?
          <Pressable accessibilityRole="button" onPress={()=>retry(n=>n+1)}><Text style={{color:T.actionText}}>{t('Não consegui carregar as versões. Tentar novamente')}</Text></Pressable> :
          history.map(v => <Pressable key={v.n} accessibilityRole="button" onPress={() => open(v.n)} style={{paddingVertical:8}}>
            <Text style={[body(14,'semibold'),{color:T.text}]}>v{v.n} · {Math.ceil(v.size/1024)} KB</Text>
            <Text style={[body(14),{color:T.text2}]}>{v.note}</Text>
          </Pressable>))}
        {stale && <Text style={{color:T.danger}}>{t('Confira a versão mais recente.')}</Text>}
        <View style={{ marginTop: 18, gap: 8 }}>
          <Pressable
            disabled={busy || stale}
            onPress={approve}
            accessibilityRole="button"
            style={{ alignSelf: 'stretch', minHeight: 48, opacity: busy || stale ? 0.6 : 1, borderRadius: 999, overflow: 'hidden', backgroundColor: T.ink, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={[body(15, 'semibold'), { color: T.onInk }]}>{t('Aprovar')}</Text>
          </Pressable>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Soft title={t('Abrir')} style={{ flex: 1 }} enabled={!busy} onClick={() => open(document.version)} />
            <Soft title={t('Pedir ajuste')} style={{ flex: 1 }} enabled={!busy && !stale} onClick={() => setAsking(true)} />
          </View>
        </View>
      </View>
      {asking && !stale ? <DocumentChangesSheet document={document} onDismiss={() => setAsking(false)} /> : null}
    </>
  );
}

function Soft({ title, style, enabled, onClick }: { title: string; style?: StyleProp<ViewStyle>; enabled: boolean; onClick: () => void }) {
  const T = useTheme();
  return (
    <Pressable
      disabled={!enabled}
      onPress={onClick}
      accessibilityRole="button"
      style={[{ minHeight: 48, borderRadius: 999, overflow: 'hidden', backgroundColor: T.chip, alignItems: 'center', justifyContent: 'center' }, style]}
    >
      <Text style={[body(15, 'semibold'), { color: T.text }]}>{title}</Text>
    </Pressable>
  );
}

/** What has to change, said to whoever saved it: the agent gets it in the conversation the file came from. */
export function DocumentChangesSheet({ document, onDismiss }: { document: WaitingDocument; onDismiss: () => void }) {
  const store = useStore();
  const T = useTheme();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Decided elsewhere (another phone, the computer): nothing left to do here.
  const waiting = store.waitingDocuments.some((d) => d.id === document.id);
  useEffect(() => {
    if (!waiting) onDismiss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  const send = () => {
    setBusy(true);
    setProblem(null);
    store.launch(async () => {
      try {
        await store.decideDocument(document, false, note.trim());
        onDismiss();
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        setProblem(e.why);
      }
      setBusy(false);
    });
  };

  return (
    <Sheet onDismiss={onDismiss} cancel={t('Fechar')}>
      <ScrollView style={{ flex: 1, alignSelf: 'stretch' }} contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled">
        <Text style={[body(17, 'semibold'), { color: T.text }]}>{document.name}</Text>
        <View style={{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 14, borderWidth: 1, borderColor: T.border, padding: 11 /* 12 less the border */ }}>
          <Field
            value={note}
            onValueChange={setNote}
            placeholder={t('O que precisa mudar?')}
            textStyle={body(16)}
            minLines={3}
            maxLines={10}
            capitalization="sentences"
            autoFocus
            style={{ alignSelf: 'stretch' }}
          />
        </View>
        <BigButton title={t('Pedir ajuste')} enabled={!busy && note.trim().length > 0} busy={busy} onClick={send} />
        {problem != null ? <Text style={[body(13), { color: T.danger }]}>{problem}</Text> : null}
      </ScrollView>
    </Sheet>
  );
}
