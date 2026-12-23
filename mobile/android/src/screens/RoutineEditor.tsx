import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Modal, Platform, Pressable, ScrollView, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Refusal, useStore } from '../app/Store';
import { arr, at, deepEqual, encodeJSON, num, obj, parseJSON, plain, type JSON, type Routine } from '../core/Models';
import { RoutineClock } from '../core/RoutineClock';
import { Icons } from '../ui/Design';
import { L10n, t } from '../ui/L10n';
import { Confirm } from '../ui/Scaffolds';
import { alpha, body, display, useTheme } from '../ui/Theme';
import {
  FormButton,
  FormColumn,
  FormError,
  FormField,
  FormPicker,
  FormRow,
  FormSection,
  FormSheet,
  FormToggle,
  SegmentedTrack,
  rememberHaptics,
} from './TeamKit';

/** Everything the form changes, to compare with how it opened. */
type RoutineFields = {
  name: string; agentId: string; place: string; prompt: string; whenKind: string; connectorId: string;
  tool: string; args: string; enabled: boolean; once: boolean; includeHistory: boolean; time: number; days: Set<number>; every: number;
};

/** Kotlin's String.toIntOrNull. */
function toIntOrNull(s: string): number | null {
  if (!/^[+-]?\d+$/.test(s)) return null;
  const n = parseInt(s, 10);
  return n >= -2147483648 && n <= 2147483647 ? n : null;
}

/**
 * A routine, made or changed: who does it, where it posts, what it's asked, and when: at set
 * times, or when something new shows up in a connector. (RoutineEditor)
 */
export function RoutineEditor({ existing, onDismiss }: { existing: Routine | null; onDismiss: () => void }) {
  const store = useStore();
  const T = useTheme();
  const haptics = rememberHaptics();

  const [name, setName] = useState('');
  const [agentId, setAgentId] = useState('');
  const [place, setPlace] = useState(''); // a channel's id, or "dm"
  const [prompt, setPrompt] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [includeHistory, setIncludeHistory] = useState(false);
  const [whenKind, setWhenKind] = useState('time'); // time, poll
  const [time, setTime] = useState(9 * 60); // minutes since midnight, on the phone's clock
  const partial = useRef<{ id: string; offset: number } | null>(null);
  const saving = useRef(false);
  const [days, setDays] = useState<Set<number>>(new Set([1, 2, 3, 4, 5]));
  const [once, setOnce] = useState(false);
  const [connectorId, setConnectorId] = useState('');
  const [tool, setTool] = useState('');
  const [args, setArgs] = useState('{}');
  const [every, setEvery] = useState(5);
  const [check, setCheck] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [start, setStart] = useState<RoutineFields | null>(null); // as it opened, to know what changed
  const [pickingTime, setPickingTime] = useState(false);

  const fields = (): RoutineFields => ({ name, agentId, place, prompt, whenKind, connectorId, tool, args, enabled, once, includeHistory, time, days, every });

  // The channels the chosen agent is in: a routine posts only where its agent is.
  const channels = store.conversations.filter((c) => c.isChannel && c.members.includes(agentId)).sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));

  // The phone's offset from UTC, in minutes.
  const phoneOffset = -new Date().getTimezoneOffset();

  // The server's, read from a routine's next run: this one's, else any other on the clock. Null
  // when none says (no routine on the clock yet): the save finds out.
  const serverOffset = (): number | null => {
    const clocked = [...(existing != null ? [existing] : []), ...store.routines].filter((r) => r.enabled && r.trigger == null);
    for (const r of clocked) {
      if (arr(at(obj(r.schedule),'times'))) continue;
      const tm = plain(at(obj(r.schedule), 'time'));
      if (tm === undefined) continue;
      const atMs = r.nextAt;
      if (atMs == null) continue;
      const o = RoutineClock.serverOffset(tm, atMs);
      if (o != null) return o;
    }
    return null;
  };

  // As it opens.
  useEffect(() => {
    const f: RoutineFields = { ...fields() };
    f.agentId = store.team[0]?.id ?? '';
    f.place = 'dm';
    const r = existing;
    if (r != null) {
      f.name = r.name; f.agentId = r.agentId; f.prompt = r.prompt; f.enabled = r.enabled;
      f.place = store.conversation(r.conversationId)?.isChannel === true ? r.conversationId : 'dm';
      const s = obj(r.schedule);
      if (s !== undefined) {
        let saved = f.days;
        const d = arr(at(s, 'days'));
        if (d !== undefined) {
          const list: number[] = [];
          for (const x of d) { const v = num(x); if (v !== undefined) list.push(Math.trunc(v)); }
          saved = new Set(list);
        }
        const tm = plain(at(s, 'time'));
        const m = tm !== undefined ? RoutineClock.minutes(tm) : null;
        if (m != null) {
          // The server's clock, shown on the phone's.
          const here = RoutineClock.shift(saved, m, phoneOffset - (serverOffset() ?? phoneOffset));
          saved = here.days;
          f.time = here.minutes;
        }
        f.days = saved;
        f.once = at(s, 'once') === true;
      }
      const tr = obj(r.trigger);
      if (tr?.kind === 'poll' || tr?.kind === 'webhook') f.includeHistory = tr.includeHistory !== false;
      if (tr !== undefined && plain(at(tr, 'kind')) === 'poll') {
        f.whenKind = 'poll';
        f.connectorId = plain(at(tr, 'connectorId')) ?? '';
        f.tool = plain(at(tr, 'tool')) ?? '';
        const e = plain(at(tr, 'everyMinutes'));
        const ei = e !== undefined ? toIntOrNull(e) : null;
        if (ei != null) f.every = ei;
        const a = at(tr, 'args');
        if (a !== undefined) f.args = encodeJSON(a);
      }
    }
    setName(f.name); setAgentId(f.agentId); setPlace(f.place); setPrompt(f.prompt); setEnabled(f.enabled);
    setIncludeHistory(f.includeHistory);
    setTime(f.time); setDays(f.days); setOnce(f.once);
    setWhenKind(f.whenKind); setConnectorId(f.connectorId); setTool(f.tool); setEvery(f.every); setArgs(f.args);
    setStart(f);
  }, []);

  let parsed: JSON | null = null;
  try { parsed = parseJSON(args); } catch { parsed = null; }
  const argsJSON: JSON | null = (obj(parsed) !== undefined ? parsed : null) ?? (args.trim().length === 0 ? {} : null);

  const trigger: JSON | null = (() => {
    if (whenKind !== 'poll' || connectorId.length === 0 || tool.length === 0 || argsJSON == null) return null;
    const tg: Record<string, JSON> = {};
    const old = obj(existing?.trigger);
    // Keeps what it already saw.
    if (old !== undefined && plain(at(old, 'kind')) === 'poll' && plain(at(old, 'connectorId')) === connectorId && plain(at(old, 'tool')) === tool) Object.assign(tg, old);
    tg.kind = 'poll'; tg.connectorId = connectorId; tg.tool = tool; tg.args = argsJSON;
    tg.everyMinutes = every;
    return tg;
  })();

  const savedClock = obj(existing?.schedule);
  const webhook = plain(at(obj(existing?.trigger), 'kind')) === 'webhook';
  const preserveSchedule = webhook ||
    ['date','monthDay','times'].some(key => at(savedClock,key) != null);
  const canSave = name.trim().length > 0 && agentId.length > 0 && prompt.trim().length > 0 && (preserveSchedule || (whenKind === 'time' ? days.size > 0 : trigger != null));

  // The days and time as picked, on the server's clock (`offset` minutes from UTC).
  const schedule = (offset: number): Record<string, JSON> => {
    const there = RoutineClock.shift(days, time, offset - phoneOffset);
    const s: Record<string, JSON> = {
      days: [...there.days].sort((x, y) => x - y),
      time: RoutineClock.time(there.minutes),
    };
    if (once) s.once = true;
    return s;
  };

  const save = () => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    store.launch(async () => {
      try {
        let conversation = place;
        if (place === 'dm') {
          const r = existing;
          if (r != null && r.agentId === agentId && store.conversation(r.conversationId)?.isChannel !== true) {
            // Its own DM, kept: an admin changing someone else's routine doesn't move it to their own DM.
            conversation = r.conversationId;
          } else {
            const a = store.agent(agentId);
            const dm = a != null ? await store.dm(a) : null;
            if (dm == null) throw new Refusal(t('Não consegui abrir a conversa com esse agente.'));
            conversation = dm;
          }
        }
        const assumed = partial.current?.offset ?? serverOffset() ?? phoneOffset;
        const r: Record<string, JSON> = {
          name: name.trim(), agentId, conversationId: conversation,
          prompt, enabled, schedule: schedule(assumed),
        };
        if (partial.current) r.id = partial.current.id;
        else if (existing != null) r.id = existing.id;
        if (preserveSchedule) {
          if (existing?.schedule) r.schedule = existing.schedule;
          else delete r.schedule;
          if (existing?.trigger) r.trigger = existing.trigger;
        } else if (whenKind === 'poll') { if (trigger != null) r.trigger = trigger; }
        const savedTrigger = obj(r.trigger);
        if (savedTrigger?.kind === 'webhook' || (savedTrigger?.kind === 'poll' && store.isAdmin)) {
          r.trigger = { ...savedTrigger, includeHistory };
        }
        const back = obj(await store.request('saveRoutine', { routine: r }));
        // No routine said the server's clock before: this one's next run does. On another
        // clock, it goes again with the time moved, so it runs when it was picked here.
        const s = obj(at(back, 'schedule'));
        const tm = plain(at(s, 'time'));
        const atMs = num(at(back, 'nextAt'));
        const id = plain(at(back, 'id'));
        if (!preserveSchedule && r.trigger === undefined && tm !== undefined && atMs !== undefined && id !== undefined) {
          const actual = RoutineClock.serverOffset(tm, atMs);
          if (actual != null && actual !== assumed) {
            partial.current = { id, offset: actual };
            r.id = id;
            r.schedule = schedule(actual);
            await store.saveRoutine(r);
          }
        }
        haptics.success();
        setBusy(false);
        onDismiss();
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        setError(partial.current ? t('Rotina salva. Falta ajustar o horário. Salve de novo para concluir.') : e.why);
      } finally {
        saving.current = false;
        setBusy(false);
      }
    });
  };

  const test = () => {
    const tr = trigger;
    if (tr == null) return;
    setCheck(t('Olhando…'));
    store.launch(async () => {
      try {
        setCheck(await store.checkTrigger(tr));
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        setCheck(e.why);
      }
    });
  };

  const connector = store.connectors.find((c) => c.id === connectorId);
  return (
    <>
      <FormSheet
        onDismiss={onDismiss}
        title={existing == null ? t('Nova rotina') : t('Rotina')}
        dirty={start != null && !deepEqual(fields(), start)}
        busy={busy}
        confirm={t('Salvar')}
        confirmEnabled={canSave}
        onConfirm={save}
      >
        <FormColumn>
          <FormSection>
            <FormField value={name} onValueChange={setName} placeholder={t('Nome (ex.: Resumo da manhã)')} style={body(17, 'semibold')} />
            <FormPicker
              title={t('Quem faz')}
              selected={agentId}
              options={store.team.map((a): [string, string] => [a.id, a.name])}
              onSelect={(id: string) => {
                setAgentId(id);
                if (place !== 'dm' && !store.conversations.some((c) => c.id === place && c.isChannel && c.members.includes(id))) setPlace('dm');
              }}
            />
            <FormPicker
              title={t('Onde posta')}
              selected={place}
              options={[['dm', t('Conversa direta')] as [string, string], ...channels.map((c): [string, string] => [c.id, `# ${c.name}`])]}
              onSelect={setPlace}
            />
          </FormSection>
          <FormSection header={t('O que pedir')}>
            <FormField value={prompt} onValueChange={setPrompt} placeholder={t('Ex.: Resuma os e-mails importantes de ontem.')} singleLine={false} minLines={4} />
          </FormSection>
          {preserveSchedule ? <FormSection header={t('Quando')}>
            <Text style={[body(15),{color:T.text2}]}>{t('Este agendamento avançado será mantido. Para alterar os horários, abra o Tucano completo.')}</Text>
            {existing?.nextAt != null && <Text style={[body(15),{color:T.text}]}>{new Date(existing.nextAt).toLocaleString(L10n.locale)}</Text>}
          </FormSection> : <View style={{ gap: 10 }}>
            <FormSection header={t('Quando')} background="transparent">
              <SegmentedTrack
                titles={[t('Em horários'), t('Quando algo acontecer')]}
                selected={whenKind === 'time' ? 0 : 1}
                onSelect={(i: number) => setWhenKind(i === 0 ? 'time' : 'poll')}
              />
            </FormSection>
            <FormSection footer={whenKind === 'poll' ? t('O Tucano olha o conector de tempos em tempos; cada item novo vira um pedido pro agente.') : null}>
              {whenKind === 'time' ? (
                <>
                  <FormRow onClick={() => setPickingTime(true)}>
                    <Text style={[body(16), { color: T.text, flex: 1 }]}>{t('Hora')}</Text>
                    <Text style={[body(16, 'medium'), { color: T.text, backgroundColor: T.chip, borderRadius: 999, overflow: 'hidden', paddingHorizontal: 12, paddingVertical: 6 }]}>
                      {clock(time)}
                    </Text>
                  </FormRow>
                  <View style={{ alignSelf: 'stretch', paddingVertical: 8, flexDirection: 'row', gap: 6 }}>
                    {[0, 1, 2, 3, 4, 5, 6].map((d) => {
                      const on = days.has(d);
                      return (
                        <Pressable
                          key={d}
                          onPress={() => {
                            haptics.selection();
                            setDays((s) => { const n = new Set(s); if (on) n.delete(d); else n.add(d); return n; });
                          }}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: on, selected: on }}
                          style={{ flex: 1, minHeight: 36, borderRadius: 999, overflow: 'hidden', backgroundColor: on ? T.accent : T.bg, alignItems: 'center', justifyContent: 'center' }}
                        >
                          <Text style={[body(15, 'semibold'), { color: on ? '#ffffff' : T.text2 }]}>{dayName(d)}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <FormToggle title={t('Só uma vez')} checked={once} onChange={setOnce} />
                  {enabled && days.size > 0 && <View style={{gap: 5, paddingVertical: 10}}>
                    <Text style={[body(15,'semibold'), {color:T.text}]}>{t('Previsão no horário local')}</Text>
                    {RoutineClock.upcoming(days, time, once).map(date => (
                      <Text key={date.getTime()} style={[body(14), {color:T.text2}]}>{date.toLocaleString(L10n.locale, {weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}</Text>
                    ))}
                  </View>}
                </>
              ) : (
                <>
                  <FormPicker
                    title={t('Conector')}
                    selected={connectorId}
                    options={[['', t('Escolha')] as [string, string], ...store.connectors.map((c): [string, string] => [c.id, c.name])]}
                    onSelect={setConnectorId}
                  />
                  {connector != null ? (
                    <FormPicker
                      title={t('Ferramenta de leitura')}
                      selected={tool}
                      options={[['', t('Escolha')] as [string, string], ...connector.tools.filter((x) => x.cls === 'read' && x.enabled).map((x): [string, string] => [x.name, x.name])]}
                      onSelect={setTool}
                    />
                  ) : null}
                  <FormPicker
                    title={t('Olhar a cada')}
                    selected={String(every)}
                    options={[1, 5, 15, 60].map((n): [string, string] => [String(n), n === 60 ? t('1 hora') : t('%lld min', n)])}
                    onSelect={(v: string) => setEvery(parseInt(v, 10))}
                  />
                  <View style={{ paddingVertical: 8, gap: 4 }}>
                    <Text style={[body(12), { color: T.text3 }]}>{t('Filtro (JSON)')}</Text>
                    <FormField
                      value={args}
                      onValueChange={setArgs}
                      placeholder={'{"label": "agente"}'}
                      singleLine={false}
                      style={{ ...body(15), fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) }}
                      capitalization="none"
                      autoCorrect={false}
                    />
                    {argsJSON == null ? <Text style={[body(12), { color: T.danger }]}>{t('JSON inválido: use um objeto, ex.: {"state": "Todo"}')}</Text> : null}
                  </View>
                  <FormButton title={t('Testar agora')} icon={Icons.Search} enabled={trigger != null} onClick={test} />
                  {check != null ? <Text style={[body(12), { color: T.text2, paddingBottom: 10 }]}>{check}</Text> : null}
                </>
              )}
            </FormSection>
          </View>}
          {(whenKind === 'poll' || webhook) && (
            <FormSection footer={t('Ligue se o agente precisar das mensagens anteriores, dos anexos ou do resumo da conversa pra lidar com o evento.')}>
              <FormToggle title={t('Incluir histórico da conversa')} checked={includeHistory} onChange={setIncludeHistory} enabled={webhook || store.isAdmin} />
            </FormSection>
          )}
          <FormSection>
            <FormToggle title={t('Ligada')} checked={enabled} onChange={setEnabled} />
          </FormSection>
          {error != null ? <FormError text={error} /> : null}
          {existing != null ? (
            <FormSection>
              <FormButton title={t('Apagar rotina')} destructive onClick={() => setDeleting(true)} />
            </FormSection>
          ) : null}
        </FormColumn>
      </FormSheet>
      {pickingTime ? <TimePickerDialog hour={Math.trunc(time / 60)} minute={time % 60} is24Hour={is24HourFormat()} onTimeSet={(h, m) => setTime(h * 60 + m)} onDismiss={() => setPickingTime(false)} /> : null}
      {deleting && existing != null ? (
        <Confirm
          title={t('Apagar %@?', name)}
          action={t('Apagar')}
          destructive
          onDismiss={() => setDeleting(false)}
          onConfirm={() => {
            store.launch(async () => {
              try {
                await store.removeRoutine(existing.id);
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

/** Android's DateFormat.is24HourFormat: whether the phone writes 13:00 or 1:00 PM. */
function is24HourFormat(): boolean {
  try {
    return new Intl.DateTimeFormat(L10n.locale, { hour: 'numeric' }).format(new Date(2020, 0, 1, 13, 0)).includes('13');
  } catch {
    return true;
  }
}

/** The words for morning and afternoon, as the phone writes them ("AM", "PM"). */
function dayPeriods(): [string, string] {
  const of = (h: number, fallback: string) => {
    try {
      const parts = new Intl.DateTimeFormat(L10n.locale, { hour: 'numeric', hour12: true }).formatToParts(new Date(2020, 0, 1, h, 0));
      return parts.find((p) => p.type === 'dayPeriod')?.value ?? fallback;
    } catch {
      return fallback;
    }
  };
  return [of(9, 'AM'), of(15, 'PM')];
}

const ROW = 44;
const SHOWN = 5;

/** A column of choices that scrolls and settles on one, in the middle. */
function Wheel({ items, index, onChange, width }: { items: string[]; index: number; onChange: (i: number) => void; width: number }) {
  const T = useTheme();
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const [current, setCurrent] = useState(index);
  useEffect(() => {
    const id = setTimeout(() => ref.current?.scrollTo({ y: index * ROW, animated: false }), 0);
    return () => clearTimeout(id);
  }, []);
  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.max(0, Math.min(items.length - 1, Math.round(e.nativeEvent.contentOffset.y / ROW)));
    if (i !== current) setCurrent(i);
    onChange(i);
  };
  return (
    <View style={{ width, height: ROW * SHOWN }}>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: ROW * Math.floor(SHOWN / 2), height: ROW, borderRadius: 12, backgroundColor: T.chip }} />
      <ScrollView
        ref={ref}
        showsVerticalScrollIndicator={false}
        snapToInterval={ROW}
        decelerationRate="fast"
        contentOffset={{ x: 0, y: index * ROW }}
        contentContainerStyle={{ paddingVertical: ROW * Math.floor(SHOWN / 2) }}
        onMomentumScrollEnd={settle}
        onScrollEndDrag={(e) => { if ((e.nativeEvent.velocity?.y ?? 0) === 0) settle(e); }}
        onScroll={(e) => {
          const i = Math.max(0, Math.min(items.length - 1, Math.round(e.nativeEvent.contentOffset.y / ROW)));
          if (i !== current) setCurrent(i);
        }}
        scrollEventThrottle={32}
      >
        {items.map((label, i) => (
          <Pressable
            key={i}
            onPress={() => { ref.current?.scrollTo({ y: i * ROW, animated: true }); setCurrent(i); onChange(i); }}
            accessibilityRole="adjustable"
            style={{ height: ROW, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={[display(i === current ? 26 : 20, i === current ? 'bold' : 'medium'), { color: i === current ? T.text : T.text3 }]}>{label}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

/**
 * Android's TimePickerDialog, drawn here: the hour and the minute on wheels (and AM/PM when the
 * phone writes 12 hours), Cancelar and OK.
 */
function TimePickerDialog({ hour, minute, is24Hour, onTimeSet, onDismiss }: { hour: number; minute: number; is24Hour: boolean; onTimeSet: (hour: number, minute: number) => void; onDismiss: () => void }) {
  const T = useTheme();
  const { width } = useWindowDimensions();
  const [h, setH] = useState(hour);
  const [m, setM] = useState(minute);
  const two = (n: number) => String(n).padStart(2, '0');
  const hours = is24Hour ? Array.from({ length: 24 }, (_, i) => two(i)) : Array.from({ length: 12 }, (_, i) => String(i === 0 ? 12 : i));
  const minutes = Array.from({ length: 60 }, (_, i) => two(i));
  const periods = dayPeriods();
  const pm = h >= 12;
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onDismiss}>
      <Pressable onPress={onDismiss} accessible={false} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.32)', alignItems: 'center', justifyContent: 'center' }}>
        <Pressable onPress={() => {}} accessible={false} style={{ width: Math.min(360, Math.max(280, width - 48)), backgroundColor: T.panel, borderRadius: 28, padding: 24 }}>
          <Text accessibilityRole="header" style={[body(14, 'semibold'), { color: T.text2 }]}>{t('Hora')}</Text>
          <Text style={[display(40, 'bold'), { color: T.text, marginTop: 8 }]}>{clock(h * 60 + m)}</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 16 }}>
            <Wheel
              items={hours}
              index={is24Hour ? h : h % 12}
              width={72}
              onChange={(i) => setH(is24Hour ? i : (i % 12) + (pm ? 12 : 0))}
            />
            <Text style={[display(26, 'bold'), { color: T.text }]}>:</Text>
            <Wheel items={minutes} index={m} width={72} onChange={setM} />
            {!is24Hour ? (
              <Wheel items={periods} index={pm ? 1 : 0} width={72} onChange={(i) => setH((cur) => (cur % 12) + (i === 1 ? 12 : 0))} />
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 24 }}>
            <Pressable
              onPress={onDismiss}
              accessibilityRole="button"
              android_ripple={{ color: alpha(T.text2, 0.12) }}
              style={{ minWidth: 58, minHeight: 40, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={[body(16, 'semibold'), { color: T.text2 }]}>{t('Cancelar')}</Text>
            </Pressable>
            <Pressable
              onPress={() => { onDismiss(); onTimeSet(h, m); }}
              accessibilityRole="button"
              android_ripple={{ color: alpha(T.actionText, 0.12) }}
              style={{ minWidth: 58, minHeight: 40, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={[body(16, 'semibold'), { color: T.actionText }]}>OK</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** A day's letter, Sunday first, in the app's language. */
function dayName(d: number): string {
  // 1 January 2023 was a Sunday.
  const date = new Date(2023, 0, 1 + d);
  try {
    return new Intl.DateTimeFormat(L10n.locale, { weekday: 'narrow' }).format(date);
  } catch {
    return ['S', 'M', 'T', 'W', 'T', 'F', 'S'][d];
  }
}

/** Minutes since midnight as the phone shows a time. */
function clock(minutes: number): string {
  const h = Math.trunc(minutes / 60);
  const m = minutes % 60;
  const date = new Date(2020, 0, 1, h, m);
  try {
    return new Intl.DateTimeFormat(L10n.locale, { timeStyle: 'short' }).format(date);
  } catch {
    return `${h}:${String(m).padStart(2, '0')}`;
  }
}
