import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Agent } from '../src/shared/types'
import { Db } from '../src/core/db'
import { findLocalSkills, frontmatter, readLinked, unpackSkill } from '../src/core/local-skills'
import { ZipWriter } from '../src/core/zip-write'
import { Skills, skillName } from '../src/core/skills'

const agent = (id: string, handle: string): Agent => ({
  id, name: handle, handle, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'read', computer: false, archived: false
})
const put = (path: string, text: string): void => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
}

let home: string
// The harnesses' own folders are found by where they are, so these tests read a home of their own:
// a HERMES_HOME or a CODEX_HOME set on the machine would put the real ones in the list.
const HARNESS_ENV = ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'AGENTS_HOME', 'PI_HOME', 'HERMES_HOME', 'OPENCODE_CONFIG_DIR']
for (const k of HARNESS_ENV) delete process.env[k]
beforeEach(() => {
  for (const k of HARNESS_ENV) delete process.env[k]
  home = mkdtempSync(join(tmpdir(), 'ad-home-'))
  put(join(home, '.claude/skills/video/SKILL.md'), '---\nname: video\ndescription: |\n  Cria os vídeos do canal.\n  Use pra "novo vídeo".\n---\n# Vídeos\nLeia estilo.md antes.')
  put(join(home, '.claude/skills/video/estilo.md'), 'Quadro de marcador.')
  put(join(home, '.claude/skills/video/motor/build.py'), 'print(1)')
  put(join(home, '.claude/settings.json'), JSON.stringify({ enabledPlugins: { 'sdd@mkt': true, 'root@mkt': true, 'off@mkt': false }, hooks: { Stop: [] } }))
  put(join(home, '.claude/plugins/cache/mkt/sdd/1.0.0/skills/verify/SKILL.md'), '---\nname: verify\ndescription: "Confere a entrega"\n---\nPassos.')
  put(join(home, '.claude/plugins/cache/mkt/off/1.0.0/skills/hidden/SKILL.md'), '---\nname: hidden\n---\n')
  // A plugin whose skill is the root itself, as "skills": ["./"] declares in the manifest.
  put(join(home, '.claude/plugins/cache/mkt/root/1.0.0/SKILL.md'), '---\nname: humanize\ndescription: "Remove AI tells"\n---\nReceita.')
  put(join(home, '.claude/plugins/cache/mkt/root/1.0.0/.claude-plugin/plugin.json'), JSON.stringify({ name: 'root', version: '1.0.0', skills: ['./'] }))
  put(join(home, '.codex/skills/imediato/SKILL.md'), '---\nname: imediato\ndescription: Responde já\n---\nCorpo.')
  put(join(home, 'secret.md'), 'segredo')
  symlinkSync(join(home, 'secret.md'), join(home, '.claude/skills/video/fuga.md'))
})

describe('local skills', () => {
  it('reads name and description, including a "|" block', () => {
    expect(frontmatter('---\nname: a\ndescription: |\n  um\n  dois\nlicense: MIT\n---\ncorpo')).toEqual({ name: 'a', description: 'um dois', body: 'corpo' })
  })

  it('counts the recipe body for a non-blocking length recommendation', () => {
    const body = 'x'.repeat(32_345)
    put(join(home, '.claude/skills/longa/SKILL.md'), `---\nname: longa\n---\n${body}`)
    expect(findLocalSkills(home).find((k) => k.name === 'longa')?.bodyLength).toBe(32_345)
  })

  it("finds the user's Claude Code skills, the turned-on plugins' and Codex's, with their files and scripts", () => {
    const found = findLocalSkills(home)
    // The harnesses' folders in the order they're read, then the plugins turned on in Claude Code.
    expect(found.map((k) => [k.name, k.origin])).toEqual([['video', 'Claude Code'], ['imediato', 'Codex'], ['verify', 'Plugin sdd'], ['humanize', 'Plugin root']])
    const video = found[0]!
    expect(video.description).toBe('Cria os vídeos do canal. Use pra "novo vídeo".')
    expect(video.files).toEqual(['estilo.md', 'fuga.md'])
    expect(video.scripts).toBe(true)
  })

  it('finds a skill whose folder is a symlink, as the skills CLI leaves it, and skips a broken one', () => {
    put(join(home, '.agents/skills/grill-me/SKILL.md'), '---\nname: grill-me\ndescription: Entrevista sem piedade\n---\nChame grilling.')
    symlinkSync(join(home, '.agents/skills/grill-me'), join(home, '.claude/skills/grill-me'))
    symlinkSync(join(home, '.agents/skills/gone'), join(home, '.claude/skills/gone'), 'dir')
    const found = findLocalSkills(home)
    expect(found.filter((k) => k.origin === 'Claude Code').map((k) => k.name).sort()).toEqual(['grill-me', 'video'])
    expect(found.find((k) => k.name === 'grill-me')?.source).toBe(join(home, '.claude/skills/grill-me/SKILL.md'))
  })

  it('finds global Agent Skills and only lists symlinked skills once', () => {
    put(join(home, '.agents/skills/shared/SKILL.md'), '---\nname: shared\n---\nShared recipe.')
    symlinkSync(join(home, '.agents/skills/shared'), join(home, '.claude/skills/shared'))
    symlinkSync(join(home, '.agents/skills/shared'), join(home, '.codex/skills/shared'))
    put(join(home, '.agents/skills/codex-link/SKILL.md'), '---\nname: codex-link\n---\nCodex recipe.')
    symlinkSync(join(home, '.agents/skills/codex-link'), join(home, '.codex/skills/codex-link'))
    put(join(home, '.agents/skills/only-global/SKILL.md'), '---\nname: only-global\n---\nGlobal recipe.')

    const found = findLocalSkills(home)
    expect(found.filter((k) => k.name === 'shared')).toHaveLength(1)
    expect(found.find((k) => k.name === 'shared')).toMatchObject({ origin: 'Claude Code', source: join(home, '.claude/skills/shared/SKILL.md') })
    expect(found.find((k) => k.name === 'codex-link')).toMatchObject({ origin: 'Codex', source: join(home, '.codex/skills/codex-link/SKILL.md') })
    expect(found.find((k) => k.name === 'only-global')).toMatchObject({ origin: 'Agents', source: join(home, '.agents/skills/only-global/SKILL.md') })
  })

  it('reads a linked file only inside the skill folder, following links', () => {
    const source = join(home, '.claude/skills/video/SKILL.md')
    expect(readLinked(source)).toBe('# Vídeos\nLeia estilo.md antes.')
    expect(readLinked(source, 'estilo.md')).toBe('Quadro de marcador.')
    expect(() => readLinked(source, '../../settings.json')).toThrow('não é da skill')
    expect(() => readLinked(source, 'fuga.md')).toThrow('não é da skill')
    expect(() => readLinked(source, 'motor/build.py')).toThrow('texto')
  })

  it('an agent reads a linked skill from the file as it is now, and its support files; it cannot propose changes to it', () => {
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-ls-')), 'test.db'))
    const skills = new Skills({ db, emit: () => {} })
    const a = agent('a1', 'lia')
    db.saveAgent(a)
    const source = join(home, '.claude/skills/video/SKILL.md')
    const k = skills.link(source, [])
    expect(k).toMatchObject({ name: 'video', source, state: 'active' })
    put(source, '---\nname: video\ndescription: x\n---\nReceita nova.')
    const r = skills.read(a, { name: 'video' })
    expect(r.reply).toContain('Receita nova.')
    expect(r.reply).toContain('Arquivos de apoio desta skill')
    expect(skills.read(a, { name: 'video', file: 'estilo.md' }).reply).toContain('Quadro de marcador.')
    expect(skills.propose(a, { name: 'video', when_to_use: 'x', recipe: 'y' })).toMatchObject({ error: true })
    expect(skills.save({ id: k.id, name: 'outro', description: '', body: '', agents: ['a1'] })).toMatchObject({ name: 'video', agents: ['a1'], source })
  })
})

// One turned-on plugin, laid out as each case needs, following Claude Code's manifest rules.
describe('plugin skills declared in the manifest', () => {
  const plugin = (manifest: object | null, files: Record<string, string>): string => {
    const root = join(home, '.claude/plugins/cache/mkt/p/1.0.0')
    put(join(home, '.claude/settings.json'), JSON.stringify({ enabledPlugins: { 'p@mkt': true } }))
    if (manifest) put(join(root, '.claude-plugin/plugin.json'), JSON.stringify(manifest))
    for (const [file, text] of Object.entries(files)) put(join(root, file), text)
    return root
  }
  const names = (): string[] => findLocalSkills(home).filter((k) => k.origin === 'Plugin p').map((k) => k.name).sort()

  it('adds the declared folders to the skills/ scan', () => {
    plugin({ name: 'p', skills: ['./extra/'] }, { 'skills/a/SKILL.md': '---\nname: a\n---\n', 'extra/b/SKILL.md': '---\nname: b\n---\n' })
    expect(names()).toEqual(['a', 'b'])
  })

  it('takes a single path as well as a list', () => {
    plugin({ name: 'p', skills: './' }, { 'SKILL.md': '---\nname: root\n---\n' })
    expect(names()).toEqual(['root'])
  })

  it('reads a root SKILL.md as the skill when there is no skills/ and no manifest', () => {
    plugin(null, { 'SKILL.md': '---\nname: root\n---\n' })
    expect(names()).toEqual(['root'])
  })

  it('ignores a declared path that leaves the plugin', () => {
    plugin({ name: 'p', skills: ['../../../../../../'] }, {})
    put(join(home, 'SKILL.md'), '---\nname: fora\n---\n')
    expect(names()).toEqual([])
  })
})

describe('importing a .skill file', () => {
  const md = '---\nname: caveman\ndescription: Be brief\n---\nTalk short.\n'

  it('unpacks a .skill zip with its folder, scripts included, and links its SKILL.md', () => {
    const d = mkdtempSync(join(tmpdir(), 'skill-import-'))
    const file = join(d, 'caveman.skill')
    const z = new ZipWriter(file)
    z.add('caveman/SKILL.md', Buffer.from(md))
    z.add('caveman/scripts/run.sh', Buffer.from('echo hi'))
    z.close()
    const source = unpackSkill('caveman.skill', readFileSync(file), join(d, 'out'))
    expect(source).toBe(join(d, 'out', 'caveman', 'SKILL.md'))
    expect(existsSync(join(d, 'out', 'caveman', 'scripts', 'run.sh'))).toBe(true)
    const k = new Skills({ db: new Db(':memory:'), emit: () => {} }).link(source, [])
    expect([k.name, k.description, k.body]).toEqual(['caveman', 'Be brief', 'Talk short.'])
  })

  it('takes a bare SKILL.md', () => {
    const d = mkdtempSync(join(tmpdir(), 'skill-import-'))
    expect(readFileSync(unpackSkill('SKILL.md', Buffer.from(md), join(d, 'out')), 'utf8')).toBe(md)
  })

  it('names a bare recipe with no name after its file, never after the import folder', () => {
    const d = mkdtempSync(join(tmpdir(), 'skill-import-'))
    const skills = new Skills({ db: new Db(':memory:'), emit: () => {} })
    const source = unpackSkill('Resumo semanal.md', Buffer.from('Resuma a semana em 5 linhas.\n'), join(d, 'out'))
    expect(source).toBe(join(d, 'out', 'Resumo-semanal', 'SKILL.md'))
    expect(skills.link(source, []).name).toBe(skillName('Resumo-semanal'))
    expect(unpackSkill('../../SKILL.md', Buffer.from(md), join(d, 'two'))).toBe(join(d, 'two', 'skill', 'SKILL.md'))
  })

  it('refuses a zip without a SKILL.md and leaves nothing behind', () => {
    const d = mkdtempSync(join(tmpdir(), 'skill-import-'))
    const file = join(d, 'x.skill')
    const z = new ZipWriter(file)
    z.add('x/README.md', Buffer.from('hi'))
    z.close()
    expect(() => unpackSkill('x.skill', readFileSync(file), join(d, 'out'))).toThrow(/SKILL\.md/)
    expect(existsSync(join(d, 'out'))).toBe(false)
  })
})
