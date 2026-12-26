import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Agent, Person, type JSON as Json } from '../../core/Models';
import { avatars } from '../../generated/avatar';
import { body, display, useTheme } from '../Theme';
import {
  BigButton, BigField, Card, Chip, Flow, GroupLabel, Headline, HoldToApprove, Icon, Icons, IconTile, Pill, PillButton,
  QuietButton, SoftButton, StepDots, TypingBubble, WorkingDots, WorkingRing, BubbleShape,
} from '../Design';
import { BarAction, Confirm, Empty, Notice, Screen, Sheet } from '../Scaffolds';
import { AgentFace, FaceStack, GroupFace, MarkdownView, PersonFace } from '../Components';
import { LiveAvatar } from '../Avatars';
import { t } from '../L10n';
import { When } from '../When';

// Every piece of the foundation on one screen, for a look by eye (not wired anywhere).

const character = (avatars[0] ?? null) as Json | null;
const lia = new Agent({ id: 'a1', name: 'Lia', role: 'Pesquisadora', color: 'rose', avatar: character });
const theo = new Agent({ id: 'a2', name: 'Theo', role: 'Redator', color: 'sky' });
const tuca = new Agent({ id: 'tuca', name: 'Tuca', kind: 'tuca', color: 'amber' });
const ana = new Person({ id: 'p1', name: 'Ana Lúcia' });

const sample = `# Um título
Um parágrafo com **negrito**, *itálico*, \`código\`, ~~riscado~~ e um [link](https://tucano.sh).
- um item
1. primeiro
> uma citação
\`\`\`
const x = 1
\`\`\`
| a | b |
|---|---|
| 1 | 2 |
---
Veja https://example.com.`;

export function Gallery() {
  const T = useTheme();
  const [name, setName] = useState('');
  const [chip, setChip] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState(false);
  return (
    <Screen title="Gallery" onBack={() => {}} actions={<BarAction title={t('Salvar')} onClick={() => {}} />}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
        <Headline title={t('Conversas')} subtitle="A line under it" />
        <StepDots step={2} of={4} />
        <GroupLabel text="Pode usar" />
        <BigButton title="BigButton" icon={Icons.Check} onClick={() => setSheet(true)} />
        <BigButton title="Busy" busy onClick={() => {}} />
        <QuietButton title="QuietButton" onClick={() => setConfirm(true)} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <SoftButton title="SoftButton" icon={Icons.Link} onClick={() => setNotice(true)} />
          <PillButton title="Parar" icon={Icons.Stop} fill={T.danger} text="#fff" onClick={() => {}} />
        </View>
        <Flow>
          {['Todos', 'Agentes', 'Canais', 'Pessoas'].map((c, i) => <Chip key={c} title={c} selected={chip === i} onClick={() => setChip(i)} />)}
        </Flow>
        <BigField placeholder="Nome" value={name} onValueChange={setName} />
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <IconTile icon={Icons.AutoAwesome} />
          <Pill text="Pronto" color={T.good} />
          <Icon name={Icons.AutoMirrored.Rounded.Send} size={22} color={T.accent} />
          <WorkingDots />
        </View>
        <TypingBubble label="pesquisando…" />
        <View style={[{ backgroundColor: T.action, paddingHorizontal: 16, paddingVertical: 12, alignSelf: 'flex-end' }, BubbleShape(true)]}>
          <Text style={[body(16), { color: T.onAction }]}>Mine</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 20, alignItems: 'center', padding: 8 }}>
          <AgentFace agent={lia} size={52} />
          <AgentFace agent={lia} size={52} working />
          <AgentFace agent={theo} size={52} />
          <AgentFace agent={tuca} size={52} />
          <PersonFace person={ana} size={44} />
        </View>
        <View style={{ flexDirection: 'row', gap: 20, alignItems: 'center', padding: 8 }}>
          <FaceStack agents={[lia, theo, tuca, lia]} />
          <GroupFace agents={[lia, theo]} working />
          <GroupFace agents={[]} />
          <WorkingRing size={40} />
        </View>
        {character != null ? <LiveAvatar definition={character} color="#e5557a" follow style={{ width: 120, height: 120 }} /> : null}
        <HoldToApprove onApprove={() => setNotice(true)} />
        <Card>
          <Text style={[display(22, 'black'), { color: T.text }]}>{When.ago(Date.now() - 5 * 60_000)}</Text>
          <MarkdownView text={sample} />
        </Card>
        <Empty title="Nada aqui ainda" icon={Icons.Inbox} detail="Uma linha" />
      </ScrollView>
      {sheet && (
        <Sheet onDismiss={() => setSheet(false)} title="Sheet" confirm={t('Salvar')} onConfirm={() => setSheet(false)}>
          <View style={{ padding: 20 }}><BigField placeholder="Nome" value={name} onValueChange={setName} /></View>
        </Sheet>
      )}
      {confirm && <Confirm title="Apagar?" message="Não dá pra desfazer." action="Apagar" destructive onDismiss={() => setConfirm(false)} onConfirm={() => {}} />}
      {notice && <Notice title="Pronto" onDismiss={() => setNotice(false)} />}
    </Screen>
  );
}
