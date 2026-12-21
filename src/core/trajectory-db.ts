// The index of the Trajectory (trajectory.db): the tree of what each reply did, the payloads of
// requests, responses and tool calls, and the notes people wrote on any node. Rows in, rows out:
// who may read it is decided by the core (src/core/index.ts), never here.
//
// It lives in a database of its own, as docs.db does: a reply's payloads are ten to a hundred times
// the size of a chat row, and losing this file degrades a page, not the app.
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import {
  TRAJECTORY_NOTES_PAGE,
  TRAJECTORY_PAGE,
  TRAJECTORY_PAGE_MAX,
  TRAJECTORY_RETENTION_DEFAULT_DAYS,
  trajectoryRetentionMs,
  type TrajectoryNode,
  type TrajectoryNodeInput,
  type TrajectoryNodeKind,
  type TrajectoryNote,
  type TrajectoryNotesPage,
  type TrajectoryNotesQuery,
  type TrajectoryQuery,
  type TrajectoryStatus,
  type TrajectoryTree
} from '../shared/trajectory'

type Row = Record<string, unknown>
type Stmt = ReturnType<DatabaseSync['prepare']>

const KIND: ReadonlySet<string> = new Set<TrajectoryNodeKind>(['job', 'reply', 'attempt', 'request', 'response', 'step', 'call'])
const STATUS: ReadonlySet<string> = new Set<TrajectoryStatus>(['running', 'done', 'error'])

const text = (v: unknown): string => String(v ?? '')
const orNull = (v: unknown): string | null => (v == null ? null : String(v))
const orNumber = (v: unknown): number | null => (v == null ? null : Number(v))
const kindOf = (v: unknown): TrajectoryNodeKind => (KIND.has(String(v)) ? (String(v) as TrajectoryNodeKind) : 'step')
const statusOf = (v: unknown): TrajectoryStatus | null => (STATUS.has(String(v)) ? (String(v) as TrajectoryStatus) : null)
const pageSize = (n: number | undefined, max: number): number => Math.min(Math.max(1, Math.trunc(n ?? max)), max)

// On a running app: how often, and how many rows at most, an expired payload is swept (prunePayloads).
const PRUNE_INTERVAL_MS = 60 * 60 * 1000
const PRUNE_BATCH = 500

const NODE_COLUMNS = 'n.id, n.key, n.parent_id, n.kind, n.conversation_id, n.thread_id, n.message_id, n.agent_id, n.attempt, n.title, n.detail, n.tool, n.status, n.at, n.ended_at, n.ms, n.seq, n.checked_by, n.checked_at'

const toNode = (r: Row): TrajectoryNode => ({
  id: text(r['id']),
  key: text(r['key']),
  parentId: orNull(r['parent_id']),
  kind: kindOf(r['kind']),
  conversationId: text(r['conversation_id']),
  messageId: orNull(r['message_id']),
  agentId: orNull(r['agent_id']),
  title: text(r['title']),
  detail: orNull(r['detail']),
  tool: orNull(r['tool']),
  status: statusOf(r['status']),
  at: Number(r['at'] ?? 0),
  endedAt: orNumber(r['ended_at']),
  ms: orNumber(r['ms']),
  seq: Number(r['seq'] ?? 0),
  checkedBy: orNull(r['checked_by']),
  checkedAt: orNumber(r['checked_at']),
  noteCount: Number(r['note_count'] ?? 0),
  hasBlob: r['blob_bytes'] != null,
  blobBytes: orNumber(r['blob_bytes']),
  blobCut: Number(r['blob_cut'] ?? 0) === 1
})

const toNote = (r: Row): TrajectoryNote => ({
  id: text(r['id']),
  nodeId: text(r['node_id']),
  personId: text(r['person_id']),
  text: text(r['text']),
  at: Number(r['at'] ?? 0),
  editedAt: orNumber(r['edited_at']),
  ...(r['node_key'] == null
    ? {}
    : {
        nodeKey: text(r['node_key']),
        nodeTitle: text(r['node_title']),
        conversationId: text(r['conversation_id']),
        ...(r['node_at'] == null ? {} : { nodeAt: Number(r['node_at']) }),
        ...(r['agent_id'] == null ? {} : { agentId: text(r['agent_id']) }),
        ...(r['message_id'] == null ? {} : { messageId: text(r['message_id']) })
      })
})

export class TrajectoryIndex {
  private db: DatabaseSync
  // Prepared once per SQL text: the hot path runs inside the reply loop, so a statement is kept
  // instead of parsed again on every call. The set of texts is bounded: the fixed ones here plus
  // the filter shapes of nodes and notes.
  private stmts = new Map<string, Stmt>()
  private lastPrune = 0

  constructor(path: string, private now: () => number = Date.now, private days: () => unknown = () => TRAJECTORY_RETENTION_DEFAULT_DAYS) {
    this.db = new DatabaseSync(path)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS trajectory_nodes (
        id TEXT PRIMARY KEY,
        key TEXT NOT NULL UNIQUE,
        parent_id TEXT,
        kind TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        thread_id TEXT,
        message_id TEXT,
        agent_id TEXT,
        attempt INTEGER,
        title TEXT NOT NULL DEFAULT '',
        detail TEXT,
        tool TEXT,
        status TEXT,
        at INTEGER NOT NULL,
        ended_at INTEGER,
        ms INTEGER,
        seq INTEGER NOT NULL,
        checked_by TEXT,
        checked_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS trajectory_by_conversation ON trajectory_nodes (conversation_id, seq);
      CREATE INDEX IF NOT EXISTS trajectory_by_thread ON trajectory_nodes (thread_id, seq);
      CREATE INDEX IF NOT EXISTS trajectory_by_message ON trajectory_nodes (message_id, seq);
      CREATE INDEX IF NOT EXISTS trajectory_by_parent ON trajectory_nodes (parent_id, seq);
      CREATE INDEX IF NOT EXISTS trajectory_by_seq ON trajectory_nodes (seq);
      CREATE TABLE IF NOT EXISTS trajectory_blobs (node_id TEXT PRIMARY KEY, text TEXT NOT NULL, bytes INTEGER NOT NULL, cut INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS trajectory_notes (id TEXT PRIMARY KEY, node_id TEXT NOT NULL, person_id TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, edited_at INTEGER);
      CREATE INDEX IF NOT EXISTS trajectory_notes_by_node ON trajectory_notes (node_id, at);
      CREATE INDEX IF NOT EXISTS trajectory_notes_by_at ON trajectory_notes (at);
    `)
    // A file made before a column existed gets it here.
    for (const [c, t] of [
      ['thread_id', 'TEXT'],
      ['attempt', 'INTEGER'],
      ['checked_by', 'TEXT'],
      ['checked_at', 'INTEGER']
    ] as const)
      this.ensureColumn('trajectory_nodes', c, t)
    // Payloads written before the column existed take the time of the node they belong to.
    if (this.ensureColumn('trajectory_blobs', 'at', 'INTEGER'))
      this.db.exec('UPDATE trajectory_blobs SET at = COALESCE((SELECT n.at FROM trajectory_nodes n WHERE n.id = trajectory_blobs.node_id), 0) WHERE at IS NULL')
    this.db.exec('CREATE INDEX IF NOT EXISTS trajectory_blobs_by_at ON trajectory_blobs (at)')
    this.sweepExpired()
    this.lastPrune = this.now()
  }

  // How long a payload is kept, from the configured days (1 to 365, default 30).
  private ttl(): number {
    return trajectoryRetentionMs(this.days())
  }

  // Drops the payloads past the configured days; `limit` bounds one batch.
  sweepExpired(limit?: number): number {
    return this.prunePayloads(this.now() - this.ttl(), limit)
  }

  // The retention days changed: sweep right away with the new cutoff (one bounded batch).
  retentionChanged(limit: number = PRUNE_BATCH): number {
    this.lastPrune = this.now()
    return this.sweepExpired(limit)
  }

  private stmt(sql: string): Stmt {
    let s = this.stmts.get(sql)
    if (!s) {
      s = this.db.prepare(sql)
      this.stmts.set(sql, s)
    }
    return s
  }

  private ensureColumn(table: string, column: string, type: string): boolean {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Row[]
    if (cols.some((c) => c['name'] === column)) return false
    this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
    return true
  }

  close(): void {
    this.stmts.clear()
    this.db.close()
  }

  private selectNode(where = ''): string {
    return `SELECT ${NODE_COLUMNS}, (SELECT count(*) FROM trajectory_notes o WHERE o.node_id = n.id) AS note_count, b.bytes AS blob_bytes, b.cut AS blob_cut FROM trajectory_nodes n LEFT JOIN trajectory_blobs b ON b.node_id = n.id ${where}`
  }

  node(id: string): TrajectoryNode | undefined {
    const r = this.stmt(this.selectNode('WHERE n.id = ?')).get(id) as Row | undefined
    return r ? toNode(r) : undefined
  }

  nodeByKey(key: string): TrajectoryNode | undefined {
    const r = this.stmt(this.selectNode('WHERE n.key = ?')).get(key) as Row | undefined
    return r ? toNode(r) : undefined
  }

  // Only the id, for callers that already know what they will do with the row.
  nodeId(key: string): string | undefined {
    const r = this.stmt('SELECT id FROM trajectory_nodes WHERE key = ?').get(key) as Row | undefined
    return r ? text(r['id']) : undefined
  }

  // Writes by key: the same node written twice keeps its id, its place and its checks.
  putNode(n: TrajectoryNodeInput): TrajectoryNode {
    const parentId = n.parentId ?? null
    const messageId = n.messageId ?? null
    const agentId = n.agentId ?? null
    const detail = n.detail ?? null
    const tool = n.tool ?? null
    const status = n.status ?? null
    const endedAt = n.endedAt ?? null
    const ms = n.ms ?? null
    const existing = this.nodeByKey(n.key)
    if (existing) {
      // The same values coming again (a reply's pass over steps already written) are not a write.
      if (
        existing.parentId === parentId &&
        existing.messageId === messageId &&
        existing.agentId === agentId &&
        existing.title === n.title &&
        existing.detail === detail &&
        existing.tool === tool &&
        existing.status === status &&
        existing.endedAt === endedAt &&
        existing.ms === ms
      )
        return existing
      this.stmt('UPDATE trajectory_nodes SET parent_id = ?, message_id = ?, agent_id = ?, title = ?, detail = ?, tool = ?, status = ?, ended_at = ?, ms = ? WHERE id = ?').run(parentId, messageId, agentId, n.title, detail, tool, status, endedAt, ms, existing.id)
      return { ...existing, parentId, messageId, agentId, title: n.title, detail, tool, status, endedAt, ms }
    }
    const id = randomUUID()
    const seq = Number((this.stmt('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM trajectory_nodes').get() as Row)['n'])
    const attempt = n.kind === 'attempt' ? this.attemptCount(n.messageId ?? '') + 1 : null
    this.stmt('INSERT INTO trajectory_nodes (id, key, parent_id, kind, conversation_id, thread_id, message_id, agent_id, attempt, title, detail, tool, status, at, ended_at, ms, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      id,
      n.key,
      parentId,
      n.kind,
      n.conversationId,
      n.threadId ?? null,
      messageId,
      agentId,
      attempt,
      n.title,
      detail,
      tool,
      status,
      n.at,
      endedAt,
      ms,
      seq
    )
    // A row written here for the first time is already in hand: no read-back needed.
    return { id, key: n.key, parentId, kind: n.kind, conversationId: n.conversationId, messageId, agentId, title: n.title, detail, tool, status, at: n.at, endedAt, ms, seq, checkedBy: null, checkedAt: null, noteCount: 0, hasBlob: false, blobBytes: null, blobCut: false }
  }

  attemptCount(messageId: string): number {
    return Number((this.stmt('SELECT count(*) AS n FROM trajectory_nodes WHERE message_id = ? AND kind = ?').get(messageId, 'attempt') as Row)['n'])
  }

  closeNode(key: string, status: TrajectoryStatus, endedAt: number): void {
    const r = this.stmt('SELECT id, status, at FROM trajectory_nodes WHERE key = ?').get(key) as Row | undefined
    if (!r || r['status'] !== 'running') return
    const at = Number(r['at'] ?? 0)
    this.stmt('UPDATE trajectory_nodes SET status = ?, ended_at = ?, ms = COALESCE(ms, ?) WHERE id = ?').run(status, endedAt, Math.max(0, endedAt - at), text(r['id']))
  }

  // Ends a node whose other fields stay as they are (a reply, when the attempt under it ends).
  setStatus(key: string, status: TrajectoryStatus, endedAt: number): void {
    this.stmt('UPDATE trajectory_nodes SET status = ?, ended_at = ? WHERE key = ?').run(status, endedAt, key)
  }

  setParent(key: string, parentId: string | null): void {
    this.stmt('UPDATE trajectory_nodes SET parent_id = ? WHERE key = ?').run(parentId, key)
  }

  setChecked(id: string, personId: string | null, at: number | null): TrajectoryNode | undefined {
    this.stmt('UPDATE trajectory_nodes SET checked_by = ?, checked_at = ? WHERE id = ?').run(personId, at, id)
    return this.node(id)
  }

  // Payloads are cut when written (src/core/trajectory.ts) and served whole when opened. Past the TTL
  // the text goes (prunePayloads); the node, its tree and its notes stay.
  putBlob(nodeId: string, body: string, bytes: number, cut: boolean, at: number = this.now()): void {
    this.stmt('INSERT INTO trajectory_blobs (node_id, text, bytes, cut, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (node_id) DO UPDATE SET text = excluded.text, bytes = excluded.bytes, cut = excluded.cut, at = excluded.at').run(nodeId, body, bytes, cut ? 1 : 0, at)
    this.maybePrune()
  }

  // Drops payloads kept before `before`, never a node or a note. `hasBlob` and `blob()` read as they
  // do for a node that never had one. `limit` bounds one batch so a sweep never spikes a reply.
  prunePayloads(before: number, limit?: number): number {
    const r = limit
      ? this.stmt('DELETE FROM trajectory_blobs WHERE node_id IN (SELECT node_id FROM trajectory_blobs WHERE at < ? LIMIT ?)').run(before, limit)
      : this.stmt('DELETE FROM trajectory_blobs WHERE at < ?').run(before)
    return Number(r.changes)
  }

  // On a running app: at most one short batch an hour, only when a payload is written.
  private maybePrune(): void {
    const now = this.now()
    if (now - this.lastPrune < PRUNE_INTERVAL_MS) return
    this.lastPrune = now
    this.sweepExpired(PRUNE_BATCH)
  }

  blob(nodeId: string): string | null {
    return ((this.stmt('SELECT text FROM trajectory_blobs WHERE node_id = ?').get(nodeId) as Row | undefined)?.['text'] as string | undefined) ?? null
  }

  nodes(q: TrajectoryQuery): TrajectoryTree {
    const where: string[] = []
    const params: (string | number)[] = []
    if (q.conversationId) {
      where.push('n.conversation_id = ?')
      params.push(q.conversationId)
    }
    if (q.threadId) {
      where.push('n.thread_id = ?')
      params.push(q.threadId)
    }
    if (q.messageId) {
      where.push('n.message_id = ?')
      params.push(q.messageId)
    }
    if (q.before !== undefined) {
      where.push('n.seq < ?')
      params.push(q.before)
    }
    const limit = pageSize(q.limit, TRAJECTORY_PAGE)
    const sql = `${this.selectNode(where.length ? `WHERE ${where.join(' AND ')}` : '')} ORDER BY n.seq DESC LIMIT ?`
    const rows = this.stmt(sql).all(...params, limit + 1) as Row[]
    const more = rows.length > limit
    const page = rows.slice(0, limit).map(toNode).reverse()
    return { nodes: page, nextBefore: more && page.length ? page[0]!.seq : null }
  }

  notes(q: TrajectoryNotesQuery): TrajectoryNotesPage {
    const where: string[] = []
    const params: (string | number)[] = []
    if (q.conversationId) {
      where.push('n.conversation_id = ?')
      params.push(q.conversationId)
    }
    if (q.agentId) {
      where.push('n.agent_id = ?')
      params.push(q.agentId)
    }
    if (q.personId) {
      where.push('o.person_id = ?')
      params.push(q.personId)
    }
    if (q.checkedOnly) where.push('n.checked_by IS NOT NULL')
    if (q.since !== undefined) {
      where.push('o.at >= ?')
      params.push(q.since)
    }
    if (q.before !== undefined) {
      where.push('o.at < ?')
      params.push(q.before)
    }
    const limit = pageSize(q.limit, TRAJECTORY_NOTES_PAGE)
    const sql = `SELECT o.*, n.key AS node_key, n.title AS node_title, n.conversation_id, n.agent_id, n.message_id, n.at AS node_at FROM trajectory_notes o JOIN trajectory_nodes n ON n.id = o.node_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY o.at DESC, o.id DESC LIMIT ?`
    const rows = this.stmt(sql).all(...params, limit + 1) as Row[]
    const more = rows.length > limit
    const page = rows.slice(0, limit).map(toNote)
    return { notes: page, nextBefore: more && page.length ? page[page.length - 1]!.at : null }
  }

  note(id: string): TrajectoryNote | undefined {
    const r = this.stmt('SELECT * FROM trajectory_notes WHERE id = ?').get(id) as Row | undefined
    return r ? toNote(r) : undefined
  }

  putNote(n: TrajectoryNote): TrajectoryNote {
    this.stmt('INSERT INTO trajectory_notes (id, node_id, person_id, text, at) VALUES (?, ?, ?, ?, ?)').run(n.id, n.nodeId, n.personId, n.text, n.at)
    return { id: n.id, nodeId: n.nodeId, personId: n.personId, text: n.text, at: n.at, editedAt: n.editedAt ?? null }
  }

  editNote(id: string, body: string, at: number): TrajectoryNote | undefined {
    this.stmt('UPDATE trajectory_notes SET text = ?, edited_at = ? WHERE id = ?').run(body, at, id)
    return this.note(id)
  }

  dropNote(id: string): void {
    this.stmt('DELETE FROM trajectory_notes WHERE id = ?').run(id)
  }

  // How much this database takes on disk, for whoever asks.
  size(): number {
    const page = this.stmt('PRAGMA page_count').get() as Row | undefined
    const size = this.stmt('PRAGMA page_size').get() as Row | undefined
    return Number(page?.['page_count'] ?? 0) * Number(size?.['page_size'] ?? 0)
  }

  // Everything the people kept, for an export: the whole tree, the notes, the checks and the raw
  // payloads, with no paging.
  exportData(): {
    nodes: TrajectoryNode[]
    notes: TrajectoryNote[]
    checks: { nodeId: string; by: string; at: number | null }[]
    payloads: { nodeId: string; text: string; bytes: number; cut: boolean; at: number }[]
  } {
    const nodes = (this.db.prepare(`${this.selectNode()} ORDER BY n.seq`).all() as Row[]).map(toNode)
    const notes = (this.db.prepare('SELECT * FROM trajectory_notes ORDER BY at, id').all() as Row[]).map(toNote)
    const payloads = (this.db.prepare('SELECT node_id, text, bytes, cut, at FROM trajectory_blobs ORDER BY at, node_id').all() as Row[]).map((r) => ({
      nodeId: text(r['node_id']),
      text: text(r['text']),
      bytes: Number(r['bytes'] ?? 0),
      cut: Number(r['cut'] ?? 0) === 1,
      at: Number(r['at'] ?? 0)
    }))
    const checks = nodes.filter((n) => n.checkedBy).map((n) => ({ nodeId: n.id, by: n.checkedBy!, at: n.checkedAt }))
    return { nodes, notes, checks, payloads }
  }
}
