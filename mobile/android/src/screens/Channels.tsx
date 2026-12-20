import { useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { plain, type Agent } from '../core/Models';
import { Refusal, useStore } from '../app/Store';
import { AgentFace } from '../ui/Components';
import { Icon, Icons } from '../ui/Design';
import { t } from '../ui/L10n';
import { Confirm, Sheet } from '../ui/Scaffolds';
import { body, useTheme } from '../ui/Theme';
import { Spinner } from './Chat';
import { FormButton, FormColumn, FormError, FormField, FormSection, rememberHaptics } from './TeamKit';

/** A new channel: a name and who's in it. (NewChannelSheet) */
export function NewChannelSheet({ created, onDismiss }: { created: (id: string) => void; onDismiss: () => void }) {
  const store = useStore();
  const T = useTheme();
  const haptics = rememberHaptics();
  const [name, setName] = useState('');
  const [members, setMembers] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<string | null>(null); // the channel, once created: a retry only sets who's in it
  const madeNow = useRef<string | null>(null);

  const create = () => {
    setBusy(true);
    setError(null);
    store.launch(async () => {
      try {
        if (madeNow.current == null) {
          madeNow.current = await store.createChannel(name.trim());
          setMade(madeNow.current);
        }
        const id = madeNow.current;
        if (id != null) {
          if (members.size > 0) await store.setMembers(id, [...members]);
          haptics.success();
          setBusy(false);
          onDismiss();
          created(id);
        }
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        setError(madeNow.current == null ? e.why : t('O canal foi criado, mas não consegui pôr quem participa. %@', e.why));
      }
      setBusy(false);
    });
  };

  return (
    <Sheet
      onDismiss={onDismiss}
      title={t('Novo canal')}
      onCancel={() => { if (!busy) onDismiss(); }}
      confirm={t('Criar')}
      confirmEnabled={name.trim().length > 0}
      busy={busy}
      onConfirm={create}
      dismissable={!busy}
    >
      <FormColumn>
        <FormSection footer={t('Um lugar pra um assunto, com quem do time trabalha nele.')}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={[body(20, 'bold'), { color: T.text3 }]}>#</Text>
            <FormField
              value={name}
              onValueChange={setName}
              placeholder={t('nome-do-canal')}
              style={body(20)}
              capitalization="none"
              autoCorrect={false}
              enabled={made == null}
              modifier={{ flex: 1 }}
            />
          </View>
        </FormSection>
        <MemberPicker selected={members} onChange={setMembers} />
        {error != null ? <FormError text={error} /> : null}
      </FormColumn>
    </Sheet>
  );
}

/** Who's in a channel: the team, each with a toggle. (MemberPicker) */
export function MemberPicker({ selected, onChange }: { selected: ReadonlySet<string>; onChange: (selected: ReadonlySet<string>) => void }) {
  const store = useStore();
  const T = useTheme();
  const haptics = rememberHaptics();
  return (
    <FormSection header={t('Quem participa')}>
      {store.team.map((a) => {
        const on = selected.has(a.id);
        return (
          <Pressable
            key={a.id}
            onPress={() => {
              haptics.selection();
              const next = new Set(selected);
              if (on) next.delete(a.id);
              else next.add(a.id);
              onChange(next);
            }}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on, selected: on }}
            style={{ alignSelf: 'stretch', minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12 }}
          >
            <AgentFace agent={a} size={34} />
            <View style={{ flex: 1, paddingVertical: 8, gap: 1 }}>
              <Text style={[body(16, 'medium'), { color: T.text }]}>{a.name}</Text>
              <Text numberOfLines={1} ellipsizeMode="tail" style={[body(12), { color: T.text3 }]}>{a.role}</Text>
            </View>
            <Icon name={on ? Icons.CheckCircle : Icons.RadioButtonUnchecked} size={24} color={on ? T.accent : T.text3} />
          </Pressable>
        );
      })}
    </FormSection>
  );
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

/** A channel's settings: its name, its topic, who's in it; deleting it. (ChannelSettings) */
export function ChannelSettings({ id, onDismiss }: { id: string; onDismiss: () => void }) {
  const store = useStore();
  const T = useTheme();
  const [c0] = useState(() => store.conversation(id));
  const [name, setName] = useState(c0?.name ?? '');
  const [topic, setTopic] = useState(c0?.topic ?? '');
  const [members, setMembers] = useState<ReadonlySet<string>>(() => new Set(c0?.members ?? []));
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);

  const save = () => {
    const c = store.conversation(id);
    if (c == null) return;
    setBusy(true);
    store.launch(async () => {
      try {
        const n = name.trim();
        if (n !== c.name) await store.renameChannel(id, n);
        if (topic !== (c.topic ?? '')) await store.setTopic(id, topic);
        if (!sameSet(members, new Set(c.members))) await store.setMembers(id, [...members]);
        setBusy(false);
        onDismiss();
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        setBusy(false);
        setError(e.why);
      }
    });
  };

  return (
    <>
      <Sheet
        onDismiss={onDismiss}
        title={t('Canal')}
        onCancel={() => { if (!busy) onDismiss(); }}
        confirm={t('Salvar')}
        confirmEnabled={name.trim().length > 0}
        busy={busy}
        onConfirm={save}
      >
        <FormColumn>
          <FormSection header={t('Nome')}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={[body(16), { color: T.text3 }]}>#</Text>
              <FormField value={name} onValueChange={setName} placeholder={t('nome')} capitalization="none" autoCorrect={false} modifier={{ flex: 1 }} />
            </View>
          </FormSection>
          <FormSection header={t('Assunto')}>
            <FormField value={topic} onValueChange={setTopic} placeholder={t('Do que se fala aqui')} singleLine={false} maxLines={4} />
          </FormSection>
          <MemberPicker selected={members} onChange={setMembers} />
          {error != null ? <FormError text={error} /> : null}
          <FormSection footer={t('Apaga as mensagens e as rotinas que postam nele. Não dá pra desfazer.')}>
            <FormButton title={t('Apagar canal')} destructive onClick={() => setDeleting(true)} />
          </FormSection>
        </FormColumn>
      </Sheet>
      {deleting ? (
        <Confirm
          title={t('Apagar #%@?', name)}
          action={t('Apagar')}
          destructive
          onDismiss={() => setDeleting(false)}
          onConfirm={() => {
            store.launch(async () => {
              try {
                await store.deleteConversation(id);
                onDismiss();
              } catch (e) {
                if (!(e instanceof Refusal)) throw e;
                setError(e.why);
              }
            });
          }}
        />
      ) : null}
    </>
  );
}

/** Talking to someone new: pick from the team. (NewConversationSheet) */
export function NewConversationSheet({ opened, onDismiss }: { opened: (id: string) => void; onDismiss: () => void }) {
  const store = useStore();
  const T = useTheme();
  const [opening, setOpening] = useState<string | null>(null); // the agent whose DM is opening: one tap, one DM
  const openingNow = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const open = (a: Agent) => {
    if (openingNow.current != null) return;
    openingNow.current = a.id;
    setOpening(a.id);
    setError(null);
    const known = store.conversations.find((c) => !c.isChannel && c.name === a.id);
    if (known != null) {
      openingNow.current = null;
      setOpening(null);
      onDismiss();
      opened(known.id);
      return;
    }
    store.launch(async () => {
      try {
        const c = plain(await store.request('openDm', { agentId: a.id }));
        if (c == null) throw new Refusal(t('Resposta vazia do servidor.'));
        openingNow.current = null;
        setOpening(null);
        onDismiss();
        opened(c);
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        openingNow.current = null;
        setOpening(null);
        setError(t('Não consegui abrir a conversa com %@. %@', a.name, e.why));
      }
    });
  };

  return (
    <Sheet onDismiss={onDismiss} title={t('Conversar com')}>
      <ScrollView style={{ flex: 1, alignSelf: 'stretch' }} contentContainerStyle={{ paddingTop: 8, paddingBottom: 32, gap: 18 }}>
        {error != null ? <FormError text={error} /> : null}
        <FormSection>
          {store.team.map((a) => (
            <Pressable
              key={a.id}
              onPress={() => open(a)}
              disabled={opening != null}
              accessibilityRole="button"
              style={{ alignSelf: 'stretch', minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12 }}
            >
              <AgentFace agent={a} size={40} working={store.isWorking(a.id)} />
              <View style={{ flex: 1, paddingVertical: 8, gap: 1 }}>
                <Text style={[body(17, 'semibold'), { color: T.text }]}>{a.name}</Text>
                <Text numberOfLines={1} ellipsizeMode="tail" style={[body(12), { color: T.text3 }]}>{a.role}</Text>
              </View>
              {opening === a.id ? <Spinner size={18} color={T.text3} /> : null}
            </Pressable>
          ))}
        </FormSection>
      </ScrollView>
    </Sheet>
  );
}
