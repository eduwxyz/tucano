import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Author, type Message } from '../core/Models';
import { isOver, thingsOf, type Part, type Thing } from '../core/Things';
import { useLive, useStore, type Store } from '../app/Store';
import { AgentFace } from '../ui/Components';
import { Icon, Icons, type IconName } from '../ui/Design';
import { t } from '../ui/L10n';
import { Sheet } from '../ui/Scaffolds';
import { alpha, body, display, useTheme, type Color } from '../ui/Theme';
import { ApprovalCard } from './Approvals';
import { ArtifactStrip } from './Artifacts';
import { TalkText } from './TalkText';

// The things asked at once, on one card under the message that asked (ThingsCard.swift).

/** The things a message asked for, once whoever leads split them: none otherwise. */
export function thingsAsked(store: Store, id: string): Thing[] {
  const replies = store.job(id);
  if (!replies.some((m) => (m.run?.asks.length ?? 0) > 0)) return [];
  return thingsOf(replies, store.asks, (m) => store.approvals.some((a) => a.isPending && a.messageId === m.id));
}

/**
 * What is told by a card of things and needn't be read again message by message: each request, what came of it, and
 * the lead saying whom it asked. What waits on the person stays in sight. Only beside the card: where a colleague
 * works, in a conversation of its own, its messages are all there is.
 */
export function backstageOf(store: Store, messages: readonly Message[]): Set<string> {
  const here = new Set(messages.map((m) => m.id));
  const jobs = new Set(messages.flatMap((m) => (m.run?.job != null && here.has(m.run.job) ? [m.run.job] : [])).filter((id, i, all) => all.indexOf(id) === i && thingsAsked(store, id).length > 0));
  if (jobs.size === 0) return new Set();
  const requests = new Set([...jobs].flatMap((id) => store.job(id)).flatMap((m) => m.run?.asks.map((a) => a.id) ?? []));
  return new Set(
    messages
      .filter((m) => {
        const run = m.run;
        if (run == null || run.needsMe) return false;
        if (run.ask != null && requests.has(run.ask.id)) return true;
        if (run.handed != null && requests.has(run.handed)) return true;
        return run.job != null && jobs.has(run.job) && run.asks.length > 0 && run.status === 'done' && run.question == null && run.questions.length === 0;
      })
      .map((m) => m.id),
  );
}

const asked = (message: Message): string => {
  const said = message.text.replace(/@\S+\s*/g, '').trim();
  return said.charAt(0).toUpperCase() + said.slice(1);
};
const plainWords = (text: string): string => text.replace(/^\s*[-•]\s+/gm, '').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ');

/** Several things asked at once ("four videos"): a line each, with who is on it and which of its parts are ready. */
export function ThingsCard({ message, things, openThread }: { message: Message; things: Thing[]; openThread?: () => void }) {
  const store = useStore();
  const T = useTheme();
  const [opened, setOpened] = useState<string | null>(null);
  const done = things.filter((x) => x.state === 'done').length;
  const line = <View style={{ height: 1, backgroundColor: T.border }} />;
  // The conversation about it: whoever leads, and the last thing said.
  const words = openThread == null ? null : [...store.thread(message.id)].reverse().find((m) => m.text.length > 0 && m.run?.handed == null && m.run?.ask == null && (m.run?.asks.length ?? 0) === 0);
  const press = ({ pressed }: { pressed: boolean }) => ({ backgroundColor: pressed ? alpha(T.chip, 0.6) : 'transparent' });
  return (
    <View style={{ alignSelf: 'stretch', marginHorizontal: 16, borderRadius: 24, overflow: 'hidden', backgroundColor: T.panel }}>
      {things.length > 1 ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4 }}>
          <Text style={[display(15, 'bold'), { color: T.text2, flex: 1 }]}>{done === things.length ? t('%lld prontos', done) : t('%lld de %lld prontos', done, things.length)}</Text>
          <View style={{ flexDirection: 'row', gap: 3 }} importantForAccessibility="no-hide-descendants">
            {things.map((x) => (
              <View key={x.name} style={{ width: things.length > 6 ? 8 : 16, height: 5, borderRadius: 3, backgroundColor: x.state === 'done' ? T.good : x.state === 'you' ? T.warn : x.state === 'failed' ? T.danger : x.parts.some(isOver) ? alpha(T.good, 0.35) : T.track }} />
            ))}
          </View>
        </View>
      ) : null}
      {things.map((x, i) => (
        <View key={x.name}>
          {i > 0 ? <View style={{ paddingLeft: 60 }}>{line}</View> : null}
          <Pressable onPress={() => setOpened(x.name)} accessibilityRole="button" accessibilityHint={t('Abre o que foi feito')} style={press}>
            <ThingRow thing={x} title={x.name || asked(message)} />
          </Pressable>
        </View>
      ))}
      {openThread != null && store.replies(message.id) > 0 ? (
        <>
          {line}
          <Pressable onPress={openThread} accessibilityRole="button" style={press}>
            <View style={{ minHeight: 44, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {words != null ? (
                <>
                  {Author.agentId(words.author) != null ? <AgentFace agent={store.agent(Author.agentId(words.author))} size={22} /> : null}
                  <Text numberOfLines={2} style={[body(14), { color: T.text2, flex: 1 }]}>{plainWords(words.text)}</Text>
                </>
              ) : (
                <Text style={[body(14, 'semibold'), { color: T.actionText, flex: 1 }]}>{t('Abrir a conversa')}</Text>
              )}
              <Icon name={Icons.ChevronRight} size={18} color={T.text3} />
            </View>
          </Pressable>
        </>
      ) : null}
      {opened != null ? <ThingSheet message={message} name={opened} title={opened || asked(message)} onDismiss={() => setOpened(null)} /> : null}
    </View>
  );
}

function ThingRow({ thing, title }: { thing: Thing; title: string }) {
  const store = useStore();
  const T = useTheme();
  const on = thing.parts.find((p) => p.state === 'you' || p.state === 'now');
  const badges: Partial<Record<Thing['state'], [IconName, Color]>> = { done: [Icons.Check, T.good], failed: [Icons.Close, T.danger], stopped: [Icons.Stop, T.text3] };
  const badge = badges[thing.state];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12 }}>
      {badge != null ? (
        <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: alpha(badge[1], 0.14), alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={badge[0]} size={17} color={badge[1]} />
        </View>
      ) : (
        <AgentFace agent={store.agent(on?.agentId ?? (thing.state === 'now' ? thing.parts[thing.parts.length - 1]!.agentId : thing.leadId))} size={30} working={on?.state === 'now'} />
      )}
      <View style={{ flex: 1, gap: 3 }}>
        <Text numberOfLines={1} style={[body(16, 'semibold'), { color: T.text }]}>{title}</Text>
        <Text numberOfLines={2} style={body(13)}>
          {thing.parts.map((p, i) => (
            <Text key={p.ref.id}>
              {i > 0 ? <Text style={{ color: T.text3 }}>{'  ·  '}</Text> : null}
              <PartWords part={p} ticks={thing.state !== 'done'} name={partName(store, p)} />
            </Text>
          ))}
        </Text>
      </View>
      <Icon name={Icons.ChevronRight} size={18} color={T.text3} />
    </View>
  );
}

const partName = (store: Store, p: Part): string => p.name || (store.agent(p.agentId)?.name ?? t('Agente'));

/** A part as it stands: the ready ones ticked, the ones being made in the color of work. */
function PartWords({ part, name, ticks }: { part: Part; name: string; ticks: boolean }): ReactNode {
  const T = useTheme();
  switch (part.state) {
    case 'done':
      return (
        <Text style={{ color: T.text2 }}>
          {ticks ? <Text style={{ color: T.good, fontWeight: '800' }}>{'✓ '}</Text> : null}
          {name}
        </Text>
      );
    case 'now':
      return <Text style={{ color: T.actionText, fontWeight: '600' }}>{name}</Text>;
    case 'queued':
      return <Text style={{ color: T.text3 }}>{name}</Text>;
    case 'you':
      return <Text style={{ color: T.warn, fontWeight: '600' }}>{t('%@: esperando você', name)}</Text>;
    case 'failed':
      return <Text style={{ color: T.danger }}>{t('%@: não terminou', name)}</Text>;
    case 'stopped':
      return <Text style={{ color: T.text3 }}>{t('%@: parado', name)}</Text>;
  }
}

/** What was made for one of the things, part by part. */
function ThingSheet({ message, name, title, onDismiss }: { message: Message; name: string; title: string; onDismiss: () => void }) {
  const store = useStore();
  const T = useTheme();
  const [picked, setPicked] = useState<string | null>(null);
  const parts = thingsAsked(store, message.id).find((x) => x.name === name)?.parts ?? [];
  // The part to look at first: one that waits on the person, or the newest that is ready.
  const part = parts.find((p) => p.ref.id === picked) ?? parts.find((p) => p.state === 'you') ?? [...parts].reverse().find((p) => p.state === 'done') ?? parts[0];
  return (
    <Sheet onDismiss={onDismiss} title="" cancel={t('Fechar')}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 16, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 40 }}>
        <Text numberOfLines={3} style={[display(24), { color: T.text }]}>{title}</Text>
        {parts.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
            {parts.map((p) => {
              const on = p.ref.id === part?.ref.id;
              const color = on ? T.onInk : T.text2;
              return (
                <Pressable key={p.ref.id} onPress={() => setPicked(p.ref.id)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                  style={{ minHeight: 36, borderRadius: 18, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: on ? T.ink : T.chip }}>
                  {p.state === 'done' ? <Icon name={Icons.Check} size={14} color={color} /> : p.state === 'now' || p.state === 'you' ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: p.state === 'you' ? T.warn : on ? T.onInk : T.accent }} /> : null}
                  <Text style={[body(14, 'semibold'), { color }]}>{partName(store, p)}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
        {part != null ? <PartContent key={part.ref.id} message={message} part={part} onDismiss={onDismiss} /> : null}
      </ScrollView>
    </Sheet>
  );
}

function PartContent({ message, part, onDismiss }: { message: Message; part: Part; onDismiss: () => void }) {
  const store = useStore();
  const T = useTheme();
  const agent = store.agent(part.agentId);
  const replies = store.job(message.id).filter((m) => m.run?.handed === part.ref.id);
  const reply = replies[replies.length - 1];
  const made = replies.flatMap((m) => store.artifactsOf(m.id));
  const approval = reply != null ? store.approvals.find((a) => a.isPending && a.messageId === reply.id) : undefined;
  const step = [...(reply?.run?.steps ?? [])].reverse().find((s) => s.status === 'running');
  const says = {
    queued: t('Na fila'),
    now: step != null ? [step.label, step.detail].filter((x) => x != null && x.length > 0).join(' · ') : t('Trabalhando'),
    you: t('Esperando você'),
    done: t('Pronto'),
    failed: t('Não terminou'),
    stopped: t('Parado'),
  }[part.state];
  return (
    <View style={{ gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <AgentFace agent={agent} size={32} working={part.state === 'now'} />
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={[body(15, 'bold'), { color: T.text }]}>{agent?.name ?? t('Agente')}</Text>
          <Text numberOfLines={1} style={[body(13), { color: part.state === 'you' ? T.warn : part.state === 'failed' ? T.danger : T.text3 }]}>{says}</Text>
        </View>
      </View>
      {made.length > 0 ? <ArtifactStrip artifacts={made} /> : null}
      {reply != null ? <Words reply={reply} /> : null}
      {reply?.run?.error != null ? <Text style={[body(15), { color: T.danger }]}>{reply.run.error}</Text> : null}
      {approval != null ? <ApprovalCard approval={approval} /> : null}
      {reply != null && store.place(part.ref.conversationId) != null ? (
        <Pressable onPress={() => { onDismiss(); store.open(part.ref); }} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={[body(14, 'semibold'), { color: T.actionText }]}>{t('Abrir a conversa')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Words({ reply }: { reply: Message }) {
  const text = useLive(useStore().live(reply));
  const T = useTheme();
  return text.length > 0 ? <TalkText text={text} size={16} boxes={T.panel} /> : null;
}
