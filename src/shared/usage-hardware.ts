// The computer as the usage data may carry it (docs/telemetry.md): the chip and the graphics card by the name they
// are sold under, picked out of what the system says; what isn't one of these leaves as "other". A computer's own
// name, its serial number and anything a virtual machine calls itself never match.

const CHIPS: [RegExp, (m: RegExpExecArray) => string][] = [
  [/\bApple (M\d{1,2})(?: (Pro|Max|Ultra))?\b/i, (m) => ['Apple', m[1]!.toUpperCase(), cap(m[2])].filter(Boolean).join(' ')],
  [/\bCore(?:\(TM\))? (i[3579])-(\d{3,5}[A-Z]{0,2}\d?)\b/i, (m) => `Intel Core ${m[1]!.toLowerCase()}-${m[2]!.toUpperCase()}`],
  [/\bCore(?:\(TM\))? (Ultra )?([3579]) (?:processor )?(\d{3}[A-Z]{0,2})\b/i, (m) => `Intel Core ${m[1] ? 'Ultra ' : ''}${m[2]} ${m[3]!.toUpperCase()}`],
  [/\bRyzen(?:\(TM\))? (AI )?(Threadripper|(?:Max\+? )?[3579]|Max\+?)?(?: PRO)? ?(?:HX )?(\d{3,4}[A-Z0-9]{0,3})\b/i, (m) => ['AMD Ryzen', m[1] && 'AI', cap(m[2]), m[3]!.toUpperCase()].filter(Boolean).join(' ')],
  [/\bXeon\b/i, () => 'Intel Xeon'],
  [/\bEPYC\b/i, () => 'AMD EPYC'],
  [/\b(Celeron|Pentium|Atom)\b/i, (m) => `Intel ${cap(m[1])}`],
  [/\bIntel(?:\(R\))? (?:Processor )?(N\d{2,3})\b/i, (m) => `Intel ${m[1]!.toUpperCase()}`],
  [/\bAthlon\b/i, () => 'AMD Athlon'],
  [/\bSnapdragon(?:\(R\))? (X)(?: (Elite|Plus))?\b/i, (m) => ['Snapdragon X', cap(m[2])].filter(Boolean).join(' ')],
  [/\b(?:Neoverse|Graviton|Ampere|ARM server)\b/i, () => 'ARM server']
]
const CARDS: [RegExp, (m: RegExpExecArray) => string][] = [
  [/\b(RTX|GTX|MX) ?(\d{3,4})( ?Ti)?( ?SUPER)?( Laptop)?/i, (m) => `NVIDIA ${m[1]!.toUpperCase()} ${m[2]}${m[3] ? ' Ti' : ''}${m[4] ? ' SUPER' : ''}${m[5] ? ' Laptop' : ''}`],
  [/\b(?:RTX|Quadro|Tesla|NVIDIA)\b/i, () => 'NVIDIA'],
  [/\bRadeon(?:\(TM\))?(?: (RX|Pro))? ?(\d{3,4}[A-Z]{0,2})\b/i, (m) => `AMD Radeon ${m[1] ? `${m[1].toUpperCase() === 'RX' ? 'RX' : 'Pro'} ` : ''}${m[2]!.toUpperCase()}`],
  [/\b(?:Radeon|AMD)\b/i, () => 'AMD Radeon'],
  [/\bApple (M\d{1,2})(?: (Pro|Max|Ultra))?\b/i, (m) => ['Apple', m[1]!.toUpperCase(), cap(m[2])].filter(Boolean).join(' ')],
  [/\bIntel\b.*?\b(Iris|UHD|HD|Arc)\b/i, (m) => `Intel ${/^(uhd|hd)$/i.test(m[1]!) ? m[1]!.toUpperCase() : cap(m[1])}`],
  [/\bIntel\b/i, () => 'Intel'],
  [/\b(?:Adreno|Qualcomm)\b/i, () => 'Adreno'],
  [/\b(?:SwiftShader|llvmpipe|Basic Render|softpipe)\b/i, () => 'software']
]
const cap = (s: string | undefined): string => (s ? s[0]!.toUpperCase() + s.slice(1).toLowerCase() : '')

const pick = (list: typeof CHIPS, raw: string): string => {
  for (const [re, name] of list) {
    const m = re.exec(raw)
    if (m) return name(m)
  }
  return 'other'
}
export const chipForUsage = (raw: string | undefined): string => pick(CHIPS, (raw ?? '').slice(0, 300))
export const cardForUsage = (raw: string | undefined): string => (raw && raw === 'software' ? raw : pick(CARDS, (raw ?? '').slice(0, 300)))

// Memory to the size it is sold in: 15.6 is a computer of 16.
export const memoryForUsage = (bytes: number): number => [2, 4, 8, 12, 16, 18, 24, 32, 36, 48, 64, 96, 128, 192, 256, 512].find((gb) => bytes / 1024 ** 3 <= gb * 1.03) ?? 1_024

// The system's version as people know it: macOS 26 and not Darwin 25, Windows 11 and not 10.0.26100.
export function systemForUsage(os: 'mac' | 'windows' | 'linux', release: string): string | undefined {
  const [major = NaN, minor = 0, build = 0] = release.split('.').map((n) => Number.parseInt(n, 10))
  if (!Number.isFinite(major)) return undefined
  if (os === 'mac') return major >= 25 ? `${major + 1}.${minor}` : major >= 20 ? `${major - 9}.${minor}` : undefined
  if (os === 'windows') return major === 10 ? (build >= 22_000 ? '11' : '10') : undefined
  return `${major}.${minor}`
}
