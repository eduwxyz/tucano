import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { L, locale } from '../../shared/lang'
import { memorySystem } from '../memory'
import { titleSystem } from '../titles'
import { shortTitle } from '../../shared/titles'
import { curatorSystem } from '../wiki-curator'
import { answerSystem, catalogSystem } from '../docs-brain'
import { chimeSystem, handoffSystem, routerSystem } from '../router'
import type { Engine, EngineEvent, Turn } from './types'

// What makes a reply hand work on, continue a request or pass an answer on (see each branch below).
const HANDS = /(?:delegue|hand) (?:a|à|ao|pr[ao]|to) @?[\w-]+(?: (?:em|in) #[\w-]+)?: [^\n]+|^continue (?:com|with) @?[\w-]+: .+|^repasse: .+/im

// A wait between two words. Windows' timers tick every 15.6 ms, so a wait of 1 ms takes as long as
// one of 15 there: a short one is counted on the event loop instead, and lasts the same everywhere.
function pause(ms: number): Promise<void> {
  if (process.platform !== 'win32' || ms >= 16) return new Promise((r) => setTimeout(r, ms))
  const end = performance.now() + ms
  return new Promise((r) => {
    const turn = (): void => void (performance.now() < end ? setImmediate(turn) : r())
    setImmediate(turn)
  })
}

// Deterministic engine for tests and screenshots. Never spawns anything, but
// behaves like the real ones where it matters: it routes when given the
// router prompt, and calls ask_user through the gateway when asked to ask.
// It writes a word each `delayMs`: 25 by default, slow enough to watch, or TUCANO_FAKE_DELAY_MS
// (1 in the tests, vitest.config.ts: nobody watches there, and the replies were most of their time).
// `sessions`: it takes kept sessions like Claude Code does, and `released` gets the ones let go;
// `warmed` gets what was started ahead ("warm <model>", "rewarm <session id>").
export function fakeEngine(id: Engine['id'], opts: { delayMs?: number; reply?: (turn: Turn) => string; sessions?: boolean; released?: string[]; warmed?: string[] } = {}): Engine {
  const delay = opts.delayMs ?? Number(process.env['TUCANO_FAKE_DELAY_MS'] ?? 25)
  return {
    id,
    ...(id === 'codex' ? { planUsage: async () => ({ windows: [{ minutes: 300, utilization: 0.12, resetsAt: Date.now() + 3 * 3_600_000 }, { minutes: 10_080, utilization: 0.09, resetsAt: Date.now() + 5 * 86_400_000 }], plan: 'plus', at: Date.now() }) } : {}),
    ...(opts.sessions
      ? {
          sessions: true,
          release: (sessionId: string) => void opts.released?.push(sessionId),
          warm: (t: { model: string }) => void opts.warmed?.push(`warm ${t.model}`),
          rewarm: (sessionId: string) => void opts.warmed?.push(`rewarm ${sessionId}`)
        }
      : {}),
    async *run(turn): AsyncIterable<EngineEvent> {
      let last = lastMessage(turn.prompt)
      // Work handed down (src/core/delegations.ts): what was asked is the line after "um pedido:", and
      // what came back to whoever asked is in the task at the end, not in a message.
      const handed = /A mensagem acima é (?:um pedido d[eo]|de) |The message above is (?:a request )?from /.test(turn.prompt) ? [...turn.prompt.matchAll(/(?:um pedido|a request):\n\n([^\n]+)/g)].at(-1)?.[1] : undefined
      if (handed) last = handed
      const back = /(?:Voltou do que você pediu ao seu time|Back from what you asked of your team):[\s\S]*$/.exec(turn.prompt)?.[0]
      // "acabou o limite": Claude's usual login is out, to see an agent's reserve take over (another
      // harness, or another account of Claude, whose limit is still there).
      if (id === 'claude' && !turn.account && /acabou o limite|out of quota/i.test(last) && turn.system !== routerSystem() && turn.system !== handoffSystem() && turn.system !== chimeSystem() && turn.system !== memorySystem()) {
        yield { type: 'error', message: "You've hit your limit · resets 5pm" }
        return
      }
      // "quebre de vez", in work handed to it: the reply fails on something that doesn't pass by itself, to
      // see what whoever asked does with a part that did not get done.
      if (handed && /quebre de vez|break for good/i.test(handed)) {
        yield { type: 'error', message: L('core.engines.fake.itBroke') }
        return
      }
      let reply: string
      let spend = 0 // "gaste N tokens": a reply that costs that much, to see the budget pause
      if (turn.system === routerSystem()) {
        reply = JSON.stringify(fakeRoute(turn.prompt))
      } else if (turn.system === handoffSystem()) {
        reply = JSON.stringify(fakeHandoff(turn.prompt))
      } else if (turn.system === chimeSystem()) {
        // Someone is called in only when the reply says so, as "[entra rev]" (with no @, which would be a
        // mention and hand the turn on by itself): otherwise no one.
        const reply_ = /<reply>[\s\S]*?<\/reply>/.exec(turn.prompt)?.[0] ?? ''
        const h = /\[entra @?([\w-]+)\]/.exec(reply_)?.[1]
        reply = JSON.stringify({ handle: h ?? null, reason: h ? L('core.engines.fake.itIsTheirArea') : '' })
      } else if (turn.system === memorySystem()) {
        reply = JSON.stringify(fakeConsolidation(turn.prompt))
      } else if (turn.system === titleSystem()) {
        // A request's title: its own words, short (the real one is a cheap model's).
        reply = shortTitle(turn.prompt.replace(/^<request>\n|\n<\/request>$/g, '').split('\n').filter((l) => !/^(?:demore|pergunte|delegue|me ajuda a decidir)/i.test(l.trim())).join('\n'), 40)
      } else if (turn.system === curatorSystem()) {
        reply = JSON.stringify(fakeCuration(turn.prompt))
      } else if (turn.system === catalogSystem()) {
        reply = JSON.stringify(fakeCatalog(turn.prompt))
      } else if (turn.system === answerSystem()) {
        reply = JSON.stringify(fakeAnswer(turn.prompt))
      } else if (opts.reply) {
        reply = opts.reply(turn)
      } else if (STUDY.test(turn.prompt)) {
        // Studying to be a specialist (src/core/specialty.ts): a search and a page read, each taking
        // TUCANO_FAKE_STUDY_MS (none by default), then a few points with their links, as a real study writes them.
        const topic = /(?:Estude agora este tema|Study this topic now): ([^\n]+?)\.?\n/.exec(turn.prompt)?.[1] ?? /(?:especialista em|specialist in) ([^.\n]+)/.exec(turn.prompt)?.[1] ?? ''
        const wait = Number(process.env['TUCANO_FAKE_STUDY_MS'] ?? 0)
        for (const step of [{ action: 'search' as const, detail: topic }, { action: 'fetch' as const, detail: `https://example.com/${encodeURIComponent(topic.toLowerCase().replace(/\s+/g, '-'))}` }]) {
          yield { type: 'web', ...step }
          for (let t = 0; t < wait && !turn.signal.aborted; t += 100) await new Promise((r) => setTimeout(r, 100))
          if (turn.signal.aborted) return
        }
        reply = L('core.engines.fake.studiedTopic', { topic })
      } else if (/(?:Você terminou de estudar pra ser especialista|You finished studying to be a specialist)/.test(turn.prompt)) {
        reply = L('core.engines.fake.myOwnInstructions')
      } else if (turn.mcpUrl && !back && !HANDS.test(last) && (`${turn.system}\n${turn.prompt}`.includes('## Pra montar agentes') || `${turn.system}\n${turn.prompt}`.includes('## For building agents'))) {
        // The Tuca: asks once, then proposes a support agent. A migration: everything at once, in one
        // reply (a new agent, a change to each of the seed's, a routine and a channel that need the new one).
        // What he hands to the team, and what comes back from it, goes as any agent's does, further down.
        // What the person answered on the card where he asked leave to do something himself: told to him
        // as this reply's task, at the very end of the prompt.
        const after = turn.prompt.slice(Math.max(0, turn.prompt.lastIndexOf(last)))
        const let_ = /(?:deixou você fazer isto você mesmo|let you do this yourself)[^:]*: "([^"]+)"/.exec(after)
        const rather = /(?:prefere um colega pra isso|would rather have a colleague for this)[^"]*"([^"]+)"/.exec(after)
        const waits = /(?:prefere esperar|would rather wait for) ([^.]+)\./.exec(after)
        if (waits) {
          reply = L('core.engines.fake.agreedItStaysWithWaitsJust', { waits: waits[1] })
        } else if (let_) {
          // With leave: he does it, and suggests a colleague when told the kind of thing keeps coming back.
          const again = /next_steps[^"]*"([^"]+)"/.exec(after)
          if (again) await callTool(turn.mcpUrl, 'next_steps', { steps: [{ label: again[1]! }] })
          reply = L('core.engines.fake.doneIDidItMyselfLet', { let: let_[1] })
        } else if (rather) {
          const r = await callTool(turn.mcpUrl, 'propose_agent', { name: 'Caio', role: L('core.engines.fake.research'), color: 'green', instructions: L('core.engines.fake.youTakeCareOfThisRatherDeliver', { rather: rather[1] }), effort: 'low', web: true })
          reply = textOf(r).includes('card') || /Anotado|Noted/.test(textOf(r)) ? L('core.engines.fake.iPutCaioTogetherForThisOnce') : textOf(r)
        } else if (/^fa[çc]a voc[êe](?: \(([^)]*)\))?: (.+)/im.test(last)) {
          // "faça você (pesquisa de preços, web, +Linear): pesquisar os preços": he asks leave to do it himself,
          // naming the kind of thing, the web and the connectors (with a +) he would use. "no lugar de Theo":
          // in the place of a colleague, which only holds for one who did not finish.
          const [, how = '', what] = /^fa[çc]a voc[êe](?: \(([^)]*)\))?: (.+)/im.exec(last)!
          const parts = how.split(',').map((x) => x.trim()).filter(Boolean)
          const place = parts.find((x) => /^(?:no lugar de|in place of) /i.test(x))
          const told = textOf(await callTool(turn.mcpUrl, 'do_it_myself', { ...(place ? { instead_of: place.replace(/^(?:no lugar de|in place of) /i, '') } : {}), what: what!, kind: parts.find((x) => x !== 'web' && !x.startsWith('+') && x !== place) ?? what!.slice(0, 40), web: parts.includes('web'), connectors: parts.filter((x) => x.startsWith('+')).map((x) => ({ connector: x.slice(1).replace(/!$/, ''), ...(x.endsWith('!') ? { level: 'write' } : {}) })) }))
          const again = /next_steps[^"]*"([^"]+)"/.exec(told)
          if (again) await callTool(turn.mcpUrl, 'next_steps', { steps: [{ label: again[1]! }] })
          reply = /^(?:Liberado|Allowed|Pode seguir|Go on)/.test(told) ? L('core.engines.fake.doneIDidItMyselfWhat', { what }) : /^(?:Pergunta enviada|Question sent)/.test(told) ? L('core.engines.fake.noOneOnTheTeamDoesThisYet') : told
        } else if (/^(?:chame|call) [a-z_]+ (?:com|with) \{/im.test(last)) {
          // "chame read_routines com {"agent": "lia"}": any of his tools, one line each, as written; the reply
          // is what each one said back, so a test sees what he reads and what his proposals were told.
          const out: string[] = []
          for (const m of last.matchAll(/^(?:chame|call) ([a-z_]+) (?:com|with) (\{.*\})\s*$/gim)) out.push(textOf(await callTool(turn.mcpUrl, m[1]!, JSON.parse(m[2]!) as Record<string, unknown>)))
          reply = out.join('\n---\n')
        } else if (/(?:mande|send) (?:um |a )?feedback: (.+)/i.test(last)) {
          // "mande um feedback: …": he writes it as a card for the person to review and send.
          const texto = /(?:mande|send) (?:um |a )?feedback: (.+)/i.exec(last)![1]!.trim()
          const r = await callTool(turn.mcpUrl, 'propose_feedback', { kind: /bug|erro|quebr/i.test(texto) ? 'bug' : 'idea', text: texto })
          reply = textOf(r).includes('card') ? L('core.engines.fake.iWroteTheFeedbackOnTheCard') : textOf(r)
        } else if (/time de conte[uú]do/i.test(last)) {
          // A team with a channel, one of them with a connector to write to, and a routine for the other.
          const each = (nome: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ name: nome, role: L('core.engines.fake.content'), color: 'violet', instructions: L('core.engines.fake.youAreNomeLookAfterTheTeams', { nome }), effort: 'low', web: false, ...extra })
          await callTool(turn.mcpUrl, 'propose_team', { agents: [each('Escriba', { connectors: [{ connector: 'Planilha', level: 'write' }] }), each('Revisora')], channel: { name: L('core.engines.fake.writing'), topic: L('core.engines.fake.weeksPosts') } })
          await callTool(turn.mcpUrl, 'propose_routine', { agent: 'Revisora', name: L('core.engines.fake.morningReview'), request: L('core.engines.fake.reviewTheDaysPosts'), days: [1, 2, 3, 4, 5], time: '09:00' })
          reply = L('core.engines.fake.iMadeTheContentTeamItCan')
        } else if (/mais esperta/i.test(last)) {
          // A change with a part inside the app (effort) and a part that spends money (the month's limit).
          await callTool(turn.mcpUrl, 'propose_agent_change', { agent: 'nina', effort: 'high', limit: 500_000, reason: L('core.engines.fake.harderTasks') })
          reply = L('core.engines.fake.iRaisedNinasEffortTheNew')
        } else if (/precisa de navegador/i.test(last)) {
          // Access asked for on a card: it never goes in by itself.
          const r = await callTool(turn.mcpUrl, 'propose_agent_change', { agent: 'nina', browser: true, reason: L('core.engines.fake.toOpenTheClientsPages') })
          reply = textOf(r).includes('card') ? L('core.engines.fake.iAskedForNinasBrowserOnThe') : textOf(r)
        } else if (/tire a nina da skill `([^`]+)`/i.test(last)) {
          // A skill change: it stops following a skill. Undo checks nobody changed the skill since.
          const [, skill] = /tire a nina da skill `([^`]+)`/i.exec(last)!
          await callTool(turn.mcpUrl, 'propose_agent_change', { agent: 'nina', skills: [{ skill, on: false }], reason: L('core.engines.fake.sheDoesntNeedItAnyMore') })
          reply = L('core.engines.fake.iTookNinaOffThatSkill')
        } else if (/pinte a nina de ([a-z]+) e tire ela da skill `([^`]+)`/i.test(last)) {
          // A colour change and a skill change on the same card: Desfazer refuses atomically.
          const [, color, skill] = /pinte a nina de ([a-z]+) e tire ela da skill `([^`]+)`/i.exec(last)!
          await callTool(turn.mcpUrl, 'propose_agent_change', { agent: 'nina', color: color, skills: [{ skill, on: false }], reason: L('core.engines.fake.newColourAndSheIsOffThat') })
          reply = L('core.engines.fake.iRepaintedNinaAndTookHer')
        } else if (/tire a nina e a lia da skill `([^`]+)`/i.test(last)) {
          // Two cards that both change the same skill: a skill is shared, so Desfazer on the first
          // alone is refused once the second changed it since, and they come back in order.
          const [, skill] = /tire a nina e a lia da skill `([^`]+)`/i.exec(last)!
          await callTool(turn.mcpUrl, 'propose_agent_change', { agent: 'nina', skills: [{ skill, on: false }], reason: L('core.engines.fake.sheDoesntNeedItAnyMore') })
          await callTool(turn.mcpUrl, 'propose_agent_change', { agent: 'lia', skills: [{ skill, on: false }], reason: L('core.engines.fake.sheDoesntNeedItEither') })
          reply = L('core.engines.fake.iTookNinaAndLiaOffThatSkill')
        } else if (/resumo di[aá]rio/i.test(last)) {
          await callTool(turn.mcpUrl, 'propose_routine', { agent: 'nina', name: L('core.engines.fake.dailySummary'), request: L('core.engines.fake.sumUpTheDay'), days: [1, 2, 3, 4, 5], time: '18:00' })
          reply = L('core.engines.fake.iMadeTheRoutine')
        } else if (/importa os bots/i.test(last)) {
          // Two new agents, each with a routine: a second propose_agent is refused and says to use a team,
          // and the team with both takes the first one's place. What it was told is kept in the reply.
          const agent = (nome: string): Record<string, unknown> => ({ name: nome, role: 'Bot', color: 'rose', instructions: L('core.engines.fake.youAreNomeDoWhatTheOldBot', { nome }), effort: 'low', web: false })
          const told: string[] = []
          told.push(textOf(await callTool(turn.mcpUrl, 'propose_agent', agent('Sustinho'))))
          told.push(textOf(await callTool(turn.mcpUrl, 'propose_routine', { agent: 'Sustinho', name: 'Preparo do susto', request: 'Prepare o susto do dia.', days: [0, 1, 2, 3, 4, 5, 6], time: '08:00' })))
          told.push(textOf(await callTool(turn.mcpUrl, 'propose_agent', agent('Faro'))))
          told.push(textOf(await callTool(turn.mcpUrl, 'propose_team', { agents: [agent('Sustinho'), agent('Faro')] })))
          told.push(textOf(await callTool(turn.mcpUrl, 'propose_routine', { agent: 'Faro', name: 'Faro da manhã', request: 'Fareje as novidades.', days: [1, 2, 3, 4, 5], time: '09:00' })))
          reply = told.join('\n---\n')
        } else if (/migra/i.test(last)) {
          const calls: [string, Record<string, unknown>][] = [
            ['propose_agent', { name: 'Léo', role: L('core.engines.fake.finance'), color: 'amber', instructions: L('core.engines.fake.youLookAfterTheTeamsAccounts'), effort: 'low', web: false, reason: L('core.engines.fake.someoneJustForTheAccounts') }],
            ...['lia', 'theo', 'nina'].map((agente): [string, Record<string, unknown>] => ['propose_agent_change', { agent: agente, limit: 345_000, reason: L('core.engines.fake.migrationTheTeamsNewLimit') }]),
            ['propose_routine', { agent: 'Léo', name: L('core.engines.fake.dailyClose'), request: L('core.engines.fake.sumUpTheDaysExpenses'), days: [1, 2, 3, 4, 5], time: '18:00' }],
            ['propose_channel', { name: L('core.engines.fake.finance2'), agents: ['nina', 'Léo'], topic: L('core.engines.fake.accountsAndClosing') }]
          ]
          for (const [tool, args] of calls) await callTool(turn.mcpUrl, tool, args)
          reply = L('core.engines.fake.iSentItAllAtOnceLeoTheNew')
        } else if (/rem[ée]dio|medicine/i.test(last)) {
          // Someone new, rehearsed first on the real case: what they would send, and nothing sent.
          await callTool(turn.mcpUrl, 'propose_agent', {
            name: 'Nina',
            role: L('core.engines.fake.yourMothersMedicine'),
            color: 'rose',
            instructions: L('core.engines.fake.youRemindThePersonOfTheir'),
            effort: 'low',
            web: false,
            rehearsal: L('core.engines.fake.goodMorningTodayYourMother')
          })
          reply = L('core.engines.fake.iSetUpNinaBeforeSheStarts')
        } else if (/cardiologista|cardiologist/i.test(last)) {
          // A request settled in something concrete: handed over as a card, with what could come next.
          const looked = L('core.engines.fake.drPauloMendesCardiologist')
          yield { type: 'web', action: 'search', detail: looked }
          await callTool(turn.mcpUrl, 'deliver_result', {
            title: L('core.engines.fake.appointmentBooked'),
            state: 'done',
            proof: { ran: looked },
            badge: L('core.engines.fake.alreadyOnYourCalendar'),
            rows: [
              { label: L('core.engines.fake.when'), value: L('core.engines.fake.thursdayDec32pm') },
              { label: L('core.engines.fake.withWhom'), value: L('core.engines.fake.drPauloMendesCardiologist') },
              { label: L('core.engines.fake.where'), value: L('core.engines.fake.clinicaCoracao1200Vergueiro') },
              { label: L('core.engines.fake.healthPlan'), value: L('core.engines.fake.coveredWithAR40Copay') }
            ],
            actions: [L('core.engines.fake.letMyMotherKnowOnWhatsapp'), L('core.engines.fake.changeTheTime')]
          })
          reply = L('core.engines.fake.iBookedYourMothersAppointment')
        } else if (/suporte|ticket|cliente|support|customer/i.test(last)) {
          const r = await callTool(turn.mcpUrl, 'propose_agent', {
            name: 'Rafa',
            role: L('core.engines.fake.support'),
            color: 'green',
            instructions: L('core.engines.fake.youTriageIncomingSupport'),
            effort: 'medium',
            web: false,
            first_task: L('core.engines.fake.showMeHowYoudAnswerACustomer'),
            reason: L('core.engines.fake.agentJustForTriageAndDrafts')
          })
          reply = textOf(r).includes('card') ? L('core.engines.fake.iPutRafaTogetherYouCanCreate') : textOf(r)
        } else reply = L('core.engines.fake.niceWhatKindOfTaskDoYouWant')
      } else if (turn.mcpUrl && /proponha o time (\p{L}+) e (\p{L}+)/iu.test(last)) {
        // Any agent proposing a team (not only the Tuca). "de novo em N s": proposes the same team again
        // that much later, in the same reply, to see what it's told once the first card was applied.
        const [, a, b] = /proponha o time (\p{L}+) e (\p{L}+)/iu.exec(last)!
        const team = { agents: [a!, b!].map((nome) => ({ name: nome, role: 'Ops', color: 'amber', instructions: `Você é ${nome}.\nCuida da entrega.\nResponde curto.`, effort: 'low', web: false })) }
        const told = [textOf(await callTool(turn.mcpUrl, 'propose_team', team))]
        const again = /de novo em (\d+) ?s/i.exec(last)
        if (again) {
          await new Promise((r) => setTimeout(r, Number(again[1]) * 1000))
          told.push(textOf(await callTool(turn.mcpUrl, 'propose_team', team)))
        }
        reply = told.join('\n---\n')
      } else if (turn.mcpUrl && back) {
        // What came back from its team: a question left there is answered ("responda a dúvida com `x`", in
        // what the person wrote first) or taken to the person; an end is told in a line.
        const waiting = /\[([0-9a-f]{8})\][^\n]*(?:deixou uma pergunta|left a question)/.exec(back)
        const known = /respond[ae] (?:a d[úu]vida|the question) com `([^`]+)`/i.exec(turn.prompt)
        if (waiting && known) {
          await callTool(turn.mcpUrl, 'answer_delegation', { id: waiting[1]!, answer: known[1]! })
          reply = '' // answered it itself: nothing for the person to read
        } else if (waiting) {
          await callTool(turn.mcpUrl, 'ask_user', { question: 'Pra quando você precisa disso?' })
          reply = 'Ele precisa de uma decisão sua.'
        } else if (/: não terminou|did not finish/.test(back) && /se n[ãa]o sair, fa[çc]a voc[êe] \(([^)]*)\): ([^\n"]+)/i.test(turn.prompt)) {
          // "…; se não sair, faça você (contas): calcular a mediana": a part that didn't get done is not his to
          // take. He asks leave for it, as for anything no one on the team does.
          const [, kind, what] = /se n[ãa]o sair, fa[çc]a voc[êe] \(([^)]*)\): ([^\n"]+)/i.exec(turn.prompt)!
          // In whose place: the colleague the notice names. The card then asks this once, or wait for them.
          const who = /\] ([^,\n]+),[^\n]*?: (?:não terminou|did not finish)/.exec(back)?.[1]?.trim()
          const told = textOf(await callTool(turn.mcpUrl, 'do_it_myself', { what: what!.trim(), kind: kind!.trim(), web: false, ...(who ? { instead_of: who } : {}) }))
          reply = /^(?:Pergunta enviada|Question sent)/.test(told) ? L('core.engines.fake.colleagueDidNotFinishItHit', { who, hasWho: who != null }) : told
        } else reply = /passou do prazo|past its deadline/.test(back) ? 'Passou do prazo e ainda não terminou.' : /: não terminou|did not finish/.test(back) ? 'Não deu certo: o pedido não terminou.' : 'Pronto: o time terminou o que pedi.'
      } else if (turn.mcpUrl && /^(?:n[ãa]o consiga|fail with): ([^\n]+)/im.test(last)) {
        // "não consiga: sem acesso ao PostHog", in a request handed to it: it says it couldn't, and why (cant_do).
        const why = /^(?:n[ãa]o consiga|fail with): ([^\n]+)/im.exec(last)![1]!.trim()
        await callTool(turn.mcpUrl, 'cant_do', { reason: why })
        reply = `Não consegui: ${why}.`
      } else if (turn.mcpUrl && /(?:delegue|hand) (?:a|à|ao|pr[ao]|to) @?([\w-]+)(?: (?:em|in) #([\w-]+))?: ([^\n]+)/i.test(last)) {
        // "delegue a clara: responda o Fulano" (several lines: several requests), "delegue a clara em #vendas: …".
        const out: string[] = []
        for (const m of last.matchAll(/(?:delegue|hand) (?:a|à|ao|pr[ao]|to) @?([\w-]+)(?: (?:em|in) #([\w-]+))?: ([^\n]+)/gi)) out.push(textOf(await callTool(turn.mcpUrl, 'delegate', { to: m[1]!, request: m[3]!, ...(m[2] ? { channel: m[2] } : {}), ...(/prazo de (\d+) ?h/i.test(m[3]!) ? { due_hours: Number(/prazo de (\d+) ?h/i.exec(m[3]!)![1]) } : {}) })))
        // Asked: it ends with no text of its own (the person sees whom it asked under their message). What
        // didn't go out is said.
        reply = out.filter((t) => !/^(?:Pedido|Request) \[/.test(t)).join('\n')
        // "(e confirme)": a model that doesn't stop after asking. It saves a memory and then goes on with
        // the request it has just made, in the same reply.
        const made = /\[([0-9a-f]{8})\]/.exec(out[0] ?? '')?.[1]
        if (made && /\((?:e confirme|and confirm)\)/i.test(last)) {
          const who = /(?:delegue|hand) (?:a|à|ao|pr[ao]|to) @?([\w-]+)/i.exec(last)![1]!
          const saved = textOf(await callTool(turn.mcpUrl, 'remember', { text: L('core.engines.fake.noticesToCustomersGoToWhoever'), about: 'user' }))
          await callTool(turn.mcpUrl, 'delegate', { to: who, request: L('core.engines.fake.justConfirmingFollowTheRequest'), continues: made })
          // ...and once more, and then asks the person "Ok" for something to end on: what each was told is its text.
          const again = textOf(await callTool(turn.mcpUrl, 'delegate', { to: who, request: L('core.engines.fake.ignoreTheConfirmationItWas'), continues: made }))
          const ok = textOf(await callTool(turn.mcpUrl, 'ask_user', { question: 'Ok' }))
          reply = [saved, again, ok].join('\n')
        }
      } else if (turn.mcpUrl && /^continue (?:com|with) @?([\w-]+): (.+)/i.test(last)) {
        // "continue com clara: e mande também pro Beltrano": the request that came back from her, in its thread.
        const [, who, what] = /^continue (?:com|with) @?([\w-]+): (.+)/i.exec(last)!
        const code = new RegExp(`\\[([0-9a-f]{8})\\] ${who![0]!.toUpperCase()}${who!.slice(1)},`).exec(turn.prompt)?.[1] ?? ''
        const out = textOf(await callTool(turn.mcpUrl, 'delegate', { to: who!, request: what!, continues: code }))
        reply = /^(?:Pedido|Request) \[/.test(out) ? '' : out
      } else if (turn.mcpUrl && /^repasse: (.+)/i.test(last)) {
        // The person's answer to a question that came up from the team, passed on to whoever waits for it.
        const code = /\[([0-9a-f]{8})\][^\n]*(?:esperando uma resposta sua|waiting for an answer from you)/.exec(turn.prompt)?.[1] ?? ''
        reply = textOf(await callTool(turn.mcpUrl, 'answer_delegation', { id: code, answer: /^repasse: (.+)/i.exec(last)![1]! }))
      } else if (turn.mcpUrl && /cancele o pedido/i.test(last)) {
        const code = [...turn.prompt.matchAll(/\[([0-9a-f]{8})\]/g)].at(-1)?.[1] ?? ''
        reply = textOf(await callTool(turn.mcpUrl, 'cancel_delegation', { id: code, reason: 'mudou o plano' }))
      } else if (/pe[çc]a pr[oa] (\w+)/i.test(last)) {
        reply = `@${/pe[çc]a pr[oa] (\w+)/i.exec(last)![1]!.toLowerCase()}, pode ajudar aqui?`
      } else if (/agrade[çc]a (?:a|ao|à) (\w+)/i.test(last)) {
        // A thank-you that mentions someone: the hand-off screening lets no one answer it.
        reply = `Valeu, @${/agrade[çc]a (?:a|ao|à) (\w+)/i.exec(last)![1]!.toLowerCase()}! Ficou ótimo.`
      } else if (turn.mcpUrl && /^guarde em ([^:]+): ([^\n]+\.\w+) = ([\s\S]+)/i.test(last)) {
        // Documentos: "guarde em Empresa: ata.md = texto" saves a file; the two below list and read.
        const [, pasta, nome, texto] = /^guarde em ([^:]+): ([^\n]+\.\w+) = ([\s\S]+)/i.exec(last)!
        reply = textOf(await callTool(turn.mcpUrl, 'docs_save', { folder: pasta!.trim(), name: nome!.trim(), text: texto!, summary: texto!.split(/(?<=\.)\s/)[0]!.slice(0, 140) }))
      } else if (turn.mcpUrl && /^liste os documentos(?: de (.+))?/i.test(last)) {
        const pasta = /^liste os documentos(?: de (.+))?/i.exec(last)![1]?.trim()
        reply = textOf(await callTool(turn.mcpUrl, 'docs_list', pasta ? { folder: pasta } : {}))
      } else if (turn.mcpUrl && /^leia o documento (.+)/i.test(last)) {
        reply = textOf(await callTool(turn.mcpUrl, 'docs_read', { document: /^leia o documento (.+)/i.exec(last)![1]!.trim() }))
      } else if (turn.mcpUrl && /^rode no computador: (.+)/i.test(last)) {
        // A command on a computer lent to this server (core/node-link.ts), for trying the line end to end.
        const r = await callTool(turn.mcpUrl, await toolNamed(turn.mcpUrl, 'node_bash'), { command: /^rode no computador: (.+)/i.exec(last)![1]! })
        reply = textOf(r)
      } else if (turn.mcpUrl && /^mostre do computador `([^`]+)`(?: como (.+))?/i.test(last)) {
        // A file, or a page's picture, from a computer lent to this server (core/lent-files.ts).
        const [, what, title] = /^mostre do computador `([^`]+)`(?: como (.+))?/i.exec(last)!
        const page = /^https?:/.test(what!)
        const r = await callTool(turn.mcpUrl, await toolNamed(turn.mcpUrl, page ? 'node_screenshot' : 'node_show_file'), { ...(page ? { url: what! } : { path: what! }), ...(title ? { title } : {}) })
        reply = textOf(r)
      } else if (turn.mcpUrl && /(lista|liste|mostra|quais).*tarefas/i.test(last)) {
        const r = await callTool(turn.mcpUrl, await toolNamed(turn.mcpUrl, 'list_tasks'), {})
        reply = `Suas tarefas:\n\n${textOf(r)}`
      } else if (turn.mcpUrl && /apag\w* a tarefa (\d+),? conferindo/i.test(last)) {
        // An approval that says what was checked first, and where that came from.
        const id = Number(/apag\w* a tarefa (\d+)/i.exec(last)![1])
        await callTool(turn.mcpUrl, await toolNamed(turn.mcpUrl, 'delete_task'), {
          id,
          _reason: L('core.engines.fake.itWasAlreadyDone'),
          _checked: L('core.engines.fake.taskIdWasDeliveredYesterday', { id }),
          _sources: [{ name: L('core.engines.fake.taskList') }, { name: L('core.engines.fake.taskPage'), link: 'https://example.com/tarefas' }]
        })
        reply = L('core.engines.fake.iAskedForYourApprovalToDelete', { id })
      } else if (turn.mcpUrl && /apag\w* a tarefa (\d+)/i.test(last)) {
        const id = Number(/apag\w* a tarefa (\d+)/i.exec(last)![1])
        await callTool(turn.mcpUrl, await toolNamed(turn.mcpUrl, 'delete_task'), { id, _reason: 'Você pediu pra apagar.' })
        reply = `Pedi sua aprovação pra apagar a tarefa #${id}.`
      } else if (turn.mcpUrl && /(?:consulte|run the sql) `([^`]+)`/i.test(last)) {
        // A SQL connector's tool (Databricks' execute_sql_read_only), to see its steps and errors.
        const statement = /(?:consulte|run the sql) `([^`]+)`/i.exec(last)![1]!
        const r = await callTool(turn.mcpUrl, await toolNamed(turn.mcpUrl, 'execute_sql_read_only'), { statement })
        reply = textOf(r)
      } else if (turn.mcpUrl && /com a skill ([\w-]+),? rode `([^`]+)`(?: e depois `([^`]+)`)?/is.test(last)) {
        // A skill that runs a CLI (a databricks-query skill and the databricks command): read it, then run.
        const [, skill, first, then] = /com a skill ([\w-]+),? rode `([^`]+)`(?: e depois `([^`]+)`)?/is.exec(last)!
        await callTool(turn.mcpUrl, 'read_skill', { name: skill })
        for (const command of [first!, then].filter(Boolean)) await callTool(turn.mcpUrl, 'bash', { command })
        reply = L('core.engines.fake.iRanTheSqlThroughTheSkill')
      } else if (turn.mcpUrl && /sem pressa com a skill `([\w-]+)`/i.test(last)) {
        // A run that is still working when the person steers it: a step, a pause long enough to write
        // in (TUCANO_FAKE_HOLD_MS), then a second call, which is where the steer is handed over. Only
        // the fake engine holds: it is how the steer pill can be shown at all (screens-steer-pill.mjs).
        const [, nome] = /sem pressa com a skill `([\w-]+)`/i.exec(last)!
        await callTool(turn.mcpUrl, 'read_skill', { name: nome })
        await new Promise((ok) => setTimeout(ok, Number(process.env['TUCANO_FAKE_HOLD_MS'] ?? 6000)))
        await callTool(turn.mcpUrl, 'read_skill', { name: nome })
        reply = L('core.engines.fake.iFollowedTheSteerAndFinished')
      } else if (turn.mcpUrl && /rode `([^`]+)`/i.test(last)) {
        const r = await callTool(turn.mcpUrl, 'bash', { command: /rode `([^`]+)`/i.exec(last)![1]! })
        reply = `Saída:\n\n${textOf(r)}`
      } else if (turn.mcpUrl && /suba `([^`]+)` na porta (\d+)/i.test(last)) {
        const [, command, port] = /suba `([^`]+)` na porta (\d+)/i.exec(last)!
        const r = await callTool(turn.mcpUrl, 'start_service', { name: 'app', command, port: Number(port) })
        reply = textOf(r)
      } else if (turn.mcpUrl && /preciso do (\w+)/i.test(last)) {
        // A service that isn't connected here yet, asked for by name: its card connects it.
        const r = await callTool(turn.mcpUrl, 'request_access', { connector: /preciso do (\w+)/i.exec(last)![1]!, level: 'read_write', reason: 'Pra ver o que chegou hoje e deixar as respostas prontas.' })
        reply = textOf(r)
      } else if (turn.mcpUrl && /mostre `([^`]+)`/i.test(last)) {
        const r = await callTool(turn.mcpUrl, 'show_file', { path: /mostre `([^`]+)`/i.exec(last)![1]! })
        reply = textOf(r)
      } else if (turn.mcpUrl && /print de (\S+)/i.test(last)) {
        const r = await callTool(turn.mcpUrl, 'screenshot', { url: /print de (\S+)/i.exec(last)![1]! })
        reply = textOf(r)
      } else if (turn.mcpUrl && /agend\w* `([^`]+)`(?: em (\d{4}-\d{2}-\d{2}))? às (\d{1,2}:\d{2})( uma vez)?: (.+)/i.test(last)) {
        const [, nome, data, horario, once, pedido] = /agend\w* `([^`]+)`(?: em (\d{4}-\d{2}-\d{2}))? às (\d{1,2}:\d{2})( uma vez)?: (.+)/i.exec(last)!
        const r = await callTool(turn.mcpUrl, 'schedule_routine', { name: nome, time: horario, request: pedido, once: !!once, ...(data ? { date: data } : {}) })
        reply = textOf(r)
      } else if (turn.mcpUrl && /proponha a skill `([^`]+)` \(quando: ([^)]+)\): (.+)/is.test(last)) {
        const [, nome, quando_usar, receita] = /proponha a skill `([^`]+)` \(quando: ([^)]+)\): (.+)/is.exec(last)!
        const r = await callTool(turn.mcpUrl, 'propose_skill', { name: nome, when_to_use: quando_usar, recipe: receita, reason: 'Faço isso sempre do mesmo jeito.' })
        reply = textOf(r)
      } else if (/gaste (\d+) tokens/i.test(last)) {
        spend = Number(/gaste (\d+) tokens/i.exec(last)![1])
        reply = 'Instalei o Swift e li o módulo de sorteio. Falta rodar os testes do Core e conferir o filtro de questões recentes.'
      } else if (/\b(?:was cut when the app closed|was cut by a failure|was cut before it finished|foi cortada quando|foi cortada por uma falha)/i.test(turn.prompt)) {
        // A reply the app cut, continued: the steps it already took are in its task, so it says how
        // many there were and goes on instead of redoing them (src/core/runs.ts, continue()).
        const told = /(?:The steps you took|Os passos que você fez):\n([\s\S]*?)\n\n/.exec(turn.prompt)?.[1] ?? ''
        const done = told
          .split('\n')
          .filter((l) => l.trim().startsWith('-'))
          .map((l) => l.trim().slice(2).split(':')[0]!.trim())
        reply = L('core.engines.fake.iWentOnFromThereDoneWere', { done: done.join(', ') })
      } else if (turn.mcpUrl && /lembre e procure:/i.test(last)) {
        // A memory written and then searched, then a hold: two real steps behind a reply, and a pause
        // long enough for the app to be killed between them (scripts/e2e-kill-restart.mjs). Neither
        // call needs a computer, so this runs on any host the app runs on.
        const texto = /lembre e procure:\s*(.+)/is.exec(last)![1]!.trim()
        await callTool(turn.mcpUrl, 'remember', { text: texto, about: 'user' })
        await callTool(turn.mcpUrl, 'search_memories', { query: texto })
        await new Promise((ok) => setTimeout(ok, Number(process.env['TUCANO_FAKE_HOLD_MS'] ?? 6000)))
        reply = L('core.engines.fake.iSavedItAndSearchedItBack')
      } else if (turn.mcpUrl && /lembr[ae] que (.+)/i.test(last)) {
        const texto = /lembr[ae] que (.+)/i.exec(last)![1]!.trim()
        await callTool(turn.mcpUrl, 'remember', { text: texto, about: 'user' })
        reply = 'Anotado.'
      } else if (/A pessoa preferiu não responder|The person chose not to answer/.test(turn.prompt)) {
        // Its question was cancelled (Cancelar on the card): it goes on without the answer, and says what it assumed.
        reply = L('core.engines.fake.wentOnWithoutTheAnswerIAssumed')
      } else if (turn.mcpUrl && /pergunte em (\d+) ?s/i.test(last)) {
        // "pergunte em 3 s": asks after a delay, so a test can leave the thread while it's still working.
        await new Promise((r) => setTimeout(r, Number(/pergunte em (\d+) ?s/i.exec(last)![1]) * 1000))
        await callTool(turn.mcpUrl, 'ask_user', { question: 'Pra quando você precisa disso?' })
        reply = 'Te mandei uma pergunta.'
      } else if (/decis(õ|o)es demais/i.test(last) && turn.mcpUrl) {
        await callTool(turn.mcpUrl, 'ask_user', { questions: Array.from({ length: 5 }, (_, i) => ({ question: `Decisão ${i + 1}?`, kind: 'text' })) })
        reply = 'Tentei perguntar demais.'
      } else if (/ajuda a decidir|decida com/i.test(last) && turn.mcpUrl) {
        // "me ajuda a decidir": decisions with options. "decida com a Bia": the same, to someone in
        // particular (a Tucano with people). Not any "decidimos", which other tests say as a fact.
        const para = /decida com (?:a |o )?(\p{L}+)/iu.exec(last)?.[1]
        const r = await callTool(turn.mcpUrl, 'ask_user', {
          questions: [
            { question: 'Paginação no menu?', kind: 'single', options: [{ label: 'Busca remota' }, { label: 'Scroll infinito' }] },
            { question: 'Pra quando?', kind: 'text' }
          ],
          ...(para ? { to: para } : {})
        })
        reply = textOf(r).includes('autorizar') || textOf(r).includes('allow') ? 'Vou perguntar se deixarem.' : 'Te mandei duas decisões.'
      } else if (turn.mcpUrl && /pr[oó]ximos passos/i.test(last)) {
        // "os próximos passos": a to-do card, one of its steps plainly optional.
        const r = await callTool(turn.mcpUrl, 'next_steps', {
          question: 'O que vem agora?',
          steps: [
            { label: 'Rodar a suíte inteira', description: 'o que já está escrito' },
            { label: 'Traduzir os rótulos novos' },
            { label: 'Escrever o teste do card' },
            { label: 'Publicar as capturas', description: 'só quando o resto estiver verde' }
          ]
        })
        reply = textOf(r).includes('card') ? 'Deixei os próximos passos no card.' : textOf(r)
      } else if (turn.mcpUrl && /pergunte (?:a|à|pra|para) (\p{L}+)/iu.test(last)) {
        // "pergunte a Bia": a question to someone in particular (a Tucano with people).
        const r = await callTool(turn.mcpUrl, 'ask_user', { question: 'Pra quando você precisa disso?', to: /pergunte (?:a|à|pra|para) (\p{L}+)/iu.exec(last)![1]! })
        reply = textOf(r).includes('autorizar') || textOf(r).includes('allow') ? 'Vou perguntar se deixarem.' : 'Mandei a pergunta.'
      } else if (/pergunt/i.test(last) && turn.mcpUrl) {
        await callTool(turn.mcpUrl, 'ask_user', { question: 'Pra quando você precisa disso?' })
        reply = 'Te mandei uma pergunta.'
      } else {
        reply = `Resposta de teste (${id} · ${turn.model}). Recebi ${turn.prompt.length} caracteres de contexto.`
      }

      const inputTokens = Math.ceil((turn.system.length + turn.prompt.length) / 4)
      yield { type: 'progress', tokens: inputTokens + spend }
      // "demore 8 s": a reply that takes its time, to see one at work.
      const slow = /^\s*(?:delegue|hand) /i.test(last) ? null : /demore (\d+) ?s/i.exec(last) // what it hands down is the other's to take its time on
      if (slow) await new Promise((r) => setTimeout(r, Number(slow[1]) * 1000))
      if (id === 'claude') yield { type: 'quota', quota: { fiveHour: { utilization: 0.34, resetsAt: Date.now() + 2 * 3_600_000 }, sevenDay: { utilization: 0.21, resetsAt: Date.now() + 4 * 86_400_000 }, at: Date.now() } }
      // With TUCANO_FAKE_THINKING=1, the model thinks out loud first, slowly, so the window has
      // something to show as it arrives: the same shape Pi's thinking_delta has.
      if (process.env['TUCANO_FAKE_THINKING'] === '1') {
        const thoughts = [
          'Reading the request: it is about ',
          'a piece of code and a test that fails. ',
          'Before answering, worth seeing where the request comes from ',
          'and what was already said in this conversation. ',
          'The short path is reading the file it names, ',
          'src/renderer/src/components/Conversation.tsx:11799 ',
          'checking the version in the repository ',
          'and only then saying what to do. ',
          'If the test fails the same on a clean main, it is not the build. ',
          'Better to say that with the number in hand. ',
          'This machine may not have the branch the test was written on, ',
          'so a failure here says nothing about the build yet. ',
          'First the file, then whether the same test fails on a clean main. ',
          'If it does, the machine and the build are both fine. ',
          'If it passes there, something in this checkout changed under it. ',
          'Also worth checking the Node version the runner used, ',
          'since the suite pins nothing and this machine may run another one. ',
          'That is the whole plan: two runs, one comparison, and the number. ',
          'One more thing before the run: the suite reads its fixtures from the repository, ',
          'so a checkout that is behind would fail for a reason that has nothing to do with the code. ',
          'Worth printing the commit first as well. ',
          'Then the two runs against that same commit, one here and one on a clean main. ',
          'If the numbers agree the machine is out of it entirely. ',
          'If they differ, the difference is the answer and it needs to be said the same way. ',
          'No guessing before the runs: a wrong cause costs more than the minute they take.'
        ]
        for (const piece of thoughts) {
          if (turn.signal.aborted) return
          await new Promise((r) => setTimeout(r, 260))
          yield { type: 'thinking', delta: piece }
        }
      }
      let text = ''
      for (const word of reply.split(/(\s+)/)) {
        if (turn.signal.aborted) return
        await pause(delay)
        text += word
        yield { type: 'text', delta: word }
      }
      const outputTokens = Math.ceil(reply.length / 4)
      yield {
        type: 'done',
        text,
        usage: { inputTokens, cacheReadTokens: 0, outputTokens, apiCostUsd: id === 'claude' ? 0.001 : undefined }
      }
    }
  }
}

// A study's task (src/core/specialty.ts): a topic, a link, a file or the business itself.
const STUDY = /(?:Você está estudando pra ser especialista em|You're studying to become a specialist in) /

// The text of the last message in a transcript or router prompt.
function lastMessage(prompt: string): string {
  const blocks = prompt.split(/\n\n|\n(?=\[)/).filter((b) => b.startsWith('['))
  return blocks.at(-1)?.replace(/^\[[^\]]*\]\s*/, '') ?? ''
}

const ROLE_WORDS: [RegExp, RegExp][] = [
  [/engenharia/i, /build|bug|erro|código|deploy|teste|pr\b/i],
  [/dados/i, /métrica|dados|sql|média|mediana|quantos|receita/i],
  [/conteúdo/i, /post|texto|anúncio|linkedin|escrev/i]
]

function fakeRoute(prompt: string): { handles: string[]; reason: string } {
  const last = lastMessage(prompt)
  if (/^(bom dia|boa tarde|boa noite|obrigad|valeu|ok)\b/i.test(last.trim())) return { handles: [], reason: 'cumprimento, ninguém precisa responder' }
  const roster = [...prompt.matchAll(/^- ([a-z0-9_-]+): ([^·\n]*)/gim)].map((m) => ({ handle: m[1]!, about: m[2]! }))
  // A short yes goes to the agent whose message above ended in a question (the router's rule).
  if (/^(pode|sim|manda|yes|go ahead)\b/i.test(last.trim())) {
    const asker = [...prompt.slice(0, prompt.lastIndexOf(last)).matchAll(/\[([^\]]+)\] [^\n]*\?(?= →|$)/gm)].map((m) => roster.find((r) => r.about.startsWith(`${m[1]!},`) || r.about.trim() === m[1]))
    const who = asker.filter(Boolean).at(-1)
    if (who) return { handles: [who.handle], reason: 'respondeu à pergunta dele' }
  }
  const fit = roster.find((r) => ROLE_WORDS.some(([role, words]) => role.test(r.about) && words.test(last)))
  const pick = fit ?? roster[0]
  return pick ? { handles: [pick.handle], reason: fit ? 'assunto da área dele' : 'primeiro do canal' } : { handles: [], reason: 'sem agentes' }
}

// Courtesy replies don't hand the turn; anything else does, to every mentioned agent.
function fakeHandoff(prompt: string): { handles: string[]; reason: string } {
  const [head = '', rest = ''] = prompt.split('<reply>\n')
  const reply = rest.slice(0, rest.lastIndexOf('\n</reply>'))
  const body = reply.replace(/^(?:@[\w-]+|[\s,.!:;-])+/, '')
  if (!body.includes('?') && /^(valeu|obrigad|combinado|ok\b|beleza|👍|thanks|got it|fico esperando|aguardo)/i.test(body)) return { handles: [], reason: 'agradecimento, ninguém precisa responder' }
  return { handles: [...head.matchAll(/^- ([a-z0-9_-]+): /gim)].map((m) => m[1]!), reason: 'pedido' }
}

// Summarizes by listing the first words of each message, and learns "prefiro X"
// from any author: the memory module must drop what an agent said.
function fakeConsolidation(prompt: string): { summary: string; memories: { op: string; text: string; evidence: number[] }[] } {
  const lines = [...prompt.matchAll(/^\((\d+)\) \[[^\]]*\] (.*)$/gm)].map((m) => ({ n: Number(m[1]), text: m[2]! }))
  const previous = /^Resumo atual:\n(.*)$/m.exec(prompt)?.[1]
  const summary = [previous && previous !== '(ainda não há)' && previous !== '(none yet)' ? previous : '', `Resumo de teste: ${lines.map((l) => l.text.slice(0, 20)).join(' | ')}`].filter(Boolean).join(' / ')
  const memories = lines.flatMap((l) => {
    const m = /prefiro (.+)/i.exec(l.text)
    return m ? [{ op: 'add', text: `Prefere ${m[1]!.trim()}`, evidence: [l.n] }] : []
  })
  return { summary, memories }
}

const textOf = (r: unknown): string => ((r as { content?: { text?: string }[] }).content ?? []).map((c) => c.text ?? '').join('\n')

// The gateway prefixes tools with the connector name; find one by its own name.
async function toolNamed(url: string, suffix: string): Promise<string> {
  const client = new Client({ name: 'fake-engine', version: '0.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url)))
  try {
    return (await client.listTools()).tools.find((t) => t.name.endsWith(`__${suffix}`))?.name ?? suffix
  } finally {
    await client.close()
  }
}

export async function callTool(url: string, name: string, args: Record<string, unknown>): Promise<unknown> {
  const client = new Client({ name: 'fake-engine', version: '0.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url)))
  try {
    return await client.callTool({ name, arguments: args })
  } finally {
    await client.close()
  }
}

// The cataloguer (core/docs-brain.ts): a summary from the file's first line, the dates after "vence"/"prazo"/"renova", and the first folder named in the file.
function fakeCatalog(prompt: string): { resumo: string; datas: { data: string; o_que: string }[]; pasta: number | null; nome: null } {
  const file = /<<<ARQUIVO\n([\s\S]*?)\nARQUIVO>>>/.exec(prompt)?.[1] ?? ''
  const name = /^(?:Nome do arquivo|File name): (.*)$/m.exec(prompt)?.[1] ?? ''
  const datas: { data: string; o_que: string }[] = []
  for (const m of file.matchAll(/(?:venc\w*|prazo|renova\w*)\D{0,20}?(?:(\d{2})\/(\d{2})\/(\d{4})|(\d{4})-(\d{2})-(\d{2}))/gi)) datas.push({ data: m[4] ? `${m[4]}-${m[5]}-${m[6]}` : `${m[3]}-${m[2]}-${m[1]}`, o_que: 'vencimento' })
  let pasta: number | null = null
  const list = /(?:Pastas possíveis|Possible folders):\n([\s\S]*)$/.exec(prompt)?.[1]
  if (list) {
    const hay = `${name}\n${file}`.toLowerCase()
    for (const line of list.split('\n')) {
      const row = /^(\d+)\. (.*?) — /.exec(line)
      const last = row?.[2]?.split('/').pop()?.toLowerCase()
      if (row && last && hay.includes(last)) {
        pasta = Number(row[1])
        break
      }
    }
  }
  // The first line that says something, without what Markdown or a table puts around it.
  const line = file.split('\n').map((l) => l.replace(/^#+\s*/, '').replace(/[|*_`>]+/g, ' ').replace(/\s+/g, ' ').trim()).find((l) => /\p{L}/u.test(l)) ?? ''
  return { resumo: line.slice(0, 120), datas, pasta, nome: null }
}

// A question about the documents: an answer when there is at least one excerpt.
function fakeAnswer(prompt: string): { achou: boolean; resposta?: string } {
  // The sentence of the first stretch that has a number in it (a date, a value), else its first one: enough to see an answer with its source.
  const first = /^\[1\] .*\n<<<TRECHO\n([\s\S]*?)\nTRECHO>>>/m.exec(prompt)?.[1]
  if (first === undefined) return { achou: false }
  const said = first.replace(/\s+/g, ' ').split(/(?<=[.!?])\s/).map((x) => x.trim()).filter(Boolean)
  return { achou: true, resposta: `${(said.find((x) => /\d/.test(x)) ?? said[0] ?? '').slice(0, 200)} [1]` }
}

// The wiki's curator, for trying it without an engine: a page the stretch names gets a line
// under History; a stretch with numbers or a decision becomes a page of its own.
function fakeCuration(prompt: string): { guardar: boolean; motivo: string; titulo_fonte: string; mudancas: Record<string, string>[] } {
  const stretch = prompt.split(/\n## [^\n]*(?:Trecho|Stretch)[^\n]*\n/)[1]?.split('\n\nResponda')[0]?.split('\n\nReply')[0] ?? ''
  const titles = [...prompt.matchAll(/^- \[\[([^\]]+)\]\]/gm)].map((m) => m[1]!)
  const named = titles.find((t) => t.toLowerCase().split(/\s+/).filter((w) => w.length >= 5).some((w) => stretch.toLowerCase().includes(w)))
  const plain = stretch.replace(/\*\*[^*]+\*\* \([^)]*\): /g, '').replace(/\s+/g, ' ').trim()
  const line = plain.length > 160 ? `${plain.slice(0, 157)}…` : plain
  const day = new Date().toLocaleDateString(locale(), { day: '2-digit', month: '2-digit' })
  const mudancas: Record<string, string>[] = []
  if (named) mudancas.push({ op: 'append', pagina: named, secao: L('core.engines.fake.history'), texto: `- **${day}:** ${line}` })
  if (/\d|decid|fech|guarda/i.test(plain) && !named) mudancas.push({ op: 'create', pagina: plain.split(/[.!?:]/)[0]!.split(' ').slice(0, 5).join(' '), tipo: L('core.engines.fake.topic'), texto: `${line}\n\n## ${L('core.engines.fake.details')}\n- ${line}` })
  return { guardar: mudancas.length > 0, motivo: L('core.engines.fake.factWorthRemembering'), titulo_fonte: plain.split(/[.!?]/)[0]!.slice(0, 60) || L('core.engines.fake.conversationExcerpt'), mudancas }
}
