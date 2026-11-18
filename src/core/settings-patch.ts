// What a settings change may carry: the settings there are, each of its kind and within a size.
// Anything else is refused at once: what's saved goes in every snapshot, to everyone.
import { L, LANGS, PSEUDO } from '../shared/lang'
import { SKINS } from '../shared/skins'
import type { Settings } from '../shared/types'

type Kind = 'string' | 'boolean' | 'number' | 'object' | 'array' | readonly string[]
// key → its kind, the most it takes (characters of its JSON), and whether null clears it.
const RULES: Partial<Record<keyof Settings, { kind: Kind; max: number; nullable?: boolean }>> = {
  workspaceName: { kind: 'string', max: 500 },
  workspaceLabel: { kind: 'string', max: 500, nullable: true },
  workspacePicture: { kind: 'string', max: 32_100, nullable: true },
  context: { kind: 'string', max: 100_000 },
  routerModel: { kind: 'string', max: 200 },
  memoryModel: { kind: 'string', max: 200 },
  defaultFallbackModel: { kind: 'string', max: 200, nullable: true },
  voice: { kind: 'object', max: 10_000, nullable: true },
  channelLayout: { kind: 'object', max: 500_000, nullable: true },
  orgLayout: { kind: 'object', max: 100_000, nullable: true },
  browserJev: { kind: 'boolean', max: 10, nullable: true },
  memoryLearning: { kind: ['approve', 'auto', 'off'], max: 20 },
  repliesAtOnce: { kind: 'number', max: 10, nullable: true },
  wikiCapture: { kind: 'boolean', max: 10, nullable: true },
  wikiEdits: { kind: ['approve', 'auto'], max: 20, nullable: true },
  wikiReview: { kind: ['weekly', 'off'], max: 20, nullable: true },
  wikiDir: { kind: 'string', max: 4_096, nullable: true },
  defaultModel: { kind: 'string', max: 200 },
  defaultLimit: { kind: 'number', max: 30 },
  approvalTtlHours: { kind: 'number', max: 30 },
  questionDeadlineHours: { kind: 'number', max: 30, nullable: true },
  theme: { kind: ['system', 'light', 'dark'], max: 20 },
  skin: { kind: SKINS, max: 20, nullable: true },
  holidayDecor: { kind: 'boolean', max: 10, nullable: true },
  language: { kind: [...LANGS, PSEUDO], max: 10 },
  viewMode: { kind: ['leve', 'completo'], max: 20, nullable: true },
  openAtLogin: { kind: 'boolean', max: 10, nullable: true },
  menuBarOnly: { kind: 'boolean', max: 10, nullable: true },
  runBudgetPct: { kind: 'number', max: 30, nullable: true },
  autoContinue: { kind: 'boolean', max: 10, nullable: true },
  reachOut: { kind: 'boolean', max: 10, nullable: true },
  timeZone: { kind: 'string', max: 64, nullable: true },
  runStallMinutes: { kind: 'number', max: 30, nullable: true },
  actionRules: { kind: 'object', max: 2_000, nullable: true },
  autonomy: { kind: ['careful', 'normal', 'free'], max: 20, nullable: true },
  outsideGuard: { kind: 'boolean', max: 10, nullable: true },
  paused: { kind: 'boolean', max: 10, nullable: true },
  quietHours: { kind: 'object', max: 200, nullable: true },
  harnesses: { kind: 'array', max: 1_000, nullable: true },
  classifiers: { kind: 'array', max: 20_000 },
  classifierJobs: { kind: 'object', max: 5_000 },
  primaryAccounts: { kind: 'object', max: 2_000, nullable: true },
  onboarding: { kind: 'object', max: 2_000, nullable: true },
  folded: { kind: 'array', max: 200_000, nullable: true },
  sidebarHidden: { kind: 'array', max: 20_000, nullable: true }, // the top items and the channels taken out (by id)
  navOrder: { kind: 'array', max: 500, nullable: true },
  agentOrder: { kind: 'array', max: 100_000, nullable: true },
  sectorOrder: { kind: 'array', max: 100_000, nullable: true },
  skillFolders: { kind: 'array', max: 40_000, nullable: true },
  skillFoldersOff: { kind: 'array', max: 40_000, nullable: true },
  sounds: { kind: 'boolean', max: 10, nullable: true },
  stepsOpen: { kind: 'boolean', max: 10, nullable: true },
  showThinking: { kind: 'boolean', max: 10, nullable: true },
  emailReminderAt: { kind: 'number', max: 30 },
  seenVersion: { kind: 'string', max: 100, nullable: true },
  surveys: { kind: 'boolean', max: 10, nullable: true },
  telemetry: { kind: 'boolean', max: 10 },
  telemetryInvited: { kind: 'boolean', max: 10 },
  looksSeen: { kind: 'boolean', max: 10, nullable: true },
  lastImageFolder: { kind: 'string', max: 4_096, nullable: true },
  tucaApplyNow: { kind: 'boolean', max: 10, nullable: true }
}

const fits = (kind: Kind, v: unknown): boolean =>
  typeof kind !== 'string'
    ? typeof v === 'string' && kind.includes(v)
    : kind === 'array'
      ? Array.isArray(v)
      : kind === 'object'
        ? !!v && typeof v === 'object' && !Array.isArray(v)
        : kind === 'number'
          ? typeof v === 'number' && Number.isFinite(v) && v >= 0
          : typeof v === kind

// Why a patch is refused, or undefined when every key is one there is, of its kind, within its size.
export function settingsPatchError(patch: Record<string, unknown>): string | undefined {
  for (const [key, v] of Object.entries(patch)) {
    const rule = Object.hasOwn(RULES, key) ? RULES[key as keyof Settings] : undefined
    // Plain, without the key: one called "quota" would read as a plan at its limit (see errors.ts).
    if (!rule) return L('core.settingsPatch.thatSettingDoesntExist')
    if (v === undefined || (v === null && rule.nullable)) continue
    if (!fits(rule.kind, v)) return L('core.settingsPatch.invalidValueForKey', { key })
    if (JSON.stringify(v).length > rule.max) return L('core.settingsPatch.valueTooBigForKey', { key })
  }
  return undefined
}
