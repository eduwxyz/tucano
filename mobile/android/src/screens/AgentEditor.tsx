import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Route } from '../app/Nav';
import { Refusal, useStore } from '../app/Store';
import { at, deepEqual, obj, plain, randomUUID, type Agent, type JSON, type Message } from '../core/Models';
import { Org } from '../core/Org';
import { replacedCards } from '../core/Cards';
import { DEFAULT_FACE, avatarIdOf, hasPlush, type AvatarFinish } from '../core/Plush';
import { avatars } from '../generated/avatar';
import { AvatarArt, LiveAvatar } from '../ui/Avatars';
import { Icon, Icons, Pill, SoftButton, type IconName } from '../ui/Design';
import { L10n, t } from '../ui/L10n';
import { Confirm, Notice, Sheet } from '../ui/Scaffolds';
import { Theme, alpha, body, useTheme, type Color } from '../ui/Theme';
import {
  FormButton,
  FormColumn,
  FormField,
  FormPicker,
  FormRow,
  FormSection,
  FormSheet,
  FormToggle,
  rememberHaptics,
} from './TeamKit';

/** A model the app lists: its id, its name, a hint at what it's good for. (Models.Model) */
class Model {
  constructor(readonly id: string, readonly label: string, readonly hint: string) {}
}

/** The models the app lists (types.ts MODELS); an agent on another one keeps it. */
export const Models = {
  Model,

  get all(): Model[] {
    return [
      new Model('sonnet', 'Claude Sonnet', t('Bom pra maioria')),
      new Model('opus', 'Claude Opus', t('Tarefas longas e difíceis')),
      new Model('haiku', 'Claude Haiku', t('Rápido, gasta pouco do plano')),
      new Model('gpt-5.6-luna', 'GPT-5.6 Luna', t('Bom pra maioria')),
      new Model('gpt-5.6-terra', 'GPT-5.6 Terra', t('Problemas difíceis')),
      new Model('gpt-5.6-sol', 'GPT-5.6 Sol', t('O mais capaz, mais lento')),
    ];
  },

  label(id: string): string {
    const known = Models.all.find((m) => m.id === id);
    if (known) return known.label;
    if (id.length === 0) return t('padrão');
    const parts = id.split(':');
    return parts[parts.length - 1];
  },

  get efforts(): [string, string][] {
    return [['low', t('Baixo')], ['medium', t('Médio')], ['high', t('Alto')], ['xhigh', t('Máximo')]];
  },

  colors: ['sky', 'indigo', 'violet', 'rose', 'amber', 'green', 'teal', 'graphite'] as string[],
};

/** The drawn characters an agent can take (Open Bot Avatar's starters and gallery, MIT), as the desktop offers them. */
export const Characters = {
  all(): JSON[] {
    return avatars as JSON[];
  },

  id(def: JSON | null | undefined): string | null {
    return plain(at(obj(def), 'id')) ?? null;
  },

  name(def: JSON): string {
    return plain(at(obj(def), 'name')) ?? '';
  },
};

/** A handle from a name: "Ana Lúcia" → "ana-lucia". (AgentEditor.slug) */
export function agentSlug(s: string): string {
  const flat = s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
  let kept = '';
  for (const ch of flat) kept += /[\p{L}\p{Nd}]/u.test(ch) ? ch : '-';
  return kept.replace(/-+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
}

/** Everything the form changes, to compare with how it opened. */
type AgentFields = {
  name: string; handle: string; role: string; color: string; instructions: string; modelId: string;
  effort: string; computer: string; limit: string; avatar: JSON | null; avatarFinish: AvatarFinish | null; web: boolean; browser: boolean;
  channels: Set<string>; grants: Record<string, string>; boss: string;
};

/** Kotlin's String.toDoubleOrNull: Java's decimal grammar (an optional sign, a `d`/`f` at the end). */
function toDoubleOrNull(s: string): number | null {
  if (!/^[+-]?(NaN|Infinity|((\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)[fFdD]?)$/.test(s)) return null;
  const v = Number(s.replace(/[fFdD]$/, ''));
  return Number.isNaN(v) && !s.includes('NaN') ? null : v;
}

function withoutNone(grants: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(grants)) if (v !== 'none') out[k] = v;
  return out;
}

/** Making an agent, or changing one: who it is, how it looks, what it runs on, what it may use, where it talks. (AgentEditor) */
export function AgentEditor({ existing, onDismiss, created = () => {} }: { existing: Agent | null; onDismiss: () => void; created?: (id: string) => void }) {
  const store = useStore();
  const T = useTheme();
  const haptics = rememberHaptics();

  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [handleTyped, setHandleTyped] = useState(false);
  const [role, setRole] = useState('');
  // Keep the original swatch selectable, even when it overrides the same named preset.
  const custom = existing?.customColor && /^#[0-9a-f]{6}$/i.test(existing.customColor) ? existing.customColor : null;
  const colors = custom ? [custom, ...Models.colors] : Models.colors;
  const [color, setColor] = useState('teal');
  const tint = color === custom ? color : Theme.hex(color);
  const [avatar, setAvatar] = useState<JSON | null>(existing == null ? DEFAULT_FACE : null);
  const [avatarFinish, setAvatarFinish] = useState<AvatarFinish | null>(existing == null ? 'felt' : null);
  const [instructions, setInstructions] = useState('');
  const [modelId, setModelId] = useState('sonnet');
  const [effort, setEffort] = useState('medium');
  const [computer, setComputer] = useState('none');
  const [web, setWeb] = useState(true);
  const [browser, setBrowser] = useState(false);
  const [limit, setLimit] = useState('20'); // millions of tokens, as typed: read on every keystroke
  const [channels, setChannels] = useState<Set<string>>(new Set());
  const [boss, setBoss] = useState(''); // the agent it answers to; empty: no one
  const [grants, setGrants] = useState<Record<string, string>>({}); // connector → none, read, read_write
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [start, setStart] = useState<AgentFields | null>(null); // as it opened, to know what changed

  const fields = (): AgentFields => ({ name, handle, role, color, instructions, modelId, effort, computer, limit, avatar, avatarFinish, web, browser, channels, grants: withoutNone(grants), boss });
  const now = useRef(fields());
  now.current = fields();

  // As it opens: the agent's own values, or a new one's.
  useEffect(() => {
    let alive = true;
    const shown = shownLimit(store.settings.defaultLimit);
    setLimit(shown);
    const a = existing;
    if (a == null) {
      const opened: AgentFields = { ...now.current, limit: shown };
      setStart(opened);
      // A new one runs on what this Tucano has signed in, not always Claude.
      void store.everydayModel().then((m) => {
        if (!alive) return;
        if (now.current.modelId === 'sonnet') {
          setModelId(m);
          setStart({ ...now.current, modelId: m });
        }
      });
      return () => { alive = false; };
    }
    const w = at(a.raw, 'web');
    const g: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj(at(a.raw, 'grants')) ?? {})) {
      const p = plain(v);
      if (p !== undefined) g[k] = p;
    }
    const f: AgentFields = {
      name: a.name,
      handle: a.handle,
      role: a.role,
      color: custom ?? a.color,
      avatar: a.avatar,
      avatarFinish: a.avatarFinish,
      instructions: plain(at(a.raw, 'instructions')) ?? '',
      modelId: a.modelId.length === 0 ? 'sonnet' : a.modelId,
      effort: plain(at(a.raw, 'effort')) ?? 'medium',
      computer: a.computer ? (a.computerKind === 'linux' ? 'linux' : 'mac') : 'none',
      web: w === undefined ? true : w !== false,
      browser: a.browser,
      limit: shownLimit(a.limit),
      channels: new Set(store.conversations.filter((c) => c.isChannel && c.members.includes(a.id)).map((c) => c.id)),
      grants: g,
      boss: a.reportsTo ?? '',
    };
    setName(f.name); setHandle(f.handle); setHandleTyped(true); setRole(f.role); setColor(f.color); setAvatar(f.avatar); setAvatarFinish(f.avatarFinish);
    setInstructions(f.instructions);
    setModelId(f.modelId);
    setEffort(f.effort);
    setComputer(f.computer);
    setWeb(f.web);
    setBrowser(f.browser);
    setLimit(f.limit);
    setChannels(f.channels);
    setGrants(f.grants);
    setBoss(f.boss);
    setStart({ ...f, grants: withoutNone(f.grants) });
    return () => { alive = false; };
  }, []);

  const handleError: string | null =
    handle.length === 0 ? null
      : !/^[a-z0-9][a-z0-9_-]{1,31}$/.test(handle) ? t('Use 2 a 32 letras minúsculas, números, - ou _.')
        : store.agents.some((x) => x.handle === handle && x.id !== existing?.id) ? t('@%@ já existe.', handle)
          : null;
  // The monthly limit typed, in millions of tokens; null when it isn't a number. 0 is no limit, as everywhere else.
  const typed = toDoubleOrNull(limit.trim().replace(/,/g, '.'));
  const limitMi: number | null = typed != null && Number.isFinite(typed) && typed >= 0 ? typed : null;
  // Whom it may answer to: not itself, nor anyone below it, nor the Tuca.
  const bosses: Agent[] = existing != null ? Org.bosses(existing.id, store.agents) : store.team;
  const canSave = name.trim().length > 0 && handle.length > 0 && handleError == null && limitMi != null;

  const save = () => {
    setBusy(true);
    store.launch(async () => {
      try {
        const r: Record<string, JSON> = {
          ...(existing?.raw ?? {
            id: randomUUID().toLowerCase(), used: 0, grants: {},
            memory: 'auto', maxRoutines: 10, archived: false,
          }),
        };
        r.name = name.trim();
        r.handle = handle;
        r.role = role;
        if (color !== custom) {
          r.color = color;
          delete r.customColor;
        }
        const avatarId = avatarIdOf(avatar);
        if (avatarFinish === 'felt' && avatar == null) {
          r.avatar = DEFAULT_FACE;
          r.avatarFinish = 'felt';
        } else if (avatar == null || (avatarId === 'tucano-face' && avatarFinish == null)) {
          delete r.avatar;
          delete r.avatarFinish;
        } else {
          r.avatar = avatar;
          if (avatarFinish == null) delete r.avatarFinish;
          else r.avatarFinish = avatarFinish;
        }
        r.instructions = instructions;
        r.modelId = modelId;
        r.effort = effort;
        r.limit = Math.round((limitMi ?? 0) * 1_000_000);
        r.computer = computer !== 'none';
        if (computer !== 'none') r.computerKind = computer;
        r.web = web;
        r.browser = browser;
        r.grants = withoutNone(grants);
        if (boss.length === 0) delete r.reportsTo;
        else r.reportsTo = boss;
        await store.saveAgent(r, [...channels]);
        haptics.success();
        setBusy(false);
        const id = plain(r.id) ?? null;
        onDismiss();
        if (existing == null && id != null) created(id);
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        setBusy(false);
        setError(e.why);
      }
    });
  };

  const managed = at(store.settings.raw, 'managedLlm') === true;
  const models: [string, string][] = Models.all.filter((m) => !managed || !m.id.startsWith('gpt')).map((m) => [m.id, m.label]);
  if (!Models.all.some((m) => m.id === modelId)) models.push([modelId, Models.label(modelId)]);
  const computers: [string, string][] = [['none', t('Nenhum')], ['mac', t('Este computador')]];
  if (store.isolatedComputers || computer === 'linux') computers.push(['linux', t('Linux isolado')]);
  const levels: [string, string][] = [['none', t('Não usa')], ['read', t('Só lê')], ['read_write', t('Lê e escreve')]];
  const all = store.conversations.filter((c) => c.isChannel).sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
  const bossOptions: [string, string][] = [['', t('Ninguém')]];
  for (const b of bosses) bossOptions.push([b.id, b.role.length === 0 ? b.name : `${b.name} · ${b.role}`]);
  if (boss.length > 0 && !bosses.some((b) => b.id === boss)) bossOptions.push([boss, store.agent(boss)?.name ?? t('Agente')]);

  return (
    <>
      <FormSheet
        onDismiss={onDismiss}
        title={existing == null ? t('Novo agente') : t('Editar %@', existing.name)}
        dirty={start != null && !deepEqual(fields(), start)}
        busy={busy}
        confirm={existing == null ? t('Criar') : t('Salvar')}
        confirmEnabled={canSave}
        onConfirm={save}
      >
        <FormColumn>
          {/* How it looks: the character (tap to pick) and its color. */}
          <View style={{ alignSelf: 'stretch', alignItems: 'center', gap: 10 }}>
            <AgentPreview avatar={avatar} finish={avatarFinish} tint={tint} onClick={() => setPicking(true)} />
            <Text style={[body(12), { color: T.text3 }]}>{t('Toque pra escolher o personagem')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ alignSelf: 'stretch', flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 10, flexGrow: 1, justifyContent: 'center' }}>
              {colors.map((c) => {
                const on = c === color;
                return (
                  <Pressable
                    key={c}
                    onPress={() => { setColor(c); haptics.selection(); }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on, checked: on }}
                    accessibilityLabel={c}
                    style={{ width: 38, height: 38, borderRadius: 19, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderWidth: on ? 2.5 : 0, borderColor: T.text }}
                  >
                    <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c === custom ? c : Theme.agent(c) }} />
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
          <FormSection footer={handleError} footerColor={T.danger}>
            <FormField
              value={name}
              onValueChange={(v: string) => { setName(v); if (!handleTyped && existing == null) setHandle(agentSlug(v)); }}
              placeholder={t('Nome')}
              style={body(17, 'semibold')}
              capitalization="words"
            />
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={[body(16), { color: T.text3 }]}>@</Text>
              <View style={{ flex: 1 }}>
                <FormField
                  value={handle}
                  onValueChange={(v: string) => { setHandle(v.toLowerCase()); setHandleTyped(true); }}
                  placeholder={t('apelido')}
                  capitalization="none"
                  autoCorrect={false}
                />
              </View>
            </View>
            <FormField value={role} onValueChange={setRole} placeholder={t('Papel (ex.: Revisora e QA)')} />
          </FormSection>
          <FormSection header={t('Como trabalha')}>
            <FormField value={instructions} onValueChange={setInstructions} placeholder={t('O que ele faz, como, o que evita…')} singleLine={false} minLines={6} />
          </FormSection>
          <FormSection header={t('Modelo')} footer={limitMi == null ? t('Use um número, ou 0 pra não ter limite.') : null} footerColor={T.danger}>
            <FormPicker title={t('Modelo')} selected={modelId} options={models} onSelect={setModelId} />
            <FormPicker title={t('Esforço')} selected={effort} options={Models.efforts} onSelect={setEffort} />
            <FormRow>
              <Text style={[body(16), { color: T.text, flex: 1 }]}>{t('Limite do mês')}</Text>
              <View style={{ width: 80 }}>
                <FormField
                  value={limit}
                  onValueChange={setLimit}
                  placeholder="20"
                  style={{ ...body(16), textAlign: 'right' }}
                  keyboardType="decimal"
                  autoCorrect={false}
                />
              </View>
              <Text style={[body(16), { color: T.text3 }]}>{t('mi de tokens')}</Text>
            </FormRow>
          </FormSection>
          <FormSection header={t('O que pode usar')} footer={t('Os conectores que ele pode usar e as pastas emprestadas se ajustam no Tucano completo.')}>
            <FormPicker title={t('Computador')} selected={computer} options={computers} onSelect={setComputer} />
            <FormToggle title={t('Pesquisa na web')} checked={web} onChange={setWeb} />
            <FormToggle title={t('Navegador próprio')} checked={browser} onChange={setBrowser} />
          </FormSection>
          {store.connectors.length > 0 ? (
            <FormSection header={t('Conectores')} footer={t('O que pede sua aprovação depende da autonomia do agente.')}>
              {store.connectors.map((c) => (
                <FormPicker key={c.id} title={c.name} selected={grants[c.id] ?? 'none'} options={levels} onSelect={(v: string) => setGrants((g) => ({ ...g, [c.id]: v }))} />
              ))}
            </FormSection>
          ) : null}
          {all.length > 0 ? (
            <FormSection header={t('Canais')}>
              {all.map((c) => (
                <FormToggle
                  key={c.id}
                  title={`# ${c.name}`}
                  checked={channels.has(c.id)}
                  onChange={(on: boolean) => setChannels((s) => { const n = new Set(s); if (on) n.add(c.id); else n.delete(c.id); return n; })}
                />
              ))}
            </FormSection>
          ) : null}
          {store.org && (bosses.length > 0 || boss.length > 0) ? (
            <FormSection header={t('Time')} footer={t('Quem está acima passa trabalho a ele e recebe a resposta de volta.')}>
              <FormPicker title={t('Responde a')} selected={boss} options={bossOptions} onSelect={setBoss} />
            </FormSection>
          ) : null}
          {existing != null ? (
            <FormSection footer={!existing.archived ? t('Sai do time: as respostas em andamento param e as rotinas desligam. Dá pra trazer de volta.') : null}>
              <FormButton
                title={existing.archived ? t('Trazer de volta pro time') : t('Arquivar %@', existing.name)}
                destructive={!existing.archived}
                onClick={() => setArchiving(true)}
              />
            </FormSection>
          ) : null}
        </FormColumn>
      </FormSheet>
      {/* Here, not at the bottom of a long form: a save that didn't go through has to be seen. */}
      {error != null ? <Notice title={t('Não deu certo')} message={error} onDismiss={() => setError(null)} /> : null}
      {picking ? (
        <CharacterPicker
          color={tint}
          selected={avatar}
          finish={avatarFinish}
          onFinish={setAvatarFinish}
          onSelect={setAvatar}
          onDismiss={() => setPicking(false)}
        />
      ) : null}
      {archiving && existing != null ? (
        <Confirm
          title={existing.archived ? t('Trazer de volta pro time') : t('Arquivar %@', existing.name)}
          action={existing.archived ? t('Trazer de volta') : t('Arquivar')}
          destructive={!existing.archived}
          onDismiss={() => setArchiving(false)}
          onConfirm={() => {
            const a = existing;
            store.launch(async () => {
              try {
                await store.archiveAgent(a.id, !a.archived);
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

function shownLimit(tokens: number): string {
  const mi = Math.round((tokens / 1_000_000) * 10) / 10.0;
  try {
    return new Intl.NumberFormat(L10n.locale, { maximumFractionDigits: 1, useGrouping: false }).format(mi);
  } catch {
    return String(mi);
  }
}

/** The character as it'll look, alive, on a wash of its color; a brush to pick another. */
function AgentPreview({ avatar, finish, tint, onClick }: { avatar: JSON | null; finish: AvatarFinish | null; tint: Color; onClick: () => void }) {
  const T = useTheme();
  const label = t('Toque pra escolher o personagem');
  const id = avatarIdOf(avatar);
  const inPlush = finish === 'felt' && hasPlush(id ?? 'tucano-face');
  const drawn = avatar ?? (inPlush ? DEFAULT_FACE : null);
  return (
    <View style={{ width: 130, height: 130 }}>
      <View
        style={{
          position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: 65, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
          backgroundImage: `linear-gradient(to bottom, ${alpha(tint, 0.35)}, ${alpha(tint, 0.1)})`,
        }}
      >
        {drawn != null && (finish != null || avatarIdOf(drawn) !== 'tucano-face') ? (
          <LiveAvatar
            key={(Characters.id(drawn) ?? 'null') + tint + (finish ?? '')}
            definition={drawn}
            color={tint}
            finish={finish}
            style={{ position: 'absolute', left: inPlush ? 6 : 14, top: inPlush ? 6 : 14, right: inPlush ? 6 : 14, bottom: inPlush ? 6 : 14 }}
          />
        ) : (
          <SimpleFace tint={tint} side={70} corner={21} />
        )}
      </View>
      {/* Over the character: the whole circle picks (the character itself doesn't take the touch). */}
      <Pressable
        onPress={onClick}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: 65, overflow: 'hidden' }}
      />
      <View pointerEvents="none" style={{ position: 'absolute', right: 0, bottom: 0, width: 34, height: 34, borderRadius: 17, backgroundColor: T.bg, padding: 3 }}>
        <View style={{ flex: 1, borderRadius: 14, backgroundColor: T.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={Icons.Brush} size={15} color="#ffffff" />
        </View>
      </View>
    </View>
  );
}

/** Tucano's own face: two eyes on its color. */
function SimpleFace({ tint, side, corner }: { tint: Color; side: number; corner: number }) {
  const eyeW = Math.trunc((side * 9) / 70);
  const eyeH = Math.trunc((side * 15) / 70);
  return (
    <View style={{ width: side, height: side, backgroundColor: tint, borderRadius: corner, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ flexDirection: 'row', gap: Math.trunc((side * 11) / 70), transform: [{ translateY: Math.trunc((-side * 3) / 70) }] }}>
        {[0, 1].map((i) => (
          <View key={i} style={{ width: eyeW, height: eyeH, backgroundColor: '#ffffff', borderRadius: Math.trunc((side * 4) / 70) }} />
        ))}
      </View>
    </View>
  );
}

/** The characters, in the agent's color: tap one to take it. (CharacterPicker) */
export function CharacterPicker({
  color,
  selected,
  finish = null,
  onFinish,
  onSelect,
  onDismiss,
}: {
  color: string;
  selected: JSON | null;
  finish?: AvatarFinish | null;
  onFinish?: (f: AvatarFinish | null) => void;
  onSelect: (def: JSON | null) => void;
  onDismiss: () => void;
}) {
  const T = useTheme();
  const haptics = rememberHaptics();
  const { width } = useWindowDimensions();
  const [all] = useState(() => Characters.all());
  // GridCells.Adaptive(92): as many columns of at least 92 as fit, sharing the width.
  const inner = width - 32;
  const columns = Math.max(1, Math.floor((inner + 12) / (92 + 12)));
  // Rounded down: cells that fill the row exactly can wrap the last one to the next line on pixel rounding.
  const cell = Math.floor((inner - (columns - 1) * 12) / columns) - 0.5;
  const isPlush = finish === 'felt';
  const defaultSelected = selected == null || Characters.id(selected) === 'tucano-face';
  return (
    <Sheet onDismiss={onDismiss} title={t('Personagem')} cancel={null} confirm={t('Pronto')} onConfirm={onDismiss}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
        {onFinish != null ? (
          <View style={{ flexDirection: 'row', gap: 8, backgroundColor: T.sunk, padding: 4, borderRadius: 999 }}>
            {([['felt', t('Pelúcia')], [null, t('Liso')]] as [AvatarFinish | null, string][]).map(([val, label]) => {
              const active = (val === 'felt' && isPlush) || (val == null && finish == null);
              return (
                <Pressable
                  key={label}
                  onPress={() => { haptics.selection(); onFinish(val); }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active, checked: active }}
                  style={{
                    flex: 1,
                    minHeight: 36,
                    borderRadius: 999,
                    backgroundColor: active ? T.ink : 'transparent',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={[body(14, active ? 'bold' : 'semibold'), { color: active ? T.onInk : T.text2 }]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          <View style={{ width: cell }}>
            <CharacterTile
              def={isPlush ? DEFAULT_FACE : null}
              label={t('Rosto simples')}
              color={color}
              finish={isPlush ? 'felt' : null}
              on={defaultSelected}
              onClick={() => { haptics.selection(); onSelect(isPlush ? DEFAULT_FACE : null); }}
            />
          </View>
          {all.map((def, i) => (
            <View key={Characters.id(def) ?? String(i)} style={{ width: cell }}>
              <CharacterTile
                def={def}
                color={color}
                finish={finish}
                on={Characters.id(def) === Characters.id(selected)}
                onClick={() => { haptics.selection(); onSelect(def); }}
              />
            </View>
          ))}
        </View>
      </ScrollView>
    </Sheet>
  );
}

/** The still picture of a character, redrawn once it comes in (AvatarArt draws it off screen). */
function useArt(def: JSON | null, color: string, finish: AvatarFinish | null): string | null {
  const [, redraw] = useState(0);
  const img = def != null ? AvatarArt.image(def, color, finish) : null;
  useEffect(() => {
    if (def == null || img != null) return;
    const timer = setInterval(() => {
      if (AvatarArt.image(def, color, finish) != null) { clearInterval(timer); redraw((n) => n + 1); }
    }, 200);
    return () => clearInterval(timer);
  }, [def, color, finish, img]);
  return img;
}

function CharacterTile({ def, label, color, finish, on, onClick }: { def: JSON | null; label?: string; color: string; finish: AvatarFinish | null; on: boolean; onClick: () => void }) {
  const T = useTheme();
  const name = label ?? (def != null ? Characters.name(def) : t('Rosto simples'));
  const img = useArt(def, color, finish);
  return (
    <Pressable
      onPress={onClick}
      accessibilityRole="radio"
      accessibilityState={{ selected: on, checked: on }}
      style={{
        alignSelf: 'stretch', borderRadius: 18, overflow: 'hidden', backgroundColor: on ? T.accentSoft : T.panel,
        borderWidth: on ? 2 : 1, borderColor: on ? T.accent : T.border, paddingVertical: 10 - (on ? 2 : 1) /* the border takes room in RN, not in Compose */, alignItems: 'center', gap: 4,
      }}
    >
      <View style={{ width: 64, height: 64, alignItems: 'center', justifyContent: 'center' }}>
        {def == null ? (
          <Icon name={Icons.SentimentSatisfied} size={40} color={T.text3} />
        ) : img != null ? (
          <Image source={{ uri: img }} contentFit="contain" style={{ width: 64, height: 64 }} />
        ) : (
          <ActivityIndicator size={20} color={T.text3} />
        )}
      </View>
      <Text numberOfLines={1} ellipsizeMode="tail" style={[body(11), { color: T.text2 }]}>{name}</Text>
    </Pressable>
  );
}

/** An agent the Tuca proposes, as a card in its conversation: create it, or let it go. (DraftCard) */
export function DraftCard({ message }: { message: Message }) {
  const store = useStore();
  const T = useTheme();
  const haptics = rememberHaptics();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draft = message.run?.agentDraft ?? null;
  if (draft == null) return null;
  const created = draft.agentId != null ? store.agent(draft.agentId) : null;
  const replaced = replacedCards(message, store.messages.values()).has('draft');
  const locked = busy || message.run?.isWorking || store.isDeciding('proposal:' + message.id);
  const settle = (undo: boolean) => {
    if (locked) return;
    setError(null);
    store.launch(async () => {
      try {
        await store.settleDraft(message.id, undo);
      } catch (e) {
        setError(e instanceof Refusal ? e.why : String(e));
      }
    });
  };
  const access = Object.entries(draft.grants)
    .filter(([, level]) => level !== 'none')
    .map(([id, level]) => `${store.connectors.find((c) => c.id === id)?.name ?? t('conector')} (${level === 'read_write' ? t('leitura e escrita') : t('leitura')})`)
    .join(', ');

  const create = () => {
    if (locked) return;
    setError(null);
    setBusy(true);
    store.launch(async () => {
      try {
        const c = await store.createFromDraft(message.id);
        if (c != null) {
          haptics.success();
          const task = draft.task;
          if (task != null && task.length > 0) await store.send(task, c);
          store.go(Route.Chat(c));
        }
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        setError(e.why);
      }
      setBusy(false);
    });
  };

  const effortWord = Models.efforts.find(([id]) => id === draft.effort)?.[1] ?? draft.effort;
  const reason = draft.reason;
  const task = draft.task;
  return (
    <View style={{ alignSelf: 'stretch', backgroundColor: T.panel, borderRadius: 20, borderWidth: 1.5, borderColor: alpha(T.accent, 0.5), padding: 14.5 /* 16 less the border */, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <SimpleFace tint={Theme.agent(draft.color)} side={44} corner={13} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[body(17, 'semibold'), { color: T.text }]}>{draft.name}</Text>
          <Text style={[body(15), { color: T.text2 }]}>{draft.role.length === 0 ? t('Agente') : draft.role}</Text>
        </View>
        <Pill text={t('proposta da Tuca')} color={T.accent} />
      </View>
      <Pressable onPress={() => setOpen(!open)}>
        <Text numberOfLines={open ? undefined : 4} ellipsizeMode="tail" style={[body(16), { color: T.text }]}>{draft.instructions}</Text>
      </Pressable>
      <View style={{ gap: 5 }}>
        <DraftLine icon={Icons.AutoAwesome} text={`${Models.label(draft.modelId)} · ${effortWord}`} />
        <DraftLine icon={Icons.Language} text={draft.web ? t('Web ligada') : t('Sem web')} />
        <DraftLine icon={Icons.Extension} text={access.length === 0 ? t('Sem conectores') : access} />
      </View>
      {draft.maxRoutines != null && <Text style={[body(14), { color: T.text2 }]}>{t('Rotinas simultâneas: %lld', draft.maxRoutines)}</Text>}
      {!!draft.rehearsal && <Text style={[body(14), { color: T.text2 }]}>{draft.rehearsal}</Text>}
      {reason != null && reason.length > 0 ? <Text style={[body(12), { color: T.text3 }]}>{reason}</Text> : null}
      {task != null && task.length > 0 ? <Text style={[body(12), { color: T.text3 }]}>{t('Primeira tarefa: “%@”', task)}</Text> : null}
      {error != null ? <Text style={[body(12), { color: T.danger }]}>{error}</Text> : null}
      {draft.state === 'created' && draft.auto && <Text style={[body(14), { color: T.good }]}>{t('Aplicado automaticamente')}</Text>}
      {draft.supported && draft.state === 'created' && store.isAdmin && draft.undoUntil > Date.now() &&
        <SoftButton title={t('Desfazer')} enabled={!locked} onClick={() => settle(true)} />}
      {!draft.supported || !message.id ? (
        <SoftButton title={t('Abrir no Tucano completo')} onClick={() => { store.page = store.server.origin; }} />
      ) : draft.state === 'created' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1, alignItems: 'flex-start' }}>
            <Pill text={created != null ? t('%@ entrou no time', created.name) : t('criado')} color={T.good} />
          </View>
          {created != null ? (
            <Pressable
              onPress={() => store.launch(async () => { const c = await store.dm(created); if (c != null) store.go(Route.Chat(c)); })}
              accessibilityRole="button"
              style={{ borderRadius: 999, overflow: 'hidden', padding: 8 }}
            >
              <Text style={[body(15, 'semibold'), { color: T.actionText }]}>{t('Abrir conversa')}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : draft.state === 'dismissed' ? (
        <View style={{ flexDirection: 'row' }}><Pill text={t('descartado')} /></View>
      ) : draft.state === 'undone' ? (
        <Text style={[body(14), { color: T.text2 }]}>{t('Desfeito')}</Text>
      ) : replaced ? (
        <Text style={[body(12), { color: T.text3 }]}>{t('Trocada por uma proposta mais nova.')}</Text>
      ) : (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <SoftButton title={t('Descartar')} style={{ flex: 1 }} enabled={!locked} onClick={() => settle(false)} />
          {store.isAdmin ? <SoftButton title={t('Criar %@', draft.name)} style={{ flex: 1 }} color={T.action} text="#ffffff" enabled={!locked} onClick={create} />
            : <Text style={[body(14), { flex: 1, color: T.text2 }]}>{t('Só um admin pode criar agentes.')}</Text>}
        </View>
      )}
    </View>
  );
}

function DraftLine({ icon, text }: { icon: IconName; text: string }) {
  const T = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Icon name={icon} size={14} color={T.text2} />
      <Text style={[body(12), { color: T.text2, flexShrink: 1 }]}>{text}</Text>
    </View>
  );
}
