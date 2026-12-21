// The Trajectory's database as the core sees it: opened on first use instead of at boot, so a fresh
// install with the feature off never creates trajectory.db; and the switch and retention days come
// from Settings (src/core/index.ts refreshes them on updateSettings).
import { existsSync, rmSync, statSync } from 'node:fs'
import type { Settings } from '../shared/types'
import { TRAJECTORY_RETENTION_DEFAULT_DAYS, trajectoryRetentionDays, type TrajectoryNode, type TrajectoryNote, type TrajectoryNotesPage, type TrajectoryNotesQuery, type TrajectoryNodeInput, type TrajectoryQuery, type TrajectoryStatus, type TrajectoryTree } from '../shared/trajectory'
import { TrajectoryIndex } from './trajectory-db'

const EMPTY_TREE: TrajectoryTree = { nodes: [], nextBefore: null }
const EMPTY_NOTES: TrajectoryNotesPage = { notes: [], nextBefore: null }

export { trajectoryRetentionDays } from '../shared/trajectory'

export class TrajectoryStore {
  private index: TrajectoryIndex | undefined
  private on = false
  private days = TRAJECTORY_RETENTION_DEFAULT_DAYS

  constructor(
    private path: string,
    private read: () => Pick<Settings, 'trajectoryEnabled' | 'trajectoryRetentionDays'>,
    private now: () => number = Date.now
  ) {
    this.refresh()
  }

  // Reads the switch and the retention days again; when the days changed, an open database sweeps
  // its expired payloads at once (one bounded batch, never a node or a note).
  refresh(): void {
    const s = this.read()
    this.on = s.trajectoryEnabled === true
    const days = trajectoryRetentionDays(s.trajectoryRetentionDays)
    const changed = days !== this.days
    this.days = days
    if (changed) this.index?.retentionChanged()
  }

  enabled(): boolean {
    return this.on
  }

  private open(): TrajectoryIndex {
    return (this.index ??= new TrajectoryIndex(this.path, this.now, () => this.days))
  }

  // An existing database, never a new file: reading a fresh install leaves nothing behind.
  private peek(): TrajectoryIndex | undefined {
    if (this.index) return this.index
    return existsSync(this.path) ? this.open() : undefined
  }

  // Writes through the recorder: only while the feature is on, so opening on first write.
  putNode(n: TrajectoryNodeInput): TrajectoryNode {
    return this.open().putNode(n)
  }

  putBlob(nodeId: string, body: string, bytes: number, cut: boolean, at?: number): void {
    this.open().putBlob(nodeId, body, bytes, cut, at)
  }

  nodeByKey(key: string): TrajectoryNode | undefined {
    return this.peek()?.nodeByKey(key)
  }

  nodeId(key: string): string | undefined {
    return this.peek()?.nodeId(key)
  }

  closeNode(key: string, status: TrajectoryStatus, endedAt: number): void {
    this.peek()?.closeNode(key, status, endedAt)
  }

  setStatus(key: string, status: TrajectoryStatus, endedAt: number): void {
    this.peek()?.setStatus(key, status, endedAt)
  }

  setParent(key: string, parentId: string | null): void {
    this.peek()?.setParent(key, parentId)
  }

  node(id: string): TrajectoryNode | undefined {
    return this.peek()?.node(id)
  }

  nodes(q: TrajectoryQuery): TrajectoryTree {
    return this.peek()?.nodes(q) ?? EMPTY_TREE
  }

  blob(nodeId: string): string | null {
    return this.peek()?.blob(nodeId) ?? null
  }

  notes(q: TrajectoryNotesQuery): TrajectoryNotesPage {
    return this.peek()?.notes(q) ?? EMPTY_NOTES
  }

  note(id: string): TrajectoryNote | undefined {
    return this.peek()?.note(id)
  }

  putNote(n: TrajectoryNote): TrajectoryNote {
    return this.open().putNote(n)
  }

  editNote(id: string, body: string, at: number): TrajectoryNote | undefined {
    return this.peek()?.editNote(id, body, at)
  }

  dropNote(id: string): void {
    this.peek()?.dropNote(id)
  }

  setChecked(id: string, personId: string | null, at: number | null): TrajectoryNode | undefined {
    return this.peek()?.setChecked(id, personId, at)
  }

  // The database's real size on disk; 0 when the file does not exist.
  sizeBytes(): number {
    try {
      return statSync(this.path).size
    } catch {
      return 0
    }
  }

  // Closes the handle and removes the file (with any journal); the next write opens a new one.
  remove(): number {
    this.close()
    for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(this.path + suffix, { force: true })
    return 0
  }

  // The whole Trajectory as JSON: nodes, notes, checks and payloads. An admin exports it, so it
  // carries every payload. Never creates the file: a fresh install exports empty lists.
  exportJson(): { filename: string; content: string; sizeBytes: number } {
    const data = this.peek()?.exportData() ?? { nodes: [], notes: [], checks: [], payloads: [] }
    const iso = new Date(this.now()).toISOString()
    const content = JSON.stringify({ exportedAt: iso, ...data }, null, 2)
    return { filename: `trajectory-export-${iso.slice(0, 10)}.json`, content, sizeBytes: Buffer.byteLength(content, 'utf8') }
  }

  close(): void {
    this.index?.close()
    this.index = undefined
  }
}
