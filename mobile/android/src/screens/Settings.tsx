import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Route, useNav } from '../app/Nav'
import { useStore } from '../app/Store'
import { at, bool as boolOf, doubleText, num, obj, plain, type JSON } from '../core/Models'
import { Icon, Icons, type IconName } from '../ui/Design'
import { t } from '../ui/L10n'
import { Screen } from '../ui/Scaffolds'
import { alpha, body, useTheme } from '../ui/Theme'
import {
  YouDateTimeDialog,
  YouDivider,
  YouField,
  YouLink,
  YouList,
  YouPicker,
  YouRow,
  YouToggle,
  youSection,
} from './YouForms'

/**
 * The Tucano's own settings (not this phone's): the workspace, pausing everything, quiet hours,
 * memory, the wiki, limits. Each change goes to the server as it's made. (SettingsScreen.swift)
 */
export function SettingsScreen() {
  const store = useStore()
  const nav = useNav()
  const T = useTheme()
  const settings = store.settings.raw
  const raw = (k: string): string | null => plain(at(settings, k)) ?? null
  const number = (k: string, d: number): number => num(at(settings, k)) ?? d
  const bool = (k: string, d: boolean): boolean => boolOf(at(settings, k)) ?? d
  const patch = (k: string, v: JSON) => store.launch(() => store.updateSettings({ [k]: v }))

  const [name, setName] = useState('')
  const [about, setAbout] = useState('')
  const [quietFrom, setQuietFrom] = useState('22:00')
  const [quietTo, setQuietTo] = useState('07:00')
  const [limitMi, setLimitMi] = useState('20')
  const [loaded, setLoaded] = useState(false)
  // The time being picked: what it starts at, and where it goes.
  const [picking, setPicking] = useState<{ current: string; set: (v: string) => void } | null>(null)

  const quiet: [string, string] | null = (() => {
    const o = obj(at(settings, 'quietHours'))
    if (o === undefined) return null
    const f = plain(at(o, 'from'))
    const to = plain(at(o, 'to'))
    return f !== undefined && to !== undefined ? [f, to] : null
  })()
  const quietJSON = (from: string = quietFrom, to: string = quietTo): JSON => ({ from, to })

  // It may arrive after the screen opens.
  useEffect(() => {
    if (loaded || Object.keys(settings).length === 0) return
    setLoaded(true)
    setName(raw('workspaceName') ?? '')
    setAbout(raw('context') ?? '')
    setLimitMi(format(Math.round((store.settings.defaultLimit / 1_000_000) * 10) / 10))
    if (quiet !== null) {
      setQuietFrom(quiet[0])
      setQuietTo(quiet[1])
    }
  }, [store.settings]) // eslint-disable-line react-hooks/exhaustive-deps

  const pickTime = (current: string, set: (v: string) => void) => setPicking({ current, set })

  return (
    <Screen title={t('Configurações')} onBack={() => nav.back()}>
      <YouList>
        {youSection(
          <YouToggle
            title={t('Pausar tudo')}
            checked={bool('paused', false)}
            onChange={(on) => patch('paused', on)}
            subtitle={t('Nenhum agente começa a trabalhar, nenhuma rotina roda.')}
            icon={Icons.PauseCircle}
            iconTint={T.warn}
          />,
        )}
        {youSection(
          { header: t('Agentes'), footer: t('Quanto os agentes fazem por conta própria, e o que pede a sua aprovação antes.') },
          <YouLink title={t('Autonomia')} value={autonomyLabel(raw('autonomy') ?? 'normal')} onClick={() => nav.open(Route.Autonomy)} />,
        )}
        {youSection(
          { header: t('Seu espaço') },
          <>
            <YouField placeholder={t('Nome do espaço')} value={name} onChange={setName} onDone={() => patch('workspaceName', name)} />
            <YouDivider />
            <Text style={[body(12), { color: T.text3, paddingLeft: 16, paddingRight: 16, paddingTop: 10 }]}>{t('Sobre você e o trabalho')}</Text>
            <YouField placeholder="" value={about} onChange={setAbout} singleLine={false} minLines={4} />
            {name !== (raw('workspaceName') ?? '') || about !== (raw('context') ?? '') ? (
              <>
                <YouDivider />
                <YouRow
                  onClick={() => {
                    patch('workspaceName', name)
                    patch('context', about)
                  }}
                >
                  <Text style={[body(16, 'semibold'), { color: T.actionText }]}>{t('Salvar')}</Text>
                </YouRow>
              </>
            ) : null}
            <YouDivider />
            <YouToggle title={t('Decoração de Natal')} checked={bool('holidayDecor', true)} onChange={(on) => patch('holidayDecor', on)} />
            <YouDivider />
            <YouPicker title={t('Idioma do Tucano')} options={[['pt', t('Português')], ['en', 'English']]} selected={raw('language') ?? 'pt'} onSelect={(v) => patch('language', v)} />
          </>,
        )}
        {youSection(
          { footer: t('Rotinas e gatilhos esperam, e rodam quando o silêncio acaba.') },
          <>
            <YouToggle title={t('Horário de silêncio')} checked={quiet !== null} onChange={(on) => patch('quietHours', on ? quietJSON() : null)} />
            {quiet !== null ? (
              <>
                <YouDivider />
                <TimeRow
                  title={t('Das')}
                  value={quietFrom}
                  onClick={() =>
                    pickTime(quietFrom, (v) => {
                      setQuietFrom(v)
                      patch('quietHours', quietJSON(v))
                    })
                  }
                />
                <YouDivider />
                <TimeRow
                  title={t('Até')}
                  value={quietTo}
                  onClick={() =>
                    pickTime(quietTo, (v) => {
                      setQuietTo(v)
                      patch('quietHours', quietJSON(undefined, v))
                    })
                  }
                />
              </>
            ) : null}
          </>,
        )}
        {youSection(
          { header: t('Memória') },
          <YouPicker
            title={t('O que aprendem sobre você')}
            options={[
              ['approve', t('Pergunta antes')],
              ['auto', t('Guarda sozinho')],
              ['off', t('Não guarda')],
            ]}
            selected={raw('memoryLearning') ?? 'approve'}
            onSelect={(v) => patch('memoryLearning', v)}
          />,
        )}
        {youSection(
          { header: t('Wiki') },
          <>
            <YouToggle title={t('O curador lê as conversas')} checked={bool('wikiCapture', true)} onChange={(on) => patch('wikiCapture', on)} />
            <YouDivider />
            <YouPicker
              title={t('Mudar uma página')}
              options={[
                ['approve', t('Espera por mim')],
                ['auto', t('Entra direto')],
              ]}
              selected={raw('wikiEdits') ?? 'approve'}
              onSelect={(v) => patch('wikiEdits', v)}
            />
            <YouDivider />
            <YouPicker
              title={t('Revisão da wiki')}
              options={[
                ['weekly', t('Toda semana')],
                ['off', t('Só quando eu pedir')],
              ]}
              selected={raw('wikiReview') ?? 'off'}
              onSelect={(v) => patch('wikiReview', v)}
            />
          </>,
        )}
        {youSection(
          { header: t('Limites') },
          <>
            <YouRow>
              <Text style={[body(16), { color: T.text, flex: 1 }]}>{t('Limite de um agente novo')}</Text>
              <View style={{ width: 70 }}>
                <YouField
                  placeholder="20"
                  value={limitMi}
                  onChange={setLimitMi}
                  keyboard="decimal"
                  imeAction="done"
                  align="end"
                  padding={0}
                  onDone={() => {
                    const v = toDoubleOrNull(limitMi.replace(',', '.'))
                    if (v !== null) patch('defaultLimit', Math.round(v * 1_000_000))
                  }}
                />
              </View>
              <Text style={[body(16), { color: T.text3 }]}>{t('mi')}</Text>
            </YouRow>
            <YouDivider />
            {(() => {
              const ttl = number('approvalTtlHours', 24)
              return <Stepper title={t('Aprovação vence em %lld h', Math.trunc(ttl))} value={ttl} range={[1, 168]} onChange={(v) => patch('approvalTtlHours', v)} />
            })()}
          </>,
        )}
      </YouList>
      {picking !== null ? (
        <YouDateTimeDialog
          mode="time"
          value={timeOf(picking.current)}
          onPick={(d) => picking.set(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)}
          onDismiss={() => setPicking(null)}
        />
      ) : null}
    </Screen>
  )
}

/** "22:00" as today at that time, for the dialog to start at. */
function timeOf(current: string): Date {
  const h = parseInt(current.slice(0, 2), 10)
  const m = parseInt(current.slice(-2), 10)
  const d = new Date()
  d.setHours(Number.isNaN(h) ? 0 : h, Number.isNaN(m) ? 0 : m, 0, 0)
  return d
}

/** A time of day, as the iPhone's DatePicker in a Form: the title, the time in a soft pill. */
function TimeRow({ title, value, onClick }: { title: string; value: string; onClick: () => void }) {
  const T = useTheme()
  return (
    <YouRow onClick={onClick}>
      <Text style={[body(16), { color: T.text, flex: 1 }]}>{title}</Text>
      <Text style={[body(16, 'medium'), { color: T.text, borderRadius: 999, overflow: 'hidden', backgroundColor: T.chip, paddingHorizontal: 12, paddingVertical: 6 }]}>{value}</Text>
    </YouRow>
  )
}

/** A number one step at a time (the iPhone's Stepper): − and +. */
function Stepper({ title, value, range, onChange }: { title: string; value: number; range: [number, number]; onChange: (v: number) => void }) {
  const T = useTheme()
  return (
    <YouRow>
      <Text style={[body(16), { color: T.text, flex: 1 }]}>{title}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 999, overflow: 'hidden', backgroundColor: T.chip }}>
        <StepButton icon={Icons.Remove} label={t('Diminuir')} enabled={value > range[0]} onClick={() => onChange(Math.max(range[0], value - 1))} />
        <StepButton icon={Icons.Add} label={t('Aumentar')} enabled={value < range[1]} onClick={() => onChange(Math.min(range[1], value + 1))} />
      </View>
    </YouRow>
  )
}

function StepButton({ icon, label, enabled, onClick }: { icon: IconName; label: string; enabled: boolean; onClick: () => void }) {
  const T = useTheme()
  return (
    <Pressable
      onPress={onClick}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{ width: 46, height: 34, alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name={icon} size={18} color={enabled ? T.text : T.text3} />
    </Pressable>
  )
}

/** The autonomy levels, as the computer says them (Autonomy.label). */
function autonomyLabel(l: string): string {
  switch (l) {
    case 'careful': return t('Cuidadoso')
    case 'normal': return t('Normal')
    case 'free': return t('Sem travas')
    default: return l
  }
}

/** 20.0 as "20", 12.5 as "12.5". */
function format(d: number): string {
  return d === Math.floor(d) ? String(Math.trunc(d)) : doubleText(d)
}

/** Kotlin's String.toDoubleOrNull: a decimal number, maybe with an exponent, or null. */
function toDoubleOrNull(s: string): number | null {
  const v = s.trim()
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?[fFdD]?$/.test(v)) return null
  const n = Number(v.replace(/[fFdD]$/, ''))
  return Number.isFinite(n) ? n : null
}
