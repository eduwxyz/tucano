// #242: what a *model* reads must not be Portuguese-only in an English workspace.
//
// The app writes text twice, side by side (L('Salvar', 'Save')), so a string that goes through L() is
// correct in both. What this test catches is the other kind: text a model reads that has no second
// language at all (a Portuguese id in a link it is taught to write, a Portuguese page title in the
// index it carries on every message), and a Portuguese word that slipped into an English description.
//
// The guide's pages are written twice, Portuguese and English (src/core/guide/ and
// src/core/guide/en/), so in an English workspace both the index and the page a model reads are
// English, and the check below reads the bodies the same way it reads the index.
//
// Deliberately out of scope, so nobody thinks this covers everything: the tool argument names the
// agents must emit are Portuguese (habilitado, pedido, dias…), which is a real leak of the same
// family and not a string this test can fix by itself.
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { setLang } from '../src/shared/lang'
import { SCREEN_ALIASES, SCREENS } from '../src/shared/screens'
import { GUIDE, READ_GUIDE, guideHead, guideIndex, readGuide } from '../src/core/guide'
import { PROPOSE_AGENT, PROPOSE_TEAM, helperSection, tucaInstructions } from '../src/core/tuca'
import { PROPOSE_AGENT_CHANGE, PROPOSE_CHANNEL, PROPOSE_ROUTINE, WORKSPACE_STATE } from '../src/core/tuca-help'
import { READ_SKILL, PROPOSE_SKILL } from '../src/core/skills'
import type { ToolDef } from '../src/core/gateway'
import { parsePage, Wiki } from '../src/core/wiki'

// Words that are Portuguese and not English, distinctive enough not to hit a real English sentence.
// Word-bounded, so "para" inside "paragraph" and "com" inside ".com" are left alone — "com" is not in
// the list for exactly that reason.
const PT =
  /\b(não|você|também|já|até|para|uma|dos|das|nas|pelo|pela|só|mais|quando|quem|onde|cada|todo|toda|tudo|agente|agentes|motores|conectores|rotinas|falhas|aprovação|aprovações|aprovacao|aprovacoes|configuração|configurações|configuracoes|memória|memória|memorias|boletim|página|páginas|pagina|paginas|segure|receita|rotina|limite|limites|resposta|respostas|conversa|conversas|mensagem|mensagens|nunca|sempre|depois|antes|agora|aqui|este|esta|isso|esse|essa|nela|nele|dele|dela|serve|pode|faz|feito|hoje|ontem|amanhã|amanha|horário|horario|árvore|silêncio|silencio|pare|tente|abrir|fechar|salvar|apagar|criar|editar|vocês|voces|também|então|entao|porque|sobre|entre|sem|com o|para o)\b/iu

// "#abrir/" is a URL fragment every link already written carries, not vocabulary: the words the
// model is taught are the ids after it. Stripped here, and named in the PR as the one Portuguese
// piece left in a link.
const nominal = (text: string): string => text.replace(/#abrir\//g, '#')

// A page's file name is a slug, not vocabulary: an English page still says "see **aprovacoes**"
// because that is what read_guide takes. The slugs come out before a body is read for Portuguese, the
// same way the index's own lines are skipped above.
const SLUGS = /\b(agentes|aprovacoes|backup|canais-fechados|celular|cofre|comecar|composio|computadores|conectores|conversas|documentos-aprovacao|documentos|google|harnesses|leve-time|leve|limites|loja|memoria|microsoft|motores|organograma|problemas|receber-de-fora|rede|rotinas|servidor|setores|skills|slack|time|tuca|whatsapp|wiki-git|wiki|workspaces)\b/gi
// A command inside backticks is a name, not prose either: `tailscale serve` is a flag, not the
// Portuguese "serve".
const withoutSlugs = (text: string): string => nominal(text).replace(SLUGS, '').replace(/`[^`]*`/g, '')

const leak = (label: string, text: string): void => {
  const m = PT.exec(nominal(text))
  if (m) throw new Error(`${label}: "...${text.slice(Math.max(0, m.index - 40), m.index + 40)}..." (${m[0]})`)
}

// The prose of a tool: what the model reads to decide to call it. Not the argument names - see the
// note at the top.
const prose = (t: ToolDef): string => {
  const schema = JSON.stringify(t.inputSchema)
  const described = [...schema.matchAll(/"description":"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]!.replace(/\\"/g, '"'))
  return [t.description, ...described].join('\n')
}

const TOOLS: ToolDef[] = [WORKSPACE_STATE, PROPOSE_AGENT_CHANGE, PROPOSE_ROUTINE, PROPOSE_CHANNEL, PROPOSE_AGENT, PROPOSE_TEAM, READ_GUIDE, READ_SKILL, PROPOSE_SKILL]

afterEach(() => setLang('pt'))

describe('an English workspace, and what a model reads in it', () => {
  it('teaches language-free screen ids: the Portuguese ones stay as aliases, not in the prompt', () => {
    setLang('en')
    const slugs = Object.keys(SCREENS)
    for (const slug of slugs) leak(`screen id "${slug}"`, slug)
    // the aliases are Portuguese on purpose, and none of them is a screen of its own
    for (const [, canonical] of Object.entries(SCREEN_ALIASES)) expect(slugs).toContain(canonical)
    expect(Object.keys(SCREEN_ALIASES).filter((a) => slugs.includes(a))).toEqual([])

    // Every line of the Tuca's prompt that isn't the guide index (those carry a Portuguese file slug),
    // and the whole screens block, is English.
    const lines = helperSection().split('\n').filter((l) => !/^- [a-z-]+: /.test(l))
    leak("the Tuca's prompt", lines.join('\n'))
  })

  it("gives the Tuca's guide in English, index and pages alike", () => {
    setLang('en')
    expect(GUIDE.filter((p) => !p.en)).toEqual([]) // every page has its English twin
    for (const p of GUIDE) {
      const h = guideHead(p)
      leak(`guide index "${p.slug}"`, `${h.title}. ${h.summary}`)
      expect(h.title.trim()).not.toBe('')
      expect(h.summary.trim()).not.toBe('')

      const text = readGuide(p.slug).text
      expect(text.split('\n')[0]).toBe(`# ${h.title}`)
      // the slug and the code names are allowed, the words are not
      leak(`guide page "${p.slug}"`, withoutSlugs(text))
    }
    const index = guideIndex()
    expect(index).toContain('- agentes: Agents. ')
    expect(index).not.toContain('written in Portuguese')
    expect(readGuide('agentes').text.split('\n')[0]).toBe('# Agents')
    expect(readGuide('nope').text).toContain("There's no such page")
  })

  it('keeps the Portuguese side when the workspace is Portuguese', () => {
    setLang('pt')
    const index = guideIndex()
    expect(index).toContain('- agentes: Agentes. ')
    expect(index).not.toContain("The body of a guide page")
    expect(readGuide('agentes').text.split('\n')[0]).toBe('# Agentes')
    expect(readGuide('nope').text).toContain('Não existe essa página')
  })

  it("writes the prose of the app's tools in the language the workspace is in", () => {
    setLang('en')
    for (const t of TOOLS) leak(`tool "${t.name}"`, prose(t))
    // workspace_state's areas are a closed list the model has to type: English now, Portuguese accepted.
    leak('workspace_state areas', JSON.stringify(WORKSPACE_STATE.inputSchema))
    expect(JSON.stringify(WORKSPACE_STATE.inputSchema)).toContain('"harnesses"')
  })

  it("writes the Tuca's own instructions in the language the workspace is in", () => {
    setLang('en')
    leak("the Tuca's instructions", tucaInstructions())
    expect(tucaInstructions()).toMatch(/Tucano/)
  })

  // 0.2.41, an English workspace: the curator's page "Shipper" opened with a bold line "tipo: Agent
  // criada: 2026-11-19 atualizada: 2026-11-19". Tucano wrote a page's frontmatter keys in Portuguese
  // whatever the language, and the model wrote that block into the page's text, where it rendered
  // as a rule and a heading. The keys follow the workspace now, and a block the text brings is
  // taken out of the text.
  it("writes a wiki page's frontmatter in English, and keeps a block the text brought out of the page", () => {
    setLang('en')
    const root = mkdtempSync(join(tmpdir(), 'tucano-wiki-'))
    const w = new Wiki({ dir: join(root, 'wiki'), indexPath: join(root, 'wiki.db') })
    w.init(false)
    const file = (t: string): string => readFileSync(join(w.dir, 'pages', `${t}.md`), 'utf8')
    const PT_KEYS = /^(tipo|criada|atualizada|origem|adicionada|arquivo):/m

    w.save({ title: 'Critic', kind: 'Agent', body: 'Critic reviews every change.', by: 'me', byName: 'Ana' })
    expect(Object.keys(parsePage(file('Critic')).meta).sort()).toEqual(['created', 'type', 'updated'])
    expect(parsePage(file('Critic')).meta['type']).toBe('Agent')
    expect(file('Critic')).not.toMatch(PT_KEYS)

    // The curator's new page, its text opening with the block it copied.
    const c = w.addChange({ ops: [{ op: 'create', page: 'Shipper', kind: 'Agent', text: '---\ntipo: Agent\ncriada: 2026-11-19\natualizada: 2026-11-19\n---\n\n# Shipper\n\nShipper is the install agent.' }], by: 'auto' })
    w.applyChange(c.id, 'Wiki curator')
    const page = w.page('Shipper')!
    expect(page.kind).toBe('Agent')
    expect(page.body.trimStart().startsWith('# Shipper')).toBe(true)
    expect(page.body).not.toMatch(/tipo|criada|atualizada|^---/m)
    expect(file('Shipper')).not.toMatch(PT_KEYS)
    expect(file('Shipper').match(/^---$/gm)).toHaveLength(2) // one frontmatter, not two

    // A source kept for the curator, with the same keys.
    const s = w.addSource({ title: 'Install notes', text: 'Shipper holds the lock.', kind: 'message', by: 'auto' })
    expect(readFileSync(join(w.dir, `${s.file}.md`), 'utf8')).not.toMatch(PT_KEYS)
  })
})
