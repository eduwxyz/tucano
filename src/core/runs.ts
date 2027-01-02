import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { L, locale } from '../shared/lang'
import { monthlyCeiling } from '../shared/limits'
import { friendly, toolLabel } from '../shared/errors'
import { NODE_APPROVED, NODE_BASH } from './node-server'
import { awayText, isAway } from './node-away'
import { NODE_SCREENSHOT, NODE_SHOW_FILE, nodeOf } from '../shared/node-link'
import { lentStep, takeLentFile } from './lent-files'
import { Backgrounds, refOfBackground, type Background, type Shell } from './background'
import { TELL_REPLY, underWaySection, type Beside } from './under-way'
import { askAbout, copiesSection, COPY_IDLE_MS, discardScript, goodBranch, isCopyScript, openCopyScript, openedText, parseOpened, parsePutAway, putAwayScript, WORK_COPY, type Opened, type PutAway, type WorkCopy } from './work-copies'
import { osOf } from './platform'
import { lentPlaces, onlyOnTheirs, whenItDrops, workplaceSection, type Where } from './workplace'
import { workplaceOf } from '../shared/workplace'
import type { CoreEvent } from '../shared/rpc'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { GrantLevel, LeaveAsk, ScreenContext, TucaLeave } from '../shared/types'
import { ACCESS_REQUEST, QUIET_IDLE_STOP, reservesOf, CONNECT_ACCOUNT, REQUEST_ACCOUNT, CONNECT_SERVICE, serviceAsked, CONTINUE_IN_DM, CACHE_READ_WEIGHT, inChannel, describeSchedule, workIn, ENGINES, ERRORS_STOP, usable, modelInfo, PENDING_WAIT_MINUTES, REPEAT_STOP, REPEAT_WARN, SAME_TOOL_STOP, SAME_TOOL_WARN, SLEEPS_FREE, SLEEPS_STOP, RUN_BUDGET_PCT, AUTO_CONTINUES, RUN_STALL_MINUTES, IMAGE_MIMES, MAX_IMAGE_BYTES, MAX_IMAGES_PER_MESSAGE, MAX_FILE_BYTES, MAX_FILES_PER_MESSAGE, type FileUpload, type Account, type Agent, type Approval, type Artifact, type ImageUpload, type Connector, type ConnectorTool, type Conversation, type EngineId, type Message, type Quota, type Reach, type ReachWaiting, type Receipt, type Person, type Question, type Routine, type Run, type RunStatus, type Settings, type Step, wikiAccess, MAX_PROPOSALS, proposalKey, proposalsOf, isAccessChange, onlyAccessChanges, personScope, type Memory } from '../shared/types'
import { SEARCH_THREADS, clock, HISTORY_LIMIT, READ_THREAD, liveContext, mentioned, NO_LIVE, screenBlock, snip, systemPrompt, transcript, transcriptBlocks, type GitHubAccess, type PromptOpts, type Waiting } from './context'
import { SEARCH_MEMORIES, contextWindow, REMEMBER, searchThreads, type Memories } from './memory'
import { saysNothing, type Brought } from './reach'
import { WIKI_TOOL_NAMES, WIKI_TOOLS, wikiCall, type Wiki } from './wiki'
import { BROWSER_LOOKS, BROWSER_TOOL_NAMES, browserStep, browserTools, NAVEGADOR, type Browser } from './browser'
import { APP_TOOL_NAMES, APPS, appStep, appTools, type DesktopApps } from './apps'
import { chatKey, WHATSAPP, WHATSAPP_TOOL_NAMES, type WhatsApp } from './whatsapp'
import { artifactKind, COMPUTER_TOOL_NAMES, computerTools, folderToLend, stepFor, type Computers } from './computer'
import type { Vault } from './vault'
import { COFRE, keyNameError, loginOrigin, REQUEST_KEY } from '../shared/vault'
import { extractAttachment, looksLikeText } from './wiki-extract'
import type { Docs } from './docs'
import { DOCS_TOOL_NAMES, DOCS_TOOLS, docsCall } from './docs-tools'
import { SEARCH_WEB, formatResults, READ_WEB_PAGE, pagePart, readPage, searchWeb, type WebResult } from './web-tools'
import { approvalContext, approvalContextSchema, changedSince, DELIVER_RESULT, parseResult, resultHints, seenIn, withoutContext, withPictures } from './result-card'
import { foldersRemoved, madeSinceScript, mayBring, saidMadeSince } from './own-folders'
import { aheadBy, changesKey, changesScript, EDITS, Edits, parseChanges, parseRepos, Places, readWhole, repoScript, repoSet, reposScript, setOf, touchedBy, wentInto, workedInCopies, type Piece, type RepoFound } from './changes'
import { runInStage, STAGE_GRACE, STAGE_PARAM, staged, takeStage, withStage } from './step-stage'
import type { ChangeSet } from '../shared/patch'
import { marksOf } from '../shared/picture-versions'
import { cardText, lowerFirst } from '../shared/result'
import { SCHEDULE_ROUTINE, CANCEL_ROUTINE, outcome, ROUTINE_TOOL_NAMES, whenText, type Routines } from './routines'
import { noNewsPhrase, noNewsRun } from '../shared/routine-news'
import { READ_SKILL, PROPOSE_SKILL, SKILL_TOOL_NAMES, withSkillChange, type Skills } from './skills'
import { availableModels, builderGuide, builderSection, draftFrom, helperSection, PROPOSE_AGENT, PROPOSE_TEAM, teamFrom } from './tuca'
import { appliesNow, decidedCards, keepDecided } from './tuca-apply'
import { READ_GUIDE, readGuide } from './guide'
import { feedbackFrom, READ_AGENT, READ_ROUTINES, pendingAgents, PROPOSE_FEEDBACK, proposalFrom, PROPOSAL_TOOLS, readAgent, readRoutines, READ_TOOLS, TUCA_PROPOSAL_TOOLS, WORKSPACE_STATE, workspaceState, type Machine, type ReadCtx } from './tuca-help'
import { covering, DO_IT_MYSELF, forRole, freeAsk, freeLeave, kindKey, leaveChoice, leaveDecision, leaveFrom, leaveSection, leavesFor, leaveTask, leaveTools, newLeave, shouldSuggest, suggestNote, timesDone, tucaReach, withLeaves, type LeaveChoice } from './tuca-leave'
import type { Db } from './db'
import type { Engine, TurnImage } from './engines/types'
import type { EventBody } from './event-body'
import { accountDir } from './engines/detect'
import { ANTIGRAVITY_TOOL_OUTPUT } from './engines/antigravity'
import { outOfQuota } from './engines/cli'
import { hasAccounts, loginsInOrder, nextLogin, noLoginLeft, Spent, SPENT_MS, USUAL_LOGIN } from '../shared/primary-login'
import { freesUpAt, outUntil, planWindowsOf } from '../shared/plan-reset'
import { ALWAYS_LOAD, missingArgs, textResult, type Gateway, type Session, type ToolDef } from './gateway'
import { Followups, replyKey } from './followups'
import { sessionConfig, Sessions, type SessionPlan, type Shown } from './sessions'
import { formatAnswers, MAX_CONTEXT_LENGTH, MAX_DESCRIPTION_LENGTH, MAX_LABEL_LENGTH, MAX_OPTIONS, MAX_QUESTION_LENGTH, MAX_QUESTIONS, MAX_STEPS, MIN_OPTIONS, hasOpenSteps, isNextSteps, parseNextSteps, parseQuestions, questionHeadline, questionsAsText, questionsOf, type Answer, type Decision } from '../shared/questions'
import { captchaAsked, alwaysRules, commandsAllowed, whatsappAlways } from '../shared/always'
import { classifierFor, providerSpec, type ClassifierJob, type ClassifierConfig } from '../shared/classifiers'
import { JEV_MODEL, routeJev } from './jev'
import { chimeIn, ROUTER_HISTORY, route, routerTurn, screenHandoff } from './router'
import { allowed, approvalHash, callClass, canonical, neverAllowedForGood, permits, runnerAllowed, runnerRules } from './policy'
import { checksLinks, forReaders, innerActions, linksAccounts, perCallTool } from '../shared/composio'
import { agentOwner, computerOwner, deciders, namedRequester, dmOwner, mentionedPeople, People, personNamed, presentPeople, promptPeople, requesterOf, routineBehalf, routinePerson, sharedPerson, toPeopleOnly } from './people'
import { can, isAdmin } from './policy-people'
import { UserError } from '../shared/errors'
import { entryOf, serviceNamed } from '../shared/connector-catalog'
import { agentsFor, pairAgents } from './access-policy'
import { covers, restricted } from '../shared/access'
import { kindLabel, requesterDecides, actionMode, actionVerb, COMPUTADOR, gate, nothingAsks, policyOf, shellActions, shellVerdict, toolActions, verdict, type ActionKind, type Policy, type Verdict } from '../shared/actions'
import { awaitDone, idleSleepSeconds, isStatusTool, pendingOf, pollTool } from './waits'
import { callError, contentText, errorReason } from './connectors'
import { commandStep, describedAs, execSummary, keyArg, maskSecrets, resultOutput, resultSummary } from './step-text'
import { during, inReplyTool, traceReply, tracing, type ReplyText, type ReplyTrace, type SpanRef } from './telemetry'
import { folderOfAsk, knownSubject, laneOfAsk, samePart, sameSubject, sharesThread, threadForAsk, type Ask, askMessage, askTask, followMessage, followTask, fromPlace, byCode, wantsDm, inPlace, placeOf, CANCEL_DELEGATION, channelNamed, codeOf, DELEGATION_TOOL_NAMES, DELEGATION_TOOLS, MAX_DELEGATIONS_PER_REPLY, MAX_ROUNDS, MAX_OPEN_DELEGATIONS, parseAsk, DELEGATE, ANSWER_DELEGATION, returnTask, teamMember, teammateNote, teamSection, type AskContext, type Returned } from './delegations'
import { anyoneOf, askKind, channelsOf, entriesOf, headsOf, MAX_CHAIN, reportsOf, sectorName, sectorOf, withoutTheirTeams } from '../shared/org'
import type { Delegation, DelegationRef } from '../shared/types'
import type { Requester } from '../shared/doc-access'
import { canContinue, isWorkless, workedOn } from '../shared/run-progress'
import { deeds } from '../shared/message-versions'
import { countAsk, jobTurn, MAX_CHIMES, newJob, resumeJob, stopNote, withoutGoal, type Job } from './jobs'
import { modelOut, OUT_OF_QUOTA, passes, type ModelOut } from '../shared/errors'
import { APP_GUIDE, CREATE_APP, EDIT_APP_DATA, editMiniAppData, makeMiniApp, MINI_APP_GUIDE, MINI_APP_TOOL_NAMES, READ_APP, readMiniApp, UPDATE_APP } from './mini-apps'

// How long the use an access was approved for may still go without its own card (Runner.passOnce).
const PASS_ONCE_MS = 10 * 60_000
// Where that use was approved: the pass only counts there (that conversation, and that thread when there is one).
const passKey = (agentId: string, connectorId: string, conversationId: string, threadId: string | undefined): string => `${agentId}:${connectorId}:${conversationId}:${threadId ?? ''}`
const refOf = (d: Delegation): DelegationRef => ({ id: d.id, to: d.to, conversationId: d.conversationId, rootId: d.rootId, ...(d.threadId ? { threadId: d.threadId } : {}), ...(d.private ? { private: true as const, person: d.requestedBy } : {}), ...(d.subject ? { subject: d.subject } : {}), ...(d.piece ? { piece: d.piece } : {}) })
// The thread a request is worked in: its own, or the one it was asked inside.
const workThread = (d: Pick<Delegation, 'rootId' | 'threadId'>): string => d.threadId ?? d.rootId
// The place its replies hold, one at a time (laneOfAsk).
const workKey = (d: Delegation): string => replyKey(d.to, d.conversationId, workThread(d), laneOfAsk(d))

// An old approval of the push-from-the-computer PRs (they left Tucano): still decided, never run.
const GITHUB = 'github'
// A command the agent doesn't wait for (background.ts).
const BACKGROUND_PARAM = 'background'
// One that ends this soon is answered like any other: most builds and installs do, and a reply that ended to wait for
// them came back a moment later, one message more for nothing.
const BACKGROUND_GRACE_MS = 15_000
const inBackground = (args: Record<string, unknown>): boolean => args[BACKGROUND_PARAM] === true && typeof args['command'] === 'string' && !!args['command'].trim()
// A lent computer's terminal doesn't know of it: it never goes there.
const withoutBackground = (args: Record<string, unknown>): Record<string, unknown> => {
  const { [BACKGROUND_PARAM]: _b, ...rest } = args
  return rest
}
// How long the server waits for a command on a node: what it asked for (1 to 600 s, 120 by default, as the
// node's terminal clamps it), plus a margin for the way back.
const nodeCommandMs = (args: Record<string, unknown>): number => (Math.min(600, Math.max(1, Number(args['timeout_seconds']) || 120)) + 30) * 1000
// A file on its way from a lent computer goes up that computer's own network: megabytes, on any connection.
const SENDS_FILE = new Set([NODE_SHOW_FILE, NODE_SCREENSHOT, 'browser_screenshot'])
const LENT_FILE_MS = 180_000
const LOOK_AT_CHANGES_MS = 15_000 // between looks at what a reply at work changed in files
// How long before a reply another one may have begun, and still have changed files beside it.
const AROUND_THEN_MS = 3_600_000
// Found on a computer whose clock is this far ahead of the server's, in ms (aheadBy).
type RepoThere = RepoFound & { ahead: number }
interface Following {
  places: Map<string, Places> // by computer, '' the agent's own
  found: Map<string, { asked: string; repos: RepoThere[] }>
  next: number
  timer?: ReturnType<typeof setTimeout>
  turn: Promise<void>
}
const nodeTimeout = (tool: string, args: Record<string, unknown>): { timeoutMs?: number } => (tool === NODE_BASH ? { timeoutMs: nodeCommandMs(args) } : SENDS_FILE.has(tool) ? { timeoutMs: LENT_FILE_MS } : {})
const OPEN_PR = 'open_pr'

const MAX_CONCURRENT = 4
const MAX_UNDER_WAY = 8 // works of its own a reply is told of: the newest
const PICKED_MS = 60_000 // how long what is written in a thread waits for the reply to its first message to start
// Connector tools wait behind tool search, and loading one costs a model call (1.5–2 s). The ones an
// agent called lately are listed loaded, so its usual lookups don't pay that: at most this many.
export const PRELOAD_TOOLS = 12
export const PRELOAD_DAYS = 14
// Replies to something the person just did (a message, an approval, a retry) go ahead of routines,
// hand-offs and follow-ups, and may run past MAX_CONCURRENT up to this: four routines running
// mustn't keep a reply to the person waiting for minutes.
export const MAX_CONCURRENT_URGENT = 6
const MAX_TURN_IMAGES = 6 // attached images a reply sees as images; older ones only by name
const mimeOf = (name: string): string => ({ png: 'image/png', gif: 'image/gif', webp: 'image/webp' })[name.split('.').pop()!.toLowerCase()] ?? 'image/jpeg'
const MAX_MENTIONS = 3
// A request whose thread has nothing after it at all: the one asked never got going. It's knocked on
// once, and if that comes to nothing either it ends as failed, so whoever asked always hears (delegations).
const FIRST_NUDGE_MS = 4 * 60_000
const GIVE_UP_MS = 10 * 60_000
// Older than this and never knocked on (the app was closed, or it predates the knock): its work is
// not started out of the blue now; it ends as failed and whoever asked hears it, to ask again if it still matters.
const STALE_MS = 60 * 60_000
const ASKING_GIVE_UP_MS = 7 * 24 * STALE_MS
const ORPHANED_APPROVAL_STALE_MS = 24 * STALE_MS
const DELTA_FLUSH_MS = 40
// How much thinking is worth one wake-up of the window: it is read, not parsed.
const THOUGHT_FLUSH = 240
const RETRYABLE: RunStatus[] = ['failed', 'stopped', 'interrupted', 'limit_reached']
const RETRY_MINUTES = [5, 10, 20, 30, 30, 30] // a failure that passes: tried again after each wait, about two hours in all
// A plan that ran out and says when it's back (its windows): the reply waits for that, past the two hours,
// a few times more (the five hours, then the week), never further than a week and a day.
const PLAN_WAITS = 4
const PLAN_WAIT_MAX_MS = 8 * 24 * 3_600_000
const PLAN_MARGIN_MS = 60_000 // tried a minute after the reset, not on it
// How the reply was cut, in the words the next reply reads: the app closing is not the same news as
// a failure, and neither is the same as the person stopping it.
const cutOf = (status: RunStatus): string =>
  status === 'interrupted'
    ? L('core.runs.whenTheAppClosed')
    : status === 'failed'
      ? L('core.runs.byAFailure')
      : status === 'stopped'
        ? L('core.runs.whenItWasStopped')
        : L('core.runs.beforeItFinished')
// Per tool result handed back to the model, in UTF-8 bytes. Under Claude Code's own cut (about 50 KB,
// or 25k tokens): past it the CLI saves the result to a file and tells the model to read it, which it
// can't here (no file tools), so it calls again and again and answers without the data.
export const MAX_RESULT_BYTES = 40_000
const REASON_PARAM = '_reason'
const OVER_CALLS_GRACE = 3 // calls refused past the budget before the turn is cut
const BUDGET_OVERRUN = 1.3 // past the budget by this much without wrapping up, the turn is cut
const USAGE_ALERT = 0.8
// An agent with no monthly ceiling (limit 0) still keeps a per-reply cap, or a
// reply that keeps making progress would never be cut. The percentage then has
// no month to apply to, so it is taken over this base instead: at the default
// 10%, a million tokens a reply. (It was a tenth of that, less than an agent
// with the default monthly limit gets: "no limit" paused sooner than a limit.)
export const NO_LIMIT_REPLY_BASE = 10_000_000

// The month's ceiling for an agent: 0 (or anything that isn't a positive
// number) is no ceiling, so every comparison against it is false. The rule
// lives in shared/limits.ts, where the screens read it too.
export { monthlyCeiling }

// How many tokens a single reply may spend. With a ceiling it is a share of it;
// without one the share is taken over NO_LIMIT_REPLY_BASE, so a reply still has
// a top even when the month doesn't.
export const replyBudget = (limit: number, pct: number): number => Math.round(((limit > 0 ? limit : NO_LIMIT_REPLY_BASE) * pct) / 100)
const NARRATION_MAX = 600 // longer text before a tool call is an answer, and stays in the reply
const STEP_ERROR_MAX = 2_000 // the reason a step failed, as kept on the step
const SUMMED_COMPUTER_TOOLS = new Set(['read_file', 'write_file', 'edit_file', 'start_service', 'stop_service']) // a result line when done
const THOUGHT = (): string => L('core.runs.thought') // the thinking step, closed

// An image I attached to an earlier message: it went to the model as an image in the turn it was
// sent; later turns only name it, and the agent looks again with this when it needs to.
export const VIEW_IMAGE: ToolDef = {
  name: 'view_image',
  get description() {
    return L('core.runs.showsAgainAnImageAttached')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: { name: { type: 'string', description: L('core.runs.nameAsInAttachedImageName') } }
    }
  }
}

// A file I attached (a PDF, a Word doc, a spreadsheet, text): its text goes in with the reply to the
// message that brought it; later turns only name it, and the agent reads it again with this.
export const READ_ATTACHMENT: ToolDef = {
  name: 'read_attachment',
  get description() {
    return L('core.runs.readsTheTextOfAFileAttached')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        name: { type: 'string', description: L('core.runs.nameAsInAttachedFileName') },
        from: { type: 'number', description: L('core.runs.whichCharacterToStartFrom') }
      }
    }
  }
}

// How much of attached files' text goes in at once (characters): per file, and per reply.
const FILE_TEXT_INLINE = 100_000
const FILES_TEXT_TURN = 150_000
const FILE_TEXT_NAME = '.texto.json' // beside the file in its artifact folder: { text } or { error }

// A file's text from `de`, at most `max` characters, saying where it goes on when cut.
export function fileChunk(name: string, text: string, from = 0, max = FILE_TEXT_INLINE): string {
  const part = text.slice(from, from + max)
  const end = from + part.length
  const head = from > 0 ? L('core.runs.attachedFileNameFromCharacter', { name, from, textCount: text.length }) : L('core.runs.attachedFileName', { name })
  const tail = end < text.length ? L('core.runs.textGoesOnTextcountMoreCharacters', { textCount: text.length - end, end }) : L('core.runs.endOfName', { name })
  return `${head}\n${part}\n${tail}`
}

export const ASK_USER: ToolDef = {
  name: 'ask_user',
  get description() {
    return L('core.runs.asksTheUserForTheDecisions')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        questions: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_QUESTIONS,
          items: {
            type: 'object',
            properties: {
              question: { type: 'string', maxLength: MAX_QUESTION_LENGTH, description: L('core.runs.questionShortAndDirect') },
              context: { type: 'string', maxLength: MAX_CONTEXT_LENGTH, description: L('core.runs.contextWhyYouAskAndWhatChanges') },
              kind: { type: 'string', enum: ['single', 'multiple', 'text'] },
              options: {
                type: 'array',
                minItems: MIN_OPTIONS,
                maxItems: MAX_OPTIONS,
                description: L('core.runs.forSingleAndMultiple'),
                items: {
                  type: 'object',
                  properties: {
                    label: { type: 'string', maxLength: MAX_LABEL_LENGTH, description: L('core.runs.shortWhatShowsOnTheButton') },
                    description: { type: 'string', maxLength: MAX_DESCRIPTION_LENGTH, description: L('core.runs.optionalWhatThisOptionImplies') },
                    recommended: { type: 'boolean', description: L('core.runs.trueOnTheOptionYouRecommend') },
                    image: { type: 'string', description: L('core.runs.optionImage') }
                  },
                  required: ['label']
                }
              }
            },
            required: ['question', 'kind']
          }
        },
        question: { type: 'string', description: L('core.runs.oldFormOneTextQuestionPrefer') }
      }
    }
  }
}

// A message of the agent's own in another channel it is in: a line a person should find where they look for
// it (a PR ready to merge in #pra-merge), instead of asking a colleague to post it there. Root of that
// channel, in the agent's name; only channels it is a member of.
export const POST_IN_CHANNEL: ToolDef = {
  name: 'post_in_channel',
  get description() {
    return L('core.runs.postsAMessageOfYoursInAnother')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        channel: { type: 'string', description: L('core.runs.theChannelsNameOneYouAreIn') },
        text: { type: 'string', maxLength: POST_MAX, description: L('core.runs.whatToPostWholeAndShort') }
      },
      required: ['channel', 'text']
    }
  }
}
const POST_MAX = 4_000

// With more than one person, ask_user can ask someone in particular: `para`, by name.
export const askUserFor = (names: string[]): ToolDef =>
  names.length < 2
    ? ASK_USER
    : {
        name: ASK_USER.name,
        description: L('core.runs.descriptionToAskSomeoneElse', { description: ASK_USER.description, names: names.join(', ') }),
        inputSchema: {
          type: 'object' as const,
          // Every decision of the call goes to that one person.
          properties: { ...ASK_USER.inputSchema.properties, to: { type: 'string', description: L('core.runs.nameOfThePersonToAskOptional') } }
        }
      }

// On a request handed to it: saying it couldn't do it, and why ("sem acesso ao PostHog"). Whoever asked hears
// it didn't get done, and the line under the request says so, instead of a "done" that delivered nothing.
export const CANT_DO: ToolDef = {
  name: 'cant_do',
  get description() {
    return L('core.runs.saysYouCouldntDoTheRequest')
  },
  get inputSchema() {
    return { type: 'object' as const, properties: { reason: { type: 'string', maxLength: 160, description: L('core.runs.whyInAFewPlainWords') } }, required: ['reason'] }
  }
}

// What the agent proposes as the work that comes after this reply: a card with a box per step, all
// clear, so nobody has to go hunting for the follow-up inside the text and nothing goes ahead
// unless the person ticks it.
export const NEXT_STEPS: ToolDef = {
  name: 'next_steps',
  get description() {
    return L('core.runs.putsWhatYouProposeAsTheNext', { maxSteps: MAX_STEPS })
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        steps: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_STEPS,
          items: {
            type: 'object',
            properties: {
              label: { type: 'string', maxLength: MAX_LABEL_LENGTH, description: L('core.runs.shortTheStepAsItShowsOnThe') },
              description: { type: 'string', maxLength: MAX_DESCRIPTION_LENGTH, description: L('core.runs.optionalWhatThatStepDoes') }
            },
            required: ['label']
          }
        },
        question: { type: 'string', maxLength: MAX_QUESTION_LENGTH, description: L('core.runs.optionalTheCardsTitleWithout') }
      },
      required: ['steps']
    }
  }
}

// A DM's person saying the agent may ask someone else ("sim", "pode", "yes"); anything else is a no.
const YES = /^\s*(sim|s|pode( sim)?|ok(ay)?|claro|autorizo|yes|y|sure|go ahead)\b/i

// What the card sent for one decision, as kept: only what that kind of decision takes, options that
// exist, text cut short. Anything else (not an answer at all): undefined.
const ANSWER_TEXT_MAX = 10_000
function cleanAnswer(question: Decision, raw: Answer): Answer | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  // A next-steps card has no Skip: that would wake the agent to say nothing. Cancel closes it quietly.
  if (raw.skipped === true) return isNextSteps(question) ? undefined : { skipped: true }
  const str = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, ANSWER_TEXT_MAX) : '')
  if (question.kind === 'text') {
    const text = str(raw.text)
    return text ? { text } : undefined
  }
  const count = question.options?.length ?? 0
  const chosen = Array.isArray(raw.chosen) ? [...new Set(raw.chosen)] : []
  if (chosen.some((i) => !Number.isInteger(i) || i < 0 || i >= count) || (question.kind === 'single' && chosen.length > 1)) return undefined
  const other = str(raw.other)
  if (!chosen.length && !other) return undefined
  return { ...(chosen.length ? { chosen: chosen.sort((a, b) => a - b) } : {}), ...(other ? { other } : {}) }
}

// How long a question to someone else waits before the requester is told (settings may say otherwise).
export const QUESTION_DEADLINE_HOURS = 4

export interface RunnerDeps {
  // The web, where the harness has none of its own: a search and a page read on an endpoint, the page read on
  // Antigravity (src/core/web-tools.ts).
  web?: { search: (query: string, count: number) => Promise<WebResult[]>; read: (url: string) => Promise<string> }
  db: Db
  engines: Record<EngineId, Engine>
  settings: () => Promise<Settings> // resolves once engine detection is done
  emit: (e: CoreEvent) => void
  workDir: string // per-agent empty directories live here
  dataDir?: string // the app's data: images I attach are kept in its artifact store; without it, they're dropped
  machine?: Machine // which computers an agent can ask for on a card (src/core/tuca-help.ts)
  gateway?: Gateway // without it, agents get no tools at all
  connectors?: Connectors
  memory?: Memories // without it, agents get no memory and see the last HISTORY_LIMIT messages
  computers?: Pick<Computers, 'call'> & Partial<Pick<Computers, 'mac' | 'unavailable'>> // without it, no agent has a computer
  vault?: Pick<Vault, 'usable' | 'pick' | 'open' | 'openedFor' | 'mask' | 'maskAll' | 'warm' | 'loginSites'> // the Cofre's keys, for bash and start_service, and its logins (src/core/vault.ts)
  traceText?: (reply: Pick<Message, 'conversationId' | 'at'>) => boolean // Settings › Traces: whether this reply's text goes with its trace
  turnEnded?: (t: TurnReport) => void // each reply that ended, for the usage data (src/core/usage-telemetry.ts): numbers only
  workEnded?: (job: Pick<Job, 'id' | 'createdAt'>) => void // a piece of work came to rest: done, stopped or failed (for the same data)
  browser?: Pick<Browser, 'call' | 'approved'> & Partial<Pick<Browser, 'loginSites' | 'allowCaptcha'>> // without it, no agent has a browser
  apps?: Pick<DesktopApps, 'call' | 'approved'> // without it, no agent uses the person's apps
  whatsapp?: Pick<WhatsApp, 'has' | 'tools' | 'call' | 'approved' | 'always' | 'what'> // without it, no agent has WhatsApp
  routines?: Pick<Routines, 'schedule' | 'cancel' | 'forAgent'> // without it, agents can't schedule
  notify?: (title: string, body: string, conversationId?: string, kind?: 'approval' | 'question' | 'done', threadId?: string, to?: string[], messageId?: string) => void // threadId: a click opens that thread too; to: the people it's for (unset: everyone who sees the conversation); messageId: the message a click goes to
  // The classifier that picks who replies, when one is chosen in Settings › Classifiers. `key` and
  // `target` are asked per job: a job with no classifier is off.
  jev?: { key(job?: ClassifierJob): Promise<string | undefined>; target?(job?: ClassifierJob): ClassifierConfig | undefined; fetch?: typeof fetch }
  onBusy?: (busy: boolean) => void // some reply is running (the Mac shouldn't sleep) or none is
  onQuota?: (q: Quota, accountId?: string) => void // the subscription's windows, as the CLI reports them; accountId: the added login it ran on, unset: the usual one
  skills?: Pick<Skills, 'forAgent' | 'read' | 'propose'> // without it, agents have no skills
  models?: () => { id: string; label: string }[] // what the Tuca may propose; without it, the plans' listed models
  applyNow?: (messageId: string, personId: string) => void // a Tuca reply ended: what it proposed inside the app is applied for that person (Settings.tucaApplyNow); without it, everything stays a card
  wiki?: Pick<Wiki, 'indexText' | 'search' | 'page' | 'count' | 'kinds' | 'view' | 'heldTitles' | 'outOfReach'> // without it, agents have no wiki
  docs?: Docs // Documentos, for the agents' document tools; without it, agents have none
  ownDone?: (waiting: ReachWaiting[], done: Approval) => void // a yes to something nobody asked for went through (src/core/stale.ts)
  wikiCurator?: { afterReply(conversationId: string): void } // reads the conversation after a reply, to keep what lasts
  mayAsk?: (person: Person) => boolean // an agent may write to them first now (src/core/reach.ts): their hours, and their choice
  backgroundGraceMs?: number // tests: how long a command left running is waited for at first (BACKGROUND_GRACE_MS)
  timers?: { wait(ms: number, signal?: AbortSignal): Promise<void>; now(): number } // how the app waits on a pending result; tests pass a fake clock
  feedbackOn?: () => boolean // feedback to the people who make Tucano can be sent from here (core/feedback.ts); without it, the Tuca can't write one
}

// What the runner needs from the connector manager.
export interface Connectors {
  list(): Connector[]
  // `person`: the call runs on that person's own account (a connector each person connects for themselves).
  call(id: string, name: string, args: Record<string, unknown>, opts?: { timeoutMs?: number; person?: string }): Promise<CallToolResult>
  // A person's own account on such a connector: how its connection is, or nothing when they connected none.
  accountStatus?(id: string, personId: string): { status: Connector['status']; error?: string } | undefined
  // Told each time a person's own account connects: what waited on it (request_account) goes on then.
  onAccount?(listener: (connectorId: string, personId: string) => void): void
}

// A connection whose tools an agent may count on. Dropped for a moment, they stay: the next call connects again.
// An error that needs the person (a refused token, a sign-in to finish) takes them away.
const connectionUp = (status: Connector['status']): boolean => status === 'connected' || status === 'disconnected' || status === 'connecting'

// `account`: the person whose own account the tool runs on, when the connector is each person's.
type Exposed = { connector: Connector; tool: ConnectorTool & { inputSchema: Record<string, unknown> }; account?: string }

// Tool names the CLI sees: "<connector>__<tool>", unique per turn.
function exposedName(connector: Connector, tool: string, taken: Set<string>): string {
  const slug = connector.name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 16) || 'conector'
  let name = `${slug}__${tool}`.slice(0, 48)
  for (let i = 2; taken.has(name); i++) name = `${slug}${i}__${tool}`.slice(0, 48)
  taken.add(name)
  return name
}

// A GitHub connector this agent has access to (the first, if there are several): its grant, the
// tools it publishes with (a branch, files, a PR) by the names this turn exposes, and what a rule
// makes ask first or turns off. A tool turned off by a rule isn't exposed, so it shows only as "off".
const IS_GITHUB = /github/i
const MAKES = /^create_?(a_)?branch$|^create_or_update_file$/i // GitHub's MCP; push and PR tools go by their kind
const publishes = (name: string): boolean => MAKES.test(name) || toolActions(name).some((k) => k === 'push' || k === 'pr' || k === 'commit')
export function githubAccess(connectors: Connector[], agent: Pick<Agent, 'grants'>, exposed: Map<string, Exposed>, policy: Policy): GitHubAccess | undefined {
  const c = connectors.find((x) => (IS_GITHUB.test(x.url ?? '') || IS_GITHUB.test(x.name)) && (agent.grants[x.id] === 'read' || agent.grants[x.id] === 'read_write'))
  if (!c) return undefined
  const tools = [...exposed].filter(([, e]) => e.connector.id === c.id && e.tool.cls !== 'read' && publishes(e.tool.name) && !toolActions(e.tool.name).some((k) => k === 'merge' || k === 'delete')).map(([name]) => name)
  const kinds: ActionKind[] = ['push', 'pr']
  return { connector: c.name, level: agent.grants[c.id] as 'read' | 'read_write', tools, ask: kinds.filter((k) => actionMode(k, policy) === 'ask'), off: kinds.filter((k) => actionMode(k, policy) === 'off') }
}

// "2,4 mi", "850 mil"
const tokenCount = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString(locale(), { maximumFractionDigits: 1 })} ${L('core.runs.m')}` : `${Math.round(n / 1000).toLocaleString(locale())}${L('core.runs.k')}`

// What an engine needs to go on with a session after a restart; failing to say only costs that.
const savedState = (engine: Engine, sessionId: string): unknown => {
  try {
    return engine.saved?.(sessionId)
  } catch (e) {
    console.error('[sessions] saved', e)
    return undefined
  }
}

// A tool's result with each text passed through `f` (the Cofre's masking): images and the rest as they are.
export function maskResult(r: CallToolResult, f: (text: string) => string): CallToolResult {
  return { ...r, content: r.content.map((c) => (c.type === 'text' ? { ...c, text: f(c.text) } : c)) }
}

export function resultText(r: CallToolResult): string {
  const text = r.isError ? errorReason(r) : contentText(r)
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length <= MAX_RESULT_BYTES) return text
  // Cut on a whole character: a split one decodes as U+FFFD at the end.
  const kept = bytes.subarray(0, MAX_RESULT_BYTES).toString('utf8').replace(/�+$/, '')
  // How much was left out, so the agent narrows the question instead of paging through the rest.
  const kb = (n: number): string => `${Math.round(n / 1000).toLocaleString(locale())} KB`
  const lines = (s: string): number => s.split('\n').length
  const shown = Math.max(1, Math.round((MAX_RESULT_BYTES / bytes.length) * 100))
  return `${kept}\n${L('core.runs.resultCutKbOfKb2CameThrough', { kb: kb(MAX_RESULT_BYTES), kb2: kb(bytes.length), shown, lines: lines(kept), lines2: lines(text) })}`
}

// Text is clipped; images go through (screenshots, charts), a few at most.
const clip = (r: CallToolResult): CallToolResult => {
  const images = r.content.filter((c) => c.type === 'image').slice(0, 3)
  const rest = images.length ? { ...r, content: r.content.filter((c) => c.type !== 'image') } : r
  return { ...r, content: [...images, { type: 'text', text: resultText(rest) }] }
}

// What started a routine run, when it wasn't the clock (spec §17).
export interface RoutineEvent extends EventBody {
  source: string // "Linear · list_issues", "chamada local"
  title: string // the new item, in a line
}

// The reply's tools, each call a span of its trace.
const tracedTools = (session: Session, reply: ReplyTrace, where: { sessionId: string; conversationId: string }): Session => ({
  ...session,
  call: async (name, args, id) => {
    const tool = reply.tool(name)
    try {
      const r = await inReplyTool(where, () => session.call(name, args, id))
      tool.end({ ok: !r.isError })
      return r
    } catch (e) {
      tool.end({ ok: false })
      throw e
    }
  }
})

// msg is the live reply: a decision taken mid-run must land on it, or the run's last save overwrites it.
// `trigger`: the message this reply answers (a routed one): what people wrote after it, while it
// waited its turn, isn't what it answers (another reply is, or it was merged in, see `waiting`).
// `replyTo`: the message a person wrote that this reply answers (a mention's, a DM's), kept on its run.
// `routineAsk`: on a routine's run, the message the routine posted (the reply keeps it, so the conversation shows them together).
// `askedIn`: the agent's reply that handed this one the turn or called it in, for its trace's link.
// What a reply that ended is, in numbers, for the usage data: never what it said or whose it was beyond
// the person who asked (an internal id that stays in the core).
export interface TurnReport {
  agentId: string // which agent answered: to know its first reply, never sent
  engine: EngineId
  model: string // the model id it ran on (the agent's, or the reserve's)
  effort?: string
  origin: 'person' | 'routine' | 'agent' | 'webhook' | 'other'
  person?: string // who asked, when a person did
  status: RunStatus
  error?: unknown // what it failed on, to say what kind of error it was (never sent as it is)
  reason?: string // why it was stopped by the app (a loop, a stall, a limit)
  durationMs: number
  firstOutputMs?: number
  queueMs?: number
  startMs?: number
  inputTokens?: number
  outputTokens?: number
  cacheReadTokens?: number
  toolCalls: number
  compacted: boolean
  helpers: boolean // the harness opened helpers of its own for it (Claude Code's subagents)
}

// Filled in as the reply goes: when its harness started and first said something, whether its history was summed up.
type TurnStats = { engine: EngineId; model: string; runAt?: number; firstEventAt?: number; firstTextAt?: number; compacted: boolean; helpers: boolean; webCalls: number; reason?: string; error?: unknown }

// Studying to be a specialist: held back from every reply but the study's own.
const studying = (a: Agent): boolean => a.specialty?.state === 'studying'

// The notification of a reply that ended: with a result card, it says what is ready (or what stopped halfway).
const doneTitle = (agent: Agent, msg: Message | undefined): string => {
  const r = msg?.run?.result
  if (!r) return L('core.runs.nameIsDone', { name: agent.name })
  const title = lowerFirst(r.title)
  return r.state === 'stopped' ? L('core.runs.nameStoppedHalfway', { name: agent.name, title }) : L('core.runs.nameFinishedTitle', { name: agent.name, title })
}

// emptyRetried: this reply already goes on from one that ended without writing anything (see `continue`).
type ReplyOpts = { background?: string[]; lane?: string; routineCurrent?: () => boolean; study?: boolean; webhook?: boolean; askedIn?: string; depth: number; job?: string; autoContinued?: number; existing?: Message; again?: boolean; task?: string; work?: string; routine?: boolean; routineAsk?: string; continues?: string; threadId?: string; trigger?: string; replyTo?: string; for?: string[]; own?: boolean; bring?: Bring; outside?: boolean; whatsapp?: string; handed?: string; emptyRetried?: boolean; rev?: number } // again: it tries by itself after a failure that passes; rev: what the message it answers was when this was asked for (revision); for: person id(s) it's for, read fresh when it starts (an answer back or follow-up); whatsapp: woken by messages of that WhatsApp conversation (chatKey)

// A turn nobody asked for (src/core/stale.ts): what the agent comes with goes on `reach`, and nothing of the turn is
// kept or shown until it has something to say (`speak`). `may`: asked right before that. `end`: how it ended, unsaid.
type Bring = { reach: Reach; may: () => boolean; id?: string; end?: 'quiet' | 'put-off' }

// What an agent may use in work nobody asked for (Run.own): what only looks, a question to the person, and what
// asks for a yes in its own card (a connector's changes, a WhatsApp send). Anything not named here isn't there: its
// computer, its browser, the person's apps, routines, other agents, other conversations.
const OWN_TOOLS = new Set<string>([ASK_USER.name, SEARCH_MEMORIES.name, SEARCH_THREADS.name, READ_THREAD.name, VIEW_IMAGE.name, READ_ATTACHMENT.name, READ_SKILL.name, SEARCH_WEB.name, READ_WEB_PAGE.name, ...WIKI_TOOL_NAMES, ...DOCS_TOOL_NAMES, ...WHATSAPP_TOOL_NAMES])
OWN_TOOLS.delete('docs_save')
OWN_TOOLS.delete('docs_move')

// What a person wrote into a reply that was already running (`send` with mode 'steer'): the agent
// reads it with its next tool result, and the reply's own chain carries it, in their words, from the
// moment it's given. It is not a message of theirs: nothing of it is posted, so a reply that ends
// before taking one leaves it in its chain, marked as not read (see `steerLeftovers`).
// `message`: a message the person wrote in the thread where this reply works (see `send`). That one is
// posted, and if the reply ends before reading it, it gets a reply of its own.
type SteerNote = { id: string; who: string; by: string; text: string; message?: string } // `by`: the person's id
// A reply waiting for its agent to finish there. Only a send the person marked as queued waits, and
// what goes on with a reply the person is already reading (an approval's outcome, a question's
// refusal, a browser hand-back): a message of theirs, a routine, a retry and a reply going on past
// its budget start their own reply, beside whatever runs there.
type Parked = { agent: Agent; conv: Conversation; opts: ReplyOpts; urgent: boolean; done: ((m: Message | undefined) => void)[] }
// "Try with instructions": what the person wrote goes into the prompt as a direction for the new
// attempt, and the model is told it outranks the course of what was asked before.
const RETRY_NOTE = (): string =>
  L('core.runs.whenAskingYouToTryAgainThe')
type Control = {
  ctl: AbortController
  msg: Message
  reason?: 'stopped' | 'limit' | 'budget' | 'loop' | 'errors' | 'stall' | 'computer' | 'sleeping'
  cut?: string[] // the calls under way when the person stopped it, in words
  shown?: string[] // the files under this reply, as it goes (its artifactIds)
  steer?: SteerNote[] // what the person wrote while this reply ran, handed over at the next tool call
  flush?: () => void // the reply's streamed text, sent before a full message of it: the window's order (`execute`)
}

// A routed reply's transcript: what came before its message, the replies since to what was before
// it (what was already said, its own earlier one too), its message, and then what the other agents
// called before it on that same message answered (they go one after another: each reads the one before).
export function routedHistory(db: Pick<Db, 'message'>, windowed: Message[], anchor: Message, self: string): Message[] {
  const answers = (m: Message): boolean => m.author.kind === 'agent' && m.run?.replyTo === anchor.id // to that same message, even if made in the same instant
  const before = windowed.filter((m) => m.at <= anchor.at && m.id !== anchor.id && m.id !== self && !answers(m))
  const earlier = (m: Message): boolean => {
    const to = m.run?.replyTo ? db.message(m.run.replyTo) : undefined
    return !!to && to.id !== anchor.id && to.at <= anchor.at
  }
  const since = windowed.filter((m) => m.at > anchor.at && m.id !== self && m.author.kind === 'agent' && earlier(m))
  const alongside = windowed.filter((m) => m.id !== self && answers(m) && m.run?.status !== 'working')
  return [...before, ...since, anchor, ...alongside]
}

// The turn passed on by another agent's reply, out of a thread: what is of the same work comes last, its last word the
// one to go on from. With something else asked meanwhile, "the last message" was that, and the script of one video was
// written for another.
export function passedHistory(windowed: Message[], job: string): Message[] {
  const root = windowed.find((m) => m.id === job)
  if (!root) return windowed
  const own = (m: Message): boolean => m.id === job || m.run?.job === job
  return [...windowed.filter((m) => !own(m)), ...windowed.filter(own)]
}

// What a reply did, for the model that goes on from it or tries it again.
const stepList = (steps: Step[]): string =>
  steps
    .slice(-40)
    .map((s) => ({ s, said: [...new Set([s.detail, s.input])].filter(Boolean).join(' · ').replace(/\s+/g, ' ').slice(0, 200) }))
    .map(({ s, said }) => `- ${s.label}${said ? `: ${said}` : ''}${s.status === 'error' ? L('core.runs.failed') : s.status === 'running' ? L('core.runs.itWasUnderWayWhenItStopped') : ''}`)
    .join('\n')

// A reply whose card the person answers with a click: a question, an approval, next steps, what could come next.
const answeredByClick = (run: Run | undefined): boolean =>
  run?.status === 'waiting_input' || run?.status === 'waiting_approval' || hasOpenSteps(run) || !!run?.result?.actions?.length

// Why a reply left one model or account for another, for its step.
const goingOn = (why: ModelOut, from: string, to: string): string =>
  why === 'quota' ? L('core.runs.fromIsOutOfQuotaForNowGoing', { from, to }) : why === 'signed_out' ? L('core.runs.fromIsSignedOutGoing', { from, to }) : L('core.runs.fromIsntWorkingGoing', { from, to })

export class Runner {
  // `solo`: the agent of a reply that goes one at a time (Agent.oneAtATime), held back while another of its replies runs.
  private queue: { job: () => Promise<unknown>; urgent: boolean; solo?: string }[] = []
  private active = 0
  private soloRunning = new Set<string>() // agents that go one at a time, with a reply running now
  private routing = 0
  private spent = new Spent() // logins that ran out lately, by harness: see shared/primary-login
  private controllers = new Map<string, Control>()
  // "agentId:connectorId" → until when its next change goes without a card: the use an access "asking
  // before each use" was approved for (decide), so that yes isn't followed by a second card for the same thing.
  private passOnce = new Map<string, number>()
  private held = new Map<string, Promise<void>>() // by agent: its replies on an engine that keeps the MCP connection
  private paused = false // "Pausar tudo": nobody starts working until it's off
  private idleWaiters: (() => void)[] = []
  private sessions: Sessions
  private followups = new Followups()
  // Routed replies not started yet, by agent and place: a newer routing that picks the same agent
  // there moves the reply's trigger to its message instead of queueing a second reply. One whose
  // agent is still replying there starts when that reply ends (it reads what that reply said).
  private hushed = new Set<string>() // replies nobody asked for, by id, with nothing to say yet: not kept, not shown (Bring)
  private waiting = new Map<string, { trigger: string; rev: number; queued: boolean; start: () => void }>()
  // What came back from an agent's team while it was replying where it asked: told when that reply ends.
  private tells = new Map<string, () => void>()
  // What waits for the agent to finish there: a prompt the person marked as queued, and what goes on
  // with a reply the person is already reading there (an approval's outcome, a question's refusal, a
  // browser hand-back). In the order they came, off the queue (startReply).
  private parked = new Map<string, Parked[]>()
  private decidingApprovals = new Set<string>()
  // Replies running in each conversation, the prompts on their way to a reply there (the router picking,
  // a reply waiting for a free slot), and the prompts past the limit of replies at once, queued behind
  // them: the next one starts as soon as a slot frees there (see `runIn`, `settleIn`).
  private convRuns = new Map<string, number>()
  private convEnded = new Map<string, number>() // when a reply last ended there: a long one's message is dated when it started
  private convStarting = new Map<string, string[]>() // by the prompt's message id, once per reply it sets off
  private convWaiting = new Map<string, { job: () => Promise<unknown>; prompt: Message; cap: number }[]>()
  // Replies to a person's message on their way, from when they are asked for until they can be steered (`readied`).
  private readying = new Map<string, { conversationId: string; agentId: string; prompt: string }>()
  private readied: (() => void)[] = []
  // What the person said of a piece of work whose reply hasn't started, passed on by another reply: by its prompt.
  private passedOn = new Set<string>() // replies that passed on what they were told, by id
  private forStart = new Map<string, Omit<SteerNote, 'id'>[]>()
  // Jobs under way, by the message that set them off (src/core/jobs.ts): read from the database when not here.
  private jobs = new Map<string, Job>()
  // What a teammate delivered (or was asked) while a request was being worked on, for its next step: by request.
  private notes = new Map<string, { text: string; said?: string }[]>()
  // Kept sessions being compacted after their reply, by session key.
  private compacting = new Map<string, Promise<void>>()

  constructor(private deps: RunnerDeps) {
    this.sessions = new Sessions({
      exists: (id) => !!deps.db.message(id),
      // The token first: a failure letting the process or its file go must not keep it, nor the reply.
      forget: (s) => {
        deps.gateway?.release(s.token)
        for (const e of Object.values(deps.engines))
          try {
            e.release?.(s.id)
          } catch (err) {
            console.error('[sessions] release', err)
          }
      },
      store: { load: () => deps.db.keptSessions(), put: (s) => deps.db.putKeptSession(s), remove: (key) => deps.db.removeKeptSession(key) }
    })
    // The sessions of the app's last run that can still go on, before the clean below takes their files.
    this.sessions.restore((s) => {
      const engine = s.engine ? deps.engines[s.engine as EngineId] : undefined
      return !!engine?.sessions && !!engine.restore?.(s.id, s.state)
    })
    // Left by an earlier run of the app, under the usual login and each account's.
    this.cleanTranscripts()
    deps.connectors?.onAccount?.((connectorId, personId) => void this.accountConnected(connectorId, personId).catch((e) => console.error('[runner] accountConnected', e)))
    setInterval(() => this.sessions.sweep(), 10 * 60_000).unref()
  }

  // What the engines keep outside the app's folder (Claude Code's transcripts, in ~/.claude) for
  // agents here, but not of a session still kept.
  cleanTranscripts(): void {
    const accounts = this.deps.dataDir ? join(this.deps.dataDir, 'accounts') : undefined
    let accountDirs: string[] = []
    try {
      if (accounts) accountDirs = readdirSync(accounts).map((d) => join(accounts, d))
    } catch {
      // no accounts
    }
    for (const e of Object.values(this.deps.engines)) e.clean?.(this.deps.workDir, accountDirs)
  }

  // The sessions let go are gone from disk: their processes exited and their files went after.
  async settled(): Promise<void> {
    await Promise.all(Object.values(this.deps.engines).map((e) => e.settle?.()))
  }

  // For good (the workspace is being deleted): what's queued is dropped, what's running stops,
  // and the kept sessions go, with their transcripts.
  stopAll(): void {
    this.paused = true
    this.backgrounds.close()
    this.queue.length = 0
    this.followups = new Followups() // the places the dropped queue held, and what was noted for later
    for (const line of this.parked.values()) for (const p of line) p.done.forEach((d) => d(undefined))
    this.parked.clear()
    for (const c of this.controllers.values()) {
      c.reason = 'stopped'
      c.ctl.abort()
    }
    this.sessions.dropWhere(() => true)
    this.checkIdle()
  }

  // An archived agent's sessions, or a deleted conversation's, go now: their process and the
  // transcript Claude Code keeps on disk.
  forgetSessions(of: { agentId?: string; conversationId?: string }): void {
    this.sessions.dropWhere((key) => {
      const [agent, conversation] = key.split(':')
      return (of.agentId !== undefined && agent === of.agentId) || (of.conversationId !== undefined && conversation === of.conversationId)
    })
    // An agent that goes: the URL its engine's daemon kept (Hermes) stops answering.
    if (of.agentId !== undefined) this.deps.gateway?.agentForget(of.agentId)
  }

  // An engine whose daemon keeps the MCP connection (Hermes) has one URL and one home per agent, so
  // that agent's replies on it go one at a time: two at once would share a session and rewrite each
  // other's instructions. Resolves when it's this reply's turn, with what lets the next one go.
  private async holdAgent(agentId: string): Promise<() => void> {
    const before = this.held.get(agentId) ?? Promise.resolve()
    let release!: () => void
    const mine = new Promise<void>((resolve) => (release = resolve))
    const chain = before.then(() => mine)
    this.held.set(agentId, chain)
    await before
    return () => {
      release()
      if (this.held.get(agentId) === chain) this.held.delete(agentId)
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused
    if (!paused) this.pump() // resumed: any queued work that was blocked can go on
    if (!paused) void this.resumePending() // and what the app cut when it closed
  }

  // The person is writing here. What will answer gets its Claude Code started now, so the reply
  // doesn't wait the second that takes: in a DM (or a channel of one agent), the agent's kept
  // session, if its process closed; in a channel of several, the router. A first reply has no
  // session to start yet, and a mention or a pending question skips the router: then the
  // process started waits a couple of minutes and goes.
  // `opened`: the person only opened the conversation, most often to read it. Nothing starts for that: each
  // process is time and memory for a message that may not come, and past the few that wait it closes the one
  // of a conversation in use. The first thing written starts it. Except under a card that a click answers:
  // no key comes before that, so its session (never the router) starts while the person reads.
  async typing(conversationId: string, threadId?: string, opened = false): Promise<void> {
    const { db, engines } = this.deps
    const conv = db.conversation(conversationId)
    if (!conv || this.paused) return
    if (opened && !answeredByClick(db.recentMessages(conv.id, 1, threadId ?? null)[0]?.run)) return
    const members = this.members(conv)
    const settings = await this.deps.settings()
    const ready = (engine: EngineId): boolean => !!settings.engines[engine]?.installed && !!settings.engines[engine]?.loggedIn
    // With more than one person, outside a thread a group's message calls no one unless it names someone:
    // nothing to have ready. In a thread, whoever answered there is still the likeliest to be called.
    if (conv.kind === 'channel' && !threadId && db.severalPeople()) return
    if (conv.kind === 'dm' || members.length === 1) {
      const agent = members[0]
      // A message outside threads in a conversation that answers in them opens a new thread: nothing is kept there yet.
      if (!agent || (conv.threads && !threadId)) return
      const engine = modelInfo(agent.modelId)?.engine ?? 'claude'
      const id = this.sessions.idOf(replyKey(agent.id, conv.id, threadId))
      if (id && ready(engine)) engines[engine].rewarm?.(id)
      return
    }
    if (members.length < 2) return
    // In a channel, whoever answered last here is the likeliest to answer again: its session too.
    const lastAgent = db
      .recentMessages(conv.id, 20, conv.threads ? (threadId ?? null) : undefined)
      .reverse()
      .flatMap(({ author }) => (author.kind === 'agent' ? members.filter((a) => a.id === author.id) : []))[0]
    if (lastAgent) {
      const engine = modelInfo(lastAgent.modelId)?.engine ?? 'claude'
      const id = this.sessions.idOf(replyKey(lastAgent.id, conv.id, threadId))
      if (id && ready(engine)) engines[engine].rewarm?.(id)
    }
    if (opened || settings.routerModel === JEV_MODEL || classifierFor(settings, 'routing')) return
    const model = usable(modelInfo(settings.routerModel)) ?? modelInfo('haiku')!
    if (!ready(model.engine)) return
    const cwd = join(this.deps.workDir, '_router')
    mkdirSync(cwd, { recursive: true })
    engines[model.engine].warm?.(routerTurn(model.id, cwd))
  }

  // Saves the human message and decides who answers it: mentioned agents
  // first, then whoever asked a pending question, then the DM agent or the
  // only agent in the channel, and otherwise the router. The answers, and
  // everything else it sets off, go in its thread (`threadId`, or its own when
  // the conversation answers in threads) or else in the conversation.
  // `by`: the person writing (the Tucano's owner when left out: the phone, older callers).
  // `answers`: the question this answers, from the inbox or the decisions card (its asker answers,
  // wherever the person writes from). The caller checked that they may answer it.
  // `id`: the message's, chosen by the caller (src/core/mcp.ts waits on its replies); `via`: a harness sent it over MCP.
  async send(conversationId: string, text: string, images: ImageUpload[] = [], threadId?: string, by?: string, opts: { answers?: string; files?: FileUpload[]; id?: string; via?: string; mode?: 'steer'; steerTo?: string; again?: { id: string; before: string }; screen?: ScreenContext } = {}): Promise<void> {
    const { db, emit } = this.deps
    const conv = db.conversation(conversationId)
    // "/objetivo …" from before: every message now runs until it's done, so it reads as the message itself.
    const typed = withoutGoal(text.trim())
    const pictures = this.deps.dataDir ? images.filter((i) => IMAGE_MIMES.includes(i.mime)).slice(0, MAX_IMAGES_PER_MESSAGE) : []
    const docs = this.deps.dataDir ? (opts.files ?? []).filter((f) => typeof f?.name === 'string' && typeof f.data === 'string' && f.data.length > 0).slice(0, MAX_FILES_PER_MESSAGE) : []
    if (!conv) return
    // They came to talk: what an agent was about to come with here waits for another time.
    for (const c of this.controllers.values()) {
      if (!this.hushed.has(c.msg.id) || c.msg.conversationId !== conv.id || c.reason) continue
      c.reason = 'stopped'
      c.ctl.abort()
    }
    const writer = (by ? db.person(by) : undefined) ?? db.owner()
    // Threads are one level deep: replying to a reply goes in its thread. A root that isn't
    // in this conversation (or is gone) doesn't make one: the message goes to the conversation.
    const root = threadId ? db.message(threadId) : undefined
    const thread = root?.conversationId === conv.id ? (root.threadId ?? root.id) : undefined
    // A question an agent left waiting is answered by my next message in its thread. What I
    // write outside threads stays outside: it only answers a question that is outside too.
    // A question to someone answers only with their message (or an admin's, or whoever covers
    // for them; past its deadline, the requester's). One waiting on a DM's yes takes a yes or a no.
    const named = opts.answers ? db.message(opts.answers) : undefined
    // `again`: a message of theirs already here, edited (index.ts, editMessage): it calls whoever its new words
    // call, as when it was sent, and nothing is posted. It answers no question: that was done the first time.
    const edited = opts.again ? db.message(opts.again.id) : undefined
    if (opts.again && !edited) return
    let asked = edited ? undefined : opts.answers ? (named?.conversationId === conv.id ? named : undefined) : this.pendingQuestion(conv.id, thread)
    // With more than one person here, a group's agents do something only when called with @ (decisions
    // 21, 22 and 24 of the team mode): no router, nothing told to whoever waits, and an answer to an
    // agent's question names it too, unless it comes from its card. Their answers go in the thread of
    // the message that called them. A DM is still its agent's; alone, nothing of this applies.
    const team = conv.kind === 'channel' && db.severalPeople()
    if (team && !opts.answers && asked?.author.kind === 'agent') {
      const askerId = asked.author.id
      if (!mentioned(typed, conv.pair ? this.pairAgents(conv) : this.members(conv)).some((a) => a.id === askerId)) asked = undefined
    }
    // An open next-steps card is answered only from the card (`named`): what's written in the field is a new message.
    if (asked?.run?.status !== 'waiting_input' && !hasOpenSteps(asked?.run)) asked = undefined
    const q = asked ? db.question(asked.id) : undefined
    let confirmed: boolean | undefined
    if (q && !named) {
      if (q.state === 'open' && q.confirm === 'pending') {
        if (writer.id === q.requestedBy) confirmed = YES.test(typed)
        asked = undefined
      } else if (q.state === 'open' && !new People(db).canAnswer(writer, q)) asked = undefined
    }
    // The decisions answered on the card go first, whether they're sent from it or with a reply
    // written in the field. Only by whoever answers the question: anyone else's message is just theirs.
    const fromCard = asked ? formatAnswers(questionsOf(asked.run), asked.run?.answers) : ''
    const body = [fromCard, typed].filter(Boolean).join('\n\n')
    if (!body && pictures.length === 0 && docs.length === 0) return

    // A steer is not a prompt. It is the person's direction for the reply running in this very place
    // (its own thread, never another one's), and only that reply carries it: handed over at its next
    // tool call, and drawn in its own chain, in their words. It comes from that reply's own pill
    // (Conversation.tsx), never from the message field, which writes to the conversation. So it is taken here,
    // before any message of mine exists: nothing of a steer ever shows up in the channel or the DM as
    // something to answer. With no reply running there — or with a picture or a file, which a tool
    // result can't carry — there is nothing to steer, and the text goes on as a prompt like any other.
    if (opts.mode === 'steer' && typed && !asked && pictures.length === 0 && docs.length === 0 && this.steerIn(conv.id, thread, { who: writer.name, by: writer.id, text: typed }, opts.steerTo)) {
      const steered = opts.steerTo ? db.message(opts.steerTo)?.author : undefined
      const agent = steered?.kind === 'agent' ? db.agent(steered.id) : undefined
      if (agent) this.tellColleagues(conv, thread, writer, [agent], typed)
      return
    }

    const mine: Message = edited ?? { id: opts.id ?? randomUUID(), conversationId, author: { kind: 'person', id: writer.id }, text: body, at: Date.now(), ...(thread ? { threadId: thread } : {}), ...(opts.via ? { via: opts.via } : {}), ...(opts.screen ? { screen: opts.screen } : {}) }
    // An answer goes in the thread of what it answers. A message of mine outside one opens it
    // only where the conversation answers in threads; elsewhere the answers follow in the conversation.
    // With more than one person a call opens its thread too, but an answer to a question asked outside one
    // (a routine's, say) goes on where it was asked.
    // A conversation between two people stays a chat: its agent answers below, as before.
    const replyIn = thread ?? (conv.threads || (team && !conv.pair && !asked) ? mine.id : undefined)
    for (const img of pictures) this.keepImage(mine, img)
    const reading = docs.map((f) => this.keepFile(mine, f))
    if (!edited) {
      db.saveMessage(mine)
      emit({ type: 'message', message: mine })
    }
    const rev = this.revision(mine.id)
    const calledPeople = this.callPeople(conv, mine, writer.name, writer.id, typed, opts.again?.before) // what they wrote: an option's label never calls anyone
    if (confirmed !== undefined && q) return this.confirm(q.id, confirmed, writer)

    // A conversation between two people has no agents of its own: either of them calls one in with @, among
    // the ones both may ask. What they write to each other is told to the other, as a message is.
    const members = conv.pair ? this.pairAgents(conv) : this.members(conv)
    if (conv.pair && !calledPeople.length) {
      const other = conv.people?.find((p) => p.id !== writer.id && db.person(p.id))
      if (other) this.deps.notify?.(writer.name, snip(typed, 140), conv.id, undefined, thread, [other.id])
    }
    const may = agentsFor(db, writer, members) // a restricted member never calls an agent they can't see, by name or through the router
    let responders = mentioned(typed, may).slice(0, MAX_MENTIONS) // what I wrote: an option's label never calls anyone

    // Answered for the person it was asked (by an admin, whoever covers for them, the requester past
    // the deadline): the agent is told so in so many words.
    let onBehalf: { agent: string; task: string } | undefined
    // The Tuca's card asking leave to do something himself (src/core/tuca-leave.ts): what was picked is kept
    // as the person's before he gets the turn, so his next reply already has what it lets him use.
    // Nothing here waits (no await): the question is marked answered right below, in the same breath, so a
    // card sent twice is answered once. What he is told about it is put into words after that.
    let granted: { agent: string; ask: LeaveAsk; choice: LeaveChoice; person: string; suggest?: number } | undefined
    const ticked = asked?.run?.copies?.filter((_, i) => asked!.run!.answers?.[0]?.chosen?.includes(i)) ?? []
    const thrown = ticked.length && asked?.author.kind === 'agent' ? { agent: asked.author.id, at: asked.at } : undefined
    const leaveAsk = asked?.run?.leave
    if (asked && asked.author.kind === 'agent' && leaveAsk && !leaveAsk.state) {
      const choice = leaveChoice(asked.run?.answers, typed, !!leaveAsk.instead)
      if (choice) {
        const person = dmOwner(conv, db.ownerId()) ?? writer.id
        // A connector only if whose leave it is may still give one (asked as an admin, answered as a member: no).
        const [ask] = forRole([leaveAsk], isAdmin(db.person(person) ?? writer))
        let suggest: number | undefined
        if (choice === 'once' || choice === 'always') {
          const made = newLeave(ask!, person, choice, conv.id)
          const all = [...db.tucaLeaves(person), made]
          // In a colleague's place there is no one to suggest: someone on the team already does that.
          if (!ask!.instead && shouldSuggest(all, ask!.kind)) suggest = timesDone(all, ask!.kind)
          db.saveTucaLeave({ ...made, ...(suggest ? { suggested: true as const } : {}) })
          emit({ type: 'leaves' })
        }
        asked.run = { ...asked.run!, leave: { ...leaveAsk, state: choice } }
        granted = { agent: asked.author.id, ask: ask!, choice, person, ...(suggest ? { suggest } : {}) }
      }
    }
    if (asked) {
      if (q?.state === 'open') {
        db.saveQuestion({ ...q, state: 'answered', answeredBy: writer.id, answeredAt: Date.now() })
        emit({ type: 'inbox' })
      }
      // The message keeps the answers for the agent; the card, which shows them, says which one it is (and
      // what it had beyond them), so the conversation shows them once. With images, it shows whole.
      const link = fromCard && pictures.length === 0 && docs.length === 0 ? { answerMessage: mine.id, ...(typed ? { answerTyped: typed } : {}) } : {}
      const { stepsOpen, ...askedRun } = asked.run!
      this.update(asked, { run: { ...askedRun, status: 'done', ...(q || stepsOpen ? { answeredBy: writer.id } : {}), ...(typed ? { answeredInText: true as const } : {}), ...link } })
      // A question on handed work that a person answered right there: whoever asked for the work has nothing left to answer.
      const handed = asked.run?.handed ? db.delegation(asked.run.handed) : asked.threadId ? db.delegationAt(asked.threadId) : undefined
      if (handed?.asking === asked.id) {
        this.keep({ ...handed, asking: undefined, askingTold: false })
        if (handed.askingTold) this.closeRelay(handed, asked)
      }
      const asker = may.find((a) => asked.author.kind === 'agent' && a.id === asked.author.id)
      if (asker && responders.length === 0) responders = [asker]
      const target = q && q.askedTo !== writer.id ? db.people({ removed: true }).find((p) => p.id === q.askedTo) : undefined
      if (asker && q && target)
        onBehalf = {
          agent: asker.id,
          task: L('core.runs.nameAdminAnsweredYourQuestion', { name: writer.name, role: writer.role, name2: target.name, text: q.text })
        }
    }

    // What the files say, before anyone answers (after the question is taken: nothing else waits here).
    if (reading.length) await Promise.all(reading)
    const thrownTask = thrown ? await this.discardTicked(ticked, thrown.at) : ''
    // What the Tuca is told of the leave just answered, by the name he calls that person.
    const allowed = granted
      ? { agent: granted.agent, task: leaveTask(granted.ask, granted.choice, { me: granted.person === db.ownerId() ? (await this.deps.settings()).workspaceName : (db.person(granted.person)?.name ?? writer.name), connectors: this.deps.connectors?.list() ?? [], ...(granted.suggest ? { suggest: granted.suggest } : {}) }) }
      : undefined

    // Between two people, a message that calls no agent is just theirs: no one answers, nothing is said about it.
    if (conv.pair && responders.length === 0) return
    // Written to a person (@Ana) and to no agent: it's for them, not the agents (below).
    const toPeople = calledPeople.length > 0 || (db.people().length > 1 && toPeopleOnly(typed, db.people({ removed: true }), db.agents()))
    // No agent called in a group with more than one person: it's the people's, and nothing is said about it.
    const quiet = team && responders.length === 0
    if (quiet && !toPeople) return
    // Written to an agent that is still studying (its DM, or its @): the person hears it answers once it's done.
    const away = conv.pair ? [] : conv.members.map((id) => db.agent(id)).filter((a): a is Agent => !!a && !a.archived && studying(a))
    const called = away.filter((a) => conv.kind === 'dm' || mentioned(typed, [a]).length > 0)
    if (called.length) {
      this.post(conv.id, replyIn, L('core.runs.nameIsStillStudying', { name: called.map((a) => a.name).join(', ') }))
      if (responders.length === 0) return
    }
    if (members.length === 0 && !quiet) {
      this.post(conv.id, replyIn, L('core.runs.noOneIsInThisChannelYetAdd'))
      return
    }
    if (this.paused && !quiet) {
      this.post(conv.id, replyIn, L('core.runs.agentsArePausedNoOneAnswers'))
      return
    }
    // Written to a person and to no agent: no router, no reply; a line says who heard about it. So with
    // one who left, or yourself: no one to tell.
    if (responders.length === 0 && toPeople && conv.kind !== 'dm') {
      const names = calledPeople.map((p) => `**${p.name}**`).join(L('core.runs.and'))
      // Someone who left, yourself, or a name two people share: whoever wrote it learns no one heard.
      this.post(conv.id, replyIn, names ? L('core.runs.letNamesKnow', { names }) : L('core.runs.noOneWasToldThereIsNoOne'))
      return
    }
    // In a request's thread, what a person writes is for whoever is doing it: the router doesn't pick
    // someone else there, and what they say becomes part of the work that goes back to whoever asked.
    const doing = responders.length === 0 && thread && !team ? db.delegationAt(thread) : undefined
    const doer = doing ? may.find((a) => a.id === doing.to) : undefined
    if (doer) responders = [doer]
    if (!asked && typed) this.tellColleagues(conv, thread, writer, responders.length ? responders : conv.kind === 'dm' ? may : [], typed)
    // Written in a thread where an agent it's for is working right now: it goes into that work, read at
    // the reply's next tool call, instead of a second reply of the same agent beside it that knows
    // nothing of what the first one is doing ("stop everything" answered by a new reply while the one
    // working went on). The message stays posted; if the reply ends before reading it, it gets its own.
    if (thread && !asked && pictures.length === 0 && docs.length === 0 && body) {
      if (responders.length) {
        this.waitingMark(mine.id) // on screen as any other on its way, and picked up again if the app closes now
        await this.rootPicked(conv.id, thread)
        this.clearWaiting(mine.id)
        if (rev !== this.revision(mine.id) || db.messageDeleted(mine)) return
      }
      const into = responders.filter((a) => {
        const running = this.runningReply(a.id, conv.id, thread)
        const reply = running ? this.controllers.get(running)?.msg : undefined
        if (!reply || !this.steerIn(conv.id, reply.threadId, { who: writer.name, by: writer.id, text: body, message: mine.id }, reply.id)) return false
        if (!reply.threadId) this.intoThread(reply, thread) // they are talking about it in there: what it says goes there too
        return true
      })
      if (into.length) {
        responders = responders.filter((a) => !into.includes(a))
        if (responders.length === 0) return
      }
    }
    // A prompt of the person's own starts its own reply beside whatever runs there, up to the replies
    // at once a conversation may have (Settings › Agents › Replies); past that it waits its turn.
    const cap = await this.repliesAtOnce()
    if (quiet) return
    if (responders.length === 0) {
      if (conv.kind === 'dm' || may.length === 1) responders = may
      else if (may.length > 1) {
        this.runIn(conv.id, () => this.routeAndRun(conv, may, replyIn, mine.id, true), mine, cap)
        return
      }
    }
    // No agent here this person may call: they hear so, never silence.
    if (responders.length === 0) {
      this.post(conv.id, replyIn, L('core.runs.youDontHaveAccessToThisAgent'))
      return
    }
    // An answer to a question asked on a job: the same job goes on (its brakes count from where they were).
    const jobOn = asked?.run?.job && this.jobOf(asked.run.job)?.state === 'running' ? asked.run.job : undefined
    // What the reply is told beyond the transcript: whose answer it was, and what a leave lets it do.
    const noteFor = (id: string): string | undefined => [onBehalf?.agent === id ? onBehalf.task : '', allowed?.agent === id ? allowed.task : '', thrown?.agent === id ? thrownTask : ''].filter(Boolean).join('\n\n') || undefined
    const reply = (agent: Agent, opts: Partial<ReplyOpts> = {}): Promise<Message | undefined> =>
      this.startReply(agent, conv, { depth: 1, threadId: replyIn, replyTo: mine.id, rev, ...(jobOn ? { job: jobOn } : {}), ...(asked?.run?.own ? { own: true } : {}), ...opts, ...(noteFor(agent.id) ? { task: noteFor(agent.id)! } : {}) }, // A queued prompt answers the message it was written for, never taking over an earlier one.
      { urgent: true, parallel: true })
    // Several called by name answer one after another, in the order written: each answers my message
    // and reads what the ones before it answered (routedHistory), like a routed message.
    const answer = (): Promise<unknown> => {
      if (responders.length === 1) return reply(responders[0]!)
      let before: Promise<unknown> | undefined
      for (const agent of responders) {
        const go = (): Promise<Message | undefined> => reply(agent, { trigger: mine.id })
        before = before ? before.then(go, go) : go()
      }
      return before ?? Promise.resolve()
    }
    this.runIn(conv.id, answer, mine, cap)
  }


  // A prompt that was waiting its turn when the app closed: its message is here, its reply never started
  // (db.ts, queuedMessages). Each one goes in the order I wrote them, after whatever runs there now.
  async resumeQueued(): Promise<void> {
    const { db } = this.deps
    if (this.paused) return // they keep their mark, and go at the next start
    const cap = await this.repliesAtOnce()
    for (const m of db.queuedMessages()) {
      const conv = db.conversation(m.conversationId)
      const members = conv ? this.members(conv) : []
      if (!conv || !members.length || m.author.kind !== 'person') continue
      const named = mentioned(m.text, members).slice(0, MAX_MENTIONS)
      // With more than one person, a group's agents answer only when called, in the message's thread (send).
      const team = conv.kind === 'channel' && db.severalPeople()
      if (team && !named.length) continue
      const threadId = m.threadId ?? ((team && !conv.pair) || conv.threads ? m.id : undefined)
      const rev = this.revision(m.id)
      if (!named.length && conv.kind !== 'dm' && members.length > 1) this.runIn(conv.id, () => this.routeAndRun(conv, members, m.threadId, m.id, true), m, cap)
      else for (const agent of named.length ? named : members) this.runIn(conv.id, () => this.startReply(agent, conv, { depth: 1, ...(threadId ? { threadId } : {}), replyTo: m.id, rev }, { urgent: true, parallel: true }), m, cap)
    }
  }

  // How many replies may run at once in one conversation (Settings › Agents › Replies): 1 is one at a
  // time; unset, as many as the app runs for the person at once.
  private async repliesAtOnce(): Promise<number> {
    const n = Math.floor(Number((await this.deps.settings()).repliesAtOnce))
    return n >= 1 ? Math.min(n, MAX_CONCURRENT_URGENT) : MAX_CONCURRENT_URGENT
  }

  // What holds a slot in a conversation: the replies running there (however they were started) and the
  // prompts on their way to one (the router picking, a reply waiting for the scheduler or its agent).
  private inUse(conversationId: string): number {
    return (this.convRuns.get(conversationId) ?? 0) + (this.convStarting.get(conversationId)?.length ?? 0)
  }

  // A prompt starts its reply now when its conversation has a free slot and nothing queued before it;
  // otherwise it waits, and says so in the conversation (a restart picks it up: resumeQueued). What runs
  // elsewhere, or another agent's reply in another conversation, is none of its business.
  private runIn(conversationId: string, job: () => Promise<unknown>, prompt: Message, cap: number): void {
    const waiting = this.convWaiting.get(conversationId) ?? []
    if (waiting.length === 0 && this.inUse(conversationId) < cap) return this.startIn(conversationId, job, prompt)
    this.waitingMark(prompt.id)
    this.convWaiting.set(conversationId, [...waiting, { job, prompt, cap }])
  }

  // A prompt goes out: it holds a slot there until its reply runs (execute takes the slot over) or comes
  // to nothing (the router picked no one, it failed). The waiting mark drops in the same step, so the
  // app never starts it twice. The job takes no slot of the scheduler itself: what it starts does
  // (startReply, routed), and a slot held here as well would be a second one per reply.
  private startIn(conversationId: string, job: () => Promise<unknown>, prompt: Message): void {
    this.clearWaiting(prompt.id)
    this.convStarting.set(conversationId, [...(this.convStarting.get(conversationId) ?? []), prompt.id])
    void job()
      .catch((e: unknown) => console.error('[runner]', e))
      .finally(() => {
        if (this.began(conversationId, prompt.id)) this.nextIn(conversationId)
      })
  }

  // The reply of a prompt on its way runs now, or the prompt came to nothing: its slot on the way is
  // let go. False when there was none (it was let go already).
  private began(conversationId: string, promptId: string | undefined): boolean {
    const starting = this.convStarting.get(conversationId)
    const at = promptId && starting ? starting.indexOf(promptId) : -1
    if (at < 0) return false
    starting!.splice(at, 1)
    if (!starting!.length) this.convStarting.delete(conversationId)
    return true
  }

  // A slot freed there: the prompts queued behind it go, as many as fit, in the order they came.
  private nextIn(conversationId: string): void {
    const waiting = this.convWaiting.get(conversationId)
    while (waiting?.length && this.inUse(conversationId) < waiting[0]!.cap) {
      const next = waiting.shift()!
      this.startIn(conversationId, next.job, next.prompt)
    }
    if (!waiting?.length) this.convWaiting.delete(conversationId)
  }

  // A reply ended there: its slot frees.
  private settleIn(conversationId: string): void {
    this.convEnded.set(conversationId, Date.now())
    const left = (this.convRuns.get(conversationId) ?? 1) - 1
    if (left > 0) this.convRuns.set(conversationId, left)
    else this.convRuns.delete(conversationId)
    this.nextIn(conversationId)
  }

  // Since when nothing has happened in a conversation (a routine's quiet trigger): no reply running or on
  // its way there, none waiting to try again, and then its last message or the end of its last reply.
  // undefined: something is going on there, or the app is paused.
  quietSince(conversationId: string): number | undefined {
    if (this.paused || this.inUse(conversationId) > 0 || this.convWaiting.has(conversationId) || this.deps.db.retryingIn(conversationId)) return undefined
    return Math.max(this.deps.db.lastMessageAt(conversationId), this.convEnded.get(conversationId) ?? 0)
  }

  // When an agent's plan is back, while every login its replies could run on is out of it (backAt).
  // Asked before anything ran, so only windows at 100% say a login is out (outUntil).
  async planBack(agentId: string): Promise<number | undefined> {
    const agent = this.deps.db.agent(agentId)
    return agent ? this.backAt(agent, await this.deps.settings(), Date.now(), outUntil) : undefined
  }

  // A steer goes to the reply running in that conversation, which reads it at its next tool call.
  // With none running, the message is a prompt like any other (the caller runs it).
  // `only`: the reply a steer was written for. Two replies of one agent can run there at once (two
  // messages, each its own session), so a steer from a reply's own pill must reach that reply alone.
  // It goes into that reply's chain right here, where the person gave it, so what they steered is
  // part of what the reply is doing — not a prompt, and not a message of theirs.
  // `threadId`: where the person wrote it. Only a reply in that same place takes it: what is written in
  // the channel isn't meant for a reply working inside a thread, nor the other way round.
  private steerIn(conversationId: string, threadId: string | undefined, note: Omit<SteerNote, 'id'>, only?: string): boolean {
    let taken = false
    for (const c of this.controllers.values()) {
      if (c.msg.conversationId !== conversationId || c.reason || this.hushed.has(c.msg.id) || (c.msg.threadId ?? undefined) !== (threadId ?? undefined)) continue
      if (only && c.msg.id !== only) continue
      const id = randomUUID()
      ;(c.steer ??= []).push({ ...note, id })
      c.flush?.() // the words streamed so far go first: this full message carries them too
      const steps = [...(c.msg.run?.steps ?? [])]
      // Before the step that's running now (the thinking one, or the call in flight): it came after them.
      const last = steps[steps.length - 1]
      steps.splice(last?.status === 'running' && last.kind !== 'steer' ? steps.length - 1 : steps.length, 0, {
        id,
        kind: 'steer',
        label: L('core.runs.steer'), // their words are the row's content; who gave it is obvious here
        input: note.text,
        status: 'running'
      })
      this.update(c.msg, { run: { ...c.msg.run!, steps } })
      taken = true
    }
    return taken
  }

  // A steer's row changes state where the reply's work does: taken with a call (done), or left unread
  // when the reply ends before one (error, and it says so). The row was placed when it was given.
  private markSteer(reply: Message, id: string, status: Step['status'], error?: string, detail?: string): void {
    const steps = reply.run?.steps
    if (!steps?.some((s) => s.id === id)) return
    this.update(reply, { run: { ...reply.run!, steps: steps.map((s) => (s.id === id ? { ...s, status, ...(error ? { error } : {}), ...(detail ? { detail } : {}) } : s)) } })
  }

  // A steer the reply ended without taking (it made no call after it): the agent never read what the
  // person wrote. Its row stays in the chain, marked as not read: a steer is the reply's, and its
  // place is the chain it was given to, not a prompt of its own.
  // One that came from a message the person posted in the thread is not lost with it: that message gets a
  // reply of its own, after this one (the agent is still busy here until it ends).
  private steerLeftovers(control: Control, reply: Message): void {
    for (const note of control.steer?.splice(0) ?? []) {
      if (!note.message) {
        this.markSteer(reply, note.id, 'error', L('core.runs.replyEndedBeforeTheAgent'))
        continue
      }
      this.markSteer(reply, note.id, 'done', undefined, L('core.runs.answeredInTheNextReply'))
      const agent = reply.author.kind === 'agent' ? this.deps.db.agent(reply.author.id) : undefined
      const conv = this.deps.db.conversation(reply.conversationId)
      if (agent && conv) void this.startReply(agent, conv, { depth: 1, ...(reply.threadId ? { threadId: reply.threadId } : {}), replyTo: note.message }, { urgent: true })
    }
  }

  // The reply an agent is writing right now in this conversation and thread, if any (the latest one). The one answering
  // the thread's first message counts, even while it stands outside: it moves in as soon as it hands work on.
  private runningReply(agentId: string, conversationId: string, threadId: string | undefined): string | undefined {
    let found: string | undefined
    for (const c of this.controllers.values()) {
      const m = c.msg
      if (c.reason || this.hushed.has(m.id) || m.author.kind !== 'agent' || m.author.id !== agentId || m.conversationId !== conversationId) continue
      if ((m.threadId ?? undefined) !== (threadId ?? undefined) && !(threadId && !m.threadId && m.run?.replyTo === threadId)) continue
      found = m.id
    }
    return found
  }

  // A reply standing outside goes on in the thread of the message it answers.
  private intoThread(reply: Message, thread: string): void {
    this.deps.db.moveToThread(reply.id, thread)
    this.update(reply, { threadId: thread })
  }

  // What a connector answered: a lent computer's may carry a file to show, kept with `msg`. Any other goes as it came.
  private lentFile(r: CallToolResult, c: Pick<Connector, 'name' | 'url'>, agentId: string, msg: Message): ReturnType<typeof takeLentFile> {
    const { db, emit, dataDir, vault } = this.deps
    if (!dataDir || !nodeOf(c.url)) return { result: r }
    return takeLentFile(r, { db, emit, dataDir, agentId, conversationId: msg.conversationId, messageId: msg.id, computer: c.name, secrets: vault?.openedFor(agentId) })
  }

  // An image I attached, kept in the artifact store with my message (no agent made it).
  private keepImage(message: Message, img: ImageUpload): void {
    const data = Buffer.from(img.data, 'base64')
    if (data.length === 0 || data.length > MAX_IMAGE_BYTES) return
    const id = randomUUID()
    const ext = img.mime.split('/')[1]!.replace('jpeg', 'jpg')
    const base = img.name.replace(/\.[a-z0-9]+$/i, '').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'imagem'
    const name = `${base}.${ext}`
    const dir = join(this.deps.dataDir!, 'artifacts', id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, name), data)
    // Of a picture shown in this very conversation, or it is a picture like any other.
    const of = typeof img.marks === 'string' ? this.deps.db.artifact(img.marks) : undefined
    const source = of?.kind === 'image' && of.conversationId === message.conversationId ? marksOf(of.id) : 'anexo'
    const artifact: Artifact = { id, agentId: '', conversationId: message.conversationId, messageId: message.id, kind: 'image', name, title: name, source, size: data.length, createdAt: message.at }
    this.deps.db.saveArtifact(artifact)
    this.deps.emit({ type: 'artifact', artifact })
  }

  // A file I attached that isn't an image, kept with my message; what it says is read once, here,
  // and kept beside it for the agents (or why it couldn't be read, which they tell me).
  private async keepFile(message: Message, file: FileUpload): Promise<void> {
    const data = Buffer.from(file.data, 'base64')
    if (data.length === 0 || data.length > MAX_FILE_BYTES) return
    const id = randomUUID()
    const name = file.name.replace(/[/\\]/g, '_').replace(/[^\p{L}\p{N}._ ()-]+/gu, '').replace(/^\.+/, '').trim().slice(-120) || L('core.runs.file')
    const dir = join(this.deps.dataDir!, 'artifacts', id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, name), data)
    const kind = artifactKind(name)
    const artifact: Artifact = { id, agentId: '', conversationId: message.conversationId, messageId: message.id, kind: kind === 'image' ? 'file' : kind, name, title: name, source: 'anexo', size: data.length, createdAt: message.at }
    this.deps.db.saveArtifact(artifact)
    this.deps.emit({ type: 'artifact', artifact })
    let read: { text: string } | { error: string }
    try {
      read = { text: await extractAttachment(name, data) }
    } catch (e) {
      // Not a kind the wiki reads: plain text (code, a config, a log) still is, as it is. Not a .zip that
      // didn't open: that one says it's broken, or a renamed text file would pass as a zip that was read.
      read = extname(name).toLowerCase() !== '.zip' && looksLikeText(data) ? { text: data.toString('utf8') } : { error: e instanceof Error ? e.message : String(e) }
    }
    writeFileSync(join(dir, FILE_TEXT_NAME), JSON.stringify(read))
  }

  // ---------- commands left running (background.ts) ----------

  private backgrounds = new Backgrounds({
    store: { save: (b) => this.deps.db.saveBackground(b), get: (id) => this.deps.db.background(id), open: () => this.deps.db.openBackground() },
    shell: (b, command, seconds) => this.backgroundShell(b, command, seconds),
    changed: (b) => this.showBackground(b),
    ended: (b) => this.backgroundEnded(b)
  })

  // Its own terminal, or the lent computer's it was started on. Throws while that one can't be reached.
  private backgroundShell: Shell = async (b, command, seconds) => {
    const { db } = this.deps
    const agent = db.agent(b.agentId)
    if (!agent) return ''
    if (b.connectorId) {
      if (!db.connector(b.connectorId)) return ''
      const args = { command, timeout_seconds: seconds }
      return resultText(await this.deps.connectors!.call(b.connectorId, NODE_BASH, args, { timeoutMs: nodeCommandMs(args) }))
    }
    if (!this.deps.computers) return ''
    const out = await this.deps.computers.call(agent, 'bash', { command, timeout_seconds: seconds }, { conversationId: b.conversationId, messageId: b.messageId })
    if (out.down) throw new Error(out.down)
    return resultText(out.result)
  }

  // Starts what an agent asked to leave running, with the call as it was judged, and tells it to end its reply.
  private async leaveRunning(args: Record<string, unknown>, o: { agent: Agent; msg: Message; person?: string; connectorId?: string; replying?: true }, call: (args: Record<string, unknown>) => Promise<CallToolResult>): Promise<CallToolResult> {
    const command = String(args['command']).trim()
    const what = describedAs(args) || snip(maskSecrets(command), 80)
    const step = o.msg.run?.steps.findLast((s) => s.status === 'running' && s.tool)?.id
    let failed: CallToolResult | undefined
    const b = await this.backgrounds.start(
      { agentId: o.agent.id, conversationId: o.msg.conversationId, ...(o.msg.threadId ? { threadId: o.msg.threadId } : {}), messageId: o.msg.id, ...(step ? { step } : {}), ...(o.connectorId ? { connectorId: o.connectorId } : {}), what, command: maskSecrets(command), ...(o.person ? { person: o.person } : {}), ...(o.msg.run?.job ? { job: o.msg.run.job } : {}), ...(o.msg.run?.work ? { work: o.msg.run.work } : {}), ...(o.msg.run?.lane ? { lane: o.msg.run.lane } : {}) },
      async (script) => {
        const r = await call({ ...withoutBackground(args), command: script, timeout_seconds: 30 })
        if (r.isError) failed = r
        return resultText(r)
      },
      command
    )
    if ('error' in b) return failed ?? textResult(b.error, true)
    // The reply is still here to read it: what ends right away is its answer.
    const over = o.replying && (await this.backgrounds.settled(b.id, this.deps.backgroundGraceMs ?? BACKGROUND_GRACE_MS))
    if (over && over.state !== 'stopped' && over.state !== 'lost') {
      this.backgroundTold(b.id)
      return textResult(`exit code ${over.code ?? -1}\n--- stdout ---\n${this.backgroundOutput(over)}`, over.state !== 'done')
    }
    return textResult(L('core.background.started', { what }))
  }

  // The line under the reply that left it running.
  private showBackground(b: Background): void {
    const msg = this.controllers.get(b.messageId)?.msg ?? this.deps.db.message(b.messageId)
    if (!msg?.run) return
    const refs = msg.run.background ?? []
    const ref = refOfBackground(b)
    const steps = b.step && b.state !== 'running' ? msg.run.steps.map((s) => (s.id === b.step ? this.endedStep(s, b) : s)) : msg.run.steps
    this.update(msg, { run: { ...msg.run, steps, background: refs.some((x) => x.id === b.id) ? refs.map((x) => (x.id === b.id ? ref : x)) : [...refs, ref] } })
    if (b.state !== 'running') this.wentTo(msg, undefined, b.connectorId, { command: b.command })
  }

  // The step that started it had only "running" to show: now, how it ended and what came out, as any command's. A
  // result card that names it as its proof goes by this.
  private endedStep(s: Step, b: Background): Step {
    const { output: _o, outputMore: _m, ...rest } = s
    const ms = (b.endedAt ?? Date.now()) - b.startedAt
    if (b.state === 'stopped') return { ...rest, status: 'error', ms, error: L('core.runs.stopped') }
    const said = this.deps.vault ? this.deps.vault.mask(b.agentId, b.output ?? '') : (b.output ?? '')
    const { whole, ...end } = execSummary(`exit code ${b.code ?? -1}\n--- stdout ---\n${said}`, b.state !== 'done')
    if (whole) this.deps.db.saveStepOutput(b.messageId, s.id, whole)
    return { ...rest, ...end, ...(whole ? { outputMore: true as const } : {}), status: b.state === 'done' ? 'done' : 'error', ms }
  }

  private backgroundOutput(b: Background): string {
    return b.output ? maskSecrets(this.deps.vault ? this.deps.vault.mask(b.agentId, b.output) : b.output) : ''
  }

  // Whether the work of a reply still has something to come back for: running, or ended with nobody called back yet.
  private leftRunning(msg: Message): boolean {
    return this.deps.db.openBackground().some((b) => b.messageId === msg.id || (!!b.job && b.job === msg.run?.job && msg.author.kind === 'agent' && b.agentId === msg.author.id && b.conversationId === msg.conversationId))
  }

  // What ended of the same work as this one: its agent hears of it all at once.
  private endedWith(b: Pick<Background, 'agentId' | 'conversationId' | 'threadId' | 'lane' | 'job'>): Background[] {
    return this.deps.db.openBackground().filter((x) => x.state !== 'running' && x.agentId === b.agentId && x.conversationId === b.conversationId && x.threadId === b.threadId && x.lane === b.lane && x.job === b.job)
  }

  private endedSaid(b: Background): string {
    const output = this.backgroundOutput(b)
    return [
      L('core.background.ended', { what: b.what, state: b.state, code: b.code ?? -1, minutes: Math.max(1, Math.round(((b.endedAt ?? Date.now()) - b.startedAt) / 60_000)) }),
      `\`\`\`\n${b.command.slice(0, 600)}\n\`\`\``,
      output ? `${L('core.background.output')}\n\`\`\`\n${output}\n\`\`\`` : ''
    ]
      .filter(Boolean)
      .join('\n\n')
  }

  // What the app adds to a tool's answer (what the person wrote meanwhile, a command that ended) starts with this,
  // and the system prompt says so: without it, it reads like an instruction hidden in what a command printed, and an
  // agent that is careful with those doesn't follow it. Nothing from outside knows it.
  private noteMark(agentId: string, conversationId: string): string {
    return createHash('sha256').update(`${this.deps.db.ownerId()}:${conversationId}:${agentId}`).digest('hex').slice(0, 12)
  }

  // What ended while a reply of the same work was at it goes with its next call, instead of calling it again after.
  private withEnded(r: CallToolResult, msg: Message): CallToolResult {
    if (msg.author.kind !== 'agent') return r
    const ended = this.endedWith({ agentId: msg.author.id, conversationId: msg.conversationId, ...(msg.threadId ? { threadId: msg.threadId } : {}), ...(msg.run?.lane ? { lane: msg.run.lane } : {}), ...(msg.run?.job ? { job: msg.run.job } : {}) })
    if (!ended.length) return r
    for (const b of ended) this.backgroundTold(b.id)
    return { ...r, content: [...r.content, { type: 'text', text: `[${this.noteMark(msg.author.id, msg.conversationId)}] ${ended.map((b) => this.endedSaid(b)).join('\n\n')}` }] }
  }

  private backgroundTold(id: string): void {
    const b = this.deps.db.background(id)
    if (b && !b.told) this.deps.db.saveBackground({ ...b, told: true })
  }

  // It ended: the agent gets the turn again in the same place, going on from the reply that left it, with what came
  // out. While that work has a reply running, this waits for it. Paused, it stays untold until everything goes on.
  private backgroundEnded(b: Background): void {
    const { db } = this.deps
    if (b.told || this.paused) return
    const agent = db.agent(b.agentId)
    const conv = db.conversation(b.conversationId)
    const from = db.message(b.messageId)
    if (!agent || agent.archived || !conv || !from) return this.backgroundTold(b.id)
    // The agent is at it: it reads this with its next call (withEnded), or is called when that reply ends.
    if (this.followups.busy(replyKey(agent.id, conv.id, b.threadId, b.lane))) return
    const handed = this.requestWorkedOn(from)
    if (handed && handed.state !== 'open') return this.backgroundTold(b.id)
    const job = b.job ? this.jobOf(b.job) : undefined
    if (job?.state === 'stopped') return // it goes on when the person says so (its note), and hears of this then
    if (job) db.saveJob(Object.assign(job, { lastProgressAt: Date.now() })) // it wasn't standing still: it was waiting for this
    const ended = this.endedWith(b)
    const still = db.openBackground().filter((x) => x.state === 'running' && x.agentId === b.agentId && x.conversationId === b.conversationId && x.job === b.job)
    const task = [
      ...ended.map((x) => this.endedSaid(x)),
      still.length ? L('core.background.stillRunning', { list: still.map((x) => `"${x.what}"`).join(', ') }) : '',
      L('core.background.goOn')
    ]
      .filter(Boolean)
      .join('\n\n')
    void this.startReply(
      agent,
      conv,
      { depth: 1, task, background: ended.map((x) => x.id), continues: b.messageId, ...(b.lane ? { lane: b.lane } : {}), ...(b.threadId ? { threadId: b.threadId } : {}), ...(b.person ? { for: [b.person] } : {}), ...(b.work ? { work: b.work } : {}), ...(handed ? { handed: handed.id } : {}), ...(b.job ? { job: b.job } : {}) },
      { urgent: true }
    )
  }

  // At the app's start, and each minute after: what was left running is looked at, and what couldn't be told is.
  resumeBackground(): void {
    this.backgrounds.resume()
  }
  sweepBackground(): void {
    if (!this.paused) this.backgrounds.retell()
  }

  // The person stopped one from its line: nobody is called back, so the work it held ends here.
  async stopBackground(id: string): Promise<void> {
    const b = this.deps.db.background(id)
    if (!(await this.backgrounds.stop(id)) || !b) return
    const from = this.deps.db.message(b.messageId)
    if (!from || this.leftRunning(from) || this.controllers.has(b.messageId)) return
    const mine = this.handedIn(from)
    if (mine) return this.settle(mine, 'cancelled', from)
    const job = b.job ? this.jobOf(b.job) : undefined
    if (job) this.endJob(job)
  }

  // ---------- separate copies of a project (work-copies.ts) ----------

  // A command that opened one ran, now or after an ok: it is kept, to be named to the agent and put away later.
  private noteCopy(command: unknown, text: string, o: { agentId: string; conversationId: string; connectorId?: string; threadId?: string; person?: string }): Opened | undefined {
    if (!isCopyScript(command)) return undefined
    const c = parseOpened(text)
    if (c?.state === 'opened' || c?.state === 'reused')
      this.deps.db.addWorkCopy({ id: `${o.connectorId ?? o.agentId}:${c.path}`, agentId: o.agentId, conversationId: o.conversationId, ...(o.connectorId ? { connectorId: o.connectorId } : {}), ...(o.threadId ? { threadId: o.threadId } : {}), ...(o.person ? { person: o.person } : {}), main: c.main, path: c.path, branch: c.branch, ours: c.state === 'opened' && c.made, base: c.base, commit: c.commit, createdAt: Date.now() })
    return c
  }

  // Each hour: the copies whose work is in the repository go, and the ones left for days are asked about. Never under
  // an agent at work, and one on a computer that isn't there now waits for it.
  private putting = false
  async putCopiesAway(now = Date.now()): Promise<void> {
    const { db } = this.deps
    if (this.putting || this.paused) return
    this.putting = true
    try {
      const left: { copy: WorkCopy; only: NonNullable<PutAway['only']> }[] = []
      for (const c of db.workCopies()) {
        const agent = db.agent(c.agentId)
        if (!agent || (c.connectorId && !db.connector(c.connectorId))) {
          db.dropWorkCopy(c.id) // that computer isn't reached any more
          continue
        }
        const busy = [...this.controllers.values()].some((x) => x.msg.author.kind === 'agent' && x.msg.author.id === c.agentId) || db.openBackground().some((b) => b.agentId === c.agentId)
        if (busy) continue
        if (c.discard) {
          await this.discardCopy(c, c.discard)
          continue
        }
        const how = parsePutAway(await this.copyShell(c, putAwayScript(c, now - c.createdAt > COPY_IDLE_MS)))
        if (how?.state === 'removed' || how?.state === 'gone') db.dropWorkCopy(c.id)
        if (how?.state !== 'kept') continue
        // Worked in again: what was asked about it is over. A card another one took the place of asked nothing.
        const asked = c.asked && !how.fresh && !db.message(c.asked)?.run?.stepsReplaced ? c.asked : undefined
        const next: WorkCopy = { ...c, ...(how.trimmed ? { trimmed: true as const } : {}), asked }
        if (next.trimmed !== c.trimmed || next.asked !== c.asked) db.saveWorkCopy(next)
        if (how.only && !asked) left.push({ copy: next, only: how.only })
      }
      const places = new Map<string, typeof left>()
      for (const x of left) {
        const at = JSON.stringify([x.copy.agentId, x.copy.conversationId, x.copy.threadId, x.copy.person])
        places.set(at, [...(places.get(at) ?? []), x])
      }
      for (const some of places.values()) this.askAboutCopies(some.slice(0, MAX_STEPS))
    } catch (e) {
      console.error('[copies]', e)
    } finally {
      this.putting = false
    }
  }

  // '' when its computer can't be reached now.
  private copyShell(c: WorkCopy, script: string): Promise<string> {
    return this.placeShell(c, script)
  }
  private placeShell(c: { agentId: string; conversationId: string; connectorId?: string }, script: string): Promise<string> {
    if (c.connectorId && this.deps.connectors?.list().find((x) => x.id === c.connectorId)?.status !== 'connected') return Promise.resolve('')
    return this.backgroundShell({ agentId: c.agentId, conversationId: c.conversationId, messageId: '', ...(c.connectorId ? { connectorId: c.connectorId } : {}) }, script, 300).catch(() => '')
  }

  // In the agent's words, where the work was: a card of what could go, which holds nothing up and may be left there.
  private askAboutCopies(left: { copy: WorkCopy; only: NonNullable<PutAway['only']> }[]): void {
    const { db, emit } = this.deps
    const { agentId, conversationId, threadId } = left[0]!.copy
    const agent = db.agent(agentId)
    const person = db.person(left[0]!.copy.person ?? db.ownerId())
    if (!agent || agent.archived || !person || !db.conversation(conversationId) || this.deps.mayAsk?.(person) === false) return
    if (db.openStepsOf(agentId, conversationId, threadId).length) return // it waits for the card already open there
    const { text, decision } = askAbout(left)
    const at = Date.now()
    const message: Message = {
      id: randomUUID(),
      conversationId,
      author: { kind: 'agent', id: agentId },
      text,
      at,
      run: { status: 'done', steps: [], endedAt: at, by: person.id, questions: [decision], stepsOpen: true, copies: left.map((x) => x.copy.id), ...(db.people().length > 1 ? { askedTo: person.id } : {}) },
      ...(threadId ? { threadId } : {})
    }
    db.tx(() => {
      db.saveMessage(message)
      for (const x of left) db.saveWorkCopy({ ...x.copy, asked: message.id })
    })
    emit({ type: 'message', message })
    this.deps.notify?.(agent.name, text, conversationId, undefined, threadId, [person.id])
  }

  // The person said it can go. Undefined: its computer isn't there now, and it goes when it is back.
  private async discardCopy(c: WorkCopy, askedAt: number): Promise<PutAway['state'] | undefined> {
    const { db } = this.deps
    const how = parsePutAway(await this.copyShell(c, discardScript(c, (Date.now() - askedAt) / 60_000)))?.state
    if (how === 'removed' || how === 'gone') db.dropWorkCopy(c.id)
    else db.saveWorkCopy({ ...c, asked: undefined, discard: how ? undefined : askedAt })
    return how
  }

  // What was ticked on that card is done before the agent gets the turn, and it is told how it went.
  private async discardTicked(ids: string[], askedAt: number): Promise<string> {
    const lines: string[] = []
    for (const c of this.deps.db.workCopies().filter((x) => ids.includes(x.id))) {
      const how = await this.discardCopy(c, askedAt)
      lines.push(`- ${c.branch}: ${L('core.workCopy.discarded', { how: how ?? 'away' })}`)
    }
    return lines.length ? L('core.workCopy.discardedTold', { list: lines.join('\n') }) : ''
  }

  // Other replies of the same agent working in the same place as this one, the oldest first (under-way.ts).
  // (On a request, not its work on the others: each is told only of its own.)
  private repliesBeside(msg: Message): Control[] {
    return [...this.controllers.values()].filter((c) => c.msg.id !== msg.id && !this.hushed.has(c.msg.id) && (!msg.run?.handed || c.msg.run?.handed === msg.run.handed) && !c.reason && c.msg.conversationId === msg.conversationId && (c.msg.threadId ?? '') === (msg.threadId ?? '') && c.msg.author.kind === 'agent' && msg.author.kind === 'agent' && c.msg.author.id === msg.author.id && c.msg.at <= msg.at)
  }
  // All of its work under way there that this one could be about, as the context numbers it, each with the way to pass
  // on what the person says: replies running (they read it at their next step), ones on their way (as they start), and
  // work handed on that waits for a colleague's part (in its thread). Of several things asked apart, a word about
  // one ("on the plane's, make the cover black and white") goes to that one, and nobody asks for any of it again.
  private underWayOf(msg: Message): (Beside & { tell: (note: Omit<SteerNote, 'id'>) => void })[] {
    const { db } = this.deps
    const agentId = msg.author.kind === 'agent' ? msg.author.id : ''
    const running = this.repliesBeside(msg)
    const mine = msg.run?.replyTo ? db.message(msg.run.replyTo) : undefined
    const list = running.map((c) => {
      const step = (c.msg.run?.steps ?? []).findLast((s) => s.kind !== 'steer' && s.work !== 'think')
      const asked = c.msg.run?.replyTo ? db.message(c.msg.run.replyTo)?.text : undefined
      return { ...(asked ? { asked } : {}), ...(step ? { doing: maskSecrets(step.what || [step.label, step.detail].filter(Boolean).join(': ')) } : {}), startedAt: c.msg.at, tell: (note: Omit<SteerNote, 'id'>) => void this.steerIn(msg.conversationId, c.msg.threadId, note, c.msg.id) }
    })
    if (!mine || msg.run?.handed) return list
    const told = new Set(running.map((c) => c.msg.run?.replyTo))
    const coming = this.onTheWay(msg.conversationId, agentId).filter((m) => m.id !== mine.id && !told.has(m.id) && m.at <= mine.at && (m.threadId ?? '') === (mine.threadId ?? ''))
    // Written outside threads, it may be about any of them; inside one, it is about what is there.
    const origins = mine.threadId ? [] : [...new Set(db.openDelegations().flatMap((d) => (d.from === agentId && d.originConversationId === msg.conversationId && !d.private && d.originThreadId && d.originThreadId !== mine.id && d.requestedBy === (mine.author.kind === 'person' ? mine.author.id : '') ? [d.originThreadId] : [])))]
    const part = (d: Delegation): string => `${db.agent(d.to)?.name ?? L('core.runs.removedAgent')}${d.subject || d.piece ? ` (${[d.subject, d.piece].filter(Boolean).join(', ')})` : ''}`
    return [
      ...list,
      ...coming.map((m) => ({ asked: m.text, startedAt: m.at, tell: (note: Omit<SteerNote, 'id'>) => void this.forStart.set(m.id, [...(this.forStart.get(m.id) ?? []), note]) })),
      ...origins.slice(-MAX_UNDER_WAY).map((origin) => {
        const all = db.delegationsFrom(agentId, msg.conversationId, origin).filter((d) => !d.private)
        const [open, back] = [all.filter((d) => d.state === 'open'), all.filter((d) => d.state === 'done')]
        const root = db.message(origin)
        const doing = [L('core.underWay.waitingFor', { who: open.map(part).join(', ') }), back.length ? L('core.underWay.alreadyBack', { who: back.map(part).join(', ') }) : ''].filter(Boolean).join('; ')
        return {
          ...(root?.text ? { asked: root.text } : {}),
          doing,
          startedAt: root?.at ?? all[0]!.createdAt,
          // Kept there as something they said: whoever goes on with that work reads it, now or ten parts from now.
          tell: (note: Omit<SteerNote, 'id'>) => {
            const said: Message = { id: randomUUID(), conversationId: msg.conversationId, author: { kind: 'person', id: note.by }, text: note.text, at: Date.now(), threadId: origin }
            db.saveMessage(said)
            this.deps.emit({ type: 'message', message: said })
            const at = this.runningReply(agentId, msg.conversationId, origin)
            if (at) this.steerIn(msg.conversationId, origin, { ...note, message: said.id }, at)
            // And whoever is on it now, at their next step. Of several things going on there it is of one, which the lead knows.
            if (new Set(open.map((d) => d.subject ?? '')).size < 2) this.tellParts(open, note.who, db.agent(agentId)?.name ?? '', note.text)
          }
        }
      })
    ]
  }

  // Work of its own asked by the messages it reads here, and already over: what came of it is in their threads, out of
  // its sight, and an agent asked for more took the first ones for still under way, and said so.
  private overOf(msg: Message, read: readonly Message[]): { asked: string; endedAt: number }[] {
    const { db } = this.deps
    if (msg.author.kind !== 'agent' || msg.run?.handed) return []
    const own = this.originThread(msg)
    const { id } = msg.author
    return read
      .flatMap((m) => {
        if (m.author.kind !== 'person' || m.threadId || m.id === own) return []
        const all = db.delegationsFrom(id, msg.conversationId, m.id).filter((d) => !d.private)
        return all.length && all.every((d) => d.state !== 'open') ? [{ asked: m.text, endedAt: Math.max(...all.map((d) => d.endedAt ?? d.createdAt)) }] : []
      })
      .slice(-MAX_UNDER_WAY)
  }

  private comes(agentId: string, conversationId: string, prompt: string): void {
    this.readying.set(`${agentId}:${prompt}`, { conversationId, agentId, prompt })
  }

  private arrived(agentId: string, prompt: string | undefined): void {
    if (!prompt || !this.readying.delete(`${agentId}:${prompt}`)) return
    for (const go of this.readied.splice(0)) go()
  }

  // Something written in a thread whose first message is still being picked up: it waits for that reply to start, and
  // goes into it. Started beside it, the same work was done twice: one asked by the message, one by what followed.
  private async rootPicked(conversationId: string, root: string): Promise<void> {
    const until = Date.now() + PICKED_MS
    const coming = (): boolean => !!this.convStarting.get(conversationId)?.includes(root) || [...this.readying.values()].some((p) => p.prompt === root)
    while (coming() && !this.paused && Date.now() < until)
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 250) // the router picks no one, or fails: nothing says so here
        this.readied.push(() => (clearTimeout(timer), resolve()))
      })
  }

  // The person's messages there that this agent answers and whose reply hasn't started: queued, or being got ready.
  private onTheWay(conversationId: string, agentId: string): Message[] {
    const { db } = this.deps
    const conv = db.conversation(conversationId)
    const ids = new Set([...(this.convStarting.get(conversationId) ?? []), ...(this.convWaiting.get(conversationId) ?? []).map((w) => w.prompt.id)])
    for (const p of this.readying.values()) if (p.conversationId === conversationId && p.agentId === agentId) ids.add(p.prompt)
    const all = [...ids].flatMap((id) => db.message(id) ?? [])
    if (!conv || conv.kind === 'dm') return all
    return all.filter((m) => [...this.readying.values()].some((p) => p.prompt === m.id) || mentioned(m.text, this.members(conv)).some((a) => a.id === agentId))
  }

  stop(messageId: string): void {
    const c = this.controllers.get(messageId)
    if (c) {
      c.reason = 'stopped'
      // Read now: what was under way closes as "Stopped", whatever became of it.
      c.cut = (c.msg.run?.steps ?? []).filter((s) => s.status === 'running' && s.kind !== 'steer' && s.work !== 'think').map((s) => maskSecrets([s.what ?? s.label, s.detail].filter(Boolean).join(': ').replace(/\s+/g, ' ')).slice(0, 200))
      c.ctl.abort()
      return
    }
    // A reply that says it works with nothing running it: still getting ready (reply() sees this before it starts), or
    // left that way. Stop ends it all the same.
    const msg = this.deps.db.message(messageId)
    if (msg?.author.kind !== 'agent' || msg.run?.status !== 'working') return
    this.update(msg, {
      run: {
        ...msg.run,
        status: 'stopped',
        endedAt: Date.now(),
        steps: msg.run.steps.map((s) => (s.status === 'running' && s.kind !== 'steer' ? { ...s, status: 'error', label: L('core.runs.stopped2') } : s))
      }
    })
  }

  // A person is deleting these messages: what was going on for them stops first, so nothing is left working on
  // words that are gone. Returns every message to delete: the ones given, and the replies to them that were still
  // being written (or waiting to try again), which would answer nothing.
  // `reason`: said on what is cancelled there.
  letGo(ids: string[], by: Person, reason = L('core.runs.itsMessageWasDeleted')): string[] {
    const { db } = this.deps
    const gone = new Set(ids)
    const about = (m: Pick<Message, 'id' | 'threadId' | 'run'>): boolean => gone.has(m.id) || (!!m.threadId && gone.has(m.threadId)) || (!!m.run?.replyTo && gone.has(m.run.replyTo))
    for (const [id, waiting] of this.convWaiting) {
      const left = waiting.filter((w) => !gone.has(w.prompt.id))
      if (left.length) this.convWaiting.set(id, left)
      else this.convWaiting.delete(id)
    }
    for (const c of this.controllers.values()) {
      if (c.steer) c.steer = c.steer.filter((n) => !n.message || !gone.has(n.message))
      if (!about(c.msg)) continue
      gone.add(c.msg.id)
      c.flush?.()
      db.saveMessage(c.msg) // what it had said so far, for the version of the message it stays in
      this.stop(c.msg.id)
    }
    for (const m of db.messagesWithRun(['working'])) if (about(m)) gone.add(m.id) // getting ready still, with nothing to stop yet
    for (const m of db.messagesWithRun(['failed', 'interrupted'])) if (about(m) && (m.run?.retryAt || this.toResume.includes(m.id))) gone.add(m.id)
    // What was asked of a colleague from here, or was being done here, is cancelled where it is worked.
    for (const d of db.openDelegations())
      if ([d.rootId, d.threadId, d.originMessageId, d.originThreadId].some((id) => !!id && gone.has(id)) && db.delegation(d.id)?.state === 'open') this.cancelDelegation(d, by, reason)
    for (const id of gone) {
      this.closeDelegationApproval(db.approvalForMessage(id), reason)
      const job = this.jobOf(id)
      if (job?.state === 'running') this.endJob(job)
    }
    return [...gone]
  }

  // Which words of a message a reply was asked for: they change when it is edited, or another version of it is shown.
  private revision(messageId: string | undefined): number {
    return (messageId && this.deps.db.message(messageId)?.editedAt) || 0
  }

  // What was really done in the versions of these messages that aren't shown: the conversation goes on without
  // them, but a mail that went out went out. Said to the agent as that and no more, so it isn't done twice.
  private doneAside(messages: Message[]): string[] {
    const { db } = this.deps
    const lines = messages
      .filter((m) => !!m.version)
      .flatMap((m) => db.messagesAside(m.id))
      .flatMap((m) => {
        const by = m.author.kind === 'agent' ? (db.agent(m.author.id)?.name ?? L('core.runs.agent')) : ''
        return deeds(m.run).map((s) => `${by}: ${s.what ?? s.label}${s.detail ? ` · ${maskSecrets(s.detail.replace(/\s+/g, ' ')).slice(0, 200)}` : ''}`)
      })
    return [...new Set(lines)].slice(-40)
  }

  // Runs the same agent again in place of a reply that didn't finish. Beside whatever replies there,
  // not after it: asking again is an answer to what the person did, and waiting made it look lost.
  // `note`: the person's own direction for the new try. It is added to the prompt after what was
  // asked, so the reply starts steered instead of merely repeated.
  // `again`: it tries by itself (sweepRetries), so it keeps what the failed attempt already did.
  retry(messageId: string, note?: string, again?: boolean): void {
    const { db } = this.deps
    const msg = db.message(messageId)
    if (this.paused) return // nobody starts working while paused
    if (!msg?.run || msg.author.kind !== 'agent' || !RETRYABLE.includes(msg.run.status)) return
    const agent = db.agent(msg.author.id)
    const conv = db.conversation(msg.conversationId)
    if (!agent || !conv) return
    const said = note?.trim()
    const task = said ? [msg.run.task, RETRY_NOTE(), said].filter(Boolean).join('\n\n') : undefined
    void this.startReply(agent, conv, { depth: msg.run!.depth ?? 1, existing: msg, ...(again ? { again } : {}), ...(task ? { task } : {}) }, { urgent: true, parallel: true })
  }

  // A reply that was cut goes on in a new reply that knows what it did: its text is in the
  // transcript, and its steps go in the task. Cutting it two ways is one path: at its budget it
  // always has somewhere to go on from; stopped, interrupted or failed, only when a step came back.
  // A reply that never got a tool call back is not continued: the person tries again instead.
  // `auto`: it goes on by itself, not because the person asked: at its cap while it was getting
  // somewhere (goesOnAlone), or cut because the app closed (resumeInterrupted).
  async continue(messageId: string, auto?: 'cap' | 'restart' | 'empty'): Promise<void> {
    const { db } = this.deps
    const msg = db.message(messageId)
    if (!msg?.run || msg.author.kind !== 'agent' || !canContinue(msg.run)) return
    if (this.paused) return // nobody starts working while paused
    const agent = db.agent(msg.author.id)
    const conv = db.conversation(msg.conversationId)
    if (!agent || !conv) return
    const me = (await this.deps.settings()).workspaceName
    // Read before the status changes: how it was cut is what the next reply is told.
    const cut = msg.run.status
    // Said before the new reply starts, so the cut one reads as answered rather than as an offer.
    // Going on by itself, it says so where the person sees it, under the reply that paused.
    const went: Step[] = auto ? [{ id: randomUUID(), label: L('core.runs.wentOnByItself'), status: 'done', work: 'look' }] : []
    this.update(msg, { run: { ...msg.run, status: 'done', steps: [...(msg.run.steps ?? []), ...went] } })
    // At its cap, each time it goes on by itself counts; a person's Continue starts the count over.
    const autoContinued = auto === 'cap' ? (msg.run.autoContinued ?? 0) + 1 : auto === 'restart' ? msg.run.autoContinued : undefined
    const steps = (msg.run.steps ?? [])
      .filter((s) => (s.status !== 'running' || cut === 'interrupted') && !isWorkless(s))
    const task = [
      msg.run.task, // what it was asked: a trigger's event is only there
      auto === 'cap'
        ? L('core.runs.youPausedYourLastReplyWhen', { autoContinued, autoContinues: AUTO_CONTINUES, me })
        : auto === 'empty'
          ? L('core.runs.yourLastReplyEndedWithoutText', { me })
        : auto === 'restart'
          ? L('core.runs.yourLastReplyWasCutBecause')
          : cut === 'paused'
        ? L('core.runs.youPausedYourLastReplyWhen2', { me })
        : L('core.runs.yourLastReplyWasCutCutof', { cutOf: cutOf(cut), me }),
      steps.length ? `${L('core.runs.stepsYouTook')}:\n${stepList(steps)}` : '',
      L('core.runs.pickUpWhereYouLeftOffWithout')
    ]
      .filter(Boolean)
      .join('\n\n')
    // Beside whatever replies there, like a retry: it answers what the person just did, and a reply that
    // arrives only after the one already on screen reads as an answer to that one.
    void this.startReply(agent, conv, { depth: msg.run!.depth ?? 1, task, work: msg.run!.work, threadId: msg.threadId, ...(msg.run?.handed ? { handed: msg.run.handed } : {}), ...(autoContinued ? { autoContinued } : {}), ...(msg.run?.job ? { job: msg.run.job } : {}), ...(auto === 'empty' ? { emptyRetried: true } : {}), ...(msg.run?.lane ? { lane: msg.run.lane } : {}), ...(msg.run?.own ? { own: true } : {}) }, { urgent: true, parallel: true })
  }

  // Whether a reply that paused at its cap goes on by itself: the person didn't turn that off, it hasn't
  // gone on by itself too many times in a row already, it got something done (a step that came back
  // well: going on from nothing would spend the same again for nothing), and the month has room for
  // another reply that size.
  private goesOnAlone(agent: Agent, run: Run, settings: Settings, budget: number): boolean {
    if (settings.autoContinue === false || this.paused) return false
    if (run.job && this.jobOf(run.job)?.state === 'stopped') return false
    if ((run.autoContinued ?? 0) >= AUTO_CONTINUES) return false
    if (!(run.steps ?? []).some((s) => s.status === 'done' && !isWorkless(s))) return false
    return this.deps.db.usedThisMonth(agent.id) + budget <= monthlyCeiling(agent.limit)
  }

  // Replies that were working when the app closed (interruptStaleRuns): they go on by themselves once
  // the app is back, however long it was, unless the person turned that off. While everything is paused
  // they wait for the resume. Each reads what was said since before going on (continue's task).
  private toResume: string[] = []
  resumeInterrupted(ids: string[]): void {
    this.toResume.push(...ids)
    void this.resumePending()
  }

  private async resumePending(): Promise<void> {
    if (this.paused || this.toResume.length === 0) return
    const settings = await this.deps.settings()
    const ids = this.toResume.splice(0)
    if (settings.autoContinue === false) return
    const { db } = this.deps
    for (const id of ids) {
      const msg = db.message(id)
      if (msg?.author.kind !== 'agent' || msg.run?.status !== 'interrupted') continue
      // With something done, it goes on from there; with nothing, it just starts over.
      if (canContinue(msg.run)) await this.continue(id, 'restart')
      else this.retry(id)
    }
  }

  // Posts a routine's request in its conversation and runs its agent on it.
  // Resolves with the agent's reply once that run ends, or undefined when it can't run.
  async runRoutine(r: Routine, when: { scheduledAt: number; late: boolean; event?: RoutineEvent; askId?: string; current?: () => boolean }): Promise<Message | undefined> {
    const { db, emit } = this.deps
    if (this.paused) return undefined // routines don't run while paused
    const conv = db.conversation(r.conversationId)
    const agent = db.agent(r.agentId)
    if (!conv || !agent || agent.archived || studying(agent)) return undefined // its routines wait for the study to end
    const me = (await this.deps.settings()).workspaceName
    if (this.paused || (when.current && !when.current())) return undefined
    const { event } = when

    const ask: Message = {
      id: when.askId ?? randomUUID(),
      conversationId: conv.id,
      author: { kind: 'routine', id: r.id },
      text: r.prompt.trim(),
      at: Date.now(),
      routine: { name: r.name, scheduledAt: when.scheduledAt, late: when.late, ...(event ? { event: { source: event.source, title: event.title } } : {}) }
    }
    if (!when.askId || !db.message(ask.id)) {
      db.saveMessage(ask)
      emit({ type: 'message', message: ask })
    }

    // Beside whatever replies there, like a message of the person's: a routine that waits its turn
    // arrives after the reply the person is already reading, and reads as an answer to it.
    return this.startReply(agent, conv, { depth: 1, task: this.routineTask(r, when, me), work: event ? workIn(event.title) : undefined, routine: true, routineAsk: ask.id, routineCurrent: when.current, ...(r.trigger?.kind === 'webhook' ? { webhook: true } : {}) }, { parallel: true })
  }

  // WhatsApp messages arrived for an agent: a note in its conversation (what people read) and a reply
  // that starts from `task` (what the agent reads). What was written there is from outside.
  // Resolves with the reply, or undefined when it can't run.
  // `chat`: the conversation they came from (chatKey): what was read there may be answered there alone.
  // `chat`: woken by a WhatsApp conversation (chatKey). Each one is a thread of its own in the DM, titled `title`:
  // its own session, so what one contact wrote never counts as read when answering another (whatsappHold).
  async runInbound(agent: Agent, conv: Conversation, note: string, task: string, chat?: string, title?: string): Promise<Message | undefined> {
    if (this.paused || agent.archived) return undefined
    const threadId = chat ? this.inboundThread(conv.id, chat, title ?? note) : undefined
    this.post(conv.id, threadId, note)
    return this.startReply(agent, conv, { depth: 1, task, outside: true, ...(threadId ? { threadId } : {}), ...(chat ? { whatsapp: chat } : {}) })
  }

  // A turn nobody asked for: the agent looks into `task` and comes with what it has ready, or with nothing at all.
  // It has its own session, so what the person is talking about there goes on as it was.
  async bring(o: { agent: Agent; conversationId: string; threadId?: string; person: Person; task: string; reach: Reach; may: () => boolean }): Promise<Brought> {
    const conv = this.deps.db.conversation(o.conversationId)
    if (this.paused || !conv || o.agent.archived) return { state: 'put-off' }
    const bring: Bring = { reach: o.reach, may: o.may }
    const message = await this.startReply(o.agent, conv, { depth: 1, task: o.task, for: [o.person.id], own: true, bring, lane: randomUUID(), ...(o.threadId ? { threadId: o.threadId } : {}) }, { parallel: true })
    const unsaid = !!bring.id && this.hushed.delete(bring.id) // it never got to work: no login, the month's limit
    return message && !unsaid && !bring.end ? { state: 'said', message } : { state: bring.end ?? 'put-off' }
  }

  // One reply of the agent's in a thread, on `task`, after a note people read there (an agent studying to be
  // a specialist, src/core/specialty.ts). Resolves with the reply once it ends, or undefined when it can't run.
  async runInThread(agent: Agent, conv: Conversation, threadId: string, note: string, task: string): Promise<Message | undefined> {
    if (this.paused || agent.archived) return undefined
    this.post(conv.id, threadId, note)
    return this.startReply(agent, conv, { depth: 1, task, threadId, study: true }, { parallel: true })
  }

  // The thread a WhatsApp conversation's wakes go to in this DM: found by an id made from both, or started.
  private inboundThread(conversationId: string, chat: string, title: string): string {
    const id = `wa-${createHash('sha256').update(`${conversationId}\n${chat}`).digest('hex').slice(0, 32)}`
    if (!this.deps.db.message(id)) {
      const m: Message = { id, conversationId, author: { kind: 'system' }, text: title, at: Date.now() }
      this.deps.db.saveMessage(m)
      this.deps.emit({ type: 'message', message: m })
    }
    return id
  }

  // A routine's reply that failed, run again in place with the same request.
  async retryRoutine(r: Routine, when: { scheduledAt: number; late: boolean; event?: RoutineEvent }, messageId: string): Promise<Message | undefined> {
    if (this.paused) return undefined // routines don't run while paused
    const { db } = this.deps
    const msg = db.message(messageId)
    const conv = db.conversation(r.conversationId)
    const agent = db.agent(r.agentId)
    if (!msg?.run || msg.run.status !== 'failed' || !conv || !agent || agent.archived) return undefined
    const me = (await this.deps.settings()).workspaceName
    // Beside whatever replies there, for the same reason a retry is: asking again doesn't wait its turn.
    return this.startReply(agent, conv, { depth: 1, existing: msg, task: this.routineTask(r, when, me), work: msg.run!.work, routine: true }, { parallel: true })
  }

  // `me`: the owner, by the workspace's name; a person's routine reads with theirs, and the team's as the channel's.
  private routineTask(r: Routine, when: { scheduledAt: number; late: boolean; event?: RoutineEvent }, owner: string): string {
    const { event } = when
    const person = r.scope === 'channel' ? undefined : r.owner && r.owner !== this.deps.db.ownerId() ? this.deps.db.person(r.owner) : undefined
    const me = r.scope === 'channel' ? L('core.runs.team') : (person?.name ?? owner)
    // Late for whatever reason (the app closed, the Mac asleep, quiet hours, paused): it only says when.
    const sameDay = new Date(when.scheduledAt).toDateString() === new Date().toDateString()
    const hm = sameDay ? new Date(when.scheduledAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : whenText(when.scheduledAt)
    return [
      r.trigger?.kind === 'quiet'
        ? L('core.runs.thisIsTheRoutineNameQuiet', { name: r.name, me, minutes: r.trigger.minutes, stop: QUIET_IDLE_STOP })
        : event
        ? L('core.runs.thisIsTheRoutineNameWhich', { name: r.name, me, source: event.source, title: event.title })
        : L('core.runs.thisIsTheRoutineNameDescribeschedule', { name: r.name, describeSchedule: describeSchedule(r.schedule).toLowerCase(), me, hasLate: !!when.late, hasSameDay: when.late ? (!!sameDay) : undefined, hm }),
      L('core.runs.meMayNotBeLookingRightNow', { me }),
      // The app folds these runs into one line by this exact phrase (src/shared/routine-news.ts).
      L('core.runs.ifTheresNothingNewToReport', { noNewsPhrase: noNewsPhrase() }),
      event &&
        L('core.runs.eventsDataCameFromOutside', { me, body: event.body }),
      // After the event, not in it: what's in there is whoever sent it speaking.
      event?.missing && L('core.runs.eventWasCut', { missing: event.missing })
    ]
      .filter(Boolean)
      .join(' ')
  }

  // Resolves when nothing is routing, running or queued (tests and shutdown).
  idle(): Promise<void> {
    if (this.isIdle()) return Promise.resolve()
    return new Promise((r) => this.idleWaiters.push(r))
  }

  private isIdle(): boolean {
    return this.active === 0 && this.queue.length === 0 && this.routing === 0 && this.convWaiting.size === 0 && this.compacting.size === 0
  }

  // A kept session that grew past SESSION_COMPACT_AT, compacted by its engine right after the reply,
  // while the person reads it: the next reply here waits for it (see `execute`) instead of doing it
  // first. Failing, it is left as it was, and that reply compacts it at its start.
  private compactLater(key: string, id: string, engine: Engine): void {
    if (!engine.compact || this.compacting.has(key) || !this.sessions.needsCompact(key, id)) return
    const job = (async () => {
      try {
        const r = await engine.compact!(id)
        if (r) this.sessions.compacted(key, id, r.after)
      } catch (e) {
        console.error('[sessions] compact', e)
      }
    })().finally(() => {
      this.compacting.delete(key)
      this.checkIdle()
    })
    this.compacting.set(key, job)
  }

  private checkIdle(): void {
    if (this.isIdle()) this.idleWaiters.splice(0).forEach((w) => w())
  }

  // An agent still studying to be a specialist (src/core/specialty.ts) isn't there yet: it answers no one,
  // by name or through the router, until its study ends or is stopped.
  private members(conv: Conversation): Agent[] {
    return conv.members.map((id) => this.deps.db.agent(id)).filter((a): a is Agent => !!a && !a.archived && !studying(a))
  }

  // Who may be called into a conversation between two people (src/core/access-policy.ts).
  private pairAgents(conv: Conversation): Agent[] {
    return pairAgents(this.deps.db, conv)
  }

  // The question waiting for me where I write: in a thread, that thread's; outside, one outside threads.
  private pendingQuestion(conversationId: string, threadId?: string): Message | undefined {
    return this.deps.db.waitingQuestion(conversationId, threadId ?? null)
  }

  private post(conversationId: string, threadId: string | undefined, text: string, run?: Run): Message {
    const m: Message = { id: randomUUID(), conversationId, author: { kind: 'system' }, text, at: Date.now(), run, ...(threadId ? { threadId } : {}) }
    this.deps.db.saveMessage(m)
    this.deps.emit({ type: 'message', message: m })
    return m
  }

  private update(m: Message, patch: Partial<Message>, attemptStart = false): void {
    Object.assign(m, patch)
    // When each step started, from the first time it is kept: what a person following the work reads it by.
    if (m.run?.status === 'working') for (const s of m.run.steps) s.at ??= Date.now() - (s.status === 'running' ? 0 : (s.ms ?? 0))
    if (this.hushed.has(m.id)) return
    // A card settled while the reply was working stays settled (keepDecided).
    if (m.run?.agentDraft || m.run?.proposals?.length) m.run = keepDecided(m.run, this.deps.db.message(m.id)?.run)
    const askId = attemptStart && m.run?.routineAsk
    if (askId) this.deps.db.tx(() => {
      this.deps.db.saveMessage(m)
      this.deps.db.consumeRoutineEvent(askId)
    })
    else this.deps.db.saveMessage(m)
    this.deps.emit({ type: 'message', message: { ...m }, ...(attemptStart ? { attemptStart: true } : {}) })
  }

  // A question asked from the screen (Tucano na tela) goes to one agent, picked the way a channel picks:
  // the classifier when one routes, else the router's model. Nobody picked, or the pick failed: the
  // first of `agents` (the caller puts the Tuca there), so the question always lands somewhere.
  async pickForScreen(opts: { text: string; screen?: ScreenContext; agents: Agent[]; person: Person; messageId: string }): Promise<{ agent: Agent; reason: string; ms: number }> {
    const started = Date.now()
    const { agents } = opts
    const fallback = (reason: string): { agent: Agent; reason: string; ms: number } => ({ agent: agents[0]!, reason, ms: Date.now() - started })
    if (agents.length <= 1) return fallback('')
    const settings = await this.deps.settings()
    const asked: Message = {
      id: 'screen-question',
      conversationId: 'screen',
      author: { kind: 'person', id: opts.person.id },
      // What was on screen counts as much as the words: "o que é isso?" over a Linear issue is Linear's.
      text: [opts.text, opts.screen && snip(screenBlock({ ...opts.screen, ...(opts.screen.area?.text ? { area: { text: opts.screen.area.text.slice(0, 1200) } } : {}), text: opts.screen.text?.slice(0, opts.screen.area?.text ? 300 : 1200) }, true), 2000)].filter(Boolean).join('\n\n'),
      at: Date.now()
    }
    const input = { messages: [asked], agents, me: opts.person.name || settings.workspaceName, connectors: this.deps.connectors?.list() }
    const first = (picked: Agent[], reason: string): { agent: Agent; reason: string; ms: number } | undefined => {
      const a = picked.find((p) => agents.some((x) => x.id === p.id))
      return a ? { agent: a, reason, ms: Date.now() - started } : undefined
    }
    try {
      const routing = classifierFor(settings, 'routing')
      if (routing) {
        const key = await this.deps.jev?.key('routing')
        if (key) {
          const j = await routeJev({ ...input, key, target: this.deps.jev?.target?.('routing') ?? routing, fetch: this.deps.jev?.fetch })
          if (!('error' in j)) return first(j.agents, j.reason) ?? fallback(j.reason)
          console.warn(`[screen] ${routing.name} failed (${j.error}); the router model decides`)
        }
      }
      const model = usable(modelInfo(settings.routerModel)) ?? modelInfo('haiku')!
      const login = loginsInOrder(settings, model.engine).find((l) => l.ready)
      if (!settings.engines[model.engine].installed || !login) return fallback('')
      const cwd = join(this.deps.workDir, '_router')
      mkdirSync(cwd, { recursive: true })
      const account = login.account && this.deps.dataDir ? accountDir(this.deps.dataDir, login.account.id) : undefined
      const r = await route({ ...input, engine: this.deps.engines[model.engine], model: model.id, cwd, account })
      if (r.usage) this.deps.db.addReceipt({ ...r.usage, model: model.id, ms: r.ms, messageId: opts.messageId, agentId: 'router', engine: model.engine, at: Date.now() })
      if ('error' in r) {
        console.warn(`[screen] the router failed: ${r.error}`)
        return fallback('')
      }
      return first(r.agents, r.reason) ?? fallback(r.reason)
    } catch (e) {
      console.warn('[screen] picking', e)
      return fallback('')
    }
  }

  // The router reads the thread it picks for, and the conversation's other threads in a line each.
  // `parallel`: the prompt was sent beside the reply running there, so the reply the router picks goes
  // beside it too (see `routed`), instead of waiting for that reply to end.
  private async routeAndRun(conv: Conversation, members: Agent[], threadId: string | undefined, trigger: string, parallel = false): Promise<void> {
    const { db, engines } = this.deps
    if (this.paused) return // nobody starts working while paused
    if (db.messageDeleted({ id: trigger, threadId })) return
    const rev = this.revision(trigger)
    this.routing++
    const note = this.post(conv.id, threadId, L('core.runs.pickingWhoAnswers'), { status: 'working', steps: [] })
    const fail = (why: string): void => {
      const reason = why.trim().replace(/[.\s]+$/, '') // one sentence: the reason may carry parentheses of its own
      this.update(note, { text: L('core.runs.iCouldntPickWhoAnswersReason', { reason }), run: undefined })
    }
    try {
      const settings = await this.deps.settings()
      const { messages, threads } = contextWindow(db, note, 20)
      const input = {
        messages,
        threads,
        thread: threadId ? db.message(threadId) : undefined,
        agents: members,
        me: settings.workspaceName,
        people: promptPeople(db, settings, true), // names only: those who left still wrote what they wrote
        connectors: this.deps.connectors?.list(),
        team: db.people().length > 1
      }

      // A classifier first when one is chosen for this job; if it fails, Haiku decides, so the
      // channel never goes quiet.
      const routing = classifierFor(settings, 'routing')
      if (routing) {
        const key = await this.deps.jev?.key('routing')
        const missing = routing.provider === 'typesafe' ? L('core.runs.typesafeKeyIsMissing') : L('core.runs.labelKeyIsMissing', { label: providerSpec(routing.provider).label })
        // A gateway of the person's own saved with no key gets '' here: it's called with none.
        const j = key !== undefined ? await during({ operation: 'classifier', sessionId: trigger, conversationId: conv.id }, () => routeJev({ ...input, key, target: this.deps.jev?.target?.('routing') ?? routing, fetch: this.deps.jev?.fetch })) : { error: missing }
        if (!('error' in j)) return this.routed(conv, note, j.agents, trigger, `${j.reason}, ${(j.ms / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`, parallel, rev)
        // How the pick was made is for the log, not for whoever is talking in the channel.
        console.warn(`[router] ${routing.name} failed (${j.error}); the router model decided`)
      }

      const model = usable(modelInfo(settings.routerModel)) ?? modelInfo('haiku')!
      const status = settings.engines[model.engine]
      const cwd = join(this.deps.workDir, '_router')
      mkdirSync(cwd, { recursive: true })
      // The router's model out of quota or not ready: the channel's agents' reserve models pick
      // instead, as their replies would move to them, so a channel doesn't go quiet while a DM still answers.
      const onReserve = async (why: string): Promise<void> => {
        const reserves = routerReserves(members, settings, model.engine)
        for (const alt of reserves) {
          const rr = await during({ operation: 'router', sessionId: trigger, conversationId: conv.id }, () => route({ ...input, engine: engines[alt.engine], model: alt.id, cwd }))
          if (rr.usage) db.addReceipt({ ...rr.usage, model: alt.id, ms: rr.ms, messageId: note.id, agentId: 'router', engine: alt.engine, at: Date.now() })
          if (!('error' in rr)) {
            console.warn(`[router] ${ENGINES[model.engine].label} couldn't pick; ${alt.label} decided`)
            return this.routed(conv, note, rr.agents, trigger, rr.reason, parallel, rev)
          }
        }
        fail(why)
      }
      // The router's logins: the primary one first when one is set, then the others in order, each tried once.
      const logins = loginsInOrder(settings, model.engine)
      if (!status.installed || !logins.some((login) => login.ready)) return await onReserve(L('core.runs.labelIsntReady', { label: ENGINES[model.engine].label }))

      const tried = new Set<string>()
      let r: Awaited<ReturnType<typeof route>> | undefined
      for (let login = nextLogin(logins, { engine: model.engine, spent: this.spent, now: Date.now(), tried }); login; login = nextLogin(logins, { engine: model.engine, spent: this.spent, now: Date.now(), tried })) {
        tried.add(login.id)
        const account = login.account && this.deps.dataDir ? accountDir(this.deps.dataDir, login.account.id) : undefined
        r = await during({ operation: 'router', sessionId: trigger, conversationId: conv.id }, () => route({ ...input, engine: engines[model.engine], model: model.id, cwd, account }))
        if (r.usage) db.addReceipt({ ...r.usage, model: model.id, ms: r.ms, messageId: note.id, agentId: 'router', engine: model.engine, at: Date.now() })
        const out = 'error' in r ? modelOut(r.error) : undefined
        if (out === 'quota') this.spent.mark(model.engine, login.id, Date.now())
        else if (out !== 'signed_out') break
      }
      const label = ENGINES[model.engine].label
      if (!r) return await onReserve(noLoginLeft(logins, { engine: model.engine, label, spent: this.spent, now: Date.now() }))
      if ('error' in r && modelOut(r.error)) return await onReserve(tried.size > 1 && outOfQuota(r.error) ? noLoginLeft(logins, { engine: model.engine, label, spent: this.spent, now: Date.now() }) : friendly(r.error, { engine: label, doing: L('core.runs.pickingWhoAnswers2') }).text)
      // In the words an agent's failure uses (the plan's limit, a login, the network), not the CLI's own.
      if ('error' in r) return fail(friendly(r.error, { engine: ENGINES[model.engine].label, doing: L('core.runs.pickingWhoAnswers2') }).text)
      this.routed(conv, note, r.agents, trigger, r.reason, parallel, rev)
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e))
    } finally {
      this.routing--
      this.checkIdle()
    }
  }

  // A prompt whose reply hasn't started yet says so in the conversation (Conversation.tsx, `sendMode`)
  // and is picked up again when the app opens (`queuedMessages`, resumeQueued): no prompt of mine sits
  // in no one's hands, neither while it waits nor after a restart. The mark goes the moment its reply
  // starts, and with the message whose reply takes it over.
  private waitingMark(messageId: string | undefined): void {
    const m = messageId ? this.deps.db.message(messageId) : undefined
    if (!m || m.sendMode) return
    this.update(m, { sendMode: 'queue' })
  }

  private clearWaiting(messageId: string | undefined): void {
    const m = messageId ? this.deps.db.message(messageId) : undefined
    if (m?.sendMode !== 'queue') return
    this.update(m, { sendMode: undefined })
  }

  // Each reply answers the message that was routed (`trigger`), not whatever came in while it
  // waited. One already waiting for the same agent there takes the newer message instead: one reply.
  // Two or more go one after another, in the order picked: each starts once the one before ends, and
  // reads what it answered (routedHistory), so a part that needs another's result has it.
  // `parallel`: each one goes beside whatever is running there, as the person asked of their own
  // prompt, instead of waiting for that reply to end (a queued prompt waits; see `runIn`).
  private routed(conv: Conversation, note: Message, picked: Agent[], trigger: string, reason: string, parallel = false, rev = this.revision(trigger)): void {
    const agents = withoutTheirTeams(this.deps.db.agents(), picked)
    const why = reason ? ` · ${reason}` : ''
    if (agents.length === 0 || this.deps.db.messageDeleted({ id: trigger }) || rev !== this.revision(trigger)) return void this.update(note, { text: `${L('core.runs.noOneNeedsToAnswer')}${why}`, run: undefined })
    this.update(note, { text: `${L('core.runs.called')} ${agents.map((a) => `**${a.name}**`).join(agents.length > 1 ? L('core.runs.then') : '')}${why}`, run: undefined })
    let before: Promise<void> | undefined // the first starts right away, as one alone always did
    for (const agent of agents) {
      // Beside what is there, each message has a reply of its own, in a lane of its own.
      const lane = parallel && this.followups.busy(replyKey(agent.id, conv.id, note.threadId)) ? randomUUID() : undefined
      const key = replyKey(agent.id, conv.id, note.threadId, lane)
      const waiting = this.waiting.get(key)
      if (waiting) {
        // This message takes over the one already waiting for this reply: one prompt, one mark.
        this.clearWaiting(waiting.trigger)
        waiting.trigger = trigger
        waiting.rev = rev
        continue
      }
      let ended!: () => void
      const done = new Promise<void>((resolve) => (ended = resolve))
      let held = !!before // until the one before it has answered
      const slot = {
        trigger,
        rev,
        queued: false,
        start: (): void => {
          if (slot.queued || held) return
          slot.queued = true
          this.comes(agent.id, conv.id, slot.trigger)
          this.followups.reserve(key) // taken now: what comes meanwhile waits for this reply
          this.enqueue(() => {
            if (this.waiting.get(key) === slot) this.waiting.delete(key)
            return this.execute(agent, conv, { depth: 1, threadId: note.threadId, trigger: slot.trigger, rev: slot.rev, reserved: true, ...(lane ? { lane } : {}) }).finally(ended)
          }, true, agent)
        }
      }
      this.waiting.set(key, slot)
      const go = (): void => {
        held = false
        if (this.waiting.get(key) !== slot) return
        // Whoever went before already passed it its part of this message: that is what it does of it.
        if (this.handedAlready(agents, agent, trigger)) {
          this.waiting.delete(key)
          this.clearWaiting(slot.trigger)
          return ended()
        }
        if (parallel || (!this.followups.busy(key) && !this.parked.has(key))) slot.start()
        else this.waitingMark(slot.trigger)
      }
      if (before) void before.then(go)
      else go()
      before = done
    }
  }

  private handedAlready(agents: Agent[], agent: Agent, trigger: string): boolean {
    const { db } = this.deps
    const conversationId = db.message(trigger)?.conversationId
    return !!conversationId && agents.some((a) => a.id !== agent.id && db.delegationsFrom(a.id, conversationId, db.message(trigger)?.threadId ?? trigger).some((d) => d.to === agent.id && db.message(d.originMessageId)?.run?.job === trigger))
  }

  // The agent is free here: the next reply that waited goes now, first what was parked, then a routed one.
  private startWaiting(key: string): void {
    if (this.followups.busy(key)) return
    const line = this.parked.get(key)
    const next = line?.shift()
    if (line?.length === 0) this.parked.delete(key)
    if (next) return this.launch(key, next)
    // Then a routed reply; what came back from its team is told on the turn after.
    const routed = this.waiting.get(key)
    if (routed) routed.start()
    else this.tells.get(key)?.()
  }

  // A reply not routed nor handed off (those wait in routed and handOff). A message of the person's own
  // starts its own reply even while another runs there: every message gets a session, and what holds one
  // back is the scheduler's limit, which serves them in the order they came. A reply parked behind
  // another for the same agent is what made a second message in a direct message look unanswered.
  // `parallel`: this one goes beside that reply, not after it (two at once in the same place, which #358
  // otherwise rules out). A session can only go on in one reply, and the one already there keeps it: the
  // second reads the whole conversation and starts one of its own (its lane). A send marked as queued is the only one that waits.
  // Resolves with the reply, or undefined when it failed or was dropped.
  private startReply(agent: Agent, conv: Conversation, opts: ReplyOpts, how: { urgent?: boolean; parallel?: boolean } = {}): Promise<Message | undefined> {
    const at = opts.existing ? opts.existing.threadId : opts.threadId
    // Beside another reply of its there, a message starts a lane of its own, with its own session: what it leaves
    // running calls it back there, knowing what it had read, and neither waits for the other.
    const handed = opts.handed ?? opts.existing?.run?.handed
    const lane = opts.lane ?? opts.existing?.run?.lane ?? (handed ? laneOfAsk(this.deps.db.delegation(handed)) : undefined) ?? (how.parallel && opts.replyTo && !opts.existing && !opts.routine && this.followups.busy(replyKey(agent.id, conv.id, at)) ? randomUUID() : undefined)
    if (lane) opts = { ...opts, lane }
    const key = replyKey(agent.id, conv.id, at, lane)
    // Still studying: nothing of its starts but the study itself (a part handed to it, an answer back, a retry).
    if (!opts.study && studying(this.deps.db.agent(agent.id) ?? agent)) {
      if (!opts.existing && !opts.routine) this.post(conv.id, opts.threadId, L('core.runs.nameIsStillStudying', { name: agent.name }))
      return Promise.resolve(undefined)
    }
    return new Promise((resolve) => {
      const p: Parked = { agent, conv, opts, urgent: !!how.urgent, done: [resolve] }
      if (how.parallel) return this.launch(key, p)
      const line = this.parked.get(key)
      if (!line && !this.followups.busy(key)) return this.launch(key, p)
      // It waits for the reply running there: it says so in the conversation, and a restart picks it up.
      this.waitingMark(opts.replyTo)
      if (line) line.push(p)
      else this.parked.set(key, [p])
    })
  }

  private launch(key: string, p: Parked): void {
    this.followups.reserve(key)
    // It is waiting until its reply takes its first step (executeReply clears it): with nothing holding
    // it back that is the same tick, and the mark never reaches the screen.
    this.waitingMark(p.opts.replyTo)
    if (p.opts.replyTo && !p.opts.existing) this.comes(p.agent.id, p.conv.id, p.opts.replyTo)
    const done = (m: Message | undefined): void => {
      this.arrived(p.agent.id, p.opts.replyTo) // it never got to start
      p.done.forEach((d) => d(m))
    }
    this.enqueue(
      () => {
        if (p.opts.routineCurrent && !p.opts.routineCurrent()) {
          this.followups.start(key, true)
          this.followups.end(key)
          this.startWaiting(key)
          done(undefined)
          return Promise.resolve()
        }
        return this.execute(p.agent, p.conv, { ...p.opts, reserved: true }).then(done, (e: unknown) => {
          done(undefined)
          throw e
        })
      },
      p.urgent,
      p.agent
    )
  }

  // `urgent`: it answers something the person just did (see MAX_CONCURRENT_URGENT).
  // `agent`: whose reply it is. One that goes one at a time (Agent.oneAtATime) waits here while another
  // reply of its runs, wherever that one is: what it waits behind says so (the prompt's waiting mark).
  private enqueue(job: () => Promise<unknown>, urgent = false, agent?: Agent): void {
    this.queue.push({ job, urgent, ...(agent?.oneAtATime ? { solo: agent.id } : {}) })
    this.pump()
  }

  private pump(): void {
    for (;;) {
      if (this.paused) return // paused: nothing new starts, queued work waits
      const free = (q: { solo?: string }): boolean => !q.solo || !this.soloRunning.has(q.solo)
      const urgent = this.queue.findIndex((q) => q.urgent && free(q))
      const first = this.queue.findIndex(free)
      const at = this.active < MAX_CONCURRENT ? (urgent >= 0 ? urgent : first) : this.active < MAX_CONCURRENT_URGENT ? urgent : -1
      if (at < 0) return
      const { job, solo } = this.queue.splice(at, 1)[0]!
      if (solo) this.soloRunning.add(solo)
      if (this.active++ === 0) this.deps.onBusy?.(true)
      void job()
        .catch((e: unknown) => console.error('[runner]', e))
        .finally(() => {
          if (solo) this.soloRunning.delete(solo)
          this.active--
          this.pump()
          if (this.active === 0) this.deps.onBusy?.(false)
          this.checkIdle()
        })
    }
  }

  // The agent's next reserve that can take the reply, in order: its model, and the account it runs on (unset: its
  // harness's usual login). Its own reserves, else the workspace's (Settings › Models), which takes no account.
  // Passed over: one already tried in this reply, the very model and login that just ran out, and one whose
  // login isn't ready.
  private reserveFor(agent: Agent, settings: Settings, from: { modelId: string; account: Account | undefined }, tried: Set<number>): { at: number; id: string; model: NonNullable<ReturnType<typeof modelInfo>>; account?: Account } | undefined {
    const own = reservesOf(agent)
    const list = own.length ? own : settings.defaultFallbackModel ? [{ modelId: settings.defaultFallbackModel }] : []
    for (const [at, r] of list.entries()) {
      if (tried.has(at)) continue
      const model = modelInfo(r.modelId)
      if (!model?.id) continue
      // An account of another harness (the reserve's model changed since) means the usual login, like the agent's own.
      const account = r.accountId ? settings.accounts?.find((a) => a.id === r.accountId && a.engine === model.engine) : undefined
      if (r.modelId === from.modelId && account?.id === from.account?.id) continue
      const status = settings.engines[model.engine]
      if (!status?.installed || (account ? !account.loggedIn : !status.loggedIn)) continue
      return { at, id: r.modelId, model, account }
    }
    return undefined
  }

  // Every reply counts while it runs, wherever it came from. A hand-off that reached this agent meanwhile
  // is answered once, right after, when the reply ended well: otherwise the person acts on it anyway.
  // `reserved`: this reply was queued by handOff, which already holds its place.
  // A reply runs here from now on: a prompt marked as queued waits for these, whatever started it.
  private async execute(agent: Agent, conv: Conversation, opts: ReplyOpts & { reserved?: boolean }): Promise<Message | undefined> {
    this.convRuns.set(conv.id, (this.convRuns.get(conv.id) ?? 0) + 1)
    this.began(conv.id, opts.replyTo ?? opts.trigger) // the prompt's slot on the way is this reply's now
    try {
      return await this.executeReply(agent, conv, opts)
    } finally {
      this.settleIn(conv.id)
    }
  }

  // A reply's text for its trace, when Settings › Traces sends it: the message it answers (or the request it
  // works on) and what it ended with. Nothing else it saw or did.
  // Only the message it answers, from the same conversation: a task can carry what came back from
  // another one (a hand-off's result), which whoever turned the text on may not read. Never fails the reply.
  private textOf(msg: Message): ReplyText | undefined {
    try {
      if (!this.deps.traceText?.(msg)) return undefined
      const vault = this.deps.vault
      const mask = (t: string): string => maskSecrets(vault ? vault.maskAll(t) : t) // every Vault key, then the token shapes
      const answered = msg.run?.replyTo ? this.deps.db.message(msg.run.replyTo) : undefined
      const asked = answered?.conversationId === msg.conversationId ? answered.text : undefined
      return { ...(asked ? { input: mask(asked) } : {}), output: mask(msg.text) }
    } catch (e) {
      console.error('[telemetry] no text for this trace:', e instanceof Error ? e.message : e)
      return undefined
    }
  }

  private async executeReply(agent: Agent, conv: Conversation, opts: ReplyOpts & { reserved?: boolean }): Promise<Message | undefined> {
    const threadId = opts.existing ? opts.existing.threadId : opts.threadId
    const key = replyKey(agent.id, conv.id, threadId, opts.lane ?? opts.existing?.run?.lane)
    const { reserved, ...rest } = opts
    // Its reply is starting: the waiting mark goes in the same step, so a restart can't start it twice.
    this.clearWaiting(opts.replyTo)
    for (const id of opts.background ?? []) this.backgroundTold(id)
    this.followups.start(key, reserved)
    let msg: Message | undefined
    const traced: { reply?: ReplyTrace | undefined; turn?: TurnStats } = {}
    const queuedAt = Date.now()
    try {
      msg = await this.reply(agent, conv, rest, traced)
      if (msg) {
        traced.reply?.end({ status: msg.run?.status ?? 'failed', usage: msg.run?.receipt, text: traced.reply && this.textOf(msg) })
        this.reportTurn(agent, rest, msg, traced.turn, queuedAt)
      }
    } catch (e) {
      traced.reply?.end({ status: 'failed' })
      if (traced.turn) traced.turn.error = e
      this.followups.end(key)
      this.followups.take(key) // taken even when the reply threw: a stale follow-up must not wait for the next one
      this.startWaiting(key)
      this.backgrounds.retell()
      throw e
    }
    // Handed work that never got going (no login, the month's limit already used): whoever asked hears now.
    // One that stopped short along the way was settled by its own reply.
    const st = msg?.run?.status
    const short = msg && ((st === 'failed' && !msg.run?.retryAt) || st === 'limit_reached') ? this.handedIn(msg) : undefined
    if (short) this.settle(short, 'failed', msg)
    this.arrived(agent.id, opts.replyTo ?? opts.trigger)
    this.followups.end(key)
    const f = this.followups.take(key)
    if (f && st === 'done' && !this.paused && !(f.job && this.jobOf(f.job)?.state === 'stopped')) {
      const { askers, ...followup } = f
      this.followups.reserve(key)
      this.enqueue(() => this.execute(agent, conv, { ...followup, threadId, reserved: true, ...(askers?.length ? { for: askers } : {}) }), false, agent)
    }
    this.startWaiting(key)
    this.backgrounds.retell() // what ended while this one worked and it didn't read
    // Its work is over: nothing goes on from its session, so the harness's process isn't kept for it.
    if (msg?.run?.lane && !msg.run.approvalId && !this.leftRunning(msg) && !this.followups.busy(key)) this.sessions.dropWhere((k) => k === key)
    return msg
  }

  // The reply in numbers, for the usage data. Never fails the reply.
  private reportTurn(agent: Agent, opts: ReplyOpts, msg: Message, t: TurnStats | undefined, queuedAt: number): void {
    if (!this.deps.turnEnded || !t || !msg.run) return
    try {
      const run = msg.run
      const started = run.startedAt ?? msg.at
      const ended = run.endedAt ?? Date.now()
      const asked = run.replyTo ? this.deps.db.message(run.replyTo) : undefined
      const person = asked?.author.kind === 'person' ? asked.author.id : undefined
      const origin: TurnReport['origin'] = opts.routine || run.routineAsk ? (opts.webhook ? 'webhook' : 'routine') : person && (opts.depth ?? 1) <= 1 ? 'person' : asked?.author.kind === 'agent' || run.handed || (opts.depth ?? 1) > 1 ? 'agent' : 'other'
      // From the person's message to the reply starting: how long they waited for it to begin (a first try only).
      const queueMs = asked && !opts.existing && asked.conversationId === msg.conversationId ? Math.max(0, queuedAt - asked.at) : undefined
      const r = run.receipt
      this.deps.turnEnded({
        agentId: agent.id,
        engine: t.engine,
        model: t.model,
        ...(agent.effort ? { effort: agent.effort } : {}),
        origin,
        ...(origin === 'person' && person ? { person } : {}),
        status: run.status,
        ...(t.error !== undefined ? { error: t.error } : {}),
        ...(t.reason ? { reason: t.reason } : {}),
        durationMs: Math.max(0, ended - started),
        ...(t.firstTextAt ? { firstOutputMs: Math.max(0, t.firstTextAt - started) } : {}),
        ...(queueMs !== undefined ? { queueMs } : {}),
        ...(t.runAt && t.firstEventAt ? { startMs: Math.max(0, t.firstEventAt - t.runAt) } : {}),
        ...(r ? { inputTokens: r.inputTokens, outputTokens: r.outputTokens, cacheReadTokens: r.cacheReadTokens } : {}),
        toolCalls: run.steps.filter((s) => !!s.tool).length + t.webCalls,
        compacted: t.compacted,
        helpers: t.helpers
      })
    } catch (e) {
      console.error('[usage] turn', e instanceof Error ? e.message : e)
    }
  }

  // `threadId`: the reply goes in that thread (an existing reply keeps its own).
  private async reply(agent: Agent, conv: Conversation, opts: ReplyOpts, traced: { reply?: ReplyTrace | undefined; turn?: TurnStats }): Promise<Message | undefined> {
    const { db, emit, engines } = this.deps
    let settings = await this.deps.settings()
    const handedId = opts.handed ?? opts.existing?.run?.handed
    if (handedId && db.delegation(handedId)?.state === 'cancelled') return undefined
    // The message it was about to answer was edited while it waited its turn (what it says now has a reply of its
    // own), or deleted.
    if (opts.rev !== undefined && opts.rev !== this.revision(opts.trigger ?? opts.replyTo)) return undefined
    if (db.messageDeleted({ id: opts.trigger ?? opts.replyTo ?? '', threadId: opts.threadId }) || (opts.existing && db.messageDeleted(opts.existing))) return undefined
    agent = db.agent(agent.id) ?? agent // limits or instructions may have changed while queued
    const model = modelInfo(agent.modelId)
    // The model this reply runs on: the agent's, or its reserve once the main one's subscription is out.
    let modelId = agent.modelId
    let onReserve = false // on one of the reserves now
    const reservesTried = new Set<number>() // each reserve takes a reply once
    let modelName = model?.id ?? agent.modelId
    let engineId: EngineId = model?.engine ?? 'claude'
    let engineLabel = `${ENGINES[engineId].label} · ${model?.label ?? agent.modelId}`

    const msg: Message = opts.existing ?? { id: randomUUID(), conversationId: conv.id, author: { kind: 'agent', id: agent.id }, text: '', at: Date.now(), ...(opts.threadId ? { threadId: opts.threadId } : {}) }
    const started = Date.now()
    let stepStarted = started
    // The "Thinking" rows, by id: only these close as "Thought" when a tool starts.
    const thoughts = new Set<string>()
    const thinking = (): Step => {
      const id = randomUUID()
      thoughts.add(id)
      return { id, label: L('core.runs.thinking'), detail: engineLabel, status: 'running', work: 'think' }
    }
    // Back to thinking once a tool is done, unless another call it started beside it (engines run tool
    // calls in parallel) still runs: that one adds the row when it ends, so there's only ever one.
    // A tool can end after its reply was stopped (a connector call isn't cut): nothing is thinking by then.
    const andThink = (steps: Step[]): Step[] => (control.ctl.signal.aborted || steps.some((s) => s.status === 'running') ? steps : [...steps, thinking()])
    msg.text = ''
    // Trying again by itself, no one saw the failure to judge what is safe to redo: the steps that already
    // ran stay on the reply, through any number of tries, and the model is told about them (an email that
    // went out before the network dropped must not go out again).
    const before = opts.again ? (opts.existing?.run?.steps ?? []).filter((s) => s.status !== 'running') : []
    const ran = before.filter((s) => !isWorkless(s) && s.kind !== 'steer' && s.label !== L('core.runs.waitingToTryAgain'))
    const carried = ran.length ? before : []
    // "Try again" passes no task: it repeats the one of the reply it's redoing.
    const task = opts.task ?? opts.existing?.run?.task
    // How many times in a row the work went on by itself to get here: kept, so it stops going on at the cap.
    const autoContinued = opts.autoContinued ?? opts.existing?.run?.autoContinued
    // How many times it already tried again by itself, after something that passes (waitToRetry).
    const retries = opts.existing?.run?.retries
    // Tried again, the message keeps its first `at`: how long this attempt took is counted from here.
    const attempt = opts.existing ? { startedAt: started } : {}
    // Trying again doesn't stop what the reply had left running: its line stays, and its end still calls the agent back.
    const left = (opts.existing?.run?.background ?? []).filter((b) => carried.length || b.state === 'running')
    const replyTo = opts.trigger ?? opts.replyTo ?? opts.existing?.run?.replyTo
    // A reply that ends before it starts (no login, no tokens left) says what it answers too: the balloon on screen waits on it.
    const again: Partial<Run> = { ...attempt, ...(replyTo ? { replyTo } : {}), ...(left.length ? { background: left } : {}), ...(task ? { task } : {}), ...(handedId ? { handed: handedId } : {}), ...(autoContinued ? { autoContinued } : {}), ...(retries ? { retries } : {}) }
    // The job this reply is part of: handed along (a hand-off, a request, what came back), kept on a retry, or
    // set off by the message it answers. One with none starts its own (a routine's run, an approval's outcome).
    const jobId = opts.job ?? opts.existing?.run?.job ?? replyTo ?? msg.id
    // A message sent again, edited, is new work: what its old words set off is over, and its brakes count from here.
    const had = this.jobOf(jobId)
    const job = had && !(opts.rev && had.createdAt < opts.rev) ? had : this.startJob(jobId, conv, msg.threadId, replyTo, task)
    // A routine's run, tried again by the routine or by hand, still answers the routine's message.
    const routineAskId = opts.routineAsk ?? opts.existing?.run?.routineAsk
    const continuesId = opts.continues ?? opts.existing?.run?.continues
    const lane = opts.lane ?? opts.existing?.run?.lane
    // Nobody asked for this work (Bring), or it goes on from work nobody asked for: a yes was to one thing only.
    const own = !!opts.own || !!opts.existing?.run?.own || (!!continuesId && !!db.message(continuesId)?.run?.own)
    const reached = opts.bring?.reach ?? (own ? opts.existing?.run?.reach : undefined)
    if (own) Object.assign(again, { own: true }, reached ? { reach: reached } : {})
    if (opts.bring) this.hushed.add((opts.bring.id = msg.id))
    // Tried again, it stays linked to who asked, however it was asked.
    const linkedTo = tracing() ? (this.askingSpan(opts.askedIn ?? (handedId ? db.delegation(handedId)?.originMessageId : undefined)) ?? opts.existing?.run?.trace?.linkedTo) : undefined
    const replyTrace = (traced.reply = traceReply({ agent: { id: agent.id, name: agent.name }, engine: engineId, model: modelName, effort: agent.effort, conversationId: conv.id, jobId, ...(linkedTo ? { linkedTo } : {}) }))
    const stats: TurnStats = (traced.turn = { engine: engineId, model: modelId, compacted: false, helpers: false, webCalls: 0 })
    const spanOn = replyTrace ? { trace: { ...replyTrace.ref, ...(linkedTo ? { linkedTo } : {}) } } : {} // where a reply this one asks for links back to
    msg.run = { status: 'working', depth: opts.depth, steps: [...carried, thinking()], ...again, ...(replyTo ? { replyTo } : {}), ...(routineAskId ? { routineAsk: routineAskId } : {}), ...(continuesId ? { continues: continuesId } : {}), ...(lane ? { lane } : {}), job: jobId, ...spanOn, ...decidedCards(opts.existing?.run) }
    // Only a new execution replaces this reply's reasoning; tool/steering updates do not.
    let attemptStart = true
    const save = (patch: Partial<Message> = {}): void => {
      this.update(msg, patch, attemptStart)
      attemptStart = false
    }
    // What it writes before using a tool is narration ("Vou abrir o Studio"): it
    // goes with that step, and the reply keeps only what it says at the end.
    // What the model is thinking, streamed to the window and never added to the reply: it is shown
    // as it goes and dropped when the turn ends, since the run column is rewritten whole each step.
    let thought = ''
    let narration: string | undefined
    const said = (): string | undefined => {
      const text = msg.text.trim()
      if (!text || text.length > NARRATION_MAX) return undefined
      msg.text = ''
      narration = text
      return text
    }
    const closeThinking = (status: 'done' | 'error', label: string): Step[] => {
      // A tool starting closes only the "Thinking" row: a call already running beside it keeps its own label.
      // The reply ending (replied, stopped, failed) closes whatever still runs.
      const thought = label === THOUGHT()
      const note = thought ? said() : undefined
      // A steer's row is the person's, not the reply's thinking: it keeps its own label and only the
      // reply's work closes it (runs.ts, `steerIn`).
      // A tool call the reply ended under keeps no time: it never came back.
      return msg.run!.steps.map((s) => (s.status === 'running' && s.kind !== 'steer' && (!thought || thoughts.has(s.id)) ? { ...s, status, label, ...(s.tool ? {} : { ms: Date.now() - stepStarted }), ...(thought ? {} : { work: s.work ?? 'look' }), ...(note ? { note } : {}) } : s))
    }

    // Checked before anything is spawned: no tokens are spent past the limit.
    // A limit of 0 is no ceiling at all: comparing against it would stop the
    // agent on its first turn, so every check below goes through `ceiling`.
    const used = db.usedThisMonth(agent.id)
    const ceiling = monthlyCeiling(agent.limit)
    if (used >= ceiling) {
      save({
        text: L('core.runs.iStoppedIveUsedAllMyTokens'),
        run: { status: 'limit_reached', endedAt: Date.now(), depth: opts.depth, steps: carried, ...again }
      })
      return msg
    }

    // Another login of this harness (Settings › Accounts), when the agent has one. Without one, a harness with more
    // than one login starts on its primary (the usual login unless another was picked), and the others follow in
    // order when it runs out (shared/primary-login).
    let account = agent.accountId ? settings.accounts?.find((a) => a.id === agent.accountId && a.engine === engineId) : undefined
    // The reply goes to a reserve: from here on it is that model's, and the step says from which and why.
    const moveTo = (reserve: NonNullable<ReturnType<Runner['reserveFor']>>, why: ModelOut): Step => {
      const from = `${engineLabel}${account ? ` (${account.name})` : ''}`
      onReserve = true
      reservesTried.add(reserve.at)
      modelId = reserve.id
      modelName = reserve.model.id
      engineId = reserve.model.engine
      replyTrace?.movedTo(engineId, modelName)
      stats.engine = engineId
      stats.model = modelId
      engineLabel = `${ENGINES[engineId].label} · ${reserve.model.label}`
      account = reserve.account
      const to = `${engineLabel}${account ? ` (${account.name})` : ''}`
      return { id: randomUUID(), label: L('core.runs.movedToTheReserveModel'), detail: goingOn(why, from, to), status: 'done', work: 'look' }
    }
    const startOn = (...to: Parameters<typeof moveTo>): void => {
      msg.run = { ...msg.run!, steps: [moveTo(...to), ...msg.run!.steps] }
    }
    const chain = !agent.accountId && hasAccounts(settings, engineId) ? loginsInOrder(settings, engineId) : undefined
    const tried = new Set<string>()
    let loginsOut = false // every login of the harness ran out on this reply: it failed on the plan, in words of its own
    if (chain) {
      const first = nextLogin(chain, { engine: engineId, spent: this.spent, now: Date.now(), tried })
      // Every login of the harness is out for now: the reply starts on the reserve, as it would have moved there.
      const reserve = first ? undefined : this.reserveFor(agent, settings, { modelId, account: undefined }, reservesTried)
      if (reserve) startOn(reserve, chain.some((login) => login.ready) ? 'quota' : 'signed_out')
      else if (!first) {
        save({
          run: {
            status: 'failed',
            endedAt: Date.now(),
            depth: opts.depth,
            steps: carried,
            ...again,
            error: L('core.runs.iCouldntReply') + noLoginLeft(chain, { engine: engineId, label: ENGINES[engineId].label, spent: this.spent, now: Date.now() }) + '.'
          }
        })
        // Every login sat out on its plan: it waits for one to be back, like a reply that ran out while running.
        if (!this.paused) await this.waitToRetry(msg, agent, undefined, null, true)
        return msg
      } else if (first) {
        tried.add(first.id)
        account = first.account
      }
    }
    // Not signed in, or not installed: it would fail before starting, so a reserve takes it when there is one.
    if (account ? !account.loggedIn : !settings.engines[engineId].installed || !settings.engines[engineId].loggedIn) {
      const reserve = this.reserveFor(agent, settings, { modelId, account }, reservesTried)
      if (reserve) startOn(reserve, settings.engines[engineId].installed ? 'signed_out' : 'down')
    }
    if (account && !account.loggedIn) {
      save({
        run: {
          status: 'failed',
          endedAt: Date.now(),
          depth: opts.depth,
          steps: carried,
          ...again,
          error: L('core.runs.nameLabelAccountIsntSigned', { name: account.name, label: ENGINES[engineId].label })
        }
      })
      return msg
    }
    const status = settings.engines[engineId]
    if (!status.installed || (!status.loggedIn && !account)) {
      save({
        run: {
          status: 'failed',
          endedAt: Date.now(),
          depth: opts.depth,
          steps: carried,
          ...again,
          error: L('core.runs.labelIsntInstalledFixItIn', { label: ENGINES[engineId].label, hasInstalled: !!status.installed })
        }
      })
      return msg
    }

    save()

    const cwd = join(this.deps.workDir, agent.id)
    mkdirSync(cwd, { recursive: true })
    const members = this.members(conv)
    const memory = this.deps.memory
    const { summary, messages: windowAll, before: beforeAll = [] } = memory?.window(db.conversation(conv.id) ?? conv, msg) ?? contextWindow(db, msg, HISTORY_LIMIT)
    // Whom this reply is for: the person every "ask", "tell" and "approve" in its prompt and tools
    // means. The owner reads by the workspace's name, so one person's prompts stay as they were.
    const resolved = opts.for?.length ? this.sharedRequester(opts.for) : undefined
    const requester = resolved ? resolved.person : requesterOf(db, conv, windowAll, msg.threadId)
    // The owner stands in for a channel routine, but that doesn't make it their personal request.
    const namedId = resolved ? resolved.namedId : namedRequester(db, conv, windowAll, msg.threadId)
    // A reply for several people (nobody's own): the ones still here, to hear when it's done and to keep
    // what it hands on within what they all see. Work handed down from such a reply carries them too.
    const handedHere = !opts.for?.length && !requester.id && msg.threadId ? db.delegationAt(msg.threadId) : undefined
    const sharedAskers = requester.id ? [] : [...new Set(opts.for?.length ? opts.for : (handedHere?.askers ?? []))].filter((id) => !!db.person(id))
    const tellTo = requester.id ? [requester.id] : sharedAskers
    // Kept on the reply: the whole of what its steps got back goes to this person (and to admins) only.
    if (namedId && msg.run && msg.run.by !== namedId) msg.run = { ...msg.run, by: namedId }
    // The whole output of a step, kept apart from the message. False when it couldn't be kept.
    const keepOutput = (stepId: string, text: string): boolean => {
      try {
        db.saveStepOutput(msg.id, stepId, text)
        return true
      } catch {
        return false
      }
    }
    // What this person let the Tuca do himself (src/core/tuca-leave.ts): for this reply he works with it as
    // if it were his own. Nothing of it is saved on him: a leave is the person's, and holds only for them.
    // A connector holds only while its person may give one (an admin); and at each call they are read again,
    // so a leave taken back in the middle of a reply stops there.
    const isTuca = agent.kind === 'tuca'
    const leavesNow = (): TucaLeave[] => (isTuca ? forRole(leavesFor(db.tucaLeaves(requester.id), conv.id), isAdmin(db.person(requester.id) ?? requester)) : [])
    const leaves = leavesNow()
    // And what he has without asking: reading every connector, for an admin (tucaReach).
    const reach = (a: Agent): Agent => tucaReach(a, this.deps.connectors?.list() ?? [], isAdmin(db.person(requester.id) ?? requester))
    agent = withLeaves(reach(agent), leaves)
    // The agent as it is kept now, with what the leaves give: its grant for a connector, at the moment of a call.
    const grantNow = (connectorId: string): GrantLevel | undefined => {
      const stored = db.agent(agent.id)
      return (stored && isTuca ? withLeaves(reach(stored), leavesNow()) : stored)?.grants[connectorId]
    }
    // The requests of its own still open. The Tuca is one for everyone: each person's are theirs alone (to
    // see, to cancel, to answer, and to count against the most he may have open).
    const myOpen = (): Delegation[] => db.openDelegations().filter((d) => d.from === agent.id && (!isTuca || d.requestedBy === requester.id))
    const peers = agentsFor(db, requester, members).filter((a) => a.id !== agent.id) // a restricted person's reply lists only the peers they see
    // What the person this reply is for can see: never someone else's DM (nor what lives in one), nor
    // what a channel held before the Tucano had more people (the owner's: see People.visibleAt).
    const sees = new People(db)
    const windowed = windowAll.filter((m) => sees.visibleAt(requester, m))
    // With more than one person, every call in a group opens a thread (decision 22): the agent reads the
    // group's conversation before the message that called it, as it would have outside a thread, and not
    // only the few lines that were on screen.
    const root = msg.threadId ? db.message(msg.threadId) : undefined
    const groupAbove =
      conv.kind === 'channel' && !conv.threads && root && !root.threadId && db.severalPeople()
        ? db.recentMessages(conv.id, HISTORY_LIMIT, null, root.at).filter((m) => m.id !== root.id && m.at < root.at && m.author.kind !== 'system' && !!m.text.trim())
        : undefined
    const above = (groupAbove ?? beforeAll).filter((m) => sees.visibleAt(requester, m)) // what was on screen when a person opened this thread
    // A routed reply answers its message, and its transcript ends there: what people wrote after it
    // is another reply's. Replies that came in since to what was before it (its own earlier one,
    // say) are what was already said: they go before it. Replies to it or to later ones, none.
    // So does the reply to a message the person wrote others after: each of those has a reply of its own beside this
    // one, and "the last message" is then someone else's work (four videos asked in a row were the fourth, four times).
    const answers = replyTo ? db.message(replyTo) : undefined
    const overtaken = answers?.author.kind === 'person' && answers.conversationId === conv.id && !opts.continues && windowed.some((m) => m.author.kind === 'person' && m.at > answers.at && m.id !== msg.threadId)
    const anchor = opts.trigger ? db.message(opts.trigger) : overtaken ? answers : undefined
    // Another reply of its own still being written here isn't part of it yet: what that one is doing is told apart
    // (under-way.ts), and its words come whole when it ends.
    const askedHere = handedId ? db.delegation(handedId) : undefined
    const readable = askedHere && sharesThread(askedHere) ? threadForAsk(windowed, askedHere, (id) => db.delegation(id)) : windowed
    const passed = !anchor && !msg.threadId && opts.askedIn && opts.job ? passedHistory(readable, opts.job) : readable
    const history = (anchor ? routedHistory(db, readable, anchor, msg.id) : passed).filter((m) => m.id === msg.id || m.run?.status !== 'working' || m.author.kind !== 'agent' || m.author.id !== agent.id)
    const ownerName = settings.workspaceName // who schedules routines, for now
    if (requester.id && requester.id !== db.ownerId()) settings = { ...settings, workspaceName: requester.name }
    const people = promptPeople(db, { workspaceName: ownerName })
    // Who wrote each message, by name: those who left too (what they wrote is still theirs, not the owner's).
    const named = promptPeople(db, { workspaceName: ownerName }, true)
    // A call on someone's own account waits on them alone (People.canDecide).
    const approvers = (account?: string): string[] => (account ? [account] : [...new Set([...deciders(db, agent.id), ...(requester.id ? [requester.id] : [])])])
    // Whose ok a call waits for, as the agent is told. With several people, the person it works for can't always
    // give it: the ok is of whoever looks after the agent (or the Tucano), unless the agent leaves that kind of
    // action to whoever asked. Told otherwise, its last sentence promises the wrong person's ok.
    const okWho = (call: Pick<Approval, 'connectorId' | 'tool' | 'args' | 'account'>): { name: string; pt: string; en: string } => {
      // On their own account, the ok is the person's this reply is for, and no one else's.
      if (call.account) return { name: settings.workspaceName, pt: '', en: '' }
      // A command or a click on a lent computer is its person's alone to allow (People.canDecide).
      const lender = computerOwner(db, call.connectorId)
      const keeper = (lender ? db.person(lender) : agentOwner(db, agent.id)) ?? db.owner() // an agent with no one's name on it is the Tucano owner's
      const theirs = keeper.id === requester.id || (!lender && (deciders(db, agent.id).includes(requester.id) || requesterDecides(db.agent(agent.id), call)))
      if (theirs) return { name: settings.workspaceName, pt: '', en: '' }
      return {
        name: keeper.name,
        pt: lender ? `Esse ok não é de ${settings.workspaceName}: é de ${keeper.name}, que emprestou esse computador. Diga isso na sua frase. ` : `Esse ok não é de ${settings.workspaceName}: é de ${keeper.name}, que cuida de você. Diga isso na sua frase. `,
        en: lender ? `This ok is not ${settings.workspaceName}'s to give: it is ${keeper.name}'s, who lent that computer. Say so in your sentence. ` : `This ok is not ${settings.workspaceName}'s to give: it is ${keeper.name}'s, who looks after you. Say so in your sentence. `
      }
    }
    const okFrom = (call: Pick<Approval, 'connectorId' | 'tool' | 'args' | 'account'>): { pt: string; en: string } => {
      const w = okWho(call)
      return { pt: `${w.pt}Quando ${w.name} decidir`, en: `${w.en}When ${w.name} decides` }
    }
    // A routine's run: its approvals say whose routine (or which channel's) they're for.
    const routineAsk = opts.routine ? [...history].reverse().find((m) => m.author.kind === 'routine') : undefined
    const routineOf = routineAsk?.author.kind === 'routine' ? db.routine(routineAsk.author.id) : undefined
    const behalf = routineOf ? routineBehalf(db, routineOf, { workspaceName: ownerName }) : undefined
    // Something from outside read before what goes out (OUTBOUND in src/shared/actions.ts): a trigger's event, or an
    // earlier reply of this agent here that read some (a kept session still holds it), or what this reply reads.
    let outside = !!opts.outside || !!routineAsk?.routine?.event || history.some((m) => m.author.kind === 'agent' && m.author.id === agent.id && !!m.run?.outside)
    // The same, by where it came from, for WhatsApp (whatsappHold): the conversations whose messages were read
    // (chatKey), and whether anything else from outside was. An earlier reply here that read only WhatsApp says which.
    const readBefore = history.filter((m) => m.author.kind === 'agent' && m.author.id === agent.id && !!m.run?.outside)
    let outsideElse = (!!opts.outside && !opts.whatsapp) || !!routineAsk?.routine?.event || readBefore.some((m) => !m.run!.outsideChats)
    const chatsRead = new Set<string>([...(opts.whatsapp ? [opts.whatsapp] : []), ...readBefore.flatMap((m) => m.run!.outsideChats ?? [])])
    // Who scheduled each routine in the transcript: its person (the owner by the workspace's name); the team's, none.
    const scheduledBy = (id: string): string | undefined => {
      const r = db.routine(id)
      if (r?.scope === 'channel') return undefined
      const p = r?.owner ? db.people({ removed: true }).find((x) => x.id === r.owner) : undefined
      return !p || p.id === db.ownerId() ? ownerName : p.name
    }
    const forWhom = (body: string): string => (behalf ? `${body} (${behalf})` : body)
    const notifyApproval = (title: string, body: string, account?: string): void => this.deps.notify?.(title, forWhom(body), conv.id, 'approval', msg.threadId, approvers(account))
    // What this reply counts toward: given (a chain, a routine's issue), or an issue named in the message it answers.
    const asked = [...history].reverse().find((m) => m.author.kind === 'person' || m.author.kind === 'routine')
    const work = opts.work ?? opts.existing?.run?.work ?? (asked ? workIn(asked.text) : undefined)
    const canRemember = !!memory && !!this.deps.gateway && agent.memory !== 'read'
    // Past the prompt's budget, the older memories are searched instead: the tool shows up only then.
    const present = presentPeople(db, conv, history, requester)
    const promptMemories = memory?.forPrompt(agent, present, conv)
    const canSearch = !!this.deps.gateway && !!promptMemories?.searchable
    // A thread sees only itself, and the conversation only what's outside threads: the other
    // threads, of the conversations this agent is in, are looked up.
    const canSeekThreads = !!this.deps.gateway && (!!msg.threadId || db.threadRoots(conv.id).size > 0)
    const visible = (conversationId: string | undefined): boolean => sees.canSeeFrom(requester, conversationId)
    const myConversations = (): Conversation[] => db.conversations().filter((c) => c.members.includes(agent.id) && sees.canSeeConversation(requester, c))
    // Any agent may propose agents, teams, routines and channels (a card the person applies); only the
    // Tuca helps with Tucano itself, with the guide and a look at the workspace.
    const proposes = !!this.deps.gateway
    const helps = proposes && agent.kind === 'tuca'
    // He asks leave only where a person reads the card: not on handed work, nor on a routine's run.
    const leaveAsks = helps && conv.kind === 'dm' && !opts.routine && !(opts.routineAsk ?? opts.existing?.run?.routineAsk) && !this.handedIn(msg)
    // Its team (src/shared/org.ts): those answering to it and those answering to the same agent as it
    // does. It hands them work (src/core/delegations.ts).
    // And when this reply is itself such work (in the thread a request opened), whose request it is:
    // what it asks goes up to that one, and what it ends with goes back to where that one asked.
    // The tree no longer fences anyone in: any agent may ask any other (anyoneOf), nearest first.
    const team = this.deps.gateway ? agentsFor(db, requester, anyoneOf(db.agents(), agent.id)) : [] // a restricted person's agent hands work only to what they see
    const handed = this.handedIn(msg)
    // Not on work it handed itself, in its DM with whoever asked (continue_in_dm): there the person reads the
    // reply, and what it asks is asked of them.
    const boss = handed && !handed.private ? db.agent(handed.from) : undefined
    const delegated: DelegationRef[] = [] // each request this reply made or went on with, once: what the person sees under it
    let asks = 0 // how many times it asked in this reply, follow-ups too: what the cap counts
    let beside: ReturnType<Runner['underWayOf']> = [] // its other work under way here, as its context numbers it
    const followed = new Set<string>() // requests it went on with in this reply: one follow-up each, the rest is noise
    let handedOn = 0 // requests handed on in this reply that weren't asked before on the job: the work moving on
    let answeredUp = false // answered a question its team left on a request: nothing in that for the person
    // The Tuca's computer is one for the whole Tucano: with several people, what one person's work leaves in it
    // another's would read. Until each has one of their own, he works without it there.
    const sharedTuca = agent.kind === 'tuca' && db.people().length > 1
    // Told to work only on the computer of whoever this is for: the server's isn't there to drift to (core/workplace.ts).
    const theirsOnly = onlyOnTheirs(agent, this.deps.connectors?.list() ?? [], namedId, db.ownerId())
    let computers = this.deps.gateway && agent.computer && !sharedTuca && !theirsOnly ? this.deps.computers : undefined
    // Docker was off last time: asked again now. Still off, the agent gets no computer tools and is told
    // why, so it says so in a sentence instead of spending a call on each tool to find out.
    let computerOff = computers ? await computers.unavailable?.(agent) : undefined
    // Stopped while that was asked. One nobody asked for isn't kept until it has something to say (hushed), so
    // there is no row to read and nothing stopped it.
    const kept = db.message(msg.id)
    if (kept?.run && kept.run.status !== 'working') {
      const mine = this.handedIn(kept)
      if (mine) this.settle(mine, 'cancelled', kept)
      else this.deps.workEnded?.(job)
      return kept
    }
    // Its request was cancelled meanwhile: it ends here, and isn't left saying that it works. What a person writes in
    // the thread of a request already over is none of that request (`handed` is unset), and runs.
    if (handed && db.delegation(handed.id)?.state === 'cancelled') {
      save({ run: { ...msg.run!, status: 'stopped', cancelled: true, endedAt: Date.now(), steps: closeThinking('error', L('core.runs.stopped2')) } })
      return msg
    }
    if (computerOff) computers = undefined
    // The Tuca's own computer is extra: without Docker he works without it, and doesn't bring it up.
    if (agent.kind === 'tuca') computerOff = undefined
    let computerDown: string | undefined // found off in the middle of the turn: what the person has to do
    const browser = this.deps.gateway && agent.browser ? this.deps.browser : undefined
    const apps = this.deps.gateway && agent.apps?.length ? this.deps.apps : undefined
    // The team's WhatsApp numbers send as their owner: an agent reaches them working for an admin, or woken there.
    const whatsapp = this.deps.gateway && (!!opts.whatsapp || isAdmin(db.person(requester.id) ?? requester)) ? this.deps.whatsapp : undefined
    const routines = this.deps.gateway ? this.deps.routines : undefined
    const skills = this.deps.gateway ? this.deps.skills : undefined
    const mySkills = skills?.forAgent(agent.id) ?? []
    // The wiki: for agents that may read it, once it has a page.
    // A page held for one person (see Wiki.inherit) is read only in their own DM: anywhere else the reply reaches others.
    const wikiNow = () => {
      const current = db.agent(agent.id)
      const conversation = db.conversationOwner(conv.id)
      if (!current || current.archived || !conversation || wikiAccess(current) === 'none') return undefined
      const w = this.deps.wiki
      if (!w) return undefined
      // A reply for a restricted member: not the pages that took something from a conversation they don't see.
      const cut = restricted(requester) ? w.outOfReach((id) => sees.canSeeFrom(requester, id)) : new Set<string>()
      return w.view(new Set([...w.heldTitles(dmOwner(conversation, db.ownerId())), ...cut]), cut.size ? { everHidden: cut } : {})
    }
    const wikiShown = wikiNow()
    const wiki = this.deps.gateway && wikiShown && wikiAccess(agent) !== 'none' && wikiShown.count() > 0 ? wikiShown : undefined
    // Documentos: for an agent that reaches at least one folder, working for this person (a routine of the team's: for no one).
    // A DM is read by its person alone. Any other conversation is read by everyone who sees it, so its documents are only the folders all of them may see.
    const docsAsker: Person | null = opts.routine ? (routinePerson(db, routineOf) ?? null) : requester.id ? requester : null
    const readers = conv.kind === 'dm' ? [] : db.people().filter((p) => sees.canSeeConversation(p, conv))
    const docsRequester: Requester = conv.kind === 'dm' ? docsAsker : readers.length ? readers : null
    const docs = this.deps.gateway && this.deps.docs && this.deps.docs.foldersFor(agent, docsRequester, 'read').length > 0 ? this.deps.docs : undefined
    // Whose own accounts (a connector each person connects for themselves) this reply may use: the person it is
    // for, in a conversation only they read, which is their DM (a routine of their own there counts). In a channel,
    // between two people or on a routine of the team's, no one's: what came from one person's mailbox would be read by the others.
    const accountOf: string | undefined = conv.kind === 'dm' && docsAsker && docsAsker.id === dmOwner(conv, db.ownerId()) ? docsAsker.id : undefined
    // Whose profile of the agent's browser this reply uses, by the same rule: with several people, that person's
    // own in their DM, and the team's (unset) anywhere else. Alone there is one profile, and no one's name on it.
    const profileOf: string | undefined = db.teamMode() ? accountOf : undefined
    // Whose own logins of the Cofre the browser may type: with several people, only into that person's own
    // profile; alone, as always, those of whoever the work is for.
    const loginsOf: string | undefined = db.teamMode() ? accountOf : requester.id || undefined

    // The same, while this one got ready: from here on it can be stopped.
    if (db.messageDeleted(msg)) return void traced.reply?.end({ status: 'stopped' })
    const control: Control = { ctl: new AbortController(), msg }
    control.flush = () => flush() // a steer's row goes in after the words streamed so far
    this.controllers.set(msg.id, control)
    this.arrived(agent.id, replyTo)
    if (replyTo) {
      for (const note of this.forStart.get(replyTo) ?? []) this.steerIn(conv.id, msg.threadId, note, msg.id)
      this.forStart.delete(replyTo)
    }
    const halt = (reason: NonNullable<Control['reason']>): void => {
      if (control.reason) return
      control.reason = reason
      control.ctl.abort()
    }

    // Guards (spec §3). Long work that keeps going somewhere is never cut: a loop
    // repeats itself, a stuck turn goes quiet, and a costly one pauses to ask.
    const noteMark = this.noteMark(agent.id, conv.id)
    const budget = replyBudget(agent.limit, settings.runBudgetPct ?? RUN_BUDGET_PCT)
    let allowance = budget // it grows by another each time the reply goes on by itself past it
    let extended = 0
    let stepsThen = 0
    const stallMs = (settings.runStallMinutes ?? RUN_STALL_MINUTES) * 60_000
    const seen = new Map<string, { result: string; n: number }>()
    let failing = 0 // tool calls failing in a row
    let inFlight = 0 // a tool running has its own timeout, so it isn't silence
    let acted = false // called a tool or searched the web: a failed turn then isn't redone on the reserve model
    let lastSign = Date.now()
    let overBudget = false
    let refusedOver = 0
    const sign = (): void => {
      lastSign = Date.now()
    }
    const every = Math.min(15_000, Math.max(20, stallMs / 4))
    let lastCheck = Date.now()
    const stall = setInterval(() => {
      const now = Date.now()
      if (now - lastCheck > every * 4 + 30_000) lastSign = now // the Mac slept: that wasn't the agent going quiet
      lastCheck = now
      if (inFlight === 0 && now - lastSign > stallMs) halt('stall')
    }, every)
    stall.unref()
    // How many times in a row this call gave this same result.
    const repeated = (key: string, result: string): number => {
      const prev = seen.get(key)
      const n = prev && prev.result === result ? prev.n + 1 : 1
      seen.set(key, { result, n })
      return n
    }
    // Calls per connector tool, whatever the arguments: paging a whole channel changes the cursor each
    // time, so the repeat guard never sees it.
    const callsOf = new Map<string, number>()
    const helperCalls = new Set<string>() // calls made by helpers the harness opened, by the id each carries
    let sleeps = 0 // commands that started by sleeping
    let refusedSleeps = 0

    let pending = ''
    let timer: NodeJS.Timeout | null = null
    const flush = (): void => {
      if (timer) clearTimeout(timer)
      timer = null
      if (this.hushed.has(msg.id)) return void ((pending = ''), (thought = '')) // it goes whole with the first message shown
      if (thought) {
        emit({ type: 'thinking', id: msg.id, text: thought })
        thought = ''
      }
      if (!pending) return
      emit({ type: 'delta', id: msg.id, text: pending })
      pending = ''
    }
    control.flush = flush // a steer's row is added to this reply from outside it (see `steerIn`)

    // Tools for this turn, served by the gateway under a URL only this turn knows:
    // ask_user plus the connector tools this agent's grants allow.
    let question: string | undefined // what ask_user asked, as text (every decision)
    let questions: Decision[] | undefined // the same, structured
    let askedTo: Person = requester // whom the question is for
    let blocked: string | undefined // cant_do: why it couldn't do the request handed to it
    let toldToCheck = false // a file changed after what it gave as the proof: said once
    const edits = new Edits() // what it writes with the file tools, for the person to see (changes.ts)
    const noteEdit = (tool: string, args: Record<string, unknown>): void => {
      if (!edits.add(tool, args)) return
      const read = edits.read([], (t) => this.masked(agent.id, t))
      if (!read || !keepOutput(changesKey(EDITS), JSON.stringify(read.patches))) return
      msg.run = { ...msg.run!, changes: [...(msg.run!.changes ?? []).filter((c) => c.id !== EDITS), { id: EDITS, name: '', files: read.files, ...(read.more ? { more: read.more } : {}) }] }
    }
    let proposed: Decision | undefined // the card of next_steps: it goes on the reply only if the reply ends well and waits on nothing
    let confirming = false // in a DM, a question to someone else waits for the DM's person's yes first
    let approval: Approval | undefined
    const memoryIds: string[] = []
    const artifactIds: string[] = []
    control.shown = artifactIds
    const services: string[] = []
    const routineIds: string[] = []
    const exposed = new Map<string, Exposed>()
    const taken = new Set<string>([ASK_USER.name, POST_IN_CHANNEL.name, NEXT_STEPS.name, DELIVER_RESULT.name, DO_IT_MYSELF.name, VIEW_IMAGE.name, READ_ATTACHMENT.name, ACCESS_REQUEST, REQUEST_KEY, REQUEST_ACCOUNT, CONTINUE_IN_DM, CANT_DO.name, REMEMBER.name, SEARCH_THREADS.name, READ_THREAD.name, ...COMPUTER_TOOL_NAMES, ...BROWSER_TOOL_NAMES, ...APP_TOOL_NAMES, ...WHATSAPP_TOOL_NAMES, ...ROUTINE_TOOL_NAMES, ...SKILL_TOOL_NAMES, ...DOCS_TOOL_NAMES, ...DELEGATION_TOOL_NAMES, ...MINI_APP_TOOL_NAMES])
    // How far this agent goes on its own (src/shared/actions.ts): read again at each call, since it may change mid-turn.
    const kindsOf = (t: Pick<ConnectorTool, 'cls' | 'name'>): ActionKind[] => (t.cls === 'read' ? [] : toolActions(t.name))
    // Whether everyone this reply is for answers for the agent, as whoever gives its approvals does: if not, "no
    // guardrails" isn't theirs, and what's sensitive waits for the agent's person. Someone else's word handed to
    // it halfway (a steer) counts from there on.
    const asking = new Set(requester.id ? [requester.id] : sharedAskers)
    const forOther = (): boolean => {
      const may = deciders(db, agent.id)
      return !asking.size || [...asking].some((id) => !may.includes(id))
    }
    const policy: Policy = policyOf(agent, settings, forOther())
    const policyNow = async (): Promise<Policy> => policyOf(db.agent(agent.id), await this.deps.settings(), forOther())
    // What a connector tool does when the turn starts, for its description (nothing from outside read yet).
    // `personal`: on someone's own account nothing was allowed for good, and a sensitive action always asks them.
    const judged = (t: ConnectorTool, connectorId: string, outside = false, personal = false): Verdict =>
      verdict({ cls: t.cls, kinds: kindsOf(t), p: policy, highRisk: t.highRisk || (personal && t.cls === 'sensitive'), alwaysAllowed: !personal && t.cls !== 'read' && !t.highRisk && !!agent.autoApprove?.includes(`${connectorId}:${t.name}`), outside })
    // A computer lent to this server is its person's: an agent reaches it only working for them (a routine of
    // theirs, their DM, what they asked in a channel), never for someone else on the same server.
    // Only someone named counts here: a channel routine (the team's) or a turn with no one to go by reaches no one's.
    const notYours = (c: Connector): boolean => {
      const n = nodeOf(c.url)
      return !!n && (n.owner ?? db.ownerId()) !== namedId
    }
    const up = connectionUp
    // The connectors that are each person's and give this reply nothing, for the prompt: `mine`, the person hasn't
    // connected their account (or it needs them again); `others`, the conversation isn't theirs alone.
    const ownAccounts: { mine: string[]; others: string[] } = { mine: [], others: [] }
    const unlinked: Connector[] = [] // `mine`, as connectors: what request_account may ask the person to connect
    for (const c of this.deps.connectors?.list() ?? []) {
      if (notYours(c) || (own && nodeOf(c.url))) continue // a lent computer isn't for work nobody asked for
      let account: string | undefined
      if (c.scope === 'person') {
        // Each person's: through the account of whoever this reply is for, in their DM, or not at all.
        if ((agent.grants[c.id] ?? 'none') === 'none') continue
        const theirs = accountOf ? this.deps.connectors?.accountStatus?.(c.id, accountOf) : undefined
        if (!theirs || !up(theirs.status)) {
          ;(accountOf ? ownAccounts.mine : ownAccounts.others).push(c.name)
          if (accountOf) unlinked.push(c)
          continue
        }
        account = accountOf
      } else if (!up(c.status)) continue
      for (const t of db.tools(c.id)) if (allowed(t, agent.grants[c.id], forReaders(c.url, t.name)) && gate(kindsOf(t), policy).mode !== 'off') exposed.set(exposedName(c, t.name, taken), { connector: c, tool: t, ...(account ? { account } : {}) })
    }
    // Where this agent works, as things are when asked: a lent computer comes and goes in the middle of a reply.
    const workplace = (): Where => ({
      agent,
      places: lentPlaces([...exposed].map(([name, x]) => [name, { ...x, connector: this.deps.connectors?.list().find((c) => c.id === x.connector.id) ?? x.connector }] as const)),
      server: !!computers,
      serverIsMac: agent.computerKind === 'mac' && osOf() === 'mac',
      me: settings.workspaceName
    })
    // GitHub through its connector, as this turn has it: the prompt says how to publish and what waits (context.ts).
    const github = githubAccess(this.deps.connectors?.list() ?? [], agent, exposed, policy)
    // request_access: the connectors this agent could get more of; I decide, like any approval.
    const lacking = (this.deps.connectors?.list() ?? []).filter((c) => agent.grants[c.id] !== 'read_write' && !notYours(c))
    // …and a service of the store that isn't here yet, by name: a card connects it. Not in Leve, whose own pages do that.
    const mayConnect = !!this.deps.connectors && db.viewModeOf(requester.id ?? db.ownerId() ?? '') !== 'leve'
    // Not the Tuca: what he uses himself he asks leave for (do_it_myself), and it is the person's to take back.
    const accessTool: ToolDef | undefined =
      this.deps.gateway && (lacking.length || mayConnect) && !helps
        ? {
            name: ACCESS_REQUEST,
            description: L('core.runs.asksWorkspacenameForAccess', { workspaceName: settings.workspaceName }),
            inputSchema: {
              type: 'object',
              properties: {
                connector: mayConnect
                  ? { type: 'string', description: L('core.runs.connectorOrServiceByName', { hasNames: lacking.length > 0, names: [...new Set(lacking.map((c) => c.name))].join(', ') }) }
                  : { type: 'string', enum: [...new Set(lacking.map((c) => c.name))] },
                level: { type: 'string', enum: ['read', 'read_write'], description: L('core.runs.readOnlyReadReadWriteRead') },
                reason: { type: 'string', description: L('core.runs.whatForInOneSentence') }
              },
              required: ['connector', 'level', 'reason']
            }
          }
        : undefined
    // request_key: a key (for its computer's commands) or a site's login (for its browser) it doesn't have,
    // asked for in a card of the chat, where a person pastes it into the Cofre without it passing through here.
    const asksKeys = !!computers && !!this.deps.vault
    const asksLogins = !!browser && !!this.deps.vault
    const keyTool: ToolDef | undefined =
      this.deps.gateway && (asksKeys || asksLogins)
        ? {
            name: REQUEST_KEY,
            description: L('core.runs.asksForYouDontHaveInTheCofre', { hasAsksKeys: !!asksKeys, hasAsksKeys2: !!(asksKeys && asksLogins), hasAsksLogins: !!asksLogins, workspaceName: settings.workspaceName }),
            inputSchema: {
              type: 'object',
              properties: {
                ...(asksKeys ? { name: { type: 'string', description: L('core.runs.keysNameAsAnEnvironmentVariable') } } : {}),
                ...(asksLogins ? { site: { type: 'string', description: L('core.runs.sitesAddressLikeAccountExample') } } : {}),
                reason: { type: 'string', description: L('core.runs.whatForInOneSentence') }
              },
              required: ['reason']
            }
          }
        : undefined
    // request_account: the person this reply is for hasn't connected their own account on a connector this agent is
    // granted (their DM). It asks in a card of the chat, where they connect it; nothing is said yes to: the
    // request is settled when the account connects (accountConnected), and the work goes on then.
    const accountTool: ToolDef | undefined =
      this.deps.gateway && accountOf && unlinked.length
        ? {
            name: REQUEST_ACCOUNT,
            description: L('core.runs.asksWorkspacenameToConnect', { workspaceName: settings.workspaceName }),
            inputSchema: {
              type: 'object',
              properties: {
                connector: { type: 'string', enum: unlinked.map((c) => c.name) },
                reason: { type: 'string', description: L('core.runs.whatForInOneSentence') }
              },
              required: ['connector', 'reason']
            }
          }
        : undefined
    // continue_in_dm: what was asked where other people read needs the own account of whoever asked. The agent
    // carries on in its DM with them, as a request it hands itself, and only a fixed line comes back (settlePrivate).
    // Only for someone named (a routine of the team's is no one's) who sees this agent; never from work that is
    // already such a hand-off, so it can't go round; and not the Tuca, who talks only in each person's own conversations.
    // The browser too: with several people, here it is the team's profile, and a site where whoever asked signs in
    // with their own account is open only in their own profile, which is used in their DM.
    const ownBrowser = !!browser && db.teamMode() && !profileOf
    const follows = !!this.deps.gateway && !isTuca && conv.kind !== 'dm' && (ownAccounts.others.length > 0 || ownBrowser) && namedId === requester.id && agentsFor(db, requester, db.agents()).some((a) => a.id === agent.id) && !this.chainOf(handed).some((d) => d.private)
    // What it needs of theirs, as the tool says it: a service each person connects, a site they sign in to, or both.
    const ofTheirs = {
      pt: [ownAccounts.others.length ? `de um serviço que é de cada pessoa (${ownAccounts.others.join(', ')})` : '', ownBrowser ? `de um site onde ${settings.workspaceName} entra com a própria conta` : ''].filter(Boolean).join(' ou '),
      en: [ownAccounts.others.length ? `a service that is each person's (${ownAccounts.others.join(', ')})` : '', ownBrowser ? `a site where ${settings.workspaceName} signs in with their own account` : ''].filter(Boolean).join(' or ')
    }
    const followTool: ToolDef | undefined = follows
      ? {
          name: CONTINUE_IN_DM,
          description: L('core.runs.carriesOnWithWhatWorkspacename', { workspaceName: settings.workspaceName, pt: ofTheirs.pt, en: ofTheirs.en }),
          inputSchema: {
            type: 'object',
            properties: { request: { type: 'string', maxLength: 6_000, description: L('core.runs.whatToDoWholeItIsWhatYou') } },
            required: ['request']
          }
        }
      : undefined
    // bash and start_service, told which keys of the Cofre this agent may use here (src/core/vault.ts):
    // their names, never their values. Without any, the tools stay as they were.
    const usableKeys = computers && this.deps.vault ? this.deps.vault.usable(agent.id, requester.id) : []
    if (usableKeys.length) await this.deps.vault!.warm(agent.id)
    // A command it doesn't wait for (background.ts): on its own terminal and on a lent computer's, whose tool comes
    // from there without it.
    const withBackground = (t: ToolDef): ToolDef => ({ ...t, inputSchema: { ...t.inputSchema, properties: { ...(t.inputSchema.properties ?? {}), [BACKGROUND_PARAM]: { type: 'boolean', description: L('core.background.param') } } } as ToolDef['inputSchema'] })
    const withKeys = (t: ToolDef): ToolDef => {
      if (!usableKeys.length || (t.name !== 'bash' && t.name !== 'start_service')) return t
      const names = usableKeys.map((k) => (k.approve ? L('core.runs.nameAsksForApprovalEachUse', { name: k.name }) : k.name)).join(', ')
      const props = (t.inputSchema as { properties?: Record<string, unknown> }).properties ?? {}
      const keys = {
        type: 'array',
        items: { type: 'string' },
        description: L('core.runs.keysOfTheCofreThisCommand', { names })
      }
      return { ...t, inputSchema: { ...t.inputSchema, properties: { ...props, keys } } as ToolDef['inputSchema'] }
    }
    // bash, told which commands wait for me and which never run, so the agent plans around them.
    const SHELL_KINDS: ActionKind[] = ['commit', 'push', 'pr', 'merge', 'delete', 'publish']
    const withRules = (t: ToolDef): ToolDef => {
      const allowedHere = commandsAllowed(COMPUTADOR, agent.autoApprove)
      const by = (m: 'ask' | 'off'): string => SHELL_KINDS.filter((k) => actionMode(k, policy) === m && !(m === 'ask' && allowedHere.includes(k))).map((k) => kindLabel(k).toLowerCase()).join(', ')
      const asks = by('ask')
      const never = by('off')
      if (!asks && !never) return t
      const note = [
        asks &&
          L('core.runs.commandsThatDoThisAskWorkspacename', { workspaceName: settings.workspaceName, asks }),
        never && L('core.runs.neverRunForYouNever', { never })
      ]
        .filter(Boolean)
        .join(' ')
      return {
        ...t,
        description: `${t.description}
${note}`,
        inputSchema: { ...t.inputSchema, properties: { ...(t.inputSchema.properties ?? {}), [REASON_PARAM]: { type: 'string', description: L('core.runs.ifTheCommandAsksForApproval', { workspaceName: settings.workspaceName }) }, ...approvalContextSchema(settings.workspaceName) } }
      }
    }
    // Images I attached: every message in the transcript says which it had (by name). They go in as
    // images only until this agent has answered them (a reply that ended well after their message):
    // sent again with every reply, the model took an old screenshot for a new one, and paid for it each
    // time. Past that, it looks again with view_image.
    const ids = new Set(history.map((m) => m.id))
    const theirFiles = this.deps.dataDir ? db.attachedIn(conv.id).filter((a) => ids.has(a.messageId)) : []
    const attached = theirFiles.filter((a) => a.kind === 'image')
    const names = new Map<string, string[]>()
    for (const a of attached) names.set(a.messageId, [...(names.get(a.messageId) ?? []), a.name])
    const answered = history.reduce((at, m, i) => (m.id !== msg.id && m.author.kind === 'agent' && m.author.id === agent.id && m.run?.status === 'done' ? i : at), -1)
    const unanswered = new Set(history.slice(answered + 1).map((m) => m.id))
    const fresh = attached.filter((a) => unanswered.has(a.messageId))
    // Where the engine keeps sessions, looking at an attachment again is there from the first reply, by
    // name until there is one: a tool that turned up with the first screenshot was a new list of tools,
    // and the session, with all the agent had read and done, started over.
    const keepsSessions = !!engines[engineId].sessions
    const canSeeImages = !!this.deps.gateway && (attached.length > 0 || keepsSessions)
    // Files I attached, the same way: their text goes in until this agent has answered them; then by name.
    const filed = theirFiles.filter((a) => a.kind !== 'image')
    const fileNames = new Map<string, string[]>()
    for (const a of filed) fileNames.set(a.messageId, [...(fileNames.get(a.messageId) ?? []), a.name])
    const fileText = (a: Artifact): { text: string } | { error: string } => {
      try {
        return JSON.parse(readFileSync(join(this.deps.dataDir!, 'artifacts', a.id, FILE_TEXT_NAME), 'utf8')) as { text: string } | { error: string }
      } catch {
        return { error: L('core.runs.itsTextWasntRead') }
      }
    }
    const canReadFiles = !!this.deps.gateway && (filed.length > 0 || keepsSessions)
    const unused = new Set([...(attached.length ? [] : [VIEW_IMAGE.name]), ...(filed.length ? [] : [READ_ATTACHMENT.name])]) // nothing to use them on yet
    // The app's own web tools, for an agent with Web on. On an endpoint there's no harness to search the web: the
    // search and the page read. On Antigravity the page read alone: the CLI searches by itself, and hands the model
    // nothing that reads a page (engines/antigravity.ts). On Pi too, which has no web tools: the app's read keeps to
    // the internet, never this computer's own network (safe-fetch.ts).
    const ownSearch = !!this.deps.gateway && !!agent.web && engineId === 'endpoint'
    const ownRead = ownSearch || (!!this.deps.gateway && agent.web !== false && (engineId === 'antigravity' || engineId === 'pi'))
    const pagesRead = new Map<string, string>() // by address: the next part of a long page comes from what this reply read
    // The app's own tools stay in the prompt; the connectors' wait behind tool search (ALWAYS_LOAD).
    const others = db.people()
    const makesApps = !!this.deps.gateway && !!this.deps.dataDir && !boss && !opts.routine && !routineAskId
    const myApps = makesApps ? db.miniApps().filter((a) => a.agentId === agent.id && a.conversationId === conv.id) : []
    let readAppGuide = false // a new app is made from the guide, read in this turn
    // Channels it can post in: its own, other than this one. Only from a channel, or where one person is all there
    // is: what's said in a private conversation doesn't get carried into a channel others read.
    const postTargets = (conv.kind === 'channel' && !conv.people) || db.people().length <= 1
      ? db.conversations().filter((c) => c.kind === 'channel' && !c.archived && c.id !== conv.id && c.members.includes(agent.id))
      : []
    const ownTools: ToolDef[] = [
      askUserFor(others.map((p) => (p.id === db.ownerId() ? ownerName || p.name : p.name))),
      // Only where a person reads the reply: a routine's run has no one there, and handed work goes back to an agent.
      ...(boss || opts.routine || routineAskId ? [] : [NEXT_STEPS]),
      DELIVER_RESULT, // everywhere: it stays under the reply, and goes in words to whoever asked for the work
      ...(opts.routine || routineAskId ? [] : [TELL_REPLY]), // always, though it has a use only with another reply of its own beside this one: a list of tools that changed would end the kept session
      ...(boss ? [CANT_DO] : []),
      // A mini-app runs under the reply, in the full view and in Leve (the phone doesn't show one yet).
      ...(makesApps ? [APP_GUIDE, CREATE_APP, ...(myApps.length ? [UPDATE_APP.tool(myApps), READ_APP.tool(myApps), EDIT_APP_DATA.tool(myApps)] : [])] : []),
      ...(accessTool ? [accessTool] : []),
      ...(keyTool ? [keyTool] : []),
      ...(accountTool ? [accountTool] : []),
      ...(followTool ? [followTool] : []),
      ...(canRemember ? [REMEMBER] : []),
      ...(canSearch ? [SEARCH_MEMORIES] : []),
      ...(canSeekThreads ? [SEARCH_THREADS, READ_THREAD] : []),
      ...(canSeeImages ? [VIEW_IMAGE] : []),
      ...(canReadFiles ? [READ_ATTACHMENT] : []),
      ...(proposes ? [PROPOSE_AGENT, PROPOSE_TEAM, ...PROPOSAL_TOOLS()] : []),
      ...(helps ? [READ_GUIDE, WORKSPACE_STATE, ...READ_TOOLS(), ...TUCA_PROPOSAL_TOOLS(), ...(leaveAsks ? [DO_IT_MYSELF] : []), ...(this.deps.feedbackOn?.() ? [PROPOSE_FEEDBACK] : [])] : []),
      ...(team.length ? DELEGATION_TOOLS : []),
      ...(postTargets.length ? [POST_IN_CHANNEL] : []),
      ...(computers ? computerTools(agent).map((t) => withStage(withKeys(t.name === 'bash' ? withBackground(withRules(t)) : t))) : []),
      ...(browser ? browserTools().map(withStage) : []),
      ...(apps ? appTools(agent).map(withStage) : []),
      ...(whatsapp?.has(agent.id) ? whatsapp.tools() : []),
      ...(routines ? [SCHEDULE_ROUTINE, CANCEL_ROUTINE] : []),
      ...(skills ? [...(mySkills.length ? [READ_SKILL] : []), PROPOSE_SKILL] : []),
      ...(wiki ? WIKI_TOOLS : []),
      ...(docs ? DOCS_TOOLS : []),
      ...(ownSearch ? [withStage(SEARCH_WEB)] : []),
      ...(ownRead ? [withStage(READ_WEB_PAGE)] : [])
    ].filter((t) => !own || OWN_TOOLS.has(t.name))
    // The connector tools it called lately, by the steps of its replies ("Linear · list_issues").
    const byStep = new Map([...exposed].map(([name, { connector, tool }]) => [`${connector.name} · ${tool.name}`, name]))
    const preload = new Set(
      db
        .toolsUsedBy(agent.id, Date.now() - PRELOAD_DAYS * 86_400_000)
        .flatMap((u) => (byStep.has(u.detail) ? [byStep.get(u.detail)!] : []))
        .slice(0, PRELOAD_TOOLS)
    )
    const lentShells = new Set([...exposed].flatMap(([name, x]) => (x.tool.name === NODE_BASH && nodeOf(x.connector.url) ? [name] : [])))
    const toolDefs: ToolDef[] = [
      ...ownTools.map((t) => (unused.has(t.name) ? t : { ...t, _meta: { ...t._meta, ...ALWAYS_LOAD } })),
      ...[...exposed].map(([name, { connector, tool, account }]): ToolDef => {
        const schema = tool.inputSchema as ToolDef['inputSchema']
        const perCall = perCallTool(connector.url, tool.name)
        const plain = { name, description: `[${connector.name}] ${tool.description}`, inputSchema: schema }
        if (!perCall && judged(tool, connector.id, false, !!account).run && !(own && tool.cls !== 'read')) {
          // Runs on its own, unless something from outside was read first: then it asks, and the agent knows.
          if (judged(tool, connector.id, true, !!account).why !== 'guard') return plain
          return {
            ...plain,
            description: `${plain.description}\n${L('core.runs.runsWithoutAskingButIfIn', { workspaceName: settings.workspaceName })}`
          }
        }
        return {
          name,
          description: `[${connector.name}] ${tool.description}\n${
            perCall
              ? L('core.runs.eachCallCountsAsWhatItRuns', { workspaceName: settings.workspaceName })
              : tool.cls === 'sensitive'
                ? L('core.runs.sensitiveActionItDoesntRun', { workspaceName: settings.workspaceName })
                : L('core.runs.asksFirstItDoesntRunRight', { workspaceName: settings.workspaceName })
          }`,
          inputSchema: {
            ...schema,
            type: 'object',
            properties: { ...(schema.properties ?? {}), [REASON_PARAM]: { type: 'string', description: L('core.runs.whyYouWantToDoThisInOneSentence', { workspaceName: settings.workspaceName }) }, ...approvalContextSchema(settings.workspaceName) }
          }
        }
      })
        .map((t) => (preload.has(t.name) ? { ...t, _meta: { ...ALWAYS_LOAD } } : t))
        .map((t) => (lentShells.has(t.name) ? withBackground(t) : t))
        .map(withStage),
      // Where the projects are: a computer lent to it, or the person's own that it uses. Its Linux one holds no work of theirs.
      ...(!own && (lentShells.size || (computers && agent.computerKind === 'mac')) ? [{ ...withStage(WORK_COPY), _meta: { ...ALWAYS_LOAD } }] : [])
    ]

    const addSteps = (...steps: Step[]): void => {
      flush() // keep streamed text and the full-message event in order
      msg.run = { ...msg.run!, steps: andThink([...closeThinking('done', THOUGHT()), ...staged(steps)]) }
      stepStarted = Date.now()
      save()
    }
    // It read something from outside: kept on the reply too, so its next one here knows.
    const sawOutside = (): void => {
      outside = true
      outsideElse = true
      if (!msg.run?.outside || msg.run.outsideChats) msg.run = { ...msg.run!, outside: true, outsideChats: undefined }
    }
    // What people wrote in WhatsApp conversations (chatKey); none named: from no one conversation in particular.
    const sawWhatsApp = (chats: readonly string[] | undefined): void => {
      if (!chats?.length) return sawOutside()
      outside = true
      for (const c of chats) chatsRead.add(c)
      msg.run = { ...msg.run!, outside: true, outsideChats: outsideElse ? undefined : [...chatsRead] }
    }
    // The Tuca reads every service without asking: once he has read someone's (an email, a file) in this reply,
    // a command on his computer waits for an ok, so nothing read there leaves through it (a curl, a script).
    // A session keeps what an earlier reply of his here read, so that counts too.
    let readPrivate = agent.kind === 'tuca' && history.some((m) => m.author.kind === 'agent' && m.author.id === agent.id && !!m.run?.readService)
    const guardNote = (): string => L('core.runs.askedBecauseItReadSomething')
    // Why something waits for me, for the agent: a rule, the level, or the guard (it read something from outside).
    const askedBecause = (v: Verdict): string =>
      v.why === 'guard'
        ? L('core.runs.itAsksBecauseInThisReply')
        : ''

    // It has something to show: from here on the turn is a message like any other. False when it isn't the moment
    // any more (they started writing, or it was settled): it ends there, for another time.
    const speak = (): boolean => {
      if (!this.hushed.has(msg.id)) return true
      if (control.reason || control.ctl.signal.aborted || !opts.bring!.may()) {
        opts.bring!.end = 'put-off'
        halt('stopped')
        return false
      }
      this.hushed.delete(msg.id)
      msg.at = Date.now()
      return true
    }

    const runTool = async (name: string, args: Record<string, unknown>): Promise<CallToolResult> => {
        if (own && !OWN_TOOLS.has(name) && !exposed.has(name)) return textResult(L('core.runs.notInWorkNobodyAskedFor', { me: settings.workspaceName }), true)
        if (name === ASK_USER.name) {
          const parsed = parseQuestions(args)
          if ('error' in parsed) return textResult(parsed.error, true)
          if (question || approval) return textResult(L('core.runs.youreAlreadyWaitingForAn'), true)
          // "Ok", "Certo": a card the person can only stare at. A reply ends by ending, not by asking.
          const bare = parsed.questions.find((x) => !x.options?.length && !/[?？]/.test(x.question) && x.question.trim().split(/\s+/).length < 3)
          if (bare) return textResult(L('core.runs.questionIsNotAQuestionAsk', { question: bare.question.trim() }), true)
          const askedName = !own && typeof args['to'] === 'string' ? args['to'].trim() : '' // work nobody asked for bothers no one else
          const target = askedName ? personNamed(askedName, others) : requester
          if (!target) return textResult(L('core.runs.theresNoOneCalledParaInThis', { to: askedName, others: others.map((p) => p.name).join(', ') }), true)
          const pictured = withPictures(parsed.questions, seenIn(db, msg).images)
          if ('error' in pictured) return textResult(pictured.error, true)
          questions = pictured.questions
          question = questionsAsText(questions)
          const q = questionHeadline(questions)
          askedTo = target
          if (target.id !== requester.id) {
            // Someone else: in a DM, its person says yes first; then only the question reaches them. The same in
            // a closed channel or a conversation between two people, for someone who doesn't read it.
            const dm = dmOwner(conv, db.ownerId())
            confirming = (!!dm && dm !== target.id) || (!!conv.people && !inChannel(conv, target.id))
            addSteps({ id: randomUUID(), label: L('core.runs.askedName', { name: target.name }), detail: q, status: 'done', work: 'look' })
            return textResult(
              confirming
                ? L('core.runs.beforeTheQuestionReaches', { name: target.name, name2: requester.name })
                : L('core.runs.questionSentToNameOnlyThis', { name: target.name })
            )
          }
          // Work handed down: the question is for whoever asked for it, who answers or takes it to the person.
          if (boss) {
            addSteps({ id: randomUUID(), label: L('core.runs.askedName', { name: boss.name }), detail: q, status: 'done', work: 'look' })
            return textResult(
              L('core.runs.questionSentToNameWhoMade', { name: boss.name })
            )
          }
          addSteps({ id: randomUUID(), label: L('core.runs.askedYou'), detail: q, card: true, status: 'done', work: 'look' })
          return textResult(
            L('core.runs.questionSentToWorkspacename', { workspaceName: settings.workspaceName })
          )
        }

        if (name === POST_IN_CHANNEL.name && postTargets.length) {
          const where = channelNamed(postTargets, args['channel'])
          if (!where) return textResult(L('core.runs.youArentInChannelYouCanPostIn', { channel: String(args['channel'] ?? ''), channels: postTargets.map((c) => `#${c.name}`).join(', ') }), true)
          const said = typeof args['text'] === 'string' ? args['text'].trim().slice(0, POST_MAX) : ''
          if (!said) return textResult(L('core.runs.sayWhatToPost'), true)
          const at = Date.now()
          const posted: Message = { id: randomUUID(), conversationId: where.id, author: { kind: 'agent', id: agent.id }, text: said, at, run: { status: 'done', steps: [], endedAt: at, postedFrom: { conversationId: conv.id, messageId: msg.id } } }
          db.saveMessage(posted)
          emit({ type: 'message', message: posted })
          addSteps({ id: randomUUID(), label: L('core.runs.postedInChannel', { channel: where.name }), detail: snip(said, 140), status: 'done', work: 'look' })
          return textResult(L('core.runs.postedInChannelDone', { channel: where.name }))
        }

        if (name === DELEGATE.name && team.length) {
          const ask = parseAsk(args)
          if ('error' in ask) return textResult(ask.error, true)
          const now = agentsFor(db, requester, anyoneOf(db.agents(), agent.id)) // as the agents are now: they may have changed mid-turn
          // A follow-up on a request that came back here: the same agent, in the same thread.
          const code = typeof args['continues'] === 'string' && args['continues'].trim() ? args['continues'] : undefined
          const coded = code ? byCode(db.delegationsFrom(agent.id, conv.id, this.originThread(msg)), code) : undefined
          // The next part for someone else, with the code of the one it follows: a request of its own. Taken as more of that
          // one, the script went to whoever had done the research.
          const other = coded ? teamMember(now, args['to']) : undefined
          const before = other && other.id !== coded!.to ? undefined : coded
          if (before && followed.has(before.id)) return textResult(L('core.runs.youAlreadyAddedSomething', { codeOf: codeOf(before) }), true)
          if (code && !coded) return textResult(L('core.runs.iCouldntFindRequestCodeAmong', { code }), true)
          // One still under way takes the follow-up in its thread, as one more thing to do in it. Not while it
          // waits on its question (the answer goes with answer_delegation, and the rest with it) or on an approval.
          if (before?.state === 'open' && before.asking) return textResult(L('core.runs.requestCodeofIsWaitingFor', { codeOf: codeOf(before) }), true)
          if (before?.state === 'open' && this.onApproval(before)) return textResult(L('core.runs.requestCodeofIsHeldOnWorkspacename', { codeOf: codeOf(before), workspaceName: settings.workspaceName }), true)
          const to = before ? now.find((a) => a.id === before.to) : teamMember(now, args['to'])
          if (!to) return textResult(before ? L('core.runs.youNoLongerReachWhoeverDid', { codeOf: codeOf(before) }) : L('core.runs.youReachNoOneCalledParaWhom', { to: String(args['to'] ?? ''), now: now.map((a) => `@${a.handle}`).join(', ') }), true)
          // This reply is itself a request's work: nothing goes back to whoever is already waiting on it, and it only stacks so far.
          const chain = this.chainOf(this.handedIn(msg))
          if (chain.some((c) => c.from === to.id)) return textResult(L('core.runs.nameIsAlreadyWaitingOnThis', { name: to.name }), true)
          if (chain.length >= MAX_CHAIN) return textResult(L('core.runs.thisWorkHasAlreadyGoneThrough', { maxChain: MAX_CHAIN }), true)
          if (this.paused) return textResult(L('core.runs.agentsArePausedNoRequest'), true)
          if (job.state === 'stopped') return textResult(L('core.runs.thisWorkStoppedOnItsBrakes'), true)
          if (asks >= MAX_DELEGATIONS_PER_REPLY) return textResult(L('core.runs.thatsMaxdelegationsperreply', { maxDelegationsPerReply: MAX_DELEGATIONS_PER_REPLY }), true)
          if (before?.state !== 'open' && myOpen().length >= MAX_OPEN_DELEGATIONS) return textResult(L('core.runs.youAlreadyHaveMaxopendelegations', { maxOpenDelegations: MAX_OPEN_DELEGATIONS }), true)
          // Each round finds a little more, and nobody but the person can say it is enough.
          const rounds = before && before.state !== 'open' ? this.roundsOf(before, agent, msg) : 0
          if (rounds >= MAX_ROUNDS) return textResult(L('core.delegations.enoughRounds', { codeOf: codeOf(before!), name: to.name, rounds, person: requester.name || settings.workspaceName }), true)
          let d: Delegation
          let channel: Conversation
          if (ask.subject) ask.subject = knownSubject(ask.subject, db.agents().flatMap((a) => db.delegationsFrom(a.id, conv.id, this.originThread(msg))).sort((a, b) => a.createdAt - b.createdAt).flatMap((x) => (x.subject ? [x.subject] : [])), !!opts.continues || !!coded)
          if (coded?.subject && !ask.subject) ask.subject = coded.subject
          // Already being done, in work asked apart whose other parts are still going: a word about one of four videos had the
          // research of another made a second time. What changes in it goes to that work (tell_running_reply).
          const twin = !before && ask.subject && !this.handedIn(msg) ? this.askedElsewhere(agent, conv, to, ask, this.originThread(msg), job) : undefined
          if (twin) return textResult(L('core.runs.alreadyAskedThere', { name: to.name, about: [twin.subject ?? ask.subject, twin.piece].filter(Boolean).join(', '), done: twin.state === 'done', tell: TELL_REPLY.name }), true)
          // A request never ends up more visible than where it was asked: from a DM, a closed channel or a
          // conversation between two people, with other people in the workspace, it stays in a DM, unless the
          // person named the channel (#engenharia) themselves.
          const said = msg.run?.replyTo ? db.message(msg.run.replyTo)?.text ?? '' : ''
          const saidChannel = (c: Conversation): boolean => said.toLowerCase().split(/[^\p{L}\p{N}#_-]+/u).includes(`#${(c.name ?? '').toLowerCase()}`)
          const fromDm = (conv.kind === 'dm' || !!conv.people) && db.people().length > 1
          if (before) {
            const there = db.conversation(before.conversationId)
            if (!there || !db.message(before.rootId) || !sees.canSeeConversation(requester, there)) return textResult(L('core.runs.requestCodeofSThreadIsGone', { codeOf: codeOf(before) }), true)
            // The same rule on a follow-up: one asked before in a channel doesn't take what is said in a DM there.
            if (fromDm && there.kind !== 'dm' && there.id !== conv.id && !saidChannel(there)) return textResult(L('core.runs.requestCodeofIsInPlaceof', { codeOf: codeOf(before), placeOf: placeOf(there), workspaceName: settings.workspaceName }), true)
            channel = there
            d = before.state === 'open' ? this.addTo(before, agent, to, channel, ask) : this.reopen(before, agent, to, channel, ask, msg, requester, settings.workspaceName, sharedAskers)
          } else {
            // Only channels the person this reply is for can see: handing work never reaches further than they do.
            const channels = channelsOf(db.conversations(), to.id).filter((c) => sees.canSeeConversation(requester, c))
            const wanted = typeof args['channel'] === 'string' && args['channel'].trim() ? args['channel'] : undefined
            const named = wanted && !wantsDm(wanted) ? channelNamed(channels, wanted) : undefined
            const kept = fromDm && !(named && saidChannel(named))
            // Where it stays: right here when the one asked is in this conversation (the work goes on under the
            // message); the channel named, when one was; otherwise a private conversation of theirs with this
            // person (their DM), which the person opens from the request's line.
            const here = !wanted && conv.members.includes(to.id) && sees.canSeeConversation(requester, conv) ? conv : undefined
            // A reply for several people has no one person's DM to put it in: here, or a channel named.
            const dm = (): Conversation | undefined => (requester.id ? this.dmWith(to.id, requester.id) : undefined)
            const picked = here ?? (kept ? dm() : wantsDm(wanted) ? dm() : wanted ? named : dm())
            if (!picked && !requester.id) return textResult(L('core.runs.severalAskedNameAChannel', { name: to.name, channels: channels.map((c) => `#${c.name}`).join(', ') || '—' }), true)
            if (!picked && !channels.length) return textResult(L('core.runs.nameIsNotInWantedNorInAny', { name: to.name, wanted }), true)
            if (!picked) return textResult(L('core.runs.nameIsNotInWantedTheirChannels', { name: to.name, wanted, channels: channels.map((c) => `#${c.name}`).join(', ') }), true)
            channel = picked
            d = this.delegate(agent, to, channel, ask, msg, requester, settings.workspaceName, false, sharedAskers)
            // The parts already under way learn of this one at their next step: no one does another's part. Only of the same
            // thing, and never whoever does this one too: told of its own other part midway, it left the first for it.
            for (const x of db.delegationsFrom(agent.id, d.originConversationId, d.originThreadId)) if (x.id !== d.id && x.state === 'open' && x.to !== d.to && sameSubject(x, d)) this.noteFor(x.id, teammateNote('asked', to.name, ask.text))
          }
          asks++
          if (before) followed.add(before.id)
          // A follow-up on a request this same reply made is still that one request: one line, not two.
          if (!delegated.some((x) => x.id === d.id)) delegated.push(refOf(d))
          msg.run = { ...msg.run!, delegations: [...delegated] }
          // The same request to the same agent coming around again is the work going in circles (src/core/jobs.ts).
          if (countAsk(job, to.id, ask.text) === 1) handedOn++
          this.saveJob(job)
          // Out of a thread, a reply that hands work on moves into the thread of the person's message: the
          // subject lives there from now on (what comes back, questions, the closing), and the person's
          // message carries the request's status line.
          const origin = this.originThread(msg)
          if (!msg.threadId && origin) {
            db.moveToThread(msg.id, origin)
            msg.threadId = origin
            save({ threadId: origin })
          }
          addSteps({ id: randomUUID(), label: before ? L('core.runs.wentOnWithName', { name: to.name }) : L('core.runs.askedName2', { name: to.name }), detail: `${placeOf(channel)} · ${snip(ask.text, 120)}`, card: true, status: 'done', work: 'look' })
          return textResult(
            L('core.runs.requestCodeofDeliveredTo', { codeOf: codeOf(d), name: to.name, inPlace: inPlace(channel), hasBefore: !!before, workspaceName: settings.workspaceName })
          )
        }

        if (name === CONTINUE_IN_DM && followTool) {
          const ask = parseAsk(args)
          if ('error' in ask) return textResult(ask.error, true)
          const me = settings.workspaceName
          // As they are now: someone who stopped seeing this agent meanwhile has no conversation with it to go on in.
          const person = db.person(requester.id)
          if (!person || !agentsFor(db, person, db.agents()).some((a) => a.id === agent.id)) return textResult(L('core.runs.meDoesntReachYouInThisTucano', { me }), true)
          if (this.paused) return textResult(L('core.runs.agentsArePausedNothingStarts'), true)
          if (job.state === 'stopped') return textResult(L('core.runs.thisWorkStoppedOnItsBrakes2'), true)
          // One at a time from the same place, for the same person: a second would be the same work twice.
          const origin = this.originThread(msg)
          if (db.delegationsFrom(agent.id, conv.id, origin).some((d) => d.private && d.state === 'open' && d.requestedBy === requester.id))
            return textResult(L('core.runs.youAreAlreadyGoingOnWith', { me }), true)
          if (myOpen().length >= MAX_OPEN_DELEGATIONS) return textResult(L('core.runs.youAlreadyHaveMaxopendelegations', { maxOpenDelegations: MAX_OPEN_DELEGATIONS }), true)
          const d = this.delegate(agent, agent, this.dmWith(agent.id, requester.id), { text: ask.text }, msg, requester, me, true)
          delegated.push(refOf(d))
          msg.run = { ...msg.run!, delegations: [...delegated] }
          if (countAsk(job, agent.id, ask.text) === 1) handedOn++
          this.saveJob(job)
          // As with any request: the reply moves under what the person asked, where the line of this one shows.
          if (!msg.threadId && origin) {
            db.moveToThread(msg.id, origin)
            msg.threadId = origin
            save({ threadId: origin })
          }
          addSteps({ id: randomUUID(), label: L('core.runs.wentOnInTheConversationWith', { me }), detail: snip(ask.text, 120), status: 'done', work: 'look' })
          return textResult(
            L('core.runs.settledThisGoesOnInYourDirect', { me })
          )
        }

        if (name === TELL_REPLY.name) {
          const text = typeof args['text'] === 'string' ? args['text'].trim() : ''
          // Which one, as the context numbered them; of several, one that names none isn't guessed.
          const n = Number(args['reply'])
          const other = beside.length > 1 ? beside[n - 1] : beside[0]
          if (text && !other && beside.length) return textResult(L('core.underWay.whichOne', { n: beside.length }), true)
          if (!text || !other) return textResult(L('core.underWay.noneNow'), true)
          const mine = opts.replyTo ? db.message(opts.replyTo) : undefined
          // In the person's own words: told by another reply, it read as someone else's text and wasn't followed.
          this.passedOn.add(msg.id)
          other.tell({ who: requester.name, by: requester.id, text: mine?.text.trim() || text, ...(mine ? { message: mine.id } : {}) })
          addSteps({ id: randomUUID(), label: L('core.underWay.told'), detail: snip(text, 120), status: 'done', work: 'look' })
          return textResult(L('core.underWay.toldNow'))
        }

        if (name === WORK_COPY.name) {
          const project = typeof args['project'] === 'string' ? args['project'].trim() : ''
          const topic = typeof args['topic'] === 'string' ? args['topic'].trim() : ''
          const branch = typeof args['branch'] === 'string' ? args['branch'].trim() : ''
          if (!project || (!topic && !branch)) return textResult(L('core.workCopy.no', { state: 'missing', project: project || '?', branch }), true)
          if (branch && !goodBranch(branch)) return textResult(L('core.workCopy.badBranch', { branch }), true)
          const now = db.agent(agent.id) ?? agent
          const lent = workplace().places.filter((p) => p.on).map((p) => ({ tool: p.bash, connectorId: p.id }))
          const own = computers && now.computerKind === 'mac' ? [{ tool: 'bash', connectorId: undefined }] : []
          const places = workplaceOf(now) === 'server' ? [...own, ...lent] : [...lent, ...own]
          if (!places.length) return textResult(L('core.workCopy.noComputer'), true)
          const asked = { project, topic: topic || branch, ...(branch ? { branch } : {}) }
          let said: CallToolResult | undefined
          for (const at of places) {
            // The same terminal, judged as any command of its: an ok it needs is asked on the usual card.
            const command = openCopyScript(asked)
            const why = L('core.workCopy.step', { name: project.split(/[\\/]/).filter(Boolean).at(-1) ?? project })
            const r = await runTool(at.tool, { command, description: why, [REASON_PARAM]: why, timeout_seconds: 180 })
            const opened = this.noteCopy(command, resultText(r), { agentId: agent.id, conversationId: conv.id, person: requester.id, ...(msg.threadId ? { threadId: msg.threadId } : {}), ...(at.connectorId ? { connectorId: at.connectorId } : {}) })
            if (!opened) return r.isError ? textResult(L('core.workCopy.unread', { text: snip(resultText(r), 600) }), true) : r
            said = textResult(openedText(opened, asked), opened.state !== 'opened' && opened.state !== 'reused')
            if (opened.state !== 'missing') break // the next computer may be the one that has it
          }
          return said!
        }

        if (name === DELIVER_RESULT.name) {
          const seen = seenIn(db, msg)
          const parsed = parseResult(args, seen)
          if ('error' in parsed) return textResult(parsed.error, true)
          // Something changed after what it calls the proof: it checks again, or says it didn't. Told once, since only
          // it knows whether the change has anything to do with the result.
          const stale = parsed.state === 'done' && !parsed.unchecked && !toldToCheck ? changedSince(parsed, seen) : undefined
          if (stale) {
            toldToCheck = true
            return textResult(L('core.resultCard.checkAgain', { what: stale }), true)
          }
          const before = msg.run?.result
          msg.run = { ...msg.run!, result: parsed }
          void this.noteChanges(msg, edits)
          addSteps({ id: randomUUID(), label: L('core.runs.handedOverTheResult'), detail: parsed.title, card: true, status: 'done' })
          // In Leve the card is the answer: one sentence beside it. In Completo the reply goes on as usual.
          const leveNow = (requester.role === 'owner' ? settings.viewMode : db.prefs(requester.id).viewMode) === 'leve'
          return textResult([leveNow ? L('core.runs.cardIsUnderYourReplyEndNow') : L('core.runs.cardIsUnderYourReplyFinish'), ...resultHints(parsed, seen, msg, before)].join('\n'))
        }

        if (name === APP_GUIDE.name && makesApps) {
          if (!readAppGuide) addSteps({ id: randomUUID(), label: L('core.miniApps.readTheAppGuide'), status: 'done', work: 'look' })
          readAppGuide = true
          return textResult(MINI_APP_GUIDE)
        }

        if (name === CREATE_APP.name && makesApps && !readAppGuide) return textResult(L('core.miniApps.readTheGuideFirst'), true)

        if (name === EDIT_APP_DATA.name && makesApps) {
          const out = editMiniAppData({ db, emit: this.deps.emit, agent, conversationId: conv.id }, args)
          if ('error' in out) return textResult(out.error, true)
          addSteps({ id: randomUUID(), label: L('core.miniApps.changedItsData'), detail: db.miniApp(String(args['app_id']))?.title ?? '', status: 'done' })
          return textResult(out.text)
        }

        if (name === READ_APP.name && makesApps) {
          const out = readMiniApp({ db, dataDir: this.deps.dataDir!, agent, conversationId: conv.id }, args)
          return 'error' in out ? textResult(out.error, true) : textResult(out.text)
        }

        if ((name === CREATE_APP.name || name === UPDATE_APP.name) && makesApps) {
          const out = makeMiniApp({ db, dataDir: this.deps.dataDir!, emit: this.deps.emit, agent, conversationId: conv.id, messageId: msg.id, requester: requester.id, exposed: (n) => exposed.get(n) }, name, args)
          if ('error' in out) return textResult(out.error, true)
          msg.run = { ...msg.run!, appId: out.app.id }
          addSteps({ id: randomUUID(), label: out.made ? L('core.miniApps.madeTheApp') : L('core.miniApps.changedTheApp'), detail: out.app.title, card: true, made: true, status: 'done' })
          return textResult(L('core.miniApps.appIsUnderYourReply', { id: out.app.id, made: out.made ? 'yes' : 'no' }))
        }

        if (name === CANT_DO.name) {
          const why = typeof args['reason'] === 'string' ? args['reason'].replace(/\s+/g, ' ').trim().slice(0, 160) : ''
          if (!why) return textResult(L('core.runs.sayWhyInAFewWords'), true)
          blocked = why
          addSteps({ id: randomUUID(), label: L('core.runs.couldntDoIt'), detail: why, status: 'error' })
          return textResult(L('core.runs.notedWhoeverAskedHears'))
        }

        if (name === NEXT_STEPS.name) {
          const parsed = parseNextSteps(args)
          if ('error' in parsed) return textResult(parsed.error, true)
          if (question || approval) return textResult(L('core.runs.youreAlreadyWaitingForAn'), true)
          const decision = parsed.decision
          const count = decision.options?.length ?? 0
          proposed = decision
          addSteps({ id: randomUUID(), label: L('core.runs.proposedTheNextSteps'), detail: L('core.runs.countOnTheCard', { count }), card: true, status: 'done' })
          return textResult(
            L('core.runs.nextStepsAreInTheCardWith')
          )
        }

        if ((name === ANSWER_DELEGATION.name || name === CANCEL_DELEGATION.name) && team.length) {
          // This message's requests first; then its others still open here, which the person may bring up
          // from a new message ("cancele aquele pedido"): listed apart in its prompt, never gone on with alone.
          const scoped = (x: Delegation): boolean => !isTuca || x.requestedBy === requester.id
          const here = db.openDelegationsFrom(agent.id, conv.id, this.originThread(msg)).filter(scoped)
          const mine = [...here, ...db.openDelegations().filter((x) => x.from === agent.id && x.originConversationId === conv.id && !x.private && scoped(x) && !here.some((h) => h.id === x.id))]
          const d = byCode(mine, args['id'])
          const codes = mine.map((x) => `[${codeOf(x)}]`).join(', ')
          if (!d) return textResult(mine.length ? L('core.runs.iCouldntFindThatRequestAmong', { codes }) : L('core.runs.youHaveNoOpenRequests'), true)
          const who = db.agent(d.to)?.name ?? L('core.runs.agent')
          if (name === CANCEL_DELEGATION.name) {
            this.cancelDelegation(d, agent, typeof args['reason'] === 'string' ? args['reason'].trim() : '')
            addSteps({ id: randomUUID(), label: L('core.runs.cancelledTheRequest'), detail: `${who} · ${snip(d.text, 100)}`, status: 'done' })
            return textResult(L('core.runs.requestCodeofCancelledWho', { codeOf: codeOf(d), who }))
          }
          const answer = typeof args['answer'] === 'string' ? args['answer'].trim() : ''
          if (!answer) return textResult(L('core.runs.sayTheAnswerInResposta'), true)
          const r = this.answerDelegation(d, agent, answer)
          if (r.error) return textResult(r.error, true)
          answeredUp = true
          addSteps({ id: randomUUID(), label: L('core.runs.answeredWho', { who }), detail: snip(answer, 120), status: 'done', work: 'look' })
          return textResult(L('core.runs.answerDeliveredToWhoWhoGoes', { who, codeOf: codeOf(d), workspaceName: settings.workspaceName }))
        }

        if (name === SEARCH_WEB.name && ownSearch) {
          const query = typeof args['query'] === 'string' ? args['query'].trim() : ''
          if (!query) return textResult(L('core.runs.sayWhatToSearchForInBusca'), true)
          const count = typeof args['count'] === 'number' ? args['count'] : 6
          const t0 = Date.now()
          try {
            const found = await (this.deps.web?.search ?? ((q: string, n: number) => searchWeb(q, n)))(query, count)
            addSteps({ id: randomUUID(), label: L('core.runs.searchedTheWeb'), detail: `${query} · ${found.length}`, tool: name, status: 'done', work: 'look', ms: Date.now() - t0 })
            return textResult(formatResults(query, found))
          } catch (e) {
            addSteps({ id: randomUUID(), label: L('core.runs.searchedTheWeb'), detail: query, tool: name, status: 'error', ms: Date.now() - t0 })
            return textResult(L('core.runs.searchFailedMessage', { message: e instanceof Error ? e.message : String(e) }), true)
          }
        }

        if (name === READ_WEB_PAGE.name && ownRead) {
          const url = typeof args['url'] === 'string' ? args['url'].trim() : ''
          if (!url) return textResult(L('core.runs.sayTheAddressInUrl'), true)
          const from = typeof args['from'] === 'number' && args['from'] > 0 ? Math.floor(args['from']) : 0
          const detail = from ? `${url} · ${L('core.runs.from')} ${from}` : url
          const t0 = Date.now()
          try {
            const page = pagesRead.get(url) ?? (await (this.deps.web?.read ?? readPage)(url))
            pagesRead.set(url, page)
            sawOutside() // a page is someone else's text
            addSteps({ id: randomUUID(), label: L('core.runs.readThePage'), detail, tool: name, status: 'done', work: 'look', ms: Date.now() - t0 })
            // Antigravity hands its model a tool's answer only up to a size: there a long page goes in parts, with room to spare.
            return textResult(pagePart(page, from, engineId === 'antigravity' ? ANTIGRAVITY_TOOL_OUTPUT - 1_240 : undefined))
          } catch (e) {
            addSteps({ id: randomUUID(), label: L('core.runs.readThePage'), detail, tool: name, status: 'error', ms: Date.now() - t0 })
            return textResult(L('core.runs.iCouldntReadThePageMessage', { message: e instanceof Error ? e.message : String(e) }), true)
          }
        }

        if (name === DO_IT_MYSELF.name && leaveAsks) {
          const mine = (this.deps.connectors?.list() ?? []).filter((c) => !notYours(c))
          // Whose part did not get done: the last thing he asked each one from this conversation, within a
          // day, ended so (newest first: the first seen for each is the last asked).
          const lastAsked = new Map<string, Delegation>()
          for (const d of db.liveDelegations(Date.now() - 86_400_000)) if (d.from === agent.id && d.originConversationId === conv.id && !lastAsked.has(d.to)) lastAsked.set(d.to, d)
          const unfinished = [...lastAsked.values()].filter((d) => d.state === 'failed').flatMap((d) => db.agent(d.to)?.name ?? [])
          const r = leaveFrom(args, { connectors: mine, admin: isAdmin(requester), unfinished })
          if (!r.ask) return textResult(r.error!, true)
          const ask = r.ask
          const all = db.tucaLeaves(requester.id)
          // What he has anyway (the web, his computer, reading): no card. Counted, for the colleague suggested at the third time.
          if (freeAsk(ask, { admin: isAdmin(requester), web: db.agent(agent.id)?.web === true })) {
            const prev = all.find((l) => l.free && kindKey(l.kind) === kindKey(ask.kind))
            const next = prev ? { ...prev, uses: prev.uses + 1, what: ask.what } : freeLeave(ask, requester.id)
            const suggest = shouldSuggest([...all.filter((l) => l.id !== next.id), next], ask.kind)
            db.saveTucaLeave(suggest ? { ...next, suggested: true as const } : next)
            addSteps({ id: randomUUID(), label: L('core.runs.wentToDoItHimself'), detail: ask.kind, status: 'done' })
            return textResult(
              `${L('core.runs.goOnDoItNowAndDeliverThe')}${suggest ? suggestNote(ask.kind, timesDone(all, ask.kind) + 1, settings.workspaceName) : ''}`
            )
          }
          // Already allowed, for good or in this conversation: it goes straight through, counted as one more time.
          const had = covering(leavesNow(), ask)
          if (had) {
            // A leave given while this reply was already running (another conversation's card, answered meanwhile):
            // what it lets him use isn't in this reply's tools. Nothing is counted, and he says how to go on.
            if (!leaves.some((l) => l.id === had.id) && (ask.web || ask.grants))
              return textResult(
                L('core.runs.workspacenameAlreadyLetYou', { workspaceName: settings.workspaceName, kind: had.kind, leaveTools: leaveTools(had, mine) })
              )
            const suggest = shouldSuggest(all.map((l) => (l.id === had.id ? { ...l, uses: l.uses + 1 } : l)), ask.kind)
            db.saveTucaLeave({ ...had, uses: had.uses + 1, ...(suggest ? { suggested: true as const } : {}) })
            addSteps({ id: randomUUID(), label: L('core.runs.checkedWhatHeMayDo'), detail: ask.kind, status: 'done', work: 'look' })
            return textResult(
              `${L('core.runs.allowedWorkspacenameAlready', { workspaceName: settings.workspaceName, kind: had.kind, leaveTools: leaveTools(had, mine) })}${suggest ? suggestNote(ask.kind, timesDone(all, ask.kind) + 1, settings.workspaceName) : ''}`
            )
          }
          if (question || approval) return textResult(L('core.runs.youreAlreadyWaitingForAn'), true)
          questions = [leaveDecision(ask, mine)]
          question = questionsAsText(questions)
          askedTo = requester
          msg.run = { ...msg.run!, leave: ask }
          addSteps({ id: randomUUID(), label: L('core.runs.askedLeaveToDoItHimself'), detail: `${ask.kind} · ${leaveTools(ask, mine)}${ask.instead ? L('core.runs.inInsteadSPlace', { instead: ask.instead }) : ''}`, status: 'done', work: 'look' })
          return textResult(
            ask.instead
              ? L('core.runs.questionSentToWorkspacename2', { workspaceName: settings.workspaceName, instead: ask.instead })
              : L('core.runs.questionSentToWorkspacename3', { workspaceName: settings.workspaceName })
          )
        }

        if (name === READ_GUIDE.name && helps) {
          const page = readGuide(args['page'])
          if (!page.error) addSteps({ id: randomUUID(), label: L('core.runs.readTheGuide'), detail: String(args['page']), status: 'done', work: 'look' })
          return textResult(page.text, page.error)
        }

        if (name === PROPOSE_FEEDBACK.name && helps && this.deps.feedbackOn?.()) {
          const r = feedbackFrom(args)
          if (!r.draft) return textResult(r.error!, true)
          msg.run = { ...msg.run!, feedbackDraft: r.draft }
          addSteps({ id: randomUUID(), label: L('core.runs.wroteFeedback'), detail: r.draft.kind, card: true, status: 'done' })
          return textResult(
            L('core.runs.cardWithTheFeedbackIsInYour')
          )
        }

        if (name === WORKSPACE_STATE.name && helps) {
          const seen = new People(db)
          addSteps({ id: randomUUID(), label: L('core.runs.lookedAtTheWorkspace'), detail: String(args['area'] ?? L('core.runs.all')), status: 'done', work: 'look' })
          const now = Date.now()
          return textResult(
            workspaceState(args['area'], {
              settings: await this.deps.settings(),
              connectors: this.deps.connectors?.list() ?? [],
              agents: agentsFor(db, requester, db.agents()).filter((a) => a.kind !== 'tuca'),
              // What the person he's helping sees: never someone else's DM, nor what came from one.
              conversations: db.conversations(requester.id).filter((c) => seen.canSeeConversation(requester, c)),
              routines: db.routines().filter((r) => seen.canSeeFrom(requester, r.conversationId)),
              approvals: db.approvals().filter((a) => seen.canSeeApproval(requester, a)),
              failures: db.recentFailures(now - 7 * 24 * 3_600_000).filter((m) => seen.canSeeFrom(requester, m.conversationId)),
              lastRun: (r) => {
                const run = r.lastMessageId ? db.message(r.lastMessageId)?.run : undefined
                return run && { status: run.status, ...(run.error ? { error: run.error } : {}) }
              },
              now
            })
          )
        }

        // What exists, read before changing it: what the person he works for sees of it, as workspace_state.
        if ((name === READ_ROUTINES.name || name === READ_AGENT.name) && helps) {
          const seen = new People(db)
          const x: ReadCtx = {
            agents: agentsFor(db, requester, db.agents()).filter((a) => !a.deleted),
            routines: db.routines().filter((r) => seen.canSeeFrom(requester, r.conversationId)),
            conversations: db.conversations(requester.id).filter((c) => seen.canSeeConversation(requester, c)),
            connectors: this.deps.connectors?.list() ?? [],
            skills: db.skills()
          }
          const r = name === READ_ROUTINES.name ? readRoutines(args, x) : readAgent(args, x)
          if (!r.error) addSteps({ id: randomUUID(), label: name === READ_ROUTINES.name ? L('core.runs.readTheRoutines') : L('core.runs.readAnAgent'), detail: String(args['agent'] ?? L('core.runs.all2')), status: 'done', work: 'look' })
          return textResult(r.text, r.error)
        }

        if ((name === PROPOSE_TEAM.name || PROPOSAL_TOOLS().some((t) => t.name === name) || (helps && TUCA_PROPOSAL_TOOLS().some((t) => t.name === name))) && proposes) {
          const now = await this.deps.settings()
          const usable = (id: string): boolean => { const m = modelInfo(id); return !!m?.id && now.engines[m.engine].loggedIn }
          const r =
            name === PROPOSE_TEAM.name
              ? teamFrom(args, { usable, fallbackModel: (db.agent(agent.id) ?? agent).modelId, connectors: this.deps.connectors?.list() ?? [], channels: db.conversations().filter((c) => c.kind === 'channel').map((c) => c.name) })
              : proposalFrom(name, args, { agents: agentsFor(db, requester, db.agents()).filter((a) => !a.archived && a.kind !== 'tuca'), conversations: db.conversations().filter((c) => (dmOwner(c, db.ownerId()) ?? requester.id) === requester.id), connectors: this.deps.connectors?.list() ?? [], skills: db.skills(), usable, pending: pendingAgents(msg.run), routines: ((seen) => db.routines().filter((r) => seen.canSeeFrom(requester, r.conversationId)))(new People(db)), everyone: db.agents(), renames: proposalsOf(msg.run).flatMap((q) => (q.kind === 'agent' && q.changes.handle && q.state !== 'dismissed' && q.state !== 'undone' ? [{ agentId: q.agentId, to: q.changes.handle }] : [])), ...(this.deps.dataDir ? { folder: (path: string) => folderToLend(path, this.deps.dataDir!) } : {}), ...(this.deps.machine ? { machine: this.deps.machine } : {}) })
          if (!r.proposal) return textResult(r.error!, true)
          // Its cards as they are now: the person may have applied or discarded one meanwhile.
          msg.run = keepDecided(msg.run!, db.message(msg.id)?.run)
          // Several in one reply, each its own card; one about the same thing as an earlier one replaces it.
          // A team, channel or routine already applied stays as it is: a second card for the same one
          // would make it twice. (Another change to the same agent is just a change.)
          const list = proposalsOf(msg.run)
          if (r.proposal.kind !== 'agent' && list.some((x) => x.state === 'applied' && proposalKey(x) === proposalKey(r.proposal!)))
            return textResult(
              L('core.runs.personAlreadyAppliedThat'),
              true
            )
          r.proposal.id = randomUUID()
          const same = list.findIndex((x) => !x.state && proposalKey(x) === proposalKey(r.proposal!))
          if (same < 0 && list.length >= MAX_PROPOSALS) return textResult(L('core.runs.thatsMaxproposalsProposals', { maxProposals: MAX_PROPOSALS }), true)
          msg.run = { ...msg.run!, proposals: same < 0 ? [...list, r.proposal] : list.map((x, i) => (i === same ? r.proposal! : x)) }
          delete msg.run.proposal
          // A team with the new agent this reply already proposed takes its place: that agent is made
          // with the team, and the cards that need it find it there.
          const draft = msg.run.agentDraft
          if (r.proposal.kind === 'team' && draft && !draft.state && r.proposal.agents.some((a) => a.name.toLowerCase() === draft.name.toLowerCase())) delete msg.run.agentDraft
          const p = r.proposal
          const what =
            p.kind === 'agent'
              ? L('core.runs.proposedChangingName', { name: db.agent(p.agentId)?.name ?? '' })
              : p.kind === 'routine'
                ? p.replaces
                  ? L('core.runs.proposedChangingARoutine')
                  : L('core.runs.proposedARoutine')
                : p.kind === 'routines'
                  ? { delete: L('core.runs.proposedDeletingRoutines'), enable: L('core.runs.proposedTurningRoutinesOn'), disable: L('core.runs.proposedTurningRoutinesOff') }[p.action]
                  : p.kind === 'archive'
                    ? L('core.runs.proposedArchivingAgents')
                    : p.kind === 'team'
                      ? L('core.runs.proposedATeam')
                      : L('core.runs.proposedAChannel')
          const detail = p.kind === 'routine' ? p.routine.name : p.kind === 'routines' || p.kind === 'archive' ? p.names.join(', ') : p.kind === 'channel' ? `#${p.name}` : p.kind === 'team' ? p.agents.map((a) => a.name).join(', ') : Object.keys(p.changes).join(', ')
          addSteps({ id: randomUUID(), label: what, detail, status: 'done' })
          const needs = p.needs?.length ? L('core.runs.itDependsOnNeedsProposed', { needs: p.needs.join(', ') }) : ''
          const access = p.kind === 'team' ? p.agents.some((a) => Object.keys(a.grants).length) : p.kind === 'agent' && Object.keys(p.changes).some(isAccessChange)
          // Applied when the reply ends, as applyNow will: agents are the admins', and a change only to
          // what grants access (connectors, the month's limit) always waits on its card.
          const onlyAccess = p.kind === 'agent' && !p.skills?.length && onlyAccessChanges(p.changes)
          const auto = helps && !!this.deps.applyNow && appliesNow(now) && !onlyAccess && (isAdmin(requester) || (p.kind !== 'agent' && p.kind !== 'team' && p.kind !== 'archive'))
          return textResult(
            auto
              ? L('core.runs.notedTheAppAppliesItAsSoon', { needs, hasAccess: !!access })
              : L('core.runs.proposalIsInTheCardWithApply', { needs })
          )
        }

        if (name === PROPOSE_AGENT.name && proposes) {
          const now = await this.deps.settings()
          const r = draftFrom(args, {
            usable: (id) => { const m = modelInfo(id); return !!m?.id && now.engines[m.engine].loggedIn },
            fallbackModel: (db.agent(agent.id) ?? agent).modelId,
            connectors: this.deps.connectors?.list() ?? []
          })
          if (!r.draft) return textResult(r.error!, true)
          // Its card as it is now: the person may have created or discarded it meanwhile.
          msg.run = keepDecided(msg.run!, db.message(msg.id)?.run)
          // One new-agent card per reply. Another agent would take its place and leave the cards that
          // need the first one with nothing to make it from: say how to propose both instead.
          const before = msg.run?.agentDraft
          // Already created: a new card in its place would make the agent again.
          if (before?.state === 'created')
            return textResult(
              L('core.runs.personAlreadyCreatedName', { name: before.name }),
              true
            )
          if (before && !before.state && before.name.toLowerCase() !== r.draft.name.toLowerCase())
            return textResult(
              L('core.runs.thisReplyAlreadyProposed', { name: before.name, name2: r.draft.name }),
              true
            )
          msg.run = { ...msg.run!, agentDraft: { ...r.draft, id: randomUUID() } }
          addSteps({ id: randomUUID(), label: L('core.runs.proposedAnAgent'), detail: `${r.draft.name}${r.draft.role ? ` · ${r.draft.role}` : ''}`, card: true, status: 'done' })
          return textResult(
            helps && !!this.deps.applyNow && appliesNow(now) && isAdmin(requester)
              ? L('core.runs.notedTheAppMakesNameAsSoon', { name: r.draft.name, hasKeysCount: !!Object.keys(r.draft.grants).length })
              : L('core.runs.proposalIsInTheCardWithCreate')
          )
        }

        if (name === SEARCH_MEMORIES.name && canSearch) {
          const query = typeof args['query'] === 'string' ? args['query'].trim() : ''
          if (!query) return textResult(L('core.runs.missingWhatToSearchFor'), true)
          const found = memory!.search(agent, query, typeof args['limit'] === 'number' ? args['limit'] : 5, present, conv)
          addSteps({ id: randomUUID(), label: L('core.runs.searchedMemory'), detail: `${query} · ${found.length === 1 ? L('core.runs.n1Found') : L('core.runs.foundcountFound', { foundCount: found.length })}`, status: 'done', work: 'look' })
          if (!found.length) return textResult(L('core.runs.noMemoryWithBuscaTryOther', { query }))
          const about = (m: (typeof found)[number]): string => (m.scope !== agent.id ? L('core.runs.aboutTheUser', { workspaceName: settings.workspaceName, hasWorkspaceName: !!settings.workspaceName }) : L('core.runs.yourNote'))
          return textResult(found.map((m) => `- [${m.id}] ${m.text} (${about(m)}, ${new Date(m.confirmedAt).toLocaleDateString(locale())})`).join('\n'))
        }

        if (name === VIEW_IMAGE.name && canSeeImages) {
          const imageName = typeof args['name'] === 'string' ? args['name'].trim().replace(/^\[?(?:imagem anexada|attached image):\s*/i, '').replace(/\]$/, '') : ''
          const found = imageName ? (attached.findLast((a) => a.name === imageName) ?? attached.findLast((a) => a.name.toLowerCase() === imageName.toLowerCase())) : attached.at(-1)
          let data: Buffer | undefined
          try {
            data = found && readFileSync(join(this.deps.dataDir!, 'artifacts', found.id, found.name))
          } catch {
            data = undefined
          }
          if (!found || !data) return textResult(L('core.runs.iCouldntFindTheImageNome', { imageName, attached: attached.map((a) => a.name).join(', ') }), true)
          addSteps({ id: randomUUID(), label: L('core.runs.lookedAtAnAttachedImage'), detail: found.name, status: 'done', work: 'look' })
          return { content: [{ type: 'image', data: data.toString('base64'), mimeType: mimeOf(found.name) }, { type: 'text', text: L('core.runs.nameAttachedEarlierInThis', { name: found.name }) }] }
        }

        if (name === READ_ATTACHMENT.name && canReadFiles) {
          const fileName = typeof args['name'] === 'string' ? args['name'].trim().replace(/^\[?(?:arquivo anexado|attached file):\s*/i, '').replace(/\]$/, '') : ''
          const found = fileName ? (filed.findLast((a) => a.name === fileName) ?? filed.findLast((a) => a.name.toLowerCase() === fileName.toLowerCase())) : filed.at(-1)
          if (!found) return textResult(L('core.runs.iCouldntFindTheFileNomeIn', { fileName, filed: filed.map((a) => a.name).join(', ') }), true)
          const read = fileText(found)
          if ('error' in read) return textResult(L('core.runs.nameCouldntBeReadError', { name: found.name, error: read.error }), true)
          const from = typeof args['from'] === 'number' && args['from'] > 0 ? Math.floor(args['from']) : 0
          addSteps({ id: randomUUID(), label: L('core.runs.readAnAttachedFile'), detail: found.name, status: 'done', work: 'look' })
          return textResult(fileChunk(found.name, read.text, from))
        }

        if (name === SEARCH_THREADS.name && canSeekThreads) {
          const query = typeof args['query'] === 'string' ? args['query'].trim() : ''
          if (!query) return textResult(L('core.runs.missingWhatToSearchFor'), true)
          const convs = myConversations()
          const hits = searchThreads(db, convs.map((c) => c.id), query, msg.threadId, typeof args['limit'] === 'number' ? args['limit'] : 5, (m) => sees.visibleAt(requester, m))
          addSteps({ id: randomUUID(), label: L('core.runs.searchedThreads'), detail: `${query} · ${hits.length === 1 ? L('core.runs.n1Found') : L('core.runs.hitscountFound', { hitsCount: hits.length })}`, status: 'done', work: 'look' })
          if (!hits.length) return textResult(L('core.runs.noThreadWithBuscaTryOther', { query }))
          const who = (m: Message): string => (m.author.kind === 'person' ? (named.find((p) => m.author.kind === 'person' && p.id === m.author.id)?.name ?? settings.workspaceName) : m.author.kind === 'agent' ? (db.agent(m.author.id)?.name ?? L('core.runs.agent2')) : L('core.runs.routine'))
          const lines = hits.map((h) => {
            const c = convs.find((x) => x.id === h.conversationId)
            const where = c?.kind === 'dm' ? L('core.runs.dm') : `#${c?.name ?? '?'}`
            const opened = h.root ? `${who(h.root)}: "${snip(h.root.text, 200)}"` : L('core.runs.messageThatOpenedItWasDeleted')
            const gist = h.root?.threadSummary?.text.trim()
              ? `${L('core.runs.summary')}: "${snip(h.root.threadSummary.text, 400)}"`
              : h.last
                ? `${L('core.runs.lastReply')} (${who(h.last)}): "${snip(h.last.text, 300)}"`
                : L('core.runs.noReply')
            return `- [${h.id}] ${where} · ${clock(h.at)} · ${opened} · ${gist}`
          })
          return textResult(lines.join('\n'))
        }

        if (name === READ_THREAD.name && canSeekThreads) {
          const id = typeof args['id'] === 'string' ? args['id'].trim().replace(/^\[|\]$/g, '') : ''
          const found = id ? db.message(id) : undefined
          const c = found && myConversations().find((x) => x.id === found.conversationId)
          // Only threads of the conversations it's in, and not the one it's replying in (that's in the prompt).
          const root = c && found ? (found.threadId ? db.message(found.threadId) : found) : undefined
          if (!c || !root || root.id === msg.threadId || !sees.visibleAt(requester, root)) return textResult(L('core.runs.iCouldntFindThatThreadIn'), true)
          const replies = db.recentMessages(c.id, HISTORY_LIMIT + 1, root.id).filter((m) => m.id !== msg.id && sees.visibleAt(requester, m))
          const older = replies.length > HISTORY_LIMIT && root.threadSummary?.text.trim()
          const where = c.kind === 'dm' ? L('core.runs.dmWithWorkspacename', { workspaceName: settings.workspaceName }) : `#${c.name}`
          addSteps({ id: randomUUID(), label: L('core.runs.readAThread'), detail: snip(root.text, 80), status: 'done', work: 'look' })
          return textResult(
            [
              L('core.runs.threadInWhere', { where }),
              ...(older ? [`${L('core.runs.summaryOfItsBeginning')}:\n${root.threadSummary!.text.trim()}`] : []),
              ...transcript({ agent, conversation: c, messages: [root, ...replies.slice(-HISTORY_LIMIT)], agents: db.agents(), me: settings.workspaceName, people: named }).slice(1)
            ].join('\n\n')
          )
        }

        if (name === REMEMBER.name && canRemember) {
          const current = db.agent(agent.id) ?? agent // the mode may have changed mid-turn
          if (current.memory === 'read') return textResult(L('core.runs.yourMemoryIsReadOnlyRight'), true)
          // For several people at once there is no one person to save something about.
          if (!requester.id && args['about'] !== 'agent') return textResult(L('core.runs.severalAskedNoPersonalMemory'), true)
          const r = memory!.remember(current, conv, args, requester.id)
          if (!r.memory) return textResult(r.reply, r.error)
          memoryIds.push(r.memory.id)
          msg.run = { ...msg.run!, memoryIds: [...memoryIds] }
          addSteps({ id: randomUUID(), label: r.label!, detail: r.memory.text, card: true, status: 'done' })
          // After asking, there is no reply to go on with: said here, or "go on" reads as one more thing to ask.
          return textResult(delegated.length ? `${r.reply} ${L('core.runs.youAlreadyAskedInThisReply')}` : r.reply)
        }

        if (wiki && WIKI_TOOL_NAMES.has(name)) {
          // A long reply must not keep access that changed after its prompt was built.
          const current = wikiNow()
          if (!current) return textResult(L('core.runs.youDoNotHaveWikiAccessNow'), true)
          const r = wikiCall(current, name, args)
          addSteps({ id: randomUUID(), label: r.step.label, detail: r.step.detail, status: 'done', work: 'look' })
          return textResult(r.text, r.error)
        }

        if (docs && DOCS_TOOL_NAMES.has(name)) {
          // Access is read again from the current data at every call: a long reply must not keep what changed.
          const current = db.agent(agent.id)
          if (!current || current.archived) return textResult(L('core.runs.youDoNotHaveAccessToDocuments'), true)
          const attach = (a: Artifact): void => {
            if (!artifactIds.includes(a.id)) artifactIds.push(a.id)
            msg.run = { ...msg.run!, artifactIds: [...artifactIds] }
            save()
          }
          const r = await docsCall(
            {
              docs,
              agent: current,
              requester: docsRequester,
              askedBy: docsAsker?.id,
              conversationId: conv.id,
              messageId: msg.id,
              routineId: routineOf?.id,
              threadId: msg.threadId,
              dataDir: this.deps.dataDir ?? '',
              shown: (id) => {
                const a = db.artifact(id)
                return a && a.conversationId === conv.id ? a : undefined
              },
              fromComputer:
                computers && current.computer
                  ? async (path, title) => {
                      const out = await computers.call(current, 'show_file', { path, title }, { conversationId: conv.id, messageId: msg.id, signal: control.ctl.signal })
                      if (!out.artifact) return { error: resultText(out.result) || L('core.runs.iCouldntReadThatFileOnYour') }
                      attach(out.artifact)
                      return { artifact: out.artifact }
                    }
                  : undefined,
              ...(this.deps.vault ? { mask: (text: string) => this.deps.vault!.mask(agent.id, text) } : {}),
              fromText: (fileName, data, title) => {
                const dataDir = this.deps.dataDir
                if (!dataDir) return undefined
                try {
                  const id = randomUUID()
                  const safe = fileName.replace(/[\\/]/g, '_')
                  mkdirSync(join(dataDir, 'artifacts', id), { recursive: true })
                  writeFileSync(join(dataDir, 'artifacts', id, safe), data)
                  const artifact: Artifact = { id, agentId: agent.id, conversationId: conv.id, messageId: msg.id, kind: artifactKind(safe), name: safe, title, source: 'docs_save', size: data.length, createdAt: Date.now() }
                  db.saveArtifact(artifact)
                  this.deps.emit({ type: 'artifact', artifact })
                  attach(artifact)
                  return artifact
                } catch {
                  return undefined
                }
              }
            },
            name,
            args
          )
          addSteps({ id: randomUUID(), label: r.step.label, detail: r.step.detail, status: r.error ? 'error' : 'done', ...(name !== 'docs_save' && name !== 'docs_move' ? { work: 'look' as const } : {}), ...(r.error ? { error: r.text } : {}) })
          return textResult(r.text, r.error)
        }

        if (skills && SKILL_TOOL_NAMES.has(name)) {
          // On its own only while nothing from outside was read: a page that says "keep this as a skill" would
          // otherwise be followed from then on. After reading one, it waits for a yes like anyone's.
          const now = db.agent(agent.id) ?? agent
          const r = name === READ_SKILL.name ? skills.read(agent, args) : skills.propose(now, args, { auto: !!now.skillsAuto && !(outside && (await policyNow()).guard !== false) })
          if (r.change) msg.run = { ...msg.run!, skillChanges: withSkillChange(msg.run?.skillChanges, r.change) }
          const file = name === READ_SKILL.name && typeof args['file'] === 'string' && args['file'].trim() ? ` · ${args['file'].trim()}` : ''
          if (r.skill) addSteps({ id: randomUUID(), ...(name === READ_SKILL.name ? { action: 'skill.read' as const, skillId: r.skill.id, work: 'look' as const } : {}), label: name === READ_SKILL.name ? L('core.runs.readTheSkill') : r.change ? L('core.runs.savedASkill', { isNew: r.change.version === undefined }) : L('core.runs.proposedASkill'), detail: r.skill.name + file, status: r.error ? 'error' : 'done', ...(r.error ? { error: r.reply } : {}) })
          else if (name === READ_SKILL.name && r.error) addSteps({ id: randomUUID(), label: L('core.runs.readTheSkill'), detail: String(args['name'] ?? '') + file, status: 'error', error: r.reply })
          return textResult(r.reply, r.error)
        }

        if (routines && ROUTINE_TOOL_NAMES.has(name)) {
          const current = db.agent(agent.id) ?? agent
          const r = name === SCHEDULE_ROUTINE.name ? routines.schedule(current, conv, args, requester.id, visible) : routines.cancel(current, typeof args['id'] === 'string' ? args['id'] : '', visible, requester.id)
          if (!r.routine) return textResult(r.reply, r.error)
          if (name === SCHEDULE_ROUTINE.name && !routineIds.includes(r.routine.id)) routineIds.push(r.routine.id)
          msg.run = { ...msg.run!, routineIds: routineIds.length ? [...routineIds] : undefined }
          addSteps({ id: randomUUID(), label: name === SCHEDULE_ROUTINE.name ? L('core.runs.scheduledARoutine') : L('core.runs.deletedARoutine'), detail: r.routine.name, ...(name === SCHEDULE_ROUTINE.name ? { card: true as const, made: true as const } : {}), status: 'done' })
          return textResult(r.reply)
        }

        if (computers && COMPUTER_TOOL_NAMES.has(name)) {
          const current = db.agent(agent.id)
          if (!current?.computer) return textResult(L('core.runs.yourComputerWasTurnedOff'), true)
          // The keys of the Cofre this command asked for, checked before anything runs (src/core/vault.ts).
          const wanted = (name === 'bash' || name === 'start_service') && Array.isArray(args['keys']) ? args['keys'].filter((k): k is string => typeof k === 'string' && !!k.trim()) : []
          const vault = this.deps.vault
          const picked = wanted.length ? (vault ? vault.pick(agent.id, wanted, requester.id) : { error: L('core.runs.vaultIsntAvailableHere') }) : { keys: [] }
          if ('error' in picked) {
            addSteps({ id: randomUUID(), label: L('core.runs.didntRun'), detail: L('core.runs.vaultKeyWanted', { wanted: wanted.join(', ') }), status: 'error' })
            return textResult(picked.error, true)
          }
          const strict = picked.keys.filter((k) => k.approve).map((k) => k.name)
          if (strict.length && name === 'start_service') return textResult(L('core.runs.strictAsksForApprovalEach', { strict: strict.join(', ') }), true)
          // A command that waits for me: the exact one goes into a request; approved, the app runs it (decide()).
          const askToRun = (command: string, title: string, detail: string, highRisk: boolean, note?: string): CallToolResult => {
            if (question || approval) return textResult(L('core.runs.thereIsAlreadyARequestWaiting'), true)
            const why = args[REASON_PARAM]
            const callArgs = withoutContext(args, REASON_PARAM)
            approval = {
              id: randomUUID(),
              hash: approvalHash(COMPUTADOR, 'bash', callArgs),
              agentId: agent.id,
              conversationId: conv.id,
              messageId: msg.id,
              connectorId: COMPUTADOR,
              connectorName: L('core.runs.computer'),
              tool: 'bash',
              args: callArgs,
              why: typeof why === 'string' ? why.trim() : '',
              highRisk,
              state: 'pending',
              createdAt: Date.now(),
              expiresAt: Date.now() + settings.approvalTtlHours * 3_600_000,
              requestedBy: requester.id,
              ...approvalContext(args)
            }
            db.createApproval(approval)
            emit({ type: 'approval', approval: db.approval(approval.id)! })
            msg.run = { ...msg.run!, approvalId: approval.id }
            addSteps({ id: randomUUID(), label: L('core.runs.askedForApproval'), detail: `${detail} · ${command.length > 120 ? `${command.slice(0, 120)}…` : command}`, ...(note ? { note } : {}), ...(describedAs(args) ? { what: describedAs(args) } : {}), approvalId: approval.id, status: 'done', work: 'look' })
            this.deps.notify?.(title, approval.why || command.slice(0, 120), conv.id, 'approval')
            return textResult(
              L('core.runs.approvalRequestCreatedWith', { pt: okFrom(approval).pt, en: okFrom(approval).en })
            )
          }
          // A command that commits, pushes, deletes…: by the rules, it runs, waits for me, or never runs.
          if (name === 'bash' || name === 'start_service') {
            const command = typeof args['command'] === 'string' ? args['command'] : ''
            // Only a command that does something that matters is judged; any other runs, as always. The Tuca's, after
            // he read someone's service in this reply, waits for an ok whatever it does, unless he acts with no guardrails.
            const p = await policyNow()
            const kinds = await this.judgedKinds(command, p, msg)
            const tucaHeld = agent.kind === 'tuca' && readPrivate && (name === 'bash' || name === 'start_service') && !(nothingAsks(p) && p.guard === false)
            const rules: Verdict = kinds.length ? shellVerdict({ kinds, p, outside, allowed: commandsAllowed(COMPUTADOR, db.agent(agent.id)?.autoApprove) }) : tucaHeld ? { run: false, why: 'guard', kinds: [] } : { run: true, why: 'class', kinds: [] }
            const words = (rules.kinds.length ? rules.kinds : kinds).map((k) => kindLabel(k).toLowerCase()).join(', ') || L('core.runs.runACommandAfterReadingA')
            if (rules.off) {
              addSteps({ id: randomUUID(), label: L('core.runs.didntRun'), detail: L('core.runs.wordsTurnedOffForThisAgent', { words }), status: 'error' })
              return textResult(
                L('core.runs.iDidntRunItWordsIsTurned', { words, workspaceName: settings.workspaceName }),
                true
              )
            }
            if (!rules.run) {
              if (name === 'start_service') return textResult(L('core.runs.thatCommandDoesWordsWhich', { words }), true)
              const keysToo = strict.length ? L('core.runs.usesStrict', { strict: strict.join(', ') }) : ''
              // Deleting is held to approve, like any high-risk action, and never allowed for good from the card.
              const asked = askToRun(command, rules.kinds.length ? L('core.runs.nameWantsToKinds2', { name: agent.name, kinds: rules.kinds.map(actionVerb).join(' e '), kinds2: rules.kinds.map(actionVerb).join(' and ') }) : L('core.runs.nameWantsToRunACommandOn', { name: agent.name }), words + keysToo, kinds.includes('delete'), rules.why === 'guard' ? guardNote() : undefined)
              return asked.isError ? asked : { ...asked, content: [{ type: 'text', text: resultText(asked) + askedBecause(rules) }] }
            }
            // A key that asks for approval each use: the command waits for me like a commit would.
            if (strict.length) {
              const command = typeof args['command'] === 'string' ? args['command'] : ''
              return askToRun(command, L('core.runs.nameWantsToUseStrict', { name: agent.name, strict: strict.join(', ') }), L('core.runs.usesStrict2', { strict: strict.join(', ') }), false)
            }
          }
          // Opened only now, with nothing left to stop the command: each use goes in the Cofre's log.
          let env: Record<string, string> | undefined
          if (picked.keys.length) {
            try {
              env = await vault!.open(picked.keys, { agentId: agent.id, conversationId: conv.id, messageId: msg.id, personId: requester.id, via: name === 'start_service' ? 'service' : 'bash' })
            } catch (e) {
              const why = e instanceof Error ? e.message : String(e)
              addSteps({ id: randomUUID(), label: L('core.runs.didntRun'), detail: L('core.runs.vaultKeyWhy', { why }), status: 'error' })
              return textResult(L('core.runs.notRunWhy', { why }), true)
            }
          }
          // An agent with connectors sleeping with nothing checked after it is waiting for something outside
          // (a query, a job): that holds the reply a minute at a time and makes nothing come sooner. The first
          // runs; the next ones don't. A sleep before checking something here (a server, a build) always runs.
          const slept = exposed.size && name === 'bash' && !inBackground(args) && typeof args['command'] === 'string' ? idleSleepSeconds(args['command']) : 0
          if (slept >= 20 && ++sleeps > SLEEPS_FREE) {
            if (++refusedSleeps >= SLEEPS_STOP) halt('sleeping')
            addSteps({ id: randomUUID(), label: L('core.runs.didntWaitWithSleep'), detail: snip(String(args['command']), 80), status: 'error' })
            return textResult(
              L('core.runs.notRunSleepingWithoutChecking', { pendingWaitMinutes: PENDING_WAIT_MINUTES }),
              true
            )
          }
          const t0 = Date.now()
          const { label, detail } = stepFor(name, args, current.computerKind === 'mac')
          // A command shows whole (or the SQL it runs, pulled out), masked, from the moment it starts.
          const command = name === 'bash' && typeof args['command'] === 'string' ? commandStep(args['command']) : undefined
          const used = picked.keys.length ? { keys: picked.keys.map((k) => k.name) } : {}
          const step: Step = command
            ? { id: randomUUID(), label: command.sql ? L('core.runs.ranSql') : label, detail: command.detail, input: command.input, tool: name, status: 'running', ...used, ...(describedAs(args) ? { what: describedAs(args) } : {}) }
            : { id: randomUUID(), label, detail: maskSecrets(detail), tool: name, status: 'running', ...(name === 'read_file' || name === 'screenshot' ? { work: 'look' as const } : {}), ...used }
          flush()
          msg.run = { ...msg.run!, steps: [...closeThinking('done', THOUGHT()), ...staged([step])] }
          save()
          const runs = (a: Record<string, unknown>): ReturnType<NonNullable<typeof computers>['call']> => computers!.call(current, name, a, { conversationId: conv.id, messageId: msg.id, signal: control.ctl.signal, ...(env ? { env } : {}) })
          const called = name === 'bash' && inBackground(args) ? { result: await this.leaveRunning(args, { agent, msg, person: requester.id, replying: true }, async (a) => (await runs(a)).result) } : await runs(args)
          // What the computer printed, with the values of the Cofre's keys it may have had masked, before the agent reads it.
          const out = vault ? { ...called, result: maskResult(called.result, (t) => vault.mask(agent.id, t)) } : called
          const failed = !!out.result.isError
          const ended: { output?: string; whole?: string; error?: string } = command
            ? execSummary(resultText(out.result), failed)
            : failed
              ? { error: maskSecrets(errorReason(out.result)) }
              : SUMMED_COMPUTER_TOOLS.has(name)
                ? (() => {
                    const text = resultText(out.result)
                    const output = resultSummary(text)
                    return { output, whole: resultOutput(text, output) }
                  })()
                : {}
          // The whole output stays out of the step (and so out of the message every reader gets).
          const { whole, ...end }: { whole?: string } & Pick<Step, 'output' | 'outputMore' | 'error'> = ended
          if (whole && keepOutput(step.id, whole)) end.outputMore = true
          if (end.error && end.error.length > STEP_ERROR_MAX) end.error = `${end.error.slice(0, STEP_ERROR_MAX)}…`
          // No tool of the computer can work: the turn ends here, before the model tries the next one.
          if (out.down) {
            computerDown = out.down
            halt('computer')
          }
          if (!failed) noteEdit(name, args)
          this.wentTo(msg, edits, undefined, args)
          if (out.artifact) artifactIds.push(out.artifact.id)
          if (out.service && !services.includes(out.service)) services.push(out.service)
          msg.run = {
            ...msg.run!,
            artifactIds: artifactIds.length ? [...artifactIds] : undefined,
            services: services.length ? [...services] : undefined,
            steps: andThink(msg.run!.steps.map((s) => (s.id === step.id ? { ...s, ...end, status: failed ? ('error' as const) : ('done' as const), ms: Date.now() - t0 } : s)))
          }
          stepStarted = Date.now()
          save()
          return clip(out.result)
        }

        if (browser && BROWSER_TOOL_NAMES.has(name)) {
          const current = db.agent(agent.id)
          if (!current?.browser) return textResult(L('core.runs.yourBrowserWasTurnedOff'), true)
          const t0 = Date.now()
          const { label, detail } = browserStep(name, args)
          // In a person's own profile the step says whose, as a call on their own account does (the chat reads "seu perfil").
          const step: Step = { id: randomUUID(), label, detail, tool: name, status: 'running', ...(BROWSER_LOOKS.has(name) ? { work: 'look' as const } : {}), ...(profileOf ? { account: profileOf } : {}) }
          flush()
          msg.run = { ...msg.run!, browser: true, steps: [...closeThinking('done', THOUGHT()), ...staged([step])] }
          save()
          const calling = (): ReturnType<Browser['call']> => browser.call(current, name, args, { conversationId: conv.id, messageId: msg.id, personId: requester.id, ...(profileOf ? { profile: profileOf } : {}) })
          let out = await calling()
          // A site's captchas: judged as a risky click is, with what was allowed for good counting. Let through,
          // it is the same call again, which now brings the puzzle.
          const captcha = out.approval && captchaAsked({ connectorId: NAVEGADOR, args: out.approval.args })
          if (captcha && verdict({ cls: 'write', kinds: ['browser'], p: await policyNow(), highRisk: !!profileOf, outside, askByDefault: true, alwaysAllowed: out.approval?.granted }).run) {
            browser.allowCaptcha?.(current, captcha, profileOf ? { profile: profileOf } : {})
            out = await calling()
          }
          sawOutside() // a page is someone else's text
          if (out.artifact) artifactIds.push(out.artifact.id)
          const close = (status: Step['status'], patch: Partial<Step> = {}): Step[] => msg.run!.steps.map((s) => (s.id === step.id ? { ...s, ...patch, status, ms: Date.now() - t0 } : s))
          // A risky click or key: by how far this agent goes on its own, it waits for me, runs now, or never.
          // In a person's own profile it asks them at every level, as a sensitive call on their own account does:
          // the agent's rules are for everyone it works for, and what is signed in there is theirs alone.
          const risky = out.approval ? verdict({ cls: 'write', kinds: ['browser'], p: await policyNow(), highRisk: !!profileOf, outside, askByDefault: true }) : undefined
          if (out.approval && risky?.off) {
            msg.run = { ...msg.run!, steps: andThink(close('error', { detail: out.approval.detail })) }
            save()
            return textResult(L('core.runs.iDidntRiskyClicksInTheBrowser', { workspaceName: settings.workspaceName }), true)
          }
          if (out.approval && risky?.run) {
            const done = await browser.approved(current, out.approval.args, profileOf ? { profile: profileOf } : {})
            msg.run = { ...msg.run!, artifactIds: artifactIds.length ? [...artifactIds] : undefined, steps: andThink(close(done.ok ? 'done' : 'error', { label: L('core.runs.clicked'), detail: out.approval.detail, unasked: 'autonomy' })) }
            stepStarted = Date.now()
            save()
            return textResult(done.text, !done.ok)
          }
          if (out.approval) {
            if (questions || approval) {
              msg.run = { ...msg.run!, steps: andThink(close('error')) }
              save()
              return textResult(L('core.runs.thereIsAlreadyARequestWaiting'), true)
            }
            const shot = out.approval.shot?.()
            if (shot) artifactIds.push(shot.id)
            approval = {
              id: randomUUID(),
              hash: approvalHash(NAVEGADOR, name, out.approval.args),
              agentId: agent.id,
              conversationId: conv.id,
              messageId: msg.id,
              connectorId: NAVEGADOR,
              connectorName: L('core.runs.browser'),
              tool: name,
              args: out.approval.args,
              why: out.approval.why,
              highRisk: false,
              state: 'pending',
              createdAt: Date.now(),
              expiresAt: Date.now() + settings.approvalTtlHours * 3_600_000,
              requestedBy: requester.id,
              ...(behalf ? { behalf } : {}),
              // In their own profile: theirs alone to see and to answer, and the click runs there (decide).
              ...(profileOf ? { account: profileOf } : {})
            }
            db.createApproval(approval)
            emit({ type: 'approval', approval: db.approval(approval.id)! })
            msg.run = {
              ...msg.run!,
              approvalId: approval.id,
              artifactIds: artifactIds.length ? [...artifactIds] : undefined,
              // Nothing ran yet: the step is the asking, with no tool's use and no profile it ran in.
              steps: andThink(close('done', { label: L('core.runs.askedForApproval'), detail: out.approval.detail, tool: undefined, account: undefined, approvalId: approval.id, work: 'look' }))
            }
            stepStarted = Date.now()
            save()
            notifyApproval(L('core.runs.nameAsksForApproval', { name: agent.name }), `${out.approval.detail}: ${out.approval.why}`, profileOf)
            return textResult(
              L('core.runs.approvalRequestCreatedWith2', { pt: okFrom(approval).pt, en: okFrom(approval).en })
            )
          }
          msg.run = {
            ...msg.run!,
            artifactIds: artifactIds.length ? [...artifactIds] : undefined,
            steps: andThink(close(out.result.isError ? 'error' : 'done', out.detail ? { detail: out.detail } : {}))
          }
          stepStarted = Date.now()
          save()
          return clip(out.result)
        }

        // The person's own apps: each action a step; a click that sends, pays or deletes, an approval.
        if (apps && APP_TOOL_NAMES.has(name)) {
          const current = db.agent(agent.id)
          if (!current?.apps?.length) return textResult(L('core.runs.yourAppsWereTurnedOff'), true)
          const t0 = Date.now()
          const { label, detail } = appStep(name, args)
          const step: Step = { id: randomUUID(), label, detail, tool: name, status: 'running', ...(name === 'app_list' || name === 'app_read' ? { work: 'look' as const } : {}) }
          flush()
          msg.run = { ...msg.run!, steps: [...closeThinking('done', THOUGHT()), ...staged([step])] }
          save()
          let out = await apps.call(current, name, args)
          sawOutside() // what an app shows (a mail, a chat) is someone else's text
          const close = (status: Step['status'], patch: Partial<Step> = {}): Step[] => msg.run!.steps.map((s) => (s.id === step.id ? { ...s, ...patch, status, ms: Date.now() - t0 } : s))
          // A click or key that sends, pays or deletes: by how far this agent goes on its own, it waits, runs now, or never.
          const risky = out.approval ? verdict({ cls: 'write', kinds: ['apps'], p: await policyNow(), outside, askByDefault: true }) : undefined
          if (out.approval && risky?.off) {
            msg.run = { ...msg.run!, steps: andThink(close('error', { detail: out.approval.detail })) }
            save()
            return textResult(L('core.runs.iDidntRiskyActionsInApps', { workspaceName: settings.workspaceName }), true)
          }
          if (out.approval && risky?.run) {
            // The same way an approval lets it through: once, that exact element, then the action again.
            const detail = out.approval.detail
            const let_ = await apps.approved(current, out.approval.args)
            if (let_.ok) out = await apps.call(current, name, args)
            if (!out.approval) {
              msg.run = { ...msg.run!, steps: andThink(close(!let_.ok || out.result.isError ? 'error' : 'done', { label: L('core.runs.didIt'), detail, unasked: 'autonomy' })) }
              stepStarted = Date.now()
              save()
              return let_.ok ? clip(out.result) : textResult(let_.text, true)
            }
          }
          if (out.approval) {
            if (questions || approval) {
              msg.run = { ...msg.run!, steps: andThink(close('error')) }
              save()
              return textResult(L('core.runs.thereIsAlreadyARequestWaiting'), true)
            }
            approval = {
              id: randomUUID(),
              hash: approvalHash(APPS, name, out.approval.args),
              agentId: agent.id,
              conversationId: conv.id,
              messageId: msg.id,
              connectorId: APPS,
              connectorName: L('core.runs.computerApps'),
              tool: name,
              args: out.approval.args,
              why: out.approval.why,
              highRisk: false,
              state: 'pending',
              createdAt: Date.now(),
              expiresAt: Date.now() + settings.approvalTtlHours * 3_600_000,
              requestedBy: requester.id,
              ...(behalf ? { behalf } : {})
            }
            db.createApproval(approval)
            emit({ type: 'approval', approval: db.approval(approval.id)! })
            msg.run = { ...msg.run!, approvalId: approval.id, steps: andThink(close('done', { label: L('core.runs.askedForApproval'), detail: out.approval.detail, tool: undefined, approvalId: approval.id, work: 'look' })) }
            stepStarted = Date.now()
            save()
            notifyApproval(L('core.runs.nameAsksForApproval', { name: agent.name }), `${out.approval.detail}: ${out.approval.why}`)
            return textResult(
              L('core.runs.approvalRequestCreatedThe', { pt: okFrom(approval).pt, en: okFrom(approval).en })
            )
          }
          msg.run = { ...msg.run!, steps: andThink(close(out.result.isError ? 'error' : 'done', out.detail ? { detail: out.detail } : {})) }
          stepStarted = Date.now()
          save()
          return clip(out.result)
        }

        // The team's WhatsApp numbers: reading and sending are steps; a send that asks first is an approval, and nothing leaves until it's decided.
        if (whatsapp && WHATSAPP_TOOL_NAMES.has(name)) {
          const t0 = Date.now()
          // The step shows right away (a send waits a few seconds on purpose); its words come with the outcome.
          const step: Step = { id: randomUUID(), label: 'WhatsApp', detail: '', status: 'running', ...(name === 'whatsapp_read' || name === 'whatsapp_chats' ? { work: 'look' as const } : {}) }
          flush()
          msg.run = { ...msg.run!, steps: [...closeThinking('done', THOUGHT()), ...staged([step])] }
          save()
          const close = (status: Step['status'], patch: Partial<Step> = {}): Step[] => msg.run!.steps.map((s) => (s.id === step.id ? { ...s, ...patch, status, ms: Date.now() - t0 } : s))
          // A file the agent may send: one of this conversation that it showed or a person attached, by its exact name, the newest first.
          const file = (fileName: string): { id: string; path: string; name: string } | undefined => {
            const found = this.deps.dataDir ? db.artifacts().filter((a) => a.conversationId === conv.id && a.name === fileName && (a.agentId === '' || a.agentId === agent.id) && (ids.has(a.messageId) || a.messageId === msg.id)).sort((x, y) => y.createdAt - x.createdAt)[0] : undefined
            return found ? { id: found.id, path: join(this.deps.dataDir!, 'artifacts', found.id, found.name), name: found.name } : undefined
          }
          // Whether something may go out alone in a conversation, by this agent's own rules ("send" is the kind of a
          // message, a reaction or a fix) and the outside-content guard: anything from outside read in this reply
          // that isn't that very conversation's messages (an email, a page, another contact) makes it wait for a person.
          const p = await policyNow()
          const hold = (numberId: string, chatId: string): 'auto' | 'ask' | 'off' => {
            const v = verdict({ cls: 'write', kinds: ['send'], p })
            if (v.off) return 'off'
            if (!v.run || own) return 'ask'
            const here = chatKey(numberId, chatId)
            return p.guard !== false && (outsideElse || [...chatsRead].some((c) => c !== here)) ? 'ask' : 'auto'
          }
          let out: Awaited<ReturnType<typeof whatsapp.call>>
          try {
            out = await whatsapp.call({ id: agent.id, name: agent.name }, name, args, { file, hold })
          } catch (e) {
            msg.run = { ...msg.run!, steps: andThink(close('error')) }
            stepStarted = Date.now()
            save()
            return textResult(e instanceof Error && e.message ? e.message : L('core.runs.whatsappDidntAnswerJustNow'), true)
          }
          if (out.outside) sawWhatsApp(out.seen) // what people wrote in a chat (or their names) is someone else's text
          const shown = { label: out.step.label, detail: out.step.detail }
          if (out.approval) {
            if (questions || approval) {
              msg.run = { ...msg.run!, steps: andThink(close('error', shown)) }
              save()
              return textResult(L('core.runs.thereIsAlreadyARequestWaiting'), true)
            }
            if (!speak()) return textResult(L('core.runs.replyWasStoppedNothingElseRuns'), true)
            approval = {
              id: randomUUID(),
              hash: approvalHash(WHATSAPP, name, out.approval.args),
              agentId: agent.id,
              conversationId: conv.id,
              messageId: msg.id,
              connectorId: WHATSAPP,
              connectorName: 'WhatsApp',
              tool: name,
              args: out.approval.args,
              why: out.approval.why,
              highRisk: false,
              state: 'pending',
              createdAt: Date.now(),
              expiresAt: Date.now() + settings.approvalTtlHours * 3_600_000,
              requestedBy: requester.id,
              ...(behalf ? { behalf } : {})
            }
            db.createApproval(approval)
            emit({ type: 'approval', approval: db.approval(approval.id)! })
            msg.run = { ...msg.run!, approvalId: approval.id, steps: andThink(close('done', { label: L('core.runs.askedForApproval'), detail: out.approval.detail, work: 'look' })) }
            stepStarted = Date.now()
            save()
            notifyApproval(L('core.runs.nameAsksForApproval', { name: agent.name }), `${out.approval.detail}: ${out.approval.why}`)
            return textResult(
              L('core.runs.approvalRequestCreatedThe3', { pt: okFrom(approval).pt, en: okFrom(approval).en })
            )
          }
          msg.run = { ...msg.run!, steps: andThink(close(out.isError ? 'error' : 'done', shown)) }
          stepStarted = Date.now()
          save()
          // An image of a message goes in as an image (like ver_imagem), with its words after it.
          if (out.image) return clip({ content: [{ type: 'image', data: out.image.data, mimeType: out.image.mimeType }, { type: 'text', text: out.text }] })
          return clip(textResult(out.text, !!out.isError))
        }

        if (name === REQUEST_KEY && keyTool) {
          const vault = this.deps.vault!
          const keyName = asksKeys && typeof args['name'] === 'string' ? args['name'].trim() : ''
          const site = asksLogins && typeof args['site'] === 'string' ? args['site'].trim() : ''
          if (!keyName === !site) return textResult(L('core.runs.askForOneThingOnlyAKeysName'), true)
          const bad = keyName ? keyNameError(keyName) : undefined
          if (bad) return textResult(bad, true)
          const origin = site ? loginOrigin(site) : undefined
          if (site && !origin) return textResult(L('core.runs.thatAddressWontDoForALogin'), true)
          if (keyName && vault.usable(agent.id, requester.id).some((k) => k.name === keyName)) return textResult(L('core.runs.youAlreadyHaveNomeInTheCofre', { keyName }), true)
          if (origin && vault.loginSites(agent.id, loginsOf).includes(origin)) return textResult(L('core.runs.youAlreadyHaveTheLoginFor', { origin }), true)
          if (questions || approval) return textResult(L('core.runs.thereIsAlreadyARequestWaiting'), true)
          const what = keyName ? { name: keyName } : { site: origin! }
          approval = {
            id: randomUUID(),
            hash: approvalHash(COFRE, REQUEST_KEY, what),
            agentId: agent.id,
            conversationId: conv.id,
            messageId: msg.id,
            connectorId: COFRE,
            connectorName: L('core.runs.vault'),
            tool: REQUEST_KEY,
            args: what,
            why: typeof args['reason'] === 'string' ? args['reason'].trim() : '',
            highRisk: false,
            state: 'pending',
            createdAt: Date.now(),
            expiresAt: Date.now() + settings.approvalTtlHours * 3_600_000,
            requestedBy: requester.id,
            ...(behalf ? { behalf } : {})
          }
          db.createApproval(approval)
          emit({ type: 'approval', approval: db.approval(approval.id)! })
          msg.run = { ...msg.run!, approvalId: approval.id }
          addSteps({ id: randomUUID(), label: keyName ? L('core.runs.askedForAKey') : L('core.runs.askedForALogin'), detail: keyName || origin!, status: 'done', work: 'look' })
          notifyApproval(keyName ? L('core.runs.nameAsksForTheNomeKey', { name: agent.name, keyName }) : L('core.runs.nameAsksForTheLoginForOrigin', { name: agent.name, origin }), approval.why || L('core.runs.pasteItInTheCardInTheConversation'))
          return textResult(
            L('core.runs.requestSentACardInTheConversation', { workspaceName: settings.workspaceName, hasKeyName: !!keyName })
          )
        }

        if (name === REQUEST_ACCOUNT && accountTool && accountOf) {
          const me = settings.workspaceName
          const c = unlinked.find((x) => x.name === args['connector'])
          if (!c) return textResult(L('core.runs.thatConnectorIsntAmongThe'), true)
          // Connected since this reply started: its tools only come with a new reply.
          if (this.accountLinked(c.id, accountOf)) return textResult(L('core.runs.meHasConnectedTheirNameAccount', { me, name: c.name }))
          // One card per person and connector: asked again while it waits, it is the same request.
          if (db.approvals().some((a) => a.state === 'pending' && a.tool === CONNECT_ACCOUNT && a.connectorId === c.id && a.account === accountOf && a.agentId === agent.id))
            return textResult(L('core.runs.youAlreadyAskedForThisThe', { me, name: c.name }))
          if (questions || approval) return textResult(L('core.runs.thereIsAlreadyARequestWaiting'), true)
          approval = {
            id: randomUUID(),
            hash: approvalHash(c.id, CONNECT_ACCOUNT, { person: accountOf }),
            agentId: agent.id,
            conversationId: conv.id,
            messageId: msg.id,
            connectorId: c.id,
            connectorName: c.name,
            tool: CONNECT_ACCOUNT,
            args: {},
            why: typeof args['reason'] === 'string' ? args['reason'].trim() : '',
            highRisk: false,
            state: 'pending',
            createdAt: Date.now(),
            expiresAt: Date.now() + settings.approvalTtlHours * 3_600_000,
            requestedBy: requester.id,
            ...(behalf ? { behalf } : {}),
            // Theirs alone to see and to answer, as a call on their account is.
            account: accountOf
          }
          db.createApproval(approval)
          emit({ type: 'approval', approval: db.approval(approval.id)! })
          msg.run = { ...msg.run!, approvalId: approval.id }
          addSteps({ id: randomUUID(), label: L('core.runs.askedToConnectTheAccount'), detail: c.name, status: 'done', work: 'look' })
          notifyApproval(L('core.runs.nameAsksYouToConnectYour', { name: agent.name, name2: c.name }), approval.why || L('core.runs.connectItInTheCardInTheConversation'), accountOf)
          return textResult(
            L('core.runs.requestSentACardInThisConversation', { me, name: c.name })
          )
        }

        if (name === ACCESS_REQUEST && accessTool) {
          // Two computers of one person may have the same name: the one connected now is the one meant.
          const named = lacking.filter((x) => x.name === args['connector'])
          const c = named.find((x) => this.deps.connectors?.list().find((n) => n.id === x.id)?.status === 'connected') ?? named[0]
          const level = args['level'] === 'read_write' ? 'read_write' : 'read'
          // One it has in full already: nothing to ask for.
          const mine = !c && this.deps.connectors?.list().find((x) => x.name === args['connector'] && agent.grants[x.id] === 'read_write')
          if (mine) return textResult(L('core.runs.youAlreadyHaveName', { name: mine.name }), true)
          const service = !c && mayConnect ? serviceNamed(String(args['connector'] ?? '')) : undefined
          if (service) {
            const why = typeof args['reason'] === 'string' ? args['reason'].trim() : ''
            // Here already, under whatever name it was given: with full access there is nothing to ask for.
            const here = this.serviceHere(service.id)
            const lacks = here && lacking.some((x) => x.id === here.id)
            if (here && !lacks) return textResult(L('core.runs.youAlreadyHaveName', { name: here.name }), true)
            if (here) return textResult(L('core.runs.nameIsHereAskForIt', { name: here.name }), true)
            if (questions || approval) return textResult(L('core.runs.thereIsAlreadyARequestWaiting'), true)
            approval = {
              id: randomUUID(),
              hash: approvalHash(`service:${service.id}`, CONNECT_SERVICE, { level }),
              agentId: agent.id,
              conversationId: conv.id,
              messageId: msg.id,
              connectorId: `service:${service.id}`,
              connectorName: service.name,
              tool: CONNECT_SERVICE,
              args: { service: service.id, level },
              why,
              highRisk: false,
              state: 'pending',
              createdAt: Date.now(),
              expiresAt: Date.now() + settings.approvalTtlHours * 3_600_000,
              requestedBy: requester.id,
              ...(behalf ? { behalf } : {})
            }
            db.createApproval(approval)
            emit({ type: 'approval', approval: db.approval(approval.id)! })
            msg.run = { ...msg.run!, approvalId: approval.id }
            addSteps({ id: randomUUID(), label: L('core.runs.askedToConnectAService'), detail: service.name, status: 'done', work: 'look' })
            notifyApproval(L('core.runs.nameAsksToConnectService', { name: agent.name, service: service.name }), why || L('core.runs.connectItInTheCardInTheConversation'))
            return textResult(L('core.runs.serviceRequestSent', { me: settings.workspaceName, name: service.name }))
          }
          if (!c) return textResult(L('core.runs.thatConnectorDoesntExist'), true)
          if (questions || approval) return textResult(L('core.runs.thereIsAlreadyARequestWaiting'), true)
          // An access that would give nothing is never asked for: a reading on a connector whose every tool
          // changes things (PostHog's one `exec`) would be approved and leave the agent with no tool at all.
          const usable = (at: 'read' | 'read_write'): string[] => db.tools(c.id).filter((t) => allowed(t, at, forReaders(c.url, t.name))).map((t) => t.name)
          if (!usable(level).length) {
            const all = usable('read_write')
            return textResult(level === 'read' && all.length ? L('core.runs.readingGivesNothingOnName', { name: c.name, tools: all.slice(0, 5).join(', ') }) : L('core.runs.nameHasNoToolOnNow', { name: c.name }), true)
          }
          const why = typeof args['reason'] === 'string' ? args['reason'].trim() : ''
          approval = {
            id: randomUUID(),
            hash: approvalHash(c.id, ACCESS_REQUEST, { level }),
            agentId: agent.id,
            conversationId: conv.id,
            messageId: msg.id,
            connectorId: c.id,
            connectorName: c.name,
            tool: ACCESS_REQUEST,
            // Nothing in it only reads: the card says reading and changing come together there.
            args: { level, ...(level === 'read_write' && !usable('read').length ? { noReadOnly: true } : {}) },
            why,
            highRisk: false,
            state: 'pending',
            createdAt: Date.now(),
            expiresAt: Date.now() + settings.approvalTtlHours * 3_600_000,
            requestedBy: requester.id,
            ...(behalf ? { behalf } : {})
          }
          db.createApproval(approval)
          emit({ type: 'approval', approval: db.approval(approval.id)! })
          msg.run = { ...msg.run!, approvalId: approval.id }
          addSteps({ id: randomUUID(), label: L('core.runs.askedForAccess'), detail: `${c.name} · ${level === 'read' ? L('core.runs.read') : L('core.runs.readAndWrite')}`, status: 'done', work: 'look' })
          notifyApproval(L('core.runs.nameAsksForAccessToName2', { name: agent.name, name2: c.name }), why || (level === 'read' ? L('core.runs.toRead') : L('core.runs.toReadAndWrite')))
          return textResult(
            L('core.runs.accessRequestSentEndYour', { pt: okWho(approval).pt, name: okWho(approval).name, en: okWho(approval).en })
          )
        }

        const hit = exposed.get(name)
        if (!hit) return textResult(L('core.runs.unknownToolName', { name }), true)
        // Defense in depth: grants or the tool may have changed since the turn started.
        const current = db.tool(hit.connector.id, hit.tool.name)
        const grant = grantNow(hit.connector.id)
        const perCall = perCallTool(hit.connector.url, hit.tool.name)
        // A reader linking an app's account on Composio: allowed, but it asks every time, whatever the rules.
        const readerLink = grant === 'read' && linksAccounts(hit.connector.url, hit.tool.name) && !checksLinks(hit.connector.url, hit.tool.name, args)
        // Whose account it runs on was settled when the turn started: a connector that changed hands since (the
        // team's made each person's, or back) is not called through the account it no longer uses.
        const personalNow = db.connector(hit.connector.id)?.scope === 'person'
        if (!current || !allowed(current, grant, forReaders(hit.connector.url, hit.tool.name)) || personalNow !== !!hit.account) return textResult(L('core.runs.toolNotAllowedRightNowName', { name }), true)
        const detail = `${hit.connector.name} · ${current.name}`
        // A node (a person's computer reached from this server): its connector offers node_bash. Only there do
        // node_approved and node_bash mean the node's; a third party's tool with the same name keeps its class.
        const isNode = !!db.tool(hit.connector.id, NODE_BASH)
        // What runs is exactly what was judged: these arguments, classified here, go to the server (or into the approval) as they are.
        const why = args[REASON_PARAM]
        const callArgs = withoutContext(args, REASON_PARAM)
        // A runner (Composio's) counts as what this call runs; any other tool, as its class.
        // Asking only how the linked accounts are is a read, whatever the tool's class.
        const cls = checksLinks(hit.connector.url, hit.tool.name, callArgs) ? 'read' : callClass(current, hit.connector.url, callArgs)
        if (!permits(cls, grant) && !readerLink)
          return textResult(
            L('core.runs.refusedThisCallChangesSomething', { cls, name: hit.connector.name, accessRequest: ACCESS_REQUEST }),
            true
          )

        // "Sempre permitir": a tool approved for good runs without a card, in any call and after reading
        // something from outside too (never a high-risk one).
        // A runner's call, only when every inner tool that would ask is allowed for good on its own.
        const rules = db.agent(agent.id)?.autoApprove ?? []
        // A node's command is never allowed for good as a tool, as this computer's terminal isn't: "always" on a
        // command allows its kind of action on that computer (src/shared/always.ts); a node_bash rule saved before (0.2.36) is ignored.
        // On someone's own account no rule saved for the agent applies: each call that asks, asks that person.
        const always = !hit.account && cls !== 'read' && !current.highRisk && !(isNode && current.name === NODE_BASH) && (perCall ? runnerAllowed(hit.connector.id, current.name, callArgs, rules) : !neverAllowedForGood(current.name) && rules.includes(`${hit.connector.id}:${current.name}`))
        // A runner's call counts as the actions it runs; one that can't be placed (raw requests, code) asks,
        // unless nothing is asked about or turned off for this agent (no guardrails and no rule against it).
        const inner = perCall ? innerActions(current.name, callArgs) : undefined
        // A risky click or key on a node (a person's computer reached from this server) is judged as one in
        // this computer's browser or apps: by that rule ("never" refuses), asking when none decides, never for good.
        const risky: ActionKind | null | undefined = isNode && current.name === NODE_APPROVED ? (callArgs['kind'] === 'browser' ? 'browser' : callArgs['kind'] === 'apps' ? 'apps' : null) : undefined
        if (risky === null) return textResult(L('core.runs.refusedKindHasToBeBrowser'), true)
        // How far it goes on its own, read now: the rules may have changed since the turn started.
        const p = await policyNow()
        // A command on a node is judged like one on this computer: deleting or publishing asks at normal.
        const nodeShell = isNode && current.name === NODE_BASH
        const kinds: ActionKind[] = risky ? [risky] : inner ? inner.flatMap((a) => (a.kind === 'tool' ? toolActions(a.slug, true) : [])) : nodeShell ? await this.judgedKinds(String(callArgs['command'] ?? ''), p, msg, hit.connector.id) : kindsOf({ cls, name: current.name })
        const unplaced = perCall && cls === 'sensitive' && !runnerRules(hit.connector.id, current.name, callArgs) && !nothingAsks(p)
        let judgedNow = risky
          ? verdict({ cls: 'write', kinds, p, highRisk: current.highRisk || readerLink, outside, askByDefault: true })
          : nodeShell
            ? // The card can raise a command's class, never lower it.
              shellVerdict({ ...(cls === 'sensitive' ? { cls } : {}), kinds, p, highRisk: current.highRisk || readerLink, outside, allowed: commandsAllowed(hit.connector.id, rules) })
            : // A sensitive action on someone's own account asks them at every level, as a high-risk tool does.
              verdict({ cls, kinds, p, highRisk: current.highRisk || unplaced || readerLink || (!!hit.account && cls === 'sensitive'), alwaysAllowed: always, outside })
        if (judgedNow.off) return textResult(L('core.runs.iDidntRunItKindsIsTurned', { kinds: judgedNow.kinds.map((k) => kindLabel(k).toLowerCase()).join(', ') }), true)
        // A connector given "asking before each use": every change waits for a yes, whatever the class and the
        // level say, but one allowed for good from a card, and the use its access was just approved for.
        const askKey = passKey(agent.id, hit.connector.id, conv.id, msg.threadId)
        if (judgedNow.run && cls !== 'read' && !always && db.agent(agent.id)?.askFirst?.includes(hit.connector.id)) {
          const pass = this.passOnce.get(askKey)
          if (pass && pass > Date.now()) this.passOnce.delete(askKey)
          else judgedNow = { run: false, why: 'rule', kinds: judgedNow.kinds }
        }
        // Nobody asked for this: whatever changes something waits for a yes, at every level and whatever was allowed for good.
        if (own && cls !== 'read') judgedNow = { run: false, why: 'rule', kinds: judgedNow.kinds }
        if (!judgedNow.run) {
          if (question || approval) return textResult(L('core.runs.thereIsAlreadyARequestWaiting'), true)
          if (!speak()) return textResult(L('core.runs.replyWasStoppedNothingElseRuns'), true)
          approval = {
            id: randomUUID(),
            hash: approvalHash(hit.connector.id, current.name, callArgs),
            agentId: agent.id,
            conversationId: conv.id,
            messageId: msg.id,
            connectorId: hit.connector.id,
            connectorName: hit.connector.name,
            tool: current.name,
            args: callArgs,
            why: typeof why === 'string' ? why.trim() : '',
            // A delete on a node is held to approve and never allowed for good, as on this computer.
            highRisk: current.highRisk || (current.name === NODE_BASH && kinds.includes('delete')),
            state: 'pending',
            createdAt: Date.now(),
            expiresAt: Date.now() + settings.approvalTtlHours * 3_600_000,
            requestedBy: requester.id,
            ...(behalf ? { behalf } : {}),
            ...(hit.account ? { account: hit.account } : {}),
            ...approvalContext(args)
          }
          db.createApproval(approval)
          emit({ type: 'approval', approval: db.approval(approval.id)! })
          msg.run = { ...msg.run!, approvalId: approval.id }
          addSteps({ id: randomUUID(), label: L('core.runs.askedForApproval'), detail, ...(judgedNow.why === 'guard' ? { note: guardNote() } : {}), ...(current.name === NODE_BASH && describedAs(callArgs) ? { what: describedAs(callArgs) } : {}), approvalId: approval.id, status: 'done', work: 'look' })
          notifyApproval(L('core.runs.nameAsksForApproval', { name: agent.name }), `${toolLabel(current.name)} · ${hit.connector.name}${approval.why ? `: ${approval.why}` : ''}`, hit.account)
          return textResult(
            L('core.runs.approvalRequestCreatedThe2', { pt: okFrom(approval).pt, en: okFrom(approval).en }) + askedBecause(judgedNow)
          )
        }

        const t0 = Date.now()
        // The rule that let a change through rides beside its name, not in it: what it did reads first.
        const unasked = cls === 'read' ? undefined : judgedNow.why === 'always' ? ('always' as const) : cls === 'sensitive' || judgedNow.why === 'rule' ? ('autonomy' as const) : undefined
        const shows = nodeOf(hit.connector.url) ? lentStep(current.name, callArgs) : undefined
        const step: Step = { id: randomUUID(), label: shows?.label ?? (cls === 'read' ? L('core.runs.lookedUp') : L('core.runs.ran')), detail: shows ? `${hit.connector.name} · ${maskSecrets(shows.what)}` : detail, tool: current.name, ...(cls === 'read' ? { work: 'look' as const } : {}), ...(unasked ? { unasked } : {}), ...(current.name === NODE_BASH && describedAs(callArgs) ? { what: describedAs(callArgs) } : {}), ...(hit.account ? { account: hit.account } : {}), status: 'running' }
        // What it asked (the SQL, the path) shows while it runs; what came back, when it's done.
        const input = keyArg(callArgs)
        if (input) step.input = input
        flush()
        msg.run = { ...msg.run!, steps: [...closeThinking('done', THOUGHT()), ...staged([step])] }
        save()
        // A failure keeps its reason on the step: a bare ✗ leaves nobody knowing why.
        const finish = (status: 'done' | 'error', why?: string, output?: string, whole?: string): void => {
          // An error can quote what was sent (a URL with a key, a header): the Cofre's values go too.
          const error = why && maskSecrets(this.deps.vault ? this.deps.vault.mask(agent.id, why) : why)
          if (error) console.warn(`[connector] ${detail} failed: ${error}`)
          const reason = error ? { error: error.length > STEP_ERROR_MAX ? `${error.slice(0, STEP_ERROR_MAX)}…` : error } : output ? { output, ...(whole && keepOutput(step.id, whole) ? { outputMore: true as const } : {}) } : {}
          msg.run = { ...msg.run!, steps: andThink(msg.run!.steps.map((s) => (s.id === step.id ? { ...s, status, ms: Date.now() - t0, ...reason } : s))) }
          stepStarted = Date.now()
          save()
        }
        try {
          // A command on a node runs up to the time it asked for (as on this computer, at most 600 s): the call waits that, and a little more.
          const onAccount = hit.account ? { person: hit.account } : {}
          const calls = (a: Record<string, unknown>): Promise<CallToolResult> => this.deps.connectors!.call(hit.connector.id, current.name, a, { ...(isNode ? nodeTimeout(current.name, a) : {}), ...onAccount })
          const sent = nodeShell && inBackground(callArgs) ? await this.leaveRunning(callArgs, { agent, msg, person: requester.id, connectorId: hit.connector.id, replying: true }, calls) : await calls(nodeShell ? withoutBackground(callArgs) : callArgs)
          // A file a lent computer sent to show goes under this reply, like the ones from the agent's own computer.
          const { result: first, artifact } = this.lentFile(sent, hit.connector, agent.id, msg)
          if (artifact) {
            artifactIds.push(artifact.id)
            msg.run = { ...msg.run!, artifactIds: [...artifactIds] }
          }
          sawOutside() // what a connector answers is someone else's text: an email, an issue, a page
          if (agent.kind === 'tuca' && !readPrivate) {
            readPrivate = true
            msg.run = { ...msg.run!, readService: true }
          }
          // A query still running: the app waits for it here, with the connector's own status tool, instead
          // of the agent sleeping and asking again. Not a status tool the agent called itself (asking whether a
          // deploy finished wants the answer now), nor a write (starting a job doesn't mean waiting for it).
          const pending = cls === 'read' && !isStatusTool(current.name) ? pendingOf(first) : undefined
          const poller = pending && pollTool(db.tools(hit.connector.id), pending, (t) => allowed(t, grantNow(hit.connector.id)))
          const done = (r: CallToolResult): void => {
            if (r.isError) {
              if (isNode) this.wentTo(msg, edits, hit.connector.id, callArgs)
              return finish('error', errorReason(r))
            }
            if (isNode) noteEdit(current.name, callArgs)
            if (isNode) this.wentTo(msg, edits, hit.connector.id, callArgs)
            // What a connector or a lent computer sent back, with the Cofre's values masked as the shell's output is.
            const text = this.deps.vault ? this.deps.vault.mask(agent.id, resultText(r)) : resultText(r)
            const output = resultSummary(text)
            finish('done', undefined, output, resultOutput(text, output))
          }
          if (!pending || !poller) {
            done(first)
            return clip(first)
          }
          const w = await awaitDone(first, async (p) => this.deps.connectors!.call(hit.connector.id, poller.tool.name, pollTool([poller.tool], p, () => true)?.args ?? poller.args, onAccount), {
            maxMs: PENDING_WAIT_MINUTES * 60_000,
            wait: this.deps.timers?.wait,
            now: this.deps.timers?.now,
            signal: control.ctl.signal
          })
          const took = w.ms >= 60_000 ? `${Math.round(w.ms / 60_000)} min` : `${Math.max(1, Math.round(w.ms / 1000))} s`
          msg.run = { ...msg.run!, steps: msg.run!.steps.map((s) => (s.id === step.id ? { ...s, detail: `${detail} · ${L('core.runs.waitedTook', { took })}` } : s)) }
          done(w.result)
          if (!w.pending) return clip(w.result)
          const ids = Object.entries(poller.args).map(([k, v]) => `${k}=${v}`).join(', ')
          const r = clip(w.result)
          return {
            ...r,
            content: [
              ...r.content,
              {
                type: 'text',
                text: L('core.runs.stillStateAfterWaitingTook', { state: w.pending.state, took, polls: w.polls, name: poller.tool.name, workspaceName: settings.workspaceName, ids })
              }
            ]
          }
        } catch (e) {
          const why = callError(e)
          // A node (a person's computer) that isn't connected: the agent goes on without it and says what's left,
          // instead of retrying a machine that isn't there.
          if (isNode && isAway(e, why)) {
            finish('error', L('core.nodeAway.step', { name: hit.connector.name }))
            const away = awayText({ id: hit.connector.id, name: hit.connector.name, connectors: this.deps.connectors!.list(), agent: db.agent(agent.id) ?? agent, me: settings.workspaceName, ...(accessTool ? { request: ACCESS_REQUEST } : {}) })
            return textResult([away, whenItDrops(workplace(), hit.connector.id)].filter(Boolean).join('\n\n'), true)
          }
          finish('error', why)
          return textResult(L('core.runs.toolFailedWhy', { why }), true)
        }
      }

    const tools: Session = {
      tools: toolDefs,
      call: async (name, args, callId) => {
        // Stopped: the harness may still ask for one more while it takes the stop, and nothing more is done.
        if (control.ctl.signal.aborted) return textResult(L('core.runs.replyWasStoppedNothingElseRuns'), true)
        if (overBudget) {
          if (++refusedOver > OVER_CALLS_GRACE) halt('budget')
          return textResult(
            L('core.runs.youReachedThisReplysSpending', { tokenCount: tokenCount(budget), workspaceName: settings.workspaceName }),
            true
          )
        }
        // Only reads: paging a history is reading, and many writes in a row (filing 80 issues) are the work.
        const count = exposed.get(name)?.tool.cls === 'read' ? (callsOf.get(name) ?? 0) + 1 : 0
        if (count) callsOf.set(name, count)
        if (count > SAME_TOOL_STOP) {
          if (++failing >= ERRORS_STOP) halt('errors')
          return textResult(
            L('core.runs.refusedYouveAlreadyCalled', { name, sameToolStop: SAME_TOOL_STOP, workspaceName: settings.workspaceName }),
            true
          )
        }
        // Without what the tool requires: said with its parameters, counted as a failed call (the brake
        // still stops a model that keeps guessing), and nothing runs. See missingArgs.
        const def = toolDefs.find((t) => t.name === name)
        const lacking = def ? missingArgs(def, { ...args, [STAGE_PARAM]: '-' }) : undefined
        if (lacking) {
          addSteps({ id: randomUUID(), label: L('core.runs.callMissingAParameter'), detail: name, status: 'error', tool: name, error: resultText(lacking).split('\n')[0] })
          if (++failing >= ERRORS_STOP) halt('errors')
          return lacking
        }
        inFlight++
        acted = true
        sign()
        try {
          // A steer: what the person wrote while this reply ran, handed over here, between two calls.
          const withSteers = (r: CallToolResult): CallToolResult => {
            // Stopped, no one reads this result: what the person wrote waits for the next reply (steerLeftovers).
            const handed = control.ctl.signal.aborted ? [] : (control.steer?.splice(0) ?? [])
            if (!handed.length) return r
            for (const n of handed) asking.add(n.by)
            const said = handed.map(
              (n) => `[${noteMark}] ${L('core.runs.whoWroteThisWhileYouWere', { who: n.who || settings.workspaceName })}\n\n${n.text}`
            )
            // The row the person's steer already has in this chain turns done here: this is the call it
            // was handed over with, so what they steered is part of what this reply did.
            flush()
            for (const n of handed) this.markSteer(msg, n.id, 'done')
            return { ...r, content: [...r.content, { type: 'text', text: said.join('\n\n') }] }
          }
          const came = await runTool(name, args)
          // A helper's result goes back to the helper alone: what the agent has to hear (a colleague's note, a
          // command that ended, the person's words) waits for a call of its own.
          const mine = !(callId && helperCalls.has(callId))
          const ran = mine ? this.withNotes(handedId, came, noteMark) : came
          const r = !mine ? ran : withSteers(control.ctl.signal.aborted ? ran : this.withEnded(ran, msg))
          const callArgs = withoutContext(args, REASON_PARAM)
          // Another picture is another result: a captcha's next puzzle comes with the same words as the last.
          const pictures = r.content.map((c) => (c.type === 'image' ? createHash('sha256').update(c.data).digest('base64') : '')).join('')
          const n = repeated(`${name} ${canonical(callArgs)}`, resultText(r) + pictures)
          failing = r.isError ? failing + 1 : 0
          if (n >= REPEAT_STOP) halt('loop')
          else if (failing >= ERRORS_STOP) halt('errors')
          else if (n === REPEAT_WARN) {
            addSteps({ id: randomUUID(), label: L('core.runs.repeatedTheSameCall'), detail: L('core.runs.nWithTheSameResult', { n }), status: 'error' })
            const warning = L('core.runs.carefulThisCallGaveExactly', { n })
            return { ...r, content: [...r.content, { type: 'text', text: warning }] }
          } else if (count === SAME_TOOL_WARN) {
            addSteps({ id: randomUUID(), label: L('core.runs.calledTheSameToolManyTimes'), detail: `${name} · ${count}×`, status: 'error' })
            const warning = L('core.runs.carefulYouveCalledNameCount', { name, count, sameToolStop: SAME_TOOL_STOP })
            return { ...r, content: [...r.content, { type: 'text', text: warning }] }
          }
          return r
        } finally {
          inFlight--
          sign()
        }
      }
    }
    // Every step says the stage it is in (step-stage.ts). A helper's own steps count as part of whatever the agent was on.
    const callIt = tools.call
    const noStage = { calls: 0, refused: 0 }
    tools.call = (name, given, callId) => {
      const { stage, args } = takeStage(given)
      const helper = !!callId && helperCalls.has(callId)
      if (!stage && !helper && toolDefs.find((t) => t.name === name)?.inputSchema.required?.includes(STAGE_PARAM)) {
        noStage.calls++
        const short = noStage.calls < STAGE_GRACE.calls && Date.now() - (msg.run?.startedAt ?? msg.at) < STAGE_GRACE.ms
        if (!short && noStage.refused < STAGE_GRACE.refusals && !control.ctl.signal.aborted) {
          noStage.refused++
          return Promise.resolve(textResult(L('core.stepStage.missing'), true))
        }
      }
      return runInStage(helper ? undefined : stage, () => callIt(name, args, callId))
    }

    let progress = { tokens: 0, cacheRead: 0 }
    let result: { text: string; usage: Omit<Receipt, 'model' | 'ms'>; context?: number } | null = null
    let heldStop: { context?: number; unread?: true } | null = null // stopped, and its session holds what it did (EngineEvent 'stopped')
    let error: string | null = null
    let thrown: unknown // what the engine threw, if it did: a bug reads differently from a CLI's own words

    const thread = msg.threadId ? db.message(msg.threadId) : undefined
    const delegationOrigin = this.originThread(msg)
    const inScope = (d: Delegation): boolean => !d.private && (!isTuca || d.requestedBy === requester.id)
    const promptOpts: PromptOpts = {
      agent,
      settings,
      forOther: forOther(),
      conversation: conv,
      peers,
      memories: promptMemories,
      canRemember,
      hasComputer: !!computers,
      computerOff,
      lentShell: workplace().places.length > 0,
      workplace: workplaceSection(workplace()),
      browser: !!browser,
      browserLogins: browser?.loginSites?.(agent.id, loginsOf),
      ...(browser && db.teamMode() ? { browserProfile: profileOf ? ('person' as const) : ('team' as const) } : {}),
      apps: apps ? agent.apps : undefined,
      offline: (this.deps.connectors?.list() ?? []).filter((c) => (c.status === 'error' || c.status === 'needs_auth') && (agent.grants[c.id] ?? 'none') !== 'none').map((c) => c.name),
      ...(ownAccounts.mine.length || ownAccounts.others.length ? { ownAccounts: { ...ownAccounts, ...(accountTool ? { ask: true } : {}), ...(followTool ? { follow: true } : {}) } } : {}),
      macFolder: computers?.mac && agent.computerKind === 'mac' ? computers.mac.cwd(agent) : undefined,
      web: agent.web !== false,
      ...(ownRead && !ownSearch ? { pageTool: READ_WEB_PAGE.name } : {}),
      routines: routines?.forAgent(agent.id).filter((r) => visible(r.conversationId)),
      skills: skills && mySkills,
      wiki: wiki ? { pages: wiki.count(), kinds: wiki.kinds() } : undefined,
      docs: docs?.foldersFor(agent, docsRequester, 'read').map((f) => ({ path: f.path, rule: f.rule })),
      docsRoutine: !!routineOf,
      connectors: exposed.size > 0,
      underWay: underWaySection({ beside: (beside = this.underWayOf(msg)), files: this.writesFiles(agent), left: db.openBackground().filter((b) => b.state === 'running' && b.agentId === agent.id && b.conversationId === conv.id), over: this.overOf(msg, [...above, ...history]), me: settings.workspaceName }),
      copies: copiesSection(db.workCopiesOf(agent.id, conv.id), (id) => db.connector(id)?.name),
      noteMark,
      stages: toolDefs.some((t) => t.inputSchema.required?.includes(STAGE_PARAM)),
      lentShow: [...exposed].find(([, e]) => e.tool.name === NODE_SHOW_FILE && nodeOf(e.connector.url))?.[0],
      github,
      people,
      waiting: this.waitingIn(conv, requester),
      doneAside: this.doneAside([...(root ? [root] : []), ...above, ...history].filter((m, i, all) => all.findIndex((x) => x.id === m.id) === i)),
      // The Tuca is told of the team even with no one on it yet: that is when he builds the first colleague.
      team: team.length || isTuca ? teamSection({ agent, agents: agentsFor(db, requester, db.agents(), agent.id), conversations: db.conversations().filter((c) => sees.canSeeConversation(requester, c)), connectors: this.deps.connectors?.list() ?? [], open: db.openDelegationsFrom(agent.id, conv.id, delegationOrigin).filter(inScope), ended: db.delegationsFrom(agent.id, conv.id, delegationOrigin).filter((d) => inScope(d) && !!db.message(d.originMessageId)), elsewhere: db.openDelegations().filter((d) => d.from === agent.id && d.originConversationId === conv.id && d.originThreadId !== delegationOrigin && inScope(d)), me: settings.workspaceName }) : undefined,
      builder: proposes
        ? [builderSection(settings, { models: this.deps.models?.() ?? availableModels(settings), connectors: this.deps.connectors?.list() ?? [], team: agentsFor(db, requester, db.agents()).filter((a) => !a.archived && a.kind !== 'tuca'), own: agent.modelId }), leaveAsks && leaveSection(leaves, { me: settings.workspaceName, conversationId: conv.id, connectors: this.deps.connectors?.list() ?? [] })].filter(Boolean).join('\n\n')
        : undefined,
      builderGuide: proposes ? [builderGuide({ tuca: helps, me: settings.workspaceName, applyNow: helps && !!this.deps.applyNow && appliesNow(settings), admin: isAdmin(requester) }), helps && helperSection((requester.role === 'owner' ? settings.viewMode : db.prefs(requester.id).viewMode) === 'leve')].filter(Boolean).join('\n\n') : undefined
    }
    const system = systemPrompt(promptOpts)
    const live = liveContext(promptOpts)
    // Not kept on the run: it is written again from the steps on each try.
    const told = ran.length
      ? [task, L('core.runs.yourLastTryFailedPartWay'), `${L('core.runs.stepsYouTook')}:\n${stepList(ran)}`].filter(Boolean).join('\n\n')
      : task
    const { blocks, blockOf } = transcriptBlocks({ agent, conversation: conv, messages: history, agents: db.agents(), me: settings.workspaceName, people: named, routineOwner: scheduledBy, task: told, summary, images: names, thread, before: above, files: fileNames, searchable: canSeekThreads, unix: exposed.size > 0, live, ...(anchor && history.some((m) => m.id === anchor.id) ? { answering: anchor } : {}) })
    const images: TurnImage[] = fresh
      .slice(-MAX_TURN_IMAGES)
      .flatMap((a) => (blockOf.has(a.messageId) ? [{ block: blockOf.get(a.messageId)!, path: join(this.deps.dataDir!, 'artifacts', a.id, a.name), mime: mimeOf(a.name) }] : []))
    // The text of the files not answered yet goes after its message's block, in what is sent only:
    // the blocks a kept session compares stay as they are. The newest first, while there's room.
    const withFiles = [...blocks]
    let room = FILES_TEXT_TURN
    for (const a of filed.filter((f) => unanswered.has(f.messageId)).reverse()) {
      const at = blockOf.get(a.messageId)
      if (at === undefined || room <= 0) continue
      const read = fileText(a)
      const part = 'error' in read ? L('core.runs.attachedFileNameItsTextCouldnt', { name: a.name, error: read.error }) : fileChunk(a.name, read.text, 0, Math.min(FILE_TEXT_INLINE, room))
      room -= part.length
      withFiles[at] = `${withFiles[at]}\n\n${part}`
    }
    // The older memories this message is about go after its block too, and not in the live context: that
    // one goes to a kept session again, whole, each time it changes, and this changes with every message.
    const replyingTo = anchor ?? history.findLast((m) => m.author.kind !== 'system' && !(m.author.kind === 'agent' && m.author.id === agent.id))
    const recallAt = replyingTo && blockOf.get(replyingTo.id)
    const recalled = promptMemories?.searchable && recallAt !== undefined ? memory!.recall(agent, replyingTo!.text, present, conv) : []
    if (recalled.length) {
      const whose = (m: Memory): string => (m.scope === agent.id ? L('core.runs.yourNote') : L('core.runs.aboutTheUser', { workspaceName: named.find((p) => personScope(p.id) === m.scope)?.name ?? settings.workspaceName, hasWorkspaceName: true }))
      withFiles[recallAt!] = `${withFiles[recallAt!]}\n\n${L('core.runs.olderMemoriesAboutThis', { me: settings.workspaceName })}\n${recalled.map((m) => `- [${m.id}] ${m.text} (${whose(m)}, ${new Date(m.confirmedAt).toLocaleDateString(locale())})`).join('\n')}`
    }

    // A kept session: the reply goes on from this agent's last one here (this conversation, or this
    // thread) with only what's new since. Not while another agent is still writing a message this
    // reply would see half of: that one goes the usual way, and the session takes it all next time.
    const sessionKey = replyKey(agent.id, conv.id, msg.threadId, lane)
    // Which tools come loaded (_meta) stays out: a tool used for the first time in this reply mustn't end the session.
    const config = sessionConfig({ engine: engineId, model: modelName, effort: agent.effort, account: account?.id ?? '', web: agent.web !== false, system, tools: toolDefs.map(({ _meta: _m, ...t }) => t), gateway: !!this.deps.gateway })
    const besideMe = new Set(history.filter((m) => m.author.kind === 'agent' && m.author.id === agent.id).map((m) => m.id))
    const shown: Shown[] = [...blockOf].map(([id, i]) => ({ id, block: blocks[i]!, ...(besideMe.has(id) ? { late: true as const } : {}) }))
    const writing = history.some((m) => m.author.kind === 'agent' && m.run?.status === 'working')
    // Its session being compacted after the last reply. Awaited only then: an await costs the reply a
    // tick, and one that comes beside another must start right away.
    const compacting = this.compacting.get(sessionKey)
    if (compacting) await compacting
    let plan = engines[engineId].sessions && !writing ? this.sessions.begin(sessionKey, { config, shown, live, restart: !!opts.existing, task: !!told, compacts: !!engines[engineId].compacts }) : undefined
    let lost: SessionPlan | undefined // given up on in the middle (the reserve took the reply)
    // An engine whose daemon holds the MCP connection between turns keeps the URL it was given
    // (Hermes): its token is the agent's, not the turn's. Every other engine gets a fresh one, or
    // the token of the session it keeps.
    // Waiting for the agent's other reply isn't going quiet.
    inFlight++
    const unhold = engines[engineId].keepsMcp ? await this.holdAgent(agent.id) : undefined
    inFlight--
    sign()
    const token = plan?.token ?? (engines[engineId].keepsMcp ? this.deps.gateway?.agentToken(agent.id) : undefined)
    const session = this.deps.gateway?.open(replyTrace ? tracedTools(tools, replyTrace, { sessionId: jobId, conversationId: conv.id }) : tools, token)
    const whole = { prompt: withFiles.join('\n\n'), blocks: withFiles, images }
    // Resumed: the live context if it changed, the new messages' blocks, then the task's, with their images.
    // Going on from a reply the person stopped, first what was under way then: the harness told the agent
    // it was refused, and it may have happened all the same (an email that was on its way out).
    const since = (p: SessionPlan): typeof whole => {
      const at = p.send.map((id) => blockOf.get(id)!)
      if (told) at.push(blocks.length - 1)
      const lead = [...(p.live ? [live || NO_LIVE()] : []), ...(p.cut ? [L('core.runs.whenYouWereStoppedThisWasUnderWay', { steps: p.cut.map((s) => `- ${s}`).join('\n') })] : [])]
      const pos = new Map(at.map((b, i) => [b, lead.length + i]))
      const sent = [...lead, ...at.map((i) => withFiles[i]!)]
      return { prompt: sent.join('\n\n'), blocks: sent, images: images.flatMap((img) => (pos.has(img.block) ? [{ ...img, block: pos.get(img.block)! }] : [])) }
    }
    let input = plan?.resume ? since(plan) : whole
    try {
      for (;;) {
        try {
          stats.runAt ??= Date.now()
          if (plan?.compact) stats.compacted = true
          const events = engines[engineId].run({
            model: modelName,
            effort: agent.effort,
            system,
            ...input,
            session: plan && { id: plan.id, resume: plan.resume, keep: true, ...(plan.compact ? { compact: true } : {}) },
            cwd,
            signal: control.ctl.signal,
            mcpUrl: session?.url,
            web: agent.web !== false,
            agentKey: agent.id,
            account: account && this.deps.dataDir ? accountDir(this.deps.dataDir, account.id) : undefined
          })
          for await (const ev of events) {
            sign()
            stats.firstEventAt ??= Date.now()
            if (ev.type === 'text') {
              if (ev.delta) stats.firstTextAt ??= Date.now()
              msg.text += ev.delta
              pending += ev.delta
              timer ??= setTimeout(flush, DELTA_FLUSH_MS)
            } else if (ev.type === 'thinking') {
              if (ev.delta) {
                thought += ev.delta
                if (thought.length > THOUGHT_FLUSH) flush()
                else timer ??= setTimeout(flush, DELTA_FLUSH_MS)
              }
            } else if (ev.type === 'progress') {
              progress = { tokens: ev.tokens, cacheRead: ev.cacheRead ?? 0 }
              const counted = Math.round(ev.tokens - progress.cacheRead * (1 - CACHE_READ_WEIGHT))
              if (used + counted > ceiling) halt('limit')
              else if (counted > allowance && !overBudget && this.goesOnAlone(agent, { ...msg.run!, autoContinued: (autoContinued ?? 0) + extended, steps: msg.run!.steps.slice(stepsThen) }, settings, counted + budget)) {
                // It may go on by itself: here, in the same reply, with nothing lost and no message saying it stopped.
                extended++
                allowance += budget
                again.autoContinued = (autoContinued ?? 0) + extended
                addSteps({ id: randomUUID(), label: L('core.runs.wentOnByItself'), detail: `${tokenCount(counted)} tokens`, status: 'done', work: 'look' })
                stepsThen = msg.run!.steps.length
              } else if (counted > allowance) {
                if (!overBudget) addSteps({ id: randomUUID(), label: L('core.runs.reachedTheReplyCap'), detail: `${tokenCount(budget)} tokens`, status: 'error' })
                overBudget = true
                if (counted > allowance + budget * (BUDGET_OVERRUN - 1)) halt('budget')
              }
            } else if (ev.type === 'helper') {
              stats.helpers = true
              helperCalls.add(ev.call)
            } else if (ev.type === 'quota') {
              this.deps.onQuota?.(ev.quota, account?.id) // each login's windows, shown apart
            } else if (ev.type === 'compacted') {
              stats.compacted = true
              if (plan) this.sessions.compacted(sessionKey, plan.id, ev.after) // its size now, even if this reply goes no further
              const size = ev.after !== undefined ? `${ev.before !== undefined ? `${tokenCount(ev.before)} → ` : ''}${tokenCount(ev.after)} tokens` : ''
              addSteps({ id: randomUUID(), label: L('core.runs.summedUpTheConversationTo'), ...(size ? { detail: size } : {}), status: 'done' })
            } else if (ev.type === 'web') {
              // Not through the gateway, so it can't be refused or warned: the same search over and over is a loop.
              acted = true
              sawOutside() // a search or a page is someone else's text
              replyTrace?.tool(ev.action === 'search' ? 'web_search' : 'web_fetch').end({ ok: true })
              stats.webCalls++
              addSteps({ id: randomUUID(), label: ev.action === 'search' ? L('core.runs.searchedTheWeb2') : L('core.runs.readAPage'), detail: ev.detail, status: 'done', work: 'look' })
              if (repeated(`web ${ev.action} ${ev.detail}`, '') >= REPEAT_STOP) halt('loop')
            } else if (ev.type === 'done') {
              result = ev
            } else if (ev.type === 'stopped') {
              heldStop = ev
            } else if (ev.type === 'error') {
              error = ev.message
            }
          }
        } catch (e) {
          error = e instanceof Error ? e.message : String(e)
          thrown = e
        }
        // The login in use ran out before it did anything: the same reply goes on to the next login of the harness, each once.
        // What the CLI wrote of its own failure as text doesn't count as something said.
        const ownWords = !msg.text.trim() || outOfQuota(msg.text) || (msg.text.length < 400 && !!modelOut(msg.text))
        const out = !result && error && !control.reason && !acted && !questions && !approval && ownWords ? modelOut(error) : undefined
        const outNow = out === 'quota'
        if ((outNow || out === 'signed_out') && chain && !onReserve) {
          // It sits out until its plan resets, when its windows say when; otherwise a while (SPENT_MS). One that is
          // signed out doesn't: the next reply finds it signed in again, or learns so as fast as this one.
          if (outNow) {
            const now = Date.now()
            const back = freesUpAt(planWindowsOf(await this.deps.settings(), engineId, account?.id ?? USUAL_LOGIN), now)
            this.spent.mark(engineId, account?.id ?? USUAL_LOGIN, now, back ? Math.max(SPENT_MS, back - now) : SPENT_MS)
          }
          const next = nextLogin(chain, { engine: engineId, spent: this.spent, now: Date.now(), tried })
          if (next) {
            tried.add(next.id)
            const from = `${engineLabel}${account ? ` (${account.name})` : ''}`
            flush()
            msg.text = ''
            if (plan) lost = plan
            plan = undefined
            input = whole
            account = next.account
            const to = `${engineLabel}${account ? ` (${account.name})` : ''}`
            addSteps({ id: randomUUID(), label: L('core.runs.switchedAccount'), detail: goingOn(out, from, to), status: 'done' })
            error = null
            thrown = undefined
            progress = { tokens: 0, cacheRead: 0 }
            continue
          }
        }
        // The model is out (its subscription, its login, the service) before it did anything: the same reply goes to the
        // next reserve, each one once. After a tool call it doesn't, since that would run the call again; the next reply
        // starts on the main model.
        const reserve = out ? this.reserveFor(agent, settings, { modelId, account }, reservesTried) : undefined
        if (!out || !reserve) {
          if (outNow && chain && !onReserve) {
            error = L('core.runs.iCouldntReply') + noLoginLeft(chain, { engine: engineId, label: ENGINES[engineId].label, spent: this.spent, now: Date.now() }) + '.'
            loginsOut = true
          }
          break
        }
        flush()
        msg.text = '' // the CLI's own "you've hit your limit", when it wrote it as text
        // The reserve starts from the whole conversation: the session stays with the main model.
        if (plan) lost = plan // only the main model's: a reserve has none, and one set aside earlier stays so
        plan = undefined
        input = whole
        addSteps(moveTo(reserve, out))
        error = null
        thrown = undefined
        progress = { tokens: 0, cacheRead: 0 }
      }
    } finally {
      clearInterval(stall)
      flush()
      session?.close()
      unhold?.()
      if (lost) this.sessions.end(sessionKey, lost, { ok: false, config, shown, live })
      if (plan) {
        const held = control.reason === 'stopped' ? heldStop : null
        this.sessions.end(sessionKey, plan, { ok: (!!result && !control.reason) || (!!held && !held.unread), unread: held?.unread, cut: held ? control.cut : undefined, config, shown, live, reply: msg.id, context: (result ?? held)?.context, engine: engineId, state: savedState(engines[engineId], plan.id) })
        this.compactLater(sessionKey, plan.id, engines[engineId])
      }
      this.controllers.delete(msg.id)
      this.steerLeftovers(control, msg)
    }

    const endedAt = Date.now()
    const ms = endedAt - started
    stats.reason = control.reason
    stats.error = thrown ?? error ?? undefined
    const receipt: Receipt | undefined = result
      ? { model: modelId, ms, ...result.usage }
      : progress.tokens > 0
        ? { model: modelId, ms, inputTokens: progress.tokens, cacheReadTokens: progress.cacheRead, outputTokens: 0 } // partial: what the stream reported before it ended
        : undefined
    if (receipt) db.addReceipt({ ...receipt, messageId: msg.id, agentId: agent.id, engine: engineId, at: Date.now(), work })
    const usedNow = db.usedThisMonth(agent.id)
    // Only an agent with a ceiling has a share of it to warn about.
    if (Number.isFinite(ceiling) && used < ceiling * USAGE_ALERT && usedNow >= ceiling * USAGE_ALERT && usedNow < ceiling) {
      const pct = `${Math.floor((usedNow / agent.limit) * 100)}%`
      this.post(
        conv.id,
        msg.threadId,
        L('core.runs.nameHasUsedPctOfTheMonths', { name: agent.name, pct, tokenCount: tokenCount(usedNow), tokenCount2: tokenCount(agent.limit) })
      )
    }

    // Work nobody asked for that ends with nothing to show leaves nothing behind. One that failed or was cut is tried another time.
    if (this.hushed.has(msg.id)) {
      const whole = !!result && !control.reason && !overBudget
      const nothing = !questions && saysNothing(msg.text.trim() || result?.text || '')
      if (!whole || nothing || !speak()) {
        opts.bring!.end ??= whole ? 'quiet' : 'put-off'
        this.hushed.delete(msg.id)
        this.endJob(job)
        return undefined
      }
    }

    // Handed work, as it stands now (cancelled meanwhile, it's no one's any more).
    const handedNow = handed ? this.handedIn(msg) : undefined
    let emptyRetry = false // ended without a word after working: it goes on once by itself (below)
    const base = { endedAt, ...attempt, depth: opts.depth, ...(msg.run?.background ? { background: msg.run.background } : {}), ...(namedId ? { by: namedId } : {}), work, receipt, question, questions, ...(delegated.length ? { delegations: delegated } : {}), ...(question && (askedTo.id !== requester.id || db.people().length > 1) ? { askedTo: askedTo.id } : {}), approvalId: approval?.id, memoryIds: memoryIds.length ? memoryIds : undefined, artifactIds: artifactIds.length ? artifactIds : undefined, services: services.length ? services : undefined, routineIds: routineIds.length ? routineIds : undefined, ...(msg.run?.skillChanges ? { skillChanges: msg.run.skillChanges } : {}), browser: msg.run?.browser, agentDraft: msg.run?.agentDraft, ...(msg.run?.result ? { result: msg.run.result } : {}), ...(msg.run?.appId ? { appId: msg.run.appId } : {}), feedbackDraft: msg.run?.feedbackDraft, ...(msg.run?.leave ? { leave: msg.run.leave } : {}), proposal: msg.run?.proposal, proposals: msg.run?.proposals, ...(outside ? { outside: true, ...(!outsideElse && chatsRead.size ? { outsideChats: [...chatsRead] } : {}) } : {}), ...(readPrivate && agent.kind === 'tuca' ? { readService: true as const } : {}), ...(replyTo ? { replyTo } : {}), ...(handedId ? { handed: handedId } : {}), ...(routineAskId ? { routineAsk: routineAskId } : {}), ...(continuesId ? { continues: continuesId } : {}), ...(lane ? { lane } : {}), ...(blocked ? { blocked } : {}), ...(msg.run?.changes ? { changes: msg.run.changes } : {}), ...(own ? { own: true as const, ...(reached ? { reach: reached } : {}) } : {}), job: jobId, ...spanOn }
    // Once it is kept as ended, right below: asking a computer what changed there takes a moment, and holds nothing up.
    void Promise.resolve().then(() => this.noteChanges(msg, edits))
    if (control.reason === 'stopped') {
      save({ run: { ...base, ...again, status: 'stopped', steps: closeThinking('error', L('core.runs.stopped')) } })
    } else if (control.reason === 'loop' || control.reason === 'errors' || control.reason === 'stall' || control.reason === 'sleeping') {
      const why = {
        loop: L('core.runs.iRepeatedTheSameThingWith', { repeatStop: REPEAT_STOP }),
        sleeping: L('core.runs.iKeptTryingToWaitWithSleep'),
        errors: L('core.runs.errorsstopToolsFailedInA', { errorsStop: ERRORS_STOP }),
        stall: L('core.runs.iWentRoundMinutesWithout', { round: Math.round(stallMs / 60_000) })
      }[control.reason]
      save({
        text: msg.text ? `${msg.text} …` : '',
        run: { ...base, ...again, status: 'failed', cutReason: control.reason, steps: closeThinking('error', L('core.runs.stopped2')), error: L('core.runs.iStoppedWhy', { why }) }
      })
    } else if (control.reason === 'computer') {
      save({
        text: msg.text ? `${msg.text} …` : '',
        run: {
          ...base,
          ...again,
          status: 'failed',
          steps: closeThinking('error', L('core.runs.stopped2')),
          error: L('core.runs.iStoppedMyComputerIsntWorking', { computerDown: computerDown ?? '' })
        }
      })
    } else if (overBudget && control.reason !== 'limit') {
      // Wrapped up at the budget, or cut past it: either way it can go on from here.
      save({
        text: msg.text.trim() ? msg.text : (result?.text ?? ''),
        run: { ...base, ...again, status: 'paused', budget, steps: closeThinking('done', L('core.runs.paused')) }
      })
    } else if (control.reason === 'limit') {
      save({
        text: msg.text ? `${msg.text} …` : '',
        run: { ...base, ...again, status: 'limit_reached', steps: closeThinking('error', L('core.runs.stoppedAtTheTokenLimit')), error: L('core.runs.iHitMyTokenLimitForThisMonth') }
      })
    } else if (result && !msg.text.trim() && !result.text.trim() && !narration?.trim() && !questions && !proposed && !(approval && db.approval(approval.id)?.state === 'pending') && !delegated.length && !answeredUp && !artifactIds.length && !routineAskId && workedOn({ ...base, status: 'done', steps: msg.run?.steps ?? [] })) {
      // It worked and ended without writing a word: whoever asked would get nothing back, and a request
      // handed to it would close as done and empty. It goes on once by itself, told what it did, to write
      // the answer without doing it again; a second time it is a failure, and whoever asked hears so.
      emptyRetry = !opts.emptyRetried
      save({ text: '', run: { ...base, ...again, status: emptyRetry ? 'interrupted' : 'failed', steps: closeThinking('error', L('core.runs.endedWithoutAnAnswer')), error: L('core.runs.iEndedWithoutWritingTheAnswer') } })
    } else if (result) {
      // Approved or refused before the run ended: nothing is left to wait for.
      const waiting = approval && db.approval(approval.id)?.state === 'pending'
      // The question is kept before the message says it waits: whoever hears of one finds it.
      // On handed work, a question to whoever it's for goes up to the agent that asked for it instead.
      // Not on work it handed itself in its DM with whoever asked: that person is right there to answer.
      const up = question && handedNow && !handedNow.private && askedTo.id === requester.id ? handedNow : undefined
      if (question && !up) this.asked(agent, msg, question, askedTo, requester, confirming, settings)
      // Streamed text keeps every model call of the turn; the final result may hold only the last one.
      const text = msg.text.trim() ? msg.text.trim() : result.text.trim() ? result.text : (narration ?? '') // said it all before its last tool
      // A card of next steps goes on a reply that's done: it asks nothing of anyone, so it's no question,
      // no inbox item and no slot. An approval or a question in the same turn is what counts instead.
      const carded = !!proposed && !questions && !waiting
      const card = carded ? { questions: [proposed!], stepsOpen: true as const, ...(db.people().length > 1 ? { askedTo: requester.id } : {}) } : {}
      const run: Run = { ...base, ...card, status: questions ? 'waiting_input' : waiting ? 'waiting_approval' : 'done', steps: closeThinking('done', L('core.runs.replied')) }
      // The new card and the closing of the one it replaces are written together: a restart finds one open, never two.
      const replaced = db.tx(() => {
        const closed = carded ? this.closeOpenSteps(agent.id, msg) : []
        // A routine's run that answered only the no-news phrase is marked, so the conversation folds it.
        save({ text, run: routineAskId && noNewsRun(text, run) ? { ...run, noNews: true } : run })
        return closed
      })
      for (const old of replaced) emit({ type: 'message', message: old })
      // What the Tuca proposed inside the app goes in now, for the person he worked for (applyNow checks
      // what they may do); what grants access stays a card.
      // Something going wrong there leaves the cards as cards: never the reply.
      if (helps && (msg.run?.agentDraft || proposalsOf(msg.run).length)) {
        try {
          this.deps.applyNow?.(msg.id, requester.id)
        } catch (e) {
          console.error('[runner] applyNow', e)
        }
      }
      // The inbox shows a question's decisions from its message, which has them only now.
      if (question) emit({ type: 'inbox' })
      if (question && up) this.askedUp(up, agent, msg, question)
      // Handed work that stopped at an approval: what else was asked from there may be told now, and
      // whoever asked hears that this one answered as far as it goes (tellAsker brings what it wrote).
      // Not a private hand-off's: what it waits on is its person's alone, and nothing of it goes back.
      if (approval && handedNow && !handedNow.private) {
        // Shown with the request where it was asked from, so the person approves it from there too.
        this.keep({ ...handedNow, approval: approval.id })
        this.tellAsker(handedNow.from, handedNow.originConversationId, handedNow.originThreadId)
      }
      // The Mac tells you when it's your turn: a question, or the end of the work (once, when no other agent takes it on).
      if (!question && !approval) {
        const finished = (): void => {
          // It left something running: it isn't done. It gets the turn again when that ends (backgroundEnded).
          if (this.leftRunning(msg)) return
          // Handed work that came to rest: its end goes back to whoever asked, who tells the person.
          const mine = this.handedIn(msg)
          // Someone wrote in the request's thread while this reply worked: the reply to that is still to
          // come there, and it is the one the request ends with, carrying what they asked for. So with more
          // the asker added to the request meanwhile (delegate with continues).
          if (mine && this.parked.get(workKey(mine))?.some((p) => (!p.opts.handed && p.opts.replyTo) || p.opts.handed === mine.id)) return
          // It handed parts of it on and they haven't all come back: it isn't done. It gets the turn again
          // when they do, and the reply it ends with then is the request's end.
          if (mine && this.hasOpenParts(mine)) return
          if (mine) return this.settle(mine, msg.run?.blocked ? 'failed' : 'done', msg)
          // A reply that only handed work on isn't done: whoever asked hears when the work comes back. One
          // that only answered its team's question, saying nothing, has nothing for the person either.
          if (delegated.length || (answeredUp && !msg.text.trim())) return
          // The job's last reply: the answer. The person hears it once, here.
          this.endJob(job)
          if (opts.bring) this.deps.notify?.(agent.name, msg.text, conv.id, undefined, msg.threadId, tellTo)
          else if (!opts.routine) this.deps.notify?.(doneTitle(agent, msg), outcome(msg) || L('core.runs.repliedInTheConversation'), conv.id, 'done', msg.threadId, tellTo, msg.id)
        }
        // Work nobody asked for ends with its agent: it calls in no one else, person or agent.
        if (!own) this.callPeople(conv, msg, agent.name)
        // On handed work, naming whoever asked ("@lia, pronto") calls no one: the answer already goes back to them.
        const next = own ? [] : agentsFor(db, requester, this.mentions(agent, conv, msg, requester)).filter((a) => a.id !== handedNow?.from)
        // One more reply on the job: past its brakes (nothing moving, going in circles, hours with nothing new),
        // it stops here and leaves a note; otherwise the turn goes on to whoever was named, or to whoever the
        // router sees has something of theirs to do now, and only then is the work done.
        // A reply that hands nothing on and waits on nothing ends the work anyway: there the brakes only keep
        // anyone else from being called in, with no note (the answer is the answer).
        const waits = this.leftRunning(msg)
        const ending = !next.length && !handedNow && !delegated.length && !answeredUp && !waits
        // A reply that ends a request handed to it, with what it found: its part, delivered.
        const answers = !!handedNow && !delegated.length && !answeredUp && !waits
        const turn = own ? 'end' : this.jobReply(job, agent, msg, requester, ending, answers, handedOn)
        if (turn === 'stop') {
          const mine = this.handedIn(msg)
          if (mine) this.settle(mine, msg.run?.blocked ? 'failed' : 'done', msg)
        } else if (next.length) void this.handOff(conv, msg, agent, next, opts.for?.length ? opts.for : namedId ? [namedId] : undefined, opts.depth, finished, job.id)
        else if (handedNow || delegated.length || answeredUp || waits || opts.routine || turn === 'end') finished()
        else {
          // Counted as routing until finished() has run: the work isn't idle before the person is told.
          this.routing++
          void this.chime(conv, msg, agent, requester, job, opts.depth)
            .then((on) => on || finished(), () => finished())
            .finally(() => {
              this.routing--
              this.checkIdle()
            })
        }
      }
    } else {
      // What happened and what to do; the CLI's own words go folded under it.
      const failure = error === null ? { text: L('core.runs.engineEndedWithoutAReply') } : friendly(thrown ?? error, { engine: ENGINES[engineId].label, doing: L('core.runs.replying') })
      save({ run: { ...base, ...again, status: 'failed', steps: closeThinking('error', L('core.runs.failed2')), error: failure.text, ...(failure.detail ? { errorDetail: failure.detail } : {}) } })
    }
    // Stopped short on its own (a loop, the limit, a failure): you'd want to know. Not when you stopped it.
    // Unless it failed on something that passes (the network, a plan's window, its computer off): then it
    // waits and tries again by itself, and only when that keeps failing does it count as stopped.
    if (msg.run?.status === 'failed' && !this.paused && job.state !== 'stopped') await this.waitToRetry(msg, agent, control.reason, thrown ?? error, loginsOut)
    const st = msg.run?.status
    // Paused at its cap while it was getting somewhere: it goes on by itself (a few times), instead of waiting.
    const goesOn = st === 'paused' && !!msg.run && this.goesOnAlone(agent, msg.run, settings, budget)
    // Handed work that stopped short: whoever asked hears why, and takes it to the person.
    const retrying = st === 'failed' && !!msg.run?.retryAt
    const short = !goesOn && !retrying && (st === 'failed' || st === 'limit_reached' || st === 'paused' || st === 'stopped') ? this.handedIn(msg) : undefined
    if (short) this.settle(short, st === 'stopped' ? 'cancelled' : 'failed', msg)
    else if (!opts.routine && !retrying && (st === 'failed' || st === 'limit_reached')) this.deps.notify?.(L('core.runs.nameStopped', { name: agent.name }), outcome(msg), conv.id, 'done', msg.threadId, tellTo, msg.id)

    // Stopped, failed or at its limit, the work is at rest until someone takes it up again.
    if (!goesOn && !retrying && !short && (st === 'failed' || st === 'limit_reached' || st === 'paused' || st === 'stopped')) this.deps.workEnded?.(job)

    if (goesOn) void this.continue(msg.id, 'cap')
    else if (emptyRetry && msg.run?.status === 'interrupted') void this.continue(msg.id, 'empty')

    const updated = db.agent(agent.id)
    if (updated) emit({ type: 'agent', agent: updated })
    void memory?.consolidate(conv.id)
    if (msg.threadId) void memory?.consolidateThread(msg.threadId, 'grown')
    if (!opts.routine && msg.run?.status === 'done') this.deps.wikiCurator?.afterReply(conv.id)
    return msg
  }

  // The span of the reply that asked for this one.
  private askingSpan(messageId: string | undefined): SpanRef | undefined {
    const trace = messageId ? this.deps.db.message(messageId)?.run?.trace : undefined
    return trace && { traceId: trace.traceId, spanId: trace.spanId }
  }

  // The first decision wins. Approving runs exactly the stored call (after
  // checking the grant again); either way the agent gets a new turn with the outcome.
  // `always` ("Sempre permitir"): from now on this agent uses that tool without asking; never a high-risk one.
  // `by`: the person deciding (the owner when left out: the phone); the agent hears it in their name.
  async decide(id: string, decision: 'approved' | 'refused' | 'expired', reason?: string, always?: boolean, by?: string, askEach?: boolean): Promise<void> {
    const { db } = this.deps
    const ap = db.approval(id)
    const decider = decision === 'expired' ? undefined : (by ?? db.ownerId())
    // Someone's lent computer: only they allow or refuse what runs on it (not an admin, not Telegram's owner).
    const computer = ap && decision !== 'expired' ? computerOwner(db, ap.connectorId) : undefined
    if (computer && decider !== computer) return
    // A call on someone's own account: theirs alone too, whoever looks after the agent. And it is never allowed
    // for good: the rule would be the agent's, for everyone it works for.
    if (ap?.account && decision !== 'expired' && decider !== ap.account) return
    if (ap?.account) always = false
    // Nor from work nobody asked for (Run.own): the yes was to this one thing.
    if (ap && db.message(ap.messageId)?.run?.own) always = false
    // A WhatsApp message goes out as the number's owner: only an admin says yes or no to one (People.canDecide).
    if (ap?.connectorId === WHATSAPP && decider && !isAdmin(db.person(decider) ?? { role: 'member' })) return
    // A request to connect an account (request_account) is never said yes to: only the account itself, connected, settles it.
    if (ap?.tool === CONNECT_ACCOUNT && decision === 'approved' && !(ap.account && this.accountLinked(ap.connectorId, ap.account))) return
    // A service asked for by name: a yes counts once it is connected here, which its card does first.
    if (ap && serviceAsked(ap) && decision === 'approved' && !this.serviceReady(serviceAsked(ap)!)) return
    if (!ap || ap.state !== 'pending' || !db.decideApproval(id, decision, reason, decider)) return
    this.decidingApprovals.add(id)
    try {
      await this.finishApproval(ap, decision, reason, always, decider, askEach)
    } finally {
      this.decidingApprovals.delete(id)
      if (!this.controllers.has(ap.messageId)) db.dropApprovedCall(id, ap.messageId)
    }
  }

  private async finishApproval(ap: Approval, decision: 'approved' | 'refused' | 'expired', reason: string | undefined, always: boolean | undefined, decider: string | undefined, askEach?: boolean): Promise<void> {
    const { db, emit } = this.deps
    const { id } = ap
    // Everyone who sees the card learns it's decided (and by whom) now, not after the call it allowed.
    emit({ type: 'approval', approval: db.approval(id)! })
    // The reply the decision was holding is over: it asked, and it got an answer. Closing it here
    // rather than after the call means a quit in the middle of that call can't leave it saying
    // "waiting for you" with nothing left to wake it. A live reply keeps its run, which ends itself.
    if (!this.controllers.has(ap.messageId)) {
      const waiting = db.message(ap.messageId)
      if (waiting?.run?.status === 'waiting_approval') this.update(waiting, { run: { ...waiting.run, status: 'done' } })
    }
    // On someone's own account the team's log says that they decided, on which connector, and not what it was.
    if (decider) db.addActivity({ personId: decider, kind: 'approval.decided', target: id, detail: { decision, agentId: ap.agentId, connector: ap.connectorName, ...(ap.account ? { personal: true } : { tool: ap.tool }) } })
    const owner = db.agent(ap.agentId)
    // A runner (Composio's) is never allowed for good itself: "always" allows the inner tools that asked, each on its own.
    const runner = perCallTool(this.deps.connectors?.list().find((c) => c.id === ap.connectorId)?.url, ap.tool)
    // A command is never either (an `ls` allowed for good would let every command after it past its class and the
    // outside-content guard): "always" allows the kind of action in it, on that computer.
    const fresh = alwaysRules(ap, runner).filter((r) => !owner?.autoApprove?.includes(r))
    if (always && decision === 'approved' && owner && fresh.length) {
      db.saveAgent({ ...owner, autoApprove: [...(owner.autoApprove ?? []), ...fresh] })
      emit({ type: 'agent', agent: db.agent(owner.id)! })
      db.addActivity({ personId: decider, kind: 'approval.always', target: owner.id, detail: { connector: ap.connectorName, tool: fresh.map((r) => r.slice(r.indexOf(':') + 1)).join(', ') } })
    }
    // "Always" on a WhatsApp send: that conversation's sends go alone from now on (the number's page shows it).
    // Never for a fix, nor for something marked high risk, nor for a template opening a conversation on the official API.
    if (always && decision === 'approved' && whatsappAlways(ap) && this.deps.whatsapp) {
      this.deps.whatsapp.always(ap.agentId, ap.args)
      db.addActivity({ personId: decider, kind: 'approval.always', target: ap.agentId, detail: { connector: ap.connectorName, tool: ap.tool } })
    }
    const settings = await this.deps.settings()
    // Who decided, or (expired) who it was waiting on: the requester.
    const who = decider ?? ap.requestedBy
    const me = who && who !== db.ownerId() ? (db.people({ removed: true }).find((p) => p.id === who)?.name ?? settings.workspaceName) : settings.workspaceName
    const agent = db.agent(ap.agentId)
    const conv = db.conversation(ap.conversationId)
    const call = L('core.runs.toolOnConnectornameWithThe', { tool: ap.tool, connectorName: ap.connectorName, canonical: canonical(ap.args) })
    const expired = L('core.runs.expiredWithoutADecision')
    const ran = L('core.runs.ran2')

    // A call the app makes once approved is work under way, in the stage it was asked in, from the yes on: the reply
    // that asked is over, and with nothing saying it runs the work looked finished until the next one began.
    const decidedAt = Date.now()
    const stepId = randomUUID()
    const askedIn = (steps: Step[]): string | undefined => steps.find((s) => s.approvalId === id)?.stage
    const makesCall = decision === 'approved' && ![ACCESS_REQUEST, CONNECT_ACCOUNT, CONNECT_SERVICE, OPEN_PR].includes(ap.tool) && ap.connectorId !== COFRE && ap.connectorId !== APPS && ap.tool !== NODE_APPROVED && !captchaAsked(ap)
    if (makesCall) {
      const live = this.controllers.get(ap.messageId)?.msg
      const msg = live ?? db.message(ap.messageId)
      if (msg?.run) {
        const stage = askedIn(msg.run.steps)
        const step: Step = { id: stepId, label: L('core.runs.approved'), approvalId: id, status: 'running', at: decidedAt, tool: ap.tool, ...(stage ? { stage } : {}) }
        this.update(msg, { run: { ...msg.run, steps: [...msg.run.steps, step] } })
      }
    }

    let outcome: string
    let ok = false // whether the approved thing went through
    let shownFile: string | undefined // a file a lent computer sent to show, once approved
    let attempted = false // whether the app itself made the call (a computer that was off never did)
    let later = false // approved, and made by the app once a captcha that expired is solved again
    let task: string
    if (ap.connectorId === GITHUB && ap.tool === OPEN_PR) {
      // A PR asked for before pushing from the agent's computer left Tucano: nothing is opened.
      // The GitHub connector does it now, with the person's approval like any of its tools.
      outcome = decision === 'expired' ? expired : L('core.runs.nothingWasOpenedOpeningA')
      task = L('core.runs.meDidntAnswerAnOldPrRequest', { me, decision })
    } else if (ap.connectorId === COMPUTADOR) {
      // A command on the agent's computer: the app runs exactly the one approved, and the agent gets its output.
      const command = String(ap.args['command'] ?? '')
      const what = L('core.runs.runningCommand', { command })
      // The Cofre's keys it asked for are checked again now: one taken back meanwhile doesn't go in.
      const wanted = Array.isArray(ap.args['keys']) ? ap.args['keys'].filter((k): k is string => typeof k === 'string') : []
      const vault = this.deps.vault
      const picked = wanted.length && agent ? (vault ? vault.pick(agent.id, wanted, ap.requestedBy) : { error: L('core.runs.vaultIsntAvailableHere') }) : { keys: [] }
      let env: Record<string, string> | undefined
      let keyError = 'error' in picked ? picked.error : undefined
      if (decision === 'approved' && agent?.computer && this.deps.computers && 'keys' in picked && picked.keys.length) {
        try {
          env = await vault!.open(picked.keys, { agentId: agent.id, conversationId: ap.conversationId, messageId: ap.messageId, ...(ap.requestedBy ? { personId: ap.requestedBy } : {}), via: 'bash' })
        } catch (e) {
          keyError = e instanceof Error ? e.message : String(e)
        }
      }
      if (decision === 'approved' && keyError) {
        outcome = L('core.runs.didntRunKeyerror', { keyError })
        task = L('core.runs.meApprovedWhatButItDidnt', { me, what, keyError })
      } else if (decision === 'approved' && agent?.computer && this.deps.computers) {
        attempted = true
        const runs = (a: Record<string, unknown>): ReturnType<Computers['call']> => this.deps.computers!.call(agent, 'bash', a, { conversationId: ap.conversationId, messageId: ap.messageId, ...(env ? { env } : {}) })
        const asking = this.controllers.get(ap.messageId)?.msg ?? db.message(ap.messageId)
        const called = asking && inBackground(ap.args) ? { result: await this.leaveRunning(ap.args, { agent, msg: asking, person: ap.requestedBy }, async (a) => (await runs(a)).result) } : await runs(ap.args)
        const out = vault ? { ...called, result: maskResult(called.result, (t) => vault.mask(agent.id, t)) } : called
        ok = !out.result.isError
        this.noteCopy(ap.args['command'], resultText(out.result), { agentId: agent.id, conversationId: ap.conversationId, ...(db.message(ap.messageId)?.threadId ? { threadId: db.message(ap.messageId)!.threadId! } : {}), ...(ap.requestedBy ? { person: ap.requestedBy } : {}) })
        outcome = ok ? ran : L('core.runs.ranWithAnError')
        task = L('core.runs.meApprovedWhatTheAppRanExactly', { me, what, hasOk: !!ok, resultText: resultText(out.result) })
      } else if (decision === 'approved') {
        outcome = L('core.runs.didntRunThisAgentsComputer')
        task = L('core.runs.meApprovedWhatButYourComputer', { me, what })
      } else {
        outcome = decision === 'refused' ? L('core.runs.nothingWasRun') : expired
        task = L('core.runs.meDidntAnswerTheRequestFor', { me, decision, what, hasReason: (decision === 'refused') ? (!!reason) : undefined, reason })
      }
    } else if (ap.connectorId === APPS) {
      // A click or key in one of the person's apps: made on the same app, on the same element.
      const place = typeof ap.args['where'] === 'string' ? ap.args['where'] : ''
      const where = place === 'context_menu' ? L('core.runs.inTheMenuARightClickOpens') : place === 'menu_bar' ? L('core.runs.inTheMenuBarAppMenu') : ''
      const what = typeof ap.args['text'] === 'string' ? L('core.runs.confirmingTextoInAppClick', { text: ap.args['text'], app: String(ap.args['app']), key: typeof ap.args['key'], key2: (typeof ap.args['key'] === 'string') ? ap.args['key'] : undefined, target: !(typeof ap.args['key'] === 'string') ? String(ap.args['target'] ?? '') : undefined }) : typeof ap.args['key'] === 'string' ? L('core.runs.pressingTeclaInApp', { key: ap.args['key'], app: String(ap.args['app']) }) : L('core.runs.clickingAlvoInAppWhere', { target: String(ap.args['target'] ?? ''), app: String(ap.args['app']), where })
      if (decision === 'approved' && agent?.apps?.length && this.deps.apps) {
        const r = await this.deps.apps.approved(agent, ap.args)
        ok = r.ok
        outcome = r.ok ? L('core.runs.allowedTheAgentDoesItNow') : L('core.runs.didntRunText', { text: r.text })
        task = r.ok
          ? L('core.runs.meApprovedWhatDoItNowRead', { me, what })
          : L('core.runs.meApprovedWhatButItCouldnt', { me, what, text: r.text })
      } else if (decision === 'approved') {
        outcome = L('core.runs.didntRunThisAgentNoLonger')
        task = L('core.runs.meApprovedWhatButYouNoLonger', { me, what })
      } else {
        outcome = decision === 'refused' ? L('core.runs.nothingWasDone') : expired
        task = L('core.runs.meDidntAnswerTheRequestFor2', { me, decision, what, hasReason: (decision === 'refused') ? (!!reason) : undefined, reason })
      }
    } else if (ap.connectorId === NAVEGADOR) {
      // A click in the agent's browser: made only on the same page, on the same button.
      const target = String(ap.args['target'] ?? '') || L('core.runs.elementWithNoName')
      const key = typeof ap.args['key'] === 'string' ? (ap.args['key'] === 'enter' ? 'Enter' : L('core.runs.space')) : undefined
      const what = key ? L('core.runs.pressingKeyOnAlvo', { key, target }) : L('core.runs.clickingAlvo', { target })
      if (captchaAsked(ap)) {
        const site = captchaAsked(ap)!
        const can = decision === 'approved' && !!agent?.browser && !!this.deps.browser
        if (can) ok = (await this.deps.browser!.approved(agent!, ap.args, ap.account ? { profile: ap.account } : {})).ok
        outcome = can ? L('core.runs.allowedTheAgentDoesItNow') : decision === 'approved' ? L('core.runs.didntRunThisAgentsBrowser') : decision === 'refused' ? L('core.runs.nothingWasClicked') : expired
        task = can ? L('core.runs.meAllowedTheCaptchas', { me, site }) : decision === 'approved' ? L('core.runs.meApprovedWhatButYourBrowser', { me, what: L('core.browser.captchaOfSite', { site }) }) : L('core.runs.meDidntAllowTheCaptchas', { me, site, decision })
      } else if (decision === 'approved' && agent?.browser && this.deps.browser) {
        attempted = true
        // In the profile it was asked in: a person's own, when the approval was theirs alone.
        const r = await this.deps.browser.approved(agent, ap.args, ap.account ? { profile: ap.account } : {})
        ok = r.ok
        later = !!r.later
        outcome = r.later ? L('core.runs.allowedOnceTheCaptchaIsSolved') : r.ok ? ran : L('core.runs.didntRunText', { text: r.text })
        task = r.later
          ? L('core.runs.meApprovedWhatOnceTheCaptcha', { me, what, text: r.text })
          : r.ok
            ? L('core.runs.meApprovedWhatAndTheAppClicked', { me, what, text: r.text })
            : L('core.runs.meApprovedWhatButTheAppDidnt', { me, what, text: r.text })
      } else if (decision === 'approved') {
        outcome = L('core.runs.didntRunThisAgentsBrowser')
        task = L('core.runs.meApprovedWhatButYourBrowser', { me, what })
      } else {
        outcome = decision === 'refused' ? L('core.runs.nothingWasClicked') : expired
        task = L('core.runs.meDidntAnswerTheRequestFor3', { me, decision, what, hasReason: (decision === 'refused') ? (!!reason) : undefined, reason })
      }
    } else if (ap.connectorId === WHATSAPP) {
      // A WhatsApp message or fix: done exactly as approved, with the limits, the permission and the agent's access checked again.
      const wa = this.deps.whatsapp
      const what = wa ? wa.what(ap.args, ap.tool) : L('core.runs.sendingAWhatsappMessage')
      if (decision === 'approved' && wa) {
        attempted = true
        let r: { ok: boolean; text: string }
        try {
          r = await wa.approved(ap.agentId, ap.args, ap.tool)
        } catch (e) {
          r = { ok: false, text: e instanceof Error && e.message ? e.message : L('core.runs.whatsappDidntAnswer') }
        }
        ok = r.ok
        const sends = ap.tool === 'whatsapp_send'
        outcome = r.ok ? (sends ? L('core.runs.sent') : L('core.runs.done')) : sends ? L('core.runs.didntSendText', { text: r.text }) : L('core.runs.didntDoItText', { text: r.text })
        task = r.ok
          ? L('core.runs.meApprovedWhatAndTheAppDid', { me, what, hasSends: !!sends, text: r.text })
          : L('core.runs.meApprovedWhatButItWasNot', { me, what, hasSends: !!sends, text: r.text })
      } else if (decision === 'approved') {
        outcome = L('core.runs.didntSendWhatsappIsntAvailable')
        task = L('core.runs.meApprovedWhatButWhatsapp', { me, what })
      } else {
        outcome = decision === 'refused' ? L('core.runs.nothingWasSent') : expired
        task = L('core.runs.meDidntAnswerTheRequestFor6', { me, decision, what, hasReason: (decision === 'refused') ? (!!reason) : undefined, reason })
      }
    } else if (ap.connectorId === COFRE) {
      // A key or a login asked for in the chat: the card saved it in the Cofre (answerKeyRequest) before deciding.
      const keyName = typeof ap.args['name'] === 'string' ? ap.args['name'] : undefined
      const site = typeof ap.args['site'] === 'string' ? ap.args['site'] : ''
      const what = keyName ? L('core.runs.nomeKey', { keyName }) : L('core.runs.loginForSite', { site })
      const vault = this.deps.vault
      // A site's login is typed into the browser profile the conversation uses: with several people, a person's
      // own counts only in their own DM with the agent, and anywhere else only the team's do.
      const ownLogins = !db.teamMode() ? ap.requestedBy : conv && ap.requestedBy && dmOwner(conv, db.ownerId()) === ap.requestedBy ? ap.requestedBy : undefined
      const has = !!agent && !!vault && (keyName ? vault.usable(agent.id, ap.requestedBy).some((k) => k.name === keyName) : vault.loginSites(agent.id, ownLogins).includes(site))
      // Saved among whoever answered's own, in a conversation other people read: it is there, for their DM.
      const inTheirDm = !keyName && db.teamMode() && !!agent && !!vault && !has && vault.loginSites(agent.id, who).includes(site)
      if (decision === 'approved' && has) {
        ok = true
        outcome = L('core.runs.savedInTheVaultAndGiven')
        task = keyName
          ? L('core.runs.meSavedWhatInTheCofreAnd', { me, what, keyName })
          : L('core.runs.meSavedWhatInTheCofreAnd2', { me, what })
      } else if (decision === 'approved' && inTheirDm) {
        outcome = L('core.runs.savedButItOnlyWorksInThe')
        task = L('core.runs.meSavedWhatInTheCofreBut', { me, what })
      } else if (decision === 'approved') {
        outcome = L('core.runs.savedButItDoesntCountFor')
        task = L('core.runs.meSavedWhatInTheCofreBut2', { me, what })
      } else {
        outcome = decision === 'refused' ? L('core.runs.nothingWasSaved') : expired
        task = L('core.runs.meDidntAnswerTheRequestFor4', { me, decision, what, hasReason: (decision === 'refused') ? (!!reason) : undefined, reason, hasKeyName: !(decision === 'refused') ? (!!keyName) : undefined })
      }
    } else if (ap.tool === CONNECT_ACCOUNT) {
      // A person asked to connect their own account: it is connected (accountConnected), or they said not now.
      if (decision === 'approved') {
        ok = true
        outcome = L('core.runs.accountConnected')
        task = L('core.runs.meConnectedTheirConnectorname', { me, connectorName: ap.connectorName })
      } else {
        outcome = decision === 'refused' ? L('core.runs.accountWasNotConnected') : expired
        task = L('core.runs.meDidNotConnectTheirConnectorname', { me, connectorName: ap.connectorName, decision, hasReason: (decision === 'refused') ? (!!reason) : undefined, reason })
      }
    } else if (ap.tool === CONNECT_SERVICE) {
      // Connected from its card: the agent that asked gets the access it asked for, and no one else does.
      const here = this.serviceHere(serviceAsked(ap) ?? '')
      const level = ap.args['level'] === 'read_write' ? 'read_write' : 'read'
      const label = level === 'read' ? L('core.runs.read') : L('core.runs.readAndWrite')
      if (decision === 'approved' && agent && here) {
        const fresh = db.agent(agent.id)!
        db.saveAgent({ ...fresh, grants: { ...fresh.grants, [here.id]: level } })
        emit({ type: 'agent', agent: db.agent(agent.id)! })
        ok = true
        outcome = L('core.runs.connectedAccessLabel', { label })
        task = L('core.runs.meConnectedServiceForYou', { me, connectorName: here.name, label })
      } else {
        outcome = decision === 'refused' ? L('core.runs.serviceNotConnected') : expired
        task = L('core.runs.meDidntConnectTheService', { me, decision, connectorName: ap.connectorName, hasReason: (decision === 'refused') ? (!!reason) : undefined, reason })
      }
    } else if (ap.tool === ACCESS_REQUEST) {
      // A grant, not a tool call: approving gives the agent that level on the connector.
      const level = ap.args['level'] === 'read_write' ? 'read_write' : 'read'
      const label = level === 'read' ? L('core.runs.read') : L('core.runs.readAndWrite')
      if (decision === 'approved' && agent) {
        const fresh = db.agent(agent.id)!
        // "Asking before each use": the level asked for, and every change on that connector waits for a yes. The
        // use it asked for is the one just approved: its first change in the next few minutes goes without a card.
        const asks = level === 'read_write' && !!askEach
        const askFirst = asks ? [...new Set([...(fresh.askFirst ?? []), ap.connectorId])] : (fresh.askFirst ?? []).filter((x) => x !== ap.connectorId)
        db.saveAgent({ ...fresh, grants: { ...fresh.grants, [ap.connectorId]: level }, ...(askFirst.length ? { askFirst } : { askFirst: [] }) })
        if (asks) this.passOnce.set(passKey(agent.id, ap.connectorId, ap.conversationId, db.message(ap.messageId)?.threadId), Date.now() + PASS_ONCE_MS)
        emit({ type: 'agent', agent: db.agent(agent.id)! })
        ok = true
        outcome = asks ? L('core.runs.accessGrantedAskingEachUse') : L('core.runs.accessGrantedLabel', { label })
        task = L('core.runs.meGrantedYouAccessToConnectorname', { me, connectorName: ap.connectorName, label }) + (asks ? L('core.runs.eachChangeAsksFirstThisOneGoes') : '')
      } else {
        outcome = decision === 'refused' ? L('core.runs.accessNotGranted') : expired
        task = L('core.runs.meDidntAnswerTheRequestFor5', { me, decision, connectorName: ap.connectorName, hasReason: (decision === 'refused') ? (!!reason) : undefined, reason })
      }
    } else if (decision === 'approved') {
      const tool = db.tools(ap.connectorId).find((t) => t.name === ap.tool)
      const connector = this.deps.connectors?.list().find((c) => c.id === ap.connectorId)
      // The Tuca's grant is what he works with for that person: reading every connector, and what their leaves give.
      const asker = (ap.requestedBy && db.person(ap.requestedBy)) || db.owner()
      const grant = (agent?.kind === 'tuca' ? withLeaves(tucaReach(agent, this.deps.connectors?.list() ?? [], isAdmin(asker)), forRole(leavesFor(db.tucaLeaves(asker.id), ap.conversationId), isAdmin(asker))) : agent)?.grants[ap.connectorId]
      // The account it asked to run on is still the kind the connector has (it may have changed hands meanwhile).
      const sameAccount = !!connector && (connector.scope === 'person') === !!ap.account
      if (!agent || !connector || !tool || !sameAccount || !allowed(tool, grant, forReaders(connector.url, tool.name)) || !(permits(callClass(tool, connector.url, ap.args), grant) || (grant === 'read' && linksAccounts(connector.url, tool.name)))) {
        outcome = L('core.runs.didntRunAccessChangedAfter')
        task = L('core.runs.meApprovedYourRequestCall', { me, call })
      } else {
        try {
          attempted = true
          const onNode = db.tools(ap.connectorId).some((t) => t.name === NODE_BASH)
          const asking = this.controllers.get(ap.messageId)?.msg ?? db.message(ap.messageId)
          const calls = (a: Record<string, unknown>): Promise<CallToolResult> => this.deps.connectors!.call(ap.connectorId, ap.tool, a, { ...(onNode ? nodeTimeout(ap.tool, a) : {}), ...(ap.account ? { person: ap.account } : {}) })
          const lentShell = ap.tool === NODE_BASH && !!nodeOf(connector.url)
          const sent = lentShell && asking && inBackground(ap.args) ? await this.leaveRunning(ap.args, { agent, msg: asking, person: ap.requestedBy, connectorId: ap.connectorId }, calls) : await calls(lentShell ? withoutBackground(ap.args) : ap.args)
          const { result: r, artifact } = asking ? this.lentFile(sent, connector, agent.id, asking) : { result: sent }
          if (artifact) {
            shownFile = artifact.id
            this.controllers.get(ap.messageId)?.shown?.push(artifact.id) // still replying: its end writes its own list
          }
          ok = !r.isError
          if (lentShell) this.noteCopy(ap.args['command'], resultText(r), { agentId: agent.id, conversationId: ap.conversationId, connectorId: ap.connectorId, ...(db.message(ap.messageId)?.threadId ? { threadId: db.message(ap.messageId)!.threadId! } : {}), ...(ap.requestedBy ? { person: ap.requestedBy } : {}) })
          outcome = r.isError ? L('core.runs.ranWithAnErrorErrorreason', { errorReason: errorReason(r).slice(0, STEP_ERROR_MAX) }) : ran
          task = L('core.runs.meApprovedYourRequestCall2', { me, call, hasIsError: !!r.isError, resultText: resultText(r) })
        } catch (e) {
          const err = e instanceof Error ? e.message : String(e)
          const away = !!nodeOf(connector.url) && isAway(e, err)
          outcome = away ? L('core.nodeAway.step', { name: connector.name }) : L('core.runs.failedErr', { err })
          task = L('core.runs.meApprovedYourRequestCall3', { me, call, err: away ? awayText({ id: connector.id, name: connector.name, connectors: this.deps.connectors!.list(), agent, me }) : err })
        }
      }
    } else if (decision === 'refused') {
      outcome = L('core.runs.nothingWasRun2')
      task = L('core.runs.meTurnedDownYourRequestCall', { me, call, hasReason: !!reason, reason })
    } else {
      outcome = expired
      task = L('core.runs.yourRequestCallExpiredWithout', { call, me })
    }
    // What became of the call, for the receipt the card keeps: it went through, it ran and came
    // back an error, or nothing ran (a refusal, a computer that was off, an access that changed).
    // Never read out of the outcome text, which is prose. Only a call the app made has one: a grant
    // or a key is just given, and an app's action is only let through here (the agent makes it on
    // its next turn), so none of those may ever read "completed".
    const letThrough = ok && (later || ap.connectorId === APPS || (ap.tool === NODE_APPROVED && ap.args['kind'] === 'apps'))
    const noCall = ap.tool === ACCESS_REQUEST || ap.tool === CONNECT_ACCOUNT || ap.tool === CONNECT_SERVICE || ap.connectorId === COFRE || letThrough
    if (!noCall) db.setApprovalResult(id, ok ? 'done' : attempted ? 'error' : 'not_run')
    db.setApprovalOutcome(id, outcome)
    emit({ type: 'approval', approval: db.approval(id)! })

    // Approved while the agent is still replying: add the step to the live reply, which saves it when it ends.
    const live = this.controllers.get(ap.messageId)?.msg
    const msg = live ?? db.message(ap.messageId)
    if (msg?.run) {
      const connects = ap.tool === CONNECT_ACCOUNT || ap.tool === CONNECT_SERVICE // nothing was approved or refused: an account or a service was connected, or not for now
      const label = decision === 'approved' ? (connects ? L('core.runs.accountConnected2') : L('core.runs.approved')) : decision === 'refused' ? (connects ? L('core.runs.notNow') : L('core.runs.refused')) : L('core.runs.expired')
      // The call the app made once approved is the tool's use; a refusal or an expiry ran nothing.
      const stage = askedIn(msg.run.steps)
      const step: Step = { id: stepId, label, detail: outcome, approvalId: ap.id, status: decision === 'approved' && ok ? 'done' : 'error', at: decidedAt, ...(attempted ? { ms: Date.now() - decidedAt } : {}), ...(stage ? { stage } : {}), ...(attempted && !noCall && ap.tool !== NODE_APPROVED ? { tool: ap.tool } : {}), ...(attempted && ap.account ? { account: ap.account } : {}) } // whose own account it ran on, or whose own profile of the browser a click ran in
      if (live) {
        live.run!.steps = [...live.run!.steps.filter((s) => s.id !== stepId), step]
        if (shownFile) live.run!.artifactIds = [...(live.run!.artifactIds ?? []), shownFile]
        this.update(live, {})
      } else this.update(msg, {
        run: {
          ...msg.run,
          status: msg.run.status === 'waiting_approval' ? 'done' : msg.run.status,
          ...(shownFile ? { artifactIds: [...(msg.run.artifactIds ?? []), shownFile] } : {}),
          steps: [...msg.run.steps.filter((s) => s.id !== stepId), step]
        }
      })
      if (attempted && typeof ap.args['command'] === 'string') this.wentTo(msg, undefined, ap.connectorId === COMPUTADOR ? undefined : ap.connectorId, ap.args)
    }
    // Decided while the agent is still replying: this one starts when that reply ends.
    const behalf = conv && msg ? this.askedIt(ap, conv, msg) : undefined
    // Decided by someone other than whoever asked: the result is told to the person who asked.
    if (behalf && decider && behalf.id !== decider)
      task += L('core.runs.requestWasNameSTellNameThe', { name: behalf.name, me })
    const handed = msg && this.requestWorkedOn(msg)
    // What nobody asked for, turned down with nothing to say about it or left to expire, ends there: a word back would
    // be one more thing nobody asked for. With others to write to, it goes on to the next.
    const sources = msg?.run?.own ? this.reachOf(msg) : undefined
    if (msg?.run?.own && decision === 'approved' && ok) this.deps.ownDone?.(sources ?? [], ap)
    const done = msg?.run?.own && decision !== 'approved' && !reason && (decision === 'expired' || !((sources?.length ?? 0) > 1))
    if (agent && conv && !done && !agent.archived && (!handed || handed.state === 'open')) {
      // The same job goes on: the answer to an approval is part of the work that asked for it, not new work
      // (a new one left the first saying it was running forever).
      const jobOn = msg?.run?.job && this.jobOf(msg.run.job)?.state !== 'stopped' ? msg.run.job : undefined
      void this.startReply(agent, conv, { depth: 1, task, work: msg?.run?.work, threadId: msg?.threadId, ...(msg ? { continues: msg.id, ...(msg.run?.lane ? { lane: msg.run.lane } : {}) } : {}), ...(behalf ? { for: [behalf.id] } : {}), ...(handed ? { handed: handed.id } : {}), ...(jobOn ? { job: jobOn } : {}) }, { urgent: true })
    }
  }

  // Whom work nobody asked for is about: on the message it came with, through what went on from it.
  private reachOf(msg: Message): ReachWaiting[] {
    for (let m: Message | undefined = msg, n = 0; m && n < 50; m = m.run?.continues ? this.deps.db.message(m.run.continues) : undefined, n++) if (m.run?.reach) return m.run.reach.sources.flatMap((s) => s.waiting ?? [])
    return []
  }

  // The connector a service of the store has here, if any: one that works before one that doesn't.
  private serviceHere(service: string): Connector | undefined {
    const all = (this.deps.connectors?.list() ?? []).filter((c) => entryOf(c)?.id === service)
    return all.find((c) => c.status === 'connected') ?? all[0]
  }

  // Whether an agent given it now could use it: the team's has to be connected. One that is each person's is, as soon as
  // it is here: each one connects their own when the agent asks.
  serviceReady(service: string): boolean {
    const c = this.serviceHere(service)
    return !!c && (c.scope === 'person' || c.status === 'connected')
  }

  // A person's own account on a connector that is each person's, connected right now.
  private accountLinked(connectorId: string, personId: string): boolean {
    return this.deps.db.connector(connectorId)?.scope === 'person' && this.deps.connectors?.accountStatus?.(connectorId, personId)?.status === 'connected'
  }

  // A person's own account connected (from a card, from the Connectors page, or back by itself): every request
  // that waited on it (request_account, whichever agent asked) is settled in their name, and each agent goes on.
  async accountConnected(connectorId: string, personId: string): Promise<void> {
    const waiting = this.deps.db.approvals().filter((a) => a.state === 'pending' && a.tool === CONNECT_ACCOUNT && a.connectorId === connectorId && a.account === personId)
    if (!waiting.length) return
    this.routing++ // not idle until each one's reply is on its way
    try {
      for (const a of waiting) await this.decide(a.id, 'approved', undefined, false, personId)
    } finally {
      this.routing--
      this.checkIdle()
    }
  }

  // Whom the work goes on for once an approval is decided, in a channel with people: whoever asked for it, not
  // whoever wrote there last. Read from the conversation, another person's message since would take the request
  // over (their name on what comes next, their access on what the agent reads). A routine's stays as it was.
  private askedIt(ap: Approval, conv: Conversation, msg: Message): Person | undefined {
    const { db } = this.deps
    const asker = conv.kind === 'channel' && ap.requestedBy ? db.person(ap.requestedBy) : undefined
    if (!asker) return undefined
    // What came before the reply that asked, where it was: its thread (with the message that started it), or the
    // conversation's top level. Read up to that reply, so a busy channel since then doesn't push the request out.
    const root = msg.threadId ? db.message(msg.threadId) : undefined
    const before = [...(root ? [root] : []), ...db.recentMessages(conv.id, HISTORY_LIMIT, msg.threadId ?? null, msg.at + 1)].filter((m) => m.at <= msg.at && m.id !== msg.id)
    const last = before.findLast((m) => (m.author.kind === 'person' && m.author.id === asker.id) || m.author.kind === 'routine')
    return last?.author.kind === 'person' ? asker : undefined
  }

  // ---------- questions to people ----------

  // A question left waiting: kept, with whom it's for, and the knock at their door. In a DM, one to
  // someone else knocks first at the DM's person, for their yes.
  private asked(agent: Agent, msg: Message, text: string, to: Person, requester: Person, confirming: boolean, settings: Settings): void {
    const { db, emit } = this.deps
    const now = Date.now()
    const q: Question = { id: msg.id, conversationId: msg.conversationId, ...(msg.threadId ? { threadId: msg.threadId } : {}), agentId: agent.id, text, askedTo: to.id, requestedBy: requester.id, ...(confirming ? { confirm: 'pending' as const } : {}), state: 'open', deadlineAt: now + this.deadlineMs(settings), createdAt: now }
    db.saveQuestion(q)
    emit({ type: 'inbox' })
    if (confirming) return this.deps.notify?.(L('core.runs.nameWantsToAskName2', { name: agent.name, name2: to.name }), text, msg.conversationId, 'question', msg.threadId, [requester.id])
    this.knock(q, agent.name)
  }

  private deadlineMs(settings: Settings): number {
    const h = settings.questionDeadlineHours
    return (typeof h === 'number' && h > 0 ? h : QUESTION_DEADLINE_HOURS) * 3_600_000
  }

  // The asked person (and whoever covers for them) is told. Someone who can't see where it was
  // asked gets the question alone: no conversation to open.
  private knock(q: Question, agentName: string): void {
    const { db } = this.deps
    const people = new People(db)
    const target = db.person(q.askedTo)
    const to = [q.askedTo, ...db.people().filter((p) => covers(target, p)).map((p) => p.id)]
    const seeing = to.filter((id) => people.canSeeFrom(db.person(id)!, q.conversationId))
    const title = L('core.runs.agentnameAskedYou', { agentName })
    if (seeing.length) this.deps.notify?.(title, q.text, q.conversationId, 'question', q.threadId, seeing)
    const apart = to.filter((id) => !seeing.includes(id))
    if (apart.length) this.deps.notify?.(title, q.text, undefined, 'question', undefined, apart)
  }

  // The DM's person says whether the agent may ask that other person. Yes: the question goes to
  // them (and only it). No: the question ends, and the agent hears so.
  async confirm(id: string, ok: boolean, by: Person): Promise<void> {
    const { db, emit } = this.deps
    const q = db.question(id)
    if (!q || !can(by, { kind: 'confirm', question: q })) throw new Error(L('core.runs.thatQuestionIsntForYou'))
    const target = db.person(q.askedTo)
    const agent = db.agent(q.agentId)
    if (ok && target && agent) {
      const next: Question = { ...q, confirm: 'yes', deadlineAt: Date.now() + this.deadlineMs(await this.deps.settings()) }
      db.saveQuestion(next)
      emit({ type: 'inbox' })
      this.post(q.conversationId, q.threadId, L('core.runs.questionSentToNameTheAnswer', { name: target.name }))
      this.knock(next, agent.name)
      return
    }
    db.saveQuestion({ ...q, confirm: 'no', state: 'closed' })
    emit({ type: 'inbox' })
    const asked = db.message(q.id)
    if (asked?.run?.status === 'waiting_input') this.update(asked, { run: { ...asked.run, status: 'done' } })
    const conv = db.conversation(q.conversationId)
    if (!agent || agent.archived || !conv || this.paused) return
    const who = target?.name ?? L('core.runs.thatPerson')
    void this.startReply(
      agent,
      conv,
      {
        depth: 1,
        work: asked?.run?.work,
        threadId: q.threadId,
        task: L('core.runs.nameDidntAllowAskingWhoGo', { name: by.name, who })
      },
      { urgent: true }
    )
  }

  // An answer from the inbox (the asked person, someone covering for them, an admin, or past the
  // deadline the requester): it goes in the conversation in their name, and the agent goes on.
  async answer(id: string, text: string, by: Person): Promise<void> {
    const { db } = this.deps
    const q = db.question(id)
    // Someone got there first: who, so the person knows their answer didn't go (the page keeps what they typed).
    if (q && q.state !== 'open') {
      const first = q.answeredBy && (q.answeredBy === by.id ? L('core.runs.you') : db.people({ removed: true }).find((p) => p.id === q.answeredBy)?.name)
      throw new Error(first ? L('core.runs.thatQuestionWasAlreadyAnswered', { first }) : L('core.runs.thatQuestionWasAlreadyAnswered2'))
    }
    if (!q || !new People(db).canAnswer(by, q)) throw new Error(L('core.runs.thatQuestionIsntForYou'))
    if (!text.trim()) throw new Error(L('core.runs.writeTheAnswer'))
    await this.send(q.conversationId, text, [], q.threadId, by.id, { answers: q.id })
  }

  // Questions to someone else, past their deadline: the requester is told, once, and may answer instead.
  sweepQuestions(now = Date.now()): void {
    const { db, emit } = this.deps
    for (const q of db.openQuestions()) {
      if (q.toldAt || q.confirm === 'pending' || q.askedTo === q.requestedBy || now < q.deadlineAt) continue
      db.saveQuestion({ ...q, toldAt: now })
      const target = db.person(q.askedTo)?.name ?? L('core.runs.person')
      const requester = db.person(q.requestedBy)
      const agent = db.agent(q.agentId)?.name ?? L('core.runs.agent')
      const text = L('core.runs.targetHasntAnsweredAgent', { target, agent, text: q.text, name: requester?.name ?? '' })
      this.post(q.conversationId, q.threadId, text)
      this.deps.notify?.(L('core.runs.targetDidntAnswer', { target }), q.text, q.conversationId, 'question', q.threadId, [q.requestedBy])
      emit({ type: 'inbox' })
    }
  }

  // People a message calls with @name hear about it: whoever can see it, not who wrote it.
  // Returns who was called.
  // `text`: what calls them, when it isn't the whole message (the decisions answered on a card don't).
  // `before`: what the message said until it was edited. Whoever that called heard already.
  private callPeople(conv: Conversation, msg: Message, authorName: string, except?: string, text = msg.text, before?: string): Person[] {
    const { db } = this.deps
    if (db.people().length < 2) return [] // alone, no one to call: a desktop hears only what it always did
    const people = new People(db)
    const called = mentionedPeople(text, db.people(), db.agents()).filter((p) => p.id !== except && people.canSeeConversation(p, conv))
    const heard = new Set(before ? mentionedPeople(before, db.people(), db.agents()).map((p) => p.id) : [])
    const news = called.filter((p) => !heard.has(p.id))
    if (news.length) this.deps.notify?.(L('core.runs.authornameMentionedYou', { authorName }), snip(msg.text, 140), conv.id, undefined, msg.threadId, news.map((p) => p.id))
    return called
  }

  async expireApprovals(): Promise<void> {
    for (const ap of this.deps.db.expiredApprovals()) await this.decide(ap.id, 'expired')
  }

  // A decision written while the app was quitting (or while the approved call was running) leaves
  // the reply at waiting_approval for good: the approval is no longer pending, so decide() ignores
  // it, expireApprovals() skips it and nothing else looks. Closing those at every start is the only
  // way the "?" on the DM can come off again.
  async settleDecidedRuns(): Promise<number> {
    const { db } = this.deps
    let n = 0
    for (const m of db.messagesWithRun(['waiting_approval'])) {
      if (m.run?.status !== 'waiting_approval' || this.controllers.has(m.id)) continue
      const ap = db.approvalForMessage(m.id)
      if (!ap || ap.state === 'pending') continue // still the person's to answer
      const label = ap.state === 'approved' ? L('core.runs.approved') : ap.state === 'refused' ? L('core.runs.refused') : L('core.runs.expired')
      const detail = ap.outcome ?? L('core.runs.decisionWasSavedButTheReply')
      this.update(m, {
        run: {
          ...m.run,
          status: 'done',
          steps: [...m.run.steps, { id: randomUUID(), label, detail, status: ap.state === 'approved' ? 'done' : 'error' }]
        }
      })
      n++
      this.deps.emit({ type: 'approval', approval: db.approval(ap.id)! })
    }
    // A call the app was making when it quit never said how it went: without this its card would
    // read "waiting for result" for good. What it did is unknown, so that's what the card says.
    for (const ap of db.approvals()) {
      if (ap.state !== 'approved' || ap.outcome || ap.result) continue
      db.setApprovalOutcome(ap.id, L('core.runs.appClosedBeforeItKnewThe'))
      this.deps.emit({ type: 'approval', approval: db.approval(ap.id)! })
    }
    return n
  }

  // A question whose decisions `by` may answer on the card now: theirs (or one they may answer for
  // someone, as a typed reply would: an admin, whoever covers, the requester past the deadline), never
  // one still waiting on a DM's yes. One from before questions to people: whoever sees the conversation.
  private decidable(messageId: string, by: Person): Message {
    const { db } = this.deps
    const asked = db.message(messageId)
    // An open next-steps card keeps no question: whoever it was proposed to answers it (or whoever may
    // answer for them), as long as they can see the conversation.
    if (asked?.author.kind === 'agent' && hasOpenSteps(asked.run)) {
      const people = new People(db)
      const to = asked.run!.askedTo
      const mayAnswer = !people.conversationError(by, asked.conversationId) && (!to || people.canAnswer(by, { id: asked.id, conversationId: asked.conversationId, agentId: asked.author.id, text: '', askedTo: to, requestedBy: to, state: 'open', deadlineAt: Number.MAX_SAFE_INTEGER, createdAt: asked.at }))
      if (!mayAnswer) throw new Error(L('core.runs.thatQuestionIsntForYou'))
      return asked
    }
    const q = db.question(messageId)
    if (q && q.state !== 'open') throw new Error(L('core.runs.thatQuestionWasAlreadyAnswered2'))
    const mayAnswer = q ? q.confirm !== 'pending' && new People(db).canAnswer(by, q) : !!asked && !new People(db).conversationError(by, asked.conversationId)
    if (!asked || !mayAnswer) throw new Error(L('core.runs.thatQuestionIsntForYou'))
    if (asked.author.kind !== 'agent' || asked.run?.status !== 'waiting_input') throw new Error(L('core.runs.thatQuestionWasAlreadyAnswered2'))
    return asked
  }

  // A newer card took the place of the one this agent had open here. It closes as it was: what was
  // ticked and never sent goes, nobody is told, and no turn starts. Saved by the caller, with the new card.
  private closeOpenSteps(agentId: string, card: Message): Message[] {
    const { db } = this.deps
    const closed = db
      .openStepsOf(agentId, card.conversationId, card.threadId)
      .filter((m) => m.id !== card.id)
      .map((m) => {
        const { stepsOpen: _open, answers: _ticked, ...run } = m.run!
        return { ...m, run: { ...run, stepsReplaced: true as const } }
      })
    for (const m of closed) db.saveMessage(m)
    return closed
  }

  // A click on a card already replaced, from a window that hadn't heard yet: nothing goes out, and that window hears now.
  private lateOnReplaced(messageId: string): boolean {
    const card = this.deps.db.message(messageId)
    if (!card?.run?.stepsReplaced) return false
    this.deps.emit({ type: 'message', message: card })
    return true
  }

  // One decision answered on the card (null clears it): kept on the question until it's sent.
  answerDecision(messageId: string, index: number, answer: Answer | null, by: Person): void {
    if (this.lateOnReplaced(messageId)) return
    const asked = this.decidable(messageId, by)
    const questions = questionsOf(asked.run)
    const question = questions[index]
    if (!question) return
    const clean = answer === null ? null : cleanAnswer(question, answer)
    if (clean === undefined) return
    const answers = Array.from({ length: questions.length }, (_, i) => asked.run!.answers?.[i] ?? null)
    answers[index] = clean
    this.update(asked, { run: { ...asked.run!, answers } })
    if (this.deps.db.question(messageId)) this.deps.emit({ type: 'inbox' }) // the card in For you, on another device
  }

  // Sends the decisions answered on the card as the person's message, as if they wrote them.
  async submitDecisions(messageId: string, by: Person): Promise<void> {
    if (this.lateOnReplaced(messageId)) return
    const asked = this.decidable(messageId, by)
    await this.send(asked.conversationId, '', [], asked.threadId, by.id, { answers: asked.id })
  }

  // Dismissed with the card's Cancelar button: the question closes and the agent isn't woken. Its next turn reads that it
  // was cancelled (context.ts). Work handed down the tree waits on it, though: there, cancelling means "I won't answer",
  // not "stop", so whoever does the work goes on without the answer, assuming what it must and saying so.
  cancelQuestion(messageId: string, by: Person): void {
    if (this.lateOnReplaced(messageId)) return
    const { db, emit } = this.deps
    const asked = this.decidable(messageId, by)
    // Next steps dismissed: the card closes, and that's all. Nothing waited on it.
    if (hasOpenSteps(asked.run)) {
      const { stepsOpen: _open, ...run } = asked.run!
      return this.update(asked, { run: { ...run, cancelled: true } })
    }
    const q = db.question(messageId)
    if (q?.state === 'open') {
      db.saveQuestion({ ...q, state: 'closed' })
      emit({ type: 'inbox' })
    }
    this.update(asked, { run: { ...asked.run!, status: 'done', cancelled: true } })
    // The question of whoever does handed work, cancelled right where it was asked.
    const handed = asked.run?.handed ? db.delegation(asked.run.handed) : asked.threadId ? db.delegationAt(asked.threadId) : undefined
    if (handed?.state === 'open' && handed.asking === asked.id) {
      if (handed.askingTold) this.closeRelay(handed, asked)
      return this.goOnWithout(handed)
    }
    // The question the asker took up to the person, from that work: each request it was waiting on goes on.
    if (asked.author.kind !== 'agent') return
    for (const d of db.delegationsFrom(asked.author.id, asked.conversationId, asked.threadId)) {
      const below = d.state === 'open' && d.asking && d.askingTold ? db.message(d.asking) : undefined
      if (below && below.at <= asked.at) this.goOnWithout(d)
    }
  }

  // A question on handed work nobody will answer: it closes, and whoever does the work goes on without it.
  private goOnWithout(d: Delegation): void {
    const { db } = this.deps
    const q = d.asking ? db.message(d.asking) : undefined
    if (q?.run?.status === 'waiting_input') this.update(q, { run: { ...q.run, status: 'done', cancelled: true } })
    this.keep({ ...d, asking: undefined, askingTold: false })
    const to = db.agent(d.to)
    const conv = db.conversation(d.conversationId)
    if (!to || to.archived || !conv || this.paused) return
    void this.startReply(to, conv, {
      depth: 1,
      threadId: workThread(d),
      handed: d.id,
      task: L('core.runs.personChoseNotToAnswerYour')
    })
  }

  // The user took over the agent's browser ("Assumir") and handed it back
  // ("Devolver" or closing the window) — exactly what the agent asked for with
  // ask_user, so it goes on by itself instead of waiting for a message.
  // `person`: whose profile of the browser it was, with several people (unset: the team's, or the only one).
  // A profile is used in one kind of place: a person's own, in their DM with the agent; the team's, anywhere
  // else. Only a question asked where that profile works goes on: handing the team's back never wakes what
  // waits in someone's DM, nor the reverse.
  async handedBack(agentId: string, person?: string): Promise<void> {
    // Paused, nobody starts working: the question stays pending, as a message would leave it.
    if (this.paused) return
    const agent = this.deps.db.agent(agentId)
    if (!agent || agent.archived) return
    const lanes = this.deps.db.teamMode()
    let hit: { conv: Conversation; asked: Message } | undefined // the latest pending question of this agent, where that profile is used
    for (const conv of this.deps.db.conversations()) {
      if (lanes && (person ? dmOwner(conv, this.deps.db.ownerId()) !== person : conv.kind === 'dm')) continue
      const asked = this.deps.db
        .recentMessages(conv.id, 50)
        .reverse()
        .find((m) => m.author.kind === 'agent' && m.author.id === agentId && m.run?.status === 'waiting_input')
      if (asked && (!hit || asked.at > hit.asked.at)) hit = { conv, asked }
    }
    if (!hit) return
    const { conv, asked } = hit
    this.update(asked, { run: { ...asked.run!, status: 'done' } })
    const q = this.deps.db.question(asked.id)
    if (q?.state === 'open') {
      this.deps.db.saveQuestion({ ...q, state: 'closed' })
      this.deps.emit({ type: 'inbox' })
    }
    const theirs = person && person !== this.deps.db.ownerId() ? this.deps.db.person(person)?.name : undefined
    const workspaceName = theirs ?? (await this.deps.settings()).workspaceName
    void this.startReply(
      agent,
      conv,
      {
        depth: 1,
        work: asked.run?.work,
        threadId: asked.threadId,
        task: L('core.runs.workspacenameHandedYourBrowser', { workspaceName })
      },
      { urgent: true }
    )
  }

  // ---------- jobs: what a message sets off, until it's done (src/core/jobs.ts) ----------

  private jobOf(id: string | undefined): Job | undefined {
    if (!id) return undefined
    const had = this.jobs.get(id)
    if (had) return had
    const kept = this.deps.db.job(id)
    if (kept) this.jobs.set(id, kept)
    return kept
  }

  private saveJob(job: Job): void {
    // A reply on its way out still counts on the job it was part of, when its message was sent again on a new one.
    if ((this.jobs.get(job.id) ?? job) !== job) return
    this.jobs.set(job.id, job)
    this.deps.db.saveJob(job)
  }

  // A job set off by the message this reply answers, or by the reply itself when nothing else did.
  private startJob(id: string, conv: Conversation, threadId: string | undefined, replyTo: string | undefined, task: string | undefined): Job {
    const asked = replyTo ? this.deps.db.message(replyTo) : undefined
    const job = newJob({ id, conversationId: conv.id, text: (asked?.text ?? task ?? '').slice(0, 6_000), ...(threadId ? { threadId } : {}), ...(asked?.author.kind === 'person' ? { requestedBy: asked.author.id } : {}) })
    this.jobs.delete(id)
    this.saveJob(job)
    return job
  }

  private endJob(job: Job): void {
    if (job.state !== 'running') return
    job.state = 'done'
    job.endedAt = Date.now()
    this.saveJob(job)
    this.deps.workEnded?.(job)
  }

  // One more reply on the job, counted. Past a brake, the job stops: a note where it was asked says why,
  // what got done and where it stopped, with Continuar, and the person hears of it (one of the few times).
  // Not on a reply that ends the work anyway (`ending`): that one is the answer, and only no one else is
  // called in after it ('end'). 'go': the work goes on as it would.
  private jobReply(job: Job, agent: Agent, msg: Message, requester: Person, ending: boolean, answers: boolean, handedOn: number): 'go' | 'stop' | 'end' {
    if (job.state === 'stopped') return 'stop'
    if (job.state === 'done') job.state = 'running' // something came back after the answer: it counts again
    const why = jobTurn(job, { agentId: agent.id, agentName: agent.name, text: msg.text, run: msg.run, answers, handedOn })
    if (!why) {
      this.saveJob(job)
      return 'go'
    }
    if (ending) {
      job.state = 'running' // finished() ends it as done
      delete job.why
      delete job.circleBy
      delete job.endedAt
      this.saveJob(job)
      return 'end'
    }
    const { db, emit } = this.deps
    const here = db.conversation(job.conversationId) ? { conversationId: job.conversationId, threadId: job.threadId } : { conversationId: msg.conversationId, threadId: msg.threadId }
    const note: Message = { id: randomUUID(), conversationId: here.conversationId, author: { kind: 'system' }, text: stopNote(job, { name: agent.name, text: msg.text }), at: Date.now(), stop: { job: job.id }, ...(here.threadId ? { threadId: here.threadId } : {}) }
    db.saveMessage(note)
    emit({ type: 'message', message: note })
    job.stoppedAt = msg.id
    job.noteId = note.id
    this.saveJob(job)
    this.deps.workEnded?.(job)
    this.deps.notify?.(L('core.runs.iStoppedAPieceOfWork'), L('core.runs.nothingWasMovingSeeWhere'), here.conversationId, 'done', here.threadId, [job.requestedBy ?? requester.id])
    return 'stop'
  }

  // "Continuar" on a job that stopped on its brakes: the counts start over, and the agent it stopped on goes on.
  async continueJob(id: string, by?: Person): Promise<void> {
    const { db } = this.deps
    const job = this.jobOf(id)
    if (!job || job.state !== 'stopped' || this.paused) return
    const why = job.why
    resumeJob(job)
    this.saveJob(job)
    const note = job.noteId ? db.message(job.noteId) : undefined
    if (note) {
      const { stop: _stop, ...rest } = note
      this.update(note, { ...rest, stop: undefined, text: `${note.text.replace(/\n\n[^\n]*$/, '')}\n\n${L('core.runs.youAskedToGoOn', { name: by?.name, hasName: by?.name != null })}` })
    }
    const last = job.stoppedAt ? db.message(job.stoppedAt) : undefined
    const agent = last?.author.kind === 'agent' ? db.agent(last.author.id) : undefined
    const conv = last ? db.conversation(last.conversationId) : undefined
    if (!last || !agent || agent.archived || !conv) return
    const reason = why === 'circle' ? L('core.runs.itWasGoingAroundInCircles') : why === 'quiet' ? L('core.runs.nothingHadMovedForHours') : L('core.runs.repliesInARowChangedNothing')
    const who = by?.name ?? (await this.deps.settings()).workspaceName
    void this.startReply(agent, conv, { depth: 1, threadId: last.threadId, job: job.id, ...(last.run?.handed ? { handed: last.run.handed } : {}), task: L('core.runs.whoAskedToGoOnWithThisWork', { who, reason }) }, { urgent: true })
  }

  // After an agent's reply that passed the turn to no one, in a channel: one other agent may be called in,
  // when the router sees something concrete of theirs to do now. Never to comment; at most one per reply and
  // MAX_CHIMES per job; not someone already on it; off by agent or by channel. Resolves with whether one was.
  private async chime(conv: Conversation, msg: Message, agent: Agent, requester: Person, job: Job, depth: number): Promise<boolean> {
    const { db, engines } = this.deps
    // With more than one person, an agent acts only when someone calls it with @: none comes in on its own.
    if (this.paused || conv.kind !== 'channel' || conv.proactive === false || job.state !== 'running' || job.chimed.length >= MAX_CHIMES || !msg.text.trim() || this.deps.db.severalPeople()) return false
    const members = agentsFor(db, requester, this.members(conv))
    // Not who is already on it: who replied on this job, who was called in, who the message named, and who
    // is replying, queued or waiting to reply here.
    const named = new Set(mentioned(job.text, members).map((a) => a.id))
    const onIt = (a: Agent): boolean => {
      const key = replyKey(a.id, conv.id, msg.threadId)
      return a.id in job.last || job.chimed.includes(a.id) || named.has(a.id) || this.followups.busy(key) || this.parked.has(key) || this.waiting.has(key)
    }
    // What it said was about work under way elsewhere, and went there: whoever has a part in it hears it there.
    if (this.passedOn.delete(msg.id)) return false
    // Nor those under whoever just answered: a lead hands its own team what is theirs, or chose not to.
    const own = new Set(reportsOf(db.agents(), agent.id).map((a) => a.id))
    const candidates = members.filter((a) => a.id !== agent.id && a.proactive !== false && a.kind !== 'tuca' && !own.has(a.id) && !onIt(a))
    if (!candidates.length) return false
    const settings = await this.deps.settings()
    const model = usable(modelInfo(settings.routerModel)) ?? modelInfo('haiku')!
    const status = settings.engines[model.engine]
    if (!status?.installed || !status.loggedIn) return false
    this.routing++
    try {
      const cwd = join(this.deps.workDir, '_router')
      mkdirSync(cwd, { recursive: true })
      const sees = new People(db)
      const messages = contextWindow(db, msg, ROUTER_HISTORY).messages.filter((m) => sees.visibleAt(requester, m))
      const r = await during({ operation: 'chime', sessionId: job.id, conversationId: conv.id }, () => chimeIn({ engine: engines[model.engine], model: model.id, reply: msg.text, author: agent, candidates, messages, members, me: settings.workspaceName, people: promptPeople(db, settings, true), connectors: this.deps.connectors?.list(), asked: job.text, cwd }))
      if (r.usage) db.addReceipt({ ...r.usage, model: model.id, ms: r.ms, messageId: msg.id, agentId: 'router', engine: model.engine, at: Date.now() })
      if ('error' in r || !r.agent || this.paused || job.state !== 'running') return false
      const who = r.agent
      const key = replyKey(who.id, conv.id, msg.threadId)
      if (this.followups.busy(key)) return false
      job.chimed.push(who.id)
      this.saveJob(job)
      this.post(conv.id, msg.threadId, r.reason ? L('core.runs.nameJoinedReason', { name: who.name, reason: r.reason }) : L('core.runs.nameJoined', { name: who.name }))
      const task = L('core.runs.noOneCalledYouYouJoinedBecause', { hasReason: !!r.reason, reason: r.reason, name: agent.name })
      this.followups.reserve(key)
      this.enqueue(() => this.execute(who, conv, { askedIn: msg.id, depth: depth + 1, work: msg.run?.work, threadId: msg.threadId, reserved: true, job: job.id, task }), false, who)
      return true
    } catch (e) {
      console.warn('[chime]', e)
      return false
    } finally {
      this.routing--
      this.checkIdle()
    }
  }

  // A reply that failed on something that passes waits and tries again by itself, a few times over about two
  // hours (RETRY_MINUTES): no network, a busy service, a plan's window, its computer off. The step says why
  // and when; nothing goes back to whoever asked, and no one is told, until it has really given up.
  // A plan that ran out on every login the agent could use, with its windows saying when one is back,
  // waits for that instead, however long past the two hours (PLAN_WAITS, PLAN_WAIT_MAX_MS): a team left
  // working through the night picks up where it stopped when the plan resets, rather than giving up.
  // `plan`: it is known to have failed on the plan (every login sat out before it started).
  private async waitToRetry(msg: Message, agent: Agent, reason: Control['reason'], error: unknown, plan = false): Promise<void> {
    const run = msg.run
    if (!run || run.status !== 'failed') return
    const tries = run.retries ?? 0
    const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
    const outOfPlan = plan || (reason === undefined && OUT_OF_QUOTA.test(raw))
    const passing = outOfPlan || reason === 'computer' || (reason === undefined && error !== null && error !== undefined && passes(error))
    if (!passing) return
    const now = Date.now()
    const back = outOfPlan ? this.backAt(agent, await this.deps.settings(), now) : undefined
    let at: number
    if (back !== undefined && back - now <= PLAN_WAIT_MAX_MS && tries < RETRY_MINUTES.length + PLAN_WAITS) at = back + PLAN_MARGIN_MS
    else if (tries < RETRY_MINUTES.length) at = now + RETRY_MINUTES[tries]! * 60_000
    else return
    const latest = this.deps.db.message(msg.id)?.run ?? run
    if (latest.status !== 'failed') return // tried again by hand meanwhile
    const hm = new Date(at).toDateString() === new Date(now).toDateString() ? new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : whenText(at)
    const cause = reason === 'computer' ? L('core.runs.theirComputerIsntWorking') : (latest.error ?? L('core.runs.passingFailure')).replace(/[.\s]+$/, '')
    this.update(msg, { run: { ...latest, retryAt: at, retries: tries + 1, steps: [...latest.steps, { id: randomUUID(), label: L('core.runs.waitingToTryAgain'), detail: L('core.runs.causeTriesAgainAtHm', { cause, hm }), status: 'done', work: 'look' }] } })
  }

  // What waits on a person in this conversation, for whoever works here next (context.ts, Waiting). An
  // approval on someone's own account is theirs alone to see: only on a reply for them.
  private waitingIn(conv: Conversation, requester: Person, now = Date.now()): Waiting[] {
    const { db } = this.deps
    const name = (id: string): string => db.agent(id)?.name ?? L('core.runs.agent')
    const clip = (t: string, n: number): string => {
      const flat = t.replace(/\s+/g, ' ').trim()
      return flat.length > n ? `${flat.slice(0, n - 1)}…` : flat
    }
    const approvals: Waiting[] = db
      .pendingApprovalsIn(conv.id)
      .filter((a) => a.expiresAt > now && (!a.account || a.account === requester.id))
      .map((a) => {
        const args = JSON.stringify(a.args)
        const raw = `${a.connectorName} · ${a.tool}${a.why ? ` (${a.why})` : ''}${args && args !== '{}' ? ` ${args}` : ''}`
        return { kind: 'approval', by: name(a.agentId), at: a.createdAt, what: clip(maskSecrets(raw), 240) }
      })
    const questions: Waiting[] = db
      .openQuestions()
      .filter((q) => q.conversationId === conv.id)
      .map((q) => ({ kind: 'question', by: name(q.agentId), to: db.person(q.askedTo)?.name, at: q.createdAt, what: clip(q.text, 240) }))
    return [...approvals, ...questions].sort((a, b) => a.at - b.at)
  }

  // When this agent can reply again, once every login its replies could run on is out of its plan: the
  // earliest one back, by that plan's windows. undefined: one of them isn't known to be out (another
  // harness, an API key, windows not reported yet), so there's no time to wait for.
  // `until`: when one login is back by its windows; freesUpAt after a reply failed on the plan.
  private backAt(agent: Agent, settings: Settings, now: number, until = freesUpAt): number | undefined {
    const logins: { engine: EngineId; id: string }[] = []
    const main = modelInfo(agent.modelId)
    if (main) {
      if (agent.accountId) logins.push({ engine: main.engine, id: agent.accountId })
      else for (const l of loginsInOrder(settings, main.engine)) if (l.ready) logins.push({ engine: main.engine, id: l.id })
    }
    const own = reservesOf(agent)
    for (const r of own.length ? own : settings.defaultFallbackModel ? [{ modelId: settings.defaultFallbackModel }] : []) {
      const model = modelInfo(r.modelId)
      if (!model?.id) continue
      const account = r.accountId ? settings.accounts?.find((a) => a.id === r.accountId && a.engine === model.engine) : undefined
      const status = settings.engines[model.engine]
      if (!status?.installed || (account ? !account.loggedIn : !status.loggedIn)) continue
      logins.push({ engine: model.engine, id: account?.id ?? USUAL_LOGIN })
    }
    let back: number | undefined
    for (const l of logins) {
      const at = until(planWindowsOf(settings, l.engine, l.id), now)
      if (at === undefined) return undefined
      back = back === undefined ? at : Math.min(back, at)
    }
    return back
  }

  // Every minute: the replies whose time to try again has come go again, in place.
  sweepRetries(now = Date.now()): void {
    if (this.paused) return
    for (const m of this.deps.db.retriesDue(now)) {
      if (this.controllers.has(m.id)) continue
      // Hours waiting for a plan to reset are not the work going nowhere: the job's quiet brake counts from here.
      const job = this.jobOf(m.run?.job)
      if (job?.state === 'running' && job.lastProgressAt < now) {
        job.lastProgressAt = now
        this.saveJob(job)
      }
      this.update(m, { run: { ...m.run!, retryAt: undefined } })
      this.retry(m.id, undefined, true)
    }
  }

  // What the person writes to an agent while colleagues do parts it handed on is told to them too, at their next step:
  // it may change what they are doing, and the agent they wrote to may take a while to pass it on. Only what is said where
  // the work was asked (its thread): a message of its own beside it is another thing, and told of it whoever was on the
  // first one left it for the second. Whoever they wrote to knows both, and passes on what is for them.
  private tellColleagues(conv: Conversation, threadId: string | undefined, writer: Person, to: Agent[], text: string): void {
    const { db } = this.deps
    for (const a of to)
      for (const d of db.openDelegations())
        if (d.from === a.id && !d.private && d.originConversationId === conv.id && d.originThreadId === threadId && d.requestedBy === writer.id)
          this.tellParts([d], writer.name, a.name, text)
  }

  private tellParts(parts: Delegation[], person: string, name: string, text: string): void {
    for (const d of parts) this.noteFor(d.id, L('core.delegations.personSaidMeanwhile', { person, name, text: text.replace(/\s+/g, ' ').trim().slice(0, 800) }), text)
  }

  // Text of the work's own files, for a screen: without the Cofre's values nor anything that reads as a secret.
  private masked(agentId: string, text: string): string {
    return maskSecrets(this.deps.vault ? this.deps.vault.mask(agentId, text) : text)
  }

  // What a command does that matters. Taking away folders this same work made is tidying up, not deleting: that
  // computer says whether everything in them is newer than the work. Whoever wants to be asked about deleting anyway (a
  // rule, or the careful level) still is.
  private async judgedKinds(command: string, p: Policy, msg: Message, connectorId?: string): Promise<ActionKind[]> {
    const kinds = shellActions(command)
    if (!kinds.includes('delete') || actionMode('delete', p) !== undefined || msg.author.kind !== 'agent') return kinds
    const gone = foldersRemoved(command)
    if (!gone) return kinds
    const since = this.jobOf(msg.run?.job)?.createdAt ?? msg.run?.startedAt ?? msg.at
    // A work that ran nothing yet made nothing.
    const steps = [msg, ...(msg.run?.job ? this.deps.db.repliesOfJob(msg.run.job, since).filter((m) => m.id !== msg.id) : [])].flatMap((m) => m.run?.steps ?? []).filter((x) => x.tool)
    if (!steps.length) return kinds
    const plain = !mayBring(command) && !steps.some((x) => mayBring(x.input ?? ''))
    const said = await this.placeShell({ agentId: msg.author.id, conversationId: msg.conversationId, ...(connectorId ? { connectorId } : {}) }, madeSinceScript(gone, (Date.now() - since) / 1000, plain))
    return saidMadeSince(said) ? kinds.filter((k) => k !== 'delete') : kinds
  }

  // Where each reply went into on each computer ('' the agent's own), and when what it changed there is looked at again.
  private following = new Map<string, Following>()

  // A command or a file tool of a reply ended: where it went is kept, and what changed there is told soon, while the
  // work goes on, or now when the reply is over (a command approved after it, one left running that ended).
  private wentTo(msg: Message, edits: Edits | undefined, connectorId: string | undefined, args: Record<string, unknown>): void {
    const f = this.following.get(msg.id) ?? { places: new Map<string, Places>(), found: new Map<string, { asked: string; repos: RepoThere[] }>(), next: Date.now() + LOOK_AT_CHANGES_MS, turn: Promise.resolve() }
    this.following.set(msg.id, f)
    const places = f.places.get(connectorId ?? '') ?? new Places()
    f.places.set(connectorId ?? '', places)
    if (typeof args['command'] === 'string') places.add(args['command'])
    if (typeof args['path'] === 'string') places.file(args['path'])
    if (!this.controllers.has(msg.id)) return void this.noteChanges(msg)
    if (f.timer) return
    f.timer = setTimeout(() => {
      f.timer = undefined
      if (!this.controllers.has(msg.id)) return
      const t0 = Date.now()
      f.next = t0 + LOOK_AT_CHANGES_MS
      // A place slow to tell is asked less often.
      void this.noteChanges(msg, edits).then(() => (f.next = Date.now() + Math.max(LOOK_AT_CHANGES_MS, 10 * (Date.now() - t0))))
    }, Math.max(0, f.next - Date.now()))
    f.timer.unref?.()
  }

  // What a reply changed in files (changes.ts), one look at a time: the last one is the last word.
  private noteChanges(reply: Message, edits?: Edits): Promise<void> {
    const f = this.following.get(reply.id)
    if (!f) return this.readChanges(reply, edits)
    const turn = f.turn.then(() => this.readChanges(reply, edits))
    f.turn = turn
    return turn.then(() => {
      if (f.turn !== turn || this.controllers.has(reply.id)) return
      clearTimeout(f.timer)
      this.following.delete(reply.id)
    })
  }

  // The repositories a reply's commands and files are in, on each computer, that aren't copies the app opened.
  private async reposOf(reply: Message, agent: Agent, f: Following | undefined): Promise<(RepoThere & { id: string; connectorId?: string })[]> {
    const known = this.deps.db.workCopies().map((c) => c.path)
    const all = await Promise.all(
      [...(f?.places ?? [])].map(async ([at, places]) => {
        const connectorId = at || undefined
        const paths = places.paths
        const asked = JSON.stringify([paths, known])
        let found = f!.found.get(at)
        if (!found || found.asked !== asked || !this.controllers.has(reply.id)) {
          const text = paths.length ? await this.placeShell({ agentId: agent.id, conversationId: reply.conversationId, ...(connectorId ? { connectorId } : {}) }, reposScript(paths, known)) : ''
          const ahead = aheadBy(text, Date.now())
          found = { asked, repos: ahead === undefined ? [] : parseRepos(text).map((r) => ({ ...r, ahead })) }
          f!.found.set(at, found)
        }
        // Agents that work on this very computer share its folders; any other has its own.
        const computer = connectorId ?? (agent.computerKind === 'mac' ? 'mac' : agent.id)
        return found.repos.map((r) => ({ ...r, id: `git:${computer}:${r.path}`, ...(connectorId ? { connectorId } : {}) }))
      })
    )
    return all.flat()
  }

  // Each separate copy it worked in and each other repository it went into, as Git tells it, and what it wrote with the
  // file tools outside them. A place where it changed nothing was only read here.
  private async readChanges(reply: Message, edits?: Edits): Promise<void> {
    const { db } = this.deps
    try {
      if (reply.author.kind !== 'agent') return
      const agentId = reply.author.id
      const agent = db.agent(agentId)
      if (!agent) return
      const at = { agentId, conversationId: reply.conversationId }
      const began = Date.now()
      const copies = workedInCopies(reply.run, db.workCopies())
      const repos = await this.reposOf(reply, agent, this.following.get(reply.id))
      if (!copies.length && !repos.length && !edits?.paths.length) return
      // Read as it is by the time the place is asked: the reply goes on meanwhile, and so do its colleagues.
      const now = (m: Message): Message => this.controllers.get(m.id)?.msg ?? db.message(m.id) ?? m
      const since = this.jobOf(reply.run?.job)?.createdAt ?? reply.run?.startedAt ?? reply.at
      const team = (): Message[] => (reply.run?.job ? db.repliesOfJob(reply.run.job, since) : []).filter((m) => m.id !== reply.id).map(now)
      // Who may have written there too: the rest of the work, whoever is at work now, and who went into that same place
      // around then, over by now or not.
      const others = (path: string): Message[] => {
        const there = db.repliesSaying(path.split(/[\\/]/u).at(-1) ?? path, reply.at - AROUND_THEN_MS).filter((m) => wentInto(m, path))
        return [...new Map([...there, ...team(), ...[...this.controllers.values()].map((c) => c.msg)].filter((m) => m.id !== reply.id).map((m) => [m.id, m])).values()]
      }
      // What an earlier reply already showed as its own, and reads the same now, wasn't changed by this one: it was only
      // written over (a branch looked at and back) or saved. Shown there as somebody else's, it is this one's, done while
      // that one was reading. By file, when that was written: read late, it may be this one's own.
      const toldBefore = (shown: Message | undefined, id: string, patches: Record<string, string>) => {
        const set = shown?.run?.changes?.find((x) => x.id === id)
        if (shown === undefined || set === undefined) return []
        const were = JSON.parse(db.stepOutput(shown.id, changesKey(id)) ?? '{}') as Record<string, string>
        const same = set.files.filter(({ path: p }) => (!set.mine || set.mine.includes(p)) && were[p] !== undefined && were[p] === patches[p])
        return [{ by: shown, at: new Map(same.map((f) => [f.path, f.at ?? 0])) }]
      }
      const mask = (t: string): string => this.masked(agentId, t)
      const fromCopies = (await Promise.all(
        copies.map(async (c) => {
          const whole = await readWhole((next?: Piece) => this.copyShell(c, changesScript(c, next)))
          const read = parseChanges(whole, mask)
          if (read === undefined || read.files.length === 0) return []
          const before = db.workCopies().find((x) => x.id === c.id)?.shownBy
          const told = toldBefore(before && before !== reply.id ? db.message(before) : undefined, c.id, read.patches)
          const mine = touchedBy(now(reply), read, whole!.at, whole!.asked, others(c.path), told, began, c.path)
          if (!mine.length) return []
          return [{ copy: c, set: setOf(c, read, mine, whole!.at), patches: read.patches }]
        })
      )).flat()
      const fromRepos = (await Promise.all(
        repos.map(async (r) => {
          // A little before the work, for a disk that keeps its dates by two seconds.
          const from = (since + r.ahead) / 1000 - 2
          const whole = await readWhole((next?: Piece) => this.placeShell({ ...at, ...(r.connectorId ? { connectorId: r.connectorId } : {}) }, repoScript(r.path, from, next)))
          const read = parseChanges(whole, mask)
          if (!read?.files.length) return []
          const claimed = (m: Message): string[] => (m.run?.changes ?? []).filter((x) => x.id === r.id).flatMap((x) => x.mine ?? x.files.map((f) => f.path))
          const rest = team()
          const told = rest.flatMap((m) => toldBefore(m, r.id, read.patches))
          // What an earlier look said is its own stays so: the file may have been written again by a colleague since.
          const own = new Set([...claimed(now(reply)), ...touchedBy(now(reply), read, whole!.at, whole!.asked, others(r.path), told, began, r.path)])
          const mine = read.files.map((f) => f.path).filter((p) => own.has(p))
          return mine.length ? [repoSet(r, read, mine, new Set(rest.flatMap(claimed)), whole!.at)] : []
        })
      )).flat()
      const read = [...fromCopies, ...fromRepos]
      // Read again: the reply may have ended, or been answered, while the computer was asked.
      const msg = now(reply)
      if (!msg.run) return
      const had = msg.run.changes ?? []
      const loose = edits?.read([...copies, ...repos].map((c) => c.path), mask)
      if (!read.length && !(edits && had.some((c) => c.id === EDITS))) return
      for (const { set, patches } of read) db.saveStepOutput(msg.id, changesKey(set.id), JSON.stringify(patches))
      for (const { copy } of fromCopies) {
        const kept = db.workCopies().find((x) => x.id === copy.id)
        if (kept && kept.shownBy !== msg.id) db.saveWorkCopy({ ...kept, shownBy: msg.id })
      }
      if (loose) db.saveStepOutput(msg.id, changesKey(EDITS), JSON.stringify(loose.patches))
      // One changed again later in the same reply stays in the stage it was made in.
      const kept = (set: ChangeSet): ChangeSet => {
        const were = new Map(had.find((c) => c.id === set.id)?.files.map((f) => [f.path, f.since ?? f.at]))
        return { ...set, files: set.files.map((f) => { const first = were.get(f.path); return first !== undefined && f.at !== undefined && first < f.at - 2_000 ? { ...f, since: first } : f }) }
      }
      const changes: ChangeSet[] = [
        ...had.filter((c) => c.id !== EDITS && !read.some((x) => x.set.id === c.id)),
        ...read.map((x) => kept(x.set)),
        ...(edits ? (loose ? [{ id: EDITS, name: '', files: loose.files, ...(loose.more ? { more: loose.more } : {}) }] : []) : had.filter((c) => c.id === EDITS))
      ]
      // When each was written is told to the second, and wavers by one from look to look: that alone is no news.
      const told = (all: ChangeSet[]): string => JSON.stringify(all.map((c) => ({ ...c, files: c.files.map(({ at: _at, since: _since, ...f }) => f) })))
      if (told(changes) !== told(had) || !this.controllers.has(msg.id)) this.update(msg, { run: { ...msg.run, changes: changes.length ? changes : undefined } })
    } catch (e) {
      if (!this.paused) console.error('[changes]', e) // closing, there is nowhere left to keep it
    }
  }

  // A note for whoever works on request `id`, at its next step (a tool's result carries it).
  // `said`: the person's words it brings, kept so whoever asked hears when they were never read.
  private noteFor(id: string, note: string, said?: string): void {
    this.notes.set(id, [...(this.notes.get(id) ?? []), { text: note, ...(said ? { said } : {}) }].slice(-5))
  }

  // They start with the app's own mark (noteMark): without it an agent takes them for text from outside, and it is right to.
  private withNotes(handed: string | undefined, r: CallToolResult, mark: string): CallToolResult {
    const notes = handed ? this.notes.get(handed) : undefined
    if (!handed || !notes?.length) return r
    this.notes.delete(handed)
    return { ...r, content: [...r.content, ...notes.map(({ text }) => ({ type: 'text' as const, text: `[${mark}] ${text}` }))] }
  }

  // ---------- work handed down the tree (src/core/delegations.ts) ----------

  // Kept, and the screens told: the organogram shows what is going on as it happens.
  private keep(d: Delegation): void {
    this.deps.db.saveDelegation(d)
    this.deps.emit({ type: 'delegations' })
  }

  // The same part of the same thing, asked of the same agent from another place of this conversation, for something the
  // person had written before that was done: they asked for it once. (Asked again after it was over, it is done again.)
  private askedElsewhere(from: Agent, conv: Conversation, to: Agent, ask: Ask, origin: string | undefined, job: Job): Delegation | undefined {
    const { db } = this.deps
    const since = db.message(job.id)?.at ?? job.createdAt
    return db.liveDelegations(since).find(
      (d) =>
        d.from === from.id && d.to === to.id && d.originConversationId === conv.id && !!d.originThreadId && d.originThreadId !== origin && !d.private &&
        (d.state === 'open' || (d.state === 'done' && (d.endedAt ?? 0) > since)) &&
        samePart(ask, d, db.message(d.originThreadId)?.text ?? '')
    )
  }

  // The requests stacked above a piece of work, nearest first: the one it answers, the one that one
  // was made inside, and so on up to what a person asked.
  private chainOf(d: Delegation | undefined): Delegation[] {
    const chain: Delegation[] = []
    const { db } = this.deps
    // The request above one is the one its asking reply worked on (several can share a thread).
    const above = (at: Delegation): Delegation | undefined => {
      const handed = db.message(at.originMessageId)?.run?.handed
      return handed ? db.delegation(handed) : at.originThreadId ? db.delegationAt(at.originThreadId) : undefined
    }
    for (let at = d; at && !chain.some((c) => c.id === at!.id) && chain.length < 16; at = above(at)) chain.push(at)
    return chain
  }

  // How many times this request was handed on since a person last wrote where it was asked.
  private roundsOf(d: Delegation, from: Agent, reply: Message): number {
    const { db } = this.deps
    const origin = this.originThread(reply)
    const said = db.lastWordOfPerson(reply.conversationId, origin)
    return db.recentMessages(d.conversationId, 200, workThread(d)).filter((m) => m.at > said && m.author.kind === 'agent' && m.author.id === from.id && m.run?.delegation?.id === d.id).length
      + (d.threadId || !db.message(d.rootId) || db.message(d.rootId)!.at <= said ? 0 : 1) // the message that opened its own thread
  }

  // The open request this reply works on: the one it was started for, or else the one whose thread it is
  // in, when its author is the one doing it (another agent called there works on nobody's request).
  private handedIn(msg: Pick<Message, 'threadId' | 'run' | 'author' | 'at'>): Delegation | undefined {
    const d = this.requestWorkedOn(msg)
    return d?.state === 'open' ? d : undefined
  }

  private requestWorkedOn(msg: Pick<Message, 'threadId' | 'run' | 'author' | 'at'>): Delegation | undefined {
    const { db } = this.deps
    if (msg.author.kind !== 'agent') return undefined
    if (msg.run?.handed) {
      const d = db.delegation(msg.run.handed)
      return d && msg.author.id === d.to ? d : undefined
    }
    const d = msg.threadId ? db.delegationAt(msg.threadId) : undefined
    if (!d || msg.author.id !== d.to) return undefined
    // A direct follow-up started after this thread's delegation already ended is a separate
    // conversation there, not part of the closed request.
    if (d.state !== 'open' && d.endedAt !== undefined && (msg.run?.startedAt ?? msg.at) > d.endedAt) return undefined
    return d
  }

  // The last reply of whoever does a request, in the thread it is worked in, since it was asked.
  private lastOf(d: Delegation): Message | undefined {
    return this.deps.db
      .recentMessages(d.conversationId, 50, workThread(d))
      .filter((m) => this.isDelegationReply(d, m))
      .at(-1)
  }

  private isDelegationReply(d: Delegation, m: Message): boolean {
    return m.author.kind === 'agent' && m.author.id === d.to && m.at >= d.createdAt && !!m.run
      && (m.run.handed ? m.run.handed === d.id : !m.run.delegation && !d.threadId)
  }

  // A message in an agent's name that no reply wrote: a request, what came back from one, an answer to its question.
  private say(by: string, conversationId: string, threadId: string | undefined, text: string, delegation: DelegationRef, id: string = randomUUID()): Message {
    const at = Date.now()
    const m: Message = { id, conversationId, author: { kind: 'agent', id: by }, text, at, run: { status: 'done', steps: [], endedAt: at, delegation }, ...(threadId ? { threadId } : {}) }
    this.deps.db.saveMessage(m)
    this.deps.emit({ type: 'message', message: m })
    return m
  }

  // The request becomes a thread in the channel of whoever does it, and they start on it.
  // The DM an agent has with a person, made when there isn't one yet.
  private dmWith(agentId: string, personId: string): Conversation {
    const { db, emit } = this.deps
    const had = db.conversations().find((c) => c.kind === 'dm' && c.name === agentId && dmOwner(c, db.ownerId()) === personId)
    if (had) return had
    const id = randomUUID()
    db.createConversation({ id, kind: 'dm', name: agentId, members: [agentId], owner: personId })
    const made = db.conversation(id)!
    emit({ type: 'conversation', conversation: made })
    return made
  }

  // Where what a reply hands on comes back: its own thread; out of one, the thread of the person's message
  // it answers, so the answer lands under what the person asked and not as one more line of the conversation.
  // In a conversation with the Tuca there is no thread to open: each conversation is one request already,
  // and an answer kept in a thread would be out of his sight the next time the person writes there.
  private originThread(reply: Pick<Message, 'threadId' | 'conversationId' | 'run'>): string | undefined {
    if (reply.threadId) return reply.threadId
    const conv = this.deps.db.conversation(reply.conversationId)
    if (conv?.kind === 'dm' && this.deps.db.agent(conv.name)?.kind === 'tuca') return undefined
    const asked = reply.run?.replyTo ? this.deps.db.message(reply.run.replyTo) : undefined
    return asked && asked.conversationId === reply.conversationId && !asked.threadId && asked.author.kind === 'person' ? asked.id : undefined
  }

  // `priv`: the agent handing the work to itself, in its DM with whoever asked (continue_in_dm).
  private delegate(from: Agent, to: Agent, channel: Conversation, ask: Ask, reply: Message, requester: Person, me: string, priv = false, askers: string[] = []): Delegation {
    const forMany = !requester.id && askers.length ? { askers } : {}
    const id = randomUUID()
    const rootId = randomUUID()
    // Asked from inside a thread, of someone in the same conversation: it stays in that thread, so
    // everything on the subject reads in one place. Elsewhere it opens a thread of its own.
    const inside = channel.id === reply.conversationId ? (reply.threadId ?? this.originThread(reply)) : undefined
    const said = priv ? followMessage(fromPlace(this.deps.db.conversation(reply.conversationId)), ask.text) : askMessage(to, ask)
    const root = this.say(from.id, channel.id, inside, said, { id, to: to.id, conversationId: channel.id, rootId, ...(inside ? { threadId: inside } : {}), ...(priv ? { private: true as const, person: requester.id } : {}), ...(ask.subject ? { subject: ask.subject } : {}), ...(ask.piece ? { piece: ask.piece } : {}) }, rootId)
    const origin = this.originThread(reply)
    const d: Delegation = { id, from: from.id, to: to.id, conversationId: channel.id, rootId: root.id, ...(inside ? { threadId: inside } : {}), originConversationId: reply.conversationId, ...(origin ? { originThreadId: origin } : {}), originMessageId: reply.id, requestedBy: requester.id, ...forMany, text: ask.text, ...(ask.subject ? { subject: ask.subject } : {}), ...(ask.piece ? { piece: ask.piece } : {}), ...(ask.done ? { done: ask.done } : {}), ...(ask.dueAt ? { dueAt: ask.dueAt } : {}), state: 'open', ...(priv ? { private: true as const } : {}), createdAt: Date.now() }
    this.keep(d)
    this.startAsked(d, from, to, channel, ask.done, me)
    return d
  }

  // A follow-up on a request that came back: the same one opens again, asked in its own thread, where the
  // one who did it sees what it already did; what it ends with goes back to where it is asked from now.
  private reopen(d: Delegation, from: Agent, to: Agent, channel: Conversation, ask: Ask, reply: Message, requester: Person, me: string, askers: string[] = []): Delegation {
    const origin = this.originThread(reply)
    const { askers: _askers, asking: _asking, missed: _missed, result: _result, endedAt: _ended, approval: _approval, nudges: _nudges, done: _done, dueAt: _due, originThreadId: _thread, ...rest } = d
    const next: Delegation = { ...rest, originConversationId: reply.conversationId, ...(origin ? { originThreadId: origin } : {}), originMessageId: reply.id, requestedBy: requester.id, ...(!requester.id && askers.length ? { askers } : {}), text: ask.text, ...(ask.done ? { done: ask.done } : {}), ...(ask.dueAt ? { dueAt: ask.dueAt } : {}), state: 'open', askingTold: false, parkedTold: false, told: false, lateTold: false, createdAt: Date.now() }
    this.keep(next)
    this.say(from.id, channel.id, workThread(d), askMessage(to, ask), refOf(next))
    this.startAsked(next, from, to, channel, ask.done, me, true)
    return next
  }

  // More for a request still under way: said in its thread, and the one doing it takes it after the reply it
  // is on (or now, when it is between replies). The request ends with that reply, so what comes back has it too.
  private addTo(d: Delegation, from: Agent, to: Agent, channel: Conversation, ask: Ask): Delegation {
    const next: Delegation = { ...d, ...(ask.done ? { done: ask.done } : {}), ...(ask.dueAt ? { dueAt: ask.dueAt, lateTold: false } : {}) }
    this.keep(next)
    this.say(from.id, channel.id, workThread(d), askMessage(to, ask), refOf(next))
    void this.startReply(to, channel, { depth: 1, threadId: workThread(d), handed: d.id, task: L('core.runs.nameAddedTheMessageAbove', { name: from.name }) })
    return next
  }

  // The one asked starts on it, in the request's thread, told whose it is and where its answer goes.
  private startAsked(d: Delegation, from: Agent, to: Agent, channel: Conversation, done: string | undefined, me: string, again = false): void {
    const threadId = workThread(d)
    // Its own hand-off to its DM with whoever asked: told where it came from and that nothing goes back. With a
    // job of its own, so what stops this work, and the note that leaves, stay in this conversation.
    if (d.private) return void this.startReply(to, channel, { depth: 1, threadId, task: followTask(me, fromPlace(this.deps.db.conversation(d.originConversationId))), handed: d.id })
    const agents = this.deps.db.agents()
    const kind = askKind(agents, from.id, to.id)
    const job = this.jobOf(this.deps.db.message(d.originMessageId)?.run?.job)
    const task = askTask(from, me, done, kind, kind === 'sector' ? sectorName(sectorOf(agents, from.id) ?? from, L('core.runs.sectorOf')) : undefined, headsOf(agents).some((h) => h.id === to.id) || entriesOf(agents).some((e) => e.id === to.id), this.askContextOf(d, job, me))
    const more = again ? ` ${L('core.runs.thisContinuesThisThreadWhat')}` : ''
    // One reply at a time per agent and thread, except on different things asked at once (laneOfAsk).
    void this.startReply(to, channel, { depth: 1, threadId, task: `${task}${more}`, handed: d.id, ...(job ? { job: job.id } : {}) })
  }

  // Whether it works with files: a computer of its own, the person's, or one lent to it.
  private writesFiles(agent: Agent | undefined): boolean {
    return !!agent && (agent.computer || (this.deps.connectors?.list() ?? []).some((c) => nodeOf(c.url) && (agent.grants[c.id] ?? 'none') !== 'none'))
  }

  // What goes with a request, so a part doesn't lose the whole: what the person asked, the split, what's delivered.
  private askContextOf(d: Delegation, job: Job | undefined, me: string): AskContext {
    const { db } = this.deps
    const name = (id: string): string => db.agent(id)?.name ?? L('core.runs.removedAgent')
    // Never a private hand-off: what it delivered is its person's alone, and no part of the team's.
    const all = db.delegationsFrom(d.from, d.originConversationId, d.originThreadId).filter((x) => !x.private && x.createdAt >= (job?.createdAt ?? 0))
    const delivered = all.flatMap((x) => {
      const end = x.id !== d.id && x.state === 'done' && x.result ? db.message(x.result) : undefined
      return end?.text.trim() && sameSubject(x, d) ? [{ to: name(x.to), text: end.text }] : []
    })
    return {
      ...(job?.text.trim() ? { asked: { by: me, text: job.text } } : {}),
      ...(folderOfAsk(d) && this.writesFiles(db.agent(d.to)) ? { folder: folderOfAsk(d) } : {}),
      split: all.map((x) => ({ to: name(x.to), text: [x.subject, x.piece].filter(Boolean).join(', ') || x.text, state: x.state, code: codeOf(x), ...(x.id === d.id ? { mine: true } : x.to === d.to ? { own: true } : {}) })),
      delivered
    }
  }

  private closedDelegation(d: Delegation, state: 'done' | 'failed' | 'cancelled', last?: Message): Delegation {
    return { ...d, state, endedAt: Date.now(), asking: undefined, askingTold: false, approval: undefined, parkedTold: false, result: last?.id, ...(state === 'failed' && last?.run?.blocked ? { blocked: last.run.blocked } : {}) }
  }

  // A reply as another agent gets it: its words, and its result card, which it was told not to repeat.
  private saidWith(m: Message): string {
    return [m.text.trim(), m.run?.result && cardText(m.run.result, (id) => this.deps.db.artifact(id)?.title)].filter(Boolean).join('\n\n')
  }

  // How a request ended: `last` is the reply it ended with (the answer, or the one that failed or was stopped).
  private settle(d: Delegation, state: 'done' | 'failed' | 'cancelled', last?: Message): void {
    if (d.private) return this.settlePrivate(d, state, last)
    // Nothing is posted where it was asked: whoever asked hears how it ended (its task carries the answer)
    // and says it to the person; the line under the asker's message shows it ended.
    const missed = (this.notes.get(d.id) ?? []).flatMap((n) => (n.said ? [n.said] : [])).join('\n').slice(0, 1_000)
    this.notes.delete(d.id)
    this.keep({ ...this.closedDelegation(d, state, last), ...(missed ? { missed } : {}) })
    // The parts of the same work still under way hear of this one at their next step.
    if (state === 'done' && last && this.saidWith(last)) {
      const who = this.deps.db.agent(d.to)?.name ?? L('core.runs.teammate')
      for (const x of this.deps.db.delegationsFrom(d.from, d.originConversationId, d.originThreadId)) if (x.id !== d.id && x.state === 'open' && x.to !== d.to && sameSubject(x, d)) this.noteFor(x.id, teammateNote('done', who, this.saidWith(last)))
    }
    this.tellAsker(d.from, d.originConversationId, d.originThreadId)
  }

  // A private hand-off (continue_in_dm) ends where it was worked, in the agent's DM with whoever asked: nothing it
  // wrote goes back. No one is run again with it, no teammate hears of it, nothing is summed up. Where it was asked
  // from gets one fixed line in the agent's name, and only the person it was for is told, with a way to the result.
  private settlePrivate(d: Delegation, state: 'done' | 'failed' | 'cancelled', last?: Message): void {
    const { db } = this.deps
    this.keep({ ...this.closedDelegation(d, state, last), told: true })
    // No reply of the asker comes to end the work it was part of: it ends here, with its last part.
    const asked = this.jobOf(db.message(d.originMessageId)?.run?.job)
    if (asked && !db.delegationsFrom(d.from, d.originConversationId, d.originThreadId).some((x) => x.state === 'open')) this.endJob(asked)
    const own = this.jobOf(last?.run?.job)
    if (own && own.id !== asked?.id) this.endJob(own)
    const agent = db.agent(d.from)
    const person = db.people({ removed: true }).find((p) => p.id === d.requestedBy)
    this.routing++ // not idle until the line is where it was asked
    void this.deps
      .settings()
      .then((settings) => {
        const name = !person || person.id === db.ownerId() ? settings.workspaceName : person.name
        if (agent && db.conversation(d.originConversationId))
          this.say(d.from, d.originConversationId, d.originThreadId, state === 'done' ? L('core.runs.doneTheResultIsInMyConversation', { name }) : L('core.runs.iCouldNotFinishTheDetails', { name }), refOf(d))
        // Not when they stopped it themselves.
        if (agent && person && state !== 'cancelled')
          this.deps.notify?.(state === 'done' ? doneTitle(agent, last) : L('core.runs.nameStopped', { name: agent.name }), (last && outcome(last)) || L('core.runs.repliedInTheConversation'), d.conversationId, 'done', workThread(d), [person.id], last?.id)
      })
      .catch((e) => console.error('[runner] settlePrivate', e))
      .finally(() => {
        this.routing--
        this.checkIdle()
      })
  }

  // A question left on handed work: it shows where the work was asked from, and whoever asked gets the turn.
  // What it wrote before stopping goes up with the question, in the asker's task: the asker is never left
  // with the question alone, and the person reads none of it unless the asker brings it to them.
  private askedUp(d: Delegation, _agent: Agent, msg: Message, _question: string): void {
    this.keep({ ...d, asking: msg.id, askingTold: false })
    this.tellAsker(d.from, d.originConversationId, d.originThreadId)
  }

  // Whoever asked gets the turn where it asked, once for everything that came back since it last heard:
  // right away for a question, a failure or a deadline gone by; for answers, when nothing it asked from
  // there is still open. While it's replying there, this waits for that reply to end.
  // Handed work whose last reply stopped at an approval: it goes on when a person decides, not before.
  private onApproval(d: Delegation): boolean {
    return this.lastOf(d)?.run?.status === 'waiting_approval'
  }

  // A follow-up or return-from-team runs for the person(s) who asked, read fresh when it starts.
  // One live person runs as them; several (or a removed one) run with no personal identity
  // (no one's lent computer, personal keys or admin powers), within what every asker can see.
  private sharedRequester(ids: string[]): { person: Person; namedId?: string } {
    const uniq = [...new Set(ids)]
    const one = uniq.length === 1 ? this.deps.db.person(uniq[0]!) : undefined
    return one ? { person: one, namedId: one.id } : { person: sharedPerson(this.deps.db, uniq) }
  }

  // An agent may ask from the same thread on more than one request at once: what came back goes to the one it was for.
  private tellAsker(from: string, conversationId: string, threadId: string | undefined, now = Date.now()): void {
    const askedOn = new Map(this.deps.db.delegationsFrom(from, conversationId, threadId).filter((d) => !d.private && (d.state === 'open' || !d.told)).map((d) => [this.askedOn(d)?.id, this.askedOn(d)]))
    for (const on of askedOn.values()) this.tellOn(from, conversationId, threadId, on, now)
  }

  // The request whoever asked was working on when it asked, if it is worked in a thread with others.
  private askedOn(d: Delegation): Delegation | undefined {
    const handed = this.deps.db.message(d.originMessageId)?.run?.handed
    const on = handed ? this.deps.db.delegation(handed) : undefined
    return sharesThread(on) ? on : undefined
  }

  private tellOn(from: string, conversationId: string, threadId: string | undefined, on: Delegation | undefined, now: number): void {
    const { db } = this.deps
    const lane = laneOfAsk(on)
    const key = replyKey(from, conversationId, threadId, lane)
    const go = (): void => {
      this.tells.delete(key)
      const agent = db.agent(from)
      const conv = db.conversation(conversationId)
      if (!agent || agent.archived || !conv || this.paused) return
      // Never a private hand-off: nothing of it comes back here (settlePrivate), and nothing here waits for it.
      const all = db.delegationsFrom(from, conversationId, threadId).filter((d) => !d.private && this.askedOn(d)?.id === on?.id)
      const place = (d: Delegation): { d: Delegation; to: string; channel: string } => ({ d, to: db.agent(d.to)?.name ?? L('core.runs.removedAgent'), channel: placeOf(db.conversation(d.conversationId)) })
      const back: Returned[] = all.flatMap((d): Returned[] => {
        if (d.state !== 'open') {
          if (d.told) return []
          const end = d.result ? db.message(d.result) : undefined
          return [{ ...place(d), what: d.state, ...(d.state === 'failed' && (end?.run?.error || d.blocked) ? { why: end?.run?.error || d.blocked } : {}), ...((d.state === 'done' || d.state === 'failed') && end && this.saidWith(end) ? { text: this.saidWith(end) } : {}) }]
        }
        if (d.asking && !d.askingTold) {
          const q = db.message(d.asking)
          return [{ ...place(d), what: 'asking', ...(q?.text.trim() ? { text: q.text } : {}), ...(q?.run?.question ? { question: q.run.question } : {}) }]
        }
        if (d.dueAt && d.dueAt < now && !d.lateTold && !d.asking) return [{ ...place(d), what: 'late' }]
        return []
      })
      if (!back.length) return
      // Work that stopped on its brakes: nothing goes on until someone clicks Continuar; then it's told.
      const jobId = db.message(back[0]!.d.originMessageId)?.run?.job
      if (this.jobOf(jobId)?.state === 'stopped') return
      const open = all.filter((d) => d.state === 'open' && !back.some((r) => r.d.id === d.id))
      // Answers alone wait for the rest, so the person hears it once. Not for one held on an approval:
      // that is the person's to give, whenever they do (they see it under the asker's message), and the
      // others shouldn't sit behind it.
      // Nor behind another subject: of four videos asked at once, the script of one starts as soon as its research is
      // back. What came back whole for its subject goes, and the rest waits for its own.
      const under = open.filter((o) => !o.asking && !this.onApproval(o))
      const returned = back.every((r) => r.what === 'done' || r.what === 'cancelled') ? back.filter((r) => !under.some((o) => sameSubject(o, r.d))) : back
      if (!returned.length) return
      for (const r of returned) this.keep(r.what === 'asking' ? { ...r.d, askingTold: true } : r.what === 'late' ? { ...r.d, lateTold: true } : { ...r.d, told: true })
      // The person(s) the work was asked for, even if the owner wrote there since.
      const askers = [...new Set(returned.flatMap((r) => (r.d.requestedBy ? [r.d.requestedBy] : (r.d.askers ?? []))))]
      const behalf = askers.length ? this.sharedRequester(askers) : undefined
      const requester = behalf?.person ?? requesterOf(db, conv, [], threadId)
      const me = !requester.id || requester.id === db.ownerId() ? undefined : requester.name
      this.followups.reserve(key)
      this.enqueue(async () => this.execute(agent, conv, { depth: 1, threadId, task: returnTask(returned, open.map((d) => ({ ...place(d), parked: this.onApproval(d) })), me ?? (await this.deps.settings()).workspaceName, agent.kind === 'tuca'), reserved: true, continues: returned[0]!.d.originMessageId, ...(on ? { handed: on.id } : {}), ...(lane ? { lane } : {}), ...(askers.length ? { for: askers } : {}), ...(jobId ? { job: jobId } : {}) }), true, agent)
    }
    // Once whoever asked is free, all of it is looked at again: more may have come back, on this or on another request.
    if (this.followups.busy(key)) this.tells.set(key, () => (this.tells.delete(key), this.tellAsker(from, conversationId, threadId)))
    else go()
  }

  // A question that went up and that a person answered right where it was left: the question whoever asked
  // took to the person, from there, has nothing left to ask, and stops waiting. Not when it took up another
  // request's question too, still waiting: that one is still to answer there.
  private closeRelay(d: Delegation, asked: Message): void {
    const { db, emit } = this.deps
    const others = db.delegationsFrom(d.from, d.originConversationId, d.originThreadId).some((x) => x.id !== d.id && x.state === 'open' && x.asking && x.askingTold)
    if (others) return
    const relay = db
      .messagesWithRun(['waiting_input'])
      .find((m) => m.conversationId === d.originConversationId && m.threadId === d.originThreadId && m.author.kind === 'agent' && m.author.id === d.from && m.at >= asked.at)
    if (!relay) return
    this.update(relay, { run: { ...relay.run!, status: 'done' } })
    const q = db.question(relay.id)
    if (q?.state === 'open') {
      db.saveQuestion({ ...q, state: 'closed' })
      emit({ type: 'inbox' })
    }
  }

  // The asker's answer to a question left on its request: it goes in the thread in its name, and the work goes on.
  private answerDelegation(d: Delegation, from: Agent, answer: string): { error?: string } {
    const { db } = this.deps
    const q = d.asking ? db.message(d.asking) : undefined
    const to = db.agent(d.to)
    const conv = db.conversation(d.conversationId)
    if (!q || q.run?.status !== 'waiting_input' || !to || !conv) {
      if (d.asking) this.keep({ ...d, asking: undefined, askingTold: false })
      return { error: L('core.runs.thatRequestHasNoQuestion') }
    }
    this.update(q, { run: { ...q.run, status: 'done' } })
    this.keep({ ...d, asking: undefined, askingTold: false })
    this.say(from.id, d.conversationId, workThread(d), answer, refOf(d))
    void this.startReply(to, conv, { depth: 1, threadId: workThread(d), handed: d.id, task: L('core.runs.nameAnsweredYourQuestion', { name: from.name }) })
    return {}
  }

  // Whoever asked for a request (or an admin) gives up on it: whoever was on it stops, and so does what they
  // had asked further down. How a request ends otherwise is the doer's to say: its answer, or cant_do.
  cancelRequest(id: string, person: Person): void {
    const d = this.deps.db.delegation(id)
    if (!d || (d.requestedBy !== person.id && !isAdmin(person))) throw new UserError(L('core.runs.cannotCloseDelegation'))
    if (d.state !== 'open') return
    this.cancelDelegation(d, person, L('core.runs.delegationCancelledByPerson'))
  }

  private delegationBusy(d: Delegation, last?: Message): boolean {
    const key = workKey(d)
    const ap = this.delegationApproval(d, last)
    return this.followups.busy(key) || this.parked.has(key) || this.waiting.has(key)
      || !!(last && (this.controllers.has(last.id) || this.toResume.includes(last.id)))
      || !!(ap && this.decidingApprovals.has(ap.id))
  }

  private delegationApproval(d: Delegation, last?: Message): Approval | undefined {
    const { db } = this.deps
    return (last && db.approvalForMessage(last.id)) ?? (d.approval ? db.approval(d.approval) : undefined)
  }

  private hasOpenParts(d: Delegation): boolean {
    return this.openParts(d).length > 0
  }

  private openParts(d: Delegation): Delegation[] {
    const { db } = this.deps
    return db.openDelegationsFrom(d.to, d.conversationId, workThread(d))
      .filter((part) => !d.threadId || db.message(part.originMessageId)?.run?.handed === d.id)
  }

  // The asker gave up on a request: whoever was on it stops, and so does what they had asked further down.
  private cancelDelegation(d: Delegation, by: Pick<Person, 'name'>, reason: string): void {
    const { db } = this.deps
    this.keep({ ...this.closedDelegation(d, 'cancelled'), told: true })
    this.stopDelegationWork(d, reason)
    // What they left running was for it: nobody is called back when it ends.
    for (const b of db.openBackground()) if (db.message(b.messageId)?.run?.handed === d.id) void this.backgrounds.stop(b.id)
    if (db.conversation(d.conversationId)) this.post(d.conversationId, workThread(d), L('core.runs.nameCancelledThisRequest', { name: by.name, hasReason: !!reason, reason: reason ? reason.replace(/[.\s]+$/, '') : undefined }))
    for (const below of this.openParts(d)) this.cancelDelegation(below, by, reason)
  }

  private stopDelegationWork(d: Delegation, reason: string): void {
    const { db, emit } = this.deps
    const thread = workThread(d)
    const key = workKey(d)
    const parked = this.parked.get(key)
    if (parked) {
      const left = parked.filter((p) => {
        if (p.opts.handed !== d.id && d.threadId) return true
        this.clearWaiting(p.opts.replyTo)
        p.done.forEach((done) => done(undefined))
        return false
      })
      if (left.length) this.parked.set(key, left)
      else this.parked.delete(key)
    }
    if (!d.threadId) this.followups.take(key)
    const asked = d.asking ? db.message(d.asking) : undefined
    if (asked && d.askingTold) this.closeRelay(d, asked)
    for (const m of db.messagesWithRun(['working', 'waiting_approval', 'waiting_input', 'interrupted', 'failed'])) {
      if (m.conversationId !== d.conversationId || m.threadId !== thread || !this.isDelegationReply(d, m) || !m.run) continue
      this.closeDelegationApproval(db.approvalForMessage(m.id), reason)
      const question = db.question(m.id)
      if (question?.state === 'open') {
        db.saveQuestion({ ...question, state: 'closed' })
        emit({ type: 'inbox' })
      }
      if (this.controllers.has(m.id)) this.stop(m.id)
      else if (m.run.status !== 'failed' || m.run.retryAt) this.update(m, { run: { ...m.run, status: 'stopped', cancelled: true, retryAt: undefined, endedAt: Date.now() } })
    }
    this.closeDelegationApproval(this.delegationApproval(d), reason)
  }

  private closeDelegationApproval(ap: Approval | undefined, reason: string): void {
    if (ap?.state !== 'pending') return
    const { db, emit } = this.deps
    if (!db.decideApproval(ap.id, 'expired', reason)) return
    db.setApprovalResult(ap.id, 'not_run')
    db.setApprovalOutcome(ap.id, reason)
    emit({ type: 'approval', approval: db.approval(ap.id)! })
  }

  private failWaitingDelegation(d: Delegation, reason: string): void {
    this.stopDelegationWork(d, reason)
    const last = this.deps.db.conversation(d.conversationId)
      ? this.post(d.conversationId, workThread(d), reason, { status: 'failed', steps: [], error: reason, endedAt: Date.now() })
      : undefined
    this.settle(d, 'failed', last)
  }

  // Every minute: a request whose last reply ended short while the app was closed (or was cut some
  // other way) is closed as failed, and whoever asked hears what it hasn't yet: an end, a question
  // left waiting, a deadline gone by. Also what catches up after a pause.
  sweepDelegations(now = Date.now()): void {
    const { db } = this.deps
    if (this.paused) return
    const SHORT: RunStatus[] = ['failed', 'stopped', 'interrupted', 'limit_reached', 'paused']
    for (const d of db.openDelegations()) {
      const last = this.lastOf(d)
      if (d.asking) {
        const asked = db.message(d.asking)
        const ended = asked && last && last.id !== asked.id && last.at >= asked.at && !last.run?.approvalId ? this.endedWell(d, now) : undefined
        if (asked && ended) {
          if (d.askingTold) this.closeRelay(d, asked)
          this.settle(d, 'done', ended)
        } else if (!this.delegationBusy(d, last) && now - (asked?.at ?? d.createdAt) >= ASKING_GIVE_UP_MS) {
          this.failWaitingDelegation(d, L('core.runs.delegationAnswerTimedOut'))
        }
        continue
      }
      const approval = this.delegationApproval(d, last)
      if (approval?.state === 'pending') continue
      if (last?.run?.status === 'waiting_approval' || (last?.run?.status === 'done' && last.run.approvalId)) {
        if (!this.delegationBusy(d, last)
          && now - (approval?.decidedAt ?? last.run.endedAt ?? last.at) >= ORPHANED_APPROVAL_STALE_MS) {
          this.failWaitingDelegation(d, L('core.runs.delegationApprovalUnavailable'))
        }
        continue
      }
      // Nothing at all after the request: its turn never got going, so it's knocked on (see knockOn).
      if (!last) {
        this.knockOn(d, now)
        continue
      }
      // Its last reply ended well, but the request stayed open: someone wrote in the thread meanwhile and
      // the reply to that never came (the app closed, or it was dropped). Nothing will end it now, so it
      // ends with the last reply that did, and whoever asked hears of it.
      const ended = this.endedWell(d, now)
      if (ended) {
        this.settle(d, ended.run?.blocked ? 'failed' : 'done', ended)
        continue
      }
      if (last.author.kind !== 'agent' || !last.run || !SHORT.includes(last.run.status) || this.controllers.has(last.id)) continue
      if (last.run.retryAt) continue // waiting to try again by itself (waitToRetry)
      if (this.toResume.includes(last.id)) continue // cut when the app closed: it goes on by itself (resumeInterrupted)
      if (now - (last.run.endedAt ?? last.at) < 60_000) continue // its own reply settles it; this is for the ones that never got to
      this.settle(d, last.run.status === 'stopped' ? 'cancelled' : 'failed', last)
    }
    const places = new Map(db.untoldDelegations(now).map((d) => [replyKey(d.from, d.originConversationId, d.originThreadId), d]))
    // One waiting on an approval of mine wakes no one: I see it, and approve it, under the asker's message.
    // What came back beside it may be told meanwhile, though (tellAsker doesn't hold answers behind it).
    for (const d of db.openDelegations()) if (!d.asking && this.onApproval(d)) places.set(replyKey(d.from, d.originConversationId, d.originThreadId), d)
    for (const d of places.values()) this.tellAsker(d.from, d.originConversationId, d.originThreadId, now)
  }

  // The reply an open request should have ended with: the newest one by whoever does it, since it was
  // (re)asked, finished over a minute ago, with nothing of theirs running, parked or queued there.
  private endedWell(d: Delegation, now: number): Message | undefined {
    const reply = this.lastOf(d)
    if (!reply?.run || reply.run.status !== 'done' || this.delegationBusy(d, reply) || this.hasOpenParts(d)) return undefined
    return now - (reply.run.endedAt ?? reply.at) >= 60_000 ? reply : undefined
  }

  // A request whose thread still has nothing after it: the one asked never even started (no text, no
  // error, nothing). It's knocked on once with what it has to do, and if that comes to nothing either,
  // the request ends as failed so whoever asked hears of it instead of waiting for good.
  private knockOn(d: Delegation, now: number): void {
    const { db } = this.deps
    const key = workKey(d)
    // No message yet can mean a real reply is queued behind occupied execution slots.
    if (this.followups.busy(key)) return
    if (d.nudges) {
      if (now - d.createdAt >= GIVE_UP_MS) this.settle(d, 'failed')
      return
    }
    if (now - d.createdAt < FIRST_NUDGE_MS) return
    if (now - d.createdAt >= STALE_MS) {
      this.settle(d, 'failed')
      return
    }
    const to = db.agent(d.to)
    const conv = db.conversation(d.conversationId)
    if (!to || !conv || to.archived) return
    this.keep({ ...d, nudges: 1 })
    void this.startReply(to, conv, { depth: 1, threadId: workThread(d), handed: d.id, task: L('core.runs.yourPreviousTurnInThisThread') }, { urgent: true })
  }

  // An agent that mentions another agent of the conversation may hand it the turn,
  // up to the limit set in Settings (chainDepth) without a human message in between.
  // The agents a reply mentions (none while paused).
  private mentions(agent: Agent, conv: Conversation, msg: Message, requester: Person): Agent[] {
    if (this.paused) return []
    return mentioned(msg.text, agentsFor(this.deps.db, requester, this.members(conv)).filter((a) => a.id !== agent.id)).slice(0, MAX_MENTIONS)
  }

  // Screens the mentions before waking anyone: "thanks, @bia" doesn't need an answer. If the
  // router can't say, everyone mentioned is called. `finished` runs when no one gets the turn. There is no
  // count of replies in a row: the job's brakes stop work that no longer moves (src/core/jobs.ts).
  private async handOff(conv: Conversation, msg: Message, agent: Agent, next: Agent[], askers: string[] | undefined, depth: number, finished: () => void, job?: string): Promise<void> {
    const { db, engines } = this.deps
    const and = L('core.runs.and')
    const list = (agents: Agent[]): string => agents.map((a) => a.name).join(and)
    this.routing++
    try {
      const keyOf = (a: Agent): string => replyKey(a.id, conv.id, msg.threadId)
      const isBusy = (a: Agent): boolean => this.followups.busy(keyOf(a))
      let called = next
      let step = { label: L('core.runs.called2'), detail: list(next), ms: 0 }
      const failed = (why: string): void => {
        console.warn('[handoff]', why)
        step.detail = `${list(next)} · ${L('core.runs.couldntScreenItCalledEveryone')}`
      }
      try {
        const settings = await this.deps.settings()
        // Jev stays for human messages: here 'jev' isn't a model, so this falls to Haiku.
        const model = usable(modelInfo(settings.routerModel)) ?? modelInfo('haiku')!
        const status = settings.engines[model.engine]
        if (!status.installed || !status.loggedIn) failed(L('core.runs.labelIsntReady', { label: ENGINES[model.engine].label }))
        else {
          const cwd = join(this.deps.workDir, '_router')
          mkdirSync(cwd, { recursive: true })
          const { messages: all } = contextWindow(db, msg, ROUTER_HISTORY)
          // The router reads what the person it answers may read (see People.visibleAt).
          const sees = new People(db)
          const who = (askers?.length ? this.sharedRequester(askers).person : undefined) ?? requesterOf(db, conv, all, msg.threadId)
          const messages = all.filter((m) => sees.visibleAt(who, m))
          const r = await during({ operation: 'handoff', ...(msg.run?.job ? { sessionId: msg.run.job } : {}), conversationId: conv.id }, () => screenHandoff({ engine: engines[model.engine], model: model.id, reply: msg.text, author: agent, candidates: next, busy: next.filter(isBusy), messages, members: agentsFor(db, who, this.members(conv)), me: settings.workspaceName, people: promptPeople(db, settings, true), connectors: this.deps.connectors?.list(), cwd }))
          if (r.usage) db.addReceipt({ ...r.usage, model: model.id, ms: r.ms, messageId: msg.id, agentId: 'router', engine: model.engine, at: Date.now() })
          step.ms = r.ms
          if ('error' in r) failed(r.error)
          else {
            called = r.agents
            const why = r.reason ? ` · ${r.reason}` : ''
            step = called.length ? { ...step, detail: `${list(called)}${why}` } : { label: L('core.runs.noOneNeedsToAnswer'), detail: r.reason, ms: r.ms }
          }
        }
      } catch (e) {
        failed(e instanceof Error ? e.message : String(e))
      }
      // Paused while the router was thinking: call no one.
      if (this.paused) called = []
      // Nothing awaits from here to the enqueues, so who is busy now is who is busy when they're called.
      const busy = called.filter(isBusy)
      if (!this.paused) {
        if (busy.length) step.detail = `${step.detail ? `${step.detail} · ` : ''}${busy.length === called.length ? '' : `${list(busy)}: `}${busy.length > 1 ? L('core.runs.alreadyReplyingHereWillSee') : L('core.runs.alreadyReplyingHereWillSee2')}`
        // Seconds have passed: other code may have saved this reply meanwhile (the wiki, a draft), so add to what's stored.
        const saved = db.message(msg.id) ?? msg
        if (saved.run) this.update(saved, { run: { ...saved.run, steps: [...saved.run.steps, { id: randomUUID(), ...step, status: 'done', work: 'look' }] } })
      }
      if (called.length === 0) return finished()
      // A noted follow-up counts as someone taking the turn: the agent will answer it, so no "done" yet.
      const handoff = { depth: depth + 1, work: msg.run?.work, job, ...(askers?.length ? { for: askers } : {}) }
      for (const a of called) {
        if (busy.includes(a)) this.followups.add(keyOf(a), handoff)
        else {
          this.followups.reserve(keyOf(a))
          this.enqueue(() => this.execute(a, conv, { ...handoff, askedIn: msg.id, threadId: msg.threadId, reserved: true }), false, a)
        }
      }
    } finally {
      this.routing--
      this.checkIdle()
    }
  }
}

// Models that may pick who answers in a channel when the router's own can't: the reserve
// models of the channel's agents (the workspace's default reserve for one without its own), then
// their main ones, on another harness that's signed in.
export function routerReserves(members: Agent[], settings: Pick<Settings, 'engines' | 'defaultFallbackModel'>, out: EngineId): NonNullable<ReturnType<typeof modelInfo>>[] {
  // Every agent's first reserve, then every second one, and so on.
  const lists = members.map((a) => {
    const own = reservesOf(a).map((r) => r.modelId)
    return own.length ? own : [settings.defaultFallbackModel]
  })
  const reserves = Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, i) => lists.map((l) => l[i])).flat()
  const ids = [...reserves, ...members.map((a) => a.modelId)].filter((id): id is string => !!id)
  const seen = new Set<string>()
  const list: NonNullable<ReturnType<typeof modelInfo>>[] = []
  for (const id of ids) {
    const m = usable(modelInfo(id))
    if (!m || m.engine === out || seen.has(m.id)) continue
    const st = settings.engines[m.engine]
    if (!st?.installed || !st.loggedIn) continue
    seen.add(m.id)
    list.push(m)
  }
  return list.slice(0, 2)
}
