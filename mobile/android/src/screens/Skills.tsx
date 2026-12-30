import { useEffect, useState } from 'react';
import { LayoutAnimation, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Route, useNav } from '../app/Nav';
import { useStore } from '../app/Store';
import { SkillVersion, type Agent, type JSON, type Skill } from '../core/Models';
import { AgentFace, MarkdownView } from '../ui/Components';
import { card, Icon, Icons } from '../ui/Design';
import { Confirm, Screen, Sheet } from '../ui/Scaffolds';
import { alpha, body, useTheme } from '../ui/Theme';
import { t } from '../ui/L10n';
import { When } from '../ui/When';
import {
  rememberYouSuccess,
  YouBarMenu,
  YouDiscardAsk,
  YouDivider,
  YouField,
  YouHalfButton,
  YouList,
  YouMenuItem,
  YouRow,
  YouRows,
  YouSection,
  YouSmallButton,
  YouText,
  YouToggle,
  YouUnavailable,
  youWords,
} from './YouForms';
import { LocalSkillsSheet } from './Advanced';

const Mono = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

/** Kotlin's `sortedBy { it.name }`: the strings' natural order. */
const byName = (a: Skill, b: Skill): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** The skills: recipes the team follows. The ones an agent proposed wait here for a yes. (SkillScreens.swift) */
export function SkillsScreen() {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const [adding, setAdding] = useState(false);
  const [linking, setLinking] = useState(false);
  const pending = store.skills.filter((s) => s.state === 'pending');
  const active = store.skills.filter((s) => s.state === 'active').sort(byName);
  const archived = store.skills.filter((s) => s.state === 'archived').sort(byName);

  const who = (s: Skill): string =>
    s.agents.length === 0 ? t('Todo o time') : s.agents.map((id) => store.agent(id)?.name).filter((n): n is string => n != null).join(', ');

  const SkillRow = (s: Skill) => (
    <YouRow onClick={() => nav.open(Route.Skill(s.id))}>
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={[body(16, 'semibold'), { fontFamily: Mono, color: T.text }]}>{s.name}</Text>
          {s.source != null ? <Icon name={Icons.Link} size={14} color={T.text3} accessibilityLabel={t('Ligada')} /> : null}
        </View>
        <Text numberOfLines={2} style={[body(12), { color: T.text2 }]}>{s.description}</Text>
        <Text style={[body(11), { color: T.text3 }]}>{who(s)}</Text>
      </View>
      <Icon name={Icons.ChevronRight} size={18} color={T.text3} />
    </YouRow>
  );

  return (
    <>
      <Screen
        title={t('Skills')}
        onBack={() => nav.back()}
        actions={
          <YouBarMenu
            icon={Icons.Add}
            label={t('Nova skill')}
            items={[
              new YouMenuItem(t('Escrever uma'), Icons.EditNote, false, () => setAdding(true)),
              new YouMenuItem(t('Ligar do Claude Code ou Codex'), Icons.Link, false, () => setLinking(true)),
            ]}
          />
        }
      >
        <YouList>
          {pending.length > 0 ? (
            <YouSection header={t('Propostas pelos agentes')}>
              <YouRows items={pending} row={(s: Skill) => <ProposedSkill skill={s} />} />
            </YouSection>
          ) : null}
          {active.length > 0 ? (
            <YouSection header={t('Em uso')}>
              <YouRows items={active} row={SkillRow} />
            </YouSection>
          ) : null}
          {active.length === 0 && pending.length === 0 ? (
            <View style={{ paddingTop: 40 }}>
              <YouUnavailable
                title={t('Nenhuma skill')}
                icon={Icons.AutoFixHigh}
                detail={t('Uma skill é uma receita pra um tipo de tarefa ("como rodar os testes"). Os agentes leem quando precisam.')}
              />
            </View>
          ) : null}
          {archived.length > 0 ? (
            <YouSection header={t('Arquivadas')}>
              <YouRows items={archived} row={SkillRow} />
            </YouSection>
          ) : null}
        </YouList>
      </Screen>
      {adding ? <SkillEditor existing={null} onDismiss={() => setAdding(false)} /> : null}
      {linking ? <LocalSkillsSheet onDismiss={() => setLinking(false)} /> : null}
    </>
  );
}

/** A skill an agent wrote or changed: what, why, and the decision. */
export function ProposedSkill({ skill }: { skill: Skill }) {
  const store = useStore();
  const T = useTheme();
  const success = rememberYouSuccess();
  const [open, setOpen] = useState(false);
  const by = store.agent(skill.proposedBy);
  const old = skill.replaces != null ? (store.skills.find((s) => s.id === skill.replaces) ?? null) : null;
  const name = by?.name ?? t('Um agente');
  return (
    <View style={{ alignSelf: 'stretch', paddingHorizontal: 16, paddingVertical: 12, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <AgentFace agent={by} size={26} />
        <Text style={[body(15, 'semibold'), { color: T.text }]}>{old == null ? t('%@ propôs', name) : t('%@ quer mudar', name)}</Text>
      </View>
      <Text style={[body(17, 'semibold'), { fontFamily: Mono, color: T.text }]}>{skill.name}</Text>
      {skill.reason != null && skill.reason.length > 0 ? <Text style={[body(15), { color: T.text2 }]}>{skill.reason}</Text> : null}
      <Pressable
        onPress={() => {
          // AnimatedVisibility: the recipe opens and closes with a short animation.
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          setOpen(!open);
        }}
        accessibilityRole="button"
        style={{ alignSelf: 'flex-start', minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 4 }}
      >
        <Text style={[body(12, 'semibold'), { color: T.actionText }]}>{t('Ver a receita')}</Text>
        <Icon name={open ? Icons.ExpandLess : Icons.ExpandMore} size={16} color={T.actionText} />
      </Pressable>
      {open ? (
        <View style={{ paddingTop: 6, gap: 8 }}>
          {old != null && old.body !== skill.body ? (
            <>
              <Text style={[body(12, 'semibold'), { color: T.danger }]}>{t('Antes')}</Text>
              <Text style={[body(12), { fontFamily: Mono, color: T.text2, alignSelf: 'stretch', backgroundColor: alpha(T.danger, 0.07), borderRadius: 8, padding: 8 }]}>
                {old.body}
              </Text>
              <Text style={[body(12, 'semibold'), { color: T.good }]}>{t('Depois')}</Text>
            </>
          ) : null}
          <Text style={[body(12), { fontFamily: Mono, color: T.text, alignSelf: 'stretch', backgroundColor: alpha(T.good, 0.07), borderRadius: 8, padding: 8 }]}>
            {skill.body}
          </Text>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <YouHalfButton
          title={t('Recusar')}
          prominent={false}
          style={{ flex: 1 }}
          onClick={() => {
            store.launch(() => store.perform('decideSkill', { id: skill.id, approve: false }, t('Não consegui recusar.')));
          }}
        />
        <YouHalfButton
          title={t('Aprovar')}
          prominent
          style={{ flex: 1 }}
          onClick={() => {
            success();
            store.launch(() => store.perform('decideSkill', { id: skill.id, approve: true }, t('Não consegui aprovar.')));
          }}
        />
      </View>
    </View>
  );
}

/** One skill: when to use it, who uses it, the recipe; its versions. */
export function SkillScreen({ id }: { id: string }) {
  const store = useStore();
  const nav = useNav();
  const T = useTheme();
  const [editing, setEditing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [compare, setCompare] = useState<number | null>(null);
  const [versions, setVersions] = useState<SkillVersion[]>([]);
  const [removing, setRemoving] = useState(false);
  const s = store.skills.find((x) => x.id === id) ?? null;

  const updatedAt = s?.updatedAt;
  const skillId = s?.id;
  useEffect(() => {
    if (skillId == null) return;
    let alive = true;
    void (async () => {
      let list: SkillVersion[] = [];
      try {
        list = [...(await store.request('skillVersions', { skillId }, SkillVersion.list))].sort((a, b) => b.at - a.at);
        if (alive) setFailed(false);
      } catch {
        if (alive) setFailed(true);
      }
      if (alive) setVersions(list);
    })();
    return () => { alive = false; };
    // Again when the skill changes (LaunchedEffect(s?.updatedAt)).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updatedAt, attempt, skillId]);

  const items: YouMenuItem[] = [];
  if (s != null) {
    if (s.source == null) items.push(new YouMenuItem(t('Editar'), Icons.Edit, false, () => setEditing(true)));
    items.push(new YouMenuItem(s.state === 'archived' ? t('Desarquivar') : t('Arquivar'), Icons.Archive, false, () => {
      store.launch(() => store.perform('archiveSkill', { id: s.id, archived: s.state !== 'archived' }, t('Não consegui arquivar.')));
    }));
    items.push(new YouMenuItem(t('Apagar'), Icons.Delete, true, () => setRemoving(true)));
  }

  return (
    <>
      <Screen
        title=""
        onBack={() => nav.back()}
        actions={s != null ? <YouBarMenu icon={Icons.MoreHoriz} label={t('Mais')} items={items} /> : null}
      >
        {s == null ? null : (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, gap: 16 }}>
            <View style={{ gap: 6 }}>
              <Text style={[body(22, 'bold'), { fontFamily: Mono, color: T.text }]}>{s.name}</Text>
              <Text style={[body(17), { color: T.text2 }]}>{s.description}</Text>
              <Text style={[body(12), { color: T.text3 }]}>
                {s.agents.length === 0
                  ? t('Todo o time usa')
                  : t('Usam: %@', s.agents.map((a) => store.agent(a)?.name).filter((n): n is string => n != null).join(', '))}
              </Text>
              {s.source != null ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Icon name={Icons.Link} size={14} color={T.text3} />
                  <Text style={[body(12), { color: T.text3, flexShrink: 1 }]}>{t('Ligada a uma skill do Claude Code ou do Codex: muda lá, não aqui.')}</Text>
                </View>
              ) : null}
            </View>
            <View style={[card(T), { alignSelf: 'stretch' }]}>
              <MarkdownView text={s.body} size={15} />
            </View>
            {failed && <Pressable accessibilityRole="button" onPress={()=>retry(n=>n+1)}>
              <Text style={{color:T.actionText}}>{t('Não consegui carregar as versões. Tentar novamente')}</Text>
            </Pressable>}
            {versions.length > 0 ? (
              <View style={[card(T), { alignSelf: 'stretch', gap: 8 }]}>
                <Text style={[body(17, 'semibold'), { color: T.text }]}>{t('Versões')}</Text>
                {versions.map((v) => (
                  <View key={v.id}>
                  <View style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', paddingVertical: 4 }}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[body(15, 'medium'), { color: T.text }]}>{When.ago(v.at)}</Text>
                      <Text style={[body(12), { color: T.text3 }]}>{v.by === 'me' ? t('Você') : (store.agent(v.by)?.name ?? t('Um agente'))}</Text>
                    </View>
                    {v.body !== s.body ? (
                      <YouSmallButton
                        title={t('Voltar a esta')}
                        onClick={() => {
                          store.launch(() => store.perform('restoreSkill', { skillId: s.id, versionId: v.id }, t('Não consegui voltar.')));
                        }}
                      />
                    ) : null}
                  </View>
                  {v.body !== s.body && <Pressable accessibilityRole="button" onPress={()=>setCompare(compare === v.id ? null : v.id)}>
                    <Text style={[body(14,'semibold'),{color:T.actionText}]}>{t('Comparar com a atual')}</Text>
                  </Pressable>}
                  {compare === v.id && <View style={{gap:8, marginVertical:10}}>
                    <Text style={[body(14,'bold'),{color:T.text}]}>{t('Versão anterior')}</Text>
                    <Text selectable style={[body(14),{color:T.text2}]}>{v.body}</Text>
                    <Text style={[body(14,'bold'),{color:T.text}]}>{t('Versão atual')}</Text>
                    <Text selectable style={[body(14),{color:T.text2}]}>{s.body}</Text>
                  </View>}
                  </View>
                ))}
              </View>
            ) : null}
          </ScrollView>
        )}
      </Screen>
      {editing && s != null ? <SkillEditor existing={s} onDismiss={() => setEditing(false)} /> : null}
      {removing && s != null ? (
        <Confirm
          title={t('Apagar %@?', s.name)}
          action={t('Apagar')}
          destructive
          onDismiss={() => setRemoving(false)}
          onConfirm={() => {
            store.launch(() => store.perform('removeSkill', { id: s.id }, t('Não consegui apagar.')));
            nav.back();
          }}
        />
      ) : null}
    </>
  );
}

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((x) => b.has(x));

/** A skill, written: its name, when to use it, the recipe, and who follows it. */
export function SkillEditor({ existing, onDismiss }: { existing: Skill | null; onDismiss: () => void }) {
  const store = useStore();
  const T = useTheme();
  const [name, setName] = useState(existing?.name ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [recipe, setRecipe] = useState(existing?.body ?? '');
  const [agents, setAgents] = useState<ReadonlySet<string>>(() => new Set(existing?.agents ?? []));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);

  // Changed since it opened: Cancel asks, and the swipe down waits.
  const dirty =
    name !== (existing?.name ?? '') ||
    description !== (existing?.description ?? '') ||
    recipe !== (existing?.body ?? '') ||
    !sameSet(agents, new Set(existing?.agents ?? []));

  return (
    <>
      <Sheet
        onDismiss={onDismiss}
        title={existing == null ? t('Nova skill') : t('Editar skill')}
        confirm={t('Salvar')}
        confirmEnabled={name.trim().length > 0 && description.trim().length > 0 && recipe.trim().length > 0}
        busy={busy}
        dismissable={!dirty && !busy}
        onCancel={() => { if (!busy) { if (dirty) setAsking(true); else onDismiss(); } }}
        onConfirm={() => {
          setBusy(true);
          setError(null);
          const skill: Record<string, JSON> = {
            name: name.trim(),
            description,
            body: recipe,
            agents: [...agents].sort(),
          };
          if (existing?.id != null) skill.id = existing.id;
          store.launch(async () => {
            try {
              await store.saveSkill(skill);
              onDismiss();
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
            <YouField placeholder={t('nome-curto')} value={name} onChange={setName} mono capitalization="none" autocorrect={false} />
            <YouDivider />
            <YouField placeholder={t('Quando usar, numa linha')} value={description} onChange={setDescription} singleLine={false} />
          </YouSection>
          <YouSection header={t('A receita (Markdown)')}>
            <YouField placeholder="" value={recipe} onChange={setRecipe} singleLine={false} minLines={10} mono size={15} style={{ minHeight: 220 }} />
          </YouSection>
          <YouSection header={t('Quem usa')} footer={t('Ninguém marcado: o time todo.')}>
            <YouRows
              items={store.team}
              row={(a: Agent) => (
                <YouToggle
                  title={a.name}
                  checked={agents.has(a.id)}
                  onChange={(on: boolean) => setAgents((now) => {
                    const next = new Set(now);
                    if (on) next.add(a.id); else next.delete(a.id);
                    return next;
                  })}
                />
              )}
            />
          </YouSection>
          {error != null ? (
            <YouSection>
              <YouText text={error} color={T.danger} />
            </YouSection>
          ) : null}
        </ScrollView>
      </Sheet>
      {asking ? <YouDiscardAsk onDiscard={onDismiss} onDismiss={() => setAsking(false)} /> : null}
    </>
  );
}
