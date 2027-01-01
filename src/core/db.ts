import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'
import { Worker } from 'node:worker_threads'
import { cleanAskRequester, cleanRules, isAutonomy } from '../shared/actions'
import { cleanAccess } from '../shared/access'
import type { VaultKey, VaultLogin, VaultUse } from '../shared/vault'
import { finishOf } from './agent-look'
import type { StoredSession } from './sessions'
import { MAX_MONTHLY_LIMIT, safeLimit } from '../shared/limits'
import { createHash, randomUUID } from 'node:crypto'
import { constants, copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { ALL_PARTS, GENERAL_SETTINGS, WORKSPACE_PARTS, type WorkspaceParts } from '../shared/workspaces'
import { dirname, join } from 'node:path'
import { foldText } from '../shared/fold-text'
import { shortTitle } from '../shared/titles'
import {
  AVATAR_FINISHES,
  CACHE_READ_WEIGHT,
  nextRun,
  routineCap,
  type Agent,
  type AwaitedAccess,
  type TucaLeave,
  type AgentApp,
  type AgentColor,
  type Approval,
  type ApprovalSource,
  type ApprovalState,
  type Artifact,
  type ArtifactKind,
  type Author,
  type Connector,
  type ApprovalResult,
  type ConnectorAuth,
  type ConnectorScope,
  type ConnectorTool,
  type Conversation,
  type Delegation,
  type Task,
  type Effort,
  type Invite,
  type LentFolder,
  type Specialty,
  type Memory,
  type MemoryMode,
  type MemoryState,
  type Message,
  type MiniApp,
  type MiniAppRecord,
  type MiniAppTool,
  type Person,
  type PersonAccess,
  type Question,
  type ActivityEntry,
  type Receipt,
  type Role,
  type Routine,
  type RoutineCall,
  type RoutineRun,
  type Run,
  type Settings,
  type Skill,
  type SkillVersion,
  type ThreadSummary,
  type ToolClass,
  type Trigger,
  type ChannelPerson,
  type Reserve,
  MAX_RESERVES
} from '../shared/types'
import { stricter } from '../shared/classify'
import { canAlways } from '../shared/always'
import { toolKey, upgradeCall } from '../shared/tool-aliases'
import type { Background } from './background'
import type { WorkCopy } from './work-copies'
import type { Job } from './jobs'
import type { RoutineEvent } from './runs'
import type { ReachRow } from './reach'
import type { Change, Match, Stretch, Waiting } from './stale'
import { isWorkplace } from '../shared/workplace'
import { isHarnessLevel, type HarnessKey, type HarnessLevel } from '../shared/harness-keys'

const JEV_KEY = 'typesafe:key' // jev.ts's JEV_SECRET: the router's key goes with the general settings
const CLASSIFIER_KEYS = 'classifier:%:key' // classifiers.ts's classifierSecret: each row's key, the same way
const AWAITED = 'storeAwaited' // the note (meta) with what the store's agents still wait for

// Each entry runs once, in order; PRAGMA user_version records how far we got.
export const MIGRATIONS = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE agents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    handle TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL,
    instructions TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL,
    effort TEXT NOT NULL,
    limit_tokens INTEGER NOT NULL,
    grants TEXT NOT NULL DEFAULT '{}',
    archived INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE conversations (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('channel', 'dm')),
    name TEXT NOT NULL,
    topic TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE members (
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    agent_id TEXT NOT NULL REFERENCES agents(id),
    PRIMARY KEY (conversation_id, agent_id)
  );
  CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    author_kind TEXT NOT NULL,
    author_id TEXT,
    text TEXT NOT NULL,
    at INTEGER NOT NULL,
    run TEXT
  );
  CREATE INDEX messages_by_conversation ON messages (conversation_id, at);
  CREATE TABLE receipts (
    id INTEGER PRIMARY KEY,
    message_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    engine TEXT NOT NULL,
    model TEXT NOT NULL,
    input_tokens INTEGER NOT NULL,
    cache_read_tokens INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    ms INTEGER NOT NULL,
    api_cost_usd REAL,
    at INTEGER NOT NULL
  );
  CREATE INDEX receipts_by_agent ON receipts (agent_id, at);
  `,
  `
  CREATE TABLE connectors (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('remote', 'stdio')),
    url TEXT,
    command TEXT,
    args TEXT NOT NULL DEFAULT '[]',
    env_keys TEXT NOT NULL DEFAULT '[]',
    auth TEXT NOT NULL DEFAULT 'none',
    synced INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE connector_tools (
    connector_id TEXT NOT NULL REFERENCES connectors(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    input_schema TEXT NOT NULL DEFAULT '{}',
    cls TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    high_risk INTEGER NOT NULL DEFAULT 0,
    is_new INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (connector_id, name)
  );
  CREATE TABLE approvals (
    id TEXT PRIMARY KEY,
    hash TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    connector_id TEXT NOT NULL,
    connector_name TEXT NOT NULL,
    tool TEXT NOT NULL,
    args TEXT NOT NULL,
    why TEXT NOT NULL DEFAULT '',
    high_risk INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'pending',
    reason TEXT,
    outcome TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    decided_at INTEGER
  );
  CREATE INDEX approvals_by_state ON approvals (state, created_at);
  -- Encrypted by the OS keychain (Electron safeStorage) before they get here.
  CREATE TABLE secrets (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,
  `
  ALTER TABLE agents ADD COLUMN memory_mode TEXT NOT NULL DEFAULT 'auto';
  ALTER TABLE conversations ADD COLUMN summary TEXT;
  ALTER TABLE conversations ADD COLUMN summary_until INTEGER;
  ALTER TABLE conversations ADD COLUMN summary_at INTEGER;
  CREATE TABLE memories (
    id TEXT PRIMARY KEY,
    scope TEXT NOT NULL,
    text TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('active', 'pending', 'archived', 'forgotten')),
    origin TEXT NOT NULL,
    agent_id TEXT,
    conversation_id TEXT,
    message_ids TEXT NOT NULL DEFAULT '[]',
    replaces TEXT,
    reason TEXT,
    created_at INTEGER NOT NULL,
    confirmed_at INTEGER NOT NULL
  );
  CREATE INDEX memories_by_scope ON memories (scope, state);
  `,
  `
  ALTER TABLE agents ADD COLUMN computer INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE artifacts (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    title TEXT NOT NULL,
    source TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE services (
    agent_id TEXT NOT NULL,
    name TEXT NOT NULL,
    command TEXT NOT NULL,
    port INTEGER NOT NULL,
    started_at INTEGER NOT NULL,
    PRIMARY KEY (agent_id, name)
  );
  `,
  `
  CREATE TABLE routines (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    prompt TEXT NOT NULL,
    days TEXT NOT NULL,
    time TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    next_at INTEGER,
    last_at INTEGER,
    last_message_id TEXT,
    created_at INTEGER NOT NULL
  );
  ALTER TABLE messages ADD COLUMN routine TEXT;
  `,
  `
  ALTER TABLE routines ADD COLUMN once INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE routines ADD COLUMN created_by TEXT;
  `,
  `
  ALTER TABLE agents ADD COLUMN folders TEXT NOT NULL DEFAULT '[]';
  `,
  `
  ALTER TABLE conversations ADD COLUMN project TEXT;
  `,
  `
  ALTER TABLE agents ADD COLUMN web INTEGER NOT NULL DEFAULT 1;
  `,
  `
  ALTER TABLE routines ADD COLUMN trigger TEXT;
  CREATE TABLE skills (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    body TEXT NOT NULL,
    agents TEXT NOT NULL DEFAULT '[]',
    state TEXT NOT NULL CHECK (state IN ('active', 'pending', 'archived')),
    replaces TEXT,
    proposed_by TEXT,
    reason TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE skill_versions (
    id INTEGER PRIMARY KEY,
    skill_id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    body TEXT NOT NULL,
    by TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX skill_versions_by_skill ON skill_versions (skill_id, at);
  `,
  `
  ALTER TABLE agents ADD COLUMN auto_approve TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE receipts ADD COLUMN work TEXT;
  `,
  `
  ALTER TABLE agents ADD COLUMN computer_kind TEXT NOT NULL DEFAULT 'linux';
  `,
  `
  ALTER TABLE agents ADD COLUMN browser INTEGER NOT NULL DEFAULT 0;
  `,
  `
  ALTER TABLE skills ADD COLUMN source TEXT;
  `,
  `
  ALTER TABLE agents ADD COLUMN kind TEXT;
  `,
  `
  ALTER TABLE agents ADD COLUMN apps TEXT NOT NULL DEFAULT '[]';
  `,
  `
  ALTER TABLE agents ADD COLUMN fallback_model TEXT;
  `,
  `
  ALTER TABLE agents ADD COLUMN account TEXT;
  `,
  `
  ALTER TABLE agents ADD COLUMN fallback_account TEXT;
  `,
  `
  ALTER TABLE agents ADD COLUMN max_routines INTEGER NOT NULL DEFAULT 10;
  `,
  `
  ALTER TABLE agents ADD COLUMN custom_color TEXT;
  ALTER TABLE agents ADD COLUMN picture TEXT;
  `,
  `
  ALTER TABLE agents ADD COLUMN avatar TEXT;
  `,
  `
  ALTER TABLE agents ADD COLUMN wiki TEXT;
  `,
  `
  ALTER TABLE conversations ADD COLUMN wiki_capture INTEGER;
  `,
  `
  ALTER TABLE messages ADD COLUMN thread_id TEXT;
  CREATE INDEX messages_by_thread ON messages (conversation_id, thread_id, at);
  `,
  `
  ALTER TABLE messages ADD COLUMN thread_summary TEXT;
  `,
  `
  ALTER TABLE conversations ADD COLUMN threads INTEGER;
  `,
  `
  CREATE TABLE IF NOT EXISTS message_notifications (
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    phase TEXT NOT NULL,
    unread INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (message_id, phase)
  );
  INSERT OR IGNORE INTO message_notifications (message_id, phase)
    SELECT id, COALESCE(json_extract(run, '$.status'), 'message') FROM messages;
  CREATE INDEX IF NOT EXISTS message_notifications_unread ON message_notifications (message_id) WHERE unread = 1;
  `,
  // People (Tucano Team): what was "me" becomes the owner, a person like any other. The owner's
  // name comes from the settings (empty on a new install: the core fills it in), and named = 0 so a
  // server asks it once. Unread moves to read_state, per person: `seen` is the last notification
  // row (message_notifications' rowid) they had seen; the owner keeps what was unread until now.
  `
  CREATE TABLE people (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
    about TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    removed_at INTEGER,
    delegate_to TEXT,
    delegate_until INTEGER,
    named INTEGER NOT NULL DEFAULT 1
  );
  CREATE UNIQUE INDEX people_one_owner ON people (role) WHERE role = 'owner';
  INSERT INTO people (id, name, role, created_at, named)
    VALUES (lower(hex(randomblob(16))), COALESCE((SELECT json_extract(value, '$') FROM settings WHERE key = 'workspaceName'), ''), 'owner', 0, 0);
  CREATE TABLE person_keys (
    hash TEXT PRIMARY KEY,
    person_id TEXT NOT NULL,
    label TEXT,
    created_at INTEGER NOT NULL,
    last_seen INTEGER
  );
  CREATE INDEX person_keys_by_person ON person_keys (person_id);
  CREATE TABLE invites (
    hash TEXT PRIMARY KEY,
    role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
    about TEXT NOT NULL DEFAULT '',
    restore TEXT,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER,
    used_by TEXT
  );
  UPDATE messages SET author_kind = 'person', author_id = (SELECT id FROM people WHERE role = 'owner') WHERE author_kind = 'me';
  ALTER TABLE conversations ADD COLUMN owner TEXT;
  UPDATE conversations SET owner = (SELECT id FROM people WHERE role = 'owner') WHERE kind = 'dm';
  ALTER TABLE agents ADD COLUMN owner TEXT;
  UPDATE agents SET owner = (SELECT id FROM people WHERE role = 'owner');
  ALTER TABLE approvals ADD COLUMN requested_by TEXT;
  ALTER TABLE approvals ADD COLUMN decided_by TEXT;
  UPDATE approvals SET requested_by = (SELECT id FROM people WHERE role = 'owner');
  UPDATE approvals SET decided_by = (SELECT id FROM people WHERE role = 'owner') WHERE state IN ('approved', 'refused');
  UPDATE memories SET scope = 'person:' || (SELECT id FROM people WHERE role = 'owner') WHERE scope = 'me';
  CREATE TABLE read_state (
    person_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    read_at INTEGER NOT NULL,
    seen INTEGER NOT NULL,
    PRIMARY KEY (person_id, conversation_id)
  );
  INSERT INTO read_state (person_id, conversation_id, read_at, seen)
    SELECT (SELECT id FROM people WHERE role = 'owner'), c.id, 0,
      COALESCE(
        (SELECT MIN(n.rowid) - 1 FROM message_notifications n JOIN messages m ON m.id = n.message_id WHERE m.conversation_id = c.id AND n.unread = 1),
        (SELECT MAX(rowid) FROM message_notifications), 0)
    FROM conversations c;
  `,
  // Team roles (Tucano Team, steps 3–5): a question an agent asked someone, the team's activity
  // log, routines that are a person's or the team's (existing ones are the owner's own), what a
  // service's or an approval's run was for, and when a removed person's DMs were purged.
  `
  ALTER TABLE approvals ADD COLUMN behalf TEXT;
  ALTER TABLE services ADD COLUMN conversation_id TEXT;
  ALTER TABLE routines ADD COLUMN scope TEXT NOT NULL DEFAULT 'me' CHECK (scope IN ('me', 'channel'));
  ALTER TABLE routines ADD COLUMN owner TEXT;
  UPDATE routines SET owner = (SELECT id FROM people WHERE role = 'owner');
  CREATE TABLE routine_watchers (
    routine_id TEXT NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL,
    PRIMARY KEY (routine_id, person_id)
  );
  ALTER TABLE people ADD COLUMN purged_at INTEGER;
  CREATE TABLE questions (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    thread_id TEXT,
    agent_id TEXT NOT NULL,
    text TEXT NOT NULL,
    asked_to TEXT NOT NULL,
    requested_by TEXT NOT NULL,
    confirm_state TEXT CHECK (confirm_state IN ('pending', 'yes', 'no')),
    state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'answered', 'closed')),
    deadline_at INTEGER NOT NULL,
    told_at INTEGER,
    answered_by TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX questions_open ON questions (state) WHERE state = 'open';
  CREATE TABLE activity (
    id TEXT PRIMARY KEY,
    at INTEGER NOT NULL,
    person_id TEXT,
    kind TEXT NOT NULL,
    target TEXT,
    detail TEXT
  );
  CREATE INDEX activity_by_time ON activity (at);
  `,
  // How the app looks to each person (theme, sounds, sidebar, language…): their own, so one person
  // changing it on a server doesn't change it for everyone. The owner's stay in the settings.
  `
  ALTER TABLE people ADD COLUMN prefs TEXT NOT NULL DEFAULT '{}';
  `,
  // Who made each channel (they and the admins rename it and pick its agents; the ones from before
  // are the owner's). An agent's note from a DM is that DM's person's alone. Unread goes back to
  // the rule it always had (a reply counts once, its completion again only if read meanwhile),
  // now kept per person: a row for each notification still unread for them. What was unread stays:
  // the owner's exactly as the old flags said (what main showed); others', from when they last read.
  `
  ALTER TABLE conversations ADD COLUMN created_by TEXT;
  UPDATE conversations SET created_by = (SELECT id FROM people WHERE role = 'owner') WHERE kind = 'channel';
  ALTER TABLE memories ADD COLUMN private_to TEXT;
  UPDATE memories SET private_to = (SELECT COALESCE(c.owner, (SELECT id FROM people WHERE role = 'owner')) FROM conversations c WHERE c.id = memories.conversation_id)
    WHERE scope NOT LIKE 'person:%' AND conversation_id IN (SELECT id FROM conversations WHERE kind = 'dm');
  CREATE TABLE unread (
    person_id TEXT NOT NULL,
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    phase TEXT NOT NULL,
    PRIMARY KEY (person_id, message_id, phase)
  );
  CREATE INDEX unread_by_message ON unread (message_id);
  INSERT OR IGNORE INTO unread (person_id, message_id, phase)
    SELECT (SELECT id FROM people WHERE role = 'owner'), n.message_id, n.phase
    FROM message_notifications n
    WHERE n.unread = 1;
  INSERT OR IGNORE INTO unread (person_id, message_id, phase)
    SELECT p.id, n.message_id, MIN(n.phase)
    FROM people p
    JOIN conversations c ON c.kind <> 'dm' OR COALESCE(c.owner, (SELECT id FROM people WHERE role = 'owner')) = p.id
    JOIN messages m ON m.conversation_id = c.id
    JOIN message_notifications n ON n.message_id = m.id
    LEFT JOIN read_state r ON r.person_id = p.id AND r.conversation_id = c.id
    WHERE p.removed_at IS NULL AND p.role <> 'owner' AND n.rowid > COALESCE(r.seen, 0)
    GROUP BY p.id, n.message_id;
  DELETE FROM read_state WHERE conversation_id IN (SELECT id FROM conversations c WHERE c.kind = 'dm' AND COALESCE(c.owner, (SELECT id FROM people WHERE role = 'owner')) <> read_state.person_id);
  `,
  // What a person said in a DM stays there: a memory about them learned in one (or from nowhere
  // known any more) comes only into their own DMs once the Tucano has more than one person.
  // What they wrote on the Memória page, or said in a channel, goes where they are.
  `
  UPDATE memories SET private_to = substr(scope, 8)
    WHERE scope LIKE 'person:%' AND private_to IS NULL AND origin <> 'me'
      AND (conversation_id IS NULL OR conversation_id NOT IN (SELECT id FROM conversations WHERE kind <> 'dm'));
  `,
  // A removed person's routines in their DM stay theirs, off while they're away (held: whether it
  // was on), and come back with them. The ones handed to the owner before go back to their person
  // (whether they were on is lost: they come back off).
  `
  ALTER TABLE routines ADD COLUMN held INTEGER;
  CREATE TABLE removed_keys (hash TEXT PRIMARY KEY, person_id TEXT NOT NULL, removed_at INTEGER NOT NULL);
  ALTER TABLE questions ADD COLUMN answered_at INTEGER;
  UPDATE routines SET owner = (SELECT c.owner FROM conversations c WHERE c.id = routines.conversation_id), held = 0
    WHERE conversation_id IN (SELECT c.id FROM conversations c JOIN people p ON p.id = c.owner WHERE c.kind = 'dm' AND p.removed_at IS NOT NULL);
  `,
  // What the core keeps for itself and no screen reads (unlike settings): when the Tucano got its
  // second person, say.
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,
  // What reads by thread (the quiet-thread sweep, every minute), by author (where an agent wrote
  // last) and a reply's receipts used to scan the whole table.
  `
  CREATE INDEX IF NOT EXISTS messages_by_thread_id ON messages (thread_id, at);
  CREATE INDEX IF NOT EXISTS messages_by_author ON messages (author_id, at);
  CREATE INDEX IF NOT EXISTS receipts_by_message ON receipts (message_id);
  `,
  // The class the rules gave a tool at its last sync: a class equal to it is still automatic and
  // follows the rules when they change; any other was chosen by hand and stays. Empty until the first
  // sync after this, which tells the two apart with the rules from before.
  `
  ALTER TABLE connector_tools ADD COLUMN cls_auto TEXT;
  `,
  // Gemini CLI was replaced by the Antigravity CLI: what ran on the "gemini" harness now runs on
  // "antigravity", the same login and models (its own engine maps the old model names).
  `
  UPDATE settings SET value = REPLACE(value, '"gemini"', '"antigravity"') WHERE key = 'harnesses';
  UPDATE settings SET value = REPLACE(value, '"gemini:', '"antigravity:') WHERE value LIKE '%"gemini:%';
  UPDATE agents SET model = 'antigravity:' || substr(model, 8) WHERE model LIKE 'gemini:%';
  UPDATE agents SET fallback_model = 'antigravity:' || substr(fallback_model, 8) WHERE fallback_model LIKE 'gemini:%';
  UPDATE receipts SET engine = 'antigravity' WHERE engine = 'gemini';
  UPDATE receipts SET model = 'antigravity:' || substr(model, 8) WHERE model LIKE 'gemini:%';
  `,
  // The work one agent hands to another below it (src/shared/org.ts): a thread in that one's channel,
  // whose end goes back to where it was asked from. Who answers to whom is a column of agents (COLUMNS).
  `
  CREATE TABLE IF NOT EXISTS delegations (
    id TEXT PRIMARY KEY,
    from_agent TEXT NOT NULL,
    to_agent TEXT NOT NULL,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    root_id TEXT NOT NULL,
    origin_conversation_id TEXT NOT NULL,
    origin_thread_id TEXT,
    origin_message_id TEXT NOT NULL,
    requested_by TEXT NOT NULL,
    text TEXT NOT NULL,
    done TEXT,
    due_at INTEGER,
    state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done', 'failed', 'cancelled')),
    asking TEXT,
    asking_told INTEGER NOT NULL DEFAULT 0,
    parked_told INTEGER NOT NULL DEFAULT 0,
    nudges INTEGER NOT NULL DEFAULT 0,
    result TEXT,
    told INTEGER NOT NULL DEFAULT 0,
    late_told INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    ended_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS delegations_by_root ON delegations (root_id);
  CREATE INDEX IF NOT EXISTS delegations_open ON delegations (state) WHERE state = 'open';
  `,
  // The board's to-dos (Quadro): each person's own list, until it's started (then it's that reply's card).
  `
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    title TEXT NOT NULL,
    notes TEXT,
    agent_id TEXT,
    conversation_id TEXT,
    due_at INTEGER,
    position REAL NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tasks_by_owner ON tasks (owner, position);
  `,
  // The keys of the harnesses a person connected over MCP (src/core/mcp.ts): each acts as that person, up to
  // its level. Only the hash is kept. And what each key created with an idempotency key, so a retry makes nothing twice.
  `
  CREATE TABLE IF NOT EXISTS harness_keys (
    hash TEXT PRIMARY KEY,
    person_id TEXT NOT NULL,
    name TEXT NOT NULL,
    level TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_seen INTEGER
  );
  CREATE INDEX IF NOT EXISTS harness_keys_by_person ON harness_keys (person_id);
  CREATE TABLE IF NOT EXISTS mcp_creations (
    key_hash TEXT NOT NULL,
    idem TEXT NOT NULL,
    result TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (key_hash, idem)
  );
  `,
  // What a message sets off, from its first reply to its last (src/core/jobs.ts): kept, so a job the app
  // closed on goes on, and its brakes count from where they were.
  `
  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    state TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS jobs_running ON jobs (state) WHERE state = 'running';
  -- The replies waiting to try again (retriesDue, every minute): found without reading every message.
  CREATE INDEX IF NOT EXISTS messages_retry ON messages (json_extract(run, '$.retryAt')) WHERE json_extract(run, '$.retryAt') IS NOT NULL;
  `,
  // The Cofre (src/core/vault.ts): keys the agents use by name, one command at a time. The value is in
  // secrets ('vault:<id>'), encrypted; here only what the pages show. owner '' is the team's key, a
  // person's id their own. And each use of one, never with its value.
  `
  CREATE TABLE IF NOT EXISTS vault_keys (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    owner TEXT NOT NULL DEFAULT '',
    agents TEXT NOT NULL DEFAULT '[]',
    approve INTEGER NOT NULL DEFAULT 0,
    hint TEXT NOT NULL DEFAULT '',
    note TEXT,
    created_by TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    used_at INTEGER,
    UNIQUE (owner, name)
  );
  CREATE TABLE IF NOT EXISTS vault_uses (
    id TEXT PRIMARY KEY,
    key_id TEXT NOT NULL,
    name TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    conversation_id TEXT,
    message_id TEXT,
    person_id TEXT,
    via TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS vault_uses_by_at ON vault_uses (at);
  `,
  // The Cofre's site logins (src/core/vault.ts): the password, with the username, is in secrets
  // ('vault-login:<id>'); here the site and the username the pages show. The same site may have more
  // than one (each agent its own account); an agent gets one per site.
  `
  CREATE TABLE IF NOT EXISTS vault_logins (
    id TEXT PRIMARY KEY,
    origin TEXT NOT NULL,
    username TEXT NOT NULL DEFAULT '',
    owner TEXT NOT NULL DEFAULT '',
    agents TEXT NOT NULL DEFAULT '[]',
    note TEXT,
    created_by TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    used_at INTEGER
  );
  `,
  // Execuções reads the agents' replies by time. Only on the author, which never changes: `run` is
  // rewritten at every step of a reply, and an index on it would be rewritten with it.
  `
  CREATE INDEX IF NOT EXISTS messages_agent_replies ON messages (at DESC, id DESC) WHERE author_kind = 'agent';
  `,
  // The Tuca takes the person's requests now and passes each to whoever does it (src/core/tuca.ts). With
  // everything going through him he has no monthly limit of his own (there is no page to raise it on, and a
  // Tuca out of tokens is a Tucano nobody can ask anything of), and he remembers like any agent.
  //
  // And what each person let him do himself when no one on the team does it (src/core/tuca-leave.ts): for
  // one conversation, or for good. The person's, so it goes with them and with that conversation.
  `
  UPDATE agents SET limit_tokens = 0 WHERE kind = 'tuca';
  UPDATE agents SET memory_mode = 'auto' WHERE kind = 'tuca' AND memory_mode = 'read';
  CREATE TABLE IF NOT EXISTS tuca_leaves (
    id TEXT PRIMARY KEY,
    person TEXT NOT NULL,
    conversation_id TEXT,
    body TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tuca_leaves_by_person ON tuca_leaves (person);
  `,
  // The Tuca does what no one on the team does himself (src/core/tuca-leave.ts): he is born with the web and a
  // computer of his own, an isolated container. One that had none gets one; his computer was never the Mac.
  `
  UPDATE agents SET web = 1 WHERE kind = 'tuca';
  UPDATE agents SET computer = 1, computer_kind = 'linux' WHERE kind = 'tuca' AND computer = 0;
  `,
  // A closed channel's people (src/shared/types.ts `closed`): who reads it, and since when. The one there the
  // longest takes it over when whoever looks after it is removed.
  `
  CREATE TABLE IF NOT EXISTS conversation_people (
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (conversation_id, person_id)
  );
  CREATE INDEX IF NOT EXISTS conversation_people_by_person ON conversation_people (person_id);
  `,
  // The agents' kept sessions (src/core/sessions.ts), so the app starting again goes on with them
  // instead of sending each conversation whole: by agent, conversation and thread, as JSON.
  `
  CREATE TABLE IF NOT EXISTS kept_sessions (
    key TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    used_at INTEGER NOT NULL
  );
  `,
  // Who connected an account of their own to a connector that is each person's (connectors.scope, in COLUMNS):
  // only that they did, and when. Their credentials are secrets under connector:<id>:person:<person>:…, and no
  // address or name of the account is kept here.
  `
  CREATE TABLE IF NOT EXISTS connector_accounts (
    connector_id TEXT NOT NULL REFERENCES connectors(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL,
    connected_at INTEGER NOT NULL,
    PRIMARY KEY (connector_id, person_id)
  );
  `,
  // Where each profile of an agent's browser is signed in (shared/lane.ts): the site, since when and when it
  // was last on it. person_id '' is the team's profile (or the only one, alone); nothing of the session itself
  // is kept here, only that there is one, so a person can see it and sign out of it.
  `
  CREATE TABLE IF NOT EXISTS browser_sites (
    agent_id TEXT NOT NULL,
    person_id TEXT NOT NULL DEFAULT '',
    site TEXT NOT NULL,
    since INTEGER NOT NULL,
    used INTEGER NOT NULL,
    PRIMARY KEY (agent_id, person_id, site)
  );
  `,
  // A webhook routine's calls from outside (src/core/hooks-outside.ts): the last ~50 of each, for the
  // routine to show when, from where and what came of each; and the delivery ids seen in the last
  // 24 h, so a service sending the same one again fires the routine once.
  `
  CREATE TABLE IF NOT EXISTS routine_calls (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    routine_id TEXT NOT NULL,
    at INTEGER NOT NULL,
    result TEXT NOT NULL,
    source TEXT,
    ip TEXT,
    waited INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS routine_calls_by_routine ON routine_calls (routine_id, seq);
  CREATE TABLE IF NOT EXISTS routine_deliveries (
    routine_id TEXT NOT NULL,
    delivery TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (routine_id, delivery)
  );
  `,
  // Each person's id for the usage data (src/core/usage-telemetry.ts): random, made the first time it's
  // needed and made again when the data is turned back on. Nothing else reads it, and no call returns it.
  `
  CREATE TABLE IF NOT EXISTS telemetry_people (
    person_id TEXT PRIMARY KEY,
    telemetry_id TEXT NOT NULL
  );
  `,
  // Accepted webhook events survive a restart until their first reply is recorded.
  `
  CREATE TABLE IF NOT EXISTS routine_inbox (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    routine_id TEXT NOT NULL,
    ask_id TEXT NOT NULL UNIQUE,
    at INTEGER NOT NULL,
    event TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS routine_inbox_order ON routine_inbox (routine_id, seq);
  CREATE TRIGGER IF NOT EXISTS cancel_disabled_inbox AFTER UPDATE OF enabled ON routines
    WHEN NEW.enabled = 0 BEGIN DELETE FROM routine_inbox WHERE routine_id = NEW.id; END;
  `,
  // Mini-apps an agent made in a conversation (src/core/mini-apps.ts): each version's page is a file
  // (apps/<version id>/index.html); here, what it is, the tools it may call, and who keeps it in the sidebar.
  `
  CREATE TABLE IF NOT EXISTS mini_apps (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    title TEXT NOT NULL,
    tools TEXT NOT NULL,
    version INTEGER NOT NULL,
    version_id TEXT NOT NULL,
    created_by TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS mini_app_versions (
    id TEXT PRIMARY KEY,
    app_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    title TEXT NOT NULL,
    tools TEXT NOT NULL,
    message_id TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS mini_app_versions_by_app ON mini_app_versions (app_id, version);
  CREATE TABLE IF NOT EXISTS mini_app_pins (
    person_id TEXT NOT NULL,
    app_id TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (person_id, app_id)
  );
  `,
  // What a mini-app keeps of its own (a list's items, a checklist's ticks), one record per id.
  `
  CREATE TABLE IF NOT EXISTS mini_app_records (
    app_id TEXT NOT NULL,
    id TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_by TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (app_id, id)
  );
  `,
  // The whole of what a step got back (a command's output, a tool's result), masked and clipped. Apart
  // from the message on purpose: a message goes to everyone who reads the conversation, and this goes
  // only to whoever asked for the work and to admins (stepOutput in core/index.ts).
  `
  CREATE TABLE IF NOT EXISTS step_outputs (
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    step_id TEXT NOT NULL,
    text TEXT NOT NULL,
    PRIMARY KEY (message_id, step_id)
  );
  `,
  // A person's decisions in a conversation since a time (personActedSince), without reading every approval there.
  `
  CREATE INDEX IF NOT EXISTS approvals_decided_by_person ON approvals (conversation_id, decided_at) WHERE decided_by IS NOT NULL;
  `,
  // What an agent could write to a person about first, and what became of it (src/core/reach.ts).
  `
  CREATE TABLE IF NOT EXISTS reaches (
    person_id TEXT NOT NULL,
    key TEXT NOT NULL,
    state TEXT NOT NULL,
    conversation_id TEXT,
    message_id TEXT,
    held_at INTEGER,
    at INTEGER NOT NULL,
    PRIMARY KEY (person_id, key)
  );
  CREATE INDEX IF NOT EXISTS reaches_by_message ON reaches (message_id) WHERE message_id IS NOT NULL;
  `,
  // What a message said before it was edited, or says in another version, with all that followed it there: the
  // versions not shown now (swapVersion). Kept out of `messages` on purpose, so nothing that reads a conversation
  // (a prompt, a summary, a search, a screen) can come upon them.
  `
  CREATE TABLE IF NOT EXISTS message_versions (
    message_id TEXT NOT NULL,
    n INTEGER NOT NULL,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    PRIMARY KEY (message_id, n)
  );
  `,
  // Commands the agents left running (src/core/background.ts): kept, so one the app closed on is looked at again.
  // `told`: its agent was called back about it, or needs no calling.
  `
  CREATE TABLE IF NOT EXISTS background (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    state TEXT NOT NULL,
    told INTEGER NOT NULL DEFAULT 0,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS background_open ON background (told, state) WHERE told = 0;
  -- Separate copies of a project the agents opened for a piece of work (src/core/work-copies.ts). A row outlives its
  -- conversation: it is what the copy is put away by.
  CREATE TABLE IF NOT EXISTS work_copies (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  `,
  // Who left without what they wanted, what changed since, and which of them it answers (src/core/stale.ts). Each
  // goes with the message it came from: deleted, or put away with a version, takes it along. `stale_read`: how far
  // each stretch of conversation was read (`stretch`: its thread, or '' for what is outside them).
  `
  CREATE TABLE IF NOT EXISTS waiting (
    id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    agent_id TEXT,
    who TEXT NOT NULL,
    wants TEXT NOT NULL,
    told TEXT NOT NULL,
    said TEXT NOT NULL,
    state TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS waiting_open ON waiting (person_id, at) WHERE state = 'open';
  CREATE INDEX IF NOT EXISTS waiting_by_message ON waiting (message_id);
  CREATE TABLE IF NOT EXISTS changes (
    id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    what TEXT NOT NULL,
    said TEXT NOT NULL,
    matched INTEGER NOT NULL DEFAULT 0,
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS changes_by_message ON changes (message_id);
  CREATE TABLE IF NOT EXISTS change_matches (
    change_id TEXT NOT NULL REFERENCES changes(id) ON DELETE CASCADE,
    waiting_id TEXT NOT NULL REFERENCES waiting(id) ON DELETE CASCADE,
    verdict TEXT NOT NULL,
    missing TEXT NOT NULL,
    state TEXT NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (change_id, waiting_id)
  );
  CREATE INDEX IF NOT EXISTS change_matches_by_waiting ON change_matches (waiting_id);
  CREATE TABLE IF NOT EXISTS stale_read (
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    stretch TEXT NOT NULL,
    until INTEGER NOT NULL,
    PRIMARY KEY (conversation_id, stretch)
  );
  `
]

// Columns checked by name on every start, after MIGRATIONS ([table, column, type]): one a build of
// another branch already added (approvals by rule did) is left as it is instead of failing the start.
// How far each agent goes on its own: a rule per kind of action, its level, the outside-content guard
// (src/shared/actions.ts). Empty: Settings decide, which out of the box is how Tucano always worked.
// An agent's reserves after the first, as kept: each with a model, at most MAX_RESERVES - 1 of them.
const cleanReserves = (list: unknown): Reserve[] =>
  (Array.isArray(list) ? list : [])
    .flatMap((x): Reserve[] => {
      const o = (x ?? {}) as Record<string, unknown>
      return typeof o['modelId'] === 'string' && o['modelId'] ? [{ modelId: o['modelId'], ...(typeof o['accountId'] === 'string' && o['accountId'] ? { accountId: o['accountId'] } : {}) }] : []
    })
    .slice(0, MAX_RESERVES - 1)
const moreReserves = (v: unknown): Reserve[] => {
  try {
    return typeof v === 'string' && v ? cleanReserves(JSON.parse(v)) : []
  } catch {
    return []
  }
}
// A Specialty as kept (JSON); anything that doesn't read as one is none.
const specialtyOf = (v: unknown): Specialty | undefined => {
  try {
    const o = typeof v === 'string' && v ? (JSON.parse(v) as Specialty) : undefined
    return o && typeof o.area === 'string' && Array.isArray(o.topics) && Array.isArray(o.sources) ? o : undefined
  } catch {
    return undefined
  }
}
// The same reserves on the harnesses' usual logins: for a workspace copied to where its accounts aren't.
const RESERVES_NO_ACCOUNT = "CASE WHEN json_valid(more_reserves) THEN (SELECT json_group_array(json_object('modelId', json_extract(value, '$.modelId'))) FROM json_each(more_reserves)) END"

// A computer's id on the servers it is lent to, as versions before node-device.ts kept it: never in a copy.
const NO_NODE_DEVICE = "UPDATE settings SET value = json_remove(value, '$.device') WHERE key = 'node' AND json_valid(value);"

const COLUMNS: [string, string, string][] = [
  ['conversations', 'cleared_at', 'INTEGER'],
  // The line a mini-app shows of itself on cards and the Home ("4 pra fazer"), set by its page.
  ['mini_apps', 'summary', 'TEXT'],
  // A person's own picture, beside their initials: a small square image as a data URL (setMyPicture).
  ['people', 'picture', 'TEXT'],
  ['agents', 'action_rules', "TEXT NOT NULL DEFAULT '{}'"],
  // What the agent studied to be a specialist in (Specialty, as JSON; src/core/specialty.ts).
  ['agents', 'specialty', 'TEXT'],
  ['agents', 'autonomy', 'TEXT'],
  ['agents', 'outside_guard', 'INTEGER'],
  // A phone's push handle (src/core/push.ts), on its device key: {"handle", "tag"} as JSON.
  ['person_keys', 'push', 'TEXT'],
  // A routine on a date ("2026-11-17", once) or on a day of every month (1–31).
  ['routines', 'date', 'TEXT'],
  ['routines', 'month_day', 'INTEGER'],
  ['routines', 'times', 'TEXT'],
  // The agent an agent answers to (src/shared/org.ts); empty: no one.
  ['agents', 'reports_to', 'TEXT'],
  // A sector head's name for its sector and what it solves, in a line (src/shared/org.ts).
  ['agents', 'sector_name', 'TEXT'],
  ['agents', 'sector_does', 'TEXT'],
  // The person's entry point: an agent over the sectors, chosen by hand (src/shared/org.ts).
  ['agents', 'entry', 'INTEGER'],
  // What a person sees of the team (PersonAccess, as JSON; empty: everything), and what an invite grants.
  ['people', 'email', 'TEXT'],
  ['people', 'email_by', 'TEXT'],
  ['people', 'email_at', 'INTEGER'],
  ['invites', 'email', 'TEXT'],
  ['people', 'access', 'TEXT'],
  ['invites', 'access', 'TEXT'],
  // Whom an invite is for, as whoever made it wrote it (its page fills the name in).
  ['invites', 'name', 'TEXT'],
  // A request that answered as far as it goes before stopping on an approval of mine, and how often
  // the one asked was knocked on after leaving no reply at all (src/core/delegations.ts).
  ['delegations', 'parked_told', 'INTEGER NOT NULL DEFAULT 0'],
  ['delegations', 'nudges', 'INTEGER NOT NULL DEFAULT 0'],
  // Of several things asked at once, the one a request is part of, and what it delivers.
  ['delegations', 'subject', 'TEXT'],
  ['delegations', 'piece', 'TEXT'],
  // The approval a request's work stopped on, shown with the request where it was asked from.
  ['delegations', 'approval', 'TEXT'],
  // The thread a request is worked in, when it was asked inside another's in the same channel.
  ['delegations', 'thread_id', 'TEXT'],
  // Off (0): the router doesn't call this agent in on its own, or no one in this conversation (src/core/router.ts chimeIn).
  ['agents', 'proactive', 'INTEGER'],
  ['conversations', 'proactive', 'INTEGER'],
  // What a connector's server says can't be loosened here (META_FLOOR, META_HIGH_RISK in shared/classify.ts):
  // the class a tool can't go below, and that it's high risk. A node says both for the person's computer.
  ['connector_tools', 'cls_floor', 'TEXT'],
  ['connector_tools', 'remote_high_risk', 'INTEGER NOT NULL DEFAULT 0'],
  // A request's title in a few words, made by a cheap model when work on it starts (src/core/titles.ts).
  ['messages', 'title', 'TEXT'],
  // A person's message sent by a harness over MCP (src/core/mcp.ts): the key's name, for the agent to read; the screens don't show it.
  ['messages', 'via', 'TEXT'],
  // The note a job left where it stopped on its brakes (src/core/jobs.ts): the job it carries Continuar for.
  ['messages', 'stop_job', 'TEXT'],
  // When an agent was deleted for good (retireAgent): it stays only as a name for its old messages.
  ['agents', 'deleted_at', 'INTEGER'],
  // A prompt of mine waiting its turn: 'queue' while it waits (src/core/runs.ts, resumeQueued).
  ['messages', 'send_mode', 'TEXT'],
  // An agent's reserves after the first (Agent.moreReserves), as JSON: [{"modelId", "accountId"?}].
  ['agents', 'more_reserves', 'TEXT'],
  // An agent whose replies go one at a time (Agent.oneAtATime): 1; unset, as many as the app runs.
  ['agents', 'one_at_a_time', 'INTEGER'],
  // Where an agent on a server works (Agent.workplace); unset, it picks.
  ['agents', 'workplace', 'TEXT'],
  // What a conversation with the Tuca is about, in a few words: the person has several, one per request.
  ['conversations', 'title', 'TEXT'],
  ['conversations', 'title_manual', 'INTEGER'],
  // What became of an approved call: 'done', 'error' or 'not_run' (src/shared/types.ts).
  ['approvals', 'result', 'TEXT'],
  // What the agent checked before asking, and where it got that from (JSON), shown on the approval (src/core/result-card.ts).
  ['approvals', 'checked', 'TEXT'],
  ['approvals', 'sources', 'TEXT'],
  // The picture a connector wears: a small image as a data URL (src/renderer/src/connector-icon.ts).
  // Empty: the store's mark, or the icon of its kind.
  ['connectors', 'icon', 'TEXT'],
  // A computer lent to this server (src/core/node-link.ts): the hash of the device key it last signed in with
  // (person_keys), and when it was last on a line.
  ['connectors', 'node_key', 'TEXT'],
  ['connectors', 'node_seen', 'INTEGER'],
  // A drawn avatar's finish: 'felt' (plush) or 'glass'; empty: flat (finishOf reads it).
  ['agents', 'avatar_finish', 'TEXT'],
  // A channel's name as it was typed; closed (1): only its people read it; pair (1): a conversation between two
  // people; archived (1): set aside by its last person (src/shared/types.ts Conversation).
  ['conversations', 'label', 'TEXT'],
  ['conversations', 'closed', 'INTEGER'],
  ['conversations', 'pair', 'INTEGER'],
  ['conversations', 'archived', 'INTEGER'],
  // When a closed channel last changed keepers.
  ['conversations', 'kept_at', 'INTEGER'],
  // The kinds of action an agent leaves to whoever asked to approve (JSON; src/shared/actions.ts REQUESTER_KINDS).
  ['agents', 'ask_requester', 'TEXT'],
  // The connectors whose every change waits for an approval for this agent (JSON ids; Agent.askFirst).
  ['agents', 'ask_first', 'TEXT'],
  // Why the one asked couldn't do a request (Delegation.blocked).
  ['delegations', 'blocked', 'TEXT'],
  // Whose a connector's account is: 'team' (one, as always) or 'person' (each person connects their own).
  ['connectors', 'scope', "TEXT NOT NULL DEFAULT 'team'"],
  // The person whose own account an approval's call runs on: theirs alone to see and decide.
  ['approvals', 'account', 'TEXT'],
  // A request an agent hands to itself, in its DM with whoever asked (continue_in_dm): nothing of it goes back (1).
  ['delegations', 'private', 'INTEGER NOT NULL DEFAULT 0'],
  // A request handed on from a reply for several people (requested_by ''): their ids, as JSON.
  ['delegations', 'askers', 'TEXT'],
  // What the person wrote to whoever asked, when the work ended before reading it (Delegation.missed).
  ['delegations', 'missed', 'TEXT'],
  // Custom per-call timeout in seconds (custom connectors only); unset falls back to CALL_TIMEOUT_MS (120 s).
  ['connectors', 'timeout_seconds', 'INTEGER'],
  // When a person changed a message of theirs, and when a thread was set aside (on the message that started it).
  ['messages', 'edited_at', 'INTEGER'],
  ['messages', 'thread_archived_at', 'INTEGER'],
  // Which version of a message is shown, and how many it has (message_versions holds the others); unset: only one.
  ['messages', 'version', 'INTEGER'],
  ['messages', 'versions', 'INTEGER'],
  // An agent whose skill proposals apply on their own (Agent.skillsAuto): 1; unset, each waits for a yes.
  ['agents', 'skills_auto', 'INTEGER']
]

// A version of a message put away (message_versions): what the message itself said, and the rows of what followed it.
type VersionBody = { own: Row; messages: Row[]; outputs: Row[]; questions: Row[]; delegations: Row[]; memories: Row[]; summary: Row; threadSummary?: Row[string] }
// What a message holds that is one version's: its words, and what was made from them and from its thread.
const OWN_TO_VERSION = ['text', 'title', 'thread_summary', 'thread_archived_at'] as const
// A reply put away while it still worked, waited for a yes or was to try again stops there: nothing goes on in a
// version no one sees, and if it comes back it says it stopped.
const atRest = (r: Row, at: number): Row => {
  const run = r['run'] ? (JSON.parse(str(r['run'])) as Run) : undefined
  if (!run || (!['working', 'waiting_approval'].includes(run.status) && !run.retryAt)) return { ...r, send_mode: null }
  const { retryAt: _r, ...rest } = run
  const steps = run.steps.filter((s) => !(s.status === 'running' && s.work === 'think')).map((s) => (s.status === 'running' ? { ...s, status: 'error' as const } : s))
  return { ...r, send_mode: null, run: JSON.stringify({ ...rest, steps, status: run.status === 'failed' ? 'failed' : 'stopped', endedAt: run.endedAt ?? at } satisfies Run) }
}

// When a message was last said, in SQL: a reply when it ended (saidAt), and again when a message was edited.
const SAID = "MAX(COALESCE(json_extract(run, '$.endedAt'), at), COALESCE(edited_at, 0))"
// Said long after it was written: a reply that worked, or waited for a yes, for more than ten minutes, or a message
// edited later. Every other one is found by when it was written, so the index of these holds only the exceptions,
// and a reply being written, saved at every step, isn't in it.
const LATE_MS = 10 * 60_000
const SAID_LATE = `${SAID} > at + ${LATE_MS}`
const WAITS_ANSWER = "json_extract(run, '$.status') = 'waiting_input'"

// What a file that ran every migration has, read once per process from the list run on an empty
// database in memory (a few ms): each table and index with the statement SQLite keeps for it. SQLite
// rewrites a table's statement on each ADD COLUMN, so a table made from it comes with the columns later
// migrations added, and one a later migration dropped or renamed isn't there to come back.
type Shape = { tables: Map<string, string>; columns: Map<string, { name: string; type: string; notnull: number; dflt_value: string | null }[]>; indexes: Map<string, string> }
let freshShape: Shape | undefined
export function freshSchema(): Shape {
  if (freshShape) return freshShape
  const mem = new DatabaseSync(':memory:')
  try {
    for (const sql of MIGRATIONS) mem.exec(sql)
    // Additive indexes are installed by the schema reconciliation pass on new and existing files.
    mem.exec(`
      CREATE INDEX IF NOT EXISTS messages_recent_threads ON messages (conversation_id, at DESC, thread_id) WHERE thread_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS messages_routine_asks ON messages (author_id) WHERE author_kind = 'routine';
      CREATE INDEX IF NOT EXISTS approvals_report_time ON approvals (created_at);
      CREATE INDEX IF NOT EXISTS receipts_report_work ON receipts (at) WHERE work IS NOT NULL;
    `)
    for (const [table, column, type] of COLUMNS)
      if (!(mem.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column)) mem.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
    mem.exec('CREATE UNIQUE INDEX IF NOT EXISTS people_email ON people(email COLLATE NOCASE) WHERE removed_at IS NULL')
    // SQLite uses these two only for a query that repeats their condition as it is written here. A file keeps an index
    // by its name: one whose expression changes needs a new name, or files that have it stay on the old one.
    mem.exec(`
      CREATE INDEX IF NOT EXISTS messages_said_late ON messages (conversation_id, ${SAID}) WHERE ${SAID_LATE};
      CREATE INDEX IF NOT EXISTS messages_waiting ON messages (conversation_id) WHERE ${WAITS_ANSWER};
    `)
    const rows = mem.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all() as { type: string; name: string; sql: string }[]
    const tables = new Map(rows.filter((r) => r.type === 'table').map((r) => [r.name, r.sql]))
    freshShape = {
      tables,
      columns: new Map([...tables.keys()].map((t) => [t, mem.prepare(`PRAGMA table_info(${t})`).all() as { name: string; type: string; notnull: number; dflt_value: string | null }[]])),
      indexes: new Map(rows.filter((r) => r.type === 'index').map((r) => [r.name, r.sql]))
    }
    return freshShape
  } finally {
    mem.close()
  }
}

type Row = Record<string, unknown>

// A stored access back to its shape; anything unreadable is "everything".
function parseAccess(v: unknown): PersonAccess | undefined {
  if (typeof v !== 'string') return undefined
  try {
    const a = JSON.parse(v) as PersonAccess
    return a?.mode === 'picked' ? { mode: 'picked', sectors: a.sectors ?? [], agents: a.agents ?? [], channels: a.channels ?? [] } : undefined
  } catch { return undefined }
}

// countedTokens, in SQL: cache reads count CACHE_READ_WEIGHT, and more of them than input came apart from it.
const COUNTED = `(CASE WHEN cache_read_tokens > input_tokens THEN input_tokens + cache_read_tokens * ${CACHE_READ_WEIGHT} ELSE input_tokens - cache_read_tokens * ${1 - CACHE_READ_WEIGHT} END) + output_tokens`
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
// A connector's tool without what it takes (input_schema, often kilobytes): a reply lists every connector many times,
// and no list shows the schemas.
const TOOL_COLUMNS = 'name, description, cls, cls_floor, enabled, high_risk, remote_high_risk, is_new'
// A JSON list of ids kept in a column; anything else reads as none.
const idList = (v: unknown): string[] => {
  try {
    const out: unknown = JSON.parse(str(v))
    return Array.isArray(out) ? out.filter((x): x is string => typeof x === 'string' && !!x) : []
  } catch {
    return []
  }
}

// The message search (⌘K) reads only the SEARCH_SCAN_ROWS newest messages of the person's conversations
// (besides core/message-search.ts's window of days). Older ones don't show, and the screen doesn't say so:
// the price of not holding the core up (with 100,000 messages, reading them all took seconds, for everyone).
export const SEARCH_SCAN_ROWS = 20_000

export const monthStart = (now = new Date()): number => new Date(now.getFullYear(), now.getMonth(), 1).getTime()

// The tests write thousands of small transactions to databases they throw away, and waiting for the
// disk on each one is most of their time on Windows. TUCANO_DB_SYNC=off (vitest.config.ts) skips that
// wait: nothing a test reads depends on surviving a power cut. Nobody else sets it.
export const unsynced = (db: DatabaseSync): void => {
  if (process.env['TUCANO_DB_SYNC'] === 'off') db.exec('PRAGMA synchronous = OFF')
}

// backupAside's thread. As text: a file of its own would have to be found inside the packaged app too.
const COPY_THREAD = `
const { DatabaseSync } = require('node:sqlite')
const { from, to } = require('node:worker_threads').workerData
const db = new DatabaseSync(from, { readOnly: true })
try { db.prepare('VACUUM INTO ?').run(to) } finally { db.close() }
`

// The tests also make a new database hundreds of times a run, and each one ran the whole list of
// migrations: some 60 ms of CPU, most of it in COLUMNS' ALTERs (SQLite checks the whole schema again on
// each), and 1.7 MB written. TUCANO_DB_TEMPLATES (test/helpers/worker-temp.ts) is a folder where the
// first new database of a run leaves a copy, and the ones after it start from that copy. Only a new
// database does: a file that is there migrates as always. The name carries the schema's code, so a
// watched run that changes it makes another. Nobody else sets it.
let schemaHash: string | undefined
const templateFor = (file: string): string | undefined => {
  const dir = process.env['TUCANO_DB_TEMPLATES']
  // A journal left without its database would be read into the copy; SQLite drops it for a new file.
  if (!dir || (file !== ':memory:' && (existsSync(file) || existsSync(`${file}-wal`)))) return undefined
  schemaHash ??= createHash('sha1').update([...MIGRATIONS, JSON.stringify(COLUMNS), String(freshSchema), String(Db.prototype['migrate'])].join('\n')).digest('hex').slice(0, 12)
  return join(dir, `schema-${schemaHash}.db`)
}

// Where the copy for a new database is, or undefined: there is no template yet, or it couldn't be copied
// (Windows locks one that is being replaced), and the migrations run. A database asked for in memory gets a file too.
const copyOf = (template: string, file: string): string | undefined => {
  if (!existsSync(template)) return undefined
  const path = file === ':memory:' ? join(dirname(template), `memory-${randomUUID()}.db`) : file
  try {
    copyFileSync(template, path, constants.COPYFILE_FICLONE)
    return path
  } catch {
    rmSync(path, { force: true })
    return undefined
  }
}

// How an agent's reply ended and how long it took.
export type ReplyOutcome = Pick<Message, 'id' | 'conversationId' | 'at'> & Pick<Run, 'status' | 'endedAt' | 'startedAt'> & { agentId: string; ms?: number }
const num = (v: unknown): number | undefined => (v === null || v === undefined ? undefined : Number(v))
const toOutcome = (r: Row): ReplyOutcome => ({ id: str(r['id']), conversationId: str(r['conversation_id']), agentId: str(r['author_id']), at: Number(r['at']), status: str(r['status']) as Run['status'], ms: num(r['ms']), endedAt: num(r['ended_at']), startedAt: num(r['started_at']) })

export class Db {
  private db: DatabaseSync
  // The file was new: the first run, when the starter team goes in. Not merely
  // "no agents", since someone may have deleted them all.
  created = false

  constructor(private file: string) {
    const template = templateFor(file)
    const copy = template && copyOf(template, file)
    this.db = new DatabaseSync(copy || file)
    this.keepStatements()
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
    // The message search compares without accents or case (SQLite's LIKE ignores case in ASCII only).
    this.db.function('tucano_fold', { deterministic: true }, (t: unknown) => (typeof t === 'string' ? foldText(t) : t) as string | null)
    unsynced(this.db)
    if (copy) {
      // The one thing the migrations make at random: the owner's id. Two databases never share it.
      this.db.exec('UPDATE people SET id = lower(hex(randomblob(16)))')
      this.created = true
    } else {
      try { this.migrate(file) }
      catch (error) { this.db.close(); throw error }
      if (template && this.created) this.leaveTemplate(template)
    }
    // Filter before ordering and paging. A reply belongs to its root even if it arrived after a clear.
    // Keep the view local to this connection: backups and usage still read the complete tables.
    // Look up the cut by primary key so the time index skips old rows. The lower bound for an
    // untouched conversation is below every SQLite integer timestamp.
    this.db.exec(`CREATE TEMP VIEW visible_messages AS
      SELECT m.rowid AS rowid, m.* FROM conversations c INDEXED BY sqlite_autoindex_conversations_1 JOIN main.messages m ON m.conversation_id = c.id
      WHERE m.at > coalesce(c.cleared_at, -1e99)
        AND (c.cleared_at IS NULL OR m.thread_id IS NULL OR EXISTS (
          SELECT 1 FROM main.messages r WHERE r.id = m.thread_id AND r.conversation_id = c.id AND r.at > c.cleared_at
        ))`)
  }

  // Whole or not at all: other test files are looking for it. One that can't be left (Windows refuses to
  // replace a file someone is copying) is only time, not a failure.
  private leaveTemplate(template: string): void {
    if (existsSync(template)) return
    const mine = `${template}.${randomUUID()}`
    try {
      this.backupTo(mine)
      renameSync(mine, template)
    } catch {
      rmSync(mine, { force: true })
    }
  }

  close(): void {
    this.db.close()
  }

  // Each query is compiled once and kept: the same few dozen run many times a turn. node:sqlite
  // resets a statement after every get/all/run, so a kept one holds no lock between uses.
  private keepStatements(): void {
    const prepare = this.db.prepare.bind(this.db)
    const kept = new Map<string, StatementSync>()
    this.db.prepare = (sql, options) => {
      if (options) return prepare(sql, options)
      let stmt = kept.get(sql)
      if (!stmt) kept.set(sql, (stmt = prepare(sql)))
      return stmt
    }
  }

  // A consistent copy of the whole database, while it's in use.
  backupTo(file: string): void {
    this.db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`)
  }

  // The same copy, written by a thread with a connection of its own, so the core goes on answering while it
  // runs. It holds what was saved when it began: what is written meanwhile waits in the WAL for the next one.
  // The file is the thread's until this settles.
  backupAside(file: string): Promise<void> {
    if (this.file === ':memory:') return Promise.resolve().then(() => this.backupTo(file)) // no other connection sees it
    const copy = new Promise<void>((done, fail) => {
      let error: unknown
      const thread = new Worker(COPY_THREAD, { eval: true, workerData: { from: this.file, to: file } })
      thread.once('error', (e) => (error = e))
      thread.once('exit', (code) => (error || code ? fail(error ?? new Error(`the copy's thread ended (${code})`)) : done()))
    })
    this.copying++
    const ended = (): void => {
      this.copying--
      if (!this.scrubLeft || this.copying || !this.db.isOpen) return
      this.scrubLeft = false
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    }
    void copy.then(ended, ended)
    return copy
  }
  private copying = 0
  private scrubLeft = false

  // Snapshot the live DB, then sanitize only the copy. Publish it only after
  // VACUUM removes deleted history from its pages; no engine/browser files copy.
  // The extra Claude Code and Codex logins stay too (their folders, and the Mac's keychain,
  // are the source's): the copy's agents use the usual login.
  // `wikiDir`: the source's wiki folder, which the copy uses too when the wiki comes along.
  duplicateTo(file: string, name: string, parts: WorkspaceParts = ALL_PARTS, wikiDir?: string): void {
    if (existsSync(file)) throw new Error('Workspace destination already exists')
    // Keep the unsanitized snapshot with its source, not in the new workspace.
    // A crash before sanitizing must not leave source memories in the copy.
    const stagingDir = this.file === ':memory:' ? dirname(file) : join(dirname(this.file), 'backups')
    mkdirSync(stagingDir, { recursive: true, mode: 0o700 })
    const staging = join(stagingDir, `.workspace-copy-${randomUUID()}.preparing`)
    let copy: Db | undefined
    try {
      this.backupTo(staging)
      copy = new Db(staging)
      const target = copy
      target.db.exec('PRAGMA secure_delete = ON')
      target.tx(() => {
        target.db.exec(`
          DELETE FROM messages;
          DELETE FROM message_versions;
          DELETE FROM memories;
          DELETE FROM approvals;
          DELETE FROM receipts;
          DELETE FROM artifacts;
          DELETE FROM services;
          DELETE FROM mini_apps;
          DELETE FROM mini_app_versions;
          DELETE FROM mini_app_pins;
          DELETE FROM mini_app_records;
          UPDATE conversations SET summary = NULL, summary_until = NULL, summary_at = NULL, title = NULL;
          DELETE FROM settings WHERE key IN ('quota', 'codexQuota', 'opencodeQuota', 'accountQuotas', 'telegram', 'accounts');
          UPDATE agents SET account = NULL, fallback_account = NULL, more_reserves = ${RESERVES_NO_ACCOUNT};
          DELETE FROM secrets WHERE key LIKE 'telegram:%' OR key LIKE 'whatsapp:%' OR key = 'github:proxy-key' OR key LIKE '%:oauth_verifier';
          DELETE FROM connector_accounts WHERE person_id <> (SELECT id FROM people WHERE role = 'owner');
          UPDATE connectors SET node_key = NULL;
          ${NO_NODE_DEVICE}
          DELETE FROM browser_sites;
          DELETE FROM secrets WHERE key LIKE 'connector:%:person:%' AND key NOT LIKE 'connector:%:person:' || (SELECT id FROM people WHERE role = 'owner') || ':%';
          DELETE FROM person_keys;
          DELETE FROM harness_keys;
          DELETE FROM mcp_creations;
          DELETE FROM removed_keys;
          DELETE FROM invites;
          DELETE FROM read_state;
          DELETE FROM conversations WHERE kind = 'dm' AND owner IS NOT NULL AND owner <> (SELECT id FROM people WHERE role = 'owner');
          DELETE FROM people WHERE role <> 'owner';
          UPDATE agents SET owner = (SELECT id FROM people WHERE role = 'owner');
          UPDATE routines SET owner = (SELECT id FROM people WHERE role = 'owner');
          UPDATE people SET delegate_to = NULL, delegate_until = NULL;
          DELETE FROM routine_watchers;
          DELETE FROM routine_inbox;
          DELETE FROM questions;
          DELETE FROM reaches;
          DELETE FROM waiting;
          DELETE FROM changes;
          DELETE FROM change_matches;
          DELETE FROM stale_read;
          DELETE FROM tuca_leaves;
          DELETE FROM delegations;
          DELETE FROM jobs;
          DELETE FROM tasks;
          DELETE FROM activity;
          DELETE FROM kept_sessions;
          DELETE FROM telemetry_people;
          DELETE FROM meta WHERE key LIKE 'telemetry.%';
          DELETE FROM meta WHERE key LIKE 'accountSession:%' OR key = 'accountInstall' OR key LIKE 'storeSubmission:%';
        `)
        target.keepOnly(parts)
        if (!parts.wiki) target.db.prepare("DELETE FROM settings WHERE key = 'wikiDir'").run() // its own, empty
        else if (wikiDir) target.setSettings({ wikiDir })
        const setup = target.db.prepare("SELECT value FROM settings WHERE key = 'onboarding'").get() as { value: string } | undefined
        const onboarding = setup ? JSON.parse(setup.value) as Settings['onboarding'] : undefined
        // With its agents, a set-up workspace needs no introduction; without, it starts from what came.
        const done = parts.agents && onboarding?.done !== false
        target.setSettings({ workspaceLabel: name, onboarding: done ? { ...onboarding, done: true, workspaceManagerSeen: undefined } : { done: false, ...(parts.general ? { carried: true } : {}) } })
        for (const r of target.routines()) {
          const trigger: Trigger | undefined = r.trigger?.kind === 'webhook' ? { kind: 'webhook', token: randomUUID().replaceAll('-', '') }
            : r.trigger?.kind === 'poll' ? { kind: 'poll', connectorId: r.trigger.connectorId, tool: r.trigger.tool, args: r.trigger.args, everyMinutes: r.trigger.everyMinutes }
            : r.trigger?.kind === 'quiet' ? { kind: 'quiet', minutes: r.trigger.minutes } : undefined
          target.saveRoutine({ ...r, lastAt: undefined, lastMessageId: undefined, trigger, nextAt: r.enabled && !trigger ? nextRun(r.schedule, Date.now()) : undefined })
        }
      })
      target.db.exec('VACUUM; PRAGMA wal_checkpoint(TRUNCATE)')
      target.close()
      copy = undefined
      renameSync(staging, file)
    } finally {
      copy?.close()
      for (const path of [staging, `${staging}-wal`, `${staging}-shm`]) rmSync(path, { force: true })
    }
  }

  // A copy keeps only what was picked to come along; what depends on something left behind goes,
  // or comes without it: agents without connectors have no grants, a skill of agents left behind
  // comes archived (with no agents it would apply to everyone), a routine needs its agent and place.
  private keepOnly(parts: WorkspaceParts): void {
    if (WORKSPACE_PARTS.every((p) => parts[p])) return
    const kept = new Set(['seenVersion', 'theme', 'skin', 'onboarding', ...(parts.general ? GENERAL_SETTINGS : []), ...(parts.context ? ['context'] : []), ...(parts.channels ? ['channelLayout', 'folded', 'navOrder', 'agentOrder', 'sectorOrder'] : [])])
    for (const { key } of this.db.prepare('SELECT key FROM settings').all() as { key: string }[]) if (!kept.has(key)) this.db.prepare('DELETE FROM settings WHERE key = ?').run(key)
    if (!parts.general) this.db.prepare('DELETE FROM secrets WHERE key = ? OR key LIKE ?').run(JEV_KEY, CLASSIFIER_KEYS)
    if (!parts.connectors) {
      this.db.exec('DELETE FROM connectors; UPDATE agents SET grants = \'{}\', auto_approve = \'[]\'')
      this.db.prepare('DELETE FROM secrets WHERE key <> ? AND key NOT LIKE ?').run(JEV_KEY, CLASSIFIER_KEYS) // the connectors' keys and logins, and GitHub's
    }
    if (!parts.agents) this.db.exec("DELETE FROM members; DELETE FROM conversations WHERE kind = 'dm'; DELETE FROM agents")
    if (!parts.channels) this.db.exec("DELETE FROM conversations WHERE kind <> 'dm'")
    if (!parts.skills) this.db.exec('DELETE FROM skill_versions; DELETE FROM skills')
    else if (!parts.agents) this.db.exec("UPDATE skills SET state = 'archived' WHERE agents <> '[]'")
    if (!parts.routines) this.db.exec('DELETE FROM routines')
    const connectors = new Set(this.connectors().map((c) => c.id))
    for (const r of this.routines())
      if (!this.agent(r.agentId) || !this.conversation(r.conversationId) || (r.trigger?.kind === 'poll' && !connectors.has(r.trigger.connectorId))) this.removeRoutine(r.id)
  }

  private migrate(file: string): void {
    const { user_version } = this.db.prepare('PRAGMA user_version').get() as { user_version: number }
    this.created = user_version === 0
    // A count past the list is a file that ran migrations this build no longer has, which a merge that
    // dropped one (or a rollback) leaves behind: the counter is an index into MIGRATIONS, so from there
    // every migration added later is skipped, silently, and the app starts without the tables its code
    // reads. Say it, then make what the list declares, below.
    if (user_version > MIGRATIONS.length) console.error(`[db] the file is at schema ${user_version}; this build has ${MIGRATIONS.length} migrations`)
    // A copy from before the update, among the daily ones (and pruned with them).
    if (user_version > 0 && user_version < MIGRATIONS.length && file !== ':memory:') {
      const backups = join(dirname(file), 'backups')
      mkdirSync(backups, { recursive: true })
      this.backupTo(join(backups, `tucano-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}-schema-${user_version}.db`))
    }
    for (let v = user_version; v < MIGRATIONS.length; v++) {
      this.tx(() => {
        this.db.exec(MIGRATIONS[v]!)
        this.db.exec(`PRAGMA user_version = ${v + 1}`)
      })
    }
    // What a skipped migration makes, made anyway, as a file that ran the whole list has it: the table
    // (every read of a missing one fails, at the first reply rather than at the start), the column a later
    // migration added to a table that is here, and the index. One that can't be made is said, not thrown:
    // the file opened before this pass, and a missing index costs a scan, not a failure.
    const shape = freshSchema()
    const columnsOf = (table: string): string[] => (this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name)
    const make = (what: string, sql: string): void => {
      try {
        this.db.exec(sql)
      } catch (e) {
        console.error(`[db] couldn't make ${what}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    for (const [table, sql] of shape.tables) if (!columnsOf(table).length) make(`table ${table}`, sql)
    for (const [table, column, type] of COLUMNS) {
      if (!columnsOf(table).includes(column)) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
    }
    for (const [table, columns] of shape.columns) {
      const has = columnsOf(table)
      for (const c of columns)
        if (has.length && !has.includes(c.name))
          make(`column ${table}.${c.name}`, `ALTER TABLE ${table} ADD COLUMN ${c.name} ${c.type}${c.notnull ? ' NOT NULL' : ''}${c.dflt_value !== null ? ` DEFAULT ${c.dflt_value}` : ''}`)
    }
    for (const [name, sql] of shape.indexes) {
      if (!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = ?").get(name)) make(`index ${name}`, sql)
    }
    // A monthly limit too large to read back as a number (written before limits were checked, by
    // someone meaning "no limit") makes every read of the agents fail, and the workspace doesn't
    // open. It becomes what was meant: 0, no limit.
    this.db.exec(`UPDATE agents SET limit_tokens = 0 WHERE typeof(limit_tokens) NOT IN ('integer', 'real') OR limit_tokens < 0 OR limit_tokens > ${MAX_MONTHLY_LIMIT}`)
  }

  // Nested calls join the outer transaction.
  tx<T>(fn: () => T): T {
    if (this.db.isTransaction) return fn()
    this.db.exec('BEGIN')
    try {
      const r = fn()
      this.db.exec('COMMIT')
      return r
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  // One long answer (a person's opening) asks the same few things for each of its rows: whose a conversation is,
  // who decides for an agent, which agents this person sees. Inside `reading`, what is asked through `once` is
  // worked out the first time and kept until `fn` ends. `fn` runs in one go and only reads, so nothing changes
  // under it, and nothing is kept from one answer to the next. Nested calls join the outer one.
  private kept: Map<string, unknown> | undefined
  reading<T>(fn: () => T): T {
    if (this.kept) return fn()
    this.kept = new Map()
    try {
      return fn()
    } finally {
      this.kept = undefined
    }
  }

  // Kept inside `reading`; anywhere else, worked out each time.
  once<T>(key: string, answer: () => T): T {
    if (!this.kept) return answer()
    if (!this.kept.has(key)) this.kept.set(key, answer())
    return this.kept.get(key) as T
  }

  // A backup from another computer just became this database (restore.ts). What only worked there
  // goes: its secrets (sealed with that computer's key), its devices and invites, its extra logins,
  // the agents' use of that computer (its desktop, apps and folders), and routines run there until
  // someone turns them on here. What this server had of its own stays, from `previous` (its
  // database before the swap): the owner's devices (so whoever restored stays signed in), the
  // secrets, the harnesses picked and Telegram. Returns how many routines were turned off.
  adoptRestore(id: string, previous?: string): number {
    // A crash after COMMIT but before retiring finish.json must not repeat adoption.
    if (this.meta('restoreId') === id) return Number(this.meta('restoredRoutines'))
    this.ownerCache = ''
    if (previous) this.db.prepare('ATTACH DATABASE ? AS old').run(previous)
    try {
      return this.tx(() => {
        const routines = Number((this.db.prepare('SELECT count(*) AS n FROM routines WHERE enabled = 1').get() as Row)['n'] ?? 0)
        this.db.exec(`
          DELETE FROM secrets;
          DELETE FROM connector_accounts;
          DELETE FROM browser_sites;
          DELETE FROM person_keys;
          DELETE FROM harness_keys;
          DELETE FROM mcp_creations;
          DELETE FROM removed_keys;
          DELETE FROM invites;
          DELETE FROM settings WHERE key IN ('quota', 'codexQuota', 'opencodeQuota', 'accountQuotas', 'telegram', 'accounts', 'wikiDir', 'harnesses');
          ${NO_NODE_DEVICE}
          UPDATE agents SET account = NULL, fallback_account = NULL, more_reserves = ${RESERVES_NO_ACCOUNT}, apps = '[]', folders = '[]', computer = CASE WHEN computer_kind = 'mac' THEN 0 ELSE computer END;
          UPDATE routines SET enabled = 0;
          DELETE FROM telemetry_people;
          DELETE FROM meta WHERE key LIKE 'telemetry.%';
          DELETE FROM meta WHERE key LIKE 'accountSession:%' OR key = 'accountInstall' OR key LIKE 'storeSubmission:%';
        `)
        if (previous) {
          const owner = this.ownerId()
          const was = (sql: string): void => {
            try {
              this.db.exec(sql)
            } catch (e) {
              console.warn('[restore] kept less of the server:', e instanceof Error ? e.message : e)
            }
          }
          was('INSERT OR REPLACE INTO secrets (key, value) SELECT key, value FROM old.secrets')
          this.db
            .prepare("INSERT OR IGNORE INTO person_keys (hash, person_id, label, created_at, last_seen) SELECT hash, ?, label, created_at, last_seen FROM old.person_keys WHERE person_id = (SELECT id FROM old.people WHERE role = 'owner')")
            .run(owner)
          // The owner's harnesses keep working, as their devices do (a server from before had none).
          try {
            this.db.prepare("INSERT OR IGNORE INTO harness_keys (hash, person_id, name, level, created_at, last_seen) SELECT hash, ?, name, level, created_at, last_seen FROM old.harness_keys WHERE person_id = (SELECT id FROM old.people WHERE role = 'owner')").run(owner)
          } catch (e) {
            console.warn('[restore] kept no harness keys:', e instanceof Error ? e.message : e)
          }
          was("INSERT OR REPLACE INTO settings (key, value) SELECT key, value FROM old.settings WHERE key IN ('harnesses', 'telegram')")
        }
        this.setMeta('restoreId', id)
        this.setMeta('restoredAt', String(Date.now()))
        this.setMeta('restoredRoutines', String(routines))
        return routines
      })
    } finally {
      if (previous) this.db.exec('DETACH DATABASE old')
    }
  }

  // ---------- the core's own notes ----------

  meta(key: string): string | undefined {
    const r = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as Row | undefined
    return r ? str(r['value']) : undefined
  }

  setMeta(key: string, value: string): void {
    this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value)
  }

  // ---------- usage data ----------

  // This person's id for the usage data, made the first time: random, never derived from anything of theirs.
  telemetryId(personId: string): string {
    this.db.prepare('INSERT OR IGNORE INTO telemetry_people (person_id, telemetry_id) VALUES (?, ?)').run(personId, randomUUID())
    return str((this.db.prepare('SELECT telemetry_id FROM telemetry_people WHERE person_id = ?').get(personId) as Row)['telemetry_id'])
  }

  resetTelemetryIds(): void {
    this.db.exec('DELETE FROM telemetry_people')
  }

  // ---------- settings ----------

  getSettings(defaults: Omit<Settings, 'engines'>): Omit<Settings, 'engines'> {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
    const stored = Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value) as unknown]))
    return { ...defaults, ...stored }
  }

  // A setting gone, back to its default (setSettings skips what is undefined).
  deleteSetting(key: keyof Omit<Settings, 'engines'>): void {
    this.db.prepare('DELETE FROM settings WHERE key = ?').run(key)
  }

  setSettings(patch: Partial<Omit<Settings, 'engines'>>): void {
    const stmt = this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
    this.tx(() => {
      for (const [k, v] of Object.entries(patch)) if (v !== undefined) stmt.run(k, JSON.stringify(v))
    })
  }

  // ---------- agents ----------

  // What the store's agents still wait for (Agent.awaits), by agent. Among the core's own notes and
  // not on the agents' rows: it is the core's to keep, no column was needed for it, and a team file
  // (which is written from the rows) never carries it.
  awaited(): Record<string, AwaitedAccess[]> {
    let kept: unknown
    try {
      kept = JSON.parse(this.meta(AWAITED) ?? '{}')
    } catch {
      return {}
    }
    const out: Record<string, AwaitedAccess[]> = {}
    for (const [id, list] of Object.entries(kept && typeof kept === 'object' ? kept : {})) {
      const needs = (Array.isArray(list) ? list : []).flatMap((n: unknown): AwaitedAccess[] => {
        const o = (n ?? {}) as Record<string, unknown>
        return typeof o['service'] === 'string' && (o['level'] === 'read' || o['level'] === 'read_write') ? [{ service: o['service'], level: o['level'] }] : []
      })
      if (needs.length) out[id] = needs
    }
    return out
  }

  // An agent's, as they are now; none left: it waits for nothing.
  setAwaited(agentId: string, needs: AwaitedAccess[]): void {
    const { [agentId]: _was, ...others } = this.awaited()
    this.setMeta(AWAITED, JSON.stringify(needs.length ? { ...others, [agentId]: needs } : others))
  }

  private toAgent(r: Row, awaited = this.awaited()): Agent {
    const id = str(r['id'])
    const sum = (): number => this.usedThisMonth(id)
    let used: number | undefined
    return {
      id,
      name: str(r['name']),
      handle: str(r['handle']),
      role: str(r['role']),
      color: str(r['color']) as AgentColor,
      instructions: str(r['instructions']),
      modelId: str(r['model']),
      ...(str(r['account']) ? { accountId: str(r['account']) } : {}),
      ...(str(r['fallback_model']) ? { fallbackModelId: str(r['fallback_model']) } : {}),
      ...(str(r['fallback_account']) ? { fallbackAccountId: str(r['fallback_account']) } : {}),
      ...(str(r['fallback_model']) && moreReserves(r['more_reserves']).length ? { moreReserves: moreReserves(r['more_reserves']) } : {}),
      effort: str(r['effort']) as Effort,
      limit: Number(r['limit_tokens']),
      maxRoutines: routineCap(Number(r['max_routines'])),
      // Added up the first time someone looks at it (the window, the phones), not at every read: it goes through the
      // agent's receipts of the month, and a reply reads the whole team many times only for names and grants.
      // What stops an agent at its limit asks usedThisMonth itself.
      get used() {
        return (used ??= sum())
      },
      grants: JSON.parse(str(r['grants']) || '{}') as Agent['grants'],
      memory: (str(r['memory_mode']) || 'auto') as MemoryMode,
      computer: r['computer'] === 1,
      computerKind: str(r['computer_kind']) === 'mac' ? 'mac' : 'linux',
      web: r['web'] !== 0,
      browser: r['browser'] === 1,
      apps: JSON.parse(str(r['apps']) || '[]') as AgentApp[],
      ...(r['custom_color'] ? { customColor: str(r['custom_color']) } : {}),
      ...(r['picture'] ? { picture: str(r['picture']) } : {}),
      ...(r['avatar'] ? { avatar: JSON.parse(str(r['avatar'])) as Agent['avatar'] } : {}),
      ...(r['avatar'] && finishOf(r['avatar_finish']) ? { avatarFinish: finishOf(r['avatar_finish']) } : {}),
      ...(r['wiki'] === 'none' || r['wiki'] === 'read' ? { wiki: r['wiki'] } : {}),
      autoApprove: (JSON.parse(str(r['auto_approve']) || '[]') as string[]).map(toolKey),
      ...(r['ask_first'] && (JSON.parse(str(r['ask_first'])) as string[]).length ? { askFirst: JSON.parse(str(r['ask_first'])) as string[] } : {}),
      ...(r['ask_requester'] && cleanAskRequester(JSON.parse(str(r['ask_requester']))).length ? { askRequester: cleanAskRequester(JSON.parse(str(r['ask_requester']))) } : {}),
      ...(str(r['action_rules']) && str(r['action_rules']) !== '{}' ? { actionRules: cleanRules(JSON.parse(str(r['action_rules']))) } : {}),
      ...(isAutonomy(r['autonomy']) ? { autonomy: r['autonomy'] } : {}),
      ...(r['outside_guard'] === 0 || r['outside_guard'] === 1 ? { outsideGuard: r['outside_guard'] === 1 } : {}),
      folders: JSON.parse(str(r['folders']) || '[]') as LentFolder[],
      archived: r['archived'] === 1,
      ...(r['deleted_at'] ? { deleted: true as const } : {}),
      ...(str(r['kind']) === 'tuca' ? { kind: 'tuca' as const } : {}),
      // One with no owner (put there by another tool, after the people came) is the Tucano owner's.
      owner: r['owner'] ? str(r['owner']) : this.ownerId(),
      ...(r['reports_to'] ? { reportsTo: str(r['reports_to']) } : {}),
      ...(r['sector_name'] ? { sectorName: str(r['sector_name']) } : {}),
      ...(r['sector_does'] ? { sectorDoes: str(r['sector_does']) } : {}),
      ...(r['entry'] ? { entry: true as const } : {}),
      ...(r['proactive'] === 0 ? { proactive: false } : {}),
      ...(r['one_at_a_time'] === 1 ? { oneAtATime: true as const } : {}),
      ...(isWorkplace(r['workplace']) ? { workplace: r['workplace'] } : {}),
      ...(r['skills_auto'] === 1 ? { skillsAuto: true as const } : {}),
      ...(awaited[str(r['id'])] ? { awaits: awaited[str(r['id'])] } : {}),
      ...(() => {
        const sp = specialtyOf(r['specialty'])
        return sp ? { specialty: sp } : {}
      })()
    }
  }

  agents(): Agent[] {
    const awaited = this.awaited()
    return (this.db.prepare('SELECT * FROM agents ORDER BY created_at').all() as Row[]).map((r) => this.toAgent(r, awaited))
  }

  // Only what says who sees which agent (src/shared/access.ts), without their settings or this month's receipts:
  // it is asked at every event, for everyone connected.
  agentTree(): Pick<Agent, 'id' | 'reportsTo' | 'archived' | 'kind' | 'entry'>[] {
    return (this.db.prepare('SELECT id, reports_to, archived, kind, entry FROM agents ORDER BY created_at').all() as Row[]).map((r) => ({
      id: str(r['id']),
      archived: r['archived'] === 1,
      ...(str(r['kind']) === 'tuca' ? { kind: 'tuca' as const } : {}),
      ...(r['reports_to'] ? { reportsTo: str(r['reports_to']) } : {}),
      ...(r['entry'] ? { entry: true as const } : {})
    }))
  }

  agent(id: string): Agent | undefined {
    const r = this.db.prepare('SELECT * FROM agents WHERE id = ?').get(id) as Row | undefined
    return r && this.toAgent(r)
  }

  // Only whose an agent is, as toAgent reads it.
  agentOwnerId(id: string): string | undefined {
    const r = this.db.prepare('SELECT owner FROM agents WHERE id = ?').get(id) as Row | undefined
    return r && (r['owner'] ? str(r['owner']) : this.ownerId())
  }

  // Who an agent belongs to (its approvals are theirs).
  setAgentOwner(id: string, personId: string): void {
    this.db.prepare('UPDATE agents SET owner = ? WHERE id = ?').run(personId, id)
  }

  saveAgent(a: Agent): void {
    this.db
      .prepare(
        `INSERT INTO agents (id, name, handle, role, color, instructions, model, fallback_model, fallback_account, account, effort, limit_tokens, max_routines, grants, memory_mode, computer, computer_kind, web, browser, apps, auto_approve, action_rules, autonomy, outside_guard, archived, kind, custom_color, picture, avatar, wiki, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, handle = excluded.handle, role = excluded.role,
           color = excluded.color, instructions = excluded.instructions, model = excluded.model, fallback_model = excluded.fallback_model, fallback_account = excluded.fallback_account, account = excluded.account, effort = excluded.effort,
           limit_tokens = excluded.limit_tokens, max_routines = excluded.max_routines, grants = excluded.grants, memory_mode = excluded.memory_mode,
           computer = excluded.computer, computer_kind = excluded.computer_kind, web = excluded.web, browser = excluded.browser, apps = excluded.apps, auto_approve = excluded.auto_approve, action_rules = excluded.action_rules, autonomy = excluded.autonomy, outside_guard = excluded.outside_guard, archived = excluded.archived, kind = COALESCE(excluded.kind, agents.kind), custom_color = excluded.custom_color, picture = excluded.picture, avatar = excluded.avatar, wiki = excluded.wiki`
      )
      .run(a.id, a.name, a.handle, a.role, a.color, a.instructions, a.modelId, a.fallbackModelId || null, a.fallbackAccountId || null, a.accountId || null, a.effort, safeLimit(a.limit), routineCap(a.maxRoutines), JSON.stringify(a.grants), a.memory ?? 'auto', a.computer ? 1 : 0, a.computerKind === 'mac' ? 'mac' : 'linux', a.web === false ? 0 : 1, a.browser ? 1 : 0, JSON.stringify(a.apps ?? []), JSON.stringify(a.autoApprove ?? []), JSON.stringify(cleanRules(a.actionRules)), isAutonomy(a.autonomy) ? a.autonomy : null, a.outsideGuard === undefined ? null : a.outsideGuard ? 1 : 0, a.archived ? 1 : 0, a.kind ?? null, a.customColor ?? null, a.picture ?? null, a.avatar ? JSON.stringify(a.avatar) : null, a.wiki ?? null, Date.now())
    // An agent made without one belongs to the Tucano's owner; a save that doesn't say keeps it.
    this.db.prepare('UPDATE agents SET owner = COALESCE(?, owner, (SELECT id FROM people WHERE role = ?)) WHERE id = ?').run(a.owner ?? null, 'owner', a.id)
    this.db.prepare('UPDATE agents SET skills_auto = ? WHERE id = ?').run(a.skillsAuto ? 1 : null, a.id)
    this.db.prepare('UPDATE agents SET workplace = ? WHERE id = ?').run(isWorkplace(a.workplace) ? a.workplace : null, a.id)
    this.db.prepare('UPDATE agents SET ask_first = ? WHERE id = ?').run(a.askFirst?.length ? JSON.stringify([...new Set(a.askFirst)]) : null, a.id)
    this.db.prepare('UPDATE agents SET ask_requester = ? WHERE id = ?').run(cleanAskRequester(a.askRequester).length ? JSON.stringify(cleanAskRequester(a.askRequester)) : null, a.id)
    this.db.prepare('UPDATE agents SET reports_to = ?, sector_name = ?, sector_does = ?, entry = ?, proactive = ?, one_at_a_time = ?, avatar_finish = ?, more_reserves = ? WHERE id = ?').run(a.reportsTo || null, a.sectorName || null, a.sectorDoes || null, a.entry ? 1 : null, a.proactive === false ? 0 : null, a.oneAtATime ? 1 : null, a.avatar && a.avatarFinish && AVATAR_FINISHES.includes(a.avatarFinish) ? a.avatarFinish : null, a.fallbackModelId && a.moreReserves?.length ? JSON.stringify(cleanReserves(a.moreReserves)) : null, a.id)
  }

  // Kept apart from saveAgent: folders change only after the core checks them.
  // What the agent studied to be a specialist in, on its own: saving the agent never touches it.
  setSpecialty(agentId: string, specialty: Specialty | undefined): void {
    this.db.prepare('UPDATE agents SET specialty = ? WHERE id = ?').run(specialty ? JSON.stringify(specialty) : null, agentId)
  }

  setFolders(agentId: string, folders: LentFolder[]): void {
    this.db.prepare('UPDATE agents SET folders = ? WHERE id = ?').run(JSON.stringify(folders), agentId)
  }

  usedThisMonth(agentId: string): number {
    const r = this.db
      .prepare(`SELECT COALESCE(ROUND(SUM(${COUNTED})), 0) AS used FROM receipts WHERE agent_id = ? AND at >= ?`)
      .get(agentId, monthStart()) as { used: number }
    return r.used
  }

  // ---------- conversations ----------

  // `unread` is the given person's (the owner's when left out): their notifications still unread
  // (only those rows are read, not the history).
  conversations(personId = this.ownerId()): Conversation[] {
    const rows = this.db
      .prepare(
        `SELECT c.*, COALESCE(u.n, 0) AS unread, (SELECT MAX(at) FROM visible_messages x WHERE x.conversation_id = c.id) AS last_at FROM conversations c
         LEFT JOIN (SELECT m.conversation_id AS id, COUNT(*) AS n FROM unread x JOIN messages m ON m.id = x.message_id WHERE x.person_id = ? GROUP BY m.conversation_id) u ON u.id = c.id
         ORDER BY c.created_at`
      )
      .all(personId) as Row[]
    const members = this.db.prepare('SELECT conversation_id, agent_id FROM members').all() as { conversation_id: string; agent_id: string }[]
    const people = this.db.prepare('SELECT conversation_id, person_id, joined_at FROM conversation_people ORDER BY joined_at, rowid').all() as { conversation_id: string; person_id: string; joined_at: number }[]
    // Handed out in one pass: with hundreds of conversations, going through everyone's for each one adds up.
    const own = new Map(rows.map((r) => [str(r['id']), { row: r, agents: [] as string[], people: [] as ChannelPerson[] }]))
    for (const m of members) own.get(m.conversation_id)?.agents.push(m.agent_id)
    for (const p of people) own.get(p.conversation_id)?.people.push({ id: p.person_id, since: Number(p.joined_at) })
    return [...own.values()].map((c) => this.toConversation(c.row, c.agents, c.people))
  }

  // A closed channel's people, oldest first.
  channelPeople(conversationId: string): ChannelPerson[] {
    return (this.db.prepare('SELECT person_id, joined_at FROM conversation_people WHERE conversation_id = ? ORDER BY joined_at, rowid').all(conversationId) as Row[]).map((r) => ({ id: str(r['person_id']), since: Number(r['joined_at']) }))
  }

  private toConversation(r: Row, members: string[], people: ChannelPerson[] = []): Conversation {
    return {
      id: str(r['id']),
      kind: str(r['kind']) as Conversation['kind'],
      name: str(r['name']),
      topic: r['topic'] ? str(r['topic']) : undefined,
      members,
      summary: r['summary'] ? str(r['summary']) : undefined,
      ...(r['cleared_at'] != null ? { clearedAt: Number(r['cleared_at']) } : {}),
      summaryUntil: r['summary_until'] ? Number(r['summary_until']) : undefined,
      summaryAt: r['summary_at'] ? Number(r['summary_at']) : undefined,
      ...(r['wiki_capture'] === 0 ? { wikiCapture: false } : {}),
      // A DM is a chat: its answers come right below, whatever it was set to before (its old threads stay).
      ...(r['threads'] === 1 && str(r['kind']) === 'channel' ? { threads: true } : {}),
      ...(r['owner'] ? { owner: str(r['owner']) } : {}),
      ...(r['created_by'] ? { createdBy: str(r['created_by']) } : {}),
      ...(r['proactive'] === 0 ? { proactive: false } : {}),
      ...(r['title'] ? { title: str(r['title']) } : {}),
      ...(r['label'] ? { label: str(r['label']) } : {}),
      ...(r['closed'] === 1 ? { people } : {}),
      ...(r['pair'] === 1 ? { pair: true } : {}),
      ...(r['archived'] === 1 ? { archived: true } : {}),
      ...(r['kept_at'] ? { keptAt: Number(r['kept_at']) } : {}),
      createdAt: Number(r['created_at']),
      ...(r['last_at'] ? { lastAt: Number(r['last_at']) } : {}),
      unread: Number(r['unread'])
    }
  }

  // `until` is the `at` of the last message the summary covers; leave it out to keep it (a hand edit).
  setSummary(conversationId: string, summary: string, until?: number): void {
    if (until === undefined) this.db.prepare('UPDATE conversations SET summary = ?, summary_at = ? WHERE id = ?').run(summary, Date.now(), conversationId)
    else this.db.prepare('UPDATE conversations SET summary = ?, summary_until = max(?, coalesce(cleared_at, 0)), summary_at = ? WHERE id = ?').run(summary, until, Date.now(), conversationId)
  }

  // Just that one: it's read several times a turn, and the full list grows with every DM.
  conversation(id: string, personId = this.ownerId()): Conversation | undefined {
    const r = this.db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM unread x JOIN messages m ON m.id = x.message_id WHERE x.person_id = ? AND m.conversation_id = c.id) AS unread,
           (SELECT MAX(at) FROM visible_messages x WHERE x.conversation_id = c.id) AS last_at
         FROM conversations c WHERE c.id = ?`
      )
      .get(personId, id) as Row | undefined
    if (!r) return undefined
    const members = (this.db.prepare('SELECT agent_id FROM members WHERE conversation_id = ? ORDER BY rowid').all(id) as { agent_id: string }[]).map((m) => m.agent_id)
    return this.toConversation(r, members, r['closed'] === 1 ? this.channelPeople(id) : [])
  }

  // Only whose a conversation is, for checks on every event (no counts, no members): a DM's person, a closed
  // channel's people.
  conversationOwner(id: string): Pick<Conversation, 'id' | 'kind' | 'name' | 'owner' | 'people' | 'pair' | 'archived' | 'createdBy'> | undefined {
    const r = this.db.prepare('SELECT id, kind, name, owner, closed, pair, archived, created_by FROM conversations WHERE id = ?').get(id) as Row | undefined
    return (
      r && {
        id: str(r['id']),
        kind: str(r['kind']) as Conversation['kind'],
        name: str(r['name']),
        ...(r['owner'] ? { owner: str(r['owner']) } : {}),
        ...(r['closed'] === 1 ? { people: this.channelPeople(id) } : {}),
        ...(r['pair'] === 1 ? { pair: true } : {}),
        ...(r['archived'] === 1 ? { archived: true } : {}),
        ...(r['created_by'] ? { createdBy: str(r['created_by']) } : {})
      }
    )
  }

  // Where and when a message was said, without reading the message.
  messageMoment(id: string): Pick<Message, 'conversationId' | 'at'> | undefined {
    const r = this.db.prepare('SELECT conversation_id, at FROM messages WHERE id = ?').get(id) as Row | undefined
    return r && { conversationId: str(r['conversation_id']), at: Number(r['at']) }
  }

  // The conversation a message is in, without reading the message.
  messageConversation(id: string): string | undefined {
    const r = this.db.prepare('SELECT conversation_id FROM messages WHERE id = ?').get(id) as Row | undefined
    return r && str(r['conversation_id'])
  }

  // The same, with when it was said: all that decides who reads it. Asked at every piece of a reply as it streams,
  // when reading the message itself would parse each of its steps so far.
  messagePlace(id: string): Pick<Message, 'conversationId' | 'at'> | undefined {
    const r = this.db.prepare('SELECT conversation_id, at FROM messages WHERE id = ?').get(id) as Row | undefined
    return r && { conversationId: str(r['conversation_id']), at: Number(r['at']) }
  }

  // A DM without an owner is the Tucano owner's (made before people, or by code that doesn't say).
  createConversation(c: Omit<Conversation, 'unread'>): void {
    this.tx(() => {
      const owner = c.kind === 'dm' ? (c.owner ?? this.ownerId()) : null
      // A channel is whoever made it (the owner when the code doesn't say).
      const by = c.kind === 'channel' ? (c.createdBy ?? this.ownerId()) : null
      const now = Date.now()
      // A closed channel always has whoever looks after it among its people.
      const people = c.kind === 'channel' && c.people ? [...new Set([by!, ...c.people.map((p) => p.id)])] : undefined
      this.db
        .prepare('INSERT INTO conversations (id, kind, name, topic, threads, owner, created_by, label, closed, pair, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(c.id, c.kind, c.name, c.topic ?? null, c.threads ? 1 : null, owner, by, c.label?.trim() || null, people ? 1 : null, people && c.pair ? 1 : null, now)
      for (const m of c.members) this.db.prepare('INSERT INTO members (conversation_id, agent_id) VALUES (?, ?)').run(c.id, m)
      for (const p of people ?? []) this.db.prepare('INSERT INTO conversation_people (conversation_id, person_id, joined_at) VALUES (?, ?, ?)').run(c.id, p, now)
    })
  }

  // Exactly these people in a channel, which closes it (only they read it); none opens it to everyone. Whoever
  // was there keeps their date.
  setChannelPeople(id: string, personIds: string[] | null, now = Date.now()): void {
    this.tx(() => {
      if (!personIds) {
        this.db.prepare('DELETE FROM conversation_people WHERE conversation_id = ?').run(id)
        this.db.prepare('UPDATE conversations SET closed = NULL WHERE id = ?').run(id)
        return
      }
      const want = new Set(personIds)
      for (const p of this.channelPeople(id)) if (!want.has(p.id)) this.db.prepare('DELETE FROM conversation_people WHERE conversation_id = ? AND person_id = ?').run(id, p.id)
      for (const p of want) this.db.prepare('INSERT OR IGNORE INTO conversation_people (conversation_id, person_id, joined_at) VALUES (?, ?, ?)').run(id, p, now)
      this.db.prepare('UPDATE conversations SET closed = 1 WHERE id = ?').run(id)
    })
  }

  // A person stops being told of a conversation's routines (they no longer read it).
  unwatchIn(conversationId: string, personId: string): void {
    this.db.prepare('DELETE FROM routine_watchers WHERE person_id = ? AND routine_id IN (SELECT id FROM routines WHERE conversation_id = ?)').run(personId, conversationId)
  }

  // Who looks after a channel.
  setChannelKeeper(id: string, personId: string, now = Date.now()): void {
    this.db.prepare("UPDATE conversations SET created_by = ?, kept_at = ? WHERE id = ? AND kind = 'channel'").run(personId, now, id)
  }

  // Set aside: out of the lists, with its routines off until it comes back (as they were, then; the caller
  // schedules the ones on, returned here).
  setArchived(id: string, on: boolean): string[] {
    return this.tx(() => {
      this.db.prepare('UPDATE conversations SET archived = ? WHERE id = ?').run(on ? 1 : null, id)
      if (on) {
        this.db.prepare('UPDATE routines SET held = enabled, enabled = 0, next_at = NULL WHERE conversation_id = ? AND held IS NULL').run(id)
        return []
      }
      const back = (this.db.prepare('SELECT id FROM routines WHERE conversation_id = ? AND held = 1').all(id) as Row[]).map((r) => str(r['id']))
      this.db.prepare('UPDATE routines SET enabled = COALESCE(held, enabled), held = NULL WHERE conversation_id = ? AND held IS NOT NULL').run(id)
      return back
    })
  }

  setLabel(id: string, label: string | undefined): void {
    this.db.prepare('UPDATE conversations SET label = ? WHERE id = ?').run(label?.trim() || null, id)
  }

  // The closed channels a person is in, with whether they look after each.
  channelsOf(personId: string): { id: string; keeper: boolean; pair: boolean }[] {
    return (
      this.db.prepare('SELECT c.id, c.created_by, c.pair FROM conversation_people p JOIN conversations c ON c.id = p.conversation_id WHERE p.person_id = ?').all(personId) as Row[]
    ).map((r) => ({ id: str(r['id']), keeper: r['created_by'] === personId, pair: r['pair'] === 1 }))
  }

  // Whether anyone but this person ever wrote in a conversation: what was said there was said to its people.
  othersWrote(conversationId: string, personId: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM messages WHERE conversation_id = ? AND author_kind = 'person' AND author_id IS NOT NULL AND author_id <> ? LIMIT 1").get(conversationId, personId)
  }

  // What a conversation with the Tuca is about; '' takes it away.
  setConversationTitle(id: string, title: string, manual = true): void {
    this.db.prepare('UPDATE conversations SET title = ?, title_manual = ? WHERE id = ?').run(title.trim() || null, Number(manual && !!title.trim()), id)
  }

  manualTitle(id: string): boolean {
    const row = this.db.prepare('SELECT title, title_manual FROM conversations WHERE id = ?').get(id)
    if (!row?.['title']) return false
    if (row['title_manual'] != null) return !!row['title_manual']
    // Older databases only kept the title itself. Check both forms of the automatic suggestion.
    const first = this.firstRequest(id)
    return !first || (row['title'] !== first.title && row['title'] !== shortTitle(first.text))
  }

  // The first thing a person wrote in a conversation, outside any thread: what a conversation with the Tuca is named after.
  firstRequest(conversationId: string): Message | undefined {
    const r = this.db.prepare("SELECT id FROM visible_messages WHERE conversation_id = ? AND author_kind = 'person' AND thread_id IS NULL ORDER BY at, rowid LIMIT 1").get(conversationId) as Row | undefined
    return r ? this.message(str(r['id'])) : undefined
  }

  renameConversation(id: string, name: string): void {
    this.db.prepare('UPDATE conversations SET name = ? WHERE id = ?').run(name, id)
  }

  // Off: the wiki's curator leaves the conversation out. On is the default (stored as null).
  setWikiCapture(id: string, on: boolean): void {
    this.db.prepare('UPDATE conversations SET wiki_capture = ? WHERE id = ?').run(on ? null : 0, id)
  }

  // Off: no agent is called in here on its own. On is the default (stored as null).
  setProactive(id: string, on: boolean): void {
    this.db.prepare('UPDATE conversations SET proactive = ? WHERE id = ?').run(on ? null : 0, id)
  }

  // On: answers go in threads. Off, in the conversation, is the default (stored as null).
  setThreads(id: string, on: boolean): void {
    this.db.prepare('UPDATE conversations SET threads = ? WHERE id = ?').run(on ? 1 : null, id)
  }

  setTopic(id: string, topic: string | undefined): void {
    this.db.prepare('UPDATE conversations SET topic = ? WHERE id = ?').run(topic ?? null, id)
  }

  // Exactly these agents in the conversation.
  setMembers(id: string, agentIds: string[]): void {
    this.tx(() => {
      this.db.prepare('DELETE FROM members WHERE conversation_id = ?').run(id)
      for (const a of new Set(agentIds)) this.db.prepare('INSERT INTO members (conversation_id, agent_id) VALUES (?, ?)').run(id, a)
    })
  }

  clearConversation(id: string, at = Date.now()): string[] {
    return this.tx(() => {
      const removed = this.db.prepare('SELECT id FROM visible_messages WHERE conversation_id = ?').all(id).map((r) => str(r['id']))
      // Equal timestamps belong to the cleared side. A clock change must not reveal an older cut.
      at = Math.max(at, this.conversation(id)?.clearedAt ?? 0, this.lastMessageAt(id))
      this.db.prepare(`UPDATE conversations SET cleared_at = ?, summary = NULL, summary_until = ?, summary_at = NULL,
        title = CASE WHEN ? THEN title END WHERE id = ?`).run(at, at, Number(this.manualTitle(id)), id)
      this.db.prepare('UPDATE messages SET thread_summary = NULL WHERE conversation_id = ? AND thread_summary IS NOT NULL').run(id)
      this.db.prepare('DELETE FROM unread WHERE message_id IN (SELECT id FROM messages WHERE conversation_id = ?)').run(id)
      this.db.prepare("UPDATE questions SET state = 'closed' WHERE conversation_id = ? AND state = 'open'").run(id)
      // A match goes with either source. Keep notes from other conversations.
      this.db.prepare('DELETE FROM waiting WHERE conversation_id = ?').run(id)
      this.db.prepare('DELETE FROM changes WHERE conversation_id = ?').run(id)
      this.db.prepare('DELETE FROM stale_read WHERE conversation_id = ?').run(id)
      this.db.prepare("UPDATE messages SET send_mode = NULL WHERE conversation_id = ? AND send_mode = 'queue'").run(id)
      // A reply waiting for approval has no live controller to record its stop. Retire retries too.
      const pending = this.db.prepare(`SELECT id, run FROM messages WHERE conversation_id = ? AND run IS NOT NULL
        AND (json_extract(run, '$.status') IN ('working', 'waiting_approval') OR json_extract(run, '$.retryAt') IS NOT NULL)`).all(id)
      const finish = this.db.prepare('UPDATE messages SET run = ? WHERE id = ?')
      for (const row of pending) finish.run(str(atRest(row, at)['run']), str(row['id']))
      return removed
    })
  }

  // Its messages and members go with it (foreign keys).
  deleteConversation(id: string): void {
    this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id)
    this.db.prepare('DELETE FROM tuca_leaves WHERE conversation_id = ?').run(id) // what was allowed only there
    this.removeMiniAppsIn(id) // the apps made there (their pages are files: removeMiniAppsIn in mini-apps.ts)
  }

  // What a person let the Tuca do himself (src/core/tuca-leave.ts), oldest first.
  tucaLeaves(person: string): TucaLeave[] {
    return (this.db.prepare('SELECT body FROM tuca_leaves WHERE person = ? ORDER BY at, id').all(person) as Row[]).map((r) => JSON.parse(str(r['body'])) as TucaLeave)
  }

  saveTucaLeave(l: TucaLeave): void {
    this.db.prepare('INSERT INTO tuca_leaves (id, person, conversation_id, body, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET body = excluded.body, conversation_id = excluded.conversation_id').run(l.id, l.person, l.conversationId ?? null, JSON.stringify(l), l.at)
  }

  // Taken back by its own person only: true when there was one to take.
  removeTucaLeave(id: string, person: string): boolean {
    return this.db.prepare('DELETE FROM tuca_leaves WHERE id = ? AND person = ?').run(id, person).changes > 0
  }

  // Whether anything was said there yet, by anyone.
  hasMessages(conversationId: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM messages WHERE conversation_id = ? LIMIT 1').get(conversationId)
  }

  // Whether an agent left any trace of work: a message it wrote, a to-do on someone's board, a memory or note.
  agentUsed(agentId: string): boolean {
    return !!this.db
      .prepare("SELECT 1 WHERE EXISTS (SELECT 1 FROM messages WHERE author_kind = 'agent' AND author_id = ?) OR EXISTS (SELECT 1 FROM tasks WHERE agent_id = ?) OR EXISTS (SELECT 1 FROM memories WHERE agent_id = ? OR scope = ?)")
      .get(agentId, agentId, agentId, agentId)
  }

  // An agent gone for good, with its places in channels: only for one taken back before it did anything
  // (its DMs go first, through deleteConversation).
  deleteAgent(id: string): void {
    this.tx(() => {
      this.db.prepare('DELETE FROM members WHERE agent_id = ?').run(id)
      this.db.prepare('DELETE FROM agents WHERE id = ?').run(id)
    })
  }

  // An agent deleted for good, the way Slack keeps a deactivated person: its row stays as a tombstone
  // (name, color, picture) so the messages and receipts it left still say who wrote them, and
  // everything else goes: its channels, settings, permissions, own memories, routines and services.
  // It stays archived, so every list of the team already leaves it out; its handle is freed.
  retireAgent(id: string): void {
    this.tx(() => {
      // Out of its channels; its DMs keep it, so they still read as the conversation with it.
      this.db.prepare("DELETE FROM members WHERE agent_id = ? AND conversation_id IN (SELECT id FROM conversations WHERE kind = 'channel')").run(id)
      this.db.prepare('UPDATE agents SET reports_to = NULL WHERE reports_to = ?').run(id)
      this.db.prepare('DELETE FROM memories WHERE scope = ?').run(id)
      this.db.prepare('DELETE FROM services WHERE agent_id = ?').run(id)
      this.db.prepare('DELETE FROM browser_sites WHERE agent_id = ?').run(id)
      this.setAwaited(id, []) // and it waits for no connector any more
      // Off the Cofre's keys it was given; the log of what it used stays.
      this.db
        .prepare("UPDATE vault_keys SET agents = (SELECT json_group_array(value) FROM json_each(vault_keys.agents) WHERE value <> ?) WHERE EXISTS (SELECT 1 FROM json_each(vault_keys.agents) WHERE value = ?)")
        .run(id, id)
      this.db
        .prepare("UPDATE vault_logins SET agents = (SELECT json_group_array(value) FROM json_each(vault_logins.agents) WHERE value <> ?) WHERE EXISTS (SELECT 1 FROM json_each(vault_logins.agents) WHERE value = ?)")
        .run(id, id)
      for (const r of this.db.prepare('SELECT id FROM routines WHERE agent_id = ?').all(id) as { id: string }[]) this.removeRoutine(r.id)
      this.db
        .prepare(
          `UPDATE agents SET deleted_at = ?, archived = 1, handle = ?, role = '', instructions = '', grants = '{}', computer = 0, browser = 0, apps = '[]',
             auto_approve = '[]', action_rules = '{}', folders = '[]', reports_to = NULL, sector_name = NULL, sector_does = NULL, entry = NULL, specialty = NULL WHERE id = ?`
        )
        .run(Date.now(), `~${id}`, id)
    })
  }

  // Puts the agent in exactly these channels (DMs are untouched).
  // A closed channel is left as it is unless `closedToo` says this one may change (its keeper's doing): whoever
  // saves an agent doesn't see the closed channels they aren't in, and must not take it out of them.
  setAgentChannels(agentId: string, channelIds: string[], closedToo: (c: Conversation) => boolean = () => false): string[] {
    const changed: string[] = []
    this.tx(() => {
      for (const c of this.conversations()) {
        if (c.kind !== 'channel' || c.pair) continue
        if (c.people && !closedToo(c)) continue
        const has = c.members.includes(agentId)
        const want = channelIds.includes(c.id)
        if (has === want) continue
        if (want) this.db.prepare('INSERT INTO members (conversation_id, agent_id) VALUES (?, ?)').run(c.id, agentId)
        else this.db.prepare('DELETE FROM members WHERE conversation_id = ? AND agent_id = ?').run(c.id, agentId)
        changed.push(c.id)
      }
    })
    return changed
  }

  // ---------- messages ----------

  // Everything here so far is read, for this person (the owner when left out).
  markRead(conversationId: string, personId = this.ownerId()): void {
    this.tx(() => {
      this.db.prepare('DELETE FROM unread WHERE person_id = ? AND message_id IN (SELECT id FROM messages WHERE conversation_id = ?)').run(personId, conversationId)
      this.db
        .prepare('INSERT INTO read_state (person_id, conversation_id, read_at, seen) VALUES (?, ?, ?, 0) ON CONFLICT (person_id, conversation_id) DO UPDATE SET read_at = excluded.read_at')
        .run(personId, conversationId, Date.now())
    })
  }

  // This person's unread notifications, in one conversation or in all of them (the owner's when left out).
  unread(conversationId?: string, personId = this.ownerId()): number {
    const sql = 'SELECT COUNT(*) AS n FROM unread x JOIN messages m ON m.id = x.message_id WHERE x.person_id = ?'
    const row = (conversationId ? this.db.prepare(`${sql} AND m.conversation_id = ?`).get(personId, conversationId) : this.db.prepare(sql).get(personId)) as { n: number }
    return Number(row.n)
  }

  // Whether this person has anything unread where a message is: unread() > 0, without counting. The message itself is
  // asked about first: it was new to them when its reply started, so unless they read it since, that settles it.
  private hasUnread(message: Pick<Message, 'id' | 'conversationId'>, personId: string): boolean {
    const sql = 'SELECT 1 FROM unread x JOIN messages m ON m.id = x.message_id WHERE x.person_id = ? AND m.conversation_id = ?'
    if (this.db.prepare(`${sql} AND x.message_id = ? LIMIT 1`).get(personId, message.conversationId, message.id)) return true
    return !!this.db.prepare(`${sql} LIMIT 1`).get(personId, message.conversationId)
  }

  // Who reads a conversation: a DM's person; a channel's, everyone with access.
  private readers(conversationId: string): string[] {
    const c = this.conversationOwner(conversationId)
    if (!c) return []
    const all = (this.db.prepare('SELECT id FROM people WHERE removed_at IS NULL').all() as Row[]).map((r) => str(r['id']))
    if (c.kind !== 'dm') return c.people ? all.filter((id) => c.people!.some((p) => p.id === id)) : all
    const dm = c.owner ?? this.ownerId()
    return all.includes(dm) ? [dm] : []
  }

  // The message that asked for handed work, or one in the thread it is worked in.
  private inRequest(message: Message): boolean {
    // The asking message is said a moment before its request is saved: it carries the request itself.
    if (message.run?.delegation?.rootId === message.id && message.run.delegation.conversationId === message.conversationId) return true
    // Only a thread a request opened: one asked inside a person's thread leaves that thread theirs.
    return !!this.db.prepare('SELECT 1 FROM delegations WHERE root_id = ? AND conversation_id = ? LIMIT 1').get(message.threadId ?? message.id, message.conversationId)
  }

  // True when this made someone's unread count go up: a new reply, or a running one that finished.
  // A running reply counts once. If it was read while running, its completion is new content, but
  // repeated terminal events and deltas must not count again. The rule is applied for each person
  // who reads the conversation and isn't looking at it. `viewing`: the owner's open conversation
  // (a desktop), or each person's.
  recordActivity(message: Message, viewing: string | null | Map<string, string | null>): boolean {
    // What a person writes is news to the others who read it there (a channel with more people, a
    // conversation between two); never to themself, so alone it counts nothing.
    const writer = message.author.kind === 'person' ? message.author.id : undefined
    if (message.author.kind !== 'agent' && message.author.kind !== 'routine' && !writer) return false
    // Alone there (one person in the Tucano, or a channel only they read): nothing is written, as before people.
    if (writer && !this.readers(message.conversationId).some((p) => p !== writer)) return false
    const phase = message.run?.status ?? 'message'
    if (phase !== 'message' && !['working', 'done', 'failed', 'limit_reached', 'waiting_input', 'waiting_approval'].includes(phase)) return false
    // Work one agent asked of another, where it is done: the request and what is said in its thread are
    // between the two, so nobody's count goes up: a question there is for whoever asked, who brings it to
    // the person where they talk. An approval it waits on is shown where it was asked, and in Aprovações:
    // a mark on the doer too would be one more red dot for the same yes.
    if (this.inRequest(message)) return false
    return this.tx(() => {
      const r = this.db.prepare('INSERT OR IGNORE INTO message_notifications (message_id, phase) VALUES (?, ?)').run(message.id, phase)
      if (Number(r.changes) === 0) return false
      const owner = this.ownerId()
      let more = false
      for (const p of this.readers(message.conversationId)) {
        if (p === writer) continue
        const open = viewing instanceof Map ? viewing.get(p) : p === owner ? viewing : null
        if (open === message.conversationId) continue
        if (phase !== 'working' && phase !== 'message' && this.hasUnread(message, p)) continue
        this.db.prepare('INSERT OR IGNORE INTO unread (person_id, message_id, phase) VALUES (?, ?, ?)').run(p, message.id, phase)
        more = true
      }
      return more
    })
  }

  private toMessage(r: Row): Message {
    const kind = str(r['author_kind'])
    // A row from before people ('me') is the owner's.
    const author: Author =
      kind === 'agent' || kind === 'routine' ? { kind, id: str(r['author_id']) } : kind === 'system' ? { kind: 'system' } : { kind: 'person', id: kind === 'person' && r['author_id'] ? str(r['author_id']) : this.ownerId() }
    return {
      id: str(r['id']),
      conversationId: str(r['conversation_id']),
      author,
      text: str(r['text']),
      at: Number(r['at']),
      run: r['run'] ? (JSON.parse(str(r['run'])) as Run) : undefined,
      routine: r['routine'] ? (JSON.parse(str(r['routine'])) as RoutineRun) : undefined,
      threadId: r['thread_id'] ? str(r['thread_id']) : undefined,
      ...(r['thread_summary'] ? { threadSummary: JSON.parse(str(r['thread_summary'])) as ThreadSummary } : {}),
      ...(r['send_mode'] === 'queue' ? { sendMode: 'queue' as const } : {}),
      ...(r['title'] ? { title: str(r['title']) } : {}),
      ...(r['via'] ? { via: str(r['via']) } : {}),
      ...(r['stop_job'] ? { stop: { job: str(r['stop_job']) } } : {}),
      ...(r['edited_at'] ? { editedAt: Number(r['edited_at']) } : {}),
      ...(r['thread_archived_at'] ? { threadArchivedAt: Number(r['thread_archived_at']) } : {}),
      ...(Number(r['versions'] ?? 1) > 1 ? { version: { n: Number(r['version']), of: Number(r['versions']) } } : {})
    }
  }

  // A request's short title (src/core/titles.ts).
  setMessageTitle(id: string, title: string): void {
    this.db.prepare('UPDATE messages SET title = ? WHERE id = ?').run(title, id)
  }

  messages(): Message[] {
    return (this.db.prepare('SELECT * FROM messages ORDER BY at').all() as Row[]).map((r) => this.toMessage(r))
  }

  reportReplies(since: number, until: number): Message[] {
    const rows = this.db.prepare(`
      SELECT id, conversation_id, author_kind, author_id, at, run FROM messages
      WHERE author_kind = 'agent' AND at >= ? AND at < ? AND run IS NOT NULL AND json_extract(run, '$.reach') IS NULL ORDER BY at
    `).all(since, until)
    return rows.map((r) => this.toMessage(r)).filter((m) => m.run?.status !== 'working')
  }

  reportApprovals(since: number, until: number): Pick<Approval, 'agentId' | 'conversationId' | 'messageId' | 'createdAt' | 'state' | 'connectorName' | 'tool'>[] {
    const rows = this.db.prepare(`
      SELECT agent_id, conversation_id, message_id, created_at, state, connector_name, tool
      FROM approvals WHERE created_at >= ? AND created_at < ? ORDER BY created_at
    `).all(since, until)
    return rows.map((r) => ({
      agentId: str(r['agent_id']), conversationId: str(r['conversation_id']), messageId: str(r['message_id']),
      createdAt: Number(r['created_at']), state: r['state'] as Approval['state'], connectorName: str(r['connector_name']), tool: str(r['tool'])
    }))
  }

  lastSkillChange(skillId: string): number | undefined {
    const at = this.db.prepare('SELECT MAX(at) AS at FROM skill_versions WHERE skill_id = ?').get(skillId)?.['at']
    return at == null ? undefined : Number(at)
  }

  // Agents' replies since a moment, newest first: how each ended and how long it took, without
  // the lines that only say work was handed on (Runner.say), and without parsing their steps (a month of them is read at each look at Execuções).
  agentReplyOutcomes(since: number): ReplyOutcome[] {
    return (this.replyOutcomes().all(since) as Row[]).map(toOutcome)
  }

  // The same, one at a time: whoever has enough stops, and the older ones aren't read.
  *latestReplyOutcomes(since: number): Generator<ReplyOutcome> {
    for (const r of this.replyOutcomes().iterate(since) as Iterable<Row>) yield toOutcome(r)
  }

  private replyOutcomes(): StatementSync {
    return this.db.prepare("SELECT id, conversation_id, author_id, at, json_extract(run, '$.status') AS status, json_extract(run, '$.receipt.ms') AS ms, json_extract(run, '$.endedAt') AS ended_at, json_extract(run, '$.startedAt') AS started_at FROM messages WHERE author_kind = 'agent' AND run IS NOT NULL AND json_extract(run, '$.delegation') IS NULL AND json_extract(run, '$.reach') IS NULL AND at >= ? ORDER BY at DESC, id DESC")
  }

  // When something was last said in a conversation, threads included; 0 when nothing was.
  lastMessageAt(conversationId: string): number {
    const r = this.db.prepare('SELECT MAX(at) AS at FROM messages WHERE conversation_id = ?').get(conversationId) as { at: number | null } | undefined
    return Number(r?.at ?? 0)
  }

  // Whether a person did something in a conversation after `at`: wrote there, or decided an approval
  // asked there (an expired one decides itself, and isn't a person).
  personActedSince(conversationId: string, at: number): boolean {
    return !!this.db
      .prepare("SELECT 1 FROM messages WHERE conversation_id = ? AND at > ? AND author_kind = 'person' UNION ALL SELECT 1 FROM approvals WHERE conversation_id = ? AND decided_at > ? AND decided_by IS NOT NULL LIMIT 1")
      .get(conversationId, at, conversationId, at)
  }

  // Whether a reply in a conversation waits to try again by itself (Runner.waitToRetry).
  // The + keeps SQLite off the indexes by conversation, which read every message there: messages_retry
  // holds only the replies waiting, in the whole Tucano. Every 30 seconds, for each routine that waits for quiet.
  retryingIn(conversationId: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM messages WHERE json_extract(run, '$.retryAt') IS NOT NULL AND +conversation_id = ? LIMIT 1").get(conversationId)
  }

  // The latest question waiting for me, however much was said after it. `threadId`: in that thread; null: outside threads.
  waitingQuestion(conversationId: string, threadId: string | null): Message | undefined {
    // Start with the few waiting questions, even when the view also offers a range by time.
    const where = threadId === null ? '+thread_id IS NULL' : '+thread_id = ?'
    const args = threadId === null ? [conversationId] : [conversationId, threadId]
    const row = this.db.prepare(`SELECT * FROM messages AS q
      WHERE conversation_id = ? AND ${where} AND ${WAITS_ANSWER}
        AND EXISTS (SELECT 1 FROM visible_messages v WHERE v.id = q.id)
      ORDER BY +at DESC, rowid DESC LIMIT 1`).get(...args) as Row | undefined
    return row ? this.toMessage(row) : undefined
  }

  // `threadId`: only that thread's replies; null: only what's outside threads; left out: everything.
  // `before`: only those from before that moment.
  recentMessages(conversationId: string, limit: number, threadId?: string | null, before?: number): Message[] {
    const where = (threadId === undefined ? '' : threadId === null ? ' AND thread_id IS NULL' : ' AND thread_id = ?') + (before === undefined ? '' : ' AND at < ?')
    const args = [conversationId, ...(typeof threadId === 'string' ? [threadId] : []), ...(before === undefined ? [] : [before]), limit]
    const rows = this.db.prepare(`SELECT * FROM visible_messages WHERE conversation_id = ?${where} ORDER BY at DESC LIMIT ?`).all(...args) as Row[]
    return rows.reverse().map((r) => this.toMessage(r))
  }

  // When a person last wrote in a conversation, or in one of its threads (the message it hangs from counts).
  lastWordOfPerson(conversationId: string, threadId?: string): number {
    const r = this.db.prepare(`SELECT MAX(at) AS at FROM visible_messages WHERE conversation_id = ? AND author_kind = 'person'${threadId ? ' AND (thread_id = ? OR id = ?)' : ''}`).get(...[conversationId, ...(threadId ? [threadId, threadId] : [])]) as { at: number | null }
    return r.at ?? 0
  }

  // Every agent's replies of a piece of work (Run.job), since it began. Its first reply may be written down a moment
  // before the work itself is.
  repliesOfJob(job: string, since: number): Message[] {
    return (this.db.prepare("SELECT * FROM messages WHERE author_kind = 'agent' AND at >= ? AND run IS NOT NULL AND json_extract(run, '$.job') = ? ORDER BY at").all(since - 60_000, job) as Row[]).map((r) => this.toMessage(r))
  }

  // A thread's summary, on its first message; leave `until` out to keep it (a hand edit).
  setThreadSummary(rootId: string, text: string, until?: number): void {
    const kept = until ?? this.message(rootId)?.threadSummary?.until ?? 0
    this.db.prepare('UPDATE messages SET thread_summary = ? WHERE id IN (SELECT id FROM visible_messages WHERE id = ?)').run(JSON.stringify({ text, until: kept, at: Date.now() } satisfies ThreadSummary), rootId)
  }

  // The messages of a conversation that carry a thread's summary.
  summarizedThreads(conversationId: string): string[] {
    return (this.db.prepare('SELECT id FROM visible_messages WHERE conversation_id = ? AND thread_summary IS NOT NULL').all(conversationId) as Row[]).map((r) => str(r['id']))
  }

  // The messages that started a thread with replies in it.
  threadRoots(conversationId: string): Set<string> {
    const rows = this.db.prepare('SELECT DISTINCT thread_id FROM visible_messages WHERE conversation_id = ? AND thread_id IS NOT NULL').all(conversationId) as Row[]
    return new Set(rows.map((r) => str(r['thread_id'])))
  }

  // Threads quiet since `before`, active after `since`, with something said after their summary.
  // From the replies (the thread index), then each one's first message: not every message, every minute.
  // Only the replies after `since` are opened: a thread's last one is among them, or the thread is out anyway.
  quietThreads(before: number, since: number): { id: string; conversationId: string; last: number }[] {
    const rows = this.db
      .prepare(
        `SELECT r.id, r.conversation_id, t.last, COALESCE(json_extract(r.thread_summary, '$.until'), 0) AS until
         FROM (SELECT thread_id, MAX(at) AS last FROM messages WHERE thread_id IS NOT NULL AND at > ? AND author_kind != 'system' GROUP BY thread_id) t
         CROSS JOIN messages r ON r.id = t.thread_id
         WHERE r.thread_id IS NULL AND t.last < ? AND t.last > until
           AND EXISTS (SELECT 1 FROM visible_messages v WHERE v.id = r.id) ORDER BY t.last`
      )
      .all(since, before) as Row[]
    return rows.map((r) => ({ id: str(r['id']), conversationId: str(r['conversation_id']), last: Number(r['last']) }))
  }

  // How many replies a thread got after `at`, the system's notes left out. What they say and their steps aren't read.
  repliesAfter(conversationId: string, threadId: string, at: number): number {
    return Number(this.db.prepare("SELECT COUNT(*) AS n FROM visible_messages WHERE conversation_id = ? AND thread_id = ? AND at > ? AND author_kind != 'system'").get(conversationId, threadId, at)?.['n'] ?? 0)
  }

  // The agents' replies, newest first (what ran: src/core/mcp.ts's list_runs). `agentId`: only its; `since`: after then.
  recentReplies(f: { agentId?: string; since?: number; limit: number }): Message[] {
    const where = ["author_kind = 'agent'", 'run IS NOT NULL', ...(f.agentId ? ['author_id = ?'] : []), ...(f.since !== undefined ? ['at > ?'] : [])]
    const args = [...(f.agentId ? [f.agentId] : []), ...(f.since !== undefined ? [f.since] : []), Math.min(Math.max(1, Math.floor(f.limit)), 500)]
    return (this.db.prepare(`SELECT * FROM visible_messages WHERE ${where.join(' AND ')} ORDER BY at DESC LIMIT ?`).all(...args) as Row[]).map((r) => this.toMessage(r))
  }

  // Oldest first.
  messagesAfter(conversationId: string, at: number): Message[] {
    return (this.db.prepare('SELECT * FROM visible_messages WHERE conversation_id = ? AND at > ? ORDER BY at').all(conversationId, at) as Row[]).map((r) => this.toMessage(r))
  }

  // When the `n`th newest message there was written; undefined with fewer.
  nthNewestAt(conversationId: string, n: number): number | undefined {
    const r = this.db.prepare('SELECT at FROM visible_messages WHERE conversation_id = ? ORDER BY at DESC LIMIT 1 OFFSET ?').get(conversationId, n - 1) as { at: number } | undefined
    return r && Number(r.at)
  }

  // The first `n` of those that count, oldest first. What comes after them isn't read.
  firstMessagesAfter(conversationId: string, at: number, n: number, counts: (m: Message) => boolean): Message[] {
    const found: Message[] = []
    for (const r of this.db.prepare('SELECT * FROM visible_messages WHERE conversation_id = ? AND at > ? ORDER BY at').iterate(conversationId, at)) {
      const m = this.toMessage(r as Row)
      if (counts(m) && found.push(m) >= n) break
    }
    return found
  }

  // What was said after `at`: a reply counts from when it ended (saidAt), so one that started before `at` is still
  // here; a message edited since says something new too.
  messagesSaidAfter(conversationId: string, at: number): Message[] {
    // Asked after every reply, so only the conversation's end is opened, however long it is: what was written since a
    // little before `at`, and from earlier only what was said late (messages_said_late, which the + keeps SQLite on).
    const from = at - LATE_MS
    const late = this.db.prepare(`SELECT * FROM visible_messages WHERE conversation_id = ? AND ${SAID_LATE} AND ${SAID} > ? AND +at <= ? ORDER BY +at, rowid`).all(conversationId, at, from) as Row[]
    const rest = this.db.prepare(`SELECT * FROM visible_messages WHERE conversation_id = ? AND at > ? AND ${SAID} > ? ORDER BY at, rowid`).all(conversationId, from, at) as Row[]
    return [...late, ...rest].map((r) => this.toMessage(r))
  }

  // What the window opens with: each conversation's latest `n` messages outside threads, the threads
  // still going wherever they started, and every routine's request with its reply (Routines draws what
  // ran), each with all its replies. `since`: per conversation with older ones left, from when it's whole.
  // `of`: only from these conversations (the ones whoever is opening it reads); left out, from all.
  openingMessages(n: number, of?: string[]): { messages: Message[]; since: Record<string, number> } {
    // Two bounded index walks per conversation. The extra timeline row tells us whether
    // to offer another page. Count recent replies before deduplicating their thread ids.
    const latest = this.db.prepare('SELECT id, at FROM visible_messages WHERE conversation_id = ? AND thread_id IS NULL ORDER BY at DESC LIMIT ?')
    const threads = this.db.prepare('SELECT thread_id FROM visible_messages WHERE conversation_id = ? AND thread_id IS NOT NULL ORDER BY at DESC LIMIT ?')
    const roots = new Set<string>()
    const cut: [string, number][] = []
    const wanted = of && new Set(of)
    const ids = (this.db.prepare('SELECT id FROM conversations').all() as { id: string }[]).map((c) => c.id).filter((id) => !wanted || wanted.has(id))
    for (const id of ids) {
      const page = latest.all(id, n + 1) as { id: string; at: number }[]
      const extra = page.length > n ? page.pop() : undefined
      for (const m of page) roots.add(m.id)
      const at = page.at(-1)?.at
      if (extra && at !== undefined) {
        // Older pages start strictly before this time. Keep the entire millisecond together.
        if (extra.at === at) {
          const tied = this.db.prepare('SELECT id FROM visible_messages WHERE conversation_id = ? AND thread_id IS NULL AND at = ?').all(id, at)
          for (const row of tied) roots.add(str(row['id']))
        }
        if (extra.at < at || this.db.prepare('SELECT 1 FROM visible_messages WHERE conversation_id = ? AND thread_id IS NULL AND at < ? LIMIT 1').get(id, at)) cut.push([id, at])
      }
      for (const r of threads.all(id, n)) roots.add(str(r['thread_id']))
    }
    // The + keeps SQLite on the index of the routines' requests: by conversation it would walk every message there.
    const rows = this.db
      .prepare(
        `WITH asks AS MATERIALIZED (SELECT a.id, a.conversation_id, a.at, x.agent_id FROM visible_messages a LEFT JOIN routines x ON x.id = a.author_id WHERE a.author_kind = 'routine' AND +a.conversation_id IN (SELECT value FROM json_each(?))),
         roots(id) AS (
           SELECT value FROM json_each(?)
           UNION ALL SELECT id FROM asks
           UNION ALL SELECT (SELECT r.id FROM visible_messages r WHERE r.conversation_id = asks.conversation_id AND r.author_kind = 'agent' AND r.at > asks.at AND (asks.agent_id IS NULL OR r.author_id = asks.agent_id) ORDER BY r.at LIMIT 1) FROM asks
         )
         SELECT * FROM visible_messages WHERE id IN (SELECT id FROM roots) OR thread_id IN (SELECT id FROM roots) ORDER BY at, rowid`
      )
      .all(JSON.stringify(ids), JSON.stringify([...roots])) as Row[]
    return { messages: rows.map((r) => this.toMessage(r)), since: Object.fromEntries(cut) }
  }

  // Messages whose text has `q`, without accents or case (%, _ and \ are plain letters), newest first, in these
  // conversations only and since `since`. Only the `scan` newest of them are read: the index on conversation
  // and time picks them without touching the text, and the fold runs on those alone. Who may see each one is
  // checked after (core/message-search.ts).
  searchMessages(q: string, conversationIds: string[], limit: number, since = 0, scan = SEARCH_SCAN_ROWS): Message[] {
    if (!q || !conversationIds.length) return []
    const like = `%${foldText(q).replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    const rows = this.db
      .prepare(
        `SELECT m.* FROM (
           SELECT rowid AS r, at FROM visible_messages WHERE conversation_id IN (SELECT value FROM json_each(?)) AND at > ? ORDER BY at DESC LIMIT ?
         ) AS recent CROSS JOIN messages m ON m.rowid = recent.r
         WHERE tucano_fold(m.text) LIKE ? ESCAPE '\\' ORDER BY recent.at DESC LIMIT ?`
      )
      .all(JSON.stringify(conversationIds), since, scan, like, limit) as Row[]
    return rows.map((r) => this.toMessage(r))
  }

  // Further back, a page at a time: the `n` messages outside threads before `before` (all of them back
  // to `from`, when given), with their replies. `since`: from when it's whole now, 0 once all of it is.
  messagesBefore(conversationId: string, before: number, n: number, from?: number): { messages: Message[]; since: number } {
    const page = (
      from === undefined
        ? this.db.prepare('SELECT id, at FROM visible_messages WHERE conversation_id = ? AND thread_id IS NULL AND at < ? ORDER BY at DESC LIMIT ?').all(conversationId, before, n)
        : this.db.prepare('SELECT id, at FROM visible_messages WHERE conversation_id = ? AND thread_id IS NULL AND at < ? AND at >= ? ORDER BY at DESC').all(conversationId, before, from)
    ) as Row[]
    const oldest = page.length ? Number(page.at(-1)!['at']) : Math.min(before, from ?? before)
    const more = !!this.db.prepare('SELECT 1 FROM visible_messages WHERE conversation_id = ? AND thread_id IS NULL AND at < ? LIMIT 1').get(conversationId, oldest)
    const since = more ? oldest : 0
    if (!page.length) return { messages: [], since }
    const ids = JSON.stringify(page.map((r) => str(r['id'])))
    const rows = this.db
      .prepare('SELECT * FROM visible_messages WHERE conversation_id = ? AND (id IN (SELECT value FROM json_each(?)) OR thread_id IN (SELECT value FROM json_each(?))) ORDER BY at')
      .all(conversationId, ids, ids) as Row[]
    return { messages: rows.map((r) => this.toMessage(r)), since }
  }

  // The connector tools an agent called in its replies since `since`, most used first, as each step
  // names them ("Linear · list_issues"), with how many times.
  toolsUsedBy(agentId: string, since: number, replies = 200): { detail: string; count: number }[] {
    const rows = this.db.prepare("SELECT run FROM messages WHERE author_kind = 'agent' AND author_id = ? AND at > ? AND run IS NOT NULL ORDER BY at DESC LIMIT ?").all(agentId, since, replies) as Row[]
    const counts = new Map<string, number>()
    for (const r of rows) {
      const steps = (JSON.parse(str(r['run'])) as { steps?: { detail?: unknown }[] }).steps ?? []
      for (const s of steps) if (typeof s.detail === 'string' && s.detail.includes(' · ')) counts.set(s.detail, (counts.get(s.detail) ?? 0) + 1)
    }
    return [...counts].map(([detail, count]) => ({ detail, count })).sort((a, b) => b.count - a.count)
  }

  // Where the agent wrote last: while it works, the conversation of its reply.
  lastConversationOf(agentId: string): string | undefined {
    const r = this.db.prepare("SELECT conversation_id FROM messages WHERE author_kind = 'agent' AND author_id = ? ORDER BY at DESC LIMIT 1").get(agentId) as Row | undefined
    return r && str(r['conversation_id'])
  }

  message(id: string): Message | undefined {
    const r = this.db.prepare('SELECT * FROM visible_messages WHERE id = ?').get(id) as Row | undefined
    return r && this.toMessage(r)
  }

  // Usage and receipts account for work even after it leaves the conversation.
  storedMessage(id: string): Message | undefined {
    const r = this.db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as Row | undefined
    return r && this.toMessage(r)
  }

  // A reply moved into a thread after it started (one that handed work on goes under the person's message).
  moveToThread(id: string, threadId: string): void {
    this.db.prepare('UPDATE messages SET thread_id = ? WHERE id = ? AND thread_id IS NULL').run(threadId, id)
  }

  // Messages deleted since the app opened, or put away with a version not shown. A reply that was still running
  // when its message went saves itself once more on its way out, and a note may still be posted in a deleted
  // thread: neither comes back.
  private readonly deletedMessages = new Set<string>()

  wasCleared(id: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM messages WHERE id = ? AND NOT EXISTS (SELECT 1 FROM visible_messages WHERE id = ?)').get(id, id)
  }

  messageDeleted(m: { id: string; threadId?: string }): boolean {
    return this.deletedMessages.has(m.id) || (!!m.threadId && this.deletedMessages.has(m.threadId)) ||
      this.wasCleared(m.id) || (!!m.threadId && this.wasCleared(m.threadId))
  }

  // These messages and what only made sense on them, for good: their unread marks and step outputs (foreign
  // keys), questions, the requests worked in their threads and their files. Returns the files, to delete from
  // disk. What stays is what others count on: receipts, decided approvals, and memories already kept. Their
  // other versions go too, with what followed them there.
  deleteMessages(shown: string[]): { artifacts: { id: string; name: string }[] } {
    const ids = [...shown, ...shown.flatMap((id) => this.messagesAside(id).map((m) => m.id))]
    const these = JSON.stringify(ids)
    const among = 'IN (SELECT value FROM json_each(?))'
    return this.tx(() => {
      this.db.prepare(`DELETE FROM message_versions WHERE message_id ${among}`).run(these)
      for (const id of ids) this.deletedMessages.add(id)
      this.db.prepare(`DELETE FROM messages WHERE id ${among}`).run(these)
      this.db.prepare(`DELETE FROM questions WHERE id ${among}`).run(these)
      this.db.prepare(`DELETE FROM delegations WHERE root_id ${among}`).run(these)
      // A file another message still shows (the Tuca hands on what a colleague made) stays with that one.
      const files = (this.db.prepare(`SELECT id, name FROM artifacts WHERE message_id ${among}`).all(these) as Row[]).map((r) => ({ id: str(r['id']), name: str(r['name']) }))
      const used = this.db.prepare('SELECT 1 FROM messages WHERE run IS NOT NULL AND instr(run, ?) > 0 UNION ALL SELECT 1 FROM message_versions WHERE instr(body, ?) > 0 LIMIT 1')
      const artifacts = files.filter((f) => !used.get(f.id, f.id))
      this.db.prepare(`DELETE FROM artifacts WHERE id ${among}`).run(JSON.stringify(artifacts.map((f) => f.id)))
      return { artifacts }
    })
  }

  // What a person's message says now, and when they changed it. Its short title was made from the old words.
  editMessage(id: string, text: string, at: number): void {
    this.db.prepare('UPDATE messages SET text = ?, edited_at = ?, title = NULL WHERE id = ?').run(text, at, id)
  }

  // Everything the versions of a message that aren't shown hold after it, those of its own answers' too.
  messagesAside(id: string): Message[] {
    const rows = this.db.prepare('SELECT body FROM message_versions WHERE message_id = ? ORDER BY n').all(id) as Row[]
    const held = rows.flatMap((r) => (JSON.parse(str(r['body'])) as VersionBody).messages.map((m) => this.toMessage(m)))
    return [...held, ...held.flatMap((m) => this.messagesAside(m.id))]
  }

  // Shows another version of a message: a new one, with these words, or one it had (`n`). The one shown now is put
  // away whole, with what followed it (`tail`) and what came of that: its questions and requests, its steps'
  // outputs, the memories learned from it (`memories`) and the summaries that covered it. The other's come back.
  // `at`: when this version became the one shown, for what tells a reply its message changed (Message.editedAt).
  swapVersion(id: string, tail: string[], memories: string[], to: { text: string } | { n: number }, at: number): { back: Message[]; memories: Memory[]; startOver: boolean } {
    const among = 'IN (SELECT value FROM json_each(?))'
    const these = JSON.stringify(tail)
    const all = (sql: string, ...args: string[]): Row[] => this.db.prepare(sql).all(...args) as Row[]
    return this.tx(() => {
      const row = this.db.prepare('SELECT * FROM visible_messages WHERE id = ?').get(id) as Row | undefined
      if (!row) throw new Error(`no message ${id}`)
      const kept = 'n' in to ? (this.db.prepare('SELECT body FROM message_versions WHERE message_id = ? AND n = ?').get(id, to.n) as Row | undefined) : undefined
      if ('n' in to && !kept) throw new Error(`no version ${to.n} of ${id}`)
      const now = Number(row['version'] ?? 1)
      const of = Number(row['versions'] ?? 1)
      const conversationId = str(row['conversation_id'])
      const root = row['thread_id'] ? (this.db.prepare('SELECT id, thread_summary FROM messages WHERE id = ?').get(str(row['thread_id'])) as Row | undefined) : undefined
      const conv = this.db.prepare('SELECT summary, summary_until, summary_at, cleared_at FROM conversations WHERE id = ?').get(conversationId) as Row
      const body: VersionBody = {
        own: Object.fromEntries(OWN_TO_VERSION.map((c) => [c, row[c] ?? null])),
        messages: all(`SELECT * FROM messages WHERE id ${among} ORDER BY at, rowid`, these).map((m) => atRest(m, at)),
        outputs: all(`SELECT * FROM step_outputs WHERE message_id ${among}`, these),
        questions: all(`SELECT * FROM questions WHERE id ${among}`, these),
        delegations: all(`SELECT * FROM delegations WHERE root_id ${among}`, these),
        memories: all(`SELECT * FROM memories WHERE id ${among}`, JSON.stringify(memories)),
        summary: { ...conv },
        ...(root ? { threadSummary: root['thread_summary'] ?? null } : {})
      }
      for (const m of tail) this.deletedMessages.add(m)
      this.db.prepare(`DELETE FROM messages WHERE id ${among}`).run(these)
      this.db.prepare(`DELETE FROM questions WHERE id ${among}`).run(these)
      this.db.prepare(`DELETE FROM delegations WHERE root_id ${among}`).run(these)
      this.db.prepare(`DELETE FROM memories WHERE id ${among}`).run(JSON.stringify(memories))
      this.db.prepare('INSERT INTO message_versions (message_id, n, conversation_id, body) VALUES (?, ?, ?, ?)').run(id, now, conversationId, JSON.stringify(body))

      const other = kept ? (JSON.parse(str(kept['body'])) as VersionBody) : undefined
      const own: Row = other?.own ?? { ...Object.fromEntries(OWN_TO_VERSION.map((c) => [c, null])), text: 'text' in to ? to.text : '' }
      this.db
        .prepare(`UPDATE messages SET ${OWN_TO_VERSION.map((c) => `${c} = ?`).join(', ')}, edited_at = ?, version = ?, versions = ? WHERE id = ?`)
        .run(...OWN_TO_VERSION.map((c) => (own[c] ?? null) as SQLInputValue), at, 'n' in to ? to.n : of + 1, 'n' in to ? of : of + 1, id)
      if (other && 'n' in to) {
        for (const m of other.messages) this.deletedMessages.delete(str(m['id']))
        this.putRows('messages', other.messages)
        this.putRows('step_outputs', other.outputs)
        this.putRows('questions', other.questions)
        this.putRows('delegations', other.delegations)
        this.putRows('memories', other.memories)
        // Already seen, or it couldn't be here: coming back isn't news.
        for (const m of other.messages) this.db.prepare('INSERT OR IGNORE INTO message_notifications (message_id, phase) VALUES (?, ?)').run(str(m['id']), this.toMessage(m).run?.status ?? 'message')
        this.db.prepare('DELETE FROM message_versions WHERE message_id = ? AND n = ?').run(id, to.n)
      }
      // A summary that got past this message told of the version that left. The other version's comes back when it
      // goes further than what still holds here; with none, one is made from what is here now (Memories.startOver).
      const until = Number(conv['summary_until'] ?? 0)
      const covered = until >= Number(row['at'])
      const was = other && Number(other.summary['summary_until'] ?? 0) > (covered ? Number(conv['cleared_at'] ?? 0) : until) ? other.summary : undefined
      if (covered || was) {
        this.db.prepare('UPDATE conversations SET summary = ?, summary_until = ?, summary_at = ? WHERE id = ?').run(...['summary', 'summary_until', 'summary_at'].map((k) => (was?.[k] ?? (k === 'summary_until' ? conv['cleared_at'] : null)) as SQLInputValue), conversationId)
      }
      if (root) {
        const ends = (v: unknown): number => (v ? (JSON.parse(str(v)) as ThreadSummary).until : 0)
        const now = ends(root['thread_summary'])
        const told = now >= Number(row['at'])
        const back = other && ends(other.threadSummary) > (told ? 0 : now) ? other.threadSummary : undefined
        if (told || back) this.db.prepare('UPDATE messages SET thread_summary = ? WHERE id = ?').run((back ?? null) as SQLInputValue, str(root['id']))
      }
      return { back: other?.messages.map((m) => this.toMessage(m)) ?? [], memories: other?.memories.map((m) => this.toMemory(m)) ?? [], startOver: covered && !was }
    })
  }

  // Rows as they were read, back where they were. A column a later build dropped is left out.
  private putRows(table: 'messages' | 'step_outputs' | 'questions' | 'delegations' | 'memories', rows: Row[]): void {
    if (!rows.length) return
    const has = new Set((this.db.prepare(`PRAGMA table_info(${table})`).all() as Row[]).map((c) => str(c['name'])))
    for (const r of rows) {
      const cols = Object.keys(r).filter((c) => has.has(c))
      this.db.prepare(`INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => (r[c] ?? null) as SQLInputValue))
    }
  }

  // A thread set aside, or back (null), on the message that started it.
  setThreadArchived(rootId: string, at: number | null): void {
    this.db.prepare('UPDATE messages SET thread_archived_at = ? WHERE id = ? AND thread_id IS NULL').run(at, rootId)
  }

  // The replies in a message's thread.
  threadReplyIds(rootId: string): string[] {
    return (this.db.prepare('SELECT id FROM messages WHERE thread_id = ? ORDER BY at').all(rootId) as Row[]).map((r) => str(r['id']))
  }

  saveMessage(m: Message): void {
    // A stopped reply can still finish its receipt in storage. Only a physical deletion prevents a write.
    if (this.deletedMessages.has(m.id) || (m.threadId && this.deletedMessages.has(m.threadId))) return
    // New messages must also be visible to event listeners when the clock moves back.
    // An old reply finishing its receipt keeps its original timestamp.
    const cut = this.db.prepare('SELECT cleared_at FROM conversations WHERE id = ?').get(m.conversationId)?.['cleared_at']
    if (cut != null && !this.messageConversation(m.id)) {
      // Editing follows timestamp order, including while the clock catches up with the cut.
      m.at = Math.max(m.at, Number(cut) + 1, this.lastMessageAt(m.conversationId) + 1)
    }
    // The timeline and wiki use the finish time. Keep it on the same clock as the reply, without changing its receipt.
    if (cut != null && m.at > Number(cut) && m.run?.endedAt != null && m.run.endedAt < m.at) m.run.endedAt = m.at
    this.db
      .prepare(
        `INSERT INTO messages (id, conversation_id, author_kind, author_id, text, at, run, routine, thread_id, via, stop_job, send_mode) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET text = excluded.text, run = excluded.run, stop_job = excluded.stop_job, send_mode = excluded.send_mode`
      )
      .run(
        m.id,
        m.conversationId,
        m.author.kind,
        'id' in m.author ? m.author.id : null,
        m.text,
        m.at,
        m.run ? JSON.stringify(m.run) : null,
        m.routine ? JSON.stringify(m.routine) : null,
        m.threadId ?? null,
        m.via ?? null,
        m.stop?.job ?? null,
        m.sendMode ?? null
      )
  }

  // My prompts that were still waiting their turn when the app closed, oldest first (runs.ts, `resumeQueued`).
  // Only 'queue': an older build marked a message handed into a running reply 'steer', and that reply
  // answered it already.
  queuedMessages(): Message[] {
    return (this.db.prepare(`SELECT * FROM visible_messages WHERE send_mode = 'queue' ORDER BY at`).all() as Row[]).map((r) => this.toMessage(r))
  }

  // Replies that failed on something that passes, whose time to try again has come (src/core/runs.ts).
  // Found through messages_retry: every minute, without reading every message.
  retriesDue(now: number): Message[] {
    const rows = this.db.prepare("SELECT * FROM visible_messages WHERE run IS NOT NULL AND json_extract(run, '$.status') = 'failed' AND json_extract(run, '$.retryAt') <= ? ORDER BY at").all(now) as Row[]
    return rows.map((r) => this.toMessage(r))
  }

  // The next-steps cards an agent still has open in one place: a conversation's main line, or one thread.
  openStepsOf(agentId: string, conversationId: string, threadId: string | undefined): Message[] {
    const rows = this.db
      .prepare(`SELECT * FROM visible_messages WHERE conversation_id = ? AND thread_id IS ? AND author_kind = 'agent' AND author_id = ? AND run IS NOT NULL AND json_extract(run, '$.status') = 'done' AND json_extract(run, '$.stepsOpen') = 1 ORDER BY at`)
      .all(conversationId, threadId ?? null, agentId) as Row[]
    return rows.map((r) => this.toMessage(r))
  }

  // The replies whose run is in one of these states, oldest first. Found in SQL: the rest of
  // the messages are never parsed.
  messagesWithRun(statuses: Run['status'][]): Message[] {
    if (!statuses.length) return []
    const rows = this.db
      .prepare(`SELECT * FROM visible_messages WHERE run IS NOT NULL AND json_extract(run, '$.status') IN (${statuses.map(() => '?').join(', ')}) ORDER BY at`)
      .all(...statuses) as Row[]
    return rows.map((r) => this.toMessage(r))
  }

  // The approval a reply is waiting on, newest first: one reply asks one thing at a time.
  approvalForMessage(messageId: string): Approval | undefined {
    const r = this.db.prepare('SELECT * FROM approvals WHERE message_id = ? ORDER BY created_at DESC LIMIT 1').get(messageId) as Row | undefined
    return r ? this.toApproval(r) : undefined
  }

  // Runs that were working when the app closed can't continue: their CLI process is gone. Returns
  // their messages, so the work can go on in new replies (Runner.resumeInterrupted).
  interruptStaleRuns(): string[] {
    const ids: string[] = []
    for (const m of this.messagesWithRun(['working'])) {
      if (m.run?.status !== 'working') continue
      ids.push(m.id)
      this.saveMessage({
        ...m,
        run: { ...m.run, status: 'interrupted', steps: m.run.steps.map((s) => (s.status === 'running' ? { ...s, status: 'error' } : s)) }
      })
    }
    for (const r of this.db.prepare("SELECT id, message_id FROM approvals WHERE state = 'approved' AND outcome IS NULL").all() as Row[]) this.dropApprovedCall(str(r['id']), str(r['message_id']))
    return ids
  }

  // An approved call the app was making and never finished (it closed, or the call broke): no longer running.
  dropApprovedCall(id: string, messageId: string): void {
    const m = this.message(messageId)
    const on = (s: { approvalId?: string; status: string }): boolean => s.approvalId === id && s.status === 'running'
    if (m?.run?.steps.some(on)) this.saveMessage({ ...m, run: { ...m.run, steps: m.run.steps.map((s) => (on(s) ? { ...s, status: 'error' } : s)) } })
  }

  // ---------- kept sessions ----------

  keptSessions(): StoredSession[] {
    return (this.db.prepare('SELECT data FROM kept_sessions').all() as { data: string }[]).flatMap((r) => {
      try {
        return [JSON.parse(r.data) as StoredSession]
      } catch {
        return []
      }
    })
  }

  putKeptSession(s: StoredSession): void {
    this.db.prepare('INSERT INTO kept_sessions (key, data, used_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET data = excluded.data, used_at = excluded.used_at').run(s.key, JSON.stringify(s), s.usedAt)
  }

  removeKeptSession(key: string): void {
    this.db.prepare('DELETE FROM kept_sessions WHERE key = ?').run(key)
  }

  // ---------- receipts ----------

  addReceipt(r: Receipt & { messageId: string; agentId: string; engine: string; at: number; work?: string }): void {
    this.db
      .prepare(
        `INSERT INTO receipts (message_id, agent_id, engine, model, input_tokens, cache_read_tokens, output_tokens, ms, api_cost_usd, at, work)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(r.messageId, r.agentId, r.engine, r.model, r.inputTokens, r.cacheReadTokens, r.outputTokens, r.ms, r.apiCostUsd ?? null, r.at, r.work ?? null)
  }

  // Every receipt since `since`, oldest first: agent replies, and the router's and memory's turns.
  receiptsSince(since: number): (Receipt & { agentId: string; engine: string; messageId: string; at: number })[] {
    return (this.db.prepare('SELECT * FROM receipts WHERE at >= ? ORDER BY at').all(since) as Row[]).map((r) => ({
      agentId: str(r['agent_id']),
      engine: str(r['engine']),
      messageId: str(r['message_id']),
      model: str(r['model']),
      inputTokens: Number(r['input_tokens']),
      cacheReadTokens: Number(r['cache_read_tokens']),
      outputTokens: Number(r['output_tokens']),
      ms: Number(r['ms']),
      apiCostUsd: r['api_cost_usd'] == null ? undefined : Number(r['api_cost_usd']),
      at: Number(r['at'])
    }))
  }

  // Counted tokens per piece of work (an issue like OAB-65) from `since` (to `until`), biggest first.
  costByWork(since: number, until = Number.MAX_SAFE_INTEGER): { work: string; tokens: number; replies: number; agents: string[]; last: number }[] {
    return (
      this.db
        .prepare(
          `SELECT work, ROUND(SUM(${COUNTED})) AS tokens, COUNT(DISTINCT message_id) AS replies, GROUP_CONCAT(DISTINCT agent_id) AS agents, MAX(at) AS last
           FROM receipts WHERE work IS NOT NULL AND at >= ? AND at < ? GROUP BY work ORDER BY tokens DESC`
        )
        .all(since, until) as Row[]
    ).map((r) => ({ work: str(r['work']), tokens: Number(r['tokens']), replies: Number(r['replies']), agents: str(r['agents']).split(','), last: Number(r['last']) }))
  }

  // ---------- connectors ----------

  // Status is runtime state; the manager fills it in.
  connectors(): Omit<Connector, 'status' | 'error'>[] {
    const rows = this.db.prepare('SELECT * FROM connectors ORDER BY created_at').all() as Row[]
    return rows.map((r) => this.toConnector(r))
  }

  connector(id: string): (Omit<Connector, 'status' | 'error'> & { synced: boolean }) | undefined {
    const r = this.db.prepare('SELECT * FROM connectors WHERE id = ?').get(id) as Row | undefined
    return r && { ...this.toConnector(r), synced: r['synced'] === 1 }
  }

  // Only a connector's address, without its tools.
  connectorUrl(id: string): string | undefined {
    const r = this.db.prepare('SELECT url FROM connectors WHERE id = ?').get(id) as Row | undefined
    return str(r?.['url']) || undefined
  }

  private toConnector(r: Row): Omit<Connector, 'status' | 'error'> {
    const id = str(r['id'])
    return {
      id,
      name: str(r['name']),
      kind: str(r['kind']) as Connector['kind'],
      url: r['url'] ? str(r['url']) : undefined,
      command: r['command'] ? str(r['command']) : undefined,
      args: JSON.parse(str(r['args']) || '[]') as string[],
      envKeys: JSON.parse(str(r['env_keys']) || '[]') as string[],
      auth: str(r['auth']) as ConnectorAuth,
      icon: r['icon'] ? str(r['icon']) : undefined,
      scope: r['scope'] === 'person' ? 'person' : 'team',
      timeoutSeconds: typeof r['timeout_seconds'] === 'number' ? r['timeout_seconds'] : undefined,
      ...(r['node_seen'] ? { seenAt: Number(r['node_seen']) } : {}),
      tools: (this.db.prepare(`SELECT ${TOOL_COLUMNS} FROM connector_tools WHERE connector_id = ? ORDER BY rowid`).all(id) as Row[]).map((t) => this.toTool(t))
    }
  }

  // The picture a connector wears; null goes back to the store's mark (or the icon of its kind).
  setConnectorIcon(id: string, icon: string | null): void {
    this.db.prepare('UPDATE connectors SET icon = ? WHERE id = ?').run(icon, id)
  }

  // The key each lent computer last signed in with, by connector. Apart from connectors(), which the pages get.
  nodeKeys(): Map<string, string> {
    return new Map((this.db.prepare('SELECT id, node_key FROM connectors WHERE node_key IS NOT NULL').all() as Row[]).map((r) => [str(r['id']), str(r['node_key'])]))
  }

  setNodeKey(id: string, key: string | undefined): void {
    this.db.prepare('UPDATE connectors SET node_key = ? WHERE id = ?').run(key ?? null, id)
  }

  sawNode(id: string, at = Date.now()): void {
    this.db.prepare('UPDATE connectors SET node_seen = ? WHERE id = ?').run(at, id)
  }

  // Custom per-call timeout in seconds; null goes back to the 120 s default.
  setConnectorTimeout(id: string, timeoutSeconds: number | null): void {
    this.db.prepare('UPDATE connectors SET timeout_seconds = ? WHERE id = ?').run(timeoutSeconds, id)
  }

  // `scope`: whose its account is, when it is made (unset: the team's); saving one again never changes it.
  saveConnector(c: { id: string; name: string; kind: Connector['kind']; url?: string; command?: string; args?: string[]; envKeys?: string[]; auth: ConnectorAuth; scope?: ConnectorScope; timeoutSeconds?: number }): void {
    this.db
      .prepare(
        `INSERT INTO connectors (id, name, kind, url, command, args, env_keys, auth, created_at, scope, timeout_seconds) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, url = excluded.url, command = excluded.command,
           args = excluded.args, env_keys = excluded.env_keys, auth = excluded.auth, timeout_seconds = excluded.timeout_seconds`
      )
      .run(c.id, c.name, c.kind, c.url ?? null, c.command ?? null, JSON.stringify(c.args ?? []), JSON.stringify(c.envKeys ?? []), c.auth, Date.now(), c.scope ?? 'team', c.timeoutSeconds ?? null)
  }

  // The accounts people connected are kept either way (their rows and credentials): only which ones are used changes.
  setConnectorScope(id: string, scope: ConnectorScope): void {
    this.db.prepare('UPDATE connectors SET scope = ? WHERE id = ?').run(scope, id)
  }

  // ---------- a person's own account on a connector ----------

  // Who connected an account of their own, first to last.
  connectorAccounts(connectorId: string): string[] {
    return (this.db.prepare('SELECT person_id FROM connector_accounts WHERE connector_id = ? ORDER BY connected_at, rowid').all(connectorId) as Row[]).map((r) => str(r['person_id']))
  }

  hasConnectorAccount(connectorId: string, personId: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM connector_accounts WHERE connector_id = ? AND person_id = ?').get(connectorId, personId)
  }

  addConnectorAccount(connectorId: string, personId: string, at = Date.now()): void {
    this.db.prepare('INSERT OR IGNORE INTO connector_accounts (connector_id, person_id, connected_at) VALUES (?, ?, ?)').run(connectorId, personId, at)
  }

  // The account and everything saved for it (its token, its sign-in).
  removeConnectorAccount(connectorId: string, personId: string): void {
    this.tx(() => {
      this.db.prepare('DELETE FROM connector_accounts WHERE connector_id = ? AND person_id = ?').run(connectorId, personId)
      const prefix = `connector:${connectorId}:person:${personId}:`
      this.db.prepare('DELETE FROM secrets WHERE substr(key, 1, ?) = ?').run(prefix.length, prefix)
    })
  }

  // Every account a person connected, on every connector: gone with them. Returns the connectors that had one.
  removeConnectorAccountsOf(personId: string): string[] {
    return this.tx(() => {
      const had = (this.db.prepare('SELECT connector_id FROM connector_accounts WHERE person_id = ?').all(personId) as Row[]).map((r) => str(r['connector_id']))
      // A sign-in started and never finished left credentials with no account: every connector is swept.
      for (const c of this.db.prepare('SELECT id FROM connectors').all() as Row[]) this.removeConnectorAccount(str(c['id']), personId)
      return had
    })
  }

  // ---------- where an agent's browser is signed in ----------

  // Every site of every profile, oldest sign-in first. `personId` '' is the team's profile (or the only one).
  browserSites(): { agentId: string; personId: string; site: string; since: number; used: number }[] {
    return (this.db.prepare('SELECT * FROM browser_sites ORDER BY since, site').all() as Row[]).map((r) => ({ agentId: str(r['agent_id']), personId: str(r['person_id']), site: str(r['site']), since: Number(r['since']), used: Number(r['used']) }))
  }

  // Signed in (again): a site already there keeps since when, and was used now.
  addBrowserSite(agentId: string, personId: string, site: string, at = Date.now()): void {
    this.db.prepare('INSERT INTO browser_sites (agent_id, person_id, site, since, used) VALUES (?, ?, ?, ?, ?) ON CONFLICT (agent_id, person_id, site) DO UPDATE SET used = excluded.used').run(agentId, personId, site, at, at)
  }

  // The profile was on a site it is signed in to. Says whether it is one.
  touchBrowserSite(agentId: string, personId: string, site: string, at = Date.now()): boolean {
    return Number(this.db.prepare('UPDATE browser_sites SET used = ? WHERE agent_id = ? AND person_id = ? AND site = ?').run(at, agentId, personId, site).changes) > 0
  }

  // What matches goes: one site of a profile, a whole profile, everything of an agent or of a person.
  removeBrowserSites(of: { agentId?: string; personId?: string; site?: string }): number {
    const where = [of.agentId !== undefined ? 'agent_id = ?' : '', of.personId !== undefined ? 'person_id = ?' : '', of.site !== undefined ? 'site = ?' : ''].filter(Boolean)
    const values = [of.agentId, of.personId, of.site].filter((v): v is string => v !== undefined)
    return Number(this.db.prepare(`DELETE FROM browser_sites${where.length ? ` WHERE ${where.join(' AND ')}` : ''}`).run(...values).changes)
  }

  // The first invite (inherit in index.ts): what the person who was alone signed in to becomes their own.
  giveBrowserSites(personId: string): void {
    this.db.prepare("UPDATE OR REPLACE browser_sites SET person_id = ? WHERE person_id = ''").run(personId)
  }

  removeConnector(id: string): void {
    this.tx(() => {
      this.db.prepare('DELETE FROM connectors WHERE id = ?').run(id)
      this.db.prepare("DELETE FROM secrets WHERE key LIKE ?").run(`connector:${id}:%`)
    })
  }

  tools(connectorId: string): (ConnectorTool & { inputSchema: Record<string, unknown> })[] {
    const rows = this.db.prepare('SELECT * FROM connector_tools WHERE connector_id = ? ORDER BY rowid').all(connectorId) as Row[]
    return rows.map((r) => ({ ...this.toTool(r), inputSchema: JSON.parse(str(r['input_schema']) || '{}') as Record<string, unknown> }))
  }

  // One of them as it is now, without its schema: asked at every call.
  tool(connectorId: string, name: string): ConnectorTool | undefined {
    const r = this.db.prepare(`SELECT ${TOOL_COLUMNS} FROM connector_tools WHERE connector_id = ? AND name = ?`).get(connectorId, name) as Row | undefined
    return r && this.toTool(r)
  }

  private toTool(r: Row): ConnectorTool {
    // What the server said can't be loosened: a class under its floor reads as the floor, its high-risk mark holds.
    const floor = r['cls_floor'] ? (str(r['cls_floor']) as ToolClass) : undefined
    const locked = r['remote_high_risk'] === 1
    return {
      name: str(r['name']),
      description: str(r['description']),
      cls: stricter(str(r['cls']) as ToolClass, floor),
      enabled: r['enabled'] === 1,
      highRisk: r['high_risk'] === 1 || locked,
      isNew: r['is_new'] === 1,
      ...(floor ? { floor } : {}),
      ...(locked ? { lockedHighRisk: true } : {})
    }
  }

  // Applies the server's current tool list. On the first sync every tool comes
  // in enabled, except the ones the catalog turns off; afterwards, tools the server adds come in disabled and flagged.
  // `cls`: the class the rules give the tool now; `legacyCls`, the one the rules before outbound verbs
  // gave it, which tells an automatic class from a hand-picked one on a tool synced before cls_auto.
  // A class still automatic follows the rules; one chosen by hand stays.
  // `floor` and `highRisk`: what the server says can't be loosened here (a node's command, its owner's mark).
  // `prune` false: a list from one person's account, which adds what it has and takes nothing away
  // (another person's account may list more).
  syncTools(connectorId: string, listed: { name: string; description: string; inputSchema: Record<string, unknown>; cls: ToolClass; legacyCls?: ToolClass; floor?: ToolClass; highRisk?: boolean; on?: boolean; off?: boolean }[], prune = true): void {
    this.tx(() => {
      const first = !(this.db.prepare('SELECT synced FROM connectors WHERE id = ?').get(connectorId) as { synced: number } | undefined)?.synced
      const stored = new Map((this.db.prepare('SELECT name, cls, cls_auto FROM connector_tools WHERE connector_id = ?').all(connectorId) as Row[]).map((r) => [str(r['name']), { cls: str(r['cls']), auto: r['cls_auto'] == null ? undefined : str(r['cls_auto']) }]))
      for (const t of listed) {
        const was = stored.get(t.name)
        if (was) {
          const automatic = was.cls === (was.auto ?? t.legacyCls ?? t.cls)
          this.db
            .prepare('UPDATE connector_tools SET description = ?, input_schema = ?, cls = ?, cls_auto = ?, cls_floor = ?, remote_high_risk = ? WHERE connector_id = ? AND name = ?')
            .run(t.description, JSON.stringify(t.inputSchema), stricter(automatic ? t.cls : (was.cls as ToolClass), t.floor), t.cls, t.floor ?? null, t.highRisk ? 1 : 0, connectorId, t.name)
        } else {
          this.db
            .prepare('INSERT INTO connector_tools (connector_id, name, description, input_schema, cls, cls_auto, cls_floor, remote_high_risk, enabled, high_risk, is_new) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)')
            .run(connectorId, t.name, t.description, JSON.stringify(t.inputSchema), stricter(t.cls, t.floor), t.cls, t.floor ?? null, t.highRisk ? 1 : 0, t.off ? 0 : first || t.on ? 1 : 0, first || t.on ? 0 : 1)
        }
      }
      const known = stored.keys()
      const names = new Set(listed.map((t) => t.name))
      if (prune) for (const name of known) if (!names.has(name)) this.db.prepare('DELETE FROM connector_tools WHERE connector_id = ? AND name = ?').run(connectorId, name)
      this.db.prepare('UPDATE connectors SET synced = 1 WHERE id = ?').run(connectorId)
    })
  }

  // Any review clears the "new" flag.
  updateTool(connectorId: string, name: string, patch: Partial<Pick<ConnectorTool, 'cls' | 'enabled' | 'highRisk'>>): void {
    const t = this.tools(connectorId).find((x) => x.name === name)
    if (!t) return
    // A class under the server's floor is kept at the floor; the mark the server set holds (tools() reads it back).
    const next = { ...t, ...patch, cls: stricter(patch.cls ?? t.cls, t.floor) }
    const stored = this.db.prepare('SELECT high_risk FROM connector_tools WHERE connector_id = ? AND name = ?').get(connectorId, name) as { high_risk: number }
    this.db
      .prepare('UPDATE connector_tools SET cls = ?, enabled = ?, high_risk = ?, is_new = 0 WHERE connector_id = ? AND name = ?')
      .run(next.cls, next.enabled ? 1 : 0, (patch.highRisk ?? stored.high_risk === 1) ? 1 : 0, connectorId, name)
  }

  // ---------- secrets (already encrypted by the caller) ----------

  getSecret(key: string): string | undefined {
    return (this.db.prepare('SELECT value FROM secrets WHERE key = ?').get(key) as { value: string } | undefined)?.value
  }

  // The keys that start with a prefix: what's saved, without opening any of it.
  secretKeys(prefix: string): string[] {
    return (this.db.prepare('SELECT key FROM secrets WHERE substr(key, 1, ?) = ? ORDER BY key').all(prefix.length, prefix) as { key: string }[]).map((r) => r.key)
  }

  setSecret(key: string, value: string | undefined): void {
    if (value === undefined) this.db.prepare('DELETE FROM secrets WHERE key = ?').run(key)
    else this.db.prepare('INSERT INTO secrets (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value)
  }

  // ---------- approvals ----------

  private toApproval(r: Row): Approval {
    // One saved under a tool's old Portuguese name reads as today's call (src/shared/tool-aliases.ts).
    const call = upgradeCall(str(r['tool']), JSON.parse(str(r['args'])) as Record<string, unknown>)
    const a: Approval = {
      id: str(r['id']),
      hash: str(r['hash']),
      agentId: str(r['agent_id']),
      conversationId: str(r['conversation_id']),
      messageId: str(r['message_id']),
      connectorId: str(r['connector_id']),
      connectorName: str(r['connector_name']),
      tool: call.name,
      args: call.args,
      why: str(r['why']),
      highRisk: r['high_risk'] === 1,
      state: str(r['state']) as ApprovalState,
      reason: r['reason'] ? str(r['reason']) : undefined,
      outcome: r['outcome'] ? str(r['outcome']) : undefined,
      ...(r['result'] ? { result: str(r['result']) as ApprovalResult } : {}),
      createdAt: Number(r['created_at']),
      expiresAt: Number(r['expires_at']),
      decidedAt: r['decided_at'] ? Number(r['decided_at']) : undefined,
      ...(r['requested_by'] ? { requestedBy: str(r['requested_by']) } : {}),
      ...(r['decided_by'] ? { decidedBy: str(r['decided_by']) } : {}),
      ...(r['behalf'] ? { behalf: str(r['behalf']) } : {}),
      ...(r['account'] ? { account: str(r['account']) } : {}),
      ...(r['checked'] ? { checked: str(r['checked']) } : {}),
      ...(r['sources'] ? { sources: JSON.parse(str(r['sources'])) as ApprovalSource[] } : {})
    }
    return { ...a, canAlways: canAlways(a) }
  }

  // The latest replies that ended badly, newest first: what went wrong, never what was said.
  recentFailures(since: number, limit = 10): { agentId: string; conversationId: string; at: number; status: string; error?: string }[] {
    const rows = this.db
      .prepare(
        `SELECT author_id, conversation_id, at, json_extract(run, '$.status') AS status, json_extract(run, '$.error') AS error FROM messages
         WHERE author_kind = 'agent' AND at >= ? AND json_extract(run, '$.status') IN ('failed', 'limit_reached', 'interrupted')
         ORDER BY at DESC LIMIT ?`
      )
      .all(since, limit) as Row[]
    return rows.map((r) => ({ agentId: str(r['author_id']), conversationId: str(r['conversation_id']), at: Number(r['at']), status: str(r['status']), ...(r['error'] ? { error: str(r['error']) } : {}) }))
  }

  approvals(): Approval[] {
    return (this.db.prepare('SELECT * FROM approvals ORDER BY created_at').all() as Row[]).map((r) => this.toApproval(r))
  }

  // What the workspace switcher counts, often: only the pending ones, from their index.
  pendingApprovals(): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM approvals WHERE state = 'pending'").get() as { n: number }).n)
  }

  // The approvals still waiting, wherever they are, oldest first: not every one ever decided.
  approvalsWaiting(): Approval[] {
    return (this.db.prepare("SELECT * FROM approvals WHERE state = 'pending' ORDER BY created_at").all() as Row[]).map((r) => this.toApproval(r))
  }

  // The approvals still waiting in one conversation, oldest first.
  pendingApprovalsIn(conversationId: string): Approval[] {
    return (this.db.prepare("SELECT * FROM approvals WHERE state = 'pending' AND conversation_id = ? ORDER BY created_at").all(conversationId) as Row[]).map((r) => this.toApproval(r))
  }

  approval(id: string): Approval | undefined {
    const r = this.db.prepare('SELECT * FROM approvals WHERE id = ?').get(id) as Row | undefined
    return r && this.toApproval(r)
  }

  createApproval(a: Approval): void {
    this.db
      .prepare(
        `INSERT INTO approvals (id, hash, agent_id, conversation_id, message_id, connector_id, connector_name, tool, args, why, high_risk, state, created_at, expires_at, requested_by, behalf, checked, sources, account)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(a.id, a.hash, a.agentId, a.conversationId, a.messageId, a.connectorId, a.connectorName, a.tool, JSON.stringify(a.args), a.why, a.highRisk ? 1 : 0, a.state, a.createdAt, a.expiresAt, a.requestedBy ?? null, a.behalf ?? null, a.checked ?? null, a.sources?.length ? JSON.stringify(a.sources) : null, a.account ?? null)
  }

  // Only a pending approval can be decided, so the first decision wins. `by`: who decided (none when it expired).
  decideApproval(id: string, state: Exclude<ApprovalState, 'pending'>, reason?: string, by?: string): boolean {
    const r = this.db
      .prepare("UPDATE approvals SET state = ?, reason = ?, decided_at = ?, decided_by = ? WHERE id = ? AND state = 'pending'")
      .run(state, reason ?? null, Date.now(), by ?? null, id)
    return Number(r.changes) === 1
  }

  // What became of the call, once it's over: it ran, it ran and failed, or nothing ran. Written
  // apart from the state so a card can show "approved, waiting for the result" in between.
  setApprovalResult(id: string, result: ApprovalResult): void {
    this.db.prepare('UPDATE approvals SET result = ? WHERE id = ?').run(result, id)
  }

  setApprovalOutcome(id: string, outcome: string): void {
    this.db.prepare('UPDATE approvals SET outcome = ? WHERE id = ?').run(outcome, id)
  }

  // ---------- mini-apps (src/core/mini-apps.ts) ----------

  miniApps(): MiniApp[] {
    return (this.db.prepare('SELECT * FROM mini_apps ORDER BY created_at').all() as Row[]).map((r) => this.toMiniApp(r))
  }

  miniApp(id: string): MiniApp | undefined {
    const r = this.db.prepare('SELECT * FROM mini_apps WHERE id = ?').get(id) as Row | undefined
    return r && this.toMiniApp(r)
  }

  // The app a version belongs to (any version, not only the current one: an open page keeps its own).
  miniAppOfVersion(versionId: string): MiniApp | undefined {
    const r = this.db.prepare('SELECT app_id FROM mini_app_versions WHERE id = ?').get(versionId) as Row | undefined
    return r ? this.miniApp(str(r['app_id'])) : undefined
  }

  // A new app, or a new version of one: the row says what it is now, and the version is kept, with the
  // reply that made that version (the app's own message stays the one that made it first).
  saveMiniApp(a: MiniApp, versionMessageId = a.messageId): void {
    this.db
      .prepare(
        `INSERT INTO mini_apps (id, agent_id, conversation_id, message_id, title, tools, version, version_id, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, tools = excluded.tools, version = excluded.version, version_id = excluded.version_id, updated_at = excluded.updated_at`
      )
      .run(a.id, a.agentId, a.conversationId, a.messageId, a.title, JSON.stringify(a.tools), a.version, a.versionId, a.createdBy ?? null, a.createdAt, a.updatedAt)
    this.db
      .prepare('INSERT OR IGNORE INTO mini_app_versions (id, app_id, version, title, tools, message_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(a.versionId, a.id, a.version, a.title, JSON.stringify(a.tools), versionMessageId, a.updatedAt)
  }

  // A conversation's apps, their versions and pins, gone: the versions' ids, for their pages.
  removeMiniAppsIn(conversationId: string): string[] {
    const versions = (this.db.prepare('SELECT v.id FROM mini_app_versions v JOIN mini_apps a ON a.id = v.app_id WHERE a.conversation_id = ?').all(conversationId) as Row[]).map((r) => str(r['id']))
    this.db.prepare('DELETE FROM mini_app_versions WHERE app_id IN (SELECT id FROM mini_apps WHERE conversation_id = ?)').run(conversationId)
    this.db.prepare('DELETE FROM mini_app_pins WHERE app_id IN (SELECT id FROM mini_apps WHERE conversation_id = ?)').run(conversationId)
    this.db.prepare('DELETE FROM mini_app_records WHERE app_id IN (SELECT id FROM mini_apps WHERE conversation_id = ?)').run(conversationId)
    this.db.prepare('DELETE FROM mini_apps WHERE conversation_id = ?').run(conversationId)
    return versions
  }

  miniAppVersionIds(appId: string): string[] {
    return (this.db.prepare('SELECT id FROM mini_app_versions WHERE app_id = ? ORDER BY version').all(appId) as Row[]).map((r) => str(r['id']))
  }

  miniAppPins(personId: string): string[] {
    return (this.db.prepare('SELECT app_id FROM mini_app_pins WHERE person_id = ? ORDER BY at').all(personId) as Row[]).map((r) => str(r['app_id']))
  }

  pinMiniApp(personId: string, appId: string, pinned: boolean): void {
    if (pinned) this.db.prepare('INSERT OR IGNORE INTO mini_app_pins (person_id, app_id, at) VALUES (?, ?, ?)').run(personId, appId, Date.now())
    else this.db.prepare('DELETE FROM mini_app_pins WHERE person_id = ? AND app_id = ?').run(personId, appId)
  }

  // An app's own records, oldest first (the order they were added in).
  miniAppRecords(appId: string): MiniAppRecord[] {
    return (this.db.prepare('SELECT * FROM mini_app_records WHERE app_id = ? ORDER BY created_at, id').all(appId) as Row[]).map((r) => {
      let value: unknown = null
      try {
        value = JSON.parse(str(r['value']))
      } catch {}
      return { id: str(r['id']), value, ...(r['updated_by'] ? { by: str(r['updated_by']) } : {}), at: Number(r['updated_at']) }
    })
  }

  // How much an app keeps: its records and their size in characters of JSON.
  miniAppRecordsSize(appId: string): { count: number; chars: number } {
    const r = this.db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(value)), 0) AS chars FROM mini_app_records WHERE app_id = ?').get(appId) as Row
    return { count: Number(r['n']), chars: Number(r['chars']) }
  }

  miniAppRecordChars(appId: string, id: string): number {
    const r = this.db.prepare('SELECT LENGTH(value) AS chars FROM mini_app_records WHERE app_id = ? AND id = ?').get(appId, id) as Row | undefined
    return r ? Number(r['chars']) : 0
  }

  // A record set (made, or changed in place: it keeps its place in the list).
  putMiniAppRecord(appId: string, id: string, json: string, by: string | undefined, at: number): void {
    this.db
      .prepare(
        `INSERT INTO mini_app_records (app_id, id, value, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(app_id, id) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
      )
      .run(appId, id, json, by ?? null, at, at)
  }

  removeMiniAppRecord(appId: string, id: string): boolean {
    return this.db.prepare('DELETE FROM mini_app_records WHERE app_id = ? AND id = ?').run(appId, id).changes > 0
  }

  setMiniAppSummary(appId: string, summary: string | undefined): void {
    this.db.prepare('UPDATE mini_apps SET summary = ? WHERE id = ?').run(summary ?? null, appId)
  }

  private toMiniApp(r: Row): MiniApp {
    let tools: MiniAppTool[] = []
    try {
      const list = JSON.parse(str(r['tools'])) as unknown
      if (Array.isArray(list)) tools = list.filter((t): t is MiniAppTool => !!t && typeof t === 'object' && typeof (t as MiniAppTool).name === 'string' && typeof (t as MiniAppTool).connectorId === 'string' && typeof (t as MiniAppTool).tool === 'string').map((t) => ({ name: t.name, connectorId: t.connectorId, tool: t.tool, write: t.write !== false }))
    } catch {}
    return {
      id: str(r['id']),
      agentId: str(r['agent_id']),
      conversationId: str(r['conversation_id']),
      messageId: str(r['message_id']),
      title: str(r['title']),
      tools,
      version: Number(r['version']),
      versionId: str(r['version_id']),
      ...(r['created_by'] ? { createdBy: str(r['created_by']) } : {}),
      ...(r['summary'] ? { summary: str(r['summary']) } : {}),
      createdAt: Number(r['created_at']),
      updatedAt: Number(r['updated_at'])
    }
  }

  expiredApprovals(now = Date.now()): Approval[] {
    return (this.db.prepare("SELECT * FROM approvals WHERE state = 'pending' AND expires_at <= ?").all(now) as Row[]).map((r) => this.toApproval(r))
  }

  receiptTotals(messageId: string): { tokens: number } {
    return this.db
      .prepare(`SELECT COALESCE(ROUND(SUM(${COUNTED})), 0) AS tokens FROM receipts WHERE message_id = ?`)
      .get(messageId) as { tokens: number }
  }

  // ---------- memories ----------

  private toMemory(r: Row): Memory {
    return {
      id: str(r['id']),
      scope: str(r['scope']),
      text: str(r['text']),
      state: str(r['state']) as MemoryState,
      origin: str(r['origin']) as Memory['origin'],
      agentId: r['agent_id'] ? str(r['agent_id']) : undefined,
      conversationId: r['conversation_id'] ? str(r['conversation_id']) : undefined,
      messageIds: JSON.parse(str(r['message_ids']) || '[]') as string[],
      replaces: r['replaces'] ? str(r['replaces']) : undefined,
      reason: r['reason'] ? str(r['reason']) : undefined,
      ...(r['private_to'] ? { privateTo: str(r['private_to']) } : {}),
      createdAt: Number(r['created_at']),
      confirmedAt: Number(r['confirmed_at'])
    }
  }

  // 'me', the scope from before people, is the owner's own.
  private scopeOf(scope: string): string {
    return scope === 'me' ? `person:${this.ownerId()}` : scope
  }

  memories(filter: { scope?: string; state?: MemoryState } = {}): Memory[] {
    const where: string[] = []
    const args: string[] = []
    if (filter.scope) where.push('scope = ?'), args.push(this.scopeOf(filter.scope))
    if (filter.state) where.push('state = ?'), args.push(filter.state)
    const sql = `SELECT * FROM memories${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at`
    return (this.db.prepare(sql).all(...args) as Row[]).map((r) => this.toMemory(r))
  }

  memory(id: string): Memory | undefined {
    const r = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(id) as Row | undefined
    return r && this.toMemory(r)
  }

  saveMemory(m: Memory): void {
    this.db
      .prepare(
        `INSERT INTO memories (id, scope, text, state, origin, agent_id, conversation_id, message_ids, replaces, reason, private_to, created_at, confirmed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET text = excluded.text, state = excluded.state, reason = excluded.reason, private_to = excluded.private_to, confirmed_at = excluded.confirmed_at`
      )
      .run(m.id, this.scopeOf(m.scope), m.text, m.state, m.origin, m.agentId ?? null, m.conversationId ?? null, JSON.stringify(m.messageIds), m.replaces ?? null, m.reason ?? null, m.privateTo ?? null, m.createdAt, m.confirmedAt)
  }

  deleteMemory(id: string): void {
    this.db.prepare('DELETE FROM memories WHERE id = ?').run(id)
  }

  // ---------- artifacts ----------

  artifacts(): Artifact[] {
    return (this.db.prepare('SELECT * FROM artifacts ORDER BY created_at').all() as Row[]).map((r) => this.toArtifact(r))
  }

  // What people attached in one conversation (a file of an agent's has the agent's id).
  attachedIn(conversationId: string): Artifact[] {
    return (this.db.prepare("SELECT * FROM artifacts WHERE conversation_id = ? AND agent_id = '' ORDER BY created_at").all(conversationId) as Row[]).map((r) => this.toArtifact(r))
  }

  // What one reply showed, oldest first.
  artifactsOf(messageId: string): Artifact[] {
    return (this.db.prepare('SELECT * FROM artifacts WHERE message_id = ? ORDER BY created_at, rowid').all(messageId) as Row[]).map((r) => this.toArtifact(r))
  }

  artifact(id: string): Artifact | undefined {
    const r = this.db.prepare('SELECT * FROM artifacts WHERE id = ?').get(id) as Row | undefined
    return r && this.toArtifact(r)
  }

  private toArtifact(r: Row): Artifact {
    return {
      id: str(r['id']),
      agentId: str(r['agent_id']),
      conversationId: str(r['conversation_id']),
      messageId: str(r['message_id']),
      kind: str(r['kind']) as ArtifactKind,
      name: str(r['name']),
      title: str(r['title']),
      source: str(r['source']),
      size: Number(r['size']),
      createdAt: Number(r['created_at'])
    }
  }

  saveArtifact(a: Artifact): void {
    this.db
      .prepare('INSERT INTO artifacts (id, agent_id, conversation_id, message_id, kind, name, title, source, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(a.id, a.agentId, a.conversationId, a.messageId, a.kind, a.name, a.title, a.source, a.size, a.createdAt)
  }

  // ---------- services (what runs on an agent's computer) ----------

  // `conversationId`: where the reply that started it was (what it shows is for who sees that one).
  services(agentId: string): { name: string; command: string; port: number; startedAt: number; conversationId?: string }[] {
    return (this.db.prepare('SELECT * FROM services WHERE agent_id = ? ORDER BY started_at').all(agentId) as Row[]).map((r) => ({
      name: str(r['name']),
      command: str(r['command']),
      port: Number(r['port']),
      startedAt: Number(r['started_at']),
      ...(r['conversation_id'] ? { conversationId: str(r['conversation_id']) } : {})
    }))
  }

  saveService(agentId: string, s: { name: string; command: string; port: number; startedAt: number; conversationId?: string }): void {
    this.db
      .prepare(
        'INSERT INTO services (agent_id, name, command, port, started_at, conversation_id) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (agent_id, name) DO UPDATE SET command = excluded.command, port = excluded.port, started_at = excluded.started_at, conversation_id = excluded.conversation_id'
      )
      .run(agentId, s.name, s.command, s.port, s.startedAt, s.conversationId ?? null)
  }


  removeServices(agentId: string, name?: string): void {
    if (name) this.db.prepare('DELETE FROM services WHERE agent_id = ? AND name = ?').run(agentId, name)
    else this.db.prepare('DELETE FROM services WHERE agent_id = ?').run(agentId)
  }

  // ---------- routines ----------

  routines(): Routine[] {
    const watchers = new Map<string, string[]>()
    for (const w of this.db.prepare('SELECT routine_id, person_id FROM routine_watchers').all() as Row[]) watchers.set(str(w['routine_id']), [...(watchers.get(str(w['routine_id'])) ?? []), str(w['person_id'])])
    return (this.db.prepare('SELECT * FROM routines ORDER BY created_at').all() as Row[]).map((r) => ({
      id: str(r['id']),
      name: str(r['name']),
      agentId: str(r['agent_id']),
      conversationId: str(r['conversation_id']),
      prompt: str(r['prompt']),
      schedule: {
        days: JSON.parse(str(r['days']) || '[]') as number[],
        time: str(r['time']),
        ...(r['once'] === 1 ? { once: true } : {}),
        ...(r['date'] ? { date: str(r['date']) } : {}),
        ...(r['month_day'] != null ? { monthDay: Number(r['month_day']) } : {}),
        ...(r['times'] ? { times: JSON.parse(str(r['times'])) as string[] } : {})
      },
      enabled: r['enabled'] === 1,
      nextAt: r['next_at'] == null ? undefined : Number(r['next_at']),
      lastAt: r['last_at'] == null ? undefined : Number(r['last_at']),
      lastMessageId: r['last_message_id'] ? str(r['last_message_id']) : undefined,
      createdBy: r['created_by'] ? str(r['created_by']) : undefined,
      trigger: r['trigger'] ? (JSON.parse(str(r['trigger'])) as Trigger) : undefined,
      createdAt: Number(r['created_at']),
      ...(str(r['scope']) === 'channel' ? { scope: 'channel' as const } : {}),
      ...(r['owner'] ? { owner: str(r['owner']) } : {}),
      ...(watchers.has(str(r['id'])) ? { watchers: watchers.get(str(r['id']))! } : {})
    }))
  }

  // Who asked to be told of a routine's runs; `on` false stops it.
  watchRoutine(routineId: string, personId: string, on: boolean): void {
    if (on) this.db.prepare('INSERT OR IGNORE INTO routine_watchers (routine_id, person_id) VALUES (?, ?)').run(routineId, personId)
    else this.db.prepare('DELETE FROM routine_watchers WHERE routine_id = ? AND person_id = ?').run(routineId, personId)
  }

  routine(id: string): Routine | undefined {
    return this.routines().find((r) => r.id === id)
  }

  saveRoutine(r: Routine): void {
    // A new trigger or destination must never receive the previous one's backlog.
    if (this.nextRoutineEvent(r.id)) {
      const prev = this.routine(r.id)
      if (prev?.trigger?.kind !== 'webhook' || r.trigger?.kind !== 'webhook' ||
          prev.trigger.outside?.id !== r.trigger.outside?.id || prev.prompt !== r.prompt ||
          prev.agentId !== r.agentId || prev.conversationId !== r.conversationId) {
        this.db.prepare('DELETE FROM routine_inbox WHERE routine_id = ?').run(r.id)
      }
    }
    this.db
      .prepare(
        `INSERT INTO routines (id, name, agent_id, conversation_id, prompt, days, time, once, date, month_day, enabled, next_at, last_at, last_message_id, created_by, created_at, trigger, times)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, agent_id = excluded.agent_id, conversation_id = excluded.conversation_id, prompt = excluded.prompt,
           days = excluded.days, time = excluded.time, once = excluded.once, date = excluded.date, month_day = excluded.month_day, times = excluded.times, enabled = excluded.enabled, next_at = excluded.next_at, last_at = excluded.last_at,
           last_message_id = excluded.last_message_id, trigger = excluded.trigger`
      )
      .run(
        r.id,
        r.name,
        r.agentId,
        r.conversationId,
        r.prompt,
        JSON.stringify(r.schedule.days),
        r.schedule.time,
        r.schedule.once ? 1 : 0,
        r.schedule.date ?? null,
        r.schedule.monthDay ?? null,
        r.enabled ? 1 : 0,
        r.nextAt ?? null,
        r.lastAt ?? null,
        r.lastMessageId ?? null,
        r.createdBy ?? null,
        r.createdAt,
        r.trigger ? JSON.stringify(r.trigger) : null,
        r.schedule.times && r.schedule.times.length > 1 ? JSON.stringify(r.schedule.times) : null
      )
    // A routine nobody says is the team's is a person's own: the Tucano owner's when no one is named.
    this.db.prepare('UPDATE routines SET scope = ?, owner = COALESCE(?, owner, (SELECT id FROM people WHERE role = ?)) WHERE id = ?').run(r.scope === 'channel' ? 'channel' : 'me', r.owner ?? null, 'owner', r.id)
  }

  removeRoutine(id: string): void {
    this.db.prepare('DELETE FROM routines WHERE id = ?').run(id)
    this.forgetRoutineCalls(id)
  }

  // ---------- a webhook routine's calls from outside (src/core/hooks-outside.ts) ----------

  enqueueRoutineEvent(id: string, event: RoutineEvent, at: number, limit: number): boolean {
    const count = Number(this.db.prepare('SELECT COUNT(*) AS n FROM routine_inbox WHERE routine_id = ?').get(id)?.['n'])
    if (count >= limit) return false
    this.db.prepare('INSERT INTO routine_inbox (routine_id, ask_id, at, event) VALUES (?, ?, ?, ?)').run(id, randomUUID(), at, JSON.stringify(event))
    return true
  }

  nextRoutineEvent(id: string): { askId: string; scheduledAt: number; event: RoutineEvent } | undefined {
    const row = this.db.prepare('SELECT * FROM routine_inbox WHERE routine_id = ? ORDER BY seq LIMIT 1').get(id)
    if (!row) return undefined
    return { askId: String(row['ask_id']), scheduledAt: Number(row['at']), event: JSON.parse(String(row['event'])) }
  }

  consumeRoutineEvent(askId: string): void {
    this.db.prepare('DELETE FROM routine_inbox WHERE ask_id = ?').run(askId)
  }

  addRoutineCall(routineId: string, c: RoutineCall, keep = 50): void {
    this.db.prepare('INSERT INTO routine_calls (routine_id, at, result, source, ip, waited) VALUES (?, ?, ?, ?, ?, ?)').run(routineId, c.at, c.result, c.from ?? null, c.ip ?? null, c.waited ? 1 : 0)
    this.db.prepare('DELETE FROM routine_calls WHERE routine_id = ? AND seq NOT IN (SELECT seq FROM routine_calls WHERE routine_id = ? ORDER BY seq DESC LIMIT ?)').run(routineId, routineId, keep)
  }

  // Newest first.
  routineCalls(routineId: string): RoutineCall[] {
    return (this.db.prepare('SELECT * FROM routine_calls WHERE routine_id = ? ORDER BY seq DESC').all(routineId) as Row[]).map((r) => ({
      at: Number(r['at']),
      result: str(r['result']) as RoutineCall['result'],
      ...(r['source'] ? { from: str(r['source']) } : {}),
      ...(r['ip'] ? { ip: str(r['ip']) } : {}),
      ...(r['waited'] === 1 ? { waited: true } : {})
    }))
  }

  // true the first time a delivery id is seen within `windowMs`; false for the same one again.
  firstDelivery(routineId: string, delivery: string, at: number, windowMs: number): boolean {
    this.db.prepare('DELETE FROM routine_deliveries WHERE at < ?').run(at - windowMs)
    return this.db.prepare('INSERT OR IGNORE INTO routine_deliveries (routine_id, delivery, at) VALUES (?, ?, ?)').run(routineId, delivery, at).changes > 0
  }

  // A delivery that didn't fire (the routine was off or busy): sent again, it may still.
  forgetDelivery(routineId: string, delivery: string): void {
    this.db.prepare('DELETE FROM routine_deliveries WHERE routine_id = ? AND delivery = ?').run(routineId, delivery)
  }

  forgetRoutineCalls(routineId: string): void {
    this.db.prepare('DELETE FROM routine_inbox WHERE routine_id = ?').run(routineId)
    this.db.prepare('DELETE FROM routine_calls WHERE routine_id = ?').run(routineId)
    this.db.prepare('DELETE FROM routine_deliveries WHERE routine_id = ?').run(routineId)
  }

  // ---------- the Cofre (src/core/vault.ts) ----------

  private toVaultKey(r: Row): VaultKey {
    return {
      id: str(r['id']),
      name: str(r['name']),
      ...(r['owner'] ? { owner: str(r['owner']) } : {}),
      agents: JSON.parse(str(r['agents']) || '[]') as string[],
      approve: r['approve'] === 1,
      hint: str(r['hint']),
      ...(r['note'] ? { note: str(r['note']) } : {}),
      ...(r['created_by'] ? { createdBy: str(r['created_by']) } : {}),
      createdAt: Number(r['created_at']),
      updatedAt: Number(r['updated_at']),
      ...(r['used_at'] ? { usedAt: Number(r['used_at']) } : {})
    }
  }

  vaultKeys(): VaultKey[] {
    return (this.db.prepare('SELECT * FROM vault_keys ORDER BY owner, name').all() as Row[]).map((r) => this.toVaultKey(r))
  }

  vaultKey(id: string): VaultKey | undefined {
    const r = this.db.prepare('SELECT * FROM vault_keys WHERE id = ?').get(id) as Row | undefined
    return r && this.toVaultKey(r)
  }

  saveVaultKey(k: VaultKey): void {
    this.db
      .prepare(
        `INSERT INTO vault_keys (id, name, owner, agents, approve, hint, note, created_by, created_at, updated_at, used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, agents = excluded.agents, approve = excluded.approve, hint = excluded.hint, note = excluded.note, updated_at = excluded.updated_at`
      )
      .run(k.id, k.name, k.owner ?? '', JSON.stringify(k.agents), k.approve ? 1 : 0, k.hint, k.note ?? null, k.createdBy ?? null, k.createdAt, k.updatedAt, k.usedAt ?? null)
  }

  removeVaultKey(id: string): void {
    this.db.prepare('DELETE FROM vault_keys WHERE id = ?').run(id)
  }

  private toVaultLogin(r: Row): VaultLogin {
    return {
      id: str(r['id']),
      origin: str(r['origin']),
      username: str(r['username']),
      ...(r['owner'] ? { owner: str(r['owner']) } : {}),
      agents: JSON.parse(str(r['agents']) || '[]') as string[],
      ...(r['note'] ? { note: str(r['note']) } : {}),
      ...(r['created_by'] ? { createdBy: str(r['created_by']) } : {}),
      createdAt: Number(r['created_at']),
      updatedAt: Number(r['updated_at']),
      ...(r['used_at'] ? { usedAt: Number(r['used_at']) } : {})
    }
  }

  vaultLogins(): VaultLogin[] {
    return (this.db.prepare('SELECT * FROM vault_logins ORDER BY owner, origin, username').all() as Row[]).map((r) => this.toVaultLogin(r))
  }

  vaultLogin(id: string): VaultLogin | undefined {
    const r = this.db.prepare('SELECT * FROM vault_logins WHERE id = ?').get(id) as Row | undefined
    return r && this.toVaultLogin(r)
  }

  saveVaultLogin(l: VaultLogin): void {
    this.db
      .prepare(
        `INSERT INTO vault_logins (id, origin, username, owner, agents, note, created_by, created_at, updated_at, used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET origin = excluded.origin, username = excluded.username, agents = excluded.agents, note = excluded.note, updated_at = excluded.updated_at`
      )
      .run(l.id, l.origin, l.username, l.owner ?? '', JSON.stringify(l.agents), l.note ?? null, l.createdBy ?? null, l.createdAt, l.updatedAt, l.usedAt ?? null)
  }

  removeVaultLogin(id: string): void {
    this.db.prepare('DELETE FROM vault_logins WHERE id = ?').run(id)
  }

  recordVaultUse(u: VaultUse): void {
    this.tx(() => {
      this.db
        .prepare('INSERT INTO vault_uses (id, key_id, name, agent_id, conversation_id, message_id, person_id, via, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(u.id, u.keyId, u.name, u.agentId, u.conversationId ?? null, u.messageId ?? null, u.personId ?? null, u.via, u.at)
      this.db.prepare(`UPDATE ${u.via === 'login' ? 'vault_logins' : 'vault_keys'} SET used_at = ? WHERE id = ?`).run(u.at, u.keyId)
    })
  }

  // The latest uses, newest first.
  vaultUses(limit = 200): VaultUse[] {
    return (this.db.prepare('SELECT * FROM vault_uses ORDER BY at DESC LIMIT ?').all(limit) as Row[]).map((r) => ({
      id: str(r['id']),
      keyId: str(r['key_id']),
      name: str(r['name']),
      agentId: str(r['agent_id']),
      ...(r['conversation_id'] ? { conversationId: str(r['conversation_id']) } : {}),
      ...(r['message_id'] ? { messageId: str(r['message_id']) } : {}),
      ...(r['person_id'] ? { personId: str(r['person_id']) } : {}),
      via: str(r['via']) as VaultUse['via'],
      at: Number(r['at'])
    }))
  }

  // ---------- skills ----------

  skills(): Skill[] {
    return (this.db.prepare('SELECT * FROM skills ORDER BY name').all() as Row[]).map((r) => ({
      id: str(r['id']),
      name: str(r['name']),
      description: str(r['description']),
      body: str(r['body']),
      agents: JSON.parse(str(r['agents']) || '[]') as string[],
      state: str(r['state']) as Skill['state'],
      replaces: r['replaces'] ? str(r['replaces']) : undefined,
      proposedBy: r['proposed_by'] ? str(r['proposed_by']) : undefined,
      reason: r['reason'] ? str(r['reason']) : undefined,
      source: r['source'] ? str(r['source']) : undefined,
      createdAt: Number(r['created_at']),
      updatedAt: Number(r['updated_at'])
    }))
  }

  skill(id: string): Skill | undefined {
    return this.skills().find((s) => s.id === id)
  }

  saveSkill(k: Skill): void {
    this.db
      .prepare(
        `INSERT INTO skills (id, name, description, body, agents, state, replaces, proposed_by, reason, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, description = excluded.description, body = excluded.body, agents = excluded.agents,
           state = excluded.state, replaces = excluded.replaces, proposed_by = excluded.proposed_by, reason = excluded.reason, source = excluded.source, updated_at = excluded.updated_at`
      )
      .run(k.id, k.name, k.description, k.body, JSON.stringify(k.agents), k.state, k.replaces ?? null, k.proposedBy ?? null, k.reason ?? null, k.source ?? null, k.createdAt, k.updatedAt)
  }

  removeSkill(id: string): void {
    this.db.prepare('DELETE FROM skills WHERE id = ?').run(id)
  }

  // What a skill was before each change, newest first.
  skillVersions(skillId: string): SkillVersion[] {
    return (this.db.prepare('SELECT * FROM skill_versions WHERE skill_id = ? ORDER BY at DESC, id DESC').all(skillId) as Row[]).map((r) => ({
      id: Number(r['id']),
      skillId: str(r['skill_id']),
      name: str(r['name']),
      description: str(r['description']),
      body: str(r['body']),
      by: str(r['by']),
      at: Number(r['at'])
    }))
  }

  addSkillVersion(v: Omit<SkillVersion, 'id'>): number {
    const r = this.db.prepare('INSERT INTO skill_versions (skill_id, name, description, body, by, at) VALUES (?, ?, ?, ?, ?, ?)').run(v.skillId, v.name, v.description, v.body, v.by, v.at)
    return Number(r.lastInsertRowid)
  }

  // ---------- people ----------

  personByEmail(email: string): Person | undefined {
    const row = this.db.prepare('SELECT * FROM people WHERE email = ? COLLATE NOCASE AND removed_at IS NULL').get(email) as Row | undefined
    return row && this.toPerson(row)
  }

  // `by`: someone else wrote it (Pessoas › Pedir e-mail), and when. Unset: the person showed it is theirs.
  setEmail(id: string, email: string | null, by?: string, at = Date.now()): void {
    this.db.prepare('UPDATE people SET email = ?, email_by = ?, email_at = ? WHERE id = ? AND removed_at IS NULL').run(email, email && by ? by : null, email && by ? at : null, id)
  }

  saveStepOutput(messageId: string, stepId: string, text: string): void {
    if (this.deletedMessages.has(messageId)) return
    this.db.prepare('INSERT INTO step_outputs (message_id, step_id, text) VALUES (?, ?, ?) ON CONFLICT (message_id, step_id) DO UPDATE SET text = excluded.text').run(messageId, stepId, text)
  }

  stepOutput(messageId: string, stepId: string): string | undefined {
    const row = this.db.prepare('SELECT text FROM step_outputs WHERE message_id = ? AND step_id = ?').get(messageId, stepId) as Row | undefined
    return row ? str(row['text']) : undefined
  }

  // When a person's device key was made, or undefined if it isn't theirs.
  keyCreatedAt(personId: string, hash: string): number | undefined {
    const row = this.db.prepare('SELECT created_at FROM person_keys WHERE hash = ? AND person_id = ?').get(hash, personId) as Row | undefined
    return row ? Number(row['created_at']) : undefined
  }

  // A person's devices that came in from a moment on are signed out; their hashes, to close their lines.
  removePersonKeysSince(personId: string, since: number): string[] {
    return this.tx(() => {
      const hashes = (this.db.prepare('SELECT hash FROM person_keys WHERE person_id = ? AND created_at >= ?').all(personId, since) as Row[]).map((r) => str(r['hash']))
      this.db.prepare('INSERT OR IGNORE INTO removed_keys (hash, person_id, removed_at) SELECT hash, person_id, ? FROM person_keys WHERE person_id = ? AND created_at >= ?').run(Date.now(), personId, since)
      this.db.prepare('DELETE FROM person_keys WHERE person_id = ? AND created_at >= ?').run(personId, since)
      return hashes
    })
  }

  private toPerson(r: Row): Person {
    const until = r['delegate_until'] == null ? undefined : Number(r['delegate_until'])
    const access = parseAccess(r['access'])
    return { id: str(r['id']), ...(r['email'] ? { email: str(r['email']) } : {}), ...(r['email'] && r['email_by'] ? { emailBy: str(r['email_by']), emailAt: Number(r['email_at']) } : {}), name: str(r['name']), role: str(r['role']) as Role, about: str(r['about']), ...(r['picture'] ? { picture: str(r['picture']) } : {}), ...(r['delegate_to'] && until ? { delegateTo: str(r['delegate_to']), delegateUntil: until } : {}), ...(access ? { access } : {}) }
  }

  // The one owner, from the migration on; read once (every legacy message row asks).
  private ownerCache = ''
  ownerId(): string {
    return (this.ownerCache ||= str((this.db.prepare("SELECT id FROM people WHERE role = 'owner'").get() as Row | undefined)?.['id']))
  }

  owner(): Person {
    return this.toPerson(this.db.prepare("SELECT * FROM people WHERE role = 'owner'").get() as Row)
  }

  // Whether the owner has said their name (a server asks once).
  ownerNamed(): boolean {
    return (this.db.prepare("SELECT named FROM people WHERE role = 'owner'").get() as Row | undefined)?.['named'] === 1
  }

  // What decides whether a panel is for this Tucano (core/panels.ts). It stays here. `here`: on the person's computer,
  // where each key of theirs is a phone; on a server a key may be a browser, so only the ones that take notifications.
  panelFacts(here: boolean, now = Date.now()): { days: number; sent: number; phone: boolean; routines: boolean; failing: boolean; happy: boolean } {
    const you = this.ownerId()
    const n = (sql: string, ...args: string[]): number => Number((this.db.prepare(sql).get(...args) as Row)['n'] ?? 0)
    const last = (this.db.prepare("SELECT json_extract(run, '$.status') AS status, json_extract(run, '$.endedAt') AS ended FROM messages WHERE author_kind = 'agent' AND run IS NOT NULL ORDER BY at DESC, id DESC LIMIT 4").all() as Row[]).filter((r) => r['ended'])
    const wrong = last.filter((r) => r['status'] === 'failed').length
    return {
      days: Math.floor((now - (n('SELECT MIN(at) AS n FROM messages WHERE author_id = ?', you) || now)) / 86_400_000), // since the first thing they wrote
      sent: n('SELECT COUNT(*) AS n FROM (SELECT 1 FROM messages WHERE author_id = ? LIMIT 10000)', you),
      phone: here ? n('SELECT COUNT(*) AS n FROM person_keys WHERE person_id = ?', you) > 0 : this.pushTargets([you]).length > 0,
      routines: n('SELECT COUNT(*) AS n FROM routines WHERE enabled = 1') > 0,
      failing: last[0]?.['status'] === 'failed' && wrong >= 2 && now - Number(last[0]['ended']) < 86_400_000,
      happy: last[0]?.['status'] === 'done' && now - Number(last[0]['ended']) < 5 * 60_000
    }
  }

  // Who has access now; `removed`: also those whose access ended (kept for 30 days). With when each
  // was last seen and on how many devices (their keys), for the people screen.
  people(opts: { removed?: boolean } = {}): Person[] {
    const sql = `SELECT p.*, (SELECT MAX(last_seen) FROM person_keys k WHERE k.person_id = p.id) AS seen_at, (SELECT COUNT(*) FROM person_keys k WHERE k.person_id = p.id) AS devices
      FROM people p${opts.removed ? '' : ' WHERE p.removed_at IS NULL'} ORDER BY p.created_at, p.name`
    return (this.db.prepare(sql).all() as Row[]).map((r) => ({ ...this.toPerson(r), ...(r['seen_at'] ? { seenAt: Number(r['seen_at']) } : {}), ...(Number(r['devices']) ? { devices: Number(r['devices']) } : {}) }))
  }

  // A team's privacy from the moment it stops being one person's: its first invite (the heritage,
  // which happens once and stays: see inherit in index.ts) or a second person. A DM's memories and
  // pages are its person's alone from then on, even before anyone joined.
  teamMode(): boolean {
    return this.people().length > 1 || !!this.meta('heritageAt')
  }

  // More than one person here now: a group's agents act only when someone @s them, and answer in a thread
  // (decisions 21, 22 and 24 of the team mode). Unlike teamMode, an invite never taken or someone who left
  // doesn't count: alone again, the groups answer as they do for one person, as the screen says.
  severalPeople(): boolean {
    return this.people().length > 1
  }

  // A person's own display preferences (the owner's are the settings themselves).
  // How a person sees the Tucano, Leve or Completo: the owner's is a setting, anyone else's a preference.
  viewModeOf(id: string): Settings['viewMode'] {
    const raw = id === this.ownerId() ? (this.db.prepare("SELECT value FROM settings WHERE key = 'viewMode'").get() as { value: string } | undefined)?.value : undefined
    const mode = raw ? (JSON.parse(raw) as unknown) : this.prefs(id).viewMode
    return mode === 'leve' || mode === 'completo' ? mode : undefined
  }

  prefs(id: string): Partial<Settings> {
    const r = this.db.prepare('SELECT prefs FROM people WHERE id = ?').get(id) as Row | undefined
    try {
      const v = JSON.parse(str(r?.['prefs']) || '{}') as unknown
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<Settings>) : {}
    } catch {
      return {}
    }
  }

  setPrefs(id: string, patch: Partial<Settings>): void {
    this.db.prepare('UPDATE people SET prefs = ? WHERE id = ?').run(JSON.stringify({ ...this.prefs(id), ...patch }), id)
  }

  // Someone with access now (not a removed person).
  person(id: string): Person | undefined {
    const r = this.db.prepare('SELECT * FROM people WHERE id = ? AND removed_at IS NULL').get(id) as Row | undefined
    return r && this.toPerson(r)
  }

  // Everyone who had access and left (purged too): only their names, for what they wrote before.
  formerPeople(): Pick<Person, 'id' | 'name'>[] {
    return (this.db.prepare('SELECT id, name FROM people WHERE removed_at IS NOT NULL ORDER BY created_at').all() as Row[]).map((r) => ({ id: str(r['id']), name: str(r['name']) }))
  }

  // Those removed whose DMs and memories are still kept (an invite can bring them back).
  removedPeople(): (Person & { removedAt: number })[] {
    return (this.db.prepare('SELECT * FROM people WHERE removed_at IS NOT NULL AND purged_at IS NULL ORDER BY removed_at DESC').all() as Row[]).map((r) => ({ ...this.toPerson(r), removedAt: Number(r['removed_at']) }))
  }

  removedPerson(id: string): (Person & { removedAt: number; purgedAt?: number }) | undefined {
    const r = this.db.prepare('SELECT * FROM people WHERE id = ? AND removed_at IS NOT NULL').get(id) as Row | undefined
    return r && { ...this.toPerson(r), removedAt: Number(r['removed_at']), ...(r['purged_at'] ? { purgedAt: Number(r['purged_at']) } : {}) }
  }

  // A new person reads from now on: nothing from before is unread for them.
  addPerson(p: Person): void {
    this.db.prepare('INSERT INTO people (id, name, role, about, created_at, named, access) VALUES (?, ?, ?, ?, ?, 1, ?)').run(p.id, p.name, p.role, p.about, Date.now(), p.access ? JSON.stringify(p.access) : null)
  }

  // A removed person back (re-invited): their DMs and memories are still theirs. One whose data
  // was purged can't come back as themselves (the caller refuses it); the sweep counts from a new removal.
  // Their DM routines come back on or off as they were (the caller schedules the ones on); returns those.
  restorePerson(id: string, patch: { name: string; role: Exclude<Role, 'owner'>; about: string }): string[] {
    this.db.prepare('UPDATE people SET removed_at = NULL, email = NULL, email_by = NULL, email_at = NULL, purged_at = NULL, name = ?, role = ?, about = ? WHERE id = ? AND purged_at IS NULL').run(patch.name, patch.role, patch.about, id)
    // A set-aside channel's stay held: they come back with the channel (restoreChannel), not with the person.
    const live = 'conversation_id NOT IN (SELECT id FROM conversations WHERE archived = 1)'
    const on = (this.db.prepare(`SELECT id FROM routines WHERE owner = ? AND held = 1 AND ${live}`).all(id) as Row[]).map((r) => str(r['id']))
    this.db.prepare(`UPDATE routines SET enabled = COALESCE(held, enabled), held = NULL WHERE owner = ? AND held IS NOT NULL AND ${live}`).run(id)
    return on
  }

  // `named`: they said it themselves (filling in the owner's from the settings isn't that).
  renamePerson(id: string, name: string, named = true): void {
    this.db.prepare(`UPDATE people SET name = ?${named ? ', named = 1' : ''} WHERE id = ?`).run(name, id)
  }

  // Their access ends: keys go now; what they own is handed over by the caller.
  removePerson(id: string): void {
    this.tx(() => {
      this.db.prepare("UPDATE people SET removed_at = ? WHERE id = ? AND role <> 'owner'").run(Date.now(), id)
      // Only the hashes stay, to tell their browsers "you no longer have access" instead of counting a guess.
      this.db.prepare('INSERT OR IGNORE INTO removed_keys (hash, person_id, removed_at) SELECT hash, person_id, ? FROM person_keys WHERE person_id = ?').run(Date.now(), id)
      this.db.prepare('DELETE FROM person_keys WHERE person_id = ?').run(id)
      this.db.prepare('DELETE FROM harness_keys WHERE person_id = ?').run(id) // their harnesses stop at once too
      this.db.prepare('DELETE FROM tasks WHERE owner = ?').run(id) // their to-dos: never started, only theirs
      this.db.prepare('DELETE FROM tuca_leaves WHERE person = ?').run(id) // what they let the Tuca do himself
      if (id !== this.ownerId()) this.db.prepare('DELETE FROM meta WHERE key = ? OR instr(key, ?) = 1').run(`accountSession:${id}`, `storeSubmission:${id}:`)
      if (id !== this.ownerId()) this.removeConnectorAccountsOf(id) // the accounts they connected, and their credentials, never outlast their access
      if (id !== this.ownerId()) this.removeBrowserSites({ personId: id }) // nor does the list of where they signed in (the profiles themselves: Browser.forgetPerson)
    })
  }

  // Keys are kept only as their hash.
  addPersonKey(hash: string, personId: string, label?: string): void {
    this.db.prepare('INSERT INTO person_keys (hash, person_id, label, created_at) VALUES (?, ?, ?, ?)').run(hash, personId, label ?? null, Date.now())
  }

  // A person's own keys, newest first: what each device said it is, and when it was last seen.
  personKeys(personId: string): { hash: string; label: string; createdAt: number; seenAt?: number }[] {
    return (this.db.prepare('SELECT hash, label, created_at, last_seen FROM person_keys WHERE person_id = ? ORDER BY created_at DESC').all(personId) as Row[]).map((r) => ({
      hash: str(r['hash']),
      label: str(r['label']),
      createdAt: Number(r['created_at']),
      ...(r['last_seen'] ? { seenAt: Number(r['last_seen']) } : {})
    }))
  }

  // A device's push handle (a phone's), or none. False: no such key of this person's.
  setKeyPush(personId: string, hash: string, push: { handle: string; tag?: string } | null): boolean {
    return this.db.prepare('UPDATE person_keys SET push = ? WHERE hash = ? AND person_id = ?').run(push ? JSON.stringify(push) : null, hash, personId).changes > 0
  }

  // The phones that take pushes: of these people (unset: everyone still here).
  pushTargets(people?: string[]): { hash: string; personId: string; handle: string; tag?: string }[] {
    const rows = this.db.prepare('SELECT k.hash, k.person_id, k.push FROM person_keys k JOIN people p ON p.id = k.person_id WHERE k.push IS NOT NULL AND p.removed_at IS NULL').all() as Row[]
    const out: { hash: string; personId: string; handle: string; tag?: string }[] = []
    for (const r of rows) {
      if (people && !people.includes(str(r['person_id']))) continue
      try {
        const p = JSON.parse(str(r['push'])) as { handle?: unknown; tag?: unknown }
        if (typeof p.handle === 'string') out.push({ hash: str(r['hash']), personId: str(r['person_id']), handle: p.handle, ...(typeof p.tag === 'string' ? { tag: p.tag } : {}) })
      } catch {
        // a broken one is skipped
      }
    }
    return out
  }

  dropKeyPush(hash: string): void {
    this.db.prepare('UPDATE person_keys SET push = NULL WHERE hash = ?').run(hash)
  }

  // One of a person's keys goes; its browser reads "no access" (removed_keys) instead of counting a guess.
  removePersonKey(personId: string, hash: string): boolean {
    return this.tx(() => {
      if (!this.db.prepare('SELECT 1 FROM person_keys WHERE hash = ? AND person_id = ?').get(hash, personId)) return false
      this.db.prepare('INSERT OR IGNORE INTO removed_keys (hash, person_id, removed_at) SELECT hash, person_id, ? FROM person_keys WHERE hash = ?').run(Date.now(), hash)
      this.db.prepare('DELETE FROM person_keys WHERE hash = ?').run(hash)
      return true
    })
  }

  // The person a key opens, if they still have access; seen now.
  removedKey(hash: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM removed_keys WHERE hash = ?').get(hash)
  }

  personByKey(hash: string): Person | undefined {
    const r = this.db.prepare('SELECT p.* FROM person_keys k JOIN people p ON p.id = k.person_id WHERE k.hash = ? AND p.removed_at IS NULL').get(hash) as Row | undefined
    if (r) this.db.prepare('UPDATE person_keys SET last_seen = ? WHERE hash = ?').run(Date.now(), hash)
    return r && this.toPerson(r)
  }

  // ---------- harness keys (src/core/mcp.ts) ----------

  addHarnessKey(hash: string, personId: string, name: string, level: HarnessLevel): void {
    this.db.prepare('INSERT INTO harness_keys (hash, person_id, name, level, created_at) VALUES (?, ?, ?, ?, ?)').run(hash, personId, name, level, Date.now())
  }

  // A person's harness keys, newest first. The id is the key's hash: it opens nothing.
  harnessKeys(personId: string): HarnessKey[] {
    return (this.db.prepare('SELECT * FROM harness_keys WHERE person_id = ? ORDER BY created_at DESC').all(personId) as Row[]).map((r) => this.toHarnessKey(r))
  }

  removeHarnessKey(personId: string, id: string): boolean {
    return this.tx(() => {
      const gone = this.db.prepare('DELETE FROM harness_keys WHERE hash = ? AND person_id = ?').run(id, personId).changes > 0
      if (gone) this.db.prepare('DELETE FROM mcp_creations WHERE key_hash = ?').run(id)
      return gone
    })
  }

  // The person a harness key acts as, if they still have access, with the key; seen now.
  harnessByKey(hash: string): { person: Person; key: HarnessKey } | undefined {
    const r = this.db.prepare('SELECT k.* FROM harness_keys k JOIN people p ON p.id = k.person_id WHERE k.hash = ? AND p.removed_at IS NULL').get(hash) as Row | undefined
    const person = r ? this.person(str(r['person_id'])) : undefined
    if (!r || !person) return undefined
    const now = Date.now()
    // Seen at most once a minute: a harness calls many times in a row.
    if (!r['last_seen'] || now - Number(r['last_seen']) > 60_000) this.db.prepare('UPDATE harness_keys SET last_seen = ? WHERE hash = ?').run(now, hash)
    return { person, key: this.toHarnessKey({ ...r, last_seen: now }) }
  }

  private toHarnessKey(r: Row): HarnessKey {
    const level = str(r['level'])
    return { id: str(r['hash']), name: str(r['name']), level: isHarnessLevel(level) ? level : 'read', createdAt: Number(r['created_at']), ...(r['last_seen'] ? { seenAt: Number(r['last_seen']) } : {}) }
  }

  // What a key made with an idempotency key (a JSON result), if it did, in the last 7 days.
  mcpCreation(keyHash: string, idem: string): unknown {
    const r = this.db.prepare('SELECT result FROM mcp_creations WHERE key_hash = ? AND idem = ? AND at > ?').get(keyHash, idem, Date.now() - 7 * 86_400_000) as Row | undefined
    if (!r) return undefined
    try {
      return JSON.parse(str(r['result']))
    } catch {
      return undefined
    }
  }

  saveMcpCreation(keyHash: string, idem: string, result: unknown): void {
    this.db.prepare('INSERT OR REPLACE INTO mcp_creations (key_hash, idem, result, at) VALUES (?, ?, ?, ?)').run(keyHash, idem, JSON.stringify(result), Date.now())
    this.db.prepare('DELETE FROM mcp_creations WHERE at < ?').run(Date.now() - 7 * 86_400_000)
  }

  // ---------- invites ----------

  private toInvite(r: Row): Invite {
    return {
      id: str(r['hash']),
      role: str(r['role']) as Invite['role'],
      ...(r['email'] ? { email: str(r['email']) } : {}),
      about: str(r['about']),
      ...(r['name'] ? { name: str(r['name']) } : {}),
      ...(r['restore'] ? { restore: str(r['restore']) } : {}),
      ...(parseAccess(r['access']) ? { access: parseAccess(r['access']) } : {}),
      createdBy: str(r['created_by']),
      createdAt: Number(r['created_at']),
      expiresAt: Number(r['expires_at']),
      ...(r['used_at'] ? { usedAt: Number(r['used_at']), usedBy: str(r['used_by']) } : {})
    }
  }

  saveInvite(i: Omit<Invite, 'usedAt' | 'usedBy'>): void {
    this.db
      .prepare('INSERT INTO invites (hash, role, about, name, restore, created_by, created_at, expires_at, access, email) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(i.id, i.role, i.about, i.name || null, i.restore ?? null, i.createdBy, i.createdAt, i.expiresAt, i.access ? JSON.stringify(i.access) : null, i.email ?? null)
  }

  invites(): Invite[] {
    return (this.db.prepare('SELECT * FROM invites ORDER BY created_at DESC').all() as Row[]).map((r) => this.toInvite(r))
  }

  invite(hash: string): Invite | undefined {
    const r = this.db.prepare('SELECT * FROM invites WHERE hash = ?').get(hash) as Row | undefined
    return r && this.toInvite(r)
  }

  // Single use: true for the one that took it, while it was still good.
  useInvite(hash: string, personId: string, now = Date.now()): boolean {
    const r = this.db.prepare('UPDATE invites SET used_at = ?, used_by = ? WHERE hash = ? AND used_at IS NULL AND expires_at > ?').run(now, personId, hash, now)
    return Number(r.changes) === 1
  }

  removeInvite(hash: string): void {
    this.db.prepare('DELETE FROM invites WHERE hash = ?').run(hash)
  }

  // ---------- delegation, removal ----------

  // Null takes it off: the initials come back.
  setPersonPicture(id: string, picture: string | null): void {
    this.db.prepare('UPDATE people SET picture = ? WHERE id = ?').run(picture, id)
  }

  setAbout(id: string, about: string): void {
    this.db.prepare('UPDATE people SET about = ? WHERE id = ?').run(about, id)
  }

  setRole(id: string, role: Exclude<Role, 'owner'>): void {
    this.db.prepare("UPDATE people SET role = ? WHERE id = ? AND role <> 'owner'").run(role, id)
  }

  // What this person sees; 'all' stores nothing. Cleaned of agents and channels that are gone.
  setPersonAccess(id: string, access: PersonAccess): void {
    const clean = cleanAccess(access, this.agents().map((a) => a.id), this.conversations().filter((c) => c.kind !== 'dm').map((c) => c.id))
    this.db.prepare("UPDATE people SET access = ? WHERE id = ? AND role = 'member'").run(clean.mode === 'all' ? null : JSON.stringify(clean), id)
  }

  // No one is covered by this person any more.
  dropCoversBy(personId: string): void {
    this.db.prepare('UPDATE people SET delegate_to = NULL, delegate_until = NULL WHERE delegate_to = ?').run(personId)
  }

  // Someone answering and approving for this person until then; none ends it.
  setDelegation(personId: string, to?: string, until?: number): void {
    this.db.prepare('UPDATE people SET delegate_to = ?, delegate_until = ? WHERE id = ?').run(to ?? null, to && until ? until : null, personId)
  }

  // What a removed person owned of the team's goes to the Tucano owner: their agents, and their
  // routines outside their DMs. The ones in their DMs are theirs, kept with the DMs: off while
  // they're away (no one else reads there), as they were if they come back. Returns what changed.
  handOver(personId: string): { agents: string[]; routines: string[]; channels: { id: string; to: string }[] } {
    return this.tx(() => {
      const owner = this.ownerId()
      const agents = (this.db.prepare('SELECT id FROM agents WHERE owner = ?').all(personId) as Row[]).map((r) => str(r['id']))
      this.db.prepare('UPDATE agents SET owner = ? WHERE owner = ?').run(owner, personId)
      // Their closed channels first: one passed on takes its routines of theirs to whoever looks after it now; one
      // set aside keeps them theirs, held, as their DMs do (they come back with them).
      const channels = this.leaveChannels(personId)
      for (const c of channels) this.db.prepare('UPDATE routines SET owner = ? WHERE owner = ? AND conversation_id = ?').run(c.to, personId, c.id)
      const inDms = "(conversation_id IN (SELECT id FROM conversations WHERE kind = 'dm' AND owner = ?) OR conversation_id IN (SELECT id FROM conversations WHERE kind = 'channel' AND archived = 1))"
      this.db.prepare(`UPDATE routines SET held = coalesce(held, enabled), enabled = 0, next_at = NULL WHERE owner = ? AND ${inDms}`).run(personId, personId)
      const routines = (this.db.prepare(`SELECT id FROM routines WHERE owner = ? AND NOT ${inDms}`).all(personId, personId) as Row[]).map((r) => str(r['id']))
      this.db.prepare(`UPDATE routines SET owner = ? WHERE owner = ? AND NOT ${inDms}`).run(owner, personId, personId)
      this.db.prepare('DELETE FROM routine_watchers WHERE person_id = ?').run(personId)
      this.db.prepare('DELETE FROM reaches WHERE person_id = ?').run(personId)
      this.db.prepare('DELETE FROM waiting WHERE person_id = ?').run(personId)
      this.db.prepare('DELETE FROM changes WHERE person_id = ?').run(personId)
      this.db.prepare('UPDATE people SET delegate_to = NULL, delegate_until = NULL WHERE delegate_to = ?').run(personId)
      return { agents, routines: [...routines, ...channels.flatMap((c) => (this.db.prepare('SELECT id FROM routines WHERE conversation_id = ? AND owner = ?').all(c.id, c.to) as Row[]).map((r) => str(r['id'])))], channels }
    })
  }

  // A removed person's closed channels. One they looked after goes to whoever has been in it the longest, and
  // they leave it; one where they were the only person stays theirs, set aside, and goes with their DMs (or comes
  // back with them); from the others they just leave. A pair stays as it is, read by the one who is left.
  // Returns the channels that changed hands, and the ones set aside.
  private leaveChannels(personId: string): { id: string; to: string }[] {
    const passed: { id: string; to: string }[] = []
    for (const c of this.channelsOf(personId)) {
      if (c.pair) continue
      const others = this.channelPeople(c.id).filter((p) => p.id !== personId)
      if (!others.length) {
        this.setArchived(c.id, true)
        continue
      }
      this.db.prepare('DELETE FROM conversation_people WHERE conversation_id = ? AND person_id = ?').run(c.id, personId)
      if (c.keeper) {
        this.setChannelKeeper(c.id, others[0]!.id)
        passed.push({ id: c.id, to: others[0]!.id })
      }
    }
    return passed
  }

  // The people removed before `before` whose DMs and memories are still kept.
  purgeable(before: number): string[] {
    return (this.db.prepare('SELECT id FROM people WHERE removed_at IS NOT NULL AND removed_at < ? AND purged_at IS NULL').all(before) as Row[]).map((r) => str(r['id']))
  }

  // A removed person's DMs (with everything in them: messages, files, routines, approvals, questions,
  // services, notes made there) and what's theirs alone (memories, unread, preferences, invites that
  // would bring them back) go for good; their name stays, for what they said in channels and the
  // team's log. Returns the DMs deleted, their routines, and the files (artifacts) to delete from disk.
  purgePerson(personId: string, now = Date.now()): { dms: string[]; routines: { id: string; conversationId: string }[]; artifacts: { id: string; name: string }[]; appPages: string[] } {
    return this.tx(() => {
      const dms = (this.db.prepare("SELECT id FROM conversations WHERE kind = 'dm' AND owner = ?").all(personId) as Row[]).map((r) => str(r['id']))
      // A closed channel where they are the only person left is theirs alone, as a DM is: it goes too. A pair
      // stays while the other person is there, without them in it.
      for (const c of this.channelsOf(personId)) {
        const others = this.channelPeople(c.id).filter((p) => p.id !== personId && this.person(p.id))
        if (!others.length) dms.push(c.id)
      }
      const inDms = `(${dms.map(() => '?').join(', ') || "''"})`
      const artifacts = (this.db.prepare(`SELECT id, name FROM artifacts WHERE conversation_id IN ${inDms}`).all(...dms) as Row[]).map((r) => ({ id: str(r['id']), name: str(r['name']) }))
      const routines = (this.db.prepare(`SELECT id, conversation_id FROM routines WHERE conversation_id IN ${inDms}`).all(...dms) as Row[]).map((r) => ({ id: str(r['id']), conversationId: str(r['conversation_id']) }))
      this.db.prepare(`DELETE FROM artifacts WHERE conversation_id IN ${inDms}`).run(...dms)
      this.db.prepare(`DELETE FROM routines WHERE conversation_id IN ${inDms}`).run(...dms)
      this.db.prepare(`DELETE FROM approvals WHERE conversation_id IN ${inDms}`).run(...dms)
      this.db.prepare(`DELETE FROM services WHERE conversation_id IN ${inDms}`).run(...dms)
      this.db.prepare(`DELETE FROM memories WHERE scope = ? OR private_to = ? OR conversation_id IN ${inDms}`).run(`person:${personId}`, personId, ...dms)
      const appPages = dms.flatMap((id) => this.removeMiniAppsIn(id)) // their pages go from the disk (core/index.ts purged)
      this.db.prepare('DELETE FROM mini_app_pins WHERE person_id = ?').run(personId)
      for (const id of dms) this.deleteConversation(id) // messages, members, questions, read state go with it
      this.db.prepare('DELETE FROM read_state WHERE person_id = ?').run(personId)
      this.db.prepare('DELETE FROM unread WHERE person_id = ?').run(personId)
      this.db.prepare('DELETE FROM telemetry_people WHERE person_id = ?').run(personId)
      this.db.prepare('DELETE FROM routine_watchers WHERE person_id = ?').run(personId)
      this.db.prepare('DELETE FROM invites WHERE restore = ? AND used_at IS NULL').run(personId)
      this.db.prepare("UPDATE people SET purged_at = ?, email = NULL, email_by = NULL, email_at = NULL, prefs = '{}', about = '', delegate_to = NULL, delegate_until = NULL WHERE id = ? AND removed_at IS NOT NULL").run(now, personId)
      return { dms, routines, artifacts, appPages }
    })
  }

  // What was deleted leaves the files too: the pages that held it are rebuilt and the write-ahead
  // log emptied (a purge's deletes would otherwise linger on disk until overwritten). Rare: a purge.
  scrub(): void {
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE); VACUUM; PRAGMA wal_checkpoint(TRUNCATE);')
    // A copy being written still reads the old pages, which keeps them on disk: they go when it ends (backupAside).
    this.scrubLeft = this.copying > 0
  }

  // ---------- questions ----------

  private toQuestion(r: Row): Question {
    return {
      id: str(r['id']),
      conversationId: str(r['conversation_id']),
      ...(r['thread_id'] ? { threadId: str(r['thread_id']) } : {}),
      agentId: str(r['agent_id']),
      text: str(r['text']),
      askedTo: str(r['asked_to']),
      requestedBy: str(r['requested_by']),
      ...(r['confirm_state'] ? { confirm: str(r['confirm_state']) as Question['confirm'] } : {}),
      state: str(r['state']) as Question['state'],
      deadlineAt: Number(r['deadline_at']),
      ...(r['told_at'] ? { toldAt: Number(r['told_at']) } : {}),
      ...(r['answered_by'] ? { answeredBy: str(r['answered_by']) } : {}),
      ...(r['answered_at'] ? { answeredAt: Number(r['answered_at']) } : {}),
      createdAt: Number(r['created_at'])
    }
  }

  saveQuestion(q: Question): void {
    this.db
      .prepare(
        `INSERT INTO questions (id, conversation_id, thread_id, agent_id, text, asked_to, requested_by, confirm_state, state, deadline_at, told_at, answered_by, answered_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET confirm_state = excluded.confirm_state, state = excluded.state, deadline_at = excluded.deadline_at, told_at = excluded.told_at, answered_by = excluded.answered_by, answered_at = excluded.answered_at`
      )
      .run(q.id, q.conversationId, q.threadId ?? null, q.agentId, q.text, q.askedTo, q.requestedBy, q.confirm ?? null, q.state, q.deadlineAt, q.toldAt ?? null, q.answeredBy ?? null, q.answeredAt ?? null, q.createdAt)
  }

  question(id: string): Question | undefined {
    const r = this.db.prepare('SELECT * FROM questions WHERE id = ?').get(id) as Row | undefined
    return r && this.toQuestion(r)
  }

  // Answered since `since`, newest first.
  answeredQuestions(since: number): Question[] {
    return (this.db.prepare("SELECT * FROM questions WHERE state = 'answered' AND answered_at >= ? ORDER BY answered_at DESC").all(since) as Row[]).map((r) => this.toQuestion(r))
  }

  openQuestions(): Question[] {
    return (this.db.prepare("SELECT * FROM questions WHERE state = 'open' ORDER BY created_at").all() as Row[]).map((r) => this.toQuestion(r))
  }

  // ---------- agents writing first (src/core/reach.ts) ----------

  reaches(personId: string): ReachRow[] {
    return (this.db.prepare('SELECT * FROM reaches WHERE person_id = ? ORDER BY at').all(personId) as Row[]).map((r) => ({
      key: str(r['key']),
      state: str(r['state']) as ReachRow['state'],
      at: Number(r['at']),
      ...(r['conversation_id'] ? { conversationId: str(r['conversation_id']) } : {}),
      ...(r['message_id'] ? { messageId: str(r['message_id']) } : {}),
      ...(r['held_at'] ? { heldAt: Number(r['held_at']) } : {})
    }))
  }

  saveReach(personId: string, r: ReachRow): void {
    this.db
      .prepare('INSERT INTO reaches (person_id, key, state, conversation_id, message_id, held_at, at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (person_id, key) DO UPDATE SET state = excluded.state, conversation_id = excluded.conversation_id, message_id = excluded.message_id, held_at = excluded.held_at, at = excluded.at')
      .run(personId, r.key, r.state, r.conversationId ?? null, r.messageId ?? null, r.heldAt ?? null, r.at)
  }

  dropReachesBefore(at: number): void {
    this.db.prepare("DELETE FROM reaches WHERE at < ? AND state <> 'muted'").run(at)
  }

  // What a person wrote since a time, everywhere, newest first: their own words, not what a harness sent as them.
  wroteSince(personId: string, since: number, limit: number): Message[] {
    return (this.db.prepare("SELECT * FROM visible_messages WHERE author_id = ? AND author_kind = 'person' AND at >= ? AND via IS NULL ORDER BY at DESC LIMIT ?").all(personId, since, limit) as Row[]).map((r) => this.toMessage(r))
  }

  // The first agent that answered a message, wherever the answer went (its thread, or the conversation).
  answeredBy(m: Message): string | undefined {
    const r = this.db.prepare("SELECT author_id FROM visible_messages WHERE conversation_id = ? AND at >= ? AND author_kind = 'agent' AND json_extract(run, '$.replyTo') = ? ORDER BY at LIMIT 1").get(m.conversationId, m.at, m.id) as Row | undefined
    return r && str(r['author_id'])
  }

  // How a routine's last runs ended, newest first.
  routineReplies(routineId: string, limit: number): Message[] {
    const asks = this.db.prepare("SELECT id, conversation_id, at FROM visible_messages WHERE author_kind = 'routine' AND author_id = ? ORDER BY at DESC LIMIT ?").all(routineId, limit) as Row[]
    const reply = this.db.prepare("SELECT * FROM visible_messages WHERE conversation_id = ? AND at >= ? AND author_kind = 'agent' AND json_extract(run, '$.routineAsk') = ? ORDER BY at LIMIT 1")
    return asks.flatMap((a) => {
      const r = reply.get(str(a['conversation_id']), Number(a['at']), str(a['id'])) as Row | undefined
      return r ? [this.toMessage(r)] : []
    })
  }

  // ---------- answers that got old (src/core/stale.ts) ----------

  // Stretches of conversation with something said after what was read of them, quiet since `before`. A thread is
  // one; so is a conversation's talk outside threads, or each message that opens one where it answers in threads.
  quietStretches(before: number, since: number): Stretch[] {
    const rows = this.db
      .prepare(
        `SELECT t.conversation_id, t.stretch, t.last, COALESCE(r.until, 0) AS until FROM (
           SELECT m.conversation_id, CASE WHEN m.thread_id IS NOT NULL THEN m.thread_id WHEN c.threads THEN m.id ELSE '' END AS stretch, MAX(m.at) AS last
           FROM conversations c CROSS JOIN visible_messages m ON m.conversation_id = c.id
           WHERE COALESCE(c.archived, 0) = 0 AND m.at > ? AND m.author_kind <> 'system' GROUP BY 1, 2
         ) t LEFT JOIN stale_read r ON r.conversation_id = t.conversation_id AND r.stretch = t.stretch
         WHERE t.last < ? AND t.last > COALESCE(r.until, 0) ORDER BY t.last`
      )
      .all(since, before) as Row[]
    return rows.map((r) => ({ conversationId: str(r['conversation_id']), stretch: str(r['stretch']), last: Number(r['last']), until: Number(r['until']) }))
  }

  saveStaleRead(s: Pick<Stretch, 'conversationId' | 'stretch'>, until: number): void {
    this.db.prepare('INSERT INTO stale_read (conversation_id, stretch, until) VALUES (?, ?, ?) ON CONFLICT (conversation_id, stretch) DO UPDATE SET until = excluded.until').run(s.conversationId, s.stretch, until)
  }

  private toWaiting(r: Row): Waiting {
    return { id: str(r['id']), personId: str(r['person_id']), conversationId: str(r['conversation_id']), messageId: str(r['message_id']), ...(r['agent_id'] ? { agentId: str(r['agent_id']) } : {}), who: str(r['who']), wants: str(r['wants']), told: str(r['told']), said: str(r['said']), state: str(r['state']) as Waiting['state'], at: Number(r['at']) }
  }

  // Newest first.
  openWaiting(personId: string, since: number): Waiting[] {
    return (this.db.prepare("SELECT * FROM waiting WHERE state = 'open' AND person_id = ? AND at > ? ORDER BY at DESC").all(personId, since) as Row[]).map((r) => this.toWaiting(r))
  }

  waiting(id: string): Waiting | undefined {
    const r = this.db.prepare('SELECT * FROM waiting WHERE id = ?').get(id) as Row | undefined
    return r && this.toWaiting(r)
  }

  saveWaiting(w: Waiting): void {
    this.db
      .prepare(
        'INSERT INTO waiting (id, person_id, conversation_id, message_id, agent_id, who, wants, told, said, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET conversation_id = excluded.conversation_id, message_id = excluded.message_id, agent_id = excluded.agent_id, who = excluded.who, wants = excluded.wants, told = excluded.told, said = excluded.said, state = excluded.state, at = excluded.at'
      )
      .run(w.id, w.personId, w.conversationId, w.messageId, w.agentId ?? null, w.who, w.wants, w.told, w.said, w.state, w.at)
  }

  private toChange(r: Row): Change {
    return { id: str(r['id']), personId: str(r['person_id']), conversationId: str(r['conversation_id']), messageId: str(r['message_id']), what: str(r['what']), said: str(r['said']), at: Number(r['at']) }
  }

  // The changes not looked at yet against who is waiting, oldest first.
  newChanges(personId: string, since: number): Change[] {
    return (this.db.prepare('SELECT * FROM changes WHERE matched = 0 AND person_id = ? AND at > ? ORDER BY at').all(personId, since) as Row[]).map((r) => this.toChange(r))
  }

  change(id: string): Change | undefined {
    const r = this.db.prepare('SELECT * FROM changes WHERE id = ?').get(id) as Row | undefined
    return r && this.toChange(r)
  }

  saveChange(c: Change): void {
    this.db.prepare('INSERT OR IGNORE INTO changes (id, person_id, conversation_id, message_id, what, said, at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(c.id, c.personId, c.conversationId, c.messageId, c.what, c.said, c.at)
  }

  changeMatched(id: string): void {
    this.db.prepare('UPDATE changes SET matched = 1 WHERE id = ?').run(id)
  }

  private toMatch(r: Row): Match {
    return { changeId: str(r['change_id']), waitingId: str(r['waiting_id']), verdict: str(r['verdict']) as Match['verdict'], missing: str(r['missing']), state: str(r['state']) as Match['state'], at: Number(r['at']) }
  }

  // Each change and who it answers, once ever.
  saveMatch(m: Match): void {
    this.db.prepare('INSERT INTO change_matches (change_id, waiting_id, verdict, missing, state, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (change_id, waiting_id) DO UPDATE SET state = excluded.state, at = excluded.at').run(m.changeId, m.waitingId, m.verdict, m.missing, m.state, m.at)
  }

  matches(personId: string, state: Match['state']): Match[] {
    return (this.db.prepare('SELECT m.* FROM change_matches m JOIN changes c ON c.id = m.change_id WHERE c.person_id = ? AND m.state = ? ORDER BY c.at, m.at').all(personId, state) as Row[]).map((r) => this.toMatch(r))
  }

  dropStaleBefore(waiting: number, changes: number): void {
    this.db.prepare('DELETE FROM waiting WHERE at < ?').run(waiting)
    this.db.prepare('DELETE FROM changes WHERE at < ?').run(changes)
    this.db.prepare('DELETE FROM stale_read WHERE until < ?').run(changes)
  }

  // ---------- jobs (src/core/jobs.ts) ----------

  saveJob(j: Job): void {
    if (!this.conversationOwner(j.conversationId)) return
    this.db.prepare('INSERT INTO jobs (id, conversation_id, state, data, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state, data = excluded.data').run(j.id, j.conversationId, j.state, JSON.stringify(j), j.createdAt)
  }

  job(id: string): Job | undefined {
    const r = this.db.prepare('SELECT data FROM jobs WHERE id = ?').get(id) as { data: string } | undefined
    if (!r) return undefined
    try {
      return JSON.parse(r.data) as Job
    } catch {
      return undefined
    }
  }

  // ---------- commands left running (src/core/background.ts) ----------

  saveBackground(b: Background): void {
    if (!this.conversationOwner(b.conversationId)) return
    this.db.prepare('INSERT INTO background (id, conversation_id, state, told, data, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state, told = excluded.told, data = excluded.data').run(b.id, b.conversationId, b.state, b.told ? 1 : 0, JSON.stringify(b), b.startedAt)
  }

  background(id: string): Background | undefined {
    const r = this.db.prepare('SELECT data FROM background WHERE id = ?').get(id) as { data: string } | undefined
    return r && (JSON.parse(r.data) as Background)
  }

  // Those still running, or ended with their agent not called back yet.
  openBackground(): Background[] {
    return (this.db.prepare('SELECT data FROM background WHERE told = 0 ORDER BY created_at').all() as { data: string }[]).map((r) => JSON.parse(r.data) as Background)
  }

  // ---------- separate copies of a project (src/core/work-copies.ts) ----------

  // One opened already stays whose it was.
  addWorkCopy(c: WorkCopy): void {
    this.db.prepare('INSERT OR IGNORE INTO work_copies (id, agent_id, conversation_id, data, created_at) VALUES (?, ?, ?, ?, ?)').run(c.id, c.agentId, c.conversationId, JSON.stringify(c), c.createdAt)
  }

  workCopies(): WorkCopy[] {
    return (this.db.prepare('SELECT data FROM work_copies ORDER BY created_at').all() as { data: string }[]).map((r) => JSON.parse(r.data) as WorkCopy)
  }

  workCopiesOf(agentId: string, conversationId: string): WorkCopy[] {
    return (this.db.prepare('SELECT data FROM work_copies WHERE agent_id = ? AND conversation_id = ? ORDER BY created_at').all(agentId, conversationId) as { data: string }[]).map((r) => JSON.parse(r.data) as WorkCopy)
  }

  saveWorkCopy(c: WorkCopy): void {
    this.db.prepare('UPDATE work_copies SET data = ? WHERE id = ?').run(JSON.stringify(c), c.id)
  }

  dropWorkCopy(id: string): void {
    this.db.prepare('DELETE FROM work_copies WHERE id = ?').run(id)
  }

  // ---------- delegations ----------

  private toDelegation(r: Row): Delegation {
    return {
      id: str(r['id']),
      from: str(r['from_agent']),
      to: str(r['to_agent']),
      conversationId: str(r['conversation_id']),
      rootId: str(r['root_id']),
      ...(r['thread_id'] ? { threadId: str(r['thread_id']) } : {}),
      originConversationId: str(r['origin_conversation_id']),
      ...(r['blocked'] ? { blocked: str(r['blocked']) } : {}),
      ...(r['origin_thread_id'] ? { originThreadId: str(r['origin_thread_id']) } : {}),
      originMessageId: str(r['origin_message_id']),
      requestedBy: str(r['requested_by']),
      text: str(r['text']),
      ...(r['subject'] ? { subject: str(r['subject']) } : {}),
      ...(r['piece'] ? { piece: str(r['piece']) } : {}),
      ...(r['done'] ? { done: str(r['done']) } : {}),
      ...(r['due_at'] ? { dueAt: Number(r['due_at']) } : {}),
      state: str(r['state']) as Delegation['state'],
      ...(r['asking'] ? { asking: str(r['asking']) } : {}),
      ...(r['asking_told'] === 1 ? { askingTold: true } : {}),
      ...(r['parked_told'] === 1 ? { parkedTold: true } : {}),
      ...(Number(r['nudges'] ?? 0) ? { nudges: Number(r['nudges']) } : {}),
      ...(r['result'] ? { result: str(r['result']) } : {}),
      ...(r['told'] === 1 ? { told: true } : {}),
      ...(r['late_told'] === 1 ? { lateTold: true } : {}),
      ...(r['approval'] ? { approval: str(r['approval']) } : {}),
      ...(r['private'] === 1 ? { private: true as const } : {}),
      ...(r['askers'] ? { askers: idList(r['askers']) } : {}),
      ...(r['missed'] ? { missed: str(r['missed']) } : {}),
      createdAt: Number(r['created_at']),
      ...(r['ended_at'] ? { endedAt: Number(r['ended_at']) } : {})
    }
  }

  saveDelegation(d: Delegation): void {
    this.db
      .prepare(
        `INSERT INTO delegations (id, from_agent, to_agent, conversation_id, root_id, thread_id, origin_conversation_id, origin_thread_id, origin_message_id, requested_by, text, done, due_at, state, asking, asking_told, parked_told, nudges, result, told, late_told, approval, private, created_at, ended_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET origin_conversation_id = excluded.origin_conversation_id, origin_thread_id = excluded.origin_thread_id, origin_message_id = excluded.origin_message_id, requested_by = excluded.requested_by, text = excluded.text, done = excluded.done, due_at = excluded.due_at, state = excluded.state, asking = excluded.asking, asking_told = excluded.asking_told, parked_told = excluded.parked_told, nudges = excluded.nudges, result = excluded.result, told = excluded.told, late_told = excluded.late_told, approval = excluded.approval, created_at = excluded.created_at, ended_at = excluded.ended_at`
      )
      .run(d.id, d.from, d.to, d.conversationId, d.rootId, d.threadId ?? null, d.originConversationId, d.originThreadId ?? null, d.originMessageId, d.requestedBy, d.text, d.done ?? null, d.dueAt ?? null, d.state, d.asking ?? null, d.asking && d.askingTold ? 1 : 0, d.parkedTold ? 1 : 0, d.nudges ?? 0, d.result ?? null, d.told ? 1 : 0, d.lateTold ? 1 : 0, d.approval ?? null, d.private ? 1 : 0, d.createdAt, d.endedAt ?? null)
    this.db.prepare('UPDATE delegations SET blocked = ?, askers = ?, missed = ?, subject = ?, piece = ? WHERE id = ?').run(d.blocked?.trim() || null, d.askers?.length ? JSON.stringify(d.askers) : null, d.missed ?? null, d.subject ?? null, d.piece ?? null, d.id)
  }

  delegation(id: string): Delegation | undefined {
    const r = this.db.prepare('SELECT * FROM delegations WHERE id = ?').get(id) as Row | undefined
    return r && this.toDelegation(r)
  }

  // The one whose thread `rootId` opened.
  delegationAt(rootId: string): Delegation | undefined {
    const r = this.db.prepare('SELECT * FROM delegations WHERE root_id = ?').get(rootId) as Row | undefined
    return r && this.toDelegation(r)
  }

  // ---------- the board's to-dos ----------

  tasks(owner: string): Task[] {
    return (this.db.prepare('SELECT * FROM tasks WHERE owner = ? ORDER BY position, created_at').all(owner) as Row[]).map((r) => ({
      id: str(r['id']),
      owner: str(r['owner']),
      title: str(r['title']),
      ...(r['notes'] ? { notes: str(r['notes']) } : {}),
      ...(r['agent_id'] ? { agentId: str(r['agent_id']) } : {}),
      ...(r['conversation_id'] ? { conversationId: str(r['conversation_id']) } : {}),
      ...(r['due_at'] ? { dueAt: Number(r['due_at']) } : {}),
      position: Number(r['position']),
      createdAt: Number(r['created_at'])
    }))
  }

  task(id: string): Task | undefined {
    const r = this.db.prepare('SELECT owner FROM tasks WHERE id = ?').get(id) as Row | undefined
    return r ? this.tasks(str(r['owner'])).find((t) => t.id === id) : undefined
  }

  saveTask(t: Task): void {
    this.db
      .prepare(
        `INSERT INTO tasks (id, owner, title, notes, agent_id, conversation_id, due_at, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET title = excluded.title, notes = excluded.notes, agent_id = excluded.agent_id, conversation_id = excluded.conversation_id, due_at = excluded.due_at, position = excluded.position`
      )
      .run(t.id, t.owner, t.title, t.notes ?? null, t.agentId ?? null, t.conversationId ?? null, t.dueAt ?? null, t.position, t.createdAt)
  }

  removeTask(id: string): void {
    this.db.prepare('DELETE FROM tasks WHERE id = ?').run(id)
  }

  // Open, or ended since `since`: what a screen shows as going on, newest first.
  liveDelegations(since: number): Delegation[] {
    return (this.db.prepare("SELECT * FROM delegations WHERE state = 'open' OR ended_at >= ? ORDER BY created_at DESC").all(since) as Row[]).map((r) => this.toDelegation(r))
  }

  openDelegations(): Delegation[] {
    return (this.db.prepare("SELECT * FROM delegations WHERE state = 'open' ORDER BY created_at").all() as Row[]).map((r) => this.toDelegation(r))
  }

  // What whoever asked hasn't heard yet: an end, a question left waiting, a deadline gone by.
  untoldDelegations(now: number): Delegation[] {
    const rows = this.db.prepare("SELECT * FROM delegations WHERE (state <> 'open' AND told = 0) OR (state = 'open' AND asking IS NOT NULL AND asking_told = 0) OR (state = 'open' AND due_at IS NOT NULL AND due_at < ? AND late_told = 0) ORDER BY created_at").all(now) as Row[]
    return rows.map((r) => this.toDelegation(r))
  }

  openDelegationsFrom(from: string, originConversationId: string, originThreadId?: string): Delegation[] {
    return this.delegationsAtOrigin(from, originConversationId, originThreadId, true)
  }

  // What `from` asked for from one place (a conversation, or a thread of it), oldest first.
  delegationsFrom(from: string, originConversationId: string, originThreadId?: string): Delegation[] {
    return this.delegationsAtOrigin(from, originConversationId, originThreadId, false)
  }

  private delegationsAtOrigin(from: string, originConversationId: string, originThreadId: string | undefined, open: boolean): Delegation[] {
    const thread = originThreadId ? 'origin_thread_id = ?' : 'origin_thread_id IS NULL'
    const state = open ? " AND state = 'open'" : ''
    const rows = this.db.prepare(`SELECT * FROM delegations WHERE from_agent = ? AND origin_conversation_id = ? AND ${thread}${state} ORDER BY created_at`).all(from, originConversationId, ...(originThreadId ? [originThreadId] : [])) as Row[]
    return rows.map((r) => this.toDelegation(r))
  }

  // ---------- activity ----------

  addActivity(e: Omit<ActivityEntry, 'id' | 'at'> & { at?: number }): ActivityEntry {
    const entry: ActivityEntry = { id: randomUUID(), at: e.at ?? Date.now(), ...(e.personId ? { personId: e.personId } : {}), kind: e.kind, ...(e.target ? { target: e.target } : {}), ...(e.detail ? { detail: e.detail } : {}) }
    this.db.prepare('INSERT INTO activity (id, at, person_id, kind, target, detail) VALUES (?, ?, ?, ?, ?, ?)').run(entry.id, entry.at, entry.personId ?? null, entry.kind, entry.target ?? null, entry.detail ? JSON.stringify(entry.detail) : null)
    return entry
  }

  // Newest first, a page at a time: `before` is the last page's oldest time. `kind` matches a
  // whole kind ('approval.decided') or a family ('approval').
  activity(f: { personId?: string; kind?: string; before?: number; limit?: number } = {}): ActivityEntry[] {
    const where: string[] = []
    const args: (string | number)[] = []
    if (f.personId) where.push('person_id = ?'), args.push(f.personId)
    if (f.kind) where.push('(kind = ? OR kind LIKE ?)'), args.push(f.kind, `${f.kind}.%`)
    if (f.before !== undefined) where.push('at < ?'), args.push(f.before)
    const limit = Math.min(Math.max(1, Math.floor(f.limit ?? 50)), 200)
    const rows = this.db.prepare(`SELECT * FROM activity${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY at DESC, rowid DESC LIMIT ${limit}`).all(...args) as Row[]
    return rows.map((r) => ({
      id: str(r['id']),
      at: Number(r['at']),
      ...(r['person_id'] ? { personId: str(r['person_id']) } : {}),
      kind: str(r['kind']),
      ...(r['target'] ? { target: str(r['target']) } : {}),
      ...(r['detail'] ? { detail: JSON.parse(str(r['detail'])) as Record<string, unknown> } : {})
    }))
  }
}
