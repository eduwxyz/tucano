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

const KIND: ReadonlySet<string> = new Set<TrajectoryNodeKind>(['job', 'reply', 'attempt', 'request', 'response', 'step', 'call'])
const STATUS: ReadonlySet<string> = new Set<TrajectoryStatus>(['running', 'done', 'error'])

const text = (v: unknown): string => String(v ?? '')
const orNull = (v: unknown): string | null => (v == null ? null : String(v))
const orNumber = (v: unknown): number | null => (v == null ? null : Number(v))
const kindOf = (v: unknown): TrajectoryNodeKind => (KIND.has(String(v)) ? (String(v) as TrajectoryNodeKind) : 'step')
const statusOf = (v: unknown): TrajectoryStatus | null => (STATUS.has(String(v)) ? (String(v) as TrajectoryStatus) : null)
const pageSize = (n: number | undefined, max: number): number => Math.min(Math.max(1, Math.trunc(n ?? max)), max)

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

  constructor(path: string) {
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
      CREATE TABLE IF NOT EXISTS trajectory_blobs (node_id TEXT PRIMARY KEY, text TEXT NOT NULL, bytes INTEGER NOT NULL, cut INTEGER NOT NULL DEFAULT 0);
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
  }

  private ensureColumn(table: string, column: string, type: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Row[]
    if (!cols.some((c) => c['name'] === column)) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
  }

  close(): void {
    this.db.close()
  }

  private selectNode(where = ''): string {
    return `SELECT ${NODE_COLUMNS}, (SELECT count(*) FROM trajectory_notes o WHERE o.node_id = n.id) AS note_count, b.bytes AS blob_bytes, b.cut AS blob_cut FROM trajectory_nodes n LEFT JOIN trajectory_blobs b ON b.node_id = n.id ${where}`
  }

  node(id: string): TrajectoryNode | undefined {
    const r = this.db.prepare(this.selectNode('WHERE n.id = ?')).get(id) as Row | undefined
    return r ? toNode(r) : undefined
  }

  nodeByKey(key: string): TrajectoryNode | undefined {
    const r = this.db.prepare(this.selectNode('WHERE n.key = ?')).get(key) as Row | undefined
    return r ? toNode(r) : undefined
  }

  // Writes by key: the same node written twice keeps its id, its place and its checks.
  putNode(n: TrajectoryNodeInput): TrajectoryNode {
    const existing = this.nodeByKey(n.key)
    if (existing) {
      this.db
        .prepare('UPDATE trajectory_nodes SET parent_id = ?, message_id = ?, agent_id = ?, title = ?, detail = ?, tool = ?, status = ?, ended_at = ?, ms = ? WHERE id = ?')
        .run(n.parentId ?? null, n.messageId ?? null, n.agentId ?? null, n.title, n.detail ?? null, n.tool ?? null, n.status ?? null, n.endedAt ?? null, n.ms ?? null, existing.id)
      return this.node(existing.id)!
    }
    const id = randomUUID()
    const seq = Number((this.db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM trajectory_nodes').get() as Row)['n'])
    this.db
      .prepare('INSERT INTO trajectory_nodes (id, key, parent_id, kind, conversation_id, thread_id, message_id, agent_id, attempt, title, detail, tool, status, at, ended_at, ms, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, n.key, n.parentId ?? null, n.kind, n.conversationId, n.threadId ?? null, n.messageId ?? null, n.agentId ?? null, n.kind === 'attempt' ? this.attemptCount(n.messageId ?? '') + 1 : null, n.title, n.detail ?? null, n.tool ?? null, n.status ?? null, n.at, n.endedAt ?? null, n.ms ?? null, seq)
    return this.node(id)!
  }

  attemptCount(messageId: string): number {
    return Number((this.db.prepare('SELECT count(*) AS n FROM trajectory_nodes WHERE message_id = ? AND kind = ?').get(messageId, 'attempt') as Row)['n'])
  }

  closeNode(key: string, status: TrajectoryStatus, endedAt: number): void {
    const n = this.nodeByKey(key)
    if (!n || n.status !== 'running') return
    this.db.prepare('UPDATE trajectory_nodes SET status = ?, ended_at = ?, ms = COALESCE(ms, ?) WHERE id = ?').run(status, endedAt, Math.max(0, endedAt - n.at), n.id)
  }

  // Ends a node whose other fields stay as they are (a reply, when the attempt under it ends).
  setStatus(key: string, status: TrajectoryStatus, endedAt: number): void {
    this.db.prepare('UPDATE trajectory_nodes SET status = ?, ended_at = ? WHERE key = ?').run(status, endedAt, key)
  }

  setParent(key: string, parentId: string | null): void {
    this.db.prepare('UPDATE trajectory_nodes SET parent_id = ? WHERE key = ?').run(parentId, key)
  }

  setChecked(id: string, personId: string | null, at: number | null): TrajectoryNode | undefined {
    this.db.prepare('UPDATE trajectory_nodes SET checked_by = ?, checked_at = ? WHERE id = ?').run(personId, at, id)
    return this.node(id)
  }

  // Payloads are cut when written (src/core/trajectory.ts) and served whole when opened.
  putBlob(nodeId: string, body: string, bytes: number, cut: boolean): void {
    this.db.prepare('INSERT INTO trajectory_blobs (node_id, text, bytes, cut) VALUES (?, ?, ?, ?) ON CONFLICT (node_id) DO UPDATE SET text = excluded.text, bytes = excluded.bytes, cut = excluded.cut').run(nodeId, body, bytes, cut ? 1 : 0)
  }

  blob(nodeId: string): string | null {
    return ((this.db.prepare('SELECT text FROM trajectory_blobs WHERE node_id = ?').get(nodeId) as Row | undefined)?.['text'] as string | undefined) ?? null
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
    const rows = this.db.prepare(sql).all(...params, limit + 1) as Row[]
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
    const rows = this.db.prepare(sql).all(...params, limit + 1) as Row[]
    const more = rows.length > limit
    const page = rows.slice(0, limit).map(toNote)
    return { notes: page, nextBefore: more && page.length ? page[page.length - 1]!.at : null }
  }

  note(id: string): TrajectoryNote | undefined {
    const r = this.db.prepare('SELECT * FROM trajectory_notes WHERE id = ?').get(id) as Row | undefined
    return r ? toNote(r) : undefined
  }

  putNote(n: TrajectoryNote): TrajectoryNote {
    this.db.prepare('INSERT INTO trajectory_notes (id, node_id, person_id, text, at) VALUES (?, ?, ?, ?, ?)').run(n.id, n.nodeId, n.personId, n.text, n.at)
    return this.note(n.id)!
  }

  editNote(id: string, body: string, at: number): TrajectoryNote | undefined {
    this.db.prepare('UPDATE trajectory_notes SET text = ?, edited_at = ? WHERE id = ?').run(body, at, id)
    return this.note(id)
  }

  dropNote(id: string): void {
    this.db.prepare('DELETE FROM trajectory_notes WHERE id = ?').run(id)
  }

  // How much this database takes on disk, for whoever asks.
  size(): number {
    const page = this.db.prepare('PRAGMA page_count').get() as Row | undefined
    const size = this.db.prepare('PRAGMA page_size').get() as Row | undefined
    return Number(page?.['page_count'] ?? 0) * Number(size?.['page_size'] ?? 0)
  }
}
